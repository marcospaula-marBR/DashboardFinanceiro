import {
  CltAuditCategory,
  CltBatchWarning,
  CltExtractedEntry,
  CltPayrollPayload,
} from '@/services/people-clt-batch-parser.service';
import { calculateRowFinancials } from '@/services/people-hr.service';
import { Employee, MonthlyCost } from '@/types/loans';
import { findBestNameMatch } from '@/utils/nameSimilarity';

export type CellResolutionDecision =
  | 'USE_NEW'
  | 'KEEP_CURRENT'
  | 'ADD_COMPLEMENT'
  | 'PENDING_DIVERGENCE';

export type ReconciliationCellStatus = 'NEW' | 'MATCHED' | 'CONFLICT';

export const HR_CATEGORY_LABELS: Record<CltAuditCategory, string> = {
  FOLHA: 'Folha Mensal',
  VT: 'Vale Transporte (VT)',
  VR: 'Vale Refeição (VR)',
  VA_CESTA: 'Vale Alimentação / Cesta / Flash',
  VALOR_NIVEL: 'Valor Nível',
  BONIFICACAO: 'Bonificação',
  AJUDA_CUSTO: 'Ajuda de Custo',
};

export const ALL_AUDIT_CATEGORIES: CltAuditCategory[] = [
  'FOLHA',
  'VT',
  'VR',
  'VA_CESTA',
  'VALOR_NIVEL',
  'BONIFICACAO',
  'AJUDA_CUSTO',
];

export interface CellSourceBreakdown {
  fileName: string;
  pageNumber: number;
  subSource: string;
  amount: number;
  isAdditive: boolean;
  label: string;
}

export interface CellCandidateOption {
  id: string;
  subSource: string;
  label: string;
  amount: number;
  sources: CellSourceBreakdown[];
}

export interface ReconciliationSubDiff {
  field: string;
  label: string;
  fileValue: number;
  systemValue: number;
  diffAmount: number;
}

export interface ReconciliationCell {
  category: CltAuditCategory;
  categoryLabel: string;
  status: ReconciliationCellStatus;
  decision: CellResolutionDecision;
  currentValue: number;
  proposedValue: number;
  effectiveNewValue: number;
  deltaAbs: number;
  deltaPct: number | null;
  hasSourceConflict: boolean;
  selectedCandidateId: string;
  candidateOptions: CellCandidateOption[];
  sources: CellSourceBreakdown[];
  nivelLabel?: string;
  payrollPayload?: CltPayrollPayload;
  payrollSubDiffs?: ReconciliationSubDiff[];
  auditorNote?: string;
}

export interface ReconciliationRow {
  rowId: string;
  targetKey: string;
  matchedEmployeeId: string | null;
  matchedEmployeeName: string;
  extractedName: string;
  extractedCpf: string;
  matchMethod: 'CPF' | 'EXACT_NAME' | 'FUZZY_NAME' | 'MANUAL' | 'UNMATCHED';
  matchScore: number;
  empresa: string;
  competencia: string; // YYYY-MM-01
  hasExistingCostInDb: boolean;
  isIgnored: boolean;
  cells: Partial<Record<CltAuditCategory, ReconciliationCell>>;
  warnings: CltBatchWarning[];
}

export interface ReconciliationSummaryStats {
  totalRows: number;
  competenciasCount: number;
  newCellsCount: number;
  matchedCellsCount: number;
  conflictCellsCount: number;
  pendingDivergenceCount: number;
  unmatchedRowsCount: number;
  approvedCellsCount: number;
  netImpactAbs: number;
  totalCurrentInScope: number;
  totalFinalInScope: number;
}

export interface PendingDivergenceItem {
  id: string;
  competencia: string;
  empresa: string;
  employeeId: string | null;
  employeeName: string;
  cpf: string;
  category: CltAuditCategory | 'ALERTA_GERAL';
  categoryLabel: string;
  currentValue: number;
  reportedValue: number;
  deltaAbs: number;
  deltaPct: number | null;
  decisionTaken: string;
  reason: string;
  sourceSummary: string;
  auditorNote?: string;
  status: 'PENDENTE' | 'RESOLVIDA' | 'DESCARTADA';
  resolutionNote?: string;
  resolvedAt?: string;
}

export interface CltReconciliationPlan {
  rows: ReconciliationRow[];
  competencias: string[];
  stats: ReconciliationSummaryStats;
}

