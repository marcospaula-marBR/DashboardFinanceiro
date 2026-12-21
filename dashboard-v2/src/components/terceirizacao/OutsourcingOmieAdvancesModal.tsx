"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  OmieAdvanceCandidate,
  OmieAdvanceMatchMode,
  OmieAdvanceReclassifySummary,
  RepassLine,
} from '@/types/outsourcing';
import {
  OUTSOURCING_OMIE_COMPANY,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
  getCompetenceLastDayIso,
} from '@/services/outsourcing-omie-payable.service';
import {
  OMIE_ADVANCE_CATEGORY_CODE,
  OMIE_ADVANCE_CATEGORY_NAME,
  OMIE_TARGET_OUTSOURCING_CATEGORY_CODE,
  OMIE_TARGET_OUTSOURCING_CATEGORY_NAME,
  buildDefaultAdvanceDateWindow,
  buildRepassLineFromOmieAdvance,
  buildUsedOmieLookup,
  findOptimalAdvanceCombination,
} from '@/services/outsourcing-omie-advances.service';

interface OutsourcingOmieAdvancesModalProps {
  competencia: string;
  saldoRemanescente: number;
  existingRepassLines: RepassLine[];
  isTestMode: boolean;
  onClose: () => void;
  onLaunchResidualOmie?: () => void;
  onApply: (
    imported: Array<Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'>>,
    meta: {
      selectedCount: number;
      selectedSum: number;
      mode: OmieAdvanceMatchMode;
      reclassifySummary: OmieAdvanceReclassifySummary | null;
      reclassifyError: string | null;
    }
  ) => void;
}

interface AdvancesApiResponse {
  success?: boolean;
  error?: string;
  dateWindow?: { startDate: string; endDate: string };
  targetCategory?: { codigo: string; descricao: string };
  targetProject?: { codigo: number; descricao: string };
  advances?: OmieAdvanceCandidate[];
}

