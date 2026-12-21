const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('=== TESTES UNITÁRIOS: FATURAMENTO OS DZM (NFS-e) & DATA DE REGISTRO CR ===\n');

const plain = (v) => JSON.parse(JSON.stringify(v));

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

function loadNfseModule() {
  const makeGlobals = (reqFn) => ({
    require: reqFn,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Set,
    RegExp,
    Error,
  });

  const repassAiCode = transpileTsFile('src/services/outsourcing-repass-ai.service.ts');
  const repassAiMod = { exports: {} };
  vm.runInNewContext(repassAiCode, {
    module: repassAiMod,
    exports: repassAiMod.exports,
    ...makeGlobals((req) => (req === '@/types/outsourcing' ? {} : require(req))),
  });

  const payableCode = transpileTsFile('src/services/outsourcing-omie-payable.service.ts');
  const payableMod = { exports: {} };
  vm.runInNewContext(payableCode, {
    module: payableMod,
    exports: payableMod.exports,
    ...makeGlobals((req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-repass-ai.service') return repassAiMod.exports;
      return require(req);
    }),
  });

  const dzmOsCode = transpileTsFile('src/services/outsourcing-dzm-os.service.ts');
  const dzmOsMod = { exports: {} };
  vm.runInNewContext(dzmOsCode, {
    module: dzmOsMod,
    exports: dzmOsMod.exports,
    ...makeGlobals((req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-omie-payable.service') return payableMod.exports;
      return require(req);
    }),
  });

  const nfseCode = transpileTsFile('src/services/outsourcing-dzm-nfse.service.ts');
  const nfseMod = { exports: {} };
  vm.runInNewContext(nfseCode, {
    module: nfseMod,
    exports: nfseMod.exports,
    ...makeGlobals((req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-dzm-os.service') return dzmOsMod.exports;
      if (req === '@/services/outsourcing-omie-payable.service') return payableMod.exports;
      return require(req);
    }),
  });

  return nfseMod.exports;
}

const svc = loadNfseModule();
const {
  extractDzmOsSummary,
  resolveDefaultNfseDataRegistroIso,
  buildDzmValidarOsPayload,
  buildDzmFaturarOsPayload,
  parseDzmStatusOsNfseInfo,
  findContasReceberForOs,
  buildAlterarContaReceberDataRegistroPayloads,
} = svc;

// 1. extractDzmOsSummary aceita MAR BRASIL ativa e detecta ciclo da competência
console.log('1. Validando extractDzmOsSummary (MAR BRASIL + match ciclo)...');
const os64 = extractDzmOsSummary(
  {
    Cabecalho: {
      nCodOS: 11792996655,
      cNumOS: '64',
      cCodIntOS: 'OS18CFC53D43830B9650',
      cEtapa: '50',
      nCodCli: 11340982748,
      nValorTotal: 67435.92,
      dDtPrevisao: '21/12/2026',
    },
    InformacoesAdicionais: {
      nCodCC: 11336184940,
      nCodProj: 11354705374,
      cCodCateg: '1.01.99',
      dDataRps: '30/11/2026',
    },
    InfoCadastro: { cFaturada: 'N', cCancelada: 'N' },
    ServicosPrestados: [{ cDescServ: 'Prestação de Serviços referente ao ciclo 11/2026|...' }],
    Parcelas: [{ dDtVenc: '26/12/2026' }],
    Departamentos: [{ cCodDepto: '11354703187', nPerc: 100, nValor: 67435.92, nValorFixo: 'N' }],
  },
  '2026-11'
);
assert.strictEqual(os64.codigoOsOmie, 11792996655);
assert.strictEqual(os64.numeroOsOmie, '64');
assert.strictEqual(os64.faturada, false);
assert.strictEqual(os64.matchesCompetencia, true);
assert.strictEqual(os64.dataCompetenciaRps, '30/11/2026');
assert.strictEqual(os64.departamentoCodigo, '11354703187');

// 2. Ignora outro cliente e OS cancelada
console.log('2. Validando filtro de cliente diferente e OS cancelada...');
assert.strictEqual(
  extractDzmOsSummary({ Cabecalho: { nCodOS: 1, nCodCli: 999999 }, InfoCadastro: { cCancelada: 'N' } }, '2026-11'),
  null
);
assert.strictEqual(
  extractDzmOsSummary({ Cabecalho: { nCodOS: 2, nCodCli: 11340982748 }, InfoCadastro: { cCancelada: 'S' } }, '2026-11'),
  null
);

