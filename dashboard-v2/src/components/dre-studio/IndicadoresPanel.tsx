'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { DreStudioIndicador } from '@/types/dre-studio';
import { formatBrl, formatPercent } from './formatters';

interface IndicadoresPanelProps {
  indicadores: DreStudioIndicador[];
}

function formatIndicadorValue(ind: DreStudioIndicador): string {
  if (ind.valor === null || ind.valor === undefined || !Number.isFinite(ind.valor)) {
    return 'Indisponível';
  }
  switch (ind.unidade) {
    case 'currency':
      return formatBrl(ind.valor);
    case 'percent':
      return formatPercent(ind.valor, ind.id === 'variacao_mom_receita');
    case 'days':
      return `${ind.valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`;
    default:
      return ind.valor.toLocaleString('pt-BR');
  }
}

export function IndicadoresPanel({ indicadores }: IndicadoresPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!indicadores || indicadores.length === 0) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
        Nenhum indicador disponível para o recorte atual.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
        <h3 className="text-sm font-bold text-slate-900">
          Indicadores Financeiros Executivos ({indicadores.length})
        </h3>
        <p className="text-xs text-stone-500">
          Cada indicador exibe fórmula determinística e fonte auditável. Estimativas por palavra-chave vêm sinalizadas.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {indicadores.map((ind) => {
          const isOpen = expandedId === ind.id;
          return (
            <div
              key={ind.id}
              className="flex flex-col justify-between rounded-lg border border-stone-200 bg-white p-3.5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">{ind.label}</span>
                  {ind.estimativa && (
                    <span className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      Estimativa
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-baseline gap-2">
                  <span
                    className={`text-xl font-bold tracking-tight tabular-nums ${
                      ind.valor === null
                        ? 'text-stone-400'
                        : ind.valor < 0 && ind.id !== 'prazo_medio_pagamento'
                          ? 'text-red-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {formatIndicadorValue(ind)}
                  </span>
                  {ind.variacaoAbs !== undefined && ind.variacaoAbs !== null && (
                    <span className="text-[11px] font-medium text-stone-600 tabular-nums">
                      ({formatBrl(ind.variacaoAbs)})
                    </span>
                  )}
                </div>

                {ind.detalhe && (
                  <p className="mt-1 text-[11px] text-stone-500">{ind.detalhe}</p>
                )}
              </div>

              <div className="mt-3 border-t border-stone-100 pt-2">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : ind.id)}
                  className="flex min-h-[36px] w-full items-center justify-between text-[11px] font-medium text-stone-600 hover:text-slate-900"
                >
                  <span className="flex items-center gap-1">
                    <Info className="h-3.5 w-3.5 text-stone-400" />
                    Fórmula & Origem
                  </span>
                  {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>

                {isOpen && (
                  <div className="mt-1.5 rounded bg-stone-50 p-2 text-[11px] text-stone-700">
                    <div>
                      <span className="font-semibold">Fórmula:</span> {ind.formula}
                    </div>
                    <div className="mt-1">
                      <span className="font-semibold">Origem:</span> {ind.origem}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
