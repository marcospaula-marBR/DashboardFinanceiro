const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function transpileIntoMod(filePath, customRequire) {
  const src = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(src, {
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
      require: customRequire || require,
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
      parseInt,
      Boolean,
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

function loadBatchSelectionService() {
  const textSearchExports = transpileIntoMod(
    path.resolve(__dirname, '../src/lib/text-search.ts')
  );
  const zipBuilderExports = transpileIntoMod(
    path.resolve(__dirname, '../src/lib/zip-builder.ts')
  );
  const milestonesExports = transpileIntoMod(
    path.resolve(__dirname, '../src/services/people-history-milestones.service.ts')
  );
  const loansExports = transpileIntoMod(
    path.resolve(__dirname, '../src/types/loans.ts')
  );
  const peopleHrExports = transpileIntoMod(
    path.resolve(__dirname, '../src/services/people-hr.service.ts'),
    (specifier) => {
      if (specifier === '@/lib/supabase') return { supabase: {} };
      if (specifier === '@/types/loans') return loansExports;
      if (specifier === './loans.service') return { LoansService: {} };
      return require(specifier);
    }
  );
  const profilePdfExports = transpileIntoMod(
    path.resolve(__dirname, '../src/services/people-profile-pdf.service.ts'),
    (specifier) => {
      if (specifier === './people-history-milestones.service') return milestonesExports;
      if (specifier === '@/lib/zip-builder') return zipBuilderExports;
      if (specifier === '@/services/people-hr.service') return peopleHrExports;
      if (specifier === '@/types/loans') return loansExports;
      return require(specifier);
    }
  );
  return transpileIntoMod(
    path.resolve(__dirname, '../src/services/people-batch-selection.service.ts'),
    (specifier) => {
      if (specifier === '@/lib/text-search') return textSearchExports;
      if (specifier === '@/services/people-profile-pdf.service') return profilePdfExports;
      return require(specifier);
    }
  );
}

const clone = (val) => JSON.parse(JSON.stringify(val));

const {
  filterBatchCriteriaEmployees,
  resolveSelectedBatchEmployees,
  selectAllVisibleIds,
  deselectAllVisibleIds,
  invertVisibleSelectionIds,
  buildCockpitFilterSummary,
} = loadBatchSelectionService();

console.log('=== TESTES UNITÁRIOS: SELEÇÃO E FILTROS EM LOTE (PEOPLE) ===\n');

const sampleEmployees = [
  {
    id: 'emp-1',
    name: 'João da Silva',
    linkType: 'CLT',
    company: 'MarBR',
    department: 'Financeiro',
    job_role: 'Analista Financeiro',
    camada: 'Tático',
    nivel: 'II',
    status: 'Ativo',
    start_date: '2025-11-01',
    document_id: '111.222.333-44',
  },
  {
    id: 'emp-2',
    name: 'Carlos Eduardo',
    corporate_name: 'OLIVEIRA TECH SERVICOS LTDA',
    pj_type: '55.123.456/0001-80',
    linkType: 'PJ',
    company: 'DZM',
    department: 'Tecnologia',
    job_role: 'Especialista Cloud',
    camada: 'Estratégico',
    nivel: 'I',
    status: 'Ativo',
    start_date: '2026-02-15',
  },
  {
    id: 'emp-3',
    name: 'Fernanda Souza',
    linkType: 'CLT',
    company: 'MarBR',
    department: 'RH',
    job_role: 'Assistente Administrativo',
    camada: 'Operacional',
    nivel: 'III',
    status: 'Desligado',
    active: false,
    start_date: '2024-03-01',
    resignation_date: '2026-05-20',
  },
  {
    id: 'emp-4',
    name: 'Mariana Costa',
    linkType: 'Estagiário',
    company: 'DZM',
    department: 'Operações',
    job_role: 'Estagiário',
    status: 'Férias',
    start_date: '2026-01-05',
  },
  {
    id: '__SYSTEM_GLOBAL_CONFIG__',
    name: 'SYSTEM_GLOBAL_SETTINGS',
    status: 'Ativo',
  },
];

const baseCriteria = {
  sourceMode: 'all_scope',
  status: 'active',
  companies: [],
  departments: [],
  linkTypes: [],
  camadas: [],
  niveis: [],
  isPeriodFilterActive: false,
  dateFilterType: 'admission',
  periodStartDate: '',
  periodEndDate: '',
  searchQuery: '',
};

// 1. Entrada vazia e exclusão de sentinelas de sistema
assert.deepStrictEqual(
  clone(filterBatchCriteriaEmployees({ allEmployees: [], criteria: baseCriteria })),
  [],
  'Lista vazia deve retornar array vazio'
);

const activeList = filterBatchCriteriaEmployees({
  allEmployees: sampleEmployees,
  criteria: baseCriteria,
});
assert.deepStrictEqual(
  clone(activeList.map((e) => e.id)),
  ['emp-1', 'emp-4', 'emp-2'],
  'Status active deve incluir Ativo + Férias, excluir Desligado e excluir SYSTEM_GLOBAL, ordenado por título (PJ por Razão Social)'
);

// 2. Filtros de status (inactive, ferias, all)
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: { ...baseCriteria, status: 'inactive' },
    }).map((e) => e.id)
  ),
  ['emp-3']
);
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: { ...baseCriteria, status: 'ferias' },
    }).map((e) => e.id)
  ),
  ['emp-4']
);
assert.strictEqual(
  filterBatchCriteriaEmployees({
    allEmployees: sampleEmployees,
    criteria: { ...baseCriteria, status: 'all' },
  }).length,
  4
);
console.log('✓ 1-2. Sentinelas, lista vazia e filtros de status validados');

