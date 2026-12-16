const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function transpileAndRun(relPath, mocks = {}) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (Object.prototype.hasOwnProperty.call(mocks, id)) {
        return mocks[id];
      }
      return require(id);
    },
    console,
    Intl,
    Date,
    Math,
    Number,
    String,
    Set,
    Map,
    Array,
    Object,
    Boolean,
    RegExp,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: fullPath });
  return mod.exports;
}

const textSearch = transpileAndRun('src/lib/text-search.ts');
const loansTypes = transpileAndRun('src/types/loans.ts');
const peopleHrSvc = transpileAndRun('src/services/people-hr.service.ts', {
  '@/lib/supabase': { supabase: {} },
  '@/types/loans': loansTypes,
  './loans.service': { LoansService: {} },
});
const ingestionSvc = transpileAndRun('src/services/people-ingestion-parser.service.ts');
const batchParserSvc = transpileAndRun('src/services/people-clt-batch-parser.service.ts', {
  '@/services/people-ingestion-parser.service': ingestionSvc,
});
const nameSimSvc = transpileAndRun('src/utils/nameSimilarity.ts');
const reconciliationSvc = transpileAndRun('src/services/people-clt-reconciliation.service.ts', {
  '@/services/people-clt-batch-parser.service': batchParserSvc,
  '@/services/people-hr.service': peopleHrSvc,
  '@/utils/nameSimilarity': nameSimSvc,
  '@/types/loans': loansTypes,
});
const verbasSvc = transpileAndRun('src/services/people-verbas-report.service.ts', {
  '@/services/people-hr.service': peopleHrSvc,
  '@/lib/text-search': textSearch,
  '@/types/loans': loansTypes,
});
const robotSvc = transpileAndRun('src/services/people-clt-robot-auditor.service.ts', {
  '@/services/people-clt-batch-parser.service': batchParserSvc,
  '@/services/people-clt-reconciliation.service': reconciliationSvc,
  '@/services/people-hr.service': peopleHrSvc,
  '@/lib/text-search': textSearch,
  '@/types/loans': loansTypes,
});

const {
  extractVerbaValue,
  buildVerbasReportData,
  generateVerbasReportHtml,
  generateVerbasReportCsv,
} = verbasSvc;
const {
  parseFlexibleMoney,
  parseFlexibleCompetencia,
  parseTabularRowsToAuditEntries,
  runBidirectionalCltAudit,
  buildPendingDivergencesFromAuditReport,
  generateRobotAuditReportHtml,
  generateRobotAuditReportCsv,
  serializeRobotAuditSession,
  deserializeRobotAuditSession,
  buildSubDiffExecutiveExplanation,
  isRobotSubRubricaOnlyItem,
  selectRobotSubRubricaOnlyItems,
} = robotSvc;
const {
  buildCltReconciliationPlan,
  updateCellDecision,
  buildNonDestructiveCommitAndDivergences,
} = reconciliationSvc;

console.log('=== TESTES UNITÁRIOS: RELATÓRIOS POR VERBAS & ROBÔ AUDITOR BIDIRECIONAL ===\n');

const employees = [
  { id: 'e1', name: 'Flávio Pereira <script>alert(1)</script>', company: 'DZM', linkType: 'CLT', status: 'Ativo', document_id: '111.222.333-44', role: 'Oficial' },
  { id: 'e2', name: 'Lorran Oliveira', company: 'MarBR', linkType: 'CLT', status: 'Ativo', document_id: '555.666.777-88', role: 'Auxiliar' },
  { id: 'e3', name: 'Carlos Demitido', company: 'DZM', linkType: 'CLT', status: 'Inativo', document_id: '999.888.777-66', role: 'Operador' },
  { id: 'pj1', name: 'Consultoria PJ LTDA', company: 'DZM', linkType: 'PJ', status: 'Ativo', document_id: '12.345.678/0001-90', role: 'Consultoria' },
];

const costs = [
  {
    id: 'c1',
    employee_id: 'e1',
    competencia: '2026-07-01',
    vinculo_tipo: 'CLT',
    valor_holerite: 2500,
    valor_fixo: 2500,
    valor_vt: 245,
    valor_vr: 0,
    valor_cesta: 320,
    valor_bonus: 248.25,
    valor_ajuda_custo: 203.48,
    inss_empregado: 210,
    desconto_vt: 150,
    valor_descontos: 360,
    valor_fgts: 200,
    verbas_adicionais: { valor_nivel: 203.48 },
  },
  {
    id: 'c2',
    employee_id: 'e1',
    competencia: '2026-08-01',
    vinculo_tipo: 'CLT',
    valor_holerite: 2500,
    valor_fixo: 2500,
    valor_vt: 300,
    valor_cesta: 320,
    valor_bonus: 150,
    valor_ajuda_custo: 0,
    valor_fgts: 200,
  },
  {
    id: 'c3',
    employee_id: 'e2',
    competencia: '2026-07-01',
    vinculo_tipo: 'CLT',
    valor_holerite: 2211.68,
    valor_fixo: 2211.68,
    inss_empregado: 174.73,
    valor_pensao_alimenticia: 509.24,
    desconto_vt: 132.70,
    desconto_adiantamento: 884.67,
    valor_adiantamento: 884.67,
    valor_descontos: 1701.34,
    valor_fgts: 176.93,
    valor_vt: 284,
    valor_vr: 551,
    valor_cesta: 315,
  },
  {
    id: 'c4',
    employee_id: 'e3',
    competencia: '2026-07-01',
    vinculo_tipo: 'CLT',
    valor_vt: 198.50,
    valor_cesta: 0,
  },
  {
    id: 'c-pj',
    employee_id: 'pj1',
    competencia: '2026-07-01',
    vinculo_tipo: 'PJ',
    valor_fixo: 5000,
  },
];

