const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('=== TESTES UNITÁRIOS: IMPORTAÇÃO DE REPASSES COM IA (TERCEIRIZAÇÃO) ===\n');

function transpileTsFile(relPath) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  return ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
}

function loadRepassAiModule() {
  const code = transpileTsFile('src/services/outsourcing-repass-ai.service.ts');
  const mod = { exports: {} };
  vm.runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    require: (req) => {
      if (req === '@/types/outsourcing') return {};
      return require(req);
    },
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Set,
    RegExp,
  });
  return mod.exports;
}

const aiService = loadRepassAiModule();
const {
  OUTSOURCING_BANK_OPTIONS,
  normalizeRepassAmount,
  normalizeRepassDate,
  normalizeBankName,
  sanitizeAndAnalyzeAiRepasses,
  mergeImportedRepasses,
  computeRepassPreviewImpact,
  formatAiWarningLabel,
} = aiService;

const plain = (v) => JSON.parse(JSON.stringify(v));

// 1. Caso padrão (múltiplos repasses válidos)
console.log('1. Validando caso padrão (extração e sanitização de múltiplos repasses)...');
const stdResult = sanitizeAndAnalyzeAiRepasses(
  [
    { date: '2026-11-05', bank: 'Itaú', amount: 45200.5, notes: 'Adiantamento folha', confidence: 'high', sourceLabel: 'Texto colado' },
    { date: '2026-11-12', bank: 'Omie.Cash', amount: 18750.25, notes: 'VA/VT novembro', confidence: 'high', sourceLabel: 'extrato.pdf' },
  ],
  [],
  { competencia: '2026-11', fallbackDate: '2026-11-30' }
);
assert.strictEqual(stdResult.length, 2);
assert.strictEqual(stdResult[0].date, '2026-11-05');
assert.strictEqual(stdResult[0].bank, 'Itaú');
assert.strictEqual(stdResult[0].amount, 45200.5);
assert.strictEqual(stdResult[0].selected, true);
assert.deepStrictEqual(plain(stdResult[0].warnings), []);
assert.strictEqual(stdResult[1].bank, 'Omie.Cash');
assert.strictEqual(stdResult[1].amount, 18750.25);

// 2. Caso vazio
console.log('2. Validando caso vazio...');
assert.deepStrictEqual(plain(sanitizeAndAnalyzeAiRepasses([], [], { competencia: '2026-11' })), []);
assert.strictEqual(normalizeRepassAmount(''), 0);
assert.strictEqual(normalizeRepassAmount(null), 0);
assert.strictEqual(normalizeRepassAmount(undefined), 0);

// 3. Valores zerados
console.log('3. Validando valores zerados (desmarcados + warning)...');
const zeroResult = sanitizeAndAnalyzeAiRepasses(
  [
    { date: '2026-11-10', bank: 'Bradesco', amount: 0, notes: 'Sem valor' },
    { date: '2026-11-11', bank: 'Bradesco', amount: '0,00', notes: 'Zerado texto' },
  ],
  [],
  { competencia: '2026-11', fallbackDate: '2026-11-30' }
);
assert.strictEqual(zeroResult.length, 2);
assert.strictEqual(zeroResult[0].selected, false);
assert.ok(zeroResult[0].warnings.includes('amount_zero_or_invalid'));
assert.strictEqual(zeroResult[1].selected, false);
assert.ok(zeroResult[1].warnings.includes('amount_zero_or_invalid'));

// 4. Valores negativos / saídas de extrato
console.log('4. Validando valores negativos convertidos para positivo...');
assert.strictEqual(normalizeRepassAmount('-12.500,75'), 12500.75);
assert.strictEqual(normalizeRepassAmount('(850,00)'), 850);
assert.strictEqual(normalizeRepassAmount(-3200.4), 3200.4);
assert.strictEqual(normalizeRepassAmount('1.500,00-'), 1500);

