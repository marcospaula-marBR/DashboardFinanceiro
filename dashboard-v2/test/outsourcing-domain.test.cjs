const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const XLSX = require('xlsx');

console.log('=== TESTES UNITÁRIOS: DOMÍNIO INDEPENDENTE DE TERCEIRIZAÇÃO (CLT-ONLY) ===\n');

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

function loadDomainModules() {
  const loansCode = transpileTsFile('src/types/loans.ts');
  const loansMod = { exports: {} };
  vm.runInNewContext(loansCode, {
    module: loansMod,
    exports: loansMod.exports,
    require,
    console,
    Intl,
  });

  const auditCode = transpileTsFile('src/services/outsourcing-audit.service.ts');
  const auditMod = { exports: {} };
  const mockSupabase = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      insert: async () => ({ data: null, error: null }),
    }),
    auth: { getUser: async () => ({ data: { user: null } }) },
  };
  vm.runInNewContext(auditCode, {
    module: auditMod,
    exports: auditMod.exports,
    require: (req) => {
      if (req === '@/lib/supabase') return { supabase: mockSupabase };
      if (req === '@/types/outsourcing') return {};
      return require(req);
    },
    console,
    Intl,
  });

  const serviceCode = transpileTsFile('src/services/outsourcing.service.ts');
  const serviceMod = { exports: {} };
  vm.runInNewContext(serviceCode, {
    module: serviceMod,
    exports: serviceMod.exports,
    require: (req) => {
      if (req === '@/lib/supabase') return { supabase: mockSupabase };
      if (req === '@/services/people-hr.service') return { PeopleHRService: { getEmployeesForPeople: async () => [] } };
      if (req === '@/types/loans') return loansMod.exports;
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-audit.service') return auditMod.exports;
      return require(req);
    },
    console,
    Intl,
  });

  const parserCode = transpileTsFile('src/utils/outsourcingFileParser.ts');
  const parserMod = { exports: {} };
  vm.runInNewContext(parserCode, {
    module: parserMod,
    exports: parserMod.exports,
    require: (req) => {
      if (req === 'xlsx') return XLSX;
      if (req === '@/types/outsourcing') return {};
      return require(req);
    },
    console,
    Intl,
  });

  return {
    audit: auditMod.exports,
    service: serviceMod.exports,
    parser: parserMod.exports,
  };
}

const { audit, service, parser } = loadDomainModules();
const {
  computeOutsourcingRowTotal,
  computeOutsourcingMetrics,
  areOutsourcingConfigsEquivalent,
} = audit;
const {
  isForbiddenPjValue,
  isForbiddenPjEmployee,
  normalizeOutsourcingRowType,
  sanitizeOutsourcingRows,
  buildPeopleMonthlyCostSyncPayloads,
  getCompetenceDateRange,
  computeOutsourcingRemainingBalance,
} = service;
const {
  parseOutsourcingFile,
  buildOutsourcingTemplateWorkbook,
  isForbiddenPjLinkText,
} = parser;

// 1. Caso padrão (CLTs, cálculos líquidos + verbas e métricas)
console.log('1. Validando caso padrão (cálculos CLT e métricas)...');
const cltRow = {
  id: 'emp-1',
  employeeId: 'emp-1',
  name: 'Ana Carolina Souza',
  location: 'Santos',
  employeeType: 'CLT',
  isManual: false,
  valorBruto: 3200,
  valorDesconto: 200,
  valorLiquido: 3000,
  valorBonus: 150,
  valorComissao: 0,
  valorAjudaCusto: 100,
  valorVR: 450,
  valorVT: 220,
  valorSeguro: 15,
  valorFGTS: 256,
  valorGPS: 320,
  valorDecTerceiro: 0,
  valorFerias: 0,
  valorOutros: 0,
  valorEmprestimo: 89,
  customValues: { c_insalubridade: 200 },
};
assert.strictEqual(computeOutsourcingRowTotal(cltRow), 4800);
const stdMetrics = computeOutsourcingMetrics({
  rows: [cltRow],
  repassLines: [{ id: 'r1', date: '2026-11-10', bank: 'Itaú', amount: 5000, notes: '' }],
  taxInputMode: 'rate',
  taxRate: 5,
  taxFixedAmount: 0,
  adminFeeMode: 'rate',
  adminFeeRate: 10,
  adminFeeFixedAmount: 0,
});
assert.strictEqual(stdMetrics.subtotal, 4800);
assert.strictEqual(stdMetrics.calculatedTax, 240);
assert.strictEqual(stdMetrics.calculatedAdminFee, 480);
assert.strictEqual(stdMetrics.totalApuradoBruto, 5520);
assert.strictEqual(stdMetrics.totalRepassado, 5000);
console.log('   OK!');

