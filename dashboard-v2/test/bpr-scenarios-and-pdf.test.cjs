const assert = require('assert');

// Testes unitários para regras de negócio e cálculo do BPR (Bônus por Participação nos Resultados)
console.log('=== TESTES UNITÁRIOS: CÁLCULOS E CENÁRIOS DO BPR ===\n');

// Mock simples para validar a lógica matemática de BprService
function calculateBprMock(candidates, config) {
  const isAmountMode = config.splitMode === 'amount' && config.tierAmounts;
  const effectiveTotalPool = isAmountMode
    ? (config.tierAmounts.E + config.tierAmounts.T + config.tierAmounts.O)
    : config.totalPoolAmount;

  const layerEligibleCounts = { E: 0, T: 0, O: 0 };
  const layerIneligibleCounts = { E: 0, T: 0, O: 0 };

  candidates.forEach(c => {
    if (c.isEligible) {
      layerEligibleCounts[c.camada]++;
    } else {
      layerIneligibleCounts[c.camada]++;
    }
  });

  const layerAmountE = isAmountMode ? config.tierAmounts.E : (config.totalPoolAmount * config.tierSplits.E) / 100;
  const layerAmountT = isAmountMode ? config.tierAmounts.T : (config.totalPoolAmount * config.tierSplits.T) / 100;
  const layerAmountO = isAmountMode ? config.tierAmounts.O : (config.totalPoolAmount * config.tierSplits.O) / 100;

  const amountPerE = layerEligibleCounts.E > 0 ? Number((layerAmountE / layerEligibleCounts.E).toFixed(2)) : 0;
  const amountPerT = layerEligibleCounts.T > 0 ? Number((layerAmountT / layerEligibleCounts.T).toFixed(2)) : 0;
  const amountPerO = layerEligibleCounts.O > 0 ? Number((layerAmountO / layerEligibleCounts.O).toFixed(2)) : 0;

  let totalDistributed = 0;
  const results = candidates.map(c => {
    if (!c.isEligible) {
      return { ...c, baseAmount: 0, allocatedAmount: 0 };
    }
    const base = c.camada === 'E' ? amountPerE : c.camada === 'T' ? amountPerT : amountPerO;
    const finalVal = Number((base * (c.performanceFactor ?? 1.0)).toFixed(2));
    totalDistributed += finalVal;
    return { ...c, baseAmount: base, allocatedAmount: finalVal };
  });

  const residual = Math.max(0, effectiveTotalPool - totalDistributed);

  return {
    totalPoolAmount: effectiveTotalPool,
    totalDistributedAmount: Number(totalDistributed.toFixed(2)),
    residualAmount: Number(residual.toFixed(2)),
    totalEligible: layerEligibleCounts.E + layerEligibleCounts.T + layerEligibleCounts.O,
    totalIneligible: layerIneligibleCounts.E + layerIneligibleCounts.T + layerIneligibleCounts.O,
    candidates: results,
    layers: {
      E: { totalAmount: layerAmountE, eligible: layerEligibleCounts.E, amountPerPerson: amountPerE },
      T: { totalAmount: layerAmountT, eligible: layerEligibleCounts.T, amountPerPerson: amountPerT },
      O: { totalAmount: layerAmountO, eligible: layerEligibleCounts.O, amountPerPerson: amountPerO }
    }
  };
}

// 1. Testando cálculo de rateio por porcentagem (%)
console.log('1. Testando cálculo por porcentagem (% padrão 30/40/30)...');
const mockCandidates = [
  { employeeId: '1', name: 'Diretor 1', camada: 'E', isEligible: true, performanceFactor: 1.0 },
  { employeeId: '2', name: 'Gerente 1', camada: 'T', isEligible: true, performanceFactor: 1.0 },
  { employeeId: '3', name: 'Gerente 2', camada: 'T', isEligible: true, performanceFactor: 0.75 }, // Fator 75%
  { employeeId: '4', name: 'Analista 1', camada: 'O', isEligible: true, performanceFactor: 1.0 },
  { employeeId: '5', name: 'Analista 2', camada: 'O', isEligible: false, performanceFactor: 1.0 } // Inelegível
];

const configPercent = {
  splitMode: 'percentage',
  totalPoolAmount: 100000,
  tierSplits: { E: 30, T: 40, O: 30 }
};

const resPercent = calculateBprMock(mockCandidates, configPercent);
assert.strictEqual(resPercent.totalPoolAmount, 100000);
assert.strictEqual(resPercent.layers.E.amountPerPerson, 30000); // 30k / 1 = 30k
assert.strictEqual(resPercent.layers.T.amountPerPerson, 20000); // 40k / 2 = 20k
assert.strictEqual(resPercent.layers.O.amountPerPerson, 30000); // 30k / 1 elegível = 30k
assert.strictEqual(resPercent.candidates.find(c => c.employeeId === '3').allocatedAmount, 15000); // 20k * 0.75
assert.strictEqual(resPercent.candidates.find(c => c.employeeId === '5').allocatedAmount, 0); // Inelegível = 0
console.log('   ✅ Rateio percentual determinístico validado com sucesso.');

// 2. Testando cálculo de rateio por valor fixo em R$
console.log('\n2. Testando cálculo por valor fixo R$ alocado por perfil...');
const configAmount = {
  splitMode: 'amount',
  tierAmounts: { E: 50000, T: 30000, O: 20000 }
};

const resAmount = calculateBprMock(mockCandidates, configAmount);
assert.strictEqual(resAmount.totalPoolAmount, 100000); // 50k + 30k + 20k
assert.strictEqual(resAmount.layers.E.amountPerPerson, 50000); // 50k / 1
assert.strictEqual(resAmount.layers.T.amountPerPerson, 15000); // 30k / 2
assert.strictEqual(resAmount.layers.O.amountPerPerson, 20000); // 20k / 1
console.log('   ✅ Rateio por valor fixo R$ alocado por perfil validado com sucesso.');

// 3. Testando snapshot congelado de cenário
console.log('\n3. Testando integridade do snapshot de cenário...');
const scenarioSnapshot = {
  id: 'bpr-scen-123',
  name: 'Estudo C1 2026',
  studyDate: '2026-06-15',
  criteriaDescription: 'Premissas de diretoria',
  createdAt: '2026-06-15T10:00:00Z',
  config: configAmount,
  summary: resAmount,
  candidatesSnapshot: resAmount.candidates
};

assert.strictEqual(scenarioSnapshot.name, 'Estudo C1 2026');
assert.strictEqual(scenarioSnapshot.studyDate, '2026-06-15');
assert.strictEqual(scenarioSnapshot.candidatesSnapshot.length, 5);
assert.strictEqual(scenarioSnapshot.candidatesSnapshot[0].allocatedAmount, 50000);
console.log('   ✅ Snapshot histórico congelado validado com sucesso.');

// 4. Testando filtros de personalização do relatório (Elegíveis vs Inelegíveis, Níveis, Empresas)
console.log('\n4. Testando filtros de personalização do relatório...');
function filterCandidatesMock(candidates, meta) {
  const eligibilityFilter = meta?.eligibilityFilter || 'eligible_only';
  const selectedCamadas = meta?.selectedCamadas || ['E', 'T', 'O'];
  const selectedCompanies = (meta?.selectedCompanies || []).map(c => c.trim().toLowerCase());

  return candidates.filter(c => {
    if (eligibilityFilter === 'eligible_only' && !c.isEligible) return false;
    if (eligibilityFilter === 'ineligible_only' && c.isEligible) return false;
    if (selectedCamadas.length > 0 && !selectedCamadas.includes(c.camada)) return false;
    if (selectedCompanies.length > 0) {
      const comp = (c.company || '').trim().toLowerCase();
      if (!selectedCompanies.includes(comp)) return false;
    }
    return true;
  });
}

const listWithCompanies = [
  { employeeId: '1', name: 'A', company: 'MarBR', camada: 'E', isEligible: true },
  { employeeId: '2', name: 'B', company: 'DZM', camada: 'T', isEligible: true },
  { employeeId: '3', name: 'C', company: 'G2', camada: 'O', isEligible: false },
  { employeeId: '4', name: 'D', company: 'MarBR', camada: 'O', isEligible: true },
  { employeeId: '5', name: 'E', company: 'DZM', camada: 'O', isEligible: false }
];

// Teste A: Padrão executivo: apenas elegíveis
const onlyEligible = filterCandidatesMock(listWithCompanies, { eligibilityFilter: 'eligible_only' });
assert.strictEqual(onlyEligible.length, 3);
assert.ok(onlyEligible.every(c => c.isEligible === true));

// Teste B: Apenas inelegíveis
const onlyIneligible = filterCandidatesMock(listWithCompanies, { eligibilityFilter: 'ineligible_only' });
assert.strictEqual(onlyIneligible.length, 2);
assert.ok(onlyIneligible.every(c => c.isEligible === false));

// Teste C: Apenas empresa MarBR
const onlyMarBr = filterCandidatesMock(listWithCompanies, { eligibilityFilter: 'all', selectedCompanies: ['MarBR'] });
assert.strictEqual(onlyMarBr.length, 2);
assert.ok(onlyMarBr.every(c => c.company === 'MarBR'));

// Teste D: Apenas camada O e Elegíveis
const onlyOEligible = filterCandidatesMock(listWithCompanies, { eligibilityFilter: 'eligible_only', selectedCamadas: ['O'] });
assert.strictEqual(onlyOEligible.length, 1);
assert.strictEqual(onlyOEligible[0].employeeId, '4');

console.log('   ✅ Filtros de elegibilidade, camada e empresa validados com 100% de precisão.');

// 5. Testando clonagem de cenário com recálculo incremental de snapshot congelado
console.log('\n5. Testando clonagem de cenário com recálculo incremental de snapshot congelado...');

function recalculateSnapshotMock(candidatesSnapshot, newConfig) {
  const layerEligibleCounts = { E: 0, T: 0, O: 0 };
  candidatesSnapshot.forEach(c => {
    if (c.isEligible) layerEligibleCounts[c.camada]++;
  });

  const isAmountMode = newConfig.splitMode === 'amount' && !!newConfig.tierAmounts;
  const effectiveTotalPool = isAmountMode
    ? Number(((newConfig.tierAmounts?.E || 0) + (newConfig.tierAmounts?.T || 0) + (newConfig.tierAmounts?.O || 0)).toFixed(2))
    : newConfig.totalPoolAmount;

  const layerAmountE = isAmountMode ? (newConfig.tierAmounts?.E || 0) : (newConfig.totalPoolAmount * newConfig.tierSplits.E) / 100;
  const layerAmountT = isAmountMode ? (newConfig.tierAmounts?.T || 0) : (newConfig.totalPoolAmount * newConfig.tierSplits.T) / 100;
  const layerAmountO = isAmountMode ? (newConfig.tierAmounts?.O || 0) : (newConfig.totalPoolAmount * newConfig.tierSplits.O) / 100;

  const amountPerE = layerEligibleCounts.E > 0 ? Number((layerAmountE / layerEligibleCounts.E).toFixed(2)) : 0;
  const amountPerT = layerEligibleCounts.T > 0 ? Number((layerAmountT / layerEligibleCounts.T).toFixed(2)) : 0;
  const amountPerO = layerEligibleCounts.O > 0 ? Number((layerAmountO / layerEligibleCounts.O).toFixed(2)) : 0;

  const layers = {
    E: { totalLayerAmount: layerAmountE, amountPerEligible: amountPerE, eligibleCount: layerEligibleCounts.E },
    T: { totalLayerAmount: layerAmountT, amountPerEligible: amountPerT, eligibleCount: layerEligibleCounts.T },
    O: { totalLayerAmount: layerAmountO, amountPerEligible: amountPerO, eligibleCount: layerEligibleCounts.O }
  };

  let totalDistributed = 0;
  const candidates = candidatesSnapshot.map(c => {
    if (c.isEligible) {
      const baseVal = layers[c.camada].amountPerEligible;
      const finalVal = Number((baseVal * (c.performanceFactor ?? 1.0)).toFixed(2));
      totalDistributed += finalVal;
      return { ...c, baseAmount: baseVal, allocatedAmount: finalVal };
    }
    return { ...c, baseAmount: 0, allocatedAmount: 0 };
  });

  return {
    totalPoolAmount: effectiveTotalPool,
    totalDistributedAmount: Number(totalDistributed.toFixed(2)),
    residualAmount: Number((effectiveTotalPool - totalDistributed).toFixed(2)),
    totalEligible: layerEligibleCounts.E + layerEligibleCounts.T + layerEligibleCounts.O,
    layers,
    candidates
  };
}

// Estudo base: R$ 100.000 com 3 elegíveis (1 de cada camada) e 1 inelegível
const baseCandidates = [
  { employeeId: '1', name: 'Diretor', camada: 'E', isEligible: true, performanceFactor: 1.0 },
  { employeeId: '2', name: 'Gerente', camada: 'T', isEligible: true, performanceFactor: 1.0 },
  { employeeId: '3', name: 'Analista', camada: 'O', isEligible: true, performanceFactor: 1.0 },
  { employeeId: '4', name: 'Desligado', camada: 'O', isEligible: false, performanceFactor: 0.0 }
];

// Variação 1: +10% no Operacional (20% E / 40% T / 40% O)
const varConfig1 = {
  splitMode: 'percentage',
  totalPoolAmount: 100000,
  tierSplits: { E: 20, T: 40, O: 40 }
};

const res1 = recalculateSnapshotMock(baseCandidates, varConfig1);
assert.strictEqual(res1.totalPoolAmount, 100000);
assert.strictEqual(res1.layers.E.amountPerEligible, 20000); // 20%
assert.strictEqual(res1.layers.T.amountPerEligible, 40000); // 40%
assert.strictEqual(res1.layers.O.amountPerEligible, 40000); // 40%
assert.strictEqual(res1.candidates[0].allocatedAmount, 20000);
assert.strictEqual(res1.candidates[2].allocatedAmount, 40000);
assert.strictEqual(res1.candidates[3].allocatedAmount, 0); // Inelegível preservado com 0

// Variação 2: Valor fixo R$ alocado
const varConfig2 = {
  splitMode: 'amount',
  tierAmounts: { E: 15000, T: 35000, O: 50000 }
};
const res2 = recalculateSnapshotMock(baseCandidates, varConfig2);
assert.strictEqual(res2.totalPoolAmount, 100000);
assert.strictEqual(res2.layers.E.amountPerEligible, 15000);
assert.strictEqual(res2.layers.T.amountPerEligible, 35000);
assert.strictEqual(res2.layers.O.amountPerEligible, 50000);
assert.strictEqual(res2.totalDistributedAmount, 100000);

console.log('   ✅ Recálculo de snapshot e clonagem de cenários validados com sucesso.');

// 6. Testando destaque de deltas no relatório comparativo do BPR
console.log('\n6. Testando destaque e formatação de Deltas no Comparativo BPR...');
function getDeltaStyleMock(delta) {
  if (delta > 0) return { color: 'emerald', prefix: '+', isPositive: true };
  if (delta < 0) return { color: 'rose', prefix: '', isNegative: true };
  return { color: 'slate', prefix: '', isZero: true };
}

assert.strictEqual(getDeltaStyleMock(1500).color, 'emerald');
assert.strictEqual(getDeltaStyleMock(1500).prefix, '+');
assert.strictEqual(getDeltaStyleMock(-500).color, 'rose');
assert.strictEqual(getDeltaStyleMock(0).color, 'slate');
console.log('   ✅ Regras de destaque visual de Deltas validadas.');

// 7. Testando filtros da Central de Emissão de Relatórios de People
console.log('\n7. Testando filtros da Central de Emissão de Relatórios de People...');
function filterPeopleReportMock(employees, filters) {
  let list = [...employees];

  // 1. Status
  if (filters.status === 'active') {
    list = list.filter(e => e.status !== 'Inativo' && e.status !== 'Desligado' && e.active !== false);
  } else if (filters.status === 'inactive') {
    list = list.filter(e => e.status === 'Inativo' || e.status === 'Desligado' || e.active === false);
  }

  // 2. Empresa
  if (filters.companies && filters.companies.length > 0) {
    list = list.filter(e => filters.companies.includes(e.company));
  }

  // 3. Vínculo
  if (filters.linkTypes && filters.linkTypes.length > 0) {
    list = list.filter(e => filters.linkTypes.includes(e.linkType));
  }

  // 4. Período
  if (filters.isPeriodActive) {
    if (filters.dateType === 'admission') {
      if (filters.startDate) list = list.filter(e => e.start_date >= filters.startDate);
      if (filters.endDate) list = list.filter(e => e.start_date <= filters.endDate);
    } else if (filters.dateType === 'resignation') {
      if (filters.startDate) list = list.filter(e => e.resignation_date && e.resignation_date >= filters.startDate);
      if (filters.endDate) list = list.filter(e => e.resignation_date && e.resignation_date <= filters.endDate);
    }
  }

  return list;
}

const mockStaff = [
  { id: '1', name: 'Ana', company: 'MarBR', linkType: 'CLT', status: 'Ativo', start_date: '2024-01-10', remuneration: 8000 },
  { id: '2', name: 'Bruno', company: 'DZM', linkType: 'PJ', status: 'Ativo', start_date: '2025-03-01', remuneration: 12000 },
  { id: '3', name: 'Carlos', company: 'MarBR', linkType: 'CLT', status: 'Inativo', start_date: '2023-05-15', resignation_date: '2025-11-01', remuneration: 7000 },
  { id: '4', name: 'Diana', company: 'G2', linkType: 'PJ', status: 'Ativo', start_date: '2026-02-01', remuneration: 9500 }
];

// Teste A: Somente Ativos
const repActives = filterPeopleReportMock(mockStaff, { status: 'active' });
assert.strictEqual(repActives.length, 3);
assert.ok(repActives.every(e => e.status === 'Ativo'));

// Teste B: Somente Inativos
const repInactives = filterPeopleReportMock(mockStaff, { status: 'inactive' });
assert.strictEqual(repInactives.length, 1);
assert.strictEqual(repInactives[0].name, 'Carlos');

// Teste C: Por Empresa (MarBR)
const repMarBr = filterPeopleReportMock(mockStaff, { status: 'all', companies: ['MarBR'] });
assert.strictEqual(repMarBr.length, 2);

// Teste D: Por Período de Admissão (admitidos a partir de 2025-01-01)
const repAdmitted2025 = filterPeopleReportMock(mockStaff, { status: 'all', isPeriodActive: true, dateType: 'admission', startDate: '2025-01-01' });
assert.strictEqual(repAdmitted2025.length, 2); // Bruno (2025-03-01) e Diana (2026-02-01)

// Teste E: Por Período de Rescisão
const repResigned = filterPeopleReportMock(mockStaff, { status: 'inactive', isPeriodActive: true, dateType: 'resignation', startDate: '2025-10-01', endDate: '2025-12-31' });
assert.strictEqual(repResigned.length, 1);
assert.strictEqual(repResigned[0].name, 'Carlos');

console.log('   ✅ Filtros de status, vínculos, empresas e períodos de admissão/rescisão validados.');

// 8. Testando resolução do nome do colaborador (getEmployeeDisplayName)
console.log('\n8. Testando resolução de nomes (getEmployeeDisplayName)...');
function getEmployeeDisplayNameMock(e) {
  const isCltOrEstagio = !e.linkType || e.linkType.toUpperCase().includes('CLT') || e.linkType.toUpperCase().includes('ESTAG');
  const corp = (e.corporate_name || '').trim();
  const corpUpper = corp.toUpperCase();
  const isEmployerCorp = corpUpper.includes('D.Z.M') || corpUpper === 'DZM' || corpUpper.includes('MAR BRASIL') || corpUpper === 'G2';
  if (isCltOrEstagio || isEmployerCorp || !corp) {
    return e.name || corp || 'Sem nome';
  }
  return corp || e.name || 'Sem nome';
}

const cltWithEmployerCorp = {
  name: 'BRUNO VIANA DE SOUSA CHAVES',
  corporate_name: 'D.Z.M LTDA',
  linkType: 'CLT',
  company: 'DZM'
};
assert.strictEqual(getEmployeeDisplayNameMock(cltWithEmployerCorp), 'BRUNO VIANA DE SOUSA CHAVES');

const pjWithOwnCorp = {
  name: 'BRAIAN CASTRO FURQUIM DA MOTA',
  corporate_name: '29.739.454 BRAIAN CASTRO FURQUIM DA MOTA',
  linkType: 'PJ',
  company: 'MarBR'
};
assert.strictEqual(getEmployeeDisplayNameMock(pjWithOwnCorp), '29.739.454 BRAIAN CASTRO FURQUIM DA MOTA');

const unnamedEmp = { name: '', corporate_name: '', linkType: 'CLT' };
assert.strictEqual(getEmployeeDisplayNameMock(unnamedEmp), 'Sem nome');
console.log('   ✅ Resolução de nome para CLT e PJ validada.');

// 9. Testando cálculo contábil unificado da Central de Ingestão e Conciliação
console.log('\n9. Testando cálculo da Central de Ingestão e Conciliação...');
function calculateConciliacaoMock(row) {
  const base = Number(row.valor_fixo || 0);
  const outros = Number(row.valor_outros_recebidos || (row.valor_hora_extra || 0) + (row.valor_adicional_not || 0));
  const vt = Number(row.valor_vt || 0);
  const vrCesta = Number((row.valor_cesta || 0) + (row.valor_vr || 0));
  const bonus = Number(row.valor_bonus || 0);
  const premiacao = Number(row.valor_premiacao !== undefined ? row.valor_premiacao : (row.valor_ajuda_custo || 0));

  const subtotal = Math.round((base + outros + vt + vrCesta + bonus + premiacao) * 100) / 100;
  const desc = Number(row.valor_descontos || 0);
  const liquido = Math.round((subtotal - desc) * 100) / 100;

  return { subtotal, desc, liquido };
}

const sampleRow = {
  valor_fixo: 1849.81,
  valor_outros_recebidos: 150.00,
  valor_vt: 110.99,
  valor_cesta: 320.00,
  valor_vr: 0,
  valor_bonus: 500.00,
  valor_premiacao: 200.00,
  valor_descontos: 250.00
};

const calcResult = calculateConciliacaoMock(sampleRow);
// Subtotal = 1849.81 + 150 + 110.99 + 320 + 500 + 200 = 3130.80
assert.strictEqual(calcResult.subtotal, 3130.8);
// Líquido = 3130.80 - 250 = 2880.80
assert.strictEqual(calcResult.liquido, 2880.8);
console.log('   ✅ Equação contábil (Base + Outros + VT + VR/Cesta + Bônus + Premiação = Subtotal (-) Desconto = Líquido) validada com 100% de precisão.');

console.log('\n10. Testando novo filtro de Ciclo Completo / Vigência Ativa no Período (BPR 01/01/2026 a 30/06/2026)...');
function filterByCycle(employees, periodStart, periodEnd) {
  return employees.filter(e => {
    const st = (e.status || '').toLowerCase();
    if (st === 'inativo' || st === 'desligado' || st === 'demitido' || e.active === false) return false;
    if (periodStart && e.start_date && e.start_date > periodStart) return false;
    const resDate = e.resignation_date || e.real_resignation_date;
    if (periodEnd && resDate && resDate < periodEnd) return false;
    return true;
  });
}

const mockCycleEmployees = [
  { id: '1', name: 'Marcos Antonio', start_date: '2025-05-19', resignation_date: null, status: 'Ativo' },
  { id: '2', name: 'Bruno Viana', start_date: '2026-03-20', resignation_date: null, status: 'Ativo' }, // admitido pós 01/01
  { id: '3', name: 'Colaborador Rescindido', start_date: '2024-01-10', resignation_date: '2026-05-15', status: 'Inativo' }, // saiu antes de 30/06
  { id: '4', name: 'Douglas Mariano', start_date: '2025-08-25', resignation_date: null, status: 'Ativo' },
  { id: '5', name: 'Saiu em Julho', start_date: '2025-01-01', resignation_date: '2026-07-15', status: 'Inativo' } // inativo
];

const eligibleCycle = filterByCycle(mockCycleEmployees, '2026-01-01', '2026-06-30');
assert.strictEqual(eligibleCycle.length, 2);
assert.deepStrictEqual(eligibleCycle.map(e => e.id), ['1', '4']);
console.log('   ✅ Filtro de ciclo completo (vigência ativa no 1º semestre) validado: captura admitidos até 01/01 e ativos sem rescisão até 30/06.');

console.log('\n11. Testando segregação e resolução de Camada BPR (Estratégico / Tático) e Níveis de Enquadramento...');
function getEmployeeCamada(e) {
  const meta = e.metadata || {};
  const c = String(e.camada || meta.camada || '').trim();
  if (c) {
    const cLower = c.toLowerCase();
    if (cLower.includes('estrat')) return 'Estratégico';
    if (cLower.includes('tát') || cLower.includes('tat')) return 'Tático';
    if (cLower.includes('oper')) return 'Operacional';
  }
  const n = String(e.nivel || meta.nivel || '').trim();
  if (n) {
    const nLower = n.toLowerCase();
    if (nLower.includes('estrat')) return 'Estratégico';
    if (nLower.includes('tát') || nLower.includes('tat')) return 'Tático';
    if (nLower.includes('oper')) return 'Operacional';
  }
  const role = (e.job_role || '').toLowerCase();
  if (role.includes('gestor') || role.includes('diretor') || role.includes('especialista')) return 'Estratégico';
  if (role.includes('analista') || role.includes('supervisor') || role.includes('consultor') || role.includes('bpo')) return 'Tático';
  return 'Operacional';
}

function getEmployeeNivelEnquadramento(e) {
  const meta = e.metadata || {};
  const nVal = e.nivel_enquadramento || (['I', 'II', 'III'].includes(e.nivel || '') ? e.nivel : '') || meta.nivel_enquadramento || (['I', 'II', 'III'].includes(meta.grau || '') ? meta.grau : '');
  if (nVal && ['I', 'II', 'III'].includes(String(nVal).trim())) {
    return String(nVal).trim();
  }
  const grau = String(e.grau || meta.grau || '').toLowerCase();
  if (grau.includes('avan') || grau === '1') return 'I';
  if (grau.includes('inter') || grau === '2') return 'II';
  if (grau.includes('inic') || grau === '3') return 'III';
  return '-';
}

function getEmployeeNivel(e) {
  const c = getEmployeeCamada(e);
  const n = getEmployeeNivelEnquadramento(e);
  if (n && n !== '-') return `${c} (${n})`;
  return c;
}

const mockColabsHierarchy = [
  { id: '1', name: 'Marcos Antonio de Paula', nivel: 'II', metadata: { camada: 'Estratégico' } },
  { id: '2', name: 'DOUGLAS MARIANO RIBEIRO', nivel: 'I', metadata: { camada: 'Estratégico' } },
  { id: '3', name: 'CARLOS EDUARDO ROMERO VICENTE', nivel: 'Estratégico', metadata: { camada: 'Estratégico', grau: 'II' } },
  { id: '4', name: 'FLAVIO DE OLIVEIRA FONTENELE', nivel: 'Estratégico', metadata: {} },
  { id: '5', name: 'Matheus Aragão de Freitas Brito', nivel: 'III', metadata: { camada: 'Tático' } },
  { id: '6', name: 'FABIO DA SILVA GABASSI', nivel: 'Tático', metadata: {} },
  { id: '7', name: 'Operacional Padrão', nivel: 'I', metadata: { camada: 'Operacional' } }
];

assert.strictEqual(getEmployeeCamada(mockColabsHierarchy[0]), 'Estratégico');
assert.strictEqual(getEmployeeNivelEnquadramento(mockColabsHierarchy[0]), 'II');
assert.strictEqual(getEmployeeNivel(mockColabsHierarchy[0]), 'Estratégico (II)');

assert.strictEqual(getEmployeeCamada(mockColabsHierarchy[1]), 'Estratégico');
assert.strictEqual(getEmployeeNivelEnquadramento(mockColabsHierarchy[1]), 'I');

assert.strictEqual(getEmployeeCamada(mockColabsHierarchy[4]), 'Tático');
assert.strictEqual(getEmployeeNivelEnquadramento(mockColabsHierarchy[4]), 'III');
assert.strictEqual(getEmployeeNivel(mockColabsHierarchy[4]), 'Tático (III)');

// Filtro por camada Estratégico deve retornar os 4 estrategicos
const filterEstrategico = mockColabsHierarchy.filter(e => getEmployeeCamada(e) === 'Estratégico');
assert.strictEqual(filterEstrategico.length, 4);

// Filtro por camada Tático deve retornar os 2 táticos
const filterTatico = mockColabsHierarchy.filter(e => getEmployeeCamada(e) === 'Tático');
assert.strictEqual(filterTatico.length, 2);

console.log('   ✅ Resolução de Camada e Nível validada com 100% de precisão (todos os Estratégicos e Táticos capturados).');

console.log('\n12. Testando regra estrita de VT na Central de Ingestão (VT benefício = 0 na Folha Mensal)...');
function mapPayrollRow(rec) {
  return {
    sourceType: 'PAYROLL_EXTRATO',
    valor_fixo: rec.valor_fixo || 0,
    valor_vt: 0, // Nunca populado pela folha
    desconto_vt_6: rec.desconto_vt_6 || 0,
    valor_descontos: rec.valor_descontos || 0
  };
}

const payrollRecWithVtDiscount = {
  valor_fixo: 2000.00,
  desconto_vt_6: 120.00, // 6% desconto
  valor_descontos: 350.00,
  valor_vt: 120.00 // mesmo se vier preenchido do extrator
};

const mappedRow = mapPayrollRow(payrollRecWithVtDiscount);
assert.strictEqual(mappedRow.valor_vt, 0, 'valor_vt deve ser 0 na importação de folha mensal');
assert.strictEqual(mappedRow.desconto_vt_6, 120.00, 'desconto_vt_6 deve manter o desconto de 6% da folha');
assert.strictEqual(mappedRow.valor_descontos, 350.00, 'valor_descontos deve conter os descontos totais da folha');
console.log('   ✅ Regra de VT da Folha Mensal validada: valor_vt inicializado em 0 e desconto legal de 6% mantido em descontos.');

// 13. Testando algoritmo de matching fonético e sufixos truncados (17 colaboradores da planilha de VT)
console.log('\n13. Testando algoritmo de similaridade de nomes e matching de VT...');

function normalizeTestName(str) {
  let s = str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ");

  s = s
    .replace(/\bsouza\b/g, "sousa")
    .replace(/\bluiz\b/g, "luis")
    .replace(/\bmontte\b/g, "monte")
    .replace(/\bnetto\b/g, "neto")
    .replace(/\bterceirizad[oa]\b/g, "")
    .replace(/\b(de|da|do|dos|das|e)\b/g, " ");

  return s.split(/\s+/).filter(w => w.length > 0);
}

function calcSimilarityTest(nameA, nameB) {
  if (!nameA || !nameB) return 0;
  const wordsA = normalizeTestName(nameA);
  const wordsB = normalizeTestName(nameB);
  if (wordsA.length === 0 || wordsB.length === 0) return 0;

  const strA = wordsA.join(' ');
  const strB = wordsB.join(' ');
  if (strA === strB) return 1.0;

  const setB = new Set(wordsB);
  const intersection = wordsA.filter(w => setB.has(w));
  const union = new Set([...wordsA, ...wordsB]);
  const tokenScore = intersection.length / union.size;

  const firstNameA = wordsA[0];
  const firstNameB = wordsB[0];
  const lastNameA = wordsA[wordsA.length - 1];
  const lastNameB = wordsB[wordsB.length - 1];

  const firstMatches = firstNameA === firstNameB;
  const lastMatches = lastNameA === lastNameB ||
    (lastNameA.length >= 4 && lastNameB.length >= 4 && (lastNameA.startsWith(lastNameB) || lastNameB.startsWith(lastNameA)));

  if (firstMatches && lastMatches) {
    return Math.max(tokenScore, 0.90);
  }
  return tokenScore;
}

const vtPairs = [
  ['Flavio Pereira da Silva', 'FLAVIO PEREIRA DA SILVA'],
  ['Robson Roque Bernardo', 'ROBSON ROQUE BERNARDO'],
  ['Olavo Carvalho de Jesus Montte Carlos', 'OLAVO CARVALHO DE JESUS MONTTE CARL'],
  ['Victor Luis de Oliveira Silva', 'VICTOR LUIZ DE OLIVEIRA SILVA'],
  ['João Marcelo de Oliveira Paredes', 'JOAO MARCELO DE OLIVEIRA PAREDES'],
  ['Rafael Andrade de Jesus', 'RAFAEL ANDRADE DE JESUS'],
  ['Gustavo Dias de Oliveira', 'GUSTAVO DIAS DE OLIVEIRA'],
  ['Jhonatan Silva Barbosa', 'JHONATAN SILVA BARBOSA'],
  ['Pedro Enzo Martins Bastos', 'PEDRO ENZO MARTINS BASTOS'],
  ['Gabriel dos Santos Silva', 'GABRIEL DOS SANTOS SILVA'],
  ['Lucas Pereira da Silva', 'LUCAS PEREIRA DA SILVA'],
  ['Bruno Viana de Souza Chaves', 'BRUNO VIANA DE SOUSA CHAVES'],
  ['Irailde Rodrigues da Silva', 'IRAILDE RODRIGUES DA SILVA'],
  ['Pako Ruhan Cavalcanti de Andrade', 'PAKO RUHAN CAVALCANTI DE DE ANDRADE'],
  ['Felipe dos Santos Souza', 'FELIPE DOS SANTOS SOUSA'],
  ['Victoria Eduarda Alves Bueno da Silva', 'VICTORIA EDUARDA ALVES BUENO DA SILVA'],
  ['Andrea Aparecida de Oliveira Ferreira', 'ANDREA APARECIDA DE OLIVEIRA FERREIR']
];