// 3. resolveDefaultNfseDataRegistroIso
console.log('3. Validando resolveDefaultNfseDataRegistroIso...');
assert.strictEqual(resolveDefaultNfseDataRegistroIso('2026-11', '25/11/2026'), '2026-11-25');
assert.strictEqual(resolveDefaultNfseDataRegistroIso('2026-11', ''), '2026-11-30');
assert.strictEqual(resolveDefaultNfseDataRegistroIso('2026-02', null), '2026-02-28');

// 4. ValidarOS / FaturarOS payloads
console.log('4. Validando payloads ValidarOS e FaturarOS...');
assert.deepStrictEqual(plain(buildDzmValidarOsPayload({ codigoOsOmie: 11792996655, codigoIntegracaoOs: 'OS123' })), {
  nCodOS: 11792996655,
});
assert.deepStrictEqual(plain(buildDzmFaturarOsPayload({ codigoIntegracaoOs: 'OS123' })), {
  cCodIntOS: 'OS123',
});
assert.throws(() => buildDzmValidarOsPayload({}));
assert.throws(() => buildDzmFaturarOsPayload({ codigoOsOmie: 0 }));

// 5. parseDzmStatusOsNfseInfo
console.log('5. Validando parseDzmStatusOsNfseInfo...');
const parsedStatus = plain(
  parseDzmStatusOsNfseInfo({
    cFaturada: 'S',
    cCancelada: 'N',
    cEtapa: '60',
    ListaRpsNfse: [
      {
        nNfse: '0000000000001',
        nRps: '52',
        cStatusRps: '004',
        cUrlNfse: 'https://nfse.gov.br/1',
        cUrlPdfDest: 'https://cdn.omie.com.br/danfse.pdf',
        mensagens: [{ cDescricao: 'A NFS-e 0000000000001 foi gerada com sucesso.' }],
      },
    ],
  })
);
assert.strictEqual(parsedStatus.faturada, true);
assert.strictEqual(parsedStatus.numeroNfse, '0000000000001');
assert.strictEqual(parsedStatus.numeroRps, '52');
assert.strictEqual(parsedStatus.urlPdfNfse, 'https://cdn.omie.com.br/danfse.pdf');
assert.deepStrictEqual(parsedStatus.mensagensPrefeitura, ['A NFS-e 0000000000001 foi gerada com sucesso.']);

// 6. findContasReceberForOs prioriza nCodOS, usa fallback NFS+numero_pedido e ignora CANCELADO
console.log('6. Validando findContasReceberForOs...');
const crList = [
  { codigo_lancamento_omie: 100, nCodOS: 555, status_titulo: 'CANCELADO', numero_documento: 'RPS 1' },
  { codigo_lancamento_omie: 200, nCodOS: 555, status_titulo: 'A VENCER', numero_documento: 'RPS 2' },
  { codigo_lancamento_omie: 300, nCodOS: 0, codigo_tipo_documento: 'NFS', numero_pedido: '64', status_titulo: 'A VENCER' },
];
assert.strictEqual(findContasReceberForOs(crList, 555, '59').codigo_lancamento_omie, 200);
assert.strictEqual(findContasReceberForOs(crList, 999, '64').codigo_lancamento_omie, 300);
assert.strictEqual(findContasReceberForOs(crList, 999, '77'), null);

