const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('=== TESTES UNITÁRIOS: EXPORTADOR PDF DE TERCEIRIZAÇÃO ===\n');

const capturedPdfTexts = [];
const capturedAutoTables = [];
let savedFilename = '';

function loadOutsourcingPdfModule() {
  const srcPath = path.resolve(__dirname, '../src/services/outsourcing-pdf.service.ts');
  const src = fs.readFileSync(srcPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  const mockAutoTable = Object.assign(
    (_doc, cfg) => {
      capturedAutoTables.push(cfg);
    },
    {
      __esModule: true,
      default: (_doc, cfg) => {
        capturedAutoTables.push(cfg);
      },
    }
  );

  function MockJsPdf() {
    this.setFont = () => {};
    this.setFontSize = () => {};
    this.setTextColor = () => {};
    this.setFillColor = () => {};
    this.setDrawColor = () => {};
    this.setLineWidth = () => {};
    this.roundedRect = () => {};
    this.line = () => {};
    this.getNumberOfPages = () => 1;
    this.setPage = () => {};
    this.addPage = () => {};
    this.splitTextToSize = (txt) => [String(txt)];
    this.text = (txt) => {
      if (Array.isArray(txt)) capturedPdfTexts.push(...txt);
      else capturedPdfTexts.push(String(txt));
    };
    this.save = (filename) => {
      savedFilename = String(filename || '');
    };
    this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    this.lastAutoTable = { finalY: 95 };
  }

  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (req) => {
      if (req === 'jspdf') return { jsPDF: MockJsPdf };
      if (req === 'jspdf-autotable') return mockAutoTable;
      return require(req);
    },
    console,
    Intl,
  });

  return mod.exports;
}

const pdfMod = loadOutsourcingPdfModule();
const {
  computeOutsourcingPdfRowTotal,
  filterOutsourcingRowsForReport,
  detectActiveOutsourcingColumns,
  prepareOutsourcingPdfData,
  OutsourcingPdfService,
} = pdfMod;

const makeRow = (overrides = {}) => ({
  id: 'r-1',
  name: 'Colaborador Padrão',
  location: 'Rancho da Praia',
  employeeType: 'CLT',
  isManual: false,
  valorBruto: 0,
  valorDesconto: 0,
  valorLiquido: 0,
  valorBonus: 0,
  valorComissao: 0,
  valorAjudaCusto: 0,
  valorVR: 0,
  valorVT: 0,
  valorSeguro: 0,
  valorFGTS: 0,
  valorGPS: 0,
  valorDecTerceiro: 0,
  valorFerias: 0,
  valorOutros: 0,
  valorEmprestimo: 0,
  customValues: {},
  ...overrides,
});

const baseRows = [
  makeRow({
    id: 'row-1',
    name: 'João Silva',
    location: 'Rancho da Praia',
    employeeType: 'CLT',
    valorBruto: 3000,
    valorDesconto: 200,
    valorLiquido: 2800,
    valorVR: 600,
    valorVT: 200,
    valorFGTS: 240,
    customValues: { c_adicional: 160 },
  }), // total = 4000
  makeRow({
    id: 'row-2',
    name: 'Maria Oliveira',
    location: 'Matriz Salvador',
    employeeType: 'CLT',
    valorBruto: 5000,
    valorLiquido: 5000,
    valorBonus: 1000,
  }), // total = 6000
  makeRow({
    id: 'row-3',
    name: 'Carlos Estagiário',
    location: 'Rancho da Praia',
    employeeType: 'Estagio',
    valorBruto: 1200,
    valorLiquido: 1200,
  }), // total = 1200
  makeRow({
    id: 'row-4',
    name: 'Zero Inativo',
    location: 'Galpão Logístico',
    employeeType: 'Outro',
    valorBruto: 0,
    valorLiquido: 0,
  }), // total = 0
];