// 1 & 2. Verbas extraction + Matrix vs Analytical reports
console.log('1/2. extractVerbaValue (Valor Nível, Bonificação, Blocos 1 e 2) + Matriz e Analítico...');
assert.strictEqual(extractVerbaValue(costs[0], true, 'valorNivel'), 203.48);
assert.strictEqual(extractVerbaValue(costs[0], true, 'bonus'), 248.25);
assert.strictEqual(extractVerbaValue(costs[0], true, 'ajudaCustoExtra'), 0);
assert.strictEqual(extractVerbaValue(costs[2], true, 'bloco1TerceirosFgts'), 860.90);
assert.strictEqual(extractVerbaValue(costs[2], true, 'bloco2Abatimentos'), 132.70);
assert.strictEqual(extractVerbaValue(costs[2], true, 'custoEmpresa'), 3405.91);
assert.strictEqual(extractVerbaValue(costs[2], true, 'liquidoFolha'), 2545.01);

const vtMatrix = buildVerbasReportData({
  employees,
  monthlyCosts: costs,
  selectedVerbas: ['vt'],
  layout: 'matrix',
  empresaFilter: 'DZM',
  vinculoFilter: 'CLT',
  hideZeroRows: true,
});
assert.deepStrictEqual(JSON.parse(JSON.stringify(vtMatrix.competencias)), ['2026-07-01', '2026-08-01']);
assert.strictEqual(vtMatrix.matrixRows.length, 2, 'e1 e e3 da DZM têm VT > 0; PJ excluído');
assert.strictEqual(vtMatrix.matrixTotalsByComp['2026-07-01'], 443.50, '245 + 198.50 = 443.50');
assert.strictEqual(vtMatrix.matrixGrandTotal, 743.50, '443.50 + 300 = 743.50');

const nivelBonusAnalytical = buildVerbasReportData({
  employees,
  monthlyCosts: costs,
  selectedVerbas: ['valorNivel', 'bonus'],
  layout: 'analytical',
  empresaFilter: 'ALL',
  vinculoFilter: 'CLT',
  hideZeroRows: true,
});
assert.strictEqual(nivelBonusAnalytical.analyticalTotalsByVerba.valorNivel, 203.48);
assert.strictEqual(nivelBonusAnalytical.analyticalTotalsByVerba.bonus, 398.25);
console.log('   OK!');

// 3 & 4. Accent-insensitive search + Empty case + HTML (XSS + zero purple) + CSV BOM
console.log('3/4. Filtros sem acento, caso vazio, HTML XSS-safe (zero roxo) e CSV BOM UTF-8...');
const flavioSearch = buildVerbasReportData({
  employees,
  monthlyCosts: costs,
  selectedVerbas: ['vt'],
  layout: 'matrix',
  searchQuery: 'flavio',
});
assert.strictEqual(flavioSearch.matrixRows.length, 1);

const emptyRep = buildVerbasReportData({
  employees: [],
  monthlyCosts: [],
  selectedVerbas: ['vt'],
  layout: 'matrix',
});
assert.strictEqual(emptyRep.matrixRows.length, 0);
assert.strictEqual(emptyRep.matrixGrandTotal, 0);

const repHtml = generateVerbasReportHtml(vtMatrix);
assert.strictEqual(repHtml.includes('<script>alert(1)</script>'), false, 'HTML deve escapar XSS');
assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(repHtml), false, 'HTML não pode conter roxo/violeta');
const repCsv = generateVerbasReportCsv(vtMatrix);
assert.strictEqual(repCsv.startsWith('\uFEFF'), true);
assert.strictEqual(repCsv.includes('443,50'), true);
console.log('   OK!');

// 5 & 6. Tabular parser (Matrix CSV/XLSX & Verba Columns) + flexible parsers
console.log('5/6. parseTabularRowsToAuditEntries (Matriz Meses + Colunas Verba) e parsers monetário/data...');
assert.strictEqual(parseFlexibleMoney('R$ 1.234,56'), 1234.56);
assert.strictEqual(parseFlexibleMoney('320,00'), 320);
assert.strictEqual(parseFlexibleMoney('—'), 0);
assert.strictEqual(parseFlexibleCompetencia('mai/26'), '2026-05-01');
assert.strictEqual(parseFlexibleCompetencia('07/2026'), '2026-07-01');
assert.strictEqual(parseFlexibleCompetencia('2026-08'), '2026-08-01');

