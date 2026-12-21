const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('=== TESTES UNITÁRIOS: LANÇAMENTO DE SALDO NO OMIE (MAR BRASIL) ===\n');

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

function loadOmiePayableModule() {
  const repassAiCode = transpileTsFile('src/services/outsourcing-repass-ai.service.ts');
  const repassAiMod = { exports: {} };
  vm.runInNewContext(repassAiCode, {
    module: repassAiMod,
    exports: repassAiMod.exports,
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
    Error,
  });

  const code = transpileTsFile('src/services/outsourcing-omie-payable.service.ts');
  const mod = { exports: {} };
  vm.runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    require: (req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-repass-ai.service') return repassAiMod.exports;
      return require(req);
    },
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    RegExp,
    Error,
  });
  return mod.exports;
}

const omieSvc = loadOmiePayableModule();
const {
  OUTSOURCING_OMIE_COMPANY,
  OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME,
  OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ,
  OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
  formatIsoDateToOmieBr,
  getCompetenceLastDayIso,
  generateOutsourcingOmieIntegrationId,
  findTargetOmieCategory,
  findDefaultDzmSupplier,
  findDefaultOutsourcingAccount,
  findDefaultOutsourcingProject,
  buildDefaultOutsourcingOmieDocNumber,
  buildDefaultOutsourcingOmieObservation,
  buildOutsourcingOmieContaPagarPayload,
  buildRepassLineFromOmiePayableReceipt,
} = omieSvc;

// 1. Caso padrão: payload IncluirContaPagar completo
console.log('1. Validando payload padrão completo (Mar Brasil / DZM / Omie.CASH / Climatização B2G)...');
assert.strictEqual(OUTSOURCING_OMIE_COMPANY, 'Mar Brasil');
assert.strictEqual(OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME, 'Terceirização de Mão de Obra');
assert.strictEqual(OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ, '46394311000183');
assert.strictEqual(OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID, 7654276943);
assert.strictEqual(OUTSOURCING_OMIE_DEFAULT_PROJECT_ID, 7666486754);

const payload = buildOutsourcingOmieContaPagarPayload({
  competencia: '2026-11',
  valorDocumento: 15432.89,
  codigoClienteFornecedor: 998877,
  codigoCategoria: '2.04.10',
  dataVencimento: '2026-12-28',
  dataEmissao: '2026-12-21',
  dataEntrada: '2026-11-30',
  idContaCorrente: 7654276943,
  codigoProjeto: 7666486754,
  codigoDepartamento: '101',
  numeroDocumento: 'TERC-11-2026',
  observacao: 'Saldo remanescente nov/2026',
  clientRequestId: 'req-abc-123',
});
assert.strictEqual(payload.codigo_lancamento_integracao.length, 20);
assert.ok(payload.codigo_lancamento_integracao.startsWith('TC'));
assert.strictEqual(payload.codigo_cliente_fornecedor, 998877);
assert.strictEqual(payload.codigo_categoria, '2.04.10');
assert.strictEqual(payload.valor_documento, 15432.89);
assert.strictEqual(payload.data_vencimento, '28/12/2026');
assert.strictEqual(payload.data_previsao, '28/12/2026');
assert.strictEqual(payload.data_emissao, '21/12/2026');
assert.strictEqual(payload.data_entrada, '30/11/2026');
assert.strictEqual(payload.id_conta_corrente, 7654276943);
assert.strictEqual(payload.codigo_projeto, 7666486754);
assert.deepStrictEqual(plain(payload.distribuicao), [{ cCodDep: '101', nPerDep: 100 }]);