// 2. Caso vazio
console.log('2. Validando caso vazio...');
const emptyMetrics = computeOutsourcingMetrics({
  rows: [],
  repassLines: [],
  taxInputMode: 'rate',
  taxRate: 5,
  taxFixedAmount: 0,
  adminFeeMode: 'rate',
  adminFeeRate: 10,
  adminFeeFixedAmount: 0,
});
assert.strictEqual(emptyMetrics.rowsCount, 0);
assert.strictEqual(emptyMetrics.subtotal, 0);
assert.strictEqual(emptyMetrics.totalApuradoBruto, 0);
assert.strictEqual(emptyMetrics.totalRepassado, 0);
console.log('   OK!');

// 3. Caso com valores zerados
console.log('3. Validando valores zerados...');
const zeroSanitized = sanitizeOutsourcingRows([
  { id: 'z1', name: 'Zerado CLT', employeeType: 'CLT', valorBruto: 0, valorDesconto: 0 },
]);
assert.strictEqual(zeroSanitized.validRows.length, 1);
assert.strictEqual(computeOutsourcingRowTotal(zeroSanitized.validRows[0]), 0);
console.log('   OK!');

// 4. Caso com valores negativos e entradas inválidas (NaN / undefined)
console.log('4. Validando valores negativos e entradas inválidas...');
const dirtySanitized = sanitizeOutsourcingRows([
  {
    id: 'neg-1',
    name: 'Ajuste Negativo',
    employeeType: 'CLT',
    valorBruto: 1000,
    valorDesconto: 1200,
    valorVR: Number.NaN,
    valorVT: undefined,
  },
]);
assert.strictEqual(dirtySanitized.validRows[0].valorLiquido, -200);
assert.strictEqual(dirtySanitized.validRows[0].valorVR, 0);
assert.strictEqual(dirtySanitized.validRows[0].valorVT, 0);
console.log('   OK!');

// 5. Percentual vs valor absoluto em ISS e Taxa Administrativa
console.log('5. Validando modo percentual vs valor absoluto...');
const fixedMetrics = computeOutsourcingMetrics({
  rows: [cltRow],
  repassLines: [],
  taxInputMode: 'amount',
  taxRate: 13.37,
  taxFixedAmount: 600,
  adminFeeMode: 'amount',
  adminFeeRate: 10,
  adminFeeFixedAmount: 7500,
});
assert.strictEqual(fixedMetrics.calculatedTax, 600);
assert.strictEqual(fixedMetrics.calculatedAdminFee, 7500);
assert.strictEqual(fixedMetrics.totalApuradoBruto, 4800 + 600 + 7500);
console.log('   OK!');

// 6. Múltiplos períodos e equivalência de snapshots
console.log('6. Validando múltiplos períodos e comparação de snapshots...');
const cfgA = {
  taxInputMode: 'rate',
  taxRate: 5,
  taxFixedAmount: 0,
  adminFeeMode: 'rate',
  adminFeeRate: 10,
  adminFeeFixedAmount: 0,
  repassLines: [],
  customColumns: [],
  rows: [cltRow],
  saved_at: '2026-10-15T10:00:00Z',
};
const cfgB = { ...cfgA, saved_at: '2026-11-15T12:00:00Z' };
assert.strictEqual(areOutsourcingConfigsEquivalent(cfgA, cfgB), true);
console.log('   OK!');

