'use client';

import React, { useMemo } from 'react';
import { Archive, Calculator, ChevronRight, Plus, X } from 'lucide-react';
import type {
  DreStudioCalcItem,
  DreStudioDimensionKey,
  DreStudioPivotRow,
} from '@/types/dre-studio';
import { getPivotRowCalcPayload } from '@/services/dre-studio/calculator.engine';
import { DIMENSION_LABELS, formatBrl, formatPercent } from './formatters';

interface PivotBoardProps {
  activeDimensions: DreStudioDimensionKey[];
  activeDim: DreStudioDimensionKey;
  suggestedNext: DreStudioDimensionKey[];
  rows: DreStudioPivotRow[];
  onSelectActiveDim: (dim: DreStudioDimensionKey) => void;
  onRemoveDim: (dim: DreStudioDimensionKey) => void;
  onAddSuggestedDim: (dim: DreStudioDimensionKey) => void;
  onDrillRow: (row: DreStudioPivotRow) => void;
  selectedCalcItems?: DreStudioCalcItem[];
  onToggleCalcItem?: (item: DreStudioCalcItem) => void;
}

export function PivotBoard({
  activeDimensions,
  activeDim,
  suggestedNext,
  rows,
  onSelectActiveDim,
  onRemoveDim,
  onAddSuggestedDim,
  onDrillRow,
  selectedCalcItems,
  onToggleCalcItem,
}: PivotBoardProps) {
  const selectedIds = useMemo(
    () => new Set((selectedCalcItems || []).map((it) => it.id)),
    [selectedCalcItems]
  );
  return (
    <div className="space-y-3">
      {/* Chips de dimensões no Canvas + Próximas camadas sugeridas */}
      <div className="flex flex-col gap-2 rounded-lg border border-stone-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-stone-500">
            Camadas no Canvas:
          </span>
          {activeDimensions.map((dim) => {
            const selected = dim === activeDim;
            return (
              <div
                key={dim}
                className={`inline-flex items-center rounded-md border text-xs font-semibold ${
                  selected
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-stone-300 bg-stone-50 text-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectActiveDim(dim)}
                  className="min-h-[36px] px-2.5 py-1"
                >
                  {DIMENSION_LABELS[dim]}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveDim(dim)}
                  className={`flex h-9 w-8 items-center justify-center rounded-r-md ${
                    selected ? 'hover:bg-slate-800' : 'hover:bg-stone-200'
                  }`}
                  aria-label={`Remover ${DIMENSION_LABELS[dim]}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        {suggestedNext.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-stone-500">Próximo passo:</span>
            {suggestedNext.slice(0, 3).map((nextDim) => (
              <button
                key={nextDim}
                type="button"
                onClick={() => onAddSuggestedDim(nextDim)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Plus className="h-3 w-3" />
                <span>{DIMENSION_LABELS[nextDim]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Tabela / Cards da dimensão ativa */}
      <div className="rounded-lg border border-stone-200 bg-white">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2.5">
          <h3 className="text-sm font-bold text-slate-900">
            Agrupamento por {DIMENSION_LABELS[activeDim]} ({rows.length})
          </h3>
          <span className="text-[11px] text-stone-500">
            Toque em uma linha para abrir a camada abaixo
          </span>
        </div>

        {rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            Nenhum dado agrupado para os filtros atuais.
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="divide-y divide-stone-100 md:hidden">
              {rows.map((r) => {
                const calcPayload = getPivotRowCalcPayload(r);
                const isSelectedForCalc = selectedIds.has(calcPayload.id);
                return (
                  <div
                    key={r.key}
                    className={`flex min-h-[48px] items-center gap-2 p-2.5 ${
                      isSelectedForCalc ? 'bg-amber-50/70' : 'bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onDrillRow(r)}
                      className="flex min-w-0 flex-1 flex-col gap-1.5 rounded px-1 py-0.5 text-left hover:bg-stone-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-slate-900">
                          <span className="truncate">{r.label}</span>
                          {r.hasHistoricalOnly && (
                            <Archive className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                          )}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              r.liquido >= 0 ? 'text-emerald-800' : 'text-red-700'
                            }`}
                          >
                            {formatBrl(r.liquido)}
                          </span>
                          <ChevronRight className="h-4 w-4 text-stone-400" />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 tabular-nums">
                        <span>
                          Entr.: {formatBrl(r.entradas, true)} · Saídas: {formatBrl(r.saidas, true)}
                        </span>
                        <span>
                          {r.qtd} itens ·{' '}
                          {r.pctConciliado !== null
                            ? `${formatPercent(r.pctConciliado)} conc.`
                            : 'Histórico'}
                        </span>
                      </div>
                    </button>

                    {onToggleCalcItem && (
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
                            : 'Somar na Calculadora Express'
                        }
                        aria-label={
                          isSelectedForCalc
                            ? `Remover ${r.label} da calculadora`
                            : `Somar ${r.label} na calculadora`
                        }
                        aria-pressed={isSelectedForCalc}
                      >
                        <Calculator className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    <th className="px-4 py-2.5">{DIMENSION_LABELS[activeDim]}</th>
                    <th className="px-3 py-2.5 text-right">Entradas</th>
                    <th className="px-3 py-2.5 text-right">Saídas</th>
                    <th className="px-3 py-2.5 text-right">Líquido</th>
                    <th className="px-3 py-2.5 text-right">Partic.</th>
                    <th className="px-3 py-2.5 text-right">Conciliação</th>
                    <th className="px-3 py-2.5 text-right">Qtd</th>
                    <th className="w-8 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((r) => {
                    const calcPayload = getPivotRowCalcPayload(r);
                    const isSelectedForCalc = selectedIds.has(calcPayload.id);
                    return (
                      <tr
                        key={r.key}
                        onClick={() => onDrillRow(r)}
                        className={`group cursor-pointer ${
                          isSelectedForCalc
                            ? 'bg-amber-50/60 ring-1 ring-inset ring-amber-400/60'
                            : 'hover:bg-stone-50'
                        }`}
                      >
                        <td className="max-w-[260px] px-4 py-2 font-semibold text-slate-900">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate">{r.label}</span>
                            {r.hasHistoricalOnly && (
                              <span className="rounded border border-stone-200 bg-stone-100 px-1.5 py-0.5 text-[10px] font-normal text-stone-600">
                                Histórico
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-800">
                          {formatBrl(r.entradas)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-red-700">
                          {formatBrl(r.saidas)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-bold tabular-nums ${
                            r.liquido >= 0 ? 'text-slate-900' : 'text-red-700'
                          }`}
                        >
                          <div className="flex items-center justify-end gap-2">
                            {onToggleCalcItem && (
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
                                    ? `Remover ${r.label} da calculadora`
                                    : `Somar ${r.label} na calculadora`
                                }
                                aria-pressed={isSelectedForCalc}
                              >
                                <Calculator className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <span>{formatBrl(r.liquido)}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-stone-600">
                          {formatPercent(r.participacaoPct)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.pctConciliado !== null ? (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                r.pctConciliado >= 95
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-amber-50 text-amber-900'
                              }`}
                            >
                              {formatPercent(r.pctConciliado)}
                            </span>
                          ) : (
                            <span className="text-[11px] text-stone-400">Histórico</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-stone-600">
                          {r.qtd.toLocaleString('pt-BR')}
                        </td>
                        <td className="px-2 py-2 text-stone-400">
                          <ChevronRight className="h-4 w-4" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
