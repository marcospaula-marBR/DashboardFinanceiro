const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadHistoryService() {
  const filePath = path.resolve(__dirname, '../src/services/people-history-milestones.service.ts');
  const source = fs.readFileSync(filePath, 'utf8');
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
    require,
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
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: filePath });
  return mod.exports;
}

const svc = loadHistoryService();
const plain = (v) => JSON.parse(JSON.stringify(v));

const {
  classifyHistoryEventCategory,
  formatHistoryEventDisplayType,
  hydrateHistoryRowFromDb,
  mapHistoryInputToDbRow,
  parseCurrencyInput,
  buildCompetenciaMilestoneMap,
  detectProfileHistoryChanges,
  MILESTONE_VISUALS,
} = svc;

console.log('=== TESTES UNITÁRIOS: HISTÓRICO DE EVOLUÇÃO & SINALIZAÇÃO NO GRÁFICO ===\n');

// 1. Classificação e parseamento monetário
assert.strictEqual(classifyHistoryEventCategory('Remuneração'), 'remuneracao');
assert.strictEqual(classifyHistoryEventCategory('Honorários'), 'remuneracao');
assert.strictEqual(classifyHistoryEventCategory('Aditivo PJ (ZapSign)'), 'remuneracao');
assert.strictEqual(classifyHistoryEventCategory('Função'), 'funcao');
assert.strictEqual(classifyHistoryEventCategory('Cargo'), 'funcao');
assert.strictEqual(classifyHistoryEventCategory('Escopo'), 'funcao');
assert.strictEqual(classifyHistoryEventCategory('Setor'), 'funcao');
assert.strictEqual(classifyHistoryEventCategory('Camada'), 'estrutura');
assert.strictEqual(classifyHistoryEventCategory('Nível'), 'estrutura');
assert.strictEqual(classifyHistoryEventCategory('Grau'), 'estrutura');
assert.strictEqual(classifyHistoryEventCategory('Outro'), 'outro');

assert.strictEqual(parseCurrencyInput('R$ 4.500,50'), 4500.5);
assert.strictEqual(parseCurrencyInput('4500.75'), 4500.75);
assert.strictEqual(parseCurrencyInput(3200), 3200);
assert.strictEqual(parseCurrencyInput(''), null);

assert.strictEqual(formatHistoryEventDisplayType('Cargo', true), 'Escopo');
assert.strictEqual(formatHistoryEventDisplayType('Cargo', false), 'Função');
assert.strictEqual(formatHistoryEventDisplayType('Remuneração', true), 'Honorários');
assert.strictEqual(formatHistoryEventDisplayType('Camada', false), 'Camada');
console.log('✓ 1. Classificação de eventos e parseamento monetário validados');

// 2. Mapeamento estrito para colunas reais do Postgres (employee_history) + hidratação
const dbSalaryRow = mapHistoryInputToDbRow({
  employee_id: 'emp-1',
  event_type: 'Honorários',
  change_date: '2026-08-15',
  previous_value: 'R$ 5.000,00',
  new_value: 'R$ 6.200,00',
  observations: 'Reajuste contratual',
});
assert.strictEqual('previous_value' in dbSalaryRow, false, 'Nunca enviar coluna virtual previous_value ao banco');
assert.strictEqual('new_value' in dbSalaryRow, false, 'Nunca enviar coluna virtual new_value ao banco');
assert.strictEqual(dbSalaryRow.old_salary, 5000);
assert.strictEqual(dbSalaryRow.new_salary, 6200);
assert.strictEqual(dbSalaryRow.old_role, null);

const dbStructRow = mapHistoryInputToDbRow({
  employee_id: 'emp-1',
  event_type: 'Camada',
  change_date: '2026-09-01',
  previous_value: 'Operacional',
  new_value: 'Tático',
  observations: 'Evolução de maturidade',
});
assert.strictEqual(dbStructRow.old_role, 'Operacional');
assert.strictEqual(dbStructRow.new_role, 'Tático');
assert.strictEqual(dbStructRow.old_salary, null);
assert.strictEqual(dbStructRow.new_salary, null);

const hydratedSalary = hydrateHistoryRowFromDb({
  id: 'h1',
  event_type: 'Remuneração',
  change_date: '2026-08-15',
  old_salary: 5000,
  new_salary: 6200,
});
assert(hydratedSalary.previous_value.includes('5.000,00'));
assert(hydratedSalary.new_value.includes('6.200,00'));
console.log('✓ 2. Mapeamento estrito (old_salary/new_salary, old_role/new_role) e hidratação validados');

