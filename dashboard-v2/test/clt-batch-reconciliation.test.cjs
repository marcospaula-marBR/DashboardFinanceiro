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
    parseInt,
    parseFloat,
    isNaN,
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: fullPath });
  return mod.exports;
}

const ingestionSvc = transpileAndRun('src/services/people-ingestion-parser.service.ts');
const batchParserSvc = transpileAndRun('src/services/people-clt-batch-parser.service.ts', {
  '@/services/people-ingestion-parser.service': ingestionSvc,
});
const nameSimSvc = transpileAndRun('src/utils/nameSimilarity.ts');
const loansTypes = transpileAndRun('src/types/loans.ts');
const peopleHrSvc = transpileAndRun('src/services/people-hr.service.ts', {
  '@/lib/supabase': { supabase: {} },
  '@/types/loans': loansTypes,
  './loans.service': { LoansService: {} },
});
const reconciliationSvc = transpileAndRun('src/services/people-clt-reconciliation.service.ts', {
  '@/services/people-clt-batch-parser.service': batchParserSvc,
  '@/services/people-hr.service': peopleHrSvc,
  '@/types/loans': loansTypes,
  '@/utils/nameSimilarity': nameSimSvc,
});
const reportSvc = transpileAndRun('src/services/people-clt-divergence-report.service.ts', {
  '@/services/people-clt-reconciliation.service': reconciliationSvc,
});
const coverageSvc = transpileAndRun('src/services/people-clt-coverage-audit.service.ts', {
  '@/types/loans': loansTypes,
});
const textSearch = transpileAndRun('src/lib/text-search.ts');
const exceptionsSvc = transpileAndRun('src/services/people-clt-payroll-exceptions.service.ts', {
  '@/lib/supabase': { supabase: {} },
  '@/services/people-clt-batch-parser.service': batchParserSvc,
  '@/lib/text-search': textSearch,
});
const {
  normalizePayrollRubricaRuleKey,
  recomputePayrollPayloadFromExceptions,
  applyLearnedRulesToPayrollPayload,
} = exceptionsSvc;

const { buildPdfPageLayout, parseCltPdfPages } = batchParserSvc;
const {
  buildCltReconciliationPlan,
  updateCellDecision,
  relinkReconciliationRow,
  buildNonDestructiveCommitAndDivergences,
  computeReconciliationStats,
  HR_CATEGORY_LABELS,
} = reconciliationSvc;
const { generateDivergenceReportHtml, generateDivergenceReportCsv } = reportSvc;
const { buildCltBenefitsCoverageMatrix, generateCoverageGapsCsv } = coverageSvc;

console.log('=== TESTES UNITÁRIOS: AUDITORIA & CONCILIAÇÃO CLT MULTI-PDF ===\n');

// 1. VA Matriz Mensal (ignora células '—' e extrai múltiplas competências)
console.log('1. VA_MATRIZ_MENSAL (múltiplas competências + células vazias "—")...');
const vaPage = buildPdfPageLayout(1, [
  { str: 'VALE ALIMENTAÇÃO', x: 300, y: 520 },
  { str: 'DZM', x: 100, y: 520 },
  { str: 'Colaborador', x: 40, y: 500 },
  { str: 'mai/26', x: 240, y: 500 },
  { str: 'jun/26', x: 305, y: 500 },
  { str: 'jul/26', x: 370, y: 500 },
  { str: 'Bruno Viana', x: 40, y: 480 },
  { str: 'R$ 320,00 R$ 320,00 R$ 320,00', x: 215, y: 480 },
  { str: 'Edney Osmar Pires', x: 40, y: 460 },
  { str: 'R$ 53,33', x: 215, y: 460 },
  { str: '—', x: 310, y: 460 },
  { str: '—', x: 375, y: 460 },
]);
const vaRes = parseCltPdfPages([vaPage], 'VA_CONSOLIDADO_DZM.pdf', 'h1');
assert.strictEqual(vaRes.entries.length, 4);
assert.deepStrictEqual(JSON.parse(JSON.stringify(vaRes.competencias)), ['2026-05-01', '2026-06-01', '2026-07-01']);
assert.strictEqual(vaRes.entries[3].amount, 53.33);
assert.strictEqual(vaRes.entries[3].category, 'VA_CESTA');
console.log('   OK!');

// 2. Planilha Nível & Bonificação (separação estrita VALOR_NIVEL vs BONIFICACAO + Trainee "-")
console.log('2. BONIFICACAO_NIVEIS (Valor Nível separado de Bonificação + Trainee com "-" + TOTAL GERAL)...');
const bonPage = buildPdfPageLayout(4, [
  { str: 'DZM - AGOSTO/2026', x: 205, y: 485 },
  { str: 'NÍVEL OFICIAIS E BONIFICAÇÃO', x: 250, y: 425 },
  { str: 'COLABORADOR:', x: 60, y: 387 },
  { str: 'Nível', x: 305, y: 387 },
  { str: 'VALOR NÍVEL BONIFICAÇÃO TOTAL', x: 388, y: 387 },
  { str: '1 Flavio Pereira da Silva', x: 50, y: 371 },
  { str: 'Nível 2', x: 303, y: 371 },
  { str: 'R$ 203,48 R$ 248,25 R$ 451,73', x: 387, y: 371 },
  { str: '2 Felipe Dos Santos de Souza', x: 50, y: 356 },
  { str: 'Trainee', x: 303, y: 356 },
  { str: 'R$ - R$ 248,25 R$ 248,25', x: 387, y: 356 },
  { str: 'TOTAL GERAL: R$ 203,48 R$ 496,50 R$ 700,00'.replace('700,00', '699,98'), x: 61, y: 340 },
]);
const bonRes = parseCltPdfPages([bonPage], 'Bonificacao_Consolidado_DZM.pdf', 'h2');
assert.strictEqual(bonRes.pageChecks[0].consistent, true);
assert.strictEqual(bonRes.entries.filter((e) => e.category === 'VALOR_NIVEL').length, 1);
assert.strictEqual(bonRes.entries.filter((e) => e.category === 'BONIFICACAO').length, 2);
console.log('   OK!');

