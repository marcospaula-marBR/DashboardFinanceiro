const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadTsModule(relPath, customRequireMap = {}) {
  const filePath = path.resolve(__dirname, relPath);
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const localRequire = (specifier) => {
    if (customRequireMap[specifier]) {
      return customRequireMap[specifier];
    }
    return require(specifier);
  };

  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: localRequire,
    console,
    Intl,
    Date,
    Math,
    Number,
    String,
    Set,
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
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: filePath });
  return mod.exports;
}

const loansSvc = loadTsModule('../src/types/loans.ts');
const peopleHrSvc = loadTsModule('../src/services/people-hr.service.ts', {
  '@/lib/supabase': { supabase: {} },
  '@/types/loans': loansSvc,
  './loans.service': { LoansService: {} },
});
const zipBuilderSvc = loadTsModule('../src/lib/zip-builder.ts');
const milestonesSvc = loadTsModule('../src/services/people-history-milestones.service.ts');
const pdfSvc = loadTsModule('../src/services/people-profile-pdf.service.ts', {
  './people-history-milestones.service': milestonesSvc,
  '@/lib/zip-builder': zipBuilderSvc,
  '@/services/people-hr.service': peopleHrSvc,
  '@/types/loans': loansSvc,
});
const accessSvc = loadTsModule('../src/services/people-access-scope.service.ts', {
  './people-profile-pdf.service': pdfSvc,
});

const {
  resolvePeopleScopePolicy,
  parsePeopleScopeParam,
  toPeopleScopeQueryParam,
  coerceAllowedPeopleScope,
  getEmployeeDomainScope,
  canAccessEmployee,
  filterEmployeesByDomainScope,
  filterEmployeesByAllowedScopes,
  filterMonthlyCostsByScopedEmployees,
  computePeopleSubmenuCounts,
} = accessSvc;

console.log('=== TESTES UNITÁRIOS: SUBMENU & ISOLAMENTO RH (CLT/ESTÁGIO) x JURÍDICO (PJ/MEI) ===\n');

const plain = (val) => JSON.parse(JSON.stringify(val));

const sampleDataset = [
  { id: 'clt-1', name: 'Ana CLT', linkType: 'CLT', corporate_name: 'D.Z.M. LTDA', status: 'Ativo' },
  { id: 'clt-2', name: 'Bruno CLT Inativo', linkType: 'CLT', status: 'Inativo' },
  { id: 'est-1', name: 'Gustavo Estágio', linkType: 'Estagiário', status: 'Ativo' },
  { id: 'pj-mei-1', name: 'Carlos MEI', corporate_name: 'CARLOS SERVICOS MEI', linkType: 'MEI', pj_type: '11.111.111/0001-11', status: 'Ativo' },
  { id: 'pj-simples-1', name: 'Daniela Simples', corporate_name: 'DANIELA TECH LTDA', linkType: 'Simples Nacional', pj_type: '22.222.222/0001-22', status: 'Ativo' },
  { id: 'pj-lp-1', name: 'Eduardo LP', corporate_name: 'EDUARDO CONSULTORIA LTDA', linkType: 'PJ', tax_regime: 'Lucro Presumido', pj_type: '33.333.333/0001-33', status: 'Inativo' },
];

const sampleCosts = [
  { id: 'm1', employee_id: 'clt-1', competencia: '2026-10-01', vinculo_tipo: 'CLT', valor_liquido: 3200, origem: 'dianna_batch_clt' },
  { id: 'm2', employee_id: 'est-1', competencia: '2026-10-01', vinculo_tipo: 'CLT', valor_liquido: 1100, origem: 'manual' },
  { id: 'm3', employee_id: 'pj-mei-1', competencia: '2026-10-01', vinculo_tipo: 'MEI', valor_liquido: 4500, origem: 'omie_pj_sync' },
  { id: 'm4', employee_id: 'pj-simples-1', competencia: '2026-10-01', vinculo_tipo: 'MEI', valor_liquido: 8900, origem: 'omie_pj_sync' },
];

// 1. Políticas RBAC para Admin, RH e Jurídico
const adminPolicy = resolvePeopleScopePolicy('admin');
assert.deepStrictEqual(plain(adminPolicy.allowedScopes), ['rh_clt', 'juridico_pj']);
assert.strictEqual(adminPolicy.defaultScope, null, 'Admin deve iniciar no submenu antes de exibir cards');
assert.strictEqual(adminPolicy.canSwitchScope, true);
assert.strictEqual(adminPolicy.canViewCltEstagio, true);
assert.strictEqual(adminPolicy.canViewPj, true);

