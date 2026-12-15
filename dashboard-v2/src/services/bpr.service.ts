import { Employee, MonthlyCost, getPBClassification, normalizeCompanyName } from '@/types/loans';
import { isPjContractProfile, cleanContractorCorporateName } from './people-profile-pdf.service';
import {
  BprRuleConfig,
  BprCandidateResult,
  BprCalculationSummary,
  BprCamada,
  BprCamadaVisual,
  BprTierSplit,
  BprTierAmounts,
  BprAdditionalDeductionSource,
  BprRateioOverride,
  BprLockedValue,
  BprLayerSummary,
  BprLayerAdjustmentBadge,
  BprOriginLayerSnapshot,
  BprSpecificAmountOriginComparison,
  BprLayerRelativeWeight,
  BprTargetMultipleLayerProjection,
  BprTargetMultipleSimulation,
  BprCycle,
  BprSavedScenario,
  BprSavedRun,
  BprDedicatedGroup,
  BprDedicatedGroupSummary,
  BprDedicatedGroupEligibilityPolicy,
  BprDedicatedGroupImpactPreview,
  BprSimulatorPreferences,
  BprPreferencesSyncResult
} from '@/types/bpr';
import { supabase } from '@/lib/supabase';
import { calculateRowFinancials } from '@/services/people-hr.service';

const BPR_STORAGE_KEY = 'marbrasil_bpr_config_v1';
const BPR_PREFS_STORAGE_PREFIX = 'marbrasil_bpr_prefs_v2:';
const BPR_RUNS_STORAGE_KEY = 'marbrasil_bpr_runs_history_v1';
const BPR_SCENARIOS_STORAGE_KEY = 'marbrasil_bpr_scenarios_v2';
const BPR_DELETED_SCENARIOS_KEY = 'marbrasil_bpr_deleted_scenario_ids_v1';
const GLOBAL_CONFIG_NAME = '__SYSTEM_GLOBAL_CONFIG__';
const BPR_CLOUD_TIMEOUT_MS = 6000;
const BPR_SCENARIO_CLOUD_TIMEOUT_MS = 15000;

type MonthlyCostWithLegacyGlosa = MonthlyCost & {
  glosa?: number;
  desconto_glosa?: number;
};

type EmployeeWithBprCompat = Employee & {
  employment_type?: string;
  status_end_date?: string;
  avatar_url?: string;
  metadata?: Record<string, unknown> & {
    bpr_monthly_scores?: Record<string, number>;
  };
};

type GlobalBprMetadataRecord = Record<string, unknown> & {
  bpr_preferences_by_profile?: Record<string, BprSimulatorPreferences>;
  bpr_scenarios?: BprSavedScenario[];
  bpr_runs?: BprSavedScenario[];
  bpr_deleted_scenario_ids?: string[];
};

const ALL_CAMADAS: BprCamada[] = ['E', 'T', 'O'];

const CAMADA_LABELS: Record<BprCamada, string> = {
  E: 'Estratégico',
  T: 'Tático',
  O: 'Operacional',
};