const matrixSheet = [
  ['RELATORIO VALE TRANSPORTE - DZM'],
  ['Colaborador', 'jul/26', 'ago/26'],
  ['Flavio Pereira', 'R$ 245,00', 'R$ 300,00'],
  ['Desconhecido Teste', '100,00', '-'],
  ['TOTAL GERAL', '345,00', '300,00'],
];
const parsedMatrix = parseTabularRowsToAuditEntries(matrixSheet, {
  fileName: 'vt_dzm_matriz.xlsx',
  fileHash: 'hash1',
});
assert.strictEqual(parsedMatrix.entries.length, 3, 'Ignora "-" e TOTAL GERAL');
assert.strictEqual(parsedMatrix.entries[0].category, 'VT');
assert.strictEqual(parsedMatrix.entries[0].empresa, 'DZM');
assert.strictEqual(parsedMatrix.entries[0].amount, 245);

const multiColSheet = [
  ['Colaborador', 'Empresa', 'Competência', 'VT', 'VA / Cesta', 'Bonificação'],
  ['Lorran Oliveira', 'MarBR', '2026-07-01', 284, 315, 0],
];
const parsedMulti = parseTabularRowsToAuditEntries(multiColSheet, {
  fileName: 'consolidado.csv',
  fileHash: 'hash2',
});
assert.strictEqual(parsedMulti.entries.length, 2, 'Emite VT e VA_CESTA > 0 para Lorran');
assert.strictEqual(parsedMulti.entries[0].category, 'VT');
assert.strictEqual(parsedMulti.entries[1].category, 'VA_CESTA');
console.log('   OK!');

// 7, 8, 9, 10. Bidirectional Robot Auditor: MATCHED, DIVERGENT, ONLY_IN_FILE, ONLY_IN_SYSTEM (Inativo), UNMATCHED, Scope Isolation
console.log('7/8/9/10. runBidirectionalCltAudit (Bidirecional, Só no Sistema c/ Inativo, Isolamento de Escopo)...');
const auditEntries = [
  // DZM 07/2026 VT: e1 = 260 (DIVERGENT vs 245), e3 não veio (deve gerar ONLY_IN_SYSTEM Inativo!), e2 (MarBR) não deve gerar pois escopo VT é DZM 07/2026!
  {
    id: 'a1',
    fileName: 'VT_DZM_07.csv',
    pageNumber: 1,
    layoutType: 'PLANILHA_TABULAR',
    subSource: 'Planilha CSV',
    empresa: 'DZM',
    competencia: '2026-07-01',
    category: 'VT',
    employeeName: 'Flávio Pereira',
    cpf: '111.222.333-44',
    amount: 260,
  },
  // DZM 07/2026 VR: e1 tem 0 no sistema -> ONLY_IN_FILE
  {
    id: 'a2',
    fileName: 'VR_DZM_07.csv',
    pageNumber: 1,
    layoutType: 'PLANILHA_TABULAR',
    subSource: 'Planilha CSV',
    empresa: 'DZM',
    competencia: '2026-07-01',
    category: 'VR',
    employeeName: 'Flávio Pereira',
    cpf: '111.222.333-44',
    amount: 450,
  },
  // Sem cadastro -> UNMATCHED
  {
    id: 'a3',
    fileName: 'VT_DZM_07.csv',
    pageNumber: 1,
    layoutType: 'PLANILHA_TABULAR',
    subSource: 'Planilha CSV',
    empresa: 'DZM',
    competencia: '2026-07-01',
    category: 'VT',
    employeeName: 'Pessoa Sem Cadastro XYZ',
    cpf: '',
    amount: 150,
  },
  // MarBR 07/2026 VA_CESTA: Lorran 315 === 315 -> MATCHED
  {
    id: 'a4',
    fileName: 'VA_MARBR_07.pdf',
    pageNumber: 1,
    layoutType: 'VT_VR_VA_MARBRASIL',
    subSource: 'MarBR PDF',
    empresa: 'MarBR',
    competencia: '2026-07-01',
    category: 'VA_CESTA',
    employeeName: 'Lorran Oliveira',
    cpf: '55566677788',
    amount: 315,
  },
];

const auditReport = runBidirectionalCltAudit({
  entries: auditEntries,
  employees,
  existingCosts: costs,
});

assert.strictEqual(auditReport.summary.totalItems, 5, '4 itens do arquivo + 1 ONLY_IN_SYSTEM (e3 VT DZM 07/2026)');
assert.strictEqual(auditReport.summary.matchedCount, 1);
assert.strictEqual(auditReport.summary.divergentCount, 1);
assert.strictEqual(auditReport.summary.onlyInFileCount, 1);
assert.strictEqual(auditReport.summary.onlyInSystemCount, 1);
assert.strictEqual(auditReport.summary.unmatchedCount, 1);
assert.strictEqual(auditReport.summary.adherencePct, 20);

const onlySys = auditReport.items.find((i) => i.status === 'ONLY_IN_SYSTEM');
assert.strictEqual(onlySys.employeeId, 'e3');
assert.strictEqual(onlySys.systemValue, 198.50);
assert.strictEqual(onlySys.isInactiveEmployee, true, 'Deve sinalizar colaborador Inativo com lançamento no sistema');
assert.strictEqual(
  auditReport.items.some((i) => i.employeeId === 'e2' && i.category === 'VT'),
  false,
  'Isolamento de escopo: MarBR não pode disparar ONLY_IN_SYSTEM quando só enviou VT da DZM'
);
assert.strictEqual(auditReport.summary.totalFileAmount, 1175);
assert.strictEqual(auditReport.summary.totalSystemAmount, 758.50, '245 (e1 VT) + 198.50 (e3 VT) + 315 (e2 VA)');
assert.strictEqual(auditReport.summary.netDiffAmount, 416.50, '1175 - 758.50 = 416.50');
console.log('   OK!');

