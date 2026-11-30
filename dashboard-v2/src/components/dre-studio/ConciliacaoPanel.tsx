'use client';

import React from 'react';
import { CheckCircle2, ChevronRight, Clock } from 'lucide-react';
import type { DreStudioConciliacaoResumo } from '@/types/dre-studio';
import { formatBrl, formatPercent } from './formatters';

interface ConciliacaoPanelProps {
  resumo: DreStudioConciliacaoResumo;
  onFilterAccountPending: (empresa: string, contaCorrente: string) => void;
  onViewAllPending: () => void;
}

export function ConciliacaoPanel({
  resumo,
  onFilterAccountPending,
  onViewAllPending,
}: ConciliacaoPanelProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-stone-200 bg-white p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Pagos Conciliados (Extrato)
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-emerald-800 tabular-nums">
            {formatBrl(resumo.valorConciliado)}
          </div>
          <div className="mt-1 text-[11px] text-stone-600 tabular-nums">
            {resumo.conciliadosQtd} títulos ({formatPercent(resumo.pctValor)} do valor)
          </div>
        </div>

        <div className="rounded-lg border border-amber-300 bg-amber-50/50 p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900">
              Pendentes / Sem Extrato
            </span>
            <Clock className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-1.5 text-lg font-bold text-amber-900 tabular-nums">
            {formatBrl(resumo.valorPendente)}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-amber-800">
            <span>{resumo.pendentesQtd} lançamento(s)</span>
            {resumo.pendentesQtd > 0 && (
              <button
                type="button"
                onClick={onViewAllPending}
                className="font-bold underline hover:text-amber-950"
              >
                Abrir pendências
              </button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-3.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Cobertura do Extrato Omie
          </span>
          <div className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
            {formatPercent(resumo.pctQtd)} em Qtd
          </div>
          <div className="mt-1 text-[11px] text-stone-500">
            {resumo.historicoQtd > 0
              ? `${resumo.historicoQtd} itens em Histórico consolidado (sem extrato)`
              : `${resumo.semExtratoQtd} sem correspondência no extrato`}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">
            Conciliação Real por Conta Bancária
          </h3>
          <p className="text-xs text-stone-500">
            Dados obtidos diretamente do extrato oficial Omie (ListarExtrato). Toque em uma conta para auditar os lançamentos pendentes.
          </p>
        </div>

        {resumo.porContaCorrente.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            Nenhum movimento pago pós-corte no recorte selecionado.
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="divide-y divide-stone-100 md:hidden">
              {resumo.porContaCorrente.map((c) => (
                <button
                  key={`${c.empresa}-${c.contaCorrente}`}
                  type="button"
                  onClick={() => onFilterAccountPending(c.empresa, c.contaCorrente)}
                  className="flex min-h-[44px] w-full flex-col gap-1 p-3 text-left hover:bg-stone-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {c.empresa} · {c.contaCorrente}
                    </span>
                    <ChevronRight className="h-4 w-4 text-stone-400" />
                  </div>
                  <div className="flex items-center justify-between text-[11px] tabular-nums">
                    <span className="text-emerald-800">
                      Conc.: {formatPercent(c.pctConciliadoValor)} ({c.conciliadosQtd}/{c.totalPagos})
                    </span>
                    <span className={c.pendentesQtd > 0 ? 'font-semibold text-amber-800' : 'text-stone-500'}>
                      Pend.: {formatBrl(c.valorPendente)}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    <th className="px-4 py-2.5">Empresa</th>
                    <th className="px-4 py-2.5">Conta Corrente</th>
                    <th className="px-4 py-2.5 text-right">Pagos</th>
                    <th className="px-4 py-2.5 text-right">Conciliados</th>
                    <th className="px-4 py-2.5 text-right">Pendentes</th>
                    <th className="px-4 py-2.5 text-right">Valor Pendente</th>
                    <th className="px-4 py-2.5 text-right">% Conciliado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {resumo.porContaCorrente.map((c) => (
                    <tr
                      key={`${c.empresa}-${c.contaCorrente}`}
                      onClick={() => onFilterAccountPending(c.empresa, c.contaCorrente)}
                      className="cursor-pointer hover:bg-stone-50"
                    >
                      <td className="px-4 py-2 font-medium text-slate-900">{c.empresa}</td>
                      <td className="px-4 py-2 text-slate-800">{c.contaCorrente}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-stone-700">{c.totalPagos}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-emerald-800">{c.conciliadosQtd}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold text-amber-800">
                        {c.pendentesQtd}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold text-amber-900">
                        {formatBrl(c.valorPendente)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums font-bold text-slate-900">
                        {formatPercent(c.pctConciliadoValor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