// 3, 4 e 5. Domínio GFRANCE + REALCONTABIL + Fusão 06/2026 + Pró-Labore Ignorado + Blindagem VT 6%
console.log('3/4/5. DOMINIO_EXTRATO (GFRANCE + REALCONTABIL + fusão 06/2026 + exclusão Pró-Labore)...');
const domP1 = buildPdfPageLayout(1, [
  { str: 'EXTRATO MENSAL', x: 240, y: 760 },
  { str: 'Competência: 06/2026', x: 0, y: 740 },
  { str: 'Empresa: 606 - MAR BRASIL SERVICOS E LOCACOES LTDA', x: 0, y: 720 },
  { str: 'Empr.: 48 ANDERSON BISPO GOMES Situação: Demitido CPF: 282.574.778-50 Adm: 13/04/2026', x: 0, y: 697 },
  { str: '8781 DIAS NORMAIS 220,00 2.000,00 P', x: 20, y: 656 },
  { str: '217 VALE TRANSPORTE 6% 6,00 120,00 D', x: 300, y: 656 },
  { str: '981 DESC.ADIANT.SALARIAL 800,00 800,00 D', x: 300, y: 645 },
  { str: 'Proventos: 2.000,00 Descontos: 920,00 Líquido: 1.080,00 Valor FGTS: 160,00', x: 0, y: 604 },
]);
const domP2 = buildPdfPageLayout(2, [
  { str: 'EXTRATO MENSAL', x: 240, y: 760 },
  { str: 'Competência: 07/2026', x: 0, y: 740 },
  { str: 'Empresa: 648 - MAR BRASIL SERVICOS E LOCACOES LTDA', x: 0, y: 720 },
  { str: 'Contr.: 1 PRISCILLA COELHO MONTEIRO Situação: Trabalhando CPF: 111.222.333-44', x: 0, y: 697 },
  { str: '100 PRO-LABORE 1.621,00 P', x: 20, y: 656 },
  { str: 'Proventos: 1.621,00 Descontos: 178,31 Líquido: 1.442,69', x: 0, y: 604 },
  { str: 'Empr.: 4 MARIA JULIA CONCEICAO Situação: Trabalhando CPF: 487.697.858-13 Adm: 03/06/2026', x: 0, y: 540 },
  { str: '848 BOLSA AUXILIO 1.000,00 P', x: 20, y: 500 },
  { str: '205 PREMIOS 200,00 P', x: 20, y: 490 },
  { str: 'Proventos: 1.200,00 Descontos: 0,00 Líquido: 1.200,00 Valor FGTS: 0,00', x: 0, y: 450 },
]);
const domRes = parseCltPdfPages([domP1, domP2], 'EXTRATOS_MAR_BRASIL.pdf', 'h3');
assert.strictEqual(domRes.ignoredItems.length, 1, 'Priscilla Pró-Labore deve ser ignorada');
assert.strictEqual(domRes.entries.length, 2);
assert.strictEqual(domRes.entries[0].payrollPayload.desconto_vt_6, 120);
assert.strictEqual(domRes.entries[0].payrollPayload.valor_adiantamento, 800);
assert.strictEqual(domRes.entries[1].payrollPayload.valor_holerite, 1200);
assert.strictEqual(domRes.entries[1].payrollPayload.valor_outros_recebidos, 200, 'Premio 205 fica na folha sem vazar para bonus');
console.log('   OK!');

// 6. Mar Brasil VT/VR/VA com competência mista na mesma página (Maio VT + Abril VR/VA)
console.log('6. VT_VR_VA_MARBRASIL (competência mista Abr/Mai na pág. 2 sem duplicar VR/VA)...');
const mbMixPage = buildPdfPageLayout(2, [
  { str: 'VALE TRANSPORTE - MAIO 2026', x: 315, y: 475 },
  { str: 'COLABORADOR:', x: 38, y: 435 },
  { str: 'EMPRESA:', x: 207, y: 435 },
  { str: 'TOTAL SEG A SEXTA', x: 668, y: 435 },
  { str: 'Lorran Rodrigues de Oliveira', x: 38, y: 425 },
  { str: 'MARBRASIL', x: 207, y: 425 },
  { str: '284,00', x: 708, y: 425 },
  { str: 'TOTAL GERAL: R$ 284,00', x: 331, y: 415 },
  { str: 'VALE REFEIÇÃO / ALIMENTAÇÃO - ABRIL', x: 210, y: 380 },
  { str: 'COLABORADOR:', x: 97, y: 355 },
  { str: 'EMPRESA:', x: 213, y: 355 },
  { str: 'Vale Refeição Mensal', x: 430, y: 355 },
  { str: 'Vale Alim. Mensal', x: 500, y: 355 },
  { str: 'Lorran Rodrigues de Oliveira', x: 97, y: 345 },
  { str: '551,00', x: 472, y: 345 },
  { str: '315,00', x: 533, y: 345 },
  { str: 'TOTAL GERAL: R$ 551,00 R$ 315,00', x: 100, y: 335 },
]);
const mbRes = parseCltPdfPages([mbMixPage], 'VT_CONSOLIDADO_MAR_BRASIL.pdf', 'h4');
assert.strictEqual(mbRes.warnings.some((w) => w.type === 'COMPETENCE_MISMATCH_IN_PAGE'), true);
const vtMbEntry = mbRes.entries.find((e) => e.category === 'VT');
const vrMbEntry = mbRes.entries.find((e) => e.category === 'VR');
const vaMbEntry = mbRes.entries.find((e) => e.category === 'VA_CESTA');
assert.strictEqual(vtMbEntry.competencia, '2026-05-01');
assert.strictEqual(vrMbEntry.competencia, '2026-04-01');
assert.strictEqual(vaMbEntry.competencia, '2026-04-01');
assert.strictEqual(vrMbEntry.amount, 551);
assert.strictEqual(vaMbEntry.amount, 315);
console.log('   OK!');