// 2. Caso vazio / obrigatórios ausentes
console.log('2. Validando rejeição de campos obrigatórios ausentes...');
assert.throws(() =>
  buildOutsourcingOmieContaPagarPayload({
    competencia: '2026-11',
    valorDocumento: 100,
    codigoClienteFornecedor: 0,
    codigoCategoria: '2.04.10',
    dataVencimento: '2026-12-28',
    dataEmissao: '2026-12-21',
  })
);
assert.throws(() =>
  buildOutsourcingOmieContaPagarPayload({
    competencia: '2026-11',
    valorDocumento: 100,
    codigoClienteFornecedor: 123,
    codigoCategoria: '   ',
    dataVencimento: '2026-12-28',
    dataEmissao: '2026-12-21',
  })
);
assert.throws(() =>
  buildOutsourcingOmieContaPagarPayload({
    competencia: '2026-11',
    valorDocumento: 100,
    codigoClienteFornecedor: 123,
    codigoCategoria: '2.04.10',
    dataVencimento: '',
    dataEmissao: '2026-12-21',
  })
);

// 3. Valores zerados e negativos
console.log('3. Validando rejeição de valores zerados, negativos ou NaN...');
for (const badVal of [0, -100, NaN, Infinity]) {
  assert.throws(() =>
    buildOutsourcingOmieContaPagarPayload({
      competencia: '2026-11',
      valorDocumento: badVal,
      codigoClienteFornecedor: 123,
      codigoCategoria: '2.04.10',
      dataVencimento: '2026-12-28',
      dataEmissao: '2026-12-21',
    })
  );
}

// 4. Arredondamento exato e idempotência do ID de integração
console.log('4. Validando arredondamento (2 casas) e idempotência de 20 chars...');
const rounded = buildOutsourcingOmieContaPagarPayload({
  competencia: '2026-11',
  valorDocumento: 1000.129,
  codigoClienteFornecedor: 123,
  codigoCategoria: '2.04.10',
  dataVencimento: '2026-12-28',
  dataEmissao: '2026-12-21',
  clientRequestId: 'req-1',
});
assert.strictEqual(rounded.valor_documento, 1000.13);

const idA = generateOutsourcingOmieIntegrationId({ competencia: '2026-11', valorDocumento: 5000, clientRequestId: 'same' });
const idB = generateOutsourcingOmieIntegrationId({ competencia: '2026-11', valorDocumento: 5000, clientRequestId: 'same' });
const idC = generateOutsourcingOmieIntegrationId({ competencia: '2026-11', valorDocumento: 5000, clientRequestId: 'other' });
assert.strictEqual(idA, idB);
assert.notStrictEqual(idA, idC);
assert.strictEqual(idA.length, 20);
assert.ok(/^TC[0-9A-F]{18}$/.test(idA));

// 5. Datas timezone-safe e último dia da competência (incl. bissexto)
console.log('5. Validando formatação timezone-safe de datas e último dia da competência...');
assert.strictEqual(formatIsoDateToOmieBr('2026-12-01'), '01/12/2026');
assert.strictEqual(formatIsoDateToOmieBr('2026-11-30T00:00:00Z'), '30/11/2026');
assert.strictEqual(formatIsoDateToOmieBr('15/11/2026'), '15/11/2026');
assert.throws(() => formatIsoDateToOmieBr('2026-02-31'));
assert.strictEqual(getCompetenceLastDayIso('2024-02'), '2024-02-29');
assert.strictEqual(getCompetenceLastDayIso('2026-02'), '2026-02-28');
assert.strictEqual(getCompetenceLastDayIso('2026-11'), '2026-11-30');
assert.strictEqual(getCompetenceLastDayIso('2026-12'), '2026-12-31');

// 6. Localização da categoria "Terceirização de Mão de Obra"
console.log('6. Validando localização automática da categoria...');
const catList = [
  { codigo: '2.01.01', descricao: 'Salários e Ordenados' },
  { codigo: '2.04.99', descricao: 'Terceirizacao de Mao de Obra' },
  { codigo: '2.04.01', descricao: 'Terceirização de Serviços TI' },
];
assert.strictEqual(findTargetOmieCategory(catList).codigo, '2.04.99');
assert.strictEqual(
  findTargetOmieCategory([{ codigo: '2.05.01', descricao: 'Custos c/ Terceirização Geral' }]).codigo,
  '2.05.01'
);
assert.strictEqual(findTargetOmieCategory([{ codigo: '2.01.01', descricao: 'Energia' }]), null);