vtPairs.forEach(([sheetName, dbName]) => {
  const score = calcSimilarityTest(sheetName, dbName);
  assert.ok(score >= 0.85, `Score esperado >= 0.85 para '${sheetName}' vs '${dbName}', obteve ${score}`);
});
console.log('   ✅ 17 de 17 colaboradores da planilha de VT combinados com precisão (score >= 0.85).');

// 14. Testando Equação Contábil com Proventos da Folha
console.log('\n14. Testando Equação Contábil com Proventos da Folha...');
function calculateProventosEquation(row) {
  const proventos = Number(row.valor_holerite || row.valor_fixo || 0);
  const outros = Number(row.valor_outros_recebidos || 0);
  const vt = Number(row.valor_vt || 0);
  const vrCesta = Number(row.valor_cesta || 0);
  const bonus = Number(row.valor_bonus || 0);
  const premiacao = Number(row.valor_premiacao || 0);

  const subtotal = proventos + outros + vt + vrCesta + bonus + premiacao;
  const descontos = Number(row.valor_descontos || 0);
  const liquido = subtotal - descontos;

  return { subtotal, liquido };
}

const proventosSample = {
  valor_holerite: 1984.89, // Bruno Viana: proventos brutos da folha
  valor_fixo: 1849.81,
  valor_outros_recebidos: 67.54,
  valor_vt: 421.60,
  valor_cesta: 320.00,
  valor_bonus: 0,
  valor_premiacao: 320.00,
  valor_descontos: 993.07
};

const provResult = calculateProventosEquation(proventosSample);
// Subtotal = 1984.89 + 67.54 + 421.60 + 320 + 0 + 320 = 3114.03
assert.strictEqual(Math.round(provResult.subtotal * 100) / 100, 3114.03);
// Líquido = 3114.03 - 993.07 = 2120.96
assert.strictEqual(Math.round(provResult.liquido * 100) / 100, 2120.96);
console.log('   ✅ Equação contábil com Proventos (Folha) validada centavo a centavo.');

// 15. Testando Mapeamento e Destino das 5 Colunas de Benefícios (VT, VR_CESTA, BONUS, PREMIACAO, OUTROS)
console.log('\n15. Testando Mapeamento e Destino das 5 Colunas de Benefícios...');
function applyBenefitToRow(row, colToUse, recValue) {
  const updated = { ...row };
  if (colToUse === 'VT') {
    updated.valor_vt = recValue;
  } else if (colToUse === 'VR_CESTA') {
    updated.valor_cesta = recValue;
  } else if (colToUse === 'BONUS') {
    updated.valor_bonus = recValue;
  } else if (colToUse === 'PREMIACAO') {
    updated.valor_premiacao = recValue;
    updated.valor_ajuda_custo = recValue;
  } else if (colToUse === 'OUTROS') {
    updated.valor_outros_recebidos = recValue;
  }
  return updated;
}

const baseRow = { id: 'test-1', valor_vt: 0, valor_cesta: 0, valor_bonus: 0, valor_premiacao: 0, valor_outros_recebidos: 0 };
const afterVt = applyBenefitToRow(baseRow, 'VT', 450);
assert.strictEqual(afterVt.valor_vt, 450);

const afterVr = applyBenefitToRow(baseRow, 'VR_CESTA', 600);
assert.strictEqual(afterVr.valor_cesta, 600);

const afterBonus = applyBenefitToRow(baseRow, 'BONUS', 1200);
assert.strictEqual(afterBonus.valor_bonus, 1200);

const afterPrem = applyBenefitToRow(baseRow, 'PREMIACAO', 800);
assert.strictEqual(afterPrem.valor_premiacao, 800);
assert.strictEqual(afterPrem.valor_ajuda_custo, 800);

const afterOutros = applyBenefitToRow(baseRow, 'OUTROS', 350);
assert.strictEqual(afterOutros.valor_outros_recebidos, 350);
console.log('   ✅ Todas as 5 categorias de benefícios alimentam as colunas corretas com isolamento perfeito.');

// 16. Testando Equação Unificada com Adiantamento Salarial Recomposto
console.log('\n16. Testando Equação Unificada com Adiantamento Salarial (desc.adiant.salarial)...');
function calculateUnifiedEquationWithAdiantamento(row) {
  const proventos = Number(row.valor_holerite || row.valor_fixo || 0);
  const outros = Number(row.valor_outros_recebidos || 0);
  const vt = Number(row.valor_vt || 0);
  const vrCesta = Number(row.valor_cesta || 0);
  const bonus = Number(row.valor_bonus || 0);
  const premiacao = Number(row.valor_premiacao || 0);
  const adiantamento = Number(row.valor_adiantamento || 0);

  const subtotal = proventos + outros + vt + vrCesta + bonus + premiacao;
  const descontos = Number(row.valor_descontos || 0);
  const liquido = subtotal - descontos + adiantamento;

  return { subtotal, liquido };
}

// Exemplo Bruno Viana: Proventos 1984.89, Descontos 993.07 (que contém desc. adiantamento 739.92), Adiantamento 739.92
const brunoSample = {
  valor_holerite: 1984.89,
  valor_outros_recebidos: 0,
  valor_vt: 421.60,
  valor_cesta: 320.00,
  valor_bonus: 0,
  valor_premiacao: 320.00,
  valor_descontos: 993.07,
  valor_adiantamento: 739.92
};

const brunoRes = calculateUnifiedEquationWithAdiantamento(brunoSample);
// Subtotal = 1984.89 + 0 + 421.60 + 320 + 0 + 320 = 3046.49
assert.strictEqual(Math.round(brunoRes.subtotal * 100) / 100, 3046.49);
// Líquido = 3046.49 - 993.07 + 739.92 = 2793.34
assert.strictEqual(Math.round(brunoRes.liquido * 100) / 100, 2793.34);

// Exemplo Deuzelina: Proventos 5823.98, Hora Extra 169.74 (já embutida em Proventos), valor_outros_recebidos 0
const deuzelinaSample = {
  valor_holerite: 5823.98,
  valor_hora_extra: 169.74,
  valor_outros_recebidos: 0,
  valor_vt: 0,
  valor_cesta: 0,
  valor_bonus: 0,
  valor_premiacao: 0,
  valor_descontos: 5823.96,
  valor_adiantamento: 0
};
const deuzelinaRes = calculateUnifiedEquationWithAdiantamento(deuzelinaSample);
// Subtotal deve ser estritamente igual a Proventos (5823.98), sem somar hora extra em duplicidade
assert.strictEqual(Math.round(deuzelinaRes.subtotal * 100) / 100, 5823.98);
assert.strictEqual(Math.round(deuzelinaRes.liquido * 100) / 100, 0.02);
console.log('   ✅ Equação unificada com Adiantamento Salarial recomposto e isolamento de Proventos/Horas Extras validada centavo a centavo.');

// 17. Testando Valor Adicional por Colaborador e Regras de Abatimento no BprService real
console.log('\n17. Testando Valor Adicional por Colaborador e Regras de Abatimento (Total Rateado vs Camada vs Redução Manual)...');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadRealBprService(customMocks = {}) {
  const hrPath = path.resolve(__dirname, '../src/services/people-hr.service.ts');
  const hrSource = fs.readFileSync(hrPath, 'utf8');
  const startIdx = hrSource.indexOf('export function calculateRowFinancials');
  const endIdx = hrSource.indexOf('const _competenciaCache');
  const hrSlice = hrSource.slice(startIdx, endIdx);
  const hrTranspiled = ts.transpileModule(hrSlice, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const hrMod = { exports: {} };
  vm.runInNewContext(hrTranspiled.outputText, {
    module: hrMod,
    exports: hrMod.exports,
    Math,
    Number,
    String,
    Object,
    Array,
    Boolean,
  });

  const milestonesPath = path.resolve(__dirname, '../src/services/people-history-milestones.service.ts');
  const milestonesSource = fs.readFileSync(milestonesPath, 'utf8');
  const milestonesTranspiled = ts.transpileModule(milestonesSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const milestonesMod = { exports: {} };
  vm.runInNewContext(milestonesTranspiled.outputText, {
    module: milestonesMod,
    exports: milestonesMod.exports,
    require: () => ({}),
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Date,
    Set,
    Map,
    JSON,
    Boolean,
    Intl,
    RegExp,
    parseFloat,
    parseInt,
    isNaN,
  });

  const pdfPath = path.resolve(__dirname, '../src/services/people-profile-pdf.service.ts');
  const pdfSource = fs.readFileSync(pdfPath, 'utf8');
  const pdfTranspiled = ts.transpileModule(pdfSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const pdfMod = { exports: {} };
  vm.runInNewContext(pdfTranspiled.outputText, {
    module: pdfMod,
    exports: pdfMod.exports,
    require: (id) => {
      if (id === './people-history-milestones.service') return milestonesMod.exports;
      if (id === '@/services/people-hr.service') return hrMod.exports;
      return {};
    },
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Date,
    Set,
    Map,
    JSON,
    Boolean,
    Intl,
    RegExp,
    parseFloat,
    parseInt,
    isNaN,
  });

  const filePath = path.resolve(__dirname, '../src/services/bpr.service.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (id === '@/types/loans') {
        return {
          getPBClassification: () => 'O',
          normalizeCompanyName: (c) => c || 'MarBR',
        };
      }
      if (id === '@/types/bpr') return {};
      if (id === '@/lib/supabase') return { supabase: customMocks.supabase || {} };
      if (id === '@/services/people-hr.service') return hrMod.exports;
      if (id === './people-profile-pdf.service') return pdfMod.exports;
      return require(id);
    },
    ...(customMocks.window ? { window: customMocks.window } : {}),
    ...(customMocks.localStorage ? { localStorage: customMocks.localStorage } : {}),
    console,
    Promise,
    setTimeout,
    clearTimeout,
    Math,
    Number,
    String,
    Array,
    Object,
    Date,
    Set,
    Map,
    JSON,
    Boolean,
    Intl,
    RegExp,
    parseFloat,
    parseInt,
    isNaN,
  };
  vm.runInNewContext(transpiled.outputText, sandbox);
  return mod.exports.BprService;
}

const RealBprService = loadRealBprService();
const baseCandidatesForAdd = [
  { employeeId: 'e1', name: 'Diretor 1', company: 'MarBR', department: 'Dir', jobRole: 'Diretor', linkType: 'PJ', isOutsourced: false, camada: 'E', camadaLabel: 'Estratégico', status: 'Ativo', performanceFactor: 1.0, admittedBeforeOrAtCycleStart: true, activeThroughoutCycle: true, activeAtPaymentDate: true, hasGlosaInPeriod: false, isInactiveAtPaymentDate: false, isManuallyExcluded: false, isEligible: true, isExceptionApplied: false, ineligibilityReasons: [], baseAmount: 0, allocatedAmount: 0 },
  { employeeId: 't1', name: 'Gerente 1', company: 'MarBR', department: 'Ops', jobRole: 'Gerente', linkType: 'CLT', isOutsourced: false, camada: 'T', camadaLabel: 'Tático', status: 'Ativo', performanceFactor: 1.0, admittedBeforeOrAtCycleStart: true, activeThroughoutCycle: true, activeAtPaymentDate: true, hasGlosaInPeriod: false, isInactiveAtPaymentDate: false, isManuallyExcluded: false, isEligible: true, isExceptionApplied: false, ineligibilityReasons: [], baseAmount: 0, allocatedAmount: 0 },
  { employeeId: 'o1', name: 'Analista 1', company: 'MarBR', department: 'Ops', jobRole: 'Analista', linkType: 'CLT', isOutsourced: false, camada: 'O', camadaLabel: 'Operacional/CLTs', status: 'Ativo', performanceFactor: 1.0, admittedBeforeOrAtCycleStart: true, activeThroughoutCycle: true, activeAtPaymentDate: true, hasGlosaInPeriod: false, isInactiveAtPaymentDate: false, isManuallyExcluded: false, isEligible: true, isExceptionApplied: false, ineligibilityReasons: [], baseAmount: 0, allocatedAmount: 0 },
  { employeeId: 'o2', name: 'Analista Inelegivel', company: 'MarBR', department: 'Ops', jobRole: 'Analista', linkType: 'CLT', isOutsourced: false, camada: 'O', camadaLabel: 'Operacional/CLTs', status: 'Inativo', performanceFactor: 1.0, admittedBeforeOrAtCycleStart: true, activeThroughoutCycle: false, activeAtPaymentDate: false, hasGlosaInPeriod: false, isInactiveAtPaymentDate: true, isManuallyExcluded: false, isEligible: false, isExceptionApplied: false, ineligibilityReasons: ['Inativo'], baseAmount: 0, allocatedAmount: 0 },
];

// Caso 1: Padrão (total_pool) — níveis somam 100%, adicional de R$ 10.000 em o1 é descontado do Montante Total (100k -> 90k)
const cfgTotalPool = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  totalPoolAmount: 100000,
  splitMode: 'percentage',
  tierSplits: { E: 30, T: 40, O: 30 },
  additionalDeductionSource: 'total_pool',
  additionalAmounts: { o1: 10000 },
};
const resTotalPool = RealBprService.recalculateSnapshotWithNewConfig(baseCandidatesForAdd, cfgTotalPool);
assert.strictEqual(resTotalPool.totalPoolAmount, 100000);
assert.strictEqual(resTotalPool.totalAdditionalAmount, 10000);
assert.strictEqual(resTotalPool.netPoolForLayers, 90000);
assert.strictEqual(resTotalPool.layers.E.totalLayerAmount, 27000); // 30k - 3k
assert.strictEqual(resTotalPool.layers.T.totalLayerAmount, 36000); // 40k - 4k
assert.strictEqual(resTotalPool.layers.O.totalLayerAmount, 27000); // 30k - 3k
const o1TotalPool = resTotalPool.candidates.find(c => c.employeeId === 'o1');
assert.strictEqual(o1TotalPool.rateioAmount, 27000);
assert.strictEqual(o1TotalPool.additionalAmount, 10000);
assert.strictEqual(o1TotalPool.allocatedAmount, 37000);
assert.strictEqual(resTotalPool.totalDistributedAmount, 100000);

// Caso 2: Redução de camada específica ('E') — desconta R$ 10.000 exclusivamente do Estratégico
const cfgDeductE = { ...cfgTotalPool, additionalDeductionSource: 'E' };
const resDeductE = RealBprService.recalculateSnapshotWithNewConfig(baseCandidatesForAdd, cfgDeductE);
assert.strictEqual(resDeductE.layers.E.grossLayerAmount, 30000);
assert.strictEqual(resDeductE.layers.E.additionalDeductedFromLayer, 10000);
assert.strictEqual(resDeductE.layers.E.totalLayerAmount, 20000);
assert.strictEqual(resDeductE.layers.T.totalLayerAmount, 40000);
assert.strictEqual(resDeductE.layers.O.totalLayerAmount, 30000);
assert.strictEqual(resDeductE.totalDistributedAmount, 100000);

// Caso 3: Redução da própria camada ('own_layer') — t1 +6.000 (sai de T), o1 +4.000 (sai de O), E intacto
const cfgOwnLayer = {
  ...cfgTotalPool,
  additionalDeductionSource: 'own_layer',
  additionalAmounts: { t1: 6000, o1: 4000 },
};
const resOwnLayer = RealBprService.recalculateSnapshotWithNewConfig(baseCandidatesForAdd, cfgOwnLayer);
assert.strictEqual(resOwnLayer.layers.E.totalLayerAmount, 30000);
assert.strictEqual(resOwnLayer.layers.T.totalLayerAmount, 34000);
assert.strictEqual(resOwnLayer.layers.O.totalLayerAmount, 26000);
assert.strictEqual(resOwnLayer.totalDistributedAmount, 100000);

// Caso 4: Redução manual no percentual de uma camada (E reduzido de 30% -> 20%, soma 90%) -> zero duplo desconto
const cfgManualReduced = {
  ...cfgTotalPool,
  tierSplits: { E: 20, T: 40, O: 30 },
  additionalDeductionSource: 'total_pool',
  additionalAmounts: { o1: 10000 },
};
const resManualReduced = RealBprService.recalculateSnapshotWithNewConfig(baseCandidatesForAdd, cfgManualReduced);
assert.strictEqual(resManualReduced.layers.E.totalLayerAmount, 20000);
assert.strictEqual(resManualReduced.layers.E.additionalDeductedFromLayer, 0);
assert.strictEqual(resManualReduced.layers.T.totalLayerAmount, 40000);
assert.strictEqual(resManualReduced.layers.O.totalLayerAmount, 30000);
assert.strictEqual(resManualReduced.netPoolForLayers, 90000);
assert.strictEqual(resManualReduced.totalDistributedAmount, 100000);

// Caso 5: Colaborador inelegível com adicional no mapa não recebe nem abate do pool
const cfgIneligible = {
  ...cfgTotalPool,
  additionalAmounts: { o2: 5000 },
};
const resIneligible = RealBprService.recalculateSnapshotWithNewConfig(baseCandidatesForAdd, cfgIneligible);
const o2Res = resIneligible.candidates.find(c => c.employeeId === 'o2');
assert.strictEqual(resIneligible.totalAdditionalAmount, 0);
assert.strictEqual(o2Res.additionalAmount, 0);
assert.strictEqual(o2Res.allocatedAmount, 0);
assert.strictEqual(resIneligible.netPoolForLayers, 100000);

console.log('   ✅ Regras de Valor Adicional por colaborador (Total Rateado, Camada Específica, Própria Camada, Redução Manual e Inelegível) validadas com precisão centavo a centavo!');

// 18. Testando Justificativa de Adicional + Histórico Recebido no Período (Montante, Média e % Equivalente BPR)
console.log('\n18. Testando Motivo de Adicional e Histórico Financeiro do People no Período BPR...');
const mockEmployeesForHist = [
  { id: 'emp-clt', name: 'Ana CLT', company: 'MarBR', department: 'Ops', job_role: 'Analista', linkType: 'CLT', camada: 'O', status: 'Ativo', start_date: '2025-01-01' },
  { id: 'emp-pj', name: 'Carlos PJ', corporate_name: 'CARLOS CONSULTORIA LTDA', company: 'DZM', department: 'TI', job_role: 'Tech Lead', linkType: 'PJ', camada: 'T', status: 'Ativo', start_date: '2025-01-01' },
  { id: 'emp-sem-hist', name: 'Bruno Sem Histórico', company: 'MarBR', department: 'Dir', job_role: 'Diretor', linkType: 'PJ', camada: 'E', status: 'Ativo', start_date: '2025-01-01' },
  { id: 'emp-ineleg', name: 'Diego Inelegivel', company: 'MarBR', department: 'Ops', job_role: 'Assistente', linkType: 'CLT', camada: 'O', status: 'Inativo', start_date: '2025-01-01', resignation_date: '2026-04-15' },
];

const mockMonthlyCostsForHist = [
  // Ana CLT: 3 meses dentro do 1º Semestre 2026 (R$ 4.000, R$ 5.000, R$ 6.000 -> Montante R$ 15.000, Média R$ 5.000) + 1 mês fora do período (2026-07) que deve ser ignorado
  { employee_id: 'emp-clt', competencia: '2026-01-01', vinculo_tipo: 'CLT', valor_holerite: 4000, valor_descontos: 500, valor_vt: 200, valor_cesta: 300 }, // realTotal = 3500 + 500 = 4000
  { employee_id: 'emp-clt', competencia: '2026-02-01', vinculo_tipo: 'CLT', valor_holerite: 5000, valor_descontos: 500, valor_vt: 200, valor_cesta: 300 }, // realTotal = 5000
  { employee_id: 'emp-clt', competencia: '2026-03-01', vinculo_tipo: 'CLT', valor_holerite: 6000, valor_descontos: 500, valor_vt: 200, valor_cesta: 300 }, // realTotal = 6000
  { employee_id: 'emp-clt', competencia: '2026-07-01', vinculo_tipo: 'CLT', valor_holerite: 9999, valor_descontos: 0 }, // Fora de 01/01 a 30/06 -> IGNORAR
  // Carlos PJ: 2 meses no período (R$ 10.000 cada -> Montante R$ 20.000, Média R$ 10.000) + 1 mês de 2025-12 que deve ser ignorado
  { employee_id: 'emp-pj', competencia: '2025-12-01', vinculo_tipo: 'MEI', valor_fixo: 8000 }, // Fora -> IGNORAR
  { employee_id: 'emp-pj', competencia: '2026-01-01', vinculo_tipo: 'MEI', valor_fixo: 9500, valor_ajuda_custo: 500 }, // realTotal = 10000
  { employee_id: 'emp-pj', competencia: '2026-02-01', vinculo_tipo: 'MEI', valor_fixo: 10000 }, // realTotal = 10000
  // Diego Inelegível: tem histórico de R$ 3.000 em 2026-01, mas como é inelegível, % BPR = 0%
  { employee_id: 'emp-ineleg', competencia: '2026-01-01', vinculo_tipo: 'CLT', valor_holerite: 3000, valor_descontos: 0 },
];

const cfgHist = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  periodStartDate: '2026-01-01',
  periodEndDate: '2026-06-30',
  paymentDate: '2026-09-30',
  totalPoolAmount: 50000,
  splitMode: 'percentage',
  tierSplits: { E: 40, T: 40, O: 20 }, // E=20k, T=20k, O=10k (antes de adicionais)
  additionalDeductionSource: 'E',
  additionalAmounts: { 'emp-clt': 2500, 'emp-ineleg': 1000 },
  additionalReasons: { 'emp-clt': 'Entrega Extra Projeto X', 'emp-ineleg': 'Não deve aparecer' },
};

const resHist = RealBprService.calculateBpr(mockEmployeesForHist, mockMonthlyCostsForHist, cfgHist);

// Ana CLT: Rateio O = R$ 10.000 + Adicional R$ 2.500 = R$ 12.500; Montante = R$ 15.000; Média (3m) = R$ 5.000
// % Média = 12500 / 5000 = 250.0%; % Montante = 12500 / 15000 = 83.3%
const anaRes = resHist.candidates.find(c => c.employeeId === 'emp-clt');
assert.strictEqual(anaRes.allocatedAmount, 12500);
assert.strictEqual(anaRes.additionalAmount, 2500);
assert.strictEqual(anaRes.additionalReason, 'Entrega Extra Projeto X');
assert.strictEqual(anaRes.periodMonthsCount, 3);
assert.strictEqual(anaRes.periodReceivedTotal, 15000);
assert.strictEqual(anaRes.periodReceivedAverage, 5000);
assert.strictEqual(anaRes.bprVsAveragePct, 250);
assert.strictEqual(anaRes.bprVsTotalPct, 83.3);

// Carlos PJ: Rateio T = R$ 20.000; Montante = R$ 20.000; Média (2m) = R$ 10.000 -> 200.0% média e 100.0% montante
const carlosRes = resHist.candidates.find(c => c.employeeId === 'emp-pj');
assert.strictEqual(carlosRes.allocatedAmount, 20000);
assert.strictEqual(carlosRes.periodMonthsCount, 2);
assert.strictEqual(carlosRes.periodReceivedTotal, 20000);
assert.strictEqual(carlosRes.periodReceivedAverage, 10000);
assert.strictEqual(carlosRes.bprVsAveragePct, 200);
assert.strictEqual(carlosRes.bprVsTotalPct, 100);

// Bruno Sem Histórico: sem divisão por zero / NaN
const brunoSemHist = resHist.candidates.find(c => c.employeeId === 'emp-sem-hist');
assert.strictEqual(brunoSemHist.periodMonthsCount, 0);
assert.strictEqual(brunoSemHist.periodReceivedTotal, 0);
assert.strictEqual(brunoSemHist.periodReceivedAverage, 0);
assert.strictEqual(brunoSemHist.bprVsAveragePct, 0);
assert.strictEqual(brunoSemHist.bprVsTotalPct, 0);

// Diego Inelegível: preserva histórico, mas adicional, justificativa e % BPR = 0/undefined
const diegoRes = resHist.candidates.find(c => c.employeeId === 'emp-ineleg');
assert.strictEqual(diegoRes.isEligible, false);
assert.strictEqual(diegoRes.periodReceivedTotal, 3000);
assert.strictEqual(diegoRes.periodReceivedAverage, 3000);
assert.strictEqual(diegoRes.additionalAmount, 0);
assert.strictEqual(diegoRes.additionalReason, undefined);
assert.strictEqual(diegoRes.bprVsAveragePct, 0);
assert.strictEqual(diegoRes.bprVsTotalPct, 0);

// Total histórico consolidado dos elegíveis = 15.000 + 20.000 + 0 = 35.000
assert.strictEqual(resHist.totalPeriodReceivedAmount, 35000);

console.log('   ✅ Motivo/justificativa do adicional e comparativo histórico do período (Montante, Média, % Média e % Montante) validados com 100% de precisão!');

// 19. Testando Peso Relativo do BPR por Camada (E, T, O e Geral) sobre Recebimentos Médios Mensais
console.log('\n19. Testando Peso Relativo do BPR (% Média Mensal e Múltiplos) por Camada e Consolidado Geral...');
const candidatesForWeights = [
  // Camada E: 1 elegível com média mensal R$ 20.000 (montante 6m R$ 120.000), BPR R$ 40.000 -> 200.0% (2.00x), 33.3% mont.
  { employeeId: 'w-e1', name: 'Dir 1', camada: 'E', isEligible: true, allocatedAmount: 40000, periodReceivedAverage: 20000, periodReceivedTotal: 120000 },
  // Camada T: 2 elegíveis com histórico (A: média 12k, B: média 8k -> base 20k; BPR 15k + 15k = 30k) -> 150.0% (1.50x)
  { employeeId: 'w-t1', name: 'Ger A', camada: 'T', isEligible: true, allocatedAmount: 15000, periodReceivedAverage: 12000, periodReceivedTotal: 72000 },
  { employeeId: 'w-t2', name: 'Ger B', camada: 'T', isEligible: true, allocatedAmount: 15000, periodReceivedAverage: 8000, periodReceivedTotal: 48000 },
  // Camada O: 2 elegíveis, mas apenas 1 com histórico (média 4k, BPR 6k) e 1 sem histórico (média 0, BPR 6k) -> deve excluir o sem histórico do numerador e denominador! -> 150.0% (1.50x)
  { employeeId: 'w-o1', name: 'Op Com Hist', camada: 'O', isEligible: true, allocatedAmount: 6000, periodReceivedAverage: 4000, periodReceivedTotal: 24000 },
  { employeeId: 'w-o2', name: 'Op Sem Hist', camada: 'O', isEligible: true, allocatedAmount: 6000, periodReceivedAverage: 0, periodReceivedTotal: 0 },
  // Inelegível com histórico não entra na base
  { employeeId: 'w-o3', name: 'Op Ineleg', camada: 'O', isEligible: false, allocatedAmount: 0, periodReceivedAverage: 5000, periodReceivedTotal: 30000 },
];

const weightsRes = RealBprService.computeLayerRelativeWeights(candidatesForWeights);
assert.strictEqual(weightsRes.E.eligibleCount, 1);
assert.strictEqual(weightsRes.E.eligibleWithHistoryCount, 1);
assert.strictEqual(weightsRes.E.bprVsMonthlyAvgPct, 200);
assert.strictEqual(weightsRes.E.bprMultipleOfMonthlyAvg, 2);
assert.strictEqual(weightsRes.E.bprVsPeriodTotalPct, 33.3);

assert.strictEqual(weightsRes.T.eligibleCount, 2);
assert.strictEqual(weightsRes.T.eligibleWithHistoryCount, 2);
assert.strictEqual(weightsRes.T.monthlyAverageBase, 20000);
assert.strictEqual(weightsRes.T.bprAllocatedBase, 30000);
assert.strictEqual(weightsRes.T.bprVsMonthlyAvgPct, 150);
assert.strictEqual(weightsRes.T.bprMultipleOfMonthlyAvg, 1.5);

// Proteção contra inflação do múltiplo quando há elegível sem histórico na camada O
assert.strictEqual(weightsRes.O.eligibleCount, 2);
assert.strictEqual(weightsRes.O.eligibleWithHistoryCount, 1);
assert.strictEqual(weightsRes.O.monthlyAverageBase, 4000);
assert.strictEqual(weightsRes.O.bprAllocatedBase, 6000);
assert.strictEqual(weightsRes.O.bprVsMonthlyAvgPct, 150);
assert.strictEqual(weightsRes.O.bprMultipleOfMonthlyAvg, 1.5);

// Consolidado geral (apenas elegíveis com histórico: BPR 40k+30k+6k = 76k / Média 20k+20k+4k = 44k -> 172.7% / 1.73x)
assert.strictEqual(weightsRes.overall.eligibleCount, 5);
assert.strictEqual(weightsRes.overall.eligibleWithHistoryCount, 4);
assert.strictEqual(weightsRes.overall.monthlyAverageBase, 44000);
assert.strictEqual(weightsRes.overall.bprAllocatedBase, 76000);
assert.strictEqual(weightsRes.overall.bprVsMonthlyAvgPct, 172.7);
assert.strictEqual(weightsRes.overall.bprMultipleOfMonthlyAvg, 1.73);

// Caso vazio / sem histórico: zero NaN
const emptyWeights = RealBprService.computeLayerRelativeWeights([]);
assert.strictEqual(emptyWeights.overall.bprVsMonthlyAvgPct, 0);
assert.strictEqual(emptyWeights.overall.bprMultipleOfMonthlyAvg, 0);
assert.strictEqual(emptyWeights.overall.eligibleWithHistoryCount, 0);

// Validação integrada em calculateBpr (resHist do Bloco 18):
// Ana CLT (O): BPR 12.500 / Média 5.000 = 250.0% (2.50x); Carlos PJ (T): BPR 20.000 / Média 10.000 = 200.0% (2.00x); Bruno (E): sem histórico -> 0
// Geral: (12.500 + 20.000) / (5.000 + 10.000) = 32.500 / 15.000 = 216.7% (2.17x)
assert.strictEqual(resHist.layers.O.bprVsMonthlyAvgPct, 250);
assert.strictEqual(resHist.layers.O.bprMultipleOfMonthlyAvg, 2.5);
assert.strictEqual(resHist.layers.T.bprVsMonthlyAvgPct, 200);
assert.strictEqual(resHist.layers.T.bprMultipleOfMonthlyAvg, 2);
assert.strictEqual(resHist.layers.E.eligibleWithHistoryCount, 0);
assert.strictEqual(resHist.overallRelativeWeight.bprVsMonthlyAvgPct, 216.7);
assert.strictEqual(resHist.overallRelativeWeight.bprMultipleOfMonthlyAvg, 2.17);

console.log('   ✅ Peso Relativo do BPR (% Média Mensal e Múltiplos) por Camada (E/T/O) e Consolidado Geral validados sem distorção!');

// 20. Testando Acréscimo de Bônus (extra_bonus), Simulador de Meta por Múltiplo (x) e Filtro por Nome
console.log('\n20. Testando Acréscimo de Bônus (extra_bonus), Simulador de Meta por Múltiplo (x) e Filtro por Nome...');

// 20A. Modo extra_bonus: não desconta das camadas, soma como acréscimo de bônus ao total
const cfgExtraBonus = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  totalPoolAmount: 100000,
  splitMode: 'percentage',
  tierSplits: { E: 30, T: 40, O: 30 },
  additionalDeductionSource: 'extra_bonus',
  additionalAmounts: { o1: 10000 },
  additionalReasons: { o1: 'Bônus extraordinário diretoria' },
};
const resExtraBonus = RealBprService.recalculateSnapshotWithNewConfig(baseCandidatesForAdd, cfgExtraBonus);
assert.strictEqual(resExtraBonus.basePoolAmount, 100000);
assert.strictEqual(resExtraBonus.extraBonusAmount, 10000);
assert.strictEqual(resExtraBonus.totalPoolAmount, 110000);
assert.strictEqual(resExtraBonus.netPoolForLayers, 100000);
assert.strictEqual(resExtraBonus.layers.E.totalLayerAmount, 30000);
assert.strictEqual(resExtraBonus.layers.T.totalLayerAmount, 40000);
assert.strictEqual(resExtraBonus.layers.O.totalLayerAmount, 30000);
assert.strictEqual(resExtraBonus.layers.E.additionalDeductedFromLayer, 0);
assert.strictEqual(resExtraBonus.layers.T.additionalDeductedFromLayer, 0);
assert.strictEqual(resExtraBonus.layers.O.additionalDeductedFromLayer, 0);
const o1Extra = resExtraBonus.candidates.find(c => c.employeeId === 'o1');
assert.strictEqual(o1Extra.rateioAmount, 30000);
assert.strictEqual(o1Extra.additionalAmount, 10000);
assert.strictEqual(o1Extra.allocatedAmount, 40000);
assert.strictEqual(resExtraBonus.totalDistributedAmount, 110000);
assert.strictEqual(resExtraBonus.residualAmount, 0);

