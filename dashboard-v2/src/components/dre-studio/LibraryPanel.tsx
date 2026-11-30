'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Gauge,
  GripVertical,
  Layers,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  DreStudioChartType,
  DreStudioDimensionFilters,
  DreStudioDimensionKey,
  DreStudioDimensionOption,
} from '@/types/dre-studio';
import {
  CHART_CATALOG,
  DIMENSION_CATALOG,
  READY_TEMPLATES,
  formatBrl,
  type ReadyTemplateMeta,
} from './formatters';

interface LibraryPanelProps {
  activeDimensions: DreStudioDimensionKey[];
  suggestedNext: DreStudioDimensionKey[];
  chartType: DreStudioChartType;
  dimensionOptions: Partial<Record<DreStudioDimensionKey, DreStudioDimensionOption[]>>;
  dimensionFilters: DreStudioDimensionFilters;
  onToggleDimensionValue: (dim: DreStudioDimensionKey, value: string) => void;
  onClearDimensionFilter: (dim: DreStudioDimensionKey) => void;
  onSelectMultipleDimensionValues: (dim: DreStudioDimensionKey, values: string[]) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenMobile: () => void;
  onAddDimension: (dim: DreStudioDimensionKey) => void;
  onSelectChart: (chart: DreStudioChartType) => void;
  onApplyTemplate: (template: ReadyTemplateMeta) => void;
  onOpenIndicadores: () => void;
}

