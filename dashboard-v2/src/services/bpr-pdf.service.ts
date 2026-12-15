import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { 
  BprCalculationSummary, 
  BprRuleConfig, 
  BprSavedScenario,
  BprCandidateResult,
  BprCamada,
  BprCamadaVisual,
  BprCamadaFilterOption,
  BprLayerRelativeWeight,
  BprLayerSummary,
  BprLayerAdjustmentBadge,
  BprDedicatedGroupSummary
} from '@/types/bpr';

const resolveCycleSemesterLabel = (
  config: Pick<BprRuleConfig, 'cycle' | 'periodStartDate' | 'periodEndDate'>,
  variant: 'badge' | 'short' = 'badge'
): string => {
  const parseMonth = (iso?: string): number | null => {
    if (!iso) return null;
    const m = String(iso).trim().match(/^\d{4}-(\d{2})-\d{2}/);
    if (!m) return null;
    const month = parseInt(m[1], 10);
    return month >= 1 && month <= 12 ? month : null;
  };

  const startM = parseMonth(config?.periodStartDate);
  const endM = parseMonth(config?.periodEndDate);
  if (startM !== null && endM !== null) {
    if (startM >= 1 && startM <= 6 && endM >= 1 && endM <= 6) {
      return variant === 'badge' ? '1º Semestre (C1)' : '1º Semestre';
    }
    if (startM >= 7 && startM <= 12 && endM >= 7 && endM <= 12) {
      return variant === 'badge' ? '2º Semestre (C2)' : '2º Semestre';
    }
  }

  if (config?.cycle === 'ciclo_1') return variant === 'badge' ? '1º Semestre (C1)' : '1º Semestre';
  if (config?.cycle === 'ciclo_2') return variant === 'badge' ? '2º Semestre (C2)' : '2º Semestre';
  return 'Customizado';
};

const wrapPdfLinesSafe = (doc: jsPDF, text: string, maxWidthMm: number): string[] => {
  const docWithSplit = doc as unknown as { splitTextToSize?: (t: string, w: number) => string[] };
  if (typeof docWithSplit.splitTextToSize === 'function') {
    const wrapped = docWithSplit.splitTextToSize(text, maxWidthMm);
    if (Array.isArray(wrapped) && wrapped.length > 0) return wrapped;
  }
  return [text];
};

const formatDedicatedGroupFunding = (src: string, layers?: BprCamada[]): string => {
  if (src === 'selected_layers') {
    const clean = (layers || []).filter((k): k is BprCamada => k === 'E' || k === 'T' || k === 'O');
    return clean.length > 0 ? `Abate de ${clean.join(' + ')}` : 'Abate de Camadas Selecionadas';
  }
  const map: Record<string, string> = {
    total_pool: 'Abate do Bolo Geral',
    extra_bonus: 'Acréscimo Extra (Não Abate)',
    E: 'Abate da Camada E',
    T: 'Abate da Camada T',
    O: 'Abate da Camada Operacional (O)',
  };
  return map[src] || src;
};

const resolveCandidateVisualKey = (c: BprCandidateResult): BprCamadaVisual => {
  const rawCamada = String(c.camada || '').toUpperCase();
  if (rawCamada === 'E') return 'E';
  if (rawCamada === 'T') return 'T';
  if (rawCamada === 'OCLT') return 'O_CLT';
  if (c.camadaVisualKey === 'O_PJ' || c.camadaVisualKey === 'O_CLT') {
    return c.camadaVisualKey;
  }
  const labelUp = String(c.camadaLabel || '').toUpperCase();
  if (labelUp.includes('OPERACIONAL - PJ') || labelUp.includes('OPERACIONAL PJ')) return 'O_PJ';
  if (labelUp.includes('OPERACIONAL - CLT') || labelUp.includes('OPERACIONAL CLT')) return 'O_CLT';

  const linkLow = String(c.linkType || '').trim().toLowerCase();
  if (linkLow.includes('estag') || linkLow.includes('estág') || linkLow.includes('clt')) {
    return 'O_CLT';
  }
  if (
    Boolean((c.corporateName || '').trim()) ||
    ['mei', 'simples', 'pj', 'ltda', 'eireli', 'slu', 'presumido', 'real', 'sociedade', 'prestador', 'terceiriz'].some(tok =>
      linkLow.includes(tok)
    )
  ) {
    return 'O_PJ';
  }
  return 'O_CLT';
};

const formatCamadaFullLabel = (c: BprCamadaFilterOption): string => {
  if (c === 'E') return 'Estratégico (E)';
  if (c === 'T') return 'Tático (T)';
  if (c === 'O_PJ') return 'Operacional - PJ';
  if (c === 'O_CLT') return 'Operacional - CLT';
  if (c === 'O') return 'Operacional (O)';
  return c;
};

const CAMADA_VISUAL_SORT_ORDER: Record<BprCamadaVisual, number> = {
  E: 0,
  T: 1,
  O_PJ: 2,
  O_CLT: 3,
};

const compareCandidatesForReport = (a: BprCandidateResult, b: BprCandidateResult): number => {
  const orderDiff =
    CAMADA_VISUAL_SORT_ORDER[resolveCandidateVisualKey(a)] -
    CAMADA_VISUAL_SORT_ORDER[resolveCandidateVisualKey(b)];
  if (orderDiff !== 0) return orderDiff;
  const nameA = (a.corporateName || a.name || '').trim();
  const nameB = (b.corporateName || b.name || '').trim();
  return nameA.localeCompare(nameB, 'pt-BR', { sensitivity: 'base' });
};

const formatSplitPctPtBr = (val?: number): string =>
  `${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;

const formatAdditionalDeductionOriginForPdf = (
  config: BprRuleConfig,
  explicitLabel?: string
): string => {
  if (explicitLabel && explicitLabel.trim()) {
    return explicitLabel.trim();
  }
  const src = (config.additionalDeductionSource || 'total_pool') as string;
  if (src === 'extra_bonus') return 'Acréscimo de Bônus ao Total (Sem Abatimento)';
  if (src === 'own_layer') return 'Abatido da Própria Camada';
  if (src === 'E' || src === 'T' || src === 'O' || src === 'OCLT' || src === 'selected_layers') {
    const raw =
      src === 'selected_layers'
        ? (Array.isArray(config.additionalDeductionLayers) ? (config.additionalDeductionLayers as string[]).map(k => (k === 'OCLT' ? 'O' : k)) : [])
        : [src === 'OCLT' ? 'O' : src];
    const unique = (['E', 'T', 'O'] as BprCamada[]).filter(k => raw.includes(k));
    if (unique.length === 0 || unique.length === 3) {
      return 'Abatido do Total Rateado (E + T + O)';
    }
    return `Abatido de ${unique.map(formatCamadaFullLabel).join(' + ')}`;
  }
  return 'Abatido do Total Rateado (E + T + O)';
};

const formatDedicatedGroupModeAndRules = (gs: BprDedicatedGroupSummary): string => {
  const modeMap: Record<string, string> = {
    equal: 'Igualitário',
    percentage: '% por Pessoa',
    amount: 'Valor Fixo R$',
  };
  const modeLabel = modeMap[gs.distributionMode] || gs.distributionMode;
  const eligLabel = gs.eligibilityPolicy === 'follow_bpr_rules' ? 'Regras BPR' : 'Exceção Integral';
  const factorPart = gs.applyPerformanceFactor
    ? ` (Fator ${gs.reducedFactorPct ?? 75}%${gs.redistributePerformanceResidual ? ' · Redist.' : ''})`
    : ' (Sem corte)';
  return `${modeLabel} · ${eligLabel}${factorPart}`;
};

const formatDedicatedGroupMembersCount = (gs: BprDedicatedGroupSummary): string => {
  const elig = gs.eligibleMemberCount ?? gs.memberCount;
  const inel = gs.ineligibleMemberCount || 0;
  return inel > 0 ? `${elig} eleg. (+${inel} inel.)` : `${elig} eleg.`;
};

const formatCandidateFactorCell = (c: BprCandidateResult): string => {
  if (!c.dedicatedGroupId) return c.performanceFactorLabel || '100%';
  if (!c.isEligible) return 'Inelegível (BPR)';
  const pct = c.dedicatedGroupEffectiveFactorPct ?? 100;
  if (pct < 100) {
    const score = c.dedicatedGroupScorePct ?? pct;
    return `Grupo (${score}% → ${pct}%)`;
  }
  return (c.dedicatedGroupRedistributedBonus || 0) > 0
    ? `Grupo (${pct}% + redist.)`
    : `Grupo (${pct}%)`;
};

const formatIneligibilityReasonsFull = (c: BprCandidateResult): string => {
  const reasons = Array.isArray(c.ineligibilityReasons)
    ? c.ineligibilityReasons.map(r => String(r || '').trim()).filter(Boolean)
    : [];
  return reasons.length > 0 ? reasons.join('; ') : 'Não contemplado pelos critérios do ciclo';
};

const formatIneligibleClassification = (c: BprCandidateResult): string => {
  if (c.isManuallyExcluded) return 'Excluído Manual';
  if (c.hasGlosaInPeriod && !c.isExceptionApplied) return 'Glosa no Período';
  if ((c.monthlyAverageScore ?? 100) < 90) return 'Meta < 90%';
  if (c.isInactiveAtPaymentDate || !c.activeAtPaymentDate) return 'Inativo / Deslig.';
  if (!c.admittedBeforeOrAtCycleStart || !c.activeThroughoutCycle) return 'Vigência Incompleta';
  return 'Inelegível';
};

export type BprReportClassificationKey =
  | 'eligible'
  | 'inactive_at_payment'
  | 'incomplete_tenure'
  | 'glosa'
  | 'low_goal'
  | 'manual_excluded';

const normalizeIsoDateOnly = (dateStr?: string | null): string | null => {
  const raw = String(dateStr || '').trim();
  if (!raw) return null;
  const brMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  const isoPart = raw.split('T')[0].split(' ')[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoPart)) {
    return isoPart;
  }
  return null;
};

export const resolveCandidateReportClassifications = (
  c: BprCandidateResult
): BprReportClassificationKey[] => {
  if (c.isEligible) return ['eligible'];
  const keys: BprReportClassificationKey[] = [];
  if (c.isManuallyExcluded) keys.push('manual_excluded');
  if (c.isInactiveAtPaymentDate || !c.activeAtPaymentDate) keys.push('inactive_at_payment');
  if (!c.admittedBeforeOrAtCycleStart || !c.activeThroughoutCycle) keys.push('incomplete_tenure');
  if (c.hasGlosaInPeriod && !c.isExceptionApplied) keys.push('glosa');
  if ((c.monthlyAverageScore ?? 100) < 90) keys.push('low_goal');
  return keys;
};

export const formatReportClassificationLabel = (key: BprReportClassificationKey): string => {
  const map: Record<BprReportClassificationKey, string> = {
    eligible: 'Elegível / Contemplado',
    inactive_at_payment: 'Inativo na Data de Pgto',
    incomplete_tenure: 'Vigência Incompleta',
    glosa: 'Glosa no Período',
    low_goal: 'Meta < 90%',
    manual_excluded: 'Excluído Manual',
  };
  return map[key] || key;
};

const classifyIneligibilityStats = (candidates: BprCandidateResult[]) => {
  let vigenciaOrInactive = 0;
  let glosaOrGoal = 0;
  let manualExcluded = 0;

  const byVisual: Record<BprCamadaVisual, { total: number; vigencia: number; glosaMeta: number; manual: number }> = {
    E: { total: 0, vigencia: 0, glosaMeta: 0, manual: 0 },
    T: { total: 0, vigencia: 0, glosaMeta: 0, manual: 0 },
    O_PJ: { total: 0, vigencia: 0, glosaMeta: 0, manual: 0 },
    O_CLT: { total: 0, vigencia: 0, glosaMeta: 0, manual: 0 },
  };

  candidates.forEach(c => {
    const vKey = resolveCandidateVisualKey(c);
    const isManual = Boolean(c.isManuallyExcluded);
    const isGlosaGoal = Boolean(c.hasGlosaInPeriod) || (c.monthlyAverageScore ?? 100) < 90;
    const isVig = Boolean(
      c.isInactiveAtPaymentDate ||
      !c.activeAtPaymentDate ||
      !c.admittedBeforeOrAtCycleStart ||
      !c.activeThroughoutCycle
    );

    if (isManual) manualExcluded += 1;
    if (isGlosaGoal) glosaOrGoal += 1;
    if (isVig) vigenciaOrInactive += 1;

    byVisual[vKey].total += 1;
    if (isManual) byVisual[vKey].manual += 1;
    if (isGlosaGoal) byVisual[vKey].glosaMeta += 1;
    if (isVig) byVisual[vKey].vigencia += 1;
  });

  return {
    total: candidates.length,
    vigenciaOrInactive,
    glosaOrGoal,
    manualExcluded,
    byVisual,
  };
};

const formatRateioOverrideTargetLabel = (targets?: BprCamada[]): string => {
  const list = Array.isArray(targets) && targets.length > 0 ? targets : [];
  return list.length > 0 ? list.map(k => formatCamadaFullLabel(k)).join(' + ') : 'Mesma camada';
};

const formatCurrency = (val: number) => 
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

export interface BprComparisonDiff {
  diffAmount: number;
  diffPct: number | null;
  isZeroDiff: boolean;
  isNewFromZero: boolean;
}

export interface BprInlineDiffDisplay {
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
  diff: BprComparisonDiff;
}

export const resolveScenarioRealLayerDistribution = (
  candidates?: BprCandidateResult[],
  fallbackLayers?: Partial<Record<BprCamada, Pick<BprLayerSummary, 'realDistributedAmount' | 'totalLayerAmount' | 'grossLayerAmount' | 'allocatedPercentage'>>>
): { amounts: Record<BprCamada, number>; percentages: Record<BprCamada, number>; totalAmount: number } => {
  const round2Local = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
  const camadas: BprCamada[] = ['E', 'T', 'O'];
  const amounts: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };

  if (Array.isArray(candidates) && candidates.length > 0) {
    candidates.forEach(c => {
      if (!c || !c.isEligible) return;
      const val = round2Local(Number(c.allocatedAmount || 0));
      if (val <= 0) return;
      const layerKey: BprCamada = (c.camada as string) === 'OCLT'
        ? 'O'
        : (c.camada === 'E' || c.camada === 'T' ? c.camada : 'O');
      amounts[layerKey] = round2Local(amounts[layerKey] + val);
    });
  }

  let totalAmount = round2Local(amounts.E + amounts.T + amounts.O);

  if (totalAmount <= 0 && fallbackLayers) {
    const getLayerVal = (k: BprCamada, field: 'realDistributedAmount' | 'totalLayerAmount' | 'grossLayerAmount') =>
      Math.max(0, round2Local(Number(fallbackLayers[k]?.[field] || 0)));

    const realSum = round2Local(getLayerVal('E', 'realDistributedAmount') + getLayerVal('T', 'realDistributedAmount') + getLayerVal('O', 'realDistributedAmount'));
    const netSum = round2Local(getLayerVal('E', 'totalLayerAmount') + getLayerVal('T', 'totalLayerAmount') + getLayerVal('O', 'totalLayerAmount'));
    const grossSum = round2Local(getLayerVal('E', 'grossLayerAmount') + getLayerVal('T', 'grossLayerAmount') + getLayerVal('O', 'grossLayerAmount'));

    const chosenField: 'realDistributedAmount' | 'totalLayerAmount' | 'grossLayerAmount' | null =
      realSum > 0 ? 'realDistributedAmount' : netSum > 0 ? 'totalLayerAmount' : grossSum > 0 ? 'grossLayerAmount' : null;

    if (chosenField) {
      camadas.forEach(k => {
        amounts[k] = getLayerVal(k, chosenField);
      });
      totalAmount = round2Local(amounts.E + amounts.T + amounts.O);
    }
  }

  const percentages: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
  if (totalAmount <= 0) {
    return { amounts, percentages, totalAmount: 0 };
  }

  const items = camadas.map((k, idx) => {
    const exactTenths = (amounts[k] / totalAmount) * 1000;
    const snapped = Math.abs(exactTenths - Math.round(exactTenths)) < 1e-6
      ? Math.round(exactTenths)
      : exactTenths;
    const baseTenths = Math.floor(snapped);
    return {
      k,
      idx,
      hasAmount: amounts[k] > 0,
      baseTenths,
      remainder: snapped - baseTenths,
    };
  });

  let remainingTenths = 1000 - items.reduce((acc, it) => acc + it.baseTenths, 0);
  if (remainingTenths > 0) {
    const sorted = [...items]
      .filter(it => it.hasAmount)
      .sort((a, b) => (b.remainder - a.remainder) || (a.idx - b.idx));
    for (let i = 0; i < sorted.length && remainingTenths > 0; i++) {
      sorted[i].baseTenths += 1;
      remainingTenths -= 1;
    }
  } else if (remainingTenths < 0) {
    const sorted = [...items]
      .filter(it => it.baseTenths > 0)
      .sort((a, b) => (a.remainder - b.remainder) || (b.idx - a.idx));
    for (let i = 0; i < sorted.length && remainingTenths < 0; i++) {
      sorted[i].baseTenths -= 1;
      remainingTenths += 1;
    }
  }

  items.forEach(it => {
    percentages[it.k] = Number((it.baseTenths / 10).toFixed(1));
  });

  return { amounts, percentages, totalAmount };
};

export const formatRealPctDiffPp = (
  realDist: { percentages: Record<BprCamada, number>; totalAmount: number },
  refRealDist?: { percentages: Record<BprCamada, number>; totalAmount: number } | null
): string => {
  if (!refRealDist || realDist.totalAmount <= 0 || refRealDist.totalAmount <= 0) return '';
  const camadas: BprCamada[] = ['E', 'T', 'O'];
  const allZero = camadas.every(
    k => Math.abs(realDist.percentages[k] - refRealDist.percentages[k]) < 0.05
  );
  if (allZero) return '= ref.';
  const fmtPp = (k: BprCamada) => {
    const d = Number((realDist.percentages[k] - refRealDist.percentages[k]).toFixed(1));
    if (Math.abs(d) < 0.05) return `${k} 0,0`;
    return `${k} ${d > 0 ? '+' : ''}${d.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
  };
  return `${fmtPp('E')} · ${fmtPp('T')} · ${fmtPp('O')} p.p.`;
};