export class BprService {
  /**
   * Garante que chamadas Supabase não travem a UI em caso de latência extrema ou Cloudflare 522.
   */
  private static async withTimeout<T>(promise: PromiseLike<T>, ms = BPR_CLOUD_TIMEOUT_MS): Promise<T> {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve(promise),
        new Promise<T>((_, reject) => {
          timerId = setTimeout(() => {
            reject(new Error(`Timeout ao conectar ao Supabase (${ms}ms)`));
          }, ms);
        }),
      ]);
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    }
  }

  /**
   * Mapeia o fator/meta informada (0 a 100%) para a faixa oficial de direito no Grupo Dedicado:
   * - >= 100% -> 100% de direito ('full')
   * - 90% a 99,99% -> reducedFactorPct (padrão 75%) de direito ('partial')
   * - < 90% -> 0% de direito ('zero')
   */
  static resolveDedicatedFactorRightPct(
    scorePct: number,
    reducedFactorPct = 75
  ): { tier: 'full' | 'partial' | 'zero'; rightPct: number } {
    const rawScore = Number(scorePct);
    const clampedScore = Number.isFinite(rawScore)
      ? Math.round(Math.min(100, Math.max(0, rawScore)) * 100) / 100
      : 0;
    const rawReduced = Number(reducedFactorPct);
    const clampedReduced = Number.isFinite(rawReduced)
      ? Math.round(Math.min(100, Math.max(0, rawReduced)) * 100) / 100
      : 75;

    if (clampedScore >= 100) {
      return { tier: 'full', rightPct: 100 };
    }
    if (clampedScore >= 90) {
      return { tier: 'partial', rightPct: clampedReduced };
    }
    return { tier: 'zero', rightPct: 0 };
  }

  /**
   * Resolve as camadas selecionadas como origem do abatimento de adicionais individuais.
   */
  static resolveAdditionalDeductionLayers(
    config?: Pick<BprRuleConfig, 'additionalDeductionSource' | 'additionalDeductionLayers'> | null
  ): BprCamada[] {
    if (!config) return [];
    const src = config.additionalDeductionSource as string | undefined;
    if (src === 'OCLT') return ['O'];
    if (src === 'E' || src === 'T' || src === 'O') {
      return [src];
    }
    if (src === 'selected_layers') {
      const raw = Array.isArray(config.additionalDeductionLayers)
        ? (config.additionalDeductionLayers as string[]).map(k => (k === 'OCLT' ? 'O' : k))
        : [];
      return ALL_CAMADAS.filter(k => raw.includes(k));
    }
    return [];
  }

  /**
   * Formata rótulo executivo da origem configurada para abatimento dos valores adicionais.
   */
  static formatAdditionalDeductionSourceLabel(
    config?: Pick<BprRuleConfig, 'additionalDeductionSource' | 'additionalDeductionLayers'> | null
  ): string {
    const src = (config?.additionalDeductionSource || 'total_pool') as string;
    if (src === 'extra_bonus') {
      return 'Acréscimo de Bônus ao Total (Sem Abatimento)';
    }
    if (src === 'own_layer') {
      return 'Abatido da Própria Camada';
    }
    if (src === 'selected_layers' || src === 'E' || src === 'T' || src === 'O' || src === 'OCLT') {
      const layers = this.resolveAdditionalDeductionLayers(config);
      if (layers.length === 0 || layers.length === ALL_CAMADAS.length) {
        return 'Abatido do Total Rateado (E + T + O)';
      }
      const names: Record<BprCamada, string> = {
        E: 'Estratégico (E)',
        T: 'Tático (T)',
        O: 'Operacional (O)',
      };
      return `Abatido de ${layers.map(k => names[k]).join(' + ')}`;
    }
    return 'Abatido do Total Rateado (E + T + O)';
  }

  /**
   * Calcula de forma pura e idempotente o complemento para garantir piso mínimo em uma camada (E, T, O)
   * ou subcamada visual (O_PJ, O_CLT), contabilizando também fatores de desempenho (<100%) e origem abatida.
   */
  static computeLayerFloorComplement(
    summary: BprCalculationSummary,
    targetLayer: BprCamada | BprCamadaVisual,
    minAmountPerEligible: number,
    customSourceLayers?: BprCamada[]
  ): {
    eligibleIds: string[];
    affectedIds: string[];
    currentBasePerEligible: number;
    minCurrentAmount: number;
    complementPerEligible: number;
    totalComplement: number;
    exactShortfallTotal: number;
    sourceLayers: BprCamada[];
  } {
    const round2 = (v: number) => Number(v.toFixed(2));
    const baseCamada: BprCamada = (targetLayer === 'O_PJ' || targetLayer === 'O_CLT') ? 'O' : targetLayer;
    const defaultSources: BprCamada[] = ALL_CAMADAS.filter(k => k !== baseCamada);
    const cleanedSources = Array.isArray(customSourceLayers) && customSourceLayers.length > 0
      ? ALL_CAMADAS.filter(k => customSourceLayers.includes(k))
      : [];
    const sourceLayers: BprCamada[] = cleanedSources.length > 0 ? cleanedSources : defaultSources;
    const minVal = Math.max(0, round2(Number(minAmountPerEligible) || 0));

    const matchedCandidates = (summary.candidates || []).filter(c => {
      if (!c.isEligible || c.dedicatedGroupId) return false;
      if (targetLayer === 'O_PJ' || targetLayer === 'O_CLT') {
        return this.resolveCandidateVisualCamada(c) === targetLayer;
      }
      return c.camada === targetLayer;
    });
    const eligibleIds = matchedCandidates.map(c => c.employeeId);

    if (eligibleIds.length === 0 || minVal <= 0) {
      return {
        eligibleIds: [],
        affectedIds: [],
        currentBasePerEligible: 0,
        minCurrentAmount: 0,
        complementPerEligible: 0,
        totalComplement: 0,
        exactShortfallTotal: 0,
        sourceLayers,
      };
    }

    const layer = summary.layers?.[baseCamada];
    let currentBasePerEligible = 0;
    if (targetLayer === 'O_PJ' && layer?.isOperationalSplit) {
      currentBasePerEligible = round2(layer.opPjAmountPerEligible ?? 0);
    } else if (targetLayer === 'O_CLT' && layer?.isOperationalSplit) {
      currentBasePerEligible = round2(layer.opCltAmountPerEligible ?? 0);
    } else {
      const totalLayerEligCount = (summary.candidates || []).filter(
        c => c.isEligible && !c.dedicatedGroupId && c.camada === baseCamada
      ).length || eligibleIds.length;
      const grossMinusDedicated = Math.max(
        0,
        round2(
          Number(layer?.grossLayerAmount ?? layer?.totalLayerAmount ?? 0) -
          Number(layer?.dedicatedGroupsDeductedFromLayer || 0)
        )
      );
      currentBasePerEligible = round2(grossMinusDedicated / totalLayerEligCount);
    }

    const complementPerEligible = Math.max(0, round2(minVal - currentBasePerEligible));
    const totalComplement = round2(complementPerEligible * eligibleIds.length);

    let minCurrentAmount = Number.POSITIVE_INFINITY;
    const affectedIds: string[] = [];
    let exactShortfallTotal = 0;

    const sameLayerSet = (a?: BprCamada[], b?: BprCamada[]) => {
      const sa = ALL_CAMADAS.filter(k => (a || []).includes(k));
      const sb = ALL_CAMADAS.filter(k => (b || []).includes(k));
      return sa.length === sb.length && sa.every((k, idx) => k === sb[idx]);
    };

    matchedCandidates.forEach(c => {
      const curVal = round2(Number(c.allocatedAmount ?? c.rateioAmount ?? 0));
      if (curVal < minCurrentAmount) minCurrentAmount = curVal;
      const isExistingFloorLock = Boolean(c.isValueLocked && String(c.lockedReason || '').startsWith('Piso mínimo'));
      const hasSourceMismatch = isExistingFloorLock && !sameLayerSet(c.lockedSourceLayers, sourceLayers);
      // Cota cheia do slot já custeada pela própria camada (evita cobrança dupla quando há fator 75% ou reaplicação)
      const slotBaseline = Math.max(curVal, round2(Number(c.baseAmount || 0)));

      if (curVal < minVal - 0.005 || (isExistingFloorLock && (Math.abs(curVal - minVal) >= 0.005 || hasSourceMismatch))) {
        affectedIds.push(c.employeeId);
        exactShortfallTotal = round2(exactShortfallTotal + Math.max(0, round2(minVal - slotBaseline)));
      }
    });

    if (!Number.isFinite(minCurrentAmount)) minCurrentAmount = 0;

    return {
      eligibleIds,
      affectedIds,
      currentBasePerEligible,
      minCurrentAmount: round2(minCurrentAmount),
      complementPerEligible,
      totalComplement,
      exactShortfallTotal,
      sourceLayers,
    };
  }

  /**
   * Retorna uma configuração limpa na tela (mantendo ciclo, ano, datas e montante global/escopo RBAC),
   * zerando travamentos, edições manuais, adicionais, grupos dedicados e exceções.
   */
  static createCleanScenarioConfig(
    currentConfig: BprRuleConfig,
    scopePolicy?: { canViewCltEstagio?: boolean; canViewPj?: boolean } | null
  ): BprRuleConfig {
    const cleanBase: BprRuleConfig = {
      cycle: currentConfig.cycle,
      year: currentConfig.year,
      periodStartDate: currentConfig.periodStartDate,
      periodEndDate: currentConfig.periodEndDate,
      paymentDate: currentConfig.paymentDate,
      totalPoolAmount: Number(currentConfig.totalPoolAmount || 0),
      splitMode: 'percentage',
      tierSplits: { E: 30, T: 40, O: 30 },
      tierAmounts: undefined,
      splitOperationalByLink: false,
      operationalSubAmounts: undefined,
      additionalAmounts: {},
      additionalReasons: {},
      rateioOverrides: {},
      lockedValues: {},
      additionalDeductionSource: 'total_pool',
      additionalDeductionLayers: undefined,
      allowDedicatedGroups: false,
      dedicatedGroups: [],
      allowGlosados: false,
      selectedGlosadosExceptions: [],
      allowInativos: false,
      selectedInativosExceptions: [],
      manuallyExcludedEmployeeIds: [],
      companiesFilter: [],
      linkTypesFilter: Array.isArray(currentConfig.linkTypesFilter) ? [...currentConfig.linkTypesFilter] : [],
    };
    return this.sanitizeConfigForScope(cleanBase, scopePolicy);
  }

  /**
   * Retorna a configuração padrão para um determinado ciclo e ano de referência
   */
  static getDefaultConfig(cycle: BprCycle = 'ciclo_1', year: number = new Date().getFullYear()): BprRuleConfig {
    if (cycle === 'ciclo_1') {
      // Ciclo 1 (C1 - 1º Semestre): Pago até Setembro (Ref: 01/01 a 30/06 do ano)
      return {
        cycle: 'ciclo_1',
        year,
        periodStartDate: `${year}-01-01`,
        periodEndDate: `${year}-06-30`,
        paymentDate: `${year}-09-30`,
        totalPoolAmount: 100000,
        splitMode: 'percentage',
        tierSplits: { E: 30, T: 40, O: 30 },
        tierAmounts: { E: 30000, T: 40000, O: 30000 },
        additionalAmounts: {},
        additionalReasons: {},
        additionalDeductionSource: 'total_pool',
        allowDedicatedGroups: false,
        dedicatedGroups: [],
        allowGlosados: false,
        selectedGlosadosExceptions: [],
        allowInativos: false,
        selectedInativosExceptions: [],
        manuallyExcludedEmployeeIds: [],
        companiesFilter: [],
        linkTypesFilter: []
      };
    } else if (cycle === 'ciclo_2') {
      // Ciclo 2 (C2 - 2º Semestre): Pago até Março (Ref: 01/07 a 31/12 do ano)
      return {
        cycle: 'ciclo_2',
        year,
        periodStartDate: `${year}-07-01`,
        periodEndDate: `${year}-12-31`,
        paymentDate: `${year + 1}-03-31`,
        totalPoolAmount: 100000,
        splitMode: 'percentage',
        tierSplits: { E: 30, T: 40, O: 30 },
        tierAmounts: { E: 30000, T: 40000, O: 30000 },
        additionalAmounts: {},
        additionalReasons: {},
        additionalDeductionSource: 'total_pool',
        allowDedicatedGroups: false,
        dedicatedGroups: [],
        allowGlosados: false,
        selectedGlosadosExceptions: [],
        allowInativos: false,
        selectedInativosExceptions: [],
        manuallyExcludedEmployeeIds: [],
        companiesFilter: [],
        linkTypesFilter: []
      };
    } else {
      return {
        cycle: 'custom',
        year,
        periodStartDate: `${year}-01-01`,
        periodEndDate: `${year}-12-31`,
        paymentDate: `${year}-12-31`,
        totalPoolAmount: 100000,
        splitMode: 'percentage',
        tierSplits: { E: 30, T: 40, O: 30 },
        tierAmounts: { E: 30000, T: 40000, O: 30000 },
        additionalAmounts: {},
        additionalReasons: {},
        additionalDeductionSource: 'total_pool',
        allowDedicatedGroups: false,
        dedicatedGroups: [],
        allowGlosados: false,
        selectedGlosadosExceptions: [],
        allowInativos: false,
        selectedInativosExceptions: [],
        manuallyExcludedEmployeeIds: [],
        companiesFilter: [],
        linkTypesFilter: []
      };
    }
  }

  /**
   * Determina a camada financeira (E, T ou O — montante único no Operacional)
   * e a chave visual/filtro (O_PJ vs O_CLT) do colaborador.
   */
  static getEmployeeCamada(e: Employee): { camada: BprCamada; label: string; visualKey: BprCamadaVisual } {
    let camadaStr = (e.camada || '').trim().toUpperCase();

    if (!camadaStr) {
      const pbClass = getPBClassification(e.camada, e.nivel);
      if (pbClass.startsWith('E')) camadaStr = 'E';
      else if (pbClass.startsWith('T')) camadaStr = 'T';
      else camadaStr = 'O';
    }

    if (camadaStr.startsWith('E') || camadaStr === 'ESTRATÉGICO' || camadaStr === 'ESTRATEGICO') {
      return { camada: 'E', label: CAMADA_LABELS.E, visualKey: 'E' };
    }
    if (camadaStr.startsWith('T') || camadaStr === 'TÁTICO' || camadaStr === 'TATICO') {
      return { camada: 'T', label: CAMADA_LABELS.T, visualKey: 'T' };
    }
    if (camadaStr === 'OCLT' || camadaStr === 'O-CLT' || camadaStr.includes('OPERACIONAL - CLT') || camadaStr.includes('OPERACIONAL CLT')) {
      return { camada: 'O', label: 'Operacional - CLT', visualKey: 'O_CLT' };
    }
    if (camadaStr === 'O-PJ' || camadaStr.includes('OPERACIONAL - PJ') || camadaStr.includes('OPERACIONAL PJ')) {
      return { camada: 'O', label: 'Operacional - PJ', visualKey: 'O_PJ' };
    }

    const rawLink = String(e.linkType || (e as Employee & { employment_type?: string }).employment_type || '').trim().toLowerCase();
    const isEstagio =
      rawLink.includes('estag') ||
      rawLink.includes('estág') ||
      (e.job_role || '').toLowerCase().includes('estag') ||
      (e.job_role || '').toLowerCase().includes('estág');

    if (isEstagio) {
      return { camada: 'O', label: 'Operacional - CLT', visualKey: 'O_CLT' };
    }
    if (isPjContractProfile(e)) {
      return { camada: 'O', label: 'Operacional - PJ', visualKey: 'O_PJ' };
    }
    return { camada: 'O', label: 'Operacional - CLT', visualKey: 'O_CLT' };
  }

  /**
   * Formata datas ISO ("YYYY-MM-DD" ou "YYYY-MM-DDTHH:mm:ss...") para dd/mm/aaaa
   * sem risco de deslocamento de fuso horário.
   */
  static formatDatePtBr(dateStr?: string | null, fallback = '—'): string {
    const raw = String(dateStr || '').trim();
    if (!raw) return fallback;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) return raw;
    const isoPart = raw.split('T')[0].split(' ')[0];
    const parts = isoPart.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
    }
    return raw;
  }

  /**
   * Resolve de forma pura a chave visual do candidato (E | T | O_PJ | O_CLT) para filtros e badges,
   * mantendo retrocompatibilidade com snapshots congelados anteriores.
   */
  static resolveCandidateVisualCamada(
    c: Pick<BprCandidateResult, 'camada' | 'camadaLabel' | 'camadaVisualKey' | 'linkType' | 'corporateName'>
  ): BprCamadaVisual {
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
    if (isPjContractProfile({ linkType: c.linkType, corporate_name: c.corporateName } as Employee)) {
      return 'O_PJ';
    }
    return 'O_CLT';
  }

  static readonly CAMADA_VISUAL_ORDER: Record<BprCamadaVisual, number> = {
    E: 0,
    T: 1,
    O_PJ: 2,
    O_CLT: 3,
  };

  /**
   * Ordenação canônica por Camada: Estratégico (E) -> Tático (T) -> Operacional - PJ -> Operacional - CLT,
   * com desempate alfabético por Razão Social / Nome.
   */
  static compareCandidatesByVisualCamada(
    a: Pick<BprCandidateResult, 'camada' | 'camadaLabel' | 'camadaVisualKey' | 'linkType' | 'corporateName' | 'name'>,
    b: Pick<BprCandidateResult, 'camada' | 'camadaLabel' | 'camadaVisualKey' | 'linkType' | 'corporateName' | 'name'>
  ): number {
    const orderDiff =
      this.CAMADA_VISUAL_ORDER[this.resolveCandidateVisualCamada(a)] -
      this.CAMADA_VISUAL_ORDER[this.resolveCandidateVisualCamada(b)];
    if (orderDiff !== 0) return orderDiff;
    const nameA = (a.corporateName || a.name || '').trim();
    const nameB = (b.corporateName || b.name || '').trim();
    return nameA.localeCompare(nameB, 'pt-BR', { sensitivity: 'base' });
  }

  /**
   * Calcula a média de atingimento de metas e o fator de elegibilidade do ciclo
   * 100% -> 1.0 (100% do bônus)
   * 90% a 99.99% -> 0.75 (75% do bônus)
   * < 90% -> 0.0 (0% do bônus / inelegível)
   */
  static calculateCyclePerformance(
    monthlyScores: Record<string, Record<string, number>> | undefined,
    cycle: BprCycle,
    year: number
  ): {
    averageScore: number;
    performanceFactor: number;
    factorLabel: string;
    hasRecordedScores: boolean;
  } {
    if (!monthlyScores || !monthlyScores[String(year)]) {
      return {
        averageScore: 100,
        performanceFactor: 1.0,
        factorLabel: '100% do Bônus (Padrão)',
        hasRecordedScores: false
      };
    }

    const yearScores = monthlyScores[String(year)];
    let months: string[] = [];

    if (cycle === 'ciclo_1') {
      // Ciclo 1 (C1 - 1º Semestre): Janeiro a Junho (01 a 06)
      months = ['01', '02', '03', '04', '05', '06'];
    } else if (cycle === 'ciclo_2') {
      // Ciclo 2 (C2 - 2º Semestre): Julho a Dezembro (07 a 12)
      months = ['07', '08', '09', '10', '11', '12'];
    } else {
      // Custom: todos os 12 meses
      months = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
    }

    // Para cada mês do ciclo, considera a nota gravada ou 100% como base padrão
    let hasAnyRecorded = false;
    const scores = months.map(m => {
      if (yearScores[m] !== undefined && yearScores[m] !== null && !isNaN(Number(yearScores[m]))) {
        hasAnyRecorded = true;
        return Number(yearScores[m]);
      }
      return 100;
    });

    if (!hasAnyRecorded) {
      return {
        averageScore: 100,
        performanceFactor: 1.0,
        factorLabel: '100% do Bônus (Padrão)',
        hasRecordedScores: false
      };
    }

    const sum = scores.reduce((acc, v) => acc + v, 0);
    const avg = sum / scores.length;

    let factor = 1.0;
    let label = '100% do Bônus';

    if (avg >= 100) {
      factor = 1.0;
      label = '100% do Bônus (Meta 100%)';
    } else if (avg >= 90) {
      factor = 0.75;
      label = '75% do Bônus (Meta 90% a 99%)';
    } else {
      factor = 0.0;
      label = '0% (Meta < 90% não atingida)';
    }

    return {
      averageScore: Math.round(avg * 10) / 10,
      performanceFactor: factor,
      factorLabel: label,
      hasRecordedScores: true
    };
  }

  /**
   * Parser tolerante de datas para apuração BPR (ISO YYYY-MM-DD, timestamp ISO completo ou DD/MM/YYYY).
   */
  static parseBprDate(raw?: string | null, endOfDay = false): Date | null {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;

    const timeSuffix = endOfDay ? 'T23:59:59' : 'T00:00:00';
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
    if (isoMatch) {
      const d = new Date(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}${timeSuffix}`);
      return Number.isNaN(d.getTime()) ? null : d;
    }

    const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(trimmed);
    if (brMatch) {
      const d = new Date(`${brMatch[3]}-${brMatch[2]}-${brMatch[1]}${timeSuffix}`);
      return Number.isNaN(d.getTime()) ? null : d;
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  /**
   * Motor de Cálculo e Apuração Determinística do BPR
   */
  static calculateBpr(
    employees: Employee[],
    monthlyCosts: MonthlyCost[] = [],
    config: BprRuleConfig
  ): BprCalculationSummary {
    const cycleStart = new Date(`${config.periodStartDate}T00:00:00`);
    const cycleEnd = new Date(`${config.periodEndDate}T23:59:59`);
    const paymentDate = new Date(`${config.paymentDate}T23:59:59`);

    // Obter lista de competências do ciclo para checagem de glosas (ex: 2025-01 até 2025-06 ou 2025-07 até 2025-12)
    const cycleMonths: string[] = [];
    const curMonth = new Date(cycleStart);
    while (curMonth <= cycleEnd) {
      const comp = `${curMonth.getFullYear()}-${String(curMonth.getMonth() + 1).padStart(2, '0')}`;
      if (!cycleMonths.includes(comp)) {
        cycleMonths.push(comp);
      }
      curMonth.setDate(1);
      curMonth.setMonth(curMonth.getMonth() + 1);
    }

    // Mapa de glosas e custos históricos por colaborador nas competências do ciclo (O(M))
    const cycleMonthsSet = new Set(cycleMonths);
    const glosaByEmployeeId = new Map<string, { hasGlosa: boolean; details: string[] }>();
    const periodCostsByEmployeeId = new Map<string, MonthlyCost[]>();
    monthlyCosts.forEach(mc => {
      if (!mc.employee_id) return;
      const comp = (mc.competencia || '').slice(0, 7);
      if (cycleMonthsSet.has(comp)) {
        const list = periodCostsByEmployeeId.get(mc.employee_id);
        if (list) {
          list.push(mc);
        } else {
          periodCostsByEmployeeId.set(mc.employee_id, [mc]);
        }

        const mcLegacy = mc as MonthlyCostWithLegacyGlosa;
        const glosaVal = Number(mc.valor_glosa_base || 0) +
          Number(mc.valor_glosa_bonus || 0) +
          Number(mcLegacy.glosa || mcLegacy.desconto_glosa || 0);
        if (glosaVal > 0) {
          const prev = glosaByEmployeeId.get(mc.employee_id) || { hasGlosa: false, details: [] };
          prev.hasGlosa = true;
          prev.details.push(`Glosa de R$ ${glosaVal.toFixed(2)} em ${comp}`);
          glosaByEmployeeId.set(mc.employee_id, prev);
        }
      }
    });

    const candidates: BprCandidateResult[] = [];
    const glosadosCandidates: BprCandidateResult[] = [];
    const inativosCandidates: BprCandidateResult[] = [];
    const manuallyExcludedSet = new Set(config.manuallyExcludedEmployeeIds || []);

    employees.forEach(emp => {
      // 0. Bloqueio estrito de registros de configuração global do sistema
      const nameUpper = (emp.name || '').toUpperCase();
      const corpUpper = (emp.corporate_name || '').toUpperCase();
      if (!emp.name || nameUpper.includes('SYSTEM_GLOBAL') || corpUpper.includes('SYSTEM_GLOBAL') || emp.id === '__SYSTEM_GLOBAL_CONFIG__') {
        return;
      }

      // 1. Filtros de Escopo (Empresa e Vínculo)
      if (config.companiesFilter.length > 0) {
        const normFilter = config.companiesFilter.map(c => normalizeCompanyName(c));
        if (!normFilter.includes(normalizeCompanyName(emp.company))) {
          return;
        }
      }

      const empCompat = emp as EmployeeWithBprCompat;
      const rawLink = String(emp.linkType || empCompat.employment_type || '').trim();
      const rawLinkUpper = rawLink.toUpperCase();
      const isEstagio = rawLink.toLowerCase().includes('estag') ||
        rawLink.toLowerCase().includes('estág') ||
        (emp.job_role || '').toLowerCase().includes('estag') ||
        (emp.job_role || '').toLowerCase().includes('estág') ||
        (empCompat.employment_type || '').toLowerCase().includes('estag') ||
        (empCompat.employment_type || '').toLowerCase().includes('estág');
      const isPj = !isEstagio && isPjContractProfile(emp);
      const isClt = !isPj && !isEstagio;
      const normalizedLinkType = isEstagio ? 'Estagiário' : (rawLink || (isPj ? 'PJ' : 'CLT'));

      if (config.linkTypesFilter.length > 0) {
        const filterUpper = config.linkTypesFilter.map(f => String(f || '').trim().toUpperCase());
        const matchesLink =
          filterUpper.includes(rawLinkUpper) ||
          filterUpper.includes(normalizedLinkType.toUpperCase()) ||
          ((filterUpper.includes('ESTAGIÁRIO') || filterUpper.includes('ESTAGIARIO')) && isEstagio) ||
          (filterUpper.includes('CLT') && (isClt || isEstagio)) ||
          (filterUpper.includes('PJ') && isPj) ||
          (filterUpper.includes('TERCEIRIZADO') && Boolean(emp.is_outsourced));
        if (!matchesLink) return;
      }

      // 2. Análise de Datas Real (NÃO usar contract_expiry_date como data de rescisão)
      const statusNorm = String(emp.status || 'Ativo')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      const startDateStr = emp.start_date;
      const startDate = this.parseBprDate(startDateStr, false);

      // Data real de desligamento (ignora status_end_date se colaborador estiver em férias)
      const realResignationDateStr = emp.resignation_date || (statusNorm === 'ferias' ? undefined : empCompat.status_end_date);
      const realResignationDate = this.parseBprDate(realResignationDateStr, true);

      // Admissão antes ou no início do ciclo
      const admittedBeforeOrAtCycleStart = startDate ? startDate <= cycleStart : true;

      // Ativo durante todo o período eletivo (não demitido antes do fim do ciclo)
      const activeThroughoutCycle = realResignationDate ? realResignationDate >= cycleEnd : true;

      // Ativo na data de pagamento (inclusive)
      const isStatusActive = statusNorm === '' || statusNorm === 'ativo' || statusNorm === 'ferias';
      const activeAtPaymentDate = realResignationDate
        ? realResignationDate >= paymentDate
        : isStatusActive;

      // Inativo na data de pagamento
      const isInactiveAtPaymentDate = !activeAtPaymentDate;

      // REGRA ESTREITA E INVIOLÁVEL: Colaborador inativo entre o 1º dia após o ciclo e a data de pagamento
      // (deve comprovar ter trabalhado todo o ciclo e ter data real de rescisão estritamente entre cycleEnd e paymentDate)
      const isInactiveBetweenCycleAndPayment = Boolean(
        admittedBeforeOrAtCycleStart &&
        realResignationDate &&
        realResignationDate > cycleEnd &&
        realResignationDate <= paymentDate
      );

      // Glosa no período eletivo (considera estritamente os meses pertencentes ao ciclo apurado)
      const glosaInfo = glosaByEmployeeId.get(emp.id) || { hasGlosa: false, details: [] };
      const hasGlosaInPeriod = glosaInfo.hasGlosa;
      const glosaDetails = glosaInfo.details.length > 0 ? glosaInfo.details.join(', ') : undefined;

      // 3. Avaliação de Metas e Desempenho Mensal
      const rawScores = emp.bpr_monthly_scores || empCompat.metadata?.bpr_monthly_scores;
      const cyclePerf = this.calculateCyclePerformance(rawScores, config.cycle, config.year);

      // 4. Avaliação de Elegibilidade Padrão & Exceções
      const ineligibilityReasons: string[] = [];
      let isEligible = true;
      let isExceptionApplied = false;

      if (!admittedBeforeOrAtCycleStart) {
        isEligible = false;
        ineligibilityReasons.push(`Admissão em ${this.formatDatePtBr(startDateStr)} posterior ao início do ciclo (${this.formatDatePtBr(config.periodStartDate)})`);
      }

      if (!activeThroughoutCycle) {
        isEligible = false;
        ineligibilityReasons.push(`Desligamento em ${this.formatDatePtBr(realResignationDateStr)} antes do término do período eletivo (${this.formatDatePtBr(config.periodEndDate)})`);
      }

      // Tratamento de Inativos na data de pagamento
      if (isInactiveAtPaymentDate) {
        if (isInactiveBetweenCycleAndPayment && config.allowInativos && config.selectedInativosExceptions.includes(emp.id)) {
          isExceptionApplied = true;
        } else {
          isEligible = false;
          ineligibilityReasons.push(`Inativo na data de pagamento (${this.formatDatePtBr(config.paymentDate)})`);
        }
      }

      // Tratamento de Glosados
      if (hasGlosaInPeriod) {
        const isException = config.allowGlosados && config.selectedGlosadosExceptions.includes(emp.id);
        if (isException) {
          isExceptionApplied = true;
        } else {
          isEligible = false;
          ineligibilityReasons.push(`Glosa registrada no período eletivo (${glosaDetails || 'Desconto'})`);
        }
      }

      // Meta Mensal < 90% (Inelegível por desempenho)
      if (cyclePerf.performanceFactor === 0 && cyclePerf.hasRecordedScores) {
        isEligible = false;
        ineligibilityReasons.push(`Média de metas do ciclo (${cyclePerf.averageScore}%) abaixo de 90%`);
      }

      // Exclusão Manual pelo Gestor
      const isManuallyExcluded = manuallyExcludedSet.has(emp.id);
      if (isManuallyExcluded) {
        isEligible = false;
        isExceptionApplied = false;
        ineligibilityReasons.push('Excluído manualmente do rateio');
      }

      const { camada, label: camadaLabel, visualKey: camadaVisualKey } = this.getEmployeeCamada(emp);

      // Histórico financeiro recebido no período de apuração do BPR (Custo Histórico People)
      const empPeriodCosts = periodCostsByEmployeeId.get(emp.id) || [];
      const linkUpper = normalizedLinkType.toUpperCase();
      const monthTotals = new Map<string, number>();
      empPeriodCosts.forEach(mc => {
        const comp = (mc.competencia || '').slice(0, 7);
        const mcVinculoUpper = String(mc.vinculo_tipo || '').toUpperCase();
        const isCLTBranch = mcVinculoUpper
          ? (mcVinculoUpper === 'CLT' || mcVinculoUpper.includes('ESTAG') || mcVinculoUpper.includes('ESTÁG'))
          : (isEstagio || linkUpper.includes('CLT'));
        const fin = calculateRowFinancials(mc, isCLTBranch);
        const realVal = Number(fin.realTotal || 0);
        if (realVal > 0) {
          monthTotals.set(comp, Number(((monthTotals.get(comp) || 0) + realVal).toFixed(2)));
        }
      });
      const periodMonthsCount = monthTotals.size;
      const periodReceivedTotal = Number(
        Array.from(monthTotals.values()).reduce((acc, v) => acc + v, 0).toFixed(2)
      );
      const periodReceivedAverage = periodMonthsCount > 0
        ? Number((periodReceivedTotal / periodMonthsCount).toFixed(2))
        : 0;

      const candidateResult: BprCandidateResult = {
        employeeId: emp.id,
        name: emp.name,
        corporateName: isPj ? (cleanContractorCorporateName(emp.corporate_name) || undefined) : undefined,
        responsibleName: isPj ? emp.responsible_name : undefined,
        company: emp.company || 'MarBR',
        department: emp.department || 'Geral',
        jobRole: emp.job_role || (isEstagio ? 'Estagiário' : 'Colaborador'),
        linkType: normalizedLinkType,
        isOutsourced: Boolean(emp.is_outsourced),
        camada,
        camadaLabel,
        camadaVisualKey,
        nivel: emp.nivel_enquadramento || emp.nivel,
        grau: emp.grau,
        status: emp.status || 'Ativo',
        startDate: startDateStr,
        resignationDate: realResignationDateStr,
        realResignationDate: realResignationDateStr,
        photoUrl: emp.photo_url || emp.avatar || empCompat.avatar_url,
        monthlyAverageScore: cyclePerf.hasRecordedScores ? cyclePerf.averageScore : undefined,
        performanceFactor: cyclePerf.performanceFactor,
        performanceFactorLabel: cyclePerf.factorLabel,
        admittedBeforeOrAtCycleStart,
        activeThroughoutCycle,
        activeAtPaymentDate,
        hasGlosaInPeriod,
        glosaDetails,
        isInactiveAtPaymentDate,
        isManuallyExcluded,
        isEligible,
        isExceptionApplied,
        ineligibilityReasons,
        baseAmount: 0,
        allocatedAmount: 0, // Será calculado após a contagem de elegíveis
        periodReceivedTotal,
        periodReceivedAverage,
        periodMonthsCount,
        bprVsAveragePct: 0,
        bprVsTotalPct: 0
      };

      candidates.push(candidateResult);

      if (hasGlosaInPeriod) {
        glosadosCandidates.push(candidateResult);
      }
      // Apenas inativos que cumpriram o ciclo e saíram comprovadamente no intervalo pós-ciclo até pagamento
      if (isInactiveBetweenCycleAndPayment) {
        inativosCandidates.push(candidateResult);
      }
    });

    return this.computeLayersAndAdditionalDistribution(candidates, config, glosadosCandidates, inativosCandidates);
  }

  /**
   * Motor puro de cálculo de rateio por camada, grupos dedicados exclusivos, valores adicionais individuais e regra de abatimento
   */
  static computeLayersAndAdditionalDistribution(
    candidates: BprCandidateResult[],
    config: BprRuleConfig,
    glosadosCandidatesArg?: BprCandidateResult[],
    inativosCandidatesArg?: BprCandidateResult[]
  ): BprCalculationSummary {
    const round2 = (v: number) => Number(v.toFixed(2));
    const round1 = (v: number) => Number((Number(v) || 0).toFixed(1));
    // Normaliza eventuais snapshots salvos com camada 'OCLT' de volta para o pool único 'O', preservando distinção visual
    const normalizedCandidates: BprCandidateResult[] = (candidates || []).map(c => {
      const visualKey = this.resolveCandidateVisualCamada(c);
      if ((c.camada as string) === 'OCLT') {
        return {
          ...c,
          camada: 'O',
          camadaLabel: c.camadaLabel || 'Operacional - CLT',
          camadaVisualKey: visualKey,
        };
      }
      return c.camadaVisualKey ? c : { ...c, camadaVisualKey: visualKey };
    });

    const candidateById = new Map<string, BprCandidateResult>();
    normalizedCandidates.forEach(c => candidateById.set(c.employeeId, c));
    const manuallyExcludedSet = new Set(config.manuallyExcludedEmployeeIds || []);

    // 1. Resolução dos Grupos Dedicados de Montante Específico (Exclusivos — fora do rateio E/T/O)
    const claimedMemberIds = new Set<string>();
    const memberAssignment = new Map<
      string,
      {
        groupId: string;
        groupName: string;
        isEligibleInGroup: boolean;
        baseShare: number;
        shareAmount: number;
        sharePct: number;
        scorePct: number;
        effectiveFactorPct: number;
        redistributedBonus: number;
      }
    >();
    const dedicatedGroupSummaries: BprDedicatedGroupSummary[] = [];
    let dedicatedGroupsTotalPool = 0;
    let dedicatedGroupsAllocatedTotal = 0;
    let dedicatedGroupsExtraBonusTotal = 0;
    let dedicatedMembersCount = 0;

    if (config.allowDedicatedGroups && Array.isArray(config.dedicatedGroups) && config.dedicatedGroups.length > 0) {
      config.dedicatedGroups.forEach(group => {
        if (!group || !group.enabled || !Array.isArray(group.members) || group.members.length === 0) return;

        const validMembers = group.members.filter(m => {
          if (!m || !m.employeeId) return false;
          const cand = candidateById.get(m.employeeId);
          if (!cand) return false;
          if (cand.isManuallyExcluded || manuallyExcludedSet.has(m.employeeId)) return false;
          if (claimedMemberIds.has(m.employeeId)) return false;
          return true;
        });

        if (validMembers.length === 0) return;
        validMembers.forEach(m => claimedMemberIds.add(m.employeeId));

        // Retrocompatibilidade: grupos legados (sem os novos campos) preservam inclusão como exceção sem corte de 75%
        const eligibilityPolicy: BprDedicatedGroupEligibilityPolicy =
          group.eligibilityPolicy ?? 'include_all_as_exception';
        const applyPerf = group.applyPerformanceFactor ?? false;
        const reducedFactorPct = Math.min(100, Math.max(0, Number(group.reducedFactorPct ?? 75)));
        const shouldRedistribute = group.redistributePerformanceResidual ?? true;

        const eligibleMembers = eligibilityPolicy === 'follow_bpr_rules'
          ? validMembers.filter(m => candidateById.get(m.employeeId)?.isEligible === true)
          : validMembers;
        const ineligibleMembers = validMembers.filter(
          m => !eligibleMembers.some(em => em.employeeId === m.employeeId)
        );

        const groupNameTrimmed = (group.name || 'Grupo Específico').trim();
        const mode = group.distributionMode || 'equal';
        let effectiveGroupPool = Math.max(0, round2(Number(group.poolAmount || 0)));

        // Calcular cota base bruta por membro elegível do grupo e resolver faixa oficial de fator
        const prepared = eligibleMembers.map(m => {
          const cand = candidateById.get(m.employeeId)!;
          let rawBase = 0;
          if (mode === 'equal') {
            rawBase = eligibleMembers.length > 0 ? round2(effectiveGroupPool / eligibleMembers.length) : 0;
          } else if (mode === 'percentage') {
            const pct = Math.max(0, Number(m.percentage || 0));
            rawBase = round2((effectiveGroupPool * pct) / 100);
          } else {
            rawBase = Math.max(0, round2(Number(m.amount || 0)));
          }

          // Fator/Meta (%) base: customFactorPct tem prioridade; senão usa média/fator do ciclo se habilitado
          const hasCustomFactor =
            m.customFactorPct !== undefined &&
            m.customFactorPct !== null &&
            String(m.customFactorPct).trim() !== '' &&
            !Number.isNaN(Number(m.customFactorPct));
          let scorePct = 100;
          if (hasCustomFactor) {
            scorePct = Math.min(100, Math.max(0, Number(m.customFactorPct)));
          } else if (applyPerf) {
            if (
              cand.monthlyAverageScore !== undefined &&
              cand.monthlyAverageScore !== null &&
              !Number.isNaN(Number(cand.monthlyAverageScore))
            ) {
              scorePct = Math.min(100, Math.max(0, Number(cand.monthlyAverageScore)));
            } else {
              const perf = cand.performanceFactor ?? 1.0;
              if (perf >= 1.0) scorePct = 100;
              else if (perf > 0) scorePct = 95;
              else scorePct = 0;
            }
          }

          scorePct = round2(scorePct);
          const { tier, rightPct } = BprService.resolveDedicatedFactorRightPct(scorePct, reducedFactorPct);

          return { member: m, rawBase, scorePct, tier, factorPct: rightPct };
        });

        if (mode === 'amount') {
          const sumRawAmounts = round2(prepared.reduce((acc, item) => acc + item.rawBase, 0));
          effectiveGroupPool = Math.max(effectiveGroupPool, sumRawAmounts);
        }

        // Etapa 1: membros < 90% ('zero') perdem direito; saldo é redistribuído entre elegíveis >= 90% ('partial' e 'full')
        const ge90Items = prepared.filter(it => it.tier !== 'zero' && it.rawBase > 0);
        const zeroItems = prepared.filter(it => it.tier === 'zero');
        const retainedStep1 = round2(zeroItems.reduce((acc, it) => acc + it.rawBase, 0));
        const sumGe90Base = round2(ge90Items.reduce((acc, it) => acc + it.rawBase, 0));

        const step1Items = prepared.map(item => {
          let baseAfterStep1 = item.rawBase;
          let redistStep1 = 0;

          if (shouldRedistribute) {
            if (item.tier === 'zero') {
              baseAfterStep1 = 0;
            } else if (zeroItems.length > 0 && item.rawBase > 0) {
              if (mode === 'equal' && ge90Items.length > 0) {
                baseAfterStep1 = round2(effectiveGroupPool / ge90Items.length);
                redistStep1 = Math.max(0, round2(baseAfterStep1 - item.rawBase));
              } else if (retainedStep1 > 0.005 && sumGe90Base > 0) {
                redistStep1 = round2(retainedStep1 * (item.rawBase / sumGe90Base));
                baseAfterStep1 = round2(item.rawBase + redistStep1);
              }
            }
          } else if (item.tier === 'zero') {
            baseAfterStep1 = item.rawBase;
          }

          return { ...item, baseAfterStep1, redistStep1 };
        });

        // Etapa 2: membros 90%-99% ('partial') recebem rightPct% (ex.: 75%) da cota pós-Etapa 1;
        // a diferença retida (ex.: 25%) é redistribuída EXCLUSIVAMENTE entre os membros com 100% ('full').
        let retainedStep2 = 0;
        const afterFactorItems = step1Items.map(item => {
          const afterFactor = round2(item.baseAfterStep1 * (item.factorPct / 100));
          if (item.tier === 'partial') {
            const ret = Math.max(0, round2(item.baseAfterStep1 - afterFactor));
            retainedStep2 = round2(retainedStep2 + ret);
          }
          return { ...item, afterFactor, redistStep2: 0 };
        });

        if (shouldRedistribute && retainedStep2 > 0.005) {
          const fullItems = afterFactorItems.filter(it => it.tier === 'full' && it.baseAfterStep1 > 0);
          const sumFullBase = round2(fullItems.reduce((acc, it) => acc + it.baseAfterStep1, 0));
          if (sumFullBase > 0) {
            fullItems.forEach(it => {
              it.redistStep2 = round2(retainedStep2 * (it.baseAfterStep1 / sumFullBase));
            });
          }
        }

        const tierFullCount = prepared.filter(it => it.tier === 'full').length;
        const tierPartialCount = prepared.filter(it => it.tier === 'partial').length;
        const tierZeroCount = prepared.filter(it => it.tier === 'zero').length;
        const redistributedStep1Amount = round2(step1Items.reduce((acc, it) => acc + it.redistStep1, 0));
        const redistributedStep2Amount = round2(afterFactorItems.reduce((acc, it) => acc + it.redistStep2, 0));

        let redistributedAmount = 0;
        let groupAllocated = 0;
        afterFactorItems.forEach(item => {
          const finalShare = round2(item.afterFactor + item.redistStep2);
          groupAllocated = round2(groupAllocated + finalShare);

          let redistBonus = 0;
          if (shouldRedistribute) {
            if (item.tier === 'full') {
              redistBonus = round2(item.redistStep1 + item.redistStep2);
            } else if (item.tier === 'partial') {
              const directRight = round2(item.rawBase * (item.factorPct / 100));
              redistBonus = Math.max(0, round2(finalShare - directRight));
            }
          }
          redistributedAmount = round2(redistributedAmount + redistBonus);

          const nominalPct =
            mode === 'equal'
              ? (eligibleMembers.length > 0 ? round2(100 / eligibleMembers.length) : 0)
              : mode === 'percentage'
                ? round2(Math.max(0, Number(item.member.percentage || 0)))
                : (effectiveGroupPool > 0 ? round2((item.rawBase / effectiveGroupPool) * 100) : 0);

          const sharePct =
            (redistBonus > 0 || item.factorPct < 100) && effectiveGroupPool > 0
              ? round2((finalShare / effectiveGroupPool) * 100)
              : nominalPct;

          memberAssignment.set(item.member.employeeId, {
            groupId: group.id,
            groupName: groupNameTrimmed,
            isEligibleInGroup: true,
            baseShare: item.rawBase,
            shareAmount: finalShare,
            sharePct,
            scorePct: item.scorePct,
            effectiveFactorPct: item.factorPct,
            redistributedBonus: redistBonus,
          });
        });

        ineligibleMembers.forEach(m => {
          memberAssignment.set(m.employeeId, {
            groupId: group.id,
            groupName: groupNameTrimmed,
            isEligibleInGroup: false,
            baseShare: 0,
            shareAmount: 0,
            sharePct: 0,
            scorePct: 0,
            effectiveFactorPct: 0,
            redistributedBonus: 0,
          });
        });

        const groupResidual = Math.max(0, round2(effectiveGroupPool - groupAllocated));
        dedicatedGroupsTotalPool = round2(dedicatedGroupsTotalPool + effectiveGroupPool);
        dedicatedGroupsAllocatedTotal = round2(dedicatedGroupsAllocatedTotal + groupAllocated);
        dedicatedMembersCount += eligibleMembers.length;
        if (group.fundingSource === 'extra_bonus') {
          dedicatedGroupsExtraBonusTotal = round2(dedicatedGroupsExtraBonusTotal + effectiveGroupPool);
        }

        dedicatedGroupSummaries.push({
          groupId: group.id,
          name: groupNameTrimmed,
          criteriaDescription: (group.criteriaDescription || '').trim() || undefined,
          fundingSource: group.fundingSource || 'total_pool',
          ...(Array.isArray(group.fundingSourceLayers) && group.fundingSourceLayers.length > 0
            ? { fundingSourceLayers: ALL_CAMADAS.filter(k => group.fundingSourceLayers!.includes(k)) }
            : {}),
          distributionMode: mode,
          poolAmount: effectiveGroupPool,
          allocatedTotal: groupAllocated,
          memberCount: eligibleMembers.length,
          eligibleMemberCount: eligibleMembers.length,
          ineligibleMemberCount: ineligibleMembers.length,
          amountPerEligible: eligibleMembers.length > 0 ? round2(groupAllocated / eligibleMembers.length) : 0,
          eligibilityPolicy,
          applyPerformanceFactor: applyPerf,
          reducedFactorPct,
          redistributePerformanceResidual: shouldRedistribute,
          redistributedAmount,
          tierFullCount,
          tierPartialCount,
          tierZeroCount,
          redistributedStep1Amount,
          redistributedStep2Amount,
          residualAmount: groupResidual,
        });
      });
    }

    // 2. Contagem de Elegíveis das Camadas Padrão (excluindo membros de Grupos Dedicados — Regra Exclusiva)
    const layerEligibleCounts: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    const layerIneligibleCounts: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    const additionalByOwnLayer: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    const additionalMap = config.additionalAmounts || {};
    const lockedValuesMap = config.lockedValues || {};
    const isLockedId = (empId: string): boolean => {
      const spec = lockedValuesMap[empId];
      return Boolean(spec && Number.isFinite(Number(spec.amount)) && Number(spec.amount) >= 0);
    };
    let totalAdditionalAmount = 0;

    normalizedCandidates.forEach(c => {
      const dedicated = memberAssignment.get(c.employeeId);
      const locked = isLockedId(c.employeeId);
      if (dedicated) {
        if (dedicated.isEligibleInGroup) {
          // Membro elegível em grupo dedicado recebe exclusivamente pelo grupo (não entra no divisor E/T/O)
          const addVal = locked ? 0 : Math.max(0, round2(Number(additionalMap[c.employeeId] || 0)));
          additionalByOwnLayer[c.camada] = round2(additionalByOwnLayer[c.camada] + addVal);
          totalAdditionalAmount = round2(totalAdditionalAmount + addVal);
        } else {
          // Membro inelegível pela regra do BPR dentro do grupo: não entra no divisor nem recebe adicionais
          layerIneligibleCounts[c.camada] = (layerIneligibleCounts[c.camada] || 0) + 1;
        }
      } else if (c.isEligible) {
        layerEligibleCounts[c.camada] = (layerEligibleCounts[c.camada] || 0) + 1;
        const addVal = locked ? 0 : Math.max(0, round2(Number(additionalMap[c.employeeId] || 0)));
        additionalByOwnLayer[c.camada] = round2(additionalByOwnLayer[c.camada] + addVal);
        totalAdditionalAmount = round2(totalAdditionalAmount + addVal);
      } else {
        layerIneligibleCounts[c.camada] = (layerIneligibleCounts[c.camada] || 0) + 1;
      }
    });

    // 3. Rateio Bruto por Camada (Porcentagem com até 1 casa decimal ou Valor Fixo R$)
    const isAmountMode = config.splitMode === 'amount' && !!config.tierAmounts;
    const rawTierAmounts = (config.tierAmounts || {}) as BprTierAmounts & { OCLT?: number };
    const rawTierSplits = (config.tierSplits || { E: 0, T: 0, O: 0 }) as BprTierSplit & { OCLT?: number };
    const splitE = Math.max(0, round1(rawTierSplits.E || 0));
    const splitT = Math.max(0, round1(rawTierSplits.T || 0));
    const splitO = Math.max(0, round1((rawTierSplits.O || 0) + (rawTierSplits.OCLT || 0)));

    const gross: Record<BprCamada, number> = isAmountMode
      ? {
        E: Math.max(0, Number(rawTierAmounts.E || 0)),
        T: Math.max(0, Number(rawTierAmounts.T || 0)),
        O: Math.max(0, Number((rawTierAmounts.O || 0) + (rawTierAmounts.OCLT || 0))),
      }
      : {
        E: Math.max(0, round2((Math.max(0, Number(config.totalPoolAmount || 0)) * splitE) / 100)),
        T: Math.max(0, round2((Math.max(0, Number(config.totalPoolAmount || 0)) * splitT) / 100)),
        O: Math.max(0, round2((Math.max(0, Number(config.totalPoolAmount || 0)) * splitO) / 100)),
      };

    const grossLayersSum = round2(gross.E + gross.T + gross.O);
    const basePoolAmount = isAmountMode
      ? Math.max(grossLayersSum, round2(config.totalPoolAmount || 0))
      : Math.max(0, round2(config.totalPoolAmount || 0));

    // 4. Abatimento de Grupos Dedicados e Valores Adicionais sobre as Camadas (E, T, O)
    const source = config.additionalDeductionSource || 'total_pool';
    const isExtraBonusMode = source === 'extra_bonus';
    const extraBonusAmount = isExtraBonusMode ? totalAdditionalAmount : 0;
    const effectiveTotalPool = round2(basePoolAmount + extraBonusAmount + dedicatedGroupsExtraBonusTotal);

    // Quanto o usuário já reduziu manualmente nos níveis abaixo do montante base
    let remainingManualReduction = Math.max(0, round2(basePoolAmount - grossLayersSum));
    const cap: Record<BprCamada, number> = { E: gross.E, T: gross.T, O: gross.O };
    const deductDedicated: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    const deductAdditional: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };

    const deductFromTargetLayersWithOverflow = (
      targets: BprCamada[],
      amount: number,
      ledger: Record<BprCamada, number>
    ) => {
      const uniqueTargets = ALL_CAMADAS.filter(k => targets.includes(k));
      if (uniqueTargets.length === 0 || amount <= 0) return;

      let actuallyDeducted = 0;
      const capBefore: Record<BprCamada, number> = { ...cap };
      const targetSum = uniqueTargets.reduce((acc, k) => acc + capBefore[k], 0);
      if (targetSum > 0) {
        const directTotal = Math.min(targetSum, amount);
        uniqueTargets.forEach(k => {
          const share = Math.min(capBefore[k], directTotal * (capBefore[k] / targetSum));
          cap[k] = Math.max(0, cap[k] - share);
          ledger[k] += share;
          actuallyDeducted += share;
        });
      }

      const overflow = amount - actuallyDeducted;
      if (overflow > 0.005) {
        const otherKeys: BprCamada[] = ALL_CAMADAS.filter(k => !uniqueTargets.includes(k));
        const otherCapBefore: Record<BprCamada, number> = { ...cap };
        const otherSum = otherKeys.reduce((acc, k) => acc + otherCapBefore[k], 0);
        if (otherSum > 0) {
          otherKeys.forEach(k => {
            const share = Math.min(otherCapBefore[k], overflow * (otherCapBefore[k] / otherSum));
            cap[k] = Math.max(0, cap[k] - share);
            ledger[k] += share;
          });
        }
      }
    };

    const deductProportionallyFromCaps = (
      amount: number,
      ledger: Record<BprCamada, number>,
      useManualReductionHeadroom: boolean
    ) => {
      if (amount <= 0) return;
      let rem = amount;
      if (useManualReductionHeadroom && remainingManualReduction > 0) {
        const consumed = Math.min(remainingManualReduction, rem);
        remainingManualReduction = Math.max(0, round2(remainingManualReduction - consumed));
        rem = Math.max(0, rem - consumed);
      }
      if (rem <= 0.005) return;
      const totalCap = cap.E + cap.T + cap.O;
      if (totalCap > 0) {
        ALL_CAMADAS.forEach(k => {
          const share = Math.min(cap[k], rem * (cap[k] / totalCap));
          cap[k] = Math.max(0, cap[k] - share);
          ledger[k] += share;
        });
      }
    };

    // 4a. Abatimento dos Grupos Dedicados (camada única, múltiplas camadas selecionadas ou total_pool)
    dedicatedGroupSummaries.forEach(gs => {
      const gsSource = (gs.fundingSource as string) === 'OCLT' ? 'O' : gs.fundingSource;
      if (gsSource === 'E' || gsSource === 'T' || gsSource === 'O') {
        deductFromTargetLayersWithOverflow([gsSource], gs.poolAmount, deductDedicated);
      } else if (gsSource === 'selected_layers') {
        const rawLayers = Array.isArray(gs.fundingSourceLayers) ? gs.fundingSourceLayers : [];
        const mappedLayers = ALL_CAMADAS.filter(k =>
          rawLayers.some(t => ((t as string) === 'OCLT' ? 'O' : t) === k)
        );
        if (mappedLayers.length > 0) {
          deductFromTargetLayersWithOverflow(mappedLayers, gs.poolAmount, deductDedicated);
        } else {
          deductProportionallyFromCaps(gs.poolAmount, deductDedicated, true);
        }
      }
    });
    dedicatedGroupSummaries.forEach(gs => {
      if (gs.fundingSource === 'total_pool') {
        deductProportionallyFromCaps(gs.poolAmount, deductDedicated, true);
      }
    });

    // 4b. Abatimento dos Valores Adicionais Individuais (total_pool | own_layer | selected_layers | E | T | O | extra_bonus)
    if (!isExtraBonusMode && totalAdditionalAmount > 0 && (cap.E + cap.T + cap.O) > 0) {
      const consumedManual = Math.min(remainingManualReduction, totalAdditionalAmount);
      remainingManualReduction = Math.max(0, round2(remainingManualReduction - consumedManual));
      const remainingToDeduct = Math.max(0, round2(totalAdditionalAmount - consumedManual));

      if (remainingToDeduct > 0) {
        const targetLayers = this.resolveAdditionalDeductionLayers(config);
        if (targetLayers.length > 0) {
          deductFromTargetLayersWithOverflow(targetLayers, remainingToDeduct, deductAdditional);
        } else if (source === 'own_layer') {
          const scale = totalAdditionalAmount > 0 ? remainingToDeduct / totalAdditionalAmount : 0;
          let overflow = 0;
          ALL_CAMADAS.forEach(k => {
            const wanted = additionalByOwnLayer[k] * scale;
            const clamped = Math.min(cap[k], wanted);
            cap[k] = Math.max(0, cap[k] - clamped);
            deductAdditional[k] += clamped;
            overflow += wanted - clamped;
          });
          if (overflow > 0.005) {
            const remainingCap = cap.E + cap.T + cap.O;
            if (remainingCap > 0) {
              ALL_CAMADAS.forEach(k => {
                const share = Math.min(cap[k], overflow * (cap[k] / remainingCap));
                cap[k] = Math.max(0, cap[k] - share);
                deductAdditional[k] += share;
              });
            }
          }
        } else {
          // Padrão ('total_pool'): descontado proporcionalmente do saldo restante entre os níveis
          deductProportionallyFromCaps(remainingToDeduct, deductAdditional, false);
        }
      }
    }

    const deductDedicatedRounded: Record<BprCamada, number> = {
      E: round2(deductDedicated.E),
      T: round2(deductDedicated.T),
      O: round2(deductDedicated.O),
    };

    const net: Record<BprCamada, number> = {
      E: Math.max(0, round2(gross.E - deductDedicated.E - deductAdditional.E)),
      T: Math.max(0, round2(gross.T - deductDedicated.T - deductAdditional.T)),
      O: Math.max(0, round2(gross.O - deductDedicated.O - deductAdditional.O)),
    };

    const deductAdditionalRounded: Record<BprCamada, number> = {
      E: Math.max(0, round2(gross.E - deductDedicatedRounded.E - net.E)),
      T: Math.max(0, round2(gross.T - deductDedicatedRounded.T - net.T)),
      O: Math.max(0, round2(gross.O - deductDedicatedRounded.O - net.O)),
    };

    const layerPctE = isAmountMode ? (basePoolAmount > 0 ? Number(((gross.E / basePoolAmount) * 100).toFixed(1)) : 0) : splitE;
    const layerPctT = isAmountMode ? (basePoolAmount > 0 ? Number(((gross.T / basePoolAmount) * 100).toFixed(1)) : 0) : splitT;
    const layerPctO = isAmountMode ? (basePoolAmount > 0 ? Number(((gross.O / basePoolAmount) * 100).toFixed(1)) : 0) : splitO;

    // Divisão opcional de Operacional em sub-pools PJ x CLT
    const isOpSplit = Boolean(config.splitOperationalByLink);
    let opPjEligCount = 0;
    let opCltEligCount = 0;
    if (isOpSplit) {
      normalizedCandidates.forEach(c => {
        const dedicated = memberAssignment.get(c.employeeId);
        if (!dedicated && c.isEligible && c.camada === 'O') {
          if (this.resolveCandidateVisualCamada(c) === 'O_PJ') opPjEligCount += 1;
          else opCltEligCount += 1;
        }
      });
    }

    let opPjNet = 0;
    let opCltNet = 0;
    if (isOpSplit) {
      const subCfg = config.operationalSubAmounts;
      const rawPj = Math.max(0, round2(Number(subCfg?.O_PJ || 0)));
      const rawClt = Math.max(0, round2(Number(subCfg?.O_CLT || 0)));
      const rawSubSum = round2(rawPj + rawClt);
      if (rawSubSum > 0) {
        if (Math.abs(rawSubSum - net.O) < 0.02) {
          opPjNet = Math.min(net.O, rawPj);
          opCltNet = Math.max(0, round2(net.O - opPjNet));
        } else {
          opPjNet = round2(net.O * (rawPj / rawSubSum));
          opCltNet = Math.max(0, round2(net.O - opPjNet));
        }
      } else if (opPjEligCount + opCltEligCount > 0) {
        opPjNet = round2(net.O * (opPjEligCount / (opPjEligCount + opCltEligCount)));
        opCltNet = Math.max(0, round2(net.O - opPjNet));
      } else {
        opPjNet = round2(net.O / 2);
        opCltNet = Math.max(0, round2(net.O - opPjNet));
      }
    }

    const buildLayerSummary = (camadaKey: BprCamada, pct: number): BprLayerSummary => ({
      camada: camadaKey,
      label: CAMADA_LABELS[camadaKey],
      allocatedPercentage: pct,
      configuredPercentage: pct,
      realDistributedAmount: net[camadaKey],
      totalLayerAmount: net[camadaKey],
      grossLayerAmount: round2(gross[camadaKey]),
      dedicatedGroupsDeductedFromLayer: deductDedicatedRounded[camadaKey],
      additionalDeductedFromLayer: deductAdditionalRounded[camadaKey],
      eligibleCount: layerEligibleCounts[camadaKey],
      ineligibleCount: layerIneligibleCounts[camadaKey],
      amountPerEligible: layerEligibleCounts[camadaKey] > 0
        ? round2(net[camadaKey] / layerEligibleCounts[camadaKey])
        : 0,
      ...(camadaKey === 'O' && isOpSplit ? {
        isOperationalSplit: true,
        opPjAmount: opPjNet,
        opCltAmount: opCltNet,
        opPjEligibleCount: opPjEligCount,
        opCltEligibleCount: opCltEligCount,
        opPjAmountPerEligible: opPjEligCount > 0 ? round2(opPjNet / opPjEligCount) : 0,
        opCltAmountPerEligible: opCltEligCount > 0 ? round2(opCltNet / opCltEligCount) : 0,
      } : {})
    });

    const layers: Record<BprCamada, BprLayerSummary> = {
      E: buildLayerSummary('E', layerPctE),
      T: buildLayerSummary('T', layerPctT),
      O: buildLayerSummary('O', layerPctO),
    };

    // 5. Atribuição Individual (grupo dedicado exclusivo OU rateio da camada * desempenho + valor adicional), overrides e travas
    let totalDistributed = 0;
    let totalPeriodReceivedAmount = 0;
    const reasonsMap = config.additionalReasons || {};
    const rateioOverridesMap = config.rateioOverrides || {};

    interface InitialCandidateComputed {
      candidate: BprCandidateResult;
      visualCamada: BprCamadaVisual;
      isDedicatedEligible: boolean;
      origBaseAmount: number;
      origRateioAmount: number;
      addVal: number;
      addReason?: string;
      overrideSpec?: BprRateioOverride;
      lockedSpec?: BprLockedValue;
      dedicatedFields: Partial<BprCandidateResult>;
    }

    const initialComputed: InitialCandidateComputed[] = normalizedCandidates.map(c => {
      const periodTotal = round2(c.periodReceivedTotal || 0);
      const periodAvg = round2(c.periodReceivedAverage || 0);
      const periodMonths = c.periodMonthsCount || 0;
      const dedicated = memberAssignment.get(c.employeeId);
      const visualCamada = c.camadaVisualKey || this.resolveCandidateVisualCamada(c);

      if (dedicated) {
        if (!dedicated.isEligibleInGroup) {
          return {
            candidate: {
              ...c,
              isEligible: false,
              dedicatedGroupId: dedicated.groupId,
              dedicatedGroupName: dedicated.groupName,
              dedicatedGroupSharePct: 0,
              dedicatedGroupScorePct: 0,
              dedicatedGroupEffectiveFactorPct: 0,
              dedicatedGroupRedistributedBonus: 0,
              baseAmount: 0,
              rateioAmount: 0,
              additionalAmount: 0,
              additionalReason: undefined,
              allocatedAmount: 0,
              periodReceivedTotal: periodTotal,
              periodReceivedAverage: periodAvg,
              periodMonthsCount: periodMonths,
              bprVsAveragePct: 0,
              bprVsTotalPct: 0
            },
            visualCamada,
            isDedicatedEligible: false,
            origBaseAmount: 0,
            origRateioAmount: 0,
            addVal: 0,
            dedicatedFields: {}
          };
        }

        const wasIneligible = !c.isEligible;
        const baseVal = dedicated.baseShare;
        const rateioVal = dedicated.shareAmount;
        const rawLock = lockedValuesMap[c.employeeId];
        const lockedSpec = rawLock && Number.isFinite(Number(rawLock.amount)) && Number(rawLock.amount) >= 0
          ? rawLock
          : undefined;
        const addVal = lockedSpec ? 0 : Math.max(0, round2(Number(additionalMap[c.employeeId] || 0)));
        const addReason = addVal > 0 ? ((reasonsMap[c.employeeId] || '').trim() || undefined) : undefined;
        const rawOv = rateioOverridesMap[c.employeeId];
        const overrideSpec = !lockedSpec && rawOv && Number.isFinite(Number(rawOv.amount)) && Number(rawOv.amount) >= 0
          ? rawOv
          : undefined;

        return {
          candidate: {
            ...c,
            isEligible: true,
            isExceptionApplied: c.isExceptionApplied || wasIneligible,
            periodReceivedTotal: periodTotal,
            periodReceivedAverage: periodAvg,
            periodMonthsCount: periodMonths
          },
          visualCamada,
          isDedicatedEligible: true,
          origBaseAmount: baseVal,
          origRateioAmount: rateioVal,
          addVal,
          addReason,
          overrideSpec,
          lockedSpec,
          dedicatedFields: {
            dedicatedGroupId: dedicated.groupId,
            dedicatedGroupName: dedicated.groupName,
            dedicatedGroupSharePct: dedicated.sharePct,
            dedicatedGroupScorePct: dedicated.scorePct,
            dedicatedGroupEffectiveFactorPct: dedicated.effectiveFactorPct,
            dedicatedGroupRedistributedBonus: dedicated.redistributedBonus
          }
        };
      }

      if (c.isEligible) {
        const baseVal = (c.camada === 'O' && isOpSplit)
          ? (visualCamada === 'O_PJ' ? (layers.O.opPjAmountPerEligible || 0) : (layers.O.opCltAmountPerEligible || 0))
          : (layers[c.camada]?.amountPerEligible || 0);
        const rateioVal = round2(baseVal * (c.performanceFactor ?? 1.0));
        const rawLock = lockedValuesMap[c.employeeId];
        const lockedSpec = rawLock && Number.isFinite(Number(rawLock.amount)) && Number(rawLock.amount) >= 0
          ? rawLock
          : undefined;
        const addVal = lockedSpec ? 0 : Math.max(0, round2(Number(additionalMap[c.employeeId] || 0)));
        const addReason = addVal > 0 ? ((reasonsMap[c.employeeId] || '').trim() || undefined) : undefined;
        const rawOv = rateioOverridesMap[c.employeeId];
        const overrideSpec = !lockedSpec && rawOv && Number.isFinite(Number(rawOv.amount)) && Number(rawOv.amount) >= 0
          ? rawOv
          : undefined;

        return {
          candidate: {
            ...c,
            periodReceivedTotal: periodTotal,
            periodReceivedAverage: periodAvg,
            periodMonthsCount: periodMonths
          },
          visualCamada,
          isDedicatedEligible: false,
          origBaseAmount: baseVal,
          origRateioAmount: rateioVal,
          addVal,
          addReason,
          overrideSpec,
          lockedSpec,
          dedicatedFields: {
            dedicatedGroupId: undefined,
            dedicatedGroupName: undefined,
            dedicatedGroupSharePct: undefined,
            dedicatedGroupScorePct: undefined,
            dedicatedGroupEffectiveFactorPct: undefined,
            dedicatedGroupRedistributedBonus: undefined
          }
        };
      }

      return {
        candidate: {
          ...c,
          dedicatedGroupId: undefined,
          dedicatedGroupName: undefined,
          dedicatedGroupSharePct: undefined,
          dedicatedGroupScorePct: undefined,
          dedicatedGroupEffectiveFactorPct: undefined,
          dedicatedGroupRedistributedBonus: undefined,
          baseAmount: 0,
          rateioAmount: 0,
          additionalAmount: 0,
          additionalReason: undefined,
          allocatedAmount: 0,
          periodReceivedTotal: periodTotal,
          periodReceivedAverage: periodAvg,
          periodMonthsCount: periodMonths,
          bprVsAveragePct: 0,
          bprVsTotalPct: 0
        },
        visualCamada,
        isDedicatedEligible: false,
        origBaseAmount: 0,
        origRateioAmount: 0,
        addVal: 0,
        dedicatedFields: {}
      };
    });

    // 5b. Redistribuição exata unificada (Valores Travados/Fixos + Edições Manuais de Valor Rateado)
    // Regra de ouro: favorecidos travados (lockedSpec) são 100% imunes a qualquer redistribuição posterior.
    const hasAnyRateioOverride = initialComputed.some(item => Boolean(item.overrideSpec));
    const hasAnyLocked = initialComputed.some(item => Boolean(item.lockedSpec));
    const finalRateioByEmployeeId = new Map<string, number>();
    const overrideMetaByEmployeeId = new Map<string, {
      originalRateioAmount: number;
      targetLayers: BprCamada[];
      reason?: string;
    }>();
    const lockedMetaByEmployeeId = new Map<string, {
      originalRateioAmount: number;
      lockedAmount: number;
      sourceLayers: BprCamada[];
      reason?: string;
    }>();

    if (hasAnyRateioOverride || hasAnyLocked) {
      type RedistributionBucketKey = 'E' | 'T' | 'O_PJ' | 'O_CLT';
      const ALL_BUCKETS: RedistributionBucketKey[] = ['E', 'T', 'O_PJ', 'O_CLT'];
      const bucketIndices: Record<RedistributionBucketKey, number[]> = { E: [], T: [], O_PJ: [], O_CLT: [] };
      const bucketBaseSum: Record<RedistributionBucketKey, number> = { E: 0, T: 0, O_PJ: 0, O_CLT: 0 };
      const bucketToCamada = (b: RedistributionBucketKey): BprCamada =>
        (b === 'O_PJ' || b === 'O_CLT') ? 'O' : b;

      initialComputed.forEach((item, idx) => {
        if (item.candidate.isEligible && !item.isDedicatedEligible && !item.overrideSpec && !item.lockedSpec) {
          const bKey: RedistributionBucketKey = item.candidate.camada === 'O'
            ? (item.visualCamada === 'O_PJ' ? 'O_PJ' : 'O_CLT')
            : item.candidate.camada;
          bucketIndices[bKey].push(idx);
          bucketBaseSum[bKey] += item.origRateioAmount;
        }
      });

      const bucketPoolNow: Record<RedistributionBucketKey, number> = {
        E: bucketBaseSum.E,
        T: bucketBaseSum.T,
        O_PJ: bucketBaseSum.O_PJ,
        O_CLT: bucketBaseSum.O_CLT,
      };
      const bucketDelta: Record<RedistributionBucketKey, number> = { E: 0, T: 0, O_PJ: 0, O_CLT: 0 };
      const standardShiftOut: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
      const lockedCountByLayer: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
      const lockedTotalByLayer: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };

      const expandCamadasToBuckets = (
        targets: BprCamada[],
        originVisual?: BprCamadaVisual
      ): RedistributionBucketKey[] => {
        // Quando Operacional está dividido PJ x CLT e o destino é exclusivamente 'O', prioriza o subgrupo de origem
        const list: RedistributionBucketKey[] = [];
        ALL_CAMADAS.filter(k => targets.includes(k)).forEach(k => {
          if (k === 'E' || k === 'T') {
            list.push(k);
          } else if (isOpSplit && originVisual && targets.length === 1 && targets[0] === 'O') {
            const first: RedistributionBucketKey = originVisual === 'O_PJ' ? 'O_PJ' : 'O_CLT';
            const second: RedistributionBucketKey = originVisual === 'O_PJ' ? 'O_CLT' : 'O_PJ';
            if (bucketIndices[first].length > 0) list.push(first);
            else if (bucketIndices[second].length > 0) list.push(second);
          } else {
            list.push('O_PJ', 'O_CLT');
          }
        });
        return list.filter(b => bucketIndices[b].length > 0);
      };

      const distributeAmountAcrossTargets = (
        targets: BprCamada[],
        deltaAmount: number,
        originVisual?: BprCamadaVisual
      ) => {
        if (Math.abs(deltaAmount) < 0.005) return;
        const activeBuckets = expandCamadasToBuckets(targets, originVisual);
        const recipients = activeBuckets.length > 0
          ? activeBuckets
          : ALL_BUCKETS.filter(b => bucketIndices[b].length > 0);
        if (recipients.length === 0) return;

        if (deltaAmount > 0) {
          const totalWeight = recipients.reduce((acc, b) => acc + Math.max(0, bucketPoolNow[b]), 0);
          let allocatedCents = 0;
          const totalCents = Math.round(deltaAmount * 100);
          recipients.forEach((b, pos) => {
            let shareCents: number;
            if (pos === recipients.length - 1) {
              shareCents = totalCents - allocatedCents;
            } else {
              const weight = totalWeight > 0 ? Math.max(0, bucketPoolNow[b]) / totalWeight : 1 / recipients.length;
              shareCents = Math.round(totalCents * weight);
            }
            allocatedCents += shareCents;
            const shareVal = shareCents / 100;
            bucketPoolNow[b] = round2(bucketPoolNow[b] + shareVal);
            bucketDelta[b] = round2(bucketDelta[b] + shareVal);
          });
        } else {
          let remainingToDeduct = -deltaAmount;
          const tryDeductFrom = (keys: RedistributionBucketKey[]) => {
            if (remainingToDeduct <= 0.005 || keys.length === 0) return;
            const poolSnapshot: Record<RedistributionBucketKey, number> = { ...bucketPoolNow };
            const totalCap = keys.reduce((acc, b) => acc + Math.max(0, poolSnapshot[b]), 0);
            if (totalCap <= 0) return;
            const toDeduct = Math.min(totalCap, remainingToDeduct);
            let deductedInPass = 0;
            keys.forEach((b, pos) => {
              const capB = Math.max(0, poolSnapshot[b]);
              const share = pos === keys.length - 1
                ? Math.min(capB, Math.max(0, round2(toDeduct - deductedInPass)))
                : Math.min(capB, round2(toDeduct * (capB / totalCap)));
              deductedInPass = round2(deductedInPass + share);
              bucketPoolNow[b] = Math.max(0, round2(bucketPoolNow[b] - share));
              bucketDelta[b] = round2(bucketDelta[b] - share);
              remainingToDeduct = Math.max(0, round2(remainingToDeduct - share));
            });
          };

          tryDeductFrom(activeBuckets);
          if (remainingToDeduct > 0.005) {
            const overflowKeys = ALL_BUCKETS.filter(
              b => !activeBuckets.includes(b) && bucketIndices[b].length > 0
            );
            tryDeductFrom(overflowKeys);
          }
        }
      };

      // Passo A1: Processar valores fixos travados (prioridade absoluta)
      initialComputed.forEach(item => {
        if (!item.lockedSpec || !item.candidate.isEligible) return;
        const newAmt = Math.max(0, round2(Number(item.lockedSpec.amount)));
        // Aproveita eventual sobra do próprio slot (quando fator < 100%: base > origRateio) antes de abater outras camadas
        let effectiveDiff: number;
        if (newAmt > item.origRateioAmount) {
          const ownSlotHeadroom = !item.isDedicatedEligible
            ? Math.max(0, round2(item.origBaseAmount - item.origRateioAmount))
            : 0;
          const netExternalDeficit = Math.max(0, round2((newAmt - item.origRateioAmount) - ownSlotHeadroom));
          effectiveDiff = -netExternalDeficit;
        } else {
          effectiveDiff = round2(item.origRateioAmount - newAmt);
        }

        const rawTargets = Array.isArray(item.lockedSpec.sourceLayers) ? item.lockedSpec.sourceLayers : [];
        const sanitizedTargets: BprCamada[] = ALL_CAMADAS.filter(k =>
          rawTargets.some(t => ((t as string) === 'OCLT' ? 'O' : t) === k)
        );
        const resolvedTargets = sanitizedTargets.length > 0 ? sanitizedTargets : [item.candidate.camada];

        finalRateioByEmployeeId.set(item.candidate.employeeId, newAmt);
        lockedMetaByEmployeeId.set(item.candidate.employeeId, {
          originalRateioAmount: item.origRateioAmount,
          lockedAmount: newAmt,
          sourceLayers: resolvedTargets,
          reason: (item.lockedSpec.reason || '').trim() || 'Valor fixado manualmente',
        });

        lockedCountByLayer[item.candidate.camada] += 1;
        lockedTotalByLayer[item.candidate.camada] = round2(lockedTotalByLayer[item.candidate.camada] + newAmt);

        if (!item.isDedicatedEligible) {
          standardShiftOut[item.candidate.camada] = round2(
            standardShiftOut[item.candidate.camada] + effectiveDiff
          );
        }

        if (Math.abs(effectiveDiff) >= 0.005) {
          distributeAmountAcrossTargets(resolvedTargets, effectiveDiff, item.visualCamada);
        }
      });

      // Passo A2: Processar overrides manuais não travados
      initialComputed.forEach(item => {
        if (!item.overrideSpec || !item.candidate.isEligible) return;
        const newAmt = Math.max(0, round2(Number(item.overrideSpec.amount)));
        let effectiveDiff: number;
        if (newAmt > item.origRateioAmount) {
          const ownSlotHeadroom = !item.isDedicatedEligible
            ? Math.max(0, round2(item.origBaseAmount - item.origRateioAmount))
            : 0;
          const netExternalDeficit = Math.max(0, round2((newAmt - item.origRateioAmount) - ownSlotHeadroom));
          effectiveDiff = -netExternalDeficit;
        } else {
          effectiveDiff = round2(item.origRateioAmount - newAmt);
        }

        const sanitizedTargets: BprCamada[] = Array.isArray(item.overrideSpec.targetLayers)
          ? ALL_CAMADAS.filter(k =>
              item.overrideSpec!.targetLayers.some(t => ((t as string) === 'OCLT' ? 'O' : t) === k)
            )
          : [];
        const resolvedTargets = sanitizedTargets.length > 0 ? sanitizedTargets : [item.candidate.camada];

        finalRateioByEmployeeId.set(item.candidate.employeeId, newAmt);
        overrideMetaByEmployeeId.set(item.candidate.employeeId, {
          originalRateioAmount: item.origRateioAmount,
          targetLayers: resolvedTargets,
          reason: (item.overrideSpec.reason || '').trim() || undefined,
        });

        if (!item.isDedicatedEligible) {
          standardShiftOut[item.candidate.camada] = round2(
            standardShiftOut[item.candidate.camada] + effectiveDiff
          );
        }

        if (Math.abs(effectiveDiff) >= 0.005) {
          distributeAmountAcrossTargets(resolvedTargets, effectiveDiff, item.visualCamada);
        }
      });

      // Passo B: Ratear o saldo atualizado pelos favorecidos elegíveis NÃO travados nem editados (centavo exato)
      const allocateIndicesExact = (indices: number[], targetPool: number, baseSum: number) => {
        if (indices.length === 0) return;
        const targetCents = Math.round(Math.max(0, targetPool) * 100);
        const weights = indices.map(idx => {
          const it = initialComputed[idx];
          if (baseSum > 0) return Math.max(0, it.origRateioAmount);
          return (it.candidate.performanceFactor ?? 1.0) > 0 ? (it.candidate.performanceFactor ?? 1.0) : 1;
        });
        const totalWeight = weights.reduce((acc, w) => acc + w, 0);

        const rawCents = indices.map((_, pos) => {
          const exact = totalWeight > 0 ? (targetCents * weights[pos]) / totalWeight : targetCents / indices.length;
          return {
            pos,
            floored: Math.floor(exact),
            frac: exact - Math.floor(exact),
          };
        });
        let remainderCents = targetCents - rawCents.reduce((acc, r) => acc + r.floored, 0);
        const byRemainder = [...rawCents].sort((a, b) => b.frac - a.frac);
        let cursor = 0;
        while (remainderCents > 0 && byRemainder.length > 0) {
          byRemainder[cursor % byRemainder.length].floored += 1;
          remainderCents -= 1;
          cursor += 1;
        }

        rawCents.forEach(r => {
          const item = initialComputed[indices[r.pos]];
          finalRateioByEmployeeId.set(item.candidate.employeeId, round2(r.floored / 100));
        });
      };

      allocateIndicesExact(bucketIndices.E, bucketBaseSum.E + bucketDelta.E, bucketBaseSum.E);
      allocateIndicesExact(bucketIndices.T, bucketBaseSum.T + bucketDelta.T, bucketBaseSum.T);
      if (isOpSplit) {
        allocateIndicesExact(bucketIndices.O_PJ, bucketBaseSum.O_PJ + bucketDelta.O_PJ, bucketBaseSum.O_PJ);
        allocateIndicesExact(bucketIndices.O_CLT, bucketBaseSum.O_CLT + bucketDelta.O_CLT, bucketBaseSum.O_CLT);
      } else {
        const mergedOIndices = [...bucketIndices.O_PJ, ...bucketIndices.O_CLT];
        const mergedOBaseSum = bucketBaseSum.O_PJ + bucketBaseSum.O_CLT;
        const mergedODelta = bucketDelta.O_PJ + bucketDelta.O_CLT;
        allocateIndicesExact(mergedOIndices, mergedOBaseSum + mergedODelta, mergedOBaseSum);
      }

      // Passo C: Atualizar resumo das camadas refletindo ajustes líquidos e contagens de travados
      const targetDeltaByCamada: Record<BprCamada, number> = {
        E: bucketDelta.E,
        T: bucketDelta.T,
        O: round2(bucketDelta.O_PJ + bucketDelta.O_CLT),
      };

      ALL_CAMADAS.forEach(k => {
        if (lockedCountByLayer[k] > 0) {
          layers[k].lockedCount = lockedCountByLayer[k];
          layers[k].lockedTotalAmount = lockedTotalByLayer[k];
        }
        const netAdj = round2(targetDeltaByCamada[k] - standardShiftOut[k]);
        if (Math.abs(netAdj) >= 0.005) {
          layers[k].rateioOverrideAdjustment = netAdj;
          layers[k].totalLayerAmount = Math.max(0, round2(layers[k].totalLayerAmount + netAdj));
          layers[k].amountPerEligible = layers[k].eligibleCount > 0
            ? round2(layers[k].totalLayerAmount / layers[k].eligibleCount)
            : 0;
        }
      });

      if (isOpSplit) {
        const opPjAdj = round2(
          initialComputed.reduce((acc, it) => {
            if (!it.candidate.isEligible || it.isDedicatedEligible || it.visualCamada !== 'O_PJ') return acc;
            const fin = finalRateioByEmployeeId.get(it.candidate.employeeId) ?? it.origRateioAmount;
            return acc + fin;
          }, 0)
        );
        const opCltAdj = round2(
          initialComputed.reduce((acc, it) => {
            if (!it.candidate.isEligible || it.isDedicatedEligible || it.visualCamada !== 'O_CLT') return acc;
            const fin = finalRateioByEmployeeId.get(it.candidate.employeeId) ?? it.origRateioAmount;
            return acc + fin;
          }, 0)
        );
        layers.O.opPjAmount = opPjAdj;
        layers.O.opCltAmount = opCltAdj;
        layers.O.opPjAmountPerEligible = opPjEligCount > 0 ? round2(opPjAdj / opPjEligCount) : 0;
        layers.O.opCltAmountPerEligible = opCltEligCount > 0 ? round2(opCltAdj / opCltEligCount) : 0;
      }
      // Referência não utilizada evitada caso strict lint peça:
      void bucketToCamada;
    }

    // Passo Final: Montar resultados finais dos favorecidos
    const updatedCandidates: BprCandidateResult[] = initialComputed.map(item => {
      const { candidate: c, origBaseAmount, origRateioAmount, addVal, addReason, dedicatedFields } = item;
      if (!c.isEligible) {
        return c;
      }

      const lockMeta = lockedMetaByEmployeeId.get(c.employeeId);
      const ovMeta = lockMeta ? undefined : overrideMetaByEmployeeId.get(c.employeeId);
      const effectiveRateio = finalRateioByEmployeeId.has(c.employeeId)
        ? (finalRateioByEmployeeId.get(c.employeeId) as number)
        : origRateioAmount;
      const finalVal = round2(effectiveRateio + addVal);
      const periodTotal = c.periodReceivedTotal || 0;
      const periodAvg = c.periodReceivedAverage || 0;
      const bprVsAveragePct = periodAvg > 0 ? Number(((finalVal / periodAvg) * 100).toFixed(1)) : 0;
      const bprVsTotalPct = periodTotal > 0 ? Number(((finalVal / periodTotal) * 100).toFixed(1)) : 0;

      totalDistributed += finalVal;
      totalPeriodReceivedAmount += periodTotal;

      return {
        ...c,
        ...dedicatedFields,
        baseAmount: origBaseAmount,
        rateioAmount: effectiveRateio,
        ...(lockMeta ? {
          isValueLocked: true,
          lockedAmount: lockMeta.lockedAmount,
          lockedSourceLayers: lockMeta.sourceLayers,
          lockedReason: lockMeta.reason,
          isRateioOverridden: false,
          originalRateioAmount: lockMeta.originalRateioAmount,
          rateioOverrideTargetLayers: undefined,
          rateioOverrideReason: undefined,
        } : ovMeta ? {
          isValueLocked: false,
          lockedAmount: undefined,
          lockedSourceLayers: undefined,
          lockedReason: undefined,
          isRateioOverridden: true,
          originalRateioAmount: ovMeta.originalRateioAmount,
          rateioOverrideTargetLayers: ovMeta.targetLayers,
          rateioOverrideReason: ovMeta.reason,
        } : {
          isValueLocked: false,
          lockedAmount: undefined,
          lockedSourceLayers: undefined,
          lockedReason: undefined,
          isRateioOverridden: false,
          originalRateioAmount: undefined,
          rateioOverrideTargetLayers: undefined,
          rateioOverrideReason: undefined,
        }),
        additionalAmount: addVal,
        additionalReason: addReason,
        allocatedAmount: finalVal,
        bprVsAveragePct,
        bprVsTotalPct
      };
    });

    // Peso Relativo do BPR sobre a Folha/Recebimentos Médios de cada Camada (E, T, O e Geral)
    const relativeWeights = this.computeLayerRelativeWeights(updatedCandidates);
    // Percentuais reais E / T / O atualizados conforme os valores efetivamente distribuídos no cenário
    const realDist = this.computeRealLayerDistribution(updatedCandidates, layers);
    ALL_CAMADAS.forEach(k => {
      layers[k].realDistributedAmount = realDist.amounts[k];
      if (realDist.totalAmount > 0) {
        layers[k].allocatedPercentage = realDist.percentages[k];
      }
      layers[k].eligibleWithHistoryCount = relativeWeights[k].eligibleWithHistoryCount;
      layers[k].monthlyAverageBase = relativeWeights[k].monthlyAverageBase;
      layers[k].bprVsMonthlyAvgPct = relativeWeights[k].bprVsMonthlyAvgPct;
      layers[k].bprMultipleOfMonthlyAvg = relativeWeights[k].bprMultipleOfMonthlyAvg;
      layers[k].bprVsPeriodTotalPct = relativeWeights[k].bprVsPeriodTotalPct;
    });

    const netPoolForLayers = round2(layers.E.totalLayerAmount + layers.T.totalLayerAmount + layers.O.totalLayerAmount);
    const totalDistributedRounded = round2(totalDistributed);
    const totalPeriodReceivedRounded = round2(totalPeriodReceivedAmount);
    const residualAmount = Math.max(0, round2(effectiveTotalPool - totalDistributedRounded));

    return {
      totalPoolAmount: effectiveTotalPool,
      basePoolAmount,
      extraBonusAmount,
      totalAdditionalAmount,
      netPoolForLayers,
      totalPeriodReceivedAmount: totalPeriodReceivedRounded,
      overallRelativeWeight: relativeWeights.overall,
      dedicatedGroupsTotalPool,
      dedicatedGroupsAllocatedTotal,
      dedicatedGroupsExtraBonusTotal,
      dedicatedGroupsCount: dedicatedGroupSummaries.length,
      dedicatedMembersCount,
      dedicatedGroupSummaries,
      totalDistributedAmount: totalDistributedRounded,
      residualAmount,
      totalCandidates: updatedCandidates.length,
      totalEligible: layerEligibleCounts.E + layerEligibleCounts.T + layerEligibleCounts.O + dedicatedMembersCount,
      totalIneligible: layerIneligibleCounts.E + layerIneligibleCounts.T + layerIneligibleCounts.O,
      layers,
      candidates: updatedCandidates,
      glosadosCandidates: glosadosCandidatesArg || updatedCandidates.filter(c => c.hasGlosaInPeriod),
      inativosCandidates: inativosCandidatesArg || updatedCandidates.filter(c => c.isInactiveAtPaymentDate)
    };
  }

  /**
   * Simulador de Meta por Múltiplo Salarial / Honorários Mensais por Camada (ex: E=2.0x, T=1.5x, O=1.0x).
   * Calcula o montante exato por camada e o montante total necessário para atingir os múltiplos alvo (percentual com 1 casa decimal).
   */
  static simulatePoolFromTargetMultiples(
    candidates: BprCandidateResult[],
    targetMultiples: Record<BprCamada, number>
  ): BprTargetMultipleSimulation {
    const emptyProj = (k: BprCamada): Omit<BprTargetMultipleLayerProjection, 'equivalentPercentage'> => ({
      camada: k,
      label: CAMADA_LABELS[k],
      targetMultiple: 0,
      eligibleCount: 0,
      eligibleWithHistoryCount: 0,
      monthlyAverageBase: 0,
      requiredAmountPerEligible: 0,
      requiredLayerAmount: 0,
    });

    const rawLayers: Record<BprCamada, Omit<BprTargetMultipleLayerProjection, 'equivalentPercentage'>> = {
      E: emptyProj('E'),
      T: emptyProj('T'),
      O: emptyProj('O'),
    };

    ALL_CAMADAS.forEach(k => {
      const targetMult = Math.max(0, Number(targetMultiples[k] || 0));
      let eligibleCount = 0;
      let eligibleWithHistoryCount = 0;
      let monthlyAverageBase = 0;
      let effWeightSum = 0;

      candidates.forEach(c => {
        const effCamada = (c.camada as string) === 'OCLT' ? 'O' : c.camada;
        if (!c.isEligible || effCamada !== k || c.dedicatedGroupId) return;
        eligibleCount += 1;
        const avg = Number(c.periodReceivedAverage || 0);
        if (avg > 0) {
          eligibleWithHistoryCount += 1;
          monthlyAverageBase += avg;
          effWeightSum += (c.performanceFactor ?? 1.0);
        }
      });

      const monthlyAvgRounded = Number(monthlyAverageBase.toFixed(2));
      const requiredAmountPerEligible = (eligibleWithHistoryCount > 0 && effWeightSum > 0 && targetMult > 0)
        ? Number(((targetMult * monthlyAvgRounded) / effWeightSum).toFixed(2))
        : 0;
      const requiredLayerAmount = Number((requiredAmountPerEligible * eligibleCount).toFixed(2));

      rawLayers[k] = {
        camada: k,
        label: CAMADA_LABELS[k],
        targetMultiple: targetMult,
        eligibleCount,
        eligibleWithHistoryCount,
        monthlyAverageBase: monthlyAvgRounded,
        requiredAmountPerEligible,
        requiredLayerAmount,
      };
    });

    const totalRequiredPool = Number(
      (
        rawLayers.E.requiredLayerAmount +
        rawLayers.T.requiredLayerAmount +
        rawLayers.O.requiredLayerAmount
      ).toFixed(2)
    );

    const pcts: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    if (totalRequiredPool > 0) {
      pcts.E = Number(((rawLayers.E.requiredLayerAmount / totalRequiredPool) * 100).toFixed(1));
      pcts.T = Number(((rawLayers.T.requiredLayerAmount / totalRequiredPool) * 100).toFixed(1));
      pcts.O = Number(((rawLayers.O.requiredLayerAmount / totalRequiredPool) * 100).toFixed(1));
      const sumPct = Number((pcts.E + pcts.T + pcts.O).toFixed(1));
      if (Math.abs(sumPct - 100) >= 0.05) {
        const sortedKeys = [...ALL_CAMADAS].sort(
          (a, b) => rawLayers[b].requiredLayerAmount - rawLayers[a].requiredLayerAmount
        );
        pcts[sortedKeys[0]] = Number((pcts[sortedKeys[0]] + (100 - sumPct)).toFixed(1));
      }
    }

    const layers: Record<BprCamada, BprTargetMultipleLayerProjection> = {
      E: { ...rawLayers.E, equivalentPercentage: pcts.E },
      T: { ...rawLayers.T, equivalentPercentage: pcts.T },
      O: { ...rawLayers.O, equivalentPercentage: pcts.O },
    };

    const hasAnyHistory = ALL_CAMADAS.some(k => rawLayers[k].eligibleWithHistoryCount > 0);

    return {
      totalRequiredPool,
      layers,
      hasAnyHistory,
    };
  }

  /**
   * Calcula de forma pura e auditável o peso relativo do BPR sobre os recebimentos médios mensais
   * e montante do período para cada camada (E, T, O) e no consolidado geral.
   * Considera no numerador e denominador estritamente os elegíveis com histórico > 0 (evita distorção de múltiplos).
   */
  static computeLayerRelativeWeights(
    candidates: BprCandidateResult[]
  ): {
    E: BprLayerRelativeWeight;
    T: BprLayerRelativeWeight;
    O: BprLayerRelativeWeight;
    overall: BprLayerRelativeWeight;
  } {
    const buildWeight = (list: BprCandidateResult[]): BprLayerRelativeWeight => {
      let eligibleCount = 0;
      let eligibleWithHistoryCount = 0;
      let monthlyAverageBase = 0;
      let periodTotalBase = 0;
      let bprAllocatedBase = 0;

      list.forEach(c => {
        if (!c.isEligible) return;
        eligibleCount += 1;
        const avg = Number(c.periodReceivedAverage || 0);
        const tot = Number(c.periodReceivedTotal || 0);
        if (avg > 0) {
          eligibleWithHistoryCount += 1;
          monthlyAverageBase += avg;
          periodTotalBase += tot;
          bprAllocatedBase += Number(c.allocatedAmount || 0);
        }
      });

      const monthlyAvgRounded = Number(monthlyAverageBase.toFixed(2));
      const periodTotalRounded = Number(periodTotalBase.toFixed(2));
      const bprAllocatedRounded = Number(bprAllocatedBase.toFixed(2));

      const bprVsMonthlyAvgPct = monthlyAvgRounded > 0
        ? Number(((bprAllocatedRounded / monthlyAvgRounded) * 100).toFixed(1))
        : 0;
      const bprMultipleOfMonthlyAvg = monthlyAvgRounded > 0
        ? Number((bprAllocatedRounded / monthlyAvgRounded).toFixed(2))
        : 0;
      const bprVsPeriodTotalPct = periodTotalRounded > 0
        ? Number(((bprAllocatedRounded / periodTotalRounded) * 100).toFixed(1))
        : 0;

      return {
        eligibleWithHistoryCount,
        eligibleCount,
        monthlyAverageBase: monthlyAvgRounded,
        periodTotalBase: periodTotalRounded,
        bprAllocatedBase: bprAllocatedRounded,
        bprVsMonthlyAvgPct,
        bprMultipleOfMonthlyAvg,
        bprVsPeriodTotalPct
      };
    };

    return {
      E: buildWeight(candidates.filter(c => c.camada === 'E' && !c.dedicatedGroupId)),
      T: buildWeight(candidates.filter(c => c.camada === 'T' && !c.dedicatedGroupId)),
      O: buildWeight(candidates.filter(c => (c.camada === 'O' || (c.camada as string) === 'OCLT') && !c.dedicatedGroupId)),
      overall: buildWeight(candidates)
    };
  }

  /**
   * Recalcula a distribuição financeira de um snapshot congelado com base em nova configuração de rateio.
   * Preserva rigorosamente a lista de colaboradores, status de elegibilidade e fatores de desempenho originais.
   */
  static recalculateSnapshotWithNewConfig(
    candidatesSnapshot: BprCandidateResult[],
    newConfig: BprRuleConfig
  ): BprCalculationSummary {
    return this.computeLayersAndAdditionalDistribution(candidatesSnapshot, newConfig);
  }

  private static buildImpactPreviewFromSummaries(
    beforeSummary: BprCalculationSummary,
    afterSummary: BprCalculationSummary,
    targetGroup: BprDedicatedGroup | undefined,
    targetGroupId: string
  ): BprDedicatedGroupImpactPreview {
    const round2 = (v: number) => Number(v.toFixed(2));
    const groupSummary = (afterSummary.dedicatedGroupSummaries || []).find(s => s.groupId === targetGroupId) || null;
    const fundingSource = targetGroup?.fundingSource || groupSummary?.fundingSource || 'total_pool';
    const targetPoolNeeded = groupSummary?.poolAmount ?? Math.max(0, round2(Number(targetGroup?.poolAmount || 0)));

    const extractLayers = (summ: BprCalculationSummary) => ({
      E: {
        totalLayerAmount: summ.layers.E.totalLayerAmount,
        eligibleCount: summ.layers.E.eligibleCount,
        amountPerEligible: summ.layers.E.amountPerEligible,
      },
      T: {
        totalLayerAmount: summ.layers.T.totalLayerAmount,
        eligibleCount: summ.layers.T.eligibleCount,
        amountPerEligible: summ.layers.T.amountPerEligible,
      },
      O: {
        totalLayerAmount: summ.layers.O.totalLayerAmount,
        eligibleCount: summ.layers.O.eligibleCount,
        amountPerEligible: summ.layers.O.amountPerEligible,
      },
    });

    const normalizedFunding = (fundingSource as string) === 'OCLT' ? 'O' : fundingSource;
    const isSpecificLayer = normalizedFunding === 'E' || normalizedFunding === 'T' || normalizedFunding === 'O';
    const selectedSourceLayers: BprCamada[] = (['E', 'T', 'O'] as BprCamada[]).filter(k =>
      (targetGroup?.fundingSourceLayers && targetGroup.fundingSourceLayers.length > 0
        ? targetGroup.fundingSourceLayers
        : ['E', 'T']
      ).includes(k)
    );
    const isSelectedLayersSource = normalizedFunding === 'selected_layers';
    const layerBeforeAmount = isSpecificLayer
      ? beforeSummary.layers[normalizedFunding].totalLayerAmount
      : isSelectedLayersSource
        ? round2(selectedSourceLayers.reduce((s, k) => s + beforeSummary.layers[k].totalLayerAmount, 0))
        : beforeSummary.totalPoolAmount;
    const hasFundingOverflow =
      (isSpecificLayer || isSelectedLayersSource) && targetPoolNeeded > layerBeforeAmount + 0.005;
    const overflowAmount = hasFundingOverflow ? round2(targetPoolNeeded - layerBeforeAmount) : 0;

    return {
      groupSummary,
      fundingSource,
      beforeLayers: extractLayers(beforeSummary),
      afterLayers: extractLayers(afterSummary),
      hasFundingOverflow,
      overflowAmount,
      baseTotalPool: beforeSummary.totalPoolAmount,
      afterTotalPool: afterSummary.totalPoolAmount,
    };
  }

  /**
   * Simula de forma pura o impacto Antes x Depois de um grupo dedicado diretamente sobre uma lista de candidatos
   */
  static previewDedicatedGroupImpactFromCandidates(
    rawCandidates: BprCandidateResult[],
    config: BprRuleConfig,
    targetGroupId: string
  ): BprDedicatedGroupImpactPreview {
    const targetGroup = (config.dedicatedGroups || []).find(g => g.id === targetGroupId);
    const beforeConfig: BprRuleConfig = {
      ...config,
      dedicatedGroups: (config.dedicatedGroups || []).filter(g => g.id !== targetGroupId),
    };
    const afterConfig: BprRuleConfig = {
      ...config,
      allowDedicatedGroups: true,
      dedicatedGroups: (config.dedicatedGroups || []).map(g =>
        g.id === targetGroupId ? { ...g, enabled: true } : g
      ),
    };
    const beforeSummary = this.computeLayersAndAdditionalDistribution(rawCandidates, beforeConfig);
    const afterSummary = this.computeLayersAndAdditionalDistribution(rawCandidates, afterConfig);
    return this.buildImpactPreviewFromSummaries(beforeSummary, afterSummary, targetGroup, targetGroupId);
  }

  /**
   * Simula de forma pura o impacto Antes x Depois de um grupo de montante específico sobre as camadas e colaboradores
   */
  static previewDedicatedGroupImpact(
    employees: Employee[],
    monthlyCosts: MonthlyCost[] = [],
    config: BprRuleConfig,
    targetGroupId: string
  ): BprDedicatedGroupImpactPreview {
    const targetGroup = (config.dedicatedGroups || []).find(g => g.id === targetGroupId);
    const beforeConfig: BprRuleConfig = {
      ...config,
      dedicatedGroups: (config.dedicatedGroups || []).filter(g => g.id !== targetGroupId),
    };
    const afterConfig: BprRuleConfig = {
      ...config,
      allowDedicatedGroups: true,
      dedicatedGroups: (config.dedicatedGroups || []).map(g =>
        g.id === targetGroupId ? { ...g, enabled: true } : g
      ),
    };
    const beforeSummary = this.calculateBpr(employees, monthlyCosts, beforeConfig);
    const afterSummary = this.calculateBpr(employees, monthlyCosts, afterConfig);
    return this.buildImpactPreviewFromSummaries(beforeSummary, afterSummary, targetGroup, targetGroupId);
  }

  /**
   * Clona um cenário existente gerando uma nova variação incremental com snapshot histórico recalculado.
   */
  static createClonedScenario(
    baseScenario: BprSavedScenario,
    params: {
      name: string;
      studyDate: string;
      criteriaDescription: string;
      newConfig: BprRuleConfig;
    },
    allEmployeesFallback: Employee[] = [],
    monthlyCostsFallback: MonthlyCost[] = []
  ): BprSavedScenario {
    let recalculated: BprCalculationSummary;
    if (baseScenario.candidatesSnapshot && baseScenario.candidatesSnapshot.length > 0) {
      recalculated = this.recalculateSnapshotWithNewConfig(
        baseScenario.candidatesSnapshot,
        params.newConfig
      );
    } else {
      recalculated = this.calculateBpr(
        allEmployeesFallback,
        monthlyCostsFallback,
        params.newConfig
      );
    }

    return {
      id: `bpr-scen-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: params.name.trim(),
      studyDate: params.studyDate,
      criteriaDescription: params.criteriaDescription.trim(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      config: params.newConfig,
      summary: {
        totalPoolAmount: recalculated.totalPoolAmount,
        basePoolAmount: recalculated.basePoolAmount,
        extraBonusAmount: recalculated.extraBonusAmount,
        totalAdditionalAmount: recalculated.totalAdditionalAmount,
        netPoolForLayers: recalculated.netPoolForLayers,
        totalPeriodReceivedAmount: recalculated.totalPeriodReceivedAmount,
        overallRelativeWeight: recalculated.overallRelativeWeight,
        dedicatedGroupsTotalPool: recalculated.dedicatedGroupsTotalPool,
        dedicatedGroupsAllocatedTotal: recalculated.dedicatedGroupsAllocatedTotal,
        dedicatedGroupsExtraBonusTotal: recalculated.dedicatedGroupsExtraBonusTotal,
        dedicatedGroupsCount: recalculated.dedicatedGroupsCount,
        dedicatedMembersCount: recalculated.dedicatedMembersCount,
        dedicatedGroupSummaries: recalculated.dedicatedGroupSummaries,
        totalDistributedAmount: recalculated.totalDistributedAmount,
        residualAmount: recalculated.residualAmount,
        totalCandidates: recalculated.totalCandidates,
        totalEligible: recalculated.totalEligible,
        totalIneligible: recalculated.totalIneligible,
        amountPerE: recalculated.layers.E.amountPerEligible,
        amountPerT: recalculated.layers.T.amountPerEligible,
        amountPerO: recalculated.layers.O.amountPerEligible,
        layers: recalculated.layers
      },
      candidatesSnapshot: recalculated.candidates
    };
  }

  /**
   * Parser inteligente de regras a partir de texto / documento
   */
  static parseRulesFromText(text: string, currentConfig: BprRuleConfig): Partial<BprRuleConfig> {
    const patch: Partial<BprRuleConfig> = {};
    const cleanText = text.toLowerCase();

    // Detecção de Montante R$ (ex: "R$ 150.000,00" ou "150000")
    const montanteMatch = text.match(/R\$\s*([\d\.,]+)/i) || text.match(/montante\s*(?:total|de)?\s*(?:R\$)?\s*([\d\.,]+)/i);
    if (montanteMatch) {
      const rawNum = montanteMatch[1].replace(/\./g, '').replace(',', '.');
      const val = parseFloat(rawNum);
      if (!isNaN(val) && val > 0) patch.totalPoolAmount = val;
    }

    // Detecção de Ciclo / Período
    if (cleanText.includes('segundo semestre') || cleanText.includes('2º semestre') || cleanText.includes('março') || cleanText.includes('31/12')) {
      patch.cycle = 'ciclo_1';
    } else if (cleanText.includes('primeiro semestre') || cleanText.includes('1º semestre') || cleanText.includes('setembro') || cleanText.includes('30/06')) {
      patch.cycle = 'ciclo_2';
    }

    // Detecção de Percentuais das Camadas (E, T, O)
    const eMatch = text.match(/estrat[eé]gico[^\d%]*(\d+)\s*%/i) || text.match(/camada\s*e[^\d%]*(\d+)\s*%/i);
    const tMatch = text.match(/t[aá]tico[^\d%]*(\d+)\s*%/i) || text.match(/camada\s*t[^\d%]*(\d+)\s*%/i);
    const oMatch = text.match(/operacional[^\d%]*(\d+)\s*%/i) || text.match(/camada\s*o[^\d%]*(\d+)\s*%/i);

    const currentSplits = currentConfig.tierSplits;
    const newSplits = { ...currentSplits };

    if (eMatch) newSplits.E = parseInt(eMatch[1], 10);
    if (tMatch) newSplits.T = parseInt(tMatch[1], 10);
    if (oMatch) newSplits.O = parseInt(oMatch[1], 10);

    if (eMatch || tMatch || oMatch) {
      patch.tierSplits = newSplits;
    }

    // Detecção de Glosa / Inativos
    if (cleanText.includes('glosa') && (cleanText.includes('participam') || cleanText.includes('incluir') || cleanText.includes('farão jus'))) {
      patch.allowGlosados = true;
    }
    if (cleanText.includes('desligado') || cleanText.includes('inativo')) {
      if (cleanText.includes('incluir') || cleanText.includes('farão jus') || cleanText.includes('participam')) {
        patch.allowInativos = true;
      }
    }

    return patch;
  }

  /**
   * Resolve a chave canônica do perfil/usuário para persistência isolada de preferências do BPR.
   */
  static resolvePreferencesProfileKey(params?: { userId?: string | null; role?: string | null }): string {
    const cleanUserId = String(params?.userId || '')
      .trim()
      .replace(/[^a-zA-Z0-9._:@-]/g, '_');
    if (cleanUserId) {
      return `user:${cleanUserId}`;
    }
    const cleanRole = String(params?.role || 'admin')
      .trim()
      .toLowerCase()
      .replace(/[^a-zA-Z0-9._:@-]/g, '_');
    return `role:${cleanRole || 'admin'}`;
  }

  /**
   * Sanitiza configuração do BPR garantindo defaults de arrays e conformidade com o escopo RBAC ativo.
   */
  static sanitizeConfigForScope(
    config: BprRuleConfig,
    scopePolicy?: { canViewCltEstagio?: boolean; canViewPj?: boolean } | null
  ): BprRuleConfig {
    const rawLinks = Array.isArray(config.linkTypesFilter) ? config.linkTypesFilter : [];
    const sanitizedLinks = scopePolicy
      ? rawLinks.filter(lk => {
        const up = String(lk || '').trim().toUpperCase();
        if ((up === 'CLT' || up.includes('ESTAG') || up.includes('ESTÁG')) && scopePolicy.canViewCltEstagio === false) {
          return false;
        }
        if ((up === 'PJ' || up === 'MEI' || up.includes('TERCEIR')) && scopePolicy.canViewPj === false) {
          return false;
        }
        return true;
      })
      : [...rawLinks];

    const round1 = (v: number) => Math.max(0, Math.min(100, Number((Number(v) || 0).toFixed(1))));
    const rawMappedLayers = Array.isArray(config.additionalDeductionLayers)
      ? (config.additionalDeductionLayers as string[]).map(k => (k === 'OCLT' ? 'O' : k))
      : undefined;
    const rawDeductionLayers = rawMappedLayers
      ? ALL_CAMADAS.filter(k => rawMappedLayers.includes(k))
      : undefined;

    const normalizedDeductionSource: BprAdditionalDeductionSource | undefined =
      (config.additionalDeductionSource as string) === 'OCLT'
        ? 'O'
        : config.additionalDeductionSource;

    // Consolida eventual preferência v.02.64.15 (com OCLT separado) no montante único de O, preservando 1 casa decimal
    let migratedSplits = config.tierSplits;
    if (config.tierSplits) {
      const legacySplits = config.tierSplits as BprTierSplit & { OCLT?: number };
      const combinedO = (legacySplits.O || 0) + (legacySplits.OCLT || 0);
      migratedSplits = {
        E: round1(legacySplits.E || 0),
        T: round1(legacySplits.T || 0),
        O: round1(combinedO),
      };
    }

    let migratedAmounts = config.tierAmounts;
    if (config.tierAmounts) {
      const legacyAmt = config.tierAmounts as BprTierAmounts & { OCLT?: number };
      const combinedAmtO = Number(((legacyAmt.O || 0) + (legacyAmt.OCLT || 0)).toFixed(2));
      migratedAmounts = {
        E: Number((legacyAmt.E || 0).toFixed(2)),
        T: Number((legacyAmt.T || 0).toFixed(2)),
        O: combinedAmtO,
      };
    }

    return {
      ...config,
      ...(normalizedDeductionSource !== undefined ? { additionalDeductionSource: normalizedDeductionSource } : {}),
      tierSplits: migratedSplits,
      ...(migratedAmounts !== undefined ? { tierAmounts: migratedAmounts } : {}),
      ...(config.splitOperationalByLink !== undefined ? { splitOperationalByLink: Boolean(config.splitOperationalByLink) } : {}),
      ...(config.operationalSubAmounts && typeof config.operationalSubAmounts === 'object' ? {
        operationalSubAmounts: {
          O_PJ: Math.max(0, Number(Number(config.operationalSubAmounts.O_PJ || 0).toFixed(2))),
          O_CLT: Math.max(0, Number(Number(config.operationalSubAmounts.O_CLT || 0).toFixed(2))),
        }
      } : {}),
      ...(rawDeductionLayers !== undefined ? { additionalDeductionLayers: rawDeductionLayers } : {}),
      additionalAmounts: config.additionalAmounts && typeof config.additionalAmounts === 'object' ? { ...config.additionalAmounts } : {},
      additionalReasons: config.additionalReasons && typeof config.additionalReasons === 'object' ? { ...config.additionalReasons } : {},
      rateioOverrides: config.rateioOverrides && typeof config.rateioOverrides === 'object'
        ? Object.fromEntries(
            Object.entries(config.rateioOverrides)
              .filter(([, v]) => v && Number.isFinite(Number(v.amount)) && Number(v.amount) >= 0)
              .map(([empId, v]) => [
                empId,
                {
                  amount: Number(Number(v.amount).toFixed(2)),
                  targetLayers: Array.isArray(v.targetLayers)
                    ? ALL_CAMADAS.filter(k =>
                        v.targetLayers.some(t => ((t as string) === 'OCLT' ? 'O' : t) === k)
                      )
                    : [],
                  ...(v.reason ? { reason: String(v.reason).trim().slice(0, 120) } : {}),
                }
              ])
          )
        : {},
      lockedValues: config.lockedValues && typeof config.lockedValues === 'object'
        ? Object.fromEntries(
            Object.entries(config.lockedValues)
              .filter(([, v]) => v && Number.isFinite(Number(v.amount)) && Number(v.amount) >= 0)
              .map(([empId, v]) => [
                empId,
                {
                  amount: Number(Number(v.amount).toFixed(2)),
                  sourceLayers: Array.isArray(v.sourceLayers)
                    ? ALL_CAMADAS.filter(k =>
                        v.sourceLayers!.some(t => ((t as string) === 'OCLT' ? 'O' : t) === k)
                      )
                    : [],
                  ...(v.reason ? { reason: String(v.reason).trim().slice(0, 120) } : {}),
                }
              ])
          )
        : {},
      dedicatedGroups: Array.isArray(config.dedicatedGroups) ? config.dedicatedGroups : [],
      selectedGlosadosExceptions: Array.isArray(config.selectedGlosadosExceptions) ? config.selectedGlosadosExceptions : [],
      selectedInativosExceptions: Array.isArray(config.selectedInativosExceptions) ? config.selectedInativosExceptions : [],
      manuallyExcludedEmployeeIds: Array.isArray(config.manuallyExcludedEmployeeIds) ? config.manuallyExcludedEmployeeIds : [],
      companiesFilter: Array.isArray(config.companiesFilter) ? config.companiesFilter : [],
      linkTypesFilter: sanitizedLinks,
    };
  }

  /**
   * Resolve a preferência mais recente comparando carimbos updatedAt entre cache local e Supabase.
   */
  static mergePreferencesByFreshness(
    localPref: BprSimulatorPreferences | null,
    remotePref: BprSimulatorPreferences | null
  ): BprSimulatorPreferences | null {
    if (!localPref && !remotePref) return null;
    if (!remotePref) return localPref ? { ...localPref, source: localPref.source || 'local' } : null;
    if (!localPref) return { ...remotePref, source: 'supabase' };

    const parseTs = (iso?: string) => {
      const t = Date.parse(String(iso || ''));
      return Number.isFinite(t) ? t : 0;
    };

    const remoteTime = parseTs(remotePref.updatedAt);
    const localTime = parseTs(localPref.updatedAt);
    if (remoteTime >= localTime) {
      return { ...remotePref, source: 'supabase' };
    }
    return { ...localPref, source: 'local' };
  }

  /**
   * Resolve o rótulo canônico do semestre de referência a partir da vigência eletiva (periodStartDate/periodEndDate),
   * garantindo consistência mesmo quando o ciclo comercial/pagamento diverge (ex: 01/01..30/06 = 1º Semestre).
   */
  static resolveReferenceSemesterLabel(
    config: Pick<BprRuleConfig, 'cycle' | 'periodStartDate' | 'periodEndDate'>,
    format: 'long' | 'short' = 'long'
  ): string {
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
        return format === 'short' ? '1º Sem' : '1º Semestre';
      }
      if (startM >= 7 && startM <= 12 && endM >= 7 && endM <= 12) {
        return format === 'short' ? '2º Sem' : '2º Semestre';
      }
    }

    if (config?.cycle === 'ciclo_1') return format === 'short' ? '1º Sem' : '1º Semestre';
    if (config?.cycle === 'ciclo_2') return format === 'short' ? '2º Sem' : '2º Semestre';
    return format === 'short' ? 'Estudo' : 'Customizado';
  }

  /**
   * Calcula os valores reais distribuídos e os percentuais reais (E / T / O) de um cenário
   * considerando rateio líquido, fator de desempenho, adicionais individuais e grupos dedicados,
   * com método do maior resto garantindo soma exata de 100,0% quando houver distribuição.
   */
  static computeRealLayerDistribution(
    candidates?: BprCandidateResult[],
    fallbackLayers?: Partial<Record<BprCamada, Pick<BprLayerSummary, 'realDistributedAmount' | 'totalLayerAmount' | 'grossLayerAmount' | 'allocatedPercentage'>>>
  ): { amounts: Record<BprCamada, number>; percentages: Record<BprCamada, number>; totalAmount: number } {
    const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
    const amounts: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };

    if (Array.isArray(candidates) && candidates.length > 0) {
      candidates.forEach(c => {
        if (!c || !c.isEligible) return;
        const val = round2(Number(c.allocatedAmount || 0));
        if (val <= 0) return;
        const layerKey: BprCamada = (c.camada as string) === 'OCLT'
          ? 'O'
          : (c.camada === 'E' || c.camada === 'T' ? c.camada : 'O');
        amounts[layerKey] = round2(amounts[layerKey] + val);
      });
    }

    let totalAmount = round2(amounts.E + amounts.T + amounts.O);

    if (totalAmount <= 0 && fallbackLayers) {
      const fromLayerVal = (k: BprCamada, field: 'realDistributedAmount' | 'totalLayerAmount' | 'grossLayerAmount') =>
        Math.max(0, round2(Number(fallbackLayers[k]?.[field] || 0)));

      const realSum = round2(fromLayerVal('E', 'realDistributedAmount') + fromLayerVal('T', 'realDistributedAmount') + fromLayerVal('O', 'realDistributedAmount'));
      const netSum = round2(fromLayerVal('E', 'totalLayerAmount') + fromLayerVal('T', 'totalLayerAmount') + fromLayerVal('O', 'totalLayerAmount'));
      const grossSum = round2(fromLayerVal('E', 'grossLayerAmount') + fromLayerVal('T', 'grossLayerAmount') + fromLayerVal('O', 'grossLayerAmount'));

      const chosenField: 'realDistributedAmount' | 'totalLayerAmount' | 'grossLayerAmount' | null =
        realSum > 0 ? 'realDistributedAmount' : netSum > 0 ? 'totalLayerAmount' : grossSum > 0 ? 'grossLayerAmount' : null;

      if (chosenField) {
        ALL_CAMADAS.forEach(k => {
          amounts[k] = fromLayerVal(k, chosenField);
        });
        totalAmount = round2(amounts.E + amounts.T + amounts.O);
      }
    }

    const percentages: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    if (totalAmount <= 0) {
      return { amounts, percentages, totalAmount: 0 };
    }

    const items = ALL_CAMADAS.map((k, idx) => {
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
  }

  /**
   * Chave canônica de ciclo + ano para garantir unicidade do cenário baseline por ciclo.
   */
  static resolveScenarioCycleKey(
    config?: Pick<BprRuleConfig, 'cycle' | 'year' | 'periodStartDate' | 'periodEndDate'>
  ): string {
    if (!config) return 'Estudo_';
    return `${this.resolveReferenceSemesterLabel(config, 'short')}_${config.year || ''}`;
  }

  /**
   * Aplica ou remove o marcador oficial (isBaseline) de um cenário, garantindo unicidade apenas dentro do mesmo ciclo.
   */
  static applyBaselineFlagForCycle(
    scenarios: BprSavedScenario[],
    targetScenarioId: string,
    isBaseline: boolean,
    nowIso?: string
  ): BprSavedScenario[] {
    const target = scenarios.find(s => s.id === targetScenarioId);
    if (!target) return scenarios;
    const targetCycleKey = this.resolveScenarioCycleKey(target.config);
    const ts = nowIso || new Date().toISOString();

    return scenarios.map(s => {
      if (s.id === targetScenarioId) {
        return { ...s, isBaseline, updatedAt: ts };
      }
      if (isBaseline && s.isBaseline && this.resolveScenarioCycleKey(s.config) === targetCycleKey) {
        return { ...s, isBaseline: false, updatedAt: ts };
      }
      return s;
    });
  }

  /**
   * Compacta um cenário salvo removendo photoUrl (base64 pesados) dos snapshots sem perder dados financeiros.
   */
  static compactScenarioForStorage(scenario: BprSavedScenario): BprSavedScenario {
    const compactedCandidates = Array.isArray(scenario.candidatesSnapshot)
      ? scenario.candidatesSnapshot.map(c => {
        if (!c || !c.photoUrl) return c;
        const rest = { ...c };
        delete rest.photoUrl;
        return rest;
      })
      : [];

    return {
      ...scenario,
      candidatesSnapshot: compactedCandidates,
    };
  }

  private static loadDeletedScenarioIds(): string[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(BPR_DELETED_SCENARIOS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
    } catch {
      return [];
    }
  }

  private static saveDeletedScenarioIds(ids: string[]): void {
    if (typeof window === 'undefined') return;
    try {
      const deduped = Array.from(new Set(ids.filter(Boolean))).slice(0, 100);
      localStorage.setItem(BPR_DELETED_SCENARIOS_KEY, JSON.stringify(deduped));
    } catch { }
  }

  private static recordDeletedScenarioId(id: string): string[] {
    const next = Array.from(new Set([id, ...this.loadDeletedScenarioIds()])).slice(0, 100);
    this.saveDeletedScenarioIds(next);
    return next;
  }

  private static removeDeletedScenarioId(id: string): string[] {
    const next = this.loadDeletedScenarioIds().filter(x => x !== id);
    this.saveDeletedScenarioIds(next);
    return next;
  }

  private static persistScenariosToLocalStorage(scenarios: BprSavedScenario[]): void {
    if (typeof window === 'undefined') return;
    const compacted = scenarios.slice(0, 50).map(s => this.compactScenarioForStorage(s));
    try {
      localStorage.setItem(BPR_SCENARIOS_STORAGE_KEY, JSON.stringify(compacted));
      return;
    } catch {
      // Fallback progressivo para QuotaExceededError: mantém snapshot completo apenas nos mais recentes
      for (const keepCount of [5, 3, 1, 0]) {
        try {
          const reduced = compacted.map((s, idx) =>
            idx < keepCount ? s : { ...s, candidatesSnapshot: [] }
          );
          localStorage.setItem(BPR_SCENARIOS_STORAGE_KEY, JSON.stringify(reduced));
          return;
        } catch {
          // tenta reduzir ainda mais
        }
      }
    }
  }

  /**
   * Mescla cenários salvos locais e remotos por ID, preservando a versão mais recente (até 50 itens)
   * e respeitando IDs excluídos (tombstones).
   */
  static mergeScenariosByFreshness(
    localScenarios: BprSavedScenario[] = [],
    remoteScenarios: BprSavedScenario[] = [],
    deletedIds: string[] = []
  ): BprSavedScenario[] {
    const deletedSet = new Set(deletedIds || []);
    const byId = new Map<string, BprSavedScenario>();
    const parseTs = (s?: BprSavedScenario) => {
      const t = Date.parse(String(s?.updatedAt || s?.createdAt || ''));
      return Number.isFinite(t) ? t : 0;
    };

    const consider = (list: BprSavedScenario[]) => {
      for (const item of list || []) {
        if (!item || !item.id || deletedSet.has(item.id)) continue;
        const prev = byId.get(item.id);
        if (!prev || parseTs(item) >= parseTs(prev)) {
          byId.set(item.id, item);
        }
      }
    };

    consider(localScenarios);
    consider(remoteScenarios);

    return Array.from(byId.values())
      .sort((a, b) => parseTs(b) - parseTs(a))
      .slice(0, 50);
  }

  /**
   * Lê preferências em cache local para um profileKey (com fallback suave para a chave legada sem timestamp).
   */
  static loadLocalPreferences(profileKey: string): BprSimulatorPreferences | null {
    if (typeof window === 'undefined') return null;
    try {
      const profileRaw = localStorage.getItem(`${BPR_PREFS_STORAGE_PREFIX}${profileKey}`);
      if (profileRaw) {
        const parsed = JSON.parse(profileRaw);
        if (parsed && parsed.config) {
          return parsed as BprSimulatorPreferences;
        }
      }
      const legacyConfig = this.loadSavedConfig();
      if (legacyConfig) {
        return {
          profileKey,
          config: legacyConfig,
          updatedAt: '1970-01-01T00:00:00.000Z',
          source: 'local',
        };
      }
    } catch { }
    return null;
  }

  /**
   * Salva preferências localmente por profileKey e mantém BPR_STORAGE_KEY atualizado para retrocompatibilidade.
   */
  static saveLocalPreferences(pref: BprSimulatorPreferences): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(`${BPR_PREFS_STORAGE_PREFIX}${pref.profileKey}`, JSON.stringify(pref));
      localStorage.setItem(BPR_STORAGE_KEY, JSON.stringify(pref.config));
    } catch { }
  }

  /**
   * Carrega e sincroniza preferências do BPR para o perfil/usuário a partir do Supabase com fallback local.
   */
  static async loadPreferencesAsync(params?: {
    userId?: string | null;
    role?: string | null;
    scopePolicy?: { canViewCltEstagio?: boolean; canViewPj?: boolean } | null;
  }): Promise<BprPreferencesSyncResult> {
    const profileKey = this.resolvePreferencesProfileKey(params);
    const localPref = this.loadLocalPreferences(profileKey);

    try {
      const { data, error } = await this.withTimeout(
        supabase
          .from('employees')
          .select('metadata')
          .eq('full_name', GLOBAL_CONFIG_NAME)
          .maybeSingle()
      );

      if (error) {
        const sanitizedLocal = localPref
          ? { ...localPref, config: this.sanitizeConfigForScope(localPref.config, params?.scopePolicy), source: 'local' as const }
          : null;
        return { preferences: sanitizedLocal, syncStatus: 'local_fallback', error: error.message };
      }

      const remoteMap = (data?.metadata?.bpr_preferences_by_profile || {}) as Record<string, BprSimulatorPreferences>;
      const remotePref = remoteMap[profileKey] || null;
      const merged = this.mergePreferencesByFreshness(localPref, remotePref);

      if (!merged) {
        return { preferences: null, syncStatus: 'synced' };
      }

      const normalized: BprSimulatorPreferences = {
        ...merged,
        profileKey,
        config: this.sanitizeConfigForScope(merged.config, params?.scopePolicy),
      };

      if (normalized.source === 'supabase') {
        this.saveLocalPreferences(normalized);
      }

      return { preferences: normalized, syncStatus: 'synced' };
    } catch (err) {
      const sanitizedLocal = localPref
        ? { ...localPref, config: this.sanitizeConfigForScope(localPref.config, params?.scopePolicy), source: 'local' as const }
        : null;
      return {
        preferences: sanitizedLocal,
        syncStatus: 'local_fallback',
        error: err instanceof Error ? err.message : 'Erro desconhecido ao ler preferências BPR',
      };
    }
  }

  /**
   * Persiste preferências do BPR no cache local e no Supabase (metadata.bpr_preferences_by_profile).
   */
  static async savePreferencesAsync(params: {
    config: BprRuleConfig;
    targetMultiples?: Record<BprCamada, number>;
    userId?: string | null;
    role?: string | null;
    scopePolicy?: { canViewCltEstagio?: boolean; canViewPj?: boolean } | null;
  }): Promise<BprPreferencesSyncResult> {
    const profileKey = this.resolvePreferencesProfileKey(params);
    const sanitizedConfig = this.sanitizeConfigForScope(params.config, params.scopePolicy);
    const nowIso = new Date().toISOString();

    const pref: BprSimulatorPreferences = {
      profileKey,
      config: sanitizedConfig,
      ...(params.targetMultiples ? { targetMultiples: { ...params.targetMultiples } } : {}),
      updatedAt: nowIso,
      updatedByRole: params.role || 'admin',
      source: 'local',
    };

    this.saveLocalPreferences(pref);

    try {
      const { data, error: fetchError } = await this.withTimeout(
        supabase
          .from('employees')
          .select('metadata')
          .eq('full_name', GLOBAL_CONFIG_NAME)
          .maybeSingle()
      );

      if (fetchError || !data) {
        return {
          preferences: pref,
          syncStatus: 'local_fallback',
          error: fetchError?.message || 'Registro global __SYSTEM_GLOBAL_CONFIG__ não encontrado',
        };
      }

      const existingMetadata = (data.metadata || {}) as GlobalBprMetadataRecord;
      const existingPrefsMap = (existingMetadata.bpr_preferences_by_profile || {}) as Record<string, BprSimulatorPreferences>;
      const remotePref: BprSimulatorPreferences = { ...pref, source: 'supabase' };

      const { error: updateError } = await this.withTimeout(
        supabase
          .from('employees')
          .update({
            metadata: {
              ...existingMetadata,
              bpr_preferences_by_profile: {
                ...existingPrefsMap,
                [profileKey]: remotePref,
              },
              last_bpr_preferences_update: nowIso,
            },
          })
          .eq('full_name', GLOBAL_CONFIG_NAME)
      );

      if (updateError) {
        return { preferences: pref, syncStatus: 'local_fallback', error: updateError.message };
      }

      this.saveLocalPreferences(remotePref);
      return { preferences: remotePref, syncStatus: 'synced' };
    } catch (err) {
      return {
        preferences: pref,
        syncStatus: 'local_fallback',
        error: err instanceof Error ? err.message : 'Erro ao sincronizar preferências no Supabase',
      };
    }
  }

  /**
   * Salva a configuração atual no cache local
   */
  static saveConfig(config: BprRuleConfig): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(BPR_STORAGE_KEY, JSON.stringify(config));
    } catch { }
  }

  /**
   * Carrega a última configuração salva
   */
  static loadSavedConfig(): BprRuleConfig | null {
    if (typeof window === 'undefined') return null;
    try {
      const data = localStorage.getItem(BPR_STORAGE_KEY);
      if (data) return JSON.parse(data);
    } catch { }
    return null;
  }

  /**
   * Salva um cenário de apuração no cache local (já compactado e resiliente a quota do navegador)
   */
  static saveScenario(scenario: BprSavedScenario): void {
    if (typeof window === 'undefined') return;
    const compacted = this.compactScenarioForStorage(scenario);
    this.removeDeletedScenarioId(compacted.id);
    const existing = this.loadSavedScenarios();
    let updated = [compacted, ...existing.filter(s => s.id !== compacted.id)].slice(0, 50);
    if (compacted.isBaseline) {
      updated = this.applyBaselineFlagForCycle(updated, compacted.id, true, compacted.updatedAt || compacted.createdAt);
    }
    this.persistScenariosToLocalStorage(updated);
  }

  /**
   * Carrega a lista de cenários salvos
   */
  static loadSavedScenarios(): BprSavedScenario[] {
    if (typeof window === 'undefined') return [];
    const deletedSet = new Set(this.loadDeletedScenarioIds());
    try {
      const data = localStorage.getItem(BPR_SCENARIOS_STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        return Array.isArray(parsed) ? parsed.filter((s: BprSavedScenario) => s && s.id && !deletedSet.has(s.id)) : [];
      }
      // Migração suave de histórico anterior se houver
      const legacyRuns = localStorage.getItem(BPR_RUNS_STORAGE_KEY);
      if (legacyRuns) {
        const parsed = JSON.parse(legacyRuns) as unknown;
        return (Array.isArray(parsed) ? parsed : [])
          .filter((r): r is Partial<BprSavedRun> & { id: string } =>
            Boolean(r && typeof r === 'object' && 'id' in r && typeof (r as { id?: unknown }).id === 'string' && !deletedSet.has((r as { id: string }).id))
          )
          .map((r): BprSavedScenario => ({
            id: r.id,
            name: r.name || 'Cenário Salvo',
            studyDate: r.createdAt ? r.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
            criteriaDescription: 'Critérios padrão do ciclo',
            createdAt: r.createdAt || new Date().toISOString(),
            config: r.config || this.getDefaultConfig('ciclo_1', new Date().getFullYear()),
            summary: {
              ...(r.summary || {
                totalPoolAmount: 0,
                totalDistributedAmount: 0,
                totalEligible: 0,
                amountPerE: 0,
                amountPerT: 0,
                amountPerO: 0,
              }),
              residualAmount: 0,
              totalCandidates: r.summary?.totalEligible || 0,
              totalIneligible: 0,
              layers: (r.summary?.layers || {}) as Record<BprCamada, BprLayerSummary>,
            },
            candidatesSnapshot: [],
          }));
      }
    } catch { }
    return [];
  }

  /**
   * Remove um cenário salvo do cache local e registra tombstone
   */
  static deleteScenario(id: string): void {
    if (typeof window === 'undefined') return;
    this.recordDeletedScenarioId(id);
    const existing = this.loadSavedScenarios();
    const updated = existing.filter(s => s.id !== id);
    this.persistScenariosToLocalStorage(updated);
  }

  /**
   * Salva um cenário de forma assíncrona (LocalStorage + Supabase __SYSTEM_GLOBAL_CONFIG__)
   */
  static async saveScenarioAsync(scenario: BprSavedScenario): Promise<{ scenarios: BprSavedScenario[]; syncStatus: 'synced' | 'local_fallback' }> {
    const compacted = this.compactScenarioForStorage(scenario);
    if (typeof window === 'undefined') {
      return { scenarios: [compacted], syncStatus: 'local_fallback' };
    }

    // 1. Atualiza tombstones e cache local imediatamente
    const localDeletedAfterRestore = this.removeDeletedScenarioId(compacted.id);
    this.saveScenario(compacted);
    const localScenarios = this.loadSavedScenarios();
    let optimisticLocal = [compacted, ...localScenarios.filter(s => s.id !== compacted.id)].slice(0, 50);
    if (compacted.isBaseline) {
      optimisticLocal = this.applyBaselineFlagForCycle(optimisticLocal, compacted.id, true, compacted.updatedAt || compacted.createdAt);
    }

    // 2. Persistir no Supabase no registro global __SYSTEM_GLOBAL_CONFIG__ (compactado e sem duplicação bpr_runs)
    try {
      const { data, error: fetchError } = await this.withTimeout(
        supabase
          .from('employees')
          .select('metadata')
          .eq('full_name', GLOBAL_CONFIG_NAME)
          .maybeSingle(),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (fetchError || !data) {
        return { scenarios: optimisticLocal, syncStatus: 'local_fallback' };
      }

      const existingMetadata = (data.metadata || {}) as GlobalBprMetadataRecord;
      const remoteRaw: BprSavedScenario[] =
        (Array.isArray(existingMetadata.bpr_scenarios) && existingMetadata.bpr_scenarios.length > 0
          ? existingMetadata.bpr_scenarios
          : existingMetadata.bpr_runs) || [];
      const remoteDeletedIds: string[] = Array.isArray(existingMetadata.bpr_deleted_scenario_ids)
        ? existingMetadata.bpr_deleted_scenario_ids
        : [];
      const nextDeletedIds = Array.from(new Set([...remoteDeletedIds, ...localDeletedAfterRestore]))
        .filter(id => id !== compacted.id)
        .slice(0, 100);

      let mergedScenarios = this.mergeScenariosByFreshness(
        optimisticLocal,
        [compacted, ...remoteRaw],
        nextDeletedIds
      ).map(s => this.compactScenarioForStorage(s));
      if (compacted.isBaseline) {
        mergedScenarios = this.applyBaselineFlagForCycle(mergedScenarios, compacted.id, true, compacted.updatedAt || compacted.createdAt);
      }

      const nowIso = new Date().toISOString();
      const { error: updateError } = await this.withTimeout(
        supabase
          .from('employees')
          .update({
            metadata: {
              ...existingMetadata,
              bpr_scenarios: mergedScenarios,
              bpr_runs: [], // Limpa espelho legado duplicado para manter payload leve no Supabase
              bpr_deleted_scenario_ids: nextDeletedIds,
              last_bpr_scenario_update: nowIso
            }
          })
          .eq('full_name', GLOBAL_CONFIG_NAME),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (updateError) {
        console.warn('Erro ao gravar cenário BPR no Supabase:', updateError.message);
        return { scenarios: optimisticLocal, syncStatus: 'local_fallback' };
      }

      this.saveDeletedScenarioIds(nextDeletedIds);
      this.persistScenariosToLocalStorage(mergedScenarios);
      return { scenarios: mergedScenarios, syncStatus: 'synced' };
    } catch (e) {
      console.warn('Persistência Supabase BPR fallback para local', e);
      return { scenarios: optimisticLocal, syncStatus: 'local_fallback' };
    }
  }

  /**
   * Carrega cenários salvos mesclando cache local e Supabase (__SYSTEM_GLOBAL_CONFIG__) com suporte a tombstones
   */
  static async loadSavedScenariosAsync(): Promise<{ scenarios: BprSavedScenario[]; syncStatus: 'synced' | 'local_fallback' }> {
    const localDeleted = this.loadDeletedScenarioIds();
    const localScenarios = this.loadSavedScenarios();
    try {
      const { data, error } = await this.withTimeout(
        supabase
          .from('employees')
          .select('metadata')
          .eq('full_name', GLOBAL_CONFIG_NAME)
          .maybeSingle(),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (error || !data) {
        return { scenarios: localScenarios, syncStatus: 'local_fallback' };
      }

      const existingMetadata = (data.metadata || {}) as GlobalBprMetadataRecord;
      const remoteDeleted: string[] = Array.isArray(existingMetadata.bpr_deleted_scenario_ids)
        ? existingMetadata.bpr_deleted_scenario_ids
        : [];
      const mergedDeletedIds = Array.from(new Set([...localDeleted, ...remoteDeleted])).slice(0, 100);

      const remoteScenarios: BprSavedScenario[] =
        (Array.isArray(existingMetadata.bpr_scenarios) && existingMetadata.bpr_scenarios.length > 0
          ? existingMetadata.bpr_scenarios
          : existingMetadata.bpr_runs) || [];
      const merged = this.mergeScenariosByFreshness(
        localScenarios,
        remoteScenarios,
        mergedDeletedIds
      ).map(s => this.compactScenarioForStorage(s));

      this.saveDeletedScenarioIds(mergedDeletedIds);
      this.persistScenariosToLocalStorage(merged);

      return { scenarios: merged, syncStatus: 'synced' };
    } catch {
      return { scenarios: localScenarios, syncStatus: 'local_fallback' };
    }
  }

  /**
   * Exclui um cenário de forma definitiva (LocalStorage + tombstone + Supabase)
   */
  static async deleteScenarioAsync(id: string): Promise<{ scenarios: BprSavedScenario[]; syncStatus: 'synced' | 'local_fallback' }> {
    if (typeof window === 'undefined') {
      return { scenarios: [], syncStatus: 'local_fallback' };
    }
    const localDeleted = this.recordDeletedScenarioId(id);
    this.deleteScenario(id);
    const localRemaining = this.loadSavedScenarios();

    try {
      const { data, error: fetchError } = await this.withTimeout(
        supabase
          .from('employees')
          .select('metadata')
          .eq('full_name', GLOBAL_CONFIG_NAME)
          .maybeSingle(),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (fetchError || !data) {
        return { scenarios: localRemaining, syncStatus: 'local_fallback' };
      }

      const existingMetadata = (data.metadata || {}) as GlobalBprMetadataRecord;
      const remoteDeleted: string[] = Array.isArray(existingMetadata.bpr_deleted_scenario_ids)
        ? existingMetadata.bpr_deleted_scenario_ids
        : [];
      const nextDeletedIds = Array.from(new Set([id, ...localDeleted, ...remoteDeleted])).slice(0, 100);

      const remoteRaw: BprSavedScenario[] =
        (Array.isArray(existingMetadata.bpr_scenarios) && existingMetadata.bpr_scenarios.length > 0
          ? existingMetadata.bpr_scenarios
          : existingMetadata.bpr_runs) || [];

      const remainingMerged = this.mergeScenariosByFreshness(
        localRemaining,
        remoteRaw,
        nextDeletedIds
      ).map(s => this.compactScenarioForStorage(s));

      const { error: updateError } = await this.withTimeout(
        supabase
          .from('employees')
          .update({
            metadata: {
              ...existingMetadata,
              bpr_scenarios: remainingMerged,
              bpr_runs: [],
              bpr_deleted_scenario_ids: nextDeletedIds,
              last_bpr_scenario_update: new Date().toISOString()
            }
          })
          .eq('full_name', GLOBAL_CONFIG_NAME),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (updateError) {
        console.warn('Erro ao excluir cenário no Supabase:', updateError.message);
        return { scenarios: localRemaining, syncStatus: 'local_fallback' };
      }

      this.saveDeletedScenarioIds(nextDeletedIds);
      this.persistScenariosToLocalStorage(remainingMerged);
      return { scenarios: remainingMerged, syncStatus: 'synced' };
    } catch (e) {
      console.warn('Erro ao excluir cenário no Supabase', e);
      return { scenarios: localRemaining, syncStatus: 'local_fallback' };
    }
  }

  /**
   * Define ou remove o marcador oficial (isBaseline) de um cenário no cache local e no Supabase,
   * garantindo exclusividade por ciclo+ano e persistência entre recarregamentos.
   */
  static async setScenarioBaselineAsync(
    scenarioId: string,
    isBaseline: boolean
  ): Promise<{ scenarios: BprSavedScenario[]; syncStatus: 'synced' | 'local_fallback' }> {
    const nowIso = new Date().toISOString();
    const localUpdated = this.applyBaselineFlagForCycle(
      this.loadSavedScenarios(),
      scenarioId,
      isBaseline,
      nowIso
    ).map(s => this.compactScenarioForStorage(s));

    if (typeof window === 'undefined') {
      return { scenarios: localUpdated, syncStatus: 'local_fallback' };
    }

    this.persistScenariosToLocalStorage(localUpdated);

    try {
      const { data, error: fetchError } = await this.withTimeout(
        supabase
          .from('employees')
          .select('metadata')
          .eq('full_name', GLOBAL_CONFIG_NAME)
          .maybeSingle(),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (fetchError || !data) {
        return { scenarios: localUpdated, syncStatus: 'local_fallback' };
      }

      const existingMetadata = (data.metadata || {}) as Record<string, unknown>;
      const bprScenariosList = Array.isArray(existingMetadata.bpr_scenarios)
        ? (existingMetadata.bpr_scenarios as BprSavedScenario[])
        : [];
      const bprRunsList = Array.isArray(existingMetadata.bpr_runs)
        ? (existingMetadata.bpr_runs as BprSavedScenario[])
        : [];
      const remoteRaw: BprSavedScenario[] = bprScenariosList.length > 0 ? bprScenariosList : bprRunsList;
      const localDeleted = this.loadDeletedScenarioIds();
      const remoteDeleted: string[] = Array.isArray(existingMetadata.bpr_deleted_scenario_ids)
        ? (existingMetadata.bpr_deleted_scenario_ids as string[])
        : [];
      const mergedDeletedIds = Array.from(new Set([...localDeleted, ...remoteDeleted])).slice(0, 100);

      const merged = this.applyBaselineFlagForCycle(
        this.mergeScenariosByFreshness(localUpdated, remoteRaw, mergedDeletedIds),
        scenarioId,
        isBaseline,
        nowIso
      ).map(s => this.compactScenarioForStorage(s));

      const { error: updateError } = await this.withTimeout(
        supabase
          .from('employees')
          .update({
            metadata: {
              ...existingMetadata,
              bpr_scenarios: merged,
              bpr_runs: [],
              bpr_deleted_scenario_ids: mergedDeletedIds,
              last_bpr_scenario_update: nowIso
            }
          })
          .eq('full_name', GLOBAL_CONFIG_NAME),
        BPR_SCENARIO_CLOUD_TIMEOUT_MS
      );

      if (updateError) {
        console.warn('Erro ao persistir referência oficial BPR no Supabase:', updateError.message);
        return { scenarios: localUpdated, syncStatus: 'local_fallback' };
      }

      this.saveDeletedScenarioIds(mergedDeletedIds);
      this.persistScenariosToLocalStorage(merged);
      return { scenarios: merged, syncStatus: 'synced' };
    } catch (e) {
      console.warn('Persistência baseline BPR fallback para local', e);
      return { scenarios: localUpdated, syncStatus: 'local_fallback' };
    }
  }

  /**
   * Aliases para compatibilidade com BprSavedRun
   */
  static async saveBprRunAsync(run: BprSavedScenario): Promise<void> {
    await this.saveScenarioAsync(run);
  }

  static loadSavedRuns(): BprSavedScenario[] {
    return this.loadSavedScenarios();
  }

  /**
   * Constrói de forma pura um patch de valores fixados (travados) em lote para uma lista de IDs,
   * ignorando não elegíveis e preservando arredondamento exato para 2 casas decimais.
   */
  static buildBatchLockedValuesPatch(
    candidates: BprCandidateResult[],
    selectedEmployeeIds: string[],
    options: {
      amount: number;
      sourceLayers?: BprCamada[];
      reason?: string;
    }
  ): {
    lockedValuesPatch: Record<string, BprLockedValue>;
    appliedIds: string[];
    skippedIneligibleIds: string[];
    totalLockedAmount: number;
  } {
    const round2 = (v: number) => Number((Number(v) || 0).toFixed(2));
    const parsedAmt = Number(options.amount);
    const amount = Number.isFinite(parsedAmt) && parsedAmt >= 0 ? round2(parsedAmt) : 0;
    const rawSources = Array.isArray(options.sourceLayers) ? options.sourceLayers : [];
    const sourceLayers: BprCamada[] = ALL_CAMADAS.filter(k => rawSources.includes(k));
    const cleanReason = (options.reason || '').trim().slice(0, 120) || 'Pré-travamento em lote';

    const byId = new Map<string, BprCandidateResult>();
    (candidates || []).forEach(c => {
      if (c && c.employeeId) byId.set(c.employeeId, c);
    });

    const uniqueIds = Array.from(new Set((selectedEmployeeIds || []).filter(Boolean)));
    const lockedValuesPatch: Record<string, BprLockedValue> = {};
    const appliedIds: string[] = [];
    const skippedIneligibleIds: string[] = [];
    let totalLockedAmount = 0;

    uniqueIds.forEach(empId => {
      const cand = byId.get(empId);
      if (!cand || !cand.isEligible) {
        skippedIneligibleIds.push(empId);
        return;
      }
      const effectiveSources = sourceLayers.length > 0 ? sourceLayers : [cand.camada];
      lockedValuesPatch[empId] = {
        amount,
        sourceLayers: effectiveSources,
        reason: cleanReason,
      };
      appliedIds.push(empId);
      totalLockedAmount = round2(totalLockedAmount + amount);
    });

    return {
      lockedValuesPatch,
      appliedIds,
      skippedIneligibleIds,
      totalLockedAmount,
    };
  }

  /**
   * Exporta valores fixados (ou modelo completo com todos os elegíveis) em CSV compatível com Excel (BOM UTF-8 + ';').
   */
  static exportLockedValuesCsv(
    candidates: BprCandidateResult[],
    lockedValues?: Record<string, BprLockedValue>,
    includeAllEligibleTemplate: boolean = false
  ): string {
    const lockMap = lockedValues || {};
    const header = 'employee_id;favorecido;empresa;camada;valor_fixado;camadas_origem;motivo';
    const sanitizeCsvCell = (val: string) => {
      const clean = String(val ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
      return clean.includes(';') || clean.includes('"') ? `"${clean}"` : clean;
    };

    const rows: string[] = [header];
    (candidates || []).forEach(c => {
      if (!c || !c.isEligible) return;
      const locked = lockMap[c.employeeId];
      if (!includeAllEligibleTemplate && !locked) return;

      const amt = locked ? Number(locked.amount || 0) : Number(c.allocatedAmount || c.rateioAmount || 0);
      const amtStr = amt.toFixed(2).replace('.', ',');
      const sources = (locked?.sourceLayers && locked.sourceLayers.length > 0)
        ? locked.sourceLayers.join('+')
        : c.camada;
      const reason = locked?.reason || '';
      const visual = this.resolveCandidateVisualCamada(c);
      const camadaStr = visual === 'O_PJ' ? 'Operacional - PJ' : visual === 'O_CLT' ? 'Operacional - CLT' : visual === 'E' ? 'Estratégico' : 'Tático';
      const displayName = c.corporateName || c.name;

      rows.push([
        sanitizeCsvCell(c.employeeId),
        sanitizeCsvCell(displayName),
        sanitizeCsvCell(c.company),
        sanitizeCsvCell(camadaStr),
        sanitizeCsvCell(amtStr),
        sanitizeCsvCell(sources),
        sanitizeCsvCell(reason),
      ].join(';'));
    });

    return `\uFEFF${rows.join('\n')}`;
  }

  /**
   * Analisa entrada em lote via JSON ou CSV/TSV colado do Excel para pré-travar valores no BPR.
   */
  static parseBatchLockedValuesImport(
    rawText: string,
    candidates: BprCandidateResult[]
  ): {
    matched: Array<{
      employeeId: string;
      displayName: string;
      camada: BprCamada;
      amount: number;
      sourceLayers: BprCamada[];
      reason?: string;
    }>;
    unmatchedLines: string[];
    totalLockedAmount: number;
  } {
    const cleanInput = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!cleanInput) {
      return { matched: [], unmatchedLines: [], totalLockedAmount: 0 };
    }

    const round2 = (v: number) => Number((Number(v) || 0).toFixed(2));
    const normStr = (s: string) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const parseMoney = (raw: unknown): number | null => {
      if (typeof raw === 'number') {
        return Number.isFinite(raw) && raw >= 0 ? round2(raw) : null;
      }
      let s = String(raw ?? '').replace(/r\$/gi, '').replace(/\s+/g, '').trim();
      if (!s) return null;
      if (s.includes('-')) return null;
      if (s.includes(',')) {
        const lastComma = s.lastIndexOf(',');
        const lastDot = s.lastIndexOf('.');
        if (lastDot !== -1 && lastComma > lastDot) {
          s = s.replace(/\./g, '').replace(',', '.');
        } else if (lastDot !== -1 && lastDot > lastComma) {
          s = s.replace(/,/g, '');
        } else {
          s = s.replace(',', '.');
        }
      } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
        s = s.replace(/\./g, '');
      }
      const num = Number(s);
      return Number.isFinite(num) && num >= 0 ? round2(num) : null;
    };

    const parseLayers = (raw: unknown, fallback: BprCamada): BprCamada[] => {
      if (Array.isArray(raw)) {
        const list = ALL_CAMADAS.filter(k => raw.some(x => String(x).toUpperCase().trim() === k));
        return list.length > 0 ? list : [fallback];
      }
      const txt = String(raw ?? '').toUpperCase();
      if (!txt.trim()) return [fallback];
      const tokens = txt.split(/[+,/\s|;]+/).map(t => t.trim()).filter(Boolean);
      const found = ALL_CAMADAS.filter(k => tokens.includes(k));
      return found.length > 0 ? found : [fallback];
    };

    const byId = new Map<string, BprCandidateResult>();
    const byNormName = new Map<string, BprCandidateResult>();
    (candidates || []).forEach(c => {
      if (!c) return;
      byId.set(c.employeeId, c);
      const names = [c.corporateName || '', c.name || ''].map(normStr).filter(Boolean);
      names.forEach(n => {
        const prev = byNormName.get(n);
        if (!prev || (!prev.isEligible && c.isEligible)) {
          byNormName.set(n, c);
        }
      });
    });

    const resolveCand = (idOrName: string, nameHint?: string): BprCandidateResult | undefined => {
      const k1 = String(idOrName || '').trim();
      if (k1 && byId.has(k1)) return byId.get(k1);
      const k2 = String(nameHint || idOrName || '').trim();
      if (k2) {
        const found = byNormName.get(normStr(k2));
        if (found) return found;
      }
      return undefined;
    };

    const matchedById = new Map<string, {
      employeeId: string;
      displayName: string;
      camada: BprCamada;
      amount: number;
      sourceLayers: BprCamada[];
      reason?: string;
    }>();
    const unmatchedLines: string[] = [];

    const recordCandidate = (
      cand: BprCandidateResult | undefined,
      amount: number | null,
      rawLayers: unknown,
      reasonRaw: unknown,
      sourceDesc: string
    ) => {
      if (!cand || !cand.isEligible || amount === null) {
        unmatchedLines.push(sourceDesc);
        return;
      }
      const reasonClean = String(reasonRaw ?? '').trim().slice(0, 120) || undefined;
      matchedById.set(cand.employeeId, {
        employeeId: cand.employeeId,
        displayName: cand.corporateName || cand.name,
        camada: cand.camada,
        amount,
        sourceLayers: parseLayers(rawLayers, cand.camada),
        ...(reasonClean ? { reason: reasonClean } : {}),
      });
    };

    if (cleanInput.startsWith('{') || cleanInput.startsWith('[')) {
      try {
        const parsed = JSON.parse(cleanInput) as unknown;
        if (Array.isArray(parsed)) {
          parsed.forEach((item, idx) => {
            if (!item || typeof item !== 'object') {
              unmatchedLines.push(`Item JSON #${idx + 1}`);
              return;
            }
            const rec = item as Record<string, unknown>;
            const idStr = String(rec.employeeId ?? rec.id ?? rec.employee_id ?? '');
            const nameStr = String(rec.favorecido ?? rec.name ?? '');
            const amt = parseMoney(rec.amount ?? rec.valor ?? rec.valor_fixado);
            const cand = resolveCand(idStr, nameStr);
            recordCandidate(
              cand,
              amt,
              rec.sourceLayers ?? rec.camadas_origem,
              rec.reason ?? rec.motivo,
              nameStr || idStr || `Item JSON #${idx + 1}`
            );
          });
        } else if (parsed && typeof parsed === 'object') {
          Object.entries(parsed as Record<string, unknown>).forEach(([empId, val]) => {
            const cand = resolveCand(empId);
            if (val && typeof val === 'object') {
              const rec = val as Record<string, unknown>;
              recordCandidate(
                cand,
                parseMoney(rec.amount ?? rec.valor),
                rec.sourceLayers ?? rec.camadas_origem,
                rec.reason ?? rec.motivo,
                empId
              );
            } else {
              recordCandidate(cand, parseMoney(val), undefined, undefined, empId);
            }
          });
        }
        const matched = Array.from(matchedById.values());
        const totalLockedAmount = round2(matched.reduce((s, m) => s + m.amount, 0));
        return { matched, unmatchedLines, totalLockedAmount };
      } catch {
        // Fallback para tentativa como texto/CSV caso não seja JSON válido
      }
    }

    const lines = cleanInput.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const splitDelimitedLine = (line: string, delim: string): string[] => {
      const cells: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i += 1;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delim && !inQuotes) {
          cells.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };

    lines.forEach((line, lineIdx) => {
      const delim = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',';
      const cols = splitDelimitedLine(line, delim);
      const firstNorm = normStr(cols[0] || '');
      const secondNorm = normStr(cols[1] || '');
      if (
        lineIdx === 0 &&
        (firstNorm === 'employee_id' || firstNorm === 'id' || firstNorm === 'favorecido' || firstNorm === 'nome' || secondNorm === 'favorecido')
      ) {
        return; // Ignora cabeçalho CSV
      }

      if (cols.length >= 5 && parseMoney(cols[4]) !== null) {
        // Formato completo exportado: employee_id;favorecido;empresa;camada;valor_fixado;camadas_origem;motivo
        const cand = resolveCand(cols[0], cols[1]);
        recordCandidate(cand, parseMoney(cols[4]), cols[5], cols[6], line);
      } else if (cols.length >= 2) {
        // Formato compacto colado do Excel: Favorecido (ou ID) ; Valor ; [Origens] ; [Motivo]
        const cand = resolveCand(cols[0], cols[0]);
        recordCandidate(cand, parseMoney(cols[1]), cols[2], cols[3], line);
      } else {
        unmatchedLines.push(line);
      }
    });

    const matched = Array.from(matchedById.values());
    const totalLockedAmount = round2(matched.reduce((s, m) => s + m.amount, 0));
    return { matched, unmatchedLines, totalLockedAmount };
  }

  /**
   * Resume os impactos aplicados sobre uma camada (Piso/Travamentos, Grupos Dedicados,
   * Adicionais Individuais e Favorecidos Fixados) em badges estruturados para exibição nos cards E/T/O.
   */
  static buildLayerAdjustmentBadges(layer?: BprLayerSummary | null): BprLayerAdjustmentBadge[] {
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
  }

  /**
   * Distribui de forma pura e conservadora ao centavo um Montante Específico (R$)
   * igualmente como adicional individual entre os favorecidos selecionados.
   */
  static buildSpecificAmountAdditionalDistribution(
    candidates: BprCandidateResult[],
    targetEmployeeIds: string[],
    totalAmount: number,
    options?: { reason?: string; includeIneligible?: boolean }
  ): {
    additionalAmountsPatch: Record<string, number>;
    additionalReasonsPatch: Record<string, string>;
    appliedIds: string[];
    ignoredIds: string[];
    perPersonAmount: number;
    totalAllocated: number;
  } {
    const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
    const cleanTotal = round2(Math.max(0, Number(totalAmount || 0)));
    const candidateMap = new Map<string, BprCandidateResult>();
    candidates.forEach(c => candidateMap.set(c.employeeId, c));

    const uniqueIds = Array.from(new Set(targetEmployeeIds.map(id => String(id || '').trim()).filter(Boolean)));
    const appliedIds: string[] = [];
    const ignoredIds: string[] = [];

    uniqueIds.forEach(id => {
      const cand = candidateMap.get(id);
      if (!cand) {
        ignoredIds.push(id);
        return;
      }
      if (!options?.includeIneligible && !cand.isEligible) {
        ignoredIds.push(id);
        return;
      }
      appliedIds.push(id);
    });

    if (cleanTotal <= 0 || appliedIds.length === 0) {
      return {
        additionalAmountsPatch: {},
        additionalReasonsPatch: {},
        appliedIds: [],
        ignoredIds: uniqueIds,
        perPersonAmount: 0,
        totalAllocated: 0,
      };
    }

    const totalCents = Math.round(cleanTotal * 100);
    const count = appliedIds.length;
    const baseCents = Math.floor(totalCents / count);
    const remainderCents = totalCents - baseCents * count;
    const cleanReason = String(options?.reason || '').trim().slice(0, 120);

    const additionalAmountsPatch: Record<string, number> = {};
    const additionalReasonsPatch: Record<string, string> = {};
    let allocatedSum = 0;

    appliedIds.forEach((id, idx) => {
      const cents = baseCents + (idx < remainderCents ? 1 : 0);
      const val = Number((cents / 100).toFixed(2));
      additionalAmountsPatch[id] = val;
      allocatedSum = round2(allocatedSum + val);
      if (cleanReason) {
        additionalReasonsPatch[id] = cleanReason;
      }
    });

    return {
      additionalAmountsPatch,
      additionalReasonsPatch,
      appliedIds,
      ignoredIds,
      perPersonAmount: Number((baseCents / 100).toFixed(2)),
      totalAllocated: allocatedSum,
    };
  }

  /**
   * Compara lado a lado, sem efeitos colaterais no estado atual, o impacto de aplicar um
   * Montante Específico via abatimento proporcional nas camadas selecionadas (ex.: E + T)
   * versus lançá-lo como Acréscimo Extra ao Total (extra_bonus).
   */
  static compareSpecificAmountOrigins(
    baseCandidates: BprCandidateResult[],
    currentConfig: BprRuleConfig,
    params: {
      mode: 'additional' | 'exclusive_group';
      targetEmployeeIds: string[];
      totalAmount: number;
      sourceLayers?: BprCamada[];
      reason?: string;
    }
  ): BprSpecificAmountOriginComparison | null {
    const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
    const round1 = (n: number): number => Math.round((n + Number.EPSILON) * 10) / 10;

    const cleanLayersRaw = (params.sourceLayers || ['E', 'T']).filter(
      (k): k is BprCamada => k === 'E' || k === 'T' || k === 'O'
    );
    const sourceLayers: BprCamada[] = ALL_CAMADAS.filter(k =>
      (cleanLayersRaw.length > 0 ? cleanLayersRaw : ['E', 'T']).includes(k)
    );

    const dist = this.buildSpecificAmountAdditionalDistribution(
      baseCandidates,
      params.targetEmployeeIds,
      params.totalAmount,
      {
        reason: params.reason,
        includeIneligible: params.mode === 'exclusive_group',
      }
    );

    if (dist.appliedIds.length === 0 || dist.totalAllocated <= 0) {
      return null;
    }

    const baseline = this.recalculateSnapshotWithNewConfig(baseCandidates, currentConfig);
    let propConfig: BprRuleConfig;
    let extraConfig: BprRuleConfig;

    if (params.mode === 'exclusive_group') {
      const excludedSet = new Set(currentConfig.manuallyExcludedEmployeeIds || []);
      const hasIneligibleOrExcluded = dist.appliedIds.some(id => {
        const cand = baseCandidates.find(c => c.employeeId === id);
        return !cand?.isEligible || excludedSet.has(id);
      });
      const reasonClean = String(params.reason || '').trim();
      const baseGroup: BprDedicatedGroup = {
        id: 'bpr-grp-compare-preview',
        name: reasonClean ? reasonClean.slice(0, 60) : 'Estudo Montante Específico',
        criteriaDescription: reasonClean,
        enabled: true,
        poolAmount: dist.totalAllocated,
        distributionMode: 'equal',
        fundingSource: 'selected_layers',
        fundingSourceLayers: sourceLayers,
        eligibilityPolicy: hasIneligibleOrExcluded ? 'include_all_as_exception' : 'follow_bpr_rules',
        applyPerformanceFactor: false,
        reducedFactorPct: 75,
        redistributePerformanceResidual: true,
        members: dist.appliedIds.map(id => ({ employeeId: id, percentage: 0, amount: 0 })),
      };
      const nextExcluded = (currentConfig.manuallyExcludedEmployeeIds || []).filter(
        id => !dist.appliedIds.includes(id)
      );
      const existingGroups = currentConfig.dedicatedGroups || [];
      propConfig = {
        ...currentConfig,
        allowDedicatedGroups: true,
        manuallyExcludedEmployeeIds: nextExcluded,
        dedicatedGroups: [...existingGroups, baseGroup],
      };
      extraConfig = {
        ...currentConfig,
        allowDedicatedGroups: true,
        manuallyExcludedEmployeeIds: nextExcluded,
        dedicatedGroups: [
          ...existingGroups,
          { ...baseGroup, fundingSource: 'extra_bonus', fundingSourceLayers: undefined },
        ],
      };
    } else {
      const nextLocked = { ...(currentConfig.lockedValues || {}) };
      dist.appliedIds.forEach(id => {
        delete nextLocked[id];
      });
      const mergedAmounts = { ...(currentConfig.additionalAmounts || {}), ...dist.additionalAmountsPatch };
      const mergedReasons = { ...(currentConfig.additionalReasons || {}), ...dist.additionalReasonsPatch };
      propConfig = {
        ...currentConfig,
        lockedValues: nextLocked,
        additionalAmounts: mergedAmounts,
        additionalReasons: mergedReasons,
        additionalDeductionSource: 'selected_layers',
        additionalDeductionLayers: sourceLayers,
      };
      extraConfig = {
        ...currentConfig,
        lockedValues: nextLocked,
        additionalAmounts: mergedAmounts,
        additionalReasons: mergedReasons,
        additionalDeductionSource: 'extra_bonus',
      };
    }

    const propSummary = this.recalculateSnapshotWithNewConfig(baseCandidates, propConfig);
    const extraSummary = this.recalculateSnapshotWithNewConfig(baseCandidates, extraConfig);

    const buildSnapshots = (
      summ: BprCalculationSummary
    ): Record<BprCamada, BprOriginLayerSnapshot> => {
      const out = {} as Record<BprCamada, BprOriginLayerSnapshot>;
      ALL_CAMADAS.forEach(k => {
        const baseL = baseline.layers[k];
        const curL = summ.layers[k];
        const baseReal = round2(baseL.realDistributedAmount ?? baseL.totalLayerAmount ?? 0);
        const curReal = round2(curL.realDistributedAmount ?? curL.totalLayerAmount ?? 0);
        const basePct = Number(baseL.allocatedPercentage || 0);
        const curPct = Number(curL.allocatedPercentage || 0);
        out[k] = {
          totalLayerAmount: round2(curL.totalLayerAmount || 0),
          realDistributedAmount: curReal,
          allocatedPercentage: curPct,
          amountPerEligible: round2(curL.amountPerEligible || 0),
          deltaAmount: round2(curReal - baseReal),
          deltaPctPp: round1(curPct - basePct),
        };
      });
      return out;
    };

    const basePool = round2(baseline.totalPoolAmount || 0);
    const propPool = round2(propSummary.totalPoolAmount || 0);
    const extraPool = round2(extraSummary.totalPoolAmount || 0);

    return {
      mode: params.mode,
      requestedAmount: dist.totalAllocated,
      appliedCount: dist.appliedIds.length,
      perPersonAmount: dist.perPersonAmount,
      sourceLayers,
      baselineTotalDistributed: round2(baseline.totalDistributedAmount || 0),
      baselineTotalPool: basePool,
      proportional: {
        totalPoolAmount: propPool,
        totalDistributedAmount: round2(propSummary.totalDistributedAmount || 0),
        deltaTotalPool: round2(propPool - basePool),
        layers: buildSnapshots(propSummary),
      },
      extraBonus: {
        totalPoolAmount: extraPool,
        totalDistributedAmount: round2(extraSummary.totalDistributedAmount || 0),
        deltaTotalPool: round2(extraPool - basePool),
        layers: buildSnapshots(extraSummary),
      },
    };
  }
}
