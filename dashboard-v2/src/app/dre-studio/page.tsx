'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  Bookmark,
  Calendar,
  ChevronLeft,
  Filter,
  Layers,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { APP_VERSION } from '@/version';
import type {
  DreStudioCalcItem,
  DreStudioChartType,
  DreStudioConciliacaoFilter,
  DreStudioDimensionFilters,
  DreStudioDimensionKey,
  DreStudioDrillStep,
  DreStudioLedgerResponse,
  DreStudioParityResponse,
  DreStudioPivotRow,
  DreStudioRegime,
  DreStudioSavedView,
  DreStudioSummaryResponse,
  DreStudioValueMode,
} from '@/types/dre-studio';
import { syncCalcItemsWithLiveData } from '@/services/dre-studio/calculator.engine';
import { KpiStrip } from '@/components/dre-studio/KpiStrip';
import { LibraryPanel } from '@/components/dre-studio/LibraryPanel';
import { ChartFactory } from '@/components/dre-studio/ChartFactory';
import { PivotBoard } from '@/components/dre-studio/PivotBoard';
import { DreTableExecutive } from '@/components/dre-studio/DreTableExecutive';
import { ConciliacaoPanel } from '@/components/dre-studio/ConciliacaoPanel';
import { IndicadoresPanel } from '@/components/dre-studio/IndicadoresPanel';
import { LedgerTable } from '@/components/dre-studio/LedgerTable';
import { SavedViewsModal } from '@/components/dre-studio/SavedViewsModal';
import { ParityBadge } from '@/components/dre-studio/ParityBadge';
import { ParityPanel } from '@/components/dre-studio/ParityPanel';
import { ExpressCalculator } from '@/components/dre-studio/ExpressCalculator';
import {
  DIMENSION_LABELS,
  READY_TEMPLATES,
  formatIsoDateBr,
  getDefaultCanvasDimensionForFilter,
  shouldPreferBarChartForFilter,
  type ReadyTemplateMeta,
} from '@/components/dre-studio/formatters';

type WorkspaceTab = 'canvas' | 'dre' | 'conciliacao' | 'indicadores' | 'lancamentos' | 'validacao';

const EMPRESAS_LIST = ['Mar Brasil', 'DZM', 'G2', 'Conectius', 'Ybox'];
const SAVED_VIEWS_STORAGE_KEY = 'dre_studio_saved_views_v1';

function buildDatePreset(preset: '2026' | '2025' | '2024' | '3m' | 'all'): {
  start: string;
  end: string;
} {
  if (preset === '2024') return { start: '2024-01-01', end: '2024-12-31' };
  if (preset === '2025') return { start: '2025-01-01', end: '2025-12-31' };
  if (preset === 'all') return { start: '2024-01-01', end: '2026-12-31' };
  if (preset === '3m') {
    const end = new Date();
    const start = new Date(end.getFullYear(), end.getMonth() - 2, 1);
    return {
      start: start.toISOString().slice(0, 10),
      end: end.toISOString().slice(0, 10),
    };
  }
  return { start: '2026-01-01', end: '2026-12-31' };
}