// 7. Bloqueio estrito de PJ/MEI em todas as camadas (domínio, cadastro, planilha e modelo)
console.log('7. Validando bloqueio estrito de PJ/MEI...');
for (const forbidden of ['PJ', 'MEI', 'pj-mei', 'PJ-Simples', 'Prestador de Serviços', 'CNPJ', 'LTDA', 'legal_entity']) {
  assert.strictEqual(isForbiddenPjValue(forbidden), true, `Deveria bloquear "${forbidden}"`);
  assert.strictEqual(normalizeOutsourcingRowType(forbidden, true), null, `normalizeOutsourcingRowType deveria retornar null para "${forbidden}"`);
}
assert.strictEqual(isForbiddenPjValue('CLT'), false);
assert.strictEqual(isForbiddenPjLinkText('PJ/MEI'), true);
assert.strictEqual(isForbiddenPjLinkText('CLT'), false);

// Bloqueio em Employee DTO (mas permitindo CLT legítimo mesmo com corporate_name D.Z.M. LTDA)
assert.strictEqual(isForbiddenPjEmployee({ id: '1', name: 'Empresa X', linkType: 'PJ', pj_type: 'MEI' }), true);
assert.strictEqual(isForbiddenPjEmployee({ id: '2', name: 'Consultoria Y', employment_type: 'MEI' }), true);
assert.strictEqual(isForbiddenPjEmployee({ id: '3', name: 'Fornecedor Z', document_id: '12.345.678/0001-99' }), true);
assert.strictEqual(
  isForbiddenPjEmployee({
    id: '4',
    name: 'Trabalhador CLT Terceirizado',
    employment_type: 'CLT',
    corporate_name: 'D.Z.M. LTDA',
    is_outsourced: true,
  }),
  false,
  'Colaborador explicitamente CLT da DZM não pode ser bloqueado como PJ'
);

const sanitizedMixed = sanitizeOutsourcingRows([
  { id: 'c1', name: 'João CLT', employeeType: 'CLT', valorBruto: 2500 },
  { id: 'p1', name: 'Empresa Alpha PJ', employeeType: 'PJ', valorBruto: 8000 },
  { id: 'p2', name: 'Prestador MEI', employeeType: 'MEI', valorBruto: 4000 },
]);
assert.strictEqual(sanitizedMixed.validRows.length, 1);
assert.strictEqual(sanitizedMixed.validRows[0].name, 'João CLT');
assert.strictEqual(sanitizedMixed.blockedPjRows.length, 2);

// Parser XLSX/CSV rejeita linhas PJ e mantém CLTs
const csvInput = [
  'Tipo;Colaborador;Localidade;Valor Bruto;Desconto;Valor Líquido',
  'CLT;Maria Celetista;Santos;3000,00;200,00;2800,00',
  'PJ;Consultoria Alpha LTDA;Matriz;9000,00;0,00;9000,00',
  'MEI;Prestador Individual;Bertioga;4500,00;0,00;4500,00',
].join('\n');
const parsedCsv = parseOutsourcingFile(csvInput);
assert.strictEqual(parsedCsv.rows.length, 1);
assert.strictEqual(parsedCsv.rows[0].name, 'Maria Celetista');
assert.strictEqual(parsedCsv.rows[0].employeeType, 'CLT');
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(parsedCsv.blockedPjNames)),
  ['Consultoria Alpha LTDA', 'Prestador Individual']
);
assert.strictEqual(parsedCsv.warnings.length, 2);