// 5. Múltiplos formatos de data e valor
console.log('5. Validando múltiplos formatos de data e valor BR/US...');
assert.deepStrictEqual(plain(normalizeRepassDate('05/11/2026')), { date: '2026-11-05', wasMissing: false });
assert.deepStrictEqual(plain(normalizeRepassDate('05-11-26')), { date: '2026-11-05', wasMissing: false });
assert.deepStrictEqual(plain(normalizeRepassDate('15/11', { competencia: '2026-11' })), { date: '2026-11-15', wasMissing: false });
assert.deepStrictEqual(plain(normalizeRepassDate('2026-12-03T14:30:00Z')), { date: '2026-12-03', wasMissing: false });
assert.strictEqual(normalizeRepassAmount('R$ 1.234,56'), 1234.56);
assert.strictEqual(normalizeRepassAmount('1234.56'), 1234.56);
assert.strictEqual(normalizeRepassAmount('1,234.56'), 1234.56);
assert.strictEqual(normalizeRepassAmount('15.000'), 15000);

// 6. REGRA EXPLÍCITA: Datas de meses diferentes NÃO geram alerta nem são rejeitadas
console.log('6. Validando que datas fora do mês da competência NÃO geram alertas...');
const crossMonthResult = sanitizeAndAnalyzeAiRepasses(
  [
    { date: '2026-10-28', bank: 'Itaú', amount: 12000, notes: 'Antecipação outubro' },
    { date: '2026-12-05', bank: 'Santander', amount: 22500, notes: 'Quitação dezembro' },
  ],
  [],
  { competencia: '2026-11', fallbackDate: '2026-11-30' }
);
assert.strictEqual(crossMonthResult.length, 2);
assert.strictEqual(crossMonthResult[0].date, '2026-10-28');
assert.strictEqual(crossMonthResult[0].selected, true);
assert.deepStrictEqual(plain(crossMonthResult[0].warnings), []);
assert.strictEqual(crossMonthResult[1].date, '2026-12-05');
assert.strictEqual(crossMonthResult[1].selected, true);
assert.deepStrictEqual(plain(crossMonthResult[1].warnings), []);

// 7. Normalização de bancos
console.log('7. Validando normalização de bancos e fallbacks...');
assert.strictEqual(normalizeBankName('itau unibanco').bank, 'Itaú');
assert.strictEqual(normalizeBankName('BB').bank, 'Banco do Brasil');
assert.strictEqual(normalizeBankName('CEF').bank, 'Caixa Econômica');
assert.strictEqual(normalizeBankName('omie cash').bank, 'Omie.Cash');
assert.strictEqual(normalizeBankName('Pix recebido').bank, 'Pix / Caixinha');
assert.strictEqual(normalizeBankName('', 'Pago via Bradesco').bank, 'Bradesco');
assert.deepStrictEqual(plain(normalizeBankName('', 'Sem banco aqui')), { bank: 'Omie.Cash', warning: 'bank_missing' });
assert.deepStrictEqual(plain(normalizeBankName('Nubank')), {
  bank: 'Outro',
  warning: 'bank_mapped_other',
  originalBank: 'Nubank',
});
assert.ok(OUTSOURCING_BANK_OPTIONS.includes('Omie.Cash'));

const otherBankAnalyzed = sanitizeAndAnalyzeAiRepasses(
  [{ date: '2026-11-20', bank: 'Nubank', amount: 5000, notes: 'Parcela extra' }],
  [],
  { competencia: '2026-11' }
);
assert.strictEqual(otherBankAnalyzed[0].bank, 'Outro');
assert.ok(otherBankAnalyzed[0].warnings.includes('bank_mapped_other'));
assert.ok(otherBankAnalyzed[0].notes.includes('Nubank'));

// 8. Duplicidade contra existentes e dentro do mesmo lote
console.log('8. Validando detecção de duplicidades (existentes e lote)...');
const dupResult = sanitizeAndAnalyzeAiRepasses(
  [
    { date: '2026-11-05', bank: 'Itaú', amount: 10000, notes: 'Já existe' },
    { date: '2026-11-08', bank: 'Itaú', amount: 2500, notes: 'Lote 1' },
    { date: '2026-11-08', bank: 'Itaú', amount: 2500, notes: 'Lote 2 repetido' },
  ],
  [{ id: 'rep-1', date: '2026-11-05', bank: 'Itaú', amount: 10000, notes: 'Existente' }],
  { competencia: '2026-11' }
);
assert.strictEqual(dupResult[0].isDuplicateOfExisting, true);
assert.strictEqual(dupResult[0].selected, false);
assert.ok(dupResult[0].warnings.includes('possible_duplicate_existing'));
assert.strictEqual(dupResult[1].isDuplicateInBatch, false);
assert.strictEqual(dupResult[1].selected, true);
assert.strictEqual(dupResult[2].isDuplicateInBatch, true);
assert.ok(dupResult[2].warnings.includes('possible_duplicate_batch'));