// 7. VT DZM: sem dupla contagem Seg-Sex+Sabado, Diferença aditiva, Ajuda de Custo rémedio, p.18 fallback, Duplicata Deuzelina
console.log('7. VT_FLASH_DZM (TOTAL Á PAGAR, diferença aditiva, Ajuda de Custo, fallback Sábado, duplicata)...');
const dzmMainP = buildPdfPageLayout(16, [
  { str: 'DZM - JULHO/2026', x: 275, y: 510 },
  { str: 'COLABORADOR:', x: 50, y: 457 },
  { str: 'ITINERÁRIO', x: 172, y: 457 },
  { str: 'TOTAL SEG A SEXTA', x: 530, y: 457 },
  { str: '5 Deuzelina Almeida e Silva', x: 45, y: 449 },
  { str: 'Praia Grande', x: 170, y: 449 },
  { str: 'R$ 220,50', x: 534, y: 449 },
  { str: 'TOTAL GERAL: R$ 220,50', x: 273, y: 442 },
  { str: 'SÁBADO', x: 334, y: 426 },
  { str: 'COLABORADOR:', x: 50, y: 416 },
  { str: 'QTD SABADO', x: 153, y: 416 },
  { str: 'TOTAL SÁBADO', x: 470, y: 416 },
  { str: 'TOTAL Á PAGAR   FLASH FLEXIVEL', x: 532, y: 416 },
  { str: '5 Deuzelina Almeida e Silva', x: 45, y: 408 },
  { str: 'R$ 52,50', x: 490, y: 408 },
  { str: 'R$ 273,00', x: 534, y: 408 },
  { str: 'R$ 570,00', x: 585, y: 408 },
  { str: 'TOTAL GERAL:', x: 50, y: 400 },
  { str: 'R$', x: 534, y: 400 },
  { str: '273,00', x: 562, y: 400 },
  { str: 'R$', x: 585, y: 400 },
  { str: '570,00', x: 626, y: 400 },
]);
const dzmDupP = buildPdfPageLayout(20, dzmMainP.items); // página duplicada com valores idênticos
const dzmDiffP = buildPdfPageLayout(19, [
  { str: 'DZM - JULHO/2026', x: 238, y: 502 },
  { str: 'QUINTA - 09/07/2026', x: 286, y: 441 },
  { str: 'COLABORADOR:', x: 54, y: 430 },
  { str: 'QTD QUINTA', x: 183, y: 430 },
  { str: 'VALOR DIÁRIO:', x: 555, y: 430 },
  { str: '1 Olavo Carvalho', x: 54, y: 420 },
  { str: 'R$ 27,20', x: 560, y: 420 },
  { str: 'TOTAL GERAL: R$ 27,20', x: 54, y: 399 },
]);
const dzmAjudaP = buildPdfPageLayout(23, [
  { str: 'VALE TRANSPORTE - MAIO 2026', x: 282, y: 510 },
  { str: 'COLABORADOR:', x: 51, y: 487 },
  { str: 'ITINERÁRIO', x: 185, y: 487 },
  { str: 'TOTAL SEG A SEXTA', x: 575, y: 487 },
  { str: '1 Wanderley Souza da Silva', x: 45, y: 478 },
  { str: 'Praia Grande', x: 185, y: 478 },
  { str: 'R$ 48,20', x: 581, y: 478 },
  { str: 'COLABORADOR:', x: 51, y: 443 },
  { str: 'TOTAL Á PAGAR', x: 579, y: 443 },
  { str: '1 Wanderley Souza da Silva', x: 45, y: 434 },
  { str: 'Ajuda de Custo rémedio', x: 316, y: 434 },
  { str: 'R$ 189,00', x: 533, y: 434 },
  { str: 'R$ 237,20', x: 581, y: 434 },
]);
const dzmBlankCellP = buildPdfPageLayout(18, [
  { str: 'DZM - JULHO/2026', x: 275, y: 510 },
  { str: 'COLABORADOR:', x: 50, y: 457 },
  { str: 'ITINERÁRIO', x: 172, y: 457 },
  { str: 'TOTAL SEG A SEXTA', x: 530, y: 457 },
  { str: '1 Felipe Dos Santos Souza', x: 45, y: 449 },
  { str: 'Praia Grande', x: 170, y: 449 },
  { str: 'R$ 272,00', x: 534, y: 449 },
  { str: 'COLABORADOR:', x: 50, y: 416 },
  { str: 'QTD SABADO', x: 153, y: 416 },
  { str: 'TOTAL SÁBADO', x: 470, y: 416 },
  { str: 'TOTAL Á PAGAR   FLASH FLEXIVEL', x: 532, y: 416 },
  { str: '1 Felipe Dos Santos Souza', x: 45, y: 408 },
  { str: 'R$ 42,00', x: 490, y: 408 },
  { str: 'R$ 309,33', x: 585, y: 408 },
  { str: 'TOTAL GERAL:', x: 50, y: 400 },
  { str: 'R$', x: 534, y: 400 },
  { str: '314,00', x: 562, y: 400 },
  { str: 'R$', x: 585, y: 400 },
  { str: '309,33', x: 626, y: 400 },
]);

const dzmRes = parseCltPdfPages([dzmMainP, dzmDupP, dzmDiffP, dzmAjudaP, dzmBlankCellP], 'VT_Consolidado_DZM.pdf', 'h5');
assert.strictEqual(dzmRes.warnings.filter((w) => w.type === 'DUPLICATE_PAGE').length, 2, 'Deve bloquear duplicidade de VT e Flash da Deuzelina');
assert.strictEqual(dzmRes.entries.filter((e) => e.employeeName.includes('Deuzelina') && e.category === 'VT').length, 1);
assert.strictEqual(dzmRes.entries.find((e) => e.category === 'AJUDA_CUSTO').amount, 189);
assert.strictEqual(dzmRes.entries.find((e) => e.employeeName.includes('Felipe') && e.category === 'VT').amount, 314, 'Fallback Seg-Sex + Sábado deve recuperar 272+42=314');
console.log('   OK!');

// 8, 9, 10, 11 e 12. Matching tolerante + Merge não-destrutivo + Conflito VA vs Flash + Divergências Pendentes + Relatório
console.log('8/9/10/11/12. Conciliação não-destrutiva, Valor Nível/Bonificação separados, Conflito VA×Flash e Relatório HTML/CSV...');
const employees = [
  { id: 'emp-pako', name: 'Pako Rhuan Cavalcanti de Andrade', company: 'DZM', linkType: 'CLT', document_id: '123.456.789-00' },
  { id: 'emp-flavio', name: 'Flavio Pereira da Silva', company: 'DZM', linkType: 'CLT', document_id: '222.333.444-55' },
];
const existingCosts = [
  {
    id: 'cost-1',
    employee_id: 'emp-pako',
    competencia: '2026-07-01',
    vinculo_tipo: 'CLT',
    valor_fixo: 2500,
    valor_holerite: 2500,
    valor_vt: 180,
    valor_vr: 0,
    valor_cesta: 200,
    valor_bonus: 248.25,
    valor_ajuda_custo: 203.48,
    valor_descontos: 300,
    valor_liquido: 3031.73,
    origem: 'manual',
    verbas_adicionais: { valor_nivel: 203.48 },
  },
];

