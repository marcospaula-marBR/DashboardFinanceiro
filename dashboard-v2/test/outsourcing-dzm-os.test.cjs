const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('=== TESTES UNITÁRIOS: ORDEM DE SERVIÇO DZM → MAR BRASIL ===\n');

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

function loadDzmOsModule() {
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

  const dzmCode = transpileTsFile('src/services/outsourcing-dzm-os.service.ts');
  const dzmMod = { exports: {} };
  vm.runInNewContext(dzmCode, {
    module: dzmMod,
    exports: dzmMod.exports,
    ...makeGlobals((req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-omie-payable.service') return payableMod.exports;
      return require(req);
    }),
  });

  return dzmMod.exports;
}

const svc = loadDzmOsModule();
const {
  DZM_MARBRASIL_CLIENT_ID,
  DZM_DEFAULT_SERVICE_ID,
  DZM_DEFAULT_REVENUE_CATEGORY_CODE,
  DZM_DEFAULT_ACCOUNT_ID,
  DZM_DEFAULT_PROJECT_ID,
  DZM_DEFAULT_DEPARTMENT_CODE,
  DZM_DEFAULT_MUNICIPAL_SERVICE_CODE,
  buildDzmOsServiceDescription,
  generateDzmOsIntegrationId,
  findDefaultDzmCaixinhaAccount,
  findDefaultDzmProject,
  findDefaultDzmDepartment,
  addDaysToIso,
  buildDzmIncluirOsPayload,
} = svc;

// 1. Descrição padrão OS #59 (ordenada cronologicamente e separada por |)
console.log('1. Validando descrição padrão OS #59...');
const desc = buildDzmOsServiceDescription('2026-10', [
  { date: '2026-11-12', amount: 43000 },
  { date: '2026-10-02', amount: 5400 },
  { date: '2026-10-13', amount: 0 }, // ignorado
]);
assert.ok(desc.startsWith('Prestação de Serviços referente ao ciclo 10/2026|'));
assert.ok(desc.indexOf('02/10/2026') < desc.indexOf('12/11/2026'));
assert.ok(desc.includes('Prestação de Serviços Diversos - Data: 02/10/2026'));
assert.ok(desc.includes('43.000,00'));
assert.ok(!desc.includes('13/10/2026'));

// 2. Payload IncluirOS completo
console.log('2. Validando payload completo IncluirOS (DZM → Mar Brasil / Caixinha)...');
const payload = buildDzmIncluirOsPayload({
  competencia: '2026-10',
  valorTotal: 48400,
  dataPrevisao: '2026-12-21',
  dataVencimento: '2026-12-26',
  descricaoServico: desc,
  clientRequestId: 'os-req-1',
});
assert.strictEqual(payload.Cabecalho.nCodCli, DZM_MARBRASIL_CLIENT_ID);
assert.strictEqual(payload.Cabecalho.cEtapa, '50');
assert.strictEqual(payload.Cabecalho.dDtPrevisao, '21/12/2026');
assert.strictEqual(payload.Cabecalho.cCodIntOS.length, 20);
assert.ok(payload.Cabecalho.cCodIntOS.startsWith('OS'));
assert.strictEqual(payload.InformacoesAdicionais.cCodCateg, DZM_DEFAULT_REVENUE_CATEGORY_CODE);
assert.strictEqual(payload.InformacoesAdicionais.nCodCC, DZM_DEFAULT_ACCOUNT_ID);
assert.strictEqual(payload.InformacoesAdicionais.nCodProj, DZM_DEFAULT_PROJECT_ID);
assert.strictEqual(payload.InformacoesAdicionais.dDataRps, '31/10/2026');
assert.deepStrictEqual(plain(payload.Departamentos), [
  { cCodDepto: DZM_DEFAULT_DEPARTMENT_CODE, nPerc: 100, nValor: 48400, nValorFixo: 'N' },
]);
assert.strictEqual(payload.ServicosPrestados[0].nCodServico, DZM_DEFAULT_SERVICE_ID);
assert.strictEqual(payload.ServicosPrestados[0].cCodServMun, DZM_DEFAULT_MUNICIPAL_SERVICE_CODE);
assert.strictEqual(payload.ServicosPrestados[0].cCodServLC116, '17.02');
assert.strictEqual(payload.ServicosPrestados[0].nValUnit, 48400);
assert.strictEqual(payload.ServicosPrestados[0].cRetemISS, 'N');
assert.deepStrictEqual(plain(payload.Parcelas), [
  { nParcela: 1, dDtVenc: '26/12/2026', nValor: 48400, nPercentual: 100 },
]);

