'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, CalendarDays, ChevronRight, Info } from 'lucide-react';
import type {
  DreGerencialLinha,
  DreGerencialResult,
  DreStudioCalcItem,
} from '@/types/dre-studio';
import { getDreLineCalcType } from '@/services/dre-studio/calculator.engine';
import { computeDreLineAverage, formatBrl, formatPercent } from './formatters';

interface DreTableExecutiveProps {
  dre: DreGerencialResult;
  onDrillBucket: (bucket: string) => void;
  selectedCalcItems?: DreStudioCalcItem[];
  onToggleCalcItem?: (item: DreStudioCalcItem) => void;
}

const SECTION_TITLES: Record<DreGerencialLinha['secao'], string> = {
  ENTRADAS_OPERACIONAIS: 'Entradas Operacionais',
  IMPOSTOS: 'Impostos sobre Faturamento e Lucro',
  CUSTOS_OPERACIONAIS: 'Custos Operacionais',
  DESPESAS_RATEADAS: 'Despesas Administrativas e Rateadas',
  RESULTADO: 'Resultado Operacional',
  OUTRAS_ENTRADAS: 'Outras Entradas (Inclui Não Operacional FCL)',
  INVESTIMENTOS: 'Investimentos',
  FCL: 'Fluxo de Caixa Livre (FCL)',
  ABAIXO_LINHA_RETIRADAS: 'Abaixo da Linha — Retiradas dos Sócios (FCL)',
};

