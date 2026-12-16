const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadProfilePdfService() {
  const milestonesPath = path.resolve(__dirname, '../src/services/people-history-milestones.service.ts');
  const milestonesSrc = fs.readFileSync(milestonesPath, 'utf8');
  const milestonesTranspiled = ts.transpileModule(milestonesSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const milestonesMod = { exports: {} };
  const baseSandbox = (modRef, customRequire = require) => ({
    module: modRef,
    exports: modRef.exports,
    require: customRequire,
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
  });
  vm.runInNewContext(milestonesTranspiled.outputText, baseSandbox(milestonesMod), { filename: milestonesPath });

  const zipPath = path.resolve(__dirname, '../src/lib/zip-builder.ts');
  const zipSrc = fs.readFileSync(zipPath, 'utf8');
  const zipTranspiled = ts.transpileModule(zipSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const zipMod = { exports: {} };
  vm.runInNewContext(zipTranspiled.outputText, baseSandbox(zipMod), { filename: zipPath });

  const loansPath = path.resolve(__dirname, '../src/types/loans.ts');
  const loansSrc = fs.readFileSync(loansPath, 'utf8');
  const loansTranspiled = ts.transpileModule(loansSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const loansMod = { exports: {} };
  vm.runInNewContext(loansTranspiled.outputText, baseSandbox(loansMod), { filename: loansPath });

  const peopleHrPath = path.resolve(__dirname, '../src/services/people-hr.service.ts');
  const peopleHrSrc = fs.readFileSync(peopleHrPath, 'utf8');
  const peopleHrTranspiled = ts.transpileModule(peopleHrSrc, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const peopleHrMod = { exports: {} };
  const hrRequire = (specifier) => {
    if (specifier === '@/lib/supabase') return { supabase: {} };
    if (specifier === '@/types/loans') return loansMod.exports;
    if (specifier === './loans.service') return { LoansService: {} };
    return require(specifier);
  };
  vm.runInNewContext(peopleHrTranspiled.outputText, baseSandbox(peopleHrMod, hrRequire), { filename: peopleHrPath });

  const filePath = path.resolve(__dirname, '../src/services/people-profile-pdf.service.ts');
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
    if (specifier === './people-history-milestones.service') {
      return milestonesMod.exports;
    }
    if (specifier === '@/lib/zip-builder') {
      return zipMod.exports;
    }
    if (specifier === '@/services/people-hr.service') {
      return peopleHrMod.exports;
    }
    if (specifier === '@/types/loans') {
      return loansMod.exports;
    }
    return require(specifier);
  };
  vm.runInNewContext(transpiled.outputText, baseSandbox(mod, localRequire), { filename: filePath });
  return mod.exports;
}

const svc = loadProfilePdfService();
const {
  isPjContractProfile,
  resolveProfilePdfIdentity,
  buildSingleProfileAuditPdfHtml,
  buildSingleProfileAuditCsv,
  buildSingleProfileFullPdfHtml,
  buildBatchProfilesFullPdfHtml,
  buildBatchAuditPdfHtml,
  buildBatchAuditCsv,
  buildSafeProfilePdfFilename,
  renderProfilesVectorPdf,
  exportBatchProfilesConsolidatedPdf,
  exportBatchProfilesIndividualPdfs,
  buildBatchProfilesZipArchive,
  exportBatchProfilesZip,
  resolveEffectiveLoanSummary,
  summarizeLoanInstallments,
  isZeroedMonthlyCostRow,
  filterRelevantProfileCosts,
  resolveProfileCostAmount,
  computeProfileCostTotals,
} = svc;

console.log('=== TESTES UNITÁRIOS: PEOPLE PDF PJ (RAZÃO SOCIAL, SEM FOTO, RESPONSÁVEL LEGAL) ===\n');

const samplePjMei = {
  id: 'pj-mei-1',
  name: 'Carlos Eduardo Oliveira',
  responsible_name: 'Carlos Eduardo Oliveira',
  responsible_cpf: '111.222.333-44',
  responsible_rg: '12.345.678-9',
  corporate_name: '55.123.456 OLIVEIRA TECH SERVICOS',
  pj_type: '55.123.456/0001-80',
  linkType: 'MEI',
  tax_regime: 'MEI',
  company: 'MarBR',
  job_role: 'Suporte Técnico Especializado',
  department: 'Tecnologia',
  camada: 'Tático',
  nivel: 'II',
  grau: 'Intermediário',
  avatar: 'https://cdn.example.com/photos/carlos-mei.jpg',
  photo_url: 'https://cdn.example.com/photos/carlos-mei.jpg',
  email: 'carlos.pessoal@gmail.com',
  email_professional: 'contato@oliveiratech.com.br',
  phone: '(11) 98888-1111',
  phone_professional: '(11) 3000-2222',
  zip_code: '01310-100',
  street: 'Rua Residencial Flores',
  number: '120',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  cnpj_zip_code: '04543-011',
  cnpj_street: 'Av. Comercial Paulista',
  cnpj_number: '900',
  cnpj_neighborhood: 'Itaim Bibi',
  cnpj_city: 'São Paulo',
  cnpj_state: 'SP',
  pix_key: '55.123.456/0001-80',
  remuneration_fixed: 4500,
  start_date: '2025-02-01',
  status: 'Ativo',
};

const samplePjLucroPresumido = {
  id: 'pj-lp-1',
  name: 'Mariana Costa Ferreira',
  document_id: '222.333.444-55',
  document_rg: '44.555.666-0',
  corporate_name: 'FERREIRA CONSULTORIA EMPRESARIAL LTDA',
  pj_type: '22.333.444/0001-99',
  linkType: 'PJ',
  tax_regime: 'Lucro Presumido',
  company: 'DZM',
  job_role: 'Consultoria de Processos',
  department: 'Operações',
  avatar: 'https://cdn.example.com/photos/mariana-lp.jpg',
  email: 'mariana.pessoal@hotmail.com',
  email_professional: 'mariana@ferreiraconsultoria.com.br',
  remuneration_fixed: 9200,
  start_date: '2024-08-10',
  status: 'Ativo',
};

const sampleClt = {
  id: 'clt-1',
  name: 'Bruno Viana de Sousa',
  corporate_name: 'D.Z.M. LTDA',
  linkType: 'CLT',
  document_id: '456.671.868-96',
  document_rg: '99.888.777-1',
  company: 'DZM',
  job_role: 'Oficial de Serviços Gerais',
  department: 'Operações',
  avatar: 'https://cdn.example.com/photos/bruno-clt.jpg',
  email: 'bruno@empresa.com.br',
  remuneration_fixed: 2100,
  start_date: '2024-03-10',
  status: 'Ativo',
};

const sampleEstagio = {
  id: 'est-1',
  name: 'Gustavo Dias de Oliveira',
  linkType: 'Estagiário',
  document_id: '527.562.338-00',
  company: 'DZM',
  job_role: 'Estagiário Administrativo',
  department: 'Administrativo',
  photo_url: 'https://cdn.example.com/photos/gustavo-est.jpg',
  remuneration_fixed: 1000,
  start_date: '2026-01-15',
  status: 'Ativo',
};

const sampleCostsPj = [
  {
    id: 'c1',
    employee_id: 'pj-mei-1',
    competencia: '2026-10-01',
    vinculo_tipo: 'MEI',
    valor_fixo: 4500,
    valor_bonus: 500,
    valor_comissao: 0,
    valor_ajuda_custo: 200,
    valor_descontos: 0,
    valor_liquido: 5200,
    origem: 'omie_pj_sync',
    observacao: 'NF 104 emitida normalmente',
  },
];

const sampleTotalsPj = {
  fixed: 4500,
  bonus: 500,
  comissao: 0,
  horaExtra: 0,
  adicionalNot: 0,
  vr: 0,
  vt: 0,
  cesta: 0,
  ajudaCusto: 200,
  beneficios: 200,
  incentivos: 0,
  adiantamento: 0,
  decimo: 0,
  ferias: 0,
  rescisao: 0,
  descontos: 0,
  fgts: 0,
  inss: 0,
  irrf: 0,
  liquido: 5200,
  realCost: 5200,
};

function extractHeaderHtml(fullHtml) {
  const match = fullHtml.match(/<div class="header[^"]*">([\s\S]*?)<\/div>\s*(?=<!--|<div|<\/body>)/);
  assert(match, 'Bloco .header não encontrado no HTML');
  return match[1];
}

// 1. Detecção de qualquer regime PJ vs CLT/Estágio
assert.strictEqual(isPjContractProfile(samplePjMei), true, 'MEI deve ser classificado como PJ');
assert.strictEqual(isPjContractProfile(samplePjLucroPresumido), true, 'PJ Lucro Presumido deve ser classificado como PJ');
assert.strictEqual(isPjContractProfile({ linkType: 'Simples Nacional' }), true, 'Simples Nacional deve ser PJ');
assert.strictEqual(isPjContractProfile({ linkType: 'Lucro Real' }), true, 'Lucro Real deve ser PJ');
assert.strictEqual(isPjContractProfile({ tax_regime: 'Lucro Presumido' }), true, 'tax_regime Lucro Presumido deve ser PJ');
assert.strictEqual(isPjContractProfile({ relationshipNature: 'PJ-Simples' }), true, 'relationshipNature PJ-Simples deve ser PJ');
assert.strictEqual(isPjContractProfile({ entityType: 'legal_entity' }), true, 'entityType legal_entity deve ser PJ');
assert.strictEqual(isPjContractProfile({ is_outsourced: true }), true, 'is_outsourced true deve ser PJ');
assert.strictEqual(isPjContractProfile(sampleClt), false, 'CLT mesmo com corporate_name D.Z.M. LTDA não deve ser PJ');
assert.strictEqual(isPjContractProfile(sampleEstagio), false, 'Estagiário não deve ser PJ');
console.log('✓ 1. Classificação PJ abrangente (MEI, Simples, Lucro Presumido/Real, CLT, Estágio) validada');

// 2. Identidade PDF para PJ (MEI e Lucro Presumido) vs CLT/Estágio
const idMei = resolveProfilePdfIdentity(samplePjMei);
assert.strictEqual(idMei.isPJ, true);
assert.strictEqual(idMei.showPhoto, false, 'PJ MEI não pode exibir foto');
assert.strictEqual(idMei.photoUrl, null, 'photoUrl de PJ deve ser null');
assert.strictEqual(idMei.headerTitle, '55.123.456 OLIVEIRA TECH SERVICOS');
assert.strictEqual(idMei.regimeLabel, 'PJ • MEI');
assert.strictEqual(idMei.legalRepresentative.name, 'Carlos Eduardo Oliveira');
assert.strictEqual(idMei.legalRepresentative.cpf, '111.222.333-44');

const idLp = resolveProfilePdfIdentity(samplePjLucroPresumido);
assert.strictEqual(idLp.isPJ, true);
assert.strictEqual(idLp.showPhoto, false, 'PJ Lucro Presumido não pode exibir foto');
assert.strictEqual(idLp.headerTitle, 'FERREIRA CONSULTORIA EMPRESARIAL LTDA');
assert.strictEqual(idLp.regimeLabel, 'PJ • Lucro Presumido');
assert.strictEqual(idLp.legalRepresentative.name, 'Mariana Costa Ferreira');
assert.strictEqual(idLp.legalRepresentative.cpf, '222.333.444-55');
assert.strictEqual(idLp.legalRepresentative.rg, '44.555.666-0');

const idClt = resolveProfilePdfIdentity(sampleClt);
assert.strictEqual(idClt.isPJ, false);
assert.strictEqual(idClt.showPhoto, true, 'CLT com avatar deve exibir foto');
assert.strictEqual(idClt.headerTitle, 'Bruno Viana de Sousa');
console.log('✓ 2. Resolução de identidade PDF (Razão Social, remoção de foto e Responsável Legal) validada');

// 3. PDF Ficha Completa PJ (MEI e Lucro Presumido): Cabeçalho = Razão Social, ZERO foto, dados pessoais só em Responsável Legal pelo CNPJ
const fullHtmlLp = buildSingleProfileFullPdfHtml({
  profile: samplePjLucroPresumido,
  history: [],
  sortedCosts: sampleCostsPj,
  costTotals: sampleTotalsPj,
  loanSummary: null,
  previousProfile: null,
  isUnifiedExport: false,
  remBrutoLabel: 'Valor Contrato',
  options: {
    includePersonal: true,
    includeContractual: true,
    includeAddressContact: true,
    includeBanking: true,
    includeRemuneration: true,
    includeTrajectory: false,
    includeCostsHistory: true,
    includeCostsChart: true,
  },
  companyLogoUrl: 'https://cdn.example.com/logos/dzm.png',
  generatedAt: new Date('2026-12-04T10:00:00Z'),
});

assert(fullHtmlLp.includes('<title>Ficha do Prestador (PJ) — FERREIRA CONSULTORIA EMPRESARIAL LTDA</title>'), 'Título do PDF deve usar Razão Social');
assert(!fullHtmlLp.includes('mariana-lp.jpg'), 'HTML do PDF PJ não deve conter foto pessoal do contratado');
const headerLp = extractHeaderHtml(fullHtmlLp);
assert(headerLp.includes('FERREIRA CONSULTORIA EMPRESARIAL LTDA'), 'Cabeçalho deve conter a Razão Social');
assert(headerLp.includes('22.333.444/0001-99'), 'Cabeçalho deve conter o CNPJ');
assert(!headerLp.includes('Mariana Costa Ferreira'), 'Cabeçalho PJ não deve exibir nome pessoal do titular');
assert(!headerLp.includes('border-radius: 50%'), 'Cabeçalho PJ não deve conter imagem circular de perfil');
assert(fullHtmlLp.includes('Responsável Legal pelo CNPJ'), 'Corpo do PDF deve identificar dados pessoais exclusivamente como Responsável Legal pelo CNPJ');
assert(fullHtmlLp.includes('Mariana Costa Ferreira'), 'Nome do responsável legal deve constar na seção Responsável Legal pelo CNPJ');
assert(fullHtmlLp.includes('222.333.444-55'), 'CPF do responsável legal deve constar na seção Responsável Legal pelo CNPJ');
assert(!fullHtmlLp.includes('Total FGTS Empresa'), 'Ficha PJ não deve exibir bloco CLT de FGTS');

const fullHtmlMei = buildSingleProfileFullPdfHtml({
  profile: samplePjMei,
  history: [],
  sortedCosts: sampleCostsPj,
  costTotals: sampleTotalsPj,
  loanSummary: null,
  previousProfile: null,
  isUnifiedExport: false,
  remBrutoLabel: 'Valor Contrato',
  options: {
    includePersonal: true,
    includeContractual: true,
    includeAddressContact: true,
    includeBanking: true,
    includeRemuneration: true,
    includeTrajectory: false,
    includeCostsHistory: false,
    includeCostsChart: false,
  },
  companyLogoUrl: 'https://cdn.example.com/logos/marbr.png',
});
assert(!fullHtmlMei.includes('carlos-mei.jpg'), 'HTML MEI não deve conter URL da foto');
assert(!extractHeaderHtml(fullHtmlMei).includes('Carlos Eduardo Oliveira'), 'Cabeçalho MEI não deve conter nome pessoal');
assert(fullHtmlMei.includes('Av. Comercial Paulista, 900 - Itaim Bibi - São Paulo/SP'), 'Endereço do CNPJ deve constar nos dados comerciais');
assert(fullHtmlMei.includes('Contatos e Endereço do Responsável Legal pelo CNPJ'), 'Endereço/contatos pessoais devem ficar sob Responsável Legal pelo CNPJ');
assert(fullHtmlMei.includes('Rua Residencial Flores, 120 - Bela Vista - São Paulo/SP'), 'Endereço residencial deve ficar dentro do bloco do Responsável Legal');
console.log('✓ 3. Ficha Completa PJ (MEI e Lucro Presumido) validada');

// 4. PDF Auditoria PJ
const auditHtmlPj = buildSingleProfileAuditPdfHtml({
  profile: samplePjMei,
  sortedCosts: sampleCostsPj,
  costTotals: sampleTotalsPj,
  includeCostsChart: true,
  companyLogoUrl: 'https://cdn.example.com/logos/marbr.png',
  generatedAt: new Date('2026-12-04T10:00:00Z'),
});
assert(!auditHtmlPj.includes('carlos-mei.jpg'), 'Auditoria PJ não deve incluir foto');
const auditHeaderPj = extractHeaderHtml(auditHtmlPj);
assert(auditHeaderPj.includes('55.123.456 OLIVEIRA TECH SERVICOS'), 'Cabeçalho de auditoria PJ deve exibir Razão Social');
assert(!auditHeaderPj.includes('Carlos Eduardo Oliveira'), 'Cabeçalho de auditoria PJ não deve exibir nome pessoal');
assert(auditHtmlPj.includes('Responsável Legal pelo CNPJ'), 'Auditoria PJ deve exibir card Responsável Legal pelo CNPJ');
assert(auditHtmlPj.includes('Carlos Eduardo Oliveira') && auditHtmlPj.includes('111.222.333-44'));
console.log('✓ 4. PDF de Auditoria PJ validado');

// 5. Lote de Fichas (Batch) misto: CLT + MEI + PJ Lucro Presumido
const batchHtml = buildBatchProfilesFullPdfHtml({
  employees: [sampleClt, samplePjMei, samplePjLucroPresumido, sampleEstagio],
  allMonthlyCosts: sampleCostsPj,
  options: {
    includePersonal: true,
    includeContractual: true,
    includeAddressContact: true,
    includeBanking: true,
    includeRemuneration: true,
    includeCostsHistory: true,
  },
  getCompanyLogoUrl: () => 'https://cdn.example.com/logos/marbr.png',
});
assert(batchHtml.includes('bruno-clt.jpg'), 'Lote deve manter foto para CLT');
assert(batchHtml.includes('gustavo-est.jpg'), 'Lote deve manter foto para Estagiário');
assert(!batchHtml.includes('carlos-mei.jpg'), 'Lote não deve incluir foto para MEI');
assert(!batchHtml.includes('mariana-lp.jpg'), 'Lote não deve incluir foto para PJ Lucro Presumido');
assert(batchHtml.includes('<h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">Bruno Viana de Sousa</h1>'), 'Lote CLT mantém nome no cabeçalho');
assert(batchHtml.includes('<h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">55.123.456 OLIVEIRA TECH SERVICOS</h1>'), 'Lote MEI usa Razão Social no cabeçalho');
assert(batchHtml.includes('<h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">FERREIRA CONSULTORIA EMPRESARIAL LTDA</h1>'), 'Lote PJ usa Razão Social no cabeçalho');
assert(batchHtml.includes('Responsável Legal pelo CNPJ (Dados Pessoais)'));
console.log('✓ 5. PDF em Lote Misto (CLT mantém foto; MEI/PJ sem foto e com Razão Social) validado');

// 6. Casos de borda, fallback sem Razão Social, empresa contratante contaminada e proteção XSS
const pjSemRazao = resolveProfilePdfIdentity({
  name: 'Pedro Alves',
  linkType: 'PJ',
  pj_type: '99.888.777/0001-66',
  corporate_name: 'D.Z.M. LTDA',
  avatar: 'https://cdn.example.com/photos/pedro.jpg',
});
assert.strictEqual(pjSemRazao.isPJ, true);
assert.strictEqual(pjSemRazao.showPhoto, false);
assert.strictEqual(pjSemRazao.headerTitle, 'CNPJ 99.888.777/0001-66', 'Não deve usar razão social da contratante nem expor nome pessoal no cabeçalho');

const xssPjHtml = buildSingleProfileFullPdfHtml({
  profile: {
    name: '<script>alert(1)</script> João',
    corporate_name: 'EMPRESA <img src=x onerror=alert(2)> LTDA',
    pj_type: '11.111.111/0001-11',
    linkType: 'PJ',
  },
  history: [],
  sortedCosts: [],
  costTotals: null,
  loanSummary: null,
  previousProfile: null,
  isUnifiedExport: false,
  remBrutoLabel: 'Valor Contrato',
  options: {
    includePersonal: true,
    includeContractual: false,
    includeAddressContact: false,
    includeBanking: false,
    includeRemuneration: false,
    includeTrajectory: false,
    includeCostsHistory: false,
    includeCostsChart: false,
  },
  companyLogoUrl: null,
});
assert(!xssPjHtml.includes('<script>alert(1)</script>'), 'XSS deve ser escapado');
assert(!xssPjHtml.includes('onerror=alert(2)>'), 'Tag maliciosa na Razão Social deve ser escapada');
assert(!/violet|purple|#7c3aed|#8b5cf6/i.test(fullHtmlLp + auditHtmlPj + batchHtml), 'Paleta não deve usar violeta/roxo');
console.log('✓ 6. Fallback seguro sem Razão Social, remoção de contratante, XSS e Purple Ban validados');

// 7. Auditoria Consolidada em Lote (PDF) — PJ exclusivo (CNPJ + Responsável Legal), CLT exclusivo e Misto
const batchAuditCosts = [
  ...sampleCostsPj,
  {
    id: 'c2',
    employee_id: 'pj-lp-1',
    competencia: '2026-10-01',
    vinculo_tipo: 'MEI',
    valor_fixo: 9200,
    valor_liquido: 9200,
    origem: 'omie_pj_sync',
  },
  {
    id: 'c3',
    employee_id: 'clt-1',
    competencia: '2026-10-01',
    vinculo_tipo: 'CLT',
    valor_fixo: 2100,
    valor_adiantamento: 400,
    valor_liquido: 1700,
    origem: 'dianna_batch_clt',
  },
];

const batchAuditPjHtml = buildBatchAuditPdfHtml({
  employees: [samplePjMei, samplePjLucroPresumido],
  allMonthlyCosts: batchAuditCosts,
  selectedYear: '2026',
  scopeLabel: 'Jurídico • PJ / MEI',
});
assert(batchAuditPjHtml.includes('Auditoria Consolidada de Contratos &amp; Honorários (PJ / MEI)'));
assert(batchAuditPjHtml.includes('Contratada (Razão Social)'));
assert(batchAuditPjHtml.includes('CNPJ'));
assert(batchAuditPjHtml.includes('Responsável Legal pelo CNPJ'));
assert(batchAuditPjHtml.includes('55.123.456 OLIVEIRA TECH SERVICOS'));
assert(batchAuditPjHtml.includes('55.123.456/0001-80'));
assert(batchAuditPjHtml.includes('CPF: 111.222.333-44'));
assert(batchAuditPjHtml.includes('FERREIRA CONSULTORIA EMPRESARIAL LTDA'));
assert(batchAuditPjHtml.includes('22.333.444/0001-99'));
assert(!batchAuditPjHtml.includes('bruno-clt.jpg') && !batchAuditPjHtml.includes('carlos-mei.jpg'));
assert(!batchAuditPjHtml.includes('Colaborador'), 'Auditoria PJ exclusiva não deve usar termo CLT Colaborador');

const batchAuditCltHtml = buildBatchAuditPdfHtml({
  employees: [sampleClt],
  allMonthlyCosts: batchAuditCosts,
  selectedYear: '2026',
  scopeLabel: 'RH • CLT & Estágio',
});
assert(batchAuditCltHtml.includes('Auditoria Consolidada de Folha &amp; Custos (CLT / Estágio)'));
assert(batchAuditCltHtml.includes('Bruno Viana de Sousa'));
assert(batchAuditCltHtml.includes('456.671.868-96'));
assert(!batchAuditCltHtml.includes('55.123.456 OLIVEIRA TECH SERVICOS'));

const batchAuditMixedHtml = buildBatchAuditPdfHtml({
  employees: [sampleClt, samplePjMei],
  allMonthlyCosts: batchAuditCosts,
  selectedYear: 'all',
});
assert(batchAuditMixedHtml.includes('SEÇÃO 1 • QUADRO INTERNO (CLT &amp; ESTÁGIO)'));
assert(batchAuditMixedHtml.includes('SEÇÃO 2 • EMPRESAS CONTRATADAS (PJ / MEI)'));
assert(batchAuditMixedHtml.includes('pj-booklet-break'), 'Modo misto deve destacar caderno PJ em quebra própria');
assert(!/violet|purple|#7c3aed|#8b5cf6/i.test(batchAuditPjHtml + batchAuditCltHtml + batchAuditMixedHtml), 'Paleta Auditoria em lote sem roxo/violeta');
console.log('✓ 7. Auditoria Consolidada em Lote PDF (PJ com CNPJ/Responsável Legal, CLT e Misto) validada');

// 8. Auditoria Consolidada em Lote (CSV) — PJ vs CLT
const batchAuditCsv = buildBatchAuditCsv({
  employees: [sampleClt, samplePjMei],
  allMonthlyCosts: batchAuditCosts,
  selectedYear: '2026',
});
assert(batchAuditCsv.includes('Natureza;Contratada / Colaborador;Tipo Doc;CPF / CNPJ;Responsável Legal pelo CNPJ;CPF Resp. Legal'));
assert(batchAuditCsv.includes('"PJ / MEI";"55.123.456 OLIVEIRA TECH SERVICOS";"CNPJ";"55.123.456/0001-80";"Carlos Eduardo Oliveira";"111.222.333-44"'));
assert(batchAuditCsv.includes('"CLT / Estágio";"Bruno Viana de Sousa";"CPF";"456.671.868-96";"-";"-"'));
console.log('✓ 8. CSV de Auditoria Consolidada em Lote (CNPJ + Responsável Legal para PJ) validado');

// 9. Sinalização de Marcos (Remuneração/Função/Camada/Nível/Grau) nos Gráficos SVG e Tabelas de PDF (Auditoria & Ficha Completa)
const costsWithMilestones = [
  {
    id: 'm1',
    employee_id: 'pj-mei-1',
    competencia: '2026-08-01',
    vinculo_tipo: 'MEI',
    valor_fixo: 4000,
    valor_liquido: 4000,
    origem: 'omie_pj_sync',
  },
  {
    id: 'm2',
    employee_id: 'pj-mei-1',
    competencia: '2026-09-01',
    vinculo_tipo: 'MEI',
    valor_fixo: 4800,
    valor_liquido: 4800,
    origem: 'omie_pj_sync',
  },
  {
    id: 'm3',
    employee_id: 'pj-mei-1',
    competencia: '2026-10-01',
    vinculo_tipo: 'MEI',
    valor_fixo: 4800,
    valor_liquido: 4800,
    origem: 'omie_pj_sync',
  },
];
const historyMilestones = [
  {
    id: 'hm1',
    employee_id: 'pj-mei-1',
    event_type: 'Honorários',
    change_date: '2026-09-05',
    old_salary: 4000,
    new_salary: 4800,
    observations: 'Aditivo anual',
  },
  {
    id: 'hm2',
    employee_id: 'pj-mei-1',
    event_type: 'Camada',
    change_date: '2026-10-01',
    old_role: 'Tático',
    new_role: 'Estratégico',
  },
];

const auditWithMilestonesHtml = buildSingleProfileAuditPdfHtml({
  profile: samplePjMei,
  sortedCosts: costsWithMilestones,
  costTotals: { ...sampleTotalsPj, fixed: 13600, realCost: 13600 },
  includeCostsChart: true,
  history: historyMilestones,
  companyLogoUrl: null,
});
assert(auditWithMilestonesHtml.includes('#d97706'), 'Barra do mês com reajuste deve usar cor âmbar (#d97706)');
assert(auditWithMilestonesHtml.includes('#0f766e'), 'Barra do mês com alteração de Camada deve usar cor teal (#0f766e)');
assert(auditWithMilestonesHtml.includes('Marcos de Evolução Sinalizados no Gráfico (2 Competência(s))'));
assert(auditWithMilestonesHtml.includes('>R$<'), 'Gráfico deve exibir marcador textual R$ no topo da barra');
assert(auditWithMilestonesHtml.includes('>EV<'), 'Gráfico deve exibir marcador textual EV no topo da barra');
assert(auditWithMilestonesHtml.includes('R$ Honorários') && auditWithMilestonesHtml.includes('EV Camada'));

const fullWithMilestonesHtml = buildSingleProfileFullPdfHtml({
  profile: samplePjMei,
  history: historyMilestones,
  sortedCosts: costsWithMilestones,
  costTotals: { ...sampleTotalsPj, fixed: 13600, realCost: 13600 },
  loanSummary: null,
  previousProfile: null,
  isUnifiedExport: false,
  remBrutoLabel: 'Valor Contrato',
  options: {
    includePersonal: false,
    includeContractual: false,
    includeAddressContact: false,
    includeBanking: false,
    includeRemuneration: false,
    includeTrajectory: true,
    includeCostsHistory: true,
    includeCostsChart: true,
  },
  companyLogoUrl: null,
});
assert(fullWithMilestonesHtml.includes('Marcos de Evolução Sinalizados no Gráfico (2 Competência(s))'));
assert(fullWithMilestonesHtml.includes('Tático') && fullWithMilestonesHtml.includes('Estratégico'));
assert(!/violet|purple|#7c3aed|#8b5cf6/i.test(auditWithMilestonesHtml + fullWithMilestonesHtml), 'Paleta de marcos sem violeta/roxo');
console.log('✓ 9. Sinalização visual de alterações nos gráficos e tabelas dos PDFs (Auditoria e Ficha) validada');

// 10. Ficha Completa em Lote com Trajetória, Vínculo Anterior e Gráfico SVG de Evolução
const linkedPreviousClt = {
  id: 'clt-prev-1',
  name: 'Carlos Eduardo Oliveira',
  linkType: 'CLT',
  company: 'MarBR',
  job_role: 'Técnico de Suporte',
  start_date: '2023-01-10',
  resignation_date: '2025-01-31',
  status: 'Desligado',
};
const samplePjWithPrev = {
  ...samplePjMei,
  linked_previous_employee_id: 'clt-prev-1',
  is_unified_history: true,
};
const sampleCltHistory = [
  {
    id: 'hc1',
    employee_id: 'clt-1',
    event_type: 'Salário',
    change_date: '2025-06-01',
    previous_value: '1800',
    new_value: '2100',
    observations: 'Promoção anual',
  },
];
const batchFullWithTrajectoryHtml = buildBatchProfilesFullPdfHtml({
  employees: [samplePjWithPrev, sampleClt],
  allEmployees: [linkedPreviousClt, samplePjWithPrev, sampleClt],
  allMonthlyCosts: [
    ...costsWithMilestones,
    {
      id: 'c-prev-clt',
      employee_id: 'clt-prev-1',
      competencia: '2025-01-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 3000,
      valor_fgts: 240,
      valor_liquido: 3000,
      origem: 'folha_clt',
    },
    {
      id: 'c-clt-now',
      employee_id: 'clt-1',
      competencia: '2026-10-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 2100,
      valor_fgts: 168,
      valor_liquido: 2100,
      origem: 'folha_clt',
    },
  ],
  historyByEmployeeId: {
    'pj-mei-1': historyMilestones,
    'clt-1': sampleCltHistory,
  },
  options: {
    includePersonal: true,
    includeContractual: true,
    includeAddressContact: true,
    includeBanking: true,
    includeRemuneration: true,
    includeTrajectory: true,
    includeCostsHistory: true,
    includeCostsChart: true,
  },
  getCompanyLogoUrl: () => 'https://cdn.example.com/logos/marbr.png',
});
assert(batchFullWithTrajectoryHtml.includes('6. Trajetória &amp; Histórico de Alterações'), 'Lote deve renderizar seção de trajetória quando habilitada');
assert(batchFullWithTrajectoryHtml.includes('<svg'), 'Lote deve renderizar gráfico SVG quando includeCostsChart=true');
assert(batchFullWithTrajectoryHtml.includes('Técnico de Suporte'), 'Lote deve exibir vínculo anterior linkado na ficha PJ');
assert(batchFullWithTrajectoryHtml.includes('Marcos de Evolução Sinalizados no Gráfico'), 'Lote deve manter badges de marcos');
assert(!/violet|purple|#7c3aed|#8b5cf6/i.test(batchFullWithTrajectoryHtml), 'Lote completo com SVG não deve usar cores roxas/violetas');
console.log('✓ 10. Lote completo com trajetória, vínculo anterior, gráfico SVG e marcos validado');

// 11. Nomes de arquivos seguros + Renderização PDF Vetorial Consolidada e Individual (mock jsPDF/autoTable)
assert.strictEqual(
  buildSafeProfilePdfFilename(samplePjMei, 'Ficha'),
  'Ficha_55_123_456_OLIVEIRA_TECH_SERVICOS.pdf'
);
assert.strictEqual(
  buildSafeProfilePdfFilename(
    { name: 'Pedro Alves', linkType: 'PJ', pj_type: '99.888.777/0001-66', corporate_name: 'D.Z.M. LTDA' },
    'Ficha'
  ),
  'Ficha_CNPJ_99_888_777_0001_66.pdf',
  'Arquivo PJ sem Razão Social válida deve usar CNPJ e nunca o nome pessoal'
);
assert.strictEqual(
  buildSafeProfilePdfFilename(sampleClt, 'Ficha'),
  'Ficha_Bruno_Viana_de_Sousa.pdf'
);

const createMockJsPdfRecorder = () => {
  const savedFiles = [];
  class MockJsPdf {
    constructor() {
      this.pageCount = 1;
      this.texts = [];
      this.tables = [];
      this.fillColors = [];
      this.lastAutoTable = { finalY: 58 };
      this.internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    }
    addPage() {
      this.pageCount += 1;
    }
    getNumberOfPages() {
      return this.pageCount;
    }
    setPage() {}
    setFillColor(r, g, b) {
      this.fillColors.push([r, g, b]);
    }
    setTextColor() {}
    setDrawColor() {}
    rect() {}
    roundedRect() {}
    line() {}
    setFont() {}
    setFontSize() {}
    splitTextToSize(str) {
      return [String(str || '')];
    }
    text(content) {
      if (Array.isArray(content)) {
        this.texts.push(...content.map(String));
      } else {
        this.texts.push(String(content || ''));
      }
    }
    save(filename) {
      savedFiles.push(filename);
    }
    output(type) {
      if (type === 'arraybuffer') {
        const str = `%PDF-1.4\n${this.texts.join('|')}\n%%EOF`;
        const bytes = new TextEncoder().encode(str);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      }
      return '';
    }
  }
  const createdDocs = [];
  class TrackedMockJsPdf extends MockJsPdf {
    constructor(opts) {
      super(opts);
      createdDocs.push(this);
    }
  }
  const mockAutoTable = (doc, cfg) => {
    doc.tables.push(cfg);
    doc.lastAutoTable = { finalY: (cfg.startY || 40) + 18 };
  };
  return { TrackedMockJsPdf, mockAutoTable, createdDocs, savedFiles };
};

(async () => {
  const rec = createMockJsPdfRecorder();
  const vectorDoc = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(vectorDoc, rec.mockAutoTable, {
    employees: [samplePjMei, sampleClt],
    allEmployees: [linkedPreviousClt, samplePjMei, sampleClt],
    allMonthlyCosts: costsWithMilestones,
    historyByEmployeeId: { 'pj-mei-1': historyMilestones, 'clt-1': sampleCltHistory },
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: true,
      includeBanking: false,
      includeRemuneration: true,
      includeTrajectory: true,
      includeCostsHistory: true,
      includeCostsChart: true,
    },
  });
  assert.strictEqual(vectorDoc.pageCount, 2, 'PDF vetorial consolidado deve criar 1 página por colaborador selecionado');
  assert(vectorDoc.texts.includes('55.123.456 OLIVEIRA TECH SERVICOS'), 'Cabeçalho PJ vetorial deve exibir Razão Social');
  assert(vectorDoc.texts.includes('Bruno Viana de Sousa'), 'Cabeçalho CLT vetorial deve exibir nome do colaborador');
  assert(!vectorDoc.texts.some((t) => t.includes('DADOS BANCÁRIOS & PIX')), 'Seção desmarcada (Bancários) não deve ser emitida no PDF vetorial');
  assert(
    !vectorDoc.fillColors.some(([r, g, b]) => r === 124 && g === 58 && b === 237),
    'Cores vetoriais não devem conter roxo/violeta'
  );

  await exportBatchProfilesConsolidatedPdf(
    {
      employees: [samplePjMei, sampleClt],
      allMonthlyCosts: costsWithMilestones,
      historyByEmployeeId: { 'pj-mei-1': historyMilestones },
      options: {
        includePersonal: true,
        includeContractual: true,
        includeAddressContact: false,
        includeBanking: false,
        includeRemuneration: true,
        includeTrajectory: true,
        includeCostsHistory: true,
        includeCostsChart: false,
      },
      generatedAt: new Date('2026-12-15T12:00:00Z'),
    },
    { jsPdfCtor: rec.TrackedMockJsPdf, autoTableFn: rec.mockAutoTable }
  );
  assert.deepStrictEqual(rec.savedFiles, ['Fichas_Cadastrais_Lote_2_2026-12-15.pdf']);

  const progressEvents = [];
  await exportBatchProfilesIndividualPdfs(
    {
      employees: [samplePjMei, sampleClt],
      allMonthlyCosts: costsWithMilestones,
      options: {
        includePersonal: true,
        includeContractual: false,
        includeAddressContact: false,
        includeBanking: false,
        includeRemuneration: false,
        includeTrajectory: false,
        includeCostsHistory: false,
        includeCostsChart: false,
      },
    },
    (p) => progressEvents.push(p),
    { jsPdfCtor: rec.TrackedMockJsPdf, autoTableFn: rec.mockAutoTable }
  );
  assert.strictEqual(progressEvents.length, 2);
  assert.strictEqual(progressEvents[0].current, 1);
  assert.strictEqual(progressEvents[0].label, '55.123.456 OLIVEIRA TECH SERVICOS');
  assert.strictEqual(progressEvents[1].current, 2);
  assert.strictEqual(progressEvents[1].label, 'Bruno Viana de Sousa');
  assert.deepStrictEqual(rec.savedFiles.slice(1), [
    'Ficha_55_123_456_OLIVEIRA_TECH_SERVICOS.pdf',
    'Ficha_Bruno_Viana_de_Sousa.pdf',
  ]);

  console.log('✓ 11. Filenames seguros e exportadores vetoriais (consolidado + individuais com progresso) validados');

  // 12. Empacotamento ZIP único com fichas individuais, deduplicação de nomes e blindagem PJ
  const zipProgress = [];
  const downloadedZips = [];
  const zipParams = {
    employees: [samplePjMei, sampleClt, samplePjMei],
    allMonthlyCosts: costsWithMilestones,
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: true,
      includeTrajectory: false,
      includeCostsHistory: false,
      includeCostsChart: false,
    },
    generatedAt: new Date('2026-12-15T12:00:00Z'),
  };

  const archive = await buildBatchProfilesZipArchive(
    zipParams,
    (p) => zipProgress.push(p),
    { jsPdfCtor: rec.TrackedMockJsPdf, autoTableFn: rec.mockAutoTable }
  );
  assert.strictEqual(archive.filename, 'Fichas_Cadastrais_Lote_3_2026-12-15.zip');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(archive.entryFilenames)), [
    'Ficha_55_123_456_OLIVEIRA_TECH_SERVICOS.pdf',
    'Ficha_Bruno_Viana_de_Sousa.pdf',
    'Ficha_55_123_456_OLIVEIRA_TECH_SERVICOS_2.pdf',
  ]);
  assert.strictEqual(zipProgress.length, 3);
  assert.strictEqual(zipProgress[0].label, '55.123.456 OLIVEIRA TECH SERVICOS');
  assert.strictEqual(zipProgress[1].label, 'Bruno Viana de Sousa');

  const zipBuf = Buffer.from(archive.bytes);
  assert.strictEqual(zipBuf.readUInt32LE(0), 0x04034b50, 'ZIP gerado deve iniciar com assinatura PKZIP Local Header');
  const eocdOffset = zipBuf.length - 22;
  assert.strictEqual(zipBuf.readUInt32LE(eocdOffset), 0x06054b50, 'ZIP gerado deve terminar com assinatura EOCD');
  assert.strictEqual(zipBuf.readUInt16LE(eocdOffset + 10), 3, 'EOCD deve registrar exatamente 3 PDFs no pacote');

  const exportResult = await exportBatchProfilesZip(
    zipParams,
    undefined,
    {
      jsPdfCtor: rec.TrackedMockJsPdf,
      autoTableFn: rec.mockAutoTable,
      downloadZipFn: (bytes, name) => downloadedZips.push({ bytes, name }),
    }
  );
  assert.strictEqual(exportResult.filename, 'Fichas_Cadastrais_Lote_3_2026-12-15.zip');
  assert.strictEqual(exportResult.count, 3);
  assert.strictEqual(downloadedZips.length, 1);
  assert.strictEqual(downloadedZips[0].name, 'Fichas_Cadastrais_Lote_3_2026-12-15.zip');

  console.log('✓ 12. Empacotamento ZIP único com fichas PDF individuais, deduplicação e blindagem PJ validado');

  // 13. Quadro de Empréstimos Corporativos em Ficha Individual, Lote HTML e PDF Vetorial (incluindo vínculo anterior unificado)
  assert.strictEqual(resolveEffectiveLoanSummary({ id: 'x' }, null, null, true), null, 'Sem empréstimo deve retornar null');
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(resolveEffectiveLoanSummary(
      { id: 'pj-now', totalTaken: 0, totalReceived: 0, balance: 0 },
      null,
      { id: 'clt-old', totalTaken: 6000, totalReceived: 2500, balance: 3500 },
      true
    ))),
    { totalTaken: 6000, totalReceived: 2500, balance: 3500 },
    'Deve somar empréstimo do vínculo anterior quando unificado'
  );
  assert.strictEqual(
    resolveEffectiveLoanSummary(
      { id: 'pj-now', totalTaken: 0, totalReceived: 0, balance: 0 },
      null,
      { id: 'clt-old', totalTaken: 6000, totalReceived: 2500, balance: 3500 },
      false
    ),
    null,
    'Não deve herdar empréstimo anterior quando isUnified=false'
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(resolveEffectiveLoanSummary(
      { id: 'pj-q', totalTaken: 5000, totalReceived: 5000, balance: 0 },
      null,
      null,
      true
    ))),
    { totalTaken: 5000, totalReceived: 5000, balance: 0 },
    'Empréstimo quitado com totalTaken > 0 deve ser resolvido'
  );

  const singleWithLoanNoCostsHtml = buildSingleProfileFullPdfHtml({
    profile: { ...samplePjMei, totalTaken: 5000, totalReceived: 2000, balance: 3000 },
    history: [],
    sortedCosts: [],
    costTotals: null,
    loanSummary: null,
    previousProfile: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Valor Contrato',
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: false,
      includeCostsChart: false,
      includeLoans: true,
    },
    companyLogoUrl: null,
  });
  assert(
    singleWithLoanNoCostsHtml.includes('Resumo do Empréstimo Corporativo (Posição Financeira)'),
    'Ficha individual deve exibir quadro de empréstimo mesmo sem histórico de custos'
  );
  assert(singleWithLoanNoCostsHtml.includes('3.000,00'));

  const singleLoanHiddenHtml = buildSingleProfileFullPdfHtml({
    profile: { ...samplePjMei, totalTaken: 5000, totalReceived: 2000, balance: 3000 },
    history: [],
    sortedCosts: sampleCostsPj,
    costTotals: sampleTotalsPj,
    loanSummary: { totalTaken: 5000, totalReceived: 2000, balance: 3000 },
    previousProfile: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Valor Contrato',
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: false,
    },
    companyLogoUrl: null,
  });
  assert(
    !singleLoanHiddenHtml.includes('Resumo do Empréstimo Corporativo (Posição Financeira)'),
    'Não deve renderizar quadro de empréstimo quando includeLoans=false'
  );

  const prevWithLoan = {
    ...linkedPreviousClt,
    totalTaken: 8000,
    totalReceived: 3000,
    balance: 5000,
  };
  const batchWithLoanHtml = buildBatchProfilesFullPdfHtml({
    employees: [samplePjWithPrev],
    allEmployees: [prevWithLoan, samplePjWithPrev],
    allMonthlyCosts: costsWithMilestones,
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: true,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: true,
    },
    getCompanyLogoUrl: () => 'https://cdn.example.com/logos/marbr.png',
  });
  assert(
    batchWithLoanHtml.includes('Resumo do Empréstimo Corporativo (Posição Financeira)'),
    'PDF em lote HTML deve exibir quadro de empréstimo (incluindo vínculo anterior unificado)'
  );
  assert(batchWithLoanHtml.includes('8.000,00') && batchWithLoanHtml.includes('5.000,00'));

  const batchLoanHiddenHtml = buildBatchProfilesFullPdfHtml({
    employees: [samplePjWithPrev],
    allEmployees: [prevWithLoan, samplePjWithPrev],
    allMonthlyCosts: costsWithMilestones,
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: false,
    },
    getCompanyLogoUrl: () => '',
  });
  assert(!batchLoanHiddenHtml.includes('Resumo do Empréstimo Corporativo (Posição Financeira)'));

  const loanVectorDoc = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(loanVectorDoc, rec.mockAutoTable, {
    employees: [samplePjWithPrev],
    allEmployees: [prevWithLoan, samplePjWithPrev],
    allMonthlyCosts: costsWithMilestones,
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: true,
    },
    getCompanyLogoUrl: () => '',
  });
  assert(
    loanVectorDoc.texts.includes('EMPRÉSTIMO CORPORATIVO — POSIÇÃO FINANCEIRA'),
    'PDF vetorial deve incluir seção de Empréstimo Corporativo'
  );

  const loanVectorHiddenDoc = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(loanVectorHiddenDoc, rec.mockAutoTable, {
    employees: [samplePjWithPrev],
    allEmployees: [prevWithLoan, samplePjWithPrev],
    allMonthlyCosts: costsWithMilestones,
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: false,
    },
    getCompanyLogoUrl: () => '',
  });
  assert(
    !loanVectorHiddenDoc.texts.includes('EMPRÉSTIMO CORPORATIVO — POSIÇÃO FINANCEIRA'),
    'PDF vetorial não deve emitir Empréstimo quando includeLoans=false'
  );

  console.log('✓ 13. Quadro de Empréstimos Corporativos em Ficha Individual, Lote HTML e PDF Vetorial validado');

  // 14. Extrato Resumido Opcional de Parcelas do Empréstimo (pagas, em atraso, pendentes e postergadas)
  const emptySummary = summarizeLoanInstallments([], new Date('2026-12-15T12:00:00Z'));
  assert.strictEqual(emptySummary.totalCount, 0);
  assert.strictEqual(emptySummary.nextDueDate, null);

  const sampleInstallments = [
    {
      id: 'inst-1',
      contract_id: 'ctr-1',
      employee_id: 'clt-prev-1',
      due_date: '2026-10-10',
      paid_date: '2026-10-10',
      amount: 1000,
      status: 'PAGO',
      contract_installments: 4,
    },
    {
      id: 'inst-2',
      contract_id: 'ctr-1',
      employee_id: 'clt-prev-1',
      due_date: '2026-11-10',
      amount: 1000,
      status: 'PENDENTE',
      contract_installments: 4,
    },
    {
      id: 'inst-3',
      contract_id: 'ctr-1',
      employee_id: 'clt-prev-1',
      due_date: '2027-01-10',
      amount: 1000,
      status: 'PENDENTE',
      contract_installments: 4,
    },
    {
      id: 'inst-4',
      contract_id: 'ctr-1',
      employee_id: 'clt-prev-1',
      due_date: '2026-12-10',
      amount: 1000,
      status: 'POSTERGADO',
      postponed_to: '2027-02-10',
      contract_installments: 4,
    },
    // Duplicata intencional para validar deduplicação por id
    {
      id: 'inst-1',
      contract_id: 'ctr-1',
      employee_id: 'clt-prev-1',
      due_date: '2026-10-10',
      paid_date: '2026-10-10',
      amount: 1000,
      status: 'PAGO',
      contract_installments: 4,
    },
  ];

  const instSummary = summarizeLoanInstallments(sampleInstallments, new Date('2026-12-15T12:00:00Z'));
  assert.strictEqual(instSummary.totalCount, 4, 'Deve deduplicar parcelas por id');
  assert.strictEqual(instSummary.paidCount, 1);
  assert.strictEqual(instSummary.paidAmount, 1000);
  assert.strictEqual(instSummary.pendingCount, 2);
  assert.strictEqual(instSummary.pendingAmount, 2000);
  assert.strictEqual(instSummary.overdueCount, 1, 'Parcela de 2026-11-10 antes de 2026-12-15 deve contar Em Atraso');
  assert.strictEqual(instSummary.postponedCount, 1);
  assert.strictEqual(instSummary.nextDueDate, '2026-11-10');
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(instSummary.items.map((x) => [x.installmentLabel, x.statusLabel]))),
    [
      ['1/4', 'Pago'],
      ['2/4', 'Em Atraso'],
      ['3/4', 'Postergado'],
      ['4/4', 'Pendente'],
    ]
  );

  const singleWithInstallmentsHtml = buildSingleProfileFullPdfHtml({
    profile: { ...samplePjMei, totalTaken: 4000, totalReceived: 1000, balance: 3000 },
    history: [],
    sortedCosts: [],
    costTotals: null,
    loanSummary: { totalTaken: 4000, totalReceived: 1000, balance: 3000 },
    loanInstallments: sampleInstallments,
    previousProfile: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Valor Contrato',
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: false,
      includeCostsChart: false,
      includeLoans: true,
      includeLoanInstallments: true,
    },
    companyLogoUrl: null,
    generatedAt: new Date('2026-12-15T12:00:00Z'),
  });
  assert(singleWithInstallmentsHtml.includes('Extrato Resumido de Parcelas (4 Parcelas)'));
  assert(singleWithInstallmentsHtml.includes('10/10/2026') && singleWithInstallmentsHtml.includes('Adi. 10/02/2027'));
  assert(singleWithInstallmentsHtml.includes('Em Atraso') && singleWithInstallmentsHtml.includes('Pago'));
  assert(!/violet|purple|#7c3aed|#8b5cf6/i.test(singleWithInstallmentsHtml), 'Extrato de parcelas sem cores violeta/roxo');

  const singleWithoutInstallmentsHtml = buildSingleProfileFullPdfHtml({
    profile: { ...samplePjMei, totalTaken: 4000, totalReceived: 1000, balance: 3000 },
    history: [],
    sortedCosts: [],
    costTotals: null,
    loanSummary: { totalTaken: 4000, totalReceived: 1000, balance: 3000 },
    loanInstallments: sampleInstallments,
    previousProfile: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Valor Contrato',
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: false,
      includeCostsChart: false,
      includeLoans: true,
      includeLoanInstallments: false,
    },
    companyLogoUrl: null,
  });
  assert(singleWithoutInstallmentsHtml.includes('Resumo do Empréstimo Corporativo (Posição Financeira)'));
  assert(!singleWithoutInstallmentsHtml.includes('Extrato Resumido de Parcelas'));

  const batchWithInstallmentsHtml = buildBatchProfilesFullPdfHtml({
    employees: [samplePjWithPrev],
    allEmployees: [prevWithLoan, samplePjWithPrev],
    allMonthlyCosts: costsWithMilestones,
    loanInstallmentsByEmployeeId: { 'clt-prev-1': sampleInstallments },
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: true,
      includeLoanInstallments: true,
    },
    getCompanyLogoUrl: () => '',
    generatedAt: new Date('2026-12-15T12:00:00Z'),
  });
  assert(
    batchWithInstallmentsHtml.includes('Extrato Resumido de Parcelas (4 Parcelas)'),
    'Lote HTML deve mesclar parcelas do vínculo anterior unificado'
  );

  const instVectorDoc = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(instVectorDoc, rec.mockAutoTable, {
    employees: [samplePjWithPrev],
    allEmployees: [prevWithLoan, samplePjWithPrev],
    allMonthlyCosts: costsWithMilestones,
    loanInstallmentsByEmployeeId: { 'clt-prev-1': sampleInstallments },
    options: {
      includePersonal: true,
      includeContractual: false,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      includeLoans: true,
      includeLoanInstallments: true,
    },
    getCompanyLogoUrl: () => '',
    generatedAt: new Date('2026-12-15T12:00:00Z'),
  });
  assert(
    instVectorDoc.texts.includes('EXTRATO RESUMIDO DE PARCELAS DO EMPRÉSTIMO'),
    'PDF vetorial deve incluir tabela de extrato de parcelas quando habilitado'
  );

  console.log('✓ 14. Extrato resumido opcional de parcelas do empréstimo (individual, lote e vetorial) validado');

  // 15. Exclusão de competências zeradas pré-admissão e alternância Desembolso Empresa vs Recebido pelo Colaborador
  const sampleAndrea = {
    id: 'clt-andrea-pre',
    name: 'ANDREA APARECIDA DE OLIVEIRA FERREIRA',
    company: 'DZM',
    linkType: 'CLT',
    document_id: '261.523.218-59',
    job_role: 'Auxiliar de Serviços Gerais',
    start_date: '2023-11-30',
    status: 'Ativo',
  };
  const zeroedPreAdmissionMonths = [
    '2021-12', '2022-01', '2022-02', '2022-03', '2022-04', '2022-05',
    '2022-06', '2022-07', '2022-08', '2022-09', '2022-10', '2022-11',
    '2022-12', '2023-01', '2023-02', '2023-03', '2023-04', '2023-05',
    '2023-06', '2023-07', '2023-08', '2023-09', '2023-10',
  ].map((ym) => ({
    id: `zero-${ym}`,
    employee_id: 'clt-andrea-pre',
    competencia: `${ym}-01`,
    vinculo_tipo: 'CLT',
    valor_fixo: 0,
    valor_bonus: 0,
    valor_comissao: 0,
    valor_fgts: 0,
    valor_liquido: 0,
    origem: 'dianna_batch_clt',
  }));
  const andreaCostsAll = [
    ...zeroedPreAdmissionMonths,
    {
      id: 'c-2023-11',
      employee_id: 'clt-andrea-pre',
      competencia: '2023-11-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 61.66,
      valor_fgts: 0,
      valor_liquido: 62.94,
      origem: 'dianna_batch_clt',
    },
    {
      id: 'c-2023-12',
      employee_id: 'clt-andrea-pre',
      competencia: '2023-12-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 1849.81,
      valor_fgts: 0,
      valor_liquido: 2474.73,
      origem: 'dianna_batch_clt',
    },
    {
      id: 'c-2026-11',
      employee_id: 'clt-andrea-pre',
      competencia: '2026-11-01',
      vinculo_tipo: 'CLT',
      valor_fixo: 1849.81,
      valor_holerite: 2796.06,
      valor_adiantamento: 739.92,
      valor_vt: 300,
      valor_fgts: 223.68,
      valor_descontos: 1078.23,
      valor_liquido: 1717.83,
      inss_empregado: 227.32,
      verbas_adicionais: {
        inss_empregado: 227.32,
        desconto_vt: 110.99,
        desconto_adiantamento: 739.92,
        valor_fgts: 223.68,
      },
      origem: 'clt_multi_pdf_reconcile',
    },
  ];

  assert.strictEqual(isZeroedMonthlyCostRow(zeroedPreAdmissionMonths[0]), true);
  assert.strictEqual(isZeroedMonthlyCostRow(andreaCostsAll[andreaCostsAll.length - 1]), false);
  const filteredAndrea = filterRelevantProfileCosts(andreaCostsAll, sampleAndrea);
  assert.strictEqual(filteredAndrea.length, 3, 'Deve remover todas as 23 linhas zeradas pré-admissão');
  assert.deepStrictEqual(
    filteredAndrea.map((c) => c.competencia.slice(0, 7)),
    ['2023-11', '2023-12', '2026-11']
  );

  const nov2026 = filteredAndrea[2];
  assert.strictEqual(resolveProfileCostAmount(nov2026, 'company_disbursement', false), 3208.75);
  assert.strictEqual(resolveProfileCostAmount(nov2026, 'employee_received', false), 2757.75);
  assert.strictEqual(resolveProfileCostAmount(filteredAndrea[1], 'company_disbursement', false), 2474.73);

  const totalsDisb = computeProfileCostTotals(filteredAndrea, 'company_disbursement', false);
  const totalsRec = computeProfileCostTotals(filteredAndrea, 'employee_received', false);
  assert.strictEqual(totalsDisb.realCost, 5746.42);
  assert.strictEqual(totalsRec.realCost, 5295.42);

  // PDF Vetorial e HTML devem excluir 2021-12..2023-10 e refletir exatamente o critério escolhido
  const vecDisb = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(vecDisb, rec.mockAutoTable, {
    employees: [sampleAndrea],
    allMonthlyCosts: andreaCostsAll,
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      costBasis: 'company_disbursement',
    },
    getCompanyLogoUrl: () => '',
  });
  const vecDisbCostsTable = vecDisb.tables.find((t) => t.head && t.head[0] && t.head[0].includes('Desembolso Empresa'));
  assert.ok(vecDisbCostsTable, 'PDF vetorial deve exibir coluna Desembolso Empresa');
  assert.strictEqual(vecDisbCostsTable.body.length, 4, '3 competências válidas + linha TOTAL (sem 23 linhas pré-admissão)');
  assert.strictEqual(vecDisbCostsTable.body.some((row) => String(row[0]).startsWith('2022-')), false);

  const htmlRec = buildSingleProfileFullPdfHtml({
    profile: sampleAndrea,
    history: [],
    sortedCosts: andreaCostsAll,
    costTotals: null,
    loanSummary: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Salário Base',
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: true,
      costBasis: 'employee_received',
    },
  });
  assert.strictEqual(htmlRec.includes('2022-01'), false, 'HTML individual não deve conter meses zerados pré-admissão');
  assert.strictEqual(htmlRec.includes('Recebido Colab.'), true);
  assert.strictEqual(htmlRec.includes('5.295,42'), true);
  assert.strictEqual(htmlRec.includes('<th>FGTS</th>'), false, 'Visão Recebido pelo Colaborador não exibe FGTS na tabela');

  const csvRec = buildBatchAuditCsv({
    employees: [sampleAndrea],
    allMonthlyCosts: andreaCostsAll,
    selectedYear: 'all',
    costBasis: 'employee_received',
  });
  assert.strictEqual(csvRec.includes('Recebido pelo Colaborador'), true);
  assert.strictEqual(csvRec.includes(';2022-01;'), false, 'CSV não deve exportar competências zeradas pré-admissão');

  // Blindagem PJ preservada com filtro + costBasis
  const vecPjOnly = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(vecPjOnly, rec.mockAutoTable, {
    employees: [samplePjMei],
    allMonthlyCosts: sampleCostsPj,
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: true,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      costBasis: 'employee_received',
    },
    getCompanyLogoUrl: () => '',
  });
  assert.strictEqual(
    vecPjOnly.texts.some((t) => /Colaborador/i.test(t)),
    false,
    'Ficha PJ não pode exibir termo CLT Colaborador mesmo com costBasis'
  );
  assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(htmlRec), false);

  console.log('✓ 15. Filtro pré-admissão (zerados) e alternância Desembolso Empresa vs Recebido Colaborador validados');

  // ── Bloco 16: Seleção simultânea das duas bases ('both') com Desembolso Empresa na última coluna ──
  const totalsBoth = computeProfileCostTotals(filteredAndrea, 'both', false);
  assert.strictEqual(totalsBoth.employeeReceivedTotal, 5295.42);
  assert.strictEqual(totalsBoth.companyDisbursementTotal, 5746.42);
  assert.strictEqual(totalsBoth.realCost, 5746.42);

  const vecBoth = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(vecBoth, rec.mockAutoTable, {
    employees: [sampleAndrea],
    allMonthlyCosts: andreaCostsAll,
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      costBasis: 'both',
    },
    getCompanyLogoUrl: () => '',
  });
  const vecBothTable = vecBoth.tables.find(
    (t) => t.head && t.head[0] && t.head[0].includes('Recebido Colab.') && t.head[0].includes('Desembolso Empresa')
  );
  assert.ok(vecBothTable, 'PDF vetorial em modo duplo deve exibir Recebido Colab. e Desembolso Empresa');
  assert.strictEqual(
    vecBothTable.head[0][vecBothTable.head[0].length - 1],
    'Desembolso Empresa',
    'Desembolso Empresa deve ocupar estritamente a última coluna do relatório'
  );
  assert.strictEqual(vecBothTable.body.length, 4, '3 competências válidas + linha TOTAL no modo duplo');
  assert.deepStrictEqual(
    Array.from(vecBothTable.body[2].slice(-3), (v) => String(v).replace(/\u00a0/g, ' ')),
    ['R$ 223,68', 'R$ 2.757,75', 'R$ 3.208,75']
  );
  assert.deepStrictEqual(
    Array.from(vecBothTable.body[3].slice(-2), (v) => String(v).replace(/\u00a0/g, ' ')),
    ['R$ 5.295,42', 'R$ 5.746,42']
  );

  const htmlBoth = buildSingleProfileFullPdfHtml({
    profile: sampleAndrea,
    history: [],
    sortedCosts: andreaCostsAll,
    costTotals: null,
    loanSummary: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Salário Base',
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: true,
      costBasis: 'both',
    },
  });
  assert.strictEqual(htmlBoth.includes('2022-01'), false);
  assert.strictEqual(htmlBoth.includes('<th>FGTS</th>'), true);
  assert.strictEqual(htmlBoth.includes('5.295,42'), true);
  assert.strictEqual(htmlBoth.includes('5.746,42'), true);
  assert.ok(
    /<th[^>]*>FGTS<\/th>\s*<th[^>]*>Recebido Colab\.<\/th>\s*<th[^>]*>Desembolso Empresa<\/th>/.test(htmlBoth),
    'HTML individual em modo duplo deve colocar Desembolso Empresa por último após Recebido Colab.'
  );

  const htmlBatchFullBoth = buildBatchProfilesFullPdfHtml({
    employees: [sampleAndrea],
    allMonthlyCosts: andreaCostsAll,
    getCompanyLogoUrl: () => '',
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      costBasis: 'both',
    },
  });
  assert.ok(
    /<th[^>]*>FGTS<\/th>\s*<th[^>]*>Recebido Colab\.<\/th>\s*<th[^>]*>Desembolso Empresa<\/th>/.test(htmlBatchFullBoth),
    'HTML em lote deve exibir Recebido Colab. e Desembolso Empresa na última coluna'
  );
  assert.strictEqual(htmlBatchFullBoth.includes('5.295,42'), true);
  assert.strictEqual(htmlBatchFullBoth.includes('5.746,42'), true);

  const htmlAuditBoth = buildBatchAuditPdfHtml({
    employees: [sampleAndrea],
    allMonthlyCosts: andreaCostsAll,
    selectedYear: 'all',
    costBasis: 'both',
  });
  assert.strictEqual(htmlAuditBoth.includes('5.295,42'), true);
  assert.strictEqual(htmlAuditBoth.includes('5.746,42'), true);
  assert.ok(
    /<th[^>]*>Recebido Colab\.<\/th>[\s\S]*?<th[^>]*>Desembolso Empresa<\/th>\s*<\/tr>/.test(htmlAuditBoth),
    'Relatório de auditoria em lote deve posicionar Desembolso Empresa na última coluna'
  );

  const csvBoth = buildBatchAuditCsv({
    employees: [sampleAndrea],
    allMonthlyCosts: andreaCostsAll,
    selectedYear: 'all',
    costBasis: 'both',
  });
  const csvBothHeaderLine =
    csvBoth
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .find((line) => line.startsWith('Natureza;')) || '';
  assert.strictEqual(
    csvBothHeaderLine.includes(';Recebido pelo Colaborador;') &&
      csvBothHeaderLine.endsWith(';Total Desembolso Empresa'),
    true,
    'Cabeçalho CSV de auditoria em modo duplo deve incluir Recebido pelo Colaborador e encerrar com Total Desembolso Empresa'
  );
  assert.strictEqual(csvBoth.includes('5295.42'), true);
  assert.strictEqual(csvBoth.includes('5746.42'), true);
  const csvBothTotalLine =
    csvBoth
      .split(/\r?\n/)
      .find((line) => line.startsWith('"TOTAL GERAL CONSOLIDADO"')) || '';
  assert.strictEqual(csvBothTotalLine.endsWith(';5746.42'), true);

  const vecPjBoth = new rec.TrackedMockJsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(vecPjBoth, rec.mockAutoTable, {
    employees: [samplePjMei],
    allMonthlyCosts: sampleCostsPj,
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: true,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: false,
      costBasis: 'both',
    },
    getCompanyLogoUrl: () => '',
  });
  assert.strictEqual(
    vecPjBoth.texts.some((t) => /Colaborador/i.test(t)),
    false,
    'Blindagem PJ deve impedir termo Colaborador mesmo com costBasis=both'
  );
  assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(htmlBoth + htmlAuditBoth), false);

  console.log('✓ 16. Modo duplo (Recebido Colaborador + Desembolso Empresa na última coluna) validado com sucesso');

  // ── Bloco 17: Padronização do relatório individual por padrão com duas colunas (PDF Completo, PDF Auditoria e CSV Auditoria) ──
  const singleFullDefaultHtml = buildSingleProfileFullPdfHtml({
    profile: sampleAndrea,
    history: [],
    sortedCosts: andreaCostsAll,
    costTotals: null,
    loanSummary: null,
    isUnifiedExport: true,
    remBrutoLabel: 'Salário Base',
    options: {
      includePersonal: true,
      includeContractual: true,
      includeAddressContact: false,
      includeBanking: false,
      includeRemuneration: false,
      includeTrajectory: false,
      includeCostsHistory: true,
      includeCostsChart: true,
    },
  });
  assert.strictEqual(singleFullDefaultHtml.includes('2022-01'), false, 'Ficha individual padrão deve ocultar meses zerados pré-admissão');
  assert.ok(
    /<th[^>]*>FGTS<\/th>\s*<th[^>]*>Recebido Colab\.<\/th>\s*<th[^>]*>Desembolso Empresa<\/th>/.test(singleFullDefaultHtml),
    'Ficha individual padrão CLT deve exibir FGTS, Recebido Colab. e Desembolso Empresa na última coluna'
  );
  assert.strictEqual(singleFullDefaultHtml.includes('5.295,42'), true);
  assert.strictEqual(singleFullDefaultHtml.includes('5.746,42'), true);

  const singleAuditDefaultHtml = buildSingleProfileAuditPdfHtml({
    profile: sampleAndrea,
    sortedCosts: andreaCostsAll,
    costTotals: null,
    includeCostsChart: true,
    history: [],
    companyLogoUrl: null,
  });
  assert.strictEqual(singleAuditDefaultHtml.includes('2022-01'), false, 'Auditoria individual padrão deve ocultar meses zerados pré-admissão');
  assert.strictEqual(singleAuditDefaultHtml.includes('Total Recebido Colaborador'), true);
  assert.strictEqual(singleAuditDefaultHtml.includes('TOTAL DESEMBOLSO EMPRESA'), true);
  assert.strictEqual(singleAuditDefaultHtml.includes('5.295,42'), true);
  assert.strictEqual(singleAuditDefaultHtml.includes('5.746,42'), true);
  assert.ok(
    /<th[^>]*>Recebido Colab\.<\/th>[\s\S]*?<th[^>]*>Desembolso Empresa<\/th>\s*<\/tr>/.test(singleAuditDefaultHtml),
    'Auditoria individual padrão CLT deve posicionar Desembolso Empresa na última coluna'
  );
  assert.strictEqual(/purple|violet|indigo|#8b5cf6|#7c3aed/i.test(singleAuditDefaultHtml), false);

  const singleAuditDefaultCsv = buildSingleProfileAuditCsv({
    profile: sampleAndrea,
    sortedCosts: andreaCostsAll,
  });
  assert.strictEqual(singleAuditDefaultCsv.includes('"2022-01";'), false, 'CSV auditoria individual padrão deve ocultar meses zerados pré-admissão');
  const singleCsvHeader =
    singleAuditDefaultCsv
      .split(/\r?\n/)
      .find((line) => line.startsWith('Competência;')) || '';
  assert.strictEqual(
    singleCsvHeader.includes(';Recebido Colab.;') && singleCsvHeader.endsWith(';Desembolso Empresa'),
    true,
    'Cabeçalho CSV auditoria individual padrão deve conter Recebido Colab. e encerrar em Desembolso Empresa'
  );
  const singleCsvTotal =
    singleAuditDefaultCsv
      .split(/\r?\n/)
      .find((line) => line.startsWith('TOTAL ACUMULADO')) || '';
  assert.strictEqual(singleCsvTotal.includes(';5295,42;') && singleCsvTotal.endsWith(';5746,42'), true);

  const singleAuditRecOnlyCsv = buildSingleProfileAuditCsv({
    profile: sampleAndrea,
    sortedCosts: andreaCostsAll,
    costBasis: 'employee_received',
  });
  const singleRecHeader =
    singleAuditRecOnlyCsv
      .split(/\r?\n/)
      .find((line) => line.startsWith('Competência;')) || '';
  assert.strictEqual(singleRecHeader.includes(';FGTS;'), false, 'CSV Recebido pelo Colaborador deve omitir coluna FGTS');
  assert.strictEqual(singleRecHeader.includes(';Recebido Colab.;'), true);

  const singleAuditPjCsv = buildSingleProfileAuditCsv({
    profile: samplePjMei,
    sortedCosts: sampleCostsPj,
  });
  assert.strictEqual(/Colaborador/i.test(singleAuditPjCsv), false, 'CSV auditoria individual PJ deve manter blindagem jurídica (zero termo Colaborador)');
  assert.strictEqual(singleAuditPjCsv.includes('Valor Real'), true);
  assert.strictEqual(singleAuditPjCsv.includes('CNPJ:'), true);
  assert.strictEqual(singleAuditPjCsv.includes('Responsável Legal pelo CNPJ:'), true);

  console.log('✓ 17. Padronização do relatório individual (PDF Completo, PDF Auditoria e CSV Auditoria com padrão duplo) validada');
  console.log('\nTodos os 17 blocos de teste People Profile PDF passaram com sucesso!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