const rhPolicy = resolvePeopleScopePolicy('rh');
assert.deepStrictEqual(plain(rhPolicy.allowedScopes), ['rh_clt']);
assert.strictEqual(rhPolicy.defaultScope, 'rh_clt', 'RH entra direto no escopo CLT/Estágio sem ver PJ');
assert.strictEqual(rhPolicy.canSwitchScope, false);
assert.strictEqual(rhPolicy.canViewCltEstagio, true);
assert.strictEqual(rhPolicy.canViewPj, false);

const jurPolicy = resolvePeopleScopePolicy('juridico');
assert.deepStrictEqual(plain(jurPolicy.allowedScopes), ['juridico_pj']);
assert.strictEqual(jurPolicy.defaultScope, 'juridico_pj', 'Jurídico entra direto no escopo PJ sem ver CLT');
assert.strictEqual(jurPolicy.canSwitchScope, false);
assert.strictEqual(jurPolicy.canViewCltEstagio, false);
assert.strictEqual(jurPolicy.canViewPj, true);

assert.strictEqual(resolvePeopleScopePolicy(undefined).role, 'admin');
console.log('✓ 1. Políticas RBAC (admin, rh, juridico e fallback) validadas');

// 2. Coerção de URL/Query Param impede escalonamento de escopo não autorizado
assert.strictEqual(parsePeopleScopeParam('rh'), 'rh_clt');
assert.strictEqual(parsePeopleScopeParam('pj'), 'juridico_pj');
assert.strictEqual(parsePeopleScopeParam('invalido'), null);
assert.strictEqual(toPeopleScopeQueryParam('rh_clt'), 'rh');
assert.strictEqual(toPeopleScopeQueryParam('juridico_pj'), 'pj');

assert.strictEqual(
  coerceAllowedPeopleScope('juridico_pj', rhPolicy),
  'rh_clt',
  'Perfil RH não pode acessar escopo Jurídico PJ mesmo forçando parâmetro'
);
assert.strictEqual(
  coerceAllowedPeopleScope('rh_clt', jurPolicy),
  'juridico_pj',
  'Perfil Jurídico não pode acessar escopo RH CLT mesmo forçando parâmetro'
);
assert.strictEqual(coerceAllowedPeopleScope('juridico_pj', adminPolicy), 'juridico_pj');
assert.strictEqual(coerceAllowedPeopleScope(null, adminPolicy), null);
console.log('✓ 2. Coerção de escopo e bloqueio de escalonamento via query param validados');

// 3. Filtragem estrita de colaboradores e proteção contra vazamento antes de escolher submenu (activeScope=null)
assert.deepStrictEqual(
  plain(filterEmployeesByDomainScope(sampleDataset, null, adminPolicy)),
  [],
  'Com activeScope=null (no Submenu), zero registros devem ser expostos'
);
assert.deepStrictEqual(
  plain(filterEmployeesByDomainScope(sampleDataset, 'juridico_pj', rhPolicy)),
  [],
  'RH tentando filtrar juridico_pj recebe vazio'
);

const rhVisible = filterEmployeesByDomainScope(sampleDataset, 'rh_clt', rhPolicy);
assert.deepStrictEqual(plain(rhVisible.map(e => e.id)), ['clt-1', 'clt-2', 'est-1'], 'RH deve enxergar exclusivamente CLT e Estagiários');
assert.strictEqual(rhVisible.some(e => getEmployeeDomainScope(e) === 'juridico_pj'), false, 'Nenhum PJ pode vazar para o RH');
assert.strictEqual(canAccessEmployee(sampleDataset[3], 'rh_clt', rhPolicy), false);

const pjVisible = filterEmployeesByDomainScope(sampleDataset, 'juridico_pj', jurPolicy);
assert.deepStrictEqual(plain(pjVisible.map(e => e.id)), ['pj-mei-1', 'pj-simples-1', 'pj-lp-1'], 'Jurídico deve enxergar exclusivamente PJ/MEI (todos os regimes)');
assert.strictEqual(pjVisible.some(e => getEmployeeDomainScope(e) === 'rh_clt'), false, 'Nenhum CLT/Estagiário pode vazar para o Jurídico');
console.log('✓ 3. Isolamento estrito de cadastros (CLT/Estágio x PJ/MEI/Simples/LP) validado');

