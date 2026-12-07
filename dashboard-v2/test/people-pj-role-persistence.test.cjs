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
    JSON,
    Promise,
    Error,
    parseInt,
    parseFloat,
    isNaN,
    Boolean,
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: filePath });
  return mod.exports;
}

const loansMod = loadTsModule('../src/types/loans.ts');
const { isExplicitNonPjLink, resolveIsPjEmployment, inferEntityType, formatPjRole } = loansMod;

let lastSavedUpdate = null;
const fakeDbRows = new Map([
  [
    'rafael-id',
    {
      id: 'rafael-id',
      full_name: 'RAFAEL ANDRADE DE JESUS',
      corporate_name: '',
      responsible_name: 'RAFAEL ANDRADE DE JESUS',
      employment_type: 'CLT',
      pj_type: 'MEI',
      is_outsourced: true,
      job_role: 'Terceirizado Oficial de Serviços Gerais',
      department: 'Operacional',
      status: 'Ativo',
      company: 'DZM',
    },
  ],
  [
    'pj-id',
    {
      id: 'pj-id',
      full_name: 'EMPRESA ALPHA LTDA',
      corporate_name: 'EMPRESA ALPHA LTDA',
      responsible_name: 'FULANO DA SILVA',
      employment_type: 'PJ',
      pj_type: '12.345.678/0001-99',
      is_outsourced: true,
      job_role: 'Consultor Técnico',
      department: 'Operações',
      status: 'Ativo',
      company: 'MarBR',
    },
  ],
]);

const mockSupabase = {
  from() {
    let targetId = null;
    let pendingUpdate = null;
    return {
      select() {
        return this;
      },
      eq(_col, val) {
        targetId = val;
        return this;
      },
      update(payload) {
        pendingUpdate = payload;
        lastSavedUpdate = payload;
        return this;
      },
      async maybeSingle() {
        const found = fakeDbRows.get(targetId);
        return { data: found ? { id: found.id } : null, error: null };
      },
      async single() {
        const cur = fakeDbRows.get(targetId);
        if (!cur) return { data: null, error: { message: 'Not found' } };
        if (pendingUpdate) {
          const merged = { ...cur, ...pendingUpdate };
          fakeDbRows.set(targetId, merged);
          return { data: merged, error: null };
        }
        return { data: cur, error: null };
      },
    };
  },
};

const peopleServiceMod = loadTsModule('../src/services/people.service.ts', {
  '@/lib/supabase': { supabase: mockSupabase },
  '@/lib/storage-hygiene': {
    buildAvatarCleanupPaths: () => [],
    extractStoragePathFromUrl: () => null,
    optimizeAvatarImageFile: async (f) => f,
  },
  '@/types/loans': loansMod,
  './people-history-milestones.service': {
    hydrateHistoryRowFromDb: (x) => x,
    mapHistoryInputToDbRow: (x) => x,
  },
});

const { PeopleService } = peopleServiceMod;