const testEntries = [
  // Matching com grafia "Pako Ruhan" -> deve casar com emp-pako
  {
    id: 'e1', fileName: 'VT_DZM.pdf', pageNumber: 21, layoutType: 'VT_FLASH_DZM', subSource: 'VT_PRINCIPAL',
    empresa: 'DZM', competencia: '2026-07-01', category: 'VT',
    employeeName: 'PAKO RUHAN CAVALCANTI DE DE ANDRADE', cpf: '', amount: 220,
  },
  // Complemento aditivo de VT em Jul/26 -> soma para 220 + 25 = 245
  {
    id: 'e2', fileName: 'VT_DZM.pdf', pageNumber: 19, layoutType: 'VT_FLASH_DZM', subSource: 'VT_DIFERENCA',
    empresa: 'DZM', competencia: '2026-07-01', category: 'VT',
    employeeName: 'Pako Ruhan Cavalcanti de Andrade', cpf: '', amount: 25, isAdditive: true,
  },
  // Conflito de fonte VA Matriz (320) vs Flash Flexivel (213.33) + conflito contra banco (200)
  {
    id: 'e3', fileName: 'VA_DZM.pdf', pageNumber: 1, layoutType: 'VA_MATRIZ_MENSAL', subSource: 'VA_MATRIZ',
    empresa: 'DZM', competencia: '2026-07-01', category: 'VA_CESTA',
    employeeName: 'Pako Rhuan Cavalcanti de Andrade', cpf: '', amount: 320,
  },
  {
    id: 'e4', fileName: 'VT_DZM.pdf', pageNumber: 21, layoutType: 'VT_FLASH_DZM', subSource: 'FLASH_FLEXIVEL',
    empresa: 'DZM', competencia: '2026-07-01', category: 'VA_CESTA',
    employeeName: 'Pako Ruhan Cavalcanti de Andrade', cpf: '', amount: 213.33,
  },
  // Flávio Valor Nível & Bonificação novos + Colaborador não vinculado (<script> para teste XSS)
  {
    id: 'e5', fileName: 'Bonificacao.pdf', pageNumber: 3, layoutType: 'BONIFICACAO_NIVEIS', subSource: 'BONIFICACAO_PDF',
    empresa: 'DZM', competencia: '2026-07-01', category: 'VALOR_NIVEL',
    employeeName: 'Flavio Pereira da Silva', cpf: '', amount: 203.48, nivelLabel: 'Nível 2',
  },
  {
    id: 'e6', fileName: 'Bonificacao.pdf', pageNumber: 3, layoutType: 'BONIFICACAO_NIVEIS', subSource: 'BONIFICACAO_PDF',
    empresa: 'DZM', competencia: '2026-07-01', category: 'BONIFICACAO',
    employeeName: 'Flavio Pereira da Silva', cpf: '', amount: 248.25, nivelLabel: 'Nível 2',
  },
  {
    id: 'e7', fileName: 'VT_DZM.pdf', pageNumber: 21, layoutType: 'VT_FLASH_DZM', subSource: 'VT_PRINCIPAL',
    empresa: 'DZM', competencia: '2026-07-01', category: 'VT',
    employeeName: 'Visitante <script>alert(1)</script>', cpf: '', amount: 150,
  },
];

const plan = buildCltReconciliationPlan({
  entries: testEntries,
  employees,
  existingCosts,
  warnings: [],
});

const pakoRow = plan.rows.find((r) => r.matchedEmployeeId === 'emp-pako');
assert.ok(pakoRow, 'Pako Ruhan deve casar com Pako Rhuan');
assert.strictEqual(pakoRow.cells.VT.proposedValue, 245, 'VT principal 220 + aditivo 25 = 245');
assert.strictEqual(pakoRow.cells.VT.status, 'CONFLICT');
assert.strictEqual(pakoRow.cells.VA_CESTA.hasSourceConflict, true, 'VA Matriz vs Flash Flexível deve abrir conflito de fontes');
assert.strictEqual(pakoRow.cells.VA_CESTA.proposedValue, 320, 'VA_MATRIZ é priorizado como candidato default');

// Pako: aprova VT (USE_NEW = 245) e decide MANTER ATUAL em VA_CESTA (gera divergência pendente!)
let updatedRows = plan.rows.map((r) => {
  if (r.rowId === pakoRow.rowId) {
    let next = updateCellDecision(r, 'VT', { decision: 'USE_NEW' });
    next = updateCellDecision(next, 'VA_CESTA', { decision: 'KEEP_CURRENT', auditorNote: 'Conferir cartão Flash' });
    return next;
  }
  return r;
});

const commitOut = buildNonDestructiveCommitAndDivergences(updatedRows, existingCosts, []);
assert.strictEqual(commitOut.commitPayloads.length, 2, 'Pako e Flavio geram payloads');

const pakoCommit = commitOut.commitPayloads.find((p) => p.employee_id === 'emp-pako');
assert.strictEqual(pakoCommit.valor_vt, 245, 'VT atualizado para 245');
assert.strictEqual(pakoCommit.valor_cesta, 200, 'VA_CESTA preservado em 200 (Manter Atual)');
assert.strictEqual(pakoCommit.valor_holerite, 2500, 'Folha existente no banco foi 100% preservada');
assert.strictEqual(pakoCommit.valor_bonus, 248.25, 'Bonificação existente no banco preservada');
assert.strictEqual(pakoCommit.valor_ajuda_custo, 203.48, 'Valor Nível existente preservado');
assert.strictEqual(pakoCommit.valor_incentivos, 0, 'Nunca gravar em valor_incentivos para CLT');

const flavioCommit = commitOut.commitPayloads.find((p) => p.employee_id === 'emp-flavio');
assert.strictEqual(flavioCommit.valor_bonus, 248.25, 'Bonificação gravada em valor_bonus');
assert.strictEqual(flavioCommit.valor_ajuda_custo, 203.48, 'Valor Nível gravado em valor_ajuda_custo');
assert.strictEqual(flavioCommit.verbas_adicionais.valor_nivel, 203.48, 'Valor Nível rastreado separadamente em verbas_adicionais');
assert.strictEqual(HR_CATEGORY_LABELS.VALOR_NIVEL, 'Valor Nível');
assert.strictEqual(HR_CATEGORY_LABELS.BONIFICACAO, 'Bonificação');