// 3. Filtros por empresa, setor, vínculo, camada e nível
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: {
        ...baseCriteria,
        status: 'all',
        companies: ['DZM'],
        departments: ['Tecnologia'],
        linkTypes: ['PJ'],
        camadas: ['Estratégico'],
        niveis: ['I'],
      },
    }).map((e) => e.id)
  ),
  ['emp-2']
);

// 4. Filtros por período (admissão, rescisão e ciclo completo BPR)
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: {
        ...baseCriteria,
        status: 'all',
        isPeriodFilterActive: true,
        dateFilterType: 'admission',
        periodStartDate: '2026-02-01',
        periodEndDate: '2026-03-01',
      },
    }).map((e) => e.id)
  ),
  ['emp-2']
);
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: {
        ...baseCriteria,
        status: 'all',
        isPeriodFilterActive: true,
        dateFilterType: 'resignation',
        periodStartDate: '2026-05-01',
        periodEndDate: '2026-05-31',
      },
    }).map((e) => e.id)
  ),
  ['emp-3']
);
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: {
        ...baseCriteria,
        status: 'all',
        isPeriodFilterActive: true,
        dateFilterType: 'cycle',
        periodStartDate: '2026-01-01',
        periodEndDate: '2026-06-30',
      },
    }).map((e) => e.id)
  ),
  ['emp-1'],
  'Ciclo completo deve manter apenas quem já estava admitido em 01/01/2026 e permaneceu ativo até 30/06/2026'
);
console.log('✓ 3-4. Filtros combinados e períodos (admissão, rescisão, ciclo BPR) validados');

// 5. Busca sem acento (Razão Social, Nome, CNPJ)
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: { ...baseCriteria, status: 'all', searchQuery: 'joao' },
    }).map((e) => e.id)
  ),
  ['emp-1']
);
assert.deepStrictEqual(
  clone(
    filterBatchCriteriaEmployees({
      allEmployees: sampleEmployees,
      criteria: { ...baseCriteria, status: 'all', searchQuery: 'oliveira tech' },
    }).map((e) => e.id)
  ),
  ['emp-2']
);

// 6. Herança exata do filtro do Cockpit (ignora filtros internos do modal e respeita apenas busca + sentinelas)
const cockpitSubset = [sampleEmployees[2], sampleEmployees[1]]; // Inclui desligado explicitamente pelo Cockpit
const inherited = filterBatchCriteriaEmployees({
  allEmployees: sampleEmployees,
  cockpitFilteredEmployees: cockpitSubset,
  criteria: {
    ...baseCriteria,
    sourceMode: 'cockpit_filtered',
    status: 'active', // Deve ser ignorado em cockpit_filtered
    companies: ['EmpresaInexistente'], // Deve ser ignorado em cockpit_filtered
  },
});
assert.deepStrictEqual(
  clone(inherited.map((e) => e.id)),
  ['emp-3', 'emp-2'],
  'Modo cockpit_filtered deve preservar exatamente os registros filtrados no Cockpit (incluindo inativos se o Cockpit mostrar)'
);
console.log('✓ 5-6. Busca sem acento e herança exata do filtro do Cockpit validados');

// 7. Resolução de seleção múltipla e manipulação em massa (preservando seleções fora do filtro visual)
assert.strictEqual(resolveSelectedBatchEmployees(inherited, null).length, 2);
assert.deepStrictEqual(
  clone(resolveSelectedBatchEmployees(inherited, ['emp-3']).map((e) => e.id)),
  ['emp-3']
);
assert.deepStrictEqual(clone(resolveSelectedBatchEmployees(inherited, [])), []);

assert.deepStrictEqual(
  clone(selectAllVisibleIds(['emp-1'], [sampleEmployees[1]])),
  ['emp-1', 'emp-2']
);
assert.deepStrictEqual(
  clone(deselectAllVisibleIds(['emp-1', 'emp-2'], [sampleEmployees[1]])),
  ['emp-1']
);
assert.deepStrictEqual(
  clone(invertVisibleSelectionIds(['emp-1', 'emp-2'], [sampleEmployees[1], sampleEmployees[2]])),
  ['emp-1', 'emp-3'],
  'Inverter deve alternar apenas visíveis mantendo emp-1 fora da lista visível'
);
console.log('✓ 7. Checkboxes individuais, Marcar Todos, Desmarcar e Inverter validados');

// 8. Resumo executivo dos filtros do Cockpit (pills)
assert.deepStrictEqual(clone(buildCockpitFilterSummary(null)), []);
const pills = clone(
  buildCockpitFilterSummary({
    filterSearch: 'Oliveira',
    filterEmpresa: ['MarBR', 'DZM'],
    filterStatus: ['Ativo'],
    filterVinculo: ['PJ'],
    filterTerceirizado: ['false'],
    showInativos: true,
    filterInsight: 'no_raise',
  })
);
assert(pills.includes('Busca: "Oliveira"'));
assert(pills.includes('Empresa: MarBR, DZM'));
assert(pills.includes('Terceirização: Não'));
assert(pills.includes('Inativos incluídos'));
assert(pills.includes('Insight: no_raise'));
console.log('✓ 8. Resumo textual de filtros do Cockpit validado');

console.log('\nTodos os 8 blocos de teste de Seleção & Filtros em Lote passaram com sucesso!');