export default function DreStudioPage() {
  // Filtros globais de análise
  const [regime, setRegime] = useState<DreStudioRegime>('competencia');
  const [valueMode, setValueMode] = useState<DreStudioValueMode>('bruto');
  const [dateStart, setDateStart] = useState<string>('2026-01-01');
  const [dateEnd, setDateEnd] = useState<string>('2026-12-31');
  const [datePreset, setDatePreset] = useState<'2026' | '2025' | '2024' | '3m' | 'all' | 'custom'>('2026');
  const [dimensionFilters, setDimensionFilters] = useState<DreStudioDimensionFilters>({});
  const [excludeSharedExpenses, setExcludeSharedExpenses] = useState<boolean>(false);
  const [conciliadoFilter, setConciliadoFilter] = useState<DreStudioConciliacaoFilter>('all');

  const empresas = useMemo(() => dimensionFilters.empresa || [], [dimensionFilters]);

  // Canvas & navegação progressiva (começa com tela limpa!)
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('canvas');
  const [activeDimensions, setActiveDimensions] = useState<DreStudioDimensionKey[]>([]);
  const [activeDim, setActiveDim] = useState<DreStudioDimensionKey>('empresa');
  const [drillPath, setDrillPath] = useState<DreStudioDrillStep[]>([]);
  const [chartType, setChartType] = useState<DreStudioChartType>('waterfall');
  const [search, setSearch] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [ledgerPage, setLedgerPage] = useState<number>(1);

  // Estados de UI & Modais
  const [showFiltersBar, setShowFiltersBar] = useState<boolean>(false);
  const [mobileLibOpen, setMobileLibOpen] = useState<boolean>(false);
  const [savedViewsOpen, setSavedViewsOpen] = useState<boolean>(false);
  const [savedViews, setSavedViews] = useState<DreStudioSavedView[]>([]);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState<boolean>(false);
  const [selectedCalcItems, setSelectedCalcItems] = useState<DreStudioCalcItem[]>([]);

  const handleToggleCalcItem = useCallback((item: DreStudioCalcItem) => {
    setSelectedCalcItems((prev) => {
      const exists = prev.some((i) => i.id === item.id);
      return exists ? prev.filter((i) => i.id !== item.id) : [...prev, item];
    });
  }, []);

  const handleClearCalcItems = useCallback(() => {
    setSelectedCalcItems([]);
  }, []);

  // Dados da API low-egress
  const [summaryData, setSummaryData] = useState<DreStudioSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState<boolean>(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [ledgerData, setLedgerData] = useState<DreStudioLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState<boolean>(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const [parityData, setParityData] = useState<DreStudioParityResponse | null>(null);
  const [parityLoading, setParityLoading] = useState<boolean>(false);
  const [parityError, setParityError] = useState<string | null>(null);

  const syncedCalcItems = useMemo(
    () =>
      syncCalcItemsWithLiveData(
        selectedCalcItems,
        summaryData?.dre || null,
        summaryData?.pivot.rows,
        summaryData?.pivot.dimension
      ),
    [selectedCalcItems, summaryData]
  );

  // Carregar visões salvas do localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SAVED_VIEWS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedViews(parsed);
      }
    } catch {
      // Ignora erro de localStorage bloqueado
    }
  }, []);

  // Debounce da busca textual
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setLedgerPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search]);

  const currentPivotDimension: DreStudioDimensionKey = useMemo(() => {
    if (activeDimensions.includes(activeDim)) return activeDim;
    return activeDimensions[activeDimensions.length - 1] || 'empresa';
  }, [activeDimensions, activeDim]);

  const fetchSummary = useCallback(
    async (forceRefresh = false) => {
      setSummaryLoading(true);
      setSummaryError(null);
      setParityLoading(true);
      setParityError(null);
      try {
        const res = await fetch('/api/dre-studio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'summary',
            includeParity: true,
            regime,
            valueMode,
            dateStart,
            dateEnd,
            empresas,
            dimensionFilters,
            excludeSharedExpenses,
            conciliadoFilter,
            dimension: currentPivotDimension,
            activeDimensions,
            drillPath,
            search: debouncedSearch,
            refresh: forceRefresh,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || 'Falha ao carregar dados do DRE Studio.');
        }
        const summaryPayload = json as DreStudioSummaryResponse;
        setSummaryData(summaryPayload);
        if (summaryPayload.parity) {
          setParityData(summaryPayload.parity);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro desconhecido ao consultar API.';
        setSummaryError(msg);
      } finally {
        setSummaryLoading(false);
        setParityLoading(false);
      }
    },
    [
      regime,
      valueMode,
      dateStart,
      dateEnd,
      empresas,
      dimensionFilters,
      excludeSharedExpenses,
      conciliadoFilter,
      currentPivotDimension,
      activeDimensions,
      drillPath,
      debouncedSearch,
    ]
  );

  const fetchLedger = useCallback(async () => {
    setLedgerLoading(true);
    setLedgerError(null);
    try {
      const res = await fetch('/api/dre-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ledger',
          regime,
          valueMode,
          dateStart,
          dateEnd,
          empresas,
          dimensionFilters,
          excludeSharedExpenses,
          conciliadoFilter,
          drillPath,
          search: debouncedSearch,
          page: ledgerPage,
          pageSize: 50,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || 'Falha ao carregar lançamentos.');
      }
      setLedgerData(json as DreStudioLedgerResponse);
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : 'Erro desconhecido ao carregar lançamentos.');
    } finally {
      setLedgerLoading(false);
    }
  }, [
    regime,
    valueMode,
    dateStart,
    dateEnd,
    empresas,
    dimensionFilters,
    excludeSharedExpenses,
    conciliadoFilter,
    drillPath,
    debouncedSearch,
    ledgerPage,
  ]);

  const fetchParity = useCallback(
    async (forceRefresh = false) => {
      setParityLoading(true);
      setParityError(null);
      try {
        const res = await fetch('/api/dre-studio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'parity',
            regime,
            valueMode,
            dateStart,
            dateEnd,
            empresas,
            dimensionFilters,
            excludeSharedExpenses,
            conciliadoFilter,
            drillPath,
            search: debouncedSearch,
            refresh: forceRefresh,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || 'Falha ao executar validação paralela com /dre.');
        }
        setParityData(json as DreStudioParityResponse);
      } catch (err) {
        setParityError(err instanceof Error ? err.message : 'Erro desconhecido na validação paralela.');
      } finally {
        setParityLoading(false);
      }
    },
    [
      regime,
      valueMode,
      dateStart,
      dateEnd,
      empresas,
      dimensionFilters,
      excludeSharedExpenses,
      conciliadoFilter,
      drillPath,
      debouncedSearch,
    ]
  );

  useEffect(() => {
    fetchSummary(false);
  }, [fetchSummary]);

  useEffect(() => {
    if (activeTab === 'lancamentos') {
      fetchLedger();
    }
  }, [activeTab, fetchLedger]);

  const handleRegimeChange = (nextRegime: DreStudioRegime) => {
    setRegime(nextRegime);
    setValueMode(nextRegime === 'caixa' ? 'liquido' : 'bruto');
    setLedgerPage(1);
  };

  const handlePresetDate = (preset: '2026' | '2025' | '2024' | '3m' | 'all') => {
    const { start, end } = buildDatePreset(preset);
    setDatePreset(preset);
    setDateStart(start);
    setDateEnd(end);
    setLedgerPage(1);
  };

  const setEmpresasSelection = (nextEmpresas: string[]) => {
    setDimensionFilters((prev) => {
      const next = { ...prev };
      if (nextEmpresas.length === 0) {
        delete next.empresa;
      } else {
        next.empresa = nextEmpresas;
      }
      return next;
    });
    setLedgerPage(1);
  };

  const activateCanvasForFilterIfEmpty = (dim: DreStudioDimensionKey, nextCount: number) => {
    if (activeDimensions.length === 0 && nextCount > 0) {
      const targetDim = getDefaultCanvasDimensionForFilter(dim, nextCount);
      setActiveDimensions([targetDim]);
      setActiveDim(targetDim);
      if (chartType === 'waterfall' && shouldPreferBarChartForFilter(dim)) {
        setChartType('bar');
      }
    }
  };

  const toggleEmpresa = (emp: string) => {
    const cur = dimensionFilters.empresa || [];
    const adding = !cur.includes(emp);
    const next = adding ? [...cur, emp] : cur.filter((item) => item !== emp);
    setEmpresasSelection(next);
    if (adding) {
      activateCanvasForFilterIfEmpty('empresa', next.length);
    }
  };

  const handleToggleDimensionValue = (dim: DreStudioDimensionKey, value: string) => {
    const cur = dimensionFilters[dim] || [];
    const adding = !cur.includes(value);
    const nextCount = adding ? cur.length + 1 : Math.max(0, cur.length - 1);
    setDimensionFilters((prev) => {
      const prevList = prev[dim] || [];
      const nextVals = prevList.includes(value)
        ? prevList.filter((v) => v !== value)
        : [...prevList, value];
      const next = { ...prev };
      if (nextVals.length === 0) {
        delete next[dim];
      } else {
        next[dim] = nextVals;
      }
      return next;
    });
    if (adding) {
      activateCanvasForFilterIfEmpty(dim, nextCount);
    }
    setLedgerPage(1);
  };

  const handleClearDimensionFilter = (dim: DreStudioDimensionKey) => {
    setDimensionFilters((prev) => {
      const next = { ...prev };
      delete next[dim];
      return next;
    });
    setLedgerPage(1);
  };

  const handleSelectMultipleDimensionValues = (dim: DreStudioDimensionKey, values: string[]) => {
    if (values.length === 0) return;
    const mergedCount = new Set([...(dimensionFilters[dim] || []), ...values]).size;
    setDimensionFilters((prev) => {
      const merged = Array.from(new Set([...(prev[dim] || []), ...values]));
      return { ...prev, [dim]: merged };
    });
    activateCanvasForFilterIfEmpty(dim, mergedCount);
    setLedgerPage(1);
  };

  const handleClearCanvasSliceFilters = () => {
    setDimensionFilters((prev) => (prev.empresa && prev.empresa.length > 0 ? { empresa: prev.empresa } : {}));
    setDrillPath([]);
    setConciliadoFilter('all');
    setSearch('');
    setLedgerPage(1);
  };

  const handleAddDimension = (dim: DreStudioDimensionKey) => {
    setActiveDimensions((prev) => (prev.includes(dim) ? prev : [...prev, dim]));
    setActiveDim(dim);
    setActiveTab('canvas');
  };

  const handleRemoveDimension = (dim: DreStudioDimensionKey) => {
    setActiveDimensions((prev) => {
      const next = prev.filter((d) => d !== dim);
      if (activeDim === dim) {
        setActiveDim(next[next.length - 1] || 'empresa');
      }
      return next;
    });
    setDrillPath((prev) => prev.filter((step) => step.dim !== dim));
    setLedgerPage(1);
  };

  const handleClearCanvas = () => {
    setActiveDimensions([]);
    setDrillPath([]);
    setDimensionFilters({});
    setConciliadoFilter('all');
    setSearch('');
    setActiveTab('canvas');
    setLedgerPage(1);
  };

  const handleApplyTemplate = (tpl: ReadyTemplateMeta) => {
    setActiveDimensions(tpl.dimensions);
    setActiveDim(tpl.dimensions[0] || 'empresa');
    setChartType(tpl.chartType);
    setDrillPath([]);
    setConciliadoFilter(tpl.conciliadoFilter || 'all');
    setActiveTab(tpl.activeTab);
    setLedgerPage(1);
  };

  const handleDrillRow = (row: DreStudioPivotRow) => {
    const step: DreStudioDrillStep = { dim: row.dimension, value: row.label };
    setDrillPath((prev) => {
      const filtered = prev.filter((s) => s.dim !== step.dim);
      return [...filtered, step];
    });
    setLedgerPage(1);

    const idx = activeDimensions.indexOf(row.dimension);
    if (idx >= 0 && idx + 1 < activeDimensions.length) {
      setActiveDim(activeDimensions[idx + 1]);
      return;
    }

    // Se chegou ao fim das dimensões ou já está no detalhe final, abre Lançamentos
    const nextSuggested = summaryData?.pivot.suggestedNext[0];
    if (row.dimension === 'fornecedor' || row.dimension === 'conciliacao' || !nextSuggested) {
      setActiveTab('lancamentos');
    } else if (activeDimensions.length < 3) {
      setActiveDimensions((prev) => (prev.includes(nextSuggested) ? prev : [...prev, nextSuggested]));
      setActiveDim(nextSuggested);
    } else {
      setActiveTab('lancamentos');
    }
  };

  const handleDrillBucketFromDre = (bucket: string) => {
    setDrillPath((prev) => {
      const filtered = prev.filter((s) => s.dim !== 'contaDre');
      return [...filtered, { dim: 'contaDre', value: bucket }];
    });
    setActiveTab('lancamentos');
    setLedgerPage(1);
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOverCanvas(false);
    try {
      const raw = e.dataTransfer.getData('application/x-dre-studio');
      if (!raw) return;
      const parsed = JSON.parse(raw) as { kind: 'dim' | 'chart'; value: string };
      if (parsed.kind === 'dim') {
        handleAddDimension(parsed.value as DreStudioDimensionKey);
      } else if (parsed.kind === 'chart') {
        setChartType(parsed.value as DreStudioChartType);
        if (activeDimensions.length === 0) {
          setActiveDimensions(['contaDre']);
          setActiveDim('contaDre');
        }
        setActiveTab('canvas');
      }
    } catch {
      // Ignora payload externo inválido
    }
  };

  const persistSavedViews = (next: DreStudioSavedView[]) => {
    setSavedViews(next);
    try {
      window.localStorage.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignora erro de escrita
    }
  };

  const handleSaveCurrentView = (nome: string) => {
    const newView: DreStudioSavedView = {
      id: `${Date.now()}`,
      nome,
      createdAt: new Date().toISOString(),
      regime,
      valueMode,
      dateStart,
      dateEnd,
      empresas,
      excludeSharedExpenses,
      activeDimensions,
      drillPath,
      dimensionFilters,
      conciliadoFilter,
      chartType,
      activeTab,
    };
    persistSavedViews([newView, ...savedViews]);
  };

  const handleApplySavedView = (v: DreStudioSavedView) => {
    setRegime(v.regime);
    setValueMode(v.valueMode);
    setDateStart(v.dateStart);
    setDateEnd(v.dateEnd);
    setDatePreset('custom');
    const restoredDimFilters: DreStudioDimensionFilters = { ...(v.dimensionFilters || {}) };
    if (v.empresas && v.empresas.length > 0) {
      restoredDimFilters.empresa = v.empresas;
    }
    setDimensionFilters(restoredDimFilters);
    setExcludeSharedExpenses(v.excludeSharedExpenses);
    setActiveDimensions(v.activeDimensions);
    setActiveDim(v.activeDimensions[0] || 'empresa');
    setDrillPath(v.drillPath);
    setConciliadoFilter(v.conciliadoFilter);
    setChartType(v.chartType);
    setActiveTab(v.activeTab);
    setLedgerPage(1);
  };

  const handleDeleteSavedView = (id: string) => {
    persistSavedViews(savedViews.filter((v) => v.id !== id));
  };

  const hasAnyDimensionFilter = Object.values(dimensionFilters).some((v) => v && v.length > 0);
  const isEmptyCanvas =
    activeTab === 'canvas' &&
    activeDimensions.length === 0 &&
    drillPath.length === 0 &&
    !hasAnyDimensionFilter &&
    conciliadoFilter === 'all';

  return (
    <div className="min-h-screen bg-[#FAFAF8] pb-20 text-slate-900 lg:pb-10">
      {/* HEADER EXECUTIVO FIXO (Mobile First) */}
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-2.5 px-3 py-2.5 sm:px-5">
          {/* Linha superior: Voltar ao Início + Título + Ações rápidas */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-stone-400 hover:bg-stone-50"
              >
                <ChevronLeft className="h-4 w-4 text-stone-600" />
                <span>Voltar ao Início</span>
              </Link>

              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                    DRE Studio
                  </h1>
                  <span className="hidden rounded border border-stone-200 bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 sm:inline">
                    {APP_VERSION}
                  </span>
                </div>
                <p className="hidden text-[11px] text-stone-500 md:block">
                  Visão unificada Gerencial + Caixa + Previsão com conciliação real Omie
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <ParityBadge
                parity={parityData}
                loading={parityLoading}
                onClick={() => setActiveTab('validacao')}
              />

              <button
                type="button"
                onClick={() => setShowFiltersBar((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors ${
                  showFiltersBar || empresas.length > 0 || excludeSharedExpenses
                    ? 'border-amber-500 bg-amber-50 text-amber-900'
                    : 'border-stone-300 bg-white text-slate-800 hover:bg-stone-50'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Filtros</span>
                {(empresas.length > 0 || excludeSharedExpenses) && (
                  <span className="rounded-full bg-amber-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {empresas.length + (excludeSharedExpenses ? 1 : 0)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSavedViewsOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-stone-50"
              >
                <Bookmark className="h-4 w-4 text-amber-700" />
                <span className="hidden sm:inline">Visões ({savedViews.length})</span>
              </button>

              <button
                type="button"
                onClick={() => fetchSummary(true)}
                disabled={summaryLoading}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-stone-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
                title="Atualizar dados e limpar cache"
                aria-label="Atualizar"
              >
                <RefreshCw className={`h-4 w-4 ${summaryLoading ? 'animate-spin text-amber-700' : ''}`} />
              </button>
            </div>
          </div>

          {/* Linha de controle principal: Regime [Competência | Caixa | Previsão] + Período rápido */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="grid grid-cols-3 rounded-md border border-stone-300 bg-stone-100 p-0.5 sm:inline-flex">
              {(
                [
                  { id: 'competencia', label: 'Competência' },
                  { id: 'caixa', label: 'Caixa' },
                  { id: 'previsao', label: 'Previsão' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleRegimeChange(r.id)}
                  className={`min-h-[40px] rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                    regime === r.id
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-stone-700 hover:text-slate-900'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: '2026', label: '2026' },
                  { id: '2025', label: '2025' },
                  { id: '2024', label: '2024' },
                  { id: '3m', label: 'Últ. 3m' },
                  { id: 'all', label: '2024–2026' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetDate(p.id)}
                  className={`min-h-[38px] rounded border px-2.5 text-xs font-semibold transition-colors ${
                    datePreset === p.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <span className="hidden items-center gap-1 pl-1 text-[11px] text-stone-500 md:inline-flex">
                <Calendar className="h-3.5 w-3.5" />
                {formatIsoDateBr(dateStart)} — {formatIsoDateBr(dateEnd)}
              </span>
            </div>
          </div>

          {/* Barra de filtros avançados recolhida por padrão (Regra 4 do GEMINI.md) */}
          {showFiltersBar && (
            <div className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-stone-50 p-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 flex items-center gap-1 text-[11px] font-bold uppercase text-stone-600">
                  <Filter className="h-3.5 w-3.5" />
                  Empresas:
                </span>
                <button
                  type="button"
                  onClick={() => setEmpresasSelection([])}
                  className={`min-h-[38px] rounded border px-2.5 text-xs font-semibold ${
                    empresas.length === 0
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  Consolidado
                </button>
                {EMPRESAS_LIST.map((emp) => {
                  const active = empresas.includes(emp);
                  return (
                    <button
                      key={emp}
                      type="button"
                      onClick={() => toggleEmpresa(emp)}
                      className={`min-h-[38px] rounded border px-2.5 text-xs font-semibold ${
                        active
                          ? 'border-amber-600 bg-amber-50 text-amber-950'
                          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {emp}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded border border-stone-300 bg-white px-2.5 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={excludeSharedExpenses}
                    onChange={(e) => setExcludeSharedExpenses(e.target.checked)}
                    className="h-4 w-4 accent-amber-700"
                  />
                  <span>Excluir Despesas Rateadas</span>
                </label>

                <div className="flex rounded border border-stone-300 bg-white p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setValueMode('bruto')}
                    className={`min-h-[34px] rounded px-2.5 font-semibold ${
                      valueMode === 'bruto' ? 'bg-slate-900 text-white' : 'text-stone-600'
                    }`}
                  >
                    Bruto
                  </button>
                  <button
                    type="button"
                    onClick={() => setValueMode('liquido')}
                    className={`min-h-[34px] rounded px-2.5 font-semibold ${
                      valueMode === 'liquido' ? 'bg-slate-900 text-white' : 'text-stone-600'
                    }`}
                  >
                    Líquido Pago
                  </button>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={dateStart}
                    aria-label="Data inicial"
                    onChange={(e) => {
                      setDateStart(e.target.value);
                      setDatePreset('custom');
                    }}
                    className="min-h-[38px] rounded border border-stone-300 bg-white px-2 text-xs"
                  />
                  <span className="text-stone-500">até</span>
                  <input
                    type="date"
                    value={dateEnd}
                    aria-label="Data final"
                    onChange={(e) => {
                      setDateEnd(e.target.value);
                      setDatePreset('custom');
                    }}
                    className="min-h-[38px] rounded border border-stone-300 bg-white px-2 text-xs"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* CORPO PRINCIPAL */}
      <main className="mx-auto max-w-[1600px] space-y-4 px-3 pt-4 sm:px-5">
        {/* Erro global da API */}
        {summaryError && (
          <div className="flex flex-col items-start justify-between gap-2 rounded-lg border border-red-300 bg-red-50 p-4 text-xs text-red-900 sm:flex-row sm:items-center">
            <div>
              <strong>Não foi possível carregar o DRE Studio:</strong> {summaryError}
            </div>
            <button
              type="button"
              onClick={() => fetchSummary(true)}
              className="min-h-[40px] shrink-0 rounded border border-red-400 bg-white px-3 font-semibold text-red-800 hover:bg-red-100"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Faixa fixa de KPIs */}
        {summaryData ? (
          <KpiStrip
            dre={summaryData.dre}
            conciliacao={summaryData.conciliacao}
            indicadores={summaryData.indicadores}
            loading={summaryLoading}
            onOpenConciliacao={() => setActiveTab('conciliacao')}
            onOpenDre={() => setActiveTab('dre')}
            selectedCalcItems={syncedCalcItems}
            onToggleCalcItem={handleToggleCalcItem}
          />
        ) : (
          <KpiStrip
            dre={{
              linhas: [],
              totais: {},
              mensal: {},
              periodos: [],
              isConsolidado: true,
              excludeSharedExpenses: false,
              fclBreakdown: {
                lucroAntesFcl: 0,
                outrasEntradasOperacionais: 0,
                intermediacaoReceitas: 0,
                mutuoEntradas: 0,
                totalOutrasEntradas: 0,
                totalInvestimentos: 0,
                fcl: 0,
                dividendosTotal: 0,
                dividendosConsiderados: 0,
                intermediacaoSaidas: 0,
                mutuoSaidas: 0,
                totalRetiradas: 0,
                fclAposRetiradas: 0,
              },
            }}
            conciliacao={{
              totalElegiveis: 0,
              conciliadosQtd: 0,
              pendentesQtd: 0,
              semExtratoQtd: 0,
              historicoQtd: 0,
              valorElegivel: 0,
              valorConciliado: 0,
              valorPendente: 0,
              pctQtd: 0,
              pctValor: 0,
              porContaCorrente: [],
            }}
            indicadores={[]}
            loading={summaryLoading}
          />
        )}

        {/* Layout Sidebar Biblioteca + Área de Análise */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <LibraryPanel
            activeDimensions={activeDimensions}
            suggestedNext={summaryData?.pivot.suggestedNext || ['empresa', 'contaDre', 'projeto', 'conciliacao']}
            chartType={chartType}
            dimensionOptions={summaryData?.dimensionOptions || {}}
            dimensionFilters={dimensionFilters}
            onToggleDimensionValue={handleToggleDimensionValue}
            onClearDimensionFilter={handleClearDimensionFilter}
            onSelectMultipleDimensionValues={handleSelectMultipleDimensionValues}
            mobileOpen={mobileLibOpen}
            onCloseMobile={() => setMobileLibOpen(false)}
            onOpenMobile={() => setMobileLibOpen(true)}
            onAddDimension={handleAddDimension}
            onSelectChart={(ch) => {
              setChartType(ch);
              if (activeDimensions.length === 0) {
                setActiveDimensions(['contaDre']);
                setActiveDim('contaDre');
              }
              setActiveTab('canvas');
            }}
            onApplyTemplate={handleApplyTemplate}
            onOpenIndicadores={() => setActiveTab('indicadores')}
          />

          <section className="min-w-0 flex-1 space-y-3">
            {/* Abas executivas + Breadcrumb de drill */}
            <div className="flex flex-col gap-2 rounded-lg border border-stone-200 bg-white p-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'canvas', label: 'Canvas & Gráficos' },
                    { id: 'dre', label: 'DRE Gerencial' },
                    { id: 'conciliacao', label: 'Conciliação' },
                    { id: 'indicadores', label: 'Indicadores' },
                    { id: 'lancamentos', label: 'Lançamentos' },
                    { id: 'validacao', label: 'Validação (/dre)' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`min-h-[40px] shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === t.id
                        ? 'bg-slate-900 text-white'
                        : 'text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {(activeDimensions.length > 0 ||
                drillPath.length > 0 ||
                conciliadoFilter !== 'all' ||
                Object.keys(dimensionFilters).length > 0) && (
                <button
                  type="button"
                  onClick={handleClearCanvas}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 self-start rounded border border-stone-300 bg-stone-50 px-2.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 sm:self-auto"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Limpar canvas</span>
                </button>
              )}
            </div>

            {/* Breadcrumb ativo + aviso de histórico */}
            {(drillPath.length > 0 ||
              conciliadoFilter !== 'all' ||
              Object.keys(dimensionFilters).length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs">
                <span className="font-bold text-amber-950">Recorte ativo:</span>
                {Object.entries(dimensionFilters).map(([dimKey, vals]) => {
                  if (!vals || vals.length === 0) return null;
                  const typedDim = dimKey as DreStudioDimensionKey;
                  const labelText =
                    vals.length <= 2 ? vals.join(', ') : `${vals.length} selecionados`;
                  return (
                    <span
                      key={`dimfilter:${dimKey}`}
                      className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-900"
                    >
                      <span className="text-stone-500">{DIMENSION_LABELS[typedDim]}:</span>
                      <span>{labelText}</span>
                      <button
                        type="button"
                        onClick={() => handleClearDimensionFilter(typedDim)}
                        className="ml-0.5 text-stone-400 hover:text-red-700"
                        aria-label={`Remover filtro de ${DIMENSION_LABELS[typedDim]}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
                {drillPath.map((step) => (
                  <span
                    key={`${step.dim}:${step.value}`}
                    className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-900"
                  >
                    <span className="text-stone-500">{DIMENSION_LABELS[step.dim]}:</span>
                    <span>{step.value}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDrillPath((prev) => prev.filter((s) => s.dim !== step.dim));
                        setLedgerPage(1);
                      }}
                      className="ml-0.5 text-stone-400 hover:text-red-700"
                      aria-label={`Remover filtro ${step.value}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {conciliadoFilter !== 'all' && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    <span>Conciliação: {conciliadoFilter === 'conciliado' ? 'Somente Conciliados' : 'Pendentes'}</span>
                    <button
                      type="button"
                      onClick={() => setConciliadoFilter('all')}
                      className="text-stone-400 hover:text-red-700"
                      aria-label="Limpar filtro de conciliação"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
              </div>
            )}

            {summaryData?.meta.hasHistoricalConsolidated && activeTab !== 'lancamentos' && (
              <div className="flex items-start gap-2 rounded-lg border border-stone-200 bg-stone-100/70 px-3.5 py-2 text-xs text-stone-700">
                <Archive className="mt-0.5 h-4 w-4 shrink-0 text-stone-600" />
                <span>
                  O intervalo selecionado inclui períodos pré-corte em <strong>Histórico consolidado</strong> (base fixa manual sem detalhamento por fornecedor ou extrato bancário).
                </span>
              </div>
            )}

            {/* DROP-ZONE + TELA INICIAL LIMPA OU CANVAS ATIVO */}
            {activeTab === 'canvas' && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOverCanvas(true);
                }}
                onDragLeave={() => setIsDragOverCanvas(false)}
                onDrop={handleCanvasDrop}
                className={`space-y-4 rounded-xl transition-colors ${
                  isDragOverCanvas
                    ? 'ring-2 ring-amber-500 ring-offset-2 ring-offset-[#FAFAF8]'
                    : ''
                }`}
              >
                {isEmptyCanvas ? (
                  <div className="space-y-4">
                    <div
                      className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors ${
                        isDragOverCanvas
                          ? 'border-amber-600 bg-amber-50/70'
                          : 'border-stone-300 bg-white'
                      }`}
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-stone-200 bg-stone-50">
                        <Layers className="h-6 w-6 text-amber-700" />
                      </div>
                      <h2 className="mt-3 text-base font-bold text-slate-900">
                        Monte sua visão financeira
                      </h2>
                      <p className="mt-1 max-w-lg text-xs leading-relaxed text-stone-600">
                        Arraste uma <strong>Dimensão</strong> ou <strong>Gráfico</strong> da Biblioteca à esquerda para o centro (ou toque em{' '}
                        <span className="font-semibold text-slate-900">+ Adicionar ao Canvas</span> no celular). Cada camada escolhida abre apenas as análises compatíveis abaixo dela.
                      </p>

                      {summaryData && (
                        <p className="mt-2 text-[11px] font-medium text-stone-500">
                          Base ativa: {summaryData.meta.totalRegistros.toLocaleString('pt-BR')} lançamentos filtrados ({formatIsoDateBr(dateStart)} até {formatIsoDateBr(dateEnd)})
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="mb-2 flex items-center gap-1.5 px-1">
                        <Sparkles className="h-4 w-4 text-amber-700" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                          Modelos Prontos em 1 Clique
                        </h3>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {READY_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => handleApplyTemplate(tpl)}
                            className="flex min-h-[84px] flex-col justify-between rounded-lg border border-stone-200 bg-white p-3.5 text-left transition-colors hover:border-amber-500 hover:bg-amber-50/30"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-sm font-bold text-slate-900">{tpl.titulo}</span>
                              <span className="shrink-0 rounded border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-700">
                                {tpl.tag}
                              </span>
                            </div>
                            <p className="mt-1.5 text-xs text-stone-600">{tpl.subtitulo}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : summaryData && summaryData.meta.totalRegistros === 0 && !summaryLoading ? (
                  <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
                    <p className="text-sm font-bold text-slate-900">
                      Nenhum resultado encontrado para este recorte
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      Ajuste o período, as empresas ou remova filtros do breadcrumb.
                    </p>
                    <button
                      type="button"
                      onClick={handleClearCanvas}
                      className="mt-3 min-h-[44px] rounded-md border border-stone-300 bg-stone-50 px-4 text-xs font-semibold text-slate-800 hover:bg-stone-100"
                    >
                      Restaurar filtros do canvas
                    </button>
                  </div>
                ) : (
                  summaryData && (
                    <>
                      <ChartFactory
                        chartType={chartType}
                        onChangeChartType={setChartType}
                        dimension={summaryData.pivot.dimension}
                        waterfall={summaryData.charts.waterfall}
                        seriesMensal={summaryData.charts.seriesMensal}
                        pivotRows={summaryData.pivot.rows}
                        heatmap={summaryData.charts.heatmap}
                        dateStart={summaryData.meta.dateStart}
                        dateEnd={summaryData.meta.dateEnd}
                        onDrillValue={(val) => {
                          const targetRow = summaryData.pivot.rows.find((r) => r.label === val);
                          if (targetRow) handleDrillRow(targetRow);
                        }}
                      />

                      <PivotBoard
                        activeDimensions={
                          activeDimensions.length > 0 ? activeDimensions : [summaryData.pivot.dimension]
                        }
                        activeDim={summaryData.pivot.dimension}
                        suggestedNext={summaryData.pivot.suggestedNext}
                        rows={summaryData.pivot.rows}
                        onSelectActiveDim={(d) => setActiveDim(d)}
                        onRemoveDim={handleRemoveDimension}
                        onAddSuggestedDim={handleAddDimension}
                        onDrillRow={handleDrillRow}
                        selectedCalcItems={syncedCalcItems}
                        onToggleCalcItem={handleToggleCalcItem}
                      />
                    </>
                  )
                )}
              </div>
            )}

            {activeTab === 'dre' && summaryData && (
              <DreTableExecutive
                dre={summaryData.dre}
                onDrillBucket={handleDrillBucketFromDre}
                selectedCalcItems={syncedCalcItems}
                onToggleCalcItem={handleToggleCalcItem}
              />
            )}

            {activeTab === 'conciliacao' && summaryData && (
              <ConciliacaoPanel
                resumo={summaryData.conciliacao}
                onFilterAccountPending={(emp, conta) => {
                  setEmpresasSelection([emp]);
                  setDrillPath([{ dim: 'contaCorrente', value: conta }]);
                  setConciliadoFilter('pendente');
                  setActiveTab('lancamentos');
                  setLedgerPage(1);
                }}
                onViewAllPending={() => {
                  setConciliadoFilter('pendente');
                  setActiveTab('lancamentos');
                  setLedgerPage(1);
                }}
              />
            )}

            {activeTab === 'indicadores' && summaryData && (
              <IndicadoresPanel indicadores={summaryData.indicadores} />
            )}

            {activeTab === 'lancamentos' && (
              <LedgerTable
                data={ledgerData}
                loading={ledgerLoading}
                error={ledgerError}
                search={search}
                onSearchChange={setSearch}
                conciliadoFilter={conciliadoFilter}
                onConciliadoFilterChange={(f) => {
                  setConciliadoFilter(f);
                  setLedgerPage(1);
                }}
                page={ledgerPage}
                onPageChange={setLedgerPage}
                onRetry={fetchLedger}
              />
            )}

            {activeTab === 'validacao' && (
              <ParityPanel
                parity={parityData}
                loading={parityLoading}
                error={parityError}
                onRetry={() => fetchParity(true)}
                onSelectEmpresa={(emp) => {
                  setEmpresasSelection([emp]);
                  setLedgerPage(1);
                }}
                onClearCanvasSliceFilters={handleClearCanvasSliceFilters}
              />
            )}
          </section>
        </div>
      </main>

      <SavedViewsModal
        open={savedViewsOpen}
        onClose={() => setSavedViewsOpen(false)}
        views={savedViews}
        onSaveCurrent={handleSaveCurrentView}
        onApplyView={handleApplySavedView}
        onDeleteView={handleDeleteSavedView}
      />

      <ExpressCalculator
        items={syncedCalcItems}
        onToggleItem={handleToggleCalcItem}
        onClearAll={handleClearCalcItems}
      />
    </div>
  );
}