const baseDataset = {
  allRows: baseRows,
  customColumns: [
    { id: 'c_adicional', label: 'Adicional Noturno' },
    { id: 'c_vazia', label: 'Coluna Zerada' },
  ],
  repassLines: [
    { id: 'rep-1', date: '2026-12-05', bank: 'Itaú', amount: 8000, notes: '1ª parcela' },
    { id: 'rep-2', date: '2026-12-10', bank: 'Omie.Cash', amount: 4500, notes: '2ª parcela' },
  ],
  taxInputMode: 'rate',
  taxRate: 5,
  taxFixedAmount: 560,
  adminFeeMode: 'rate',
  adminFeeRate: 10,
  adminFeeFixedAmount: 1120,
};

// 1. Caso padrão (recorte integral)
console.log('1. Validando caso padrão (recorte integral)...');
const fullPrepared = prepareOutsourcingPdfData(baseDataset, {}, { competencia: '2026-12' });
assert.strictEqual(fullPrepared.isPartialScope, false);
assert.strictEqual(fullPrepared.filteredRows.length, 4);
assert.strictEqual(fullPrepared.subtotal, 11200);
assert.strictEqual(fullPrepared.calculatedTax, 560); // 5% de 11200
assert.strictEqual(fullPrepared.calculatedAdminFee, 1120); // 10% de 11200
assert.strictEqual(fullPrepared.totalApuradoBruto, 12880);
assert.strictEqual(fullPrepared.options.includeRepasses, true);
assert.strictEqual(fullPrepared.totalRepassado, 12500);
assert.strictEqual(fullPrepared.saldoRemanescente, 380);
assert.strictEqual(fullPrepared.locationSummaries.length, 3);
console.log('   OK!');

// 2. Caso vazio
console.log('2. Validando caso vazio...');
const emptyPrepared = prepareOutsourcingPdfData(
  { ...baseDataset, allRows: [], repassLines: [] },
  {},
  { competencia: '2026-12' }
);
assert.strictEqual(emptyPrepared.filteredRows.length, 0);
assert.strictEqual(emptyPrepared.subtotal, 0);
assert.strictEqual(emptyPrepared.calculatedTax, 0);
assert.strictEqual(emptyPrepared.totalApuradoBruto, 0);
assert.strictEqual(emptyPrepared.activeColumns.length, 0);
console.log('   OK!');

// 3. Ocultação automática de colunas zeradas e filtro onlyWithPositiveTotal
console.log('3. Validando ocultação de colunas zeradas e filtro valor > 0...');
const onlyZeroRows = [makeRow({ id: 'z1', name: 'Zerado 1' })];
assert.strictEqual(detectActiveOutsourcingColumns(onlyZeroRows, baseDataset.customColumns).length, 0);
const positiveOnly = filterOutsourcingRowsForReport(baseRows, { onlyWithPositiveTotal: true });
assert.strictEqual(positiveOnly.length, 3);
assert.ok(!positiveOnly.some(r => r.id === 'row-4'));
console.log('   OK!');

// 4. Valores negativos (saldo remanescente negativo) e entradas inválidas (NaN/undefined)
console.log('4. Validando valores negativos e entradas inválidas...');
const dirtyRow = makeRow({
  id: 'dirty-1',
  name: 'Entrada Suja',
  valorLiquido: Number.NaN,
  valorBruto: 1000,
  valorDesconto: 200,
  valorVR: undefined,
  valorVT: Number('abc'),
});
assert.strictEqual(computeOutsourcingPdfRowTotal(dirtyRow), 800);
const overRepassPrep = prepareOutsourcingPdfData(
  {
    ...baseDataset,
    repassLines: [{ id: 'rep-high', date: '2026-12-05', bank: 'Itaú', amount: 20000, notes: 'Adiantamento' }],
  },
  {},
  { competencia: '2026-12', includeRepasses: true }
);
assert.strictEqual(overRepassPrep.saldoRemanescente, -7120);
console.log('   OK!');