// 3. Etapa 10 vs 50
console.log('3. Validando etapa 10 opcional...');
const p10 = buildDzmIncluirOsPayload({
  competencia: '2026-10',
  valorTotal: 1000,
  dataPrevisao: '2026-12-21',
  dataVencimento: '2026-12-26',
  etapa: '10',
  descricaoServico: 'Teste etapa 10',
});
assert.strictEqual(p10.Cabecalho.cEtapa, '10');

// 4. Rejeição de valores zerados, negativos e descrição vazia
console.log('4. Validando rejeição de entradas inválidas...');
for (const bad of [0, -50, NaN]) {
  assert.throws(() =>
    buildDzmIncluirOsPayload({
      competencia: '2026-10',
      valorTotal: bad,
      dataPrevisao: '2026-12-21',
      dataVencimento: '2026-12-26',
      descricaoServico: 'Ok',
    })
  );
}
assert.throws(() =>
  buildDzmIncluirOsPayload({
    competencia: '2026-10',
    valorTotal: 100,
    dataPrevisao: '2026-12-21',
    dataVencimento: '2026-12-26',
    descricaoServico: '   ',
  })
);

// 5. Idempotência de 20 caracteres
console.log('5. Validando idempotência de cCodIntOS...');
const id1 = generateDzmOsIntegrationId({ competencia: '2026-10', valorTotal: 5000, clientRequestId: 'abc' });
const id2 = generateDzmOsIntegrationId({ competencia: '2026-10', valorTotal: 5000, clientRequestId: 'abc' });
const id3 = generateDzmOsIntegrationId({ competencia: '2026-10', valorTotal: 5000, clientRequestId: 'xyz' });
assert.strictEqual(id1, id2);
assert.notStrictEqual(id1, id3);
assert.ok(/^OS[0-9A-F]{18}$/.test(id1));

// 6. Localização de conta Caixinha (11336184940)
console.log('6. Validando localização automática de Caixinha (11336184940)...');
assert.strictEqual(
  findDefaultDzmCaixinhaAccount([
    { nCodCC: 11336185283, descricao: 'Omie.CASH', tipo: 'CC' },
    { nCodCC: 11336184940, descricao: 'Caixinha', tipo: 'CX' },
  ]).nCodCC,
  11336184940
);
assert.strictEqual(
  findDefaultDzmCaixinhaAccount([{ nCodCC: 555, descricao: 'Caixinha Matriz', tipo: 'CX' }]).nCodCC,
  555
);

// 7. addDaysToIso timezone-safe
console.log('7. Validando soma de dias timezone-safe...');
assert.strictEqual(addDaysToIso('2026-12-29', 5), '2027-01-03');
assert.strictEqual(addDaysToIso('2024-02-27', 2), '2024-02-29');

// 8. Descrição com lista vazia retorna apenas cabeçalho
console.log('8. Validando descrição com lista vazia...');
assert.strictEqual(
  buildDzmOsServiceDescription('2026-11', []),
  'Prestação de Serviços referente ao ciclo 11/2026'
);

// 9. Segurança fiscal: rota dzm-os NÃO chama FaturarOS nem LancarRecebimento
console.log('9. Validando que a rota dzm-os NÃO executa FaturarOS nem LancarRecebimento...');
const routeSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/app/api/terceirizacao/dzm-os/route.ts'),
  'utf8'
);
assert.ok(routeSrc.includes("call: 'IncluirOS'"), 'Rota deve chamar IncluirOS!');
assert.ok(!routeSrc.includes("'FaturarOS'") && !routeSrc.includes('"FaturarOS"'), 'Rota NÃO deve chamar FaturarOS nesta etapa!');
assert.ok(!routeSrc.includes("'LancarRecebimento'") && !routeSrc.includes('"LancarRecebimento"'), 'Rota NÃO deve chamar LancarRecebimento nesta etapa!');