// Divergências pendentes: Pako VA_CESTA (Keep Current) + Visitante Unmatched
assert.strictEqual(commitOut.pendingDivergences.length, 2);
const html = generateDivergenceReportHtml(commitOut.pendingDivergences, { fileNames: ['VA_DZM.pdf', 'VT_DZM.pdf'] });
assert.strictEqual(html.includes('<script>alert(1)</script>'), false, 'HTML deve escapar XSS');
assert.strictEqual(/violet|purple|#8b5cf6|#7c3aed/i.test(html), false, 'Relatório HTML proibido de conter roxo/violeta');
const csv = generateDivergenceReportCsv(commitOut.pendingDivergences);
assert.strictEqual(csv.startsWith('\uFEFF'), true, 'CSV deve conter BOM UTF-8');

// Relink manual deve recomputar status
const unmatchedRow = plan.rows.find((r) => !r.matchedEmployeeId);
const relinked = relinkReconciliationRow(unmatchedRow, employees[1], existingCosts);
assert.strictEqual(relinked.matchedEmployeeId, 'emp-flavio');

// Caso vazio / zero
const emptyRes = parseCltPdfPages([], 'vazio.pdf', '');
assert.strictEqual(emptyRes.entries.length, 0);
const emptyPlan = buildCltReconciliationPlan({ entries: [], employees, existingCosts: [] });
assert.strictEqual(emptyPlan.rows.length, 0);

console.log('   OK!');

// 13. Transição completa de decisões em conflito (PENDING_DIVERGENCE -> USE_NEW -> ADD_COMPLEMENT -> KEEP_CURRENT)
console.log('13. Transição de decisões e estatísticas ao vivo ao clicar em Usar Novo / Somar / Manter Atual...');
const baseStats = computeReconciliationStats([pakoRow]);
assert.strictEqual(baseStats.pendingDivergenceCount, 2, 'Ambos conflitos de Pako iniciam como pendentes');
assert.strictEqual(baseStats.approvedCellsCount, 0);

const afterUseNew = updateCellDecision(pakoRow, 'VT', { decision: 'USE_NEW' });
assert.strictEqual(afterUseNew.cells.VT.effectiveNewValue, 245);
assert.strictEqual(computeReconciliationStats([afterUseNew]).approvedCellsCount, 1);
assert.strictEqual(computeReconciliationStats([afterUseNew]).pendingDivergenceCount, 1);

const afterSum = updateCellDecision(afterUseNew, 'VA_CESTA', { decision: 'ADD_COMPLEMENT' });
assert.strictEqual(afterSum.cells.VA_CESTA.effectiveNewValue, 520, '200 atual + 320 novo = 520');
assert.strictEqual(computeReconciliationStats([afterSum]).approvedCellsCount, 2);
assert.strictEqual(computeReconciliationStats([afterSum]).pendingDivergenceCount, 0);

const afterKeep = updateCellDecision(afterSum, 'VA_CESTA', { decision: 'KEEP_CURRENT' });
assert.strictEqual(afterKeep.cells.VA_CESTA.effectiveNewValue, 200);
assert.strictEqual(computeReconciliationStats([afterKeep]).approvedCellsCount, 1);
assert.strictEqual(computeReconciliationStats([afterKeep]).pendingDivergenceCount, 1);
console.log('   OK!');

// 14 & 15 & 16. Matriz de Cobertura & Lacunas CLT + Filtros + CSV + Caso vazio
console.log('14/15/16. buildCltBenefitsCoverageMatrix (MISSING_VT, MISSING_VA_VR, BENEFIT_WITHOUT_PAYROLL, MISSING_PAYROLL_IN_MONTH) + CSV...');
const covEmployees = [
  { id: 'c1', name: 'Flavio Silva', company: 'DZM', linkType: 'CLT', status: 'Ativo', start_date: '2026-01-10' },
  { id: 'c2', name: 'Lorran Oliveira', company: 'MarBR', linkType: 'CLT', status: 'Ativo', start_date: '2026-06-01' },
  { id: 'pj1', name: 'Empresa PJ LTDA', company: 'DZM', linkType: 'PJ', status: 'Ativo', start_date: '2026-01-01' },
];
const covCosts = [
  // c1 em Maio: completo (Folha + VT + VA); em Junho: falta VT e VA; em Julho: sem nenhum lançamento (MISSING_PAYROLL_IN_MONTH)
  { id: 'm1', employee_id: 'c1', competencia: '2026-05-01', vinculo_tipo: 'CLT', valor_holerite: 2200, valor_vt: 300, valor_cesta: 320 },
  { id: 'm2', employee_id: 'c1', competencia: '2026-06-01', vinculo_tipo: 'CLT', valor_holerite: 2200, valor_vt: 0, valor_cesta: 0 },
  // c1 tem folha de outro DZM em Julho para ativar detecção de mês em aberto
  { id: 'c3', employee_id: 'c3-other', competencia: '2026-07-01', vinculo_tipo: 'CLT', valor_holerite: 2000 },
  // c2 (admitido em Junho): em Maio não deve cobrar mês em aberto! Em Julho tem benefício sem folha
  { id: 'm3', employee_id: 'c2', competencia: '2026-06-01', vinculo_tipo: 'CLT', valor_holerite: 2211, valor_vt: 284, valor_vr: 551, valor_cesta: 315 },
  { id: 'm4', employee_id: 'c2', competencia: '2026-07-01', vinculo_tipo: 'CLT', valor_holerite: 0, valor_vt: 284 },
];
covEmployees.push({ id: 'c3-other', name: 'Outro DZM', company: 'DZM', linkType: 'CLT', status: 'Ativo', start_date: '2026-01-01' });

const matrix = buildCltBenefitsCoverageMatrix({
  employees: covEmployees,
  monthlyCosts: covCosts,
  competencias: ['2026-05-01', '2026-06-01', '2026-07-01'],
});
assert.strictEqual(matrix.rows.some((r) => r.employeeId === 'pj1'), false, 'PJs nunca devem entrar na auditoria CLT');
const c1Row = matrix.rows.find((r) => r.employeeId === 'c1');
assert.strictEqual(c1Row.months['2026-06-01'].gaps.includes('MISSING_VT'), true);
assert.strictEqual(c1Row.months['2026-06-01'].gaps.includes('MISSING_VA_VR'), true);
assert.strictEqual(c1Row.months['2026-07-01'].gaps.includes('MISSING_PAYROLL_IN_MONTH'), true);

const c2Row = matrix.rows.find((r) => r.employeeId === 'c2');
assert.strictEqual(c2Row.months['2026-05-01'].gaps.length, 0, 'Não deve cobrar mês anterior à admissão de c2');
assert.strictEqual(c2Row.months['2026-07-01'].gaps.includes('BENEFIT_WITHOUT_PAYROLL'), true);

const filteredMarBr = buildCltBenefitsCoverageMatrix({
  employees: covEmployees,
  monthlyCosts: covCosts,
  empresaFilter: 'MarBR',
  gapFilter: 'BENEFIT_WITHOUT_PAYROLL',
});
assert.strictEqual(filteredMarBr.rows.length, 1);
assert.strictEqual(filteredMarBr.rows[0].employeeId, 'c2');

const emptyCov = buildCltBenefitsCoverageMatrix({ employees: [], monthlyCosts: [] });
assert.strictEqual(emptyCov.rows.length, 0);
assert.strictEqual(emptyCov.summary.totalGaps, 0);

const covCsv = generateCoverageGapsCsv(matrix);
assert.strictEqual(covCsv.startsWith('\uFEFF'), true);
assert.strictEqual(covCsv.includes('Sem VT lançado'), true);
assert.strictEqual(covCsv.includes('Benefício sem Folha'), true);
console.log('   OK!');

// 17. Motor contábil 2 Blocos CLT (Retidos p/ Terceiros + FGTS vs Abatimentos Reais de Custo) — Caso Lorran
console.log('17. calculateRowFinancials & resolveCltCostTotal (2 Blocos Contábeis CLT — Caso Lorran)...');
const { calculateRowFinancials, resolveCltCostTotal } = peopleHrSvc;
const lorranCost = {
  id: 'lorran-2026-07',
  employee_id: 'emp-lorran',
  competencia: '2026-07-01',
  vinculo_tipo: 'CLT',
  valor_holerite: 2211.68,
  inss_empregado: 174.73,
  valor_pensao_alimenticia: 509.24,
  desconto_vt: 132.70,
  desconto_adiantamento: 884.67,
  valor_adiantamento: 884.67,
  valor_descontos: 1701.34,
  valor_fgts: 176.93,
  valor_vt: 284.00,
  valor_vr: 551.00,
  valor_cesta: 315.00,
  valor_fixo: 2211.68,
};
const lorranFin = calculateRowFinancials(lorranCost, true);
assert.strictEqual(lorranFin.retidosTerceiros, 683.97, 'INSS 174.73 + Pensão 509.24 = 683.97');
assert.strictEqual(lorranFin.retidosTerceirosComFgts, 860.90, 'Terceiros 683.97 + FGTS 176.93 = 860.90');
assert.strictEqual(lorranFin.descontosAbatimentoCusto, 132.70, 'Apenas VT 6% (132.70) abate custo empresa');
assert.strictEqual(lorranFin.realTotal, 2545.01, 'Líquido Folha (Sem Repasses/FGTS) = 2545.01');
assert.strictEqual(lorranFin.custoEmpresaTotal, 3405.91, 'Custo Empresa (Com Repasses+FGTS) = 3405.91');
assert.strictEqual(resolveCltCostTotal(lorranFin, true), 3405.91);
assert.strictEqual(resolveCltCostTotal(lorranFin, false), 2545.01);
assert.strictEqual(Math.round((lorranFin.custoEmpresaTotal - lorranFin.realTotal) * 100) / 100, 860.90);
console.log('   OK!');

// 18. Edição inline na auditoria (overrideAmount + overridePayrollPatch) e desconto VR/VA em folha (rubrica 311/9383)
console.log('18. updateCellDecision (overrideAmount + overridePayrollPatch) e desconto_beneficios_folha (311/9383)...');
const costComDescBenef = {
  ...lorranCost,
  valor_descontos: 1766.34,
  verbas_adicionais: { desconto_beneficios_folha: 65.00 },
};
const finComDescBenef = calculateRowFinancials(costComDescBenef, true);
assert.strictEqual(finComDescBenef.descBeneficiosFolha, 65.00);
assert.strictEqual(finComDescBenef.descontosAbatimentoCusto, 197.70, 'VT 132.70 + Desc. VR/VA 65.00 = 197.70');
assert.strictEqual(finComDescBenef.custoEmpresaTotal, 3340.91, '3405.91 - 65.00 = 3340.91');

const folhaPlan = buildCltReconciliationPlan({
  entries: [
    {
      id: 'entry-folha-inline',
      sourceType: 'EXTRATO_DOMINIO',
      category: 'FOLHA',
      company: 'MarBR',
      competencia: '2026-08-01',
      employeeName: 'Flavio Pereira da Silva',
      cpf: '22233344455',
      amount: 2200,
      sourceFile: 'EXTRATOS_MAR_BRASIL.pdf',
      sourcePage: 1,
      rawSummary: 'Folha Agosto',
      payrollPayload: {
        valor_holerite: 2200,
        valor_fixo: 2200,
        valor_hora_extra: 0,
        valor_adicional_not: 0,
        salario_familia: 0,
        valor_ferias: 0,
        valor_decimo_terceiro: 0,
        valor_rescisao: 0,
        valor_outros_recebidos: 0,
        inss_empregado: 175,
        irrf_empregado: 0,
        desconto_vt_6: 132,
        valor_adiantamento: 0,
        valor_faltas: 0,
        dias_faltas: 0,
        valor_consignado: 0,
        valor_pensao_alimenticia: 0,
        desconto_beneficios_folha: 40,
        valor_descontos: 347,
        valor_fgts: 176,
        retidos_terceiros_total: 175,
        retidos_terceiros_com_fgts: 351,
        descontos_abatimento_custo: 172,
      },
    },
  ],
  employees,
  existingCosts: [],
});
assert.strictEqual(folhaPlan.rows.length, 1);
const folhaRowEdited = updateCellDecision(folhaPlan.rows[0], 'FOLHA', {
  decision: 'USE_NEW',
  overrideAmount: 2500,
  overridePayrollPatch: { valor_fgts: 200, desconto_vt_6: 150 },
});
assert.strictEqual(folhaRowEdited.cells.FOLHA.effectiveNewValue, 2500);
assert.strictEqual(folhaRowEdited.cells.FOLHA.payrollPayload.valor_fgts, 200);
assert.strictEqual(folhaRowEdited.cells.FOLHA.payrollPayload.desconto_vt_6, 150);

const editedCommitOut = buildNonDestructiveCommitAndDivergences([folhaRowEdited], [], []);
assert.strictEqual(editedCommitOut.commitPayloads.length, 1);
assert.strictEqual(editedCommitOut.commitPayloads[0].valor_holerite, 2500);
assert.strictEqual(editedCommitOut.commitPayloads[0].valor_fgts, 200);
assert.strictEqual(editedCommitOut.commitPayloads[0].verbas_adicionais.desconto_vt, 150);
assert.strictEqual(editedCommitOut.commitPayloads[0].verbas_adicionais.desconto_beneficios_folha, 40);
console.log('   OK!');

// 19. Caso CLT sem FGTS/sem repasses (custoEmpresaTotal === realTotal) e Caso PJ (toggle inalterado)
console.log('19. Caso CLT zerado sem FGTS/terceiros e Caso PJ inalterado...');
const cltSemEncargos = calculateRowFinancials({
  id: 'clt-zero-enc',
  employee_id: 'emp-flavio',
  competencia: '2026-08-01',
  vinculo_tipo: 'CLT',
  valor_holerite: 2000,
  desconto_vt: 120,
  valor_descontos: 120,
  valor_fgts: 0,
  inss_empregado: 0,
}, true);
assert.strictEqual(cltSemEncargos.retidosTerceirosComFgts, 0);
assert.strictEqual(cltSemEncargos.custoEmpresaTotal, 1880);
assert.strictEqual(cltSemEncargos.realTotal, 1880);

const pjFin = calculateRowFinancials({
  id: 'pj-row',
  employee_id: 'pj-1',
  competencia: '2026-08-01',
  vinculo_tipo: 'PJ',
  valor_fixo: 5000,
  valor_bonus: 500,
  valor_glosa_base: 200,
}, false);
assert.strictEqual(resolveCltCostTotal(pjFin, true), pjFin.realTotal);
assert.strictEqual(resolveCltCostTotal(pjFin, false), pjFin.realTotal);
assert.strictEqual(pjFin.realTotal, 5300);
console.log('   OK!');

// 20. Exceções de Folha CLT (Extrato Lorran 11/2026: 51 Líquido Rescisão + 988 Afastamento c/ espelho 8398 + 991 Estouro + 208 Pensão)
console.log('20. Exceções de Folha CLT (Extrato Domínio real Lorran 11/2026 — 3 Blocos Contábeis)...');
const lorranRescPage = buildPdfPageLayout(15, [
  { str: 'EXTRATO MENSAL', x: 240, y: 775 },
  { str: 'Empresa: 648 - MAR BRASIL SERVICOS E LOCACOES LTDA Página: 1/2', x: 20, y: 760 },
  { str: 'Cálculo: Folha Mensal Emissão: 02/12/2026', x: 20, y: 745 },
  { str: 'Competência: 11/2026', x: 20, y: 730 },
  { str: 'Empr.: 2 LORRAN RODRIGUES DE OLIVEIRA Situação: Demitido CPF: 426.879.168-03', x: 20, y: 700 },
  { str: '8398 HORAS AFASTAMENTO CARCERE 36,67 368,61 P', x: 20, y: 660 },
  { str: '51 LIQUIDO RESCISAO 0,00 6.251,43 D', x: 300, y: 660 },
  { str: '9179 SALDO DE SALARIO HORAS 80,67 810,95 P', x: 20, y: 645 },
  { str: '988 DESCONTO HORAS AFASTADAS 36,67 368,61 D', x: 300, y: 645 },
  { str: '8125 REFLEXO HORAS EXTRAS DSR 0,00 15,31 P', x: 20, y: 630 },
  { str: '826 INSS SOBRE RESCISAO 7,50 67,13 D', x: 300, y: 630 },
  { str: '9382 VALE ALIMENTACAO 168,00 168,00 P', x: 20, y: 615 },
  { str: '989 INSS 13 SAL.RESCISAO 7,90 174,73 D', x: 300, y: 615 },
  { str: '150 HORAS EXTRAS 50% 4,57 68,91 P', x: 20, y: 600 },
  { str: '991 ESTOURO MES ANTERIOR 151,79 151,79 D', x: 300, y: 600 },
  { str: '8550 13 SALARIO INTEGRAL RESCISAO 10,00 1.843,07 P', x: 20, y: 585 },
  { str: '208 PENSAO ALIMENTICIA 25% 25,00 2.257,28 D', x: 300, y: 585 },
  { str: '9592 13o 1/12 INDENIZADO 2,00 368,61 P', x: 20, y: 570 },
  { str: '28 FERIAS VENCIDAS 1,00 2.211,68 P', x: 20, y: 555 },
  { str: '64 1/3 FERIAS RESCISAO 33,33 737,23 P', x: 20, y: 540 },
  { str: '811 FERIAS 1/12 INDENIZADO 1,00 184,31 P', x: 20, y: 525 },
  { str: '8126 1/3 FERIAS INDENIZADAS RESC 33,33 61,44 P', x: 20, y: 510 },
  { str: '9591 AVISO PREVIO 33,00 2.432,85 P', x: 20, y: 495 },
  { str: 'ND: 1 Proventos: 9.270,97 Descontos: 9.270,97 Informativa: 1576,11 Valor FGTS: 1.576,11 Líquido: 0,00', x: 20, y: 460 },
]);
const lorranRescParsed = parseCltPdfPages([lorranRescPage], 'EXTRATOS_MAR_BRASIL.pdf', 'h-lorran');
assert.strictEqual(lorranRescParsed.entries.length, 1);
const lrPayload = lorranRescParsed.entries[0].payrollPayload;
assert.strictEqual(lrPayload.valor_holerite, 9270.97);
assert.strictEqual(lrPayload.inss_empregado, 241.86, '67.13 + 174.73 = 241.86');
assert.strictEqual(lrPayload.valor_pensao_alimenticia, 2257.28, '208 PENSAO ALIMENTICIA');
assert.strictEqual(lrPayload.desconto_afastamentos, 368.61, '988 DESCONTO HORAS AFASTADAS');
assert.strictEqual(lrPayload.desconto_estouro_anterior, 151.79, '991 ESTOURO MES ANTERIOR');
assert.strictEqual(lrPayload.circulacao_pago_mes, 6251.43, '51 LIQUIDO RESCISAO');
assert.strictEqual(lrPayload.descontos_abatimento_custo, 520.40, '368.61 + 151.79 = 520.40');
assert.strictEqual(lrPayload.retidos_terceiros_com_fgts, 4075.25, '241.86 + 2257.28 + 1576.11 = 4075.25');
assert.strictEqual(lrPayload.unclassified_descontos_total, 0);

const rub988 = lrPayload.exception_rubricas.find((r) => r.codigo === '988');
assert.ok(rub988 && rub988.mirrorProvento, 'Deve detectar provento espelho 8398 em 988');
assert.strictEqual(rub988.mirrorProvento.valor, 368.61);

const lorranRescPlan = buildCltReconciliationPlan({
  entries: lorranRescParsed.entries,
  employees: [
    ...employees,
    { id: 'emp-lorran', name: 'LORRAN RODRIGUES DE OLIVEIRA', company: 'MarBR', linkType: 'CLT', document_id: '426.879.168-03' },
  ],
  existingCosts: [],
});
const lorranCommit = buildNonDestructiveCommitAndDivergences(lorranRescPlan.rows, [], []);
assert.strictEqual(lorranCommit.commitPayloads.length, 1);
const lorranFinResc = calculateRowFinancials(lorranCommit.commitPayloads[0], true);
assert.strictEqual(lorranFinResc.realTotal, 6251.43, 'Sem Repasses: Líquido Rescisão pago ao colaborador');
assert.strictEqual(lorranFinResc.custoEmpresaTotal, 10326.68, 'Com Repasses+FGTS: 9270.97 - 520.40 + 1576.11 = 10326.68');
assert.strictEqual(
  Math.round((lorranFinResc.custoEmpresaTotal - lorranFinResc.realTotal) * 100) / 100,
  4075.25,
  'Diferença exata entre Custo Empresa e Pago ao Colaborador = Terceiros + FGTS'
);
console.log('   OK!');

// 21. Rubrica inédita (UNCLASSIFIED) -> reclassificação manual/IA + aplicação automática de regra memorizada
console.log('21. Rubrica inédita UNCLASSIFIED -> reclassificação e applyLearnedRulesToPayrollPayload...');
const customPage = buildPdfPageLayout(2, [
  { str: 'EXTRATO MENSAL', x: 240, y: 775 },
  { str: 'Empresa: 1 - DZM SERVICOS Página: 1/1', x: 20, y: 760 },
  { str: 'Competência: 11/2026', x: 20, y: 730 },
  { str: 'Empr.: 10 Flavio Pereira da Silva Situação: Ativo CPF: 222.333.444-55', x: 20, y: 700 },
  { str: '8781 HORAS NORMAIS 220,00 2.500,00 P', x: 20, y: 660 },
  { str: '777 DESCONTO DANO MATERIAL 1,00 120,00 D', x: 300, y: 660 },
  { str: 'ND: 1 Proventos: 2.500,00 Descontos: 120,00 Valor FGTS: 200,00 Líquido: 2.380,00', x: 20, y: 620 },
]);
const customParsed = parseCltPdfPages([customPage], 'EXTRATOS_DZM.pdf', 'h-custom');
const cp = customParsed.entries[0].payrollPayload;
assert.strictEqual(cp.unclassified_descontos_total, 120);
assert.strictEqual(cp.exception_rubricas[0].block, 'UNCLASSIFIED');

const ruleKey = normalizePayrollRubricaRuleKey('777', 'DESCONTO DANO MATERIAL');
const learnedApplied = applyLearnedRulesToPayrollPayload(cp, {
  [ruleKey]: {
    ruleKey,
    codigo: '777',
    descricao: 'DESCONTO DANO MATERIAL',
    block: 'BLOCO_2_ABATIMENTO_CUSTO',
    updatedAt: '2026-12-16T12:00:00Z',
  },
});
assert.strictEqual(learnedApplied.unclassified_descontos_total, 0);
assert.strictEqual(learnedApplied.outros_abatimentos_custo, 120);
assert.strictEqual(learnedApplied.descontos_abatimento_custo, 120);
console.log('   OK!');

// 22. Férias pagas no mês (3A) vs reclassificada como já paga em mês anterior (3B)
console.log('22. Líquido Férias 3A (Pago no Mês) vs 3B (Já Pago Anterior)...');
const feriasPage = buildPdfPageLayout(3, [
  { str: 'EXTRATO MENSAL', x: 240, y: 775 },
  { str: 'Empresa: 1 - DZM SERVICOS Página: 1/1', x: 20, y: 760 },
  { str: 'Competência: 11/2026', x: 20, y: 730 },
  { str: 'Empr.: 10 Flavio Pereira da Silva Situação: Ativo CPF: 222.333.444-55', x: 20, y: 700 },
  { str: '28 FERIAS NORMAIS 30,00 3.000,00 P', x: 20, y: 660 },
  { str: '99 LIQUIDO DE FERIAS 1,00 2.700,00 D', x: 300, y: 660 },
  { str: '998 I.N.S.S. 10,00 300,00 D', x: 300, y: 645 },
  { str: 'ND: 1 Proventos: 3.000,00 Descontos: 3.000,00 Valor FGTS: 240,00 Líquido: 0,00', x: 20, y: 610 },
]);
const feriasParsed = parseCltPdfPages([feriasPage], 'EXTRATOS_DZM.pdf', 'h-ferias');
const fp3A = feriasParsed.entries[0].payrollPayload;
assert.strictEqual(fp3A.circulacao_pago_mes, 2700);
const fin3A = calculateRowFinancials(
  {
    vinculo_tipo: 'CLT',
    valor_holerite: fp3A.valor_holerite,
    valor_descontos: fp3A.valor_descontos,
    inss_empregado: fp3A.inss_empregado,
    valor_fgts: fp3A.valor_fgts,
    verbas_adicionais: { circulacao_pago_mes: fp3A.circulacao_pago_mes },
  },
  true
);
assert.strictEqual(fin3A.realTotal, 2700);
assert.strictEqual(fin3A.custoEmpresaTotal, 3240, '3000 + 240 FGTS = 3240');

const fp3B = recomputePayrollPayloadFromExceptions(
  fp3A,
  fp3A.exception_rubricas.map((e) => ({ ...e, block: 'BLOCO_3_CIRCULACAO_MES_ANTERIOR' }))
);
assert.strictEqual(fp3B.circulacao_pago_mes, 0);
assert.strictEqual(fp3B.circulacao_ja_pago_anterior, 2700);
const fin3B = calculateRowFinancials(
  {
    vinculo_tipo: 'CLT',
    valor_holerite: fp3B.valor_holerite,
    valor_descontos: fp3B.valor_descontos,
    inss_empregado: fp3B.inss_empregado,
    valor_fgts: fp3B.valor_fgts,
    verbas_adicionais: {
      circulacao_pago_mes: fp3B.circulacao_pago_mes,
      circulacao_ja_pago_anterior: fp3B.circulacao_ja_pago_anterior,
    },
  },
  true
);
assert.strictEqual(fin3B.realTotal, 0, 'Não soma novamente quando já pago em mês anterior');
assert.strictEqual(fin3B.custoEmpresaTotal, 540, 'Apenas INSS (300) + FGTS (240) da competência');
console.log('   OK!');

// 23. Sub-rubricas divergentes na Folha Mensal mesmo quando Proventos empatam (Conciliar PDFs)
console.log('23. Conciliação detecta conflito em sub-rubricas de Folha quando Proventos empatam...');
const lorranEmp = [
  {
    id: 'emp-lorran-sub',
    name: 'Lorran Rodrigues de Oliveira',
    company: 'MarBR',
    linkType: 'CLT',
    document_id: '42687916803',
  },
];
const lorranExistingCosts = [
  {
    id: 'cost-lorran-09',
    employee_id: 'emp-lorran-sub',
    competencia: '2026-09-01',
    vinculo_tipo: 'CLT',
    valor_fixo: 2366.39,
    valor_holerite: 2366.39,
    valor_vt: 250,
    inss_empregado: 180,
    valor_fgts: 189.31,
    verbas_adicionais: {
      inss_empregado: 180,
      valor_fgts: 189.31,
      desconto_vt: 0,
    },
  },
];
const lorranPlan = buildCltReconciliationPlan({
  entries: [
    {
      layoutType: 'DOMINIO_EXTRATO',
      category: 'FOLHA',
      subSource: 'DOMINIO_MENSAL',
      fileName: 'EXTRATOS_MAR_BRASIL.pdf',
      pageNumber: 5,
      competencia: '2026-09-01',
      empresa: 'MarBR',
      employeeName: 'Lorran Rodrigues de Oliveira',
      cpf: '42687916803',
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
  employees: lorranEmp,
  existingCosts: lorranExistingCosts,
  warnings: [],
});
assert.strictEqual(lorranPlan.rows.length, 1);
const lorranFolhaCell = lorranPlan.rows[0].cells.FOLHA;
assert.strictEqual(lorranFolhaCell.status, 'CONFLICT');
assert.strictEqual(lorranFolhaCell.decision, 'PENDING_DIVERGENCE');
assert.strictEqual(lorranFolhaCell.payrollSubDiffs.length, 1);
assert.strictEqual(lorranFolhaCell.payrollSubDiffs[0].field, 'desconto_vt_6');

const approvedLorranRow = updateCellDecision(lorranPlan.rows[0], 'FOLHA', { decision: 'USE_NEW' });
const commitLorran = buildNonDestructiveCommitAndDivergences([approvedLorranRow], lorranExistingCosts, []);
assert.strictEqual(commitLorran.commitPayloads.length, 1);
assert.strictEqual(commitLorran.commitPayloads[0].verbas_adicionais.desconto_vt, 132.7);
assert.strictEqual(commitLorran.commitPayloads[0].valor_vt, 250, 'Deve preservar valor_vt existente no banco');
console.log('   OK!');

console.log('\n✅ TODOS OS 23 CENÁRIOS DA AUDITORIA & CONCILIAÇÃO CLT MULTI-PDF PASSARAM COM SUCESSO!');