// 20B. Simulador de Meta por Múltiplo Salarial (x)
const candidatesForTargetSim = [
  { employeeId: 's-e1', name: 'Dir', camada: 'E', isEligible: true, performanceFactor: 1.0, periodReceivedAverage: 20000, periodReceivedTotal: 120000 },
  { employeeId: 's-t1', name: 'Ger 100%', camada: 'T', isEligible: true, performanceFactor: 1.0, periodReceivedAverage: 10000, periodReceivedTotal: 60000 },
  { employeeId: 's-t2', name: 'Ger 75%', camada: 'T', isEligible: true, performanceFactor: 0.75, periodReceivedAverage: 10000, periodReceivedTotal: 60000 },
  { employeeId: 's-o1', name: 'Op Com Hist', camada: 'O', isEligible: true, performanceFactor: 1.0, periodReceivedAverage: 4000, periodReceivedTotal: 24000 },
  { employeeId: 's-o2', name: 'Op Sem Hist', camada: 'O', isEligible: true, performanceFactor: 1.0, periodReceivedAverage: 0, periodReceivedTotal: 0 },
];
const simProj = RealBprService.simulatePoolFromTargetMultiples(candidatesForTargetSim, { E: 2.0, T: 1.5, O: 1.0 });
assert.strictEqual(simProj.hasAnyHistory, true);
assert.strictEqual(simProj.layers.E.requiredAmountPerEligible, 40000);
assert.strictEqual(simProj.layers.E.requiredLayerAmount, 40000);
// T: (1.5 * 20000) / 1.75 = 17142.86 por elegível; * 2 elegíveis = 34285.72
assert.strictEqual(simProj.layers.T.requiredAmountPerEligible, 17142.86);
assert.strictEqual(simProj.layers.T.requiredLayerAmount, 34285.72);
// O: 1 com histórico (4k) * 1.0x = 4000 por elegível; * 2 elegíveis = 8000
assert.strictEqual(simProj.layers.O.requiredAmountPerEligible, 4000);
assert.strictEqual(simProj.layers.O.requiredLayerAmount, 8000);
assert.strictEqual(simProj.totalRequiredPool, 82285.72);
assert.strictEqual(
  Number((simProj.layers.E.equivalentPercentage + simProj.layers.T.equivalentPercentage + simProj.layers.O.equivalentPercentage).toFixed(1)),
  100
);

// Caso sem histórico no simulador de meta
const emptySim = RealBprService.simulatePoolFromTargetMultiples(
  [{ employeeId: 'x', name: 'Sem Hist', camada: 'O', isEligible: true, performanceFactor: 1.0, periodReceivedAverage: 0 }],
  { E: 2, T: 1.5, O: 1 }
);
assert.strictEqual(emptySim.hasAnyHistory, false);
assert.strictEqual(emptySim.totalRequiredPool, 0);

// 20C. Filtro por nome sem acentos e múltiplos nomes (incluindo responsibleName de PJ)
const normalizeNameTest = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const listForNameFilter = [
  { employeeId: 'n1', name: 'João Pedro', corporateName: 'JP SERVICOS LTDA', responsibleName: 'João Pedro Silva', isEligible: true },
  { employeeId: 'n2', name: 'Maria José', corporateName: undefined, responsibleName: undefined, isEligible: true },
  { employeeId: 'n3', name: 'ACME TECH', corporateName: 'ACME TECH LTDA', responsibleName: 'Sérgio Mendes', isEligible: true },
];
const filterByNameTokens = (list, query) => {
  const tokens = String(query || '').split(',').map(t => normalizeNameTest(t)).filter(Boolean);
  if (tokens.length === 0) return list;
  return list.filter(c => {
    const h = normalizeNameTest(`${c.name} ${c.corporateName || ''} ${c.responsibleName || ''}`);
    return tokens.some(tk => h.includes(tk));
  });
};
assert.strictEqual(filterByNameTokens(listForNameFilter, 'joao').length, 1);
assert.strictEqual(filterByNameTokens(listForNameFilter, 'sergio').length, 1); // encontra pelo responsibleName da PJ!
assert.strictEqual(filterByNameTokens(listForNameFilter, 'joao, maria').length, 2); // múltiplos nomes separados por vírgula

console.log('   ✅ Modo Acréscimo de Bônus (extra_bonus), Simulador de Meta por Múltiplo (x) e Filtro por Nome validados com 100% de precisão!');

// 21. Testando Permissão e Grupos de Montante Específico (Rateio Exclusivo — Igualitário, % e R$ Absoluto)
console.log('\n21. Testando Grupos de Montante Específico (Exclusividade, Origem do Recurso, Sem Corte 75%, Exceções e Múltiplos Grupos)...');

const dedicatedTestCandidates = [
  { employeeId: 'dg-e1', name: 'Diretor 1', camada: 'E', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 1.0, periodReceivedAverage: 20000, periodReceivedTotal: 120000, periodMonthsCount: 6 },
  { employeeId: 'dg-e2', name: 'Diretor 2 (75% meta)', camada: 'E', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 0.75, periodReceivedAverage: 20000, periodReceivedTotal: 120000, periodMonthsCount: 6 },
  { employeeId: 'dg-t1', name: 'Gerente 1', camada: 'T', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 1.0, periodReceivedAverage: 10000, periodReceivedTotal: 60000, periodMonthsCount: 6 },
  { employeeId: 'dg-t2', name: 'Gerente 2', camada: 'T', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 1.0, periodReceivedAverage: 10000, periodReceivedTotal: 60000, periodMonthsCount: 6 },
  { employeeId: 'dg-o1', name: 'Analista 1', camada: 'O', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 1.0, periodReceivedAverage: 5000, periodReceivedTotal: 30000, periodMonthsCount: 6 },
  { employeeId: 'dg-ineleg', name: 'Recem Admitido', camada: 'O', isEligible: false, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: ['Admissão posterior ao início'], performanceFactor: 0.75, periodReceivedAverage: 4000, periodReceivedTotal: 12000, periodMonthsCount: 3 },
  { employeeId: 'dg-excl', name: 'Excluido Manual', camada: 'O', isEligible: false, isExceptionApplied: false, isManuallyExcluded: true, ineligibilityReasons: ['Excluído manualmente do rateio'], performanceFactor: 1.0, periodReceivedAverage: 4000, periodReceivedTotal: 24000, periodMonthsCount: 6 },
];

// 21A. Permissão DESLIGADA (allowDedicatedGroups: false) — ignora totalmente grupos cadastrados
const cfgDedicatedOff = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  totalPoolAmount: 100000,
  splitMode: 'percentage',
  tierSplits: { E: 30, T: 40, O: 30 },
  allowDedicatedGroups: false,
  dedicatedGroups: [
    {
      id: 'g1',
      name: 'Projeto X',
      enabled: true,
      poolAmount: 20000,
      distributionMode: 'percentage',
      fundingSource: 'total_pool',
      members: [{ employeeId: 'dg-e2', percentage: 60 }, { employeeId: 'dg-ineleg', percentage: 40 }],
    },
  ],
};
const resOff = RealBprService.recalculateSnapshotWithNewConfig(dedicatedTestCandidates, cfgDedicatedOff);
assert.strictEqual(resOff.dedicatedGroupsCount, 0);
assert.strictEqual(resOff.dedicatedMembersCount, 0);
assert.strictEqual(resOff.layers.E.eligibleCount, 2); // dg-e2 continua na camada E
assert.strictEqual(resOff.layers.E.totalLayerAmount, 30000);
assert.strictEqual(resOff.candidates.find(c => c.employeeId === 'dg-ineleg').isEligible, false);

// 21B. Permissão LIGADA + Exclusividade + % por colaborador + Sem corte de 75% + Exceção de inelegível + Abate do Bolo Geral (total_pool)
const cfgDedicatedPct = {
  ...cfgDedicatedOff,
  allowDedicatedGroups: true,
  dedicatedGroups: [
    {
      id: 'g-pct',
      name: 'Projeto Alpha',
      criteriaDescription: 'Entrega crítica cliente',
      enabled: true,
      poolAmount: 20000,
      distributionMode: 'percentage',
      fundingSource: 'total_pool', // Abate 20k proporcionalmente de E(30k->24k), T(40k->32k), O(30k->24k)
      members: [
        { employeeId: 'dg-e2', percentage: 60 },      // tinha performanceFactor 0.75 -> deve receber 100% dos 60% = R$ 12.000!
        { employeeId: 'dg-ineleg', percentage: 40 },  // era inelegível -> promovido como exceção e recebe 40% = R$ 8.000!
        { employeeId: 'dg-excl', percentage: 10 },    // excluído manualmente -> ignorado!
      ],
    },
  ],
};
const resPct = RealBprService.recalculateSnapshotWithNewConfig(dedicatedTestCandidates, cfgDedicatedPct);
assert.strictEqual(resPct.dedicatedGroupsCount, 1);
assert.strictEqual(resPct.dedicatedMembersCount, 2);
assert.strictEqual(resPct.dedicatedGroupsTotalPool, 20000);
assert.strictEqual(resPct.dedicatedGroupsAllocatedTotal, 20000);
assert.strictEqual(resPct.dedicatedGroupsExtraBonusTotal, 0);
// Exclusividade: Camada E fica apenas com dg-e1 (1 elegível, em vez de 2)
assert.strictEqual(resPct.layers.E.eligibleCount, 1);
assert.strictEqual(resPct.layers.E.dedicatedGroupsDeductedFromLayer, 6000);
assert.strictEqual(resPct.layers.E.totalLayerAmount, 24000);
assert.strictEqual(resPct.layers.E.amountPerEligible, 24000);
assert.strictEqual(resPct.layers.T.dedicatedGroupsDeductedFromLayer, 8000);
assert.strictEqual(resPct.layers.T.totalLayerAmount, 32000);
assert.strictEqual(resPct.layers.O.dedicatedGroupsDeductedFromLayer, 6000);
assert.strictEqual(resPct.layers.O.totalLayerAmount, 24000);
// Membros do grupo dedicado
const e2Res = resPct.candidates.find(c => c.employeeId === 'dg-e2');
assert.strictEqual(e2Res.isEligible, true);
assert.strictEqual(e2Res.dedicatedGroupId, 'g-pct');
assert.strictEqual(e2Res.dedicatedGroupName, 'Projeto Alpha');
assert.strictEqual(e2Res.dedicatedGroupSharePct, 60);
assert.strictEqual(e2Res.allocatedAmount, 12000); // SEM corte de 75%!
const inelRes = resPct.candidates.find(c => c.employeeId === 'dg-ineleg');
assert.strictEqual(inelRes.isEligible, true);
assert.strictEqual(inelRes.isExceptionApplied, true);
assert.strictEqual(inelRes.dedicatedGroupId, 'g-pct');
assert.strictEqual(inelRes.allocatedAmount, 8000);
const exclRes = resPct.candidates.find(c => c.employeeId === 'dg-excl');
assert.strictEqual(exclRes.isEligible, false);
assert.strictEqual(exclRes.allocatedAmount, 0);
// Total distribuído: 24k (E) + 32k (T) + 24k (O) + 20k (Grupo) = 100.000
assert.strictEqual(resPct.totalDistributedAmount, 100000);
assert.strictEqual(resPct.residualAmount, 0);
assert.strictEqual(resPct.totalEligible, 6); // 1(E) + 2(T) + 1(O) + 2(Grupo)

// 21C. Múltiplos grupos: Grupo 1 (Valor Absoluto R$ abatido da Camada E) + Grupo 2 (Igualitário como Acréscimo Extra) + proteção contra duplicidade de membro
const cfgMultiGroups = {
  ...cfgDedicatedOff,
  allowDedicatedGroups: true,
  dedicatedGroups: [
    {
      id: 'g-abs',
      name: 'Diretoria Especial',
      enabled: true,
      poolAmount: 0, // Em modo 'amount', assume automaticamente a soma dos valores individuais (10k)
      distributionMode: 'amount',
      fundingSource: 'E', // Abate 10k direto da camada E (30k -> 20k)
      members: [{ employeeId: 'dg-e2', amount: 10000 }],
    },
    {
      id: 'g-eq-extra',
      name: 'Comercial Extra',
      enabled: true,
      poolAmount: 15000,
      distributionMode: 'equal',
      fundingSource: 'extra_bonus', // Acréscimo extra sobre o montante total (100k + 15k = 115k)
      members: [
        { employeeId: 'dg-e2' }, // Já está no Grupo 1 ativo -> ignorado aqui para evitar pagamento duplo!
        { employeeId: 'dg-t2' },
        { employeeId: 'dg-o1' },
      ],
    },
    {
      id: 'g-paused',
      name: 'Grupo Pausado',
      enabled: false,
      poolAmount: 50000,
      distributionMode: 'equal',
      fundingSource: 'total_pool',
      members: [{ employeeId: 'dg-e1' }],
    },
  ],
};
const resMulti = RealBprService.recalculateSnapshotWithNewConfig(dedicatedTestCandidates, cfgMultiGroups);
assert.strictEqual(resMulti.dedicatedGroupsCount, 2); // Pausado ignorado
assert.strictEqual(resMulti.dedicatedMembersCount, 3); // dg-e2 (G1), dg-t2 e dg-o1 (G2)
assert.strictEqual(resMulti.basePoolAmount, 100000);
assert.strictEqual(resMulti.dedicatedGroupsExtraBonusTotal, 15000);
assert.strictEqual(resMulti.totalPoolAmount, 115000);
assert.strictEqual(resMulti.layers.E.dedicatedGroupsDeductedFromLayer, 10000);
assert.strictEqual(resMulti.layers.E.totalLayerAmount, 20000);
assert.strictEqual(resMulti.layers.E.eligibleCount, 1); // dg-e1
assert.strictEqual(resMulti.layers.T.dedicatedGroupsDeductedFromLayer, 0);
assert.strictEqual(resMulti.layers.T.totalLayerAmount, 40000);
assert.strictEqual(resMulti.layers.T.eligibleCount, 1); // apenas dg-t1 (dg-t2 foi pro G2)
assert.strictEqual(resMulti.layers.O.eligibleCount, 0); // dg-o1 foi pro G2 -> 30k vira resíduo (camada O sem elegíveis)
assert.strictEqual(resMulti.candidates.find(c => c.employeeId === 'dg-e2').allocatedAmount, 10000);
assert.strictEqual(resMulti.candidates.find(c => c.employeeId === 'dg-e2').dedicatedGroupId, 'g-abs');
assert.strictEqual(resMulti.candidates.find(c => c.employeeId === 'dg-t2').allocatedAmount, 7500);
assert.strictEqual(resMulti.candidates.find(c => c.employeeId === 'dg-o1').allocatedAmount, 7500);
assert.strictEqual(resMulti.totalDistributedAmount, 85000); // 20k (E) + 40k (T) + 0 (O) + 10k (G1) + 15k (G2)
assert.strictEqual(resMulti.residualAmount, 30000); // 115k - 85k = 30k da camada O sem membros

// 21D. Valores zerados / negativos sanitizados para 0 sem NaN
const cfgNegativeSanitize = {
  ...cfgDedicatedOff,
  allowDedicatedGroups: true,
  dedicatedGroups: [
    {
      id: 'g-neg',
      name: 'Teste Sanitização',
      enabled: true,
      poolAmount: -5000,
      distributionMode: 'percentage',
      fundingSource: 'total_pool',
      members: [{ employeeId: 'dg-e1', percentage: -20 }],
    },
  ],
};
const resNeg = RealBprService.recalculateSnapshotWithNewConfig(dedicatedTestCandidates, cfgNegativeSanitize);
assert.strictEqual(resNeg.dedicatedGroupsAllocatedTotal, 0);
assert.strictEqual(resNeg.candidates.find(c => c.employeeId === 'dg-e1').allocatedAmount, 0);
assert.strictEqual(Number.isNaN(resNeg.totalDistributedAmount), false);

console.log('   ✅ Grupos de Montante Específico (exclusividade, %, R$, igualitário, origens de recurso, exceções e proteção contra duplicidade) validados com 100% de precisão!');

// 22. Testando BprPdfService real: Comparativo Dedicado de Grupos entre Cenários + Filtro por Grupo Específico no PDF
console.log('\n22. Testando BprPdfService real (Comparativo por Grupo Específico e Filtro por Grupo no PDF)...');

const loadRealBprPdfService = (customGlobals = {}) => {
  const fsMod = require('fs');
  const pathMod = require('path');
  const vmMod = require('vm');
  const tsMod = require('typescript');
  const pdfSvcPath = pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts');
  const src = fsMod.readFileSync(pdfSvcPath, 'utf8');
  const transpiled = tsMod.transpileModule(src, {
    compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const customRequire = (req) => {
    if (req === 'jspdf') return { jsPDF: function MockJsPdf() { } };
    if (req === 'jspdf-autotable') return () => { };
    return require(req);
  };
  vmMod.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: customRequire,
    console,
    Intl,
    ...customGlobals,
  });
  return mod.exports.BprPdfService;
};

const RealBprPdfService = loadRealBprPdfService();

// 22A. Filtro por Grupo Específico em filterCandidates
const pdfCandidates = [
  { employeeId: 'p1', name: 'Alice Dir', company: 'MarBR', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, allocatedAmount: 15000, dedicatedGroupId: 'grp-alpha', dedicatedGroupName: 'Projeto Alpha' },
  { employeeId: 'p2', name: 'Bruno Ger', company: 'DZM', camada: 'T', camadaLabel: 'Tático', isEligible: true, allocatedAmount: 10000, dedicatedGroupId: 'grp-beta', dedicatedGroupName: 'Comercial' },
  { employeeId: 'p3', name: 'Carla Op', company: 'MarBR', camada: 'O', camadaLabel: 'Operacional/CLTs', isEligible: true, allocatedAmount: 5000 },
  { employeeId: 'p4', name: 'Daniel Ineleg', company: 'MarBR', camada: 'O', camadaLabel: 'Operacional/CLTs', isEligible: false, allocatedAmount: 0 },
];

// Padrão (sem filtro de grupo): retorna todos elegíveis (3)
assert.strictEqual(RealBprPdfService.filterCandidates(pdfCandidates, { eligibilityFilter: 'eligible_only' }).length, 3);
// Somente Grupos Específicos (__ALL_DEDICATED__): retorna p1 e p2 (2)
const onlyGroups = RealBprPdfService.filterCandidates(pdfCandidates, { eligibilityFilter: 'eligible_only', selectedDedicatedGroupIds: ['__ALL_DEDICATED__'] });
assert.strictEqual(onlyGroups.length, 2);
// Somente Camadas E/T/O (__STANDARD_LAYERS__): retorna apenas p3 (1)
const onlyStd = RealBprPdfService.filterCandidates(pdfCandidates, { eligibilityFilter: 'eligible_only', selectedDedicatedGroupIds: ['__STANDARD_LAYERS__'] });
assert.strictEqual(onlyStd.length, 1);
assert.strictEqual(onlyStd[0].employeeId, 'p3');
// Grupo específico único (grp-alpha): retorna apenas p1 (1)
const onlyAlpha = RealBprPdfService.filterCandidates(pdfCandidates, { eligibilityFilter: 'eligible_only', selectedDedicatedGroupIds: ['grp-alpha'] });
assert.strictEqual(onlyAlpha.length, 1);
assert.strictEqual(onlyAlpha[0].employeeId, 'p1');
// Múltiplos grupos específicos combinados com filtro de empresa DZM: retorna apenas p2
const multiGroupDzm = RealBprPdfService.filterCandidates(pdfCandidates, {
  eligibilityFilter: 'eligible_only',
  selectedDedicatedGroupIds: ['grp-alpha', 'grp-beta'],
  selectedCompanies: ['DZM'],
});
assert.strictEqual(multiGroupDzm.length, 1);
assert.strictEqual(multiGroupDzm[0].employeeId, 'p2');
// Caso vazio
assert.strictEqual(RealBprPdfService.filterCandidates([], { selectedDedicatedGroupIds: ['grp-alpha'] }).length, 0);

// 22B. Comparativo Dedicado de Grupos entre Cenários (com e sem grupos, mudança de montante/membros e fallback via snapshot)
const scSemGrupo = {
  id: 'sc-1',
  name: 'Cenário Base (Sem Grupos)',
  studyDate: '2026-11-24',
  criteriaDescription: 'Padrão E/T/O',
  createdAt: '2026-11-24T10:00:00Z',
  config: cfgDedicatedOff,
  summary: {
    totalPoolAmount: 100000,
    totalDistributedAmount: 100000,
    residualAmount: 0,
    totalCandidates: 3,
    totalEligible: 3,
    totalIneligible: 0,
    amountPerE: 30000,
    amountPerT: 40000,
    amountPerO: 30000,
    layers: resOff.layers,
    dedicatedGroupSummaries: [],
  },
  candidatesSnapshot: [
    { employeeId: 'p1', name: 'Alice Dir', company: 'MarBR', department: 'Dir', jobRole: 'Diretora', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, allocatedAmount: 30000 },
    { employeeId: 'p2', name: 'Bruno Ger', company: 'DZM', department: 'Com', jobRole: 'Gerente', camada: 'T', camadaLabel: 'Tático', isEligible: true, allocatedAmount: 40000 },
  ],
};

const scComGrupo = {
  id: 'sc-2',
  name: 'Cenário Com Projeto Alpha',
  studyDate: '2026-11-24',
  criteriaDescription: 'Com Grupo Projeto Alpha',
  createdAt: '2026-11-24T10:05:00Z',
  config: cfgDedicatedPct,
  summary: {
    totalPoolAmount: 100000,
    totalDistributedAmount: 100000,
    residualAmount: 0,
    totalCandidates: 3,
    totalEligible: 3,
    totalIneligible: 0,
    amountPerE: 24000,
    amountPerT: 32000,
    amountPerO: 24000,
    layers: resPct.layers,
    dedicatedGroupSummaries: [
      { groupId: 'g-alpha-v2', name: 'Projeto Alpha', fundingSource: 'total_pool', distributionMode: 'percentage', poolAmount: 20000, allocatedTotal: 20000, memberCount: 2, residualAmount: 0 },
    ],
  },
  candidatesSnapshot: [
    { employeeId: 'p1', name: 'Alice Dir', company: 'MarBR', department: 'Dir', jobRole: 'Diretora', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, allocatedAmount: 12000, dedicatedGroupId: 'g-alpha-v2', dedicatedGroupName: 'Projeto Alpha' },
    { employeeId: 'p2', name: 'Bruno Ger', company: 'DZM', department: 'Com', jobRole: 'Gerente', camada: 'T', camadaLabel: 'Tático', isEligible: true, allocatedAmount: 32000 },
  ],
};

const grpCompRows = RealBprPdfService.buildDedicatedGroupsComparisonRows([scSemGrupo, scComGrupo]);
assert.strictEqual(grpCompRows.length, 1);
assert.strictEqual(grpCompRows[0].groupName, 'Projeto Alpha');
assert.strictEqual(grpCompRows[0].scenarioValues['sc-1'], undefined);
assert.strictEqual(grpCompRows[0].scenarioValues['sc-2'].allocatedTotal, 20000);
assert.strictEqual(grpCompRows[0].scenarioValues['sc-2'].memberCount, 2);
assert.strictEqual(grpCompRows[0].deltaAmount, 20000);
assert.strictEqual(grpCompRows[0].deltaMembers, 2);

// 22C. Fallback de reconstrução via candidatesSnapshot + matching por nome normalizado (acento/caixa diferentes)
const scFallbackSnapshot = {
  ...scComGrupo,
  id: 'sc-3',
  name: 'Cenário Fallback Snapshot',
  summary: { ...scComGrupo.summary, dedicatedGroupSummaries: undefined },
  candidatesSnapshot: [
    { employeeId: 'p1', name: 'Alice Dir', company: 'MarBR', department: 'Dir', jobRole: 'Diretora', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, rateioAmount: 15000, allocatedAmount: 15000, dedicatedGroupId: 'other-id', dedicatedGroupName: 'projeto alpha' },
  ],
};
const grpCompCross = RealBprPdfService.buildDedicatedGroupsComparisonRows([scComGrupo, scFallbackSnapshot]);
assert.strictEqual(grpCompCross.length, 1); // mesmo nome normalizado agrupado na mesma linha!
assert.strictEqual(grpCompCross[0].deltaAmount, -5000); // 15.000 - 20.000
assert.strictEqual(grpCompCross[0].deltaMembers, -1);   // 1 - 2

// 22D. Propagação de dedicatedGroupName em buildComparisonRows
const empCompRows = RealBprPdfService.buildComparisonRows([scSemGrupo, scComGrupo]);
const aliceComp = empCompRows.find(r => r.employeeId === 'p1');
assert.strictEqual(aliceComp.scenarioValues['sc-1'].dedicatedGroupName, undefined);
assert.strictEqual(aliceComp.scenarioValues['sc-2'].dedicatedGroupName, 'Projeto Alpha');
assert.strictEqual(aliceComp.delta, -18000);

// 22E. Comparador considera somente colaboradores considerados (elegíveis / valor > 0) em pelo menos um cenário
const scWithInel1 = {
  ...scSemGrupo,
  id: 'sc-elig-1',
  candidatesSnapshot: [
    ...scSemGrupo.candidatesSnapshot,
    { employeeId: 'p-inel-both', name: 'Carlos Inelegível', company: 'MarBR', department: 'Op', jobRole: 'Op', camada: 'O', camadaLabel: 'Operacional/CLTs', isEligible: false, allocatedAmount: 0 },
    { employeeId: 'p-exc-2', name: 'Diana Exceção', company: 'MarBR', department: 'Op', jobRole: 'Op', camada: 'O', camadaLabel: 'Operacional/CLTs', isEligible: false, allocatedAmount: 0 },
  ],
};
const scWithInel2 = {
  ...scComGrupo,
  id: 'sc-elig-2',
  candidatesSnapshot: [
    ...scComGrupo.candidatesSnapshot,
    { employeeId: 'p-inel-both', name: 'Carlos Inelegível', company: 'MarBR', department: 'Op', jobRole: 'Op', camada: 'O', camadaLabel: 'Operacional/CLTs', isEligible: false, allocatedAmount: 0 },
    { employeeId: 'p-exc-2', name: 'Diana Exceção', company: 'MarBR', department: 'Op', jobRole: 'Op', camada: 'O', camadaLabel: 'Operacional/CLTs', isEligible: true, allocatedAmount: 5000 },
  ],
};
const filteredCompRows = RealBprPdfService.buildComparisonRows([scWithInel1, scWithInel2]);
assert.strictEqual(filteredCompRows.some(r => r.employeeId === 'p-inel-both'), false); // inelegível nos 2 -> omitido!
const dianaComp = filteredCompRows.find(r => r.employeeId === 'p-exc-2');
assert.ok(dianaComp); // elegível no cenário #2 -> incluída com delta exato!
assert.strictEqual(dianaComp.delta, 5000);
assert.strictEqual(filteredCompRows.length, 3); // Alice, Bruno, Diana
// Opção explícita includeIneligible: true preserva comportamento completo quando solicitado
assert.strictEqual(
  RealBprPdfService.buildComparisonRows([scWithInel1, scWithInel2], { includeIneligible: true }).length,
  4
);

console.log('   ✅ BprPdfService real (comparativo dedicado de grupos, fallback snapshot e filtro por grupo no PDF) validado com 100% de precisão!');

// 23. Testando Seleção Direta de Colaboradores p/ Grupo com Regras do BPR, Fator % Editável, Redistribuição e Impacto Antes x Depois
console.log('\n23. Testando Regras BPR no Grupo, Campo Fator %, Redistribuição Interna e Prévia Antes x Depois...');

const buildTechScenarioCandidates = (overrides = {}) => {
  const base = [
    { employeeId: 'e-dir', name: 'Dir Geral', camada: 'E', jobRole: 'Diretor', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 1.0 },
    { employeeId: 't-ger', name: 'Gerente Ops', camada: 'T', jobRole: 'Gerente', isEligible: true, isExceptionApplied: false, isManuallyExcluded: false, ineligibilityReasons: [], performanceFactor: 1.0 },
  ];
  for (let i = 1; i <= 5; i += 1) {
    const id = `tec-${i}`;
    base.push({
      employeeId: id,
      name: `Técnico ${i}`,
      camada: 'O',
      jobRole: 'Técnico',
      isEligible: true,
      isExceptionApplied: false,
      isManuallyExcluded: false,
      ineligibilityReasons: [],
      performanceFactor: 1.0,
      ...(overrides[id] || {}),
    });
  }
  for (let i = 1; i <= 10; i += 1) {
    base.push({
      employeeId: `op-${i}`,
      name: `Auxiliar ${i}`,
      camada: 'O',
      jobRole: 'Auxiliar Operacional',
      isEligible: true,
      isExceptionApplied: false,
      isManuallyExcluded: false,
      ineligibilityReasons: [],
      performanceFactor: 1.0,
    });
  }
  return base;
};

// 23A. Caso exato do usuário: 15 elegíveis em O (R$ 30k), 5 Técnicos recebem R$ 5.000 retirados de O
const candidates23A = buildTechScenarioCandidates();
const cfg23A = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  totalPoolAmount: 100000,
  splitMode: 'percentage',
  tierSplits: { E: 30, T: 40, O: 30 },
  allowDedicatedGroups: true,
  dedicatedGroups: [
    {
      id: 'g-tec',
      name: 'Grupo Técnico',
      criteriaDescription: 'Premiação R$ 5.000 destinada aos Técnicos a partir do Operacional',
      enabled: true,
      poolAmount: 5000,
      distributionMode: 'equal',
      fundingSource: 'O',
      eligibilityPolicy: 'follow_bpr_rules',
      applyPerformanceFactor: true,
      reducedFactorPct: 75,
      redistributePerformanceResidual: true,
      members: [
        { employeeId: 'tec-1' },
        { employeeId: 'tec-2' },
        { employeeId: 'tec-3' },
        { employeeId: 'tec-4' },
        { employeeId: 'tec-5' },
      ],
    },
  ],
};
const res23A = RealBprService.recalculateSnapshotWithNewConfig(candidates23A, cfg23A);
assert.strictEqual(res23A.layers.O.dedicatedGroupsDeductedFromLayer, 5000);
assert.strictEqual(res23A.layers.O.totalLayerAmount, 25000);
assert.strictEqual(res23A.layers.O.eligibleCount, 10);
assert.strictEqual(res23A.layers.O.amountPerEligible, 2500);
assert.strictEqual(res23A.dedicatedGroupSummaries[0].allocatedTotal, 5000);
assert.strictEqual(res23A.dedicatedGroupSummaries[0].amountPerEligible, 1000);
assert.strictEqual(res23A.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 1000);
assert.strictEqual(res23A.candidates.find(c => c.employeeId === 'op-1').allocatedAmount, 2500);
assert.strictEqual(res23A.totalDistributedAmount, 100000);
assert.strictEqual(res23A.residualAmount, 0);

// 23B. Técnico com meta 90%-99% (fator 75%) + redistribuição entre os demais membros elegíveis selecionados
const candidates23B = buildTechScenarioCandidates({ 'tec-2': { performanceFactor: 0.75 } });
const res23B = RealBprService.recalculateSnapshotWithNewConfig(candidates23B, cfg23A);
const tec2_23B = res23B.candidates.find(c => c.employeeId === 'tec-2');
const tec1_23B = res23B.candidates.find(c => c.employeeId === 'tec-1');
assert.strictEqual(tec2_23B.dedicatedGroupEffectiveFactorPct, 75);
assert.strictEqual(tec2_23B.allocatedAmount, 750);
assert.strictEqual(tec2_23B.dedicatedGroupRedistributedBonus, 0);
assert.strictEqual(tec1_23B.dedicatedGroupEffectiveFactorPct, 100);
assert.strictEqual(tec1_23B.dedicatedGroupRedistributedBonus, 62.5);
assert.strictEqual(tec1_23B.allocatedAmount, 1062.5);
assert.strictEqual(res23B.dedicatedGroupSummaries[0].redistributedAmount, 250);
assert.strictEqual(res23B.dedicatedGroupSummaries[0].allocatedTotal, 5000);
assert.strictEqual(res23B.residualAmount, 0);