// 7. buildAlterarContaReceberDataRegistroPayloads (data_registro + projeto/departamento quando ausentes, sem baixa)
console.log('7. Validando payloads AlterarContaReceber (data_registro + projeto + departamento)...');
const crPayloadsMissing = plain(
  buildAlterarContaReceberDataRegistroPayloads(
    {
      codigo_lancamento_omie: 11772412314,
      codigo_cliente_fornecedor: 11340982748,
      data_vencimento: '26/12/2026',
      valor_documento: 67435.92,
      data_previsao: '26/12/2026',
      id_conta_corrente: 11336184940,
      codigo_categoria: '1.01.99',
    },
    '2026-11-30'
  )
);
assert.strictEqual(crPayloadsMissing.dataRegistroBr, '30/11/2026');
assert.strictEqual(crPayloadsMissing.targetProjectId, 11354705374);
assert.strictEqual(crPayloadsMissing.targetDepartmentCode, '11354703187');
assert.deepStrictEqual(crPayloadsMissing.minimalPayload, {
  codigo_lancamento_omie: 11772412314,
  data_registro: '30/11/2026',
  codigo_projeto: 11354705374,
  distribuicao: [{ cCodDep: '11354703187', nPerDep: 100, nValDep: 67435.92 }],
});
assert.strictEqual(crPayloadsMissing.fullFallbackPayload.codigo_projeto, 11354705374);
assert.strictEqual(crPayloadsMissing.fullFallbackPayload.baixar_documento, undefined);
assert.strictEqual(crPayloadsMissing.fullFallbackPayload.recebimento, undefined);
assert.deepStrictEqual(crPayloadsMissing.dateOnlyPayload, {
  codigo_lancamento_omie: 11772412314,
  data_registro: '30/11/2026',
});

// Quando projeto e departamento já existem no CR, preserva sem sobrescrever
const crPayloadsExisting = plain(
  buildAlterarContaReceberDataRegistroPayloads(
    {
      codigo_lancamento_omie: 11793016803,
      codigo_cliente_fornecedor: 11340982748,
      data_vencimento: '26/12/2026',
      valor_documento: 67435.92,
      codigo_projeto: 11354705374,
      distribuicao: [{ cCodDep: '11354703187', nPerDep: 100, nValDep: 67435.92 }],
    },
    '2026-11-30'
  )
);
assert.strictEqual(crPayloadsExisting.targetProjectId, null);
assert.strictEqual(crPayloadsExisting.targetDepartmentCode, null);
assert.deepStrictEqual(crPayloadsExisting.minimalPayload, {
  codigo_lancamento_omie: 11793016803,
  data_registro: '30/11/2026',
});
assert.throws(() => buildAlterarContaReceberDataRegistroPayloads({}, '2026-11-30'));

// 8. Segurança fiscal na rota invoice: ValidarOS + FaturarOS + StatusOS + AlterarContaReceber, SEM LancarRecebimento
console.log('8. Validando segurança fiscal da rota dzm-os/invoice/route.ts...');
const routeSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/app/api/terceirizacao/dzm-os/invoice/route.ts'),
  'utf8'
);
assert.ok(routeSrc.includes("'ValidarOS'"), 'Rota deve chamar ValidarOS!');
assert.ok(routeSrc.includes("'FaturarOS'"), 'Rota deve chamar FaturarOS!');
assert.ok(routeSrc.includes("'StatusOS'"), 'Rota deve chamar StatusOS!');
assert.ok(routeSrc.includes("'AlterarContaReceber'"), 'Rota deve chamar AlterarContaReceber!');
assert.ok(
  !routeSrc.includes("'LancarRecebimento'") && !routeSrc.includes('"LancarRecebimento"'),
  'Rota NÃO deve chamar LancarRecebimento nesta etapa!'
);

// 9. Purple Ban + confirmação fiscal + rótulo Data de Registro no modal
console.log('9. Validando Purple Ban e salvaguardas em OutsourcingDzmNfseModal.tsx...');
const modalSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingDzmNfseModal.tsx'),
  'utf8'
);
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(modalSrc), 'Purple Ban violado em OutsourcingDzmNfseModal.tsx!');
assert.ok(modalSrc.includes('confirmFiscal'), 'Modal deve exigir checkbox de confirmação fiscal!');
assert.ok(modalSrc.includes('Data de Registro'), 'Modal deve exibir rótulo Data de Registro!');

// 10. Rota de criação de OS continua estritamente sem FaturarOS
console.log('10. Validando que dzm-os/route.ts continua sem FaturarOS...');
const createRouteSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/app/api/terceirizacao/dzm-os/route.ts'),
  'utf8'
);
assert.ok(!createRouteSrc.includes("'FaturarOS'"), 'Rota de criação da OS deve permanecer isolada!');

console.log('\n✅ TODOS OS 10 CENÁRIOS DO FATURAMENTO OS DZM (NFS-e) PASSARAM COM SUCESSO!');
