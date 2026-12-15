"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { Employee, MonthlyCost, normalizeCompanyName } from "@/types/loans";
import { 
  BprRuleConfig, 
  BprCandidateResult, 
  BprCycle, 
  BprCamada, 
  BprCamadaVisual,
  BprAdditionalDeductionSource,
  BprLockedValue,
  BprDedicatedGroup,
  BprDedicatedGroupDistributionMode,
  BprDedicatedGroupEligibilityPolicy,
  BprDedicatedGroupFundingSource,
  BprDedicatedGroupImpactPreview,
  BprCalculationSummary,
  BprLayerSummary,
  BprSavedScenario,
  BprSavedRun,
  BprPreferencesSyncStatus
} from "@/types/bpr";
import { BprService } from "@/services/bpr.service";
import {
  BprPdfService,
  ScenarioComparisonItem,
  BprPdfMeta,
  BprReportClassificationKey,
  resolveCandidateReportClassifications,
  formatReportClassificationLabel,
  formatInlineCurrencyDiff,
  formatInlineCountDiff,
  resolveEffectiveReferenceScenarioId,
} from "@/services/bpr-pdf.service";
import { formatCurrency } from "@/services/loans.service";
import type { PeopleScopePolicy } from "@/services/people-access-scope.service";
import { isPjContractProfile } from "@/services/people-profile-pdf.service";
import { normalizeSearchText } from "@/lib/text-search";
import { formatDatePtBr } from "@/lib/date-utils";
import { 
  Award, X, CheckCircle2, AlertTriangle,
  DollarSign, FileText, Printer, Download, Save, FileUp, Sparkles, 
  Search, Calendar, ArrowLeft, FolderArchive, Scale, Trash2, 
  RotateCcw, Check, Eye, HelpCircle, Copy, Users, Plus, Star,
  Cloud, CloudOff, RefreshCw, Edit3, Lock, Unlock, ListChecks
} from "lucide-react";

interface BprCockpitModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  monthlyCosts?: MonthlyCost[];
  scopePolicy?: PeopleScopePolicy;
  isLoadingEmployees?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
}

const isCandidatePj = (c: { linkType?: string; corporateName?: string }): boolean => {
  const linkUpper = String(c.linkType || '').toUpperCase();
  if (linkUpper.includes('CLT') || linkUpper.includes('ESTAG') || linkUpper.includes('ESTÁG')) {
    return false;
  }
  return linkUpper.includes('PJ') || linkUpper.includes('MEI') || Boolean(c.corporateName);
};

const parseSplitPercentInput = (raw: string): number => {
  const num = parseFloat(String(raw ?? '').replace(',', '.'));
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Number(num.toFixed(1))));
};

const formatSplitPct = (val?: number): string =>
  `${Number(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;

const renderLayerAdjustmentBadges = (layer?: BprLayerSummary | null) => {
  const badges = BprService.buildLayerAdjustmentBadges(layer);
  if (badges.length === 0) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/70"
      aria-label={`Impactos aplicados na camada ${layer?.label || ''}`}
    >
      {badges.map(badge => {
        const toneClasses =
          badge.tone === 'positive'
            ? 'bg-emerald-100/80 text-emerald-900 border-emerald-300'
            : badge.tone === 'negative'
              ? 'bg-amber-100/80 text-amber-900 border-amber-300'
              : 'bg-white/90 text-slate-700 border-slate-300';

        const formattedAmount =
          badge.kind === 'locked_members'
            ? formatCurrency(badge.amount)
            : `${badge.amount > 0 ? '+' : '-'}${formatCurrency(Math.abs(badge.amount))}`;

        return (
          <span
            key={badge.kind}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold leading-tight ${toneClasses}`}
          >
            {badge.kind === 'locked_members' && <Lock size={10} className="shrink-0" />}
            <span>{badge.label}:</span>
            <span className="font-mono font-black">{formattedAmount}</span>
          </span>
        );
      })}
    </div>
  );
};

export function BprCockpitModal({
  isOpen,
  onClose,
  employees,
  monthlyCosts = [],
  scopePolicy,
  isLoadingEmployees = false,
  loadError = null,
  onRetryLoad
}: BprCockpitModalProps) {
  const profileKey = useMemo(
    () => BprService.resolvePreferencesProfileKey({ role: scopePolicy?.role }),
    [scopePolicy?.role]
  );

  // Configuração Base do BPR
  const [config, setConfig] = useState<BprRuleConfig>(() => {
    const localPref = BprService.loadLocalPreferences(profileKey);
    const baseCfg = localPref?.config || BprService.getDefaultConfig('ciclo_1', new Date().getFullYear());
    return BprService.sanitizeConfigForScope(baseCfg, scopePolicy);
  });

  // Modos de Visualização e Filtros da Tabela - SEMPRE FOCAR EM ELEGÍVEIS LOGO AO ABRIR
  const [statusFilter, setStatusFilter] = useState<'all' | 'eligible' | 'ineligible'>('eligible');
  const [selectedCamadaFilters, setSelectedCamadaFilters] = useState<Array<BprCamadaVisual | 'dedicated'>>([]);
  const handleToggleCamadaFilter = (key: BprCamadaVisual | 'dedicated') => {
    setSelectedCamadaFilters(prev =>
      prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key]
    );
  };
  const [jobRoleFilter, setJobRoleFilter] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmployeeIdFilter, setSelectedEmployeeIdFilter] = useState<string>('');
  const [selectedIdsForNewGroup, setSelectedIdsForNewGroup] = useState<string[]>([]);

  // Simulador de Meta por Múltiplo Salarial por Camada (x)
  const [isTargetMultiplePanelOpen, setIsTargetMultiplePanelOpen] = useState(false);
  const [targetMultiples, setTargetMultiples] = useState<Record<BprCamada, number>>(() => {
    const localPref = BprService.loadLocalPreferences(profileKey);
    const raw = localPref?.targetMultiples;
    if (raw) {
      return {
        E: raw.E ?? 2.0,
        T: raw.T ?? 1.5,
        O: raw.O ?? 1.0,
      };
    }
    return { E: 2.0, T: 1.5, O: 1.0 };
  });

  // Atalho opcional de Piso Mínimo por Nível (com seleção de origem e travamento garantido)
  const [isFloorHelperOpen, setIsFloorHelperOpen] = useState(false);
  const [floorTargetLayer, setFloorTargetLayer] = useState<BprCamada | BprCamadaVisual>('O');
  const [floorSourceLayers, setFloorSourceLayers] = useState<BprCamada[]>(['E', 'T']);
  const [floorMinAmountInput, setFloorMinAmountInput] = useState<string>('1000');

  // Distribuir Montante Específico & Seleção de Favorecidos integrado ao Abatimento de Valores
  const [isSpecificAmountHelperOpen, setIsSpecificAmountHelperOpen] = useState(false);
  const [specificAmountMode, setSpecificAmountMode] = useState<'additional' | 'exclusive_group'>('additional');
  const [specificAmountValueInput, setSpecificAmountValueInput] = useState<string>('5000');
  const [specificAmountOrigin, setSpecificAmountOrigin] = useState<'selected_layers' | 'extra_bonus' | 'total_pool'>('selected_layers');
  const [specificAmountSourceLayers, setSpecificAmountSourceLayers] = useState<BprCamada[]>(['E', 'T']);
  const [specificAmountReasonInput, setSpecificAmountReasonInput] = useState<string>('');
  const [specificAmountSelectedIds, setSpecificAmountSelectedIds] = useState<string[]>([]);
  const [specificAmountSearch, setSpecificAmountSearch] = useState<string>('');
  const [specificAmountEligibilityFilter, setSpecificAmountEligibilityFilter] = useState<'all' | 'eligible' | 'ineligible' | 'excluded'>('eligible');
  const [specificAmountCamadaFilter, setSpecificAmountCamadaFilter] = useState<string>('');
  const [isSpecificAmountCompareOpen, setIsSpecificAmountCompareOpen] = useState(false);

  // Rastreabilidade de sincronização das preferências na nuvem (Supabase)
  const [prefSyncStatus, setPrefSyncStatus] = useState<BprPreferencesSyncStatus>('idle');
  const [prefLastSyncedAt, setPrefLastSyncedAt] = useState<string | null>(null);
  const hasHydratedRemotePrefsRef = useRef(false);
  const lastSyncedSignatureRef = useRef<string>('');
  
  // Modais de Exceções Nominais & Grupos de Montante Específico
  const [isGlosadosModalOpen, setIsGlosadosModalOpen] = useState(false);
  const [isInativosModalOpen, setIsInativosModalOpen] = useState(false);
  const [isDedicatedGroupsModalOpen, setIsDedicatedGroupsModalOpen] = useState(false);
  const [dedicatedMemberSearchByGroup, setDedicatedMemberSearchByGroup] = useState<Record<string, string>>({});
  const [dedicatedRoleFilterByGroup, setDedicatedRoleFilterByGroup] = useState<Record<string, string>>({});
  const [dedicatedCamadaFilterByGroup, setDedicatedCamadaFilterByGroup] = useState<Record<string, string>>({});
  const [dedicatedEligibilityFilterByGroup, setDedicatedEligibilityFilterByGroup] = useState<Record<string, 'all' | 'eligible' | 'ineligible' | 'excluded'>>({});
  const [activeEditingGroupId, setActiveEditingGroupId] = useState<string | null>(null);
  const [isDocImportModalOpen, setIsDocImportModalOpen] = useState(false);
  const [docImportText, setDocImportText] = useState('');
  const [importedPatch, setImportedPatch] = useState<Partial<BprRuleConfig> | null>(null);
  const [isConfirmPatchOpen, setIsConfirmPatchOpen] = useState(false);
  const [saveSuccessToast, setSaveSuccessToast] = useState<string | null>(null);

  // Cenários Salvos, Edição Ativa & Comparador
  const [savedScenarios, setSavedScenarios] = useState<BprSavedScenario[]>([]);
  const [editingScenario, setEditingScenario] = useState<BprSavedScenario | null>(null);
  const [saveScenarioUpdateExisting, setSaveScenarioUpdateExisting] = useState(true);
  const [isSaveScenarioModalOpen, setIsSaveScenarioModalOpen] = useState(false);
  const [isSavingScenario, setIsSavingScenario] = useState(false);
  const [isSavedScenariosModalOpen, setIsSavedScenariosModalOpen] = useState(false);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);

  // Modal de Personalização da Exportação do Relatório (Elegíveis/Inelegíveis, Níveis, Empresas)
  const [isExportOptionsModalOpen, setIsExportOptionsModalOpen] = useState(false);
  const [exportCustomTargetSummary, setExportCustomTargetSummary] = useState<BprCalculationSummary | null>(null);
  const [exportCustomTargetConfig, setExportCustomTargetConfig] = useState<BprRuleConfig | null>(null);
  const [exportCustomTargetMeta, setExportCustomTargetMeta] = useState<BprPdfMeta | null>(null);

  // Filtros de Escopo do Relatório
  const [exportEligibility, setExportEligibility] = useState<'eligible_only' | 'ineligible_only' | 'all'>('eligible_only');
  const [exportSelectedCamadas, setExportSelectedCamadas] = useState<BprCamadaVisual[]>(['E', 'T', 'O_PJ', 'O_CLT']);
  const [exportSelectedCompanies, setExportSelectedCompanies] = useState<string[]>([]);
  const [exportSelectedDedicatedGroupIds, setExportSelectedDedicatedGroupIds] = useState<string[]>([]);
  const [exportStartDateFrom, setExportStartDateFrom] = useState('');
  const [exportStartDateTo, setExportStartDateTo] = useState('');
  const [exportEndDateFrom, setExportEndDateFrom] = useState('');
  const [exportEndDateTo, setExportEndDateTo] = useState('');
  const [exportSelectedClassifications, setExportSelectedClassifications] = useState<BprReportClassificationKey[]>([]);
  const [exportNameQuery, setExportNameQuery] = useState('');
  const [exportChangeNotes, setExportChangeNotes] = useState('');
  const [exportIncludeSummaryCards, setExportIncludeSummaryCards] = useState(true);
  const [exportIncludeLayerSummary, setExportIncludeLayerSummary] = useState(true);
  const [exportIncludeSignatures, setExportIncludeSignatures] = useState(true);

  // Modal de Edição Manual de Valor Rateado com Redistribuição por Camada
  const [rateioEditCandidate, setRateioEditCandidate] = useState<BprCandidateResult | null>(null);
  const [rateioEditAmountInput, setRateioEditAmountInput] = useState('');
  const [rateioEditTargetLayers, setRateioEditTargetLayers] = useState<BprCamada[]>(['E']);
  const [rateioEditReasonInput, setRateioEditReasonInput] = useState('');
  const [rateioEditLockOnApply, setRateioEditLockOnApply] = useState<boolean>(true);

  // Assistente 2 Etapas: Lista de Contemplados & Montante por Grupo (E / T / O-PJ / O-CLT)
  const [isWizardModalOpen, setIsWizardModalOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [wizardSearch, setWizardSearch] = useState('');
  const [wizardLayerTab, setWizardLayerTab] = useState<'ALL' | 'E' | 'T' | 'O_PJ' | 'O_CLT'>('ALL');
  const [wizardAmounts, setWizardAmounts] = useState<{ E: string; T: string; O_PJ: string; O_CLT: string }>({
    E: '0',
    T: '0',
    O_PJ: '0',
    O_CLT: '0',
  });

  // Modal de Pré-Travamento em Lote & Importação/Exportação CSV/JSON
  const [isBatchLockModalOpen, setIsBatchLockModalOpen] = useState(false);
  const [batchLockTab, setBatchLockTab] = useState<'selection' | 'import_export'>('selection');
  const [batchLockTargetMode, setBatchLockTargetMode] = useState<'selected_grid' | 'visible_grid' | 'camada'>('visible_grid');
  const [batchLockTargetCamada, setBatchLockTargetCamada] = useState<BprCamadaVisual>('O_CLT');
  const [batchLockAmountInput, setBatchLockAmountInput] = useState<string>('1000');
  const [batchLockSourceLayers, setBatchLockSourceLayers] = useState<BprCamada[]>(['E', 'T']);
  const [batchLockReasonInput, setBatchLockReasonInput] = useState<string>('Pré-travamento em lote');
  const [batchLockImportText, setBatchLockImportText] = useState<string>('');
  const [batchLockImportMode, setBatchLockImportMode] = useState<'merge' | 'replace'>('merge');
  const [batchLockCopyToast, setBatchLockCopyToast] = useState(false);

  // Campos do Modal de Salvar Cenário
  const [scenarioNameInput, setScenarioNameInput] = useState('');
  const [studyDateInput, setStudyDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [criteriaDescriptionInput, setCriteriaDescriptionInput] = useState('');
  const [saveAsBaselineInput, setSaveAsBaselineInput] = useState(false);
  const [updatingBaselineId, setUpdatingBaselineId] = useState<string | null>(null);

  // Busca e Seleção na Central de Cenários
  const [scenarioSearchQuery, setScenarioSearchQuery] = useState('');
  const [selectedScenarioIdsForCompare, setSelectedScenarioIdsForCompare] = useState<string[]>([]);
  const [referenceScenarioId, setReferenceScenarioId] = useState<string | null>(null);
  const [compareOnlyDiffs, setCompareOnlyDiffs] = useState(false);
  const [compareSearchQuery, setCompareSearchQuery] = useState('');

  // Modal de Clonagem / Variação de Cenário
  const [isCloneScenarioModalOpen, setIsCloneScenarioModalOpen] = useState(false);
  const [cloneTargetScenario, setCloneTargetScenario] = useState<BprSavedScenario | null>(null);
  const [cloneNameInput, setCloneNameInput] = useState('');
  const [cloneStudyDateInput, setCloneStudyDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [cloneCriteriaInput, setCloneCriteriaInput] = useState('');
  const [cloneSplitMode, setCloneSplitMode] = useState<'percentage' | 'amount'>('percentage');
  const [cloneTotalPool, setCloneTotalPool] = useState(0);
  const [cloneTierSplits, setCloneTierSplits] = useState<Record<BprCamada, number>>({ E: 30, T: 40, O: 30 });
  const [cloneTierAmounts, setCloneTierAmounts] = useState<Record<BprCamada, number>>({ E: 0, T: 0, O: 0 });

  // Carrega preferências e cenários do Supabase ao abrir o modal, mantendo cache local como fallback
  useEffect(() => {
    if (!isOpen) {
      hasHydratedRemotePrefsRef.current = false;
      return;
    }

    let cancelled = false;
    hasHydratedRemotePrefsRef.current = false;
    setStatusFilter('eligible'); // Garante foco em elegíveis ao abrir
    setSavedScenarios(BprService.loadSavedScenarios());
    setPrefSyncStatus('loading');

    (async () => {
      const [prefRes, scenRes] = await Promise.all([
        BprService.loadPreferencesAsync({ role: scopePolicy?.role, scopePolicy }),
        BprService.loadSavedScenariosAsync(),
      ]);
      if (cancelled) return;

      setSavedScenarios(scenRes.scenarios);

      let nextConfig = BprService.sanitizeConfigForScope(config, scopePolicy);
      let nextMultiples = targetMultiples;

      if (prefRes.preferences?.config) {
        nextConfig = BprService.sanitizeConfigForScope(prefRes.preferences.config, scopePolicy);
        setConfig(nextConfig);
        if (prefRes.preferences.targetMultiples) {
          const rawM = prefRes.preferences.targetMultiples;
          nextMultiples = {
            E: rawM.E ?? 2.0,
            T: rawM.T ?? 1.5,
            O: rawM.O ?? 1.0,
          };
          setTargetMultiples(nextMultiples);
        }
        if (prefRes.preferences.updatedAt) {
          setPrefLastSyncedAt(prefRes.preferences.updatedAt);
        }
      } else {
        setConfig(nextConfig);
      }

      lastSyncedSignatureRef.current = JSON.stringify({
        config: nextConfig,
        targetMultiples: nextMultiples,
      });
      setPrefSyncStatus(prefRes.syncStatus);
      hasHydratedRemotePrefsRef.current = true;
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, scopePolicy?.role, scopePolicy?.canViewCltEstagio, scopePolicy?.canViewPj]);

  // Auto-sincroniza preferências no cache local (imediato) e no Supabase (debounce 1200ms)
  useEffect(() => {
    if (!isOpen || !hasHydratedRemotePrefsRef.current) return;

    const sanitized = BprService.sanitizeConfigForScope(config, scopePolicy);
    const signature = JSON.stringify({ config: sanitized, targetMultiples });
    if (signature === lastSyncedSignatureRef.current) return;

    const role = scopePolicy?.role || 'admin';
    BprService.saveLocalPreferences({
      profileKey,
      config: sanitized,
      targetMultiples: { ...targetMultiples },
      updatedAt: new Date().toISOString(),
      updatedByRole: role,
      source: 'local',
    });

    const timer = setTimeout(async () => {
      setPrefSyncStatus('saving');
      const result = await BprService.savePreferencesAsync({
        config: sanitized,
        targetMultiples,
        role: scopePolicy?.role,
        scopePolicy,
      });
      setPrefSyncStatus(result.syncStatus);
      if (result.preferences?.updatedAt) {
        setPrefLastSyncedAt(result.preferences.updatedAt);
      }
      if (result.syncStatus === 'synced') {
        lastSyncedSignatureRef.current = JSON.stringify({
          config: result.preferences?.config || sanitized,
          targetMultiples: result.preferences?.targetMultiples || targetMultiples,
        });
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [isOpen, config, targetMultiples, profileKey, scopePolicy]);

  const handleSyncPreferencesNow = async () => {
    setPrefSyncStatus('saving');
    const result = await BprService.savePreferencesAsync({
      config,
      targetMultiples,
      role: scopePolicy?.role,
      scopePolicy,
    });
    setPrefSyncStatus(result.syncStatus);
    if (result.preferences?.updatedAt) {
      setPrefLastSyncedAt(result.preferences.updatedAt);
    }
    if (result.syncStatus === 'synced') {
      lastSyncedSignatureRef.current = JSON.stringify({
        config: result.preferences?.config || config,
        targetMultiples: result.preferences?.targetMultiples || targetMultiples,
      });
      setSaveSuccessToast('Preferências do BPR sincronizadas na nuvem!');
      setTimeout(() => setSaveSuccessToast(null), 2500);
    }
  };

  const baseComposition = useMemo(() => {
    let cltEstagio = 0;
    let pj = 0;
    employees.forEach(e => {
      const nameUpper = (e.name || '').toUpperCase();
      const corpUpper = (e.corporate_name || '').toUpperCase();
      if (!e.name || nameUpper.includes('SYSTEM_GLOBAL') || corpUpper.includes('SYSTEM_GLOBAL') || e.id === '__SYSTEM_GLOBAL_CONFIG__') {
        return;
      }
      if (isPjContractProfile(e)) pj += 1;
      else cltEstagio += 1;
    });
    return { cltEstagio, pj };
  }, [employees]);

  // Seletor de Empresas e Vínculos
  const availableCompanies = useMemo(() => {
    const set = new Set<string>(['MarBR', 'DZM', 'G2']);
    employees.forEach(e => {
      if (e.name?.toUpperCase().includes('SYSTEM_GLOBAL') || e.corporate_name?.toUpperCase().includes('SYSTEM_GLOBAL')) return;
      if (e.company) set.add(normalizeCompanyName(e.company));
    });
    return Array.from(set).sort();
  }, [employees]);

  // Recálculo Reativo em Tempo Real
  const summary = useMemo(() => {
    return BprService.calculateBpr(employees, monthlyCosts, config);
  }, [employees, monthlyCosts, config]);

  // Pré-visualização Reativa do Cenário Cloned / Variação
  const clonePreviewSummary = useMemo(() => {
    if (!cloneTargetScenario) return null;
    const tempConfig: BprRuleConfig = {
      ...cloneTargetScenario.config,
      splitMode: cloneSplitMode,
      totalPoolAmount: cloneSplitMode === 'amount'
        ? Number(((cloneTierAmounts.E || 0) + (cloneTierAmounts.T || 0) + (cloneTierAmounts.O || 0)).toFixed(2))
        : cloneTotalPool,
      tierSplits: cloneTierSplits,
      tierAmounts: cloneTierAmounts
    };

    if (cloneTargetScenario.candidatesSnapshot && cloneTargetScenario.candidatesSnapshot.length > 0) {
      return BprService.recalculateSnapshotWithNewConfig(
        cloneTargetScenario.candidatesSnapshot,
        tempConfig
      );
    }
    return BprService.calculateBpr(employees, monthlyCosts, tempConfig);
  }, [
    cloneTargetScenario,
    cloneSplitMode,
    cloneTotalPool,
    cloneTierSplits,
    cloneTierAmounts,
    employees,
    monthlyCosts
  ]);

  // Validação da Soma de Splits (aceita 1 casa decimal) ou Montante
  const isAmountMode = config.splitMode === 'amount';
  const totalSplitPercent = Number((config.tierSplits.E + config.tierSplits.T + config.tierSplits.O).toFixed(1));
  const splitPercentDiff = Number((100 - totalSplitPercent).toFixed(1));
  const totalAdditionalAmount = summary.totalAdditionalAmount || 0;
  const manualPercentReductionAmount = totalSplitPercent < 100
    ? ((100 - totalSplitPercent) / 100) * (config.totalPoolAmount || 0)
    : 0;
  const isSplitValid = isAmountMode
    ? (summary.totalPoolAmount > 0)
    : (
        Math.abs(totalSplitPercent - 100) < 0.05 ||
        (config.additionalDeductionSource !== 'extra_bonus' && totalSplitPercent < 100 && totalAdditionalAmount > 0 && Math.abs(manualPercentReductionAmount - totalAdditionalAmount) <= 1.0)
      );

  // Atualização de Valor Adicional por Colaborador
  const handleAdditionalAmountChange = (employeeId: string, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const sanitized = !isNaN(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : 0;
    setConfig(prev => {
      const nextMap = { ...(prev.additionalAmounts || {}) };
      const nextReasons = { ...(prev.additionalReasons || {}) };
      if (sanitized > 0) {
        nextMap[employeeId] = sanitized;
      } else {
        delete nextMap[employeeId];
        delete nextReasons[employeeId];
      }
      return {
        ...prev,
        additionalAmounts: nextMap,
        additionalReasons: nextReasons
      };
    });
  };

  // Atualização de Motivo / Observação do Valor Adicional
  const handleAdditionalReasonChange = (employeeId: string, reason: string) => {
    setConfig(prev => {
      const nextReasons = { ...(prev.additionalReasons || {}) };
      if (reason.trim()) {
        nextReasons[employeeId] = reason.slice(0, 120);
      } else {
        delete nextReasons[employeeId];
      }
      return {
        ...prev,
        additionalReasons: nextReasons
      };
    });
  };

  const rateioOverridesCount = useMemo(
    () => Object.keys(config.rateioOverrides || {}).length,
    [config.rateioOverrides]
  );

  const lockedValuesCount = useMemo(
    () => Object.keys(config.lockedValues || {}).length,
    [config.lockedValues]
  );

  const handleToggleLockCandidateValue = (c: BprCandidateResult) => {
    if (!c.isEligible) return;
    setConfig(prev => {
      const nextLocked = { ...(prev.lockedValues || {}) };
      const nextOverrides = { ...(prev.rateioOverrides || {}) };
      const nextAdd = { ...(prev.additionalAmounts || {}) };
      const nextAddReasons = { ...(prev.additionalReasons || {}) };

      if (nextLocked[c.employeeId]) {
        delete nextLocked[c.employeeId];
      } else {
        const freezeVal = Number((c.allocatedAmount ?? c.rateioAmount ?? 0).toFixed(2));
        nextLocked[c.employeeId] = {
          amount: freezeVal,
          sourceLayers: [c.camada],
          reason: 'Valor fixado manualmente',
        };
        delete nextOverrides[c.employeeId];
        delete nextAdd[c.employeeId];
        delete nextAddReasons[c.employeeId];
      }

      return {
        ...prev,
        lockedValues: nextLocked,
        rateioOverrides: nextOverrides,
        additionalAmounts: nextAdd,
        additionalReasons: nextAddReasons,
      };
    });
  };

  const handleClearAllLockedValues = () => {
    setConfig(prev => ({
      ...prev,
      lockedValues: {},
    }));
  };

  const handleToggleOperationalSplit = () => {
    setConfig(prev => {
      const nextSplit = !prev.splitOperationalByLink;
      if (!nextSplit) {
        return {
          ...prev,
          splitOperationalByLink: false,
        };
      }
      const curOpTotal = summary.layers.O.totalLayerAmount || 0;
      const opCands = summary.candidates.filter(c => c.isEligible && !c.dedicatedGroupId && c.camada === 'O');
      const pjCount = opCands.filter(c => BprService.resolveCandidateVisualCamada(c) === 'O_PJ').length;
      const cltCount = opCands.length - pjCount;
      let initPj = Number((curOpTotal / 2).toFixed(2));
      if (pjCount + cltCount > 0) {
        initPj = Number(((curOpTotal * pjCount) / (pjCount + cltCount)).toFixed(2));
      }
      const initClt = Number(Math.max(0, curOpTotal - initPj).toFixed(2));
      const existingSub = prev.operationalSubAmounts;
      const hasExisting = existingSub && (existingSub.O_PJ > 0 || existingSub.O_CLT > 0);
      return {
        ...prev,
        splitOperationalByLink: true,
        operationalSubAmounts: hasExisting ? existingSub : { O_PJ: initPj, O_CLT: initClt },
      };
    });
  };

  const handleUpdateOperationalSubAmount = (subKey: 'O_PJ' | 'O_CLT', rawVal: string) => {
    const val = Math.max(0, Number((parseFloat(rawVal) || 0).toFixed(2)));
    setConfig(prev => {
      const fallbackPj = summary.layers.O.opPjAmount ?? 0;
      const fallbackClt = summary.layers.O.opCltAmount ?? 0;
      const curSub = prev.operationalSubAmounts || { O_PJ: fallbackPj, O_CLT: fallbackClt };
      const nextSub = { ...curSub, [subKey]: val };
      const nextO = Number((nextSub.O_PJ + nextSub.O_CLT).toFixed(2));

      if (prev.splitMode === 'amount') {
        const curTier = prev.tierAmounts || {
          E: summary.layers.E.totalLayerAmount,
          T: summary.layers.T.totalLayerAmount,
          O: nextO,
        };
        const updatedTier = { ...curTier, O: nextO };
        const newTotal = Number((updatedTier.E + updatedTier.T + updatedTier.O).toFixed(2));
        let newSplits = prev.tierSplits;
        if (newTotal > 0) {
          const ePct = Number(((updatedTier.E / newTotal) * 100).toFixed(1));
          const tPct = Number(((updatedTier.T / newTotal) * 100).toFixed(1));
          const oPct = Math.max(0, Number((100 - ePct - tPct).toFixed(1)));
          newSplits = { E: ePct, T: tPct, O: oPct };
        }
        return {
          ...prev,
          splitOperationalByLink: true,
          operationalSubAmounts: nextSub,
          tierAmounts: updatedTier,
          totalPoolAmount: newTotal,
          tierSplits: newSplits,
        };
      }

      return {
        ...prev,
        splitOperationalByLink: true,
        operationalSubAmounts: nextSub,
      };
    });
  };

  const handleOpenRateioEditModal = (candidate: BprCandidateResult) => {
    if (!candidate.isEligible) return;
    const currentRateio = candidate.rateioAmount ?? candidate.allocatedAmount ?? 0;
    const defaultTargets: BprCamada[] =
      candidate.lockedSourceLayers && candidate.lockedSourceLayers.length > 0
        ? candidate.lockedSourceLayers
        : candidate.rateioOverrideTargetLayers && candidate.rateioOverrideTargetLayers.length > 0
          ? candidate.rateioOverrideTargetLayers
          : [candidate.camada];
    setRateioEditCandidate(candidate);
    setRateioEditAmountInput(currentRateio.toFixed(2));
    setRateioEditTargetLayers(defaultTargets);
    setRateioEditReasonInput(candidate.lockedReason || candidate.rateioOverrideReason || '');
    setRateioEditLockOnApply(candidate.isValueLocked ?? true);
  };

  const handleToggleRateioTargetLayer = (layer: BprCamada) => {
    setRateioEditTargetLayers(prev => {
      const exists = prev.includes(layer);
      if (exists && prev.length <= 1) return prev;
      const next = exists ? prev.filter(k => k !== layer) : [...prev, layer];
      return (['E', 'T', 'O'] as BprCamada[]).filter(k => next.includes(k));
    });
  };

  const rateioEditParsedAmount = useMemo(() => {
    const normalized = rateioEditAmountInput.trim().replace(',', '.');
    const parsed = parseFloat(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Number(parsed.toFixed(2));
  }, [rateioEditAmountInput]);

  const rateioEditOrigAmount = useMemo(() => {
    if (!rateioEditCandidate) return 0;
    return (rateioEditCandidate.isValueLocked || rateioEditCandidate.isRateioOverridden)
      ? (rateioEditCandidate.originalRateioAmount ?? rateioEditCandidate.rateioAmount ?? 0)
      : (rateioEditCandidate.rateioAmount ?? rateioEditCandidate.allocatedAmount ?? 0);
  }, [rateioEditCandidate]);

  const rateioEditDiff = useMemo(
    () => Number((rateioEditOrigAmount - rateioEditParsedAmount).toFixed(2)),
    [rateioEditOrigAmount, rateioEditParsedAmount]
  );

  const rateioEditPreviewSummary = useMemo(() => {
    if (!rateioEditCandidate) return null;
    const nextLocked = { ...(config.lockedValues || {}) };
    const nextOverrides = { ...(config.rateioOverrides || {}) };
    if (rateioEditLockOnApply) {
      nextLocked[rateioEditCandidate.employeeId] = {
        amount: rateioEditParsedAmount,
        sourceLayers: rateioEditTargetLayers,
        reason: rateioEditReasonInput.trim().slice(0, 120) || 'Valor fixado manualmente',
      };
      delete nextOverrides[rateioEditCandidate.employeeId];
    } else {
      delete nextLocked[rateioEditCandidate.employeeId];
      nextOverrides[rateioEditCandidate.employeeId] = {
        amount: rateioEditParsedAmount,
        targetLayers: rateioEditTargetLayers,
        reason: rateioEditReasonInput.trim().slice(0, 120) || undefined,
      };
    }
    const previewConfig: BprRuleConfig = {
      ...config,
      lockedValues: nextLocked,
      rateioOverrides: nextOverrides,
    };
    return BprService.calculateBpr(employees, monthlyCosts, previewConfig);
  }, [rateioEditCandidate, config, rateioEditParsedAmount, rateioEditTargetLayers, rateioEditReasonInput, rateioEditLockOnApply, employees, monthlyCosts]);

  const handleConfirmRateioEdit = () => {
    if (!rateioEditCandidate) return;
    setConfig(prev => {
      const nextOverrides = { ...(prev.rateioOverrides || {}) };
      const nextLocked = { ...(prev.lockedValues || {}) };
      const nextAdd = { ...(prev.additionalAmounts || {}) };
      const nextAddReasons = { ...(prev.additionalReasons || {}) };
      const cleanReason = rateioEditReasonInput.trim().slice(0, 120) || undefined;

      if (rateioEditLockOnApply) {
        nextLocked[rateioEditCandidate.employeeId] = {
          amount: rateioEditParsedAmount,
          sourceLayers: rateioEditTargetLayers,
          reason: cleanReason || 'Valor fixado manualmente',
        };
        delete nextOverrides[rateioEditCandidate.employeeId];
        delete nextAdd[rateioEditCandidate.employeeId];
        delete nextAddReasons[rateioEditCandidate.employeeId];
      } else {
        delete nextLocked[rateioEditCandidate.employeeId];
        if (Math.abs(rateioEditDiff) < 0.01 && !cleanReason) {
          delete nextOverrides[rateioEditCandidate.employeeId];
        } else {
          nextOverrides[rateioEditCandidate.employeeId] = {
            amount: rateioEditParsedAmount,
            targetLayers: rateioEditTargetLayers,
            reason: cleanReason,
          };
        }
      }
      return {
        ...prev,
        rateioOverrides: nextOverrides,
        lockedValues: nextLocked,
        additionalAmounts: nextAdd,
        additionalReasons: nextAddReasons,
      };
    });
    setRateioEditCandidate(null);
  };

  const handleRemoveRateioOverride = (employeeId: string) => {
    setConfig(prev => {
      const nextOverrides = { ...(prev.rateioOverrides || {}) };
      const nextLocked = { ...(prev.lockedValues || {}) };
      delete nextOverrides[employeeId];
      delete nextLocked[employeeId];
      return {
        ...prev,
        rateioOverrides: nextOverrides,
        lockedValues: nextLocked,
      };
    });
  };

  const handleClearAllRateioOverrides = () => {
    setConfig(prev => ({
      ...prev,
      rateioOverrides: {},
    }));
  };

  const handleClearAllAdditionalAmounts = () => {
    setConfig(prev => ({
      ...prev,
      additionalAmounts: {},
      additionalReasons: {}
    }));
  };

  const activeAdditionalDeductionLayers = useMemo(
    () => BprService.resolveAdditionalDeductionLayers(config),
    [config]
  );

  const isMultiLayerAdditionalMode =
    config.additionalDeductionSource === 'selected_layers' ||
    config.additionalDeductionSource === 'E' ||
    config.additionalDeductionSource === 'T' ||
    config.additionalDeductionSource === 'O';

  const handleToggleAdditionalDeductionLayer = (layer: BprCamada) => {
    setConfig(prev => {
      const current = BprService.resolveAdditionalDeductionLayers(prev);
      const exists = current.includes(layer);
      if (exists && current.length <= 1) {
        return prev; // Garante ao menos 1 camada marcada
      }
      const nextRaw = exists ? current.filter(k => k !== layer) : [...current, layer];
      const nextLayers = (['E', 'T', 'O'] as BprCamada[]).filter(k => nextRaw.includes(k));
      return {
        ...prev,
        additionalDeductionSource: 'selected_layers',
        additionalDeductionLayers: nextLayers,
      };
    });
  };

  const handleFloorTargetLayerChange = (nextTarget: BprCamada | BprCamadaVisual) => {
    setFloorTargetLayer(nextTarget);
    const baseCamada: BprCamada = (nextTarget === 'O_PJ' || nextTarget === 'O_CLT') ? 'O' : nextTarget;
    setFloorSourceLayers((['E', 'T', 'O'] as BprCamada[]).filter(k => k !== baseCamada));
  };

  const handleToggleFloorSourceLayer = (layer: BprCamada) => {
    const exists = floorSourceLayers.includes(layer);
    if (exists && floorSourceLayers.length <= 1) return;
    const rawNext = exists ? floorSourceLayers.filter(k => k !== layer) : [...floorSourceLayers, layer];
    const nextSources = (['E', 'T', 'O'] as BprCamada[]).filter(k => rawNext.includes(k));
    setFloorSourceLayers(nextSources);

    // Se já houver piso mínimo travado para o nível alvo, atualiza as camadas de origem e recalcula na hora
    const targetPrefix = 'Piso mínimo';
    const targetSuffix = `(${floorTargetLayer})`;
    setConfig(prev => {
      const curLocked = prev.lockedValues || {};
      let changed = false;
      const nextLocked: Record<string, BprLockedValue> = { ...curLocked };
      Object.entries(curLocked).forEach(([empId, spec]) => {
        const reasonStr = String(spec?.reason || '');
        if (reasonStr.startsWith(targetPrefix) && reasonStr.includes(targetSuffix)) {
          nextLocked[empId] = {
            ...spec,
            sourceLayers: nextSources,
          };
          changed = true;
        }
      });
      return changed ? { ...prev, lockedValues: nextLocked } : prev;
    });
  };

  const floorComplementPreview = useMemo(() => {
    const parsedMin = parseFloat(floorMinAmountInput.replace(',', '.')) || 0;
    return BprService.computeLayerFloorComplement(summary, floorTargetLayer, parsedMin, floorSourceLayers);
  }, [summary, floorTargetLayer, floorMinAmountInput, floorSourceLayers]);

  const handleApplyFloorMinimum = () => {
    const parsedMin = Math.max(0, Number((parseFloat(floorMinAmountInput.replace(',', '.')) || 0).toFixed(2)));
    const { eligibleIds, affectedIds, sourceLayers } = floorComplementPreview;
    if (eligibleIds.length === 0 || parsedMin <= 0) return;

    const layerNames: Record<BprCamada | BprCamadaVisual, string> = {
      E: 'Estratégico (E)',
      T: 'Tático (T)',
      O: 'Operacional (O)',
      O_PJ: 'Operacional - PJ',
      O_CLT: 'Operacional - CLT',
    };

    const idsToPin = affectedIds.length > 0 ? affectedIds : [];

    setConfig(prev => {
      const nextLocked = { ...(prev.lockedValues || {}) };
      const nextOverrides = { ...(prev.rateioOverrides || {}) };
      const nextAmounts = { ...(prev.additionalAmounts || {}) };
      const nextReasons = { ...(prev.additionalReasons || {}) };
      const reasonTag = `Piso mínimo ${formatCurrency(parsedMin)} (${floorTargetLayer})`;

      eligibleIds.forEach(id => {
        if (String(nextReasons[id] || '').startsWith('Piso mínimo')) {
          delete nextAmounts[id];
          delete nextReasons[id];
        }
        if (idsToPin.includes(id)) {
          nextLocked[id] = {
            amount: parsedMin,
            sourceLayers,
            reason: reasonTag,
          };
          delete nextOverrides[id];
          delete nextAmounts[id];
          delete nextReasons[id];
        }
      });

      return {
        ...prev,
        lockedValues: nextLocked,
        rateioOverrides: nextOverrides,
        additionalAmounts: nextAmounts,
        additionalReasons: nextReasons,
      };
    });

    setSaveSuccessToast(
      idsToPin.length > 0
        ? `Piso garantido de ${formatCurrency(parsedMin)} fixado em ${idsToPin.length} favorecido(s) de ${layerNames[floorTargetLayer]}, abatendo a diferença de ${sourceLayers.join(' + ')}!`
        : `${layerNames[floorTargetLayer]} já atinge ou supera o piso de ${formatCurrency(parsedMin)}.`
    );
    setTimeout(() => setSaveSuccessToast(null), 4000);
  };

  // Assistente 2 Etapas: Abrir e Aplicar Lista de Contemplados & Montante por Grupo
  const wizardGroupStats = useMemo(() => {
    const counts = { E: 0, T: 0, O_PJ: 0, O_CLT: 0 };
    summary.candidates.forEach(c => {
      if (!c.isEligible || c.dedicatedGroupId) return;
      const vk = BprService.resolveCandidateVisualCamada(c);
      if (vk === 'E' || vk === 'T' || vk === 'O_PJ' || vk === 'O_CLT') {
        counts[vk] += 1;
      }
    });
    return counts;
  }, [summary.candidates]);

  const handleOpenWizardModal = (initialStep: 1 | 2 = 1) => {
    const eAmt = summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount;
    const tAmt = summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount;
    const oAmt = summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount;
    const opPjAmt = summary.layers.O.isOperationalSplit
      ? (summary.layers.O.opPjAmount ?? 0)
      : Number((wizardGroupStats.O_PJ + wizardGroupStats.O_CLT > 0 ? (oAmt * wizardGroupStats.O_PJ) / (wizardGroupStats.O_PJ + wizardGroupStats.O_CLT) : oAmt / 2).toFixed(2));
    const opCltAmt = summary.layers.O.isOperationalSplit
      ? (summary.layers.O.opCltAmount ?? 0)
      : Number(Math.max(0, oAmt - opPjAmt).toFixed(2));

    setWizardAmounts({
      E: eAmt.toFixed(2),
      T: tAmt.toFixed(2),
      O_PJ: opPjAmt.toFixed(2),
      O_CLT: opCltAmt.toFixed(2),
    });
    setWizardSearch('');
    setWizardLayerTab('ALL');
    setWizardStep(initialStep);
    setIsWizardModalOpen(true);
  };

  const handleWizardApplyFloorOp1000 = () => {
    const totalBudget = Number((summary.totalPoolAmount || config.totalPoolAmount || 0).toFixed(2));
    const pjNeeded = Number((wizardGroupStats.O_PJ * 1000).toFixed(2));
    const cltNeeded = Number((wizardGroupStats.O_CLT * 1000).toFixed(2));
    const opTotalNeeded = pjNeeded + cltNeeded;
    const remainingForET = Math.max(0, Number((totalBudget - opTotalNeeded).toFixed(2)));
    const curE = Math.max(0, parseFloat(wizardAmounts.E.replace(',', '.')) || 0);
    const curT = Math.max(0, parseFloat(wizardAmounts.T.replace(',', '.')) || 0);
    const sumET = curE + curT;
    const nextE = sumET > 0
      ? Number((remainingForET * (curE / sumET)).toFixed(2))
      : Number((remainingForET / 2).toFixed(2));
    const nextT = Number(Math.max(0, remainingForET - nextE).toFixed(2));
    setWizardAmounts({
      E: nextE.toFixed(2),
      T: nextT.toFixed(2),
      O_PJ: pjNeeded.toFixed(2),
      O_CLT: cltNeeded.toFixed(2),
    });
  };

  const handleApplyWizardDistribution = () => {
    const eAmt = Math.max(0, Number((parseFloat(wizardAmounts.E.replace(',', '.')) || 0).toFixed(2)));
    const tAmt = Math.max(0, Number((parseFloat(wizardAmounts.T.replace(',', '.')) || 0).toFixed(2)));
    const pjAmt = Math.max(0, Number((parseFloat(wizardAmounts.O_PJ.replace(',', '.')) || 0).toFixed(2)));
    const cltAmt = Math.max(0, Number((parseFloat(wizardAmounts.O_CLT.replace(',', '.')) || 0).toFixed(2)));
    const oAmt = Number((pjAmt + cltAmt).toFixed(2));
    const newTotal = Number((eAmt + tAmt + oAmt).toFixed(2));
    if (newTotal <= 0) return;

    const ePct = Number(((eAmt / newTotal) * 100).toFixed(1));
    const tPct = Number(((tAmt / newTotal) * 100).toFixed(1));
    const oPct = Math.max(0, Number((100 - ePct - tPct).toFixed(1)));

    setConfig(prev => ({
      ...prev,
      splitMode: 'amount',
      splitOperationalByLink: true,
      operationalSubAmounts: { O_PJ: pjAmt, O_CLT: cltAmt },
      tierAmounts: { E: eAmt, T: tAmt, O: oAmt },
      tierSplits: { E: ePct, T: tPct, O: oPct },
      totalPoolAmount: newTotal,
    }));
    setIsWizardModalOpen(false);
  };

  // CRUD de Grupos de Montante Específico (Rateio Exclusivo)
  const dedicatedGroups = config.dedicatedGroups || [];

  const handleCreateDedicatedGroup = () => {
    const nextIdx = (config.dedicatedGroups || []).length + 1;
    const newGroup: BprDedicatedGroup = {
      id: `bpr-grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Grupo Específico ${nextIdx}`,
      criteriaDescription: '',
      enabled: true,
      poolAmount: 5000,
      distributionMode: 'equal',
      fundingSource: 'selected_layers',
      fundingSourceLayers: ['E', 'T'],
      eligibilityPolicy: 'follow_bpr_rules',
      applyPerformanceFactor: true,
      reducedFactorPct: 75,
      redistributePerformanceResidual: true,
      members: [],
    };
    setConfig(prev => ({
      ...prev,
      allowDedicatedGroups: true,
      dedicatedGroups: [...(prev.dedicatedGroups || []), newGroup],
    }));
    setActiveEditingGroupId(newGroup.id);
  };

  const handleUpdateDedicatedGroup = (groupId: string, patch: Partial<BprDedicatedGroup>) => {
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).map(g => {
        if (g.id !== groupId) return g;
        const next: BprDedicatedGroup = { ...g, ...patch };
        if (patch.distributionMode === 'amount') {
          const sumAmt = Number(
            next.members.reduce((acc, m) => acc + Math.max(0, Number(m.amount || 0)), 0).toFixed(2)
          );
          if (sumAmt > 0) {
            next.poolAmount = sumAmt;
          }
        }
        return next;
      }),
    }));
  };

  const handleDeleteDedicatedGroup = (groupId: string) => {
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).filter(g => g.id !== groupId),
    }));
    if (activeEditingGroupId === groupId) {
      setActiveEditingGroupId(null);
    }
  };

  const handleToggleDedicatedGroupMember = (groupId: string, employeeId: string) => {
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).map(g => {
        if (g.id !== groupId) return g;
        const exists = g.members.some(m => m.employeeId === employeeId);
        const nextMembers = exists
          ? g.members.filter(m => m.employeeId !== employeeId)
          : [...g.members, { employeeId, percentage: 0, amount: 0 }];
        const nextPool = g.distributionMode === 'amount'
          ? Number(nextMembers.reduce((acc, m) => acc + Math.max(0, Number(m.amount || 0)), 0).toFixed(2))
          : g.poolAmount;
        return { ...g, members: nextMembers, poolAmount: nextPool };
      }),
    }));
  };

  const handleBatchSelectDedicatedMembers = (
    groupId: string,
    candidateIds: string[],
    mode: 'add' | 'remove'
  ) => {
    const targetSet = new Set(candidateIds);
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).map(g => {
        if (g.id !== groupId) return g;
        let nextMembers = g.members;
        if (mode === 'add') {
          const existingSet = new Set(g.members.map(m => m.employeeId));
          const toAppend = candidateIds
            .filter(id => !existingSet.has(id))
            .map(id => ({ employeeId: id, percentage: 0, amount: 0 }));
          nextMembers = [...g.members, ...toAppend];
        } else {
          nextMembers = g.members.filter(m => !targetSet.has(m.employeeId));
        }
        const nextPool = g.distributionMode === 'amount'
          ? Number(nextMembers.reduce((acc, m) => acc + Math.max(0, Number(m.amount || 0)), 0).toFixed(2))
          : g.poolAmount;
        return { ...g, members: nextMembers, poolAmount: nextPool };
      }),
    }));
  };

  const handleUpdateDedicatedMemberValue = (
    groupId: string,
    employeeId: string,
    field: 'percentage' | 'amount',
    rawVal: string
  ) => {
    const parsed = parseFloat(rawVal);
    const sanitized = !isNaN(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : 0;
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).map(g => {
        if (g.id !== groupId) return g;
        const nextMembers = g.members.map(m =>
          m.employeeId === employeeId ? { ...m, [field]: sanitized } : m
        );
        const nextPool = field === 'amount' && g.distributionMode === 'amount'
          ? Number(nextMembers.reduce((acc, m) => acc + Math.max(0, Number(m.amount || 0)), 0).toFixed(2))
          : g.poolAmount;
        return { ...g, members: nextMembers, poolAmount: nextPool };
      }),
    }));
  };

  const handleUpdateDedicatedMemberFactor = (
    groupId: string,
    employeeId: string,
    rawVal: string
  ) => {
    const trimmed = rawVal.trim();
    const parsed = parseFloat(trimmed);
    const nextFactor = trimmed === '' || isNaN(parsed)
      ? undefined
      : Math.min(100, Math.max(0, Number(parsed.toFixed(1))));
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).map(g => {
        if (g.id !== groupId) return g;
        const nextMembers = g.members.map(m =>
          m.employeeId === employeeId ? { ...m, customFactorPct: nextFactor } : m
        );
        return { ...g, members: nextMembers };
      }),
    }));
  };

  const handleDistributeDedicatedGroupEquallyPct = (groupId: string) => {
    setConfig(prev => ({
      ...prev,
      dedicatedGroups: (prev.dedicatedGroups || []).map(g => {
        if (g.id !== groupId || g.members.length === 0) return g;
        const n = g.members.length;
        const base = Number((100 / n).toFixed(2));
        const remainder = Number((100 - base * n).toFixed(2));
        const nextMembers = g.members.map((m, idx) => ({
          ...m,
          percentage: idx === 0 ? Number((base + remainder).toFixed(2)) : base,
        }));
        return { ...g, members: nextMembers };
      }),
    }));
  };

  const formatDedicatedFundingLabel = (src: BprDedicatedGroupFundingSource, layers?: BprCamada[]) => {
    if (src === 'selected_layers') {
      const clean = (layers || []).filter((k): k is BprCamada => k === 'E' || k === 'T' || k === 'O');
      return clean.length > 0 ? `Abate de ${clean.join(' + ')}` : 'Abate de Camadas Selecionadas';
    }
    const map: Record<BprDedicatedGroupFundingSource, string> = {
      total_pool: 'Abate do Bolo Geral',
      selected_layers: 'Abate de Camadas Selecionadas',
      extra_bonus: 'Acréscimo Extra (Não Abate)',
      E: 'Abate da Camada E',
      T: 'Abate da Camada T',
      O: 'Abate da Camada O',
    };
    return map[src] || src;
  };

  const formatDedicatedModeLabel = (mode: BprDedicatedGroupDistributionMode) => {
    const map: Record<BprDedicatedGroupDistributionMode, string> = {
      equal: 'Igualitário',
      percentage: '% por Pessoa',
      amount: 'Valor Fixo R$',
    };
    return map[mode] || mode;
  };

  const formatPctPtBr = (val?: number) =>
    `${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

  const formatMultiplePtBr = (val?: number) =>
    `${(val || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`;

  // Atualização de Ciclo (alinhada aos períodos oficiais dos botões: Ciclo 1 = 01/07..31/12 Março; Ciclo 2 = 01/01..30/06 Setembro)
  const handleCycleChange = (cycle: BprCycle) => {
    const year = config.year;
    if (cycle === 'ciclo_1') {
      setConfig(prev => ({
        ...prev,
        cycle: 'ciclo_1',
        periodStartDate: `${year}-07-01`,
        periodEndDate: `${year}-12-31`,
        paymentDate: `${year + 1}-03-31`,
      }));
    } else if (cycle === 'ciclo_2') {
      setConfig(prev => ({
        ...prev,
        cycle: 'ciclo_2',
        periodStartDate: `${year}-01-01`,
        periodEndDate: `${year}-06-30`,
        paymentDate: `${year}-09-30`,
      }));
    } else {
      const newConf = BprService.getDefaultConfig('custom', year);
      setConfig(prev => ({
        ...prev,
        cycle: 'custom',
        periodStartDate: newConf.periodStartDate,
        periodEndDate: newConf.periodEndDate,
        paymentDate: newConf.paymentDate,
      }));
    }
  };

  // Toggle de Empresas na Seleção Múltipla
  const handleToggleCompany = (company: string) => {
    const norm = normalizeCompanyName(company);
    setConfig(prev => {
      const current = (prev.companiesFilter || []).map(c => normalizeCompanyName(c));
      const exists = current.includes(norm);
      const updated = exists ? current.filter(c => c !== norm) : [...current, norm];
      return { ...prev, companiesFilter: updated };
    });
  };

  // Toggle de Vínculos na Seleção
  const handleToggleLinkType = (link: string) => {
    setConfig(prev => {
      const current = prev.linkTypesFilter || [];
      const exists = current.includes(link);
      const updated = exists ? current.filter(l => l !== link) : [...current, link];
      return { ...prev, linkTypesFilter: updated };
    });
  };

  // Normalização sem acentos compartilhada via @/lib/text-search

  // Projeção Reativa do Simulador de Meta por Múltiplo Salarial (x)
  const targetMultipleSimulation = useMemo(() => {
    return BprService.simulatePoolFromTargetMultiples(summary.candidates, targetMultiples);
  }, [summary.candidates, targetMultiples]);

  const handleLoadCurrentMultiplesToSimulator = () => {
    setTargetMultiples({
      E: summary.layers.E.bprMultipleOfMonthlyAvg || 2.0,
      T: summary.layers.T.bprMultipleOfMonthlyAvg || 1.5,
      O: summary.layers.O.bprMultipleOfMonthlyAvg || 1.0,
    });
  };

  const handleApplyTargetMultipleSimulation = () => {
    if (targetMultipleSimulation.totalRequiredPool <= 0) return;
    setConfig(prev => ({
      ...prev,
      splitMode: 'amount',
      totalPoolAmount: targetMultipleSimulation.totalRequiredPool,
      tierAmounts: {
        E: targetMultipleSimulation.layers.E.requiredLayerAmount,
        T: targetMultipleSimulation.layers.T.requiredLayerAmount,
        O: targetMultipleSimulation.layers.O.requiredLayerAmount,
      },
      tierSplits: {
        E: targetMultipleSimulation.layers.E.equivalentPercentage,
        T: targetMultipleSimulation.layers.T.equivalentPercentage,
        O: targetMultipleSimulation.layers.O.equivalentPercentage,
      }
    }));
  };

  // Listas de Atuações e Departamentos disponíveis para filtro rápido na grade (deduplicadas sem diferenciar caixa/acentos)
  const availableJobRoles = useMemo(() => {
    const byNorm = new Map<string, string>();
    summary.candidates.forEach(c => {
      const raw = (c.jobRole || '').trim();
      if (!raw) return;
      const norm = normalizeSearchText(raw);
      const existing = byNorm.get(norm);
      // Prefere exibição em capitalização mista quando houver variação toda em CAIXA ALTA
      if (!existing || (existing === existing.toUpperCase() && raw !== raw.toUpperCase())) {
        byNorm.set(norm, raw);
      }
    });
    return Array.from(byNorm.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [summary.candidates]);

  const availableDepartments = useMemo(() => {
    const byNorm = new Map<string, string>();
    summary.candidates.forEach(c => {
      const raw = (c.department || '').trim();
      if (!raw) return;
      const norm = normalizeSearchText(raw);
      const existing = byNorm.get(norm);
      if (!existing || (existing === existing.toUpperCase() && raw !== raw.toUpperCase())) {
        byNorm.set(norm, raw);
      }
    });
    return Array.from(byNorm.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [summary.candidates]);

  // Lista alfabética de nomes disponíveis para o dropdown "Filtrar por Nome"
  const availableCandidateNames = useMemo(() => {
    const targetRoleNorm = jobRoleFilter ? normalizeSearchText(jobRoleFilter) : '';
    const targetDeptNorm = departmentFilter ? normalizeSearchText(departmentFilter) : '';
    return summary.candidates
      .filter(c => {
        if (statusFilter === 'eligible' && !c.isEligible) return false;
        if (statusFilter === 'ineligible' && c.isEligible) return false;
        if (selectedCamadaFilters.length > 0) {
          const visual = BprService.resolveCandidateVisualCamada(c);
          const matchesLayer =
            selectedCamadaFilters.includes(visual) ||
            (selectedCamadaFilters.includes('dedicated') && Boolean(c.dedicatedGroupId));
          if (!matchesLayer) return false;
        }
        if (targetRoleNorm && normalizeSearchText(c.jobRole) !== targetRoleNorm) return false;
        if (targetDeptNorm && normalizeSearchText(c.department) !== targetDeptNorm) return false;
        return true;
      })
      .map(c => {
        const isPJ = isCandidatePj(c);
        const primary = isPJ ? (c.corporateName || c.name) : c.name;
        const resp = isPJ && c.responsibleName && c.responsibleName !== primary ? ` (${c.responsibleName})` : '';
        return { id: c.employeeId, label: `${primary}${resp}` };
      })
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [summary.candidates, statusFilter, selectedCamadaFilters, jobRoleFilter, departmentFilter]);

  // Filtragem da Lista para Exibição (sempre ordenada por Camada: E -> T -> O-PJ -> O-CLT)
  const displayedCandidates = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    const targetRoleNorm = jobRoleFilter ? normalizeSearchText(jobRoleFilter) : '';
    const targetDeptNorm = departmentFilter ? normalizeSearchText(departmentFilter) : '';
    return summary.candidates
      .filter(c => {
        if (statusFilter === 'eligible' && !c.isEligible) return false;
        if (statusFilter === 'ineligible' && c.isEligible) return false;
        if (selectedCamadaFilters.length > 0) {
          const visual = BprService.resolveCandidateVisualCamada(c);
          const matchesLayer =
            selectedCamadaFilters.includes(visual) ||
            (selectedCamadaFilters.includes('dedicated') && Boolean(c.dedicatedGroupId));
          if (!matchesLayer) return false;
        }
        if (targetRoleNorm && normalizeSearchText(c.jobRole) !== targetRoleNorm) return false;
        if (targetDeptNorm && normalizeSearchText(c.department) !== targetDeptNorm) return false;
        if (selectedEmployeeIdFilter && c.employeeId !== selectedEmployeeIdFilter) return false;

        if (q) {
          const haystack = normalizeSearchText(
            `${c.name} ${c.corporateName || ''} ${c.responsibleName || ''} ${c.jobRole || ''} ${c.department || ''} ${c.dedicatedGroupName || ''}`
          );
          if (!haystack.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => BprService.compareCandidatesByVisualCamada(a, b));
  }, [summary.candidates, statusFilter, selectedCamadaFilters, jobRoleFilter, departmentFilter, selectedEmployeeIdFilter, searchQuery]);

  // Seleção direta na Grade Principal para criar Grupo / Cenário de Montante Específico
  const selectableDisplayedIds = useMemo(() => {
    const excludedSet = new Set(config.manuallyExcludedEmployeeIds || []);
    return displayedCandidates
      .filter(c => !excludedSet.has(c.employeeId) && !c.dedicatedGroupId)
      .map(c => c.employeeId);
  }, [displayedCandidates, config.manuallyExcludedEmployeeIds]);

  const selectedCandidatesSummary = useMemo(() => {
    const selectedSet = new Set(selectedIdsForNewGroup);
    const chosen = summary.candidates.filter(c => selectedSet.has(c.employeeId) && !c.dedicatedGroupId);
    const counts: Record<BprCamada, number> = { E: 0, T: 0, O: 0 };
    let eligibleInSelection = 0;
    chosen.forEach(c => {
      counts[c.camada] = (counts[c.camada] || 0) + 1;
      if (c.isEligible) eligibleInSelection += 1;
    });
    const sorted = (['O', 'T', 'E'] as BprCamada[]).sort((a, b) => counts[b] - counts[a]);
    const predominantCamada: BprCamada = counts[sorted[0]] > 0 ? sorted[0] : 'O';
    return { chosen, count: chosen.length, eligibleInSelection, predominantCamada };
  }, [selectedIdsForNewGroup, summary.candidates]);

  const handleOpenBatchLockModal = (
    tab: 'selection' | 'import_export' = 'selection',
    defaultTarget?: 'selected_grid' | 'visible_grid' | 'camada'
  ) => {
    const resolvedTarget = defaultTarget || (selectedCandidatesSummary.count > 0 ? 'selected_grid' : 'visible_grid');
    setBatchLockTab(tab);
    setBatchLockTargetMode(resolvedTarget);
    setBatchLockCopyToast(false);
    setIsBatchLockModalOpen(true);
  };

  const handleToggleBatchLockSourceLayer = (layer: BprCamada) => {
    setBatchLockSourceLayers(prev => {
      const exists = prev.includes(layer);
      if (exists && prev.length <= 1) return prev;
      const next = exists ? prev.filter(k => k !== layer) : [...prev, layer];
      return (['E', 'T', 'O'] as BprCamada[]).filter(k => next.includes(k));
    });
  };

  const batchLockParsedAmount = useMemo(() => {
    const num = parseFloat(batchLockAmountInput.trim().replace(',', '.'));
    return Number.isFinite(num) && num >= 0 ? Number(num.toFixed(2)) : 0;
  }, [batchLockAmountInput]);

  const batchLockTargetIds = useMemo(() => {
    if (batchLockTargetMode === 'selected_grid') {
      return selectedIdsForNewGroup;
    }
    if (batchLockTargetMode === 'visible_grid') {
      return displayedCandidates.filter(c => c.isEligible).map(c => c.employeeId);
    }
    return summary.candidates
      .filter(c => c.isEligible && !c.dedicatedGroupId && BprService.resolveCandidateVisualCamada(c) === batchLockTargetCamada)
      .map(c => c.employeeId);
  }, [batchLockTargetMode, batchLockTargetCamada, selectedIdsForNewGroup, displayedCandidates, summary.candidates]);

  const batchLockBuildResult = useMemo(() => {
    return BprService.buildBatchLockedValuesPatch(summary.candidates, batchLockTargetIds, {
      amount: batchLockParsedAmount,
      sourceLayers: batchLockSourceLayers,
      reason: batchLockReasonInput,
    });
  }, [summary.candidates, batchLockTargetIds, batchLockParsedAmount, batchLockSourceLayers, batchLockReasonInput]);

  const batchLockPreviewSummary = useMemo(() => {
    if (!isBatchLockModalOpen || batchLockTab !== 'selection' || batchLockBuildResult.appliedIds.length === 0) {
      return null;
    }
    const nextLocked = { ...(config.lockedValues || {}), ...batchLockBuildResult.lockedValuesPatch };
    const nextOverrides = { ...(config.rateioOverrides || {}) };
    const nextAdd = { ...(config.additionalAmounts || {}) };
    const nextAddReasons = { ...(config.additionalReasons || {}) };
    batchLockBuildResult.appliedIds.forEach(id => {
      delete nextOverrides[id];
      delete nextAdd[id];
      delete nextAddReasons[id];
    });
    return BprService.calculateBpr(employees, monthlyCosts, {
      ...config,
      lockedValues: nextLocked,
      rateioOverrides: nextOverrides,
      additionalAmounts: nextAdd,
      additionalReasons: nextAddReasons,
    });
  }, [isBatchLockModalOpen, batchLockTab, batchLockBuildResult, config, employees, monthlyCosts]);

  const handleConfirmBatchLockApply = () => {
    if (batchLockBuildResult.appliedIds.length === 0) return;
    setConfig(prev => {
      const nextLocked = { ...(prev.lockedValues || {}), ...batchLockBuildResult.lockedValuesPatch };
      const nextOverrides = { ...(prev.rateioOverrides || {}) };
      const nextAdd = { ...(prev.additionalAmounts || {}) };
      const nextAddReasons = { ...(prev.additionalReasons || {}) };
      batchLockBuildResult.appliedIds.forEach(id => {
        delete nextOverrides[id];
        delete nextAdd[id];
        delete nextAddReasons[id];
      });
      return {
        ...prev,
        lockedValues: nextLocked,
        rateioOverrides: nextOverrides,
        additionalAmounts: nextAdd,
        additionalReasons: nextAddReasons,
      };
    });
    setIsBatchLockModalOpen(false);
  };

  const batchLockParsedImport = useMemo(() => {
    if (!batchLockImportText.trim()) {
      return { matched: [], unmatchedLines: [], totalLockedAmount: 0 };
    }
    return BprService.parseBatchLockedValuesImport(batchLockImportText, summary.candidates);
  }, [batchLockImportText, summary.candidates]);

  const handleDownloadLockedCsv = (includeAllTemplate: boolean) => {
    const csv = BprService.exportLockedValuesCsv(summary.candidates, config.lockedValues, includeAllTemplate);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = includeAllTemplate
      ? `Modelo_Travamento_BPR_${config.cycle}_${config.year}.csv`
      : `Valores_Fixados_BPR_${config.cycle}_${config.year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyLockedCsv = async () => {
    const csv = BprService.exportLockedValuesCsv(summary.candidates, config.lockedValues, false);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(csv);
      setBatchLockCopyToast(true);
      setTimeout(() => setBatchLockCopyToast(false), 2500);
    }
  };

  const handleUploadBatchLockFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setBatchLockImportText(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleConfirmBatchImportApply = () => {
    if (batchLockParsedImport.matched.length === 0) return;
    setConfig(prev => {
      const nextLocked = batchLockImportMode === 'replace' ? {} : { ...(prev.lockedValues || {}) };
      const nextOverrides = { ...(prev.rateioOverrides || {}) };
      const nextAdd = { ...(prev.additionalAmounts || {}) };
      const nextAddReasons = { ...(prev.additionalReasons || {}) };
      batchLockParsedImport.matched.forEach(item => {
        nextLocked[item.employeeId] = {
          amount: item.amount,
          sourceLayers: item.sourceLayers,
          ...(item.reason ? { reason: item.reason } : { reason: 'Importado em lote' }),
        };
        delete nextOverrides[item.employeeId];
        delete nextAdd[item.employeeId];
        delete nextAddReasons[item.employeeId];
      });
      return {
        ...prev,
        lockedValues: nextLocked,
        rateioOverrides: nextOverrides,
        additionalAmounts: nextAdd,
        additionalReasons: nextAddReasons,
      };
    });
    setIsBatchLockModalOpen(false);
  };

  const handleToggleSelectForNewGroup = (employeeId: string) => {
    setSelectedIdsForNewGroup(prev =>
      prev.includes(employeeId) ? prev.filter(id => id !== employeeId) : [...prev, employeeId]
    );
  };

  const handleToggleSelectAllVisibleForNewGroup = () => {
    const allVisibleSelected =
      selectableDisplayedIds.length > 0 &&
      selectableDisplayedIds.every(id => selectedIdsForNewGroup.includes(id));
    if (allVisibleSelected) {
      const visibleSet = new Set(selectableDisplayedIds);
      setSelectedIdsForNewGroup(prev => prev.filter(id => !visibleSet.has(id)));
    } else {
      setSelectedIdsForNewGroup(prev => Array.from(new Set([...prev, ...selectableDisplayedIds])));
    }
  };

  const handleCreateDedicatedGroupFromSelection = () => {
    const chosen = selectedCandidatesSummary.chosen;
    if (chosen.length === 0) return;

    const nextIdx = (config.dedicatedGroups || []).length + 1;
    const uniqueRoles = Array.from(new Set(chosen.map(c => (c.jobRole || '').trim()).filter(Boolean)));
    const qClean = searchQuery.trim();
    let suggestedName = `Grupo Específico ${nextIdx}`;
    if (jobRoleFilter) {
      suggestedName = `Grupo ${jobRoleFilter}`;
    } else if (departmentFilter) {
      suggestedName = `Grupo ${departmentFilter}`;
    } else if (qClean.length >= 3 && qClean.length <= 30) {
      suggestedName = `Grupo ${qClean}`;
    } else if (uniqueRoles.length === 1) {
      suggestedName = `Grupo ${uniqueRoles[0]}`;
    }

    const newGroup: BprDedicatedGroup = {
      id: `bpr-grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: suggestedName.slice(0, 80),
      criteriaDescription: '',
      enabled: true,
      poolAmount: 5000,
      distributionMode: 'equal',
      fundingSource: selectedCandidatesSummary.predominantCamada,
      eligibilityPolicy: 'follow_bpr_rules',
      applyPerformanceFactor: true,
      reducedFactorPct: 75,
      redistributePerformanceResidual: true,
      members: chosen.map(c => ({ employeeId: c.employeeId, percentage: 0, amount: 0 })),
    };

    setConfig(prev => ({
      ...prev,
      allowDedicatedGroups: true,
      dedicatedGroups: [...(prev.dedicatedGroups || []), newGroup],
    }));
    setSelectedIdsForNewGroup([]);
    setActiveEditingGroupId(newGroup.id);
    setIsDedicatedGroupsModalOpen(true);
  };

  const specificAmountStatusCounts = useMemo(() => {
    const excludedSet = new Set(config.manuallyExcludedEmployeeIds || []);
    let eligible = 0;
    let ineligible = 0;
    let excluded = 0;
    summary.candidates.forEach(c => {
      if (excludedSet.has(c.employeeId)) excluded += 1;
      else if (c.isEligible) eligible += 1;
      else ineligible += 1;
    });
    return {
      all: summary.candidates.length,
      eligible,
      ineligible,
      excluded,
    };
  }, [summary.candidates, config.manuallyExcludedEmployeeIds]);

  const specificAmountFilteredCandidates = useMemo(() => {
    const excludedSet = new Set(config.manuallyExcludedEmployeeIds || []);
    const q = normalizeSearchText(specificAmountSearch);
    return summary.candidates
      .filter(c => {
        const isExcl = excludedSet.has(c.employeeId);
        if (specificAmountEligibilityFilter === 'eligible' && (!c.isEligible || isExcl)) return false;
        if (specificAmountEligibilityFilter === 'ineligible' && (c.isEligible || isExcl)) return false;
        if (specificAmountEligibilityFilter === 'excluded' && !isExcl) return false;
        if (specificAmountCamadaFilter && BprService.resolveCandidateVisualCamada(c) !== specificAmountCamadaFilter) {
          return false;
        }
        if (!q) return true;
        return normalizeSearchText(
          `${c.corporateName || ''} ${c.name} ${c.jobRole || ''} ${c.department || ''} ${c.company || ''}`
        ).includes(q);
      })
      .sort((a, b) => {
        const aSel = specificAmountSelectedIds.includes(a.employeeId) ? 0 : 1;
        const bSel = specificAmountSelectedIds.includes(b.employeeId) ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
        return (a.corporateName || a.name).localeCompare(b.corporateName || b.name, 'pt-BR');
      });
  }, [
    summary.candidates,
    config.manuallyExcludedEmployeeIds,
    specificAmountSearch,
    specificAmountEligibilityFilter,
    specificAmountCamadaFilter,
    specificAmountSelectedIds,
  ]);

  const specificAmountBuildPreview = useMemo(() => {
    const parsedAmt = Math.max(0, Number((parseFloat(specificAmountValueInput.replace(',', '.')) || 0).toFixed(2)));
    const dist = BprService.buildSpecificAmountAdditionalDistribution(
      summary.candidates,
      specificAmountSelectedIds,
      parsedAmt,
      {
        reason: specificAmountReasonInput,
        includeIneligible: specificAmountMode === 'exclusive_group',
      }
    );
    return { parsedAmt, ...dist };
  }, [summary.candidates, specificAmountSelectedIds, specificAmountValueInput, specificAmountReasonInput, specificAmountMode]);

  const specificAmountOriginComparison = useMemo(() => {
    if (!isSpecificAmountHelperOpen || !isSpecificAmountCompareOpen) return null;
    return BprService.compareSpecificAmountOrigins(summary.candidates, config, {
      mode: specificAmountMode,
      targetEmployeeIds: specificAmountSelectedIds,
      totalAmount: specificAmountBuildPreview.parsedAmt,
      sourceLayers: specificAmountSourceLayers,
      reason: specificAmountReasonInput,
    });
  }, [
    isSpecificAmountHelperOpen,
    isSpecificAmountCompareOpen,
    summary.candidates,
    config,
    specificAmountMode,
    specificAmountSelectedIds,
    specificAmountBuildPreview.parsedAmt,
    specificAmountSourceLayers,
    specificAmountReasonInput,
  ]);

  const handleToggleSpecificAmountSourceLayer = (layer: BprCamada) => {
    setSpecificAmountOrigin('selected_layers');
    setSpecificAmountSourceLayers(prev => {
      const exists = prev.includes(layer);
      if (exists && prev.length <= 1) return prev;
      const rawNext = exists ? prev.filter(k => k !== layer) : [...prev, layer];
      return (['E', 'T', 'O'] as BprCamada[]).filter(k => rawNext.includes(k));
    });
  };

  const handleApplySpecificAmountToCockpit = (
    originOverride?: 'selected_layers' | 'extra_bonus' | 'total_pool'
  ) => {
    const resolvedOrigin = originOverride || specificAmountOrigin;
    if (originOverride) {
      setSpecificAmountOrigin(originOverride);
    }
    const { parsedAmt, appliedIds, additionalAmountsPatch, additionalReasonsPatch } = specificAmountBuildPreview;
    if (parsedAmt <= 0 || specificAmountSelectedIds.length === 0) return;

    if (specificAmountMode === 'exclusive_group') {
      const excludedSet = new Set(config.manuallyExcludedEmployeeIds || []);
      const hasIneligibleOrExcluded = specificAmountSelectedIds.some(id => {
        const cand = summary.candidates.find(c => c.employeeId === id);
        return !cand?.isEligible || excludedSet.has(id);
      });
      const nextIdx = (config.dedicatedGroups || []).length + 1;
      const reasonTrim = specificAmountReasonInput.trim();
      const newGroup: BprDedicatedGroup = {
        id: `bpr-grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: reasonTrim ? reasonTrim.slice(0, 60) : `Montante Específico ${nextIdx}`,
        criteriaDescription: reasonTrim,
        enabled: true,
        poolAmount: parsedAmt,
        distributionMode: 'equal',
        fundingSource: resolvedOrigin,
        ...(resolvedOrigin === 'selected_layers' ? { fundingSourceLayers: specificAmountSourceLayers } : {}),
        eligibilityPolicy: hasIneligibleOrExcluded ? 'include_all_as_exception' : 'follow_bpr_rules',
        applyPerformanceFactor: false,
        reducedFactorPct: 75,
        redistributePerformanceResidual: true,
        members: specificAmountSelectedIds.map(id => ({ employeeId: id, percentage: 0, amount: 0 })),
      };
      setConfig(prev => ({
        ...prev,
        allowDedicatedGroups: true,
        manuallyExcludedEmployeeIds: (prev.manuallyExcludedEmployeeIds || []).filter(
          id => !specificAmountSelectedIds.includes(id)
        ),
        dedicatedGroups: [...(prev.dedicatedGroups || []), newGroup],
      }));
      setSpecificAmountSelectedIds([]);
      setIsSpecificAmountCompareOpen(false);
      setIsSpecificAmountHelperOpen(false);
      return;
    }

    if (appliedIds.length === 0) return;
    setConfig(prev => {
      const nextLocked = { ...(prev.lockedValues || {}) };
      appliedIds.forEach(id => {
        delete nextLocked[id];
      });
      return {
        ...prev,
        lockedValues: nextLocked,
        additionalAmounts: { ...(prev.additionalAmounts || {}), ...additionalAmountsPatch },
        additionalReasons: { ...(prev.additionalReasons || {}), ...additionalReasonsPatch },
        additionalDeductionSource: resolvedOrigin,
        ...(resolvedOrigin === 'selected_layers'
          ? { additionalDeductionLayers: specificAmountSourceLayers }
          : {}),
      };
    });
    setIsSpecificAmountCompareOpen(false);
    setIsSpecificAmountHelperOpen(false);
  };

  // Prévia Antes x Depois de cada grupo no Modal de Grupos Específicos
  const groupImpactPreviewMap = useMemo(() => {
    const map = new Map<string, BprDedicatedGroupImpactPreview>();
    if (!isDedicatedGroupsModalOpen) return map;
    (config.dedicatedGroups || []).forEach(g => {
      map.set(g.id, BprService.previewDedicatedGroupImpact(employees, monthlyCosts, config, g.id));
    });
    return map;
  }, [isDedicatedGroupsModalOpen, employees, monthlyCosts, config]);

  // Resumo Dinâmico dos Critérios Ativos (reflete percentuais e valores reais atualizados no cenário)
  const generateCurrentCriteriaSummary = () => {
    const cycleLabel = BprService.resolveReferenceSemesterLabel(config, 'long');
    const realE = summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount;
    const realT = summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount;
    const realO = summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount;
    const splitDesc = `Participação Real: Estratégico ${formatSplitPct(summary.layers.E.allocatedPercentage)} (${formatCurrency(realE)}), Tático ${formatSplitPct(summary.layers.T.allocatedPercentage)} (${formatCurrency(realT)}), Operacional ${formatSplitPct(summary.layers.O.allocatedPercentage)} (${formatCurrency(realO)})`;
    const glosaDesc = config.allowGlosados
      ? `Glosados incluídos (${config.selectedGlosadosExceptions.length} exceções)`
      : 'Glosados desclassificados';
    const inativoDesc = config.allowInativos
      ? `Inativos na data de pagamento incluídos (${config.selectedInativosExceptions.length} exceções)`
      : 'Inativos desclassificados';
    const empresasDesc = config.companiesFilter.length > 0 ? `Empresas: ${config.companiesFilter.join(', ')}` : 'Todas as empresas';
    const vinculosDesc = config.linkTypesFilter.length > 0 ? `Vínculos: ${config.linkTypesFilter.join(', ')}` : 'Todos os regimes (CLT, PJ, etc.)';
    const addSourceDesc = BprService.formatAdditionalDeductionSourceLabel(config);
    const addDesc = (summary.totalAdditionalAmount || 0) > 0
      ? ` | Adicionais Individuais: R$ ${(summary.totalAdditionalAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (${addSourceDesc})`
      : '';
    const dedicatedDesc = (summary.dedicatedGroupsCount || 0) > 0
      ? ` | Grupos de Montante Específico: ${summary.dedicatedGroupsCount} grupo(s) · ${summary.dedicatedMembersCount || 0} pessoa(s) · R$ ${(summary.dedicatedGroupsAllocatedTotal || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
      : '';
    const rateioOvCount = Object.keys(config.rateioOverrides || {}).length;
    const rateioOvDesc = rateioOvCount > 0
      ? ` | Ajustes Manuais de Rateio: ${rateioOvCount} favorecido(s)`
      : '';
    const lockedCount = Object.keys(config.lockedValues || {}).length;
    const lockedDesc = lockedCount > 0
      ? ` | Valores Fixados (Travados): ${lockedCount} favorecido(s)`
      : '';
    const opSplitDesc = summary.layers.O.isOperationalSplit
      ? ` | Operacional Dividido: PJ ${formatCurrency(summary.layers.O.opPjAmount || 0)} (${summary.layers.O.opPjEligibleCount || 0} fav.) · CLT ${formatCurrency(summary.layers.O.opCltAmount || 0)} (${summary.layers.O.opCltEligibleCount || 0} fav.)`
      : '';

    return `Ciclo ${cycleLabel} ${config.year} | Montante R$ ${summary.totalPoolAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} | ${splitDesc}${opSplitDesc}${dedicatedDesc}${addDesc}${lockedDesc}${rateioOvDesc} | ${glosaDesc} | ${inativoDesc} | ${empresasDesc} | ${vinculosDesc}`;
  };

  // Limpar Cenário na Tela (antes de salvar, preservando ciclo, ano, datas e montante global)
  const handleResetCurrentScenario = () => {
    if (!confirm('Deseja limpar todos os ajustes da simulação atual na tela (travamentos, edições, adicionais, grupos e exceções)?')) {
      return;
    }
    setConfig(prev => BprService.createCleanScenarioConfig(prev, scopePolicy));
    setEditingScenario(null);
    setSelectedIdsForNewGroup([]);
    setFloorSourceLayers(['E', 'T']);
    setSaveSuccessToast('Cenário limpo na tela! Parâmetros padrão restaurados.');
    setTimeout(() => setSaveSuccessToast(null), 3500);
  };

  // Editar Cenário Já Salvo diretamente no Cockpit
  const handleStartEditSavedScenario = (scenario: BprSavedScenario) => {
    setConfig(BprService.sanitizeConfigForScope(scenario.config, scopePolicy));
    setEditingScenario(scenario);
    setSaveScenarioUpdateExisting(true);
    setIsSavedScenariosModalOpen(false);
    setSaveSuccessToast(`Editando cenário "${scenario.name}". Faça os ajustes e clique em "Atualizar Cenário".`);
    setTimeout(() => setSaveSuccessToast(null), 4000);
  };

  // Abrir Modal de Salvar / Atualizar Cenário
  const handleOpenSaveScenarioModal = () => {
    const cycleLabel = BprService.resolveReferenceSemesterLabel(config, 'short');
    if (editingScenario) {
      setScenarioNameInput(editingScenario.name);
      setStudyDateInput(new Date().toISOString().slice(0, 10));
      setCriteriaDescriptionInput(generateCurrentCriteriaSummary());
      setSaveAsBaselineInput(Boolean(editingScenario.isBaseline));
      setSaveScenarioUpdateExisting(true);
    } else {
      const defaultName = `Cenário BPR ${cycleLabel} ${config.year} - ${new Date().toLocaleDateString('pt-BR')}`;
      setScenarioNameInput(defaultName);
      setStudyDateInput(new Date().toISOString().slice(0, 10));
      setCriteriaDescriptionInput(generateCurrentCriteriaSummary());
      setSaveAsBaselineInput(false);
      setSaveScenarioUpdateExisting(false);
    }
    setIsSaveScenarioModalOpen(true);
  };

  // Confirmar e Salvar/Atualizar Cenário (com atualização otimista instantânea e compactação para Supabase/LocalStorage)
  const handleConfirmSaveScenario = async () => {
    if (isSavingScenario || !scenarioNameInput.trim()) return;
    setIsSavingScenario(true);

    const isUpdatingExisting = Boolean(editingScenario && saveScenarioUpdateExisting);
    const nowIso = new Date().toISOString();
    const newScenario: BprSavedScenario = BprService.compactScenarioForStorage({
      id: isUpdatingExisting && editingScenario ? editingScenario.id : `bpr-scen-${Date.now()}`,
      name: scenarioNameInput.trim(),
      studyDate: studyDateInput || nowIso.slice(0, 10),
      criteriaDescription: criteriaDescriptionInput.trim() || generateCurrentCriteriaSummary(),
      isBaseline: saveAsBaselineInput,
      createdAt: isUpdatingExisting && editingScenario ? editingScenario.createdAt : nowIso,
      updatedAt: nowIso,
      config: JSON.parse(JSON.stringify(config)),
      summary: {
        totalPoolAmount: summary.totalPoolAmount,
        basePoolAmount: summary.basePoolAmount,
        extraBonusAmount: summary.extraBonusAmount,
        totalAdditionalAmount: summary.totalAdditionalAmount,
        netPoolForLayers: summary.netPoolForLayers,
        totalPeriodReceivedAmount: summary.totalPeriodReceivedAmount,
        overallRelativeWeight: summary.overallRelativeWeight,
        dedicatedGroupsTotalPool: summary.dedicatedGroupsTotalPool,
        dedicatedGroupsAllocatedTotal: summary.dedicatedGroupsAllocatedTotal,
        dedicatedGroupsExtraBonusTotal: summary.dedicatedGroupsExtraBonusTotal,
        dedicatedGroupsCount: summary.dedicatedGroupsCount,
        dedicatedMembersCount: summary.dedicatedMembersCount,
        dedicatedGroupSummaries: summary.dedicatedGroupSummaries,
        totalDistributedAmount: summary.totalDistributedAmount,
        residualAmount: summary.residualAmount,
        totalCandidates: summary.totalCandidates,
        totalEligible: summary.totalEligible,
        totalIneligible: summary.totalIneligible,
        amountPerE: summary.layers.E.amountPerEligible,
        amountPerT: summary.layers.T.amountPerEligible,
        amountPerO: summary.layers.O.amountPerEligible,
        layers: summary.layers
      },
      candidatesSnapshot: summary.candidates
    });

    // Atualiza imediatamente em tela e fecha o modal para resposta instantânea
    setSavedScenarios(prev => {
      const next = [newScenario, ...prev.filter(s => s.id !== newScenario.id)].slice(0, 50);
      return saveAsBaselineInput
        ? BprService.applyBaselineFlagForCycle(next, newScenario.id, true, nowIso)
        : next;
    });
    if (isUpdatingExisting) {
      setEditingScenario(newScenario);
    }
    setIsSaveScenarioModalOpen(false);
    setSaveSuccessToast(
      isUpdatingExisting
        ? `Cenário "${newScenario.name}" atualizado! Sincronizando na nuvem...`
        : `Cenário "${newScenario.name}" salvo! Sincronizando na nuvem...`
    );

    try {
      const [syncRes, saveRes] = await Promise.all([
        BprService.savePreferencesAsync({
          config,
          targetMultiples,
          role: scopePolicy?.role,
          scopePolicy,
        }),
        BprService.saveScenarioAsync(newScenario),
      ]);

      setSavedScenarios(saveRes.scenarios);
      setPrefSyncStatus(syncRes.syncStatus);
      if (syncRes.preferences?.updatedAt) {
        setPrefLastSyncedAt(syncRes.preferences.updatedAt);
      }
      if (syncRes.syncStatus === 'synced') {
        lastSyncedSignatureRef.current = JSON.stringify({ config, targetMultiples });
      }

      if (saveRes.syncStatus === 'synced') {
        setSaveSuccessToast(
          isUpdatingExisting
            ? `Cenário "${newScenario.name}" atualizado na nuvem com sucesso!`
            : `Cenário "${newScenario.name}" salvo na nuvem com sucesso!`
        );
      } else {
        setSaveSuccessToast(
          isUpdatingExisting
            ? `Cenário "${newScenario.name}" atualizado localmente (nuvem indisponível).`
            : `Cenário "${newScenario.name}" salvo localmente (nuvem indisponível).`
        );
      }
    } catch {
      setSaveSuccessToast(`Cenário "${newScenario.name}" gravado no cache local.`);
    } finally {
      setIsSavingScenario(false);
      setTimeout(() => setSaveSuccessToast(null), 4000);
    }
  };

  // Alternar marcador persistido de Referência Oficial do Ciclo (isBaseline)
  const handleToggleScenarioBaseline = async (scenario: BprSavedScenario) => {
    const nextBaseline = !scenario.isBaseline;
    setUpdatingBaselineId(scenario.id);
    setSavedScenarios(prev => BprService.applyBaselineFlagForCycle(prev, scenario.id, nextBaseline));
    if (nextBaseline && selectedScenarioIdsForCompare.includes(scenario.id)) {
      setReferenceScenarioId(scenario.id);
    } else if (!nextBaseline && referenceScenarioId === scenario.id) {
      setReferenceScenarioId(null);
    }

    try {
      const res = await BprService.setScenarioBaselineAsync(scenario.id, nextBaseline);
      setSavedScenarios(res.scenarios);
    } finally {
      setUpdatingBaselineId(null);
    }
  };

  // Excluir Cenário Salvo definitivamente (LocalStorage + tombstone + Supabase)
  const handleDeleteScenario = async (id: string) => {
    if (!confirm('Deseja realmente excluir este cenário salvo?')) return;
    setSavedScenarios(prev => prev.filter(s => s.id !== id));
    setSelectedScenarioIdsForCompare(prev => prev.filter(scId => scId !== id));
    setReferenceScenarioId(prev => (prev === id ? null : prev));
    const delRes = await BprService.deleteScenarioAsync(id);
    setSavedScenarios(delRes.scenarios);
    setSaveSuccessToast(
      delRes.syncStatus === 'synced'
        ? 'Cenário excluído definitivamente na nuvem e neste navegador.'
        : 'Cenário removido localmente (tombstone registrado).'
    );
    setTimeout(() => setSaveSuccessToast(null), 3500);
  };

  // Restaurar / Carregar Cenário no Cockpit Ativo
  const handleRestoreScenario = (scenario: BprSavedScenario) => {
    setConfig(BprService.sanitizeConfigForScope(scenario.config, scopePolicy));
    setIsSavedScenariosModalOpen(false);
    setSaveSuccessToast(`Cenário "${scenario.name}" restaurado no simulador!`);
    setTimeout(() => setSaveSuccessToast(null), 3500);
  };

  // Abrir Modal de Clonagem de Cenário
  const handleOpenCloneModal = (scenario: BprSavedScenario) => {
    setCloneTargetScenario(scenario);
    setCloneNameInput(`${scenario.name} (Variação)`);
    setCloneStudyDateInput(new Date().toISOString().slice(0, 10));
    setCloneCriteriaInput(`Variação baseada em "${scenario.name}": `);
    const mode = scenario.config.splitMode || 'percentage';
    setCloneSplitMode(mode);
    setCloneTotalPool(scenario.config.totalPoolAmount || scenario.summary.totalPoolAmount || 0);
    const rawScSplits = scenario.config.tierSplits as (typeof scenario.config.tierSplits & { OCLT?: number }) | undefined;
    const rawScAmounts = scenario.config.tierAmounts as (typeof scenario.config.tierAmounts & { OCLT?: number }) | undefined;
    setCloneTierSplits(
      rawScSplits
        ? {
            E: Number((rawScSplits.E || 0).toFixed(1)),
            T: Number((rawScSplits.T || 0).toFixed(1)),
            O: Number(((rawScSplits.O || 0) + (rawScSplits.OCLT || 0)).toFixed(1)),
          }
        : { E: 30, T: 40, O: 30 }
    );
    setCloneTierAmounts(
      rawScAmounts
        ? {
            E: rawScAmounts.E || 0,
            T: rawScAmounts.T || 0,
            O: Number(((rawScAmounts.O || 0) + (rawScAmounts.OCLT || 0)).toFixed(2)),
          }
        : { E: 0, T: 0, O: 0 }
    );
    setIsCloneScenarioModalOpen(true);
  };

  // Confirmar e Salvar Cenário Cloned / Variação
  const handleConfirmSaveClone = async () => {
    if (!cloneTargetScenario || !cloneNameInput.trim()) return;

    if (cloneSplitMode === 'percentage') {
      const sumSplits = Number(((cloneTierSplits.E || 0) + (cloneTierSplits.T || 0) + (cloneTierSplits.O || 0)).toFixed(1));
      if (Math.abs(sumSplits - 100) >= 0.05) {
        alert(`A soma dos percentuais deve ser exatamente 100% (atual: ${formatSplitPct(sumSplits)}). Ajuste os valores antes de salvar.`);
        return;
      }
    }

    const newConfig: BprRuleConfig = {
      ...cloneTargetScenario.config,
      splitMode: cloneSplitMode,
      totalPoolAmount: cloneSplitMode === 'amount'
        ? Number(((cloneTierAmounts.E || 0) + (cloneTierAmounts.T || 0) + (cloneTierAmounts.O || 0)).toFixed(2))
        : cloneTotalPool,
      tierSplits: cloneTierSplits,
      tierAmounts: cloneTierAmounts
    };

    const clonedScenario = BprService.compactScenarioForStorage(BprService.createClonedScenario(
      cloneTargetScenario,
      {
        name: cloneNameInput.trim(),
        studyDate: cloneStudyDateInput || new Date().toISOString().slice(0, 10),
        criteriaDescription: cloneCriteriaInput.trim() || `Variação a partir de "${cloneTargetScenario.name}"`,
        newConfig
      },
      employees,
      monthlyCosts
    ));

    setSavedScenarios(prev => [clonedScenario, ...prev.filter(s => s.id !== clonedScenario.id)].slice(0, 50));
    setIsCloneScenarioModalOpen(false);
    setSaveSuccessToast(`Variação "${clonedScenario.name}" salva! Sincronizando...`);

    const saveRes = await BprService.saveScenarioAsync(clonedScenario);
    setSavedScenarios(saveRes.scenarios);
    setSaveSuccessToast(
      saveRes.syncStatus === 'synced'
        ? `Variação "${clonedScenario.name}" salva na nuvem com sucesso!`
        : `Variação "${clonedScenario.name}" salva no cache local.`
    );
    setTimeout(() => setSaveSuccessToast(null), 3500);
  };

  // Carregar Configuração da Variação no Cockpit Ativo
  const handleApplyCloneToSimulator = () => {
    if (!cloneTargetScenario) return;

    const newConfig: BprRuleConfig = {
      ...cloneTargetScenario.config,
      splitMode: cloneSplitMode,
      totalPoolAmount: cloneSplitMode === 'amount'
        ? Number(((cloneTierAmounts.E || 0) + (cloneTierAmounts.T || 0) + (cloneTierAmounts.O || 0)).toFixed(2))
        : cloneTotalPool,
      tierSplits: cloneTierSplits,
      tierAmounts: cloneTierAmounts
    };

    setConfig(newConfig);
    setIsCloneScenarioModalOpen(false);
    setIsSavedScenariosModalOpen(false);
    setSaveSuccessToast(`Parâmetros da variação de "${cloneTargetScenario.name}" carregados no Cockpit!`);
    setTimeout(() => setSaveSuccessToast(null), 3500);
  };

  // Abrir Modal de Opções de Personalização do Relatório (Elegíveis/Inelegíveis, Níveis, Empresas)
  const handleOpenExportOptionsModal = (
    customSummary?: BprCalculationSummary,
    customConfig?: BprRuleConfig,
    meta?: BprPdfMeta
  ) => {
    setExportCustomTargetSummary(customSummary || summary);
    setExportCustomTargetConfig(customConfig || config);
    setExportCustomTargetMeta(meta || {
      scenarioName: `Apuração BPR ${BprService.resolveReferenceSemesterLabel(config, 'short')} ${config.year}`,
      studyDate: new Date().toISOString().slice(0, 10),
      criteria: generateCurrentCriteriaSummary()
    });
    // Respeita filtro passado por meta ou abre pré-selecionado em Inelegíveis quando usuário está na aba de Não Contemplados
    setExportEligibility(
      meta?.eligibilityFilter || (statusFilter === 'ineligible' ? 'ineligible_only' : 'eligible_only')
    );
    setExportSelectedCamadas(['E', 'T', 'O_PJ', 'O_CLT']);
    setExportSelectedCompanies([]);
    setExportSelectedDedicatedGroupIds([]);
    setExportStartDateFrom(meta?.startDateFrom || '');
    setExportStartDateTo(meta?.startDateTo || '');
    setExportEndDateFrom(meta?.endDateFrom || '');
    setExportEndDateTo(meta?.endDateTo || '');
    setExportSelectedClassifications(meta?.selectedClassifications || []);
    setExportNameQuery('');
    setExportChangeNotes(meta?.changeNotes || '');
    setExportIncludeSummaryCards(true);
    setExportIncludeLayerSummary(true);
    setExportIncludeSignatures(true);
    setIsExportOptionsModalOpen(true);
  };

  // Grupos de Montante Específico disponíveis no escopo alvo da exportação
  const availableExportDedicatedGroups = useMemo(() => {
    const activeSumm = exportCustomTargetSummary || summary;
    if (activeSumm.dedicatedGroupSummaries && activeSumm.dedicatedGroupSummaries.length > 0) {
      return activeSumm.dedicatedGroupSummaries.map(gs => ({
        id: gs.groupId,
        name: gs.name,
        memberCount: gs.memberCount,
        allocatedTotal: gs.allocatedTotal,
      }));
    }
    const byId = new Map<string, { id: string; name: string; memberCount: number; allocatedTotal: number }>();
    (activeSumm.candidates || []).forEach(c => {
      if (!c.dedicatedGroupId) return;
      const prev = byId.get(c.dedicatedGroupId) || {
        id: c.dedicatedGroupId,
        name: c.dedicatedGroupName || 'Grupo Específico',
        memberCount: 0,
        allocatedTotal: 0,
      };
      prev.memberCount += 1;
      prev.allocatedTotal = Number((prev.allocatedTotal + (c.isEligible ? c.allocatedAmount : 0)).toFixed(2));
      byId.set(c.dedicatedGroupId, prev);
    });
    return Array.from(byId.values());
  }, [exportCustomTargetSummary, summary]);

  const handleToggleExportDedicatedGroup = (id: string) => {
    if (!id) {
      setExportSelectedDedicatedGroupIds([]);
      return;
    }
    if (id === '__ALL_DEDICATED__' || id === '__STANDARD_LAYERS__') {
      setExportSelectedDedicatedGroupIds(prev => (prev.length === 1 && prev[0] === id ? [] : [id]));
      return;
    }
    setExportSelectedDedicatedGroupIds(prev => {
      const cleaned = prev.filter(item => item !== '__ALL_DEDICATED__' && item !== '__STANDARD_LAYERS__');
      return cleaned.includes(id) ? cleaned.filter(item => item !== id) : [...cleaned, id];
    });
  };

  // Confirmar Exportação com Filtros Selecionados
  const handleConfirmExportPdf = (mode: 'download' | 'print') => {
    const activeSumm = exportCustomTargetSummary || summary;
    const activeConf = exportCustomTargetConfig || config;
    const selectedGroupLabels = exportSelectedDedicatedGroupIds.map(id => {
      if (id === '__ALL_DEDICATED__') return 'Somente Grupos Específicos';
      if (id === '__STANDARD_LAYERS__') return 'Somente Camadas E/T/O';
      return availableExportDedicatedGroups.find(g => g.id === id)?.name || id;
    });
    const fullMeta: BprPdfMeta = {
      ...(exportCustomTargetMeta || {}),
      eligibilityFilter: exportEligibility,
      selectedCamadas: exportSelectedCamadas,
      selectedCompanies: exportSelectedCompanies,
      selectedDedicatedGroupIds: exportSelectedDedicatedGroupIds,
      selectedDedicatedGroupLabels: selectedGroupLabels,
      startDateFrom: exportStartDateFrom || undefined,
      startDateTo: exportStartDateTo || undefined,
      endDateFrom: exportEndDateFrom || undefined,
      endDateTo: exportEndDateTo || undefined,
      selectedClassifications: exportSelectedClassifications.length > 0 ? exportSelectedClassifications : undefined,
      nameQuery: exportNameQuery.trim() || undefined,
      changeNotes: exportChangeNotes.trim() || undefined,
      additionalDeductionSourceLabel: BprService.formatAdditionalDeductionSourceLabel(activeConf),
      includeSummaryCards: exportIncludeSummaryCards,
      includeLayerSummary: exportIncludeLayerSummary,
      includeSignatures: exportIncludeSignatures
    };

    if (mode === 'download') {
      BprPdfService.exportBprPdf(activeSumm, activeConf, fullMeta);
    } else {
      BprPdfService.openPrintableReport(activeSumm, activeConf, fullMeta);
    }

    setIsExportOptionsModalOpen(false);
  };

  // Contagem dinâmica por Classificação / Motivo para o modal de exportação
  const exportClassificationCounts = useMemo(() => {
    const counts: Record<BprReportClassificationKey, number> = {
      eligible: 0,
      inactive_at_payment: 0,
      incomplete_tenure: 0,
      glosa: 0,
      low_goal: 0,
      manual_excluded: 0,
    };
    const targetCandidates = (exportCustomTargetSummary || summary).candidates || [];
    targetCandidates.forEach(c => {
      resolveCandidateReportClassifications(c).forEach(cls => {
        counts[cls] = (counts[cls] || 0) + 1;
      });
    });
    return counts;
  }, [exportCustomTargetSummary, summary]);

  const handleToggleExportClassification = (key: BprReportClassificationKey) => {
    const next = exportSelectedClassifications.includes(key)
      ? exportSelectedClassifications.filter(k => k !== key)
      : [...exportSelectedClassifications, key];
    setExportSelectedClassifications(next);

    if (next.length > 0) {
      const hasEligibleCls = next.includes('eligible');
      const hasIneligibleCls = next.some(k => k !== 'eligible');
      if (hasIneligibleCls && !hasEligibleCls && exportEligibility === 'eligible_only') {
        setExportEligibility('ineligible_only');
      } else if (hasEligibleCls && hasIneligibleCls) {
        setExportEligibility('all');
      } else if (hasEligibleCls && !hasIneligibleCls && exportEligibility === 'ineligible_only') {
        setExportEligibility('eligible_only');
      }
    }
  };

  // Pré-visualização dos candidatos do relatório personalizado
  const exportPreviewCandidates = useMemo(() => {
    const targetCandidates = (exportCustomTargetSummary || summary).candidates || [];
    return BprPdfService.filterCandidates(targetCandidates, {
      eligibilityFilter: exportEligibility,
      selectedCamadas: exportSelectedCamadas,
      selectedCompanies: exportSelectedCompanies,
      selectedDedicatedGroupIds: exportSelectedDedicatedGroupIds,
      startDateFrom: exportStartDateFrom || undefined,
      startDateTo: exportStartDateTo || undefined,
      endDateFrom: exportEndDateFrom || undefined,
      endDateTo: exportEndDateTo || undefined,
      selectedClassifications: exportSelectedClassifications.length > 0 ? exportSelectedClassifications : undefined,
      nameQuery: exportNameQuery.trim() || undefined
    });
  }, [
    exportCustomTargetSummary,
    summary,
    exportEligibility,
    exportSelectedCamadas,
    exportSelectedCompanies,
    exportSelectedDedicatedGroupIds,
    exportStartDateFrom,
    exportStartDateTo,
    exportEndDateFrom,
    exportEndDateTo,
    exportSelectedClassifications,
    exportNameQuery
  ]);

  const exportPreviewTotalDistributed = useMemo(() => {
    return exportPreviewCandidates.reduce((s, c) => s + (c.isEligible ? c.allocatedAmount : 0), 0);
  }, [exportPreviewCandidates]);

  // Alternar Seleção de Empresa no Modal de Exportação
  const handleToggleExportCompany = (comp: string) => {
    setExportSelectedCompanies(prev => 
      prev.includes(comp) ? prev.filter(c => c !== comp) : [...prev, comp]
    );
  };

  // Alternar Seleção de Camada no Modal de Exportação
  const handleToggleExportCamada = (camada: BprCamadaVisual) => {
    setExportSelectedCamadas(prev => 
      prev.includes(camada) ? prev.filter(c => c !== camada) : [...prev, camada]
    );
  };

  // Alternar Seleção de Cenário para Comparação
  const handleToggleSelectScenarioForCompare = (id: string) => {
    setSelectedScenarioIdsForCompare(prev => {
      const exists = prev.includes(id);
      if (exists) {
        setReferenceScenarioId(curRef => (curRef === id ? null : curRef));
        return prev.filter(item => item !== id);
      }
      return [...prev, id];
    });
  };

  // Marcar cenário como referência (selecionando-o automaticamente para comparação se necessário)
  const handleMarkScenarioAsReference = (scenarioId: string) => {
    setSelectedScenarioIdsForCompare(prev => (prev.includes(scenarioId) ? prev : [...prev, scenarioId]));
    setReferenceScenarioId(scenarioId);
  };

  // Lista de Cenários Filtrados para a Central de Cenários
  const filteredSavedScenarios = useMemo(() => {
    if (!scenarioSearchQuery.trim()) return savedScenarios;
    const q = scenarioSearchQuery.toLowerCase();
    return savedScenarios.filter(s => 
      s.name.toLowerCase().includes(q) ||
      s.studyDate.includes(q) ||
      formatDatePtBr(s.studyDate, '').includes(q) ||
      s.criteriaDescription.toLowerCase().includes(q) ||
      s.config.cycle.toLowerCase().includes(q) ||
      String(s.config.year).includes(q)
    );
  }, [savedScenarios, scenarioSearchQuery]);

  // Lista de Cenários Selecionados para o Comparador
  const scenariosToCompare = useMemo(() => {
    return savedScenarios.filter(s => selectedScenarioIdsForCompare.includes(s.id));
  }, [savedScenarios, selectedScenarioIdsForCompare]);

  // Cenário de Referência efetivo (marcado pelo usuário ou o 1º selecionado)
  const effectiveReferenceScenarioId = useMemo(
    () => resolveEffectiveReferenceScenarioId(scenariosToCompare, referenceScenarioId),
    [scenariosToCompare, referenceScenarioId]
  );

  const referenceScenario = useMemo(
    () => scenariosToCompare.find(s => s.id === effectiveReferenceScenarioId) || null,
    [scenariosToCompare, effectiveReferenceScenarioId]
  );

  // Peso Relativo por Camada (E, T, O e Geral) para cada Cenário Comparado (com hidratação para cenários antigos)
  const scenarioWeightsMap = useMemo(() => {
    const out = new Map<string, ReturnType<typeof BprService.computeLayerRelativeWeights>>();
    scenariosToCompare.forEach(sc => {
      const snap = sc.candidatesSnapshot || [];
      const hasEmbeddedHistory = snap.some(c => (c.periodReceivedAverage || 0) > 0);
      if (hasEmbeddedHistory || monthlyCosts.length === 0) {
        out.set(sc.id, BprService.computeLayerRelativeWeights(snap));
        return;
      }
      // Cenário salvo antes da v.02.60.25: hidrata histórico do período sem alterar os valores congelados do cenário
      const histRef = BprService.calculateBpr(employees, monthlyCosts, sc.config);
      const histById = new Map(histRef.candidates.map(c => [c.employeeId, c]));
      const hydrated = snap.map(c => {
        const ref = histById.get(c.employeeId);
        return ref
          ? {
              ...c,
              periodReceivedTotal: ref.periodReceivedTotal,
              periodReceivedAverage: ref.periodReceivedAverage,
              periodMonthsCount: ref.periodMonthsCount
            }
          : c;
      });
      out.set(sc.id, BprService.computeLayerRelativeWeights(hydrated));
    });
    return out;
  }, [scenariosToCompare, employees, monthlyCosts]);

  // Linhas Comparativas Dedicadas para Grupos de Montante Específico entre Cenários
  const dedicatedGroupComparisonRows = useMemo(() => {
    if (scenariosToCompare.length === 0) return [];
    return BprPdfService.buildDedicatedGroupsComparisonRows(scenariosToCompare, effectiveReferenceScenarioId);
  }, [scenariosToCompare, effectiveReferenceScenarioId]);

  // Linhas Analíticas do Comparador
  const comparisonRows = useMemo(() => {
    if (scenariosToCompare.length === 0) return [];
    const rows = BprPdfService.buildComparisonRows(scenariosToCompare, {
      referenceScenarioId: effectiveReferenceScenarioId,
    });
    
    return rows.filter(r => {
      if (compareOnlyDiffs && scenariosToCompare.length >= 2) {
        if (!r.hasVariationFromRef) return false;
      }
      if (compareSearchQuery.trim()) {
        const q = normalizeSearchText(compareSearchQuery);
        const matchesName = normalizeSearchText(`${r.name} ${r.corporateName || ''}`).includes(q);
        const matchesRole = normalizeSearchText(`${r.jobRole || ''} ${r.department || ''}`).includes(q);
        if (!matchesName && !matchesRole) return false;
      }
      return true;
    });
  }, [scenariosToCompare, effectiveReferenceScenarioId, compareOnlyDiffs, compareSearchQuery]);

  // Interpretar Texto de Regras e Abrir Modal de Confirmação (Diff)
  const handlePreviewImportedText = () => {
    if (!docImportText.trim()) return;
    const patch = BprService.parseRulesFromText(docImportText, config);
    setImportedPatch(patch);
    setIsDocImportModalOpen(false);
    setIsConfirmPatchOpen(true);
  };

  // Confirmar e Aplicar o Patch de Regras
  const handleConfirmApplyPatch = () => {
    if (importedPatch) {
      setConfig(prev => ({ ...prev, ...importedPatch }));
      setImportedPatch(null);
      setIsConfirmPatchOpen(false);
      setDocImportText('');
      setSaveSuccessToast('Novas regras do documento foram aplicadas com sucesso!');
      setTimeout(() => setSaveSuccessToast(null), 3500);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-stretch bg-white overflow-hidden animate-in fade-in duration-200">
      
      {/* Contêiner do Modal — tela cheia, tema claro */}
      <div className="bg-white w-full h-full flex flex-col overflow-hidden text-slate-900 font-sans">
        
        {/* ── HEADER EXECUTIVO ── */}
        <header className="px-6 sm:px-10 py-4 border-b border-slate-200 flex items-center justify-between bg-white shrink-0 shadow-sm">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-2 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-sm font-bold transition-all active:scale-95 cursor-pointer mr-1"
              title="Voltar para a página People"
            >
              <ArrowLeft size={16} className="text-slate-600" />
              <span className="hidden sm:inline">Voltar ao People</span>
            </button>

            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-600 flex items-center justify-center text-white font-black shadow-lg shadow-amber-500/20 shrink-0">
              <Award size={24} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-black text-slate-900 tracking-tight uppercase">
                  BPR — Bônus por Participação nos Resultados
                </h2>
                <span className="bg-amber-50 text-amber-600 border border-amber-200 text-[11px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                  Semestral &amp; Rateio por Camada
                </span>
                <span className="bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                  {scopePolicy && !scopePolicy.canViewPj
                    ? `Base RBAC: Somente RH (${baseComposition.cltEstagio} CLT/Estágio)`
                    : scopePolicy && !scopePolicy.canViewCltEstagio
                      ? `Base RBAC: Somente Jurídico (${baseComposition.pj} PJ)`
                      : `Base: ${baseComposition.cltEstagio} CLT/Estágio · ${baseComposition.pj} PJ`}
                </span>
                {(prefSyncStatus === 'loading' || prefSyncStatus === 'saving') && (
                  <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                    <RefreshCw size={11} className="animate-spin" />
                    <span>{prefSyncStatus === 'loading' ? 'Sincronizando...' : 'Salvando na nuvem...'}</span>
                  </span>
                )}
                {prefSyncStatus === 'synced' && (
                  <button
                    type="button"
                    onClick={handleSyncPreferencesNow}
                    className="inline-flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
                    title={`Preferências sincronizadas no Supabase para ${profileKey}${prefLastSyncedAt ? ` (${new Date(prefLastSyncedAt).toLocaleString('pt-BR')})` : ''}. Clique para forçar nova sincronização.`}
                  >
                    <Cloud size={11} />
                    <span>
                      Nuvem ({scopePolicy?.role || 'admin'})
                      {prefLastSyncedAt ? ` · ${new Date(prefLastSyncedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </span>
                  </button>
                )}
                {prefSyncStatus === 'local_fallback' && (
                  <button
                    type="button"
                    onClick={handleSyncPreferencesNow}
                    className="inline-flex items-center gap-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-bold px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
                    title="Sem resposta do Supabase — preferências salvas no cache local. Clique para tentar sincronizar."
                  >
                    <CloudOff size={11} />
                    <span>Cache local · Tentar sincronizar</span>
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-500 mt-0.5">
                Apuração determinística per capita com distribuição entre Estratégico, Tático, Operacional - PJ e Operacional - CLT
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsDocImportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold transition-all active:scale-95 cursor-pointer"
              title="Importar regulamento ou ata para auto-configurar regras"
            >
              <FileUp size={15} className="text-amber-500" />
              <span className="hidden sm:inline">Importar Regras</span>
            </button>

            {/* Ações de Exportação PDF: Personalizar / Baixar / Imprimir */}
            <div className="flex items-center gap-1 bg-emerald-50 border border-emerald-200 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => handleOpenExportOptionsModal()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-black uppercase tracking-wider transition-all active:scale-95 shadow-sm cursor-pointer"
                title="Personalizar quais favorecidos, níveis e empresas constarão no PDF"
              >
                <Download size={14} />
                <span>Exportar PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenExportOptionsModal()}
                className="p-1.5 text-emerald-800 hover:bg-emerald-200/60 rounded-lg transition-all cursor-pointer"
                title="Personalizar e abrir relatório formatado para impressão física ou salvar como PDF"
              >
                <Printer size={15} />
              </button>
            </div>

            {/* Central de Cenários Salvos com Badge de Contagem */}
            <button
              type="button"
              onClick={() => {
                setIsSavedScenariosModalOpen(true);
                void BprService.loadSavedScenariosAsync().then(r => setSavedScenarios(r.scenarios));
              }}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold transition-all active:scale-95 cursor-pointer relative"
              title="Consultar cenários anteriores, comparar estudos e imprimir a qualquer momento"
            >
              <FolderArchive size={15} className="text-amber-600" />
              <span>Cenários Salvos</span>
              {savedScenarios.length > 0 && (
                <span className="bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full min-w-[18px] text-center">
                  {savedScenarios.length}
                </span>
              )}
            </button>

            {/* Limpar Cenário na Tela (antes de salvar) */}
            <button
              type="button"
              onClick={handleResetCurrentScenario}
              className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs sm:text-sm font-bold transition-all active:scale-95 cursor-pointer"
              title="Limpar ajustes, travamentos, adicionais e grupos do cenário atual na tela"
            >
              <RotateCcw size={14} />
              <span>Limpar Cenário</span>
            </button>

            {/* Salvar Novo Cenário / Atualizar Cenário em Edição */}
            <button
              type="button"
              onClick={handleOpenSaveScenarioModal}
              className={`flex items-center gap-1.5 px-3.5 py-2 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider transition-all active:scale-95 shadow-md cursor-pointer ${
                editingScenario
                  ? 'bg-sky-600 hover:bg-sky-500 shadow-sky-700/20'
                  : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-700/20'
              }`}
              title={editingScenario ? `Atualizar cenário salvo "${editingScenario.name}" ou salvar nova cópia` : 'Salvar cenário e congelar critérios com data do estudo para impressão posterior'}
            >
              <Save size={15} />
              <span>{editingScenario ? 'Atualizar Cenário' : 'Salvar Cenário'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center gap-1 transition-all cursor-pointer ml-1 font-bold text-xs sm:text-sm"
              title="Fechar cockpit e voltar à página People"
            >
              <X size={18} />
              <span className="hidden md:inline">Fechar</span>
            </button>
          </div>
        </header>

        {/* Banner de Edição Ativa de Cenário Salvo */}
        {editingScenario && (
          <div className="bg-sky-50 border-b border-sky-200 px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 text-sky-900 font-bold min-w-0">
              <Edit3 size={14} className="text-sky-600 shrink-0" />
              <span className="truncate">
                Editando cenário salvo: <strong className="font-black">&quot;{editingScenario.name}&quot;</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleOpenSaveScenarioModal}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-black uppercase tracking-wider cursor-pointer transition-all"
              >
                Salvar Alterações
              </button>
              <button
                type="button"
                onClick={() => setEditingScenario(null)}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold cursor-pointer transition-all"
              >
                Desvincular (Novo)
              </button>
            </div>
          </div>
        )}

        {/* ── CONTEÚDO SCROLLÁVEL PRINCIPAL ── */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-10 space-y-6 bg-slate-50">
          
          {/* 1. SELEÇÃO DE CICLO & CONTROLES DO PERÍODO */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <Calendar size={17} className="text-amber-500" />
                <span className="text-sm font-black uppercase tracking-wider text-slate-700">
                  Ciclo &amp; Período Eletivo
                </span>
              </div>

              {/* Seletor de Ciclo Semestral */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleCycleChange('ciclo_1')}
                  className={`px-4 py-1.5 rounded-lg text-sm font-black transition-all cursor-pointer ${
                    config.cycle === 'ciclo_1'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  📅 Ciclo 1 (Pago até Março · Ref: 01/07 a 31/12)
                </button>
                <button
                  type="button"
                  onClick={() => handleCycleChange('ciclo_2')}
                  className={`px-4 py-1.5 rounded-lg text-sm font-black transition-all cursor-pointer ${
                    config.cycle === 'ciclo_2'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  📅 Ciclo 2 (Pago até Setembro · Ref: 01/01 a 30/06)
                </button>
                <button
                  type="button"
                  onClick={() => handleCycleChange('custom')}
                  className={`px-4 py-1.5 rounded-lg text-sm font-black transition-all cursor-pointer ${
                    config.cycle === 'custom'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  ⚙️ Customizado
                </button>
              </div>
            </div>

            {/* Inputs de Datas & Filtros de Escopo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                  Ano de Referência
                </label>
                <input
                  type="number"
                  value={config.year}
                  onChange={e => {
                    const yr = parseInt(e.target.value) || new Date().getFullYear();
                    setConfig(prev => ({ ...prev, year: yr }));
                  }}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 font-mono font-bold outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                  Início do Período Eletivo
                </label>
                <input
                  type="date"
                  value={config.periodStartDate}
                  onChange={e => setConfig(prev => ({ ...prev, periodStartDate: e.target.value }))}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 font-mono outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
                  Fim do Período Eletivo
                </label>
                <input
                  type="date"
                  value={config.periodEndDate}
                  onChange={e => setConfig(prev => ({ ...prev, periodEndDate: e.target.value }))}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 font-mono outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-amber-600 uppercase tracking-wider block mb-1.5">
                  Data de Pagamento (Ativo)
                </label>
                <input
                  type="date"
                  value={config.paymentDate}
                  onChange={e => setConfig(prev => ({ ...prev, paymentDate: e.target.value }))}
                  className="w-full bg-amber-50 border border-amber-300 rounded-xl px-3 py-2.5 text-sm text-amber-800 font-mono font-bold outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                />
              </div>
            </div>

            {/* SELEÇÃO MÚLTIPLA DE EMPRESAS E TIPO DE VÍNCULO */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              {/* Seleção Múltipla de Empresas */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                  <span>🏢 Seleção de Empresas ({config.companiesFilter.length === 0 ? 'Todas' : `${config.companiesFilter.length} marcadas`})</span>
                  <button
                    type="button"
                    onClick={() => setConfig(prev => ({ ...prev, companiesFilter: [] }))}
                    className="text-[11px] text-amber-600 hover:underline font-normal"
                  >
                    Marcar Todas
                  </button>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfig(prev => ({ ...prev, companiesFilter: [] }))}
                    className={`px-3.5 py-1.5 rounded-xl text-sm font-black transition-all ${
                      config.companiesFilter.length === 0 
                        ? 'bg-amber-500 text-white shadow-sm' 
                        : 'bg-slate-100 text-slate-500 border border-slate-200 hover:text-slate-800'
                    }`}
                  >
                    Todas
                  </button>
                  {availableCompanies.map(comp => {
                    const isSelected = config.companiesFilter.includes(comp);
                    return (
                      <button
                        key={comp}
                        type="button"
                        onClick={() => handleToggleCompany(comp)}
                        className={`px-3.5 py-1.5 rounded-xl text-sm font-black transition-all flex items-center gap-1.5 ${
                          isSelected 
                            ? 'bg-amber-50 text-amber-700 border border-amber-300' 
                            : 'bg-slate-100 text-slate-500 border border-slate-200 hover:text-slate-800'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-amber-500' : 'bg-slate-400'}`}></span>
                        <span>{comp}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Seleção de Vínculo */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                  <span>💼 Tipo de Vínculo ({config.linkTypesFilter.length === 0 ? 'Ambos / Todos' : config.linkTypesFilter.join(' + ')})</span>
                  <button
                    type="button"
                    onClick={() => setConfig(prev => ({ ...prev, linkTypesFilter: [] }))}
                    className="text-[11px] text-amber-600 hover:underline font-normal"
                  >
                    Ambos / Todos
                  </button>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfig(prev => ({ ...prev, linkTypesFilter: [] }))}
                    className={`px-3.5 py-1.5 rounded-xl text-sm font-black transition-all ${
                      config.linkTypesFilter.length === 0 
                        ? 'bg-amber-500 text-white shadow-sm' 
                        : 'bg-slate-100 text-slate-500 border border-slate-200 hover:text-slate-800'
                    }`}
                  >
                    Ambos (Todos)
                  </button>
                  {['CLT', 'PJ', 'Estagiário', 'Terceirizado']
                    .filter(lk => {
                      if (!scopePolicy) return true;
                      if ((lk === 'CLT' || lk === 'Estagiário') && !scopePolicy.canViewCltEstagio) return false;
                      if ((lk === 'PJ' || lk === 'Terceirizado') && !scopePolicy.canViewPj) return false;
                      return true;
                    })
                    .map(lk => {
                    const isSelected = config.linkTypesFilter.includes(lk);
                    return (
                      <button
                        key={lk}
                        type="button"
                        onClick={() => handleToggleLinkType(lk)}
                        className={`px-3.5 py-1.5 rounded-xl text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                          isSelected 
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-300' 
                            : 'bg-slate-100 text-slate-500 border border-slate-200 hover:text-slate-800'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-indigo-500' : 'bg-slate-400'}`}></span>
                        <span>{lk}</span>
                      </button>
                    );
                  })}
                </div>

                {config.linkTypesFilter.length > 0 && (scopePolicy?.canViewCltEstagio ?? true) && !config.linkTypesFilter.includes('CLT') && baseComposition.cltEstagio > 0 && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span>
                      Filtro de vínculo ocultando <strong>{baseComposition.cltEstagio}</strong> CLT/Estágio (exibindo somente {config.linkTypesFilter.join(', ')}).
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, linkTypesFilter: [] }))}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-black transition-all cursor-pointer shrink-0"
                    >
                      Incluir Todos (CLT + PJ)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2. DISTRIBUIÇÃO DO BOLO & RATEIO POR CAMADA */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            
            {/* Lado Esquerdo: Input de Montante Total & Rateio por Camada (% ou R$) */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <DollarSign size={17} className="text-emerald-600" />
                  <span className="text-sm font-black uppercase tracking-wider text-slate-700">
                    Montante &amp; Rateio por Perfil
                  </span>
                </div>
                
                {/* Seletor de Modo: % vs R$ Fixo */}
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setConfig(prev => ({ ...prev, splitMode: 'percentage' }))}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      config.splitMode !== 'amount' 
                        ? 'bg-white text-slate-900 shadow-sm font-black' 
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Por %
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig(prev => {
                      const eAmt = prev.tierAmounts?.E ?? Math.round((prev.totalPoolAmount * prev.tierSplits.E) / 100);
                      const tAmt = prev.tierAmounts?.T ?? Math.round((prev.totalPoolAmount * prev.tierSplits.T) / 100);
                      const oAmt = prev.tierAmounts?.O ?? Math.round((prev.totalPoolAmount * prev.tierSplits.O) / 100);
                      return {
                        ...prev,
                        splitMode: 'amount',
                        tierAmounts: { E: eAmt, T: tAmt, O: oAmt },
                        totalPoolAmount: eAmt + tAmt + oAmt
                      };
                    })}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      config.splitMode === 'amount' 
                        ? 'bg-white text-emerald-700 shadow-sm font-black' 
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Por Valor (R$)
                  </button>
                </div>
              </div>

              {/* Status do Rateio */}
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-bold">
                  {config.splitMode === 'amount' ? 'Modo: Valores Fixos por Perfil (R$)' : 'Modo: Percentuais do Montante Global (%)'}
                </span>
                <span className={`font-black px-2.5 py-0.5 rounded-full ${
                  isSplitValid 
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                    : 'bg-rose-50 text-rose-600 border border-rose-200 animate-pulse'
                }`}>
                  {config.splitMode === 'amount' 
                    ? `Total: ${formatCurrency(summary.totalPoolAmount)}`
                    : `Soma: ${formatSplitPct(totalSplitPercent)} ${
                        isSplitValid
                          ? (totalSplitPercent < 99.95 ? '(Abate Adic.) ✓' : '✓')
                          : `(Ajuste ${splitPercentDiff > 0 ? `+${formatSplitPct(splitPercentDiff)}` : formatSplitPct(splitPercentDiff)})`
                      }`
                  }
                </span>
              </div>

              {/* Input de Montante Total R$ */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                  <span>Valor Total a ser Rateado no BPR (R$)</span>
                  {config.splitMode === 'amount' && (
                    <span className="text-[10px] text-emerald-600 font-bold">(Soma dos 3 perfis)</span>
                  )}
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">R$</span>
                  <input
                    type="number"
                    step="1000"
                    disabled={config.splitMode === 'amount'}
                    value={config.totalPoolAmount}
                    onChange={e => {
                      const val = Math.max(0, parseFloat(e.target.value) || 0);
                      setConfig(prev => ({
                        ...prev,
                        totalPoolAmount: val,
                        tierAmounts: {
                          E: Math.round((val * prev.tierSplits.E) / 100),
                          T: Math.round((val * prev.tierSplits.T) / 100),
                          O: Math.round((val * prev.tierSplits.O) / 100)
                        }
                      }));
                    }}
                    className={`w-full border rounded-xl pl-10 pr-4 py-3 text-lg font-black font-mono outline-none ${
                      config.splitMode === 'amount' 
                        ? 'bg-slate-50 border-slate-200 text-slate-700' 
                        : 'bg-white border-slate-300 text-emerald-600 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10'
                    }`}
                  />
                </div>
              </div>

              {/* Controles das Camadas (Percentual ou Valor R$) */}
              <div className="space-y-3.5 pt-1">
                {/* Estratégico (E) */}
                <div className="bg-blue-50 p-3.5 rounded-xl border border-blue-100 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-black text-blue-700 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block"></span>
                      Estratégico (E)
                    </span>

                    {config.splitMode === 'amount' ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-blue-600">R$</span>
                        <input
                          type="number"
                          step="1000"
                          min="0"
                          value={config.tierAmounts?.E ?? Math.round((config.totalPoolAmount * config.tierSplits.E) / 100)}
                          onChange={e => {
                            const val = Math.max(0, parseFloat(e.target.value) || 0);
                            setConfig(prev => {
                              const cur = prev.tierAmounts || { E: 0, T: 0, O: 0 };
                              const updated = { ...cur, E: val };
                              const newTotal = updated.E + updated.T + updated.O;
                              let newSplits = prev.tierSplits;
                              if (newTotal > 0) {
                                const ePct = Number(((updated.E / newTotal) * 100).toFixed(1));
                                const tPct = Number(((updated.T / newTotal) * 100).toFixed(1));
                                const oPct = Math.max(0, Number((100 - ePct - tPct).toFixed(1)));
                                newSplits = { E: ePct, T: tPct, O: oPct };
                              }
                              return { ...prev, tierAmounts: updated, totalPoolAmount: newTotal, tierSplits: newSplits };
                            });
                          }}
                          className="w-28 bg-white border border-blue-300 rounded-lg px-2.5 py-1 text-right font-black text-sm text-blue-800 font-mono shadow-sm"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          aria-label="Percentual para Estratégico"
                          value={config.tierSplits.E}
                          onChange={e => setConfig(prev => ({
                            ...prev,
                            tierSplits: { ...prev.tierSplits, E: parseSplitPercentInput(e.target.value) }
                          }))}
                          className="w-20 bg-white border border-blue-200 rounded-lg px-2 py-1 text-right font-black text-sm text-blue-700 font-mono"
                        />
                        <span className="text-sm font-bold text-slate-500">%</span>
                      </div>
                    )}
                  </div>

                  {config.splitMode === 'amount' ? (
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-xs font-bold text-blue-600/80">
                        <span>Equivalência percentual:</span>
                        <span>{formatSplitPct(summary.layers.E.allocatedPercentage)} do montante</span>
                      </div>
                      {Math.abs((summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount) - (config.tierAmounts?.E ?? summary.layers.E.grossLayerAmount ?? 0)) >= 0.01 && (
                        <div className="flex justify-between items-center text-[10.5px] font-bold text-blue-800 pt-0.5 border-t border-blue-200/60">
                          <span>Real pós-ajustes ({formatSplitPct(summary.layers.E.allocatedPercentage)}):</span>
                          <span className="font-mono">{formatCurrency(summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount)}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="0.1"
                        aria-label="Slider percentual para Estratégico"
                        value={config.tierSplits.E}
                        onChange={e => setConfig(prev => ({
                          ...prev,
                          tierSplits: { ...prev.tierSplits, E: parseSplitPercentInput(e.target.value) }
                        }))}
                        className="w-full h-2 bg-blue-200 rounded-lg appearance-none cursor-pointer accent-blue-500"
                      />
                      <div className="flex justify-between items-center text-[11px] font-bold text-blue-600">
                        <span>Equivalente em R$:</span>
                        <span className="font-mono">{formatCurrency(summary.layers.E.totalLayerAmount)}</span>
                      </div>
                      {(Math.abs(summary.layers.E.allocatedPercentage - config.tierSplits.E) >= 0.1 || Math.abs((summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount) - summary.layers.E.totalLayerAmount) >= 0.01) && (
                        <div className="flex justify-between items-center text-[10.5px] font-bold text-blue-800 pt-0.5 border-t border-blue-200/60">
                          <span>Real no cenário ({formatSplitPct(summary.layers.E.allocatedPercentage)}):</span>
                          <span className="font-mono">{formatCurrency(summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount)}</span>
                        </div>
                      )}
                    </>
                  )}
                  {renderLayerAdjustmentBadges(summary.layers.E)}
                </div>

                {/* Tático (T) */}
                <div className="bg-indigo-50 p-3.5 rounded-xl border border-indigo-100 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-black text-indigo-700 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block"></span>
                      Tático (T)
                    </span>

                    {config.splitMode === 'amount' ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-indigo-600">R$</span>
                        <input
                          type="number"
                          step="1000"
                          min="0"
                          value={config.tierAmounts?.T ?? Math.round((config.totalPoolAmount * config.tierSplits.T) / 100)}
                          onChange={e => {
                            const val = Math.max(0, parseFloat(e.target.value) || 0);
                            setConfig(prev => {
                              const cur = prev.tierAmounts || { E: 0, T: 0, O: 0 };
                              const updated = { ...cur, T: val };
                              const newTotal = updated.E + updated.T + updated.O;
                              let newSplits = prev.tierSplits;
                              if (newTotal > 0) {
                                const ePct = Number(((updated.E / newTotal) * 100).toFixed(1));
                                const tPct = Number(((updated.T / newTotal) * 100).toFixed(1));
                                const oPct = Math.max(0, Number((100 - ePct - tPct).toFixed(1)));
                                newSplits = { E: ePct, T: tPct, O: oPct };
                              }
                              return { ...prev, tierAmounts: updated, totalPoolAmount: newTotal, tierSplits: newSplits };
                            });
                          }}
                          className="w-28 bg-white border border-indigo-300 rounded-lg px-2.5 py-1 text-right font-black text-sm text-indigo-800 font-mono shadow-sm"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          aria-label="Percentual para Tático"
                          value={config.tierSplits.T}
                          onChange={e => setConfig(prev => ({
                            ...prev,
                            tierSplits: { ...prev.tierSplits, T: parseSplitPercentInput(e.target.value) }
                          }))}
                          className="w-20 bg-white border border-indigo-200 rounded-lg px-2 py-1 text-right font-black text-sm text-indigo-700 font-mono"
                        />
                        <span className="text-sm font-bold text-slate-500">%</span>
                      </div>
                    )}
                  </div>

                  {config.splitMode === 'amount' ? (
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-xs font-bold text-indigo-600/80">
                        <span>Equivalência percentual:</span>
                        <span>{formatSplitPct(summary.layers.T.allocatedPercentage)} do montante</span>
                      </div>
                      {Math.abs((summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount) - (config.tierAmounts?.T ?? summary.layers.T.grossLayerAmount ?? 0)) >= 0.01 && (
                        <div className="flex justify-between items-center text-[10.5px] font-bold text-indigo-800 pt-0.5 border-t border-indigo-200/60">
                          <span>Real pós-ajustes ({formatSplitPct(summary.layers.T.allocatedPercentage)}):</span>
                          <span className="font-mono">{formatCurrency(summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount)}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="0.1"
                        aria-label="Slider percentual para Tático"
                        value={config.tierSplits.T}
                        onChange={e => setConfig(prev => ({
                          ...prev,
                          tierSplits: { ...prev.tierSplits, T: parseSplitPercentInput(e.target.value) }
                        }))}
                        className="w-full h-2 bg-indigo-200 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                      <div className="flex justify-between items-center text-[11px] font-bold text-indigo-600">
                        <span>Equivalente em R$:</span>
                        <span className="font-mono">{formatCurrency(summary.layers.T.totalLayerAmount)}</span>
                      </div>
                      {(Math.abs(summary.layers.T.allocatedPercentage - config.tierSplits.T) >= 0.1 || Math.abs((summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount) - summary.layers.T.totalLayerAmount) >= 0.01) && (
                        <div className="flex justify-between items-center text-[10.5px] font-bold text-indigo-800 pt-0.5 border-t border-indigo-200/60">
                          <span>Real no cenário ({formatSplitPct(summary.layers.T.allocatedPercentage)}):</span>
                          <span className="font-mono">{formatCurrency(summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount)}</span>
                        </div>
                      )}
                    </>
                  )}
                  {renderLayerAdjustmentBadges(summary.layers.T)}
                </div>

                {/* Operacional (O) — Montante Único (PJ + CLT) */}
                <div className="bg-emerald-50 p-3.5 rounded-xl border border-emerald-100 space-y-2">
                  <div className="flex justify-between items-center gap-2">
                    <div>
                      <span className="text-sm font-black text-emerald-700 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
                        Operacional (O)
                      </span>
                      <span className="text-[10px] font-bold text-emerald-700/80 block">
                        Montante único · PJ e CLT separados nos filtros
                      </span>
                    </div>

                    {config.splitMode === 'amount' ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-emerald-600">R$</span>
                        <input
                          type="number"
                          step="1000"
                          min="0"
                          aria-label="Valor fixo em reais para Operacional"
                          value={config.tierAmounts?.O ?? Math.round((config.totalPoolAmount * config.tierSplits.O) / 100)}
                          onChange={e => {
                            const val = Math.max(0, parseFloat(e.target.value) || 0);
                            setConfig(prev => {
                              const cur = prev.tierAmounts || { E: 0, T: 0, O: 0 };
                              const updated = { ...cur, O: val };
                              const newTotal = updated.E + updated.T + updated.O;
                              let newSplits = prev.tierSplits;
                              if (newTotal > 0) {
                                const ePct = Number(((updated.E / newTotal) * 100).toFixed(1));
                                const tPct = Number(((updated.T / newTotal) * 100).toFixed(1));
                                const oPct = Math.max(0, Number((100 - ePct - tPct).toFixed(1)));
                                newSplits = { E: ePct, T: tPct, O: oPct };
                              }
                              return { ...prev, tierAmounts: updated, totalPoolAmount: newTotal, tierSplits: newSplits };
                            });
                          }}
                          className="w-28 bg-white border border-emerald-300 rounded-lg px-2.5 py-1 text-right font-black text-sm text-emerald-800 font-mono shadow-sm"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          aria-label="Percentual para Operacional"
                          value={config.tierSplits.O}
                          onChange={e => setConfig(prev => ({
                            ...prev,
                            tierSplits: { ...prev.tierSplits, O: parseSplitPercentInput(e.target.value) }
                          }))}
                          className="w-20 bg-white border border-emerald-200 rounded-lg px-2 py-1 text-right font-black text-sm text-emerald-700 font-mono"
                        />
                        <span className="text-sm font-bold text-slate-500">%</span>
                      </div>
                    )}
                  </div>

                  {config.splitMode === 'amount' ? (
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-xs font-bold text-emerald-600/80">
                        <span>Equivalência percentual:</span>
                        <span>{formatSplitPct(summary.layers.O.allocatedPercentage)} do montante</span>
                      </div>
                      {Math.abs((summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount) - (config.tierAmounts?.O ?? summary.layers.O.grossLayerAmount ?? 0)) >= 0.01 && (
                        <div className="flex justify-between items-center text-[10.5px] font-bold text-emerald-800 pt-0.5 border-t border-emerald-200/60">
                          <span>Real pós-ajustes ({formatSplitPct(summary.layers.O.allocatedPercentage)}):</span>
                          <span className="font-mono">{formatCurrency(summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount)}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="0.1"
                        aria-label="Slider percentual para Operacional"
                        value={config.tierSplits.O}
                        onChange={e => setConfig(prev => ({
                          ...prev,
                          tierSplits: { ...prev.tierSplits, O: parseSplitPercentInput(e.target.value) }
                        }))}
                        className="w-full h-2 bg-emerald-200 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                      />
                      <div className="flex justify-between items-center text-[11px] font-bold text-emerald-600">
                        <span>Equivalente em R$:</span>
                        <span className="font-mono">{formatCurrency(summary.layers.O.totalLayerAmount)}</span>
                      </div>
                      {(Math.abs(summary.layers.O.allocatedPercentage - config.tierSplits.O) >= 0.1 || Math.abs((summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount) - summary.layers.O.totalLayerAmount) >= 0.01) && (
                        <div className="flex justify-between items-center text-[10.5px] font-bold text-emerald-800 pt-0.5 border-t border-emerald-200/60">
                          <span>Real no cenário ({formatSplitPct(summary.layers.O.allocatedPercentage)}):</span>
                          <span className="font-mono">{formatCurrency(summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount)}</span>
                        </div>
                      )}
                    </>
                  )}

                  {/* Controle Opcional de Divisão Operacional PJ x CLT */}
                  <div className="pt-2 border-t border-emerald-200/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-emerald-900">
                        Dividir Montante Operacional (PJ × CLT)
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleOperationalSplit}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-all cursor-pointer border ${
                          config.splitOperationalByLink
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                        }`}
                      >
                        {config.splitOperationalByLink ? 'Dividido Ativo' : 'Dividir PJ / CLT'}
                      </button>
                    </div>

                    {config.splitOperationalByLink && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="bg-white/90 border border-teal-200 rounded-lg p-2 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-teal-800 uppercase">Operacional - PJ</span>
                            <span className="text-[10px] font-mono text-teal-700">{summary.layers.O.opPjEligibleCount || 0} fav.</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-400">R$</span>
                            <input
                              type="number"
                              min="0"
                              step="500"
                              aria-label="Montante Operacional PJ em reais"
                              value={config.operationalSubAmounts?.O_PJ ?? (summary.layers.O.opPjAmount || 0)}
                              onChange={e => handleUpdateOperationalSubAmount('O_PJ', e.target.value)}
                              className="w-full min-h-[34px] bg-white border border-teal-300 rounded-md px-2 py-0.5 text-right font-mono font-black text-xs text-teal-900 outline-none focus:border-teal-500"
                            />
                          </div>
                          <span className="text-[10px] font-mono text-slate-600 block text-right">
                            {formatCurrency(summary.layers.O.opPjAmountPerEligible || 0)} / fav.
                          </span>
                        </div>

                        <div className="bg-white/90 border border-emerald-200 rounded-lg p-2 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-emerald-800 uppercase">Operacional - CLT</span>
                            <span className="text-[10px] font-mono text-emerald-700">{summary.layers.O.opCltEligibleCount || 0} fav.</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-400">R$</span>
                            <input
                              type="number"
                              min="0"
                              step="500"
                              aria-label="Montante Operacional CLT em reais"
                              value={config.operationalSubAmounts?.O_CLT ?? (summary.layers.O.opCltAmount || 0)}
                              onChange={e => handleUpdateOperationalSubAmount('O_CLT', e.target.value)}
                              className="w-full min-h-[34px] bg-white border border-emerald-300 rounded-md px-2 py-0.5 text-right font-mono font-black text-xs text-emerald-900 outline-none focus:border-emerald-500"
                            />
                          </div>
                          <span className="text-[10px] font-mono text-slate-600 block text-right">
                            {formatCurrency(summary.layers.O.opCltAmountPerEligible || 0)} / fav.
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  {renderLayerAdjustmentBadges(summary.layers.O)}
                </div>
              </div>

              {/* Bloco: Abatimento de Valores Adicionais & Montante Específico */}
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-amber-800">
                    Abatimento de Valores &amp; Montante Específico
                  </span>
                  {totalAdditionalAmount > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllAdditionalAmounts}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                    >
                      Limpar Adicionais
                    </button>
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Tratamento / Origem do Abatimento dos Adicionais:
                  </label>
                  <select
                    aria-label="Tratamento e origem do abatimento dos adicionais"
                    value={isMultiLayerAdditionalMode ? 'selected_layers' : (config.additionalDeductionSource || 'total_pool')}
                    onChange={e => {
                      const nextMode = e.target.value as BprAdditionalDeductionSource;
                      setConfig(prev => {
                        if (nextMode === 'selected_layers') {
                          const existing = BprService.resolveAdditionalDeductionLayers(prev);
                          return {
                            ...prev,
                            additionalDeductionSource: 'selected_layers',
                            additionalDeductionLayers: existing.length > 0 ? existing : ['E', 'T'],
                          };
                        }
                        return {
                          ...prev,
                          additionalDeductionSource: nextMode,
                        };
                      });
                    }}
                    className="w-full min-h-[40px] bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                  >
                    <option value="total_pool">Total Rateado (Padrão — Desconta dos 3 Níveis)</option>
                    <option value="selected_layers">Proporcional de Níveis Específicos (ex.: Estratégico + Tático)</option>
                    <option value="own_layer">Própria Camada do Favorecido</option>
                    <option value="extra_bonus">Não descontar — Acréscimo Extra ao Total</option>
                  </select>
                </div>

                {isMultiLayerAdditionalMode && (
                  <div className="bg-white border border-amber-200 rounded-xl p-2.5 space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                      Marque os níveis que irão custear os adicionais (1 ou mais):
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        {
                          key: 'E' as BprCamada,
                          short: 'Estratégico (E)',
                          activeCls: 'bg-blue-600 text-white border-blue-700 shadow-xs',
                          idleCls: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700',
                        },
                        {
                          key: 'T' as BprCamada,
                          short: 'Tático (T)',
                          activeCls: 'bg-slate-800 text-white border-slate-900 shadow-xs',
                          idleCls: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900',
                        },
                        {
                          key: 'O' as BprCamada,
                          short: 'Operac. (O)',
                          activeCls: 'bg-emerald-600 text-white border-emerald-700 shadow-xs',
                          idleCls: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700',
                        },
                      ]).map(chip => {
                        const checked = activeAdditionalDeductionLayers.includes(chip.key);
                        const isOnlyOne = checked && activeAdditionalDeductionLayers.length === 1;
                        return (
                          <button
                            key={chip.key}
                            type="button"
                            onClick={() => handleToggleAdditionalDeductionLayer(chip.key)}
                            aria-pressed={checked}
                            title={
                              isOnlyOne
                                ? 'Mantenha ao menos 1 nível selecionado'
                                : checked
                                  ? `Remover ${chip.short} da origem do abatimento`
                                  : `Incluir ${chip.short} na origem do abatimento`
                            }
                            className={`min-h-[44px] sm:min-h-[36px] px-2 py-1.5 rounded-lg border text-[11px] font-black transition-all flex items-center justify-center gap-1 cursor-pointer ${
                              checked ? chip.activeCls : chip.idleCls
                            }`}
                          >
                            {checked && <Check size={12} className="shrink-0" />}
                            <span className="truncate">{chip.short}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      <strong>Origem ativa:</strong> {BprService.formatAdditionalDeductionSourceLabel(config)} (rateado proporcionalmente ao saldo dos níveis marcados).
                    </p>
                  </div>
                )}

                {/* Atalho Recolhível: Piso Mínimo por Nível */}
                <div className="bg-white/80 border border-amber-200/80 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsFloorHelperOpen(prev => !prev)}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 flex items-center justify-between text-left text-[11px] font-black text-amber-900 hover:bg-amber-100/60 transition-colors cursor-pointer"
                  >
                    <span>Atalho: Garantir Piso Mínimo em um Nível</span>
                    <span className="text-amber-700">{isFloorHelperOpen ? 'Ocultar ▲' : 'Configurar ▼'}</span>
                  </button>

                  {isFloorHelperOpen && (
                    <div className="p-3 border-t border-amber-200/70 space-y-2.5 bg-white">
                      <p className="text-[11px] text-slate-600 leading-snug">
                        Garante e <strong>trava</strong> o valor mínimo exato em cada favorecido do nível (mesmo com fator 75% ou novos ajustes), abatendo apenas a diferença necessária das camadas de origem escolhidas.
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                            Nível Alvo do Piso
                          </label>
                          <select
                            aria-label="Nível alvo do piso mínimo"
                            value={floorTargetLayer}
                            onChange={e => handleFloorTargetLayerChange(e.target.value as BprCamada | BprCamadaVisual)}
                            className="w-full min-h-[40px] bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                          >
                            <option value="O">Operacional (PJ + CLT)</option>
                            <option value="O_CLT">Somente Operacional - CLT</option>
                            <option value="O_PJ">Somente Operacional - PJ</option>
                            <option value="T">Tático (T)</option>
                            <option value="E">Estratégico (E)</option>
                          </select>
                        </div>

                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                            Piso Mínimo Garantido (R$)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="50"
                            aria-label="Valor mínimo por pessoa em reais"
                            value={floorMinAmountInput}
                            onChange={e => setFloorMinAmountInput(e.target.value)}
                            className="w-full min-h-[40px] bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-right font-mono font-black text-xs text-slate-900 outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">
                          De onde abater a diferença necessária?
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {(['E', 'T', 'O'] as BprCamada[]).map(layerKey => {
                            const selected = floorSourceLayers.includes(layerKey);
                            return (
                              <button
                                key={layerKey}
                                type="button"
                                onClick={() => handleToggleFloorSourceLayer(layerKey)}
                                className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer transition-all inline-flex items-center gap-1 ${
                                  selected
                                    ? 'bg-amber-100 border-amber-400 text-amber-900'
                                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                                }`}
                              >
                                {selected && <Check size={12} />}
                                <span>{layerKey === 'E' ? 'Estratégico (E)' : layerKey === 'T' ? 'Tático (T)' : 'Operacional (O)'}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {floorComplementPreview.eligibleIds.length > 0 ? (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-[11px] space-y-1">
                          <div className="flex justify-between">
                            <span className="text-slate-600">Elegíveis no alvo ({floorComplementPreview.eligibleIds.length}):</span>
                            <strong className="font-mono text-slate-900">
                              Menor atual: {formatCurrency(floorComplementPreview.minCurrentAmount)}
                            </strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-600">Beneficiários ajustados e travados:</span>
                            <strong className="font-mono text-amber-700">
                              {floorComplementPreview.affectedIds.length} de {floorComplementPreview.eligibleIds.length}
                            </strong>
                          </div>
                          <div className="flex justify-between pt-1 border-t border-slate-200 font-black">
                            <span className="text-slate-700">Diferença total abatida de {floorComplementPreview.sourceLayers.join(' + ')}:</span>
                            <span className="font-mono text-slate-900">{formatCurrency(floorComplementPreview.exactShortfallTotal)}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-amber-700 font-medium">
                          Nenhum elegível no filtro selecionado para aplicar piso.
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={floorComplementPreview.eligibleIds.length === 0 || (parseFloat(floorMinAmountInput) || 0) <= 0}
                        onClick={handleApplyFloorMinimum}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-950 text-xs font-black uppercase tracking-wider shadow-xs transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
                      >
                        <Lock size={14} />
                        <span>Garantir e Travar Piso em {floorComplementPreview.sourceLayers.join(' + ')}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Atalho Recolhível: Distribuir Montante Específico & Selecionar Favorecidos */}
                <div className="bg-white/90 border border-teal-200 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsSpecificAmountHelperOpen(prev => !prev)}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-1.5 flex items-center justify-between text-left text-[11px] font-black text-teal-900 hover:bg-teal-50 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <Users size={13} className="text-teal-600 shrink-0" />
                      <span>
                        Distribuir Montante Específico (Selecionar Favorecidos)
                        {(config.allowDedicatedGroups && (summary.dedicatedGroupsCount || 0) > 0)
                          ? ` · ${summary.dedicatedGroupsCount} grupo(s)`
                          : ''}
                      </span>
                    </span>
                    <span className="text-teal-700">{isSpecificAmountHelperOpen ? 'Ocultar ▲' : 'Selecionar ▼'}</span>
                  </button>

                  {isSpecificAmountHelperOpen && (
                    <div className="p-3 border-t border-teal-200/80 space-y-2.5 bg-white">
                      {/* Escolha entre Modo Adicional (+ R$) e Grupo Exclusivo */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSpecificAmountMode('additional')}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-[11px] font-black transition-all cursor-pointer ${
                            specificAmountMode === 'additional'
                              ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Como Adicional (+ R$)
                        </button>
                        <button
                          type="button"
                          onClick={() => setSpecificAmountMode('exclusive_group')}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-[11px] font-black transition-all cursor-pointer ${
                            specificAmountMode === 'exclusive_group'
                              ? 'bg-teal-600 text-white border-teal-700 shadow-xs'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Como Grupo Exclusivo (Fora E/T/O)
                        </button>
                      </div>

                      {/* Valor + Motivo */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                            Montante Específico (R$)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="100"
                            aria-label="Montante específico em reais"
                            value={specificAmountValueInput}
                            onChange={e => setSpecificAmountValueInput(e.target.value)}
                            className="w-full min-h-[40px] bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-right font-mono font-black text-xs text-slate-900 outline-none focus:border-teal-500"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                            Motivo / Nome (Opcional)
                          </label>
                          <input
                            type="text"
                            maxLength={80}
                            value={specificAmountReasonInput}
                            onChange={e => setSpecificAmountReasonInput(e.target.value)}
                            placeholder="Ex.: Equipe Rancho da Praia"
                            className="w-full min-h-[40px] bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:bg-white focus:border-teal-500"
                          />
                        </div>
                      </div>

                      {/* Origem do Estudo */}
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">
                          De onde sairá este montante no estudo?
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSpecificAmountOrigin('selected_layers');
                              setSpecificAmountSourceLayers(['E', 'T']);
                            }}
                            className={`min-h-[36px] px-2 py-1 rounded-lg border text-[10.5px] font-black cursor-pointer transition-all ${
                              specificAmountOrigin === 'selected_layers'
                                ? 'bg-blue-600 text-white border-blue-700'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Proporcional E + T
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpecificAmountOrigin('extra_bonus')}
                            className={`min-h-[36px] px-2 py-1 rounded-lg border text-[10.5px] font-black cursor-pointer transition-all ${
                              specificAmountOrigin === 'extra_bonus'
                                ? 'bg-emerald-600 text-white border-emerald-700'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Acréscimo Extra (+ Total)
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpecificAmountOrigin('total_pool')}
                            className={`min-h-[36px] px-2 py-1 rounded-lg border text-[10.5px] font-black cursor-pointer transition-all ${
                              specificAmountOrigin === 'total_pool'
                                ? 'bg-slate-800 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Bolo Geral (E+T+O)
                          </button>
                        </div>

                        {specificAmountOrigin === 'selected_layers' && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {(['E', 'T', 'O'] as BprCamada[]).map(lk => {
                              const checked = specificAmountSourceLayers.includes(lk);
                              return (
                                <button
                                  key={lk}
                                  type="button"
                                  onClick={() => handleToggleSpecificAmountSourceLayer(lk)}
                                  className={`min-h-[30px] px-2 py-0.5 rounded-md border text-[10.5px] font-black cursor-pointer inline-flex items-center gap-1 ${
                                    checked
                                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                                  }`}
                                >
                                  {checked && <Check size={11} />}
                                  <span>{lk === 'E' ? 'Estratégico (E)' : lk === 'T' ? 'Tático (T)' : 'Operacional (O)'}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Filtro Todos / Elegíveis / Inelegíveis / Excluídos + Busca */}
                      <div className="space-y-1.5 pt-1 border-t border-slate-100">
                        <div className="flex flex-wrap gap-1">
                          {([
                            { key: 'all', label: `Todos (${specificAmountStatusCounts.all})` },
                            { key: 'eligible', label: `Elegíveis (${specificAmountStatusCounts.eligible})` },
                            { key: 'ineligible', label: `Inelegíveis (${specificAmountStatusCounts.ineligible})` },
                            { key: 'excluded', label: `Excluídos (${specificAmountStatusCounts.excluded})` },
                          ] as const).map(tab => (
                            <button
                              key={tab.key}
                              type="button"
                              onClick={() => setSpecificAmountEligibilityFilter(tab.key)}
                              className={`min-h-[30px] px-2 py-0.5 rounded-md border text-[10.5px] font-black cursor-pointer transition-all ${
                                specificAmountEligibilityFilter === tab.key
                                  ? tab.key === 'ineligible' || tab.key === 'excluded'
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : tab.key === 'eligible'
                                      ? 'bg-emerald-600 text-white border-emerald-700'
                                      : 'bg-slate-800 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <div className="relative">
                            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={specificAmountSearch}
                              onChange={e => setSpecificAmountSearch(e.target.value)}
                              placeholder="Buscar favorecido..."
                              className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg pl-7 pr-6 py-1 text-[11px] text-slate-800 outline-none focus:bg-white focus:border-teal-500"
                            />
                            {specificAmountSearch && (
                              <button
                                type="button"
                                onClick={() => setSpecificAmountSearch('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>

                          <select
                            aria-label="Filtrar camada na distribuição de montante específico"
                            value={specificAmountCamadaFilter}
                            onChange={e => setSpecificAmountCamadaFilter(e.target.value)}
                            className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700 outline-none cursor-pointer"
                          >
                            <option value="">Todas as Camadas</option>
                            <option value="E">Estratégico (E)</option>
                            <option value="T">Tático (T)</option>
                            <option value="O_PJ">Operacional - PJ</option>
                            <option value="O_CLT">Operacional - CLT</option>
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                          <span className="font-bold text-slate-500">
                            {specificAmountSelectedIds.length} marcado(s)
                            {specificAmountBuildPreview.appliedIds.length > 0 && (
                              <> · <span className="font-mono text-teal-800">{formatCurrency(specificAmountBuildPreview.perPersonAmount)}/fav.</span></>
                            )}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const visibleIds = specificAmountFilteredCandidates.map(c => c.employeeId);
                                setSpecificAmountSelectedIds(prev => Array.from(new Set([...prev, ...visibleIds])));
                              }}
                              className="px-2 py-0.5 rounded bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-black cursor-pointer"
                            >
                              Marcar filtrados ({specificAmountFilteredCandidates.length})
                            </button>
                            {specificAmountSelectedIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSpecificAmountSelectedIds([])}
                                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 font-bold cursor-pointer"
                              >
                                Limpar
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/40">
                          {specificAmountFilteredCandidates.length === 0 ? (
                            <div className="py-4 text-center text-[11px] text-slate-400">
                              Nenhum favorecido encontrado no filtro selecionado.
                            </div>
                          ) : (
                            specificAmountFilteredCandidates.map(c => {
                              const checked = specificAmountSelectedIds.includes(c.employeeId);
                              const isExcl = (config.manuallyExcludedEmployeeIds || []).includes(c.employeeId);
                              const blockedAdditional = specificAmountMode === 'additional' && !c.isEligible;
                              return (
                                <div
                                  key={c.employeeId}
                                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
                                    checked ? 'bg-teal-50/70' : 'bg-white'
                                  }`}
                                >
                                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setSpecificAmountSelectedIds(prev =>
                                          prev.includes(c.employeeId)
                                            ? prev.filter(id => id !== c.employeeId)
                                            : [...prev, c.employeeId]
                                        )
                                      }
                                      className="w-3.5 h-3.5 accent-teal-600 rounded shrink-0 cursor-pointer"
                                    />
                                    <span className="min-w-0 truncate">
                                      <strong className="text-slate-900 font-bold">{c.corporateName || c.name}</strong>
                                      <span className="text-slate-400 ml-1">({c.camada})</span>
                                    </span>
                                  </label>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {isExcl ? (
                                      <>
                                        <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9.5px] font-bold">
                                          Excluído
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConfig(prev => ({
                                              ...prev,
                                              manuallyExcludedEmployeeIds: (prev.manuallyExcludedEmployeeIds || []).filter(
                                                id => id !== c.employeeId
                                              ),
                                            }));
                                            setSpecificAmountSelectedIds(prev =>
                                              prev.includes(c.employeeId) ? prev : [...prev, c.employeeId]
                                            );
                                          }}
                                          className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[9.5px] font-black cursor-pointer"
                                        >
                                          Reativar
                                        </button>
                                      </>
                                    ) : !c.isEligible ? (
                                      <span
                                        className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9.5px] font-bold"
                                        title={c.ineligibilityReasons.join(', ')}
                                      >
                                        Inelegível{blockedAdditional ? ' (só Grupo)' : ''}
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9.5px] font-bold">
                                        Elegível
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {specificAmountMode === 'additional' &&
                        specificAmountSelectedIds.length > 0 &&
                        specificAmountBuildPreview.ignoredIds.length > 0 && (
                          <div className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 font-medium">
                            {specificAmountBuildPreview.ignoredIds.length} marcado(s) está(ão) inelegível(is)/excluído(s). Reative ou altere para <strong>Como Grupo Exclusivo</strong> para incluí-los como exceção.
                          </div>
                        )}

                      {/* Botão Comparador Lado a Lado: E+T Proporcional vs Acréscimo Extra */}
                      <button
                        type="button"
                        disabled={
                          specificAmountBuildPreview.parsedAmt <= 0 ||
                          specificAmountSelectedIds.length === 0 ||
                          (specificAmountMode === 'additional' && specificAmountBuildPreview.appliedIds.length === 0)
                        }
                        onClick={() => setIsSpecificAmountCompareOpen(prev => !prev)}
                        className={`w-full min-h-[40px] px-3 py-1.5 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-40 flex items-center justify-center gap-1.5 ${
                          isSpecificAmountCompareOpen
                            ? 'bg-sky-700 text-white border-sky-800 shadow-xs'
                            : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-300'
                        }`}
                      >
                        <Scale size={14} className="shrink-0" />
                        <span>
                          {isSpecificAmountCompareOpen
                            ? `Ocultar Comparação (${specificAmountSourceLayers.join('+')} vs Acréscimo Extra)`
                            : `Comparar ${specificAmountSourceLayers.join('+')} vs Acréscimo Extra`}
                        </span>
                      </button>

                      {isSpecificAmountCompareOpen && specificAmountOriginComparison && (
                        <div className="bg-slate-50 border border-sky-200 rounded-xl p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-bold text-sky-950">
                            <span>Simulação Antes de Aplicar ({specificAmountOriginComparison.appliedCount} fav. · {formatCurrency(specificAmountOriginComparison.perPersonAmount)}/fav.)</span>
                            <span className="font-mono text-slate-600">Base: {formatCurrency(specificAmountOriginComparison.baselineTotalPool)}</span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {/* Opção 1: Retirar Proporcional de E+T */}
                            <div className="bg-white border border-blue-200 rounded-xl p-2.5 space-y-2">
                              <div className="border-b border-slate-100 pb-1.5">
                                <span className="text-[10px] font-black uppercase text-blue-800 block">
                                  Proporcional ({specificAmountOriginComparison.sourceLayers.join(' + ')})
                                </span>
                                <div className="flex items-baseline justify-between gap-1 font-mono mt-0.5">
                                  <strong className="text-xs font-black text-slate-900">
                                    {formatCurrency(specificAmountOriginComparison.proportional.totalPoolAmount)}
                                  </strong>
                                  <span className="text-[10px] font-bold text-slate-600">
                                    Orçamento mantido
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-1 text-[10.5px] font-mono">
                                {(['E', 'T', 'O'] as BprCamada[]).map(lk => {
                                  const layerSnap = specificAmountOriginComparison.proportional.layers[lk];
                                  return (
                                    <div key={lk} className="flex items-center justify-between gap-1">
                                      <span className="font-sans font-bold text-slate-700">
                                        {lk} ({formatSplitPct(layerSnap.allocatedPercentage)})
                                      </span>
                                      <div className="text-right">
                                        <span className="font-bold text-slate-900">{formatCurrency(layerSnap.realDistributedAmount)}</span>
                                        {Math.abs(layerSnap.deltaAmount) >= 0.01 && (
                                          <span className={`ml-1 text-[9.5px] font-black ${layerSnap.deltaAmount > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                                            ({layerSnap.deltaAmount > 0 ? '+' : '-'}{formatCurrency(Math.abs(layerSnap.deltaAmount))})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleApplySpecificAmountToCockpit('selected_layers')}
                                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-black uppercase tracking-wider cursor-pointer transition-all"
                              >
                                Aplicar {specificAmountOriginComparison.sourceLayers.join(' + ')}
                              </button>
                            </div>

                            {/* Opção 2: Acréscimo Extra ao Total */}
                            <div className="bg-white border border-emerald-200 rounded-xl p-2.5 space-y-2">
                              <div className="border-b border-slate-100 pb-1.5">
                                <span className="text-[10px] font-black uppercase text-emerald-800 block">
                                  Acréscimo Extra (+ Total)
                                </span>
                                <div className="flex items-baseline justify-between gap-1 font-mono mt-0.5">
                                  <strong className="text-xs font-black text-emerald-800">
                                    {formatCurrency(specificAmountOriginComparison.extraBonus.totalPoolAmount)}
                                  </strong>
                                  <span className="text-[10px] font-black text-emerald-700">
                                    +{formatCurrency(specificAmountOriginComparison.extraBonus.deltaTotalPool)}
                                  </span>
                                </div>
                              </div>

                              <div className="space-y-1 text-[10.5px] font-mono">
                                {(['E', 'T', 'O'] as BprCamada[]).map(lk => {
                                  const layerSnap = specificAmountOriginComparison.extraBonus.layers[lk];
                                  return (
                                    <div key={lk} className="flex items-center justify-between gap-1">
                                      <span className="font-sans font-bold text-slate-700">
                                        {lk} ({formatSplitPct(layerSnap.allocatedPercentage)})
                                      </span>
                                      <div className="text-right">
                                        <span className="font-bold text-slate-900">{formatCurrency(layerSnap.realDistributedAmount)}</span>
                                        {Math.abs(layerSnap.deltaAmount) >= 0.01 && (
                                          <span className={`ml-1 text-[9.5px] font-black ${layerSnap.deltaAmount > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                                            ({layerSnap.deltaAmount > 0 ? '+' : '-'}{formatCurrency(Math.abs(layerSnap.deltaAmount))})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleApplySpecificAmountToCockpit('extra_bonus')}
                                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-black uppercase tracking-wider cursor-pointer transition-all"
                              >
                                Aplicar Acréscimo Extra
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            specificAmountBuildPreview.parsedAmt <= 0 ||
                            specificAmountSelectedIds.length === 0 ||
                            (specificAmountMode === 'additional' && specificAmountBuildPreview.appliedIds.length === 0)
                          }
                          onClick={() => handleApplySpecificAmountToCockpit()}
                          className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider shadow-xs transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
                        >
                          <Check size={14} />
                          <span>
                            {specificAmountMode === 'exclusive_group'
                              ? 'Criar Grupo & Aplicar no Cockpit'
                              : 'Aplicar no Cockpit p/ Análise'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfig(prev => ({ ...prev, allowDedicatedGroups: true }));
                            setIsDedicatedGroupsModalOpen(true);
                          }}
                          className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-[11px] font-black cursor-pointer"
                          title="Abrir editor avançado de Grupos de Montante Específico (divisão % / R$, meta e prévia Antes × Depois)"
                        >
                          Grupos ({dedicatedGroups.length})
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Resumo compacto de Grupos Exclusivos quando já houver grupos */}
                  {(config.allowDedicatedGroups && dedicatedGroups.length > 0) && (
                    <div className="px-3 py-2 border-t border-teal-200/70 bg-teal-50/50 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-teal-800">
                          Grupos Exclusivos ({dedicatedGroups.filter(g => g.enabled).length} ativo(s))
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsDedicatedGroupsModalOpen(true)}
                          className="text-[10.5px] font-black text-teal-700 hover:underline cursor-pointer"
                        >
                          Gerenciar Grupos →
                        </button>
                      </div>
                      <div className="space-y-1">
                        {dedicatedGroups.map(g => {
                          const gs = (summary.dedicatedGroupSummaries || []).find(s => s.groupId === g.id);
                          return (
                            <div
                              key={g.id}
                              className="bg-white border border-teal-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveEditingGroupId(g.id);
                                  setIsDedicatedGroupsModalOpen(true);
                                }}
                                className="min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <strong className={`font-black block truncate ${g.enabled ? 'text-teal-900' : 'text-slate-400 line-through'}`}>
                                  {g.name}
                                </strong>
                                <span className="text-[10px] text-slate-500 block truncate">
                                  {g.members.length} fav. · {formatDedicatedModeLabel(g.distributionMode)} · {formatDedicatedFundingLabel(g.fundingSource, g.fundingSourceLayers)}
                                </span>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0 font-mono">
                                <span className="font-black text-teal-900">{formatCurrency(gs?.allocatedTotal ?? g.poolAmount)}</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateDedicatedGroup(g.id, { enabled: !g.enabled })}
                                  className="text-[9.5px] font-sans font-black px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                                >
                                  {g.enabled ? 'Pausar' : 'Ativar'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {totalAdditionalAmount > 0 ? (
                  config.additionalDeductionSource === 'extra_bonus' ? (
                    <div className="bg-white border border-emerald-200 rounded-lg p-2.5 space-y-1 text-xs font-mono">
                      <div className="flex justify-between text-slate-600">
                        <span className="font-sans font-semibold">Montante Base dos Níveis:</span>
                        <span className="font-bold">{formatCurrency(summary.basePoolAmount ?? summary.netPoolForLayers ?? 0)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700">
                        <span className="font-sans font-semibold">(+) Acréscimo de Bônus (Sem Abatimento):</span>
                        <span className="font-bold">+ {formatCurrency(summary.extraBonusAmount ?? totalAdditionalAmount)}</span>
                      </div>
                      <div className="flex justify-between text-slate-900 pt-1 border-t border-slate-100 font-black">
                        <span className="font-sans">(=) Montante Total Final BPR:</span>
                        <span>{formatCurrency(summary.totalPoolAmount)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white border border-amber-200/80 rounded-lg p-2.5 space-y-1 text-xs font-mono">
                      <div className="flex justify-between text-slate-600">
                        <span className="font-sans font-semibold">Montante Total:</span>
                        <span className="font-bold">{formatCurrency(summary.totalPoolAmount)}</span>
                      </div>
                      <div className="flex justify-between text-amber-700">
                        <span className="font-sans font-semibold">(-) Adicionais Individuais:</span>
                        <span className="font-bold">- {formatCurrency(totalAdditionalAmount)}</span>
                      </div>
                      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-amber-800/90 font-sans pt-0.5">
                          <span className="font-bold">Origem: {BprService.formatAdditionalDeductionSourceLabel(config)}</span>
                          {(['E', 'T', 'O'] as BprCamada[])
                            .filter(k => (summary.layers[k]?.additionalDeductedFromLayer || 0) > 0)
                            .map(k => (
                              <span key={k} className="font-mono font-bold">
                                {k}: -{formatCurrency(summary.layers[k]?.additionalDeductedFromLayer || 0)}
                              </span>
                            ))}
                        </div>
                      <div className="flex justify-between text-emerald-700 pt-1 border-t border-slate-100 font-black">
                        <span className="font-sans">(=) Líquido Rateado nos Níveis:</span>
                        <span>{formatCurrency(summary.netPoolForLayers ?? summary.totalPoolAmount)}</span>
                      </div>
                    </div>
                  )
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Insira valores na coluna <strong>+ Adicional (R$)</strong> da grade abaixo. Escolha entre descontar do total/camada ou somar como <strong>Acréscimo de Bônus</strong>.
                  </p>
                )}
              </div>
            </div>

            {/* Lado Direito: Cards de Rateio por Camada & Toggles de Exceção */}
            <div className="lg:col-span-7 space-y-4">
              
              {/* Cards de Resumo por Camada */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Estratégico */}
                <div className="bg-gradient-to-br from-blue-50 to-white border border-blue-200 rounded-2xl p-5 space-y-2.5 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-black uppercase text-blue-600 tracking-wider block">
                        Estratégico ({formatSplitPct(summary.layers.E.allocatedPercentage)})
                      </span>
                      {summary.layers.E.configuredPercentage !== undefined && Math.abs(summary.layers.E.allocatedPercentage - summary.layers.E.configuredPercentage) >= 0.1 && (
                        <span className="text-[10px] font-bold text-blue-700/80 block">
                          Config. {formatSplitPct(summary.layers.E.configuredPercentage)} → Real {formatSplitPct(summary.layers.E.allocatedPercentage)}
                        </span>
                      )}
                    </div>
                    <span className="w-7 h-7 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center text-sm font-black shrink-0">E</span>
                  </div>
                  <div>
                    <div className="text-xl font-black text-slate-900 font-mono">{formatCurrency(summary.layers.E.totalLayerAmount)}</div>
                    {Math.abs((summary.layers.E.realDistributedAmount ?? summary.layers.E.totalLayerAmount) - summary.layers.E.totalLayerAmount) >= 0.01 && (
                      <div className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200/80 rounded-md px-1.5 py-0.5 mt-1 font-mono">
                        Real total na camada: {formatCurrency(summary.layers.E.realDistributedAmount || 0)}
                      </div>
                    )}
                    {((summary.layers.E.additionalDeductedFromLayer || 0) > 0 || (summary.layers.E.dedicatedGroupsDeductedFromLayer || 0) > 0) && (
                      <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200/70 rounded-md px-1.5 py-0.5 mt-1 font-mono">
                        Bruto: {formatCurrency(summary.layers.E.grossLayerAmount || 0)}
                        {(summary.layers.E.dedicatedGroupsDeductedFromLayer || 0) > 0 && ` · (-) Grupos: -${formatCurrency(summary.layers.E.dedicatedGroupsDeductedFromLayer || 0)}`}
                        {(summary.layers.E.additionalDeductedFromLayer || 0) > 0 && ` · (-) Adic.: -${formatCurrency(summary.layers.E.additionalDeductedFromLayer || 0)}`}
                      </div>
                    )}
                    <div className="text-xs text-slate-500 font-bold mt-0.5">
                      {summary.layers.E.eligibleCount} elegíveis ({summary.layers.E.ineligibleCount} fora)
                    </div>
                  </div>
                  <div className="pt-2 border-t border-blue-100 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">Valor por Pessoa:</span>
                    <span className="text-lg font-black text-blue-600 font-mono block">
                      {summary.layers.E.eligibleCount > 0 ? formatCurrency(summary.layers.E.amountPerEligible) : '—'}
                    </span>
                    {(summary.layers.E.eligibleWithHistoryCount || 0) > 0 && (
                      <div
                        className="text-[10px] font-black text-sky-800 bg-sky-50 border border-sky-200 rounded-md px-1.5 py-0.5 font-mono inline-block"
                        title={`Base: ${summary.layers.E.eligibleWithHistoryCount} de ${summary.layers.E.eligibleCount} elegíveis com histórico no período (Média mensal acumulada: ${formatCurrency(summary.layers.E.monthlyAverageBase || 0)} · ${formatPctPtBr(summary.layers.E.bprVsPeriodTotalPct)} do montante do período)`}
                      >
                        {formatPctPtBr(summary.layers.E.bprVsMonthlyAvgPct)} méd. ({formatMultiplePtBr(summary.layers.E.bprMultipleOfMonthlyAvg)})
                      </div>
                    )}
                  </div>
                </div>

                {/* Tático */}
                <div className="bg-gradient-to-br from-indigo-50 to-white border border-indigo-200 rounded-2xl p-5 space-y-2.5 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-black uppercase text-indigo-600 tracking-wider block">
                        Tático ({formatSplitPct(summary.layers.T.allocatedPercentage)})
                      </span>
                      {summary.layers.T.configuredPercentage !== undefined && Math.abs(summary.layers.T.allocatedPercentage - summary.layers.T.configuredPercentage) >= 0.1 && (
                        <span className="text-[10px] font-bold text-indigo-700/80 block">
                          Config. {formatSplitPct(summary.layers.T.configuredPercentage)} → Real {formatSplitPct(summary.layers.T.allocatedPercentage)}
                        </span>
                      )}
                    </div>
                    <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center text-sm font-black shrink-0">T</span>
                  </div>
                  <div>
                    <div className="text-xl font-black text-slate-900 font-mono">{formatCurrency(summary.layers.T.totalLayerAmount)}</div>
                    {Math.abs((summary.layers.T.realDistributedAmount ?? summary.layers.T.totalLayerAmount) - summary.layers.T.totalLayerAmount) >= 0.01 && (
                      <div className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200/80 rounded-md px-1.5 py-0.5 mt-1 font-mono">
                        Real total na camada: {formatCurrency(summary.layers.T.realDistributedAmount || 0)}
                      </div>
                    )}
                    {((summary.layers.T.additionalDeductedFromLayer || 0) > 0 || (summary.layers.T.dedicatedGroupsDeductedFromLayer || 0) > 0) && (
                      <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200/70 rounded-md px-1.5 py-0.5 mt-1 font-mono">
                        Bruto: {formatCurrency(summary.layers.T.grossLayerAmount || 0)}
                        {(summary.layers.T.dedicatedGroupsDeductedFromLayer || 0) > 0 && ` · (-) Grupos: -${formatCurrency(summary.layers.T.dedicatedGroupsDeductedFromLayer || 0)}`}
                        {(summary.layers.T.additionalDeductedFromLayer || 0) > 0 && ` · (-) Adic.: -${formatCurrency(summary.layers.T.additionalDeductedFromLayer || 0)}`}
                      </div>
                    )}
                    <div className="text-xs text-slate-500 font-bold mt-0.5">
                      {summary.layers.T.eligibleCount} elegíveis ({summary.layers.T.ineligibleCount} fora)
                    </div>
                  </div>
                  <div className="pt-2 border-t border-indigo-100 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase block">Valor por Pessoa:</span>
                    <span className="text-lg font-black text-indigo-600 font-mono block">
                      {summary.layers.T.eligibleCount > 0 ? formatCurrency(summary.layers.T.amountPerEligible) : '—'}
                    </span>
                    {(summary.layers.T.eligibleWithHistoryCount || 0) > 0 && (
                      <div
                        className="text-[10px] font-black text-sky-800 bg-sky-50 border border-sky-200 rounded-md px-1.5 py-0.5 font-mono inline-block"
                        title={`Base: ${summary.layers.T.eligibleWithHistoryCount} de ${summary.layers.T.eligibleCount} elegíveis com histórico no período (Média mensal acumulada: ${formatCurrency(summary.layers.T.monthlyAverageBase || 0)} · ${formatPctPtBr(summary.layers.T.bprVsPeriodTotalPct)} do montante do período)`}
                      >
                        {formatPctPtBr(summary.layers.T.bprVsMonthlyAvgPct)} méd. ({formatMultiplePtBr(summary.layers.T.bprMultipleOfMonthlyAvg)})
                      </div>
                    )}
                  </div>
                </div>

                {/* Operacional (Montante Único — PJ + CLT) */}
                {(() => {
                  const opStdEligibles = (summary.candidates || []).filter(
                    c => c.isEligible && !c.dedicatedGroupId && c.camada === 'O'
                  );
                  const opPjElig = opStdEligibles.filter(c => BprService.resolveCandidateVisualCamada(c) === 'O_PJ').length;
                  const opCltElig = opStdEligibles.filter(c => BprService.resolveCandidateVisualCamada(c) === 'O_CLT').length;
                  return (
                    <div className="bg-gradient-to-br from-emerald-50 to-white border border-emerald-200 rounded-2xl p-5 space-y-2.5 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-black uppercase text-emerald-700 tracking-wider block">
                            Operacional ({formatSplitPct(summary.layers.O.allocatedPercentage)})
                          </span>
                          {summary.layers.O.configuredPercentage !== undefined && Math.abs(summary.layers.O.allocatedPercentage - summary.layers.O.configuredPercentage) >= 0.1 && (
                            <span className="text-[10px] font-bold text-emerald-700/80 block">
                              Config. {formatSplitPct(summary.layers.O.configuredPercentage)} → Real {formatSplitPct(summary.layers.O.allocatedPercentage)}
                            </span>
                          )}
                        </div>
                        <span className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center text-sm font-black shrink-0">O</span>
                      </div>
                      <div>
                        <div className="text-xl font-black text-slate-900 font-mono">{formatCurrency(summary.layers.O.totalLayerAmount)}</div>
                        {Math.abs((summary.layers.O.realDistributedAmount ?? summary.layers.O.totalLayerAmount) - summary.layers.O.totalLayerAmount) >= 0.01 && (
                          <div className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200/80 rounded-md px-1.5 py-0.5 mt-1 font-mono">
                            Real total na camada: {formatCurrency(summary.layers.O.realDistributedAmount || 0)}
                          </div>
                        )}
                        {((summary.layers.O.additionalDeductedFromLayer || 0) > 0 || (summary.layers.O.dedicatedGroupsDeductedFromLayer || 0) > 0) && (
                          <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200/70 rounded-md px-1.5 py-0.5 mt-1 font-mono">
                            Bruto: {formatCurrency(summary.layers.O.grossLayerAmount || 0)}
                            {(summary.layers.O.dedicatedGroupsDeductedFromLayer || 0) > 0 && ` · (-) Grupos: -${formatCurrency(summary.layers.O.dedicatedGroupsDeductedFromLayer || 0)}`}
                            {(summary.layers.O.additionalDeductedFromLayer || 0) > 0 && ` · (-) Adic.: -${formatCurrency(summary.layers.O.additionalDeductedFromLayer || 0)}`}
                          </div>
                        )}
                        <div className="text-xs text-slate-500 font-bold mt-0.5">
                          {summary.layers.O.eligibleCount > 0 && opPjElig + opCltElig > 0
                            ? `${summary.layers.O.eligibleCount} elegíveis (${opPjElig} PJ · ${opCltElig} CLT) · ${summary.layers.O.ineligibleCount} fora`
                            : `${summary.layers.O.eligibleCount} elegíveis (${summary.layers.O.ineligibleCount} fora)`}
                        </div>
                      </div>
                      <div className="pt-2 border-t border-emerald-100 space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 uppercase block">Valor por Pessoa:</span>
                        <span className="text-lg font-black text-emerald-700 font-mono block">
                          {summary.layers.O.eligibleCount > 0 ? formatCurrency(summary.layers.O.amountPerEligible) : '—'}
                        </span>
                        {(summary.layers.O.eligibleWithHistoryCount || 0) > 0 && (
                          <div
                            className="text-[10px] font-black text-sky-800 bg-sky-50 border border-sky-200 rounded-md px-1.5 py-0.5 font-mono inline-block"
                            title={`Base: ${summary.layers.O.eligibleWithHistoryCount} de ${summary.layers.O.eligibleCount} elegíveis com histórico no período (Média mensal acumulada: ${formatCurrency(summary.layers.O.monthlyAverageBase || 0)} · ${formatPctPtBr(summary.layers.O.bprVsPeriodTotalPct)} do montante do período)`}
                          >
                            {formatPctPtBr(summary.layers.O.bprVsMonthlyAvgPct)} méd. ({formatMultiplePtBr(summary.layers.O.bprMultipleOfMonthlyAvg)})
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Simulador de Meta por Múltiplo Salarial por Camada (x) */}
              <div className="bg-white border border-sky-200 rounded-2xl shadow-sm overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsTargetMultiplePanelOpen(prev => !prev)}
                  className="w-full min-h-[48px] px-5 py-3 bg-sky-50/70 hover:bg-sky-50 flex flex-wrap items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} className="text-sky-600 shrink-0" />
                    <span className="text-xs font-black uppercase tracking-wider text-sky-900">
                      Simulador de Meta por Múltiplo Salarial (x)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {targetMultipleSimulation.totalRequiredPool > 0 && (
                      <span className="text-xs font-black font-mono text-sky-800 bg-white border border-sky-200 px-2.5 py-0.5 rounded-full">
                        Meta: {formatCurrency(targetMultipleSimulation.totalRequiredPool)}
                      </span>
                    )}
                    <span className="text-[11px] font-bold text-sky-700">
                      {isTargetMultiplePanelOpen ? 'Ocultar ▲' : 'Simular ▼'}
                    </span>
                  </div>
                </button>

                {isTargetMultiplePanelOpen && (
                  <div className="p-4 sm:p-5 space-y-3.5 border-t border-sky-100">
                    <p className="text-xs text-slate-600">
                      Informe o múltiplo alvo sobre a <strong>média mensal recebida</strong> em cada camada (ex.: <span className="font-mono font-bold">2,0x</span> Estratégico, <span className="font-mono font-bold">1,5x</span> Tático, <span className="font-mono font-bold">1,0x</span> Operacional) para calcular o montante necessário.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {([
                        { key: 'E' as BprCamada, title: 'Estratégico (E)', boxClass: 'bg-blue-50/60 border-blue-200', accentText: 'text-blue-700' },
                        { key: 'T' as BprCamada, title: 'Tático (T)', boxClass: 'bg-slate-50 border-slate-200', accentText: 'text-slate-800' },
                        { key: 'O' as BprCamada, title: 'Operacional (O)', boxClass: 'bg-emerald-50/60 border-emerald-200', accentText: 'text-emerald-700' },
                      ]).map(item => {
                        const proj = targetMultipleSimulation.layers[item.key];
                        return (
                          <div key={item.key} className={`rounded-xl border p-3 space-y-2 ${item.boxClass}`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className={`text-xs font-black ${item.accentText}`}>{item.title}</span>
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.1"
                                  aria-label={`Múltiplo alvo para ${item.title}`}
                                  value={targetMultiples[item.key] ?? 1.0}
                                  onChange={e => {
                                    const v = Math.max(0, parseFloat(e.target.value) || 0);
                                    setTargetMultiples(prev => ({ ...prev, [item.key]: v }));
                                  }}
                                  className="w-16 min-h-[34px] bg-white border border-slate-300 rounded-lg px-2 py-1 text-right font-mono font-black text-xs text-slate-900 outline-none focus:border-sky-500"
                                />
                                <span className="text-xs font-black text-slate-500">x</span>
                              </div>
                            </div>

                            {proj.eligibleWithHistoryCount > 0 ? (
                              <div className="text-[11px] font-mono space-y-0.5 pt-1 border-t border-slate-200/70">
                                <div className="flex justify-between">
                                  <span className="font-sans text-slate-500">Montante ({formatSplitPct(proj.equivalentPercentage)}):</span>
                                  <strong className="text-slate-900">{formatCurrency(proj.requiredLayerAmount)}</strong>
                                </div>
                                <div className="flex justify-between">
                                  <span className="font-sans text-slate-500">Por pessoa:</span>
                                  <span className={`font-bold ${item.accentText}`}>{formatCurrency(proj.requiredAmountPerEligible)}</span>
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] text-amber-700 font-medium pt-1 border-t border-slate-200/70">
                                Sem histórico na camada
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {!targetMultipleSimulation.hasAnyHistory && (
                      <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 font-medium">
                        Nenhum lançamento no custo histórico do People foi encontrado para os elegíveis no período atual ({formatDatePtBr(config.periodStartDate)} a {formatDatePtBr(config.periodEndDate)}).
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Montante Total Necessário</span>
                        <strong className="text-base font-black font-mono text-sky-800">
                          {formatCurrency(targetMultipleSimulation.totalRequiredPool)}
                        </strong>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleLoadCurrentMultiplesToSimulator}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold transition-all cursor-pointer"
                        >
                          Puxar Múltiplos Atuais
                        </button>
                        <button
                          type="button"
                          disabled={targetMultipleSimulation.totalRequiredPool <= 0}
                          onClick={handleApplyTargetMultipleSimulation}
                          className="min-h-[40px] px-4 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-black shadow-sm transition-all cursor-pointer active:scale-95"
                        >
                          Aplicar Meta no Simulador
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Toggles de Políticas Especiais & Exceções */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-sm">
                <span className="text-xs font-black uppercase text-slate-500 tracking-wider block mb-1">
                  Políticas Especiais de Exceção
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Toggle Glosados */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <strong className="text-sm font-black text-slate-800 block">Glosados no Período</strong>
                      <span className="text-xs text-slate-500 block mt-0.5">
                        {config.allowGlosados 
                          ? `${config.selectedGlosadosExceptions.length} selecionado(s)` 
                          : 'Desclassificados por padrão'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const newVal = !config.allowGlosados;
                          setConfig(prev => ({
                            ...prev,
                            allowGlosados: newVal,
                            selectedGlosadosExceptions: newVal ? summary.glosadosCandidates.map(g => g.employeeId) : []
                          }));
                        }}
                        className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                          config.allowGlosados ? 'bg-amber-500' : 'bg-slate-300'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
                          config.allowGlosados ? 'left-6' : 'left-1'
                        }`} />
                      </button>

                      {config.allowGlosados && (
                        <button
                          type="button"
                          onClick={() => setIsGlosadosModalOpen(true)}
                          className="text-xs font-black text-amber-600 underline hover:text-amber-700 cursor-pointer"
                        >
                          Lista ({summary.glosadosCandidates.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Toggle Inativos */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <strong className="text-sm font-black text-slate-800 block">Inativos na Data de Pgto</strong>
                      <span className="text-xs text-slate-500 block mt-0.5">
                        {config.allowInativos 
                          ? `${config.selectedInativosExceptions.length} selecionado(s)` 
                          : 'Desclassificados por padrão'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const newVal = !config.allowInativos;
                          setConfig(prev => ({
                            ...prev,
                            allowInativos: newVal,
                            selectedInativosExceptions: newVal ? summary.inativosCandidates.map(i => i.employeeId) : []
                          }));
                        }}
                        className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                          config.allowInativos ? 'bg-amber-500' : 'bg-slate-300'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
                          config.allowInativos ? 'left-6' : 'left-1'
                        }`} />
                      </button>

                      {config.allowInativos && (
                        <button
                          type="button"
                          onClick={() => setIsInativosModalOpen(true)}
                          className="text-xs font-black text-amber-600 underline hover:text-amber-700 cursor-pointer"
                        >
                          Lista ({summary.inativosCandidates.length})
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 3. BARRA DE FILTROS & BUSCA DA GRADE */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black transition-all cursor-pointer ${
                    statusFilter === 'all' ? 'bg-slate-800 text-white' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Todos ({summary.totalCandidates})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('eligible')}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    statusFilter === 'eligible' ? 'bg-emerald-600 text-white' : 'text-emerald-600 hover:text-emerald-700'
                  }`}
                >
                  <CheckCircle2 size={14} />
                  <span>Elegíveis ({summary.totalEligible})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('ineligible')}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    statusFilter === 'ineligible' ? 'bg-rose-600 text-white' : 'text-rose-500 hover:text-rose-700'
                  }`}
                >
                  <AlertTriangle size={14} />
                  <span>Inelegíveis / Excluídos ({summary.totalIneligible})</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenWizardModal(1)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-sm active:scale-95"
                  title="Selecionar/confirmar contemplados em lista e destinar montante específico para E, T, Operacional - PJ e Operacional - CLT"
                >
                  <ListChecks size={15} />
                  <span>Lista &amp; Grupos por Nível</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenBatchLockModal('selection')}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-sm active:scale-95"
                  title="Fixar o mesmo valor para múltiplos favorecidos de uma só vez ou importar/exportar travamentos em CSV/JSON"
                >
                  <Lock size={14} />
                  <span>Fixar em Lote / CSV</span>
                </button>
                {lockedValuesCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllLockedValues}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5"
                    title="Destravar todos os valores fixados manualmente"
                  >
                    <Unlock size={13} />
                    <span>Destravar Fixados ({lockedValuesCount})</span>
                  </button>
                )}
                {rateioOverridesCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllRateioOverrides}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5"
                    title="Desfazer todas as edições manuais de Valor Rateado"
                  >
                    <RotateCcw size={13} />
                    <span>Restaurar Rateios ({rateioOverridesCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleOpenExportOptionsModal(undefined, undefined, {
                    scenarioName: `Não Contemplados BPR — ${BprService.resolveReferenceSemesterLabel(config, 'short')} ${config.year}`,
                    studyDate: new Date().toISOString().slice(0, 10),
                    criteria: generateCurrentCriteriaSummary(),
                    eligibilityFilter: 'ineligible_only',
                  })}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-sm active:scale-95"
                  title="Gerar PDF ou visualização de impressão somente com os não contemplados (inelegíveis e excluídos) e seus motivos"
                >
                  <Download size={14} />
                  <span>PDF Não Contemplados ({summary.totalIneligible})</span>
                </button>
              </div>

              {/* Filtro Multi-Seleção por Camada */}
              <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
                <span className="text-xs font-bold text-slate-400 uppercase px-2" title="Clique em 1 ou mais camadas para combinar filtros">
                  Camadas{selectedCamadaFilters.length > 0 ? ` (${selectedCamadaFilters.length})` : ''}:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCamadaFilters([])}
                  aria-pressed={selectedCamadaFilters.length === 0}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    selectedCamadaFilters.length === 0 ? 'bg-slate-800 text-white' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Todas
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleCamadaFilter('E')}
                  aria-pressed={selectedCamadaFilters.includes('E')}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                    selectedCamadaFilters.includes('E') ? 'bg-blue-600 text-white shadow-xs' : 'text-blue-600 hover:bg-blue-50'
                  }`}
                >
                  {selectedCamadaFilters.includes('E') && <Check size={12} className="shrink-0" />}
                  <span>Estratégico</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleCamadaFilter('T')}
                  aria-pressed={selectedCamadaFilters.includes('T')}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                    selectedCamadaFilters.includes('T') ? 'bg-indigo-600 text-white shadow-xs' : 'text-indigo-600 hover:bg-indigo-50'
                  }`}
                >
                  {selectedCamadaFilters.includes('T') && <Check size={12} className="shrink-0" />}
                  <span>Tático</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleCamadaFilter('O_PJ')}
                  aria-pressed={selectedCamadaFilters.includes('O_PJ')}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                    selectedCamadaFilters.includes('O_PJ') ? 'bg-teal-600 text-white shadow-xs' : 'text-teal-700 hover:bg-teal-50'
                  }`}
                >
                  {selectedCamadaFilters.includes('O_PJ') && <Check size={12} className="shrink-0" />}
                  <span>Operacional - PJ</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleCamadaFilter('O_CLT')}
                  aria-pressed={selectedCamadaFilters.includes('O_CLT')}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                    selectedCamadaFilters.includes('O_CLT') ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  {selectedCamadaFilters.includes('O_CLT') && <Check size={12} className="shrink-0" />}
                  <span>Operacional - CLT</span>
                </button>
                {(summary.dedicatedMembersCount || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => handleToggleCamadaFilter('dedicated')}
                    aria-pressed={selectedCamadaFilters.includes('dedicated')}
                    className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                      selectedCamadaFilters.includes('dedicated') ? 'bg-amber-600 text-white shadow-xs' : 'text-amber-700 hover:bg-amber-50'
                    }`}
                  >
                    {selectedCamadaFilters.includes('dedicated') && <Check size={12} className="shrink-0" />}
                    <span>Grupos ({summary.dedicatedMembersCount})</span>
                  </button>
                )}
              </div>

              {/* Contador / Restauração de Excluídos */}
              {(config.manuallyExcludedEmployeeIds || []).length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfig(prev => ({ ...prev, manuallyExcludedEmployeeIds: [] }))}
                  className="text-sm font-black text-amber-700 bg-amber-50 border border-amber-200 px-3.5 py-2 rounded-xl hover:bg-amber-100 transition-all cursor-pointer flex items-center gap-1.5"
                  title="Clique para restaurar todos os contratados excluídos manualmente"
                >
                  <span>Restaurar {config.manuallyExcludedEmployeeIds.length} excluído(s)</span>
                </button>
              )}
            </div>

            {/* Segunda Linha de Filtros: Atuação, Departamento, Nome, Busca Textual e Ação Rápida p/ Grupo */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Filtro por Atuação */}
              <div className="min-w-[160px] flex-1 sm:flex-initial sm:w-48">
                <select
                  aria-label="Filtrar por atuação do favorecido"
                  value={jobRoleFilter}
                  onChange={e => setJobRoleFilter(e.target.value)}
                  className="w-full min-h-[40px] bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-700 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/10 shadow-sm cursor-pointer"
                >
                  <option value="">Todas as Atuações ({availableJobRoles.length})</option>
                  {availableJobRoles.map(role => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>

              {/* Filtro por Departamento */}
              <div className="min-w-[160px] flex-1 sm:flex-initial sm:w-44">
                <select
                  aria-label="Filtrar por departamento"
                  value={departmentFilter}
                  onChange={e => setDepartmentFilter(e.target.value)}
                  className="w-full min-h-[40px] bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-700 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/10 shadow-sm cursor-pointer"
                >
                  <option value="">Todos os Deptos ({availableDepartments.length})</option>
                  {availableDepartments.map(dep => (
                    <option key={dep} value={dep}>
                      {dep}
                    </option>
                  ))}
                </select>
              </div>

              {/* Dropdown Alfabético: Filtrar por Nome */}
              <div className="flex items-center gap-1 min-w-[190px] flex-1 sm:flex-initial sm:w-56">
                <select
                  aria-label="Filtrar por nome do favorecido"
                  value={selectedEmployeeIdFilter}
                  onChange={e => setSelectedEmployeeIdFilter(e.target.value)}
                  className="w-full min-h-[40px] bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-slate-700 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 shadow-sm cursor-pointer"
                >
                  <option value="">Filtrar por Nome ({availableCandidateNames.length})</option>
                  {availableCandidateNames.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                {selectedEmployeeIdFilter && (
                  <button
                    type="button"
                    onClick={() => setSelectedEmployeeIdFilter('')}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 cursor-pointer shrink-0"
                    title="Limpar filtro por nome selecionado"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Busca Textual por Nome / Responsável / Atuação */}
              <div className="relative flex-1 min-w-[210px]">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Buscar por nome, responsável ou atuação..."
                  className="w-full min-h-[40px] bg-white border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-sm text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 shadow-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    title="Limpar busca"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Atalho para habilitar Seleção Direta na Grade */}
              {!config.allowDedicatedGroups ? (
                <button
                  type="button"
                  onClick={() => setConfig(prev => ({ ...prev, allowDedicatedGroups: true }))}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-black shadow-sm transition-all cursor-pointer flex items-center gap-1.5 shrink-0 active:scale-95"
                  title="Ativar caixas de seleção na grade para destinar montante específico a um grupo de favorecidos"
                >
                  <Users size={15} />
                  <span>Selecionar p/ Grupo</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleToggleSelectAllVisibleForNewGroup}
                  disabled={selectableDisplayedIds.length === 0}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 disabled:opacity-40 text-teal-800 border border-teal-300 text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                  title="Marcar ou desmarcar todos os favorecidos filtrados visíveis para criar um grupo"
                >
                  <Check size={14} />
                  <span>
                    {selectableDisplayedIds.length > 0 && selectableDisplayedIds.every(id => selectedIdsForNewGroup.includes(id))
                      ? `Desmarcar visíveis (${selectableDisplayedIds.length})`
                      : `Marcar visíveis (${selectableDisplayedIds.length})`}
                  </span>
                </button>
              )}
            </div>

            {/* Barra Contextual de Seleção Direta na Grade */}
            {config.allowDedicatedGroups && selectedCandidatesSummary.count > 0 && (
              <div className="bg-teal-50 border-2 border-teal-300 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm animate-in fade-in">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                    <Users size={18} />
                  </div>
                  <div className="min-w-0">
                    <strong className="text-sm font-black text-teal-950 block">
                      {selectedCandidatesSummary.count} favorecido(s) selecionado(s) na grade
                    </strong>
                    <span className="text-xs font-semibold text-teal-800 block">
                      {selectedCandidatesSummary.eligibleInSelection} elegível(is) no ciclo · Origem sugerida: Camada {selectedCandidatesSummary.predominantCamada}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedIdsForNewGroup([])}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
                  >
                    Limpar Seleção
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenBatchLockModal('selection', 'selected_grid')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs sm:text-sm font-black uppercase tracking-wider shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
                  >
                    <Lock size={15} />
                    <span>Fixar Valor em Lote</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateDedicatedGroupFromSelection}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-black uppercase tracking-wider shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
                  >
                    <Plus size={16} />
                    <span>Destinar Montante &amp; Criar Grupo</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 4. GRADE ANALÍTICA DE CONTRATADOS */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-black uppercase tracking-wider text-slate-500">
                  {config.allowDedicatedGroups && (
                    <th className="py-3.5 px-3 text-center w-12">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos visíveis para grupo de montante específico"
                        disabled={selectableDisplayedIds.length === 0}
                        checked={
                          selectableDisplayedIds.length > 0 &&
                          selectableDisplayedIds.every(id => selectedIdsForNewGroup.includes(id))
                        }
                        onChange={handleToggleSelectAllVisibleForNewGroup}
                        className="w-4 h-4 rounded text-teal-600 border-slate-300 cursor-pointer"
                      />
                    </th>
                  )}
                  <th className="py-3.5 px-5">Favorecido</th>
                  <th className="py-3.5 px-4">Empresa / Regime</th>
                  <th className="py-3.5 px-4">Camada</th>
                  <th className="py-3.5 px-4">Início Contrato ➔ Desligamento</th>
                  <th className="py-3.5 px-4 text-center">Entregáveis / Desempenho</th>
                  <th className="py-3.5 px-4 text-center">Status Elegibilidade</th>
                  <th className="py-3.5 px-4 text-right">Rateio Nível (R$)</th>
                  <th className="py-3.5 px-4 text-right">+ Adicional (R$)</th>
                  <th className="py-3.5 px-5 text-right">Valor Total BPR (R$)</th>
                  <th className="py-3.5 px-4 text-right whitespace-nowrap">Histórico Período</th>
                  <th className="py-3.5 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedCandidates.length === 0 ? (
                  <tr>
                    <td colSpan={config.allowDedicatedGroups ? 12 : 11} className="py-12 px-6 text-center">
                      {isLoadingEmployees && employees.length === 0 ? (
                        <div className="inline-flex flex-col items-center gap-2 text-slate-600">
                          <RefreshCw size={22} className="animate-spin text-amber-500" />
                          <strong className="text-sm font-black">
                            Carregando base de favorecidos do Supabase...
                          </strong>
                        </div>
                      ) : loadError && employees.length === 0 ? (
                        <div className="max-w-lg mx-auto bg-rose-50 border border-rose-200 rounded-2xl p-5 text-rose-900 space-y-3">
                          <div className="flex items-center justify-center gap-2 font-black text-sm">
                            <AlertTriangle size={18} className="text-rose-600 shrink-0" />
                            <span>Falha ao conectar com o banco de dados (Supabase)</span>
                          </div>
                          <p className="text-xs text-rose-800 leading-relaxed">
                            Nenhum favorecido pôde ser carregado no momento ({loadError}). Verifique a disponibilidade da instância Supabase e clique abaixo para recarregar.
                          </p>
                          {onRetryLoad && (
                            <button
                              type="button"
                              onClick={onRetryLoad}
                              className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer active:scale-95"
                            >
                              <RefreshCw size={14} />
                              <span>Recarregar Base</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 font-bold text-base">
                          Nenhum favorecido encontrado com os filtros selecionados.
                        </span>
                      )}
                    </td>
                  </tr>
                ) : (
                  displayedCandidates.map(c => {
                    const isPJ = isCandidatePj(c);
                    const displayName = isPJ ? (c.corporateName || c.name) : c.name;
                    const respName = isPJ ? (c.responsibleName || c.name) : undefined;
                    const isExcluded = (config.manuallyExcludedEmployeeIds || []).includes(c.employeeId);
                    const isCheckedForGroup = selectedIdsForNewGroup.includes(c.employeeId);
                    const isSelectDisabled = isExcluded || Boolean(c.dedicatedGroupId);
                    const visualCamada = BprService.resolveCandidateVisualCamada(c);
                    const camadaBadgeColor = visualCamada === 'E' 
                      ? 'bg-blue-50 text-blue-700 border-blue-200' 
                      : visualCamada === 'T' 
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200' 
                      : visualCamada === 'O_PJ'
                      ? 'bg-teal-50 text-teal-700 border-teal-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                    return (
                      <tr key={c.employeeId} className={`transition-colors ${
                        isExcluded ? 'bg-rose-50/60 opacity-70' : isCheckedForGroup ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                      }`}>
                        {config.allowDedicatedGroups && (
                          <td className="py-3.5 px-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Selecionar ${displayName} para grupo de montante específico`}
                              disabled={isSelectDisabled}
                              checked={isCheckedForGroup}
                              onChange={() => handleToggleSelectForNewGroup(c.employeeId)}
                              title={
                                c.dedicatedGroupId
                                  ? `Já alocado em: ${c.dedicatedGroupName}`
                                  : isExcluded
                                    ? 'Favorecido excluído manualmente'
                                    : 'Selecionar para criar grupo de montante específico'
                              }
                              className="w-4 h-4 rounded text-teal-600 border-slate-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            />
                          </td>
                        )}
                        {/* Favorecido */}
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-slate-200 border border-slate-300 overflow-hidden shrink-0 flex items-center justify-center text-sm font-black text-slate-600">
                              {c.photoUrl ? (
                                <img src={c.photoUrl} alt="" className="w-full h-full object-cover" />
                              ) : (
                                c.name.slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div>
                              <strong className="text-slate-900 block truncate max-w-[220px] text-sm">{displayName}</strong>
                              {respName && respName !== displayName && (
                                <span className="text-xs text-amber-600 font-bold block">Resp: {respName}</span>
                              )}
                              <span className="text-xs text-slate-400 block">{c.jobRole} · {c.department}</span>
                            </div>
                          </div>
                        </td>

                        {/* Empresa / Vínculo */}
                        <td className="py-3.5 px-4">
                          <span className="font-bold text-slate-700 block text-sm">{c.company}</span>
                          <span className="text-xs text-slate-400">{c.linkType} {c.isOutsourced ? '(Terc.)' : ''}</span>
                        </td>

                        {/* Camada / Grupo Dedicado */}
                        <td className="py-3.5 px-4">
                          {c.dedicatedGroupId ? (
                            <div className="space-y-1">
                              <span
                                className="inline-flex items-center gap-1 text-xs font-black px-2.5 py-1 rounded-lg border bg-teal-50 text-teal-800 border-teal-300"
                                title={`Montante Específico Exclusivo — ${c.dedicatedGroupName} (${formatPctPtBr(c.dedicatedGroupSharePct)} do grupo). Não participa do rateio padrão da camada ${c.camada}.`}
                              >
                                <Users size={12} className="text-teal-600 shrink-0" />
                                <span className="truncate max-w-[150px]">{c.dedicatedGroupName}</span>
                              </span>
                              <span className="text-[10px] font-bold text-slate-400 block">
                                {c.isEligible
                                  ? `Origem: ${c.camada} · ${formatPctPtBr(c.dedicatedGroupSharePct)} do grupo`
                                  : `Origem: ${c.camada} · Inelegível na regra BPR`}
                              </span>
                            </div>
                          ) : (
                            <span className={`inline-block text-xs font-black px-2.5 py-1 rounded-lg border ${camadaBadgeColor}`}>
                              {visualCamada === 'O_PJ' ? 'O-PJ' : visualCamada === 'O_CLT' ? 'O-CLT' : visualCamada} — {c.camadaLabel}
                            </span>
                          )}
                        </td>

                        {/* Datas */}
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                          <span>{c.startDate ? formatDatePtBr(c.startDate) : '—'}</span>
                          <span className="text-slate-300 mx-1">➔</span>
                          <span className={c.realResignationDate ? 'text-rose-500 font-bold' : 'text-emerald-600'}>
                            {c.realResignationDate ? formatDatePtBr(c.realResignationDate) : 'Ativo'}
                          </span>
                        </td>

                        {/* Metas / Desempenho */}
                        <td className="py-3.5 px-4 text-center">
                          {c.monthlyAverageScore !== undefined ? (
                            <div className="space-y-0.5">
                              <span className={`inline-block text-xs font-black px-2.5 py-1 rounded-full border ${
                                c.performanceFactor === 1.0 
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : c.performanceFactor === 0.75
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-rose-50 text-rose-600 border-rose-200'
                              }`}>
                                {c.monthlyAverageScore}% ({c.performanceFactor * 100}%)
                              </span>
                              <span className="text-[11px] text-slate-400 block font-mono">
                                {c.performanceFactor === 1.0 ? '100% bônus' : c.performanceFactor === 0.75 ? '75% bônus' : 'Meta < 90%'}
                              </span>
                            </div>
                          ) : (
                            <span className="inline-block text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200">
                              100% (Padrão)
                            </span>
                          )}
                        </td>

                        {/* Status Elegibilidade */}
                        <td className="py-3.5 px-4 text-center">
                          {isExcluded ? (
                            <span className="inline-flex items-center gap-1 text-xs font-black text-rose-600 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full">
                              🚫 Excluído Manualmente
                            </span>
                          ) : c.isEligible ? (
                            <div className="space-y-0.5">
                              <span className={`inline-flex items-center gap-1 text-xs font-black px-2.5 py-1 rounded-full border ${
                                c.dedicatedGroupId
                                  ? 'text-teal-800 bg-teal-50 border-teal-200'
                                  : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              }`}>
                                <CheckCircle2 size={13} /> {c.dedicatedGroupId ? 'Grupo Exclusivo' : 'Elegível'} {c.isExceptionApplied ? '(Exceção)' : ''}
                              </span>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-xs font-black text-rose-600 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full">
                                <X size={13} /> Inelegível
                              </span>
                              <span className="text-[11px] text-slate-400 block truncate max-w-[180px]" title={c.ineligibilityReasons.join(', ')}>
                                {c.ineligibilityReasons[0] || 'Critérios não atendidos'}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Rateio Nível / Grupo (R$) */}
                        <td className="py-3.5 px-4 text-right">
                          <div className="space-y-1 flex flex-col items-end">
                            {c.isEligible ? (
                              <button
                                type="button"
                                onClick={() => handleOpenRateioEditModal(c)}
                                title="Clique para editar este valor rateado e escolher em quais camadas (E/T/O) a diferença será distribuída ou abatida"
                                className={`group inline-flex items-center justify-end gap-1.5 px-2 py-1 rounded-lg border transition-all cursor-pointer font-mono ${
                                  c.isRateioOverridden
                                    ? 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100'
                                    : c.dedicatedGroupId
                                      ? 'bg-transparent border-transparent hover:bg-teal-50 hover:border-teal-200 text-teal-800'
                                      : 'bg-transparent border-transparent hover:bg-slate-100 hover:border-slate-300 text-slate-700'
                                }`}
                              >
                                <span className="text-sm font-bold">
                                  {formatCurrency(c.rateioAmount ?? c.allocatedAmount)}
                                </span>
                                <Edit3 size={12} className={c.isRateioOverridden ? 'text-sky-600' : 'text-slate-400 group-hover:text-slate-700'} />
                              </button>
                            ) : (
                              <span className="text-sm font-bold font-mono block text-slate-300">
                                R$ 0,00
                              </span>
                            )}
                            {c.isEligible && (c.isValueLocked || c.isRateioOverridden) && (
                              <div className="flex flex-col items-end gap-0.5">
                                <span className={`text-[10px] font-bold font-mono ${c.isValueLocked ? 'text-amber-700' : 'text-sky-700'}`}>
                                  {c.isValueLocked
                                    ? `Fixado · Orig: ${formatCurrency(c.originalRateioAmount ?? 0)}`
                                    : `Orig: ${formatCurrency(c.originalRateioAmount ?? 0)} → ${(c.rateioOverrideTargetLayers || []).join('+')}`}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRateioOverride(c.employeeId)}
                                  className="text-[10px] font-black text-sky-600 hover:text-rose-600 underline cursor-pointer"
                                >
                                  {c.isValueLocked ? 'Destravar' : 'Restaurar padrão'}
                                </button>
                              </div>
                            )}
                            {c.isEligible && c.dedicatedGroupId ? (
                              <div className="space-y-0.5">
                                <span className="text-[11px] text-teal-700 block font-mono">
                                  Montante Específico ({formatPctPtBr(c.dedicatedGroupSharePct)})
                                </span>
                                {(c.dedicatedGroupEffectiveFactorPct ?? 100) < 100 && (
                                  <span
                                    className={`text-[10px] block font-mono font-bold ${
                                      (c.dedicatedGroupEffectiveFactorPct ?? 0) === 0 ? 'text-rose-700' : 'text-amber-700'
                                    }`}
                                  >
                                    Fator {c.dedicatedGroupScorePct ?? c.dedicatedGroupEffectiveFactorPct}% → {c.dedicatedGroupEffectiveFactorPct}% dir. · Base {formatCurrency(c.baseAmount)}
                                  </span>
                                )}
                                {(c.dedicatedGroupRedistributedBonus || 0) > 0 && (
                                  <span className="text-[10px] text-emerald-700 block font-mono font-bold">
                                    + {formatCurrency(c.dedicatedGroupRedistributedBonus || 0)} redist. fator
                                  </span>
                                )}
                              </div>
                            ) : c.isEligible && c.performanceFactor < 1.0 ? (
                              <span className="text-[11px] text-amber-600 block font-mono">
                                Base: {formatCurrency(c.baseAmount)} (75%)
                              </span>
                            ) : null}
                          </div>
                        </td>

                        {/* + Adicional (R$) + Motivo/Observação */}
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="inline-flex items-center justify-end gap-1">
                              <div className="relative">
                                <span className={`absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold ${
                                  !c.isEligible
                                    ? 'text-slate-300'
                                    : (config.additionalAmounts?.[c.employeeId] || 0) > 0
                                      ? 'text-amber-700'
                                      : 'text-slate-400'
                                }`}>
                                  R$
                                </span>
                                <input
                                  type="number"
                                  min="0"
                                  step="100"
                                  disabled={!c.isEligible}
                                  aria-label={`Valor adicional BPR para ${displayName}`}
                                  placeholder="0,00"
                                  value={c.isEligible && (config.additionalAmounts?.[c.employeeId] || 0) > 0 ? config.additionalAmounts?.[c.employeeId] : ''}
                                  onChange={e => handleAdditionalAmountChange(c.employeeId, e.target.value)}
                                  className={`w-28 min-h-[38px] pl-7 pr-2 py-1 text-right text-xs font-black font-mono rounded-lg border outline-none transition-all ${
                                    !c.isEligible
                                      ? 'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed'
                                      : (config.additionalAmounts?.[c.employeeId] || 0) > 0
                                        ? 'bg-amber-50 border-amber-300 text-amber-800 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15'
                                        : 'bg-white border-slate-200 text-slate-700 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15'
                                  }`}
                                />
                              </div>
                              {c.isEligible && (config.additionalAmounts?.[c.employeeId] || 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleAdditionalAmountChange(c.employeeId, '0')}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                                  title="Zerar adicional e observação deste favorecido"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>

                            {c.isEligible && (config.additionalAmounts?.[c.employeeId] || 0) > 0 && (
                              <input
                                type="text"
                                maxLength={120}
                                aria-label={`Motivo do valor adicional para ${displayName}`}
                                placeholder="Motivo (ex: Entrega Projeto X)"
                                value={config.additionalReasons?.[c.employeeId] || ''}
                                onChange={e => handleAdditionalReasonChange(c.employeeId, e.target.value)}
                                title={config.additionalReasons?.[c.employeeId] || 'Informe uma observação ou justificativa curta para auditoria'}
                                className="w-40 min-h-[30px] px-2 py-1 text-[11px] font-medium bg-white border border-amber-200 rounded-md text-slate-700 placeholder:text-slate-400 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15"
                              />
                            )}
                          </div>
                        </td>

                        {/* Valor Total BPR */}
                        <td className="py-3.5 px-5 text-right">
                          <div className="space-y-1 flex flex-col items-end">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span className={`text-base font-black font-mono ${
                                c.isEligible ? (c.isValueLocked ? 'text-amber-700' : 'text-emerald-600') : 'text-slate-300'
                              }`}>
                                {c.isEligible ? formatCurrency(c.allocatedAmount) : 'R$ 0,00'}
                              </span>
                              {c.isEligible && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleLockCandidateValue(c)}
                                  title={c.isValueLocked
                                    ? 'Valor travado (imune a novas redistribuições). Clique para destravar.'
                                    : 'Fixar este valor para que novas distribuições não o alterem'}
                                  aria-label={c.isValueLocked ? `Destravar valor de ${displayName}` : `Fixar valor de ${displayName}`}
                                  className={`min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-lg border inline-flex items-center justify-center gap-1 transition-all cursor-pointer text-[10px] font-black ${
                                    c.isValueLocked
                                      ? 'bg-amber-100 border-amber-400 text-amber-900 hover:bg-amber-200'
                                      : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-amber-700 hover:border-amber-300 hover:bg-amber-50'
                                  }`}
                                >
                                  {c.isValueLocked ? <Lock size={12} /> : <Unlock size={12} />}
                                  {c.isValueLocked && <span>Fixado</span>}
                                </button>
                              )}
                            </div>
                            {c.isEligible && (c.additionalAmount || 0) > 0 && (
                              <div className="flex flex-col items-end gap-0.5">
                                <span
                                  title={c.additionalReason ? `Justificativa: ${c.additionalReason}` : 'Valor adicional individual'}
                                  className="inline-block text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-mono cursor-help"
                                >
                                  + {formatCurrency(c.additionalAmount || 0)} Adic.
                                </span>
                                {c.additionalReason && (
                                  <span
                                    title={c.additionalReason}
                                    className="text-[10px] text-amber-700/80 font-medium truncate max-w-[145px] block"
                                  >
                                    {c.additionalReason}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Histórico Financeiro no Período de Apuração (3 linhas: Montante, Média e % BPR) */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {(c.periodMonthsCount || 0) > 0 && (c.periodReceivedTotal || 0) > 0 ? (
                            <div
                              className="space-y-0.5 font-mono"
                              title={`Histórico People (${c.periodMonthsCount} comp. no período ${formatDatePtBr(config.periodStartDate)} a ${formatDatePtBr(config.periodEndDate)}): Montante ${formatCurrency(c.periodReceivedTotal || 0)} | Média ${formatCurrency(c.periodReceivedAverage || 0)} | BPR equivale a ${formatPctPtBr(c.bprVsAveragePct)} da média e ${formatPctPtBr(c.bprVsTotalPct)} do montante`}
                            >
                              <div className="text-xs font-black text-slate-800">
                                <span className="font-sans font-bold text-[10px] text-slate-400 mr-1">Mont.:</span>
                                {formatCurrency(c.periodReceivedTotal || 0)}
                              </div>
                              <div className="text-[11px] font-bold text-slate-600">
                                <span className="font-sans font-semibold text-[10px] text-slate-400 mr-1">
                                  Média ({c.periodMonthsCount}m):
                                </span>
                                {formatCurrency(c.periodReceivedAverage || 0)}
                              </div>
                              <div className={`text-[10px] font-black px-1.5 py-0.5 rounded inline-block border ${
                                c.isEligible
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : 'bg-slate-50 text-slate-400 border-slate-200'
                              }`}>
                                BPR: {formatPctPtBr(c.bprVsAveragePct)} méd. · {formatPctPtBr(c.bprVsTotalPct)} mont.
                              </div>
                            </div>
                          ) : (
                            <span
                              className="text-[11px] font-medium text-slate-400 italic"
                              title={`Nenhum lançamento encontrado no custo histórico do People entre ${formatDatePtBr(config.periodStartDate)} e ${formatDatePtBr(config.periodEndDate)}`}
                            >
                              Sem histórico no período
                            </span>
                          )}
                        </td>

                        {/* Ação de Exclusão / Restauração Manual */}
                        <td className="py-3.5 px-4 text-center">
                          {isExcluded ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConfig(prev => ({
                                  ...prev,
                                  manuallyExcludedEmployeeIds: (prev.manuallyExcludedEmployeeIds || []).filter(id => id !== c.employeeId)
                                }));
                              }}
                              className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold transition-all cursor-pointer"
                              title="Restaurar este contratado à relação do BPR"
                            >
                              Restaurar
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfig(prev => ({
                                  ...prev,
                                  manuallyExcludedEmployeeIds: [...(prev.manuallyExcludedEmployeeIds || []), c.employeeId]
                                }));
                              }}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 hover:border-rose-200 rounded-lg text-xs font-bold transition-all cursor-pointer"
                              title="Excluir este contratado da relação e rateio do BPR"
                            >
                              Excluir
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        </div>

        {/* ── FOOTER COM TOTAIS CONSOLIDADOS ── */}
        <footer className="px-6 sm:px-10 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4 shrink-0 shadow-[0_-1px_0_0_rgba(0,0,0,0.05)]">
          <div className="flex flex-wrap items-center gap-4 sm:gap-8">
            <div>
              <span className="text-xs font-bold text-slate-400 uppercase block tracking-wider">Total Elegíveis:</span>
              <strong className="text-base font-black text-emerald-600">
                {summary.totalEligible} contratados
              </strong>
            </div>

            {(summary.dedicatedGroupsAllocatedTotal || 0) > 0 && (
              <div>
                <span className="text-xs font-bold text-teal-600 uppercase block tracking-wider">Grupos Específicos:</span>
                <strong className="text-base font-black text-teal-700 font-mono">
                  {formatCurrency(summary.dedicatedGroupsAllocatedTotal || 0)}
                </strong>
                <span className="text-[11px] font-bold text-teal-600/80 ml-1">
                  ({summary.dedicatedMembersCount || 0}p)
                </span>
              </div>
            )}

            {totalAdditionalAmount > 0 && (
              <>
                <div>
                  <span className="text-xs font-bold text-slate-400 uppercase block tracking-wider">Rateio Níveis:</span>
                  <strong className="text-base font-black text-slate-700 font-mono">
                    {formatCurrency(summary.netPoolForLayers || 0)}
                  </strong>
                </div>

                <div>
                  <span className={`text-xs font-bold uppercase block tracking-wider ${
                    config.additionalDeductionSource === 'extra_bonus' ? 'text-emerald-600' : 'text-amber-600'
                  }`}>
                    {config.additionalDeductionSource === 'extra_bonus' ? '+ Acréscimo Bônus:' : '+ Adicionais:'}
                  </span>
                  <strong className={`text-base font-black font-mono ${
                    config.additionalDeductionSource === 'extra_bonus' ? 'text-emerald-700' : 'text-amber-700'
                  }`}>
                    {formatCurrency(totalAdditionalAmount)}
                  </strong>
                </div>
              </>
            )}

            <div>
              <span className="text-xs font-bold text-slate-400 uppercase block tracking-wider">Total Rateado:</span>
              <strong className="text-base font-black text-slate-900 font-mono">
                {formatCurrency(summary.totalDistributedAmount)}
              </strong>
            </div>

            {summary.residualAmount > 0 && (
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase block tracking-wider">Resíduo (Sem Membros/Ajustes):</span>
                <strong className="text-base font-black text-amber-600 font-mono">
                  {formatCurrency(summary.residualAmount)}
                </strong>
              </div>
            )}

            {(summary.overallRelativeWeight?.eligibleWithHistoryCount || 0) > 0 && (
              <div className="border-t sm:border-t-0 sm:border-l border-slate-200 pt-2 sm:pt-0 sm:pl-5">
                <span className="text-[10px] font-black text-sky-700 uppercase block tracking-wider mb-1">
                  Peso BPR (% Média Mensal por Camada):
                </span>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <span
                    className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-black"
                    title={`Estratégico (E): ${summary.layers.E.eligibleWithHistoryCount || 0} de ${summary.layers.E.eligibleCount} elegíveis com histórico`}
                  >
                    E: {(summary.layers.E.eligibleWithHistoryCount || 0) > 0 ? `${formatPctPtBr(summary.layers.E.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(summary.layers.E.bprMultipleOfMonthlyAvg)})` : '—'}
                  </span>
                  <span
                    className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300 font-black"
                    title={`Tático (T): ${summary.layers.T.eligibleWithHistoryCount || 0} de ${summary.layers.T.eligibleCount} elegíveis com histórico`}
                  >
                    T: {(summary.layers.T.eligibleWithHistoryCount || 0) > 0 ? `${formatPctPtBr(summary.layers.T.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(summary.layers.T.bprMultipleOfMonthlyAvg)})` : '—'}
                  </span>
                  <span
                    className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-black"
                    title={`Operacional (O): ${summary.layers.O.eligibleWithHistoryCount || 0} de ${summary.layers.O.eligibleCount} elegíveis com histórico`}
                  >
                    O: {(summary.layers.O.eligibleWithHistoryCount || 0) > 0 ? `${formatPctPtBr(summary.layers.O.bprVsMonthlyAvgPct)} (${formatMultiplePtBr(summary.layers.O.bprMultipleOfMonthlyAvg)})` : '—'}
                  </span>
                  <span
                    className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 font-black"
                    title={`Geral: ${summary.overallRelativeWeight?.eligibleWithHistoryCount || 0} de ${summary.totalEligible} elegíveis com histórico (${formatPctPtBr(summary.overallRelativeWeight?.bprVsPeriodTotalPct)} do montante do período)`}
                  >
                    Geral: {formatPctPtBr(summary.overallRelativeWeight?.bprVsMonthlyAvgPct)} ({formatMultiplePtBr(summary.overallRelativeWeight?.bprMultipleOfMonthlyAvg)})
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleOpenExportOptionsModal()}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black transition-all cursor-pointer flex items-center gap-2 text-sm shadow-sm active:scale-95"
                title="Personalizar quais favorecidos, níveis e empresas constarão no PDF"
              >
                <Download size={16} />
                <span>Exportar PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenExportOptionsModal()}
                className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5 text-sm"
                title="Personalizar e abrir relatório formatado para impressão física ou salvar como PDF"
              >
                <Printer size={16} />
                <span className="hidden sm:inline">Imprimir</span>
              </button>
            </div>

            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-white font-black rounded-xl uppercase tracking-wider transition-all cursor-pointer active:scale-95 shadow-md shadow-amber-500/20 text-sm"
            >
              Concluir &amp; Fechar
            </button>
          </div>
        </footer>

      </div>

      {/* ── MODAL DE EXCEÇÃO DE GLOSADOS ── */}
      {isGlosadosModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-xl w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase">Contratados com Glosa no Período</h3>
                <p className="text-sm text-slate-500">Selecione quem fará jus excepcionalmente ao BPR</p>
              </div>
              <button onClick={() => setIsGlosadosModalOpen(false)} className="text-slate-400 hover:text-slate-700 text-lg leading-none">✕</button>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1 pr-1 divide-y divide-slate-100">
              {summary.glosadosCandidates.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-sm">Nenhum contratado com glosa registrado no período.</div>
              ) : (
                summary.glosadosCandidates.map(g => {
                  const isChecked = config.selectedGlosadosExceptions.includes(g.employeeId);
                  return (
                    <label key={g.employeeId} className="flex items-center justify-between p-2.5 hover:bg-slate-50 rounded-xl cursor-pointer">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={e => {
                            const newIds = e.target.checked
                              ? [...config.selectedGlosadosExceptions, g.employeeId]
                              : config.selectedGlosadosExceptions.filter(id => id !== g.employeeId);
                            setConfig(prev => ({ ...prev, selectedGlosadosExceptions: newIds }));
                          }}
                          className="w-4 h-4 rounded text-amber-500 border-slate-300"
                        />
                        <div>
                          <strong className="text-sm text-slate-900 block">{g.corporateName || g.name}</strong>
                          <span className="text-xs text-amber-600 block">{g.glosaDetails || 'Glosa registrada'}</span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-400">{g.company} · {g.linkType}</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfig(prev => ({
                  ...prev,
                  selectedGlosadosExceptions: summary.glosadosCandidates.map(g => g.employeeId)
                }))}
                className="text-sm text-amber-600 font-bold hover:underline"
              >
                Marcar Todos
              </button>
              <button
                type="button"
                onClick={() => setIsGlosadosModalOpen(false)}
                className="px-5 py-2 bg-amber-500 text-white rounded-xl font-bold text-sm uppercase"
              >
                Concluir Seleção
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE EXCEÇÃO DE INATIVOS NA DATA DE PGTO ── */}
      {isInativosModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-xl w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase">Inativos entre o Fim do Ciclo e a Data de Pagamento</h3>
                <p className="text-sm text-slate-500">
                  Exibe apenas contratados que cumpriram 100% do período ({formatDatePtBr(config.periodStartDate)} a {formatDatePtBr(config.periodEndDate)}) e saíram antes do pagamento ({formatDatePtBr(config.paymentDate)})
                </p>
              </div>
              <button onClick={() => setIsInativosModalOpen(false)} className="text-slate-400 hover:text-slate-700 text-lg leading-none">✕</button>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1 pr-1 divide-y divide-slate-100">
              {summary.inativosCandidates.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-sm">
                  Nenhum contratado cumpriu o ciclo integral e teve desligamento no intervalo pós-ciclo até a data de pagamento.
                </div>
              ) : (
                summary.inativosCandidates.map(i => {
                  const isChecked = config.selectedInativosExceptions.includes(i.employeeId);
                  return (
                    <label key={i.employeeId} className="flex items-center justify-between p-2.5 hover:bg-slate-50 rounded-xl cursor-pointer">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={e => {
                            const newIds = e.target.checked
                              ? [...config.selectedInativosExceptions, i.employeeId]
                              : config.selectedInativosExceptions.filter(id => id !== i.employeeId);
                            setConfig(prev => ({ ...prev, selectedInativosExceptions: newIds }));
                          }}
                          className="w-4 h-4 rounded text-amber-500 border-slate-300"
                        />
                        <div>
                          <strong className="text-sm text-slate-900 block">{i.corporateName || i.name}</strong>
                          <span className="text-xs text-rose-500 block">
                            Desligado em: {i.realResignationDate ? formatDatePtBr(i.realResignationDate) : 'Desligamento pós-ciclo'}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-400">{i.company} · {i.camadaLabel}</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfig(prev => ({
                  ...prev,
                  selectedInativosExceptions: summary.inativosCandidates.map(i => i.employeeId)
                }))}
                className="text-sm text-amber-600 font-bold hover:underline"
              >
                Marcar Todos
              </button>
              <button
                type="button"
                onClick={() => setIsInativosModalOpen(false)}
                className="px-5 py-2 bg-amber-500 text-white rounded-xl font-bold text-sm uppercase"
              >
                Concluir Seleção
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE IMPORTAÇÃO DE REGRAS VIA DOCUMENTO ── */}
      {isDocImportModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-lg w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <FileUp size={18} className="text-amber-500" />
                <h3 className="text-base font-black text-slate-900 uppercase">Importar Regras de Regulamento</h3>
              </div>
              <button onClick={() => setIsDocImportModalOpen(false)} className="text-slate-400 hover:text-slate-700 text-lg leading-none">✕</button>
            </div>

            <p className="text-sm text-slate-500">
              Cole o texto da ata, comunicado ou regulamento do BPR. O sistema extrairá automaticamente o montante total, o ciclo e os percentuais por Camada e apresentará um comparativo antes de aplicar.
            </p>

            <textarea
              rows={6}
              value={docImportText}
              onChange={e => setDocImportText(e.target.value)}
              placeholder="Exemplo: Fica aprovada a distribuição do BPR referente ao 2º semestre no montante total de R$ 150.000,00, sendo 30% para o Estratégico, 30% para o Tático, 20% para o Operacional - PJ e 20% para o Operacional - CLT..."
              className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-sm text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 font-sans"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsDocImportModalOpen(false)}
                className="px-4 py-2.5 bg-slate-100 text-slate-600 rounded-xl text-sm font-bold hover:bg-slate-200 transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handlePreviewImportedText}
                className="px-4 py-2.5 bg-amber-500 text-white rounded-xl text-sm font-black uppercase flex items-center gap-1.5 cursor-pointer hover:bg-amber-400 transition-all"
              >
                <Sparkles size={15} />
                <span>Interpretar &amp; Revisar Alterações</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL COMPARATIVO / DIFF DE REGRAS IMPORTADAS ── */}
      {isConfirmPatchOpen && importedPatch && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-md animate-in fade-in">
          <div className="bg-white border border-amber-200 rounded-3xl p-6 max-w-2xl w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center font-black">
                  <Sparkles size={17} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase">Revisão de Alterações Detectadas</h3>
                  <p className="text-sm text-slate-500">Confirme os parâmetros extraídos do regulamento antes de aplicá-los ao sistema</p>
                </div>
              </div>
              <button onClick={() => setIsConfirmPatchOpen(false)} className="text-slate-400 hover:text-slate-700 text-lg leading-none">✕</button>
            </div>

            {/* Tabela de Diff Comparativo Lado a Lado */}
            <div className="rounded-2xl border border-slate-200 overflow-hidden text-sm">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-black uppercase text-slate-500">
                    <th className="py-3 px-4">Parâmetro</th>
                    <th className="py-3 px-4 text-slate-500">Configuração Atual</th>
                    <th className="py-3 px-4 text-amber-600">Novo Valor Detectado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {/* Montante Total */}
                  <tr>
                    <td className="py-3 px-4 font-bold text-slate-700">Montante Total (R$)</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{formatCurrency(config.totalPoolAmount)}</td>
                    <td className="py-3 px-4 font-mono font-black text-emerald-600">
                      {importedPatch.totalPoolAmount !== undefined ? formatCurrency(importedPatch.totalPoolAmount) : 'Sem alteração'}
                    </td>
                  </tr>

                  {/* Ciclo */}
                  <tr>
                    <td className="py-3 px-4 font-bold text-slate-700">Ciclo Semestral</td>
                    <td className="py-3 px-4 text-slate-500">{config.cycle === 'ciclo_1' ? 'Ciclo 1 (Pago até Março)' : config.cycle === 'ciclo_2' ? 'Ciclo 2 (Pago até Setembro)' : 'Customizado'}</td>
                    <td className="py-3 px-4 font-bold text-amber-700">
                      {importedPatch.cycle ? (importedPatch.cycle === 'ciclo_1' ? 'Ciclo 1 (Pago até Março)' : importedPatch.cycle === 'ciclo_2' ? 'Ciclo 2 (Pago até Setembro)' : 'Customizado') : 'Sem alteração'}
                    </td>
                  </tr>

                  {/* Período Eletivo */}
                  <tr>
                    <td className="py-3 px-4 font-bold text-slate-700">Período Eletivo</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{formatDatePtBr(config.periodStartDate)} a {formatDatePtBr(config.periodEndDate)}</td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-800">
                      {importedPatch.periodStartDate ? `${formatDatePtBr(importedPatch.periodStartDate)} a ${formatDatePtBr(importedPatch.periodEndDate)}` : 'Sem alteração'}
                    </td>
                  </tr>

                  {/* Splits das Camadas */}
                  <tr>
                    <td className="py-3 px-4 font-bold text-slate-700">Alíquotas por Camada</td>
                    <td className="py-3 px-4 font-mono text-slate-500">
                      E: {formatSplitPct(config.tierSplits.E)} | T: {formatSplitPct(config.tierSplits.T)} | O: {formatSplitPct(config.tierSplits.O)}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-amber-700">
                      {importedPatch.tierSplits ? `E: ${formatSplitPct(importedPatch.tierSplits.E)} | T: ${formatSplitPct(importedPatch.tierSplits.T)} | O: ${formatSplitPct(importedPatch.tierSplits.O)}` : 'Sem alteração'}
                    </td>
                  </tr>

                  {/* Glosas */}
                  <tr>
                    <td className="py-3 px-4 font-bold text-slate-700">Exceção de Glosados</td>
                    <td className="py-3 px-4 text-slate-500">{config.allowGlosados ? 'Permitir seleção' : 'Desclassificado por padrão'}</td>
                    <td className="py-3 px-4 font-bold text-slate-800">
                      {importedPatch.allowGlosados !== undefined ? (importedPatch.allowGlosados ? 'Permitir seleção' : 'Desclassificado por padrão') : 'Sem alteração'}
                    </td>
                  </tr>

                  {/* Inativos */}
                  <tr>
                    <td className="py-3 px-4 font-bold text-slate-700">Exceção de Inativos pós-ciclo</td>
                    <td className="py-3 px-4 text-slate-500">{config.allowInativos ? 'Permitir seleção' : 'Desclassificado por padrão'}</td>
                    <td className="py-3 px-4 font-bold text-slate-800">
                      {importedPatch.allowInativos !== undefined ? (importedPatch.allowInativos ? 'Permitir seleção' : 'Desclassificado por padrão') : 'Sem alteração'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsConfirmPatchOpen(false)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-sm font-bold transition-all cursor-pointer"
              >
                ❌ Descartar Alterações
              </button>

              <button
                type="button"
                onClick={handleConfirmApplyPatch}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-black uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-emerald-700/20 transition-all cursor-pointer active:scale-95"
              >
                <CheckCircle2 size={16} />
                <span>✅ Confirmar &amp; Aplicar Novas Regras</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: SALVAR CENÁRIO DE APURAÇÃO ── */}
      {isSaveScenarioModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 max-w-2xl w-full space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
                  <Save size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                    {editingScenario ? 'Atualizar ou Clonar Cenário de BPR' : 'Salvar Cenário de BPR'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {editingScenario
                      ? 'Escolha atualizar o estudo salvo originalmente ou gravar como um novo cenário paralelo'
                      : 'Grave os critérios, parâmetros e o snapshot desta apuração para consulta e impressão futura'}
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setIsSaveScenarioModalOpen(false)} 
                className="text-slate-400 hover:text-slate-700 text-xl font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              {/* Modo de Salvamento quando há cenário em edição */}
              {editingScenario && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSaveScenarioUpdateExisting(true)}
                    className={`min-h-[46px] p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      saveScenarioUpdateExisting
                        ? 'bg-sky-50 border-sky-400 text-sky-900 ring-2 ring-sky-500/15'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <strong className="text-xs font-black block">Atualizar este cenário</strong>
                    <span className="text-[10.5px] text-slate-500 block truncate">Sobrescreve &quot;{editingScenario.name}&quot;</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaveScenarioUpdateExisting(false)}
                    className={`min-h-[46px] p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      !saveScenarioUpdateExisting
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900 ring-2 ring-emerald-500/15'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <strong className="text-xs font-black block">Salvar como novo estudo</strong>
                    <span className="text-[10.5px] text-slate-500 block">Mantém o original intacto</span>
                  </button>
                </div>
              )}

              {/* Nome do Cenário */}
              <div>
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                  Nome do Cenário / Estudo <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={scenarioNameInput}
                  onChange={e => setScenarioNameInput(e.target.value)}
                  placeholder="Ex: Cenário Base C1 2026 - Versão Diretoria"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10"
                />
              </div>

              {/* Data do Estudo */}
              <div>
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                  Data de Realização do Estudo <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  value={studyDateInput}
                  onChange={e => setStudyDateInput(e.target.value)}
                  className="w-full sm:w-60 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold text-slate-900 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10"
                />
              </div>

              {/* Critérios e Premissas Adotadas */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Critérios &amp; Premissas Adotadas
                  </label>
                  <button
                    type="button"
                    onClick={() => setCriteriaDescriptionInput(generateCurrentCriteriaSummary())}
                    className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                  >
                    Auto-preencher dos filtros ativos
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={criteriaDescriptionInput}
                  onChange={e => setCriteriaDescriptionInput(e.target.value)}
                  placeholder="Descreva as premissas, justificativas e critérios de corte aplicados neste estudo..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-800 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10 resize-none"
                />
              </div>

              {/* Opção de Marcar como Referência Oficial do Ciclo */}
              <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-amber-200 bg-amber-50/70 hover:bg-amber-50 cursor-pointer transition-colors min-h-[44px]">
                <input
                  type="checkbox"
                  checked={saveAsBaselineInput}
                  onChange={e => setSaveAsBaselineInput(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-amber-300 cursor-pointer shrink-0"
                />
                <div className="min-w-0">
                  <span className="text-xs font-black text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Star size={13} className="fill-amber-500 text-amber-600 shrink-0" />
                    <span>Definir como Referência Oficial deste ciclo</span>
                  </span>
                  <span className="text-[11px] text-amber-800/80 block mt-0.5">
                    Este cenário será pré-selecionado automaticamente como base ao abrir comparativos futuros de {BprService.resolveReferenceSemesterLabel(config, 'short')} / {config.year}.
                  </span>
                </div>
              </label>

              {/* Resumo do Snapshot que será Congelado */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2 text-xs">
                <span className="font-bold text-slate-500 uppercase tracking-wider block">Valores que serão congelados neste snapshot:</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Montante Total</span>
                    <strong className="text-emerald-700 font-bold text-sm">{formatCurrency(summary.totalPoolAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Total Rateado</span>
                    <strong className="text-slate-800 font-bold text-sm">{formatCurrency(summary.totalDistributedAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Elegíveis</span>
                    <strong className="text-slate-800 font-bold text-sm">{summary.totalEligible} de {summary.totalCandidates}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Resíduo</span>
                    <strong className="text-amber-700 font-bold text-sm">{formatCurrency(summary.residualAmount)}</strong>
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-slate-500 uppercase">Participação Real (E / T / O):</span>
                  <span className="font-mono font-black text-slate-800">
                    E {formatSplitPct(summary.layers.E.allocatedPercentage)} · T {formatSplitPct(summary.layers.T.allocatedPercentage)} · O {formatSplitPct(summary.layers.O.allocatedPercentage)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsSaveScenarioModalOpen(false)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-sm font-bold transition-all cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmSaveScenario}
                disabled={isSavingScenario || !scenarioNameInput.trim()}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-sm font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-indigo-600/20 transition-all cursor-pointer active:scale-95"
              >
                <Save size={16} />
                <span>{isSavingScenario ? 'Salvando...' : (editingScenario && saveScenarioUpdateExisting ? 'Atualizar Cenário Salvo' : 'Salvar Estudo')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: CENTRAL DE CENÁRIOS SALVOS & BUSCA ── */}
      {isSavedScenariosModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-950/50 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Cabeçalho */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black shadow-md shadow-amber-500/20">
                  <FolderArchive size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-tight">
                      Central de Cenários e Estudos de BPR
                    </h3>
                    <span className="bg-amber-100 text-amber-800 text-[11px] font-black px-2 py-0.5 rounded-full">
                      {savedScenarios.length} {savedScenarios.length === 1 ? 'cenário salvo' : 'cenários salvos'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Pesquise, imprima ou compare relatórios históricos de apuração a qualquer momento
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setIsSavedScenariosModalOpen(false)} 
                className="text-slate-400 hover:text-slate-700 text-2xl font-bold p-1 leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Barra de Pesquisa e Ferramentas de Comparação */}
            <div className="p-4 sm:p-5 border-b border-slate-100 bg-white space-y-3 shrink-0">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={scenarioSearchQuery}
                    onChange={e => setScenarioSearchQuery(e.target.value)}
                    placeholder="Pesquisar estudos por nome, data, critérios, ciclo ou ano..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                  />
                  {scenarioSearchQuery && (
                    <button 
                      type="button"
                      onClick={() => setScenarioSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 font-bold"
                    >
                      Limpar
                    </button>
                  )}
                </div>

                {/* Botão de Ação do Comparador quando há seleção */}
                {selectedScenarioIdsForCompare.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCompareModalOpen(true)}
                      className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-indigo-600/20 transition-all cursor-pointer active:scale-95"
                    >
                      <Scale size={16} />
                      <span>Comparar ({selectedScenarioIdsForCompare.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedScenarioIdsForCompare([]);
                        setReferenceScenarioId(null);
                      }}
                      className="px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      Desmarcar
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Lista Scrollável de Cenários */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50">
              {filteredSavedScenarios.length === 0 ? (
                <div className="py-16 text-center space-y-3 bg-white rounded-3xl border border-dashed border-slate-200 p-6">
                  <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto">
                    <FolderArchive size={28} />
                  </div>
                  <h4 className="text-base font-bold text-slate-800">
                    {savedScenarios.length === 0 ? 'Nenhum cenário salvo ainda' : 'Nenhum estudo corresponde à busca'}
                  </h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {savedScenarios.length === 0 
                      ? 'Configure os parâmetros do rateio no cockpit e clique em "Salvar Cenário" para gravar versões históricas com critérios e data do estudo.'
                      : 'Tente utilizar outros termos na barra de pesquisa acima.'}
                  </p>
                </div>
              ) : (
                filteredSavedScenarios.map(scenario => {
                  const isSelectedForCompare = selectedScenarioIdsForCompare.includes(scenario.id);
                  const isRefScenario = isSelectedForCompare && effectiveReferenceScenarioId === scenario.id;
                  const cycleName = BprService.resolveReferenceSemesterLabel(scenario.config, 'long');
                  const realDist = BprService.computeRealLayerDistribution(scenario.candidatesSnapshot, scenario.summary?.layers);
                  const isUpdatingBaseline = updatingBaselineId === scenario.id;

                  return (
                    <div 
                      key={scenario.id}
                      className={`bg-white border rounded-2xl p-4 sm:p-5 shadow-sm transition-all space-y-3 ${
                        scenario.isBaseline
                          ? 'border-amber-400 ring-2 ring-amber-400/20'
                          : isRefScenario
                            ? 'border-amber-300 ring-2 ring-amber-300/20'
                            : isSelectedForCompare
                              ? 'border-indigo-400 ring-2 ring-indigo-500/10'
                              : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {/* Linha Superior: Checkbox + Título + Badges */}
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="flex flex-col gap-1.5 mt-0.5 shrink-0">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isSelectedForCompare}
                                onChange={() => handleToggleSelectScenarioForCompare(scenario.id)}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer"
                              />
                              <span className="text-[11px] font-bold text-slate-500 uppercase select-none">Comparar</span>
                            </label>

                            <button
                              type="button"
                              onClick={() => handleMarkScenarioAsReference(scenario.id)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer min-h-[28px] ${
                                isRefScenario
                                  ? 'bg-amber-100 text-amber-900 border-amber-400 shadow-xs'
                                  : 'bg-slate-50 hover:bg-amber-50 text-slate-500 hover:text-amber-800 border-slate-200 hover:border-amber-300'
                              }`}
                              title="Marcar este cenário como referência ativa no comparativo"
                            >
                              <Star size={11} className={isRefScenario ? 'fill-amber-500 text-amber-600' : 'text-slate-400'} />
                              <span>{isRefScenario ? 'Ref. Ativa' : 'Comparar Ref.'}</span>
                            </button>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-base font-black text-slate-900 leading-snug break-words whitespace-normal">
                                {scenario.name}
                              </h4>
                              {scenario.isBaseline && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black uppercase tracking-wider shadow-xs">
                                  <Star size={10} className="fill-white text-white" />
                                  <span>Referência Oficial ({BprService.resolveReferenceSemesterLabel(scenario.config, 'short')}/{scenario.config.year})</span>
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold px-2 py-0.5 rounded-md">
                                <Calendar size={12} />
                                Data do Estudo: {scenario.studyDate ? formatDatePtBr(scenario.studyDate) : '-'}
                              </span>
                              <span className="bg-slate-100 text-slate-700 text-[11px] font-bold px-2 py-0.5 rounded-md">
                                {cycleName} / {scenario.config.year}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                Gravado em: {new Date(scenario.createdAt).toLocaleDateString('pt-BR')} às {new Date(scenario.createdAt).toLocaleTimeString('pt-BR')}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Botões Rápidos de Baseline Oficial, Impressão, Download e Ação */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isUpdatingBaseline}
                            onClick={() => handleToggleScenarioBaseline(scenario)}
                            className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition-all shadow-xs active:scale-95 cursor-pointer min-h-[32px] border ${
                              scenario.isBaseline
                                ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600'
                                : 'bg-white hover:bg-amber-50 text-slate-600 hover:text-amber-800 border-slate-200 hover:border-amber-300'
                            }`}
                            title={scenario.isBaseline ? 'Remover marcação de Referência Oficial deste ciclo' : 'Fixar como Referência Oficial deste ciclo para pré-seleção automática nos comparativos'}
                          >
                            <Star size={13} className={scenario.isBaseline ? 'fill-white text-white' : 'text-amber-500'} />
                            <span>{scenario.isBaseline ? 'Ref. Oficial' : 'Fixar Ref. Oficial'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStartEditSavedScenario(scenario)}
                            className="flex items-center gap-1 px-3 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl text-xs font-black transition-all shadow-xs active:scale-95 cursor-pointer"
                            title="Carregar este cenário para edição direta e atualizar no mesmo registro"
                          >
                            <Edit3 size={13} className="text-sky-600" />
                            <span>Editar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenCloneModal(scenario)}
                            className="flex items-center gap-1 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
                            title="Clonar este cenário e criar variação incremental rápida (ajustar % ou R$)"
                          >
                            <Copy size={13} className="text-amber-600" />
                            <span>Clonar / Variação</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenExportOptionsModal(
                              {
                                ...scenario.summary,
                                candidates: scenario.candidatesSnapshot || [],
                                glosadosCandidates: (scenario.candidatesSnapshot || []).filter(c => c.hasGlosaInPeriod),
                                inativosCandidates: (scenario.candidatesSnapshot || []).filter(c => c.isInactiveAtPaymentDate),
                              },
                              scenario.config,
                              { scenarioName: scenario.name, studyDate: scenario.studyDate, criteria: scenario.criteriaDescription }
                            )}
                            className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm active:scale-95 cursor-pointer"
                            title="Personalizar e baixar PDF deste estudo histórico"
                          >
                            <Download size={13} />
                            <span>Baixar PDF</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenExportOptionsModal(
                              {
                                ...scenario.summary,
                                candidates: scenario.candidatesSnapshot || [],
                                glosadosCandidates: (scenario.candidatesSnapshot || []).filter(c => c.hasGlosaInPeriod),
                                inativosCandidates: (scenario.candidatesSnapshot || []).filter(c => c.isInactiveAtPaymentDate),
                              },
                              scenario.config,
                              { scenarioName: scenario.name, studyDate: scenario.studyDate, criteria: scenario.criteriaDescription }
                            )}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-all cursor-pointer"
                            title="Personalizar e visualizar para impressão física ou salvar como PDF"
                          >
                            <Printer size={16} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRestoreScenario(scenario)}
                            className="flex items-center gap-1 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                            title="Carregar todos os critérios deste cenário no simulador ativo"
                          >
                            <RotateCcw size={13} />
                            <span>Carregar no Cockpit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteScenario(scenario.id)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-xl transition-all cursor-pointer ml-1"
                            title="Excluir este cenário salvo"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>

                      {/* Critérios do Cenário (exibição integral com quebra de linha) */}
                      <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs text-slate-700 space-y-1">
                        <strong className="text-[11px] font-bold text-slate-900 uppercase block tracking-wider">Critérios e Premissas:</strong>
                        <p className="whitespace-pre-wrap break-words leading-relaxed text-slate-600 font-medium">
                          {scenario.criteriaDescription || 'Sem observações adicionais.'}
                        </p>
                      </div>

                      {/* KPIs do Snapshot Congelado */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-xs">
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Montante Total</span>
                          <strong className="text-sm font-black text-emerald-700">{formatCurrency(scenario.summary.totalPoolAmount)}</strong>
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Rateado</span>
                          <strong className="text-sm font-black text-slate-900">{formatCurrency(scenario.summary.totalDistributedAmount)}</strong>
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Elegíveis</span>
                          <strong className="text-sm font-black text-slate-800">{scenario.summary.totalEligible} favorecidos</strong>
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Participação Real (E / T / O)</span>
                          <span className="text-[11px] font-black text-blue-800 block">
                            E {formatSplitPct(realDist.percentages.E)} · T {formatSplitPct(realDist.percentages.T)} · O {formatSplitPct(realDist.percentages.O)}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500 block mt-0.5">
                            Méd: {formatCurrency(scenario.summary.amountPerE || 0)} | {formatCurrency(scenario.summary.amountPerT || 0)} | {formatCurrency(scenario.summary.amountPerO || 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Rodapé da Central de Cenários */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <span className="text-xs text-slate-500 font-bold">
                {selectedScenarioIdsForCompare.length > 0 
                  ? `${selectedScenarioIdsForCompare.length} de ${savedScenarios.length} estudos selecionados para comparação`
                  : 'Marque a caixa "Comparar" em 2 ou mais cenários para analisar as variações por favorecido'}
              </span>

              <div className="flex items-center gap-2">
                {selectedScenarioIdsForCompare.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => setIsCompareModalOpen(true)}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-black rounded-xl uppercase tracking-wider text-xs flex items-center gap-2 shadow-md shadow-indigo-600/20 cursor-pointer"
                  >
                    <Scale size={15} />
                    <span>Abrir Tabela Comparativa</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsSavedScenariosModalOpen(false)}
                  className="px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs uppercase cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: COMPARADOR DE CENÁRIOS BPR ── */}
      {isCompareModalOpen && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Header do Comparador */}
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black shadow-md shadow-indigo-600/20 shrink-0">
                  <Scale size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-tight">
                    Comparativo Executivo de Cenários BPR
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>
                      Diferenças calculadas inline abaixo de cada valor em relação ao cenário marcado como referência
                    </span>
                    {scenariosToCompare.length >= 2 && referenceScenario && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black uppercase tracking-wider">
                        <Star size={11} className="fill-amber-500 text-amber-600" />
                        {referenceScenario.isBaseline ? 'Referência Oficial:' : 'Referência:'} {referenceScenario.name}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    BprPdfService.exportComparisonPdf(
                      scenariosToCompare,
                      comparisonRows,
                      Object.fromEntries(scenarioWeightsMap),
                      effectiveReferenceScenarioId
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm active:scale-95 cursor-pointer min-h-[38px]"
                  title="Baixar comparativo em PDF"
                >
                  <Download size={14} />
                  <span>Baixar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    BprPdfService.openPrintableComparison(
                      scenariosToCompare,
                      comparisonRows,
                      Object.fromEntries(scenarioWeightsMap),
                      effectiveReferenceScenarioId
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-all cursor-pointer min-h-[38px]"
                  title="Imprimir relatório comparativo"
                >
                  <Printer size={15} />
                  <span className="hidden sm:inline">Imprimir</span>
                </button>
                <button 
                  type="button"
                  onClick={() => setIsCompareModalOpen(false)} 
                  className="text-slate-400 hover:text-slate-700 text-2xl font-bold p-1 leading-none cursor-pointer ml-1 min-w-[36px] min-h-[36px]"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Cards de Resumo Lado a Lado dos Cenários Comparados + Resumo Executivo por Camada */}
            <div className="p-4 sm:p-5 border-b border-slate-100 bg-white shrink-0 space-y-4 overflow-y-auto max-h-[44vh] sm:max-h-[46vh]">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(() => {
                  const refRealDist = referenceScenario
                    ? BprService.computeRealLayerDistribution(referenceScenario.candidatesSnapshot, referenceScenario.summary?.layers)
                    : null;

                  return scenariosToCompare.map((sc, idx) => {
                  const scWeights = scenarioWeightsMap.get(sc.id);
                  const hasHist = (scWeights?.overall.eligibleWithHistoryCount || 0) > 0;
                  const isRef = sc.id === effectiveReferenceScenarioId;
                  const hasMulti = scenariosToCompare.length >= 2 && Boolean(referenceScenario);
                  const realDist = BprService.computeRealLayerDistribution(sc.candidatesSnapshot, sc.summary?.layers);
                  const poolDiff = hasMulti && referenceScenario && !isRef
                    ? formatInlineCurrencyDiff(sc.summary.totalPoolAmount, referenceScenario.summary.totalPoolAmount)
                    : null;
                  const eligDiff = hasMulti && referenceScenario && !isRef
                    ? formatInlineCountDiff(sc.summary.totalEligible, referenceScenario.summary.totalEligible, 'fav.')
                    : null;
                  const showDedicatedRow =
                    (sc.summary.dedicatedGroupsAllocatedTotal || 0) > 0 ||
                    (referenceScenario?.summary.dedicatedGroupsAllocatedTotal || 0) > 0;
                  const dedGroupDiff = hasMulti && referenceScenario && !isRef && showDedicatedRow
                    ? formatInlineCurrencyDiff(
                        sc.summary.dedicatedGroupsAllocatedTotal || 0,
                        referenceScenario.summary.dedicatedGroupsAllocatedTotal || 0
                      )
                    : null;

                  return (
                    <div
                      key={sc.id}
                      className={`rounded-2xl p-3.5 space-y-2 border transition-all ${
                        isRef
                          ? 'bg-amber-50/60 border-amber-400 ring-2 ring-amber-400/20'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-black uppercase text-blue-700 tracking-wider">
                            Cenário #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => setReferenceScenarioId(sc.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer min-h-[30px] ${
                              isRef
                                ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                : 'bg-white hover:bg-amber-50 text-slate-600 hover:text-amber-800 border-slate-300 hover:border-amber-400'
                            }`}
                            title={isRef ? 'Cenário atualmente definido como referência' : 'Usar este cenário como referência base'}
                          >
                            <Star size={11} className={isRef ? 'fill-white text-white' : 'text-amber-500'} />
                            <span>{isRef ? (sc.isBaseline ? 'Ref. Oficial' : 'Referência') : 'Marcar Referência'}</span>
                          </button>
                          {!sc.isBaseline && (
                            <button
                              type="button"
                              disabled={updatingBaselineId === sc.id}
                              onClick={() => handleToggleScenarioBaseline(sc)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 transition-all cursor-pointer min-h-[30px]"
                              title="Fixar como Referência Oficial persistente deste ciclo"
                            >
                              <span>Fixar Oficial</span>
                            </button>
                          )}
                        </div>
                        <span className="text-[11px] font-bold text-slate-500">
                          {sc.studyDate ? formatDatePtBr(sc.studyDate) : '-'}
                        </span>
                      </div>
                      <h5 className="font-black text-sm text-slate-900 break-words whitespace-normal leading-snug">{sc.name}</h5>
                      {sc.criteriaDescription && (
                        <p className="text-[11px] text-slate-500 whitespace-pre-wrap break-words leading-snug">
                          {sc.criteriaDescription}
                        </p>
                      )}
                      <div className="pt-1.5 border-t border-slate-200/70 grid grid-cols-2 gap-2 text-xs font-mono">
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase block font-sans">Montante</span>
                          <strong className="text-emerald-700 block">{formatCurrency(sc.summary.totalPoolAmount)}</strong>
                          {poolDiff && (
                            <span
                              className={`block text-[10px] font-extrabold mt-0.5 ${
                                poolDiff.tone === 'positive'
                                  ? 'text-emerald-700'
                                  : poolDiff.tone === 'negative'
                                    ? 'text-rose-600'
                                    : 'text-slate-400'
                              }`}
                            >
                              {poolDiff.text}
                            </span>
                          )}
                        </div>
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase block font-sans">Elegíveis</span>
                          <strong className="text-slate-800 block">{sc.summary.totalEligible} favorecidos</strong>
                          {eligDiff && (
                            <span
                              className={`block text-[10px] font-extrabold mt-0.5 ${
                                eligDiff.tone === 'positive'
                                  ? 'text-emerald-700'
                                  : eligDiff.tone === 'negative'
                                    ? 'text-rose-600'
                                    : 'text-slate-400'
                              }`}
                            >
                              {eligDiff.text}
                            </span>
                          )}
                        </div>
                      </div>
                      {realDist.totalAmount > 0 && (
                        <div className="pt-1.5 border-t border-slate-200/70 space-y-1">
                          <span className="text-[9px] font-black text-slate-500 uppercase block tracking-wider">
                            Participação Real (E / T / O):
                          </span>
                          <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-center">
                            {([
                              { k: 'E' as BprCamada, box: 'bg-blue-50 border-blue-200 text-blue-900', labelCls: 'text-blue-600' },
                              { k: 'T' as BprCamada, box: 'bg-slate-100 border-slate-300 text-slate-900', labelCls: 'text-slate-500' },
                              { k: 'O' as BprCamada, box: 'bg-emerald-50 border-emerald-200 text-emerald-900', labelCls: 'text-emerald-700' },
                            ]).map(item => {
                              const curPct = realDist.percentages[item.k];
                              const showPp = hasMulti && !isRef && refRealDist && refRealDist.totalAmount > 0;
                              const diffPp = showPp
                                ? Number((curPct - refRealDist.percentages[item.k]).toFixed(1))
                                : null;
                              return (
                                <div key={item.k} className={`border rounded px-1 py-0.5 font-black ${item.box}`}>
                                  <span className={`block text-[8px] font-sans ${item.labelCls}`}>{item.k}</span>
                                  <span className="block">{formatSplitPct(curPct)}</span>
                                  {diffPp !== null && (
                                    <span
                                      className={`block text-[8.5px] font-extrabold ${
                                        Math.abs(diffPp) < 0.05
                                          ? 'text-slate-400'
                                          : diffPp > 0
                                            ? 'text-emerald-700'
                                            : 'text-rose-600'
                                      }`}
                                    >
                                      {Math.abs(diffPp) < 0.05
                                        ? '= ref.'
                                        : `${diffPp > 0 ? '+' : ''}${diffPp.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {showDedicatedRow && (
                        <div className="pt-1 border-t border-slate-200/70 flex items-start justify-between gap-2 text-[10px] font-mono">
                          <span className="font-sans font-bold text-teal-700 uppercase">Grupos Específicos:</span>
                          <div className="text-right">
                            <strong className="text-teal-800 font-black block">
                              {formatCurrency(sc.summary.dedicatedGroupsAllocatedTotal || 0)} ({sc.summary.dedicatedMembersCount || 0}p)
                            </strong>
                            {dedGroupDiff && (
                              <span
                                className={`block text-[9.5px] font-extrabold ${
                                  dedGroupDiff.tone === 'positive'
                                    ? 'text-emerald-700'
                                    : dedGroupDiff.tone === 'negative'
                                      ? 'text-rose-600'
                                      : 'text-slate-400'
                                }`}
                              >
                                {dedGroupDiff.text}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                      {hasHist && scWeights && (
                        <div className="pt-1.5 border-t border-slate-200/70 space-y-1">
                          <span className="text-[9px] font-black text-sky-700 uppercase block tracking-wider">
                            Peso BPR (% Média Mensal):
                          </span>
                          <div className="grid grid-cols-4 gap-1 text-[10px] font-mono text-center">
                            <div className="bg-blue-50 border border-blue-200 rounded px-1 py-0.5 text-blue-800 font-black">
                              <span className="block text-[8px] font-sans text-blue-600">E</span>
                              {scWeights.E.eligibleWithHistoryCount > 0 ? formatMultiplePtBr(scWeights.E.bprMultipleOfMonthlyAvg) : '—'}
                            </div>
                            <div className="bg-slate-100 border border-slate-300 rounded px-1 py-0.5 text-slate-800 font-black">
                              <span className="block text-[8px] font-sans text-slate-500">T</span>
                              {scWeights.T.eligibleWithHistoryCount > 0 ? formatMultiplePtBr(scWeights.T.bprMultipleOfMonthlyAvg) : '—'}
                            </div>
                            <div className="bg-emerald-50 border border-emerald-200 rounded px-1 py-0.5 text-emerald-800 font-black">
                              <span className="block text-[8px] font-sans text-emerald-600">O</span>
                              {scWeights.O.eligibleWithHistoryCount > 0 ? formatMultiplePtBr(scWeights.O.bprMultipleOfMonthlyAvg) : '—'}
                            </div>
                            <div className="bg-sky-50 border border-sky-200 rounded px-1 py-0.5 text-sky-900 font-black">
                              <span className="block text-[8px] font-sans text-sky-600">Geral</span>
                              {formatMultiplePtBr(scWeights.overall.bprMultipleOfMonthlyAvg)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                });
                })()}
              </div>

              {/* Quadro Executivo Comparativo por Camada (E, T, O e Geral) — sem coluna Delta; diferenças inline */}
              {scenariosToCompare.some(sc => (scenarioWeightsMap.get(sc.id)?.overall.eligibleWithHistoryCount || 0) > 0) && (
                <div className="rounded-2xl border border-sky-200 bg-sky-50/40 overflow-hidden">
                  <div className="px-3.5 py-2 bg-sky-100/70 border-b border-sky-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-sky-900">
                      Resumo Executivo por Camada — Peso Relativo do BPR sobre Recebimentos Médios Mensais
                    </span>
                    <span className="text-[10px] font-bold text-sky-700">
                      % da Média Mensal (Múltiplo) · Variação em p.p. vs Referência
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="bg-white border-b border-sky-100 text-[10px] font-black uppercase text-slate-500">
                          <th className="py-2 px-3">Camada / Nível</th>
                          {scenariosToCompare.map((sc, idx) => {
                            const isRef = sc.id === effectiveReferenceScenarioId && scenariosToCompare.length >= 2;
                            return (
                              <th
                                key={sc.id}
                                className={`py-2 px-3 text-right whitespace-normal break-words max-w-[240px] ${
                                  isRef ? 'bg-amber-50/80 text-amber-900 border-b-2 border-amber-400' : ''
                                }`}
                              >
                                <span>#{idx + 1} · {sc.name}</span>
                                {isRef && (
                                  <span className="inline-flex items-center gap-0.5 ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-950 text-[9px] font-black">
                                    ★ Referência
                                  </span>
                                )}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-sky-100/80 bg-white">
                        {([
                          { key: 'E' as const, label: 'Estratégico (E)' },
                          { key: 'T' as const, label: 'Tático (T)' },
                          { key: 'O' as const, label: 'Operacional (O)' },
                          { key: 'overall' as const, label: 'Consolidado Geral' },
                        ]).map(rowDef => {
                          const refW = effectiveReferenceScenarioId
                            ? scenarioWeightsMap.get(effectiveReferenceScenarioId)?.[rowDef.key]
                            : undefined;
                          const refValid = Boolean(refW && refW.eligibleWithHistoryCount > 0);

                          return (
                            <tr key={rowDef.key} className={rowDef.key === 'overall' ? 'bg-sky-50/50 font-black' : ''}>
                              <td className="py-2 px-3 font-bold text-slate-800">{rowDef.label}</td>
                              {scenariosToCompare.map(sc => {
                                const w = scenarioWeightsMap.get(sc.id)?.[rowDef.key];
                                const valid = (w?.eligibleWithHistoryCount || 0) > 0;
                                const isRef = sc.id === effectiveReferenceScenarioId;
                                const showDiff = scenariosToCompare.length >= 2 && !isRef && valid && refValid && w && refW;
                                const diffPp = showDiff
                                  ? Number((w.bprVsMonthlyAvgPct - refW.bprVsMonthlyAvgPct).toFixed(1))
                                  : null;

                                return (
                                  <td
                                    key={sc.id}
                                    className={`py-2 px-3 text-right font-mono align-top ${
                                      isRef && scenariosToCompare.length >= 2 ? 'bg-amber-50/40' : ''
                                    }`}
                                  >
                                    {valid && w ? (
                                      <>
                                        <span
                                          className="font-bold text-slate-900 block"
                                          title={`Base: ${w.eligibleWithHistoryCount} de ${w.eligibleCount} elegíveis com histórico · ${formatPctPtBr(w.bprVsPeriodTotalPct)} do montante do período`}
                                        >
                                          {formatPctPtBr(w.bprVsMonthlyAvgPct)}{' '}
                                          <span className="text-sky-700 font-black">({formatMultiplePtBr(w.bprMultipleOfMonthlyAvg)})</span>
                                        </span>
                                        {diffPp !== null && (
                                          <span
                                            className={`block text-[10px] font-extrabold mt-0.5 ${
                                              diffPp > 0
                                                ? 'text-emerald-700'
                                                : diffPp < 0
                                                  ? 'text-rose-600'
                                                  : 'text-slate-400'
                                            }`}
                                          >
                                            {Math.abs(diffPp) < 0.05
                                              ? '= ref.'
                                              : `${diffPp > 0 ? '+' : ''}${diffPp.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Quadro Comparativo Dedicado: Grupos de Montante Específico (sem coluna Delta; diferenças inline) */}
              {dedicatedGroupComparisonRows.length > 0 && (
                <div className="rounded-2xl border border-teal-200 bg-teal-50/40 overflow-hidden">
                  <div className="px-3.5 py-2 bg-teal-100/70 border-b border-teal-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-teal-900 flex items-center gap-1.5">
                      <Users size={13} className="text-teal-700" />
                      Grupos de Montante Específico — Comparativo por Grupo (Rateio Exclusivo)
                    </span>
                    <span className="text-[10px] font-bold text-teal-700">
                      Montante Alocado (R$) · Membros · Diferença vs Referência
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="bg-white border-b border-teal-100 text-[10px] font-black uppercase text-slate-500">
                          <th className="py-2 px-3">Grupo Específico</th>
                          {scenariosToCompare.map((sc, idx) => {
                            const isRef = sc.id === effectiveReferenceScenarioId && scenariosToCompare.length >= 2;
                            return (
                              <th
                                key={sc.id}
                                className={`py-2 px-3 text-right whitespace-normal break-words max-w-[240px] ${
                                  isRef ? 'bg-amber-50/80 text-amber-900 border-b-2 border-amber-400' : ''
                                }`}
                              >
                                <span>#{idx + 1} · {sc.name}</span>
                                {isRef && (
                                  <span className="inline-flex items-center gap-0.5 ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-950 text-[9px] font-black">
                                    ★ Referência
                                  </span>
                                )}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-teal-100/80 bg-white">
                        {dedicatedGroupComparisonRows.map(gr => {
                          const refVal = effectiveReferenceScenarioId ? gr.scenarioValues[effectiveReferenceScenarioId] : undefined;
                          const refAmt = refVal?.allocatedTotal || 0;
                          const refMem = refVal?.memberCount || 0;

                          return (
                            <tr key={gr.groupKey}>
                              <td className="py-2 px-3 font-black text-teal-900">{gr.groupName}</td>
                              {scenariosToCompare.map(sc => {
                                const val = gr.scenarioValues[sc.id];
                                const curAmt = val?.allocatedTotal || 0;
                                const curMem = val?.memberCount || 0;
                                const hasVal = Boolean(val && (curAmt > 0 || curMem > 0));
                                const isRef = sc.id === effectiveReferenceScenarioId;
                                const showDiff = scenariosToCompare.length >= 2 && !isRef;
                                const inlineAmt = showDiff ? formatInlineCurrencyDiff(curAmt, refAmt) : null;
                                const diffMem = showDiff ? curMem - refMem : 0;

                                return (
                                  <td
                                    key={sc.id}
                                    className={`py-2 px-3 text-right font-mono align-top ${
                                      isRef && scenariosToCompare.length >= 2 ? 'bg-amber-50/40' : ''
                                    }`}
                                  >
                                    {hasVal && val ? (
                                      <span className="font-bold text-slate-900 block">
                                        {formatCurrency(curAmt)}{' '}
                                        <span className="text-[10px] text-teal-700 font-black">({curMem}p)</span>
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 block">—</span>
                                    )}
                                    {inlineAmt && (
                                      <span
                                        className={`block text-[10px] font-extrabold mt-0.5 ${
                                          inlineAmt.tone === 'positive' || (inlineAmt.tone === 'neutral' && diffMem > 0)
                                            ? 'text-emerald-700'
                                            : inlineAmt.tone === 'negative' || (inlineAmt.tone === 'neutral' && diffMem < 0)
                                              ? 'text-rose-600'
                                              : 'text-slate-400'
                                        }`}
                                      >
                                        {inlineAmt.diff.isZeroDiff && diffMem === 0
                                          ? '= ref.'
                                          : `${inlineAmt.text}${diffMem !== 0 ? ` · ${diffMem > 0 ? '+' : ''}${diffMem}p` : ''}`}
                                      </span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-teal-50/70 border-t border-teal-200 font-black">
                          <td className="py-2 px-3 text-teal-900 uppercase text-[11px]">Total Grupos Específicos</td>
                          {(() => {
                            const refTotAmt = effectiveReferenceScenarioId
                              ? dedicatedGroupComparisonRows.reduce((acc, gr) => acc + (gr.scenarioValues[effectiveReferenceScenarioId]?.allocatedTotal || 0), 0)
                              : 0;
                            const refTotMem = effectiveReferenceScenarioId
                              ? dedicatedGroupComparisonRows.reduce((acc, gr) => acc + (gr.scenarioValues[effectiveReferenceScenarioId]?.memberCount || 0), 0)
                              : 0;

                            return scenariosToCompare.map(sc => {
                              const totAmt = dedicatedGroupComparisonRows.reduce((acc, gr) => acc + (gr.scenarioValues[sc.id]?.allocatedTotal || 0), 0);
                              const totMem = dedicatedGroupComparisonRows.reduce((acc, gr) => acc + (gr.scenarioValues[sc.id]?.memberCount || 0), 0);
                              const isRef = sc.id === effectiveReferenceScenarioId;
                              const showDiff = scenariosToCompare.length >= 2 && !isRef;
                              const inlineAmt = showDiff ? formatInlineCurrencyDiff(totAmt, refTotAmt) : null;
                              const diffMem = showDiff ? totMem - refTotMem : 0;

                              return (
                                <td
                                  key={sc.id}
                                  className={`py-2 px-3 text-right font-mono text-teal-900 align-top ${
                                    isRef && scenariosToCompare.length >= 2 ? 'bg-amber-100/50' : ''
                                  }`}
                                >
                                  <span className="block">
                                    {formatCurrency(totAmt)}{' '}
                                    <span className="text-[10px] text-teal-700">({totMem}p)</span>
                                  </span>
                                  {inlineAmt && (
                                    <span
                                      className={`block text-[10px] font-extrabold mt-0.5 ${
                                        inlineAmt.tone === 'positive' || (inlineAmt.tone === 'neutral' && diffMem > 0)
                                          ? 'text-emerald-700'
                                          : inlineAmt.tone === 'negative' || (inlineAmt.tone === 'neutral' && diffMem < 0)
                                            ? 'text-rose-600'
                                            : 'text-slate-500'
                                      }`}
                                    >
                                      {inlineAmt.diff.isZeroDiff && diffMem === 0
                                        ? '= ref.'
                                        : `${inlineAmt.text}${diffMem !== 0 ? ` · ${diffMem > 0 ? '+' : ''}${diffMem}p` : ''}`}
                                    </span>
                                  )}
                                </td>
                              );
                            });
                          })()}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Barra de Filtros da Tabela Comparativa */}
            <div className="px-4 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="relative w-full sm:w-80">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={compareSearchQuery}
                  onChange={e => setCompareSearchQuery(e.target.value)}
                  placeholder="Filtrar favorecido no comparativo..."
                  className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              {scenariosToCompare.length >= 2 && (
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-600">
                  <input
                    type="checkbox"
                    checked={compareOnlyDiffs}
                    onChange={e => setCompareOnlyDiffs(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer"
                  />
                  <span>Exibir apenas favorecidos com variação frente à referência</span>
                </label>
              )}

              <span className="text-xs font-bold text-slate-500">
                {comparisonRows.length} favorecido(s) considerados nos cenários
              </span>
            </div>

            {/* Tabela Analítica de Comparação (sem coluna Delta; diferenças inline abaixo de cada valor) */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-white">
              <table className="w-full border-collapse text-left text-xs font-sans">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 uppercase text-[10px] font-black tracking-wider sticky top-0 z-10">
                    <th className="py-2.5 px-3">Favorecido</th>
                    <th className="py-2.5 px-3">Empresa</th>
                    <th className="py-2.5 px-3">Atuação</th>
                    <th className="py-2.5 px-3 text-center">Camada</th>
                    {scenariosToCompare.map(sc => {
                      const isRef = sc.id === effectiveReferenceScenarioId && scenariosToCompare.length >= 2;
                      return (
                        <th
                          key={sc.id}
                          className={`py-2.5 px-3 text-right align-top ${
                            isRef ? 'bg-amber-50 text-amber-900 border-b-2 border-amber-400' : ''
                          }`}
                        >
                          <div className="flex flex-col items-end gap-1">
                            <span className="whitespace-normal break-words">{sc.name}</span>
                            {scenariosToCompare.length >= 2 && (
                              isRef ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-200/90 text-amber-950 text-[9px] font-black">
                                  <Star size={10} className="fill-amber-600 text-amber-700" />
                                  Referência
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setReferenceScenarioId(sc.id)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-800 border border-slate-200 hover:border-amber-300 text-[9px] font-bold transition-colors cursor-pointer"
                                  title="Marcar este cenário como referência"
                                >
                                  <Star size={10} className="text-amber-500" />
                                  <span>Definir ref.</span>
                                </button>
                              )
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparisonRows.length === 0 ? (
                    <tr>
                      <td colSpan={4 + scenariosToCompare.length} className="py-12 text-center text-slate-400">
                        Nenhum favorecido encontrado com os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    comparisonRows.map(row => {
                      const refItem = effectiveReferenceScenarioId ? row.scenarioValues[effectiveReferenceScenarioId] : undefined;
                      const refAmt = refItem && refItem.isEligible ? refItem.amount : 0;

                      return (
                        <tr key={row.employeeId} className="hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-3 font-bold text-slate-900">
                            {row.corporateName || row.name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{row.company}</td>
                          <td className="py-2.5 px-3 text-slate-600">{row.jobRole}</td>
                          <td className="py-2.5 px-3 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-700">
                              {row.camadaLabel}
                            </span>
                          </td>
                          {scenariosToCompare.map(sc => {
                            const item = row.scenarioValues[sc.id];
                            const amt = item && item.isEligible ? item.amount : 0;
                            const isRef = sc.id === effectiveReferenceScenarioId;
                            const inlineDiff = scenariosToCompare.length >= 2 && !isRef
                              ? formatInlineCurrencyDiff(amt, refAmt)
                              : null;

                            return (
                              <td
                                key={sc.id}
                                className={`py-2.5 px-3 text-right font-mono font-bold align-top ${
                                  isRef && scenariosToCompare.length >= 2 ? 'bg-amber-50/40' : ''
                                }`}
                              >
                                {amt > 0 ? (
                                  <span className="text-slate-900 block">{formatCurrency(amt)}</span>
                                ) : (
                                  <span className="text-slate-300 block">R$ 0,00</span>
                                )}
                                {inlineDiff && (
                                  <span
                                    className={`block text-[10px] font-extrabold mt-0.5 ${
                                      inlineDiff.tone === 'positive'
                                        ? 'text-emerald-700'
                                        : inlineDiff.tone === 'negative'
                                          ? 'text-rose-600'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {inlineDiff.text}
                                  </span>
                                )}
                                {item?.dedicatedGroupName && (
                                  <span className="inline-block mt-0.5 text-[9px] font-sans font-black px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                                    Grupo: {item.dedicatedGroupName}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer do Comparador */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setIsCompareModalOpen(false)}
                className="px-6 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs uppercase cursor-pointer"
              >
                Fechar Comparador
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: CLONAR CENÁRIO & CRIAR VARIAÇÃO INCREMENTAL ── */}
      {isCloneScenarioModalOpen && cloneTargetScenario && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Cabeçalho */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black shadow-md shadow-amber-500/20">
                  <Copy size={20} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    <span>Clonar Cenário &amp; Criar Variação</span>
                    <span className="text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                      Incremental
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Estudo base: <strong className="text-slate-700">{cloneTargetScenario.name}</strong> · Base de elegíveis congelada do estudo original
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCloneScenarioModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-xl font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Conteúdo com Scroll */}
            <div className="p-6 overflow-y-auto space-y-5 bg-white">
              {/* Banner do Estudo Base */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Estudo Base Original</span>
                  <strong className="text-sm font-black text-slate-800">{cloneTargetScenario.name}</strong>
                  <p className="text-slate-500 text-[11px] mt-0.5">
                    Data do estudo: {cloneTargetScenario.studyDate ? formatDatePtBr(cloneTargetScenario.studyDate) : '-'} · {cloneTargetScenario.summary.totalEligible} elegíveis apurados
                  </p>
                </div>
                <div className="flex items-center gap-4 border-t sm:border-t-0 sm:border-l border-slate-200 pt-2 sm:pt-0 sm:pl-4">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Pool Original</span>
                    <strong className="text-xs font-black text-slate-800">{formatCurrency(cloneTargetScenario.summary.totalPoolAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Rateado Original</span>
                    <strong className="text-xs font-black text-emerald-700">{formatCurrency(cloneTargetScenario.summary.totalDistributedAmount)}</strong>
                  </div>
                </div>
              </div>

              {/* 1. Identificação da Nova Variação */}
              <div className="space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center text-[10px]">1</span>
                  <span>Identificação do Novo Cenário</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                      Nome do Cenário Cloned / Variação
                    </label>
                    <input
                      type="text"
                      value={cloneNameInput}
                      onChange={e => setCloneNameInput(e.target.value)}
                      placeholder="Ex: Simulação C1 2026 - Aumento 5% no Operacional"
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 font-bold outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                      Data do Novo Estudo
                    </label>
                    <input
                      type="date"
                      value={cloneStudyDateInput}
                      onChange={e => setCloneStudyDateInput(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 font-mono outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                    Premissas e Justificativa da Variação
                  </label>
                  <textarea
                    value={cloneCriteriaInput}
                    onChange={e => setCloneCriteriaInput(e.target.value)}
                    placeholder="Descreva o objetivo desta variação (ex: Aumento de 5% no Operacional para incentivar retenção de equipe técnica)"
                    rows={2}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 resize-none"
                  />
                </div>
              </div>

              {/* 2. Ajuste dos Parâmetros de Rateio */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center text-[10px]">2</span>
                    <span>Ajuste Incremental dos Parâmetros</span>
                  </h4>

                  {/* Alternador de Modo: % vs R$ */}
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setCloneSplitMode('percentage')}
                      className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                        cloneSplitMode === 'percentage'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Porcentagem (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCloneSplitMode('amount');
                        if (!cloneTierAmounts.E && !cloneTierAmounts.T && !cloneTierAmounts.O) {
                          const pool = cloneTotalPool || 100000;
                          setCloneTierAmounts({
                            E: Number(((pool * cloneTierSplits.E) / 100).toFixed(2)),
                            T: Number(((pool * cloneTierSplits.T) / 100).toFixed(2)),
                            O: Number(((pool * cloneTierSplits.O) / 100).toFixed(2))
                          });
                        }
                      }}
                      className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                        cloneSplitMode === 'amount'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Valor Fixo (R$)
                    </button>
                  </div>
                </div>

                {cloneSplitMode === 'percentage' ? (
                  <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block mb-1">
                        Montante Total do Pool (R$)
                      </label>
                      <input
                        type="number"
                        step="1000"
                        value={cloneTotalPool}
                        onChange={e => setCloneTotalPool(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                          Estratégico (%)
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            value={cloneTierSplits.E}
                            onChange={e => setCloneTierSplits(prev => ({ ...prev, E: parseSplitPercentInput(e.target.value) }))}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 pr-8"
                          />
                          <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">%</span>
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                          Tático (%)
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            value={cloneTierSplits.T}
                            onChange={e => setCloneTierSplits(prev => ({ ...prev, T: parseSplitPercentInput(e.target.value) }))}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 pr-8"
                          />
                          <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">%</span>
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block mb-1">
                          Operacional (%)
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            value={cloneTierSplits.O}
                            onChange={e => setCloneTierSplits(prev => ({ ...prev, O: parseSplitPercentInput(e.target.value) }))}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10 pr-8"
                          />
                          <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">%</span>
                        </div>
                      </div>
                    </div>

                    {/* Indicador de Soma de 100% */}
                    {(() => {
                      const sum = Number(((cloneTierSplits.E || 0) + (cloneTierSplits.T || 0) + (cloneTierSplits.O || 0)).toFixed(1));
                      const cloneDiff = Number((100 - sum).toFixed(1));
                      const balanced = Math.abs(sum - 100) < 0.05;
                      return (
                        <div className={`flex items-center justify-between text-xs px-3 py-1.5 rounded-xl font-bold ${
                          balanced ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}>
                          <span>Soma dos percentuais: {formatSplitPct(sum)}</span>
                          <span>{balanced ? '✓ Equilibrado em 100%' : `⚠️ Divergência de ${formatSplitPct(cloneDiff)}`}</span>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                          Estratégico (R$)
                        </label>
                        <input
                          type="number"
                          step="500"
                          value={cloneTierAmounts.E}
                          onChange={e => setCloneTierAmounts(prev => ({ ...prev, E: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                          Tático (R$)
                        </label>
                        <input
                          type="number"
                          step="500"
                          value={cloneTierAmounts.T}
                          onChange={e => setCloneTierAmounts(prev => ({ ...prev, T: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block mb-1">
                          Operacional (R$)
                        </label>
                        <input
                          type="number"
                          step="500"
                          value={cloneTierAmounts.O}
                          onChange={e => setCloneTierAmounts(prev => ({ ...prev, O: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                        />
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center justify-between text-xs font-mono font-bold">
                      <span className="text-slate-500 uppercase tracking-wider text-[10px]">Pool Total Resultante (E + T + O):</span>
                      <span className="text-sm font-black text-emerald-700">
                        {formatCurrency((cloneTierAmounts.E || 0) + (cloneTierAmounts.T || 0) + (cloneTierAmounts.O || 0))}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Comparativo / Delta em Tempo Real */}
              {clonePreviewSummary && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center text-[10px]">3</span>
                    <span>Impacto da Variação em Relação ao Estudo Original</span>
                  </h4>

                  <div className="bg-slate-900 text-white rounded-2xl p-4 font-mono text-xs space-y-3 shadow-md">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                      <span className="text-slate-400 font-sans text-xs">Base congelada:</span>
                      <span className="text-amber-400 font-bold">{clonePreviewSummary.totalEligible} elegíveis mantidos</span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center sm:text-left">
                      {/* Total Pool */}
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-sans">Pool Total</span>
                        <div className="text-sm font-black text-white">{formatCurrency(clonePreviewSummary.totalPoolAmount)}</div>
                        {(() => {
                          const diff = clonePreviewSummary.totalPoolAmount - cloneTargetScenario.summary.totalPoolAmount;
                          if (Math.abs(diff) < 0.01) return <span className="text-[10px] text-slate-400">Sem variação</span>;
                          return (
                            <span className={`text-[10px] font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Estratégico */}
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-sans">
                          Estratégico ({formatSplitPct(clonePreviewSummary.layers.E.allocatedPercentage)})
                        </span>
                        <div className="text-sm font-black text-white">{formatCurrency(clonePreviewSummary.layers.E.amountPerEligible)}</div>
                        {(() => {
                          const orig = cloneTargetScenario.summary.amountPerE || cloneTargetScenario.summary.layers?.E?.amountPerEligible || 0;
                          const diff = clonePreviewSummary.layers.E.amountPerEligible - orig;
                          if (Math.abs(diff) < 0.01) return <span className="text-[10px] text-slate-400">Sem variação</span>;
                          return (
                            <span className={`text-[10px] font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Tático */}
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-sans">
                          Tático ({formatSplitPct(clonePreviewSummary.layers.T.allocatedPercentage)})
                        </span>
                        <div className="text-sm font-black text-white">{formatCurrency(clonePreviewSummary.layers.T.amountPerEligible)}</div>
                        {(() => {
                          const orig = cloneTargetScenario.summary.amountPerT || cloneTargetScenario.summary.layers?.T?.amountPerEligible || 0;
                          const diff = clonePreviewSummary.layers.T.amountPerEligible - orig;
                          if (Math.abs(diff) < 0.01) return <span className="text-[10px] text-slate-400">Sem variação</span>;
                          return (
                            <span className={`text-[10px] font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Operacional */}
                      <div>
                        <span className="text-[10px] text-emerald-300 uppercase tracking-wider block font-sans">
                          Operacional ({formatSplitPct(clonePreviewSummary.layers.O.allocatedPercentage)})
                        </span>
                        <div className="text-sm font-black text-white">{formatCurrency(clonePreviewSummary.layers.O.amountPerEligible)}</div>
                        {(() => {
                          const orig = cloneTargetScenario.summary.amountPerO || cloneTargetScenario.summary.layers?.O?.amountPerEligible || 0;
                          const diff = clonePreviewSummary.layers.O.amountPerEligible - orig;
                          if (Math.abs(diff) < 0.01) return <span className="text-[10px] text-slate-400">Sem variação</span>;
                          return (
                            <span className={`text-[10px] font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Rodapé com Ações */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsCloneScenarioModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs uppercase cursor-pointer"
              >
                Cancelar
              </button>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyCloneToSimulator}
                  className="px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                  title="Carrega esta nova variação no simulador ativo para continuar ajustando"
                >
                  <RotateCcw size={14} />
                  <span>Carregar no Cockpit</span>
                </button>

                <button
                  type="button"
                  onClick={handleConfirmSaveClone}
                  disabled={!cloneNameInput.trim()}
                  className="px-6 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-black rounded-xl text-xs uppercase tracking-wider shadow-md shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all"
                >
                  <Save size={15} />
                  <span>Salvar como Novo Cenário</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: PERSONALIZAR EXPORTAÇÃO DO RELATÓRIO BPR (PDF / IMPRESSÃO) ── */}
      {isExportOptionsModalOpen && (
        <div className="fixed inset-0 z-80 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-md shadow-emerald-600/20">
                  <FileText size={20} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-tight">
                    Personalizar Relatório de BPR
                  </h3>
                  <p className="text-xs text-slate-500">
                    Defina o que constará no documento: elegibilidade, datas da relação, classificação, níveis e empresas
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setIsExportOptionsModalOpen(false)} 
                className="text-slate-400 hover:text-slate-700 text-2xl font-bold p-1 leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Conteúdo com os filtros */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-white text-xs">
              
              {/* 1. SELEÇÃO DE ELEGIBILIDADE */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                  1. Quem deve constar no relatório?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setExportEligibility('eligible_only')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                      exportEligibility === 'eligible_only'
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900 ring-2 ring-emerald-500/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs">Somente Elegíveis</span>
                      {exportEligibility === 'eligible_only' && <Check size={14} className="text-emerald-600" />}
                    </div>
                    <span className="text-[11px] text-emerald-700 font-medium">Recomendado: omite quem não tem direito ao bônus</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportEligibility('all')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                      exportEligibility === 'all'
                        ? 'bg-slate-100 border-slate-400 text-slate-900 ring-2 ring-slate-500/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs">Todos os Favorecidos</span>
                      {exportEligibility === 'all' && <Check size={14} className="text-slate-800" />}
                    </div>
                    <span className="text-[11px] text-slate-500 font-medium">Elegíveis + Inelegíveis / Glosados</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportEligibility('ineligible_only')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                      exportEligibility === 'ineligible_only'
                        ? 'bg-rose-50 border-rose-400 text-rose-900 ring-2 ring-rose-500/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs">Somente Inelegíveis</span>
                      {exportEligibility === 'ineligible_only' && <Check size={14} className="text-rose-600" />}
                    </div>
                    <span className="text-[11px] text-rose-600 font-medium">Para auditoria de exclusões e glosas</span>
                  </button>
                </div>
              </div>

              {/* 2. SELEÇÃO DE CAMADAS / NÍVEIS */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                    2. Níveis / Camadas de Rateio (selecione 1 ou mais):
                  </label>
                  {exportSelectedCamadas.length < 4 && (
                    <button
                      type="button"
                      onClick={() => setExportSelectedCamadas(['E', 'T', 'O_PJ', 'O_CLT'])}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Marcar todas
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'E' as BprCamadaVisual, label: 'Estratégico (E)' },
                    { id: 'T' as BprCamadaVisual, label: 'Tático (T)' },
                    { id: 'O_PJ' as BprCamadaVisual, label: 'Operacional - PJ (O-PJ)' },
                    { id: 'O_CLT' as BprCamadaVisual, label: 'Operacional - CLT (O-CLT)' }
                  ].map(c => {
                    const isChecked = exportSelectedCamadas.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleToggleExportCamada(c.id)}
                        className={`min-h-[44px] p-2.5 rounded-xl border font-bold text-xs flex items-center justify-between gap-1 transition-all cursor-pointer ${
                          isChecked 
                            ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                            : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        <span className="text-left leading-tight">{c.label}</span>
                        {isChecked && <Check size={13} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2B. FILTRO POR GRUPO DE MONTANTE ESPECÍFICO (QUANDO EXISTIREM GRUPOS) */}
              {availableExportDedicatedGroups.length > 0 && (
                <div className="space-y-2 bg-teal-50/50 border border-teal-200 rounded-2xl p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-black text-teal-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Users size={13} className="text-teal-700" />
                      <span>Grupos de Montante Específico (Opcional):</span>
                    </label>
                    {exportSelectedDedicatedGroupIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleToggleExportDedicatedGroup('')}
                        className="text-[11px] text-teal-700 hover:underline font-bold cursor-pointer"
                      >
                        Mostrar Todos
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleExportDedicatedGroup('')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        exportSelectedDedicatedGroupIds.length === 0
                          ? 'bg-teal-600 text-white shadow-sm font-black'
                          : 'bg-white text-slate-600 hover:bg-teal-50 border border-slate-200'
                      }`}
                    >
                      Todos (Camadas + Grupos)
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleExportDedicatedGroup('__ALL_DEDICATED__')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        exportSelectedDedicatedGroupIds.includes('__ALL_DEDICATED__')
                          ? 'bg-teal-800 text-white shadow-sm font-black'
                          : 'bg-white text-teal-800 hover:bg-teal-50 border border-teal-200'
                      }`}
                    >
                      <span>Somente Grupos Específicos</span>
                      {exportSelectedDedicatedGroupIds.includes('__ALL_DEDICATED__') && <Check size={12} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleExportDedicatedGroup('__STANDARD_LAYERS__')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        exportSelectedDedicatedGroupIds.includes('__STANDARD_LAYERS__')
                          ? 'bg-slate-800 text-white shadow-sm font-black'
                          : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                      }`}
                    >
                      <span>Somente Camadas E/T/O</span>
                      {exportSelectedDedicatedGroupIds.includes('__STANDARD_LAYERS__') && <Check size={12} />}
                    </button>

                    {availableExportDedicatedGroups.map(grp => {
                      const isChecked = exportSelectedDedicatedGroupIds.includes(grp.id);
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => handleToggleExportDedicatedGroup(grp.id)}
                          className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            isChecked
                              ? 'bg-teal-700 text-white shadow-sm font-black'
                              : 'bg-white text-teal-900 hover:bg-teal-50 border border-teal-300'
                          }`}
                        >
                          <span>{grp.name} ({grp.memberCount}p)</span>
                          {isChecked && <Check size={12} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. SELEÇÃO DE EMPRESAS */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
                    3. Empresas Contratantes:
                  </label>
                  <button
                    type="button"
                    onClick={() => setExportSelectedCompanies([])}
                    className="text-[11px] text-amber-600 hover:underline font-bold"
                  >
                    Marcar Todas
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExportSelectedCompanies([])}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      exportSelectedCompanies.length === 0
                        ? 'bg-amber-500 text-white shadow-sm font-black'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
                    }`}
                  >
                    Todas as Empresas
                  </button>
                  {availableCompanies.map(comp => {
                    const isChecked = exportSelectedCompanies.includes(comp);
                    return (
                      <button
                        key={comp}
                        type="button"
                        onClick={() => handleToggleExportCompany(comp)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                          isChecked
                            ? 'bg-slate-800 text-white shadow-sm'
                            : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        <span>{comp}</span>
                        {isChecked && <Check size={12} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. FILTRO POR DATA DE INÍCIO / TÉRMINO DA RELAÇÃO */}
              <div className="space-y-2.5 bg-slate-50/80 border border-slate-200 rounded-2xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar size={13} className="text-amber-600" />
                    <span>4. Data de Início / Término da Relação (Opcional):</span>
                  </label>
                  {(exportStartDateFrom || exportStartDateTo || exportEndDateFrom || exportEndDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setExportStartDateFrom('');
                        setExportStartDateTo('');
                        setExportEndDateFrom('');
                        setExportEndDateTo('');
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Limpar datas
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Início da Relação */}
                  <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                    <span className="text-[11px] font-black text-slate-700 block">
                      Início da Relação (Admissão / Contrato)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">De</label>
                        <input
                          type="date"
                          aria-label="Data de início da relação inicial"
                          value={exportStartDateFrom}
                          onChange={e => setExportStartDateFrom(e.target.value)}
                          className="w-full min-h-[38px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Até</label>
                        <input
                          type="date"
                          aria-label="Data de início da relação final"
                          value={exportStartDateTo}
                          onChange={e => setExportStartDateTo(e.target.value)}
                          className="w-full min-h-[38px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Término da Relação */}
                  <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                    <span className="text-[11px] font-black text-slate-700 block">
                      Término da Relação (Desligamento / Distrato)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">De</label>
                        <input
                          type="date"
                          aria-label="Data de término da relação inicial"
                          value={exportEndDateFrom}
                          onChange={e => setExportEndDateFrom(e.target.value)}
                          className="w-full min-h-[38px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Até</label>
                        <input
                          type="date"
                          aria-label="Data de término da relação final"
                          value={exportEndDateTo}
                          onChange={e => setExportEndDateTo(e.target.value)}
                          className="w-full min-h-[38px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 5. FILTRO POR CLASSIFICAÇÃO / MOTIVO */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                    5. Classificação / Motivo (Opcional — selecione 1 ou mais):
                  </label>
                  {exportSelectedClassifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExportSelectedClassifications([])}
                      className="text-[11px] text-amber-600 hover:underline font-bold cursor-pointer"
                    >
                      Mostrar Todas
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExportSelectedClassifications([])}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      exportSelectedClassifications.length === 0
                        ? 'bg-slate-800 text-white shadow-sm font-black'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
                    }`}
                  >
                    Todas
                  </button>
                  {([
                    { key: 'inactive_at_payment' as BprReportClassificationKey, activeCls: 'bg-rose-600 text-white border-rose-700' },
                    { key: 'incomplete_tenure' as BprReportClassificationKey, activeCls: 'bg-amber-600 text-white border-amber-700' },
                    { key: 'glosa' as BprReportClassificationKey, activeCls: 'bg-amber-700 text-white border-amber-800' },
                    { key: 'low_goal' as BprReportClassificationKey, activeCls: 'bg-sky-700 text-white border-sky-800' },
                    { key: 'manual_excluded' as BprReportClassificationKey, activeCls: 'bg-slate-900 text-white border-slate-950' },
                    { key: 'eligible' as BprReportClassificationKey, activeCls: 'bg-emerald-600 text-white border-emerald-700' },
                  ]).map(item => {
                    const isChecked = exportSelectedClassifications.includes(item.key);
                    const count = exportClassificationCounts[item.key] || 0;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleToggleExportClassification(item.key)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                          isChecked
                            ? `${item.activeCls} shadow-sm font-black`
                            : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border-slate-200'
                        }`}
                      >
                        <span>{formatReportClassificationLabel(item.key)} ({count})</span>
                        {isChecked && <Check size={12} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6. FILTRO POR NOME (OPCIONAL) */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                  6. Filtrar por Nome(s) (Opcional):
                </label>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={exportNameQuery}
                    onChange={e => setExportNameQuery(e.target.value)}
                    placeholder="Ex: João Silva ou Maria, Carlos (separe múltiplos nomes por vírgula)"
                    className="w-full min-h-[40px] pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                  />
                  {exportNameQuery && (
                    <button
                      type="button"
                      onClick={() => setExportNameQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                      title="Limpar filtro por nome"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* 7. SEÇÕES ADICIONAIS DO DOCUMENTO */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                  7. Estrutura e Seções do Documento:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={exportIncludeSummaryCards}
                      onChange={e => setExportIncludeSummaryCards(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                    />
                    <span className="font-bold text-slate-700">Cards de Indicadores</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={exportIncludeLayerSummary}
                      onChange={e => setExportIncludeLayerSummary(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                    />
                    <span className="font-bold text-slate-700">Tabela de Camadas</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={exportIncludeSignatures}
                      onChange={e => setExportIncludeSignatures(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                    />
                    <span className="font-bold text-slate-700">Bloco de Assinaturas</span>
                  </label>
                </div>
              </div>

              {/* 6. NOTAS / EXPLICAÇÃO DAS ALTERAÇÕES NO PDF */}
              <div className="space-y-2">
                <label
                  htmlFor="bpr-export-change-notes"
                  className="text-xs font-black text-slate-800 uppercase tracking-wider block"
                >
                  8. Notas / Explicação das Alterações (Opcional — exibido no PDF):
                </label>
                <textarea
                  id="bpr-export-change-notes"
                  rows={3}
                  value={exportChangeNotes}
                  onChange={e => setExportChangeNotes(e.target.value)}
                  placeholder="Ex.: Piso mínimo de R$ 1.000,00 aplicado no Operacional - CLT abatido de Estratégico + Tático; ajuste de percentual entre Operacional PJ e CLT..."
                  className="w-full min-h-[76px] bg-slate-50 border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 rounded-xl px-3 py-2 text-xs text-slate-800 outline-none resize-y"
                />
                <p className="text-[11px] text-slate-500 leading-snug">
                  Esse texto será incluído em um quadro de destaque no PDF exportado e na visualização de impressão.
                </p>
              </div>

              {/* 7. PRÉ-VISUALIZAÇÃO DO ESCOPO FINAL */}
              <div className={`border rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-mono ${
                exportEligibility === 'ineligible_only'
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <span className="text-[10px] text-slate-500 font-sans font-bold uppercase block">Recorte Selecionado</span>
                  <strong className="text-sm text-slate-900 font-black font-sans">
                    {exportEligibility === 'ineligible_only'
                      ? `${exportPreviewCandidates.length} favorecido(s) não contemplado(s)`
                      : `${exportPreviewCandidates.length} favorecido(s) no relatório`}
                  </strong>
                </div>
                <div>
                  {exportEligibility === 'ineligible_only' ? (
                    <>
                      <span className="text-[10px] text-rose-600 font-sans font-bold uppercase block sm:text-right">Tipo de Relatório</span>
                      <strong className="text-xs text-rose-800 font-black sm:text-right block font-sans">
                        Auditoria de Exclusões, Glosas &amp; Motivos
                      </strong>
                    </>
                  ) : (
                    <>
                      <span className="text-[10px] text-slate-400 font-sans font-bold uppercase block sm:text-right">Total Rateado no Recorte</span>
                      <strong className="text-sm text-emerald-700 font-black sm:text-right block">
                        {formatCurrency(exportPreviewTotalDistributed)}
                      </strong>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Footer do Modal de Exportação */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsExportOptionsModalOpen(false)}
                className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold uppercase cursor-pointer"
              >
                Cancelar
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleConfirmExportPdf('print')}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <Printer size={15} />
                  <span>Visualizar Impressão</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleConfirmExportPdf('download')}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-emerald-700/20 transition-all cursor-pointer active:scale-95"
                >
                  <Download size={15} />
                  <span>Baixar Arquivo PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE GESTÃO DE GRUPOS DE MONTANTE ESPECÍFICO (RATEIO EXCLUSIVO) ── */}
      {isDedicatedGroupsModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-2 sm:p-4 bg-slate-950/50 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Users size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-tight">
                    Grupos de Montante Específico (Rateio Exclusivo)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Destine um montante específico para os favorecidos selecionados, escolhendo a camada de origem e seguindo as regras do ciclo (elegibilidade e fator % com redistribuição) ou exceções.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCreateDedicatedGroup}
                  className="min-h-[42px] px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95"
                >
                  <Plus size={15} />
                  <span>Novo Grupo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsDedicatedGroupsModalOpen(false)}
                  aria-label="Fechar gestão de grupos"
                  className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-5 bg-slate-50">
              {dedicatedGroups.length === 0 ? (
                <div className="bg-white border border-dashed border-teal-300 rounded-2xl p-6 sm:p-8 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 border border-teal-200 flex items-center justify-center mx-auto">
                    <Users size={24} />
                  </div>
                  <div className="space-y-1 max-w-lg mx-auto">
                    <h4 className="text-sm sm:text-base font-black text-slate-900">
                      Nenhum grupo de montante específico criado ainda
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-500">
                      Você pode selecionar favorecidos diretamente na grade principal (ou criar um grupo aqui), destinar um montante específico (ex.: R$ 5.000,00 retirados do Operacional para os Técnicos) e aplicar as regras do BPR com prévia Antes × Depois.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateDedicatedGroup}
                    className="min-h-[44px] px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center gap-2 shadow-md transition-all cursor-pointer active:scale-95"
                  >
                    <Plus size={16} />
                    <span>Criar Primeiro Grupo Específico</span>
                  </button>
                </div>
              ) : (
                dedicatedGroups.map(group => {
                  const memberIdsSet = new Set(group.members.map(m => m.employeeId));
                  const claimedByOtherGroup = new Map<string, string>();
                  dedicatedGroups.forEach(other => {
                    if (other.id === group.id || !other.enabled) return;
                    other.members.forEach(m => {
                      if (!claimedByOtherGroup.has(m.employeeId)) {
                        claimedByOtherGroup.set(m.employeeId, other.name || 'Outro Grupo');
                      }
                    });
                  });

                  const candidateMap = new Map<string, BprCandidateResult>();
                  summary.candidates.forEach(c => candidateMap.set(c.employeeId, c));

                  const effectiveEligibilityPolicy: BprDedicatedGroupEligibilityPolicy =
                    group.eligibilityPolicy ?? 'include_all_as_exception';
                  const effectiveApplyPerf = group.applyPerformanceFactor ?? false;
                  const effectiveReducedFactor = group.reducedFactorPct ?? 75;
                  const effectiveRedistribute = group.redistributePerformanceResidual ?? true;

                  const totalPct = Number(
                    group.members.reduce((acc, m) => acc + Math.max(0, Number(m.percentage || 0)), 0).toFixed(2)
                  );
                  const totalMemberAmt = Number(
                    group.members.reduce((acc, m) => acc + Math.max(0, Number(m.amount || 0)), 0).toFixed(2)
                  );
                  const groupSummary = (summary.dedicatedGroupSummaries || []).find(s => s.groupId === group.id);
                  const impactPreview = groupImpactPreviewMap.get(group.id);
                  const liveGroupSummary = impactPreview?.groupSummary ?? groupSummary;
                  const searchTerm = dedicatedMemberSearchByGroup[group.id] || '';
                  const roleFilter = dedicatedRoleFilterByGroup[group.id] || '';
                  const camadaPickFilter = dedicatedCamadaFilterByGroup[group.id] || '';
                  const eligPickFilter = dedicatedEligibilityFilterByGroup[group.id] || 'all';
                  const normSearch = normalizeSearchText(searchTerm);
                  const excludedSetForGroup = new Set(config.manuallyExcludedEmployeeIds || []);

                  const targetRoleFilterNorm = roleFilter ? normalizeSearchText(roleFilter) : '';
                  const preStatusCandidatesForGroup = summary.candidates.filter(c => {
                    if (targetRoleFilterNorm && normalizeSearchText(c.jobRole) !== targetRoleFilterNorm) return false;
                    if (camadaPickFilter && BprService.resolveCandidateVisualCamada(c) !== camadaPickFilter) return false;
                    if (!normSearch) return true;
                    const hay = normalizeSearchText(
                      `${c.name} ${c.corporateName || ''} ${c.responsibleName || ''} ${c.jobRole || ''} ${c.department || ''} ${c.company || ''}`
                    );
                    return hay.includes(normSearch);
                  });

                  const groupEligCounts = {
                    all: preStatusCandidatesForGroup.length,
                    eligible: preStatusCandidatesForGroup.filter(c => c.isEligible && !excludedSetForGroup.has(c.employeeId)).length,
                    ineligible: preStatusCandidatesForGroup.filter(c => !c.isEligible && !excludedSetForGroup.has(c.employeeId)).length,
                    excluded: preStatusCandidatesForGroup.filter(c => excludedSetForGroup.has(c.employeeId)).length,
                  };

                  const filteredCandidatesForGroup = preStatusCandidatesForGroup
                    .filter(c => {
                      const isManExcl = excludedSetForGroup.has(c.employeeId);
                      if (eligPickFilter === 'eligible') return c.isEligible && !isManExcl;
                      if (eligPickFilter === 'ineligible') return !c.isEligible && !isManExcl;
                      if (eligPickFilter === 'excluded') return isManExcl;
                      return true;
                    })
                    .sort((a, b) => {
                      const aSel = memberIdsSet.has(a.employeeId) ? 0 : 1;
                      const bSel = memberIdsSet.has(b.employeeId) ? 0 : 1;
                      if (aSel !== bSel) return aSel - bSel;
                      return (a.corporateName || a.name).localeCompare(b.corporateName || b.name, 'pt-BR');
                    });

                  const batchAddableIds = filteredCandidatesForGroup
                    .filter(c => {
                      const otherGroupName = claimedByOtherGroup.get(c.employeeId);
                      const isManExcl = (config.manuallyExcludedEmployeeIds || []).includes(c.employeeId);
                      return !otherGroupName && !isManExcl && !memberIdsSet.has(c.employeeId);
                    })
                    .map(c => c.employeeId);

                  const batchRemovableIds = filteredCandidatesForGroup
                    .filter(c => memberIdsSet.has(c.employeeId))
                    .map(c => c.employeeId);

                  const previewLayerKey: BprCamada | null =
                    group.fundingSource === 'E' ||
                    group.fundingSource === 'T' ||
                    group.fundingSource === 'O'
                      ? group.fundingSource
                      : null;

                  return (
                    <div
                      key={group.id}
                      className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 shadow-sm transition-all ${
                        group.enabled
                          ? activeEditingGroupId === group.id
                            ? 'border-teal-400 ring-2 ring-teal-500/20'
                            : 'border-teal-200'
                          : 'border-slate-200 opacity-80'
                      }`}
                    >
                      {/* Cabeçalho do Card de Grupo */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <div className="flex-1 min-w-[200px] space-y-1.5">
                          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Nome do Grupo / Cenário Específico
                          </label>
                          <input
                            type="text"
                            value={group.name}
                            maxLength={80}
                            onChange={e => handleUpdateDedicatedGroup(group.id, { name: e.target.value })}
                            placeholder="Ex: Técnicos Operacional, Equipe Projeto X..."
                            className="w-full min-h-[40px] bg-slate-50 border border-slate-200 focus:border-teal-500 focus:bg-white rounded-xl px-3 py-1.5 text-sm font-black text-slate-900 outline-none"
                          />
                        </div>

                        <div className="flex items-center gap-2 pt-4">
                          <button
                            type="button"
                            onClick={() => handleUpdateDedicatedGroup(group.id, { enabled: !group.enabled })}
                            className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                              group.enabled
                                ? 'bg-teal-50 text-teal-800 border-teal-300 hover:bg-teal-100'
                                : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                            }`}
                          >
                            {group.enabled ? '✓ Ativo' : 'Pausado'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteDedicatedGroup(group.id)}
                            aria-label={`Excluir grupo ${group.name}`}
                            title="Excluir grupo"
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      {/* Critério / Justificativa */}
                      <div>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                          Critério / Justificativa Executiva (exibida nos relatórios PDF)
                        </label>
                        <input
                          type="text"
                          value={group.criteriaDescription || ''}
                          maxLength={160}
                          onChange={e => handleUpdateDedicatedGroup(group.id, { criteriaDescription: e.target.value })}
                          placeholder="Ex: Destinação de R$ 5.000,00 da camada Operacional exclusivamente aos Técnicos conforme regras do BPR"
                          className="w-full min-h-[38px] bg-white border border-slate-200 focus:border-teal-500 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-700 outline-none"
                        />
                      </div>

                      {/* Parâmetros Financeiros do Grupo */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">
                            Montante do Grupo (R$)
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">R$</span>
                            <input
                              type="number"
                              min="0"
                              step="500"
                              disabled={group.distributionMode === 'amount'}
                              value={group.distributionMode === 'amount' ? totalMemberAmt : group.poolAmount}
                              onChange={e => {
                                const v = Math.max(0, parseFloat(e.target.value) || 0);
                                handleUpdateDedicatedGroup(group.id, { poolAmount: Number(v.toFixed(2)) });
                              }}
                              className={`w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border font-mono font-black text-sm outline-none ${
                                group.distributionMode === 'amount'
                                  ? 'bg-slate-50 border-slate-200 text-teal-800'
                                  : 'bg-white border-teal-300 text-teal-800 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15'
                              }`}
                            />
                          </div>
                          {group.distributionMode === 'amount' && (
                            <span className="text-[10px] text-teal-700 font-semibold block mt-0.5">
                              Soma automática dos valores por favorecido
                            </span>
                          )}
                        </div>

                        <div>
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">
                            Critério de Rateio entre Membros
                          </label>
                          <select
                            value={group.distributionMode}
                            onChange={e =>
                              handleUpdateDedicatedGroup(group.id, {
                                distributionMode: e.target.value as BprDedicatedGroupDistributionMode,
                              })
                            }
                            className="w-full min-h-[42px] bg-white border border-slate-300 focus:border-teal-500 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none"
                          >
                            <option value="equal">Igualitário entre selecionados</option>
                            <option value="percentage">Percentual (%) por favorecido</option>
                            <option value="amount">Valor Absoluto (R$) por favorecido</option>
                          </select>
                        </div>

                        <div>
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">
                            Origem do Recurso
                          </label>
                          <select
                            value={
                              group.fundingSource === 'selected_layers' &&
                              (!group.fundingSourceLayers ||
                                (group.fundingSourceLayers.length === 2 &&
                                  group.fundingSourceLayers.includes('E') &&
                                  group.fundingSourceLayers.includes('T')))
                                ? 'et_proportional'
                                : group.fundingSource
                            }
                            onChange={e => {
                              const rawVal = e.target.value;
                              if (rawVal === 'et_proportional') {
                                handleUpdateDedicatedGroup(group.id, {
                                  fundingSource: 'selected_layers',
                                  fundingSourceLayers: ['E', 'T'],
                                });
                                return;
                              }
                              const nextSrc = rawVal as BprDedicatedGroupFundingSource;
                              handleUpdateDedicatedGroup(group.id, {
                                fundingSource: nextSrc,
                                ...(nextSrc === 'selected_layers' && (!group.fundingSourceLayers || group.fundingSourceLayers.length === 0)
                                  ? { fundingSourceLayers: ['E', 'T'] }
                                  : {}),
                              });
                            }}
                            className="w-full min-h-[42px] bg-white border border-slate-300 focus:border-teal-500 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none"
                          >
                            <option value="et_proportional">Abater proporcionalmente de Estratégico (E) + Tático (T)</option>
                            <option value="extra_bonus">Acréscimo Extra ao Total (Não Abate)</option>
                            <option value="selected_layers">Abater de Níveis Específicos (Personalizar E / T / O)</option>
                            <option value="total_pool">Abater do Bolo Geral (Proporcional E/T/O)</option>
                            <option value="E">Abater da Camada Estratégico (E)</option>
                            <option value="T">Abater da Camada Tático (T)</option>
                            <option value="O">Abater da Camada Operacional (O)</option>
                          </select>
                          {group.fundingSource === 'selected_layers' && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {(['E', 'T', 'O'] as BprCamada[]).map(lk => {
                                const currentLayers = group.fundingSourceLayers && group.fundingSourceLayers.length > 0
                                  ? group.fundingSourceLayers
                                  : ['E', 'T'];
                                const isSel = currentLayers.includes(lk);
                                return (
                                  <button
                                    key={lk}
                                    type="button"
                                    onClick={() => {
                                      if (isSel && currentLayers.length <= 1) return;
                                      const nextRaw = isSel ? currentLayers.filter(x => x !== lk) : [...currentLayers, lk];
                                      const nextSorted = (['E', 'T', 'O'] as BprCamada[]).filter(x => nextRaw.includes(x));
                                      handleUpdateDedicatedGroup(group.id, { fundingSourceLayers: nextSorted });
                                    }}
                                    className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer inline-flex items-center gap-1 ${
                                      isSel
                                        ? 'bg-teal-600 text-white border-teal-700'
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    {isSel && <Check size={12} />}
                                    <span>{lk === 'E' ? 'Estratégico (E)' : lk === 'T' ? 'Tático (T)' : 'Operacional (O)'}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bloco: Regras do Grupo (Elegibilidade & Fator de Desempenho + Redistribuição) */}
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 block">
                          Regras do Grupo (Elegibilidade &amp; Fator de Desempenho)
                        </span>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-[11px] font-bold text-slate-600 block mb-1">
                              Elegibilidade dentro do Grupo:
                            </label>
                            <select
                              value={effectiveEligibilityPolicy}
                              onChange={e =>
                                handleUpdateDedicatedGroup(group.id, {
                                  eligibilityPolicy: e.target.value as BprDedicatedGroupEligibilityPolicy,
                                })
                              }
                              className="w-full min-h-[40px] bg-white border border-slate-300 focus:border-teal-500 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 outline-none"
                            >
                              <option value="follow_bpr_rules">Seguir regras do BPR (apenas elegíveis dividem)</option>
                              <option value="include_all_as_exception">Incluir todos selecionados como exceção</option>
                            </select>
                          </div>

                          <div>
                            <label className="text-[11px] font-bold text-slate-600 block mb-1">
                              Fator Meta 90%–99% (%), salvo ajuste individual:
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                disabled={!effectiveApplyPerf}
                                aria-label={`Percentual de fator reduzido do grupo ${group.name}`}
                                value={effectiveReducedFactor}
                                onChange={e => {
                                  const v = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
                                  handleUpdateDedicatedGroup(group.id, { reducedFactorPct: Number(v.toFixed(1)) });
                                }}
                                className={`w-24 min-h-[40px] rounded-xl border px-3 py-1.5 text-right font-mono font-black text-xs outline-none ${
                                  effectiveApplyPerf
                                    ? 'bg-white border-teal-300 text-teal-900 focus:border-teal-500'
                                    : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                }`}
                              />
                              <span className="text-xs font-black text-slate-500">%</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={effectiveApplyPerf}
                              onChange={e =>
                                handleUpdateDedicatedGroup(group.id, {
                                  applyPerformanceFactor: e.target.checked,
                                  reducedFactorPct: group.reducedFactorPct ?? 75,
                                  redistributePerformanceResidual: group.redistributePerformanceResidual ?? true,
                                })
                              }
                              className="w-4 h-4 rounded text-teal-600 border-slate-300 cursor-pointer"
                            />
                            <span>Aplicar fator de metas/desempenho do BPR</span>
                          </label>

                          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={effectiveRedistribute}
                              onChange={e =>
                                handleUpdateDedicatedGroup(group.id, {
                                  redistributePerformanceResidual: e.target.checked,
                                })
                              }
                              className="w-4 h-4 rounded text-teal-600 border-slate-300 cursor-pointer"
                            />
                            <span>Redistribuir em cascata (&lt;90% → ≥90%; diferença 90%-99% → 100%)</span>
                          </label>
                        </div>
                        <p className="text-[11px] font-medium text-slate-600 bg-white/80 border border-slate-200 rounded-lg px-2.5 py-1.5 leading-snug">
                          <strong className="font-bold text-slate-800">Regra de faixas:</strong> 100% = 100% bônus · 90%–99% = {effectiveReducedFactor}% bônus (diferença redistribuída aos 100%) · &lt; 90% = 0% (redistribuído aos ≥ 90%).
                        </p>
                      </div>

                      {/* Quadro Executivo: Impacto Antes x Depois */}
                      {impactPreview && (
                        <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 sm:p-4 space-y-2.5">
                          <span className="text-[11px] font-black uppercase tracking-wider text-sky-900 block">
                            Prévia de Impacto Executivo (Antes × Depois deste Grupo)
                          </span>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="bg-white border border-sky-200 rounded-xl p-3 space-y-1">
                              <span className="text-[10px] font-black uppercase text-slate-400 block">
                                {previewLayerKey
                                  ? `Camada de Origem: ${
                                      previewLayerKey === 'E'
                                        ? 'Estratégico (E)'
                                        : previewLayerKey === 'T'
                                          ? 'Tático (T)'
                                          : 'Operacional (O)'
                                    }`
                                  : group.fundingSource === 'selected_layers'
                                    ? `Abatimento Proporcional (${((group.fundingSourceLayers && group.fundingSourceLayers.length > 0 ? group.fundingSourceLayers : ['E', 'T']) as BprCamada[]).join(' + ')})`
                                    : group.fundingSource === 'extra_bonus'
                                      ? 'Impacto no Montante Total (Acréscimo Extra)'
                                      : 'Impacto no Bolo Geral (E + T + O)'}
                              </span>
                              {previewLayerKey ? (
                                <div className="font-mono space-y-0.5">
                                  <div className="text-slate-600">
                                    <span className="font-sans font-semibold">Antes:</span>{' '}
                                    <strong>{formatCurrency(impactPreview.beforeLayers[previewLayerKey].totalLayerAmount)}</strong> ÷{' '}
                                    {impactPreview.beforeLayers[previewLayerKey].eligibleCount}p ={' '}
                                    <strong>{formatCurrency(impactPreview.beforeLayers[previewLayerKey].amountPerEligible)}</strong>/p
                                  </div>
                                  <div className="text-sky-900">
                                    <span className="font-sans font-semibold">Depois:</span>{' '}
                                    <strong>{formatCurrency(impactPreview.afterLayers[previewLayerKey].totalLayerAmount)}</strong> ÷{' '}
                                    {impactPreview.afterLayers[previewLayerKey].eligibleCount}p ={' '}
                                    <strong className="text-emerald-700">{formatCurrency(impactPreview.afterLayers[previewLayerKey].amountPerEligible)}</strong>/p
                                  </div>
                                </div>
                              ) : group.fundingSource === 'selected_layers' ? (
                                <div className="font-mono space-y-1">
                                  {((['E', 'T', 'O'] as BprCamada[]).filter(k =>
                                    (group.fundingSourceLayers && group.fundingSourceLayers.length > 0
                                      ? group.fundingSourceLayers
                                      : ['E', 'T']
                                    ).includes(k)
                                  )).map(lk => (
                                    <div key={lk} className="text-[11px] flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 last:border-b-0 pb-0.5 last:pb-0">
                                      <span className="font-sans font-bold text-slate-700">Camada {lk}:</span>
                                      <span>
                                        <span className="text-slate-500">{formatCurrency(impactPreview.beforeLayers[lk].totalLayerAmount)}</span>
                                        <span className="mx-1 text-slate-400">→</span>
                                        <strong className="text-sky-900">{formatCurrency(impactPreview.afterLayers[lk].totalLayerAmount)}</strong>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="font-mono space-y-0.5">
                                  <div className="text-slate-600">
                                    <span className="font-sans font-semibold">Antes:</span>{' '}
                                    <strong>{formatCurrency(impactPreview.baseTotalPool)}</strong>
                                  </div>
                                  <div className="text-sky-900">
                                    <span className="font-sans font-semibold">Depois:</span>{' '}
                                    <strong>{formatCurrency(impactPreview.afterTotalPool)}</strong>
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="bg-white border border-teal-200 rounded-xl p-3 space-y-1">
                              <span className="text-[10px] font-black uppercase text-teal-700 block">
                                Resultado deste Grupo ({group.name || 'Grupo'})
                              </span>
                              {impactPreview.groupSummary ? (
                                <div className="font-mono space-y-0.5">
                                  <div className="text-slate-700">
                                    <span className="font-sans font-semibold">Montante:</span>{' '}
                                    <strong className="text-teal-900">{formatCurrency(impactPreview.groupSummary.poolAmount)}</strong> ·{' '}
                                    <span className="font-sans">
                                      {impactPreview.groupSummary.eligibleMemberCount ?? impactPreview.groupSummary.memberCount} eleg.
                                      {(impactPreview.groupSummary.ineligibleMemberCount || 0) > 0
                                        ? ` (+${impactPreview.groupSummary.ineligibleMemberCount} inel.)`
                                        : ''}
                                    </span>
                                  </div>
                                  <div className="text-emerald-700 font-bold">
                                    <span className="font-sans font-semibold text-slate-600">Alocado:</span>{' '}
                                    {formatCurrency(impactPreview.groupSummary.allocatedTotal)}
                                    {(impactPreview.groupSummary.eligibleMemberCount ?? impactPreview.groupSummary.memberCount) > 0 && (
                                      <span className="text-slate-500 font-normal">
                                        {' '}(méd. {formatCurrency(impactPreview.groupSummary.amountPerEligible || 0)}/p)
                                      </span>
                                    )}
                                  </div>
                                  {(impactPreview.groupSummary.eligibleMemberCount ?? impactPreview.groupSummary.memberCount) > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-1 font-sans">
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        100%: {impactPreview.groupSummary.tierFullCount ?? 0}
                                      </span>
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                        90%–99%: {impactPreview.groupSummary.tierPartialCount ?? 0}
                                      </span>
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                                        &lt;90%: {impactPreview.groupSummary.tierZeroCount ?? 0}
                                      </span>
                                    </div>
                                  )}
                                  {((impactPreview.groupSummary.redistributedStep1Amount || 0) > 0 ||
                                    (impactPreview.groupSummary.redistributedStep2Amount || 0) > 0 ||
                                    (impactPreview.groupSummary.residualAmount || 0) > 0.005) && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-1 font-sans">
                                      {(impactPreview.groupSummary.redistributedStep1Amount || 0) > 0 && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200">
                                          Etapa 1 (&lt;90% → ≥90%):{' '}
                                          <span className="font-mono">
                                            {formatCurrency(impactPreview.groupSummary.redistributedStep1Amount || 0)}
                                          </span>
                                        </span>
                                      )}
                                      {(impactPreview.groupSummary.redistributedStep2Amount || 0) > 0 && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                          Etapa 2 (90%–99% → 100%):{' '}
                                          <span className="font-mono">
                                            {formatCurrency(impactPreview.groupSummary.redistributedStep2Amount || 0)}
                                          </span>
                                        </span>
                                      )}
                                      {(impactPreview.groupSummary.residualAmount || 0) > 0.005 && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                                          Saldo residual:{' '}
                                          <span className="font-mono">
                                            {formatCurrency(impactPreview.groupSummary.residualAmount)}
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400 italic block">
                                  Selecione ao menos 1 favorecido para calcular o impacto.
                                </span>
                              )}
                            </div>
                          </div>

                          {impactPreview.hasFundingOverflow && (
                            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-3 py-2 text-xs font-bold flex items-center gap-2">
                              <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                              <span>
                                Atenção: o montante do grupo excede o saldo disponível da camada em {formatCurrency(impactPreview.overflowAmount)}; o excedente será abatido proporcionalmente das demais camadas.
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Membros Selecionados & Critérios Individuais */}
                      <div className="bg-teal-50/50 border border-teal-200/80 rounded-xl p-3 sm:p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-black text-teal-900 uppercase tracking-wider">
                            Membros Selecionados ({group.members.length})
                          </span>

                          <div className="flex flex-wrap items-center gap-2">
                            {group.distributionMode === 'percentage' && group.members.length > 0 && (
                              <>
                                <span
                                  className={`text-[11px] font-black font-mono px-2 py-0.5 rounded-full border ${
                                    Math.abs(totalPct - 100) <= 0.05
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-300'
                                  }`}
                                >
                                  Soma: {formatPctPtBr(totalPct)} {Math.abs(totalPct - 100) <= 0.05 ? '✓' : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDistributeDedicatedGroupEquallyPct(group.id)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 text-teal-800 border border-teal-300 text-[11px] font-black cursor-pointer"
                                >
                                  Dividir Igual (%)
                                </button>
                              </>
                            )}
                            {liveGroupSummary && (
                              <span className="text-xs font-black font-mono text-teal-900 bg-white border border-teal-200 px-2.5 py-0.5 rounded-full">
                                Alocado: {formatCurrency(liveGroupSummary.allocatedTotal)}
                              </span>
                            )}
                          </div>
                        </div>

                        {group.members.length === 0 ? (
                          <p className="text-xs text-slate-500 italic">
                            Selecione favorecidos na lista abaixo (ou diretamente na grade principal) para incluí-los neste grupo.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {group.members.map(m => {
                              const cand = candidateMap.get(m.employeeId);
                              const labelName = cand
                                ? (cand.corporateName || cand.name)
                                : m.employeeId;
                              const isActiveCalculated = Boolean(config.allowDedicatedGroups && group.enabled && cand && cand.dedicatedGroupId === group.id);
                              const isIneligibleInGroup = isActiveCalculated
                                ? !cand?.isEligible
                                : Boolean(cand && effectiveEligibilityPolicy === 'follow_bpr_rules' && !cand.isEligible);
                              const isExceptionApplied = Boolean(cand && cand.ineligibilityReasons.length > 0 && !isIneligibleInGroup);

                              const fallbackRawShare =
                                group.distributionMode === 'equal'
                                  ? (group.members.length > 0 ? Number((group.poolAmount / group.members.length).toFixed(2)) : 0)
                                  : group.distributionMode === 'percentage'
                                    ? Number(((group.poolAmount * Math.max(0, Number(m.percentage || 0))) / 100).toFixed(2))
                                    : Math.max(0, Number(m.amount || 0));
                              const fallbackPct =
                                group.distributionMode === 'equal'
                                  ? (group.members.length > 0 ? Number((100 / group.members.length).toFixed(1)) : 0)
                                  : group.distributionMode === 'percentage'
                                    ? Number(m.percentage || 0)
                                    : (totalMemberAmt > 0 ? Number(((fallbackRawShare / totalMemberAmt) * 100).toFixed(1)) : 0);

                              const defaultScoreNum = !effectiveApplyPerf
                                ? 100
                                : cand?.monthlyAverageScore !== undefined &&
                                    cand?.monthlyAverageScore !== null &&
                                    !Number.isNaN(Number(cand.monthlyAverageScore))
                                  ? Math.min(100, Math.max(0, Number(cand.monthlyAverageScore)))
                                  : (cand?.performanceFactor ?? 1.0) >= 1.0
                                    ? 100
                                    : (cand?.performanceFactor ?? 1.0) > 0
                                      ? 95
                                      : 0;
                              const defaultCycleFactorPlaceholder = String(Math.round(defaultScoreNum * 100) / 100);
                              const hasCustomScore =
                                m.customFactorPct !== undefined &&
                                m.customFactorPct !== null &&
                                !Number.isNaN(Number(m.customFactorPct));
                              const scoreForBadge = hasCustomScore
                                ? Math.min(100, Math.max(0, Number(m.customFactorPct)))
                                : defaultScoreNum;
                              const resolvedTierInfo = isIneligibleInGroup
                                ? { tier: 'zero' as const, rightPct: 0 }
                                : BprService.resolveDedicatedFactorRightPct(
                                    isActiveCalculated && cand?.dedicatedGroupScorePct !== undefined && !hasCustomScore
                                      ? cand.dedicatedGroupScorePct
                                      : scoreForBadge,
                                    effectiveReducedFactor
                                  );

                              const liveShare = isActiveCalculated
                                ? (cand?.isEligible ? (cand.rateioAmount ?? cand.allocatedAmount ?? 0) : 0)
                                : (isIneligibleInGroup ? 0 : Number((fallbackRawShare * (resolvedTierInfo.rightPct / 100)).toFixed(2)));
                              const livePct = isActiveCalculated
                                ? (cand?.dedicatedGroupSharePct || 0)
                                : (isIneligibleInGroup ? 0 : fallbackPct);

                              return (
                                <div
                                  key={m.employeeId}
                                  className={`bg-white border rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                                    isIneligibleInGroup ? 'border-rose-200 bg-rose-50/40' : 'border-teal-200/80'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <strong className="text-xs sm:text-sm font-black text-slate-900 truncate">
                                        {labelName}
                                      </strong>
                                      {cand && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                          {cand.camada} · {cand.company}
                                        </span>
                                      )}
                                      {isIneligibleInGroup ? (
                                        <span
                                          className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200"
                                          title={cand?.ineligibilityReasons.join(', ')}
                                        >
                                          Inelegível pela regra BPR (R$ 0,00)
                                        </span>
                                      ) : isExceptionApplied && (
                                        <span
                                          className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                                          title={cand?.ineligibilityReasons.join(', ')}
                                        >
                                          Exceção incluída
                                        </span>
                                      )}
                                    </div>
                                    {cand && (
                                      <span className="text-[11px] text-slate-400 block truncate">
                                        {cand.jobRole} · {cand.department}
                                        {isActiveCalculated && (cand.dedicatedGroupRedistributedBonus || 0) > 0 && (
                                          <span className="text-emerald-700 font-bold ml-1.5">
                                            · +{formatCurrency(cand.dedicatedGroupRedistributedBonus || 0)} redistribuído
                                          </span>
                                        )}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {group.distributionMode === 'percentage' && (
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="number"
                                          min="0"
                                          max="100"
                                          step="1"
                                          aria-label={`Percentual para ${labelName}`}
                                          value={m.percentage || ''}
                                          placeholder="0"
                                          onChange={e =>
                                            handleUpdateDedicatedMemberValue(group.id, m.employeeId, 'percentage', e.target.value)
                                          }
                                          className="w-20 min-h-[38px] bg-slate-50 border border-teal-300 rounded-lg px-2 py-1 text-right font-mono font-black text-xs text-teal-900 outline-none focus:bg-white focus:border-teal-500"
                                        />
                                        <span className="text-xs font-black text-slate-500">%</span>
                                      </div>
                                    )}

                                    {group.distributionMode === 'amount' && (
                                      <div className="relative">
                                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">R$</span>
                                        <input
                                          type="number"
                                          min="0"
                                          step="100"
                                          aria-label={`Valor em reais para ${labelName}`}
                                          value={m.amount || ''}
                                          placeholder="0,00"
                                          onChange={e =>
                                            handleUpdateDedicatedMemberValue(group.id, m.employeeId, 'amount', e.target.value)
                                          }
                                          className="w-28 min-h-[38px] pl-7 pr-2 py-1 bg-slate-50 border border-teal-300 rounded-lg text-right font-mono font-black text-xs text-teal-900 outline-none focus:bg-white focus:border-teal-500"
                                        />
                                      </div>
                                    )}

                                    {/* Campo editável de Meta / Fator % do favorecido dentro do grupo (regra 100% / 75% / 0%) */}
                                    <div
                                      className="flex items-center gap-1 flex-wrap"
                                      title="Fator/Meta (%) informada: 100% = 100% de direito; 90%-99% = fator reduzido (padrão 75%); <90% = 0% (sem direito)"
                                    >
                                      <span className="text-[10px] font-bold text-slate-500 uppercase">Meta/Fator:</span>
                                      <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="1"
                                        disabled={isIneligibleInGroup}
                                        aria-label={`Fator percentual para ${labelName}`}
                                        value={m.customFactorPct !== undefined ? m.customFactorPct : ''}
                                        placeholder={isIneligibleInGroup ? '0' : defaultCycleFactorPlaceholder}
                                        onChange={e =>
                                          handleUpdateDedicatedMemberFactor(group.id, m.employeeId, e.target.value)
                                        }
                                        className={`w-16 min-h-[38px] rounded-lg border px-1.5 py-1 text-right font-mono font-black text-xs outline-none ${
                                          isIneligibleInGroup
                                            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                            : resolvedTierInfo.tier === 'zero'
                                              ? 'bg-rose-50 border-rose-300 text-rose-900 focus:border-rose-500'
                                              : resolvedTierInfo.tier === 'partial'
                                                ? 'bg-amber-50 border-amber-300 text-amber-900 focus:border-amber-500'
                                                : 'bg-slate-50 border-slate-200 text-slate-700 focus:bg-white focus:border-teal-500'
                                        }`}
                                      />
                                      <span className="text-[11px] font-black text-slate-500">%</span>
                                      {!isIneligibleInGroup && (
                                        <span
                                          className={`text-[10px] font-black px-1.5 py-0.5 rounded border whitespace-nowrap ${
                                            resolvedTierInfo.tier === 'full'
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : resolvedTierInfo.tier === 'partial'
                                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                : 'bg-rose-50 text-rose-700 border-rose-200'
                                          }`}
                                        >
                                          {resolvedTierInfo.tier === 'zero'
                                            ? '→ 0% (sem dir.)'
                                            : `→ ${resolvedTierInfo.rightPct}% dir.`}
                                        </span>
                                      )}
                                    </div>

                                    <div className="text-right font-mono min-w-[92px]">
                                      <strong
                                        className={`text-xs font-black block ${
                                          isIneligibleInGroup || liveShare === 0 ? 'text-rose-500' : 'text-emerald-700'
                                        }`}
                                      >
                                        {formatCurrency(liveShare)}
                                      </strong>
                                      <span className="text-[10px] font-bold text-slate-400 block">
                                        {formatPctPtBr(livePct)}
                                      </span>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => handleToggleDedicatedGroupMember(group.id, m.employeeId)}
                                      aria-label={`Remover ${labelName} do grupo`}
                                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    >
                                      <X size={15} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Seletor de Favorecidos para o Grupo com Seleção em Lote */}
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <div className="relative sm:col-span-6">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={searchTerm}
                              onChange={e =>
                                setDedicatedMemberSearchByGroup(prev => ({ ...prev, [group.id]: e.target.value }))
                              }
                              placeholder="Buscar por nome, atuação ou empresa..."
                              className="w-full min-h-[40px] bg-white border border-slate-200 focus:border-teal-500 rounded-xl pl-9 pr-8 py-1.5 text-xs text-slate-800 outline-none"
                            />
                            {searchTerm && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDedicatedMemberSearchByGroup(prev => ({ ...prev, [group.id]: '' }))
                                }
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>

                          <div className="sm:col-span-3">
                            <select
                              aria-label={`Filtrar atuação para adicionar ao grupo ${group.name}`}
                              value={roleFilter}
                              onChange={e =>
                                setDedicatedRoleFilterByGroup(prev => ({ ...prev, [group.id]: e.target.value }))
                              }
                              className="w-full min-h-[40px] bg-white border border-slate-200 focus:border-teal-500 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                            >
                              <option value="">Todas as Atuações</option>
                              {availableJobRoles.map(r => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3">
                            <select
                              aria-label={`Filtrar camada para adicionar ao grupo ${group.name}`}
                              value={camadaPickFilter}
                              onChange={e =>
                                setDedicatedCamadaFilterByGroup(prev => ({ ...prev, [group.id]: e.target.value }))
                              }
                              className="w-full min-h-[40px] bg-white border border-slate-200 focus:border-teal-500 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                            >
                              <option value="">Todas as Camadas</option>
                              <option value="O_PJ">Operacional - PJ (O-PJ)</option>
                              <option value="O_CLT">Operacional - CLT (O-CLT)</option>
                              <option value="T">Tático (T)</option>
                              <option value="E">Estratégico (E)</option>
                            </select>
                          </div>
                        </div>

                        {/* Filtros de Elegibilidade (Todos / Elegíveis / Inelegíveis / Excluídos) & Seleção em Lote */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1">
                            {([
                              { key: 'all', label: `Todos (${groupEligCounts.all})` },
                              { key: 'eligible', label: `Elegíveis (${groupEligCounts.eligible})` },
                              { key: 'ineligible', label: `Inelegíveis (${groupEligCounts.ineligible})` },
                              { key: 'excluded', label: `Excluídos (${groupEligCounts.excluded})` },
                            ] as const).map(tab => (
                              <button
                                key={tab.key}
                                type="button"
                                onClick={() =>
                                  setDedicatedEligibilityFilterByGroup(prev => ({ ...prev, [group.id]: tab.key }))
                                }
                                className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer transition-all ${
                                  eligPickFilter === tab.key
                                    ? tab.key === 'ineligible' || tab.key === 'excluded'
                                      ? 'bg-rose-600 text-white border-rose-700'
                                      : tab.key === 'eligible'
                                        ? 'bg-emerald-600 text-white border-emerald-700'
                                        : 'bg-slate-800 text-white border-slate-900'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={batchAddableIds.length === 0}
                              onClick={() => handleBatchSelectDedicatedMembers(group.id, batchAddableIds, 'add')}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 disabled:opacity-40 text-teal-800 border border-teal-300 text-[11px] font-black cursor-pointer"
                            >
                              Marcar filtrados ({batchAddableIds.length})
                            </button>
                            {batchRemovableIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleBatchSelectDedicatedMembers(group.id, batchRemovableIds, 'remove')}
                                className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 text-[11px] font-bold cursor-pointer"
                              >
                                Desmarcar filtrados ({batchRemovableIds.length})
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                          {filteredCandidatesForGroup.length === 0 ? (
                            <div className="py-6 text-center text-xs text-slate-400">
                              Nenhum favorecido encontrado para essa busca.
                            </div>
                          ) : (
                            filteredCandidatesForGroup.map(c => {
                              const isSelected = memberIdsSet.has(c.employeeId);
                              const otherGroupName = claimedByOtherGroup.get(c.employeeId);
                              const isManExcl = (config.manuallyExcludedEmployeeIds || []).includes(c.employeeId);
                              const isDisabled = Boolean(otherGroupName || isManExcl);
                              const isExceptionCandidate = c.ineligibilityReasons.length > 0 && !isManExcl;
                              const label = c.corporateName || c.name;

                              return (
                                <label
                                  key={c.employeeId}
                                  className={`flex items-center justify-between gap-2 px-3 py-2.5 text-xs transition-colors ${
                                    isDisabled
                                      ? 'opacity-75 bg-slate-50'
                                      : isSelected
                                        ? 'bg-teal-50/70 cursor-pointer'
                                        : 'hover:bg-slate-50 cursor-pointer'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                      type="checkbox"
                                      disabled={isDisabled}
                                      checked={isSelected}
                                      onChange={() => handleToggleDedicatedGroupMember(group.id, c.employeeId)}
                                      className="w-4 h-4 rounded text-teal-600 border-slate-300 shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <strong className="text-slate-900 font-bold block truncate">{label}</strong>
                                      <span className="text-[11px] text-slate-400 block truncate">
                                        {c.jobRole} · {c.company} · Camada {c.camada}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {otherGroupName ? (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                                        Em: {otherGroupName}
                                      </span>
                                    ) : isManExcl ? (
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
                                          Excluído
                                        </span>
                                        <button
                                          type="button"
                                          onClick={ev => {
                                            ev.preventDefault();
                                            setConfig(prev => ({
                                              ...prev,
                                              manuallyExcludedEmployeeIds: (prev.manuallyExcludedEmployeeIds || []).filter(
                                                id => id !== c.employeeId
                                              ),
                                              dedicatedGroups: (prev.dedicatedGroups || []).map(gItem => {
                                                if (gItem.id !== group.id) return gItem;
                                                if (gItem.members.some(m => m.employeeId === c.employeeId)) return gItem;
                                                return {
                                                  ...gItem,
                                                  members: [...gItem.members, { employeeId: c.employeeId, percentage: 0, amount: 0 }],
                                                };
                                              }),
                                            }));
                                          }}
                                          className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                                        >
                                          Reativar e Incluir
                                        </button>
                                      </div>
                                    ) : isExceptionCandidate ? (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                        {effectiveEligibilityPolicy === 'follow_bpr_rules' ? 'Inelegível BPR' : 'Exceção permitida'}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        Elegível
                                      </span>
                                    )}
                                  </div>
                                </label>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-6 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs font-mono space-y-0.5">
                <span className="font-sans text-[11px] font-bold text-slate-500 block">
                  {summary.dedicatedGroupsCount || 0} grupo(s) ativo(s) · {summary.dedicatedMembersCount || 0} favorecido(s) elegível(is)
                </span>
                <strong className="text-sm font-black text-teal-800 block">
                  Total Alocado nos Grupos: {formatCurrency(summary.dedicatedGroupsAllocatedTotal || 0)}
                </strong>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDedicatedGroupsModalOpen(false)}
                  className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfig(prev => ({ ...prev, allowDedicatedGroups: true }));
                    setIsDedicatedGroupsModalOpen(false);
                  }}
                  className="min-h-[44px] px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
                >
                  <Check size={15} />
                  <span>Aplicar no Cockpit p/ Análise</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE EDIÇÃO DO VALOR RATEADO COM REDISTRIBUIÇÃO POR CAMADA */}
      {rateioEditCandidate && (
        <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in">
          <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-black text-base flex items-center gap-2">
                  <Edit3 size={17} className="text-sky-400 shrink-0" />
                  <span className="truncate">Editar Valor Rateado Individual</span>
                </h3>
                <p className="text-xs text-slate-300 mt-0.5 truncate">
                  {rateioEditCandidate.corporateName || rateioEditCandidate.name} · {rateioEditCandidate.camadaLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRateioEditCandidate(null)}
                aria-label="Fechar edição de valor rateado"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Resumo Antes / Novo */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Valor Rateado Original</span>
                  <strong className="text-sm font-black font-mono text-slate-800">
                    {formatCurrency(rateioEditOrigAmount)}
                  </strong>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    {rateioEditDiff > 0 ? 'Sobra p/ Distribuir' : rateioEditDiff < 0 ? 'Diferença p/ Abater' : 'Sem Diferença'}
                  </span>
                  <strong className={`text-sm font-black font-mono ${
                    rateioEditDiff > 0 ? 'text-emerald-700' : rateioEditDiff < 0 ? 'text-amber-700' : 'text-slate-500'
                  }`}>
                    {rateioEditDiff > 0
                      ? `+${formatCurrency(rateioEditDiff)}`
                      : rateioEditDiff < 0
                        ? `-${formatCurrency(Math.abs(rateioEditDiff))}`
                        : 'R$ 0,00'}
                  </strong>
                </div>
              </div>

              {/* Input do Novo Valor Rateado */}
              <div>
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1.5">
                  Novo Valor Rateado (R$)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">R$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={rateioEditAmountInput}
                    onChange={e => setRateioEditAmountInput(e.target.value)}
                    className="w-full min-h-[46px] pl-10 pr-4 py-2 rounded-xl border border-slate-300 focus:border-sky-500 bg-white font-mono font-black text-base text-slate-900 outline-none"
                    placeholder="0.00"
                  />
                </div>
              </div>

              {/* Seleção da(s) Camada(s) para Distribuição / Abatimento da Diferença */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                  {rateioEditDiff >= 0
                    ? 'Onde distribuir a diferença excedente? (1 ou mais níveis)'
                    : 'De onde abater a diferença adicional? (1 ou mais níveis)'}
                </label>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {rateioEditDiff >= 0
                    ? 'O saldo liberado por este favorecido será rateado proporcionalmente entre os elegíveis não editados da(s) camada(s) marcada(s).'
                    : 'O acréscimo concedido será abatido proporcionalmente da(s) camada(s) marcada(s), mantendo o montante global equilibrado.'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {([
                    { key: 'E' as BprCamada, label: 'Estratégico (E)' },
                    { key: 'T' as BprCamada, label: 'Tático (T)' },
                    { key: 'O' as BprCamada, label: 'Operacional (O)' },
                  ]).map(item => {
                    const selected = rateioEditTargetLayers.includes(item.key);
                    const layerNet = summary.layers[item.key]?.totalLayerAmount ?? 0;
                    const layerElig = summary.layers[item.key]?.eligibleCount ?? 0;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleToggleRateioTargetLayer(item.key)}
                        className={`min-h-[54px] p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                          selected
                            ? 'bg-sky-50 border-sky-400 text-sky-900 ring-2 ring-sky-500/15'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-black">{item.label}</span>
                          {selected && <Check size={14} className="text-sky-600 shrink-0" />}
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 block">
                          {layerElig} eleg. · {formatCurrency(layerNet)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Prévia de Impacto nas Camadas */}
              {rateioEditPreviewSummary && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <span className="text-[10px] font-black uppercase text-slate-500 block">
                    Prévia de Distribuição Real Pós-Ajuste (Antes → Depois)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                    {(['E', 'T', 'O'] as BprCamada[]).map(k => {
                      const beforeAmt = summary.layers[k].realDistributedAmount ?? summary.layers[k].totalLayerAmount;
                      const afterAmt = rateioEditPreviewSummary.layers[k].realDistributedAmount ?? rateioEditPreviewSummary.layers[k].totalLayerAmount;
                      const beforePct = summary.layers[k].allocatedPercentage;
                      const afterPct = rateioEditPreviewSummary.layers[k].allocatedPercentage;
                      const delta = Number((afterAmt - beforeAmt).toFixed(2));
                      return (
                        <div key={k} className="bg-white border border-slate-200 rounded-lg p-2">
                          <div className="flex items-center justify-between font-sans font-bold text-slate-700">
                            <span>Camada {k}</span>
                            <span className="text-[10px] text-sky-700">{afterPct.toFixed(1).replace('.', ',')}%</span>
                          </div>
                          <div className="text-xs font-black text-slate-900 mt-0.5">{formatCurrency(afterAmt)}</div>
                          <div className={`text-[10px] font-bold ${
                            delta > 0.01 ? 'text-emerald-700' : delta < -0.01 ? 'text-rose-700' : 'text-slate-400'
                          }`}>
                            {delta > 0.01 ? `+${formatCurrency(delta)}` : delta < -0.01 ? formatCurrency(delta) : `${beforePct.toFixed(1).replace('.', ',')}% (sem dif.)`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Opção de Travar Valor */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/80 border border-amber-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rateioEditLockOnApply}
                  onChange={e => setRateioEditLockOnApply(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-amber-600 cursor-pointer shrink-0"
                />
                <div className="text-xs leading-snug">
                  <strong className="font-black text-amber-900 flex items-center gap-1.5">
                    <Lock size={13} className="text-amber-700 shrink-0" />
                    <span>Fixar / travar este valor (imune a novas redistribuições)</span>
                  </strong>
                  <span className="text-[11px] text-amber-800/80 block mt-0.5">
                    Quando marcado, ajustes posteriores em outras pessoas ou camadas não alteram este valor.
                  </span>
                </div>
              </label>

              {/* Justificativa Opcional */}
              <div>
                <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1.5">
                  Justificativa / Nota de Auditoria (Opcional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={rateioEditReasonInput}
                  onChange={e => setRateioEditReasonInput(e.target.value)}
                  placeholder="Ex.: Ajuste proporcional acordado com a diretoria"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 focus:border-sky-500 bg-white text-xs text-slate-800 outline-none"
                />
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
              {(rateioEditCandidate.isValueLocked || rateioEditCandidate.isRateioOverridden) ? (
                <button
                  type="button"
                  onClick={() => {
                    handleRemoveRateioOverride(rateioEditCandidate.employeeId);
                    setRateioEditCandidate(null);
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-black cursor-pointer flex items-center gap-1.5"
                >
                  <RotateCcw size={14} />
                  <span>{rateioEditCandidate.isValueLocked ? 'Destravar e Restaurar' : 'Restaurar Padrão'}</span>
                </button>
              ) : (
                <span className="text-[11px] text-slate-500 font-medium">
                  % reais recalculados automaticamente
                </span>
              )}

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setRateioEditCandidate(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-black uppercase cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRateioEdit}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black uppercase shadow-md cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  {rateioEditLockOnApply ? <Lock size={15} /> : <Check size={15} />}
                  <span>{rateioEditLockOnApply ? 'Fixar & Redistribuir' : 'Aplicar Redistribuição'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ASSISTENTE 2 ETAPAS: LISTA DE CONTEMPLADOS & MONTANTE POR GRUPO (E / T / O-PJ / O-CLT) */}
      {isWizardModalOpen && (
        <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-slate-900/65 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in">
          <div className="bg-white w-full sm:max-w-4xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-black text-base flex items-center gap-2">
                  <ListChecks size={18} className="text-emerald-400 shrink-0" />
                  <span>Lista de Contemplados &amp; Montante por Grupo</span>
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Passo {wizardStep} de 2 · {wizardStep === 1 ? 'Confirme quem participa do rateio BPR' : 'Destine o montante exato por nível (separando Operacional PJ de CLT)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWizardModalOpen(false)}
                aria-label="Fechar assistente de contemplados"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Indicador de Etapas Mobile First */}
            <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setWizardStep(1)}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                  wizardStep === 1
                    ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>1. Confirmar Lista ({summary.totalEligible} contemplados)</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenWizardModal(2)}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                  wizardStep === 2
                    ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>2. Montante por Grupo (PJ × CLT)</span>
              </button>
            </div>

            {wizardStep === 1 ? (
              <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={wizardSearch}
                      onChange={e => setWizardSearch(e.target.value)}
                      placeholder="Buscar por nome, empresa ou atuação..."
                      className="w-full min-h-[42px] bg-slate-50 border border-slate-200 focus:border-emerald-500 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-800 outline-none"
                    />
                    {wizardSearch && (
                      <button
                        type="button"
                        onClick={() => setWizardSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  {(config.manuallyExcludedEmployeeIds || []).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, manuallyExcludedEmployeeIds: [] }))}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-black cursor-pointer"
                    >
                      Restaurar Padrão ({config.manuallyExcludedEmployeeIds.length} excl.)
                    </button>
                  )}
                </div>

                {/* Abas rápidas por Nível / Grupo */}
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { key: 'ALL', label: `Todos (${summary.candidates.length})` },
                    { key: 'E', label: `Estratégico (${wizardGroupStats.E})` },
                    { key: 'T', label: `Tático (${wizardGroupStats.T})` },
                    { key: 'O_PJ', label: `Operacional - PJ (${wizardGroupStats.O_PJ})` },
                    { key: 'O_CLT', label: `Operacional - CLT (${wizardGroupStats.O_CLT})` },
                  ] as const).map(tab => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setWizardLayerTab(tab.key)}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-black border cursor-pointer transition-all ${
                        wizardLayerTab === tab.key
                          ? 'bg-slate-800 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white max-h-[46vh] overflow-y-auto">
                  {summary.candidates
                    .filter(c => {
                      const vk = BprService.resolveCandidateVisualCamada(c);
                      if (wizardLayerTab !== 'ALL' && vk !== wizardLayerTab) return false;
                      if (!wizardSearch.trim()) return true;
                      return normalizeSearchText(
                        `${c.corporateName || ''} ${c.name} ${c.company} ${c.department} ${c.jobRole}`
                      ).includes(normalizeSearchText(wizardSearch));
                    })
                    .map(c => {
                      const vk = BprService.resolveCandidateVisualCamada(c);
                      const isExcludedManually = (config.manuallyExcludedEmployeeIds || []).includes(c.employeeId);
                      const isChecked = c.isEligible && !isExcludedManually;
                      const labelName = c.corporateName || c.name;
                      return (
                        <label
                          key={c.employeeId}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50 transition-colors ${
                            !isChecked ? 'bg-rose-50/40' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setConfig(prev => {
                                  const excluded = prev.manuallyExcludedEmployeeIds || [];
                                  if (isChecked) {
                                    return {
                                      ...prev,
                                      manuallyExcludedEmployeeIds: excluded.includes(c.employeeId)
                                        ? excluded
                                        : [...excluded, c.employeeId],
                                    };
                                  }
                                  return {
                                    ...prev,
                                    manuallyExcludedEmployeeIds: excluded.filter(id => id !== c.employeeId),
                                    ...(c.hasGlosaInPeriod && !prev.selectedGlosadosExceptions.includes(c.employeeId) ? {
                                      allowGlosados: true,
                                      selectedGlosadosExceptions: [...prev.selectedGlosadosExceptions, c.employeeId],
                                    } : {}),
                                    ...(c.isInactiveAtPaymentDate && !prev.selectedInativosExceptions.includes(c.employeeId) ? {
                                      allowInativos: true,
                                      selectedInativosExceptions: [...prev.selectedInativosExceptions, c.employeeId],
                                    } : {}),
                                  };
                                });
                              }}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-black text-slate-900 truncate">{labelName}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {c.company} · {c.jobRole} · {vk === 'E' ? 'Estratégico' : vk === 'T' ? 'Tático' : vk === 'O_PJ' ? 'Operacional - PJ' : 'Operacional - CLT'}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {isChecked ? (
                              <span className="inline-block text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono">
                                {formatCurrency(c.allocatedAmount)}
                              </span>
                            ) : (
                              <span className="inline-block text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                                {isExcludedManually ? 'Excluído' : 'Inelegível'}
                              </span>
                            )}
                          </div>
                        </label>
                      );
                    })}
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
                {(() => {
                  const eNum = Math.max(0, parseFloat(wizardAmounts.E.replace(',', '.')) || 0);
                  const tNum = Math.max(0, parseFloat(wizardAmounts.T.replace(',', '.')) || 0);
                  const pjNum = Math.max(0, parseFloat(wizardAmounts.O_PJ.replace(',', '.')) || 0);
                  const cltNum = Math.max(0, parseFloat(wizardAmounts.O_CLT.replace(',', '.')) || 0);
                  const totalWizard = Number((eNum + tNum + pjNum + cltNum).toFixed(2));
                  const poolDiff = Number((totalWizard - (summary.totalPoolAmount || 0)).toFixed(2));

                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3">
                        <div className="text-xs text-amber-900">
                          <strong>Atalho rápido:</strong> calcule o mínimo de R$ 1.000,00 por pessoa no Operacional (PJ e CLT) preservando o orçamento total ({formatCurrency(summary.totalPoolAmount)}).
                        </div>
                        <button
                          type="button"
                          onClick={handleWizardApplyFloorOp1000}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black cursor-pointer shrink-0"
                        >
                          Garantir R$ 1.000/fav. em PJ + CLT
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {([
                          { key: 'E' as const, label: 'Estratégico (E)', count: wizardGroupStats.E, val: eNum, border: 'border-blue-200', bg: 'bg-blue-50/70', text: 'text-blue-900' },
                          { key: 'T' as const, label: 'Tático (T)', count: wizardGroupStats.T, val: tNum, border: 'border-indigo-200', bg: 'bg-indigo-50/70', text: 'text-indigo-900' },
                          { key: 'O_PJ' as const, label: 'Operacional - PJ', count: wizardGroupStats.O_PJ, val: pjNum, border: 'border-teal-200', bg: 'bg-teal-50/70', text: 'text-teal-900' },
                          { key: 'O_CLT' as const, label: 'Operacional - CLT', count: wizardGroupStats.O_CLT, val: cltNum, border: 'border-emerald-200', bg: 'bg-emerald-50/70', text: 'text-emerald-900' },
                        ]).map(card => {
                          const perPerson = card.count > 0 ? card.val / card.count : 0;
                          const pct = totalWizard > 0 ? (card.val / totalWizard) * 100 : 0;
                          return (
                            <div key={card.key} className={`p-3.5 rounded-xl border ${card.border} ${card.bg} space-y-2`}>
                              <div className="flex items-center justify-between gap-2">
                                <strong className={`text-sm font-black ${card.text}`}>{card.label}</strong>
                                <span className="text-xs font-bold text-slate-600 font-mono">
                                  {card.count} contemplado(s) · {pct.toFixed(1).replace('.', ',')}%
                                </span>
                              </div>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">R$</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="500"
                                  aria-label={`Montante do grupo ${card.label}`}
                                  value={wizardAmounts[card.key]}
                                  onChange={e => setWizardAmounts(prev => ({ ...prev, [card.key]: e.target.value }))}
                                  className="w-full min-h-[44px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-right font-mono font-black text-base text-slate-900 outline-none focus:border-sky-500"
                                />
                              </div>
                              <div className="flex justify-between items-center text-xs font-mono">
                                <span className="text-slate-600 font-sans font-semibold">Média por favorecido:</span>
                                <strong className={card.text}>{formatCurrency(perPerson)}</strong>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                        <div>
                          <span className="font-sans text-slate-500 block text-[10px] font-bold uppercase">Soma dos 4 Grupos</span>
                          <strong className="text-base text-slate-900">{formatCurrency(totalWizard)}</strong>
                        </div>
                        <div className="text-right">
                          <span className="font-sans text-slate-500 block text-[10px] font-bold uppercase">Diferença vs Montante Atual</span>
                          <strong className={`text-sm ${Math.abs(poolDiff) < 0.05 ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {poolDiff > 0 ? `+${formatCurrency(poolDiff)}` : formatCurrency(poolDiff)}
                          </strong>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsWizardModalOpen(false);
                  setConfig(prev => ({ ...prev, allowDedicatedGroups: true }));
                  setIsDedicatedGroupsModalOpen(true);
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-black cursor-pointer flex items-center gap-1.5"
              >
                <Users size={14} />
                <span>Grupos Personalizados</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setIsWizardModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-black uppercase cursor-pointer"
                >
                  Fechar
                </button>
                {wizardStep === 1 ? (
                  <button
                    type="button"
                    onClick={() => handleOpenWizardModal(2)}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase shadow-md cursor-pointer flex items-center gap-1.5 active:scale-95"
                  >
                    <Check size={15} />
                    <span>Confirmar Lista e Definir Montantes</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleApplyWizardDistribution}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black uppercase shadow-md cursor-pointer flex items-center gap-1.5 active:scale-95"
                  >
                    <Check size={15} />
                    <span>Aplicar Montantes por Grupo</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PRÉ-TRAVAMENTO EM LOTE & IMPORTAÇÃO/EXPORTAÇÃO CSV/JSON */}
      {isBatchLockModalOpen && (
        <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-slate-900/65 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in">
          <div className="bg-white w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-black text-base flex items-center gap-2">
                  <Lock size={17} className="text-amber-400 shrink-0" />
                  <span>Pré-Travamento em Lote &amp; CSV / JSON</span>
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Fixe o mesmo valor para múltiplos favorecidos ou importe/exporte planilhas de travamento
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchLockModalOpen(false)}
                aria-label="Fechar modal de pré-travamento em lote"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setBatchLockTab('selection')}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  batchLockTab === 'selection'
                    ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                1. Fixar Valor em Lote
              </button>
              <button
                type="button"
                onClick={() => setBatchLockTab('import_export')}
                className={`flex-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                  batchLockTab === 'import_export'
                    ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                2. Importar / Exportar CSV &amp; JSON
              </button>
            </div>

            {batchLockTab === 'selection' ? (
              <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
                {/* Escopo do Lote */}
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                    Quais favorecidos fixar no mesmo valor?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setBatchLockTargetMode('selected_grid')}
                      disabled={selectedCandidatesSummary.eligibleInSelection === 0}
                      className={`min-h-[48px] p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 ${
                        batchLockTargetMode === 'selected_grid'
                          ? 'bg-amber-50 border-amber-400 text-amber-950 ring-2 ring-amber-500/15'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <strong className="text-xs font-black block">Marcados na Grade</strong>
                      <span className="text-[11px] font-mono text-slate-500">{selectedCandidatesSummary.eligibleInSelection} elegível(is)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchLockTargetMode('visible_grid')}
                      className={`min-h-[48px] p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        batchLockTargetMode === 'visible_grid'
                          ? 'bg-amber-50 border-amber-400 text-amber-950 ring-2 ring-amber-500/15'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <strong className="text-xs font-black block">Filtrados Visíveis</strong>
                      <span className="text-[11px] font-mono text-slate-500">
                        {displayedCandidates.filter(c => c.isEligible).length} elegível(is)
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchLockTargetMode('camada')}
                      className={`min-h-[48px] p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        batchLockTargetMode === 'camada'
                          ? 'bg-amber-50 border-amber-400 text-amber-950 ring-2 ring-amber-500/15'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <strong className="text-xs font-black block">Nível / Subgrupo</strong>
                      <span className="text-[11px] font-mono text-slate-500">Escolher camada</span>
                    </button>
                  </div>

                  {batchLockTargetMode === 'camada' && (
                    <div className="pt-1">
                      <select
                        aria-label="Selecionar nível para pré-travamento em lote"
                        value={batchLockTargetCamada}
                        onChange={e => setBatchLockTargetCamada(e.target.value as BprCamadaVisual)}
                        className="w-full min-h-[42px] bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                      >
                        <option value="O_CLT">Operacional - CLT</option>
                        <option value="O_PJ">Operacional - PJ</option>
                        <option value="T">Tático (T)</option>
                        <option value="E">Estratégico (E)</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Valor Fixo Único e Justificativa */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1">
                      Valor Fixado Único (R$)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">R$</span>
                      <input
                        type="number"
                        min="0"
                        step="50"
                        value={batchLockAmountInput}
                        onChange={e => setBatchLockAmountInput(e.target.value)}
                        className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-slate-300 focus:border-amber-500 font-mono font-black text-sm text-slate-900 outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider block mb-1">
                      Justificativa (Auditoria)
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={batchLockReasonInput}
                      onChange={e => setBatchLockReasonInput(e.target.value)}
                      placeholder="Ex.: Piso fixado por lote operacional"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 focus:border-amber-500 text-xs text-slate-800 outline-none"
                    />
                  </div>
                </div>

                {/* Camadas de Origem / Destino da Diferença */}
                <div className="space-y-1.5">
                  <span className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                    Abater / redistribuir diferença em (1 ou mais camadas):
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(['E', 'T', 'O'] as BprCamada[]).map(layerKey => {
                      const active = batchLockSourceLayers.includes(layerKey);
                      return (
                        <button
                          key={layerKey}
                          type="button"
                          onClick={() => handleToggleBatchLockSourceLayer(layerKey)}
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-black cursor-pointer inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-sky-50 border-sky-400 text-sky-900'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {active && <Check size={13} />}
                          <span>{layerKey === 'E' ? 'Estratégico (E)' : layerKey === 'T' ? 'Tático (T)' : 'Operacional (O)'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Prévia do Impacto */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-600">
                      Favorecidos elegíveis no lote: <strong className="text-slate-900 font-black">{batchLockBuildResult.appliedIds.length}</strong>
                    </span>
                    <span className="font-bold text-slate-600 font-mono">
                      Total travado: <strong className="text-amber-800 font-black">{formatCurrency(batchLockBuildResult.totalLockedAmount)}</strong>
                    </span>
                  </div>
                  {batchLockPreviewSummary && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono pt-1">
                      {(['E', 'T', 'O'] as BprCamada[]).map(k => {
                        const afterAmt = batchLockPreviewSummary.layers[k].realDistributedAmount ?? batchLockPreviewSummary.layers[k].totalLayerAmount;
                        const afterPct = batchLockPreviewSummary.layers[k].allocatedPercentage;
                        return (
                          <div key={k} className="bg-white border border-slate-200 rounded-lg p-2">
                            <div className="flex justify-between font-sans font-bold text-slate-700">
                              <span>Camada {k}</span>
                              <span className="text-sky-700">{afterPct.toFixed(1).replace('.', ',')}%</span>
                            </div>
                            <strong className="text-xs text-slate-900">{formatCurrency(afterAmt)}</strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
                {/* Exportação Rápida */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <span className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                    Exportar Planilha / CSV (Excel)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={lockedValuesCount === 0}
                      onClick={() => handleDownloadLockedCsv(false)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 border border-slate-300 text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Download size={14} />
                      <span>Baixar CSV Fixados ({lockedValuesCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadLockedCsv(true)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300 text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Download size={14} />
                      <span>Baixar Modelo Completo (Todos Elegíveis)</span>
                    </button>
                    <button
                      type="button"
                      disabled={lockedValuesCount === 0}
                      onClick={handleCopyLockedCsv}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 border border-slate-300 text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
                    >
                      {batchLockCopyToast ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                      <span>{batchLockCopyToast ? 'CSV Copiado!' : 'Copiar CSV'}</span>
                    </button>
                  </div>
                </div>

                {/* Importação via Arquivo ou Colagem do Excel */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider">
                      Importar CSV / Colar do Excel / JSON
                    </label>
                    <label className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-black cursor-pointer inline-flex items-center gap-1.5">
                      <FileUp size={13} />
                      <span>Carregar Arquivo (.csv / .json)</span>
                      <input
                        type="file"
                        accept=".csv,.txt,.json"
                        onChange={handleUploadBatchLockFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Formatos aceitos: <code className="bg-slate-100 px-1 rounded">Favorecido;Valor;Origem(E+T);Motivo</code>, modelo completo exportado acima ou JSON.
                  </p>
                  <textarea
                    rows={5}
                    value={batchLockImportText}
                    onChange={e => setBatchLockImportText(e.target.value)}
                    placeholder={'Exemplo:\nMARIA SILVA;1000,00;E+T;Piso Operacional\nJOAO SOUZA;1500,00;E;Acordo Diretoria'}
                    className="w-full p-3 rounded-xl border border-slate-300 focus:border-sky-500 font-mono text-xs text-slate-800 bg-white outline-none"
                  />

                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-bold text-slate-700">
                      <input
                        type="radio"
                        checked={batchLockImportMode === 'merge'}
                        onChange={() => setBatchLockImportMode('merge')}
                        className="accent-sky-600"
                      />
                      <span>Mesclar com travamentos atuais</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-bold text-slate-700">
                      <input
                        type="radio"
                        checked={batchLockImportMode === 'replace'}
                        onChange={() => setBatchLockImportMode('replace')}
                        className="accent-sky-600"
                      />
                      <span>Substituir todos os travamentos</span>
                    </label>
                  </div>

                  {batchLockImportText.trim() && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5 text-xs">
                      <div className="flex flex-wrap justify-between gap-2 font-bold">
                        <span className="text-emerald-700">
                          ✓ {batchLockParsedImport.matched.length} favorecido(s) reconhecido(s)
                        </span>
                        <span className="font-mono text-slate-900">
                          Total: {formatCurrency(batchLockParsedImport.totalLockedAmount)}
                        </span>
                      </div>
                      {batchLockParsedImport.unmatchedLines.length > 0 && (
                        <div className="text-[11px] text-rose-700 font-medium">
                          ⚠ {batchLockParsedImport.unmatchedLines.length} linha(s) não reconhecida(s) ou inelegível(is): {batchLockParsedImport.unmatchedLines.slice(0, 3).join(' | ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsBatchLockModalOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-black uppercase cursor-pointer"
              >
                Cancelar
              </button>
              {batchLockTab === 'selection' ? (
                <button
                  type="button"
                  disabled={batchLockBuildResult.appliedIds.length === 0}
                  onClick={handleConfirmBatchLockApply}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-950 text-xs font-black uppercase shadow-md cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <Lock size={15} />
                  <span>Fixar {batchLockBuildResult.appliedIds.length} em Lote</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={batchLockParsedImport.matched.length === 0}
                  onClick={handleConfirmBatchImportApply}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-black uppercase shadow-md cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <Check size={15} />
                  <span>Aplicar {batchLockParsedImport.matched.length} Importado(s)</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