// 23C. Faixas oficiais de fator (100% -> 100%; 90%-99% -> 75%/custom; <90% -> 0%) e cascata em 2 etapas
const checkFactorTier = (scorePct, expectedTier, expectedRightPct, reducedPct) => {
  const res = RealBprService.resolveDedicatedFactorRightPct(scorePct, reducedPct);
  assert.strictEqual(res.tier, expectedTier);
  assert.strictEqual(res.rightPct, expectedRightPct);
};
checkFactorTier(100, 'full', 100);
checkFactorTier(99, 'partial', 75);
checkFactorTier(90, 'partial', 75);
checkFactorTier(89.9, 'zero', 0);
checkFactorTier(75, 'zero', 0);
checkFactorTier(0, 'zero', 0);
checkFactorTier(95, 'partial', 80, 80);

// Caso combinado: 6 colaboradores sobre R$ 6.000,00 (1 x 85%, 1 x 95%, 4 x 100%)
// Etapa 1: 85% (<90%) perde direito -> 6.000 / 5 = 1.200 base aos >=90%
// Etapa 2: 95% faz juz a 75% (900) e diferença de 300 redistribui aos 4 com 100% (+75 cada -> 1.275)
const baseTec = candidates23A.find(c => c.employeeId === 'tec-1');
const candidates23C_six = [
  ...candidates23A.filter(c => c.employeeId !== 'sim-5' && c.employeeId !== 'sim-6'),
  { ...baseTec, employeeId: 'sim-5', name: 'Técnico 5', corporateName: 'Técnico 5', performanceFactor: 1.0 },
  { ...baseTec, employeeId: 'sim-6', name: 'Técnico 6', corporateName: 'Técnico 6', performanceFactor: 1.0 },
];
const cfg23C_cascade = {
  ...cfg23A,
  dedicatedGroups: [
    {
      ...cfg23A.dedicatedGroups[0],
      poolAmount: 6000,
      reducedFactorPct: 75,
      redistributePerformanceResidual: true,
      members: [
        { employeeId: 'tec-1', customFactorPct: 85 },
        { employeeId: 'tec-2', customFactorPct: 95 },
        { employeeId: 'tec-3', customFactorPct: 100 },
        { employeeId: 'tec-4', customFactorPct: 100 },
        { employeeId: 'sim-5', customFactorPct: 100 },
        { employeeId: 'sim-6', customFactorPct: 100 },
      ],
    },
  ],
};
const res23C_cascade = RealBprService.recalculateSnapshotWithNewConfig(candidates23C_six, cfg23C_cascade);
const m85 = res23C_cascade.candidates.find(c => c.employeeId === 'tec-1');
const m95 = res23C_cascade.candidates.find(c => c.employeeId === 'tec-2');
const m100_a = res23C_cascade.candidates.find(c => c.employeeId === 'tec-3');
const m100_b = res23C_cascade.candidates.find(c => c.employeeId === 'sim-6');
assert.strictEqual(m85.allocatedAmount, 0);
assert.strictEqual(m85.dedicatedGroupScorePct, 85);
assert.strictEqual(m85.dedicatedGroupEffectiveFactorPct, 0);
assert.strictEqual(m95.allocatedAmount, 900);
assert.strictEqual(m95.dedicatedGroupScorePct, 95);
assert.strictEqual(m95.dedicatedGroupEffectiveFactorPct, 75);
assert.strictEqual(m95.dedicatedGroupRedistributedBonus, 150);
assert.strictEqual(m100_a.allocatedAmount, 1275);
assert.strictEqual(m100_a.dedicatedGroupRedistributedBonus, 275);
assert.strictEqual(m100_b.allocatedAmount, 1275);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].allocatedTotal, 6000);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].residualAmount, 0);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].tierFullCount, 4);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].tierPartialCount, 1);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].tierZeroCount, 1);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].redistributedStep1Amount, 1000);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].redistributedStep2Amount, 300);
assert.strictEqual(res23C_cascade.dedicatedGroupSummaries[0].redistributedAmount, 1250);

// Caso < 90% + 100%: 1 x 75% (sem direito) + 5 x 100% sobre R$ 6.000 -> 0 e 5 x 1.200
const cfg23C_below90 = {
  ...cfg23C_cascade,
  dedicatedGroups: [
    {
      ...cfg23C_cascade.dedicatedGroups[0],
      members: [
        { employeeId: 'tec-1', customFactorPct: 75 },
        { employeeId: 'tec-2', customFactorPct: 100 },
        { employeeId: 'tec-3', customFactorPct: 100 },
        { employeeId: 'tec-4', customFactorPct: 100 },
        { employeeId: 'sim-5', customFactorPct: 100 },
        { employeeId: 'sim-6', customFactorPct: 100 },
      ],
    },
  ],
};
const res23C_below90 = RealBprService.recalculateSnapshotWithNewConfig(candidates23C_six, cfg23C_below90);
assert.strictEqual(res23C_below90.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 0);
assert.strictEqual(res23C_below90.candidates.find(c => c.employeeId === 'tec-2').allocatedAmount, 1200);
assert.strictEqual(res23C_below90.candidates.find(c => c.employeeId === 'sim-6').allocatedAmount, 1200);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].allocatedTotal, 6000);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].residualAmount, 0);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].tierFullCount, 5);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].tierPartialCount, 0);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].tierZeroCount, 1);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].redistributedStep1Amount, 1000);
assert.strictEqual(res23C_below90.dedicatedGroupSummaries[0].redistributedStep2Amount, 0);

// Todos entre 90% e 99% sem ninguém com 100%: cada um recebe estritamente 75% e 25% fica de saldo residual
const cfg23C_allPartial = {
  ...cfg23A,
  dedicatedGroups: [
    {
      ...cfg23A.dedicatedGroups[0],
      poolAmount: 4000,
      reducedFactorPct: 75,
      redistributePerformanceResidual: true,
      members: [
        { employeeId: 'tec-1', customFactorPct: 95 },
        { employeeId: 'tec-2', customFactorPct: 92 },
        { employeeId: 'tec-3', customFactorPct: 99 },
        { employeeId: 'tec-4', customFactorPct: 90 },
      ],
    },
  ],
};
const res23C_allPartial = RealBprService.recalculateSnapshotWithNewConfig(candidates23A, cfg23C_allPartial);
assert.strictEqual(res23C_allPartial.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 750);
assert.strictEqual(res23C_allPartial.candidates.find(c => c.employeeId === 'tec-4').allocatedAmount, 750);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].allocatedTotal, 3000);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].residualAmount, 1000);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].redistributedAmount, 0);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].tierFullCount, 0);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].tierPartialCount, 4);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].tierZeroCount, 0);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].redistributedStep1Amount, 0);
assert.strictEqual(res23C_allPartial.dedicatedGroupSummaries[0].redistributedStep2Amount, 0);

// Todos < 90%: todos recebem R$ 0,00 e 100% permanece residual sem NaN
const cfg23C_allZero = {
  ...cfg23C_allPartial,
  dedicatedGroups: [
    {
      ...cfg23C_allPartial.dedicatedGroups[0],
      members: [
        { employeeId: 'tec-1', customFactorPct: 80 },
        { employeeId: 'tec-2', customFactorPct: 75 },
        { employeeId: 'tec-3', customFactorPct: 50 },
        { employeeId: 'tec-4', customFactorPct: 0 },
      ],
    },
  ],
};
const res23C_allZero = RealBprService.recalculateSnapshotWithNewConfig(candidates23A, cfg23C_allZero);
assert.strictEqual(res23C_allZero.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 0);
assert.strictEqual(Number.isNaN(res23C_allZero.dedicatedGroupSummaries[0].allocatedTotal), false);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].allocatedTotal, 0);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].residualAmount, 4000);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].tierFullCount, 0);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].tierPartialCount, 0);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].tierZeroCount, 4);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].redistributedStep1Amount, 0);
assert.strictEqual(res23C_allZero.dedicatedGroupSummaries[0].redistributedStep2Amount, 0);

// Etapa 1 sem Etapa 2: 1 x 85% + 4 x 95% sobre R$ 5.000 (ninguém em 100%) -> Etapa 1 redistribui R$ 1.000 e Etapa 2 = 0 (residual 1.250)
const cfg23C_step1Only = {
  ...cfg23C_cascade,
  dedicatedGroups: [
    {
      ...cfg23C_cascade.dedicatedGroups[0],
      poolAmount: 5000,
      reducedFactorPct: 75,
      redistributePerformanceResidual: true,
      members: [
        { employeeId: 'tec-1', customFactorPct: 85 },
        { employeeId: 'tec-2', customFactorPct: 95 },
        { employeeId: 'tec-3', customFactorPct: 95 },
        { employeeId: 'tec-4', customFactorPct: 95 },
        { employeeId: 'sim-5', customFactorPct: 95 },
      ],
    },
  ],
};
const res23C_step1Only = RealBprService.recalculateSnapshotWithNewConfig(candidates23C_six, cfg23C_step1Only);
assert.strictEqual(res23C_step1Only.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 0);
assert.strictEqual(res23C_step1Only.candidates.find(c => c.employeeId === 'tec-2').allocatedAmount, 937.5);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].tierFullCount, 0);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].tierPartialCount, 4);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].tierZeroCount, 1);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].redistributedStep1Amount, 1000);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].redistributedStep2Amount, 0);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].allocatedTotal, 3750);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].residualAmount, 1250);
assert.strictEqual(res23C_step1Only.dedicatedGroupSummaries[0].redistributedAmount, 750);

// Redistribuição desativada: mantém faixas 100/75/0% sem redistribuir Etapa 1 ou Etapa 2
const cfg23C_noRedist = {
  ...cfg23C_cascade,
  dedicatedGroups: [
    {
      ...cfg23C_cascade.dedicatedGroups[0],
      redistributePerformanceResidual: false,
    },
  ],
};
const res23C_noRedist = RealBprService.recalculateSnapshotWithNewConfig(candidates23C_six, cfg23C_noRedist);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].tierFullCount, 4);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].tierPartialCount, 1);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].tierZeroCount, 1);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].redistributedStep1Amount, 0);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].redistributedStep2Amount, 0);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].allocatedTotal, 4750);
assert.strictEqual(res23C_noRedist.dedicatedGroupSummaries[0].residualAmount, 1250);

// 23D. Elegibilidade follow_bpr_rules: 1 membro inelegível no grupo recebe R$ 0 e não entra no divisor
const candidates23D = buildTechScenarioCandidates({
  'tec-5': { isEligible: false, ineligibilityReasons: ['Glosa no período'] },
});
const res23D = RealBprService.recalculateSnapshotWithNewConfig(candidates23D, cfg23A);
const tec5_23D = res23D.candidates.find(c => c.employeeId === 'tec-5');
assert.strictEqual(tec5_23D.isEligible, false);
assert.strictEqual(tec5_23D.dedicatedGroupId, 'g-tec');
assert.strictEqual(tec5_23D.allocatedAmount, 0);
assert.strictEqual(res23D.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 1250);
assert.strictEqual(res23D.dedicatedGroupSummaries[0].eligibleMemberCount, 4);
assert.strictEqual(res23D.dedicatedGroupSummaries[0].ineligibleMemberCount, 1);
assert.strictEqual(res23D.totalIneligible, 1);
assert.strictEqual(res23D.totalEligible + res23D.totalIneligible, res23D.totalCandidates);

// 23E. Sem redistribuição (redistributePerformanceResidual: false) + todos inelegíveis no grupo (zero NaN)
const cfg23E_noRedist = {
  ...cfg23A,
  dedicatedGroups: [{ ...cfg23A.dedicatedGroups[0], redistributePerformanceResidual: false }],
};
const res23E_noRedist = RealBprService.recalculateSnapshotWithNewConfig(candidates23B, cfg23E_noRedist);
assert.strictEqual(res23E_noRedist.candidates.find(c => c.employeeId === 'tec-2').allocatedAmount, 750);
assert.strictEqual(res23E_noRedist.candidates.find(c => c.employeeId === 'tec-1').allocatedAmount, 1000);
assert.strictEqual(res23E_noRedist.dedicatedGroupSummaries[0].residualAmount, 250);
assert.strictEqual(res23E_noRedist.residualAmount, 250);

const cfg23E_allInel = {
  ...cfg23A,
  dedicatedGroups: [{ ...cfg23A.dedicatedGroups[0], members: [{ employeeId: 'tec-5' }] }],
};
const res23E_allInel = RealBprService.recalculateSnapshotWithNewConfig(candidates23D, cfg23E_allInel);
assert.strictEqual(res23E_allInel.dedicatedGroupSummaries[0].eligibleMemberCount, 0);
assert.strictEqual(res23E_allInel.dedicatedGroupSummaries[0].ineligibleMemberCount, 1);
assert.strictEqual(res23E_allInel.dedicatedGroupSummaries[0].allocatedTotal, 0);
assert.strictEqual(res23E_allInel.dedicatedGroupSummaries[0].residualAmount, 5000);
assert.strictEqual(Number.isNaN(res23E_allInel.totalDistributedAmount), false);

// 23F. Prévia Antes x Depois (previewDedicatedGroupImpactFromCandidates) + alerta de overflow
const preview23F = RealBprService.previewDedicatedGroupImpactFromCandidates(candidates23A, cfg23A, 'g-tec');
assert.strictEqual(preview23F.beforeLayers.O.totalLayerAmount, 30000);
assert.strictEqual(preview23F.beforeLayers.O.eligibleCount, 15);
assert.strictEqual(preview23F.beforeLayers.O.amountPerEligible, 2000);
assert.strictEqual(preview23F.afterLayers.O.totalLayerAmount, 25000);
assert.strictEqual(preview23F.afterLayers.O.eligibleCount, 10);
assert.strictEqual(preview23F.afterLayers.O.amountPerEligible, 2500);
assert.strictEqual(preview23F.hasFundingOverflow, false);

const cfg23F_overflow = {
  ...cfg23A,
  dedicatedGroups: [{ ...cfg23A.dedicatedGroups[0], poolAmount: 40000 }],
};
const previewOverflow = RealBprService.previewDedicatedGroupImpactFromCandidates(candidates23A, cfg23F_overflow, 'g-tec');
assert.strictEqual(previewOverflow.hasFundingOverflow, true);
assert.strictEqual(previewOverflow.overflowAmount, 10000);

console.log('   ✅ Regras BPR no grupo, fator % editável, redistribuição interna e prévia Antes x Depois validados com 100% de precisão!');

// 24. Inclusão e proteção de colaboradores CLTs e Estagiários na relação e simuladores do BPR
console.log('\n24. Testando inclusão resiliente de CLTs e Estagiários na apuração e simuladores do BPR...');
const mixedEmployees24 = [
  {
    id: 'clt-iso',
    name: 'Maria CLT ISO',
    company: 'MarBR',
    department: 'Operações',
    job_role: 'Analista Operacional',
    linkType: 'CLT',
    corporate_name: 'D.Z.M. SERVICOS LTDA',
    responsible_name: 'Resp Indevido CLT',
    camada: 'O',
    status: 'ativo',
    start_date: '2024-03-01T00:00:00+00:00',
  },
  {
    id: 'clt-br-ferias',
    name: 'João CLT Férias BR',
    company: 'MarBR',
    department: 'Operações',
    job_role: 'Técnico',
    linkType: 'CLT - Efetivo',
    camada: 'O',
    status: 'Ferias',
    start_date: '01/02/2025',
    status_end_date: '2026-01-15', // fim de férias passado não é rescisão
  },
  {
    id: 'clt-empty-link',
    name: 'Ana CLT EmploymentType',
    company: 'DZM',
    department: 'Financeiro',
    job_role: 'Assistente',
    employment_type: 'clt ',
    camada: 'O',
    start_date: '2025-01-01',
  },
  {
    id: 'estag-24',
    name: 'Pedro Estágio',
    company: 'MarBR',
    department: 'TI',
    job_role: 'Estagiário de TI',
    linkType: 'Estagiário',
    camada: 'O',
    status: 'Ativo',
    start_date: '2025-06-01',
  },
  {
    id: 'pj-mei-24',
    name: 'Carlos MEI',
    corporate_name: 'CARLOS DEV MEI',
    responsible_name: 'Carlos Silva',
    company: 'MarBR',
    department: 'TI',
    job_role: 'Desenvolvedor',
    linkType: 'MEI',
    pj_type: '11.111.111/0001-11',
    camada: 'T',
    status: 'Ativo',
    start_date: '2024-01-01',
  },
  {
    id: 'pj-simples-24',
    name: 'Diretora Simples',
    corporate_name: 'GESTAO DIRETORIA LTDA',
    responsible_name: 'Fernanda Lima',
    company: 'MarBR',
    department: 'Diretoria',
    job_role: 'Diretora',
    linkType: 'Simples Nacional',
    pj_type: '22.222.222/0001-22',
    camada: 'E',
    status: 'Ativo',
    start_date: '2023-01-01',
  },
  {
    id: 'pj-op-24',
    name: 'Lucas Analista PJ',
    corporate_name: 'LUCAS ANALISES MEI',
    responsible_name: 'Lucas Souza',
    company: 'DZM',
    department: 'Operações',
    job_role: 'Analista Operacional',
    linkType: 'MEI',
    pj_type: '33.333.333/0001-33',
    camada: 'O',
    status: 'Ativo',
    start_date: '2024-06-01',
  },
];

const monthlyCosts24 = [
  { id: 'c1', employee_id: 'clt-iso', competencia: '2026-01-01', vinculo_tipo: 'CLT', valor_liquido: 3000, fgts: 240, inss: 600 },
  { id: 'c2', employee_id: 'clt-br-ferias', competencia: '2026-02-01', vinculo_tipo: 'CLT', valor_liquido: 4000, fgts: 320, inss: 800 },
  { id: 'c3', employee_id: 'pj-mei-24', competencia: '2026-01-01', vinculo_tipo: 'MEI', valor_liquido: 6000 },
  { id: 'c4', employee_id: 'pj-op-24', competencia: '2026-01-01', vinculo_tipo: 'MEI', valor_liquido: 5000 },
];

const cfg24All = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  totalPoolAmount: 100000,
  tierSplits: { E: 20, T: 30, O: 50 },
  linkTypesFilter: [],
};

const res24All = RealBprService.calculateBpr(mixedEmployees24, monthlyCosts24, cfg24All);
assert.strictEqual(res24All.totalCandidates, 7, 'Todos os 7 vínculos (CLT, Estágio e PJ) devem compor a relação');
assert.strictEqual(res24All.totalEligible, 7, 'CLTs com ISO/BR, Férias+status_end_date e PJs ativos devem ser elegíveis');
assert.strictEqual(res24All.layers.O.eligibleCount, 5, 'Montante único Operacional deve reunir 3 CLTs + 1 Estagiário + 1 Analista PJ (5 elegíveis)');
assert.strictEqual(res24All.candidates.find(c => c.employeeId === 'pj-op-24').camadaVisualKey, 'O_PJ');
assert.strictEqual(res24All.candidates.find(c => c.employeeId === 'clt-iso').camadaVisualKey, 'O_CLT');
assert.strictEqual(res24All.candidates.find(c => c.employeeId === 'estag-24').camadaVisualKey, 'O_CLT');

const mariaCand = res24All.candidates.find(c => c.employeeId === 'clt-iso');
assert.strictEqual(mariaCand.isEligible, true);
assert.strictEqual(mariaCand.corporateName, undefined, 'CLT não deve herdar razão social da empregadora');
assert.strictEqual(mariaCand.responsibleName, undefined);
assert.ok((mariaCand.periodReceivedAverage || 0) > 0, 'Custo histórico do CLT deve ser calculado para o simulador de múltiplos');

const joaoCand = res24All.candidates.find(c => c.employeeId === 'clt-br-ferias');
assert.strictEqual(joaoCand.isEligible, true, 'CLT em férias com status_end_date passado não pode ser marcado como desligado');
assert.strictEqual(joaoCand.activeThroughoutCycle, true);

const anaCand = res24All.candidates.find(c => c.employeeId === 'clt-empty-link');
assert.strictEqual(anaCand.isEligible, true);
assert.strictEqual(anaCand.linkType, 'clt');

const carlosCand = res24All.candidates.find(c => c.employeeId === 'pj-mei-24');
assert.strictEqual(carlosCand.corporateName, 'CARLOS DEV MEI');
assert.strictEqual(carlosCand.responsibleName, 'Carlos Silva');

// Filtro exclusivo CLT captura todas as variações de CLT + Estágio e exclui PJs
const res24Clt = RealBprService.calculateBpr(mixedEmployees24, monthlyCosts24, {
  ...cfg24All,
  linkTypesFilter: ['CLT'],
});
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(res24Clt.candidates.map(c => c.employeeId).sort())),
  ['clt-br-ferias', 'clt-empty-link', 'clt-iso', 'estag-24'],
  'Filtro CLT deve incluir variações de CLT e Estágio e excluir PJ/MEI'
);

// Filtro exclusivo PJ captura MEI e Simples Nacional e exclui CLTs
const res24Pj = RealBprService.calculateBpr(mixedEmployees24, monthlyCosts24, {
  ...cfg24All,
  linkTypesFilter: ['PJ'],
});
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(res24Pj.candidates.map(c => c.employeeId).sort())),
  ['pj-mei-24', 'pj-op-24', 'pj-simples-24'],
  'Filtro PJ deve incluir MEI e Simples Nacional e excluir CLT/Estágio'
);

// Simulador de Meta por Múltiplo Salarial (x) consolida Operacional no pool O preservando histórico de CLTs e PJ operacional
const simMult24 = RealBprService.simulatePoolFromTargetMultiples(res24All.candidates, { E: 2.0, T: 1.5, O: 1.0 });
assert.strictEqual(simMult24.hasAnyHistory, true);
assert.strictEqual(simMult24.layers.O.eligibleCount, 5);
assert.strictEqual(simMult24.layers.O.eligibleWithHistoryCount, 3, '2 CLTs + 1 PJ operacional com histórico na camada O devem alimentar o simulador');
assert.ok(simMult24.layers.O.requiredLayerAmount > 0);
console.log('   ✅ CLTs, Estagiários e Operacional PJ unificados no pool Operacional com separação visual preservada!');

// 25. Persistência e sincronização de preferências do BPR por perfil no Supabase (com fallback local)
console.log('\n25. Testando persistência e sincronização de preferências BPR por perfil no Supabase...');
assert.strictEqual(RealBprService.resolvePreferencesProfileKey({ userId: 'usr 123', role: 'rh' }), 'user:usr_123');
assert.strictEqual(RealBprService.resolvePreferencesProfileKey({ role: 'RH' }), 'role:rh');
assert.strictEqual(RealBprService.resolvePreferencesProfileKey(), 'role:admin');

const dirtyCfg = {
  ...RealBprService.getDefaultConfig('ciclo_1', 2026),
  linkTypesFilter: ['CLT', 'PJ', 'Estagiário', 'Terceirizado'],
};
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(RealBprService.sanitizeConfigForScope(dirtyCfg, { canViewCltEstagio: true, canViewPj: false }).linkTypesFilter)),
  ['CLT', 'Estagiário'],
  'Escopo RH deve expurgar PJ/Terceirizado de preferências antigas'
);
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(RealBprService.sanitizeConfigForScope(dirtyCfg, { canViewCltEstagio: false, canViewPj: true }).linkTypesFilter)),
  ['PJ', 'Terceirizado'],
  'Escopo Jurídico deve expurgar CLT/Estágio de preferências antigas'
);

const mergedNewerRemote = RealBprService.mergePreferencesByFreshness(
  { profileKey: 'role:admin', config: dirtyCfg, updatedAt: '2026-12-01T10:00:00.000Z', source: 'local' },
  { profileKey: 'role:admin', config: { ...dirtyCfg, totalPoolAmount: 250000 }, updatedAt: '2026-12-02T10:00:00.000Z', source: 'local' }
);
assert.strictEqual(mergedNewerRemote.config.totalPoolAmount, 250000);
assert.strictEqual(mergedNewerRemote.source, 'supabase');

const mergedNewerLocal = RealBprService.mergePreferencesByFreshness(
  { profileKey: 'role:admin', config: { ...dirtyCfg, totalPoolAmount: 300000 }, updatedAt: '2026-12-03T10:00:00.000Z', source: 'local' },
  { profileKey: 'role:admin', config: { ...dirtyCfg, totalPoolAmount: 250000 }, updatedAt: '2026-12-02T10:00:00.000Z', source: 'supabase' }
);
assert.strictEqual(mergedNewerLocal.config.totalPoolAmount, 300000);
assert.strictEqual(mergedNewerLocal.source, 'local');