// 11. Folha SubFieldDiffs (Proventos batem, INSS e FGTS divergem) + Bridge PendingDivergences
console.log('11. Sub-diferenças na Folha (Proventos OK, INSS/FGTS divergentes) e ponte PendingDivergenceItem...');
const folhaAudit = runBidirectionalCltAudit({
  entries: [
    {
      id: 'f1',
      fileName: 'EXTRATOS_DZM.pdf',
      pageNumber: 1,
      layoutType: 'DOMINIO_EXTRATO',
      subSource: 'Domínio DZM',
      empresa: 'DZM',
      competencia: '2026-07-01',
      category: 'FOLHA',
      employeeName: 'Flávio Pereira',
      cpf: '11122233344',
      amount: 2500,
      payrollPayload: {
        valor_fixo: 2500,
        valor_holerite: 2500,
        valor_hora_extra: 0,
        valor_adicional_not: 0,
        salario_familia: 0,
        valor_ferias: 0,
        valor_decimo_terceiro: 0,
        valor_rescisao: 0,
        valor_outros_recebidos: 0,
        valor_descontos: 380,
        inss_empregado: 230, // diverge vs 210
        irrf_empregado: 0,
        desconto_vt_6: 150,
        desconto_beneficios_folha: 0,
        valor_adiantamento: 0,
        valor_faltas: 0,
        dias_faltas: 0,
        valor_consignado: 0,
        valor_pensao_alimenticia: 0,
        valor_fgts: 220, // diverge vs 200
        valor_folha_liquido: 2120,
        retidos_terceiros_total: 230,
        retidos_terceiros_com_fgts: 450,
        descontos_abatimento_custo: 150,
        rubricas_proventos: [],
        rubricas_descontos: [],
      },
    },
  ],
  employees,
  existingCosts: costs,
});
const folhaItem = folhaAudit.items.find((i) => i.employeeId === 'e1' && i.category === 'FOLHA');
assert.strictEqual(folhaItem.status, 'DIVERGENT', 'Deve sinalizar divergência quando INSS/FGTS divergem mesmo com Proventos iguais');
assert.strictEqual(folhaItem.subFieldDiffs.length, 2);

const pendingDivs = buildPendingDivergencesFromAuditReport(auditReport);
assert.strictEqual(pendingDivs.length, 4, 'Todos os 4 itens não-MATCHED viram PendingDivergenceItem');
console.log('   OK!');

// 12. Audit Report HTML/CSV + Caso vazio
console.log('12. Laudo HTML/CSV (XSS + zero roxo + BOM) e caso vazio...');
const auditHtml = generateRobotAuditReportHtml(auditReport, {
  fileNames: ['<script>x</script>VT.csv'],
  onlyIssues: true,
});
assert.strictEqual(auditHtml.includes('<script>x</script>'), false);
assert.strictEqual(auditHtml.includes('<script>alert(1)</script>'), false);
assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(auditHtml), false);

const auditCsv = generateRobotAuditReportCsv(auditReport, { onlyIssues: true });
assert.strictEqual(auditCsv.startsWith('\uFEFF'), true);
assert.strictEqual(auditCsv.includes('Só no Sistema'), true);

const emptyAudit = runBidirectionalCltAudit({
  entries: [],
  employees,
  existingCosts: costs,
});
assert.strictEqual(emptyAudit.summary.totalItems, 0);
assert.strictEqual(emptyAudit.summary.adherencePct, 100);
console.log('   OK!');

// 13. Regressão UUID em audit_logs.record_id (saveCltImportDivergences + createPreCommitImportSnapshot)
console.log('13. Regressão UUID em audit_logs.record_id ao gravar divergências e snapshots CLT...');
const insertedAuditPayloads = [];
const mockSupabase = {
  from: (table) => ({
    insert: (rows) => {
      insertedAuditPayloads.push({ table, rows });
      return {
        select: () => ({
          single: async () => ({ data: { id: '11111111-2222-4333-8444-555555555555' }, error: null }),
        }),
      };
    },
  }),
};
const costAuditSvc = transpileAndRun('src/services/people-cost-import-audit.service.ts', {
  '@/lib/supabase': { supabase: mockSupabase },
  '@/services/people-hr.service': peopleHrSvc,
  '@/services/people-clt-reconciliation.service': reconciliationSvc,
  '@/types/loans': loansTypes,
});

const { sanitizeAuditRecordId, saveCltImportDivergences, createPreCommitImportSnapshot } = costAuditSvc;
assert.strictEqual(sanitizeAuditRecordId('11111111-2222-4333-8444-555555555555'), '11111111-2222-4333-8444-555555555555');
assert.strictEqual(sanitizeAuditRecordId('2026-12-01,2026-11-01'), null);
assert.strictEqual(sanitizeAuditRecordId('multi'), null);
assert.strictEqual(sanitizeAuditRecordId(''), null);
assert.strictEqual(sanitizeAuditRecordId(null), null);