function round2(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function cleanCpf(cpf?: string | null): string {
  return String(cpf || '').replace(/\D/g, '');
}

function normalizeNameKey(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\b(DE\s+DE)\b/g, 'DE')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSubSourceLabel(subSource: string): string {
  switch (subSource) {
    case 'VA_MATRIZ':
      return 'VA Consolidado Matriz';
    case 'FLASH_FLEXIVEL':
      return 'Flash Flexível (Planilha VT)';
    case 'VT_PRINCIPAL':
      return 'Planilha VT Principal';
    case 'VT_DIFERENCA':
      return 'Diferença / Complemento VT';
    case 'VR_MARBRASIL':
      return 'Vale Refeição Mensal';
    case 'VA_MARBRASIL':
      return 'Vale Alimentação Mensal';
    case 'BONIFICACAO_PDF':
      return 'Planilha Nível & Bonificação';
    case 'DOMINIO_GFRANCE':
      return 'Folha Domínio (GFrance)';
    case 'DOMINIO_REALCONTABIL':
      return 'Folha Domínio (RealContábil)';
    default:
      return subSource || 'Relatório PDF';
  }
}

export function matchCltEmployee(
  extractedName: string,
  extractedCpf: string,
  employees: Employee[]
): {
  employee: Employee | null;
  method: 'CPF' | 'EXACT_NAME' | 'FUZZY_NAME' | 'UNMATCHED';
  score: number;
} {
  const cltPreferred = employees.filter(
    (e) => e.linkType !== 'PJ' && e.linkType !== 'MEI'
  );
  const pools = cltPreferred.length > 0 ? [cltPreferred, employees] : [employees];

  const targetCpf = cleanCpf(extractedCpf);
  if (targetCpf.length === 11) {
    for (const pool of pools) {
      const byCpf = pool.find((e) => cleanCpf(e.document_id) === targetCpf);
      if (byCpf) {
        return { employee: byCpf, method: 'CPF', score: 1 };
      }
    }
  }

  const normTarget = normalizeNameKey(extractedName);
  if (normTarget) {
    for (const pool of pools) {
      const exact = pool.find((e) => normalizeNameKey(e.name) === normTarget);
      if (exact) {
        return { employee: exact, method: 'EXACT_NAME', score: 1 };
      }
    }
  }

  for (const pool of pools) {
    const best = findBestNameMatch(
      extractedName.replace(/\bDE\s+DE\b/gi, 'DE'),
      pool.map((e) => ({ id: e.id, name: e.name }))
    );
    if (best.matchedEmployeeId && best.similarity >= 0.78) {
      const found = pool.find((e) => e.id === best.matchedEmployeeId) || null;
      if (found) {
        return { employee: found, method: 'FUZZY_NAME', score: round2(best.similarity) };
      }
    }
  }

  return { employee: null, method: 'UNMATCHED', score: 0 };
}

function readExistingCategoryValue(
  cost: MonthlyCost | undefined,
  category: CltAuditCategory,
  hasValorNivelInRow: boolean
): number {
  if (!cost) return 0;
  const adicionais = (cost.verbas_adicionais as Record<string, unknown> | undefined) || {};

  switch (category) {
    case 'FOLHA':
      return round2(cost.valor_holerite || cost.valor_fixo || 0);
    case 'VT':
      return round2(cost.valor_vt || 0);
    case 'VR':
      return round2(cost.valor_vr || 0);
    case 'VA_CESTA':
      return round2(cost.valor_cesta || 0);
    case 'BONIFICACAO':
      return round2(cost.valor_bonus || 0);
    case 'VALOR_NIVEL': {
      if (adicionais.valor_nivel !== undefined && adicionais.valor_nivel !== null) {
        return round2(adicionais.valor_nivel);
      }
      return hasValorNivelInRow ? round2(cost.valor_ajuda_custo || 0) : 0;
    }
    case 'AJUDA_CUSTO': {
      if (adicionais.ajuda_custo_extra !== undefined && adicionais.ajuda_custo_extra !== null) {
        return round2(adicionais.ajuda_custo_extra);
      }
      if (adicionais.valor_nivel !== undefined || hasValorNivelInRow) {
        return 0;
      }
      return round2(cost.valor_ajuda_custo || 0);
    }
    default:
      return 0;
  }
}

function computePayrollSubDiffs(
  payload: CltPayrollPayload,
  existingCost: MonthlyCost
): ReconciliationSubDiff[] {
  const fin = calculateRowFinancials(existingCost, true);
  const checks: Array<{ field: string; label: string; fileVal: number; sysVal: number }> = [
    { field: 'inss_empregado', label: 'INSS Retido', fileVal: round2(payload.inss_empregado || 0), sysVal: round2(fin.inss) },
    { field: 'irrf_empregado', label: 'IRRF Retido', fileVal: round2(payload.irrf_empregado || 0), sysVal: round2(fin.irrf) },
    { field: 'desconto_vt_6', label: 'Desconto VT (6%)', fileVal: round2(payload.desconto_vt_6 || 0), sysVal: round2(fin.descVt) },
    { field: 'valor_faltas', label: 'Faltas Descontadas', fileVal: round2(payload.valor_faltas || 0), sysVal: round2(fin.faltas) },
    { field: 'valor_consignado', label: 'Consignado / Empréstimo', fileVal: round2(payload.valor_consignado || 0), sysVal: round2(fin.consig) },
    { field: 'valor_pensao_alimenticia', label: 'Pensão / Outros Repasses', fileVal: round2(payload.valor_pensao_alimenticia || 0), sysVal: round2(fin.pensao) },
    { field: 'desconto_beneficios_folha', label: 'Desc. VR/VA em Folha', fileVal: round2(payload.desconto_beneficios_folha || 0), sysVal: round2(fin.descBeneficiosFolha) },
    { field: 'desconto_afastamentos', label: 'Afastamentos / Aviso (988)', fileVal: round2(payload.desconto_afastamentos || 0), sysVal: round2(fin.descAfastamentos) },
    { field: 'desconto_estouro_anterior', label: 'Estouro Mês Anterior (991)', fileVal: round2(payload.desconto_estouro_anterior || 0), sysVal: round2(fin.descEstouroAnterior) },
    { field: 'circulacao_pago_mes', label: 'Circulação Pago Mês (Resc./Fér.)', fileVal: round2(payload.circulacao_pago_mes || 0), sysVal: round2(fin.circulacaoPagoMes) },
    { field: 'valor_fgts', label: 'FGTS (8%)', fileVal: round2(payload.valor_fgts || 0), sysVal: round2(fin.fgts) },
  ];
  const diffs: ReconciliationSubDiff[] = [];
  for (const ch of checks) {
    const d = round2(ch.fileVal - ch.sysVal);
    if (Math.abs(d) > 0.01) {
      diffs.push({
        field: ch.field,
        label: ch.label,
        fileValue: ch.fileVal,
        systemValue: ch.sysVal,
        diffAmount: d,
      });
    }
  }
  return diffs;
}

function buildCellFromEntries(
  category: CltAuditCategory,
  entries: CltExtractedEntry[],
  existingCost: MonthlyCost | undefined,
  hasValorNivelInRow: boolean
): ReconciliationCell {
  const additiveEntries = entries.filter((e) => e.isAdditive);
  const nonAdditiveEntries = entries.filter((e) => !e.isAdditive);

  const primaryGroups = new Map<
    string,
    { subSource: string; amount: number; sources: CellSourceBreakdown[]; payload?: CltPayrollPayload; nivelLabel?: string }
  >();

  for (const e of nonAdditiveEntries) {
    const key = e.subSource || e.layoutType;
    const prev = primaryGroups.get(key) || {
      subSource: key,
      amount: 0,
      sources: [],
      payload: e.payrollPayload,
      nivelLabel: e.nivelLabel,
    };
    prev.amount = round2(prev.amount + e.amount);
    prev.sources.push({
      fileName: e.fileName,
      pageNumber: e.pageNumber,
      subSource: key,
      amount: round2(e.amount),
      isAdditive: false,
      label: getSubSourceLabel(key),
    });
    if (e.payrollPayload && !prev.payload) prev.payload = e.payrollPayload;
    if (e.nivelLabel && !prev.nivelLabel) prev.nivelLabel = e.nivelLabel;
    primaryGroups.set(key, prev);
  }

  const additiveTotal = round2(additiveEntries.reduce((s, e) => s + e.amount, 0));
  const additiveSources: CellSourceBreakdown[] = additiveEntries.map((e) => ({
    fileName: e.fileName,
    pageNumber: e.pageNumber,
    subSource: e.subSource || 'VT_DIFERENCA',
    amount: round2(e.amount),
    isAdditive: true,
    label: getSubSourceLabel(e.subSource || 'VT_DIFERENCA'),
  }));

  const candidateOptions: CellCandidateOption[] = [];
  if (primaryGroups.size === 0 && additiveEntries.length > 0) {
    candidateOptions.push({
      id: 'cand_additive_only',
      subSource: additiveEntries[0].subSource || 'VT_DIFERENCA',
      label: getSubSourceLabel(additiveEntries[0].subSource || 'VT_DIFERENCA'),
      amount: additiveTotal,
      sources: additiveSources,
    });
  } else {
    for (const grp of primaryGroups.values()) {
      const combined = round2(grp.amount + additiveTotal);
      candidateOptions.push({
        id: `cand_${grp.subSource}`,
        subSource: grp.subSource,
        label: getSubSourceLabel(grp.subSource),
        amount: combined,
        sources: [...grp.sources, ...additiveSources],
      });
    }
  }

  // Ordenação determinística de prioridade (VA Matriz antes de Flash Flexível)
  candidateOptions.sort((a, b) => {
    if (a.subSource === 'VA_MATRIZ' && b.subSource !== 'VA_MATRIZ') return -1;
    if (b.subSource === 'VA_MATRIZ' && a.subSource !== 'VA_MATRIZ') return 1;
    return 0;
  });

  const selectedCandidate = candidateOptions[0];
  const proposedValue = round2(selectedCandidate?.amount || 0);
  const distinctCandidateAmounts = new Set(candidateOptions.map((c) => round2(c.amount)));
  const hasSourceConflict = candidateOptions.length > 1 && distinctCandidateAmounts.size > 1;

  const currentValue = readExistingCategoryValue(existingCost, category, hasValorNivelInRow);
  const diffFromCurrent = Math.abs(currentValue - proposedValue);

  const selectedGroup = primaryGroups.get(selectedCandidate?.subSource || '');
  const resolvedPayrollPayload =
    selectedGroup?.payload || entries.find((e) => e.payrollPayload)?.payrollPayload;
  const payrollSubDiffs =
    category === 'FOLHA' && resolvedPayrollPayload && existingCost && currentValue > 0.01
      ? computePayrollSubDiffs(resolvedPayrollPayload, existingCost)
      : undefined;

  let status: ReconciliationCellStatus = 'MATCHED';
  let decision: CellResolutionDecision = 'KEEP_CURRENT';

  if (
    hasSourceConflict ||
    (currentValue > 0.01 && diffFromCurrent > 0.01) ||
    (currentValue > 0.01 && (payrollSubDiffs?.length || 0) > 0)
  ) {
    status = 'CONFLICT';
    decision = 'PENDING_DIVERGENCE';
  } else if (currentValue <= 0.01 && proposedValue > 0.01) {
    status = 'NEW';
    decision = 'USE_NEW';
  } else {
    status = 'MATCHED';
    decision = 'KEEP_CURRENT';
  }

  const effectiveNewValue = computeCellEffectiveValue(decision, currentValue, proposedValue);
  const deltaAbs = round2(proposedValue - currentValue);
  const deltaPct = currentValue > 0.01 ? round2(((proposedValue - currentValue) / currentValue) * 100) : null;

  return {
    category,
    categoryLabel: HR_CATEGORY_LABELS[category],
    status,
    decision,
    currentValue,
    proposedValue,
    effectiveNewValue,
    deltaAbs,
    deltaPct,
    hasSourceConflict,
    selectedCandidateId: selectedCandidate?.id || '',
    candidateOptions,
    sources: selectedCandidate?.sources || additiveSources,
    nivelLabel: selectedGroup?.nivelLabel || entries.find((e) => e.nivelLabel)?.nivelLabel,
    payrollPayload: resolvedPayrollPayload,
    payrollSubDiffs: payrollSubDiffs && payrollSubDiffs.length > 0 ? payrollSubDiffs : undefined,
  };
}

export function computeCellEffectiveValue(
  decision: CellResolutionDecision,
  currentValue: number,
  proposedValue: number
): number {
  switch (decision) {
    case 'USE_NEW':
      return round2(proposedValue);
    case 'ADD_COMPLEMENT':
      return round2(currentValue + proposedValue);
    case 'KEEP_CURRENT':
    case 'PENDING_DIVERGENCE':
    default:
      return round2(currentValue);
  }
}

export function computeReconciliationStats(rows: ReconciliationRow[]): ReconciliationSummaryStats {
  const comps = new Set<string>();
  let newCellsCount = 0;
  let matchedCellsCount = 0;
  let conflictCellsCount = 0;
  let pendingDivergenceCount = 0;
  let unmatchedRowsCount = 0;
  let approvedCellsCount = 0;
  let totalCurrentInScope = 0;
  let totalFinalInScope = 0;

  for (const row of rows) {
    if (row.competencia) comps.add(row.competencia);
    if (row.isIgnored) continue;
    if (!row.matchedEmployeeId) unmatchedRowsCount += 1;

    for (const cell of Object.values(row.cells)) {
      if (!cell) continue;
      if (cell.status === 'NEW') newCellsCount += 1;
      else if (cell.status === 'MATCHED') matchedCellsCount += 1;
      else if (cell.status === 'CONFLICT') conflictCellsCount += 1;

      if (cell.decision === 'PENDING_DIVERGENCE' || (cell.status === 'CONFLICT' && cell.decision === 'KEEP_CURRENT')) {
        pendingDivergenceCount += 1;
      }
      if (cell.decision === 'USE_NEW' || cell.decision === 'ADD_COMPLEMENT') {
        approvedCellsCount += 1;
      }

      totalCurrentInScope = round2(totalCurrentInScope + cell.currentValue);
      totalFinalInScope = round2(totalFinalInScope + cell.effectiveNewValue);
    }
  }

  return {
    totalRows: rows.length,
    competenciasCount: comps.size,
    newCellsCount,
    matchedCellsCount,
    conflictCellsCount,
    pendingDivergenceCount,
    unmatchedRowsCount,
    approvedCellsCount,
    netImpactAbs: round2(totalFinalInScope - totalCurrentInScope),
    totalCurrentInScope,
    totalFinalInScope,
  };
}

/**
 * Monta o plano completo de auditoria campo-a-campo cruzando múltiplos PDFs x Cadastro CLT x Banco atual.
 */
export function buildCltReconciliationPlan(params: {
  entries: CltExtractedEntry[];
  employees: Employee[];
  existingCosts: MonthlyCost[];
  warnings?: CltBatchWarning[];
}): CltReconciliationPlan {
  const { entries, employees, existingCosts, warnings = [] } = params;

  const existingCostMap = new Map<string, MonthlyCost>();
  for (const cost of existingCosts) {
    const compKey = String(cost.competencia || '').slice(0, 10);
    if (cost.employee_id && compKey) {
      existingCostMap.set(`${cost.employee_id}__${compKey}`, cost);
    }
  }

  // 1. Resolve matching de cada entrada
  const resolved = entries.map((entry) => {
    const m = matchCltEmployee(entry.employeeName, entry.cpf, employees);
    const targetKey = m.employee
      ? `EMP::${m.employee.id}`
      : `UNMATCHED::${normalizeNameKey(entry.employeeName)}`;
    return { entry, match: m, targetKey };
  });

  // 2. Agrupa por (targetKey, competencia)
  const grouped = new Map<
    string,
    {
      targetKey: string;
      employee: Employee | null;
      matchMethod: ReconciliationRow['matchMethod'];
      matchScore: number;
      extractedName: string;
      extractedCpf: string;
      empresa: string;
      competencia: string;
      byCategory: Map<CltAuditCategory, CltExtractedEntry[]>;
    }
  >();

  for (const item of resolved) {
    const comp = item.entry.competencia;
    if (!comp) continue;
    const rowKey = `${item.targetKey}__${comp}`;
    let grp = grouped.get(rowKey);
    if (!grp) {
      grp = {
        targetKey: item.targetKey,
        employee: item.match.employee,
        matchMethod: item.match.method,
        matchScore: item.match.score,
        extractedName: item.entry.employeeName,
        extractedCpf: item.entry.cpf || '',
        empresa: item.match.employee?.company || item.entry.empresa || '',
        competencia: comp,
        byCategory: new Map(),
      };
      grouped.set(rowKey, grp);
    } else {
      if (!grp.extractedCpf && item.entry.cpf) grp.extractedCpf = item.entry.cpf;
      if (!grp.empresa && item.entry.empresa) grp.empresa = item.entry.empresa;
    }

    const list = grp.byCategory.get(item.entry.category) || [];
    list.push(item.entry);
    grp.byCategory.set(item.entry.category, list);
  }

  // 3. Constrói linhas de conciliação e células por categoria
  const rows: ReconciliationRow[] = [];
  for (const [rowId, grp] of grouped.entries()) {
    const existingCost = grp.employee
      ? existingCostMap.get(`${grp.employee.id}__${grp.competencia}`)
      : undefined;

    const hasValorNivelInRow = grp.byCategory.has('VALOR_NIVEL');
    const cells: Partial<Record<CltAuditCategory, ReconciliationCell>> = {};

    for (const [cat, catEntries] of grp.byCategory.entries()) {
      cells[cat] = buildCellFromEntries(cat, catEntries, existingCost, hasValorNivelInRow);
    }

    const rowWarnings = warnings.filter((w) => {
      const compMatch = !w.competencia || w.competencia.includes(grp.competencia);
      const nameMatch =
        !w.employeeName ||
        normalizeNameKey(w.employeeName) === normalizeNameKey(grp.extractedName) ||
        (grp.employee && normalizeNameKey(w.employeeName) === normalizeNameKey(grp.employee.name));
      return compMatch && nameMatch && w.type !== 'PRO_LABORE_IGNORED';
    });

    rows.push({
      rowId,
      targetKey: grp.targetKey,
      matchedEmployeeId: grp.employee?.id || null,
      matchedEmployeeName: grp.employee?.name || grp.extractedName,
      extractedName: grp.extractedName,
      extractedCpf: grp.extractedCpf,
      matchMethod: grp.matchMethod,
      matchScore: grp.matchScore,
      empresa: grp.empresa,
      competencia: grp.competencia,
      hasExistingCostInDb: Boolean(existingCost),
      isIgnored: false,
      cells,
      warnings: rowWarnings,
    });
  }

  rows.sort((a, b) => {
    if (a.competencia !== b.competencia) return b.competencia.localeCompare(a.competencia);
    return a.matchedEmployeeName.localeCompare(b.matchedEmployeeName, 'pt-BR');
  });

  const competencias = Array.from(new Set(rows.map((r) => r.competencia))).sort();
  return {
    rows,
    competencias,
    stats: computeReconciliationStats(rows),
  };
}

/**
 * Permite alterar a decisão ou fonte candidata de uma célula mantendo consistência matemática.
 */
export function updateCellDecision(
  row: ReconciliationRow,
  category: CltAuditCategory,
  updates: {
    decision?: CellResolutionDecision;
    selectedCandidateId?: string;
    auditorNote?: string;
    overrideAmount?: number;
    overridePayrollPatch?: Partial<CltPayrollPayload>;
  }
): ReconciliationRow {
  const cell = row.cells[category];
  if (!cell) return row;

  let nextProposed = cell.proposedValue;
  let nextSources = cell.sources;
  let nextCandidateId = cell.selectedCandidateId;
  let nextPayrollPayload = cell.payrollPayload ? { ...cell.payrollPayload } : undefined;

  if (updates.selectedCandidateId && updates.selectedCandidateId !== cell.selectedCandidateId) {
    const foundCand = cell.candidateOptions.find((c) => c.id === updates.selectedCandidateId);
    if (foundCand) {
      nextCandidateId = foundCand.id;
      nextProposed = round2(foundCand.amount);
      nextSources = foundCand.sources;
    }
  }

  if (updates.overridePayrollPatch && nextPayrollPayload) {
    nextPayrollPayload = {
      ...nextPayrollPayload,
      ...updates.overridePayrollPatch,
    };
    const nextRetidos = round2(
      (nextPayrollPayload.inss_empregado || 0) +
        (nextPayrollPayload.irrf_empregado || 0) +
        (nextPayrollPayload.valor_consignado || 0) +
        (nextPayrollPayload.valor_pensao_alimenticia || 0) +
        (nextPayrollPayload.outros_retidos_terceiros || 0)
    );
    const nextAbatimentos = round2(
      (nextPayrollPayload.desconto_vt_6 || 0) +
        (nextPayrollPayload.valor_faltas || 0) +
        (nextPayrollPayload.desconto_beneficios_folha || 0) +
        (nextPayrollPayload.desconto_afastamentos || 0) +
        (nextPayrollPayload.desconto_estouro_anterior || 0) +
        (nextPayrollPayload.outros_abatimentos_custo || 0) +
        (nextPayrollPayload.circulacao_ja_pago_anterior || 0)
    );
    nextPayrollPayload.retidos_terceiros_total = nextRetidos;
    nextPayrollPayload.retidos_terceiros_com_fgts = round2(nextRetidos + (nextPayrollPayload.valor_fgts || 0));
    nextPayrollPayload.descontos_abatimento_custo = nextAbatimentos;
    nextProposed = round2(nextPayrollPayload.valor_holerite || nextProposed);
  }

  if (updates.overrideAmount !== undefined) {
    nextProposed = round2(Math.max(0, updates.overrideAmount));
    if (category === 'FOLHA' && nextPayrollPayload) {
      nextPayrollPayload.valor_holerite = nextProposed;
      nextPayrollPayload.valor_folha_liquido = round2(
        Math.max(0, nextProposed - (nextPayrollPayload.valor_descontos || 0))
      );
    }
  }

  const nextDecision = updates.decision ?? cell.decision;
  const nextEffective = computeCellEffectiveValue(nextDecision, cell.currentValue, nextProposed);
  let nextSubDiffs = cell.payrollSubDiffs;
  if (updates.overridePayrollPatch && nextPayrollPayload && cell.payrollSubDiffs) {
    const updated = cell.payrollSubDiffs
      .map((sd) => {
        const patchMap = nextPayrollPayload as unknown as Record<string, unknown>;
        const newFileVal = round2(Number(patchMap[sd.field] ?? sd.fileValue));
        const d = round2(newFileVal - sd.systemValue);
        return Math.abs(d) > 0.01
          ? { ...sd, fileValue: newFileVal, diffAmount: d }
          : null;
      })
      .filter((x): x is ReconciliationSubDiff => Boolean(x));
    nextSubDiffs = updated.length > 0 ? updated : undefined;
  }

  return {
    ...row,
    cells: {
      ...row.cells,
      [category]: {
        ...cell,
        selectedCandidateId: nextCandidateId,
        proposedValue: nextProposed,
        sources: nextSources,
        decision: nextDecision,
        effectiveNewValue: nextEffective,
        deltaAbs: round2(nextProposed - cell.currentValue),
        deltaPct:
          cell.currentValue > 0.01
            ? round2(((nextProposed - cell.currentValue) / cell.currentValue) * 100)
            : null,
        payrollPayload: nextPayrollPayload,
        payrollSubDiffs: nextSubDiffs,
        auditorNote: updates.auditorNote !== undefined ? updates.auditorNote : cell.auditorNote,
      },
    },
  };
}

/**
 * Re-vincula manualmente uma linha (ex.: colaborador não reconhecido) ao cadastro oficial
 * e recalcula os valores atuais do banco para todas as células da linha.
 */
export function relinkReconciliationRow(
  row: ReconciliationRow,
  employee: Employee | null,
  existingCosts: MonthlyCost[]
): ReconciliationRow {
  if (!employee) {
    return {
      ...row,
      matchedEmployeeId: null,
      matchedEmployeeName: row.extractedName,
      matchMethod: 'UNMATCHED',
      matchScore: 0,
      hasExistingCostInDb: false,
    };
  }

  const existingCost = existingCosts.find(
    (c) => c.employee_id === employee.id && String(c.competencia || '').slice(0, 10) === row.competencia
  );
  const hasValorNivelInRow = Boolean(row.cells.VALOR_NIVEL);
  const updatedCells: Partial<Record<CltAuditCategory, ReconciliationCell>> = {};

  for (const [k, cell] of Object.entries(row.cells) as Array<[CltAuditCategory, ReconciliationCell | undefined]>) {
    if (!cell) continue;
    const currentValue = readExistingCategoryValue(existingCost, k, hasValorNivelInRow);
    const diff = Math.abs(currentValue - cell.proposedValue);
    let status: ReconciliationCellStatus = 'MATCHED';
    let decision: CellResolutionDecision = 'KEEP_CURRENT';

    const payrollSubDiffs =
      k === 'FOLHA' && cell.payrollPayload && existingCost && currentValue > 0.01
        ? computePayrollSubDiffs(cell.payrollPayload, existingCost)
        : undefined;

    if (
      cell.hasSourceConflict ||
      (currentValue > 0.01 && diff > 0.01) ||
      (currentValue > 0.01 && (payrollSubDiffs?.length || 0) > 0)
    ) {
      status = 'CONFLICT';
      decision = 'PENDING_DIVERGENCE';
    } else if (currentValue <= 0.01 && cell.proposedValue > 0.01) {
      status = 'NEW';
      decision = 'USE_NEW';
    }

    updatedCells[k] = {
      ...cell,
      currentValue,
      status,
      decision,
      effectiveNewValue: computeCellEffectiveValue(decision, currentValue, cell.proposedValue),
      deltaAbs: round2(cell.proposedValue - currentValue),
      deltaPct: currentValue > 0.01 ? round2(((cell.proposedValue - currentValue) / currentValue) * 100) : null,
      payrollSubDiffs: payrollSubDiffs && payrollSubDiffs.length > 0 ? payrollSubDiffs : undefined,
    };
  }

  return {
    ...row,
    matchedEmployeeId: employee.id,
    matchedEmployeeName: employee.name,
    matchMethod: 'MANUAL',
    matchScore: 1,
    empresa: employee.company || row.empresa,
    hasExistingCostInDb: Boolean(existingCost),
    cells: updatedCells,
  };
}

/**
 * Gera os payloads finais NÃO-DESTRUTIVOS para upsert no Supabase (preservando categorias não editadas)
 * e extrai o histórico de divergências que ficaram pendentes ou não foram registradas.
 */
export function buildNonDestructiveCommitAndDivergences(
  rows: ReconciliationRow[],
  existingCosts: MonthlyCost[],
  warnings: CltBatchWarning[] = []
): {
  commitPayloads: Partial<MonthlyCost>[];
  pendingDivergences: PendingDivergenceItem[];
  touchedCompetencias: string[];
} {
  const existingCostMap = new Map<string, MonthlyCost>();
  for (const c of existingCosts) {
    if (c.employee_id && c.competencia) {
      existingCostMap.set(`${c.employee_id}__${String(c.competencia).slice(0, 10)}`, c);
    }
  }

  // Agrupa linhas válidas que compartilham o mesmo (employee_id, competencia) caso o usuário vincule manualmente
  const mergedByEmpComp = new Map<string, ReconciliationRow[]>();
  const pendingDivergences: PendingDivergenceItem[] = [];

  for (const row of rows) {
    if (row.isIgnored) continue;

    if (!row.matchedEmployeeId) {
      for (const cell of Object.values(row.cells)) {
        if (!cell || cell.proposedValue <= 0) continue;
        pendingDivergences.push({
          id: `div_${row.rowId}_${cell.category}`,
          competencia: row.competencia,
          empresa: row.empresa || 'DZM',
          employeeId: null,
          employeeName: row.extractedName,
          cpf: row.extractedCpf,
          category: cell.category,
          categoryLabel: cell.categoryLabel,
          currentValue: 0,
          reportedValue: cell.proposedValue,
          deltaAbs: cell.proposedValue,
          deltaPct: null,
          decisionTaken: 'UNMATCHED_NOT_LINKED',
          reason: 'Colaborador presente no relatório PDF não vinculado ao cadastro CLT.',
          sourceSummary: cell.sources.map((s) => `${s.fileName} (p.${s.pageNumber}): R$ ${s.amount.toFixed(2)}`).join(' + '),
          auditorNote: cell.auditorNote,
          status: 'PENDENTE',
        });
      }
      continue;
    }

    const key = `${row.matchedEmployeeId}__${row.competencia}`;
    const list = mergedByEmpComp.get(key) || [];
    list.push(row);
    mergedByEmpComp.set(key, list);

    // Coleta divergências pendentes ou recusadas pelo auditor
    for (const cell of Object.values(row.cells)) {
      if (!cell) continue;
      const isUnresolvedConflict =
        cell.status === 'CONFLICT' &&
        (cell.decision === 'PENDING_DIVERGENCE' || cell.decision === 'KEEP_CURRENT');
      const isDeclinedNew = cell.status === 'NEW' && cell.decision === 'PENDING_DIVERGENCE';

      if (isUnresolvedConflict || isDeclinedNew) {
        const reason =
          cell.decision === 'KEEP_CURRENT'
            ? 'Divergência revisada: valor anterior do banco mantido; relatório não gravado.'
            : cell.hasSourceConflict
              ? 'Conflito entre relatórios (ex.: VA Matriz × Flash Flexível) deixado pendente.'
              : 'Divergência entre valor atual do banco e relatório PDF deixada pendente para tratativa.';

        pendingDivergences.push({
          id: `div_${row.matchedEmployeeId}_${row.competencia}_${cell.category}`,
          competencia: row.competencia,
          empresa: row.empresa || 'DZM',
          employeeId: row.matchedEmployeeId,
          employeeName: row.matchedEmployeeName,
          cpf: row.extractedCpf,
          category: cell.category,
          categoryLabel: cell.categoryLabel,
          currentValue: cell.currentValue,
          reportedValue: cell.proposedValue,
          deltaAbs: cell.deltaAbs,
          deltaPct: cell.deltaPct,
          decisionTaken: cell.decision,
          reason,
          sourceSummary: cell.sources.map((s) => `${s.label} · ${s.fileName} (p.${s.pageNumber})`).join(' | '),
          auditorNote: cell.auditorNote,
          status: 'PENDENTE',
        });
      }
    }
  }

  const commitPayloads: Partial<MonthlyCost>[] = [];
  const touchedCompsSet = new Set<string>();

  for (const [key, empRows] of mergedByEmpComp.entries()) {
    const [employeeId, competencia] = key.split('__');
    const baseExisting = existingCostMap.get(key);

    let hasAnyMutation = false;
    const baseAdicionais: Record<string, unknown> = {
      ...((baseExisting?.verbas_adicionais as Record<string, unknown> | undefined) || {}),
    };

    const merged: Partial<MonthlyCost> = baseExisting
      ? {
          employee_id: employeeId,
          competencia,
          vinculo_tipo: baseExisting.vinculo_tipo || 'CLT',
          valor_fixo: Number(baseExisting.valor_fixo || 0),
          valor_holerite: Number(baseExisting.valor_holerite || 0),
          valor_adiantamento: Number(baseExisting.valor_adiantamento || 0),
          valor_hora_extra: Number(baseExisting.valor_hora_extra || 0),
          valor_adicional_not: Number(baseExisting.valor_adicional_not || 0),
          salario_familia: Number(baseExisting.salario_familia || 0),
          valor_vr: Number(baseExisting.valor_vr || 0),
          valor_vt: Number(baseExisting.valor_vt || 0),
          valor_cesta: Number(baseExisting.valor_cesta || 0),
          valor_bonus: Number(baseExisting.valor_bonus || 0),
          valor_comissao: Number(baseExisting.valor_comissao || 0),
          valor_incentivos: Number(baseExisting.valor_incentivos || 0),
          valor_ajuda_custo: Number(baseExisting.valor_ajuda_custo || 0),
          valor_ferias: Number(baseExisting.valor_ferias || 0),
          valor_rescisao: Number(baseExisting.valor_rescisao || 0),
          valor_decimo_terceiro: Number(baseExisting.valor_decimo_terceiro || 0),
          valor_descontos: Number(baseExisting.valor_descontos || 0),
          valor_faltas: Number(baseExisting.valor_faltas || 0),
          dias_faltas: Number(baseExisting.dias_faltas || 0),
          valor_consignado: Number(baseExisting.valor_consignado || 0),
          valor_pensao_alimenticia: Number(baseExisting.valor_pensao_alimenticia || 0),
          inss_empregado: Number(baseExisting.inss_empregado || 0),
          irrf_empregado: Number(baseExisting.irrf_empregado || 0),
          valor_fgts: Number(baseExisting.valor_fgts || 0),
          outros_ajustes: Number(baseExisting.outros_ajustes || 0),
          origem: baseExisting.origem || 'manual',
          observacao: baseExisting.observacao || '',
          verbas_adicionais: baseAdicionais as Record<string, number>,
        }
      : {
          employee_id: employeeId,
          competencia,
          vinculo_tipo: 'CLT',
          valor_fixo: 0,
          valor_holerite: 0,
          valor_adiantamento: 0,
          valor_hora_extra: 0,
          valor_adicional_not: 0,
          valor_vr: 0,
          valor_vt: 0,
          valor_cesta: 0,
          valor_bonus: 0,
          valor_ajuda_custo: 0,
          valor_ferias: 0,
          valor_rescisao: 0,
          valor_decimo_terceiro: 0,
          valor_descontos: 0,
          valor_liquido: 0,
          origem: 'manual',
          observacao: 'Conciliação CLT Multi-PDF',
          verbas_adicionais: baseAdicionais as Record<string, number>,
        };

    // Valores separados de Valor Nível e Ajuda de Custo Extra para nunca colidirem em valor_ajuda_custo
    let currentValorNivel = round2(
      baseAdicionais.valor_nivel !== undefined
        ? baseAdicionais.valor_nivel
        : empRows.some((r) => Boolean(r.cells.VALOR_NIVEL))
          ? merged.valor_ajuda_custo || 0
          : 0
    );
    let currentAjudaExtra = round2(
      baseAdicionais.ajuda_custo_extra !== undefined
        ? baseAdicionais.ajuda_custo_extra
        : baseAdicionais.valor_nivel !== undefined || empRows.some((r) => Boolean(r.cells.VALOR_NIVEL))
          ? 0
          : merged.valor_ajuda_custo || 0
    );

    const appliedTags: string[] = [];

    for (const r of empRows) {
      for (const cell of Object.values(r.cells)) {
        if (!cell) continue;
        if (cell.decision !== 'USE_NEW' && cell.decision !== 'ADD_COMPLEMENT') continue;

        hasAnyMutation = true;
        const targetVal = cell.effectiveNewValue;
        appliedTags.push(`${cell.categoryLabel}: R$ ${targetVal.toFixed(2)}`);

        if (cell.category === 'VT') {
          merged.valor_vt = targetVal;
        } else if (cell.category === 'VR') {
          merged.valor_vr = targetVal;
        } else if (cell.category === 'VA_CESTA') {
          merged.valor_cesta = targetVal;
        } else if (cell.category === 'BONIFICACAO') {
          merged.valor_bonus = targetVal;
        } else if (cell.category === 'VALOR_NIVEL') {
          currentValorNivel = targetVal;
          baseAdicionais.valor_nivel = targetVal;
          if (cell.nivelLabel) baseAdicionais.nivel_cargo = cell.nivelLabel;
          merged.valor_ajuda_custo = round2(currentValorNivel + currentAjudaExtra);
        } else if (cell.category === 'AJUDA_CUSTO') {
          currentAjudaExtra = targetVal;
          baseAdicionais.ajuda_custo_extra = targetVal;
          merged.valor_ajuda_custo = round2(currentValorNivel + currentAjudaExtra);
        } else if (cell.category === 'FOLHA' && cell.payrollPayload) {
          const p = cell.payrollPayload;
          const isAdd = cell.decision === 'ADD_COMPLEMENT';
          const baseAdd = (existingVal: number | undefined, newVal: number) =>
            isAdd ? round2((existingVal || 0) + newVal) : round2(newVal);

          merged.valor_fixo = baseAdd(merged.valor_fixo, p.valor_fixo);
          merged.valor_holerite = baseAdd(merged.valor_holerite, p.valor_holerite);
          merged.valor_hora_extra = baseAdd(merged.valor_hora_extra, p.valor_hora_extra);
          merged.valor_adicional_not = baseAdd(merged.valor_adicional_not, p.valor_adicional_not);
          merged.salario_familia = baseAdd(merged.salario_familia, p.salario_familia);
          merged.valor_ferias = baseAdd(merged.valor_ferias, p.valor_ferias);
          merged.valor_decimo_terceiro = baseAdd(merged.valor_decimo_terceiro, p.valor_decimo_terceiro);
          merged.valor_rescisao = baseAdd(merged.valor_rescisao, p.valor_rescisao);
          merged.outros_ajustes = baseAdd(merged.outros_ajustes, p.valor_outros_recebidos);
          merged.valor_descontos = baseAdd(merged.valor_descontos, p.valor_descontos);
          merged.inss_empregado = baseAdd(merged.inss_empregado, p.inss_empregado);
          merged.irrf_empregado = baseAdd(merged.irrf_empregado, p.irrf_empregado);
          merged.valor_adiantamento = baseAdd(merged.valor_adiantamento, p.valor_adiantamento);
          merged.valor_faltas = baseAdd(merged.valor_faltas, p.valor_faltas);
          merged.dias_faltas = baseAdd(merged.dias_faltas, p.dias_faltas);
          merged.valor_consignado = baseAdd(merged.valor_consignado, p.valor_consignado);
          merged.valor_pensao_alimenticia = baseAdd(merged.valor_pensao_alimenticia, p.valor_pensao_alimenticia);
          merged.valor_fgts = baseAdd(merged.valor_fgts, p.valor_fgts);
          baseAdicionais.desconto_vt = baseAdd(Number(baseAdicionais.desconto_vt || 0), p.desconto_vt_6);
          baseAdicionais.desconto_beneficios_folha = baseAdd(
            Number(baseAdicionais.desconto_beneficios_folha || 0),
            p.desconto_beneficios_folha || 0
          );
          baseAdicionais.desconto_afastamentos = baseAdd(
            Number(baseAdicionais.desconto_afastamentos || 0),
            p.desconto_afastamentos || 0
          );
          baseAdicionais.desconto_estouro_anterior = baseAdd(
            Number(baseAdicionais.desconto_estouro_anterior || 0),
            p.desconto_estouro_anterior || 0
          );
          baseAdicionais.outros_abatimentos_custo = baseAdd(
            Number(baseAdicionais.outros_abatimentos_custo || 0),
            p.outros_abatimentos_custo || 0
          );
          baseAdicionais.outros_retidos_terceiros = baseAdd(
            Number(baseAdicionais.outros_retidos_terceiros || 0),
            p.outros_retidos_terceiros || 0
          );
          baseAdicionais.circulacao_pago_mes = baseAdd(
            Number(baseAdicionais.circulacao_pago_mes || 0),
            p.circulacao_pago_mes || 0
          );
          baseAdicionais.circulacao_ja_pago_anterior = baseAdd(
            Number(baseAdicionais.circulacao_ja_pago_anterior || 0),
            p.circulacao_ja_pago_anterior || 0
          );
          baseAdicionais.desconto_adiantamento = merged.valor_adiantamento;
          if ((p.exception_rubricas || []).length > 0) {
            (baseAdicionais as Record<string, unknown>).excecoes_folha_auditadas = (
              p.exception_rubricas || []
            ).map((ex) => ({
              codigo: ex.codigo,
              descricao: ex.descricao,
              valor: ex.valor,
              block: ex.block,
              source: ex.source,
            }));
          }
        }
      }
    }

    if (!hasAnyMutation) continue;

    merged.verbas_adicionais = baseAdicionais as Record<string, number>;
    const financials = calculateRowFinancials(merged, true);
    merged.valor_liquido = financials.realTotal;
    if (appliedTags.length > 0) {
      merged.observacao = `Conciliação CLT Multi-PDF (${appliedTags.join('; ')})`;
    }

    touchedCompsSet.add(competencia);
    commitPayloads.push(merged);
  }

  // Registra também alertas estruturais críticos do lote (duplicidade de página / competência mista / diferença de total)
  for (const w of warnings) {
    if (w.type === 'DUPLICATE_PAGE' || w.type === 'COMPETENCE_MISMATCH_IN_PAGE' || w.type === 'TOTAL_MISMATCH') {
      pendingDivergences.push({
        id: `warn_${w.id}`,
        competencia: w.competencia || '',
        empresa: w.empresa || 'DZM',
        employeeId: null,
        employeeName: w.employeeName || `Documento ${w.fileName}`,
        cpf: '',
        category: 'ALERTA_GERAL',
        categoryLabel: 'Alerta de Documento',
        currentValue: 0,
        reportedValue: 0,
        deltaAbs: 0,
        deltaPct: null,
        decisionTaken: w.type,
        reason: w.message,
        sourceSummary: `${w.fileName} (p.${w.pageNumber})`,
        status: 'PENDENTE',
      });
    }
  }

  return {
    commitPayloads,
    pendingDivergences,
    touchedCompetencias: Array.from(touchedCompsSet).sort(),
  };
}