export const formatRealDistributionSummaryLine = (
  realDist: { amounts: Record<BprCamada, number>; percentages: Record<BprCamada, number>; totalAmount: number },
  refRealDist?: { percentages: Record<BprCamada, number>; totalAmount: number } | null
): string => {
  if (!realDist || realDist.totalAmount <= 0) return '';
  const baseLine =
    `Rateio Real Pós-Ajustes: Estratégico ${formatSplitPctPtBr(realDist.percentages.E)} (${formatCurrency(realDist.amounts.E)})` +
    ` | Tático ${formatSplitPctPtBr(realDist.percentages.T)} (${formatCurrency(realDist.amounts.T)})` +
    ` | Operacional ${formatSplitPctPtBr(realDist.percentages.O)} (${formatCurrency(realDist.amounts.O)})`;
  const ppDiff = formatRealPctDiffPp(realDist, refRealDist);
  return ppDiff ? `${baseLine} [vs Ref.: ${ppDiff}]` : baseLine;
};

export const resolveEffectiveReferenceScenarioId = (
  scenarios: BprSavedScenario[],
  referenceScenarioId?: string | null
): string | undefined => {
  if (referenceScenarioId && scenarios.some(s => s.id === referenceScenarioId)) {
    return referenceScenarioId;
  }
  const baseline = scenarios.find(s => s.isBaseline === true);
  if (baseline) {
    return baseline.id;
  }
  return scenarios[0]?.id;
};

export const computeComparisonDiff = (
  currentValue: number,
  referenceValue: number
): BprComparisonDiff => {
  const cur = Number.isFinite(currentValue) ? currentValue : 0;
  const ref = Number.isFinite(referenceValue) ? referenceValue : 0;
  const rawDiff = Number((cur - ref).toFixed(2));
  const isZeroDiff = Math.abs(rawDiff) < 0.01;
  const isNewFromZero = !isZeroDiff && Math.abs(ref) < 0.01 && cur > 0;
  const diffPct = Math.abs(ref) >= 0.01
    ? Number(((rawDiff / Math.abs(ref)) * 100).toFixed(1))
    : null;

  return {
    diffAmount: isZeroDiff ? 0 : rawDiff,
    diffPct: isZeroDiff ? 0 : diffPct,
    isZeroDiff,
    isNewFromZero,
  };
};

export const formatInlineCurrencyDiff = (
  currentValue: number,
  referenceValue: number
): BprInlineDiffDisplay => {
  const diff = computeComparisonDiff(currentValue, referenceValue);
  if (diff.isZeroDiff) {
    return { text: '= ref.', tone: 'neutral', diff };
  }

  const sign = diff.diffAmount > 0 ? '+' : '-';
  const absFormatted = formatCurrency(Math.abs(diff.diffAmount));
  const pctSuffix = diff.isNewFromZero
    ? ' (Novo)'
    : diff.diffPct !== null
      ? ` (${sign}${Math.abs(diff.diffPct).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%)`
      : '';

  return {
    text: `${sign}${absFormatted}${pctSuffix}`,
    tone: diff.diffAmount > 0 ? 'positive' : 'negative',
    diff,
  };
};

export const formatInlineCountDiff = (
  currentCount: number,
  referenceCount: number,
  unitSuffix = 'fav.'
): { text: string; tone: 'positive' | 'negative' | 'neutral'; diffCount: number } => {
  const cur = Number.isFinite(currentCount) ? currentCount : 0;
  const ref = Number.isFinite(referenceCount) ? referenceCount : 0;
  const diffCount = cur - ref;
  if (diffCount === 0) {
    return { text: '= ref.', tone: 'neutral', diffCount: 0 };
  }
  const sign = diffCount > 0 ? '+' : '-';
  const absCount = Math.abs(diffCount);
  const pct = ref > 0
    ? ` (${sign}${Math.abs(Number(((diffCount / ref) * 100).toFixed(1))).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%)`
    : ref === 0 && cur > 0
      ? ' (Novo)'
      : '';
  const unitPart = unitSuffix ? ` ${unitSuffix}` : '';
  return {
    text: `${sign}${absCount}${unitPart}${pct}`,
    tone: diffCount > 0 ? 'positive' : 'negative',
    diffCount,
  };
};

