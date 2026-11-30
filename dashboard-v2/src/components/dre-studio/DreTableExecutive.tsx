'use client';

import React, { useState } from 'react';
import { CalendarDays, ChevronRight, Info } from 'lucide-react';
import type { DreGerencialLinha, DreGerencialResult } from '@/types/dre-studio';
import { formatBrl, formatPercent } from './formatters';

interface DreTableExecutiveProps {
  dre: DreGerencialResult;
  onDrillBucket: (bucket: string) => void;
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

export function DreTableExecutive({ dre, onDrillBucket }: DreTableExecutiveProps) {
  const [showMonthly, setShowMonthly] = useState(false);

  const visibleLinhas = dre.linhas;
  const periodos = showMonthly ? dre.periodos : [];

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
          <h3 className="text-sm font-bold text-slate-900">
            DRE Gerencial Estrutural + Faixa FCL
          </h3>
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
          const canDrill = Boolean(l.drillBucket);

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
              <button
                type="button"
                disabled={!canDrill}
                onClick={() => l.drillBucket && onDrillBucket(l.drillBucket)}
                className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-3 py-2.5 text-left ${
                  isSubtotal ? 'bg-stone-50 font-bold' : 'bg-white'
                } ${canDrill ? 'hover:bg-stone-50 active:bg-stone-100' : 'cursor-default'}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-slate-900">
                    <span className="truncate">{l.titulo}</span>
                    {canDrill && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />}
                  </div>
                  {l.nota && <p className="mt-0.5 text-[10px] text-amber-800">{l.nota}</p>}
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold tabular-nums ${
                    l.tipo === 'indicador'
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
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* DESKTOP (>= md): Tabela executiva com scroll horizontal para colunas mensais */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
              <th className="sticky left-0 z-10 min-w-[270px] bg-stone-50 px-4 py-2.5">
                Conta / Estrutura DRE
              </th>
              <th className="min-w-[130px] px-4 py-2.5 text-right">Total Período</th>
              {periodos.map((p) => (
                <th key={p} className="min-w-[115px] px-3 py-2.5 text-right">
                  {p}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {(() => {
              let secTracker: DreGerencialLinha['secao'] | null = null;
              return visibleLinhas.map((l) => {
                const showSecHeader = l.secao !== secTracker;
                secTracker = l.secao;
                const isBelowLine = l.secao === 'ABAIXO_LINHA_RETIRADAS';
                const isSubtotal = l.tipo === 'subtotal';
                const canDrill = Boolean(l.drillBucket);

                const valColor =
                  l.tipo === 'indicador'
                    ? 'text-slate-700'
                    : l.sinalDisplay < 0
                      ? 'text-red-700'
                      : l.total < 0
                        ? 'text-red-700'
                        : l.sinalDisplay > 0
                          ? 'text-emerald-800'
                          : 'text-slate-900';

                return (
                  <React.Fragment key={l.key}>
                    {showSecHeader && (
                      <tr>
                        <td
                          colSpan={2 + periodos.length}
                          className={`px-4 py-1.5 text-[11px] font-bold uppercase tracking-wider ${
                            isBelowLine
                              ? 'bg-amber-50 text-amber-900'
                              : 'bg-stone-100/80 text-stone-700'
                          }`}
                        >
                          {SECTION_TITLES[l.secao]}
                        </td>
                      </tr>
                    )}
                    <tr
                      className={`${
                        isSubtotal
                          ? 'bg-stone-50 font-bold text-slate-900'
                          : isBelowLine
                            ? 'bg-amber-50/20 hover:bg-amber-50/50'
                            : 'bg-white hover:bg-stone-50'
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 px-4 py-2 ${
                          isSubtotal ? 'bg-stone-50' : isBelowLine ? 'bg-[#FFFDF7]' : 'bg-white'
                        }`}
                      >
                        {canDrill ? (
                          <button
                            type="button"
                            onClick={() => l.drillBucket && onDrillBucket(l.drillBucket)}
                            className="group flex w-full items-center justify-between gap-2 text-left hover:text-amber-800"
                            title="Clique para abrir os lançamentos desta linha"
                          >
                            <span className="flex items-center gap-1.5">
                              <span>{l.titulo}</span>
                              {l.nota && (
                                <span title={l.nota}>
                                  <Info className="h-3.5 w-3.5 text-amber-700" />
                                </span>
                              )}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 text-stone-300 group-hover:text-amber-700" />
                          </button>
                        ) : (
                          <span>{l.titulo}</span>
                        )}
                      </td>
                      <td className={`px-4 py-2 text-right tabular-nums ${valColor}`}>
                        {renderValue(l, l.total)}
                      </td>
                      {periodos.map((p) => {
                        const mv = l.mensal[p] ?? 0;
                        return (
                          <td
                            key={p}
                            className={`px-3 py-2 text-right tabular-nums ${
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
    </div>
  );
}