// 5. Recorte parcial em modo % (rate) + desmarcação automática de repasses
console.log('5. Validando recorte parcial em modo % e repasses opcionais...');
const partialPct = prepareOutsourcingPdfData(
  baseDataset,
  { selectedLocations: ['Rancho da Praia'] },
  { competencia: '2026-12' }
);
assert.strictEqual(partialPct.isPartialScope, true);
assert.strictEqual(partialPct.filteredRows.length, 2); // João (4000) + Carlos (1200)
assert.strictEqual(partialPct.subtotal, 5200);
assert.strictEqual(partialPct.calculatedTax, 260); // 5% de 5200
assert.strictEqual(partialPct.calculatedAdminFee, 520); // 10% de 5200
assert.strictEqual(partialPct.totalApuradoBruto, 5980);
assert.strictEqual(partialPct.options.includeRepasses, false);
assert.strictEqual(partialPct.totalRepassado, 0);
console.log('   OK!');

// 6. Recorte parcial em modo R$ fixo (amount) -> recálculo proporcional ao subtotal
console.log('6. Validando recorte parcial com ISS/Taxa em valor R$ fixo proporcional...');
const fixedDataset = {
  ...baseDataset,
  taxInputMode: 'amount',
  taxFixedAmount: 1000,
  adminFeeMode: 'amount',
  adminFeeFixedAmount: 2000,
};
// Selecionando apenas Maria (6000 / 11200 = 0.53571428...)
const partialFixed = prepareOutsourcingPdfData(
  fixedDataset,
  { selectedRowIds: ['row-2'] },
  { competencia: '2026-12' }
);
assert.strictEqual(partialFixed.isPartialScope, true);
assert.strictEqual(partialFixed.subtotal, 6000);
assert.strictEqual(partialFixed.taxIsProportionalFixed, true);
assert.strictEqual(partialFixed.adminFeeIsProportionalFixed, true);
assert.strictEqual(partialFixed.calculatedTax, Number((1000 * (6000 / 11200)).toFixed(2))); // 535.71
assert.strictEqual(partialFixed.calculatedAdminFee, Number((2000 * (6000 / 11200)).toFixed(2))); // 1071.43
console.log('   OK!');

// 7. Filtros combinados (Localidade + Vínculo + Busca sem acentos + Seleção individual)
console.log('7. Validando filtros combinados e busca normalizada...');
const comboFiltered = filterOutsourcingRowsForReport(baseRows, {
  selectedLocations: ['rancho da praia'],
  selectedEmployeeTypes: ['CLT', 'Estagio'],
  searchQuery: 'estagiario',
});
assert.strictEqual(comboFiltered.length, 1);
assert.strictEqual(comboFiltered[0].id, 'row-3');

const selectedSubset = filterOutsourcingRowsForReport(baseRows, {
  selectedRowIds: ['row-1', 'row-2'],
});
assert.strictEqual(selectedSubset.length, 2);
console.log('   OK!');

// 8. Colunas customizadas ativas vs zeradas
console.log('8. Validando colunas customizadas dinâmicas...');
const activeKeysAll = fullPrepared.activeColumns.map(c => c.key);
assert.ok(activeKeysAll.includes('custom:c_adicional'), 'Coluna customizada com valor deve aparecer');
assert.ok(!activeKeysAll.includes('custom:c_vazia'), 'Coluna customizada zerada deve ser ocultada');
assert.ok(!activeKeysAll.includes('valorSeguro'), 'Coluna padrão zerada deve ser ocultada');

const onlyMariaCols = partialFixed.activeColumns.map(c => c.key);
assert.strictEqual(onlyMariaCols.join(','), 'valorBruto,valorLiquido,valorBonus');
console.log('   OK!');

// 9. Geração de exportPdf e buildPrintableHtml (ocultação de colunas, XSS escape, recorte parcial)
console.log('9. Validando saída real de exportPdf e buildPrintableHtml...');
capturedPdfTexts.length = 0;
capturedAutoTables.length = 0;
savedFilename = '';