// 7. Localização do fornecedor D.Z.M LTDA (CNPJ prioridade)
console.log('7. Validando localização automática do fornecedor D.Z.M LTDA...');
const supList = [
  { codigo_cliente_omie: 10, razao_social: 'DZM SERVICOS LTDA', nome_fantasia: 'DZM', cnpj_cpf: '11.111.111/0001-11' },
  { codigo_cliente_omie: 20, razao_social: 'D.Z.M LTDA', nome_fantasia: 'DZM OFICIAL', cnpj_cpf: '46.394.311/0001-83' },
];
assert.strictEqual(findDefaultDzmSupplier(supList).codigo_cliente_omie, 20);
assert.strictEqual(
  findDefaultDzmSupplier([{ codigo_cliente_omie: 30, razao_social: 'D.Z.M. Serviços', nome_fantasia: '' }]).codigo_cliente_omie,
  30
);
assert.strictEqual(findDefaultDzmSupplier([]), null);

// 8. Localização da conta padrão Omie.CASH, projeto Climatização B2G e omissão de opcionais
console.log('8. Validando conta padrão (7654276943 Omie.CASH), projeto Climatização B2G (7666486754) e opcionais vazios...');
const accList = [
  { nCodCC: 7854729147, descricao: 'Terceirização DZM', tipo: 'AD' },
  { nCodCC: 7654276943, descricao: 'Omie.CASH', tipo: 'CC' },
];
assert.strictEqual(findDefaultOutsourcingAccount(accList).nCodCC, 7654276943);
assert.strictEqual(
  findDefaultOutsourcingAccount([{ nCodCC: 123, descricao: 'Omie.CASH Secundário', tipo: 'CC' }]).nCodCC,
  123
);
assert.strictEqual(
  findDefaultOutsourcingProject([
    { codigo: 111, descricao: 'Climatização B2B' },
    { codigo: 7666486754, descricao: 'Climatização B2G' },
  ]).codigo,
  7666486754
);
assert.strictEqual(
  findDefaultOutsourcingProject([{ codigo: 222, descricao: 'Climatizacao B2G Novo' }]).codigo,
  222
);

const minimalPayload = buildOutsourcingOmieContaPagarPayload({
  competencia: '2026-11',
  valorDocumento: 8500,
  codigoClienteFornecedor: 20,
  codigoCategoria: '2.04.99',
  dataVencimento: '2026-12-28',
  dataEmissao: '2026-12-21',
});
assert.strictEqual('id_conta_corrente' in minimalPayload, false);
assert.strictEqual('distribuicao' in minimalPayload, false);
assert.strictEqual(minimalPayload.data_entrada, '21/12/2026');

// 9. Truncamento seguro e texto executivo padrão
console.log('9. Validando truncamento de documento (20), observação (500) e texto padrão...');
assert.strictEqual(buildDefaultOutsourcingOmieDocNumber('2026-11'), 'TERC-11-2026');
const defaultObs = buildDefaultOutsourcingOmieObservation({
  competencia: '2026-11',
  totalApuradoBruto: 100000,
  totalRepassado: 75000,
  saldoRemanescente: 25000,
  rowsCount: 18,
});
assert.ok(defaultObs.includes('11/2026'));
assert.ok(defaultObs.includes('18'));
assert.ok(defaultObs.length <= 500);

const longPayload = buildOutsourcingOmieContaPagarPayload({
  competencia: '2026-11',
  valorDocumento: 500,
  codigoClienteFornecedor: 20,
  codigoCategoria: '2.04.99',
  dataVencimento: '2026-12-28',
  dataEmissao: '2026-12-21',
  numeroDocumento: 'DOCUMENTO-MUITO-LONGO-EXCEDENDO-VINTE-CARACTERES',
  observacao: 'X'.repeat(650),
});
assert.strictEqual(longPayload.numero_documento.length, 20);
assert.strictEqual(longPayload.observacao.length, 500);