// 10. Purple Ban em OutsourcingDzmOsModal.tsx
console.log('10. Validando Purple Ban em OutsourcingDzmOsModal.tsx...');
const modalSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingDzmOsModal.tsx'),
  'utf8'
);
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(modalSrc), 'Purple Ban violado em OutsourcingDzmOsModal.tsx!');

// 11. Data de Competência (dDataRps) explícita, meses < 31 dias e projeto customizado
console.log('11. Validando dataCompetencia (dDataRps) e codigoProjeto...');
const pExplicit = buildDzmIncluirOsPayload({
  competencia: '2026-11',
  valorTotal: 2500,
  dataCompetencia: '2026-11-25',
  dataPrevisao: '2026-12-21',
  dataVencimento: '2026-12-26',
  codigoProjeto: 999999,
  codigoDepartamento: '888888',
  descricaoServico: 'Teste explícito',
});
assert.strictEqual(pExplicit.InformacoesAdicionais.dDataRps, '25/11/2026');
assert.strictEqual(pExplicit.InformacoesAdicionais.nCodProj, 999999);
assert.strictEqual(pExplicit.Departamentos[0].cCodDepto, '888888');

const pNov = buildDzmIncluirOsPayload({
  competencia: '2026-11',
  valorTotal: 2500,
  dataPrevisao: '2026-12-21',
  dataVencimento: '2026-12-26',
  descricaoServico: 'Teste Nov 30 dias',
});
assert.strictEqual(pNov.InformacoesAdicionais.dDataRps, '30/11/2026');
assert.strictEqual(pNov.InformacoesAdicionais.nCodProj, 11354705374);

const pFeb = buildDzmIncluirOsPayload({
  competencia: '2026-02',
  valorTotal: 2500,
  dataPrevisao: '2026-03-05',
  dataVencimento: '2026-03-10',
  descricaoServico: 'Teste Fev 28 dias',
});
assert.strictEqual(pFeb.InformacoesAdicionais.dDataRps, '28/02/2026');

// 12. findDefaultDzmProject
console.log('12. Validando localização automática de DZM - Terceirização (11354705374)...');
assert.strictEqual(
  findDefaultDzmProject([
    { codigo: 11444864223, descricao: 'Ybox - Terceirização' },
    { codigo: 11354705374, descricao: 'DZM - Terceirização' },
  ]).codigo,
  11354705374
);
assert.strictEqual(
  findDefaultDzmProject([
    { codigo: 11444864223, descricao: 'Ybox - Terceirização' },
    { codigo: 777, descricao: 'DZM - Terceirização Matriz' },
  ]).codigo,
  777
);
assert.strictEqual(
  findDefaultDzmProject([{ codigo: 11444864223, descricao: 'Ybox - Terceirização' }]),
  null
);
assert.strictEqual(findDefaultDzmProject([]), null);

// 13. findDefaultDzmDepartment
console.log('13. Validando localização automática de DZM - Terceirização (11354703187)...');
assert.strictEqual(
  findDefaultDzmDepartment([
    { codigo: '11444863814', descricao: 'Ybox - Terceirização' },
    { codigo: '11354703187', descricao: 'DZM - Terceirização' },
  ]).codigo,
  '11354703187'
);
assert.strictEqual(
  findDefaultDzmDepartment([
    { codigo: '11444863814', descricao: 'Ybox - Terceirização' },
    { codigo: '444', descricao: 'DZM - Terceirização Matriz' },
  ]).codigo,
  '444'
);
assert.strictEqual(
  findDefaultDzmDepartment([{ codigo: '11444863814', descricao: 'Ybox - Terceirização' }]),
  null
);
assert.strictEqual(findDefaultDzmDepartment([]), null);

console.log('\n✅ TODOS OS 13 CENÁRIOS DA OS DZM → MAR BRASIL PASSARAM COM SUCESSO!');