export function DreTableExecutive({
  dre,
  onDrillBucket,
  selectedCalcItems,
  onToggleCalcItem,
}: DreTableExecutiveProps) {
  const [showMonthly, setShowMonthly] = useState(true);
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const bottomScrollRef = useRef<HTMLDivElement | null>(null);
  const isSyncingScrollRef = useRef(false);
  const [tableScrollWidth, setTableScrollWidth] = useState(0);

  const selectedIds = useMemo(
    () => new Set((selectedCalcItems || []).map((it) => it.id)),
    [selectedCalcItems]
  );
  const selectedDreCount = useMemo(
    () => (selectedCalcItems || []).filter((it) => it.source === 'dre').length,
    [selectedCalcItems]
  );

  const visibleLinhas = dre.linhas;
  const reversedPeriodos = useMemo(() => [...dre.periodos].reverse(), [dre.periodos]);
  const periodos = showMonthly ? reversedPeriodos : [];

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const measure = () => {
      setTableScrollWidth(el.scrollWidth);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [showMonthly, reversedPeriodos.length, visibleLinhas.length]);

  const syncHorizontalScroll = useCallback((source: 'top' | 'table' | 'bottom') => {
    if (isSyncingScrollRef.current) return;
    const targets = {
      top: topScrollRef.current,
      table: tableScrollRef.current,
      bottom: bottomScrollRef.current,
    };
    const origin = targets[source];
    if (!origin) return;
    isSyncingScrollRef.current = true;
    const nextLeft = origin.scrollLeft;
    if (source !== 'top' && targets.top) targets.top.scrollLeft = nextLeft;
    if (source !== 'table' && targets.table) targets.table.scrollLeft = nextLeft;
    if (source !== 'bottom' && targets.bottom) targets.bottom.scrollLeft = nextLeft;
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  }, []);

  const renderValue = (l: DreGerencialLinha, val: number) => {
    if (l.tipo === 'indicador') {
      return formatPercent(val);
    }
    return formatBrl(val);
  };

  let lastSecao: DreGerencialLinha['secao'] | null = null;

  return (
    <div className="rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              DRE Gerencial Estrutural + Faixa FCL
            </h3>
            {selectedDreCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                <Calculator className="h-3 w-3" />
                <span>
                  {selectedDreCount} {selectedDreCount === 1 ? 'rubrica na calculadora' : 'rubricas na calculadora'}
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-stone-500">
            {dre.isConsolidado
              ? 'Visão Consolidada: Distribuição de Dividendos incluída em Retiradas dos Sócios.'
              : 'Visão Individual: Dividendos exibidos apenas para referência; não abatem no FCL individual.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowMonthly((prev) => !prev)}
          className={`flex min-h-[44px] items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
            showMonthly
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-stone-300 bg-stone-50 text-slate-800 hover:bg-stone-100'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          <span>{showMonthly ? 'Ocultar meses' : `Abrir ${dre.periodos.length} meses`}</span>
        </button>
      </div>

      {/* MOBILE (< md): Lista responsiva em blocos */}
      <div className="divide-y divide-stone-100 md:hidden">
        {visibleLinhas.map((l) => {
          const showHeader = l.secao !== lastSecao;
          lastSecao = l.secao;
          const isBelowLine = l.secao === 'ABAIXO_LINHA_RETIRADAS';
          const isSubtotal = l.tipo === 'subtotal';
          const isPercent = l.tipo === 'indicador';
          const canDrill = Boolean(l.drillBucket);
          const itemId = `dre-${l.key}`;
          const isSelectedForCalc = selectedIds.has(itemId);
          const calcPayload: DreStudioCalcItem = {
            id: itemId,
            title: l.titulo,
            value: l.total,
            type: getDreLineCalcType(l),
            source: 'dre',
            syncKey: l.key,
          };

          return (
            <React.Fragment key={l.key}>
              {showHeader && (
                <div
                  className={`px-3 py-2 text-[11px] font-bold uppercase tracking-wider ${
                    isBelowLine
                      ? 'bg-amber-50 text-amber-900'
                      : 'bg-stone-100 text-stone-700'
                  }`}
                >
                  {SECTION_TITLES[l.secao]}
                </div>
              )}
              <div
                className={`flex min-h-[44px] items-center gap-2 px-3 py-2 ${
                  isSelectedForCalc
                    ? 'bg-amber-50/70 ring-1 ring-inset ring-amber-400/70'
                    : isSubtotal
                      ? 'bg-stone-50 font-bold'
                      : 'bg-white'
                }`}
              >
                <button
                  type="button"
                  disabled={!canDrill}
                  onClick={() => l.drillBucket && onDrillBucket(l.drillBucket)}
                  className={`flex min-h-[38px] min-w-0 flex-1 items-center justify-between gap-2 text-left ${
                    canDrill ? 'hover:text-amber-900' : 'cursor-default'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-900">
                      <span className="truncate">{l.titulo}</span>
                      {canDrill && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />}
                    </div>
                    {l.nota && <p className="mt-0.5 text-[10px] text-amber-800">{l.nota}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`block text-xs font-semibold tabular-nums ${
                        isPercent
                          ? 'text-slate-700'
                          : l.sinalDisplay < 0
                            ? 'text-red-700'
                            : l.total < 0
                              ? 'text-red-700'
                              : l.sinalDisplay > 0 || isSubtotal
                                ? 'text-emerald-800'
                                : 'text-slate-900'
                      }`}
                    >
                      {renderValue(l, l.total)}
                    </span>
                    {dre.periodos.length > 0 && (
                      <span className="block text-[10px] text-stone-500 tabular-nums">
                        Média: {renderValue(l, computeDreLineAverage(l, dre.periodos))}
                      </span>
                    )}
                  </div>
                </button>

                {onToggleCalcItem && !isPercent && (
                  <button
                    type="button"
                    onClick={() => onToggleCalcItem(calcPayload)}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      isSelectedForCalc
                        ? 'border-amber-700 bg-amber-600 text-white shadow-xs'
                        : 'border-stone-200 bg-stone-50 text-stone-400 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700'
                    }`}
                    title={
                      isSelectedForCalc
                        ? 'Remover da Calculadora Express'
                        : 'Selecionar para Calculadora Express'
                    }
                    aria-label={
                      isSelectedForCalc
                        ? `Remover ${l.titulo} da calculadora`
                        : `Somar ${l.titulo} na calculadora`
                    }
                    aria-pressed={isSelectedForCalc}
                  >
                    <Calculator className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* DESKTOP (>= md): Cabeçalho e 3 primeiras colunas fixos + scroll horizontal sincronizado topo/base */}
      {showMonthly && periodos.length > 0 && (
        <div
          ref={topScrollRef}
          onScroll={() => syncHorizontalScroll('top')}
          className="hidden overflow-x-auto border-b border-stone-200 bg-stone-50/60 md:block"
          aria-label="Barra de rolagem horizontal superior"
        >
          <div style={{ width: Math.max(tableScrollWidth, 1), height: 12 }} />
        </div>
      )}

      <div
        ref={tableScrollRef}
        onScroll={() => syncHorizontalScroll('table')}
        className="relative hidden max-h-[68vh] overflow-auto md:block"
      >
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead className="sticky top-0 z-30">
            <tr className="bg-stone-100 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
              <th className="sticky top-0 left-0 z-40 w-[260px] min-w-[260px] max-w-[260px] border-r border-b border-stone-200 bg-stone-100 px-4 py-2.5">
                Conta / Estrutura DRE
              </th>
              <th className="sticky top-0 left-[260px] z-40 w-[150px] min-w-[150px] max-w-[150px] border-r border-b border-stone-300 bg-stone-200 px-4 py-2.5 text-right font-bold text-slate-800">
                Total Período
              </th>
              <th className="sticky top-0 left-[410px] z-40 w-[120px] min-w-[120px] max-w-[120px] border-r border-b border-stone-200 bg-stone-100 px-3 py-2.5 text-right">
                Média
              </th>
              {periodos.map((p) => (
                <th
                  key={p}
                  className="sticky top-0 z-20 min-w-[115px] whitespace-nowrap border-b border-stone-200 bg-stone-100 px-3 py-2.5 text-right"
                >
                  {p}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-slate-900">
            {(() => {
              let secTracker: DreGerencialLinha['secao'] | null = null;
              return visibleLinhas.map((l) => {
                const showSecHeader = l.secao !== secTracker;
                secTracker = l.secao;
                const isBelowLine = l.secao === 'ABAIXO_LINHA_RETIRADAS';
                const isSubtotal = l.tipo === 'subtotal';
                const isPercent = l.tipo === 'indicador';
                const canDrill = Boolean(l.drillBucket);
                const itemId = `dre-${l.key}`;
                const isSelectedForCalc = selectedIds.has(itemId);
                const avgVal = computeDreLineAverage(l, dre.periodos);
                const calcPayload: DreStudioCalcItem = {
                  id: itemId,
                  title: l.titulo,
                  value: l.total,
                  type: getDreLineCalcType(l),
                  source: 'dre',
                  syncKey: l.key,
                };

                const valColor =
                  isPercent
                    ? 'text-slate-700'
                    : l.sinalDisplay < 0
                      ? 'text-red-700'
                      : l.total < 0
                        ? 'text-red-700'
                        : l.sinalDisplay > 0
                          ? 'text-emerald-800'
                          : 'text-slate-900';

                const avgColor =
                  isPercent
                    ? 'text-slate-600'
                    : avgVal < 0 || l.sinalDisplay < 0
                      ? 'text-red-700'
                      : 'text-slate-700';

                const stickyBgClass = isSelectedForCalc
                  ? 'bg-amber-50'
                  : isSubtotal
                    ? 'bg-stone-50'
                    : isBelowLine
                      ? 'bg-[#FFFDF7]'
                      : 'bg-white';

                const secBgClass = isBelowLine
                  ? 'bg-amber-50 text-amber-900'
                  : 'bg-stone-100 text-stone-700';

                return (
                  <React.Fragment key={l.key}>
                    {showSecHeader && (
                      <tr>
                        <td
                          colSpan={3}
                          className={`sticky left-0 z-10 border-b border-stone-200 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wider ${secBgClass}`}
                        >
                          {SECTION_TITLES[l.secao]}
                        </td>
                        {periodos.length > 0 && (
                          <td
                            colSpan={periodos.length}
                            className={`border-b border-stone-200 py-1.5 ${secBgClass}`}
                          />
                        )}
                      </tr>
                    )}
                    <tr
                      className={`group ${
                        isSelectedForCalc
                          ? 'bg-amber-50/60'
                          : isSubtotal
                            ? 'bg-stone-50 font-bold text-slate-900'
                            : isBelowLine
                              ? 'bg-amber-50/20 hover:bg-amber-50/50'
                              : 'bg-white hover:bg-stone-50'
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 w-[260px] min-w-[260px] max-w-[260px] border-r border-b border-stone-200 px-4 py-2 ${stickyBgClass}`}
                      >
                        {canDrill ? (
                          <button
                            type="button"
                            onClick={() => l.drillBucket && onDrillBucket(l.drillBucket)}
                            className="group flex w-full items-center justify-between gap-2 text-left hover:text-amber-800"
                            title="Clique para abrir os lançamentos desta linha"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate">{l.titulo}</span>
                              {l.nota && (
                                <span title={l.nota} className="shrink-0">
                                  <Info className="h-3.5 w-3.5 text-amber-700" />
                                </span>
                              )}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-300 group-hover:text-amber-700" />
                          </button>
                        ) : (
                          <span className="block truncate">{l.titulo}</span>
                        )}
                      </td>
                      <td
                        className={`sticky left-[260px] z-10 w-[150px] min-w-[150px] max-w-[150px] border-r border-b border-stone-300 px-3 py-2 text-right font-semibold tabular-nums ${
                          isSelectedForCalc
                            ? 'bg-amber-100/80'
                            : isSubtotal
                              ? 'bg-stone-100'
                              : isBelowLine
                                ? 'bg-[#FDF6E7]'
                                : 'bg-stone-50/80'
                        } ${valColor}`}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {onToggleCalcItem && !isPercent && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleCalcItem(calcPayload);
                              }}
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded border transition-all ${
                                isSelectedForCalc
                                  ? 'border-amber-700 bg-amber-600 text-white shadow-xs'
                                  : 'border-stone-300 bg-white text-stone-400 opacity-70 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700 group-hover:opacity-100'
                              }`}
                              title={
                                isSelectedForCalc
                                  ? 'Remover da Calculadora Express'
                                  : 'Somar na Calculadora Express'
                              }
                              aria-label={
                                isSelectedForCalc
                                  ? `Remover ${l.titulo} da calculadora`
                                  : `Somar ${l.titulo} na calculadora`
                              }
                              aria-pressed={isSelectedForCalc}
                            >
                              <Calculator className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <span className="whitespace-nowrap">{renderValue(l, l.total)}</span>
                        </div>
                      </td>
                      <td
                        className={`sticky left-[410px] z-10 w-[120px] min-w-[120px] max-w-[120px] whitespace-nowrap border-r border-b border-stone-200 px-3 py-2 text-right tabular-nums ${stickyBgClass} ${avgColor}`}
                      >
                        {renderValue(l, avgVal)}
                      </td>
                      {periodos.map((p) => {
                        const mv = l.mensal[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className={`whitespace-nowrap border-b border-stone-100 px-3 py-2 text-right tabular-nums ${
                              mv < 0 ? 'text-red-700' : 'text-slate-700'
                            }`}
                          >
                            {renderValue(l, mv)}
                          </td>
                        );
                      })}
                    </tr>
                  </React.Fragment>
                );
              });
            })()}
          </tbody>
        </table>
      </div>

      {showMonthly && periodos.length > 0 && (
        <div
          ref={bottomScrollRef}
          onScroll={() => syncHorizontalScroll('bottom')}
          className="hidden overflow-x-auto border-t border-stone-200 bg-stone-50/60 md:block"
          aria-label="Barra de rolagem horizontal inferior"
        >
          <div style={{ width: Math.max(tableScrollWidth, 1), height: 12 }} />
        </div>
      )}
    </div>
  );
}