// Modelo XLSX não pode conter exemplos PJ
const templateWb = buildOutsourcingTemplateWorkbook();
const templateSheet = templateWb.Sheets[templateWb.SheetNames[0]];
const templateRows = XLSX.utils.sheet_to_json(templateSheet, { header: 1 });
const templateText = templateRows.flat().map(String).join(' | ');
assert.ok(!/\bPJ\b/i.test(templateText), 'Modelo XLSX não pode conter PJ');
assert.ok(!/\bMEI\b/i.test(templateText), 'Modelo XLSX não pode conter MEI');
console.log('   OK!');

// 8. Preservação de histórico (Estágio legado em competências antigas vs CLT em novos)
console.log('8. Validando preservação de registros históricos sem perda...');
const legacyPreserved = sanitizeOutsourcingRows(
  [{ id: 'est-1', name: 'Estagiário Histórico 2026-08', employeeType: 'Estagio', valorBruto: 1500 }],
  { allowLegacyEstagio: true }
);
assert.strictEqual(legacyPreserved.validRows.length, 1);
assert.strictEqual(legacyPreserved.validRows[0].employeeType, 'Estagio');
assert.strictEqual(legacyPreserved.validRows[0].valorLiquido, 1500);
assert.strictEqual(normalizeOutsourcingRowType('Estagio', false), 'CLT');
console.log('   OK!');

// 9. Sincronização explícita com People (people_monthly_costs)
console.log('9. Validando construção de payloads para sincronização explícita com People...');
const syncRes = buildPeopleMonthlyCostSyncPayloads({
  competencia: '2026-11',
  employees: [
    { id: 'emp-1', name: 'Ana Carolina Souza', employment_type: 'CLT' },
    { id: 'emp-pj', name: 'Empresa Beta PJ', employment_type: 'PJ', pj_type: 'Simples' },
  ],
  rows: [
    cltRow,
    { id: 'manual-1', name: 'Terceirizado Sem Cadastro', employeeType: 'CLT', isManual: true, valorBruto: 1800 },
    { id: 'emp-pj', employeeId: 'emp-pj', name: 'Empresa Beta PJ', employeeType: 'PJ', valorBruto: 7000 },
  ],
});
assert.strictEqual(syncRes.payloads.length, 1);
assert.strictEqual(syncRes.payloads[0].employee_id, 'emp-1');
assert.strictEqual(syncRes.payloads[0].competencia, '2026-11-01');
assert.strictEqual(syncRes.payloads[0].vinculo_tipo, 'CLT');
assert.strictEqual(syncRes.payloads[0].verbas_adicionais.valor_vr, 450);
assert.deepStrictEqual(JSON.parse(JSON.stringify(syncRes.unlinkedManualNames)), ['Terceirizado Sem Cadastro']);
assert.deepStrictEqual(JSON.parse(JSON.stringify(syncRes.blockedPjNames)), ['Empresa Beta PJ']);
console.log('   OK!');

// 10. Verificações estruturais de segregação, P0 Voltar ao Início e Purple Ban
console.log('10. Validando segregação estrutural, P0 Voltar ao Início e Purple Ban...');
const workspaceSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/components/terceirizacao/OutsourcingWorkspace.tsx'),
  'utf8'
);
const pdfModalSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/components/terceirizacao/OutsourcingPdfExportModal.tsx'),
  'utf8'
);
const homeSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/app/page.tsx'),
  'utf8'
);
const peopleSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/app/people/page.tsx'),
  'utf8'
);

assert.ok(workspaceSrc.includes('Voltar ao Início'), 'Página independente deve conter botão Voltar ao Início');
assert.ok(workspaceSrc.includes('Sincronizar com People'), 'Workspace deve expor botão explícito de sincronização com People');
assert.ok(!/\b(purple|violet)-\d+/.test(workspaceSrc), 'OutsourcingWorkspace não pode conter classes purple/violet');
assert.ok(!/\b(purple|violet)-\d+/.test(pdfModalSrc), 'OutsourcingPdfExportModal não pode conter classes purple/violet');
assert.ok(homeSrc.includes('href: "/terceirizacao"'), 'Landing page deve incluir card para /terceirizacao');
assert.ok(!peopleSrc.includes('<OutsourcingCockpitModal'), 'people/page.tsx não pode mais montar OutsourcingCockpitModal');
assert.ok(peopleSrc.includes('href="/terceirizacao"'), 'people/page.tsx deve direcionar para /terceirizacao no escopo CLT');
console.log('   OK!');

