const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadZipBuilder() {
  const filePath = path.resolve(__dirname, '../src/lib/zip-builder.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  vm.runInNewContext(
    transpiled.outputText,
    {
      module: mod,
      exports: mod.exports,
      require,
      console,
      Date,
      Math,
      Number,
      String,
      Set,
      Array,
      Uint8Array,
      Uint32Array,
      DataView,
      ArrayBuffer,
      TextEncoder,
      TextDecoder,
    },
    { filename: filePath }
  );
  return mod.exports;
}

/**
 * Independent binary PKZIP reader (STORE method) to validate zip-builder.ts output byte-for-byte.
 */
function parseAndVerifyZip(bytes) {
  const buf = Buffer.from(bytes);
  assert(buf.length >= 22, 'Arquivo ZIP deve ter pelo menos 22 bytes (EOCD)');

  const eocdOffset = buf.length - 22;
  assert.strictEqual(buf.readUInt32LE(eocdOffset), 0x06054b50, 'Assinatura EOCD inválida');
  const entriesOnDisk = buf.readUInt16LE(eocdOffset + 8);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  assert.strictEqual(entriesOnDisk, totalEntries, 'Contagem de entradas no EOCD divergente');
  assert.strictEqual(cdOffset + cdSize, eocdOffset, 'Central Directory size/offset inconsistente com EOCD');

  const decoder = new TextDecoder('utf-8');
  const extracted = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    assert.strictEqual(buf.readUInt32LE(cursor), 0x02014b50, `Assinatura Central Directory inválida no índice ${i}`);
    const flags = buf.readUInt16LE(cursor + 8);
    const method = buf.readUInt16LE(cursor + 10);
    const crc32 = buf.readUInt32LE(cursor + 16);
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    const cdFilename = decoder.decode(buf.subarray(cursor + 46, cursor + 46 + nameLen));

    assert.strictEqual(method, 0, 'Método esperado STORE (0)');
    assert.strictEqual(compSize, uncompSize, 'Tamanhos comprimido e descomprimido devem coincidir em STORE');
    assert.strictEqual(flags & 0x0800, 0x0800, 'Bit UTF-8 (0x0800) deve estar ativo');

    // Confere Local File Header correspondente
    assert.strictEqual(buf.readUInt32LE(localOffset), 0x04034b50, `Local File Header inválido para ${cdFilename}`);
    const localCrc = buf.readUInt32LE(localOffset + 14);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const localFilename = decoder.decode(buf.subarray(localOffset + 30, localOffset + 30 + localNameLen));
    assert.strictEqual(localFilename, cdFilename, 'Nome no Local Header difere do Central Directory');
    assert.strictEqual(localCrc, crc32, 'CRC-32 no Local Header difere do Central Directory');

    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const payload = new Uint8Array(buf.subarray(dataStart, dataStart + uncompSize));
    extracted.push({ filename: cdFilename, crc32, data: payload });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  assert.strictEqual(cursor, eocdOffset, 'Central Directory deve terminar exatamente antes do EOCD');
  return extracted;
}

const {
  crc32Uint8Array,
  deduplicateZipFilename,
  buildZipArchiveBytes,
} = loadZipBuilder();

console.log('=== TESTES UNITÁRIOS: CONSTRUTOR PKZIP ZERO-DEPENDENCY ===\n');

// 1. Vetor oficial IEEE CRC-32 ("123456789" -> 0xCBF43926) + entrada vazia
assert.strictEqual(
  crc32Uint8Array(new TextEncoder().encode('123456789')),
  0xcbf43926,
  'CRC-32 IEEE para "123456789" deve ser 0xCBF43926'
);
assert.strictEqual(crc32Uint8Array(new Uint8Array(0)), 0x00000000);
console.log('✓ 1. Checksum CRC-32 IEEE validado');

// 2. ZIP vazio válido (22 bytes EOCD)
const emptyZip = buildZipArchiveBytes([]);
assert.strictEqual(emptyZip.length, 22);
assert.deepStrictEqual(parseAndVerifyZip(emptyZip), []);
console.log('✓ 2. Arquivo ZIP vazio (EOCD 22 bytes) validado');

// 3. Sanitização de path traversal e deduplicação (_2, _3)
const used = new Set();
assert.strictEqual(deduplicateZipFilename('../../evil\\Ficha_Joao.pdf', used), 'evil/Ficha_Joao.pdf');
assert.strictEqual(deduplicateZipFilename('/Ficha_Joao.pdf', used), 'Ficha_Joao.pdf');
assert.strictEqual(deduplicateZipFilename('Ficha_Joao.pdf', used), 'Ficha_Joao_2.pdf');
assert.strictEqual(deduplicateZipFilename('Ficha_Joao.pdf', used), 'Ficha_Joao_3.pdf');
assert.strictEqual(deduplicateZipFilename('///..//', used), 'arquivo.bin');
console.log('✓ 3. Sanitização de caminho e deduplicação automática validados');

// 4. Empacotamento binário multi-arquivo + validação byte-a-byte + UTF-8
const pdfBytesA = Uint8Array.from(Buffer.from('%PDF-1.4\nFicha 1 Conteúdo ÁÉÍÓÚ\n%%EOF', 'utf8'));
const pdfBytesB = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x7a, 0x10]);
const zipBytes = buildZipArchiveBytes([
  { filename: 'Ficha_São_Paulo.pdf', data: pdfBytesA, modifiedAt: new Date(2026, 11, 15, 14, 30, 10) },
  { filename: 'Ficha_São_Paulo.pdf', data: pdfBytesB, modifiedAt: new Date(2026, 11, 15, 14, 30, 12) },
  { filename: '55_123_456_OLIVEIRA_TECH.pdf', data: pdfBytesA },
]);

const parsed = parseAndVerifyZip(zipBytes);
assert.strictEqual(parsed.length, 3);
assert.strictEqual(parsed[0].filename, 'Ficha_São_Paulo.pdf');
assert.strictEqual(parsed[1].filename, 'Ficha_São_Paulo_2.pdf');
assert.strictEqual(parsed[2].filename, '55_123_456_OLIVEIRA_TECH.pdf');

assert.strictEqual(parsed[0].crc32, crc32Uint8Array(pdfBytesA));
assert.strictEqual(parsed[1].crc32, crc32Uint8Array(pdfBytesB));
assert.deepStrictEqual(Buffer.from(parsed[0].data), Buffer.from(pdfBytesA));
assert.deepStrictEqual(Buffer.from(parsed[1].data), Buffer.from(pdfBytesB));
console.log('✓ 4. Estrutura PKZIP completa (Local Header, CD, EOCD, CRC-32, UTF-8 e bytes exatos) validada');

console.log('\nTodos os 4 blocos de teste do Construtor PKZIP passaram com sucesso!');