// 10. Conversão recibo -> RepassLine, auto-inserção, botão disabled e Purple Ban
console.log('10. Validando buildRepassLineFromOmiePayableReceipt, auto-inserção, disabled e Purple Ban...');
const realRepass = buildRepassLineFromOmiePayableReceipt({
  simulated: false,
  codigoLancamentoOmie: 123456,
  codigoLancamentoIntegracao: 'TC000000000000000001',
  valorDocumento: 4321.55,
  dataVencimento: '28/12/2026',
  numeroDocumento: 'TERC-11-2026',
  empresa: 'Mar Brasil',
  categoriaCodigo: '2.01.97',
  categoriaDescricao: 'Terceirização de Mão de Obra',
  fornecedorCodigo: 20,
  fornecedorNome: 'D.Z.M LTDA',
  contaCorrenteId: 7654276943,
  contaCorrenteDescricao: 'Omie.CASH',
  projetoCodigo: 7666486754,
  projetoNome: 'Climatização B2G',
  createdAt: '2026-12-21T14:00:00Z',
});
assert.strictEqual(realRepass.date, '2026-12-28');
assert.strictEqual(realRepass.bank, 'Omie.Cash');
assert.strictEqual(realRepass.amount, 4321.55);
assert.ok(realRepass.notes.includes('[Omie #123456]'));

const simRepass = buildRepassLineFromOmiePayableReceipt({
  simulated: true,
  codigoLancamentoOmie: null,
  codigoLancamentoIntegracao: 'TC000000000000000002',
  valorDocumento: 500,
  dataVencimento: '21/12/2026',
  numeroDocumento: 'TERC-11-2026',
  empresa: 'Mar Brasil',
  categoriaCodigo: '2.01.97',
  categoriaDescricao: 'Terceirização de Mão de Obra',
  fornecedorCodigo: 20,
  fornecedorNome: 'D.Z.M LTDA',
  contaCorrenteId: null,
  contaCorrenteDescricao: null,
  projetoCodigo: 7666486754,
  projetoNome: 'Climatização B2G',
  createdAt: '2026-12-21T14:00:00Z',
});
assert.ok(simRepass.notes.includes('[Omie SIMULADO]'));
assert.strictEqual(simRepass.bank, 'Omie.Cash');

const modalSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingOmiePayableModal.tsx'),
  'utf8'
);
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(modalSrc), 'Purple Ban violado em OutsourcingOmiePayableModal.tsx!');

const advancesModalSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingOmieAdvancesModal.tsx'),
  'utf8'
);
assert.ok(advancesModalSrc.includes('onLaunchResidualOmie'), 'Atalho de resíduo ausente em OutsourcingOmieAdvancesModal.tsx!');
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(advancesModalSrc), 'Purple Ban violado em OutsourcingOmieAdvancesModal.tsx!');

const workspaceSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingWorkspace.tsx'),
  'utf8'
);
const handlerStart = workspaceSrc.indexOf('const handleOmiePayableSuccess');
assert.ok(handlerStart > -1, 'handleOmiePayableSuccess não encontrado em OutsourcingWorkspace.tsx');
const handlerBlock = workspaceSrc.slice(handlerStart, handlerStart + 2000);
assert.ok(handlerBlock.includes('setRepassLines'), 'handleOmiePayableSuccess deve inserir automaticamente em repassLines!');
assert.ok(handlerBlock.includes('mergeImportedRepasses'), 'handleOmiePayableSuccess deve usar mergeImportedRepasses!');
assert.ok(workspaceSrc.includes('disabled={saldoRemanescente <= 0.005}'), 'Botão Lançar Saldo no Omie deve ficar desabilitado quando saldo <= 0!');

console.log('\n✅ TODOS OS 10 CENÁRIOS DO LANÇAMENTO OMIE (MAR BRASIL) PASSARAM COM SUCESSO!');