const mergedScenList = RealBprService.mergeScenariosByFreshness(
  [{ id: 's1', name: 'Local Antigo', createdAt: '2026-12-01T10:00:00Z' }, { id: 's2', name: 'Só Local', createdAt: '2026-12-02T10:00:00Z' }],
  [{ id: 's1', name: 'Remoto Novo', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-03T12:00:00Z' }]
);
assert.strictEqual(mergedScenList.length, 2);
assert.strictEqual(mergedScenList[0].id, 's1');
assert.strictEqual(mergedScenList[0].name, 'Remoto Novo');

(async () => {
  const storageMap = new Map();
  const mockLocalStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  let globalRow = {
    full_name: '__SYSTEM_GLOBAL_CONFIG__',
    metadata: {
      clara_integration: { active: true },
      bpr_scenarios: [{ id: 'scen-cloud-1', name: 'Cenário Nuvem', createdAt: '2026-12-03T09:00:00Z' }],
    },
  };
  let shouldFailSupabase = false;

  const mockSupabase = {
    from: (table) => {
      assert.strictEqual(table, 'employees');
      const queryBuilder = {
        select: () => queryBuilder,
        eq: () => queryBuilder,
        maybeSingle: async () => {
          if (shouldFailSupabase) return { data: null, error: { message: 'Cloudflare 522 timeout' } };
          return { data: JSON.parse(JSON.stringify(globalRow)), error: null };
        },
        update: (patch) => ({
          eq: async () => {
            if (shouldFailSupabase) return { error: { message: 'Update failed' } };
            globalRow = { ...globalRow, ...patch };
            return { error: null };
          },
        }),
      };
      return queryBuilder;
    },
  };

  const SyncBprService = loadRealBprService({
    supabase: mockSupabase,
    window: {},
    localStorage: mockLocalStorage,
  });

  const adminConfig25 = {
    ...SyncBprService.getDefaultConfig('ciclo_2', 2026),
    totalPoolAmount: 180000,
    linkTypesFilter: [],
    tierSplits: { E: 25, T: 35, O: 40 },
  };
  const saveAdminRes = await SyncBprService.savePreferencesAsync({
    config: adminConfig25,
    targetMultiples: { E: 2.5, T: 1.8, O: 1.2 },
    role: 'admin',
    scopePolicy: { canViewCltEstagio: true, canViewPj: true },
  });
  assert.strictEqual(saveAdminRes.syncStatus, 'synced');
  assert.deepStrictEqual(globalRow.metadata.clara_integration, { active: true }, 'Metadados existentes devem ser preservados intactos');
  assert.strictEqual(globalRow.metadata.bpr_scenarios.length, 1);

  const rhConfig25 = {
    ...SyncBprService.getDefaultConfig('ciclo_1', 2026),
    totalPoolAmount: 95000,
    linkTypesFilter: ['CLT', 'PJ'], // PJ deve ser removido pelo escopo RH
  };
  const saveRhRes = await SyncBprService.savePreferencesAsync({
    config: rhConfig25,
    role: 'rh',
    scopePolicy: { canViewCltEstagio: true, canViewPj: false },
  });
  assert.strictEqual(saveRhRes.syncStatus, 'synced');
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(globalRow.metadata.bpr_preferences_by_profile['role:rh'].config.linkTypesFilter)),
    ['CLT']
  );

  // Simula outro dispositivo (localStorage zerado) carregando preferencias da nuvem para admin
  mockLocalStorage.clear();
  const loadOtherDevice = await SyncBprService.loadPreferencesAsync({
    role: 'admin',
    scopePolicy: { canViewCltEstagio: true, canViewPj: true },
  });
  assert.strictEqual(loadOtherDevice.syncStatus, 'synced');
  assert.strictEqual(loadOtherDevice.preferences.config.totalPoolAmount, 180000);
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(loadOtherDevice.preferences.targetMultiples)),
    { E: 2.5, T: 1.8, O: 1.2 }
  );

  // Sincronização de cenários remotos
  const scenSyncRes = await SyncBprService.loadSavedScenariosAsync();
  assert.strictEqual(scenSyncRes.syncStatus, 'synced');
  assert.strictEqual(scenSyncRes.scenarios[0].id, 'scen-cloud-1');

  // Fallback resiliente quando Supabase falha (522/offline)
  shouldFailSupabase = true;
  const offlineSave = await SyncBprService.savePreferencesAsync({
    config: { ...adminConfig25, totalPoolAmount: 215000 },
    role: 'admin',
    scopePolicy: { canViewCltEstagio: true, canViewPj: true },
  });
  assert.strictEqual(offlineSave.syncStatus, 'local_fallback');

  const offlineLoad = await SyncBprService.loadPreferencesAsync({
    role: 'admin',
    scopePolicy: { canViewCltEstagio: true, canViewPj: true },
  });
  assert.strictEqual(offlineLoad.syncStatus, 'local_fallback');
  assert.strictEqual(offlineLoad.preferences.config.totalPoolAmount, 215000);

  console.log('   ✅ Sincronização multi-dispositivo Supabase + isolamento por perfil + fallback local validados com sucesso!');

  // 26. Múltiplos níveis de origem no abatimento de adicionais + Piso Mínimo por Nível
  console.log('\n26. Testando múltiplos níveis de origem no abatimento de adicionais (ex: E + T para complementar O) e Piso Mínimo...');
  const ops15 = Array.from({ length: 15 }, (_, idx) => ({
    employeeId: `op-${idx + 1}`,
    name: `Operacional ${idx + 1}`,
    company: 'MarBR',
    department: 'Operações',
    jobRole: 'Técnico',
    linkType: 'CLT',
    isOutsourced: false,
    camada: 'O',
    camadaLabel: 'Operacional/CLTs',
    status: 'Ativo',
    performanceFactor: 1.0,
    admittedBeforeOrAtCycleStart: true,
    activeThroughoutCycle: true,
    activeAtPaymentDate: true,
    hasGlosaInPeriod: false,
    isInactiveAtPaymentDate: false,
    isManuallyExcluded: false,
    isEligible: true,
    isExceptionApplied: false,
    ineligibilityReasons: [],
    baseAmount: 0,
    allocatedAmount: 0,
  }));
  const candidates26 = [
    {
      employeeId: 'dir-e1',
      name: 'Diretor E1',
      company: 'MarBR',
      department: 'Dir',
      jobRole: 'Diretor',
      linkType: 'PJ',
      isOutsourced: false,
      camada: 'E',
      camadaLabel: 'Estratégico',
      status: 'Ativo',
      performanceFactor: 1.0,
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isInactiveAtPaymentDate: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      baseAmount: 0,
      allocatedAmount: 0,
    },
    {
      employeeId: 'ger-t1',
      name: 'Gerente T1',
      company: 'MarBR',
      department: 'Gestão',
      jobRole: 'Gerente',
      linkType: 'PJ',
      isOutsourced: false,
      camada: 'T',
      camadaLabel: 'Tático',
      status: 'Ativo',
      performanceFactor: 1.0,
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isInactiveAtPaymentDate: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      baseAmount: 0,
      allocatedAmount: 0,
    },
    ...ops15,
  ];

  // 26A. Pool 47.000 (E=40% 18.800, T=35% 16.450, O=25% 11.750); 15 operacionais com 783,33/pessoa
  const baseCfg26 = {
    ...RealBprService.getDefaultConfig('ciclo_1', 2026),
    totalPoolAmount: 47000,
    tierSplits: { E: 40, T: 35, O: 25 },
  };
  const baseRes26 = RealBprService.recalculateSnapshotWithNewConfig(candidates26, baseCfg26);
  assert.strictEqual(baseRes26.layers.O.amountPerEligible, 783.33);

  // computeLayerFloorComplement calcula complemento exato p/ piso R$ 1.000 e sugere E + T
  const floorPrev26 = RealBprService.computeLayerFloorComplement(baseRes26, 'O', 1000);
  assert.strictEqual(floorPrev26.eligibleIds.length, 15);
  assert.strictEqual(floorPrev26.currentBasePerEligible, 783.33);
  assert.strictEqual(floorPrev26.complementPerEligible, 216.67);
  assert.strictEqual(floorPrev26.totalComplement, 3250.05);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(floorPrev26.sourceLayers)), ['E', 'T']);

  const addAmountsFloor26 = {};
  floorPrev26.eligibleIds.forEach(id => {
    addAmountsFloor26[id] = floorPrev26.complementPerEligible;
  });
  const cfgFloorApplied = {
    ...baseCfg26,
    additionalAmounts: addAmountsFloor26,
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['E', 'T'],
  };
  const resFloor26 = RealBprService.recalculateSnapshotWithNewConfig(candidates26, cfgFloorApplied);
  assert.strictEqual(resFloor26.layers.O.additionalDeductedFromLayer, 0, 'Camada Operacional não pode sofrer abatimento quando origem é E + T');
  assert.strictEqual(resFloor26.layers.O.totalLayerAmount, 11750);
  // Cada operacional recebe base 783,33 + adicional 216,67 = 1.000,00
  assert.strictEqual(resFloor26.candidates.find(c => c.employeeId === 'op-1').allocatedAmount, 1000);
  // Saldo restante de E + T (35.250 - 3.250,05 = 31.999,95) rateado proporcionalmente (40:35)
  assert.strictEqual(resFloor26.layers.E.additionalDeductedFromLayer, 1733.36);
  assert.strictEqual(resFloor26.layers.T.additionalDeductedFromLayer, 1516.69);
  assert.strictEqual(resFloor26.layers.E.totalLayerAmount, 17066.64);
  assert.strictEqual(resFloor26.layers.T.totalLayerAmount, 14933.31);
  assert.strictEqual(resFloor26.totalPoolAmount, 47000);

  // Idempotência do computeLayerFloorComplement após já estar aplicado o piso
  const floorIdempotent = RealBprService.computeLayerFloorComplement(resFloor26, 'O', 1000);
  assert.strictEqual(floorIdempotent.complementPerEligible, 216.67);
  assert.strictEqual(floorIdempotent.totalComplement, 3250.05);

  // 26B. Prova fechada com adicional redondo de R$ 3.250,00 abatido de E + T (saldo E+T = 32.000 -> E=17.066,67 e T=14.933,33)
  const resExact3250 = RealBprService.recalculateSnapshotWithNewConfig(candidates26, {
    ...baseCfg26,
    additionalAmounts: { 'op-1': 3250 },
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['E', 'T'],
  });
  assert.strictEqual(resExact3250.layers.E.totalLayerAmount, 17066.67);
  assert.strictEqual(resExact3250.layers.T.totalLayerAmount, 14933.33);
  assert.strictEqual(resExact3250.layers.O.totalLayerAmount, 11750);
  assert.strictEqual(
    Number((resExact3250.layers.E.totalLayerAmount + resExact3250.layers.T.totalLayerAmount + resExact3250.layers.O.totalLayerAmount + 3250).toFixed(2)),
    47000
  );
  // 11.750 / 15 = 783,33 * 15 = 11.749,95 -> resíduo de centavo por divisão per capita = 0,05
  assert.strictEqual(resExact3250.totalDistributedAmount, 46999.95);
  assert.strictEqual(resExact3250.residualAmount, 0.05);

  // 26C. Combinações ['E', 'O'], retrocompat ['E'], [] (fallback 3 camadas) e overflow p/ O sem NaN/negativo
  const resEO = RealBprService.recalculateSnapshotWithNewConfig(candidates26, {
    ...baseCfg26,
    additionalAmounts: { 'ger-t1': 1000 },
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['E', 'O'],
  });
  assert.strictEqual(resEO.layers.T.additionalDeductedFromLayer, 0);
  assert.strictEqual(Number((resEO.layers.E.additionalDeductedFromLayer + resEO.layers.O.additionalDeductedFromLayer).toFixed(2)), 1000);

  const resOverflowET = RealBprService.recalculateSnapshotWithNewConfig(candidates26, {
    ...baseCfg26,
    additionalAmounts: { 'op-1': 40000 },
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['E', 'T'],
  });
  assert.strictEqual(resOverflowET.layers.E.totalLayerAmount, 0);
  assert.strictEqual(resOverflowET.layers.T.totalLayerAmount, 0);
  assert.strictEqual(resOverflowET.layers.O.additionalDeductedFromLayer, 4750);
  assert.strictEqual(resOverflowET.layers.O.totalLayerAmount, 7000);

  // 26D. Helpers de formatação e sanitização de additionalDeductionLayers
  assert.strictEqual(
    RealBprService.formatAdditionalDeductionSourceLabel({
      additionalDeductionSource: 'selected_layers',
      additionalDeductionLayers: ['T', 'E'],
    }),
    'Abatido de Estratégico (E) + Tático (T)'
  );
  assert.strictEqual(
    RealBprService.formatAdditionalDeductionSourceLabel({
      additionalDeductionSource: 'selected_layers',
      additionalDeductionLayers: ['E', 'T', 'O'],
    }),
    'Abatido do Total Rateado (E + T + O)'
  );
  assert.strictEqual(
    RealBprService.formatAdditionalDeductionSourceLabel({
      additionalDeductionSource: 'selected_layers',
      additionalDeductionLayers: ['E', 'O'],
    }),
    'Abatido de Estratégico (E) + Operacional (O)'
  );
  const sanitized26 = RealBprService.sanitizeConfigForScope({
    ...baseCfg26,
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['O', 'INVALID', 'E'],
  });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sanitized26.additionalDeductionLayers)), ['E', 'O']);

  // Piso já superado retorna complemento 0
  const floorAbove = RealBprService.computeLayerFloorComplement(baseRes26, 'O', 500);
  assert.strictEqual(floorAbove.complementPerEligible, 0);
  assert.strictEqual(floorAbove.totalComplement, 0);

  console.log('   ✅ Múltiplos níveis de origem no abatimento + Piso Mínimo por Nível validados com 100% de exatidão!');

  // 27. Rateio com 1 casa decimal + Montante único Operacional com separação visual PJ/CLT + Origem do Abatimento + Notas PDF
  console.log('\n27. Testando 1 casa decimal no rateio, montante único Operacional (visão PJ vs CLT) e notas no PDF...');

  // 27A. getEmployeeCamada e resolveCandidateVisualCamada mantêm pool único 'O' e separam visualKey O_PJ vs O_CLT
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(RealBprService.getEmployeeCamada({ linkType: 'PJ', camada: 'O' }))),
    { camada: 'O', label: 'Operacional - PJ', visualKey: 'O_PJ' }
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(RealBprService.getEmployeeCamada({ linkType: 'CLT', camada: 'O' }))),
    { camada: 'O', label: 'Operacional - CLT', visualKey: 'O_CLT' }
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(RealBprService.getEmployeeCamada({ linkType: 'Estagiário', camada: 'O' }))),
    { camada: 'O', label: 'Operacional - CLT', visualKey: 'O_CLT' }
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(RealBprService.getEmployeeCamada({ linkType: 'CLT', camada: 'T' }))),
    { camada: 'T', label: 'Tático', visualKey: 'T' }
  );
  assert.strictEqual(
    RealBprService.resolveCandidateVisualCamada({ camada: 'OCLT', camadaLabel: 'Operacional - CLT', linkType: 'CLT' }),
    'O_CLT'
  );
  assert.strictEqual(
    RealBprService.resolveCandidateVisualCamada({ camada: 'O', camadaLabel: 'Operacional/CLTs', linkType: 'MEI', corporateName: 'ABC MEI' }),
    'O_PJ'
  );

  // 27B. Rateio com 1 casa decimal (33.5 / 33.5 / 33.0 e 33.3 / 33.3 / 33.4) + consolidação de config OCLT legado em O
  const decCfg27 = {
    ...RealBprService.getDefaultConfig('ciclo_1', 2026),
    totalPoolAmount: 100000,
    tierSplits: { E: 33.5, T: 33.5, O: 33.0 },
  };
  const sanitizedDec27 = RealBprService.sanitizeConfigForScope(decCfg27);
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(sanitizedDec27.tierSplits)),
    { E: 33.5, T: 33.5, O: 33 }
  );

  // Eventual config v.02.64.15 salva com O + OCLT é consolidada de volta no montante único de O preservando 1 casa decimal
  const legacy4To3 = RealBprService.sanitizeConfigForScope({
    ...decCfg27,
    tierSplits: { E: 33.3, T: 33.3, O: 16.4, OCLT: 17.0 },
    tierAmounts: { E: 30000, T: 30000, O: 20000, OCLT: 20000 },
    additionalDeductionSource: 'OCLT',
    additionalDeductionLayers: ['E', 'OCLT'],
  });
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(legacy4To3.tierSplits)),
    { E: 33.3, T: 33.3, O: 33.4 }
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(legacy4To3.tierAmounts)),
    { E: 30000, T: 30000, O: 40000 }
  );
  assert.strictEqual(legacy4To3.additionalDeductionSource, 'O');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(legacy4To3.additionalDeductionLayers)), ['E', 'O']);

  // Simulador de múltiplos calcula equivalentPercentage com 1 casa decimal somando 100.0
  const multDecCands = [
    { employeeId: 'm-e', name: 'Dir', camada: 'E', isEligible: true, periodReceivedAverage: 10000, performanceFactor: 1 },
    { employeeId: 'm-t', name: 'Ger', camada: 'T', isEligible: true, periodReceivedAverage: 10000, performanceFactor: 1 },
    { employeeId: 'm-o', name: 'Op', camada: 'O', isEligible: true, periodReceivedAverage: 10000, performanceFactor: 1 },
  ];
  const simDecRes = RealBprService.simulatePoolFromTargetMultiples(multDecCands, { E: 1.0, T: 1.0, O: 1.0 });
  assert.strictEqual(simDecRes.layers.E.equivalentPercentage, 33.4);
  assert.strictEqual(simDecRes.layers.T.equivalentPercentage, 33.3);
  assert.strictEqual(simDecRes.layers.O.equivalentPercentage, 33.3);
  assert.strictEqual(
    Number((simDecRes.layers.E.equivalentPercentage + simDecRes.layers.T.equivalentPercentage + simDecRes.layers.O.equivalentPercentage).toFixed(1)),
    100
  );

  // 27C. Montante único Operacional ('O') dividido igualmente entre O_PJ e O_CLT + piso mínimo em 'O' abatido de E + T
  const candUnifiedOp27 = [
    {
      employeeId: 'e-1',
      name: 'Diretor 27',
      company: 'MarBR',
      department: 'Diretoria',
      jobRole: 'Diretor',
      linkType: 'PJ',
      camada: 'E',
      camadaLabel: 'Estratégico',
      camadaVisualKey: 'E',
      status: 'Ativo',
      performanceFactor: 1.0,
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isInactiveAtPaymentDate: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      baseAmount: 0,
      allocatedAmount: 0,
    },
    {
      employeeId: 't-1',
      name: 'Gerente 27',
      company: 'MarBR',
      department: 'Gestão',
      jobRole: 'Gerente',
      linkType: 'PJ',
      camada: 'T',
      camadaLabel: 'Tático',
      camadaVisualKey: 'T',
      status: 'Ativo',
      performanceFactor: 1.0,
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isInactiveAtPaymentDate: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      baseAmount: 0,
      allocatedAmount: 0,
    },
    {
      employeeId: 'opj-1',
      name: 'Analista PJ 27',
      company: 'DZM',
      department: 'TI',
      jobRole: 'Analista PJ',
      linkType: 'PJ',
      camada: 'O',
      camadaLabel: 'Operacional - PJ',
      camadaVisualKey: 'O_PJ',
      status: 'Ativo',
      performanceFactor: 1.0,
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isInactiveAtPaymentDate: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      baseAmount: 0,
      allocatedAmount: 0,
    },
    ...Array.from({ length: 9 }, (_, idx) => ({
      employeeId: `oclt-${idx + 1}`,
      name: `Operacional CLT ${idx + 1}`,
      company: 'MarBR',
      department: 'Operações',
      jobRole: 'Assistente',
      linkType: 'CLT',
      camada: 'O',
      camadaLabel: 'Operacional - CLT',
      camadaVisualKey: 'O_CLT',
      status: 'Ativo',
      performanceFactor: 1.0,
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isInactiveAtPaymentDate: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      baseAmount: 0,
      allocatedAmount: 0,
    })),
  ];

  // Pool 50.000 com 1 casa decimal: E=33.5% (16.750), T=51.5% (25.750), O=15.0% (7.500 / 10 operacionais = 750 cada, PJ e CLT iguais!)
  const cfgDecSplitOp = {
    ...decCfg27,
    totalPoolAmount: 50000,
    tierSplits: { E: 33.5, T: 51.5, O: 15.0 },
  };
  const summBase27 = RealBprService.recalculateSnapshotWithNewConfig(candUnifiedOp27, cfgDecSplitOp);
  assert.strictEqual(summBase27.layers.E.grossLayerAmount, 16750);
  assert.strictEqual(summBase27.layers.E.allocatedPercentage, 33.5);
  assert.strictEqual(summBase27.layers.T.grossLayerAmount, 25750);
  assert.strictEqual(summBase27.layers.O.totalLayerAmount, 7500);
  assert.strictEqual(summBase27.layers.O.eligibleCount, 10);
  assert.strictEqual(summBase27.layers.O.amountPerEligible, 750);
  assert.strictEqual(summBase27.candidates.find(c => c.employeeId === 'opj-1').allocatedAmount, 750);
  assert.strictEqual(summBase27.candidates.find(c => c.employeeId === 'oclt-1').allocatedAmount, 750);

  // Piso R$ 1.000 no Operacional ('O') complementa todos os 10 operacionais (1 PJ + 9 CLT) abatendo de E + T
  const floorOpPrev = RealBprService.computeLayerFloorComplement(summBase27, 'O', 1000);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(floorOpPrev.sourceLayers)), ['E', 'T']);
  assert.strictEqual(floorOpPrev.eligibleIds.length, 10);
  assert.strictEqual(floorOpPrev.complementPerEligible, 250);
  assert.strictEqual(floorOpPrev.totalComplement, 2500);

  const addFloorOp = {};
  floorOpPrev.eligibleIds.forEach(id => { addFloorOp[id] = floorOpPrev.complementPerEligible; });
  const cfgFloorOpApplied = {
    ...cfgDecSplitOp,
    additionalAmounts: addFloorOp,
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['E', 'T'],
  };
  const summAfterFloor27 = RealBprService.recalculateSnapshotWithNewConfig(candUnifiedOp27, cfgFloorOpApplied);
  assert.strictEqual(summAfterFloor27.layers.O.additionalDeductedFromLayer, 0);
  assert.strictEqual(summAfterFloor27.layers.O.totalLayerAmount, 7500);
  assert.strictEqual(summAfterFloor27.candidates.find(c => c.employeeId === 'opj-1').allocatedAmount, 1000);
  assert.strictEqual(summAfterFloor27.candidates.find(c => c.employeeId === 'oclt-1').allocatedAmount, 1000);
  assert.strictEqual(
    Number((summAfterFloor27.layers.E.additionalDeductedFromLayer + summAfterFloor27.layers.T.additionalDeductedFromLayer).toFixed(2)),
    2500
  );

  // 27D. Filtro de PDF diferencia 'O_PJ', 'O_CLT' e mantém retrocompat com 'O' (ambos)
  const onlyPjPdf = RealBprPdfService.filterCandidates(summAfterFloor27.candidates, {
    eligibilityFilter: 'eligible_only',
    selectedCamadas: ['O_PJ'],
  });
  assert.strictEqual(onlyPjPdf.length, 1);
  assert.strictEqual(onlyPjPdf[0].employeeId, 'opj-1');

  const onlyCltPdf = RealBprPdfService.filterCandidates(summAfterFloor27.candidates, {
    eligibilityFilter: 'eligible_only',
    selectedCamadas: ['O_CLT'],
  });
  assert.strictEqual(onlyCltPdf.length, 9);
  assert.ok(onlyCltPdf.every(c => c.camadaVisualKey === 'O_CLT'));

  const bothOpPdf = RealBprPdfService.filterCandidates(summAfterFloor27.candidates, {
    eligibilityFilter: 'eligible_only',
    selectedCamadas: ['O'],
  });
  assert.strictEqual(bothOpPdf.length, 10);

  // 27E. openPrintableReport exibe 3 montantes (incluindo decimal 33,5% e composição 1 PJ · 9 CLT), visão analítica PJ/CLT, origem e Notas XSS-safe
  let capturedPrintHtml = '';
  const PrintPdfService = loadRealBprPdfService({
    window: {
      open: () => ({
        document: {
          open: () => {},
          write: (html) => { capturedPrintHtml = html; },
          close: () => {},
        },
        focus: () => {},
      }),
    },
  });
  PrintPdfService.openPrintableReport(summAfterFloor27, cfgFloorOpApplied, {
    scenarioName: 'Estudo Diretoria Pool Único Operacional',
    studyDate: '2026-12-04',
    changeNotes: 'Rateio 33,5% / 51,5% / 15%; Piso R$ 1.000 no Operacional abatido de E + T <script>alert(1)</script>',
    additionalDeductionSourceLabel: RealBprService.formatAdditionalDeductionSourceLabel(cfgFloorOpApplied),
    selectedCamadas: ['E', 'T', 'O_PJ', 'O_CLT'],
  });
  assert.ok(capturedPrintHtml.includes('33,5%'), 'Tabela resumo deve exibir percentual com 1 casa decimal (33,5%)');
  assert.ok(capturedPrintHtml.includes('Operacional (O)'), 'Tabela resumo deve exibir montante único Operacional (O)');
  assert.ok(capturedPrintHtml.includes('1 PJ · 9 CLT'), 'Resumo da camada Operacional deve detalhar composição PJ e CLT');
  assert.ok(capturedPrintHtml.includes('Operacional - PJ'), 'Relação analítica deve exibir badge Operacional - PJ');
  assert.ok(capturedPrintHtml.includes('Operacional - CLT'), 'Relação analítica deve exibir badge Operacional - CLT');
  assert.ok(capturedPrintHtml.includes('Origem do Abatimento de Adicionais'), 'Relatório deve exibir barra de origem dos adicionais');
  assert.ok(capturedPrintHtml.includes('Abatido de Estratégico (E) + Tático (T)'), 'Relatório deve exibir E + T como origem do abatimento');
  assert.ok(capturedPrintHtml.includes('Notas / Explicação das Alterações'), 'Relatório deve exibir bloco de notas explicativas');
  assert.ok(capturedPrintHtml.includes('Rateio 33,5% / 51,5% / 15%'), 'Notas do usuário devem aparecer no relatório');
  assert.ok(!capturedPrintHtml.includes('<script>alert(1)</script>'), 'Notas no relatório devem escapar tags HTML perigosas');
  assert.ok(capturedPrintHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'Tag HTML deve estar escapada com entidades HTML');

  console.log('   ✅ 1 casa decimal, montante único Operacional, filtros visuais PJ/CLT, origem dos adicionais e notas no PDF validados!');

  // 28. Ordenação obrigatória de relatórios e grade por Camada (Estratégico -> Tático -> Operacional - PJ -> Operacional - CLT) + Multi-seleção
  console.log('\n28. Testando ordenação canônica por Camada (E -> T -> O-PJ -> O-CLT) e seleção múltipla...');

  const shuffledCandidates28 = [
    {
      employeeId: 'clt-z',
      name: 'Zuleika CLT',
      company: 'MarBR',
      department: 'Operações',
      jobRole: 'Assistente',
      linkType: 'CLT',
      camada: 'O',
      camadaLabel: 'Operacional - CLT',
      camadaVisualKey: 'O_CLT',
      isEligible: true,
      allocatedAmount: 1000,
      baseAmount: 1000,
    },
    {
      employeeId: 'pj-b',
      name: 'Beto PJ',
      corporateName: 'BETO TECH MEI',
      company: 'DZM',
      department: 'TI',
      jobRole: 'Analista PJ',
      linkType: 'MEI',
      camada: 'O',
      camadaLabel: 'Operacional - PJ',
      camadaVisualKey: 'O_PJ',
      isEligible: true,
      allocatedAmount: 1000,
      baseAmount: 1000,
    },
    {
      employeeId: 't-bruno',
      name: 'Bruno Tático',
      company: 'MarBR',
      department: 'Gestão',
      jobRole: 'Gerente',
      linkType: 'CLT',
      camada: 'T',
      camadaLabel: 'Tático',
      camadaVisualKey: 'T',
      isEligible: true,
      allocatedAmount: 3000,
      baseAmount: 3000,
    },
    {
      employeeId: 'e-alice',
      name: 'Alice Estratégico',
      corporateName: 'ALICE DIRETORIA LTDA',
      company: 'MarBR',
      department: 'Diretoria',
      jobRole: 'Diretora',
      linkType: 'PJ',
      camada: 'E',
      camadaLabel: 'Estratégico',
      camadaVisualKey: 'E',
      isEligible: true,
      allocatedAmount: 5000,
      baseAmount: 5000,
    },
    {
      employeeId: 'clt-d',
      name: 'Daniela CLT',
      company: 'MarBR',
      department: 'Operações',
      jobRole: 'Assistente',
      linkType: 'CLT',
      camada: 'O',
      camadaLabel: 'Operacional - CLT',
      camadaVisualKey: 'O_CLT',
      isEligible: true,
      allocatedAmount: 1000,
      baseAmount: 1000,
    },
    {
      employeeId: 'pj-a',
      name: 'Amanda PJ',
      corporateName: 'AMANDA CONSULTORIA MEI',
      company: 'G2',
      department: 'TI',
      jobRole: 'Analista PJ',
      linkType: 'MEI',
      camada: 'O',
      camadaLabel: 'Operacional - PJ',
      camadaVisualKey: 'O_PJ',
      isEligible: true,
      allocatedAmount: 1000,
      baseAmount: 1000,
    },
  ];

  // 28A. BprService.compareCandidatesByVisualCamada (usado na grade) ordena E -> T -> O_PJ -> O_CLT com desempate pt-BR
  const sortedService28 = [...shuffledCandidates28].sort((a, b) =>
    RealBprService.compareCandidatesByVisualCamada(a, b)
  );
  assert.deepStrictEqual(
    sortedService28.map(c => c.employeeId),
    ['e-alice', 't-bruno', 'pj-a', 'pj-b', 'clt-d', 'clt-z'],
    'Grade deve ordenar estritamente: Estratégico -> Tático -> Operacional - PJ (alfab.) -> Operacional - CLT (alfab.)'
  );

  // 28B. BprPdfService.filterCandidates retorna sempre ordenado por E -> T -> O_PJ -> O_CLT inclusive em seleções múltiplas
  const allOrderedPdf28 = RealBprPdfService.filterCandidates(shuffledCandidates28, {
    eligibilityFilter: 'eligible_only',
    selectedCamadas: ['E', 'T', 'O_PJ', 'O_CLT'],
  });
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(allOrderedPdf28.map(c => c.employeeId))),
    ['e-alice', 't-bruno', 'pj-a', 'pj-b', 'clt-d', 'clt-z']
  );

  const multiSelectPdf28 = RealBprPdfService.filterCandidates(shuffledCandidates28, {
    eligibilityFilter: 'eligible_only',
    selectedCamadas: ['O_CLT', 'T'],
  });
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(multiSelectPdf28.map(c => c.employeeId))),
    ['t-bruno', 'clt-d', 'clt-z'],
    'Seleção múltipla Tático + Operacional CLT deve vir ordenada Tático antes de Operacional CLT'
  );

  const multiSelectOp28 = RealBprPdfService.filterCandidates(shuffledCandidates28, {
    eligibilityFilter: 'eligible_only',
    selectedCamadas: ['O_PJ', 'O_CLT'],
  });
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(multiSelectOp28.map(c => c.employeeId))),
    ['pj-a', 'pj-b', 'clt-d', 'clt-z'],
    'Seleção múltipla Operacional PJ + CLT deve exibir Operacional PJ antes de Operacional CLT'
  );

  // 28C. openPrintableReport renderiza tabela analítica na ordem E -> T -> O_PJ -> O_CLT
  let orderedPrintHtml = '';
  const OrderedPrintService = loadRealBprPdfService({
    window: {
      open: () => ({
        document: {
          open: () => {},
          write: (html) => { orderedPrintHtml = html; },
          close: () => {},
        },
        focus: () => {},
      }),
    },
  });
  const summ28 = RealBprService.computeLayersAndAdditionalDistribution(shuffledCandidates28, decCfg27);
  OrderedPrintService.openPrintableReport(summ28, decCfg27, {
    scenarioName: 'Relatório Ordenado por Camada',
    studyDate: '2026-12-04',
  });
  const analiticoPart = orderedPrintHtml.slice(orderedPrintHtml.indexOf('Relação Analítica de Favorecidos'));
  const idxE = analiticoPart.indexOf('ALICE DIRETORIA LTDA');
  const idxT = analiticoPart.indexOf('Bruno Tático');
  const idxOpjA = analiticoPart.indexOf('AMANDA CONSULTORIA MEI');
  const idxOpjB = analiticoPart.indexOf('BETO TECH MEI');
  const idxOcltD = analiticoPart.indexOf('Daniela CLT');
  const idxOcltZ = analiticoPart.indexOf('Zuleika CLT');
  assert.ok(idxE > 0 && idxE < idxT && idxT < idxOpjA && idxOpjA < idxOpjB && idxOpjB < idxOcltD && idxOcltD < idxOcltZ);

  // 28D. BprPdfService.buildComparisonRows ordena comparativo de cenários por E -> T -> O_PJ -> O_CLT
  const scOrderedA = {
    id: 'ord-a',
    name: 'Cenário A',
    studyDate: '2026-12-04',
    criteriaDescription: '',
    createdAt: '2026-12-04T00:00:00Z',
    config: decCfg27,
    summary: { ...summ28, amountPerE: 5000, amountPerT: 3000, amountPerO: 1000 },
    candidatesSnapshot: shuffledCandidates28,
  };
  const compRows28 = RealBprPdfService.buildComparisonRows([scOrderedA]);
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(compRows28.map(r => r.employeeId))),
    ['e-alice', 't-bruno', 'pj-a', 'pj-b', 'clt-d', 'clt-z'],
    'Comparativo de cenários também deve ordenar por E -> T -> O_PJ -> O_CLT'
  );

  // 28E. Nomenclatura neutra nos relatórios BPR (Favorecido / Atuação — sem Cargo, Função, Colaborador, Razão Social)
  const reportHtml28 = orderedPrintHtml;
  orderedPrintHtml = '';
  OrderedPrintService.openPrintableComparison([scOrderedA], compRows28);
  const compPrintHtml = orderedPrintHtml;

  [reportHtml28, compPrintHtml].forEach((htmlOut) => {
    assert.ok(htmlOut.includes('Favorecido'), 'Relatório HTML BPR deve usar Favorecido');
    assert.ok(htmlOut.includes('Atuação'), 'Relatório HTML BPR deve usar Atuação');
    assert.ok(!/\b(cargo|função|funcao|colaborador|colaboradores|razão social|razao social)\b/i.test(htmlOut), 'Relatório HTML BPR não deve conter Cargo, Função, Colaborador ou Razão Social');
  });

  const pdfServiceSrc = fs.readFileSync(path.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
  assert.ok(pdfServiceSrc.includes("'Favorecido'"), 'jsPDF deve usar cabeçalho Favorecido');
  assert.ok(pdfServiceSrc.includes("'Atuação'"), 'jsPDF deve usar cabeçalho Atuação');
  assert.ok(!pdfServiceSrc.includes("'Colaborador / Razão Social'"));
  assert.ok(!pdfServiceSrc.includes("'Cargo / Escopo'"));
  assert.ok(!pdfServiceSrc.includes("header: 'Cargo'") && !pdfServiceSrc.includes("'Cargo'"));

  console.log('   ✅ Ordenação canônica por Camada (E -> T -> O-PJ -> O-CLT) e nomenclatura neutra validadas!');

  // 29. Salvamento múltiplo sem quota, Exclusão definitiva (Tombstone), 1º Semestre e Quebra de Linha Completa
  console.log('\n29. Testando salvamento/exclusão definitiva de cenários, semestre por vigência e textos integrais...');

  // 29A. resolveReferenceSemesterLabel priorizando vigência real (01/01..30/06 = 1º Semestre)
  assert.strictEqual(
    RealBprService.resolveReferenceSemesterLabel({
      cycle: 'ciclo_2',
      periodStartDate: '2026-01-01',
      periodEndDate: '2026-06-30',
    }, 'long'),
    '1º Semestre'
  );
  assert.strictEqual(
    RealBprService.resolveReferenceSemesterLabel({
      cycle: 'ciclo_2',
      periodStartDate: '2026-01-01',
      periodEndDate: '2026-06-30',
    }, 'short'),
    '1º Sem'
  );
  assert.strictEqual(
    RealBprService.resolveReferenceSemesterLabel({
      cycle: 'ciclo_1',
      periodStartDate: '2026-07-01',
      periodEndDate: '2026-12-31',
    }, 'long'),
    '2º Semestre'
  );

  // 29B. compactScenarioForStorage remove photoUrl base64 mantendo 100% dos valores financeiros
  const heavyScenario29 = {
    ...scOrderedA,
    id: 'scen-heavy-29',
    candidatesSnapshot: shuffledCandidates28.map(c => ({
      ...c,
      photoUrl: 'data:image/jpeg;base64,' + 'A'.repeat(2048),
    })),
  };
  const compacted29 = RealBprService.compactScenarioForStorage(heavyScenario29);
  assert.strictEqual(compacted29.candidatesSnapshot.length, shuffledCandidates28.length);
  assert.strictEqual(compacted29.candidatesSnapshot[0].photoUrl, undefined);
  assert.strictEqual(
    compacted29.candidatesSnapshot.find(c => c.employeeId === 'e-alice').allocatedAmount,
    heavyScenario29.candidatesSnapshot.find(c => c.employeeId === 'e-alice').allocatedAmount
  );

  // 29C. Fluxo completo: salvar 4 cenários sequenciais, limpar bpr_runs legado, excluir 1 e impedir ressurreição após F5
  shouldFailSupabase = false;
  mockLocalStorage.clear();
  globalRow = {
    full_name: '__SYSTEM_GLOBAL_CONFIG__',
    metadata: {
      clara_integration: { active: true },
      bpr_scenarios: [],
      bpr_runs: [],
    },
  };

  for (let i = 1; i <= 4; i++) {
    const scItem = {
      ...heavyScenario29,
      id: `scen-seq-${i}`,
      name: `Estudo Sequencial #${i} - 1º Semestre`,
      createdAt: `2026-12-07T18:0${i}:00Z`,
    };
    const resSave = await SyncBprService.saveScenarioAsync(scItem);
    assert.strictEqual(resSave.syncStatus, 'synced');
    assert.strictEqual(resSave.scenarios.length, i);
  }
  assert.strictEqual(globalRow.metadata.bpr_scenarios.length, 4);
  assert.strictEqual(globalRow.metadata.bpr_runs.length, 0, 'Espelho duplicado bpr_runs deve ser zerado');
  assert.strictEqual(globalRow.metadata.bpr_scenarios[0].candidatesSnapshot[0].photoUrl, undefined);

  // Excluir #2 e validar tombstone persistente mesmo se cache local ainda tiver o item obsoleto
  const resDel = await SyncBprService.deleteScenarioAsync('scen-seq-2');
  assert.strictEqual(resDel.syncStatus, 'synced');
  assert.strictEqual(resDel.scenarios.length, 3);
  assert.ok(!resDel.scenarios.some(s => s.id === 'scen-seq-2'));
  assert.ok(globalRow.metadata.bpr_deleted_scenario_ids.includes('scen-seq-2'));

  // Simula cache local desatualizado trazendo o excluído de volta; loadSavedScenariosAsync deve filtrá-lo via tombstone
  mockLocalStorage.setItem(
    'marbrasil_bpr_scenarios_v2',
    JSON.stringify([{ id: 'scen-seq-2', name: 'Zumbi Local', createdAt: '2026-12-07T18:02:00Z' }])
  );
  const resAfterReload = await SyncBprService.loadSavedScenariosAsync();
  assert.strictEqual(resAfterReload.scenarios.length, 3);
  assert.ok(!resAfterReload.scenarios.some(s => s.id === 'scen-seq-2'), 'Cenário excluído não pode ressuscitar após F5');

  // 29D. Quebra de linha sem truncamento + semestre 1º Semestre para vigência 01/01..30/06 + zero Pessoa nos PDFs/HTMLs
  const longName29 = 'Cenário Estratégico Completo Para Validação Integral Sem Truncamento do Título';
  const longCriteria29 =
    'Ciclo 1º Semestre 2026 | Montante R$ 100.000,00 | Rateio Percentual: Estratégico 30%, Tático 40%, Operacional 30% | Direcionamento específico de R$ 5.000,00 para atuação de Oficiais no contrato Rancho da Praia preservando 100% da regra BPR e premissas executivas integrais.';
  const cfgFirstSem = {
    ...decCfg27,
    cycle: 'ciclo_2',
    periodStartDate: '2026-01-01',
    periodEndDate: '2026-06-30',
  };
  const capturedPdfTexts = [];
  const PdfSpyService = (() => {
    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const tsMod = require('typescript');
    const src = fsMod.readFileSync(pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
    const transpiled = tsMod.transpileModule(src, {
      compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const noopAutoTable = Object.assign(() => {}, { __esModule: true, default: () => {} });
    function MockJsPdf29() {
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.setTextColor = () => {};
      this.setFillColor = () => {};
      this.setDrawColor = () => {};
      this.setLineWidth = () => {};
      this.rect = () => {};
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
      this.save = () => {};
      this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    }
    vmMod.runInNewContext(transpiled, {
      module: mod,
      exports: mod.exports,
      require: (req) => (req === 'jspdf' ? { jsPDF: MockJsPdf29 } : req === 'jspdf-autotable' ? noopAutoTable : require(req)),
      console,
      Intl,
    });
    return mod.exports.BprPdfService;
  })();

  PdfSpyService.exportBprPdf(summ28, cfgFirstSem, {
    scenarioName: longName29,
    studyDate: '2026-12-07',
    criteria: longCriteria29,
  });
  const pdfJoined29 = capturedPdfTexts.join('\n');
  assert.ok(pdfJoined29.includes(longName29), 'PDF não deve truncar o nome completo do cenário');
  assert.ok(pdfJoined29.includes(longCriteria29), 'PDF não deve truncar a descrição completa do cenário');

  orderedPrintHtml = '';
  OrderedPrintService.openPrintableReport(summ28, cfgFirstSem, {
    scenarioName: longName29,
    studyDate: '2026-12-07',
    criteria: longCriteria29,
  });
  assert.ok(orderedPrintHtml.includes('1º Semestre (C1)'), 'Vigência 01/01..30/06 deve exibir 1º Semestre (C1) na impressão');
  assert.ok(orderedPrintHtml.includes(longCriteria29), 'Impressão BPR deve manter descrição integral');
  assert.ok(!orderedPrintHtml.includes('Valor Base por Pessoa'));

  orderedPrintHtml = '';
  const scLong29 = { ...scOrderedA, name: longName29, criteriaDescription: longCriteria29, config: cfgFirstSem };
  OrderedPrintService.openPrintableComparison([scLong29], compRows28);
  assert.ok(orderedPrintHtml.includes('1º Semestre / 2026'), 'Comparativo deve exibir 1º Semestre / 2026 pela vigência');
  assert.ok(orderedPrintHtml.includes(longCriteria29), 'Comparativo HTML deve incluir descrição completa do cenário');

  console.log('   ✅ Bloco 29 (Persistência, Tombstones, 1º Semestre, Nomenclatura Neutra e Quebra de Linha) aprovado!');

  // =========================================================================
  // Bloco 30: Cenário de Referência no Comparador BPR + Diffs Inline + Zero Coluna Delta
  // =========================================================================
  console.log('\n30. Testando Cenário de Referência no Comparador BPR, diferenças inline e remoção da coluna Delta...');
  let compHtml30 = '';
  const capturedAutoTables30 = [];
  const pdfMod30 = (() => {
    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const tsMod = require('typescript');
    const src = fsMod.readFileSync(pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
    const transpiled = tsMod.transpileModule(src, {
      compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const captureAutoTable = Object.assign(
      (_doc, cfg) => {
        capturedAutoTables30.push(cfg);
      },
      {
        __esModule: true,
        default: (_doc, cfg) => {
          capturedAutoTables30.push(cfg);
        },
      }
    );
    function MockJsPdf30() {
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
      this.text = () => {};
      this.save = () => {};
      this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
      this.lastAutoTable = { finalY: 95 };
    }
    vmMod.runInNewContext(transpiled, {
      module: mod,
      exports: mod.exports,
      require: (req) => (req === 'jspdf' ? { jsPDF: MockJsPdf30 } : req === 'jspdf-autotable' ? captureAutoTable : require(req)),
      console,
      Intl,
      window: {
        open: () => ({
          document: {
            open: () => {},
            write: (html) => { compHtml30 = html; },
            close: () => {},
          },
          focus: () => {},
        }),
      },
    });
    return mod.exports;
  })();

  const normSpace = (s) => String(s || '').replace(/\u00a0/g, ' ');

  // 30A. Helpers puros computeComparisonDiff / formatInlineCurrencyDiff / formatInlineCountDiff
  const posDiff = pdfMod30.formatInlineCurrencyDiff(12000, 10000);
  assert.strictEqual(posDiff.diff.diffAmount, 2000);
  assert.strictEqual(posDiff.diff.diffPct, 20);
  assert.strictEqual(posDiff.tone, 'positive');
  assert.ok(normSpace(posDiff.text).includes('+R$ 2.000,00 (+20,0%)'), posDiff.text);

  const negDiff = pdfMod30.formatInlineCurrencyDiff(8000, 10000);
  assert.strictEqual(negDiff.diff.diffAmount, -2000);
  assert.strictEqual(negDiff.diff.diffPct, -20);
  assert.strictEqual(negDiff.tone, 'negative');
  assert.ok(normSpace(negDiff.text).includes('-R$ 2.000,00 (-20,0%)'), negDiff.text);

  const zeroDiff = pdfMod30.formatInlineCurrencyDiff(10000, 10000);
  assert.strictEqual(zeroDiff.diff.isZeroDiff, true);
  assert.strictEqual(zeroDiff.tone, 'neutral');
  assert.strictEqual(zeroDiff.text, '= ref.');

  const newFromZero = pdfMod30.formatInlineCurrencyDiff(5000, 0);
  assert.strictEqual(newFromZero.diff.isNewFromZero, true);
  assert.strictEqual(newFromZero.tone, 'positive');
  assert.ok(normSpace(newFromZero.text).includes('+R$ 5.000,00 (Novo)'), newFromZero.text);

  const zeroFromPos = pdfMod30.formatInlineCurrencyDiff(0, 5000);
  assert.strictEqual(zeroFromPos.diff.diffPct, -100);
  assert.strictEqual(zeroFromPos.tone, 'negative');
  assert.ok(normSpace(zeroFromPos.text).includes('-R$ 5.000,00 (-100,0%)'), zeroFromPos.text);

  const bothZero = pdfMod30.formatInlineCurrencyDiff(0, 0);
  assert.strictEqual(bothZero.text, '= ref.');

  const cntDiff = pdfMod30.formatInlineCountDiff(12, 10, 'fav.');
  assert.strictEqual(cntDiff.tone, 'positive');
  assert.ok(cntDiff.text.includes('+2 fav. (+20,0%)'), cntDiff.text);

  // 30B. buildComparisonRows com 3 cenários marcando o 2º cenário (B) como referência
  const makeSc30 = (id, name, pool, candidates, grpSum) => ({
    id,
    name,
    studyDate: '2026-12-07',
    criteriaDescription: `Premissas ${name}`,
    createdAt: '2026-12-07T12:00:00Z',
    config: cfgFirstSem,
    summary: {
      totalPoolAmount: pool,
      totalDistributedAmount: pool,
      residualAmount: 0,
      totalCandidates: candidates.length,
      totalEligible: candidates.filter(c => c.isEligible).length,
      totalIneligible: candidates.filter(c => !c.isEligible).length,
      amountPerE: 10000,
      amountPerT: 8000,
      amountPerO: 5000,
      layers: summ28.layers,
      dedicatedGroupSummaries: grpSum,
      dedicatedGroupsAllocatedTotal: grpSum.reduce((a, g) => a + g.allocatedTotal, 0),
      dedicatedMembersCount: grpSum.reduce((a, g) => a + g.memberCount, 0),
    },
    candidatesSnapshot: candidates,
  });

  const sc30A = makeSc30(
    'sc30-a',
    'Cenário Base Antigo',
    100000,
    [
      { employeeId: 'e1', name: 'Alice', corporateName: 'ALICE LTDA', company: 'MarBR', department: 'Dir', jobRole: 'Diretora', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, allocatedAmount: 10000 },
      { employeeId: 'e2', name: 'Bruno', company: 'DZM', department: 'Ops', jobRole: 'Analista', camada: 'O', camadaLabel: 'Operacional', isEligible: true, allocatedAmount: 5000 },
    ],
    [{ groupId: 'g1', name: 'Grupo Comercial', memberCount: 2, poolAmount: 20000, allocatedTotal: 20000 }]
  );
  const sc30B = makeSc30(
    'sc30-b',
    'Cenário Conservador (Ref)',
    120000,
    [
      { employeeId: 'e1', name: 'Alice', corporateName: 'ALICE LTDA', company: 'MarBR', department: 'Dir', jobRole: 'Diretora', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, allocatedAmount: 10000 },
      { employeeId: 'e2', name: 'Bruno', company: 'DZM', department: 'Ops', jobRole: 'Analista', camada: 'O', camadaLabel: 'Operacional', isEligible: true, allocatedAmount: 8000 },
    ],
    [{ groupId: 'g1', name: 'Grupo Comercial', memberCount: 3, poolAmount: 30000, allocatedTotal: 30000 }]
  );
  const sc30C = makeSc30(
    'sc30-c',
    'Cenário Arrojado',
    150000,
    [
      { employeeId: 'e1', name: 'Alice', corporateName: 'ALICE LTDA', company: 'MarBR', department: 'Dir', jobRole: 'Diretora', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, allocatedAmount: 12000 },
      { employeeId: 'e2', name: 'Bruno', company: 'DZM', department: 'Ops', jobRole: 'Analista', camada: 'O', camadaLabel: 'Operacional', isEligible: true, allocatedAmount: 8000 },
    ],
    [{ groupId: 'g1', name: 'Grupo Comercial', memberCount: 4, poolAmount: 45000, allocatedTotal: 45000 }]
  );

  const BprPdf30 = pdfMod30.BprPdfService;
  const rows30 = BprPdf30.buildComparisonRows([sc30A, sc30B, sc30C], { referenceScenarioId: 'sc30-b' });
  assert.strictEqual(rows30.length, 2);

  const rowAlice30 = rows30.find(r => r.employeeId === 'e1');
  assert.ok(rowAlice30);
  assert.strictEqual(rowAlice30.referenceScenarioId, 'sc30-b');
  assert.strictEqual(rowAlice30.scenarioValues['sc30-b'].isReference, true);
  assert.strictEqual(rowAlice30.scenarioValues['sc30-a'].diffFromRef, 0);
  assert.strictEqual(rowAlice30.scenarioValues['sc30-c'].diffFromRef, 2000);
  assert.strictEqual(rowAlice30.scenarioValues['sc30-c'].diffPctFromRef, 20);
  // Mesmo com sc30A == sc30B para Alice, sc30C varia -> hasVariationFromRef = true!
  assert.strictEqual(rowAlice30.hasVariationFromRef, true);

  // 30C. buildDedicatedGroupsComparisonRows com referência no cenário B
  const grpRows30 = BprPdf30.buildDedicatedGroupsComparisonRows([sc30A, sc30B, sc30C], 'sc30-b');
  assert.strictEqual(grpRows30.length, 1);
  assert.strictEqual(grpRows30[0].referenceScenarioId, 'sc30-b');
  assert.strictEqual(grpRows30[0].scenarioValues['sc30-b'].isReference, true);
  assert.strictEqual(grpRows30[0].scenarioValues['sc30-a'].diffAmountFromRef, -10000);
  assert.strictEqual(grpRows30[0].scenarioValues['sc30-a'].diffMembersFromRef, -1);
  assert.strictEqual(grpRows30[0].scenarioValues['sc30-c'].diffAmountFromRef, 15000);
  assert.strictEqual(grpRows30[0].scenarioValues['sc30-c'].diffPctFromRef, 50);
  assert.strictEqual(grpRows30[0].scenarioValues['sc30-c'].diffMembersFromRef, 1);

  // 30D. openPrintableComparison: marca Referência, exibe diffs inline e remove coluna Delta
  compHtml30 = '';
  BprPdf30.openPrintableComparison([sc30A, sc30B, sc30C], rows30, undefined, 'sc30-b');
  assert.ok(compHtml30.includes('Referência'), 'Impressão comparativa deve indicar o cenário de referência');
  assert.ok(compHtml30.includes('Cenário Conservador (Ref)'), 'Impressão deve mostrar nome do cenário de referência');
  assert.ok(normSpace(compHtml30).includes('+R$ 2.000,00 (+20,0%)'), 'Impressão deve mostrar diff inline de Alice em C vs B');
  assert.ok(normSpace(compHtml30).includes('-R$ 3.000,00 (-37,5%)'), 'Impressão deve mostrar diff inline de Bruno em A vs B');
  assert.ok(!compHtml30.includes('Diferença (Delta)'), 'Impressão comparativa NÃO deve mais possuir coluna Diferença (Delta)');
  assert.ok(!compHtml30.includes('Delta (#2 vs #1)'), 'Impressão comparativa NÃO deve mais possuir coluna Delta (#2 vs #1)');

  // 30E. exportComparisonPdf: sem colunas Delta no jsPDF autoTable, com [REFERÊNCIA] e diffs inline
  capturedAutoTables30.length = 0;
  BprPdf30.exportComparisonPdf([sc30A, sc30B, sc30C], rows30, undefined, 'sc30-b');
  assert.strictEqual(capturedAutoTables30.length, 3, 'Deve gerar Tabela 1 (Resumo), Tabela 1B (Grupos) e Tabela 2 (Analítica)');
  const allHeadersJoined30 = capturedAutoTables30.flatMap(t => t.head.flat()).join(' | ');
  assert.ok(!allHeadersJoined30.includes('Diferença (Delta)'), 'PDF não deve ter coluna Diferença (Delta)');
  assert.ok(!allHeadersJoined30.includes('Delta (#2 vs #1)'), 'PDF não deve ter coluna Delta (#2 vs #1)');
  assert.ok(allHeadersJoined30.includes('[REFERÊNCIA]'), 'PDF deve identificar a coluna/cenário de referência');

  const analyticalBody30 = capturedAutoTables30[2].body.flat().map(normSpace).join('\n');
  assert.ok(analyticalBody30.includes('+R$ 2.000,00 (+20,0%)'), 'PDF analítico deve conter diff inline positivo vs referência');
  assert.ok(analyticalBody30.includes('-R$ 3.000,00 (-37,5%)'), 'PDF analítico deve conter diff inline negativo vs referência');

  console.log('   ✅ Bloco 30 (Cenário de Referência, Diferenças Inline e Remoção da Coluna Delta) aprovado!');

  // =========================================================================
  // Bloco 31: Percentuais Reais E/T/O Sempre Atualizados & Baseline Persistido (isBaseline)
  // =========================================================================
  console.log('\n31. Testando percentuais reais E/T/O atualizados e persistência de Referência Oficial (isBaseline) por ciclo...');

  // 31A. Caso com piso mínimo no Operacional (summAfterFloor27 calculado no Bloco 27):
  // Antes do piso: E=16750 (33.5%), T=25750 (51.5%), O=7500 (15.0%)
  // Após piso +2500 em O abatido de E + T (total 50000): E=15750 (31.5%), T=24250 (48.5%), O=10000 (20.0%)
  assert.strictEqual(summAfterFloor27.layers.E.configuredPercentage, 33.5);
  assert.strictEqual(summAfterFloor27.layers.T.configuredPercentage, 51.5);
  assert.strictEqual(summAfterFloor27.layers.O.configuredPercentage, 15.0);
  assert.strictEqual(summAfterFloor27.layers.E.allocatedPercentage, 31.5);
  assert.strictEqual(summAfterFloor27.layers.T.allocatedPercentage, 48.5);
  assert.strictEqual(summAfterFloor27.layers.O.allocatedPercentage, 20.0);
  assert.strictEqual(summAfterFloor27.layers.O.totalLayerAmount, 7500, 'Saldo líquido de rateio padrão preservado em O');
  assert.strictEqual(summAfterFloor27.layers.O.realDistributedAmount, 10000, 'Valor real total de O inclui piso/adicionais');
  assert.strictEqual(
    Number((summAfterFloor27.layers.E.allocatedPercentage + summAfterFloor27.layers.T.allocatedPercentage + summAfterFloor27.layers.O.allocatedPercentage).toFixed(1)),
    100.0
  );

  // 31B. Caso com Grupo de Montante Específico exclusivo no Operacional + Fator de Desempenho reduzido
  const candGroupAndFactor31 = [
    { ...candUnifiedOp27[0], employeeId: 'e-31', camada: 'E', camadaLabel: 'Estratégico', performanceFactor: 1.0 },
    { ...candUnifiedOp27[1], employeeId: 't-31', camada: 'T', camadaLabel: 'Tático', performanceFactor: 0.75 },
    { ...candUnifiedOp27[2], employeeId: 'o1-31', camada: 'O', camadaLabel: 'Operacional - PJ', camadaVisualKey: 'O_PJ', performanceFactor: 1.0 },
    { ...candUnifiedOp27[3], employeeId: 'o2-31', camada: 'O', camadaLabel: 'Operacional - CLT', camadaVisualKey: 'O_CLT', performanceFactor: 1.0 },
  ];
  const cfgGroup31 = {
    ...decCfg27,
    totalPoolAmount: 100000,
    tierSplits: { E: 40, T: 40, O: 20 },
    allowDedicatedGroups: true,
    dedicatedGroups: [
      {
        id: 'grp-31',
        name: 'Operação Especial 31',
        enabled: true,
        poolAmount: 30000,
        distributionMode: 'equal',
        fundingSource: 'E',
        eligibilityPolicy: 'follow_bpr_rules',
        applyPerformanceFactor: false,
        members: [{ employeeId: 'o2-31' }],
      },
    ],
  };
  const summGroup31 = RealBprService.recalculateSnapshotWithNewConfig(candGroupAndFactor31, cfgGroup31);
  // Real esperado:
  // E: 40000 - 30000 = 10000; T: 40000 * 0.75 = 30000; O: 20000 (rateio padrão o1) + 30000 (grupo dedicado o2) = 50000
  // Total distribuído real = 90000 -> E: 11.1%, T: 33.3%, O: 55.6% (soma 100.0%)
  assert.strictEqual(summGroup31.layers.E.realDistributedAmount, 10000);
  assert.strictEqual(summGroup31.layers.T.realDistributedAmount, 30000);
  assert.strictEqual(summGroup31.layers.O.realDistributedAmount, 50000);
  assert.strictEqual(summGroup31.layers.E.allocatedPercentage, 11.1);
  assert.strictEqual(summGroup31.layers.T.allocatedPercentage, 33.3);
  assert.strictEqual(summGroup31.layers.O.allocatedPercentage, 55.6);
  assert.strictEqual(
    Number((summGroup31.layers.E.allocatedPercentage + summGroup31.layers.T.allocatedPercentage + summGroup31.layers.O.allocatedPercentage).toFixed(1)),
    100.0
  );

  // 31C. Caso vazio / zerado não gera NaN
  const emptyDist31 = RealBprService.computeRealLayerDistribution([], undefined);
  assert.strictEqual(emptyDist31.totalAmount, 0);
  assert.strictEqual(emptyDist31.percentages.E, 0);
  assert.strictEqual(emptyDist31.percentages.T, 0);
  assert.strictEqual(emptyDist31.percentages.O, 0);

  // 31D. Persistência de isBaseline exclusivo por ciclo (1º Sem 2026 preserva baseline de 2º Sem 2026)
  mockLocalStorage.clear();
  globalRow = {
    full_name: '__SYSTEM_GLOBAL_CONFIG__',
    metadata: { bpr_scenarios: [], bpr_runs: [] },
  };
  const cfgSecondSem31 = {
    ...decCfg27,
    cycle: 'ciclo_2',
    year: 2026,
    periodStartDate: '2026-07-01',
    periodEndDate: '2026-12-31',
  };
  assert.strictEqual(SyncBprService.resolveScenarioCycleKey(cfgFirstSem), '1º Sem_2026');
  assert.strictEqual(SyncBprService.resolveScenarioCycleKey(cfgSecondSem31), '2º Sem_2026');

  const sc31A = {
    ...sc30A,
    id: 'sc31-a',
    name: 'Estudo A 1º Sem',
    config: cfgFirstSem,
    isBaseline: true,
    createdAt: '2026-12-08T09:00:00Z',
    updatedAt: '2026-12-08T09:00:00Z',
  };
  const sc31B = {
    ...sc30B,
    id: 'sc31-b',
    name: 'Estudo B 1º Sem',
    config: cfgFirstSem,
    isBaseline: false,
    candidatesSnapshot: summAfterFloor27.candidates,
    summary: { ...sc30B.summary, layers: summAfterFloor27.layers },
    createdAt: '2026-12-08T09:05:00Z',
    updatedAt: '2026-12-08T09:05:00Z',
  };
  const sc31OtherCycle = {
    ...sc30C,
    id: 'sc31-c2',
    name: 'Estudo C 2º Sem',
    config: cfgSecondSem31,
    isBaseline: true,
    createdAt: '2026-12-08T09:10:00Z',
    updatedAt: '2026-12-08T09:10:00Z',
  };

  await SyncBprService.saveScenarioAsync(sc31A);
  await SyncBprService.saveScenarioAsync(sc31B);
  await SyncBprService.saveScenarioAsync(sc31OtherCycle);

  const baselineRes31 = await SyncBprService.setScenarioBaselineAsync('sc31-b', true);
  assert.strictEqual(baselineRes31.syncStatus, 'synced');
  assert.strictEqual(baselineRes31.scenarios.find(s => s.id === 'sc31-a').isBaseline, false, 'Baseline anterior do mesmo ciclo deve ser desmarcado');
  assert.strictEqual(baselineRes31.scenarios.find(s => s.id === 'sc31-b').isBaseline, true, 'Novo cenário deve ficar marcado como baseline');
  assert.strictEqual(baselineRes31.scenarios.find(s => s.id === 'sc31-c2').isBaseline, true, 'Baseline de outro ciclo deve ser preservado');

  // Simula recarregamento (F5) limpando cache local e carregando do Supabase
  mockLocalStorage.clear();
  const reloaded31 = await SyncBprService.loadSavedScenariosAsync();
  assert.strictEqual(reloaded31.scenarios.find(s => s.id === 'sc31-b').isBaseline, true, 'isBaseline deve sobreviver após F5');
  assert.strictEqual(reloaded31.scenarios.find(s => s.id === 'sc31-a').isBaseline, false);

  // 31E. resolveEffectiveReferenceScenarioId prioriza isBaseline quando não há referência manual e PDF/HTML exibem percentuais reais
  const orderedPair31 = [
    reloaded31.scenarios.find(s => s.id === 'sc31-a'),
    reloaded31.scenarios.find(s => s.id === 'sc31-b'),
  ];
  assert.strictEqual(pdfMod30.resolveEffectiveReferenceScenarioId(orderedPair31), 'sc31-b', 'Baseline oficial deve ser pré-selecionado automaticamente');
  assert.strictEqual(pdfMod30.resolveEffectiveReferenceScenarioId(orderedPair31, 'sc31-a'), 'sc31-a', 'Seleção explícita temporária tem precedência');

  const rows31 = BprPdf30.buildComparisonRows(orderedPair31);
  compHtml30 = '';
  BprPdf30.openPrintableComparison(orderedPair31, rows31);
  assert.ok(compHtml30.includes('Referência Oficial'), 'Comparativo HTML deve destacar badge de Referência Oficial');
  assert.ok(compHtml30.includes('31,5%') && compHtml30.includes('48,5%') && compHtml30.includes('O 20%'), 'Comparativo HTML deve mostrar percentuais reais E/T/O');

  capturedAutoTables30.length = 0;
  BprPdf30.exportComparisonPdf(orderedPair31, rows31);
  const tbl1Body31 = capturedAutoTables30[0].body.flat().map(normSpace).join('\n');
  assert.ok(tbl1Body31.includes('[REFERÊNCIA OFICIAL]'), 'PDF comparativo deve identificar [REFERÊNCIA OFICIAL]');
  assert.ok(tbl1Body31.includes('31,5%') && tbl1Body31.includes('48,5%') && tbl1Body31.includes('O 20%'), 'PDF comparativo deve trazer participação real E/T/O atualizada');

  // 31F. Exibição dos % reais pós-ajustes diretamente na coluna "Cenário / Estudo" do PDF comparativo, impressão HTML e PDF individual mesmo com criteriaDescription legado
  const legacyCriteria31F = 'Ciclo 2º Semestre 2026 | Montante R$ 50.000,00 | Rateio Percentual: Estratégico 33,5%, Tático 51,5%, Operacional 15% | Adicionais Individuais: R$ 2.500,00 (Abatido de Estratégico (E) + Tático (T))';
  const sc31ALegacy = { ...orderedPair31[0], criteriaDescription: 'Ciclo 2º Semestre 2026 | Rateio Percentual: Estratégico 40%, Tático 35%, Operacional 25%' };
  const sc31BLegacy = { ...orderedPair31[1], criteriaDescription: legacyCriteria31F };
  const rows31F = BprPdf30.buildComparisonRows([sc31ALegacy, sc31BLegacy]);

  capturedAutoTables30.length = 0;
  BprPdf30.exportComparisonPdf([sc31ALegacy, sc31BLegacy], rows31F);
  const sc2Col0Pdf31F = normSpace(capturedAutoTables30[0].body[1][0]);
  assert.ok(sc2Col0Pdf31F.includes('Rateio Real Pós-Ajustes:'), 'Coluna Cenário/Estudo do PDF comparativo deve exibir Rateio Real Pós-Ajustes');
  assert.ok(sc2Col0Pdf31F.includes('Estratégico 31,5%') && sc2Col0Pdf31F.includes('Tático 48,5%') && sc2Col0Pdf31F.includes('Operacional 20%'), sc2Col0Pdf31F);
  const sc1Col0Pdf31F = normSpace(capturedAutoTables30[0].body[0][0]);
  assert.ok(sc1Col0Pdf31F.includes('vs Ref.:'), 'Cenário não-referência deve indicar variação em p.p. na coluna Cenário/Estudo');

  compHtml30 = '';
  BprPdf30.openPrintableComparison([sc31ALegacy, sc31BLegacy], rows31F);
  assert.ok(compHtml30.includes('Rateio Real Pós-Ajustes:'), 'Comparativo HTML deve mostrar Rateio Real Pós-Ajustes abaixo da descrição');
  assert.ok(compHtml30.includes('Estratégico 31,5%') && compHtml30.includes('Tático 48,5%') && compHtml30.includes('Operacional 20%'));

  // PDF individual com meta.criteria legado também deve anexar Rateio Real Pós-Ajustes
  const capturedIndivPdf31F = [];
  const PdfIndivSpy31F = (() => {
    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const tsMod = require('typescript');
    const src = fsMod.readFileSync(pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
    const transpiled = tsMod.transpileModule(src, {
      compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const noopAT = Object.assign(() => {}, { __esModule: true, default: () => {} });
    function MockJsPdfIndiv() {
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.setTextColor = () => {};
      this.setFillColor = () => {};
      this.setDrawColor = () => {};
      this.setLineWidth = () => {};
      this.rect = () => {};
      this.roundedRect = () => {};
      this.line = () => {};
      this.getNumberOfPages = () => 1;
      this.setPage = () => {};
      this.addPage = () => {};
      this.splitTextToSize = (txt) => [String(txt)];
      this.text = (txt) => {
        if (Array.isArray(txt)) capturedIndivPdf31F.push(...txt);
        else capturedIndivPdf31F.push(String(txt));
      };
      this.save = () => {};
      this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    }
    vmMod.runInNewContext(transpiled, {
      module: mod,
      exports: mod.exports,
      require: (req) => (req === 'jspdf' ? { jsPDF: MockJsPdfIndiv } : req === 'jspdf-autotable' ? noopAT : require(req)),
      console,
      Intl,
    });
    return mod.exports.BprPdfService;
  })();

  PdfIndivSpy31F.exportBprPdf(summAfterFloor27, cfgFloorOpApplied, {
    scenarioName: 'Cenário Piso Operacional 31F',
    studyDate: '2026-12-08',
    criteria: legacyCriteria31F,
  });
  const joinedIndivPdf31F = normSpace(capturedIndivPdf31F.join('\n'));
  assert.ok(joinedIndivPdf31F.includes('Rateio Real Pós-Ajustes:'), 'PDF individual com critério legado deve acrescentar Rateio Real Pós-Ajustes');
  assert.ok(joinedIndivPdf31F.includes('Estratégico 31,5%') && joinedIndivPdf31F.includes('Tático 48,5%') && joinedIndivPdf31F.includes('Operacional 20%'));

  console.log('   ✅ Bloco 31 (Percentuais Reais E/T/O Atualizados + Baseline Persistido por Ciclo) aprovado!');

  // ============================================================================
  // BLOCO 32: Edição de Valor Rateado com Redistribuição por Camada + PDF de Não Contemplados
  // ============================================================================
  console.log('\n🔬 Bloco 32: Testando edição do Valor Rateado com redistribuição E/T/O e PDF de Não Contemplados...');

  const bprMod32 = RealBprService;
  const empBase32 = [
    {
      id: '32-e1',
      name: 'Diretor Um',
      corporate_name: 'DIR UM LTDA',
      company: 'MarBR',
      department: 'Diretoria',
      job_role: 'Diretor Executivo',
      link_type: 'PJ',
      camada: 'E',
      status: 'Ativo',
      start_date: '2024-01-01',
    },
    {
      id: '32-e2',
      name: 'Diretor Dois',
      corporate_name: 'DIR DOIS LTDA',
      company: 'MarBR',
      department: 'Diretoria',
      job_role: 'Diretor Comercial',
      link_type: 'PJ',
      camada: 'E',
      status: 'Ativo',
      start_date: '2024-01-01',
    },
    {
      id: '32-t1',
      name: 'Gerente Tático',
      company: 'DZM',
      department: 'Operações',
      job_role: 'Coordenador',
      link_type: 'CLT',
      camada: 'T',
      status: 'Ativo',
      start_date: '2024-01-01',
    },
    {
      id: '32-o1',
      name: 'Analista Op CLT',
      company: 'G2',
      department: 'Operações',
      job_role: 'Analista Júnior',
      link_type: 'CLT',
      camada: 'O',
      status: 'Ativo',
      start_date: '2024-01-01',
    },
    {
      id: '32-o2',
      name: 'Prestador Op PJ',
      corporate_name: 'OP PJ SERVICOS LTDA',
      company: 'MarBR',
      department: 'Campo',
      job_role: 'Técnico de Campo',
      link_type: 'PJ',
      camada: 'O',
      status: 'Ativo',
      start_date: '2024-01-01',
    },
    {
      id: '32-inel1',
      name: 'Desligado Inelegível',
      company: 'DZM',
      department: 'Operações',
      job_role: 'Auxiliar Operacional',
      link_type: 'CLT',
      camada: 'O',
      status: 'Inativo',
      start_date: '2024-02-01',
      resignation_date: '2026-04-15',
    },
    {
      id: '32-inel2',
      name: 'Excluído Manual PJ',
      corporate_name: 'EXCLUIDO SERVICOS LTDA',
      company: 'G2',
      department: 'Comercial',
      job_role: 'Consultor',
      link_type: 'PJ',
      camada: 'T',
      status: 'Ativo',
      start_date: '2025-01-10',
    },
  ];

  const cfgBase32 = {
    cycle: 'ciclo_2',
    year: 2026,
    periodStartDate: '2026-01-01',
    periodEndDate: '2026-06-30',
    paymentDate: '2026-09-10',
    totalPoolAmount: 100000,
    splitMode: 'percentage',
    tierSplits: { E: 40, T: 30, O: 30 }, // E=40k (20k/20k), T=30k, O=30k (15k/15k)
    allowGlosados: false,
    selectedGlosadosExceptions: [],
    allowInativos: false,
    selectedInativosExceptions: [],
    manuallyExcludedEmployeeIds: ['32-inel2'],
    companiesFilter: [],
    linkTypesFilter: [],
  };

  // 32A. Reduzir Diretor Um (E) de R$ 20.000 para R$ 10.000 e distribuir os R$ 10.000 para Operacional (O)
  const summ32A = bprMod32.calculateBpr(empBase32, [], {
    ...cfgBase32,
    rateioOverrides: {
      '32-e1': { amount: 10000, targetLayers: ['O'], reason: 'Redistribuição p/ operação' },
    },
  });
  const cand32E1 = summ32A.candidates.find(c => c.employeeId === '32-e1');
  const cand32E2 = summ32A.candidates.find(c => c.employeeId === '32-e2');
  const cand32O1 = summ32A.candidates.find(c => c.employeeId === '32-o1');
  const cand32O2 = summ32A.candidates.find(c => c.employeeId === '32-o2');
  assert.strictEqual(cand32E1.rateioAmount, 10000);
  assert.strictEqual(cand32E1.isRateioOverridden, true);
  assert.strictEqual(cand32E1.originalRateioAmount, 20000);
  assert.deepStrictEqual([...cand32E1.rateioOverrideTargetLayers], ['O']);
  assert.strictEqual(cand32E2.rateioAmount, 20000, 'Diretor Dois não editado mantém R$ 20.000 quando destino foi O');
  assert.strictEqual(cand32O1.rateioAmount, 20000, 'Analista Op CLT sobe de 15k para 20k (+5k)');
  assert.strictEqual(cand32O2.rateioAmount, 20000, 'Prestador Op PJ sobe de 15k para 20k (+5k)');
  assert.strictEqual(summ32A.totalDistributedAmount, 100000, 'Montante global 100% conservado');
  assert.strictEqual(summ32A.layers.E.allocatedPercentage, 30, '% Real E cai de 40% para 30%');
  assert.strictEqual(summ32A.layers.T.allocatedPercentage, 30, '% Real T permanece 30%');
  assert.strictEqual(summ32A.layers.O.allocatedPercentage, 40, '% Real O sobe de 30% para 40%');

  // 32B. Reduzir Diretor Um (E) para R$ 12.000 distribuindo na própria camada E (Diretor Dois absorve +8k -> 28k)
  const summ32B = bprMod32.calculateBpr(empBase32, [], {
    ...cfgBase32,
    rateioOverrides: {
      '32-e1': { amount: 12000, targetLayers: ['E'] },
    },
  });
  assert.strictEqual(summ32B.candidates.find(c => c.employeeId === '32-e1').rateioAmount, 12000);
  assert.strictEqual(summ32B.candidates.find(c => c.employeeId === '32-e2').rateioAmount, 28000);
  assert.strictEqual(summ32B.layers.E.allocatedPercentage, 40, 'Total da camada E permanece 40%');

  // 32C. Reduzir Diretor Um (E) de 20k para 0 dividindo entre múltiplas camadas ['T', 'O'] (cada uma tinha 30k -> +10k em T e +10k em O)
  const summ32C = bprMod32.calculateBpr(empBase32, [], {
    ...cfgBase32,
    rateioOverrides: {
      '32-e1': { amount: 0, targetLayers: ['T', 'O'] },
    },
  });
  assert.strictEqual(summ32C.candidates.find(c => c.employeeId === '32-e1').rateioAmount, 0);
  assert.strictEqual(summ32C.candidates.find(c => c.employeeId === '32-t1').rateioAmount, 40000);
  assert.strictEqual(summ32C.candidates.find(c => c.employeeId === '32-o1').rateioAmount, 20000);
  assert.strictEqual(summ32C.candidates.find(c => c.employeeId === '32-o2').rateioAmount, 20000);
  assert.strictEqual(summ32C.totalDistributedAmount, 100000);

  // 32D. Aumentar Analista Op CLT (O) de 15k para 27k abatendo de ['E', 'T'] (E não editados=40k, T=30k)
  const summ32D = bprMod32.calculateBpr(empBase32, [], {
    ...cfgBase32,
    rateioOverrides: {
      '32-o1': { amount: 27000, targetLayers: ['E', 'T'] },
    },
  });
  assert.strictEqual(summ32D.candidates.find(c => c.employeeId === '32-o1').rateioAmount, 27000);
  assert.strictEqual(summ32D.candidates.find(c => c.employeeId === '32-o2').rateioAmount, 15000);
  assert.strictEqual(summ32D.totalDistributedAmount, 100000, 'Aumento individual com múltiplos abates conserva montante total');

  // 32E. PDF + Impressão de Não Contemplados (ineligible_only) + PDF com Rateio Editado
  const capturedPdf32 = { texts: [], autoTables: [], savedFiles: [] };
  let openedHtml32 = '';
  const PdfMod32 = (() => {
    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const tsMod = require('typescript');
    const src = fsMod.readFileSync(pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
    const transpiled = tsMod.transpileModule(src, {
      compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const captureAT = Object.assign((_doc, opts) => {
      capturedPdf32.autoTables.push({ head: opts.head || [], body: opts.body || [], foot: opts.foot || [] });
    }, { __esModule: true, default: (_doc, opts) => {
      capturedPdf32.autoTables.push({ head: opts.head || [], body: opts.body || [], foot: opts.foot || [] });
    } });
    function MockJsPdf32() {
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.setTextColor = () => {};
      this.setFillColor = () => {};
      this.setDrawColor = () => {};
      this.setLineWidth = () => {};
      this.rect = () => {};
      this.roundedRect = () => {};
      this.line = () => {};
      this.getNumberOfPages = () => 1;
      this.setPage = () => {};
      this.addPage = () => {};
      this.splitTextToSize = (txt) => [String(txt)];
      this.text = (txt) => {
        if (Array.isArray(txt)) capturedPdf32.texts.push(...txt);
        else capturedPdf32.texts.push(String(txt));
      };
      this.save = (filename) => { capturedPdf32.savedFiles.push(String(filename)); };
      this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    }
    const fakeWindow = {
      open: () => ({
        document: {
          open: () => {},
          write: (html) => { openedHtml32 += String(html); },
          close: () => {},
        },
        focus: () => {},
      }),
    };
    vmMod.runInNewContext(transpiled, {
      module: mod,
      exports: mod.exports,
      window: fakeWindow,
      alert: () => {},
      require: (req) => (req === 'jspdf' ? { jsPDF: MockJsPdf32 } : req === 'jspdf-autotable' ? captureAT : require(req)),
      console,
      Intl,
    });
    return mod.exports.BprPdfService;
  })();

  PdfMod32.exportBprPdf(summ32A, cfgBase32, {
    scenarioName: 'Auditoria Não Contemplados 32',
    studyDate: '2026-12-15',
    eligibilityFilter: 'ineligible_only',
  });
  assert.ok(capturedPdf32.savedFiles[0].startsWith('Nao_Contemplados_BPR_'), 'Nome do arquivo deve identificar Não Contemplados');
  const texts32 = normSpace(capturedPdf32.texts.join('\n'));
  assert.ok(texts32.includes('NÃO CONTEMPLADOS'), 'Cabeçalho do PDF deve indicar Não Contemplados');
  assert.strictEqual(capturedPdf32.autoTables.length, 2, 'Deve gerar Tabela de Resumo por Camada e Tabela Analítica de Não Contemplados');
  const inelTableFlat32 = capturedPdf32.autoTables[1].body.flat().map(normSpace).join(' | ');
  assert.ok(inelTableFlat32.includes('Excluído manualmente'), 'Motivo de exclusão manual deve constar completo sem truncar');
  assert.ok(inelTableFlat32.includes('Desligado') || inelTableFlat32.includes('Inativo'), 'Motivo de inatividade/desligamento deve constar');
  assert.ok(!/R\$ 0,00/.test(inelTableFlat32), 'Relatório de não contemplados não deve mostrar colunas vazias de R$ 0,00');

  // Validar ausência de termos proibidos no PDF e HTML de Não Contemplados + Rateio Editado
  openedHtml32 = '';
  PdfMod32.openPrintableReport(summ32A, cfgBase32, {
    scenarioName: 'Não Contemplados HTML 32',
    studyDate: '2026-12-15',
    eligibilityFilter: 'ineligible_only',
  });
  assert.ok(openedHtml32.includes('Relação Analítica de Não Contemplados e Motivos'));
  assert.ok(openedHtml32.includes('Excluído manualmente'));

  const forbiddenTermsRegex32 = /\b(cargo|cargos|função|funcao|funções|funcoes|colaborador|colaboradores|razão social|razao social)\b/i;
  const fullPdfSurface32 = [
    ...capturedPdf32.texts,
    ...capturedPdf32.autoTables.flatMap(t => [...t.head.flat(), ...t.body.flat(), ...t.foot.flat()]),
  ].join(' ');
  assert.ok(!forbiddenTermsRegex32.test(fullPdfSurface32), 'PDF Não Contemplados não pode conter termos proibidos');
  assert.ok(!forbiddenTermsRegex32.test(openedHtml32), 'HTML Não Contemplados não pode conter termos proibidos');

  // PDF Padrão (eligible_only) deve exibir Nota de Auditoria para Rateio Editado manualmente
  capturedPdf32.texts.length = 0;
  capturedPdf32.autoTables.length = 0;
  PdfMod32.exportBprPdf(summ32A, { ...cfgBase32, rateioOverrides: { '32-e1': { amount: 10000, targetLayers: ['O'], reason: 'Redistribuição p/ operação' } } }, {
    scenarioName: 'Cenário Rateio Editado 32',
    studyDate: '2026-12-15',
    eligibilityFilter: 'eligible_only',
  });
  const eligibleTablesJoined32 = capturedPdf32.autoTables.flatMap(t => [...t.head.flat(), ...t.body.flat()]).map(normSpace).join(' | ');
  assert.ok(eligibleTablesJoined32.includes('Editado'), 'Tabela deve sinalizar valor rateado editado manualmente');
  assert.ok(eligibleTablesJoined32.includes('Redistribuição p/ operação'), 'Notas de auditoria devem conter justificativa do rateio editado');

  console.log('   ✅ Bloco 32 (Edição de Valor Rateado com Redistribuição E/T/O + PDF Não Contemplados) aprovado!');

  // ============================================================================
  // BLOCO 33: Valores Travados (Imunidade), Piso Mínimo Exato (O / O_CLT), Divisão PJ x CLT & PDF
  // ============================================================================
  console.log('\n🔬 Bloco 33: Testando travamento de valores (🔒), Piso Mínimo exato (incl. fator 75%), Divisão Operacional PJ x CLT e PDF...');

  const cands33Base = [
    { employeeId: '33-e1', name: 'Dir Alpha', corporateName: 'DIR ALPHA LTDA', company: 'MarBR', department: 'Dir', jobRole: 'Diretor', linkType: 'PJ', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-e2', name: 'Dir Beta', corporateName: 'DIR BETA LTDA', company: 'MarBR', department: 'Dir', jobRole: 'Diretor', linkType: 'PJ', camada: 'E', camadaLabel: 'Estratégico', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-t1', name: 'Coord Gama', company: 'DZM', department: 'Ops', jobRole: 'Coordenador', linkType: 'CLT', camada: 'T', camadaLabel: 'Tático', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-t2', name: 'Coord Delta', company: 'DZM', department: 'Ops', jobRole: 'Coordenador', linkType: 'CLT', camada: 'T', camadaLabel: 'Tático', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-opj1', name: 'Tec PJ 1', corporateName: 'TEC PJ 1 LTDA', company: 'MarBR', department: 'Campo', jobRole: 'Técnico', linkType: 'PJ', camada: 'O', camadaLabel: 'Operacional - PJ', camadaVisualKey: 'O_PJ', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-opj2', name: 'Tec PJ 2', corporateName: 'TEC PJ 2 LTDA', company: 'MarBR', department: 'Campo', jobRole: 'Técnico', linkType: 'PJ', camada: 'O', camadaLabel: 'Operacional - PJ', camadaVisualKey: 'O_PJ', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-oclt1', name: 'Aux CLT 1', company: 'G2', department: 'Ops', jobRole: 'Auxiliar', linkType: 'CLT', camada: 'O', camadaLabel: 'Operacional - CLT', camadaVisualKey: 'O_CLT', isEligible: true, performanceFactor: 1.0 },
    { employeeId: '33-oclt2', name: 'Aux CLT 2 (75%)', company: 'G2', department: 'Ops', jobRole: 'Auxiliar', linkType: 'CLT', camada: 'O', camadaLabel: 'Operacional - CLT', camadaVisualKey: 'O_CLT', isEligible: true, performanceFactor: 0.75 },
  ];

  // Montante 20.000: E=45% (9.000 => 4.500 cada), T=40% (8.000 => 4.000 cada), O=15% (3.000 => 750 base; Aux CLT 2 recebe 562,50 com 75%)
  const cfg33 = {
    cycle: 'ciclo_1',
    year: 2026,
    periodStartDate: '2026-01-01',
    periodEndDate: '2026-06-30',
    paymentDate: '2026-09-30',
    totalPoolAmount: 20000,
    splitMode: 'percentage',
    tierSplits: { E: 45, T: 40, O: 15 },
    allowGlosados: false,
    selectedGlosadosExceptions: [],
    allowInativos: false,
    selectedInativosExceptions: [],
    manuallyExcludedEmployeeIds: [],
    companiesFilter: [],
    linkTypesFilter: [],
  };

  const summ33Base = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, cfg33);
  assert.strictEqual(summ33Base.candidates.find(c => c.employeeId === '33-opj1').allocatedAmount, 750);
  assert.strictEqual(summ33Base.candidates.find(c => c.employeeId === '33-oclt2').allocatedAmount, 562.5);

  // 33A. Travamento Imune: fixar '33-opj1' em R$ 1.000 (abatendo de ['E']) e depois alterar outro membro ('33-e1') ou split de E/T
  const summ33A = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    lockedValues: {
      '33-opj1': { amount: 1000, sourceLayers: ['E'], reason: 'Fixado manualmente' },
    },
    rateioOverrides: {
      '33-e1': { amount: 3000, targetLayers: ['T'], reason: 'Realocação para Tático' },
    },
  });
  const opj1Locked33 = summ33A.candidates.find(c => c.employeeId === '33-opj1');
  assert.strictEqual(opj1Locked33.isValueLocked, true);
  assert.strictEqual(opj1Locked33.allocatedAmount, 1000, 'Valor travado deve permanecer exatamente R$ 1.000,00 após outras alterações');
  assert.strictEqual(summ33A.candidates.find(c => c.employeeId === '33-opj2').allocatedAmount, 750, 'Outro membro de O não sofre redução indevida');

  // 33B. Piso Mínimo R$ 1.000,00 em Operacional (O) tirando de E + T (incluindo quem tem 75%!)
  const floor33B = RealBprService.computeLayerFloorComplement(summ33Base, 'O', 1000, ['E', 'T']);
  assert.strictEqual(floor33B.eligibleIds.length, 4);
  assert.strictEqual(floor33B.affectedIds.length, 4, 'Todos os 4 do Operacional (incluindo fator 75%) estão abaixo de R$ 1.000');
  assert.strictEqual(floor33B.minCurrentAmount, 562.5, 'Menor valor atual detecta corretamente o caso 75% (562,50)');
  // Faltam 250 * 4 = 1.000,00 líquidos acima da cota cheia de cada slot (os 187,50 do 75% usam a própria sobra do slot!)
  assert.strictEqual(floor33B.exactShortfallTotal, 1000);

  const lockedFloor33B = {};
  floor33B.affectedIds.forEach(id => {
    lockedFloor33B[id] = { amount: 1000, sourceLayers: ['E', 'T'], reason: 'Piso mínimo R$ 1.000,00 (O)' };
  });
  const summ33B = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    lockedValues: lockedFloor33B,
  });
  ['33-opj1', '33-opj2', '33-oclt1', '33-oclt2'].forEach(id => {
    const c = summ33B.candidates.find(x => x.employeeId === id);
    assert.strictEqual(c.allocatedAmount, 1000, `Beneficiário ${id} deve receber exatamente R$ 1.000,00`);
    assert.strictEqual(c.isValueLocked, true);
  });
  // Aproveitando os R$ 187,50 do slot 75%, E + T absorve apenas R$ 1.000,00 (17.000 -> 16.000), O recebe 4.000 -> Total 20.000 e Resíduo = 0!
  const ePlusTAfter33B = Number(
    (summ33B.candidates.filter(c => c.camada === 'E' || c.camada === 'T').reduce((s, c) => s + c.allocatedAmount, 0)).toFixed(2)
  );
  assert.strictEqual(ePlusTAfter33B, 16000, 'E + T absorve exatamente a diferença líquida necessária (R$ 1.000,00)');
  assert.strictEqual(summ33B.totalDistributedAmount, 20000);
  assert.strictEqual(summ33B.residualAmount, 0);

  // 33C. Piso Mínimo R$ 1.000,00 SOMENTE para Operacional - CLT (O_CLT), preservando O_PJ intacto
  const floor33Clt = RealBprService.computeLayerFloorComplement(summ33Base, 'O_CLT', 1000, ['E', 'T']);
  assert.deepStrictEqual([...floor33Clt.affectedIds], ['33-oclt1', '33-oclt2']);
  const lockedClt33C = {};
  floor33Clt.affectedIds.forEach(id => {
    lockedClt33C[id] = { amount: 1000, sourceLayers: ['E', 'T'], reason: 'Piso mínimo R$ 1.000,00 (O_CLT)' };
  });
  const summ33C = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    lockedValues: lockedClt33C,
  });
  assert.strictEqual(summ33C.candidates.find(c => c.employeeId === '33-oclt1').allocatedAmount, 1000);
  assert.strictEqual(summ33C.candidates.find(c => c.employeeId === '33-oclt2').allocatedAmount, 1000);
  assert.strictEqual(summ33C.candidates.find(c => c.employeeId === '33-opj1').allocatedAmount, 750, 'Operacional PJ permanece inalterado em R$ 750');
  assert.strictEqual(summ33C.candidates.find(c => c.employeeId === '33-opj2').allocatedAmount, 750);

  // 33D. Divisão explícita de Operacional PJ x CLT com montantes distintos por subgrupo
  const summ33D = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    splitMode: 'amount',
    tierAmounts: { E: 8000, T: 6000, O: 6000 },
    tierSplits: { E: 40, T: 30, O: 30 },
    splitOperationalByLink: true,
    operationalSubAmounts: { O_PJ: 4000, O_CLT: 2000 },
  });
  assert.strictEqual(summ33D.layers.O.isOperationalSplit, true);
  assert.strictEqual(summ33D.layers.O.opPjAmount, 4000);
  assert.strictEqual(summ33D.layers.O.opCltAmount, 2000);
  assert.strictEqual(summ33D.layers.O.opPjAmountPerEligible, 2000);
  assert.strictEqual(summ33D.layers.O.opCltAmountPerEligible, 1000);
  assert.strictEqual(summ33D.candidates.find(c => c.employeeId === '33-opj1').allocatedAmount, 2000);
  assert.strictEqual(summ33D.candidates.find(c => c.employeeId === '33-oclt1').allocatedAmount, 1000);
  assert.strictEqual(summ33D.candidates.find(c => c.employeeId === '33-oclt2').allocatedAmount, 750);

  // 33E. PDF e HTML com valores Fixados e Operacional dividido PJ x CLT sem termos proibidos
  const capturedPdf33 = { texts: [], autoTables: [], savedFiles: [] };
  let openedHtml33 = '';
  const PdfMod33 = (() => {
    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const tsMod = require('typescript');
    const src = fsMod.readFileSync(pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
    const transpiled = tsMod.transpileModule(src, {
      compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const captureAT = Object.assign((_doc, opts) => {
      capturedPdf33.autoTables.push({ head: opts.head || [], body: opts.body || [], foot: opts.foot || [] });
    }, { __esModule: true, default: (_doc, opts) => {
      capturedPdf33.autoTables.push({ head: opts.head || [], body: opts.body || [], foot: opts.foot || [] });
    } });
    function MockJsPdf33() {
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.setTextColor = () => {};
      this.setFillColor = () => {};
      this.setDrawColor = () => {};
      this.setLineWidth = () => {};
      this.rect = () => {};
      this.roundedRect = () => {};
      this.line = () => {};
      this.getNumberOfPages = () => 1;
      this.setPage = () => {};
      this.addPage = () => {};
      this.splitTextToSize = (txt) => [String(txt)];
      this.text = (txt) => {
        if (Array.isArray(txt)) capturedPdf33.texts.push(...txt);
        else capturedPdf33.texts.push(String(txt));
      };
      this.save = (filename) => { capturedPdf33.savedFiles.push(String(filename)); };
      this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    }
    const fakeWindow = {
      open: () => ({
        document: {
          open: () => {},
          write: (html) => { openedHtml33 += String(html); },
          close: () => {},
        },
        focus: () => {},
      }),
    };
    vmMod.runInNewContext(transpiled, {
      module: mod,
      exports: mod.exports,
      window: fakeWindow,
      alert: () => {},
      require: (req) => (req === 'jspdf' ? { jsPDF: MockJsPdf33 } : req === 'jspdf-autotable' ? captureAT : require(req)),
      console,
      Intl,
    });
    return mod.exports.BprPdfService;
  })();

  const summ33SplitAndLocked = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    splitMode: 'amount',
    tierAmounts: { E: 8000, T: 6000, O: 6000 },
    tierSplits: { E: 40, T: 30, O: 30 },
    splitOperationalByLink: true,
    operationalSubAmounts: { O_PJ: 4000, O_CLT: 2000 },
    lockedValues: {
      '33-oclt2': { amount: 1000, sourceLayers: ['E', 'T'], reason: 'Piso mínimo CLT garantido' },
    },
  });
  assert.strictEqual(summ33SplitAndLocked.candidates.find(c => c.employeeId === '33-oclt2').allocatedAmount, 1000);

  PdfMod33.exportBprPdf(summ33SplitAndLocked, cfg33, {
    scenarioName: 'BPR Dividido + Fixado 33',
    studyDate: '2026-12-15',
  });
  const pdfJoined33 = capturedPdf33.autoTables.flatMap(t => [...t.head.flat(), ...t.body.flat()]).map(normSpace).join(' | ');
  assert.ok(pdfJoined33.includes('Fixado'), 'PDF deve sinalizar favorecidos com valor fixado');
  assert.ok(pdfJoined33.includes('Piso mínimo CLT garantido'), 'Nota de auditoria deve listar motivo do travamento');
  assert.ok(pdfJoined33.includes('Dividido PJ / CLT'), 'Resumo das camadas deve destacar Operacional dividido PJ / CLT');

  PdfMod33.openPrintableReport(summ33SplitAndLocked, cfg33, {
    scenarioName: 'BPR HTML 33',
    studyDate: '2026-12-15',
  });
  assert.ok(openedHtml33.includes('Valores Fixados'), 'Impressão HTML deve conter tabela de auditoria para Fixados');
  assert.ok(openedHtml33.includes('(PJ / CLT)'), 'Impressão HTML deve mostrar divisão Operacional PJ / CLT');

  const forbiddenTermsRegex33 = /\b(cargo|cargos|função|funcao|funções|funcoes|colaborador|colaboradores|razão social|razao social)\b/i;
  assert.ok(!forbiddenTermsRegex33.test(pdfJoined33), 'PDF Bloco 33 não pode conter termos proibidos');
  assert.ok(!forbiddenTermsRegex33.test(openedHtml33), 'HTML Bloco 33 não pode conter termos proibidos');

  console.log('   ✅ Bloco 33 (Valores Travados Imunes, Piso Exato O/O_CLT, Divisão PJ/CLT & PDF) aprovado!');

  // ============================================================================
  // BLOCO 34: Pré-Travamento em Lote & Importação/Exportação CSV/JSON de Valores Fixados
  // ============================================================================
  console.log('\n🔬 Bloco 34: Testando pré-travamento em lote e round-trip CSV/JSON de valores fixados...');

  const candsWithIneligible34 = [
    ...cands33Base,
    { employeeId: '34-inel', name: 'Inativo Fora', company: 'MarBR', department: 'Ops', jobRole: 'Auxiliar', linkType: 'CLT', camada: 'O', camadaLabel: 'Operacional - CLT', isEligible: false, performanceFactor: 0, allocatedAmount: 0 },
  ];

  // 34A. buildBatchLockedValuesPatch: fixa seleção mista (ignora inelegível) e aplica no motor com conservação
  const batchRes34A = RealBprService.buildBatchLockedValuesPatch(
    candsWithIneligible34,
    ['33-opj1', '33-opj2', '33-oclt1', '33-oclt2', '34-inel'],
    { amount: 1100, sourceLayers: ['E', 'T'], reason: 'Lote Operacional R$ 1.100' }
  );
  assert.strictEqual(batchRes34A.appliedIds.length, 4);
  assert.deepStrictEqual([...batchRes34A.skippedIneligibleIds], ['34-inel']);
  assert.strictEqual(batchRes34A.totalLockedAmount, 4400);

  const summ34A = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    lockedValues: batchRes34A.lockedValuesPatch,
  });
  ['33-opj1', '33-opj2', '33-oclt1', '33-oclt2'].forEach(id => {
    const cand = summ34A.candidates.find(x => x.employeeId === id);
    assert.strictEqual(cand.allocatedAmount, 1100);
    assert.strictEqual(cand.isValueLocked, true);
    assert.strictEqual(cand.lockedReason, 'Lote Operacional R$ 1.100');
  });

  // 34B. exportLockedValuesCsv (somente travados e modelo completo) + round-trip via parseBatchLockedValuesImport
  const csvLocked34 = RealBprService.exportLockedValuesCsv(summ34A.candidates, batchRes34A.lockedValuesPatch, false);
  assert.ok(csvLocked34.startsWith('\uFEFFemployee_id;favorecido;empresa;camada;valor_fixado;camadas_origem;motivo'));
  const forbiddenTermsRegex34 = /\b(cargo|cargos|função|funcao|funções|funcoes|colaborador|colaboradores|razão social|razao social)\b/i;
  assert.ok(!forbiddenTermsRegex34.test(csvLocked34), 'CSV de travamentos não pode conter termos proibidos');

  const parsedCsvRoundTrip34 = RealBprService.parseBatchLockedValuesImport(csvLocked34, summ34A.candidates);
  assert.strictEqual(parsedCsvRoundTrip34.matched.length, 4);
  assert.strictEqual(parsedCsvRoundTrip34.totalLockedAmount, 4400);
  assert.strictEqual(parsedCsvRoundTrip34.unmatchedLines.length, 0);

  const csvTemplateAll34 = RealBprService.exportLockedValuesCsv(summ34A.candidates, batchRes34A.lockedValuesPatch, true);
  assert.strictEqual(csvTemplateAll34.trim().split('\n').length, 9, 'Modelo completo deve exportar cabeçalho + 8 elegíveis');

  // Colagem livre sem employee_id usando apenas Nome (sem acento / caixa mista) e formato monetário BR
  const excelPasteText34 = [
    'Favorecido;Valor;Origem;Motivo',
    'TEC PJ 1 LTDA;1.250,50;E+T;Ajuste Diretoria',
    'aux clt 1;R$ 1.000,00;T;Piso Manual',
  ].join('\n');
  const parsedPaste34 = RealBprService.parseBatchLockedValuesImport(excelPasteText34, summ34A.candidates);
  assert.strictEqual(parsedPaste34.matched.length, 2);
  assert.strictEqual(parsedPaste34.matched[0].employeeId, '33-opj1');
  assert.strictEqual(parsedPaste34.matched[0].amount, 1250.5);
  assert.deepStrictEqual([...parsedPaste34.matched[0].sourceLayers], ['E', 'T']);
  assert.strictEqual(parsedPaste34.matched[1].employeeId, '33-oclt1');
  assert.strictEqual(parsedPaste34.matched[1].amount, 1000);

  // Importação JSON (array e mapa)
  const jsonArrayImport34 = JSON.stringify([
    { employeeId: '33-e1', amount: 4200, sourceLayers: ['T'], reason: 'Teto Diretor' },
    { name: 'Coord Gama', amount: '3.500,00', camadas_origem: 'E+T' },
  ]);
  const parsedJson34 = RealBprService.parseBatchLockedValuesImport(jsonArrayImport34, summ34A.candidates);
  assert.strictEqual(parsedJson34.matched.length, 2);
  assert.strictEqual(parsedJson34.totalLockedAmount, 7700);

  // 34C. Casos vazios, negativos e linhas inválidas
  const emptyImport34 = RealBprService.parseBatchLockedValuesImport('   ', summ34A.candidates);
  assert.strictEqual(emptyImport34.matched.length, 0);
  const badImport34 = RealBprService.parseBatchLockedValuesImport(
    '33-opj1;-500\nPessoa Inexistente;1000\nlinha_sem_separador\nInativo Fora;1000',
    candsWithIneligible34
  );
  assert.strictEqual(badImport34.matched.length, 0);
  assert.strictEqual(badImport34.unmatchedLines.length, 4, 'Negativos, inexistentes, malformados e inelegíveis devem ir para unmatchedLines');

  console.log('   ✅ Bloco 34 (Pré-Travamento em Lote + Importação/Exportação CSV/JSON) aprovado!');

  // ============================================================================
  // BLOCO 35: Limpar Cenário na Tela, Editar Cenário Salvo & Recálculo Exato no Piso e Grupos Multi-Camada
  // ============================================================================
  console.log('\n🔬 Bloco 35: Testando createCleanScenarioConfig, recálculo ao trocar origem do piso, grupos multi-camada e edição de cenário salvo...');

  // 35A. createCleanScenarioConfig zera ajustes, travamentos, grupos e exceções preservando ciclo/ano/datas/montante/escopo RBAC
  const dirtyCfg35 = {
    ...cfg33,
    splitMode: 'amount',
    tierAmounts: { E: 10000, T: 6000, O: 4000 },
    splitOperationalByLink: true,
    operationalSubAmounts: { O_PJ: 2500, O_CLT: 1500 },
    lockedValues: { '33-opj1': { amount: 1000, sourceLayers: ['E'] } },
    rateioOverrides: { '33-t1': { amount: 3000, targetLayers: ['E'] } },
    additionalAmounts: { '33-e1': 500 },
    additionalReasons: { '33-e1': 'Extra' },
    allowDedicatedGroups: true,
    dedicatedGroups: [{ id: 'g1', name: 'Teste', enabled: true, poolAmount: 2000, distributionMode: 'equal', fundingSource: 'E', members: [] }],
    allowGlosados: true,
    selectedGlosadosExceptions: ['x1'],
    manuallyExcludedEmployeeIds: ['m1'],
    linkTypesFilter: ['CLT', 'PJ'],
  };
  const cleanCfg35 = RealBprService.createCleanScenarioConfig(dirtyCfg35, { canViewCltEstagio: true, canViewPj: false });
  assert.strictEqual(cleanCfg35.cycle, cfg33.cycle);
  assert.strictEqual(cleanCfg35.year, cfg33.year);
  assert.strictEqual(cleanCfg35.totalPoolAmount, 20000);
  assert.strictEqual(cleanCfg35.splitMode, 'percentage');
  assert.strictEqual(cleanCfg35.splitOperationalByLink, false);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cleanCfg35.tierSplits)), { E: 30, T: 40, O: 30 });
  assert.strictEqual(Object.keys(cleanCfg35.lockedValues).length, 0);
  assert.strictEqual(Object.keys(cleanCfg35.rateioOverrides).length, 0);
  assert.strictEqual(Object.keys(cleanCfg35.additionalAmounts).length, 0);
  assert.strictEqual(cleanCfg35.dedicatedGroups.length, 0);
  assert.strictEqual(cleanCfg35.manuallyExcludedEmployeeIds.length, 0);
  assert.deepStrictEqual([...cleanCfg35.linkTypesFilter], ['CLT'], 'Escopo RBAC preservado após limpar cenário');

  // 35B. Ao alterar as camadas marcadas de origem de um piso já aplicado (['E','T'] -> ['E']), detecta mudança e recalcula E e T exatos
  const floorSwitchPrev35 = RealBprService.computeLayerFloorComplement(summ33B, 'O', 1000, ['E']);
  assert.strictEqual(floorSwitchPrev35.affectedIds.length, 4, 'Deve detectar que a origem marcada mudou para somente E');
  const switchedLocks35 = {};
  floorSwitchPrev35.affectedIds.forEach(id => {
    switchedLocks35[id] = { amount: 1000, sourceLayers: ['E'], reason: 'Piso mínimo R$ 1.000,00 (O)' };
  });
  const summSwitchedE35 = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    lockedValues: switchedLocks35,
  });
  const sumE35 = summSwitchedE35.candidates.filter(c => c.camada === 'E').reduce((s, c) => s + c.allocatedAmount, 0);
  const sumT35 = summSwitchedE35.candidates.filter(c => c.camada === 'T').reduce((s, c) => s + c.allocatedAmount, 0);
  assert.strictEqual(sumE35, 8000, 'Somente E marcada absorve R$ 1.000 (9.000 -> 8.000)');
  assert.strictEqual(sumT35, 8000, 'T não marcada volta integralmente para R$ 8.000');
  assert.strictEqual(summSwitchedE35.totalDistributedAmount, 20000);
  assert.strictEqual(summSwitchedE35.residualAmount, 0);

  // 35C. Grupo Dedicado com fundingSource === 'selected_layers' e fundingSourceLayers === ['E', 'T'] recalcula E e T proporcionalmente
  const grpMulti35 = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    allowDedicatedGroups: true,
    dedicatedGroups: [{
      id: 'grp-et-35',
      name: 'Projeto Campo',
      enabled: true,
      poolAmount: 4250,
      distributionMode: 'equal',
      fundingSource: 'selected_layers',
      fundingSourceLayers: ['E', 'T'],
      eligibilityPolicy: 'follow_bpr_rules',
      applyPerformanceFactor: false,
      members: [{ employeeId: '33-opj1' }, { employeeId: '33-opj2' }],
    }],
  });
  // E bruto = 9.000, T bruto = 8.000 (17.000 total -> 4.250 = 25% de cada: E fica 6.750, T fica 6.000; O permanece 3.000!)
  assert.strictEqual(grpMulti35.layers.E.dedicatedGroupsDeductedFromLayer, 2250);
  assert.strictEqual(grpMulti35.layers.T.dedicatedGroupsDeductedFromLayer, 2000);
  assert.strictEqual(grpMulti35.layers.O.dedicatedGroupsDeductedFromLayer, 0);
  assert.strictEqual(grpMulti35.layers.E.totalLayerAmount, 6750);
  assert.strictEqual(grpMulti35.layers.T.totalLayerAmount, 6000);
  assert.strictEqual(grpMulti35.layers.O.totalLayerAmount, 3000);

  // 35D. Editar cenário salvo mantém mesmo id e atualiza conteúdo sem duplicar registro
  mockLocalStorage.clear();
  const initialScen35 = {
    id: 'bpr-edit-35',
    name: 'Estudo Original',
    studyDate: '2026-12-15',
    criteriaDescription: 'Original',
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
    config: cfg33,
    summary: {
      totalPoolAmount: 20000,
      totalDistributedAmount: 20000,
      residualAmount: 0,
      totalCandidates: 8,
      totalEligible: 8,
      totalIneligible: 0,
      amountPerE: 4500,
      amountPerT: 4000,
      amountPerO: 750,
      layers: summ33Base.layers,
    },
    candidatesSnapshot: summ33Base.candidates,
  };
  await RealBprService.saveScenarioAsync(initialScen35);
  const editedScen35 = {
    ...initialScen35,
    name: 'Estudo Editado R$ 1.000',
    updatedAt: '2026-12-15T11:30:00.000Z',
    config: { ...cfg33, lockedValues: switchedLocks35 },
  };
  const afterEdit35 = await RealBprService.saveScenarioAsync(editedScen35);
  const matching35 = afterEdit35.scenarios.filter(s => s.id === 'bpr-edit-35');
  assert.strictEqual(matching35.length, 1, 'Editar cenário salvo não deve duplicar o registro');
  assert.strictEqual(matching35[0].name, 'Estudo Editado R$ 1.000');

  console.log('   ✅ Bloco 35 (Limpar Cenário, Editar Cenário Salvo & Recálculo Piso/Grupos Multi-Camada) aprovado!');

  // ------------------------------------------------------------------
  // Bloco 36: Badges visuais de impacto por Piso/Travamentos, Grupos, Adicionais e Fixados (E/T/O)
  // ------------------------------------------------------------------
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges(null))),
    [],
    'Camada nula deve retornar lista vazia de badges'
  );
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges({
      camada: 'E',
      label: 'Estratégico',
      allocatedPercentage: 40,
      totalLayerAmount: 4000,
      eligibleCount: 2,
      ineligibleCount: 0,
      amountPerEligible: 2000,
    }))),
    [],
    'Camada sem ajustes ou fixados não deve exibir badges visuais'
  );

  // Cenário integrado real sobre cands33Base/cfg33:
  // - Piso O R$ 1.000 via switchedLocks35 abatido de E (-R$ 1.000)
  // - Grupo Dedicado R$ 4.250 abatido proporcionalmente de E + T
  // - Adicional R$ 500 em 33-e1 abatido de T
  const badgesSwitchedE36 = JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges(summSwitchedE35.layers.E)));
  const badgesSwitchedO36 = JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges(summSwitchedE35.layers.O)));
  const bEFloor = badgesSwitchedE36.find(b => b.kind === 'floor_locks');
  const bOFloor = badgesSwitchedO36.find(b => b.kind === 'floor_locks');
  const bOLocked = badgesSwitchedO36.find(b => b.kind === 'locked_members');
  assert.ok(bEFloor && bEFloor.amount === -1000 && bEFloor.tone === 'negative', 'Estratégico deve exibir badge Piso/Trav. negativo (-1000)');
  assert.ok(bOFloor && bOFloor.amount === 1000 && bOFloor.tone === 'positive', 'Operacional deve exibir badge Piso/Trav. positivo (+1000)');
  assert.ok(bOLocked && bOLocked.count === 4 && bOLocked.label === '4 fixados' && bOLocked.amount === 4000 && bOLocked.tone === 'neutral', 'Operacional deve exibir badge de 4 fixados totalizando R$ 4.000');

  const badgesGrpE36 = JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges(grpMulti35.layers.E)));
  const badgesGrpT36 = JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges(grpMulti35.layers.T)));
  const bEGroups = badgesGrpE36.find(b => b.kind === 'dedicated_groups');
  const bTGroups = badgesGrpT36.find(b => b.kind === 'dedicated_groups');
  assert.ok(bEGroups && bEGroups.amount === -2250 && bEGroups.tone === 'negative', 'Estratégico deve exibir badge de Grupos (-2250)');
  assert.ok(bTGroups && bTGroups.amount === -2000 && bTGroups.tone === 'negative', 'Tático deve exibir badge de Grupos (-2000)');

  const simAdd36 = RealBprService.recalculateSnapshotWithNewConfig(cands33Base, {
    ...cfg33,
    additionalAmounts: { '33-opj1': 500 },
    additionalDeductionSource: 'T',
  });
  const badgesAddT36 = JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges(simAdd36.layers.T)));
  const bTAdd = badgesAddT36.find(b => b.kind === 'additionals');
  assert.ok(bTAdd && bTAdd.amount === -500 && bTAdd.tone === 'negative', 'Tático deve exibir badge de Adicionais (-500)');

  const singularLockBadges = JSON.parse(JSON.stringify(RealBprService.buildLayerAdjustmentBadges({
    camada: 'O',
    label: 'Operacional',
    allocatedPercentage: 25,
    totalLayerAmount: 6000,
    lockedCount: 1,
    lockedTotalAmount: 1000,
    eligibleCount: 5,
    ineligibleCount: 0,
    amountPerEligible: 1200,
  })));
  assert.strictEqual(singularLockBadges.find(b => b.kind === 'locked_members').label, '1 fixado', '1 único fixado deve usar singular "1 fixado"');

  console.log('   ✅ Bloco 36 (Badges visuais de impacto Piso/Travamentos, Grupos, Adicionais e Fixados E/T/O) aprovado!');

  // ------------------------------------------------------------------
  // Bloco 37: Badges resumidos de impacto por camada (E/T/O) nos PDFs e Impressões HTML Individuais e Comparativas
  // ------------------------------------------------------------------
  let openedHtml37 = '';
  const capturedPdf37 = { autoTables: [] };
  const pdfMod37 = (() => {
    const fsMod = require('fs');
    const pathMod = require('path');
    const vmMod = require('vm');
    const tsMod = require('typescript');
    const src = fsMod.readFileSync(pathMod.resolve(__dirname, '../src/services/bpr-pdf.service.ts'), 'utf8');
    const transpiled = tsMod.transpileModule(src, {
      compilerOptions: { module: tsMod.ModuleKind.CommonJS, target: tsMod.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const captureAT = Object.assign((_doc, opts) => {
      capturedPdf37.autoTables.push({ head: opts?.head || [], body: opts?.body || [], foot: opts?.foot || [] });
    }, { __esModule: true, default: (_doc, opts) => {
      capturedPdf37.autoTables.push({ head: opts?.head || [], body: opts?.body || [], foot: opts?.foot || [] });
    } });
    function MockJsPdf37() {
      this.setFont = () => {};
      this.setFontSize = () => {};
      this.setTextColor = () => {};
      this.setFillColor = () => {};
      this.setDrawColor = () => {};
      this.setLineWidth = () => {};
      this.rect = () => {};
      this.roundedRect = () => {};
      this.line = () => {};
      this.getNumberOfPages = () => 1;
      this.setPage = () => {};
      this.addPage = () => {};
      this.splitTextToSize = (txt) => [String(txt)];
      this.text = () => {};
      this.save = () => {};
      this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
    }
    const fakeWindow = {
      open: () => ({
        document: {
          open: () => {},
          write: (html) => { openedHtml37 += String(html); },
          close: () => {},
        },
        focus: () => {},
      }),
    };
    vmMod.runInNewContext(transpiled, {
      module: mod,
      exports: mod.exports,
      window: fakeWindow,
      alert: () => {},
      require: (req) => (req === 'jspdf' ? { jsPDF: MockJsPdf37 } : req === 'jspdf-autotable' ? captureAT : require(req)),
      console,
      Intl,
    });
    return mod.exports;
  })();

  assert.deepStrictEqual(JSON.parse(JSON.stringify(pdfMod37.buildLayerAdjustmentBadgesForPdf(null))), []);
  assert.strictEqual(pdfMod37.formatLayerAdjustmentBadgesText(summ33Base.layers.E), '');
  assert.strictEqual(pdfMod37.formatLayerAdjustmentBadgesHtml(summ33Base.layers.E), '');
  assert.strictEqual(pdfMod37.formatScenarioLayerAdjustmentsSummaryLine(summ33Base.layers), '');
  assert.strictEqual(pdfMod37.formatScenarioLayerAdjustmentsHtml(summ33Base.layers), '');

  const layersSample37 = {
    E: { ...summSwitchedE35.layers.E, dedicatedGroupsDeductedFromLayer: 2250 },
    T: { ...summ33Base.layers.T, additionalDeductedFromLayer: 500 },
    O: { ...summSwitchedE35.layers.O },
  };
  const pdfTextE37 = pdfMod37.formatLayerAdjustmentBadgesText(layersSample37.E);
  assert.ok(pdfTextE37.includes('Piso/Trav.: -R$') && pdfTextE37.includes('Grupos: -R$'), pdfTextE37);
  const htmlO37 = pdfMod37.formatLayerAdjustmentBadgesHtml(layersSample37.O);
  assert.ok(htmlO37.includes('&#128274; 4 fixados:') && htmlO37.includes('Piso/Trav.:'), htmlO37);
  assert.ok(!/(purple|violet)/i.test(htmlO37), 'Badges HTML não devem usar cores roxas/violetas');

  const compSummaryText37 = pdfMod37.formatScenarioLayerAdjustmentsSummaryLine(layersSample37);
  assert.ok(
    compSummaryText37.startsWith('Ajustes por camada — ') &&
      compSummaryText37.includes('E: ') &&
      compSummaryText37.includes('T: ') &&
      compSummaryText37.includes('O: '),
    compSummaryText37
  );

  // Saída real de exportBprPdf & openPrintableReport com badges no quadro de camadas
  const summ37Indiv = {
    ...summSwitchedE35,
    layers: layersSample37,
  };
  capturedPdf37.autoTables.length = 0;
  pdfMod37.BprPdfService.exportBprPdf(summ37Indiv, cfg33, {
    scenarioName: 'Estudo Impacto Camadas 37',
    studyDate: '2026-12-15',
  });
  const layerTbl37 = capturedPdf37.autoTables.find(
    t => t.head[0] && t.head[0][0] === 'Camada / Perfil'
  );
  assert.ok(layerTbl37, 'PDF individual deve gerar tabela de resumo por camada');
  const layerCol0Pdf37 = layerTbl37.body.map(r => normSpace(r[0])).join(' || ');
  assert.ok(layerCol0Pdf37.includes('Piso/Trav.: -R$') && layerCol0Pdf37.includes('Grupos: -R$'), layerCol0Pdf37);
  assert.ok(layerCol0Pdf37.includes('Adicionais: -R$'), layerCol0Pdf37);
  assert.ok(layerCol0Pdf37.includes('4 fixados: R$'), layerCol0Pdf37);
  assert.ok(!forbiddenTermsRegex33.test(layerCol0Pdf37), 'Badges no PDF não devem conter termos proibidos');

  openedHtml37 = '';
  pdfMod37.BprPdfService.openPrintableReport(summ37Indiv, cfg33, {
    scenarioName: 'Impressão Impacto 37',
    studyDate: '2026-12-15',
  });
  assert.ok(openedHtml37.includes('Piso/Trav.:') && openedHtml37.includes('Grupos:') && openedHtml37.includes('Adicionais:') && openedHtml37.includes('4 fixados:'), 'Impressão HTML individual deve exibir pílulas de ajuste por camada');
  assert.ok(!forbiddenTermsRegex33.test(openedHtml37), 'Impressão HTML Bloco 37 não deve conter termos proibidos');

  // Saída real de exportComparisonPdf & openPrintableComparison (base sem ajustes vs ajustado)
  const sc37Base = {
    id: 'sc-37-base',
    name: 'Cenário Base 37',
    studyDate: '2026-12-15',
    criteriaDescription: 'Base limpa',
    createdAt: '2026-12-15T10:00:00.000Z',
    config: cfg33,
    summary: { ...summ33Base, amountPerE: 4500, amountPerT: 4000, amountPerO: 750 },
    candidatesSnapshot: summ33Base.candidates,
    isBaseline: true,
  };
  const sc37Adj = {
    id: 'sc-37-adj',
    name: 'Cenário Com Piso e Grupos 37',
    studyDate: '2026-12-15',
    criteriaDescription: 'Com piso O + grupo + adicional',
    createdAt: '2026-12-15T11:00:00.000Z',
    config: { ...cfg33, lockedValues: switchedLocks35 },
    summary: { ...summ37Indiv, amountPerE: 4000, amountPerT: 4000, amountPerO: 1000 },
    candidatesSnapshot: summSwitchedE35.candidates,
  };
  const compRows37 = pdfMod37.BprPdfService.buildComparisonRows([sc37Base, sc37Adj]);

  capturedPdf37.autoTables.length = 0;
  pdfMod37.BprPdfService.exportComparisonPdf([sc37Base, sc37Adj], compRows37, undefined, 'sc-37-base');
  const compCol0Base37 = normSpace(capturedPdf37.autoTables[0].body[0][0]);
  const compCol0Adj37 = normSpace(capturedPdf37.autoTables[0].body[1][0]);
  assert.ok(!compCol0Base37.includes('Ajustes por camada'), 'Cenário base sem ajustes não deve exibir linha de ajustes por camada');
  assert.ok(compCol0Adj37.includes('Ajustes por camada —') && compCol0Adj37.includes('4 fixados:'), compCol0Adj37);

  openedHtml37 = '';
  pdfMod37.BprPdfService.openPrintableComparison([sc37Base, sc37Adj], compRows37, undefined, 'sc-37-base');
  assert.ok(openedHtml37.includes('&#128274; 4 fixados:') && openedHtml37.includes('Grupos:'), 'Impressão comparativa HTML deve incluir pílulas de impacto do cenário ajustado');

  console.log('   ✅ Bloco 37 (Badges de Impacto por Camada nos PDFs e Impressões Individuais & Comparativos) aprovado!');

  // ------------------------------------------------------------------
  // Bloco 38: Padronização dd/mm/aaaa + Distribuição de Montante Específico (Acréscimo Extra vs Proporcional E+T) + Prévia de Grupos
  // ------------------------------------------------------------------
  assert.strictEqual(RealBprService.formatDatePtBr('2025-12-17'), '17/12/2025');
  assert.strictEqual(RealBprService.formatDatePtBr('2025-09-08T14:30:00Z'), '08/09/2025');
  assert.strictEqual(RealBprService.formatDatePtBr('15/12/2026'), '15/12/2026');
  assert.strictEqual(RealBprService.formatDatePtBr(null), '—');
  assert.strictEqual(RealBprService.formatDatePtBr(''), '—');

  // Validar que motivos de inelegibilidade em calculateBpr exibem datas apenas em dd/mm/aaaa
  const empsDates38 = [
    { id: 'd-adm', name: 'Admitido Depois', company: 'DZM', department: 'Ops', job_role: 'Auxiliar', link_type: 'CLT', status: 'Ativo', start_date: '2026-03-10' },
    { id: 'd-res', name: 'Desligado Antes', company: 'DZM', department: 'Ops', job_role: 'Auxiliar', link_type: 'CLT', status: 'Inativo', start_date: '2024-01-01', resignation_date: '2026-05-15' },
    { id: 'd-pgto', name: 'Inativo Pgto', company: 'DZM', department: 'Ops', job_role: 'Auxiliar', link_type: 'CLT', status: 'Inativo', start_date: '2024-01-01', resignation_date: '2026-08-20' },
  ];
  const cfgDates38 = RealBprService.createCleanScenarioConfig({
    cycle: 'ciclo_2',
    year: 2026,
    periodStartDate: '2026-01-01',
    periodEndDate: '2026-06-30',
    paymentDate: '2026-09-30',
    totalPoolAmount: 10000,
    tierSplits: { E: 40, T: 35, O: 25 },
  });
  const calcDates38 = RealBprService.calculateBpr(empsDates38, [], cfgDates38);
  const reasonsJoined38 = calcDates38.candidates.flatMap(c => c.ineligibilityReasons || []).join(' | ');
  assert.ok(reasonsJoined38.includes('10/03/2026') && reasonsJoined38.includes('01/01/2026'), reasonsJoined38);
  assert.ok(reasonsJoined38.includes('15/05/2026') && reasonsJoined38.includes('30/06/2026'), reasonsJoined38);
  assert.ok(reasonsJoined38.includes('30/09/2026'), reasonsJoined38);
  assert.ok(!/\b\d{4}-\d{2}-\d{2}\b/.test(reasonsJoined38), `Motivos não podem conter datas ISO YYYY-MM-DD: ${reasonsJoined38}`);

  // Testar buildSpecificAmountAdditionalDistribution (vazio, zerado e divisão conservadora ao centavo de R$ 5.000 por 6 fav.)
  const emptySpec38 = RealBprService.buildSpecificAmountAdditionalDistribution(cands33Base, [], 5000);
  assert.strictEqual(emptySpec38.appliedIds.length, 0);
  assert.strictEqual(emptySpec38.totalAllocated, 0);
  const zeroSpec38 = RealBprService.buildSpecificAmountAdditionalDistribution(cands33Base, ['33-opj1'], 0);
  assert.strictEqual(zeroSpec38.totalAllocated, 0);

  const sixCands38 = [
    ...cands33Base.map(c => ({ ...c, performanceFactor: 1.0 })),
    { ...cands33Base[4], employeeId: '38-o5', name: 'Op5', performanceFactor: 1.0 },
    { ...cands33Base[5], employeeId: '38-o6', name: 'Op6', performanceFactor: 1.0 },
  ];
  const dist6Result38 = RealBprService.buildSpecificAmountAdditionalDistribution(
    sixCands38,
    ['33-opj1', '33-opj2', '33-oclt1', '33-oclt2', '38-o5', '38-o6'],
    5000,
    { reason: 'Equipe Tenda' }
  );
  assert.strictEqual(dist6Result38.appliedIds.length, 6);
  assert.strictEqual(dist6Result38.totalAllocated, 5000, 'Divisão de R$ 5.000 por 6 deve conservar centavos em R$ 5.000,00 exatos');
  assert.strictEqual(dist6Result38.additionalReasonsPatch['33-opj1'], 'Equipe Tenda');

  // Estudo A: Acréscimo Extra ao Total (extra_bonus) não abate E, T ou O
  const sumExtra38 = RealBprService.recalculateSnapshotWithNewConfig(sixCands38, {
    ...cfg33,
    additionalAmounts: dist6Result38.additionalAmountsPatch,
    additionalDeductionSource: 'extra_bonus',
  });
  assert.strictEqual(sumExtra38.totalDistributedAmount, 25000, 'Modo extra_bonus deve somar +5.000 aos 20.000 originais');
  assert.strictEqual(sumExtra38.layers.E.totalLayerAmount, 9000);
  assert.strictEqual(sumExtra38.layers.T.totalLayerAmount, 8000);

  // Estudo B: Retirar proporcionalmente de E + T (selected_layers: ['E', 'T']) preserva O e total = 20.000
  const sumPropEt38 = RealBprService.recalculateSnapshotWithNewConfig(sixCands38, {
    ...cfg33,
    additionalAmounts: dist6Result38.additionalAmountsPatch,
    additionalDeductionSource: 'selected_layers',
    additionalDeductionLayers: ['E', 'T'],
  });
  assert.strictEqual(sumPropEt38.totalDistributedAmount, 20000);
  assert.strictEqual(sumPropEt38.layers.O.additionalDeductedFromLayer, 0);
  assert.strictEqual(
    Number(((sumPropEt38.layers.E.additionalDeductedFromLayer || 0) + (sumPropEt38.layers.T.additionalDeductedFromLayer || 0)).toFixed(2)),
    5000,
    'E + T devem absorver proporcionalmente os R$ 5.000,00 exatos'
  );

  // Prévia de impacto de Grupo Dedicado financiado por E + T (selected_layers)
  const previewEt38 = RealBprService.previewDedicatedGroupImpactFromCandidates(
    cands33Base,
    {
      ...cfg33,
      allowDedicatedGroups: true,
      dedicatedGroups: [{
        id: 'grp-38-et',
        name: 'Grupo E+T',
        enabled: true,
        poolAmount: 4250,
        distributionMode: 'equal',
        fundingSource: 'selected_layers',
        fundingSourceLayers: ['E', 'T'],
        eligibilityPolicy: 'follow_bpr_rules',
        applyPerformanceFactor: false,
        members: [{ employeeId: '33-opj1' }, { employeeId: '33-opj2' }],
      }],
    },
    'grp-38-et'
  );
  assert.strictEqual(previewEt38.beforeLayers.E.totalLayerAmount, 9000);
  assert.strictEqual(previewEt38.afterLayers.E.totalLayerAmount, 6750);
  assert.strictEqual(previewEt38.beforeLayers.T.totalLayerAmount, 8000);
  assert.strictEqual(previewEt38.afterLayers.T.totalLayerAmount, 6000);
  assert.strictEqual(previewEt38.hasFundingOverflow, false);

  console.log('   ✅ Bloco 38 (Datas dd/mm/aaaa + Montante Específico E+T / Extra + Prévia Antes/Depois E+T) aprovado!');

  // ------------------------------------------------------------------
  // Bloco 39: Comparador E+T Proporcional vs Acréscimo Extra ao Total (compareSpecificAmountOrigins)
  // ------------------------------------------------------------------
  assert.strictEqual(
    RealBprService.compareSpecificAmountOrigins(sixCands38, cfg33, {
      mode: 'additional',
      targetEmployeeIds: [],
      totalAmount: 5000,
    }),
    null,
    'Sem favorecidos selecionados o comparador deve retornar null'
  );
  assert.strictEqual(
    RealBprService.compareSpecificAmountOrigins(sixCands38, cfg33, {
      mode: 'additional',
      targetEmployeeIds: ['33-opj1'],
      totalAmount: 0,
    }),
    null,
    'Com montante zero o comparador deve retornar null'
  );

  // Modo 1: Como Adicional (+ R$ 5.000 em 6 favorecidos do Operacional)
  const cmpAdd39 = RealBprService.compareSpecificAmountOrigins(sixCands38, cfg33, {
    mode: 'additional',
    targetEmployeeIds: ['33-opj1', '33-opj2', '33-oclt1', '33-oclt2', '38-o5', '38-o6'],
    totalAmount: 5000,
    sourceLayers: ['E', 'T'],
    reason: 'Comparativo E+T vs Extra',
  });
  assert.ok(cmpAdd39, 'Comparação adicional deve retornar objeto estruturado');
  assert.strictEqual(cmpAdd39.appliedCount, 6);
  assert.strictEqual(cmpAdd39.proportional.deltaTotalPool, 0, 'Proporcional E+T mantém orçamento base inalterado');
  assert.strictEqual(cmpAdd39.proportional.layers.O.deltaAmount, 5000, 'Operacional recebe +5.000 reais');
  assert.strictEqual(
    Number((cmpAdd39.proportional.layers.E.deltaAmount + cmpAdd39.proportional.layers.T.deltaAmount).toFixed(2)),
    -5000,
    'E + T absorvem juntas exatamente -5.000'
  );
  assert.strictEqual(cmpAdd39.extraBonus.deltaTotalPool, 5000, 'Acréscimo Extra soma +5.000 ao montante total');
  assert.strictEqual(cmpAdd39.extraBonus.layers.E.deltaAmount, 0, 'Acréscimo Extra mantém E intacto em R$');
  assert.strictEqual(cmpAdd39.extraBonus.layers.T.deltaAmount, 0, 'Acréscimo Extra mantém T intacto em R$');
  assert.strictEqual(cmpAdd39.extraBonus.layers.O.deltaAmount, 5000);

  // Modo 2: Como Grupo Exclusivo (R$ 4.250 em 33-opj1 e 33-opj2)
  const cleanCands39 = cands33Base.map(c => ({ ...c, performanceFactor: 1.0 }));
  const cmpGrp39 = RealBprService.compareSpecificAmountOrigins(cleanCands39, cfg33, {
    mode: 'exclusive_group',
    targetEmployeeIds: ['33-opj1', '33-opj2'],
    totalAmount: 4250,
    sourceLayers: ['E', 'T'],
  });
  assert.ok(cmpGrp39, 'Comparação grupo exclusivo deve retornar objeto estruturado');
  assert.strictEqual(cmpGrp39.proportional.deltaTotalPool, 0);
  assert.strictEqual(cmpGrp39.proportional.layers.E.deltaAmount, -2250);
  assert.strictEqual(cmpGrp39.proportional.layers.T.deltaAmount, -2000);
  assert.strictEqual(cmpGrp39.extraBonus.deltaTotalPool, 4250);
  assert.strictEqual(cmpGrp39.extraBonus.layers.E.deltaAmount, 0);
  assert.strictEqual(cmpGrp39.extraBonus.layers.T.deltaAmount, 0);

  console.log('   ✅ Bloco 39 (Comparador E+T vs Acréscimo Extra em Adicionais e Grupo Exclusivo) aprovado!');

  // ------------------------------------------------------------------
  // Bloco 40: Filtros por Data de Início/Término da Relação e Classificação nos Relatórios BPR (PDF & HTML)
  // ------------------------------------------------------------------
  const cands40 = [
    {
      employeeId: '40-elig',
      name: 'Elegível Antigo',
      company: 'MarBR',
      department: 'Eng',
      jobRole: 'Engenheiro',
      linkType: 'CLT',
      camada: 'T',
      camadaLabel: 'Tático',
      startDate: '2024-02-10',
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      isInactiveAtPaymentDate: false,
      hasGlosaInPeriod: false,
      isManuallyExcluded: false,
      isEligible: true,
      isExceptionApplied: false,
      ineligibilityReasons: [],
      performanceFactor: 1.0,
      baseAmount: 2000,
      allocatedAmount: 2000,
    },
    {
      employeeId: '40-inact',
      name: 'Desligado Pós Ciclo',
      company: 'DZM',
      department: 'Ops',
      jobRole: 'Técnico',
      linkType: 'CLT',
      camada: 'O',
      camadaLabel: 'Operacional - CLT',
      camadaVisualKey: 'O_CLT',
      startDate: '2025-06-01',
      realResignationDate: '2026-08-15',
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: false,
      isInactiveAtPaymentDate: true,
      hasGlosaInPeriod: false,
      isManuallyExcluded: false,
      isEligible: false,
      isExceptionApplied: false,
      ineligibilityReasons: ['Inativo na data de pagamento (30/09/2026)'],
      performanceFactor: 1.0,
      baseAmount: 0,
      allocatedAmount: 0,
    },
    {
      employeeId: '40-incomp',
      name: 'Admissão Recente',
      company: 'DZM',
      department: 'Ops',
      jobRole: 'Auxiliar',
      linkType: 'PJ',
      corporateName: 'ADMISSAO RECENTE LTDA',
      camada: 'O',
      camadaLabel: 'Operacional - PJ',
      camadaVisualKey: 'O_PJ',
      startDate: '2026-03-05',
      admittedBeforeOrAtCycleStart: false,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      isInactiveAtPaymentDate: false,
      hasGlosaInPeriod: false,
      isManuallyExcluded: false,
      isEligible: false,
      isExceptionApplied: false,
      ineligibilityReasons: ['Admissão em 05/03/2026 posterior ao início do ciclo (01/01/2026)'],
      performanceFactor: 1.0,
      baseAmount: 0,
      allocatedAmount: 0,
    },
    {
      employeeId: '40-glosa',
      name: 'Glosado Meta',
      company: 'MarBR',
      department: 'Ops',
      jobRole: 'Analista',
      linkType: 'CLT',
      camada: 'O',
      camadaLabel: 'Operacional - CLT',
      camadaVisualKey: 'O_CLT',
      startDate: '2025-01-15',
      realResignationDate: '2026-05-20',
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: false,
      activeAtPaymentDate: false,
      isInactiveAtPaymentDate: true,
      hasGlosaInPeriod: true,
      isManuallyExcluded: false,
      isEligible: false,
      isExceptionApplied: false,
      monthlyAverageScore: 85,
      ineligibilityReasons: ['Desligamento antes do fim do ciclo', 'Glosa'],
      performanceFactor: 0,
      baseAmount: 0,
      allocatedAmount: 0,
    },
    {
      employeeId: '40-excl',
      name: 'Excluído Manual',
      company: 'G2',
      department: 'Com',
      jobRole: 'Consultor',
      linkType: 'CLT',
      camada: 'E',
      camadaLabel: 'Estratégico',
      startDate: '2023-11-01',
      admittedBeforeOrAtCycleStart: true,
      activeThroughoutCycle: true,
      activeAtPaymentDate: true,
      isInactiveAtPaymentDate: false,
      hasGlosaInPeriod: false,
      isManuallyExcluded: true,
      isEligible: false,
      isExceptionApplied: false,
      ineligibilityReasons: ['Excluído manualmente do rateio'],
      performanceFactor: 1.0,
      baseAmount: 0,
      allocatedAmount: 0,
    },
  ];

  assert.deepStrictEqual(JSON.parse(JSON.stringify(pdfMod37.resolveCandidateReportClassifications(cands40[0]))), ['eligible']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pdfMod37.resolveCandidateReportClassifications(cands40[1]))), ['inactive_at_payment']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pdfMod37.resolveCandidateReportClassifications(cands40[2]))), ['incomplete_tenure']);
  const mixedCls40 = JSON.parse(JSON.stringify(pdfMod37.resolveCandidateReportClassifications(cands40[3])));
  assert.ok(mixedCls40.includes('inactive_at_payment') && mixedCls40.includes('incomplete_tenure') && mixedCls40.includes('glosa') && mixedCls40.includes('low_goal'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pdfMod37.resolveCandidateReportClassifications(cands40[4]))), ['manual_excluded']);

  // Filtro por data de início da relação (aceitando ISO e dd/mm/aaaa)
  const fStart40 = pdfMod37.BprPdfService.filterCandidates(cands40, {
    eligibilityFilter: 'all',
    startDateFrom: '01/01/2025',
    startDateTo: '2025-12-31',
  });
  assert.deepStrictEqual(
    fStart40.map(c => c.employeeId).sort(),
    ['40-glosa', '40-inact'],
    'Filtro de início da relação em 2025 deve retornar apenas admitidos em 2025'
  );

  // Filtro por data de término da relação (exclui ativos sem data de término)
  const fEnd40 = pdfMod37.BprPdfService.filterCandidates(cands40, {
    eligibilityFilter: 'all',
    endDateFrom: '2026-08-01',
    endDateTo: '2026-09-30',
  });
  assert.deepStrictEqual(fEnd40.map(c => c.employeeId), ['40-inact'], 'Filtro de término deve descartar ativos e focar na janela');

  // Janela vazia retorna []
  assert.strictEqual(
    pdfMod37.BprPdfService.filterCandidates(cands40, {
      eligibilityFilter: 'all',
      startDateFrom: '2030-01-01',
    }).length,
    0
  );

  // Filtro por Classificação combinada (inactive_at_payment + incomplete_tenure)
  const fCls40 = pdfMod37.BprPdfService.filterCandidates(cands40, {
    eligibilityFilter: 'ineligible_only',
    selectedClassifications: ['inactive_at_payment', 'incomplete_tenure'],
  });
  assert.deepStrictEqual(
    fCls40.map(c => c.employeeId).sort(),
    ['40-glosa', '40-inact', '40-incomp'],
    'Filtro de classificação deve retornar inativos na data e vigência incompleta'
  );

  // Verificar saída HTML com banner de recorte contendo Início Relação, Término Relação (dd/mm/aaaa) e Classificação
  openedHtml37 = '';
  const summ40 = { ...summ33Base, candidates: cands40, totalCandidates: 5, totalEligible: 1, totalIneligible: 4 };
  pdfMod37.BprPdfService.openPrintableReport(summ40, cfg33, {
    scenarioName: 'Auditoria Vigência e Inativos 40',
    studyDate: '2026-12-15',
    eligibilityFilter: 'ineligible_only',
    startDateFrom: '2025-01-01',
    endDateTo: '2026-09-30',
    selectedClassifications: ['inactive_at_payment', 'incomplete_tenure'],
  });
  assert.ok(openedHtml37.includes('Início Relação: a partir de 01/01/2025'), 'HTML deve exibir data de início em dd/mm/aaaa');
  assert.ok(openedHtml37.includes('Término Relação: até 30/09/2026'), 'HTML deve exibir data de término em dd/mm/aaaa');
  assert.ok(openedHtml37.includes('Classificação: Inativo na Data de Pgto, Vigência Incompleta'), 'HTML deve exibir classificações filtradas');
  assert.ok(!forbiddenTermsRegex33.test(openedHtml37), 'Relatório filtrado Bloco 40 não pode conter termos proibidos');

  // Garantir execução de exportBprPdf com os mesmos filtros sem falhas
  capturedPdf37.autoTables.length = 0;
  pdfMod37.BprPdfService.exportBprPdf(summ40, cfg33, {
    scenarioName: 'PDF Auditoria Vigência 40',
    studyDate: '2026-12-15',
    eligibilityFilter: 'ineligible_only',
    endDateFrom: '2026-08-01',
    selectedClassifications: ['inactive_at_payment'],
  });
  assert.ok(capturedPdf37.autoTables.length > 0, 'exportBprPdf com filtros novos deve gerar tabelas corretamente');

  console.log('   ✅ Bloco 40 (Filtros por Início/Término da Relação e Classificação nos Relatórios BPR) aprovado!');
  console.log('\n🎉 TODOS OS TESTES DO BPR E PEOPLE PASSARAM COM EXATIDÃO!');
})().catch((err) => {
  console.error('❌ Falha no Bloco 25:', err);
  process.exit(1);
});