// 9. Mesclagem append (placeholder vazio vs existentes reais), replace e impacto
console.log('9. Validando mesclagem (append/replace) e impacto no Saldo Remanescente...');
const appendPlaceholder = mergeImportedRepasses({
  existing: [{ id: 'rep-init', date: '2026-11-01', bank: 'Omie.Cash', amount: 0, notes: '' }],
  imported: [{ date: '2026-11-05', bank: 'Itaú', amount: 15000, notes: 'Folha' }],
  mode: 'append',
});
assert.strictEqual(appendPlaceholder.removedEmptyPlaceholder, true);
assert.strictEqual(appendPlaceholder.merged.length, 1);
assert.strictEqual(appendPlaceholder.merged[0].amount, 15000);

const appendExisting = mergeImportedRepasses({
  existing: [{ id: 'rep-1', date: '2026-11-02', bank: 'Bradesco', amount: 5000, notes: 'Adianto' }],
  imported: [{ date: '2026-11-10', bank: 'Itaú', amount: 15000, notes: 'Quitação' }],
  mode: 'append',
});
assert.strictEqual(appendExisting.removedEmptyPlaceholder, false);
assert.strictEqual(appendExisting.merged.length, 2);

const replaceRes = mergeImportedRepasses({
  existing: [{ id: 'rep-1', date: '2026-11-02', bank: 'Bradesco', amount: 5000, notes: 'Antigo' }],
  imported: [{ date: '2026-11-10', bank: 'Itaú', amount: 18000, notes: 'Novo' }],
  mode: 'replace',
});
assert.strictEqual(replaceRes.replacedCount, 1);
assert.strictEqual(replaceRes.merged.length, 1);
assert.strictEqual(replaceRes.merged[0].amount, 18000);

const impactAppend = computeRepassPreviewImpact({
  totalApuradoBruto: 30000,
  existingRepassLines: [{ id: 'r1', date: '2026-11-01', bank: 'Itaú', amount: 10000, notes: 'P1' }],
  selectedItems: [{ amount: 20000 }],
  mode: 'append',
});
assert.strictEqual(impactAppend.currentTotalRepassado, 10000);
assert.strictEqual(impactAppend.projectedTotalRepassado, 30000);
assert.strictEqual(impactAppend.currentSaldo, 20000);
assert.strictEqual(impactAppend.projectedSaldo, 0);

const impactReplace = computeRepassPreviewImpact({
  totalApuradoBruto: 30000,
  existingRepassLines: [{ id: 'r1', date: '2026-11-01', bank: 'Itaú', amount: 10000, notes: 'P1' }],
  selectedItems: [{ amount: 12000 }],
  mode: 'replace',
});
assert.strictEqual(impactReplace.projectedTotalRepassado, 12000);
assert.strictEqual(impactReplace.projectedSaldo, 18000);

// 10. Entradas inválidas sem exceção + rótulos + Purple Ban
console.log('10. Validando entradas inválidas, rótulos e regra Purple Ban...');
const invalidRes = sanitizeAndAnalyzeAiRepasses(
  [
    null,
    undefined,
    { date: 'data-invalida', bank: '', amount: 'abc', notes: '' },
    { date: '31/02/2026', bank: 'Itaú', amount: NaN, notes: 'Data impossível' },
  ],
  [],
  { competencia: '2026-11', fallbackDate: '2026-11-30' }
);
assert.strictEqual(invalidRes.length, 2);
assert.ok(invalidRes[0].warnings.includes('date_missing'));
assert.ok(invalidRes[0].warnings.includes('bank_missing'));
assert.ok(invalidRes[0].warnings.includes('amount_zero_or_invalid'));
assert.strictEqual(invalidRes[0].selected, false);
assert.strictEqual(formatAiWarningLabel('possible_duplicate_existing').length > 0, true);

const modalSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingRepassAiModal.tsx'),
  'utf8'
);
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(modalSrc), 'Purple Ban violado em OutsourcingRepassAiModal.tsx!');

console.log('\n✅ TODOS OS 10 CENÁRIOS DE REPASSES COM IA PASSARAM COM SUCESSO!');