OutsourcingPdfService.exportPdf(
  fixedDataset,
  { selectedRowIds: ['row-2'] },
  {
    competencia: '2026-12',
    reportTitle: 'Auditoria Terceirização PJ <script>alert(1)</script>',
    notes: 'Recorte validado pela diretoria & controladoria.',
    includeRepasses: false,
    includeSignatures: true,
    isTestMode: true,
  }
);
assert.ok(savedFilename.includes('Relatorio_Terceirizacao_2026-12_Recorte.pdf'), savedFilename);
assert.strictEqual(capturedAutoTables.length, 2, 'Sem Repasses: deve gerar Localidades e Detalhada');
const pdfTextJoined = capturedPdfTexts.join('\n');
assert.ok(pdfTextJoined.includes('[MODO TESTE]'));
assert.ok(pdfTextJoined.includes('GESTÃO DE PESSOAS / TERCEIRIZAÇÃO'));

const printableHtml = OutsourcingPdfService.buildPrintableHtml(
  fixedDataset,
  { selectedRowIds: ['row-2'] },
  {
    competencia: '2026-12',
    reportTitle: 'Auditoria <script>xss</script>',
    notes: 'Nota executiva com <b>destaque</b>',
    includeRepasses: false,
    includeSignatures: true,
  }
);
assert.ok(!printableHtml.includes('<script>xss</script>'), 'Título deve ser escapado contra XSS');
assert.ok(!printableHtml.includes('<b>destaque</b>'), 'Notas devem ser escapadas contra XSS');
assert.ok(printableHtml.includes('&lt;script&gt;xss&lt;/script&gt;'));
assert.ok(!printableHtml.includes('Coluna Zerada'), 'Coluna zerada não pode ir para HTML');
assert.ok(!printableHtml.includes('Repasses &amp; Liquidação da Competência'), 'Repasses omitidos quando includeRepasses=false');
console.log('   OK!');

// 10. Paridade com computeOutsourcingRowTotal de outsourcing-audit.service.ts
console.log('10. Validando paridade de fórmula com outsourcing-audit.service.ts...');
const parityRow = makeRow({
  id: 'parity-1',
  valorBruto: 4500,
  valorDesconto: 300,
  valorLiquido: 4200,
  valorBonus: 250,
  valorComissao: 100,
  valorAjudaCusto: 150,
  valorVR: 500,
  valorVT: 180,
  valorSeguro: 45,
  valorFGTS: 360,
  valorGPS: 800,
  valorDecTerceiro: 375,
  valorFerias: 500,
  valorOutros: 50,
  valorEmprestimo: 120,
  customValues: { c_adicional: 95.5 },
});
assert.strictEqual(
  computeOutsourcingPdfRowTotal(parityRow),
  4200 + 250 + 100 + 150 + 500 + 180 + 45 + 360 + 800 + 375 + 500 + 50 + 120 + 95.5
);
console.log('   OK!');

// 11. Bloqueio estrito de qualquer registro PJ/MEI nos relatórios PDF de Terceirização
console.log('11. Validando bloqueio estrito de registros PJ/MEI no PDF...');
const mixedWithPj = [
  ...baseRows,
  makeRow({ id: 'pj-blocked-1', name: 'Empresa Alpha LTDA', employeeType: 'PJ', valorBruto: 9000, valorLiquido: 9000 }),
  makeRow({ id: 'pj-blocked-2', name: 'Prestador MEI', employeeType: 'MEI', valorBruto: 3500, valorLiquido: 3500 }),
];
const pjBlockedPrep = prepareOutsourcingPdfData(
  { ...baseDataset, allRows: mixedWithPj },
  {},
  { competencia: '2026-12' }
);
assert.strictEqual(pjBlockedPrep.filteredRows.length, 4);
assert.strictEqual(pjBlockedPrep.allRowsCount, 4);
assert.strictEqual(pjBlockedPrep.subtotal, 11200);
assert.ok(!pjBlockedPrep.filteredRows.some(r => r.id.startsWith('pj-blocked-')), 'Linhas PJ/MEI não podem aparecer no PDF');
console.log('   OK!');

console.log('\n🎉 TODOS OS 11 BLOCOS DO EXPORTADOR PDF DE TERCEIRIZAÇÃO PASSARAM COM SUCESSO!');