(async () => {
  const savedDivId = await saveCltImportDivergences(
    {
      fileNames: ['VT_DZM_07.csv'],
      competencias: ['2026-12-01', '2026-11-01', '2026-05-01'],
      batchNote: 'Teste regressão UUID',
    },
    pendingDivs
  );
  assert.strictEqual(savedDivId, '11111111-2222-4333-8444-555555555555');

  const divInsert = insertedAuditPayloads.find((p) => p.rows[0].action === 'DIVERGENCE_BATCH');
  assert.strictEqual(divInsert.rows[0].record_id, null, 'record_id deve ser null quando não houver UUID');
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(divInsert.rows[0].new_data.competencias)),
    ['2026-12-01', '2026-11-01', '2026-05-01']
  );

  const snapId = await createPreCommitImportSnapshot({
    competencia: '2026-07-01',
    scope: 'CLT_BENEFICIOS',
    engine: 'clt_multi_batch',
    fileName: 'lote.pdf',
    previousRows: [],
    committedEmployeeIds: ['e1'],
    totalAmountCommitted: 500,
  });
  assert.strictEqual(snapId, '11111111-2222-4333-8444-555555555555');
  const snapInsert = insertedAuditPayloads.find((p) => p.rows[0].action === 'IMPORT_COMMIT');
  assert.strictEqual(snapInsert.rows[0].record_id, null, 'record_id deve ser null em vez de data YYYY-MM-DD');
  assert.strictEqual(snapInsert.rows[0].new_data.competencia, '2026-07-01');
  console.log('   OK!');

  // 14. Regressão fluxo Robô -> Conciliação (Manter Atual) -> Homologar: status ACKNOWLEDGED
  console.log('14. Regressão ACKNOWLEDGED após "Manter Atual" (caso Olavo VT 408 vs 435,20)...');
  const olavoEmps = [
    { id: 'e-olavo', name: 'OLAVO CARVALHO DE JESUS MONTTE CARL', company: 'DZM', linkType: 'CLT', status: 'Ativo', document_id: '519.533.498-62' },
  ];
  const olavoCosts = [
    { id: 'c-olavo', employee_id: 'e-olavo', competencia: '2026-07-01', vinculo_tipo: 'CLT', valor_vt: 408 },
  ];
  const olavoEntries = [
    {
      id: 'ol-1',
      fileName: 'VT Consolidado DZM.pdf',
      pageNumber: 19,
      layoutType: 'VT_FLASH_DZM',
      subSource: 'VT DZM Dif',
      empresa: 'DZM',
      competencia: '2026-07-01',
      category: 'VT',
      employeeName: 'Olavo Carvalho de Jesus Montte Carlos',
      cpf: '',
      amount: 27.20,
      isAdditive: true,
    },
    {
      id: 'ol-2',
      fileName: 'VT Consolidado DZM.pdf',
      pageNumber: 21,
      layoutType: 'VT_FLASH_DZM',
      subSource: 'VT DZM',
      empresa: 'DZM',
      competencia: '2026-07-01',
      category: 'VT',
      employeeName: 'Olavo Carvalho de Jesus Montte Carlos',
      cpf: '',
      amount: 408,
      isAdditive: true,
    },
  ];

  const olavoBefore = runBidirectionalCltAudit({
    entries: olavoEntries,
    employees: olavoEmps,
    existingCosts: olavoCosts,
  });
  assert.strictEqual(olavoBefore.summary.divergentCount, 1);
  assert.strictEqual(olavoBefore.summary.issuesCount, 1);
  assert.strictEqual(olavoBefore.items[0].status, 'DIVERGENT');
  assert.strictEqual(olavoBefore.items[0].fileValue, 435.20);
  assert.strictEqual(olavoBefore.items[0].systemValue, 408);

  const olavoAfter = runBidirectionalCltAudit({
    entries: olavoEntries,
    employees: olavoEmps,
    existingCosts: olavoCosts,
    acknowledgedKeys: {
      'e-olavo::2026-07::VT': { decision: 'KEEP_CURRENT', note: 'Manter 408 conforme contrato' },
    },
  });
  assert.strictEqual(olavoAfter.summary.divergentCount, 0);
  assert.strictEqual(olavoAfter.summary.acknowledgedCount, 1);
  assert.strictEqual(olavoAfter.summary.issuesCount, 0);
  assert.strictEqual(olavoAfter.summary.adherencePct, 100);
  assert.strictEqual(olavoAfter.items[0].status, 'ACKNOWLEDGED');
  assert.strictEqual(olavoAfter.items[0].fileValue, 435.20);
  assert.strictEqual(olavoAfter.items[0].systemValue, 408);
  assert.strictEqual(olavoAfter.items[0].diffAmount, 27.20);
  assert.strictEqual(buildPendingDivergencesFromAuditReport(olavoAfter).length, 0, 'Não deve duplicar pendências para itens já mantidos');

  const olavoHtml = generateRobotAuditReportHtml(olavoAfter, { onlyIssues: false });
  assert.strictEqual(olavoHtml.includes('Mantido (Tratativa)'), true);
  assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(olavoHtml), false);
  const olavoCsv = generateRobotAuditReportCsv(olavoAfter, { onlyIssues: true });
  assert.strictEqual(olavoCsv.split('\r\n').length, 1, 'onlyIssues=true não deve listar itens ACKNOWLEDGED');
  console.log('   OK!');

  // 15. Novos campos de Bloco 3 / Exceções em Verbas + Sub-rubricas no Robô Auditor (sem R$ 0,00 enganoso)
  console.log('15. Relatório Verbas (Bloco 3 & Exceções) + Sub-rubricas no Robô Auditor...');
  assert.strictEqual(
    verbasSvc.VERBA_REPORT_PRESETS.some((p) => p.id === 'excecoes_folha'),
    true,
    'Preset excecoes_folha deve estar registrado'
  );
  const excCost = {
    employee_id: 'e2',
    competencia: '2026-11-01',
    vinculo_tipo: 'CLT',
    valor_fixo: 9270.97,
    valor_holerite: 9270.97,
    valor_fgts: 1576.11,
    valor_descontos: 9270.97,
    verbas_adicionais: {
      desconto_afastamentos: 368.61,
      desconto_estouro_anterior: 151.79,
      circulacao_pago_mes: 6251.43,
      circulacao_ja_pago_anterior: 200,
    },
  };
  assert.strictEqual(extractVerbaValue(excCost, true, 'descAfastamentos'), 368.61);
  assert.strictEqual(extractVerbaValue(excCost, true, 'descEstouroAnterior'), 151.79);
  assert.strictEqual(extractVerbaValue(excCost, true, 'circulacaoPagoMes'), 6251.43);
  assert.strictEqual(extractVerbaValue(excCost, true, 'circulacaoMesAnterior'), 200);

  const subDiffReport = runBidirectionalCltAudit({
    entries: [
      {
        layoutType: 'DOMINIO_EXTRATO',
        category: 'FOLHA',
        subSource: 'DOMINIO_MENSAL',
        fileName: 'EXTRATOS_MAR_BRASIL.pdf',
        pageNumber: 3,
        competencia: '2026-09-01',
        empresa: 'MarBR',
        employeeName: 'Lorran Oliveira',
        cpf: '55566677788',
        amount: 2366.39,
        isAdditive: false,
        payrollPayload: {
          valor_holerite: 2366.39,
          valor_salario_base: 2211.68,
          valor_he_noturno: 0,
          valor_decimo_ferias_rescisao: 0,
          valor_adiantamento: 0,
          inss_empregado: 180,
          irrf_empregado: 0,
          desconto_vt_6: 132.7,
          valor_faltas: 0,
          valor_consignado: 0,
          valor_pensao_alimenticia: 0,
          desconto_beneficios_folha: 0,
          desconto_afastamentos: 0,
          desconto_estouro_anterior: 0,
          outros_abatimentos_custo: 0,
          outros_retidos_terceiros: 0,
          circulacao_pago_mes: 0,
          circulacao_ja_pago_anterior: 0,
          valor_fgts: 189.31,
          valor_descontos: 312.7,
          valor_folha_liquido: 2053.69,
          retidos_terceiros_total: 180,
          retidos_terceiros_com_fgts: 369.31,
          descontos_abatimento_custo: 132.7,
          custo_empresa_calculado: 2423.0,
        },
      },
    ],
    warnings: [],
    employees,
    existingCosts: [
      {
        id: 'c-subdiff-lorran',
        employee_id: 'e2',
        competencia: '2026-09-01',
        vinculo_tipo: 'CLT',
        valor_holerite: 2366.39,
        valor_fixo: 2366.39,
        inss_empregado: 180,
        valor_fgts: 189.31,
        verbas_adicionais: {
          inss_empregado: 180,
          valor_fgts: 189.31,
          desconto_vt: 0,
        },
      },
    ],
  });
  const subDiffItem = subDiffReport.items.find((it) => it.category === 'FOLHA');
  assert.ok(subDiffItem);
  assert.strictEqual(subDiffItem.status, 'DIVERGENT');
  assert.strictEqual(subDiffItem.diffAmount, 0);
  assert.strictEqual(subDiffItem.subDiffsAbsTotal, 132.7);
  assert.strictEqual(subDiffItem.subFieldDiffs.length, 1);
  assert.strictEqual(subDiffItem.subFieldDiffs[0].field, 'desconto_vt_6');

  const subDiffHtml = generateRobotAuditReportHtml(subDiffReport, { onlyIssues: true });
  assert.strictEqual(subDiffHtml.includes('Sub-rubricas: Δ'), true);
  assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(subDiffHtml), false);
  console.log('   OK!');

  // 16. Persistência de sessão do Robô Auditor + explicação executiva para sub-rubricas divergentes (caso Andrea 11/2026)
  console.log('16. Persistência de sessão Robô Auditor & Explicação Executiva (Banco x PDF)...');
  assert.strictEqual(
    serializeRobotAuditSession({ fileNames: [], parsedFiles: [], acknowledgedMap: {}, savedAt: '2026-12-16' }),
    null,
    'Sessão sem arquivos não deve ser serializada'
  );
  assert.strictEqual(deserializeRobotAuditSession('{corrompido'), null);
  assert.strictEqual(deserializeRobotAuditSession('{"parsedFiles":[]}'), null);

  const rawSession = serializeRobotAuditSession({
    fileNames: ['EXTRATOS_DZM.pdf'],
    parsedFiles: [
      {
        fileName: 'EXTRATOS_DZM.pdf',
        fileHash: 'h-dzm-11',
        competencias: ['2026-11-01'],
        entries: [
          {
            id: 'e-andrea',
            fileName: 'EXTRATOS_DZM.pdf',
            pageNumber: 44,
            layoutType: 'DOMINIO_EXTRATO',
            subSource: 'DOMINIO_MENSAL',
            empresa: 'DZM',
            competencia: '2026-11-01',
            category: 'FOLHA',
            employeeName: 'ANDREA APARECIDA DE OLIVEIRA FERREIRA',
            cpf: '26152321859',
            amount: 2796.06,
          },
        ],
        warnings: [],
        ignoredItems: [],
      },
    ],
    acknowledgedMap: { 'emp-1::2026-11::FOLHA': { decision: 'KEEP_CURRENT', note: 'Conferido' } },
    savedAt: '2026-12-16T13:50:00Z',
  });
  assert.ok(rawSession);
  const restoredSession = deserializeRobotAuditSession(rawSession);
  assert.ok(restoredSession);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(restoredSession.fileNames)), ['EXTRATOS_DZM.pdf']);
  assert.strictEqual(restoredSession.parsedFiles.length, 1);
  assert.strictEqual(restoredSession.acknowledgedMap['emp-1::2026-11::FOLHA'].decision, 'KEEP_CURRENT');

  const andreaExplain = buildSubDiffExecutiveExplanation({
    fileValue: 2796.06,
    systemValue: 2796.06,
    diffAmount: 0,
    subDiffsAbsTotal: 338.31,
    subFieldDiffs: [
      { field: 'inss_empregado', label: 'INSS Retido', fileValue: 227.32, systemValue: 0, diffAmount: 227.32 },
      { field: 'desconto_vt_6', label: 'Desconto VT (6%)', fileValue: 110.99, systemValue: 0, diffAmount: 110.99 },
    ],
  });
  assert.strictEqual(andreaExplain.isSubDiffOnly, true);
  assert.strictEqual(andreaExplain.headline.includes('2 rubrica(s)'), true);
  assert.strictEqual(andreaExplain.headline.includes('2.796,06'), true);

  const mainDiffExplain = buildSubDiffExecutiveExplanation({
    fileValue: 2500,
    systemValue: 2200,
    diffAmount: 300,
  });
  assert.strictEqual(mainDiffExplain.isSubDiffOnly, false);
  assert.strictEqual(mainDiffExplain.badgeLabel, 'Diferença no valor principal');
  console.log('   OK!');

  // 17. Seleção e aplicação em lote 1-clique "Atualizar Sub-rubricas" (preserva VT/VR e exige Proventos OK)
  console.log('17. Seletor selectRobotSubRubricaOnlyItems & aplicação não-destrutiva em lote...');
  const basePayloadAndrea = {
    valor_holerite: 2796.06,
    valor_salario_base: 1849.81,
    valor_he_noturno: 946.25,
    valor_decimo_ferias_rescisao: 0,
    valor_adiantamento: 739.92,
    inss_empregado: 227.32,
    irrf_empregado: 0,
    desconto_vt_6: 110.99,
    valor_faltas: 0,
    valor_consignado: 0,
    valor_pensao_alimenticia: 0,
    desconto_beneficios_folha: 0,
    desconto_afastamentos: 0,
    desconto_estouro_anterior: 0,
    outros_abatimentos_custo: 0,
    outros_retidos_terceiros: 0,
    circulacao_pago_mes: 0,
    circulacao_ja_pago_anterior: 0,
    valor_fgts: 223.68,
    valor_descontos: 1078.23,
    valor_folha_liquido: 1717.83,
    retidos_terceiros_total: 227.32,
    retidos_terceiros_com_fgts: 451.0,
    descontos_abatimento_custo: 110.99,
    custo_empresa_calculado: 2908.75,
    exception_rubricas: [],
  };
  const batchEmployees = [
    ...employees,
    { id: 'e-andrea', name: 'ANDREA APARECIDA DE OLIVEIRA FERREIRA', company: 'DZM', linkType: 'CLT', status: 'Ativo', document_id: '261.523.218-59', role: 'Auxiliar' },
    { id: 'e-unclass', name: 'CARLOS EXCECAO', company: 'DZM', linkType: 'CLT', status: 'Ativo', document_id: '333.444.555-66', role: 'Operador' },
  ];
  const batchExistingCosts = [
    {
      id: 'cost-andrea-11',
      employee_id: 'e-andrea',
      competencia: '2026-11-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 2796.06,
      valor_holerite: 2796.06,
      valor_vt: 300,
      valor_fgts: 223.68,
      inss_empregado: 0,
      verbas_adicionais: { valor_fgts: 223.68, inss_empregado: 0, desconto_vt: 0 },
    },
    {
      id: 'cost-e1-11',
      employee_id: 'e1',
      competencia: '2026-11-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 2500,
      valor_holerite: 2500,
      valor_vt: 180,
      inss_empregado: 0,
    },
    {
      id: 'cost-unclass-11',
      employee_id: 'e-unclass',
      competencia: '2026-11-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 2796.06,
      valor_holerite: 2796.06,
      inss_empregado: 0,
    },
  ];
  const batchReport = runBidirectionalCltAudit({
    entries: [
      {
        id: 'ent-andrea-folha',
        layoutType: 'DOMINIO_EXTRATO',
        category: 'FOLHA',
        subSource: 'DOMINIO_MENSAL',
        fileName: 'EXTRATOS_DZM.pdf',
        pageNumber: 44,
        competencia: '2026-11-01',
        empresa: 'DZM',
        employeeName: 'ANDREA APARECIDA DE OLIVEIRA FERREIRA',
        cpf: '26152321859',
        amount: 2796.06,
        isAdditive: false,
        payrollPayload: basePayloadAndrea,
      },
      {
        id: 'ent-e1-folha-diff',
        layoutType: 'DOMINIO_EXTRATO',
        category: 'FOLHA',
        subSource: 'DOMINIO_MENSAL',
        fileName: 'EXTRATOS_DZM.pdf',
        pageNumber: 12,
        competencia: '2026-11-01',
        empresa: 'DZM',
        employeeName: 'Flávio Pereira',
        cpf: '11122233344',
        amount: 3000,
        isAdditive: false,
        payrollPayload: { ...basePayloadAndrea, valor_holerite: 3000 },
      },
      {
        id: 'ent-e1-vt-diff',
        layoutType: 'VT_FLASH_DZM',
        category: 'VT',
        subSource: 'VT_FLASH',
        fileName: 'VT_DZM.pdf',
        pageNumber: 2,
        competencia: '2026-11-01',
        empresa: 'DZM',
        employeeName: 'Flávio Pereira',
        cpf: '11122233344',
        amount: 240,
        isAdditive: false,
      },
      {
        id: 'ent-unclass-folha',
        layoutType: 'DOMINIO_EXTRATO',
        category: 'FOLHA',
        subSource: 'DOMINIO_MENSAL',
        fileName: 'EXTRATOS_DZM.pdf',
        pageNumber: 50,
        competencia: '2026-11-01',
        empresa: 'DZM',
        employeeName: 'CARLOS EXCECAO',
        cpf: '33344455566',
        amount: 2796.06,
        isAdditive: false,
        payrollPayload: {
          ...basePayloadAndrea,
          exception_rubricas: [
            { codigo: '777', descricao: 'RUBRICA INEDITA TESTE', valor: 50, block: 'UNCLASSIFIED' },
          ],
        },
      },
    ],
    warnings: [],
    employees: batchEmployees,
    existingCosts: batchExistingCosts,
  });

  const eligibleSub = selectRobotSubRubricaOnlyItems(batchReport.items);
  assert.strictEqual(eligibleSub.length, 1, 'Somente Andrea 11/2026 deve ser elegível à atualização automática de sub-rubricas');
  assert.strictEqual(eligibleSub[0].employeeId, 'e-andrea');
  assert.strictEqual(
    isRobotSubRubricaOnlyItem({ ...eligibleSub[0], hasMultipleFileSources: true }),
    false,
    'Múltiplas fontes no arquivo não devem ser auto-aplicadas'
  );

  // Simula aplicação não-destrutiva idêntica à handleApplyAllSubRubricasOnly
  const batchPlan = buildCltReconciliationPlan({
    entries: eligibleSub.flatMap((it) => it.entries),
    employees: batchEmployees,
    existingCosts: batchExistingCosts,
    warnings: [],
  });
  const approvedBatchRows = batchPlan.rows.map((r) => updateCellDecision(r, 'FOLHA', { decision: 'USE_NEW' }));
  const batchCommit = buildNonDestructiveCommitAndDivergences(approvedBatchRows, batchExistingCosts, []);
  assert.strictEqual(batchCommit.commitPayloads.length, 1);
  const committedAndrea = batchCommit.commitPayloads[0];
  assert.strictEqual(committedAndrea.valor_holerite, 2796.06);
  assert.strictEqual(committedAndrea.inss_empregado, 227.32);
  assert.strictEqual(committedAndrea.verbas_adicionais.desconto_vt, 110.99);
  assert.strictEqual(committedAndrea.valor_vt, 300, 'VT existente no banco deve permanecer preservado');

  // Re-executa Robô Auditor após gravação: Andrea deve passar a MATCHED
  const afterCommitReport = runBidirectionalCltAudit({
    entries: eligibleSub.flatMap((it) => it.entries),
    warnings: [],
    employees: batchEmployees,
    existingCosts: [
      {
        ...batchExistingCosts[0],
        ...committedAndrea,
      },
    ],
  });
  const andreaAfter = afterCommitReport.items.find((it) => it.employeeId === 'e-andrea' && it.category === 'FOLHA');
  assert.ok(andreaAfter);
  assert.strictEqual(andreaAfter.status, 'MATCHED', 'Após aplicar sub-rubricas, apontamento deve ficar Conferido (MATCHED)');
  console.log('   OK!');

  console.log('\n✅ TODOS OS 17 CENÁRIOS DE RELATÓRIOS POR VERBAS, ROBÔ AUDITOR E AUDITORIA PASSARAM COM SUCESSO!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