// 4. Filtragem estrita de custos históricos por escopo
const rhCosts = filterMonthlyCostsByScopedEmployees(sampleCosts, rhVisible);
assert.deepStrictEqual(plain(rhCosts.map(c => c.id)), ['m1', 'm2'], 'Custos no escopo RH não podem conter lançamentos PJ');

const pjCosts = filterMonthlyCostsByScopedEmployees(sampleCosts, pjVisible);
assert.deepStrictEqual(plain(pjCosts.map(c => c.id)), ['m3', 'm4'], 'Custos no escopo Jurídico não podem conter folha CLT');
assert.deepStrictEqual(plain(filterMonthlyCostsByScopedEmployees(sampleCosts, [])), []);
console.log('✓ 4. Isolamento estrito de custos históricos por escopo validado');

// 5. Contadores agregados do Submenu respeitando permissões (sem expor o módulo proibido)
const adminCounts = computePeopleSubmenuCounts(sampleDataset, adminPolicy);
assert.deepStrictEqual(plain(adminCounts), {
  rhClt: { total: 3, active: 2, cltActive: 1, estagioActive: 1 },
  juridicoPj: { total: 3, active: 2, meiActive: 1, otherPjActive: 1 },
});

const rhCounts = computePeopleSubmenuCounts(sampleDataset, rhPolicy);
assert.deepStrictEqual(plain(rhCounts.rhClt), { total: 3, active: 2, cltActive: 1, estagioActive: 1 });
assert.strictEqual(rhCounts.juridicoPj, null, 'Submenu RH não deve receber sequer contagem de PJ');

const jurCounts = computePeopleSubmenuCounts(sampleDataset, jurPolicy);
assert.strictEqual(jurCounts.rhClt, null, 'Submenu Jurídico não deve receber sequer contagem de CLT');
assert.deepStrictEqual(plain(jurCounts.juridicoPj), { total: 3, active: 2, meiActive: 1, otherPjActive: 1 });
console.log('✓ 5. Contadores do Submenu e ocultação de escopo proibido validados');

// 6. Base consolidada RBAC para o simulador BPR (filterEmployeesByAllowedScopes)
const bprAdminEmployees = filterEmployeesByAllowedScopes(sampleDataset, adminPolicy);
assert.deepStrictEqual(
  plain(bprAdminEmployees.map(e => e.id)),
  ['clt-1', 'clt-2', 'est-1', 'pj-mei-1', 'pj-simples-1', 'pj-lp-1'],
  'Admin no BPR recebe ambos escopos (CLT + Estágio + PJ/MEI) mesmo estando no Submenu ou em apenas uma aba'
);
assert.deepStrictEqual(
  plain(filterMonthlyCostsByScopedEmployees(sampleCosts, bprAdminEmployees).map(c => c.id)),
  ['m1', 'm2', 'm3', 'm4']
);

const bprRhEmployees = filterEmployeesByAllowedScopes(sampleDataset, rhPolicy);
assert.deepStrictEqual(
  plain(bprRhEmployees.map(e => e.id)),
  ['clt-1', 'clt-2', 'est-1'],
  'Perfil RH no BPR recebe apenas CLT + Estágio sem vazamento de PJ'
);
assert.deepStrictEqual(
  plain(filterMonthlyCostsByScopedEmployees(sampleCosts, bprRhEmployees).map(c => c.id)),
  ['m1', 'm2']
);

const bprJurEmployees = filterEmployeesByAllowedScopes(sampleDataset, jurPolicy);
assert.deepStrictEqual(
  plain(bprJurEmployees.map(e => e.id)),
  ['pj-mei-1', 'pj-simples-1', 'pj-lp-1'],
  'Perfil Jurídico no BPR recebe apenas PJ/MEI sem vazamento de CLT'
);
assert.deepStrictEqual(
  plain(filterMonthlyCostsByScopedEmployees(sampleCosts, bprJurEmployees).map(c => c.id)),
  ['m3', 'm4']
);
console.log('✓ 6. Base consolidada RBAC do BPR (admin CLT+Estágio+PJ, rh CLT+Estágio, juridico PJ) validada');

console.log('\nTodos os 6 blocos de teste People Access Scope passaram com sucesso!');