function fmtMoney(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDateBr(iso: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || '-';
}

export const OutsourcingOmieAdvancesModal: React.FC<OutsourcingOmieAdvancesModalProps> = ({
  competencia,
  saldoRemanescente,
  existingRepassLines,
  isTestMode,
  onClose,
  onLaunchResidualOmie,
  onApply,
}) => {
  const cleanComp = competencia.slice(0, 7);
  const initialWindow = useMemo(() => buildDefaultAdvanceDateWindow(cleanComp), [cleanComp]);
  const targetAmount = useMemo(
    () => Math.max(0, Number((saldoRemanescente || 0).toFixed(2))),
    [saldoRemanescente]
  );

  const [startDate, setStartDate] = useState(initialWindow.startDate);
  const [endDate, setEndDate] = useState(initialWindow.endDate);
  const [includeAllDates, setIncludeAllDates] = useState(false);
  const [showUsed, setShowUsed] = useState(false);
  const [matchMode, setMatchMode] = useState<OmieAdvanceMatchMode>('lte_target');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [advances, setAdvances] = useState<OmieAdvanceCandidate[]>([]);
  const [targetCategory, setTargetCategory] = useState<{ codigo: string; descricao: string }>({
    codigo: OMIE_TARGET_OUTSOURCING_CATEGORY_CODE,
    descricao: OMIE_TARGET_OUTSOURCING_CATEGORY_NAME,
  });
  const [targetProject, setTargetProject] = useState<{ codigo: number; descricao: string }>({
    codigo: OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
    descricao: OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
  });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [optimizationNote, setOptimizationNote] = useState<string>('');
  const [isManualOverride, setIsManualOverride] = useState(false);

  // Opção A4: reclassificação no Omie
  const [shouldReclassify, setShouldReclassify] = useState(true);
  const [targetEntryDate, setTargetEntryDate] = useState<string>(() => getCompetenceLastDayIso(cleanComp));

  // Resultado pós-envio
  const [finalOutcome, setFinalOutcome] = useState<{
    appliedCount: number;
    appliedSum: number;
    remainingAfter: number;
    reclassifySummary: OmieAdvanceReclassifySummary | null;
    reclassifyError: string | null;
  } | null>(null);

  const applyLocalScreenUsedCheck = useCallback(
    (rawList: OmieAdvanceCandidate[]): OmieAdvanceCandidate[] => {
      const localLookup = buildUsedOmieLookup([
        { competencia: cleanComp, repassLines: existingRepassLines },
      ]);
      return rawList.map(item => {
        if (item.usedInCompetencia) return item;
        const usedById = localLookup.usedByTitleId.get(item.nCodTitulo);
        const usedBySig = localLookup.usedByDateAmount.get(`${item.date}|${item.amount.toFixed(2)}`);
        const usedLocal = usedById || usedBySig || null;
        return usedLocal ? { ...item, usedInCompetencia: usedLocal } : item;
      });
    },
    [cleanComp, existingRepassLines]
  );

  const runOptimizer = useCallback(
    (list: OmieAdvanceCandidate[], mode: OmieAdvanceMatchMode) => {
      const opt = findOptimalAdvanceCombination({
        candidates: list,
        targetAmount,
        mode,
        competencia: cleanComp,
      });
      setSelectedIds(opt.selectedIds);
      setOptimizationNote(opt.explanation);
      setIsManualOverride(false);
    },
    [cleanComp, targetAmount]
  );

  const fetchAdvances = useCallback(
    async (opts?: { start?: string; end?: string; allDates?: boolean; mode?: OmieAdvanceMatchMode }) => {
      setLoading(true);
      setError(null);
      const effStart = opts?.start ?? startDate;
      const effEnd = opts?.end ?? endDate;
      const effAll = opts?.allDates ?? includeAllDates;
      const effMode = opts?.mode ?? matchMode;

      try {
        const params = new URLSearchParams({
          competencia: cleanComp,
          startDate: effStart,
          endDate: effEnd,
          includeAllDates: effAll ? '1' : '0',
          isTestMode: isTestMode ? '1' : '0',
        });
        const res = await fetch(`/api/terceirizacao/omie-advances?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as AdvancesApiResponse;
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Falha ao consultar Antecipações DZM no Omie.');
        }

        if (data.targetCategory?.codigo) {
          setTargetCategory(data.targetCategory);
        }
        if (data.targetProject?.codigo) {
          setTargetProject(data.targetProject);
        }

        const merged = applyLocalScreenUsedCheck(Array.isArray(data.advances) ? data.advances : []);
        setAdvances(merged);
        runOptimizer(merged, effMode);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Erro ao conectar com o Omie.');
        setAdvances([]);
        setSelectedIds([]);
      } finally {
        setLoading(false);
      }
    },
    [applyLocalScreenUsedCheck, cleanComp, endDate, includeAllDates, isTestMode, matchMode, runOptimizer, startDate]
  );

  useEffect(() => {
    fetchAdvances();
    // Carga inicial única na abertura do modal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleModeChange = (nextMode: OmieAdvanceMatchMode) => {
    setMatchMode(nextMode);
    if (advances.length > 0) {
      runOptimizer(advances, nextMode);
    }
  };

  const toggleSelect = (nCodTitulo: number) => {
    setIsManualOverride(true);
    setSelectedIds(prev =>
      prev.includes(nCodTitulo) ? prev.filter(id => id !== nCodTitulo) : [...prev, nCodTitulo]
    );
  };

  const inWindowList = useMemo(
    () => advances.filter(a => a.inDateWindow),
    [advances]
  );

  const usedInWindowCount = useMemo(
    () => inWindowList.filter(a => Boolean(a.usedInCompetencia)).length,
    [inWindowList]
  );

  const visibleAdvances = useMemo(
    () => (showUsed ? inWindowList : inWindowList.filter(a => !a.usedInCompetencia)),
    [inWindowList, showUsed]
  );

  const selectedAdvances = useMemo(() => {
    const idSet = new Set(selectedIds);
    return advances.filter(a => idSet.has(a.nCodTitulo) && !a.usedInCompetencia);
  }, [advances, selectedIds]);

  const selectedSum = useMemo(
    () => Number(selectedAdvances.reduce((acc, item) => acc + (Number(item.amount) || 0), 0).toFixed(2)),
    [selectedAdvances]
  );

  const remainingAfter = useMemo(
    () => Number((targetAmount - selectedSum).toFixed(2)),
    [targetAmount, selectedSum]
  );

  const coveragePct = useMemo(
    () => (targetAmount > 0 ? Number(((selectedSum / targetAmount) * 100).toFixed(1)) : 0),
    [selectedSum, targetAmount]
  );

  const handleConfirm = async () => {
    if (selectedAdvances.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);

    let reclassifySummary: OmieAdvanceReclassifySummary | null = null;
    let reclassifyError: string | null = null;

    if (shouldReclassify) {
      try {
        const res = await fetch('/api/terceirizacao/omie-advances', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            titulos: selectedAdvances.map(a => ({ codigoLancamentoOmie: a.nCodTitulo })),
            targetCategoryCode: targetCategory.codigo,
            targetProjectCode: targetProject.codigo,
            targetDataEntradaIso: targetEntryDate || getCompetenceLastDayIso(cleanComp),
            competencia: cleanComp,
            isTestMode,
          }),
        });
        const data = (await res.json()) as {
          success?: boolean;
          error?: string;
          summary?: OmieAdvanceReclassifySummary;
        };
        if (!res.ok || !data.success || !data.summary) {
          reclassifyError = data.error || 'Falha ao atualizar títulos no Omie.';
        } else {
          reclassifySummary = data.summary;
        }
      } catch (err: unknown) {
        reclassifyError =
          err instanceof Error ? err.message : 'Erro de comunicação ao reclassificar títulos no Omie.';
      }
    }

    const imported = selectedAdvances.map(buildRepassLineFromOmieAdvance);

    onApply(imported, {
      selectedCount: selectedAdvances.length,
      selectedSum,
      mode: matchMode,
      reclassifySummary,
      reclassifyError,
    });

    setSubmitting(false);

    const remainingPositive = Math.max(0, Number((targetAmount - selectedSum).toFixed(2)));
    if (shouldReclassify || (remainingPositive > 0.005 && Boolean(onLaunchResidualOmie))) {
      setFinalOutcome({
        appliedCount: selectedAdvances.length,
        appliedSum: selectedSum,
        remainingAfter: remainingPositive,
        reclassifySummary,
        reclassifyError,
      });
    } else {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="omie-advances-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[94vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-700 text-white flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h2 id="omie-advances-modal-title" className="text-sm sm:text-base font-black text-slate-900">
                Buscar Antecipações DZM ({OUTSOURCING_OMIE_COMPANY})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Categoria origem: {OMIE_ADVANCE_CATEGORY_NAME} ({OMIE_ADVANCE_CATEGORY_CODE}) · Combinação ótima para o saldo da competência {cleanComp}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {finalOutcome ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-emerald-900">
                    {finalOutcome.appliedCount} repasse(s) ({fmtMoney(finalOutcome.appliedSum)}) aplicados em Repasses Efetuados!
                  </h3>
                  <p className="text-xs text-emerald-800">
                    Lembre-se de clicar em <strong>Salvar Apuração</strong> na tela principal para persistir no banco.
                  </p>
                </div>
              </div>

              {finalOutcome.remainingAfter > 0.005 && onLaunchResidualOmie && (
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h4 className="text-xs font-black uppercase tracking-wider text-blue-900">
                      Resíduo restante na competência
                    </h4>
                    <p className="text-xs text-blue-800">
                      Ainda resta um saldo remanescente de <strong>{fmtMoney(finalOutcome.remainingAfter)}</strong> nesta competência.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLaunchResidualOmie}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-all active:scale-95"
                  >
                    <ArrowUpRight size={15} />
                    <span>Lançar resíduo restante ({fmtMoney(finalOutcome.remainingAfter)}) no Omie</span>
                  </button>
                </div>
              )}

              {finalOutcome.reclassifyError && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Os repasses foram aplicados na tela, mas a atualização no Omie falhou: {finalOutcome.reclassifyError}
                  </span>
                </div>
              )}

              {finalOutcome.reclassifySummary && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Total</span>
                      <span className="text-base font-black text-slate-900">{finalOutcome.reclassifySummary.total}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <span className="text-[10px] font-bold uppercase text-emerald-700 block">Categ. + Data</span>
                      <span className="text-base font-black text-emerald-800">{finalOutcome.reclassifySummary.updatedBoth}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                      <span className="text-[10px] font-bold uppercase text-amber-700 block">Só Categoria</span>
                      <span className="text-base font-black text-amber-800">{finalOutcome.reclassifySummary.updatedCategoryOnly}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                      <span className="text-[10px] font-bold uppercase text-red-700 block">Falhas</span>
                      <span className="text-base font-black text-red-800">{finalOutcome.reclassifySummary.failed}</span>
                    </div>
                  </div>

                  {finalOutcome.reclassifySummary.simulated && (
                    <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      Modo Teste ativo: a reclassificação no Omie foi apenas simulada.
                    </p>
                  )}

                  <ul className="space-y-1.5 max-h-60 overflow-y-auto">
                    {finalOutcome.reclassifySummary.results.map(r => (
                      <li
                        key={r.codigoLancamentoOmie}
                        className={`text-xs px-3 py-2 rounded-xl border ${
                          r.status === 'updated_both'
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : r.status === 'updated_category_only' || r.status === 'simulated'
                              ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                              : 'bg-red-50/70 border-red-200 text-red-900'
                        }`}
                      >
                        <strong>#{r.codigoLancamentoOmie}:</strong> {r.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    Saldo Remanescente
                  </span>
                  <span className="text-base font-black text-slate-900 mt-0.5 block">
                    {fmtMoney(targetAmount)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700 block">
                    Selecionados ({selectedAdvances.length})
                  </span>
                  <span className="text-base font-black text-sky-900 mt-0.5 block">
                    {fmtMoney(selectedSum)}
                  </span>
                </div>
                <div
                  className={`p-3 rounded-xl border ${
                    Math.abs(remainingAfter) <= 0.01
                      ? 'bg-emerald-50 border-emerald-200'
                      : remainingAfter > 0
                        ? 'bg-amber-50 border-amber-200'
                        : 'bg-red-50 border-red-200'
                  }`}
                >
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider block ${
                      Math.abs(remainingAfter) <= 0.01
                        ? 'text-emerald-700'
                        : remainingAfter > 0
                          ? 'text-amber-800'
                          : 'text-red-700'
                    }`}
                  >
                    Saldo Após Aplicar
                  </span>
                  <span
                    className={`text-base font-black mt-0.5 block ${
                      Math.abs(remainingAfter) <= 0.01
                        ? 'text-emerald-800'
                        : remainingAfter > 0
                          ? 'text-amber-900'
                          : 'text-red-800'
                    }`}
                  >
                    {fmtMoney(remainingAfter)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    Cobertura
                  </span>
                  <span className="text-base font-black text-slate-900 mt-0.5 block">
                    {coveragePct.toFixed(1)}%
                  </span>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Controles de critério e período */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => handleModeChange('lte_target')}
                    className={`min-h-[44px] flex-1 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      matchMode === 'lte_target'
                        ? 'bg-sky-700 border-sky-700 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Não ultrapassar saldo (≤)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeChange('closest_abs')}
                    className={`min-h-[44px] flex-1 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      matchMode === 'closest_abs'
                        ? 'bg-blue-700 border-blue-700 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Mais próximo (±)
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-3 space-y-1">
                    <label htmlFor="adv-start-date" className="text-[10px] font-bold uppercase text-slate-500 block">
                      Pgto. De
                    </label>
                    <input
                      id="adv-start-date"
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-3 space-y-1">
                    <label htmlFor="adv-end-date" className="text-[10px] font-bold uppercase text-slate-500 block">
                      Pgto. Até
                    </label>
                    <input
                      id="adv-end-date"
                      type="date"
                      value={endDate}
                      onChange={e => setEndDate(e.target.value)}
                      className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-6 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIncludeAllDates(false);
                        fetchAdvances({ start: startDate, end: endDate, allDates: false });
                      }}
                      disabled={loading}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Search size={13} />
                      <span>Buscar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !includeAllDates;
                        setIncludeAllDates(next);
                        fetchAdvances({ allDates: next });
                      }}
                      disabled={loading}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer disabled:opacity-50 ${
                        includeAllDates
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Todos os pagos
                    </button>
                    <button
                      type="button"
                      onClick={() => runOptimizer(advances, matchMode)}
                      disabled={loading || advances.length === 0}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-sky-300 text-sky-800 hover:bg-sky-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={13} />
                      <span>Recalcular ótimo</span>
                    </button>
                  </div>
                </div>

                {usedInWindowCount > 0 && (
                  <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={showUsed}
                      onChange={e => setShowUsed(e.target.checked)}
                      className="w-4 h-4 rounded accent-sky-700"
                    />
                    <span>Exibir {usedInWindowCount} lançamento(s) já utilizado(s) em competências</span>
                  </label>
                )}
              </div>

              {/* Explicação da sugestão */}
              {!loading && optimizationNote && (
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs flex items-start gap-2">
                  <Sparkles size={14} className="text-sky-700 shrink-0 mt-0.5" />
                  <span>
                    {isManualOverride ? (
                      <>
                        <strong>Seleção ajustada manualmente.</strong> ({selectedAdvances.length} título(s) · {fmtMoney(selectedSum)})
                      </>
                    ) : (
                      optimizationNote
                    )}
                  </span>
                </div>
              )}

              {/* Lista de lançamentos */}
              {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
                  <Loader2 size={24} className="animate-spin text-sky-700" />
                  <span className="text-xs font-bold">
                    Buscando Antecipações DZM pagas no Omie (Mar Brasil) e calculando melhor combinação...
                  </span>
                </div>
              ) : visibleAdvances.length === 0 ? (
                <div className="py-10 text-center rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-500 space-y-1">
                  <p className="font-bold text-slate-700">Nenhum lançamento elegível encontrado neste recorte.</p>
                  <p>Amplie o período de datas acima ou clique em &quot;Todos os pagos&quot;.</p>
                </div>
              ) : (
                <>
                  {/* Cards Mobile */}
                  <div className="md:hidden space-y-2">
                    {visibleAdvances.map(adv => {
                      const isUsed = Boolean(adv.usedInCompetencia);
                      const checked = !isUsed && selectedIds.includes(adv.nCodTitulo);
                      return (
                        <label
                          key={adv.nCodTitulo}
                          className={`block rounded-xl border p-3 space-y-1.5 transition-all ${
                            isUsed
                              ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                              : checked
                                ? 'bg-sky-50 border-sky-400 shadow-xs cursor-pointer'
                                : 'bg-white border-slate-200 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isUsed}
                                onChange={() => toggleSelect(adv.nCodTitulo)}
                                className="w-5 h-5 rounded accent-sky-700 shrink-0"
                              />
                              <div className="min-w-0">
                                <span className="text-xs font-black text-slate-900 block">
                                  {fmtDateBr(adv.date)} · {adv.bank}
                                </span>
                                <span className="text-[10px] text-slate-500 block">
                                  Título #{adv.nCodTitulo} · Reg. Omie: {fmtDateBr(adv.dataRegistroAtual)}
                                </span>
                              </div>
                            </div>
                            <span className="text-sm font-black text-emerald-700 shrink-0">
                              {fmtMoney(adv.amount)}
                            </span>
                          </div>
                          {adv.obs && (
                            <p className="text-[11px] text-slate-600 pl-7">{adv.obs}</p>
                          )}
                          {isUsed && (
                            <span className="inline-block ml-7 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              Já utilizado em {adv.usedInCompetencia}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>

                  {/* Tabela Desktop */}
                  <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-3 w-10 text-center">Inc.</th>
                          <th className="py-2.5 px-3">Data Pgto</th>
                          <th className="py-2.5 px-3">Banco / Conta Omie</th>
                          <th className="py-2.5 px-3">Reg. Atual</th>
                          <th className="py-2.5 px-3">Título / Observação</th>
                          <th className="py-2.5 px-3 text-right">Valor (R$)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleAdvances.map(adv => {
                          const isUsed = Boolean(adv.usedInCompetencia);
                          const checked = !isUsed && selectedIds.includes(adv.nCodTitulo);
                          return (
                            <tr
                              key={adv.nCodTitulo}
                              onClick={() => !isUsed && toggleSelect(adv.nCodTitulo)}
                              className={
                                isUsed
                                  ? 'bg-slate-50/70 opacity-60 cursor-not-allowed'
                                  : checked
                                    ? 'bg-sky-50/80 hover:bg-sky-50 cursor-pointer'
                                    : 'bg-white hover:bg-slate-50 cursor-pointer'
                              }
                            >
                              <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  aria-label={`Selecionar título ${adv.nCodTitulo}`}
                                  checked={checked}
                                  disabled={isUsed}
                                  onChange={() => toggleSelect(adv.nCodTitulo)}
                                  className="w-4 h-4 rounded accent-sky-700 cursor-pointer"
                                />
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-800 whitespace-nowrap">
                                {fmtDateBr(adv.date)}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="font-bold text-slate-800 block">{adv.bank}</span>
                                <span className="text-[10px] text-slate-400 block">{adv.accountDescription}</span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                                {fmtDateBr(adv.dataRegistroAtual)}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="font-mono text-[11px] font-bold text-slate-700">#{adv.nCodTitulo}</span>
                                {adv.obs && <span className="text-[11px] text-slate-500 ml-2">{adv.obs}</span>}
                                {isUsed && (
                                  <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                    Já usado em {adv.usedInCompetencia}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-black text-emerald-700 whitespace-nowrap">
                                {fmtMoney(adv.amount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* Bloco opcional A4: Reclassificação no Omie */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shouldReclassify}
                    onChange={e => setShouldReclassify(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded accent-blue-700 shrink-0"
                  />
                  <div className="space-y-0.5">
                    <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      <Landmark size={13} className="text-blue-700" />
                      Atualizar no Omie (Mar Brasil) os títulos confirmados
                    </span>
                    <span className="text-[11px] text-slate-600 block">
                      Reclassifica a categoria para <strong>{targetCategory.descricao} ({targetCategory.codigo})</strong>, define o projeto <strong>{targetProject.descricao} ({targetProject.codigo})</strong> e tenta ajustar a <strong>Data de Registro</strong> para o mês da competência ({cleanComp}).
                    </span>
                  </div>
                </label>

                {shouldReclassify && (
                  <div className="pl-6 flex flex-col sm:flex-row sm:items-center gap-2">
                    <label htmlFor="adv-target-entry-date" className="text-[11px] font-bold text-slate-600 shrink-0">
                      Nova Data de Registro no Omie:
                    </label>
                    <input
                      id="adv-target-entry-date"
                      type="date"
                      value={targetEntryDate}
                      onChange={e => setTargetEntryDate(e.target.value)}
                      className="min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 text-xs font-semibold text-slate-800 sm:w-44"
                    />
                    {isTestMode && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                        Modo Teste: apenas simulação
                      </span>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          {finalOutcome ? (
            <>
              {finalOutcome.remainingAfter > 0.005 && onLaunchResidualOmie && (
                <button
                  type="button"
                  onClick={onLaunchResidualOmie}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowUpRight size={15} />
                  <span>Lançar resíduo ({fmtMoney(finalOutcome.remainingAfter)}) no Omie</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                Fechar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={loading || submitting || selectedAdvances.length === 0}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>{shouldReclassify ? 'Atualizando Omie e aplicando...' : 'Aplicando...'}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    <span>
                      Confirmar e Aplicar {selectedAdvances.length} Repasse(s) ({fmtMoney(selectedSum)})
                    </span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