// 3. Indexação de marcos por competência (YYYY-MM) com cor única e múltiplos marcos no mesmo mês
const milestoneMap = buildCompetenciaMilestoneMap(
  [
    {
      id: 'h1',
      event_type: 'Remuneração',
      change_date: '2026-05-10',
      old_salary: 3000,
      new_salary: 3600,
      observations: 'Reajuste anual',
    },
    {
      id: 'h2',
      event_type: 'Camada',
      change_date: '2026-07-01',
      old_role: 'Operacional',
      new_role: 'Tático',
    },
    {
      id: 'h3',
      event_type: 'Cargo',
      change_date: '2026-09-05',
      old_role: 'Analista Jr',
      new_role: 'Analista Pleno',
    },
    {
      id: 'h4',
      event_type: 'Nível',
      change_date: '2026-09-12',
      old_role: 'I',
      new_role: 'II',
    },
    {
      id: 'h5',
      event_type: 'Outro',
      change_date: '2026-10-01',
      observations: 'Anotação informativa sem marco',
    },
  ],
  false
);

assert.strictEqual(milestoneMap['2026-05'].dominantCategory, 'remuneracao');
assert.strictEqual(milestoneMap['2026-05'].barColor, MILESTONE_VISUALS.remuneracao.fill);
assert.strictEqual(milestoneMap['2026-05'].shortCode, 'R$');

assert.strictEqual(milestoneMap['2026-07'].dominantCategory, 'estrutura');
assert.strictEqual(milestoneMap['2026-07'].barColor, MILESTONE_VISUALS.estrutura.fill);
assert.strictEqual(milestoneMap['2026-07'].shortCode, 'EV');

assert.strictEqual(milestoneMap['2026-09'].dominantCategory, 'multiplo', 'Mesmo mês com Função + Nível deve sinalizar Múltiplos Marcos');
assert.strictEqual(milestoneMap['2026-09'].barColor, MILESTONE_VISUALS.multiplo.fill);
assert.strictEqual(milestoneMap['2026-09'].shortCode, '★');
assert.strictEqual(milestoneMap['2026-09'].events.length, 2);

assert.strictEqual(milestoneMap['2026-10'], undefined, 'Evento Outro não deve alterar cor do gráfico');
console.log('✓ 3. Mapa de sinalização no gráfico (R$, FN, EV, ★ e guarda para Outro) validado');

// 4. Detecção automática de alterações nas 5 dimensões ao salvar perfil
const detectedAll = detectProfileHistoryChanges(
  {
    remuneration_fixed: 4000,
    job_role: 'Analista de Suporte',
    camada: 'Operacional',
    nivel_enquadramento: 'I',
    grau: 'Iniciante',
  },
  {
    remuneration_fixed: 4800,
    job_role: 'Supervisor Técnico',
    camada: 'Tático',
    nivel_enquadramento: 'II',
    grau: 'Intermediário',
  },
  { changeDate: '2026-12-04', isPJ: false }
);
assert.strictEqual(detectedAll.length, 5);
assert.deepStrictEqual(
  plain(detectedAll.map((c) => c.event_type)),
  ['Remuneração', 'Função', 'Camada', 'Nível', 'Grau']
);

const detectedSkip = detectProfileHistoryChanges(
  { remuneration_fixed: 4000, job_role: 'Consultor', camada: 'Tático' },
  { remuneration_fixed: 5000, job_role: 'Diretor', camada: 'Estratégico' },
  { changeDate: '2026-12-04', isPJ: true, skipRemunerationAndRole: true }
);
assert.strictEqual(detectedSkip.length, 1);
assert.strictEqual(detectedSkip[0].event_type, 'Camada');

const noChange = detectProfileHistoryChanges(
  { remuneration_fixed: 4000, job_role: 'Dev', camada: 'Tático', nivel_enquadramento: 'II', grau: 'Avançado' },
  { remuneration_fixed: 4000, job_role: 'Dev', camada: 'Tático', nivel_enquadramento: 'II', grau: 'Avançado' },
  { changeDate: '2026-12-04', isPJ: false }
);
assert.strictEqual(noChange.length, 0);
console.log('✓ 4. Detecção automática (Remuneração, Função, Camada, Nível, Grau + sem falsos positivos) validada');

console.log('\nTodos os 4 blocos de teste People History Milestones passaram com sucesso!');