(async () => {
  console.log('=== TESTES UNITÁRIOS: PERSISTÊNCIA DE CARGO CLT x PJ & CARDS PJ ===');

  // 1. isExplicitNonPjLink
  console.log('1. Validando isExplicitNonPjLink...');
  assert.strictEqual(isExplicitNonPjLink('CLT'), true);
  assert.strictEqual(isExplicitNonPjLink('clt'), true);
  assert.strictEqual(isExplicitNonPjLink('CLT - Efetivo'), true);
  assert.strictEqual(isExplicitNonPjLink('Estagiário'), true);
  assert.strictEqual(isExplicitNonPjLink('estagio'), true);
  assert.strictEqual(isExplicitNonPjLink('PJ'), false);
  assert.strictEqual(isExplicitNonPjLink('MEI'), false);
  assert.strictEqual(isExplicitNonPjLink(''), false);
  assert.strictEqual(isExplicitNonPjLink(null), false);
  assert.strictEqual(isExplicitNonPjLink(undefined), false);
  console.log('   OK!');

  // 2. resolveIsPjEmployment
  console.log('2. Validando resolveIsPjEmployment...');
  assert.strictEqual(
    resolveIsPjEmployment({ linkType: 'CLT', pj_type: 'MEI' }),
    false
  );
  assert.strictEqual(
    resolveIsPjEmployment({ employment_type: 'CLT', pj_type: 'MEI' }),
    false
  );
  assert.strictEqual(
    resolveIsPjEmployment({ linkType: 'Estagiário', pj_type: '12.345.678/0001-99' }),
    false
  );
  assert.strictEqual(resolveIsPjEmployment({ linkType: 'PJ', pj_type: '' }), true);
  assert.strictEqual(resolveIsPjEmployment({ employment_type: 'MEI', pj_type: '' }), true);
  assert.strictEqual(resolveIsPjEmployment({ linkType: '', pj_type: '12.345.678/0001-99' }), true);
  assert.strictEqual(resolveIsPjEmployment({ linkType: '', pj_type: '' }), false);
  console.log('   OK!');

  // 3. inferEntityType
  console.log('3. Validando inferEntityType com resíduos legados em CLT...');
  assert.strictEqual(
    inferEntityType({ linkType: 'CLT', pj_type: 'MEI', is_outsourced: true }),
    'internal_person'
  );
  assert.strictEqual(
    inferEntityType({ employment_type: 'CLT', pj_type: 'MEI', is_outsourced: true }),
    'internal_person'
  );
  assert.strictEqual(
    inferEntityType({ linkType: 'PJ', corporate_name: 'EMPRESA X LTDA' }),
    'legal_entity'
  );
  console.log('   OK!');

  // 4. Fluxo real PeopleService (leitura + salvamento de CLT com pj_type legado "MEI" vs PJ real)
  console.log('4. Validando fluxo getEmployeeProfile -> saveEmployeeProfile (Rafael/Olavo vs PJ)...');
  const loadedRafael = await PeopleService.getEmployeeProfile('rafael-id');
  assert.strictEqual(loadedRafael.linkType, 'CLT');
  assert.strictEqual(loadedRafael.pj_type, undefined);
  assert.strictEqual(loadedRafael.job_role, 'Terceirizado Oficial de Serviços Gerais');

  // Edita cargo para 'Oficial de Serviços Gerais' e salva
  const savedRafael = await PeopleService.saveEmployeeProfile(
    { ...loadedRafael, job_role: 'Oficial de Serviços Gerais' },
    false
  );
  assert.strictEqual(lastSavedUpdate.job_role, 'Oficial de Serviços Gerais');
  assert.strictEqual(lastSavedUpdate.pj_type, null);
  assert.strictEqual(savedRafael.job_role, 'Oficial de Serviços Gerais');

  // Recarrega do DB e garante que NÃO voltou para 'Terceirizado ...'
  const reloadedRafael = await PeopleService.getEmployeeProfile('rafael-id');
  assert.strictEqual(reloadedRafael.job_role, 'Oficial de Serviços Gerais');

  // Para PJ explícito, continua formatando via formatPjRole
  const loadedPj = await PeopleService.getEmployeeProfile('pj-id');
  assert.strictEqual(loadedPj.job_role, formatPjRole('Consultor Técnico'));
  const savedPj = await PeopleService.saveEmployeeProfile(
    { ...loadedPj, job_role: 'Consultor Sênior' },
    false
  );
  assert.strictEqual(lastSavedUpdate.job_role, 'Terceirizado Consultor Sênior');
  assert.strictEqual(savedPj.job_role, 'Terceirizado Consultor Sênior');
  console.log('   OK!');

  // 5. Checagem estrutural em PeopleMobileCard.tsx e PeopleTable.tsx para exibição de cargo em PJ
  console.log('5. Validando renderização de job_role para PJ nos cards e tabela...');
  const mobileCardSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/people/PeopleMobileCard.tsx'),
    'utf8'
  );
  const externalBlockStart = mobileCardSrc.indexOf('{isExternal ? (');
  const externalBlockEnd = mobileCardSrc.indexOf(') : (', externalBlockStart);
  assert.ok(externalBlockStart !== -1 && externalBlockEnd !== -1);
  const externalBlock = mobileCardSrc.slice(externalBlockStart, externalBlockEnd);
  const cnpjIdx = externalBlock.indexOf('CNPJ: {employee.pj_type}');
  const jobRoleIdx = externalBlock.indexOf('employee.job_role');
  assert.ok(cnpjIdx !== -1 && jobRoleIdx !== -1 && jobRoleIdx > cnpjIdx, 'Cargo deve aparecer abaixo do CNPJ no card PJ');

  const tableSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/people/PeopleTable.tsx'),
    'utf8'
  );
  const tblExtStart = tableSrc.indexOf('{isExternal ? (');
  const tblExtEnd = tableSrc.indexOf(') : (', tblExtStart);
  assert.ok(tblExtStart !== -1 && tblExtEnd !== -1);
  assert.ok(tableSrc.slice(tblExtStart, tblExtEnd).includes('emp.job_role'), 'Tabela PJ deve exibir emp.job_role');
  console.log('   OK!');

  // 6. Normalização de filtro por atuação/cargo (case/acentos) & nomenclatura neutra no Cockpit BPR
  console.log('6. Validando normalização de busca (case/acentos) e nomenclatura Favorecido/Atuação no Cockpit BPR...');
  const textSearchMod = loadTsModule('../src/lib/text-search.ts');
  const { normalizeSearchText, matchesNormalizedQuery } = textSearchMod;

  assert.strictEqual(
    normalizeSearchText('Oficial de Serviços Gerais'),
    normalizeSearchText('OFICIAL DE SERVICOS GERAIS')
  );
  assert.strictEqual(
    normalizeSearchText('Auxiliar de Serviços Gerais'),
    normalizeSearchText('AUXILIAR DE SERVIÇOS GERAIS')
  );
  assert.strictEqual(
    normalizeSearchText('Terceirizado   Prestador de Serviços   Administrativos'),
    normalizeSearchText('terceirizado prestador de servicos administrativos')
  );
  assert.strictEqual(normalizeSearchText('ESTAGIÁRIO'), normalizeSearchText('Estagiário'));
  assert.strictEqual(normalizeSearchText(''), '');
  assert.strictEqual(normalizeSearchText(null), '');

  assert.strictEqual(matchesNormalizedQuery('OFICIAL DE SERVICOS GERAIS', 'Oficial de Serviços Gerais'), true);
  assert.strictEqual(matchesNormalizedQuery('Oficial de Serviços Gerais', 'oficial de servicos gerais'), true);
  assert.strictEqual(matchesNormalizedQuery('Terceirizado Técnico', 'tecnico'), true);
  assert.strictEqual(matchesNormalizedQuery('Analista Financeiro', ''), true);
  assert.strictEqual(matchesNormalizedQuery(null, 'oficial'), false);

  const peoplePageSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/app/people/page.tsx'),
    'utf8'
  );
  assert.ok(
    peoplePageSrc.includes('normalizeSearchText(e.job_role).includes(t)'),
    'people/page.tsx deve usar normalizeSearchText ao filtrar por cargo/busca'
  );

  const bprCockpitSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/people/BprCockpitModal.tsx'),
    'utf8'
  );
  assert.ok(bprCockpitSrc.includes('<th className="py-2.5 px-3">Favorecido</th>'));
  assert.ok(bprCockpitSrc.includes('<th className="py-2.5 px-3">Atuação</th>'));
  assert.ok(bprCockpitSrc.includes('<option value="">Todas as Atuações'));
  assert.ok(!bprCockpitSrc.includes('<th className="py-2.5 px-3">Colaborador / Razão Social</th>'));
  assert.ok(!bprCockpitSrc.includes('<th className="py-2.5 px-3">Cargo</th>'));
  console.log('   OK!');

  console.log('\n✅ TODOS OS 6 BLOCOS DE PERSISTÊNCIA DE CARGO, FILTRO NORMALIZADO & BPR NEUTRO PASSARAM COM SUCESSO!');
})().catch((err) => {
  console.error('❌ FALHA NO TESTE:', err);
  process.exit(1);
});