// 11. Último dia real da competência e arredondamento seguro do saldo remanescente
console.log('11. Validando getCompetenceDateRange e computeOutsourcingRemainingBalance...');
const plain = (v) => JSON.parse(JSON.stringify(v));

// Meses de 31, 30, 28 e 29 dias + ISO completo
assert.deepStrictEqual(plain(getCompetenceDateRange('2026-08')), {
  cleanComp: '2026-08',
  startDate: '2026-08-01',
  endDate: '2026-08-31',
});
assert.deepStrictEqual(plain(getCompetenceDateRange('2026-10')), {
  cleanComp: '2026-10',
  startDate: '2026-10-01',
  endDate: '2026-10-31',
});
assert.deepStrictEqual(plain(getCompetenceDateRange('2026-09')), {
  cleanComp: '2026-09',
  startDate: '2026-09-01',
  endDate: '2026-09-30',
});
assert.deepStrictEqual(plain(getCompetenceDateRange('2026-11')), {
  cleanComp: '2026-11',
  startDate: '2026-11-01',
  endDate: '2026-11-30',
});
assert.deepStrictEqual(plain(getCompetenceDateRange('2026-02')), {
  cleanComp: '2026-02',
  startDate: '2026-02-01',
  endDate: '2026-02-28',
});
assert.deepStrictEqual(plain(getCompetenceDateRange('2024-02')), {
  cleanComp: '2024-02',
  startDate: '2024-02-01',
  endDate: '2024-02-29',
});
assert.deepStrictEqual(plain(getCompetenceDateRange('2026-11-15')), {
  cleanComp: '2026-11',
  startDate: '2026-11-01',
  endDate: '2026-11-30',
});

// Entradas inválidas / vazias usam fallback UTC válido
for (const badInput of ['', 'invalido', '2026-13', '2026-00']) {
  const fb = plain(getCompetenceDateRange(badInput));
  assert.match(fb.cleanComp, /^\d{4}-(0[1-9]|1[0-2])$/);
  assert.strictEqual(fb.startDate, `${fb.cleanComp}-01`);
  assert.match(fb.endDate, /^\d{4}-(0[1-9]|1[0-2])-(28|29|30|31)$/);
}

// Saldo remanescente livre de poeira IEEE 754 e -0
assert.strictEqual(Object.is(computeOutsourcingRemainingBalance(1000.0000000000001, 1000), 0), true);
assert.strictEqual(Object.is(computeOutsourcingRemainingBalance(1000, 1000.0000000000001), 0), true);
assert.strictEqual(Object.is(computeOutsourcingRemainingBalance(1000.004, 1000), 0), true);
assert.strictEqual(Object.is(computeOutsourcingRemainingBalance(1000, 1000.004), 0), true);
assert.strictEqual(computeOutsourcingRemainingBalance(1000.01, 1000), 0.01);
assert.strictEqual(computeOutsourcingRemainingBalance(1000, 1005.5), -5.5);
assert.strictEqual(Object.is(computeOutsourcingRemainingBalance(0, 0), 0), true);
assert.strictEqual(Object.is(computeOutsourcingRemainingBalance(NaN, NaN), 0), true);
assert.strictEqual(computeOutsourcingRemainingBalance(500, NaN), 500);
console.log('   OK!');

console.log('\n🎉 TODOS OS 11 BLOCOS DE DOMÍNIO E SEGREGAÇÃO DA TERCEIRIZAÇÃO PASSARAM!');