export function LibraryPanel({
  activeDimensions,
  suggestedNext,
  chartType,
  dimensionOptions,
  dimensionFilters,
  onToggleDimensionValue,
  onClearDimensionFilter,
  onSelectMultipleDimensionValues,
  mobileOpen,
  onCloseMobile,
  onOpenMobile,
  onAddDimension,
  onSelectChart,
  onApplyTemplate,
  onOpenIndicadores,
}: LibraryPanelProps) {
  const [openSection, setOpenSection] = useState<'dims' | 'templates' | 'charts'>('dims');
  const [mobileTab, setMobileTab] = useState<'dims' | 'templates' | 'charts'>('dims');
  const [expandedDim, setExpandedDim] = useState<DreStudioDimensionKey | null>('empresa');
  const [dimSearch, setDimSearch] = useState<string>('');

  const activeSet = useMemo(() => new Set(activeDimensions), [activeDimensions]);
  const suggestedSet = useMemo(() => new Set(suggestedNext), [suggestedNext]);

  const totalSelectedCount = useMemo(
    () =>
      Object.values(dimensionFilters || {}).reduce(
        (acc, list) => acc + (Array.isArray(list) ? list.length : 0),
        0
      ),
    [dimensionFilters]
  );

  const handleDragStart = (e: React.DragEvent, payload: { kind: 'dim' | 'chart'; value: string }) => {
    e.dataTransfer.setData('application/x-dre-studio', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const toggleExpandDim = (dim: DreStudioDimensionKey) => {
    setExpandedDim((prev) => (prev === dim ? null : dim));
    setDimSearch('');
  };

  const renderDimensionsList = (isMobile = false) => (
    <div className="space-y-1.5">
      {DIMENSION_CATALOG.map((item) => {
        const isActive = activeSet.has(item.key);
        const isSuggested = !isActive && suggestedSet.has(item.key);
        const isExpanded = expandedDim === item.key;
        const selectedVals = dimensionFilters[item.key] || [];
        const selectedSet = new Set(selectedVals);
        const options = dimensionOptions[item.key] || [];
        const searchLow = dimSearch.trim().toLowerCase();
        const filteredOptions = isExpanded && searchLow
          ? options.filter((opt) => opt.value.toLowerCase().includes(searchLow))
          : options;

        return (
          <div
            key={item.key}
            draggable={!isMobile && !isActive && !isExpanded}
            onDragStart={(e) => handleDragStart(e, { kind: 'dim', value: item.key })}
            className={`group rounded-md border transition-colors ${
              selectedVals.length > 0
                ? 'border-amber-400 bg-amber-50/40'
                : isActive
                  ? 'border-emerald-300 bg-emerald-50/60'
                  : isSuggested
                    ? 'border-amber-300 bg-amber-50/30 hover:border-amber-500'
                    : 'border-stone-200 bg-white hover:border-stone-400'
            }`}
          >
            <div className="flex min-h-[44px] items-center justify-between gap-1.5 px-2 py-1.5">
              <button
                type="button"
                onClick={() => toggleExpandDim(item.key)}
                className="flex min-h-[40px] min-w-0 flex-1 items-center gap-1.5 text-left"
                title={`Abrir opções de ${item.label} para seleção individual ou múltipla`}
                aria-expanded={isExpanded}
              >
                {!isMobile && (
                  <GripVertical className="h-4 w-4 shrink-0 text-stone-400 group-hover:text-stone-600" />
                )}
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-700" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-stone-500" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-slate-900">
                      {item.label}
                    </span>
                    {selectedVals.length > 0 ? (
                      <span className="shrink-0 rounded bg-amber-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {selectedVals.length} sel.
                      </span>
                    ) : isSuggested ? (
                      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        Sugerida
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-[11px] text-stone-500">
                    {options.length > 0
                      ? `${options.length} ${options.length === 1 ? 'opção' : 'opções'} · toque para filtrar`
                      : item.shortDesc}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onAddDimension(item.key);
                  if (isMobile) onCloseMobile();
                }}
                className={`flex h-9 min-w-[36px] shrink-0 items-center justify-center rounded border px-2 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-emerald-300 bg-white text-emerald-700'
                    : 'border-stone-300 bg-stone-50 text-slate-800 hover:border-amber-500 hover:bg-amber-50'
                }`}
                title={
                  isActive
                    ? `${item.label} já agrupa no canvas`
                    : `Agrupar gráfico/tabela por ${item.label}`
                }
                aria-label={isActive ? `${item.label} ativo` : `Agrupar por ${item.label}`}
              >
                {isActive ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </button>
            </div>

            {/* Accordion de seleção individual ou múltipla */}
            {isExpanded && (
              <div className="border-t border-stone-200/80 bg-white/95 px-2.5 py-2">
                {options.length > 5 && (
                  <div className="relative mb-2">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                    <input
                      type="text"
                      value={dimSearch}
                      onChange={(e) => setDimSearch(e.target.value)}
                      placeholder={`Buscar em ${item.label}...`}
                      aria-label={`Buscar em ${item.label}`}
                      className="min-h-[36px] w-full rounded border border-stone-300 bg-white pl-7 pr-2 text-[11px] text-slate-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                )}

                {options.length > 0 && (
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        onSelectMultipleDimensionValues(
                          item.key,
                          filteredOptions.slice(0, 25).map((o) => o.value)
                        )
                      }
                      className="font-semibold text-slate-700 hover:text-amber-800 hover:underline"
                    >
                      Marcar {filteredOptions.length > 25 ? '25 primeiros' : 'visíveis'}
                    </button>
                    {selectedVals.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onClearDimensionFilter(item.key)}
                        className="font-semibold text-red-700 hover:underline"
                      >
                        Limpar ({selectedVals.length})
                      </button>
                    )}
                  </div>
                )}

                {filteredOptions.length === 0 ? (
                  <p className="py-2 text-center text-[11px] text-stone-500">
                    Nenhuma opção encontrada neste período.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
                    {filteredOptions.map((opt) => {
                      const checked = selectedSet.has(opt.value);
                      return (
                        <label
                          key={opt.value}
                          className={`flex min-h-[38px] cursor-pointer items-center justify-between gap-2 rounded border px-2 py-1 text-[11px] transition-colors ${
                            checked
                              ? 'border-amber-400 bg-amber-50/70 font-semibold text-slate-900'
                              : 'border-stone-100 bg-stone-50/50 text-slate-800 hover:border-stone-300'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => onToggleDimensionValue(item.key, opt.value)}
                              className="h-4 w-4 shrink-0 accent-amber-700"
                            />
                            <span className="truncate" title={opt.value}>
                              {opt.value}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] text-stone-500 tabular-nums">
                            {formatBrl(opt.total, true)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderTemplatesList = (isMobile = false) => (
    <div className="space-y-1.5">
      {READY_TEMPLATES.map((tpl) => (
        <button
          key={tpl.id}
          type="button"
          onClick={() => {
            onApplyTemplate(tpl);
            if (isMobile) onCloseMobile();
          }}
          className="flex min-h-[44px] w-full flex-col rounded-md border border-stone-200 bg-white p-2.5 text-left transition-colors hover:border-amber-500 hover:bg-amber-50/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">{tpl.titulo}</span>
            <span className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[10px] font-medium text-stone-600">
              {tpl.tag}
            </span>
          </div>
          <span className="mt-1 text-[11px] leading-snug text-stone-500">{tpl.subtitulo}</span>
        </button>
      ))}
    </div>
  );

  const renderChartsList = (isMobile = false) => (
    <div className="space-y-1.5">
      {CHART_CATALOG.map((ch) => {
        const selected = chartType === ch.type;
        return (
          <button
            key={ch.type}
            type="button"
            draggable={!isMobile}
            onDragStart={(e) => handleDragStart(e, { kind: 'chart', value: ch.type })}
            onClick={() => {
              onSelectChart(ch.type);
              if (isMobile) onCloseMobile();
            }}
            className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition-colors ${
              selected
                ? 'border-amber-500 bg-amber-50/60'
                : 'border-stone-200 bg-white hover:border-stone-400'
            }`}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900">{ch.label}</div>
              <div className="truncate text-[11px] text-stone-500">{ch.subtitle}</div>
            </div>
            {selected && <Check className="h-4 w-4 shrink-0 text-amber-700" />}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {/* DESKTOP SIDEBAR */}
      <aside className="hidden w-72 shrink-0 flex-col gap-3 lg:flex">
        <div className="rounded-lg border border-stone-200 bg-white p-3">
          <div className="mb-3 flex items-center justify-between border-b border-stone-100 pb-2.5">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-amber-700" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                Biblioteca de Análise
              </h2>
            </div>
            <span className="text-[11px] text-stone-500">
              {totalSelectedCount > 0 ? `${totalSelectedCount} filtro(s)` : 'Abrir ou +'}
            </span>
          </div>

          {/* 1. Dimensões */}
          <div className="mb-2">
            <button
              type="button"
              onClick={() => setOpenSection(openSection === 'dims' ? 'templates' : 'dims')}
              className="flex min-h-[40px] w-full items-center justify-between rounded px-1.5 py-1.5 text-left text-xs font-bold text-slate-800 hover:bg-stone-50"
            >
              <span className="flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-stone-600" />
                Dimensões ({DIMENSION_CATALOG.length})
              </span>
              {openSection === 'dims' ? (
                <ChevronDown className="h-4 w-4 text-stone-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-stone-500" />
              )}
            </button>
            {openSection === 'dims' && <div className="mt-1.5">{renderDimensionsList(false)}</div>}
          </div>

          {/* 2. Modelos Prontos */}
          <div className="mb-2 border-t border-stone-100 pt-2">
            <button
              type="button"
              onClick={() => setOpenSection(openSection === 'templates' ? 'dims' : 'templates')}
              className="flex min-h-[40px] w-full items-center justify-between rounded px-1.5 py-1.5 text-left text-xs font-bold text-slate-800 hover:bg-stone-50"
            >
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-700" />
                Modelos Prontos ({READY_TEMPLATES.length})
              </span>
              {openSection === 'templates' ? (
                <ChevronDown className="h-4 w-4 text-stone-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-stone-500" />
              )}
            </button>
            {openSection === 'templates' && (
              <div className="mt-1.5">{renderTemplatesList(false)}</div>
            )}
          </div>

          {/* 3. Gráficos */}
          <div className="mb-2 border-t border-stone-100 pt-2">
            <button
              type="button"
              onClick={() => setOpenSection(openSection === 'charts' ? 'dims' : 'charts')}
              className="flex min-h-[40px] w-full items-center justify-between rounded px-1.5 py-1.5 text-left text-xs font-bold text-slate-800 hover:bg-stone-50"
            >
              <span className="flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-stone-600" />
                Gráficos Recharts ({CHART_CATALOG.length})
              </span>
              {openSection === 'charts' ? (
                <ChevronDown className="h-4 w-4 text-stone-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-stone-500" />
              )}
            </button>
            {openSection === 'charts' && <div className="mt-1.5">{renderChartsList(false)}</div>}
          </div>

          {/* 4. Indicadores */}
          <div className="border-t border-stone-100 pt-2.5">
            <button
              type="button"
              onClick={onOpenIndicadores}
              className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-stone-400 hover:bg-stone-100"
            >
              <span className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-emerald-700" />
                Painel de Indicadores (13)
              </span>
              <ChevronRight className="h-4 w-4 text-stone-500" />
            </button>
          </div>
        </div>
      </aside>

      {/* MOBILE FLOATING CTA + BOTTOM SHEET */}
      <div className="fixed bottom-4 right-4 z-40 lg:hidden">
        <button
          type="button"
          onClick={onOpenMobile}
          className="flex min-h-[48px] items-center gap-2 rounded-full border border-stone-800 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg active:scale-95"
        >
          <Plus className="h-4 w-4 text-amber-400" />
          <span>
            Dimensões & Filtros{totalSelectedCount > 0 ? ` (${totalSelectedCount})` : ''}
          </span>
        </button>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex items-end lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onCloseMobile}
              className="fixed inset-0 bg-slate-950/40"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative z-10 flex max-h-[82vh] w-full flex-col rounded-t-2xl border-t border-stone-300 bg-[#FAFAF8]"
            >
              <div className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-amber-700" />
                  <span className="text-sm font-bold text-slate-900">Biblioteca DRE Studio</span>
                </div>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  className="flex h-11 w-11 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100"
                  aria-label="Fechar biblioteca"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 border-b border-stone-200 bg-white px-3 py-2">
                {(
                  [
                    { id: 'dims', label: 'Dimensões' },
                    { id: 'templates', label: 'Modelos' },
                    { id: 'charts', label: 'Gráficos' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMobileTab(t.id)}
                    className={`min-h-[44px] rounded-md text-xs font-semibold transition-colors ${
                      mobileTab === t.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                {mobileTab === 'dims' && renderDimensionsList(true)}
                {mobileTab === 'templates' && renderTemplatesList(true)}
                {mobileTab === 'charts' && renderChartsList(true)}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