const formatPctPtBr = (val?: number) =>
  `${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const formatMultiplePtBr = (val?: number) =>
  `${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`;

type ScenarioRelativeWeightsBundle = {
  E: BprLayerRelativeWeight;
  T: BprLayerRelativeWeight;
  O: BprLayerRelativeWeight;
  overall: BprLayerRelativeWeight;
};

const formatScenarioWeightLine = (
  sc: BprSavedScenario,
  bundle?: ScenarioRelativeWeightsBundle
): string => {
  const ePct = bundle ? (bundle.E.eligibleWithHistoryCount > 0 ? bundle.E.bprMultipleOfMonthlyAvg : 0) : ((sc.summary.layers?.E?.eligibleWithHistoryCount || 0) > 0 ? (sc.summary.layers?.E?.bprMultipleOfMonthlyAvg || 0) : 0);
  const tPct = bundle ? (bundle.T.eligibleWithHistoryCount > 0 ? bundle.T.bprMultipleOfMonthlyAvg : 0) : ((sc.summary.layers?.T?.eligibleWithHistoryCount || 0) > 0 ? (sc.summary.layers?.T?.bprMultipleOfMonthlyAvg || 0) : 0);
  const oPct = bundle ? (bundle.O.eligibleWithHistoryCount > 0 ? bundle.O.bprMultipleOfMonthlyAvg : 0) : ((sc.summary.layers?.O?.eligibleWithHistoryCount || 0) > 0 ? (sc.summary.layers?.O?.bprMultipleOfMonthlyAvg || 0) : 0);
  const gPct = bundle ? (bundle.overall.eligibleWithHistoryCount > 0 ? bundle.overall.bprMultipleOfMonthlyAvg : 0) : ((sc.summary.overallRelativeWeight?.eligibleWithHistoryCount || 0) > 0 ? (sc.summary.overallRelativeWeight?.bprMultipleOfMonthlyAvg || 0) : 0);
  if (ePct === 0 && tPct === 0 && oPct === 0 && gPct === 0) return '—';
  return `E: ${ePct > 0 ? formatMultiplePtBr(ePct) : '—'} | T: ${tPct > 0 ? formatMultiplePtBr(tPct) : '—'} | O: ${oPct > 0 ? formatMultiplePtBr(oPct) : '—'} | Geral: ${gPct > 0 ? formatMultiplePtBr(gPct) : '—'}`;
};

const escapeHtml = (str?: string) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const buildLayerAdjustmentBadgesForPdf = (
  layer?: Partial<BprLayerSummary> | null
): BprLayerAdjustmentBadge[] => {
  if (!layer) return [];
  const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
  const badges: BprLayerAdjustmentBadge[] = [];

  const floorLocksAdj = round2(Number(layer.rateioOverrideAdjustment || 0));
  if (Math.abs(floorLocksAdj) >= 0.01) {
    badges.push({
      kind: 'floor_locks',
      label: 'Piso/Trav.',
      amount: floorLocksAdj,
      tone: floorLocksAdj > 0 ? 'positive' : 'negative',
    });
  }

  const dedGroups = round2(Number(layer.dedicatedGroupsDeductedFromLayer || 0));
  if (dedGroups >= 0.01) {
    badges.push({
      kind: 'dedicated_groups',
      label: 'Grupos',
      amount: round2(-dedGroups),
      tone: 'negative',
    });
  }

  const additionalDed = round2(Number(layer.additionalDeductedFromLayer || 0));
  if (additionalDed >= 0.01) {
    badges.push({
      kind: 'additionals',
      label: 'Adicionais',
      amount: round2(-additionalDed),
      tone: 'negative',
    });
  }

  const lockedCount = Math.max(0, Math.round(Number(layer.lockedCount || 0)));
  if (lockedCount > 0) {
    badges.push({
      kind: 'locked_members',
      label: lockedCount === 1 ? '1 fixado' : `${lockedCount} fixados`,
      amount: round2(Number(layer.lockedTotalAmount || 0)),
      count: lockedCount,
      tone: 'neutral',
    });
  }

  return badges;
};

export const formatLayerAdjustmentBadgesText = (
  layer?: Partial<BprLayerSummary> | null
): string => {
  const badges = buildLayerAdjustmentBadgesForPdf(layer);
  if (badges.length === 0) return '';
  return badges
    .map(b => {
      const valStr =
        b.kind === 'locked_members'
          ? formatCurrency(b.amount)
          : `${b.amount > 0 ? '+' : '-'}${formatCurrency(Math.abs(b.amount))}`;
      return `${b.label}: ${valStr}`;
    })
    .join(' · ');
};

const renderLayerBadgePillsHtml = (
  badges: BprLayerAdjustmentBadge[],
  marginCss: string
): string =>
  badges
    .map(b => {
      const style =
        b.tone === 'positive'
          ? 'background: #ecfdf5; color: #065f46; border: 1px solid #6ee7b7;'
          : b.tone === 'negative'
            ? 'background: #fffbeb; color: #92400e; border: 1px solid #fcd34d;'
            : 'background: #f8fafc; color: #334155; border: 1px solid #cbd5e1;';
      const valStr =
        b.kind === 'locked_members'
          ? formatCurrency(b.amount)
          : `${b.amount > 0 ? '+' : '-'}${formatCurrency(Math.abs(b.amount))}`;
      const prefix = b.kind === 'locked_members' ? '&#128274; ' : '';
      return `<span style="display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 8px; font-weight: 700; ${marginCss} ${style}">${prefix}${escapeHtml(b.label)}: <strong style="font-family: monospace;">${escapeHtml(valStr)}</strong></span>`;
    })
    .join('');

export const formatLayerAdjustmentBadgesHtml = (
  layer?: Partial<BprLayerSummary> | null
): string => {
  const badges = buildLayerAdjustmentBadgesForPdf(layer);
  if (badges.length === 0) return '';
  return `<div style="margin-top: 3px; line-height: 1.35;">${renderLayerBadgePillsHtml(badges, 'margin: 2px 3px 0 0;')}</div>`;
};

export const formatScenarioLayerAdjustmentsSummaryLine = (
  layers?: Partial<Record<BprCamada, Partial<BprLayerSummary>>> | null
): string => {
  if (!layers) return '';
  const parts = (['E', 'T', 'O'] as BprCamada[])
    .map(k => {
      const txt = formatLayerAdjustmentBadgesText(layers[k]);
      return txt ? `${k}: ${txt}` : '';
    })
    .filter(Boolean);
  return parts.length > 0 ? `Ajustes por camada — ${parts.join(' | ')}` : '';
};

export const formatScenarioLayerAdjustmentsHtml = (
  layers?: Partial<Record<BprCamada, Partial<BprLayerSummary>>> | null
): string => {
  if (!layers) return '';
  const rows = (['E', 'T', 'O'] as BprCamada[])
    .map(k => {
      const badges = buildLayerAdjustmentBadgesForPdf(layers[k]);
      if (badges.length === 0) return '';
      const inlineBadges = renderLayerBadgePillsHtml(badges, 'margin: 1px 3px 1px 0;');
      return `<div style="margin-top: 2px;"><strong style="font-size: 8px; color: #475569; margin-right: 3px;">${k}:</strong>${inlineBadges}</div>`;
    })
    .filter(Boolean);
  if (rows.length === 0) return '';
  return `<div style="margin-top: 4px; padding-top: 3px; border-top: 1px dashed #cbd5e1; font-size: 8px;">${rows.join('')}</div>`;
};

const formatDatePtBr = (dateStr?: string) => {
  if (!dateStr) return '-';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return clean;
};

const normalizeSearchText = (str?: string) =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export interface BprPdfMeta {
  scenarioName?: string;
  studyDate?: string;
  criteria?: string;
  changeNotes?: string;
  additionalDeductionSourceLabel?: string;
  // Filtros de seleção para o relatório
  eligibilityFilter?: 'all' | 'eligible_only' | 'ineligible_only';
  selectedCamadas?: BprCamadaFilterOption[];
  selectedCompanies?: string[];
  selectedDedicatedGroupIds?: string[]; // vazio = todos; '__ALL_DEDICATED__' | '__STANDARD_LAYERS__' | IDs de grupos
  selectedDedicatedGroupLabels?: string[];
  startDateFrom?: string;
  startDateTo?: string;
  endDateFrom?: string;
  endDateTo?: string;
  selectedClassifications?: BprReportClassificationKey[];
  nameQuery?: string;
  includeSummaryCards?: boolean;
  includeLayerSummary?: boolean;
  includeSignatures?: boolean;
}

const formatExtraScopeFiltersSummary = (meta?: BprPdfMeta): string => {
  if (!meta) return '';
  const parts: string[] = [];

  const fmtRange = (label: string, fromRaw?: string, toRaw?: string) => {
    const fromIso = normalizeIsoDateOnly(fromRaw);
    const toIso = normalizeIsoDateOnly(toRaw);
    if (fromIso && toIso) {
      parts.push(`${label}: ${formatDatePtBr(fromIso)} a ${formatDatePtBr(toIso)}`);
    } else if (fromIso) {
      parts.push(`${label}: a partir de ${formatDatePtBr(fromIso)}`);
    } else if (toIso) {
      parts.push(`${label}: até ${formatDatePtBr(toIso)}`);
    }
  };

  fmtRange('Início Relação', meta.startDateFrom, meta.startDateTo);
  fmtRange('Término Relação', meta.endDateFrom, meta.endDateTo);

  if (Array.isArray(meta.selectedClassifications) && meta.selectedClassifications.length > 0) {
    const labels = meta.selectedClassifications.map(formatReportClassificationLabel);
    parts.push(`Classificação: ${labels.join(', ')}`);
  }

  return parts.length > 0 ? `  •  ${parts.join('  •  ')}` : '';
};

export interface ScenarioComparisonItem {
  employeeId: string;
  name: string;
  corporateName?: string;
  company: string;
  department: string;
  jobRole: string;
  camadaLabel: string;
  camadaVisualKey?: BprCamadaVisual;
  scenarioValues: Record<string, {
    amount: number;
    isEligible: boolean;
    dedicatedGroupName?: string;
    diffFromRef?: number;
    diffPctFromRef?: number | null;
    isReference?: boolean;
  }>;
  delta?: number;
  referenceScenarioId?: string;
  hasVariationFromRef?: boolean;
}

export interface DedicatedGroupComparisonRow {
  groupKey: string;
  groupName: string;
  scenarioValues: Record<string, {
    allocatedTotal: number;
    poolAmount: number;
    memberCount: number;
    distributionMode?: string;
    fundingSource?: string;
    diffAmountFromRef?: number;
    diffPctFromRef?: number | null;
    diffMembersFromRef?: number;
    isReference?: boolean;
  }>;
  deltaAmount?: number;
  deltaMembers?: number;
  referenceScenarioId?: string;
}

export class BprPdfService {

  /**
   * Filtra a relação de colaboradores conforme os parâmetros de recorte do relatório
   */
  static filterCandidates(candidates: BprCandidateResult[], meta?: BprPdfMeta): BprCandidateResult[] {
    // PADRÃO EXECUTIVO: Somente Elegíveis
    const eligibilityFilter = meta?.eligibilityFilter || 'eligible_only';
    const selectedCamadas = meta?.selectedCamadas || ['E', 'T', 'O_PJ', 'O_CLT'];
    const selectedCompanies = (meta?.selectedCompanies || []).map(c => c.trim().toLowerCase());
    const selectedDedicatedGroupIds = meta?.selectedDedicatedGroupIds || [];
    const nameTokens = String(meta?.nameQuery || '')
      .split(',')
      .map(t => normalizeSearchText(t))
      .filter(Boolean);

    return candidates.filter(c => {
      // 1. Filtro de Elegibilidade
      if (eligibilityFilter === 'eligible_only' && !c.isEligible) return false;
      if (eligibilityFilter === 'ineligible_only' && c.isEligible) return false;

      // 2. Filtro de Camadas / Perfis (inclui separação visual Operacional - PJ vs Operacional - CLT)
      if (selectedCamadas.length > 0) {
        const visualKey = resolveCandidateVisualKey(c);
        const matchesLayer =
          selectedCamadas.includes(visualKey) ||
          (selectedCamadas.includes('O') && (visualKey === 'O_PJ' || visualKey === 'O_CLT'));
        if (!matchesLayer) return false;
      }

      // 3. Filtro de Grupos de Montante Específico (opcional)
      if (selectedDedicatedGroupIds.length > 0) {
        const allowAllDedicated = selectedDedicatedGroupIds.includes('__ALL_DEDICATED__');
        const allowStandardLayers = selectedDedicatedGroupIds.includes('__STANDARD_LAYERS__');
        const matchesSpecificGroup = Boolean(
          c.dedicatedGroupId && selectedDedicatedGroupIds.includes(c.dedicatedGroupId)
        );
        const matchesGroupFilter =
          (allowAllDedicated && Boolean(c.dedicatedGroupId)) ||
          (allowStandardLayers && !c.dedicatedGroupId) ||
          matchesSpecificGroup;
        if (!matchesGroupFilter) return false;
      }

      // 4. Filtro de Empresas
      if (selectedCompanies.length > 0) {
        const comp = (c.company || '').trim().toLowerCase();
        if (!selectedCompanies.includes(comp)) return false;
      }

      // 5. Filtro por Nome (sem acentos; suporta múltiplos nomes separados por vírgula)
      if (nameTokens.length > 0) {
        const haystack = normalizeSearchText(`${c.name} ${c.corporateName || ''} ${c.responsibleName || ''} ${c.dedicatedGroupName || ''}`);
        const matchesAny = nameTokens.some(token => haystack.includes(token));
        if (!matchesAny) return false;
      }

      // 6. Filtro por Data de Início da Relação
      const startFromIso = normalizeIsoDateOnly(meta?.startDateFrom);
      const startToIso = normalizeIsoDateOnly(meta?.startDateTo);
      if (startFromIso || startToIso) {
        const candStartIso = normalizeIsoDateOnly(c.startDate);
        if (!candStartIso) return false;
        if (startFromIso && candStartIso < startFromIso) return false;
        if (startToIso && candStartIso > startToIso) return false;
      }

      // 7. Filtro por Data de Término da Relação
      const endFromIso = normalizeIsoDateOnly(meta?.endDateFrom);
      const endToIso = normalizeIsoDateOnly(meta?.endDateTo);
      if (endFromIso || endToIso) {
        const candEndIso = normalizeIsoDateOnly(c.realResignationDate || c.resignationDate);
        if (!candEndIso) return false;
        if (endFromIso && candEndIso < endFromIso) return false;
        if (endToIso && candEndIso > endToIso) return false;
      }

      // 8. Filtro por Classificação (Elegível / Inativo na data / Vigência incompleta / Glosa / Meta <90% / Excluído manual)
      if (Array.isArray(meta?.selectedClassifications) && meta.selectedClassifications.length > 0) {
        const candClasses = resolveCandidateReportClassifications(c);
        const matchesClass = meta.selectedClassifications.some(cls => candClasses.includes(cls));
        if (!matchesClass) return false;
      }

      return true;
    }).sort(compareCandidatesForReport);
  }

  /**
   * Exporta arquivo PDF vetorial executivo da apuração BPR via jsPDF + autoTable
   */
  static exportBprPdf(
    summary: BprCalculationSummary,
    config: BprRuleConfig,
    meta?: BprPdfMeta
  ): void {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4'
    });

    const cycleLabel = resolveCycleSemesterLabel(config, 'badge');

    const scenarioTitle = meta?.scenarioName || `Apuração BPR ${cycleLabel} ${config.year}`;
    const studyDateFormatted = meta?.studyDate ? formatDatePtBr(meta.studyDate) : formatDatePtBr(new Date().toISOString().slice(0, 10));

    // Filtragem dos favorecidos para o relatório
    const isIneligibleOnlyReport = meta?.eligibilityFilter === 'ineligible_only';
    const filteredCandidates = this.filterCandidates(summary.candidates || [], meta);
    const totalFilteredRateio = filteredCandidates.reduce((s, c) => s + (c.isEligible ? (c.rateioAmount ?? c.allocatedAmount) : 0), 0);
    const totalFilteredAdditional = filteredCandidates.reduce((s, c) => s + (c.isEligible ? (c.additionalAmount || 0) : 0), 0);
    const totalFilteredDistributed = filteredCandidates.reduce((s, c) => s + (c.isEligible ? c.allocatedAmount : 0), 0);
    const totalFilteredPeriodReceived = filteredCandidates.reduce((s, c) => s + (c.isEligible ? (c.periodReceivedTotal || 0) : 0), 0);
    const totalFilteredEligible = filteredCandidates.filter(c => c.isEligible).length;
    const totalFilteredIneligible = filteredCandidates.filter(c => !c.isEligible).length;
    const ineligibleStats = classifyIneligibilityStats(filteredCandidates);

    // Cabeçalho Principal Executivo
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(isIneligibleOnlyReport ? 190 : 15, isIneligibleOnlyReport ? 18 : 23, isIneligibleOnlyReport ? 60 : 42);
    doc.text(
      isIneligibleOnlyReport
        ? 'RELATÓRIO EXECUTIVO DE NÃO CONTEMPLADOS — BPR'
        : 'RELATÓRIO EXECUTIVO DE APURAÇÃO BPR',
      14,
      15
    );

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105); // slate-600
    doc.text(
      isIneligibleOnlyReport
        ? 'BÔNUS POR PARTICIPAÇÃO NOS RESULTADOS • AUDITORIA DE INELEGÍVEIS / EXCLUÍDOS E MOTIVOS'
        : 'BÔNUS POR PARTICIPAÇÃO NOS RESULTADOS • APURAÇÃO DETERMINÍSTICA PER CAPITA',
      14,
      21
    );

    const eligLabel = meta?.eligibilityFilter === 'all' 
      ? 'Todos (Elegíveis + Inelegíveis)' 
      : meta?.eligibilityFilter === 'ineligible_only' 
        ? 'Apenas Inelegíveis / Excluídos' 
        : 'Apenas Favorecidos Elegíveis';
    const camadasLabel = (meta?.selectedCamadas || ['E', 'T', 'O_PJ', 'O_CLT']).map(formatCamadaFullLabel).join(', ');
    const compsLabel = (meta?.selectedCompanies && meta.selectedCompanies.length > 0) ? meta.selectedCompanies.join(', ') : 'Todas';
    const groupsFilterLabel = (meta?.selectedDedicatedGroupLabels && meta.selectedDedicatedGroupLabels.length > 0)
      ? `  •  Grupos: ${meta.selectedDedicatedGroupLabels.join(', ')}`
      : (meta?.selectedDedicatedGroupIds && meta.selectedDedicatedGroupIds.length > 0)
        ? `  •  Grupos: ${meta.selectedDedicatedGroupIds.map(id => id === '__ALL_DEDICATED__' ? 'Somente Grupos Específicos' : id === '__STANDARD_LAYERS__' ? 'Somente Camadas' : id).join(', ')}`
        : '';
    const nameLabel = meta?.nameQuery?.trim() ? `  •  Favorecido: "${meta.nameQuery.trim()}"` : '';
    const extraFiltersLabel = formatExtraScopeFiltersSummary(meta);

    const realDist = resolveScenarioRealLayerDistribution(summary.candidates, summary.layers);
    const realDistLine = formatRealDistributionSummaryLine(realDist);

    const rawCriteria = meta?.criteria
      ? meta.criteria
      : `Modo: ${config.splitMode === 'amount' ? 'Valor Fixo R$' : 'Percentual'} | Partic. Real: E (${formatSplitPctPtBr(realDist.percentages.E)}), T (${formatSplitPctPtBr(realDist.percentages.T)}), O (${formatSplitPctPtBr(realDist.percentages.O)})`;
    const needsRealAppend =
      Boolean(meta?.criteria) &&
      Boolean(realDistLine) &&
      !rawCriteria.includes('Participação Real:') &&
      !rawCriteria.includes('Rateio Real Pós-Ajustes:');
    const criteriaText = needsRealAppend ? `${rawCriteria}\n${realDistLine}` : rawCriteria;
    const recorteLine = `${eligLabel}  •  Camadas: ${camadasLabel}  •  Empresas: ${compsLabel}${groupsFilterLabel}${nameLabel}${extraFiltersLabel}  •  Total no Recorte: ${filteredCandidates.length}`;

    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    const titleLines = wrapPdfLinesSafe(doc, scenarioTitle, 222);
    const studyDateText = `${studyDateFormatted}  (Vigência: ${formatDatePtBr(config.periodStartDate)} a ${formatDatePtBr(config.periodEndDate)} · Pgto: ${formatDatePtBr(config.paymentDate)})`;
    const criteriaLines = wrapPdfLinesSafe(doc, criteriaText, 218);
    const recorteLines = wrapPdfLinesSafe(doc, recorteLine, 212);

    const lineH = 3.8;
    const gap = 1.4;
    const metaBoxY = 24;
    const metaBoxH =
      4.5 +
      titleLines.length * lineH + gap +
      lineH + gap +
      criteriaLines.length * lineH + gap +
      recorteLines.length * lineH + 3.5;

    // Box de Metadados do Estudo & Filtros Aplicados (altura dinâmica sem truncar descrição ou título)
    doc.setFillColor(248, 250, 252); // slate-50
    doc.setDrawColor(226, 232, 240); // slate-200
    doc.roundedRect(14, metaBoxY, 269, metaBoxH, 2, 2, 'FD');

    let cursorY = metaBoxY + 5;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('CENÁRIO / ESTUDO:', 18, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(titleLines, 55, cursorY);
    cursorY += titleLines.length * lineH + gap;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('DATA DO ESTUDO:', 18, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(studyDateText, 55, cursorY);
    cursorY += lineH + gap;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('CRITÉRIOS / PREMISSAS:', 18, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(criteriaLines, 58, cursorY);
    cursorY += criteriaLines.length * lineH + gap;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(5, 150, 105);
    doc.text('RECORTE DESTE RELATÓRIO:', 18, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(recorteLines, 65, cursorY);

    let nextY = metaBoxY + metaBoxH + 4;

    // Bloco Opcional: Explicação das Alterações informada pelo usuário ao exportar PDF
    const changeNotesClean = String(meta?.changeNotes || '').trim();
    if (changeNotesClean) {
      doc.setFontSize(8);
      const wrappedNotes: string[] = doc.splitTextToSize(changeNotesClean, 258);
      const notesBoxH = 7 + wrappedNotes.length * 3.8;
      doc.setFillColor(255, 251, 235); // amber-50
      doc.setDrawColor(253, 230, 138); // amber-200
      doc.roundedRect(14, nextY, 269, notesBoxH, 2, 2, 'FD');
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(180, 83, 9);
      doc.text('NOTAS / EXPLICAÇÃO DAS ALTERAÇÕES:', 18, nextY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(8);
      doc.text(wrappedNotes, 18, nextY + 9);
      nextY += notesBoxH + 4;
    }

    // Cards de Resumo Financeiro / Não Contemplados (Opcional)
    if (meta?.includeSummaryCards !== false) {
      const boxW = 63;
      const boxH = 14;
      const gap = 5.5;

      if (isIneligibleOnlyReport) {
        // Card 1: Total Não Contemplados
        doc.setFillColor(255, 241, 242);
        doc.setDrawColor(254, 205, 211);
        doc.roundedRect(14, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(190, 18, 60);
        doc.text('TOTAL NÃO CONTEMPLADOS', 18, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(136, 19, 55);
        doc.text(`${ineligibleStats.total} favorecido(s)`, 18, nextY + 10.5);

        // Card 2: Vigência / Inativos
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(14 + boxW + gap, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('VIGÊNCIA / INATIVOS', 18 + boxW + gap, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${ineligibleStats.vigenciaOrInactive} favorecido(s)`, 18 + boxW + gap, nextY + 10.5);

        // Card 3: Glosas / Metas < 90%
        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(253, 230, 138);
        doc.roundedRect(14 + (boxW + gap) * 2, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(180, 83, 9);
        doc.text('GLOSAS / METAS < 90%', 18 + (boxW + gap) * 2, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(146, 64, 14);
        doc.text(`${ineligibleStats.glosaOrGoal} favorecido(s)`, 18 + (boxW + gap) * 2, nextY + 10.5);

        // Card 4: Excluídos Manualmente
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(14 + (boxW + gap) * 3, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('EXCLUÍDOS MANUALMENTE', 18 + (boxW + gap) * 3, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${ineligibleStats.manualExcluded} favorecido(s)`, 18 + (boxW + gap) * 3, nextY + 10.5);

        nextY += boxH + 4;
      } else {
        // Card 1: Montante Total
        doc.setFillColor(240, 253, 244);
        doc.setDrawColor(187, 247, 208);
        doc.roundedRect(14, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(5, 150, 105);
        doc.text('MONTANTE TOTAL PREVISTO', 18, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(6, 95, 70);
        doc.text(formatCurrency(summary.totalPoolAmount), 18, nextY + 10.5);

        // Card 2: Total Rateado no Recorte
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(14 + boxW + gap, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('TOTAL RATEADO NO RECORTE', 18 + boxW + gap, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(formatCurrency(totalFilteredDistributed), 18 + boxW + gap, nextY + 10.5);

        // Card 3: Elegíveis no Recorte
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(14 + (boxW + gap) * 2, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('ELEGÍVEIS NO RECORTE', 18 + (boxW + gap) * 2, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${totalFilteredEligible} elegíveis  (${totalFilteredIneligible} fora)`, 18 + (boxW + gap) * 2, nextY + 10.5);

        // Card 4: Resíduo Global
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(253, 230, 138);
        doc.roundedRect(14 + (boxW + gap) * 3, nextY, boxW, boxH, 2, 2, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(180, 83, 9);
        doc.text('RESÍDUO GLOBAL NÃO RATEADO', 18 + (boxW + gap) * 3, nextY + 4.5);
        doc.setFontSize(10.5);
        doc.setTextColor(146, 64, 14);
        doc.text(formatCurrency(summary.residualAmount), 18 + (boxW + gap) * 3, nextY + 10.5);

        nextY += boxH + 4;
      }
    }

    // Tabela 1: Resumo das Camadas (Opcional)
    if (meta?.includeLayerSummary !== false && isIneligibleOnlyReport) {
      const layerIneligibleRows = (['E', 'T', 'O_PJ', 'O_CLT'] as BprCamadaVisual[]).map(vk => {
        const bucket = ineligibleStats.byVisual[vk];
        return [
          formatCamadaFullLabel(vk),
          `${bucket.total} favorecido(s)`,
          `${bucket.vigencia}`,
          `${bucket.glosaMeta}`,
          `${bucket.manual}`,
        ];
      });
      autoTable(doc, {
        startY: nextY,
        head: [['Camada / Perfil', 'Qtd. Não Contemplados', 'Vigência / Inativos', 'Glosas / Metas < 90%', 'Excluídos Manualmente']],
        body: layerIneligibleRows,
        theme: 'grid',
        headStyles: {
          fillColor: [190, 18, 60],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5,
          halign: 'left'
        },
        bodyStyles: {
          fontSize: 7.5,
          textColor: [30, 41, 59]
        },
        columnStyles: {
          0: { cellWidth: 75, fontStyle: 'bold' },
          1: { cellWidth: 50, halign: 'center', fontStyle: 'bold' },
          2: { cellWidth: 48, halign: 'center' },
          3: { cellWidth: 48, halign: 'center' },
          4: { cellWidth: 48, halign: 'center' },
        },
        margin: { left: 14, right: 14 }
      });
      const docWithLast = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
      nextY = docWithLast.lastAutoTable?.finalY ? docWithLast.lastAutoTable.finalY + 4 : nextY + 26;
    } else if (meta?.includeLayerSummary !== false) {
      const fmtLayerWeight = (layer: typeof summary.layers.E) =>
        (layer.eligibleWithHistoryCount || 0) > 0
          ? `${formatPctPtBr(layer.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(layer.bprMultipleOfMonthlyAvg)})`
          : '—';

      const opStdEligibles = (summary.candidates || []).filter(
        c => c.isEligible && !c.dedicatedGroupId && c.camada === 'O'
      );
      const opPjEligCount = opStdEligibles.filter(c => resolveCandidateVisualKey(c) === 'O_PJ').length;
      const opCltEligCount = opStdEligibles.filter(c => resolveCandidateVisualKey(c) === 'O_CLT').length;

      const layerRowFor = (key: BprCamada, labelOverride?: string) => {
        const l = summary.layers[key];
        const realPct = realDist.percentages[key];
        const realAmt = realDist.amounts[key];
        const hasRealDiff = Math.abs(realAmt - l.totalLayerAmount) >= 0.01;
        const eligText =
          key === 'O' && l.eligibleCount > 0 && opPjEligCount + opCltEligCount > 0
            ? `${l.eligibleCount} fav. (${opPjEligCount} PJ · ${opCltEligCount} CLT)`
            : `${l.eligibleCount} favorecido(s)`;
        const opSplitLine = key === 'O' && l.isOperationalSplit
          ? `\nPJ: ${formatCurrency(l.opPjAmount || 0)} (${l.opPjEligibleCount || 0} fav. · ${formatCurrency(l.opPjAmountPerEligible || 0)}/fav.)\nCLT: ${formatCurrency(l.opCltAmount || 0)} (${l.opCltEligibleCount || 0} fav. · ${formatCurrency(l.opCltAmountPerEligible || 0)}/fav.)`
          : '';
        const adjBadgesText = formatLayerAdjustmentBadgesText(l);
        return [
          (labelOverride || formatCamadaFullLabel(key)) +
            (key === 'O' && l.isOperationalSplit ? '\n(Dividido PJ / CLT)' : '') +
            (adjBadgesText ? `\n${adjBadgesText}` : ''),
          formatSplitPctPtBr(realPct),
          formatCurrency(l.grossLayerAmount ?? l.totalLayerAmount),
          formatCurrency((l.dedicatedGroupsDeductedFromLayer || 0) + (l.additionalDeductedFromLayer || 0)),
          (hasRealDiff ? `${formatCurrency(l.totalLayerAmount)}\n(Real: ${formatCurrency(realAmt)})` : formatCurrency(l.totalLayerAmount)) + opSplitLine,
          eligText,
          formatCurrency(l.amountPerEligible),
          fmtLayerWeight(l)
        ];
      };

      const layerRows = [
        layerRowFor('E', 'Estratégico (E)'),
        layerRowFor('T', 'Tático (T)'),
        layerRowFor('O', 'Operacional (O)'),
      ];

      autoTable(doc, {
        startY: nextY,
        head: [['Camada / Perfil', '% Real', 'Montante Bruto', '(-) Abatimentos', 'Montante Líquido', 'Elegíveis Globais', 'Valor Base / Favorecido', 'Peso BPR / Média Mensal']],
        body: layerRows,
        theme: 'grid',
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5,
          halign: 'left'
        },
        bodyStyles: {
          fontSize: 7.5,
          textColor: [30, 41, 59]
        },
        margin: { left: 14, right: 14 }
      });

      const docWithLast = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
      nextY = docWithLast.lastAutoTable?.finalY ? docWithLast.lastAutoTable.finalY + 4 : nextY + 25;

      // Origem do Abatimento de Adicionais Individuais (rastreabilidade executiva no PDF)
      if ((summary.totalAdditionalAmount || 0) > 0) {
        const originLabel = formatAdditionalDeductionOriginForPdf(config, meta?.additionalDeductionSourceLabel);
        const layerDeductParts = (['E', 'T', 'O'] as BprCamada[])
          .filter(k => Boolean(summary.layers[k]) && (summary.layers[k].additionalDeductedFromLayer || 0) > 0)
          .map(k => `${k}: -${formatCurrency(summary.layers[k].additionalDeductedFromLayer || 0)}`);
        const originLine = `Origem dos Adicionais (${formatCurrency(summary.totalAdditionalAmount || 0)}): ${originLabel}${layerDeductParts.length > 0 ? `  |  Abatimentos por nível: ${layerDeductParts.join(' · ')}` : ''}`;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        const originLines = wrapPdfLinesSafe(doc, originLine, 261);
        const originBoxH = 4 + originLines.length * 3.8;
        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(253, 230, 138);
        doc.roundedRect(14, nextY, 269, originBoxH, 1.5, 1.5, 'FD');
        doc.setTextColor(146, 64, 14);
        doc.text(originLines, 17, nextY + 4.8);
        nextY += originBoxH + 3;
      }

      // Tabela 1B: Grupos de Montante Específico (Rateio Exclusivo — filtrada pelo recorte se aplicável)
      const visibleDedicatedSummaries = (summary.dedicatedGroupSummaries || []).filter(gs => {
        const ids = meta?.selectedDedicatedGroupIds || [];
        if (ids.length === 0 || ids.includes('__ALL_DEDICATED__')) return true;
        return ids.includes(gs.groupId);
      });
      if (visibleDedicatedSummaries.length > 0) {
        autoTable(doc, {
          startY: nextY,
          head: [['Grupo de Montante Específico (Exclusivo)', 'Critério / Observação', 'Origem do Recurso', 'Rateio / Regra', 'Membros', 'Montante Grupo', 'Total Alocado']],
          body: visibleDedicatedSummaries.map(gs => [
            gs.name,
            gs.criteriaDescription || '—',
            formatDedicatedGroupFunding(gs.fundingSource, gs.fundingSourceLayers),
            formatDedicatedGroupModeAndRules(gs),
            formatDedicatedGroupMembersCount(gs),
            formatCurrency(gs.poolAmount),
            formatCurrency(gs.allocatedTotal)
          ]),
          theme: 'grid',
          headStyles: {
            fillColor: [15, 118, 110],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.2,
            halign: 'left'
          },
          bodyStyles: {
            fontSize: 7.2,
            textColor: [30, 41, 59]
          },
          margin: { left: 14, right: 14 }
        });

        nextY = docWithLast.lastAutoTable?.finalY ? docWithLast.lastAutoTable.finalY + 4 : nextY + 22;
      }
    }

    // Tabela 2: Relação Analítica (Não Contemplados x Contemplados)
    if (isIneligibleOnlyReport) {
      const ineligibleRows = filteredCandidates.map(c => {
        const camadaCell = c.dedicatedGroupId
          ? `Grupo: ${c.dedicatedGroupName} (Ineleg.)`
          : formatCamadaFullLabel(resolveCandidateVisualKey(c));
        const datesCell = [
          c.startDate ? `Adm: ${formatDatePtBr(c.startDate)}` : null,
          (c.realResignationDate || c.resignationDate) ? `Desl: ${formatDatePtBr(c.realResignationDate || c.resignationDate)}` : null,
        ].filter(Boolean).join('\n') || '—';
        return [
          c.corporateName || c.name,
          c.company,
          c.department,
          c.jobRole,
          camadaCell,
          c.linkType,
          datesCell,
          c.monthlyAverageScore !== undefined ? `${c.monthlyAverageScore}%` : '100%',
          formatIneligibleClassification(c),
          formatIneligibilityReasonsFull(c),
        ];
      });

      autoTable(doc, {
        startY: nextY,
        head: [[
          'Favorecido',
          'Empresa',
          'Departamento',
          'Atuação',
          'Camada',
          'Regime',
          'Admissão / Deslig.',
          'Metas',
          'Classificação',
          'Motivo(s) da Não Contemplação'
        ]],
        body: ineligibleRows,
        theme: 'striped',
        headStyles: {
          fillColor: [136, 19, 55],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 6.5,
          halign: 'left'
        },
        bodyStyles: {
          fontSize: 6.5,
          textColor: [30, 41, 59]
        },
        columnStyles: {
          0: { cellWidth: 38, fontStyle: 'bold' },
          1: { cellWidth: 15 },
          2: { cellWidth: 21 },
          3: { cellWidth: 24 },
          4: { cellWidth: 20 },
          5: { cellWidth: 12 },
          6: { cellWidth: 22 },
          7: { cellWidth: 11, halign: 'center' },
          8: { cellWidth: 22, halign: 'center' },
          9: { cellWidth: 84 }
        },
        alternateRowStyles: {
          fillColor: [255, 241, 242]
        },
        foot: [[
          `TOTAL NÃO CONTEMPLADOS NO RECORTE: ${filteredCandidates.length} FAVORECIDO(S)`,
          '', '', '', '', '', '', '', '', ''
        ]],
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [136, 19, 55],
          fontStyle: 'bold',
          fontSize: 7,
          halign: 'left'
        },
        margin: { left: 14, right: 14, bottom: 15 },
        didDrawPage: (data) => {
          const str = `Página ${data.pageNumber} • Emitido em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')} • Sistema Executivo Mar Brasil`;
          doc.setFontSize(7);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(148, 163, 184);
          doc.text(str, 14, doc.internal.pageSize.getHeight() - 6);
        }
      });

      const safeIneligibleFilename = `Nao_Contemplados_BPR_${config.cycle}_${config.year}_${new Date().toISOString().slice(0, 10)}.pdf`;
      doc.save(safeIneligibleFilename);
      return;
    }

    const candidateRows = filteredCandidates.map(c => {
      const hasHist = (c.periodMonthsCount || 0) > 0 && (c.periodReceivedTotal || 0) > 0;
      const histCell = hasHist
        ? `Mont.: ${formatCurrency(c.periodReceivedTotal || 0)}\nMédia (${c.periodMonthsCount}m): ${formatCurrency(c.periodReceivedAverage || 0)}\nBPR: ${formatPctPtBr(c.bprVsAveragePct)} méd. · ${formatPctPtBr(c.bprVsTotalPct)} mont.`
        : 'Sem histórico';
      const camadaCell = c.dedicatedGroupId
        ? `Grupo: ${c.dedicatedGroupName} (${c.isEligible ? formatPctPtBr(c.dedicatedGroupSharePct) : 'Ineleg.'})`
        : formatCamadaFullLabel(resolveCandidateVisualKey(c));
      const fatorCell = formatCandidateFactorCell(c);
      const statusCell = c.isEligible
        ? (c.dedicatedGroupId ? 'Grupo Excl.' : 'Elegível')
        : `Inelegível\n(${formatIneligibilityReasonsFull(c)})`;
      const rateioCell = c.isEligible
        ? (c.isValueLocked
            ? `${formatCurrency(c.rateioAmount ?? c.allocatedAmount)}\n(Fixado · Orig: ${formatCurrency(c.originalRateioAmount ?? 0)})`
            : c.isRateioOverridden
              ? `${formatCurrency(c.rateioAmount ?? c.allocatedAmount)}\n(Editado · Orig: ${formatCurrency(c.originalRateioAmount ?? 0)})`
              : formatCurrency(c.rateioAmount ?? c.allocatedAmount))
        : 'R$ 0,00';

      return [
        c.corporateName || c.name,
        c.company,
        c.department,
        c.jobRole,
        camadaCell,
        c.linkType,
        c.monthlyAverageScore !== undefined ? `${c.monthlyAverageScore}%` : '100%',
        fatorCell,
        statusCell,
        rateioCell,
        c.isEligible ? formatCurrency(c.additionalAmount || 0) : 'R$ 0,00',
        c.isEligible ? formatCurrency(c.allocatedAmount) : 'R$ 0,00',
        histCell
      ];
    });

    autoTable(doc, {
      startY: nextY,
      head: [[
        'Favorecido',
        'Empresa',
        'Departamento',
        'Atuação',
        'Camada',
        'Regime',
        'Metas',
        'Fator BPR',
        'Status',
        'Rateio Nível (R$)',
        '+ Adicional (R$)',
        'Valor Final (R$)',
        'Histórico Período (Mont. / Média / % BPR)'
      ]],
      body: candidateRows,
      theme: 'striped',
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 6.5,
        halign: 'left'
      },
      bodyStyles: {
        fontSize: 6.5,
        textColor: [30, 41, 59]
      },
      columnStyles: {
        0: { cellWidth: 36 },
        1: { cellWidth: 14 },
        2: { cellWidth: 21 },
        3: { cellWidth: 24 },
        4: { cellWidth: 18 },
        5: { cellWidth: 12 },
        6: { cellWidth: 12, halign: 'center' },
        7: { cellWidth: 15, halign: 'center' },
        8: { cellWidth: 15, halign: 'center' },
        9: { cellWidth: 20, halign: 'right' },
        10: { cellWidth: 19, halign: 'right' },
        11: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
        12: { cellWidth: 41, halign: 'right' }
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      foot: [[
        'TOTAL GERAL RATEADO (RECORTE)',
        '', '', '', '', '', '', '',
        `${totalFilteredEligible} elegíveis`,
        formatCurrency(totalFilteredRateio),
        formatCurrency(totalFilteredAdditional),
        formatCurrency(totalFilteredDistributed),
        totalFilteredPeriodReceived > 0 ? `Mont.: ${formatCurrency(totalFilteredPeriodReceived)}` : '—'
      ]],
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 7,
        halign: 'right'
      },
      margin: { left: 14, right: 14, bottom: 15 },
      didDrawPage: (data) => {
        // Rodapé de rastreabilidade
        const str = `Página ${data.pageNumber} • Emitido em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')} • Sistema Executivo Mar Brasil`;
        doc.setFontSize(7);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(148, 163, 184);
        doc.text(str, 14, doc.internal.pageSize.getHeight() - 6);
      }
    });

    // Notas de Auditoria — Valores Fixados & Edições Manuais de Valor Rateado
    const auditRateioOverrides = filteredCandidates.filter(c => c.isEligible && (c.isValueLocked || c.isRateioOverridden));
    if (auditRateioOverrides.length > 0) {
      const docWithTable = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
      const ovStartY = (docWithTable.lastAutoTable?.finalY ?? nextY) + 6;
      autoTable(doc, {
        startY: ovStartY,
        head: [['Favorecido', 'Camada', 'Rateio Original', 'Valor Definido', 'Tipo / Camada(s)', 'Justificativa']],
        body: auditRateioOverrides.map(c => [
          c.corporateName || c.name,
          formatCamadaFullLabel(resolveCandidateVisualKey(c)),
          formatCurrency(c.originalRateioAmount ?? 0),
          formatCurrency(c.rateioAmount ?? c.allocatedAmount),
          c.isValueLocked
            ? `Fixado (${formatRateioOverrideTargetLabel(c.lockedSourceLayers)})`
            : `Editado (${formatRateioOverrideTargetLabel(c.rateioOverrideTargetLayers)})`,
          (c.isValueLocked ? c.lockedReason : c.rateioOverrideReason) || '—'
        ]),
        theme: 'grid',
        headStyles: {
          fillColor: [3, 105, 161],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7
        },
        bodyStyles: {
          fontSize: 7,
          textColor: [30, 41, 59]
        },
        columnStyles: {
          0: { cellWidth: 55, fontStyle: 'bold' },
          1: { cellWidth: 32 },
          2: { cellWidth: 28, halign: 'right' },
          3: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
          4: { cellWidth: 48 },
          5: { cellWidth: 78 }
        },
        margin: { left: 14, right: 14, bottom: 15 }
      });
    }

    // Notas de Auditoria — Justificativas de Valores Adicionais Individuais
    const auditAdditionalNotes = filteredCandidates.filter(
      c => c.isEligible && (c.additionalAmount || 0) > 0 && Boolean((c.additionalReason || '').trim())
    );
    if (auditAdditionalNotes.length > 0) {
      const docWithTable = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
      const notesStartY = (docWithTable.lastAutoTable?.finalY ?? nextY) + 6;
      autoTable(doc, {
        startY: notesStartY,
        head: [['Notas de Auditoria — Justificativas de Valores Adicionais', 'Empresa', 'Camada', 'Adicional (R$)', 'Motivo / Observação']],
        body: auditAdditionalNotes.map(c => [
          c.corporateName || c.name,
          c.company,
          c.camadaLabel,
          formatCurrency(c.additionalAmount || 0),
          c.additionalReason || ''
        ]),
        theme: 'grid',
        headStyles: {
          fillColor: [180, 83, 9],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7
        },
        bodyStyles: {
          fontSize: 7,
          textColor: [30, 41, 59]
        },
        columnStyles: {
          0: { cellWidth: 55, fontStyle: 'bold' },
          1: { cellWidth: 20 },
          2: { cellWidth: 28 },
          3: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
          4: { cellWidth: 140 }
        },
        margin: { left: 14, right: 14, bottom: 15 }
      });
    }

    const safeFilename = `Apuracao_BPR_${config.cycle}_${config.year}_${new Date().toISOString().slice(0, 10)}.pdf`;
    doc.save(safeFilename);
  }

  /**
   * Abre janela de visualização em alta fidelidade com acionamento nativo de impressão / salvar PDF
   */
  static openPrintableReport(
    summary: BprCalculationSummary,
    config: BprRuleConfig,
    meta?: BprPdfMeta
  ): void {
    if (typeof window === 'undefined') return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita popups neste site para visualizar a impressão.');
      return;
    }

    const cycleLabel = resolveCycleSemesterLabel(config, 'badge');

    const scenarioTitle = meta?.scenarioName || `Apuração BPR ${cycleLabel} ${config.year}`;
    const studyDateFormatted = meta?.studyDate ? formatDatePtBr(meta.studyDate) : formatDatePtBr(new Date().toISOString().slice(0, 10));

    // Filtragem dos Favorecidos
    const isIneligibleOnlyReport = meta?.eligibilityFilter === 'ineligible_only';
    const filteredCandidates = this.filterCandidates(summary.candidates || [], meta);
    const totalFilteredRateio = filteredCandidates.reduce((s, c) => s + (c.isEligible ? (c.rateioAmount ?? c.allocatedAmount) : 0), 0);
    const totalFilteredAdditional = filteredCandidates.reduce((s, c) => s + (c.isEligible ? (c.additionalAmount || 0) : 0), 0);
    const totalFilteredDistributed = filteredCandidates.reduce((s, c) => s + (c.isEligible ? c.allocatedAmount : 0), 0);
    const totalFilteredPeriodReceived = filteredCandidates.reduce((s, c) => s + (c.isEligible ? (c.periodReceivedTotal || 0) : 0), 0);
    const totalFilteredEligible = filteredCandidates.filter(c => c.isEligible).length;
    const ineligibleStats = classifyIneligibilityStats(filteredCandidates);
    const auditAdditionalNotes = filteredCandidates.filter(
      c => c.isEligible && (c.additionalAmount || 0) > 0 && Boolean((c.additionalReason || '').trim())
    );
    const auditRateioOverrides = filteredCandidates.filter(
      c => c.isEligible && Boolean(c.isValueLocked || c.isRateioOverridden)
    );

    const eligLabel = meta?.eligibilityFilter === 'all' 
      ? 'Todos (Elegíveis + Inelegíveis)' 
      : meta?.eligibilityFilter === 'ineligible_only' 
        ? 'Apenas Inelegíveis / Excluídos' 
        : 'Apenas Favorecidos Elegíveis';
    const camadasLabel = (meta?.selectedCamadas || ['E', 'T', 'O_PJ', 'O_CLT']).map(formatCamadaFullLabel).join(', ');
    const compsLabel = (meta?.selectedCompanies && meta.selectedCompanies.length > 0) ? meta.selectedCompanies.join(', ') : 'Todas as Empresas';
    const groupsFilterHtml = (meta?.selectedDedicatedGroupLabels && meta.selectedDedicatedGroupLabels.length > 0)
      ? ` • Grupos: ${escapeHtml(meta.selectedDedicatedGroupLabels.join(', '))}`
      : (meta?.selectedDedicatedGroupIds && meta.selectedDedicatedGroupIds.length > 0)
        ? ` • Grupos: ${escapeHtml(meta.selectedDedicatedGroupIds.map(id => id === '__ALL_DEDICATED__' ? 'Somente Grupos Específicos' : id === '__STANDARD_LAYERS__' ? 'Somente Camadas' : id).join(', '))}`
        : '';
    const visibleHtmlDedicatedSummaries = (summary.dedicatedGroupSummaries || []).filter(gs => {
      const ids = meta?.selectedDedicatedGroupIds || [];
      if (ids.length === 0 || ids.includes('__ALL_DEDICATED__')) return true;
      return ids.includes(gs.groupId);
    });
    const htmlChangeNotesClean = String(meta?.changeNotes || '').trim();
    const htmlAdditionalOriginLabel = formatAdditionalDeductionOriginForPdf(config, meta?.additionalDeductionSourceLabel);
    const htmlAdditionalDeductParts = (['E', 'T', 'O'] as BprCamada[])
      .filter(k => Boolean(summary.layers[k]) && (summary.layers[k].additionalDeductedFromLayer || 0) > 0)
      .map(k => `${k}: -${formatCurrency(summary.layers[k].additionalDeductedFromLayer || 0)}`);
    const opStdHtmlEligibles = (summary.candidates || []).filter(
      c => c.isEligible && !c.dedicatedGroupId && c.camada === 'O'
    );
    const opPjHtmlCount = opStdHtmlEligibles.filter(c => resolveCandidateVisualKey(c) === 'O_PJ').length;
    const opCltHtmlCount = opStdHtmlEligibles.filter(c => resolveCandidateVisualKey(c) === 'O_CLT').length;

    const html = `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>${scenarioTitle}</title>
        <style>
          @page {
            size: A4 landscape;
            margin: 12mm 10mm 12mm 10mm;
          }
          * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 10px;
            background: #ffffff;
            font-size: 11px;
            line-height: 1.4;
          }
          .header-box {
            border-bottom: 2px solid #d97706;
            padding-bottom: 10px;
            margin-bottom: 12px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
          }
          .title {
            font-size: 18px;
            font-weight: 900;
            color: #0f172a;
            margin: 0 0 2px 0;
            text-transform: uppercase;
            letter-spacing: -0.3px;
          }
          .subtitle {
            font-size: 10px;
            color: #64748b;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.5px;
          }
          .meta-box {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 8px 12px;
            margin-bottom: 12px;
            display: grid;
            grid-template-columns: 2fr 1fr;
            gap: 10px;
          }
          .meta-item strong {
            color: #0f172a;
            font-size: 10px;
            text-transform: uppercase;
          }
          .scope-banner {
            background: #ecfdf5;
            border: 1px solid #a7f3d0;
            border-radius: 8px;
            padding: 6px 12px;
            margin-bottom: 12px;
            font-size: 10px;
            color: #065f46;
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .kpi-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 8px;
            margin-bottom: 12px;
          }
          .kpi-card {
            border-radius: 8px;
            padding: 8px 10px;
            border: 1px solid #e2e8f0;
            background: #f8fafc;
          }
          .kpi-label {
            font-size: 9px;
            font-weight: 800;
            color: #64748b;
            text-transform: uppercase;
          }
          .kpi-value {
            font-size: 14px;
            font-weight: 900;
            color: #0f172a;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            margin-top: 2px;
          }
          .table-title {
            font-size: 11px;
            font-weight: 800;
            text-transform: uppercase;
            color: #1e293b;
            margin: 10px 0 4px 0;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 12px;
            font-size: 10px;
          }
          th {
            background: #0f172a;
            color: #ffffff;
            font-weight: 800;
            text-align: left;
            padding: 6px 8px;
            font-size: 9px;
            text-transform: uppercase;
            border: 1px solid #0f172a;
          }
          td {
            padding: 5px 8px;
            border: 1px solid #e2e8f0;
          }
          tr:nth-child(even) td {
            background: #f8fafc;
          }
          .badge-eligible {
            background: #ecfdf5;
            color: #047857;
            border: 1px solid #a7f3d0;
            padding: 1px 6px;
            border-radius: 12px;
            font-weight: 800;
            font-size: 9px;
            display: inline-block;
          }
          .badge-ineligible {
            background: #fff1f2;
            color: #be123c;
            border: 1px solid #fecdd3;
            padding: 1px 6px;
            border-radius: 12px;
            font-weight: 800;
            font-size: 9px;
            display: inline-block;
          }
          .amount-cell {
            text-align: right;
            font-weight: 800;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          }
          .signatures {
            margin-top: 25px;
            display: grid;
            grid-template-columns: 1fr 1fr 1fr;
            gap: 20px;
            text-align: center;
            page-break-inside: avoid;
          }
          .sig-line {
            border-top: 1px solid #94a3b8;
            padding-top: 5px;
            font-weight: 800;
            font-size: 10px;
            color: #334155;
          }
          .sig-role {
            font-size: 9px;
            color: #64748b;
          }
          @media print {
            .no-print { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 12px; padding: 10px; background: #fffbeb; border: 1px solid #fef3c7; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
          <span style="font-weight: 700; color: #92400e;">Visualização de Impressão Executiva de BPR</span>
          <div>
            <button onclick="window.print()" style="padding: 6px 14px; background: #059669; color: white; border: none; border-radius: 6px; font-weight: 800; cursor: pointer;">Imprimir / Salvar PDF</button>
            <button onclick="window.close()" style="padding: 6px 14px; background: #e2e8f0; color: #334155; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; margin-left: 6px;">Fechar</button>
          </div>
        </div>

        <div class="header-box">
          <div>
            <h1 class="title" style="word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;${isIneligibleOnlyReport ? ' color: #be123c;' : ''}">${escapeHtml(isIneligibleOnlyReport ? `Não Contemplados (Inelegíveis / Excluídos) — ${scenarioTitle}` : scenarioTitle)}</h1>
            <div class="subtitle">${isIneligibleOnlyReport ? 'Bônus por Participação nos Resultados • Auditoria de Não Contemplados e Motivos' : 'Bônus por Participação nos Resultados • Grupo Mar Brasil'}</div>
          </div>
          <div style="text-align: right; flex-shrink: 0;">
            <div style="font-weight: 900; font-size: 12px; color: #d97706;">${cycleLabel} / ${config.year}</div>
            <div style="font-size: 9px; color: #64748b;">Emitido em: ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')}</div>
          </div>
        </div>

        <div class="meta-box">
          <div>
            <div class="meta-item"><strong>Premissas &amp; Critérios:</strong></div>
            ${(() => {
              const rd = resolveScenarioRealLayerDistribution(summary.candidates, summary.layers);
              const rdLine = formatRealDistributionSummaryLine(rd);
              const rawCrit = meta?.criteria || `Modo: ${config.splitMode === 'amount' ? 'Valor R$ Fixo' : 'Percentual'} | Partic. Real: E (${formatSplitPctPtBr(rd.percentages.E)}), T (${formatSplitPctPtBr(rd.percentages.T)}), O (${formatSplitPctPtBr(rd.percentages.O)}) | Glosas: ${config.allowGlosados ? 'Permitidas' : 'Excluídas'} | Inativos: ${config.allowInativos ? 'Permitidos' : 'Excluídos'}`;
              const showExtraReal =
                Boolean(meta?.criteria) &&
                Boolean(rdLine) &&
                !rawCrit.includes('Participação Real:') &&
                !rawCrit.includes('Rateio Real Pós-Ajustes:');
              return `
                <div style="font-size: 10px; color: #475569; margin-top: 2px; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;">
                  ${escapeHtml(rawCrit)}
                </div>
                ${showExtraReal ? `<div style="font-size: 9.5px; font-weight: 800; color: #0369a1; margin-top: 3px; white-space: pre-wrap; word-break: break-word;">${escapeHtml(rdLine)}</div>` : ''}
              `;
            })()}
          </div>
          <div>
            <div><strong>Data do Estudo:</strong> ${studyDateFormatted}</div>
            <div style="font-size: 9px; color: #64748b; margin-top: 2px;">
              Vigência: ${formatDatePtBr(config.periodStartDate)} a ${formatDatePtBr(config.periodEndDate)}<br />
              Data Pgto: ${formatDatePtBr(config.paymentDate)}
            </div>
          </div>
        </div>

        <!-- Escopo do Recorte Selecionado -->
        <div class="scope-banner">
          <div style="word-break: break-word; overflow-wrap: anywhere;">
            <strong>RECORTE DO RELATÓRIO:</strong> ${eligLabel} • Camadas: ${camadasLabel} • Empresas: ${compsLabel}${groupsFilterHtml}${meta?.nameQuery?.trim() ? ` • Favorecido: "${escapeHtml(meta.nameQuery.trim())}"` : ''}${escapeHtml(formatExtraScopeFiltersSummary(meta))}
          </div>
          <div style="font-weight: 800;">
            ${filteredCandidates.length} favorecido(s) listado(s)
          </div>
        </div>

        ${htmlChangeNotesClean ? `
          <div style="background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #d97706; border-radius: 8px; padding: 8px 12px; margin-bottom: 12px;">
            <div style="font-size: 9px; font-weight: 900; text-transform: uppercase; color: #b45309; margin-bottom: 3px;">
              Notas / Explicação das Alterações
            </div>
            <div style="font-size: 10.5px; color: #1e293b; white-space: pre-wrap;">${escapeHtml(htmlChangeNotesClean)}</div>
          </div>
        ` : ''}

        ${meta?.includeSummaryCards !== false ? (isIneligibleOnlyReport ? `
          <div class="kpi-grid">
            <div class="kpi-card" style="border-left: 3px solid #be123c; background: #fff1f2;">
              <div class="kpi-label" style="color: #be123c;">Total Não Contemplados</div>
              <div class="kpi-value" style="color: #881337;">${ineligibleStats.total} <span style="font-size: 10px; font-weight: normal;">favorecido(s)</span></div>
            </div>
            <div class="kpi-card" style="border-left: 3px solid #475569;">
              <div class="kpi-label">Vigência / Inativos</div>
              <div class="kpi-value">${ineligibleStats.vigenciaOrInactive}</div>
            </div>
            <div class="kpi-card" style="border-left: 3px solid #d97706; background: #fffbeb;">
              <div class="kpi-label" style="color: #b45309;">Glosas / Metas &lt; 90%</div>
              <div class="kpi-value" style="color: #92400e;">${ineligibleStats.glosaOrGoal}</div>
            </div>
            <div class="kpi-card" style="border-left: 3px solid #0f172a;">
              <div class="kpi-label">Excluídos Manualmente</div>
              <div class="kpi-value">${ineligibleStats.manualExcluded}</div>
            </div>
          </div>
        ` : `
          <div class="kpi-grid">
            <div class="kpi-card" style="border-left: 3px solid #059669;">
              <div class="kpi-label">Montante Total Previsto</div>
              <div class="kpi-value" style="color: #047857;">${formatCurrency(summary.totalPoolAmount)}</div>
            </div>
            <div class="kpi-card" style="border-left: 3px solid #0284c7;">
              <div class="kpi-label">Total Rateado no Recorte</div>
              <div class="kpi-value">${formatCurrency(totalFilteredDistributed)}</div>
            </div>
            <div class="kpi-card" style="border-left: 3px solid #0284c7;">
              <div class="kpi-label">Elegíveis no Recorte</div>
              <div class="kpi-value">${totalFilteredEligible} <span style="font-size: 10px; color: #64748b; font-weight: normal;">de ${filteredCandidates.length}</span></div>
            </div>
            <div class="kpi-card" style="border-left: 3px solid #d97706;">
              <div class="kpi-label">Resíduo Global</div>
              <div class="kpi-value" style="color: #b45309;">${formatCurrency(summary.residualAmount)}</div>
            </div>
          </div>
        `) : ''}

        ${meta?.includeLayerSummary !== false && isIneligibleOnlyReport ? `
          <div class="table-title" style="color: #be123c;">Distribuição de Não Contemplados por Camada</div>
          <table>
            <thead>
              <tr>
                <th style="background: #be123c; border-color: #be123c;">Camada / Perfil</th>
                <th style="background: #be123c; border-color: #be123c; text-align: center;">Qtd. Não Contemplados</th>
                <th style="background: #be123c; border-color: #be123c; text-align: center;">Vigência / Inativos</th>
                <th style="background: #be123c; border-color: #be123c; text-align: center;">Glosas / Metas &lt; 90%</th>
                <th style="background: #be123c; border-color: #be123c; text-align: center;">Excluídos Manualmente</th>
              </tr>
            </thead>
            <tbody>
              ${(['E', 'T', 'O_PJ', 'O_CLT'] as BprCamadaVisual[]).map(vk => {
                const bucket = ineligibleStats.byVisual[vk];
                return `
                  <tr>
                    <td><strong>${escapeHtml(formatCamadaFullLabel(vk))}</strong></td>
                    <td style="text-align: center; font-weight: 800;">${bucket.total}</td>
                    <td style="text-align: center;">${bucket.vigencia}</td>
                    <td style="text-align: center;">${bucket.glosaMeta}</td>
                    <td style="text-align: center;">${bucket.manual}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        ` : ''}

        ${meta?.includeLayerSummary !== false && !isIneligibleOnlyReport ? `
          <div class="table-title">Distribuição por Camada (Rateio Per Capita)</div>
          <table>
            <thead>
              <tr>
                <th>Camada / Perfil</th>
                <th style="text-align: center;">% Real</th>
                <th style="text-align: right;">Montante Bruto</th>
                <th style="text-align: right;">(-) Abatimentos</th>
                <th style="text-align: right;">Montante Líquido</th>
                <th style="text-align: center;">Elegíveis Globais</th>
                <th style="text-align: right;">Valor Base por Favorecido</th>
                <th style="text-align: right;">Peso BPR / Média Mensal</th>
              </tr>
            </thead>
            <tbody>
              ${(() => {
                const rd = resolveScenarioRealLayerDistribution(summary.candidates, summary.layers);
                const fmtRealDiffHtml = (k: BprCamada) =>
                  Math.abs(rd.amounts[k] - summary.layers[k].totalLayerAmount) >= 0.01
                    ? `<div style="font-size: 8.5px; color: #0369a1; font-weight: 700;">Real: ${formatCurrency(rd.amounts[k])}</div>`
                    : '';
                return `
                  <tr>
                    <td><strong>Estratégico (E)</strong>${formatLayerAdjustmentBadgesHtml(summary.layers.E)}</td>
                    <td style="text-align: center;">${formatSplitPctPtBr(rd.percentages.E)}</td>
                    <td class="amount-cell">${formatCurrency(summary.layers.E.grossLayerAmount ?? summary.layers.E.totalLayerAmount)}</td>
                    <td class="amount-cell" style="color: #b45309;">${formatCurrency((summary.layers.E.dedicatedGroupsDeductedFromLayer || 0) + (summary.layers.E.additionalDeductedFromLayer || 0))}</td>
                    <td class="amount-cell">${formatCurrency(summary.layers.E.totalLayerAmount)}${fmtRealDiffHtml('E')}</td>
                    <td style="text-align: center;">${summary.layers.E.eligibleCount} favorecido(s)</td>
                    <td class="amount-cell" style="color: #1d4ed8;">${formatCurrency(summary.layers.E.amountPerEligible)}</td>
                    <td class="amount-cell" style="color: #0369a1;">${(summary.layers.E.eligibleWithHistoryCount || 0) > 0 ? `${formatPctPtBr(summary.layers.E.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(summary.layers.E.bprMultipleOfMonthlyAvg)})` : '—'}</td>
                  </tr>
                  <tr>
                    <td><strong>Tático (T)</strong>${formatLayerAdjustmentBadgesHtml(summary.layers.T)}</td>
                    <td style="text-align: center;">${formatSplitPctPtBr(rd.percentages.T)}</td>
                    <td class="amount-cell">${formatCurrency(summary.layers.T.grossLayerAmount ?? summary.layers.T.totalLayerAmount)}</td>
                    <td class="amount-cell" style="color: #b45309;">${formatCurrency((summary.layers.T.dedicatedGroupsDeductedFromLayer || 0) + (summary.layers.T.additionalDeductedFromLayer || 0))}</td>
                    <td class="amount-cell">${formatCurrency(summary.layers.T.totalLayerAmount)}${fmtRealDiffHtml('T')}</td>
                    <td style="text-align: center;">${summary.layers.T.eligibleCount} favorecido(s)</td>
                    <td class="amount-cell" style="color: #4338ca;">${formatCurrency(summary.layers.T.amountPerEligible)}</td>
                    <td class="amount-cell" style="color: #0369a1;">${(summary.layers.T.eligibleWithHistoryCount || 0) > 0 ? `${formatPctPtBr(summary.layers.T.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(summary.layers.T.bprMultipleOfMonthlyAvg)})` : '—'}</td>
                  </tr>
                  <tr>
                    <td><strong>Operacional (O)${summary.layers.O.isOperationalSplit ? ' <span style="font-size: 8.5px; color: #047857;">(PJ / CLT)</span>' : ''}</strong>${formatLayerAdjustmentBadgesHtml(summary.layers.O)}</td>
                    <td style="text-align: center;">${formatSplitPctPtBr(rd.percentages.O)}</td>
                    <td class="amount-cell">${formatCurrency(summary.layers.O.grossLayerAmount ?? summary.layers.O.totalLayerAmount)}</td>
                    <td class="amount-cell" style="color: #b45309;">${formatCurrency((summary.layers.O.dedicatedGroupsDeductedFromLayer || 0) + (summary.layers.O.additionalDeductedFromLayer || 0))}</td>
                    <td class="amount-cell">
                      ${formatCurrency(summary.layers.O.totalLayerAmount)}${fmtRealDiffHtml('O')}
                      ${summary.layers.O.isOperationalSplit ? `<div style="font-size: 8px; color: #047857; font-weight: 700;">PJ: ${formatCurrency(summary.layers.O.opPjAmount || 0)} · CLT: ${formatCurrency(summary.layers.O.opCltAmount || 0)}</div>` : ''}
                    </td>
                    <td style="text-align: center;">${summary.layers.O.eligibleCount > 0 && opPjHtmlCount + opCltHtmlCount > 0 ? `${summary.layers.O.eligibleCount} fav. (${opPjHtmlCount} PJ · ${opCltHtmlCount} CLT)` : `${summary.layers.O.eligibleCount} favorecido(s)`}</td>
                    <td class="amount-cell" style="color: #047857;">
                      ${formatCurrency(summary.layers.O.amountPerEligible)}
                      ${summary.layers.O.isOperationalSplit ? `<div style="font-size: 8px; color: #0f766e; font-weight: 700;">PJ: ${formatCurrency(summary.layers.O.opPjAmountPerEligible || 0)} · CLT: ${formatCurrency(summary.layers.O.opCltAmountPerEligible || 0)}</div>` : ''}
                    </td>
                    <td class="amount-cell" style="color: #0369a1;">${(summary.layers.O.eligibleWithHistoryCount || 0) > 0 ? `${formatPctPtBr(summary.layers.O.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(summary.layers.O.bprMultipleOfMonthlyAvg)})` : '—'}</td>
                  </tr>
                `;
              })()}
            </tbody>
          </table>
          ${(summary.totalAdditionalAmount || 0) > 0 ? `
            <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 6px 10px; margin-bottom: 10px; font-size: 9.5px; color: #92400e;">
              <strong>Origem do Abatimento de Adicionais (${formatCurrency(summary.totalAdditionalAmount || 0)}):</strong>
              ${escapeHtml(htmlAdditionalOriginLabel)}
              ${htmlAdditionalDeductParts.length > 0 ? ` • <strong>Abatimentos por nível:</strong> ${escapeHtml(htmlAdditionalDeductParts.join(' · '))}` : ''}
            </div>
          ` : ''}
          ${visibleHtmlDedicatedSummaries.length > 0 ? `
            <div class="table-title" style="color: #0f766e;">Grupos de Montante Específico (Rateio Exclusivo fora das Camadas E/T/O)</div>
            <table>
              <thead>
                <tr style="background: #0f766e; color: #ffffff;">
                  <th>Grupo</th>
                  <th>Critério / Observação</th>
                  <th>Origem do Recurso</th>
                  <th>Rateio / Regra</th>
                  <th style="text-align: center;">Membros</th>
                  <th style="text-align: right;">Montante Grupo</th>
                  <th style="text-align: right;">Total Alocado</th>
                </tr>
              </thead>
              <tbody>
                ${visibleHtmlDedicatedSummaries.map(gs => `
                    <tr>
                      <td><strong>${escapeHtml(gs.name)}</strong></td>
                      <td>${escapeHtml(gs.criteriaDescription || '—')}</td>
                      <td>${escapeHtml(formatDedicatedGroupFunding(gs.fundingSource, gs.fundingSourceLayers))}</td>
                      <td>${escapeHtml(formatDedicatedGroupModeAndRules(gs))}</td>
                      <td style="text-align: center;">${escapeHtml(formatDedicatedGroupMembersCount(gs))}</td>
                      <td class="amount-cell">${formatCurrency(gs.poolAmount)}</td>
                      <td class="amount-cell" style="color: #0f766e;">${formatCurrency(gs.allocatedTotal)}</td>
                    </tr>
                  `).join('')}
              </tbody>
            </table>
          ` : ''}
        ` : ''}

        ${isIneligibleOnlyReport ? `
          <div class="table-title" style="color: #be123c;">Relação Analítica de Não Contemplados e Motivos</div>
          <table>
            <thead>
              <tr>
                <th style="background: #881337; border-color: #881337;">Favorecido</th>
                <th style="background: #881337; border-color: #881337;">Empresa</th>
                <th style="background: #881337; border-color: #881337;">Departamento</th>
                <th style="background: #881337; border-color: #881337;">Atuação</th>
                <th style="background: #881337; border-color: #881337;">Camada / Grupo</th>
                <th style="background: #881337; border-color: #881337;">Regime</th>
                <th style="background: #881337; border-color: #881337;">Admissão / Deslig.</th>
                <th style="background: #881337; border-color: #881337; text-align: center;">Metas</th>
                <th style="background: #881337; border-color: #881337; text-align: center;">Classificação</th>
                <th style="background: #881337; border-color: #881337;">Motivo(s) da Não Contemplação</th>
              </tr>
            </thead>
            <tbody>
              ${filteredCandidates.length === 0 ? `
                <tr>
                  <td colspan="10" style="text-align: center; padding: 20px; color: #94a3b8;">
                    Nenhum favorecido não contemplado encontrado para os filtros selecionados neste recorte.
                  </td>
                </tr>
              ` : filteredCandidates.map(c => {
                const visualKey = resolveCandidateVisualKey(c);
                const datesHtml = [
                  c.startDate ? `Adm: ${formatDatePtBr(c.startDate)}` : null,
                  (c.realResignationDate || c.resignationDate) ? `Desl: ${formatDatePtBr(c.realResignationDate || c.resignationDate)}` : null,
                ].filter(Boolean).join('<br />') || '—';
                return `
                  <tr>
                    <td><strong>${escapeHtml(c.corporateName || c.name)}</strong></td>
                    <td>${escapeHtml(c.company)}</td>
                    <td>${escapeHtml(c.department)}</td>
                    <td>${escapeHtml(c.jobRole)}</td>
                    <td>${escapeHtml(c.dedicatedGroupId ? `Grupo: ${c.dedicatedGroupName || ''}` : formatCamadaFullLabel(visualKey))}</td>
                    <td>${escapeHtml(c.linkType)}</td>
                    <td style="font-size: 9px; white-space: nowrap;">${datesHtml}</td>
                    <td style="text-align: center;">${c.monthlyAverageScore !== undefined ? `${c.monthlyAverageScore}%` : '100%'}</td>
                    <td style="text-align: center;"><span class="badge-ineligible">${escapeHtml(formatIneligibleClassification(c))}</span></td>
                    <td style="font-size: 9.5px; color: #881337;">${escapeHtml(formatIneligibilityReasonsFull(c))}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
            <tfoot>
              <tr style="background: #f1f5f9; font-weight: 900; color: #881337;">
                <td colspan="10">TOTAL NÃO CONTEMPLADOS NO RECORTE (${filteredCandidates.length} FAVORECIDOS)</td>
              </tr>
            </tfoot>
          </table>
        ` : `
          <div class="table-title">Relação Analítica de Favorecidos e Valores Individuais</div>
          <table>
            <thead>
              <tr>
                <th>Favorecido</th>
                <th>Empresa</th>
                <th>Departamento</th>
                <th>Atuação</th>
                <th>Camada / Grupo</th>
                <th>Regime</th>
                <th style="text-align: center;">Metas</th>
                <th style="text-align: center;">Fator</th>
                <th style="text-align: center;">Status</th>
                <th style="text-align: right;">Rateio Nível (R$)</th>
                <th style="text-align: right;">+ Adicional (R$)</th>
                <th style="text-align: right;">Valor Final BPR</th>
                <th style="text-align: right;">Histórico Período (3 linhas)</th>
              </tr>
            </thead>
            <tbody>
              ${filteredCandidates.length === 0 ? `
                <tr>
                  <td colspan="13" style="text-align: center; padding: 20px; color: #94a3b8;">
                    Nenhum favorecido encontrado para os filtros selecionados neste recorte.
                  </td>
                </tr>
              ` : filteredCandidates.map(c => {
                const hasHist = (c.periodMonthsCount || 0) > 0 && (c.periodReceivedTotal || 0) > 0;
                const visualKey = resolveCandidateVisualKey(c);
                return `
                <tr>
                  <td><strong>${escapeHtml(c.corporateName || c.name)}</strong></td>
                  <td>${escapeHtml(c.company)}</td>
                  <td>${escapeHtml(c.department)}</td>
                  <td>${escapeHtml(c.jobRole)}</td>
                  <td>${c.dedicatedGroupId ? `<strong style="color: #0f766e;">Grupo: ${escapeHtml(c.dedicatedGroupName || '')}</strong><div style="font-size: 8px; color: #64748b;">${c.isEligible ? formatPctPtBr(c.dedicatedGroupSharePct) : 'Inelegível'} · Origem ${escapeHtml(formatCamadaFullLabel(visualKey))}</div>` : `<span style="font-weight: 700; color: ${visualKey === 'E' ? '#1d4ed8' : visualKey === 'T' ? '#334155' : visualKey === 'O_PJ' ? '#0f766e' : '#047857'};">${escapeHtml(formatCamadaFullLabel(visualKey))}</span>`}</td>
                  <td>${escapeHtml(c.linkType)}</td>
                  <td style="text-align: center;">${c.monthlyAverageScore !== undefined ? `${c.monthlyAverageScore}%` : '100%'}</td>
                  <td style="text-align: center;">${escapeHtml(formatCandidateFactorCell(c))}</td>
                  <td style="text-align: center;">
                    <span class="${c.isEligible ? 'badge-eligible' : 'badge-ineligible'}">
                      ${c.isEligible ? (c.dedicatedGroupId ? 'Grupo Excl.' : 'Elegível') : 'Inelegível'}
                    </span>
                    ${!c.isEligible ? `<div style="font-size: 8px; color: #be123c; margin-top: 2px;">${escapeHtml(formatIneligibilityReasonsFull(c))}</div>` : ''}
                  </td>
                  <td class="amount-cell" style="color: ${c.isEligible ? '#334155' : '#94a3b8'};">
                    ${c.isEligible ? formatCurrency(c.rateioAmount ?? c.allocatedAmount) : 'R$ 0,00'}
                    ${c.isEligible && c.isValueLocked ? `<div style="font-size: 8px; color: #b45309; font-weight: 800;">Fixado (Orig: ${formatCurrency(c.originalRateioAmount ?? 0)})</div>` : c.isEligible && c.isRateioOverridden ? `<div style="font-size: 8px; color: #0369a1; font-weight: 700;">Editado (Orig: ${formatCurrency(c.originalRateioAmount ?? 0)})</div>` : ''}
                  </td>
                  <td class="amount-cell" style="color: ${c.isEligible && (c.additionalAmount || 0) > 0 ? '#b45309' : '#94a3b8'};">
                    ${c.isEligible ? formatCurrency(c.additionalAmount || 0) : 'R$ 0,00'}
                  </td>
                  <td class="amount-cell" style="color: ${c.isEligible ? '#047857' : '#94a3b8'};">
                    ${c.isEligible ? formatCurrency(c.allocatedAmount) : 'R$ 0,00'}
                  </td>
                  <td class="amount-cell" style="font-weight: normal; font-size: 8.5px; line-height: 1.3; white-space: nowrap;">
                    ${hasHist ? `
                      <div style="font-weight: 800; color: #0f172a;">Mont.: ${formatCurrency(c.periodReceivedTotal || 0)}</div>
                      <div style="color: #475569;">Média (${c.periodMonthsCount}m): ${formatCurrency(c.periodReceivedAverage || 0)}</div>
                      <div style="font-weight: 800; color: ${c.isEligible ? '#0369a1' : '#94a3b8'};">BPR: ${formatPctPtBr(c.bprVsAveragePct)} méd. · ${formatPctPtBr(c.bprVsTotalPct)} mont.</div>
                    ` : '<span style="color: #94a3b8; font-style: italic;">Sem histórico</span>'}
                  </td>
                </tr>
              `;
              }).join('')}
            </tbody>
            <tfoot>
              <tr style="background: #f1f5f9; font-weight: 900;">
                <td colspan="9">TOTAL NO RECORTE (${totalFilteredEligible} FAVORECIDOS ELEGÍVEIS)</td>
                <td class="amount-cell" style="color: #334155; font-size: 10px;">
                  ${formatCurrency(totalFilteredRateio)}
                </td>
                <td class="amount-cell" style="color: #b45309; font-size: 10px;">
                  ${formatCurrency(totalFilteredAdditional)}
                </td>
                <td class="amount-cell" style="color: #047857; font-size: 10.5px;">
                  ${formatCurrency(totalFilteredDistributed)}
                </td>
                <td class="amount-cell" style="color: #0f172a; font-size: 9.5px;">
                  ${totalFilteredPeriodReceived > 0 ? `Mont.: ${formatCurrency(totalFilteredPeriodReceived)}` : '—'}
                </td>
              </tr>
            </tfoot>
          </table>

          ${auditRateioOverrides.length > 0 ? `
            <div class="table-title" style="color: #0369a1;">Notas de Auditoria — Valores Fixados &amp; Edições Manuais de Valor Rateado</div>
            <table>
              <thead>
                <tr>
                  <th style="background: #0369a1; border-color: #0369a1;">Favorecido</th>
                  <th style="background: #0369a1; border-color: #0369a1;">Camada</th>
                  <th style="background: #0369a1; border-color: #0369a1; text-align: right;">Rateio Original</th>
                  <th style="background: #0369a1; border-color: #0369a1; text-align: right;">Valor Definido</th>
                  <th style="background: #0369a1; border-color: #0369a1;">Tipo / Camada(s)</th>
                  <th style="background: #0369a1; border-color: #0369a1;">Justificativa</th>
                </tr>
              </thead>
              <tbody>
                ${auditRateioOverrides.map(c => `
                  <tr>
                    <td><strong>${escapeHtml(c.corporateName || c.name)}</strong></td>
                    <td>${escapeHtml(formatCamadaFullLabel(resolveCandidateVisualKey(c)))}</td>
                    <td class="amount-cell">${formatCurrency(c.originalRateioAmount ?? 0)}</td>
                    <td class="amount-cell" style="color: ${c.isValueLocked ? '#b45309' : '#0369a1'};">${formatCurrency(c.rateioAmount ?? c.allocatedAmount)}</td>
                    <td>${escapeHtml(c.isValueLocked ? `Fixado (${formatRateioOverrideTargetLabel(c.lockedSourceLayers)})` : `Editado (${formatRateioOverrideTargetLabel(c.rateioOverrideTargetLayers)})`)}</td>
                    <td>${escapeHtml((c.isValueLocked ? c.lockedReason : c.rateioOverrideReason) || '—')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : ''}

          ${auditAdditionalNotes.length > 0 ? `
            <div class="table-title" style="color: #b45309;">Notas de Auditoria — Justificativas de Valores Adicionais Individuais</div>
            <table>
              <thead>
                <tr>
                  <th style="background: #b45309; border-color: #b45309;">Favorecido</th>
                  <th style="background: #b45309; border-color: #b45309;">Empresa</th>
                  <th style="background: #b45309; border-color: #b45309;">Camada</th>
                  <th style="background: #b45309; border-color: #b45309; text-align: right;">Adicional (R$)</th>
                  <th style="background: #b45309; border-color: #b45309;">Motivo / Observação Registrada</th>
                </tr>
              </thead>
              <tbody>
                ${auditAdditionalNotes.map(c => `
                  <tr>
                    <td><strong>${escapeHtml(c.corporateName || c.name)}</strong></td>
                    <td>${escapeHtml(c.company)}</td>
                    <td>${escapeHtml(c.camadaLabel)}</td>
                    <td class="amount-cell" style="color: #b45309;">${formatCurrency(c.additionalAmount || 0)}</td>
                    <td>${escapeHtml(c.additionalReason)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : ''}
        `}

        ${meta?.includeSignatures !== false ? `
          <div class="signatures">
            <div>
              <div class="sig-line">Diretoria Executiva</div>
              <div class="sig-role">Aprovação &amp; Governança</div>
            </div>
            <div>
              <div class="sig-line">Recursos Humanos / Gente &amp; Gestão</div>
              <div class="sig-role">Apuração &amp; Elegibilidade</div>
            </div>
            <div>
              <div class="sig-line">Controladoria &amp; Finanças</div>
              <div class="sig-role">Liquidação &amp; Fechamento</div>
            </div>
          </div>
        ` : ''}

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  }

  /**
   * Constrói lista comparativa entre cenários para tabela analítica.
   * Por padrão considera estritamente colaboradores elegíveis (ou com valor > 0) em pelo menos um dos cenários comparados.
   */
  static buildComparisonRows(
    scenarios: BprSavedScenario[],
    options?: { includeIneligible?: boolean; referenceScenarioId?: string }
  ): ScenarioComparisonItem[] {
    const map = new Map<string, ScenarioComparisonItem>();
    const effectiveRefId = resolveEffectiveReferenceScenarioId(scenarios, options?.referenceScenarioId);

    scenarios.forEach(sc => {
      const candidates = sc.candidatesSnapshot || [];
      candidates.forEach(c => {
        if (!map.has(c.employeeId)) {
          map.set(c.employeeId, {
            employeeId: c.employeeId,
            name: c.name,
            corporateName: c.corporateName,
            company: c.company,
            department: c.department,
            jobRole: c.jobRole,
            camadaLabel: c.camadaLabel,
            camadaVisualKey: resolveCandidateVisualKey(c),
            scenarioValues: {},
            referenceScenarioId: effectiveRefId
          });
        }
        const item = map.get(c.employeeId)!;
        item.scenarioValues[sc.id] = {
          amount: c.isEligible ? c.allocatedAmount : 0,
          isEligible: c.isEligible,
          dedicatedGroupName: c.dedicatedGroupName
        };
      });
    });

    const allRows = Array.from(map.values());
    const rows = options?.includeIneligible
      ? allRows
      : allRows.filter(r =>
          scenarios.some(sc => {
            const val = r.scenarioValues[sc.id];
            return Boolean(val && (val.isEligible || val.amount > 0));
          })
        );

    const id1 = scenarios[0]?.id;
    const id2 = scenarios[1]?.id;

    rows.forEach(r => {
      r.referenceScenarioId = effectiveRefId;
      // Mantém delta legado (#2 vs #1) para retrocompatibilidade interna
      if (scenarios.length >= 2 && id1 && id2) {
        const val1 = r.scenarioValues[id1]?.amount || 0;
        const val2 = r.scenarioValues[id2]?.amount || 0;
        r.delta = Number((val2 - val1).toFixed(2));
      }

      const refEntry = effectiveRefId ? r.scenarioValues[effectiveRefId] : undefined;
      const refAmt = refEntry && refEntry.isEligible ? refEntry.amount : 0;
      let hasVariation = false;

      scenarios.forEach(sc => {
        const curEntry = r.scenarioValues[sc.id];
        const curAmt = curEntry && curEntry.isEligible ? curEntry.amount : 0;
        const isRef = Boolean(effectiveRefId && sc.id === effectiveRefId);
        const diff = computeComparisonDiff(curAmt, refAmt);
        if (!isRef && !diff.isZeroDiff) {
          hasVariation = true;
        }
        if (curEntry) {
          curEntry.isReference = isRef;
          curEntry.diffFromRef = isRef ? 0 : diff.diffAmount;
          curEntry.diffPctFromRef = isRef ? 0 : diff.diffPct;
        }
      });

      r.hasVariationFromRef = hasVariation;
    });

    return rows.sort((a, b) => {
      const orderDiff =
        CAMADA_VISUAL_SORT_ORDER[a.camadaVisualKey ?? 'O_CLT'] -
        CAMADA_VISUAL_SORT_ORDER[b.camadaVisualKey ?? 'O_CLT'];
      if (orderDiff !== 0) return orderDiff;
      return (a.corporateName || a.name || '').localeCompare(b.corporateName || b.name || '', 'pt-BR', {
        sensitivity: 'base',
      });
    });
  }

  /**
   * Constrói linhas comparativas dedicadas para os Grupos de Montante Específico entre cenários
   * (com fallback de reconstrução via candidatesSnapshot para máxima resiliência).
   */
  static buildDedicatedGroupsComparisonRows(
    scenarios: BprSavedScenario[],
    referenceScenarioId?: string
  ): DedicatedGroupComparisonRow[] {
    const map = new Map<string, DedicatedGroupComparisonRow>();
    const effectiveRefId = resolveEffectiveReferenceScenarioId(scenarios, referenceScenarioId);

    scenarios.forEach(sc => {
      const summaries = sc.summary?.dedicatedGroupSummaries;
      if (Array.isArray(summaries) && summaries.length > 0) {
        summaries.forEach(gs => {
          const cleanName = (gs.name || 'Grupo Específico').trim();
          const key = normalizeSearchText(cleanName) || gs.groupId;
          if (!map.has(key)) {
            map.set(key, {
              groupKey: key,
              groupName: cleanName,
              scenarioValues: {},
              referenceScenarioId: effectiveRefId,
            });
          }
          const entry = map.get(key)!;
          const prev = entry.scenarioValues[sc.id];
          entry.scenarioValues[sc.id] = {
            allocatedTotal: Number(((prev?.allocatedTotal || 0) + (gs.allocatedTotal || 0)).toFixed(2)),
            poolAmount: Number(((prev?.poolAmount || 0) + (gs.poolAmount || 0)).toFixed(2)),
            memberCount: (prev?.memberCount || 0) + (gs.memberCount || 0),
            distributionMode: gs.distributionMode,
            fundingSource: gs.fundingSource,
          };
        });
      } else if (Array.isArray(sc.candidatesSnapshot) && sc.candidatesSnapshot.length > 0) {
        // Fallback: reconstruir a partir de candidatesSnapshot quando summary.dedicatedGroupSummaries não estiver salvo
        const fallbackGroups = new Map<string, { name: string; allocated: number; members: number }>();
        sc.candidatesSnapshot.forEach(c => {
          if (!c.dedicatedGroupId && !c.dedicatedGroupName) return;
          const cleanName = (c.dedicatedGroupName || 'Grupo Específico').trim();
          const key = normalizeSearchText(cleanName) || (c.dedicatedGroupId || 'grupo');
          const cur = fallbackGroups.get(key) || { name: cleanName, allocated: 0, members: 0 };
          cur.allocated = Number((cur.allocated + (c.isEligible ? (c.rateioAmount ?? c.allocatedAmount ?? 0) : 0)).toFixed(2));
          if (c.isEligible) cur.members += 1;
          fallbackGroups.set(key, cur);
        });
        fallbackGroups.forEach((fg, key) => {
          if (!map.has(key)) {
            map.set(key, { groupKey: key, groupName: fg.name, scenarioValues: {}, referenceScenarioId: effectiveRefId });
          }
          map.get(key)!.scenarioValues[sc.id] = {
            allocatedTotal: fg.allocated,
            poolAmount: fg.allocated,
            memberCount: fg.members,
          };
        });
      }
    });

    const rows = Array.from(map.values());
    const id1 = scenarios[0]?.id;
    const id2 = scenarios[1]?.id;

    rows.forEach(r => {
      r.referenceScenarioId = effectiveRefId;
      if (scenarios.length >= 2 && id1 && id2) {
        const v1 = r.scenarioValues[id1];
        const v2 = r.scenarioValues[id2];
        r.deltaAmount = Number(((v2?.allocatedTotal || 0) - (v1?.allocatedTotal || 0)).toFixed(2));
        r.deltaMembers = (v2?.memberCount || 0) - (v1?.memberCount || 0);
      }

      const refVal = effectiveRefId ? r.scenarioValues[effectiveRefId] : undefined;
      const refAmt = refVal?.allocatedTotal || 0;
      const refMem = refVal?.memberCount || 0;
      scenarios.forEach(sc => {
        const curVal = r.scenarioValues[sc.id];
        if (!curVal) return;
        const isRef = Boolean(effectiveRefId && sc.id === effectiveRefId);
        const diff = computeComparisonDiff(curVal.allocatedTotal || 0, refAmt);
        curVal.isReference = isRef;
        curVal.diffAmountFromRef = isRef ? 0 : diff.diffAmount;
        curVal.diffPctFromRef = isRef ? 0 : diff.diffPct;
        curVal.diffMembersFromRef = isRef ? 0 : (curVal.memberCount || 0) - refMem;
      });
    });

    return rows.sort((a, b) => a.groupName.localeCompare(b.groupName, 'pt-BR'));
  }

  /**
   * Exporta PDF da comparação de múltiplos cenários
   */
  static exportComparisonPdf(
    scenarios: BprSavedScenario[],
    rows: ScenarioComparisonItem[],
    weightsByScenarioId?: Record<string, ScenarioRelativeWeightsBundle>,
    referenceScenarioId?: string
  ): void {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4'
    });
    const docWithLast = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
    const effectiveRefId = resolveEffectiveReferenceScenarioId(scenarios, referenceScenarioId);
    const refScenario = scenarios.find(s => s.id === effectiveRefId);
    const hasMultiScenarios = scenarios.length >= 2 && Boolean(refScenario);

    // Cabeçalho
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text('COMPARATIVO EXECUTIVO DE CENÁRIOS — BPR', 14, 15);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    const subtitleParts = [`ANÁLISE COMPARATIVA DE VALORES POR FAVORECIDO • ${scenarios.length} CENÁRIOS SELECIONADOS`];
    const refTagText = refScenario?.isBaseline ? '[REFERÊNCIA OFICIAL]' : '[REFERÊNCIA]';
    if (hasMultiScenarios && refScenario) {
      subtitleParts.push(`${refScenario.isBaseline ? 'REFERÊNCIA OFICIAL' : 'REFERÊNCIA'}: ${refScenario.name.toUpperCase()}`);
    }
    const subtitleLines = wrapPdfLinesSafe(doc, subtitleParts.join(' • '), 269);
    doc.text(subtitleLines, 14, 21);

    const refRealDist = refScenario
      ? resolveScenarioRealLayerDistribution(refScenario.candidatesSnapshot, refScenario.summary?.layers)
      : null;

    // Tabela 1: Resumo dos Cenários (diferenças inline em relação à referência + participação real E / T / O)
    const scSummaryRows = scenarios.map((s, idx) => {
      const isRef = s.id === effectiveRefId;
      const baseTitle = `#${idx + 1} - ${s.name}${isRef && hasMultiScenarios ? ` ${refTagText}` : ''}`;
      const realDist = resolveScenarioRealLayerDistribution(s.candidatesSnapshot, s.summary?.layers);
      const realSummaryLine = formatRealDistributionSummaryLine(
        realDist,
        hasMultiScenarios && !isRef ? refRealDist : null
      );
      const titleParts = [baseTitle];
      if (s.criteriaDescription) titleParts.push(s.criteriaDescription);
      if (realSummaryLine) titleParts.push(realSummaryLine);
      const layerAdjSummary = formatScenarioLayerAdjustmentsSummaryLine(s.summary?.layers);
      if (layerAdjSummary) titleParts.push(layerAdjSummary);
      const titleCell = titleParts.join('\n');

      let poolCell = formatCurrency(s.summary.totalPoolAmount);
      let distCell = formatCurrency(s.summary.totalDistributedAmount);
      let eligCell = `${s.summary.totalEligible} favorecidos`;
      if (hasMultiScenarios && refScenario && !isRef) {
        poolCell += `\n${formatInlineCurrencyDiff(s.summary.totalPoolAmount, refScenario.summary.totalPoolAmount).text}`;
        distCell += `\n${formatInlineCurrencyDiff(s.summary.totalDistributedAmount, refScenario.summary.totalDistributedAmount).text}`;
        eligCell += `\n${formatInlineCountDiff(s.summary.totalEligible, refScenario.summary.totalEligible, 'fav.').text}`;
      }

      const ppDiffText = hasMultiScenarios && !isRef
        ? formatRealPctDiffPp(realDist, refRealDist)
        : '';
      const layerBaseAndRealCell =
        `E: ${formatCurrency(s.summary.amountPerE)} | T: ${formatCurrency(s.summary.amountPerT)} | O: ${formatCurrency(s.summary.amountPerO)}\n` +
        `Real: E ${formatSplitPctPtBr(realDist.percentages.E)} | T ${formatSplitPctPtBr(realDist.percentages.T)} | O ${formatSplitPctPtBr(realDist.percentages.O)}` +
        (ppDiffText ? `\nvs Ref.: ${ppDiffText}` : '');

      return [
        titleCell,
        formatDatePtBr(s.studyDate),
        resolveCycleSemesterLabel(s.config, 'short'),
        poolCell,
        distCell,
        eligCell,
        layerBaseAndRealCell,
        formatScenarioWeightLine(s, weightsByScenarioId?.[s.id])
      ];
    });

    autoTable(doc, {
      startY: 21 + subtitleLines.length * 4 + 1,
      head: [['Cenário / Estudo', 'Data Estudo', 'Ciclo', 'Montante Previsto', 'Total Rateado', 'Elegíveis', 'Valor Base Médio & % Real (E / T / O)', 'Peso BPR / Média Mensal (E / T / O / Geral)']],
      body: scSummaryRows,
      theme: 'grid',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.5
      },
      bodyStyles: { fontSize: 7 },
      didParseCell: (data) => {
        if (data.section === 'body' && hasMultiScenarios) {
          const rowScenario = scenarios[data.row.index];
          if (rowScenario?.id === effectiveRefId) {
            data.cell.styles.fillColor = [255, 251, 235]; // amber-50
          }
        }
      }
    });

    let nextY = docWithLast.lastAutoTable?.finalY ? docWithLast.lastAutoTable.finalY + 5 : 60;

    // Tabela 1B: Comparativo Dedicado de Grupos de Montante Específico (sem coluna Delta; diferenças inline abaixo do valor)
    const groupCompRows = this.buildDedicatedGroupsComparisonRows(scenarios, effectiveRefId);
    if (groupCompRows.length > 0) {
      const grpHeaders = [
        'Grupo de Montante Específico (Exclusivo)',
        ...scenarios.map((s, idx) =>
          s.id === effectiveRefId && hasMultiScenarios
            ? `#${idx + 1} · ${s.name}\n${refTagText}`
            : `#${idx + 1} · ${s.name}`
        ),
      ];
      const grpBody = groupCompRows.map(gr => {
        const refVal = effectiveRefId ? gr.scenarioValues[effectiveRefId] : undefined;
        const refAmt = refVal?.allocatedTotal || 0;
        const refMem = refVal?.memberCount || 0;

        const scCols = scenarios.map(s => {
          const val = gr.scenarioValues[s.id];
          const curAmt = val?.allocatedTotal || 0;
          const curMem = val?.memberCount || 0;
          const mainText = val && (curAmt > 0 || curMem > 0)
            ? `${formatCurrency(curAmt)} (${curMem}p)`
            : '—';

          if (!hasMultiScenarios || s.id === effectiveRefId) {
            return mainText;
          }

          const inlineAmt = formatInlineCurrencyDiff(curAmt, refAmt);
          const diffMem = curMem - refMem;
          const memPart = diffMem !== 0 ? ` · ${diffMem > 0 ? '+' : ''}${diffMem}p` : '';
          const diffLine = inlineAmt.diff.isZeroDiff && diffMem === 0
            ? '= ref.'
            : `${inlineAmt.text}${memPart}`;
          return `${mainText}\n${diffLine}`;
        });
        return [gr.groupName, ...scCols];
      });

      const refTotAmt = effectiveRefId
        ? groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[effectiveRefId]?.allocatedTotal || 0), 0)
        : 0;
      const refTotMem = effectiveRefId
        ? groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[effectiveRefId]?.memberCount || 0), 0)
        : 0;

      const grpFootTotals = scenarios.map(s => {
        const totAmt = groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[s.id]?.allocatedTotal || 0), 0);
        const totMem = groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[s.id]?.memberCount || 0), 0);
        const mainText = `${formatCurrency(totAmt)} (${totMem}p)`;
        if (!hasMultiScenarios || s.id === effectiveRefId) {
          return mainText;
        }
        const inlineAmt = formatInlineCurrencyDiff(totAmt, refTotAmt);
        const diffMem = totMem - refTotMem;
        const memPart = diffMem !== 0 ? ` · ${diffMem > 0 ? '+' : ''}${diffMem}p` : '';
        const diffLine = inlineAmt.diff.isZeroDiff && diffMem === 0
          ? '= ref.'
          : `${inlineAmt.text}${memPart}`;
        return `${mainText}\n${diffLine}`;
      });

      autoTable(doc, {
        startY: nextY,
        head: [grpHeaders],
        body: grpBody,
        foot: [[
          'TOTAL GRUPOS ESPECÍFICOS',
          ...grpFootTotals,
        ]],
        theme: 'grid',
        headStyles: {
          fillColor: [15, 118, 110],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5
        },
        bodyStyles: { fontSize: 7 },
        footStyles: {
          fillColor: [240, 253, 250],
          textColor: [15, 118, 110],
          fontStyle: 'bold',
          fontSize: 7
        },
        didParseCell: (data) => {
          if (data.column.index >= 1 && hasMultiScenarios) {
            const sc = scenarios[data.column.index - 1];
            if (sc?.id === effectiveRefId) {
              if (data.section === 'head') {
                data.cell.styles.fillColor = [180, 83, 9];
              } else if (data.section === 'body') {
                data.cell.styles.fillColor = [255, 251, 235];
              }
            }
          }
        }
      });

      nextY = docWithLast.lastAutoTable?.finalY ? docWithLast.lastAutoTable.finalY + 6 : nextY + 25;
    }

    // Cabeçalhos dinâmicos da tabela analítica (sem coluna Delta; referência destacada e diferenças inline)
    const tableHeaders = [
      'Favorecido',
      'Empresa',
      'Atuação',
      'Camada',
      ...scenarios.map(s =>
        s.id === effectiveRefId && hasMultiScenarios
          ? `${s.name}\n${refTagText}`
          : s.name
      ),
    ];

    const bodyRows = rows.map(r => {
      const refItem = effectiveRefId ? r.scenarioValues[effectiveRefId] : undefined;
      const refAmt = refItem && refItem.isEligible ? refItem.amount : 0;

      const scenarioCols = scenarios.map(s => {
        const item = r.scenarioValues[s.id];
        const curAmt = item && item.isEligible ? item.amount : 0;
        const lines: string[] = [formatCurrency(curAmt)];

        if (hasMultiScenarios && s.id !== effectiveRefId) {
          lines.push(formatInlineCurrencyDiff(curAmt, refAmt).text);
        }
        if (item?.dedicatedGroupName) {
          lines.push(`[Grupo: ${item.dedicatedGroupName}]`);
        }
        return lines.join('\n');
      });

      return [
        r.corporateName || r.name,
        r.company,
        r.jobRole,
        r.camadaLabel,
        ...scenarioCols,
      ];
    });

    autoTable(doc, {
      startY: nextY,
      head: [tableHeaders],
      body: bodyRows,
      theme: 'striped',
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.5
      },
      bodyStyles: { fontSize: 7 },
      didParseCell: (data) => {
        if (!hasMultiScenarios || data.column.index < 4) return;
        const sc = scenarios[data.column.index - 4];
        if (!sc) return;

        if (sc.id === effectiveRefId) {
          if (data.section === 'head') {
            data.cell.styles.fillColor = [180, 83, 9]; // amber-700
          } else if (data.section === 'body') {
            data.cell.styles.fillColor = [255, 251, 235]; // amber-50
            data.cell.styles.fontStyle = 'bold';
          }
          return;
        }

        if (data.section === 'body') {
          const rawVal = String(data.cell.raw || '');
          const diffLine = rawVal.split('\n')[1] || '';
          if (diffLine.startsWith('+')) {
            data.cell.styles.textColor = [4, 120, 87]; // emerald-700
            data.cell.styles.fillColor = [236, 253, 245]; // emerald-50
            data.cell.styles.fontStyle = 'bold';
          } else if (diffLine.startsWith('-')) {
            data.cell.styles.textColor = [190, 18, 60]; // rose-700
            data.cell.styles.fillColor = [254, 242, 242]; // rose-50
            data.cell.styles.fontStyle = 'bold';
          } else {
            data.cell.styles.textColor = [100, 116, 139]; // slate-500
          }
        }
      }
    });

    // Bloco de Assinaturas Executivas
    const finalTableY = docWithLast.lastAutoTable?.finalY ?? 170;
    const pageHeight = doc.internal.pageSize.getHeight();
    let sigY = finalTableY + 18;
    if (sigY + 25 > pageHeight) {
      doc.addPage();
      sigY = 30;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);

    const sigWidth = 70;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);

    // Assinatura 1: Diretoria
    doc.line(20, sigY, 20 + sigWidth, sigY);
    doc.text('DIRETORIA EXECUTIVA', 20 + sigWidth / 2, sigY + 4, { align: 'center' });
    doc.text('Aprovação Final da Diretoria', 20 + sigWidth / 2, sigY + 8, { align: 'center' });

    // Assinatura 2: Recursos Humanos
    doc.line(110, sigY, 110 + sigWidth, sigY);
    doc.text('GESTÃO DE PESSOAS / RH', 110 + sigWidth / 2, sigY + 4, { align: 'center' });
    doc.text('Validação de Elegibilidade', 110 + sigWidth / 2, sigY + 8, { align: 'center' });

    // Assinatura 3: Controladoria
    doc.line(200, sigY, 200 + sigWidth, sigY);
    doc.text('CONTROLADORIA FINANCEIRA', 200 + sigWidth / 2, sigY + 4, { align: 'center' });
    doc.text('Auditoria Orçamentária', 200 + sigWidth / 2, sigY + 8, { align: 'center' });

    doc.save(`Comparativo_BPR_${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  /**
   * Abre janela de impressão formatada para comparação de cenários
   */
  static openPrintableComparison(
    scenarios: BprSavedScenario[],
    rows: ScenarioComparisonItem[],
    weightsByScenarioId?: Record<string, ScenarioRelativeWeightsBundle>,
    referenceScenarioId?: string
  ): void {
    if (typeof window === 'undefined') return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita popups neste site para visualizar o comparativo.');
      return;
    }

    const effectiveRefId = resolveEffectiveReferenceScenarioId(scenarios, referenceScenarioId);
    const refScenario = scenarios.find(s => s.id === effectiveRefId);
    const hasMultiScenarios = scenarios.length >= 2 && Boolean(refScenario);
    const groupCompRows = this.buildDedicatedGroupsComparisonRows(scenarios, effectiveRefId);

    const toneColor = (tone: 'positive' | 'negative' | 'neutral') =>
      tone === 'positive' ? '#047857' : tone === 'negative' ? '#be123c' : '#64748b';

    const refTotGrpAmt = effectiveRefId
      ? groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[effectiveRefId]?.allocatedTotal || 0), 0)
      : 0;
    const refTotGrpMem = effectiveRefId
      ? groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[effectiveRefId]?.memberCount || 0), 0)
      : 0;

    const html = `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>Comparativo de Cenários BPR</title>
        <style>
          @page { size: A4 landscape; margin: 12mm 10mm 12mm 10mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; padding: 10px; font-size: 11px; }
          .title { font-size: 18px; font-weight: 900; color: #0f172a; text-transform: uppercase; margin: 0; }
          .subtitle { font-size: 10px; color: #64748b; font-weight: 700; text-transform: uppercase; margin-bottom: 15px; }
          .ref-badge { display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 999px; background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; font-size: 8.5px; font-weight: 900; text-transform: uppercase; vertical-align: middle; }
          .inline-diff { font-size: 8.5px; font-weight: 800; margin-top: 2px; line-height: 1.25; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 15px; font-size: 10px; }
          th { background: #0f172a; color: white; padding: 6px 8px; font-size: 9px; text-transform: uppercase; text-align: left; border: 1px solid #0f172a; }
          td { padding: 5px 8px; border: 1px solid #e2e8f0; vertical-align: top; }
          tr:nth-child(even) td { background: #f8fafc; }
          .amount { text-align: right; font-weight: 800; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 12px; padding: 10px; background: #fffbeb; border: 1px solid #fef3c7; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
          <span style="font-weight: 700; color: #92400e;">Comparativo de Cenários BPR — Impressão</span>
          <div>
            <button onclick="window.print()" style="padding: 6px 14px; background: #059669; color: white; border: none; border-radius: 6px; font-weight: 800; cursor: pointer;">Imprimir / Salvar PDF</button>
            <button onclick="window.close()" style="padding: 6px 14px; background: #e2e8f0; color: #334155; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; margin-left: 6px;">Fechar</button>
          </div>
        </div>

        <h1 class="title">Comparativo de Cenários BPR</h1>
        <div class="subtitle">Análise Comparativa de Impacto Financeiro por Favorecido • ${scenarios.length} Cenários${hasMultiScenarios && refScenario ? ` • ${refScenario.isBaseline ? 'Referência Oficial' : 'Referência'}: ${escapeHtml(refScenario.name)}` : ''}</div>

        <table style="margin-bottom: 20px;">
          <thead>
            <tr>
              <th>Cenário</th>
              <th>Data do Estudo</th>
              <th>Ciclo / Ano</th>
              <th style="text-align: right;">Montante Total</th>
              <th style="text-align: right;">Total Rateado</th>
              <th style="text-align: center;">Elegíveis</th>
              <th style="text-align: right;">Partic. Real (E / T / O)</th>
              <th style="text-align: right;">Peso BPR / Média Mensal (E / T / O / Geral)</th>
            </tr>
          </thead>
          <tbody>
            ${(() => {
              const refRealDist = refScenario
                ? resolveScenarioRealLayerDistribution(refScenario.candidatesSnapshot, refScenario.summary?.layers)
                : null;
              return scenarios.map(s => {
                const isRef = s.id === effectiveRefId;
                const rowBg = isRef && hasMultiScenarios ? 'background: #fffbeb;' : '';
                const realDist = resolveScenarioRealLayerDistribution(s.candidatesSnapshot, s.summary?.layers);
                const poolDiff = hasMultiScenarios && refScenario && !isRef
                  ? formatInlineCurrencyDiff(s.summary.totalPoolAmount, refScenario.summary.totalPoolAmount)
                  : null;
                const distDiff = hasMultiScenarios && refScenario && !isRef
                  ? formatInlineCurrencyDiff(s.summary.totalDistributedAmount, refScenario.summary.totalDistributedAmount)
                  : null;
                const eligDiff = hasMultiScenarios && refScenario && !isRef
                  ? formatInlineCountDiff(s.summary.totalEligible, refScenario.summary.totalEligible, 'fav.')
                  : null;

                let realPctDiffLine = '';
                if (hasMultiScenarios && refRealDist && !isRef) {
                  realPctDiffLine = formatRealPctDiffPp(realDist, refRealDist);
                }
                const realSummaryLine = formatRealDistributionSummaryLine(
                  realDist,
                  hasMultiScenarios && !isRef ? refRealDist : null
                );

                return `
                  <tr style="${rowBg}">
                    <td style="${rowBg} white-space: normal; word-break: break-word; overflow-wrap: anywhere;">
                      <strong>${escapeHtml(s.name)}</strong>
                      ${isRef && hasMultiScenarios ? `<span class="ref-badge">${s.isBaseline ? '★ Referência Oficial' : '★ Referência'}</span>` : ''}
                      ${s.criteriaDescription ? `<div style="font-size: 9px; color: #475569; margin-top: 3px; white-space: pre-wrap;">${escapeHtml(s.criteriaDescription)}</div>` : ''}
                      ${realSummaryLine ? `<div style="font-size: 9px; font-weight: 800; color: #0369a1; margin-top: 3px; white-space: pre-wrap;">${escapeHtml(realSummaryLine)}</div>` : ''}
                      ${formatScenarioLayerAdjustmentsHtml(s.summary?.layers)}
                    </td>
                    <td style="${rowBg}">${formatDatePtBr(s.studyDate)}</td>
                    <td style="${rowBg}">${escapeHtml(resolveCycleSemesterLabel(s.config, 'short'))} / ${s.config.year}</td>
                    <td class="amount" style="${rowBg}">
                      <div>${formatCurrency(s.summary.totalPoolAmount)}</div>
                      ${poolDiff ? `<div class="inline-diff" style="color: ${toneColor(poolDiff.tone)};">${escapeHtml(poolDiff.text)}</div>` : ''}
                    </td>
                    <td class="amount" style="${rowBg} color: #047857;">
                      <div>${formatCurrency(s.summary.totalDistributedAmount)}</div>
                      ${distDiff ? `<div class="inline-diff" style="color: ${toneColor(distDiff.tone)};">${escapeHtml(distDiff.text)}</div>` : ''}
                    </td>
                    <td style="${rowBg} text-align: center;">
                      <div>${s.summary.totalEligible}</div>
                      ${eligDiff ? `<div class="inline-diff" style="color: ${toneColor(eligDiff.tone)};">${escapeHtml(eligDiff.text)}</div>` : ''}
                    </td>
                    <td class="amount" style="${rowBg} font-size: 9px; color: #1e293b;">
                      <div>E ${formatSplitPctPtBr(realDist.percentages.E)} · T ${formatSplitPctPtBr(realDist.percentages.T)} · O ${formatSplitPctPtBr(realDist.percentages.O)}</div>
                      ${realPctDiffLine ? `<div class="inline-diff" style="color: #64748b;">${escapeHtml(realPctDiffLine)}</div>` : ''}
                    </td>
                    <td class="amount" style="${rowBg} color: #0369a1; font-size: 9px;">${escapeHtml(formatScenarioWeightLine(s, weightsByScenarioId?.[s.id]))}</td>
                  </tr>
                `;
              });
            })().join('')}
          </tbody>
        </table>

        ${groupCompRows.length > 0 ? `
          <div style="font-size: 10px; font-weight: 900; color: #0f766e; text-transform: uppercase; margin: 12px 0 6px;">
            Grupos de Montante Específico — Comparativo Lado a Lado (Rateio Exclusivo · Diferenças vs Referência)
          </div>
          <table style="margin-bottom: 20px;">
            <thead>
              <tr>
                <th style="background: #0f766e; border-color: #0f766e;">Grupo Específico</th>
                ${scenarios.map((s, idx) => {
                  const isRef = s.id === effectiveRefId && hasMultiScenarios;
                  return `<th style="background: ${isRef ? '#b45309' : '#0f766e'}; border-color: ${isRef ? '#b45309' : '#0f766e'}; text-align: right;">#${idx + 1} · ${escapeHtml(s.name)}${isRef ? ` <span class="ref-badge">${s.isBaseline ? '★ Referência Oficial' : '★ Referência'}</span>` : ''}</th>`;
                }).join('')}
              </tr>
            </thead>
            <tbody>
              ${groupCompRows.map(gr => {
                const refVal = effectiveRefId ? gr.scenarioValues[effectiveRefId] : undefined;
                const refAmt = refVal?.allocatedTotal || 0;
                const refMem = refVal?.memberCount || 0;
                return `
                  <tr>
                    <td><strong style="color: #0f766e;">${escapeHtml(gr.groupName)}</strong></td>
                    ${scenarios.map(s => {
                      const v = gr.scenarioValues[s.id];
                      const curAmt = v?.allocatedTotal || 0;
                      const curMem = v?.memberCount || 0;
                      const isRef = s.id === effectiveRefId;
                      const cellBg = isRef && hasMultiScenarios ? 'background: #fffbeb;' : '';
                      const mainHtml = v && (curAmt > 0 || curMem > 0)
                        ? `<div>${formatCurrency(curAmt)} <span style="font-size: 8.5px; color: #64748b; font-weight: 600;">(${curMem}p)</span></div>`
                        : '<div style="color: #94a3b8;">—</div>';

                      if (!hasMultiScenarios || isRef) {
                        return `<td class="amount" style="${cellBg}">${mainHtml}</td>`;
                      }

                      const inlineAmt = formatInlineCurrencyDiff(curAmt, refAmt);
                      const diffMem = curMem - refMem;
                      const memPart = diffMem !== 0 ? ` · ${diffMem > 0 ? '+' : ''}${diffMem}p` : '';
                      const diffText = inlineAmt.diff.isZeroDiff && diffMem === 0
                        ? '= ref.'
                        : `${inlineAmt.text}${memPart}`;
                      const diffColor = inlineAmt.diff.isZeroDiff
                        ? (diffMem > 0 ? '#047857' : diffMem < 0 ? '#be123c' : '#64748b')
                        : toneColor(inlineAmt.tone);

                      return `<td class="amount">${mainHtml}<div class="inline-diff" style="color: ${diffColor};">${escapeHtml(diffText)}</div></td>`;
                    }).join('')}
                  </tr>
                `;
              }).join('')}
            </tbody>
            <tfoot>
              <tr style="background: #f0fdfa; font-weight: 900;">
                <td style="color: #0f766e;">TOTAL GRUPOS ESPECÍFICOS</td>
                ${scenarios.map(s => {
                  const totAmt = groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[s.id]?.allocatedTotal || 0), 0);
                  const totMem = groupCompRows.reduce((acc, gr) => acc + (gr.scenarioValues[s.id]?.memberCount || 0), 0);
                  const isRef = s.id === effectiveRefId;
                  const cellBg = isRef && hasMultiScenarios ? 'background: #fef3c7;' : '';

                  if (!hasMultiScenarios || isRef) {
                    return `<td class="amount" style="${cellBg} color: #0f766e;"><div>${formatCurrency(totAmt)} (${totMem}p)</div></td>`;
                  }

                  const inlineAmt = formatInlineCurrencyDiff(totAmt, refTotGrpAmt);
                  const diffMem = totMem - refTotGrpMem;
                  const memPart = diffMem !== 0 ? ` · ${diffMem > 0 ? '+' : ''}${diffMem}p` : '';
                  const diffText = inlineAmt.diff.isZeroDiff && diffMem === 0
                    ? '= ref.'
                    : `${inlineAmt.text}${memPart}`;
                  const diffColor = inlineAmt.diff.isZeroDiff
                    ? (diffMem > 0 ? '#047857' : diffMem < 0 ? '#be123c' : '#64748b')
                    : toneColor(inlineAmt.tone);

                  return `<td class="amount" style="color: #0f766e;"><div>${formatCurrency(totAmt)} (${totMem}p)</div><div class="inline-diff" style="color: ${diffColor};">${escapeHtml(diffText)}</div></td>`;
                }).join('')}
              </tr>
            </tfoot>
          </table>
        ` : ''}

        <table>
          <thead>
            <tr>
              <th>Favorecido</th>
              <th>Empresa</th>
              <th>Atuação</th>
              <th>Camada</th>
              ${scenarios.map(s => {
                const isRef = s.id === effectiveRefId && hasMultiScenarios;
                return `<th style="text-align: right; ${isRef ? 'background: #b45309; border-color: #b45309;' : ''}">${escapeHtml(s.name)}${isRef ? ` <span class="ref-badge">${s.isBaseline ? '★ Referência Oficial' : '★ Referência'}</span>` : ''}</th>`;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => {
              const refItem = effectiveRefId ? r.scenarioValues[effectiveRefId] : undefined;
              const refAmt = refItem && refItem.isEligible ? refItem.amount : 0;

              return `
                <tr>
                  <td><strong>${escapeHtml(r.corporateName || r.name)}</strong></td>
                  <td>${escapeHtml(r.company)}</td>
                  <td>${escapeHtml(r.jobRole)}</td>
                  <td>${escapeHtml(r.camadaLabel)}</td>
                  ${scenarios.map(s => {
                    const item = r.scenarioValues[s.id];
                    const amt = item && item.isEligible ? item.amount : 0;
                    const isRef = s.id === effectiveRefId;
                    const cellBg = isRef && hasMultiScenarios ? 'background: #fffbeb;' : '';
                    const inlineDiff = hasMultiScenarios && !isRef
                      ? formatInlineCurrencyDiff(amt, refAmt)
                      : null;
                    const grpBadge = item?.dedicatedGroupName
                      ? `<div style="font-size: 8px; color: #0f766e; font-weight: 700; margin-top: 2px;">Grupo: ${escapeHtml(item.dedicatedGroupName)}</div>`
                      : '';
                    return `
                      <td class="amount" style="${cellBg} color: ${amt > 0 ? '#0f172a' : '#94a3b8'};">
                        <div>${formatCurrency(amt)}</div>
                        ${inlineDiff ? `<div class="inline-diff" style="color: ${toneColor(inlineDiff.tone)};">${escapeHtml(inlineDiff.text)}</div>` : ''}
                        ${grpBadge}
                      </td>
                    `;
                  }).join('')}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>

        <div style="margin-top: 40px; page-break-inside: avoid; display: flex; justify-content: space-around; text-align: center; font-size: 9px; color: #475569;">
          <div style="border-top: 1px solid #cbd5e1; width: 220px; padding-top: 6px;">
            <strong style="display: block; color: #0f172a;">DIRETORIA EXECUTIVA</strong>
            <span>Aprovação Final da Diretoria</span>
          </div>
          <div style="border-top: 1px solid #cbd5e1; width: 220px; padding-top: 6px;">
            <strong style="display: block; color: #0f172a;">GESTÃO DE PESSOAS / RH</strong>
            <span>Validação de Elegibilidade</span>
          </div>
          <div style="border-top: 1px solid #cbd5e1; width: 220px; padding-top: 6px;">
            <strong style="display: block; color: #0f172a;">CONTROLADORIA FINANCEIRA</strong>
            <span>Auditoria Orçamentária</span>
          </div>
        </div>

        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  }
}
