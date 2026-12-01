'use client';

import React, { useMemo } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Landmark,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  DreGerencialResult,
  DreStudioCalcItem,
  DreStudioConciliacaoResumo,
  DreStudioIndicador,
} from '@/types/dre-studio';
import { formatBrl, formatPercent } from './formatters';

interface KpiStripProps {
  dre: DreGerencialResult;
  conciliacao: DreStudioConciliacaoResumo;
  indicadores: DreStudioIndicador[];
  loading?: boolean;
  onOpenConciliacao?: () => void;
  onOpenDre?: () => void;
  selectedCalcItems?: DreStudioCalcItem[];
  onToggleCalcItem?: (item: DreStudioCalcItem) => void;
}

export function KpiStrip({
  dre,
  conciliacao,
  indicadores,
  loading = false,
  onOpenConciliacao,
  onOpenDre,
  selectedCalcItems,
  onToggleCalcItem,
}: KpiStripProps) {
  const selectedIds = useMemo(
    () => new Set((selectedCalcItems || []).map((it) => it.id)),
    [selectedCalcItems]
  );

  const receitaOp = dre.totais['Total Entradas Operacionais'] || 0;
  const lucroAntesFcl = dre.totais['Lucro antes do FCL'] || 0;
  const fcl = dre.totais['Fluxo de Caixa Livre FCL'] || 0;
  const fclApos = dre.totais['FCL após Retiradas dos Sócios'] || 0;
  const impostos = dre.totais['Total de Impostos'] || 0;
  const custos = dre.totais['Total Custos Operacionais'] || 0;
  const despesas = dre.totais['Total Despesas Rateadas'] || 0;
  const saidasOp = impostos + custos + despesas;

  const margemLucro = dre.totais['Margem s/ Receita'] || 0;
  const margemFcl = dre.totais['FCL s/ Receita'] || 0;
  const momInd = indicadores.find((i) => i.id === 'variacao_mom_receita');
  const margemBrutaInd = indicadores.find((i) => i.id === 'margem_bruta');

  const fclB = dre.fclBreakdown;

  const handleCardKeyDown = (e: React.KeyboardEvent, action?: () => void) => {
    if (action && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      action();
    }
  };

  const renderCalcButton = (item: DreStudioCalcItem) => {
    if (!onToggleCalcItem) return null;
    const active = selectedIds.has(item.id);
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleCalcItem(item);
        }}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
          active
            ? 'border-amber-700 bg-amber-600 text-white shadow-xs'
            : 'border-stone-200 bg-stone-50 text-stone-400 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700'
        }`}
        title={active ? `Remover "${item.title}" da Calculadora Express` : `Somar "${item.title}" na Calculadora Express`}
        aria-label={active ? `Remover ${item.title} da calculadora` : `Adicionar ${item.title} na calculadora`}
        aria-pressed={active}
      >
        <Calculator className="h-3.5 w-3.5" />
      </button>
    );
  };

  if (loading) {
    return (
      <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar xl:grid xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="min-w-[230px] flex-1 animate-pulse rounded-lg border border-stone-200 bg-white p-3.5"
          >
            <div className="h-3 w-24 rounded bg-stone-200" />
            <div className="mt-2.5 h-6 w-32 rounded bg-stone-200" />
            <div className="mt-2 h-3 w-28 rounded bg-stone-100" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 no-scrollbar xl:grid xl:grid-cols-6">
      {/* 1. Receita Operacional */}
      <div
        role="button"
        tabIndex={0}
        onClick={onOpenDre}
        onKeyDown={(e) => handleCardKeyDown(e, onOpenDre)}
        className={`min-w-[232px] flex-1 snap-start cursor-pointer rounded-lg border bg-white p-3.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-amber-600/40 ${
          selectedIds.has('card-receita')
            ? 'border-amber-500 ring-2 ring-amber-500/20'
            : 'border-stone-200 hover:border-stone-400'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Receita Operacional
          </span>
          <div className="flex items-center gap-1.5">
            <TrendingUp className="h-4 w-4 text-emerald-700" />
            {renderCalcButton({
              id: 'card-receita',
              title: 'Receita Operacional',
              value: receitaOp,
              type: 'entrada',
              source: 'card',
              syncKey: 'Total Entradas Operacionais',
            })}
          </div>
        </div>
        <div className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 tabular-nums sm:text-xl">
          {formatBrl(receitaOp)}
        </div>
        <div className="mt-1.5 flex items-center gap-1 text-[11px] text-stone-600 tabular-nums">
          {momInd && momInd.variacaoPct !== null && momInd.variacaoPct !== undefined ? (
            <>
              {momInd.variacaoPct >= 0 ? (
                <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5 text-red-700" />
              )}
              <span
                className={
                  momInd.variacaoPct >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'
                }
              >
                {formatPercent(momInd.variacaoPct, true)}
              </span>
              <span className="truncate text-stone-500">({momInd.detalhe})</span>
            </>
          ) : (
            <span className="text-stone-500">Bruta + Indiretas</span>
          )}
        </div>
      </div>

      {/* 2. Custos + Impostos + Despesas */}
      <div
        role="button"
        tabIndex={0}
        onClick={onOpenDre}
        onKeyDown={(e) => handleCardKeyDown(e, onOpenDre)}
        className={`min-w-[232px] flex-1 snap-start cursor-pointer rounded-lg border bg-white p-3.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-amber-600/40 ${
          selectedIds.has('card-saidas')
            ? 'border-amber-500 ring-2 ring-amber-500/20'
            : 'border-stone-200 hover:border-stone-400'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Saídas Operacionais
          </span>
          <div className="flex items-center gap-1.5">
            {dre.excludeSharedExpenses && (
              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                Sem Rateio
              </span>
            )}
            {renderCalcButton({
              id: 'card-saidas',
              title: 'Saídas Operacionais',
              value: saidasOp,
              type: 'saida',
              source: 'card',
            })}
          </div>
        </div>
        <div className="mt-1.5 text-lg font-bold tracking-tight text-red-800 tabular-nums sm:text-xl">
          {formatBrl(saidasOp)}
        </div>
        <div className="mt-1.5 text-[11px] text-stone-600 tabular-nums">
          Margem Bruta:{' '}
          <span className="font-semibold text-slate-800">
            {formatPercent(margemBrutaInd?.valor)}
          </span>
        </div>
      </div>

      {/* 3. Lucro antes do FCL */}
      <div
        role="button"
        tabIndex={0}
        onClick={onOpenDre}
        onKeyDown={(e) => handleCardKeyDown(e, onOpenDre)}
        className={`min-w-[232px] flex-1 snap-start cursor-pointer rounded-lg border bg-white p-3.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-amber-600/40 ${
          selectedIds.has('card-lucro')
            ? 'border-amber-500 ring-2 ring-amber-500/20'
            : 'border-stone-200 hover:border-stone-400'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Lucro antes do FCL
          </span>
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                margemLucro >= 0
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-red-50 text-red-800'
              }`}
            >
              {formatPercent(margemLucro)}
            </span>
            {renderCalcButton({
              id: 'card-lucro',
              title: 'Lucro antes do FCL',
              value: lucroAntesFcl,
              type: 'entrada',
              source: 'card',
              syncKey: 'Lucro antes do FCL',
            })}
          </div>
        </div>
        <div
          className={`mt-1.5 text-lg font-bold tracking-tight tabular-nums sm:text-xl ${
            lucroAntesFcl >= 0 ? 'text-slate-900' : 'text-red-700'
          }`}
        >
          {formatBrl(lucroAntesFcl)}
        </div>
        <div className="mt-1.5 truncate text-[11px] text-stone-500">
          Sem dividendos, mútuos e interm.
        </div>
      </div>

      {/* 4. Fluxo de Caixa Livre (FCL) */}
      <div
        role="button"
        tabIndex={0}
        onClick={onOpenDre}
        onKeyDown={(e) => handleCardKeyDown(e, onOpenDre)}
        className={`min-w-[232px] flex-1 snap-start cursor-pointer rounded-lg border bg-white p-3.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-amber-600/40 ${
          selectedIds.has('card-fcl')
            ? 'border-amber-500 ring-2 ring-amber-500/20'
            : 'border-stone-200 hover:border-stone-400'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Fluxo de Caixa Livre (FCL)
          </span>
          <div className="flex items-center gap-1.5">
            <Wallet className="h-4 w-4 text-slate-700" />
            {renderCalcButton({
              id: 'card-fcl',
              title: 'Fluxo de Caixa Livre (FCL)',
              value: fcl,
              type: 'entrada',
              source: 'card',
              syncKey: 'Fluxo de Caixa Livre FCL',
            })}
          </div>
        </div>
        <div
          className={`mt-1.5 text-lg font-bold tracking-tight tabular-nums sm:text-xl ${
            fcl >= 0 ? 'text-emerald-800' : 'text-red-700'
          }`}
        >
          {formatBrl(fcl)}
        </div>
        <div className="mt-1.5 truncate text-[11px] text-stone-600 tabular-nums">
          {formatPercent(margemFcl)} s/ Rec · +Entr {formatBrl(fclB.totalOutrasEntradas, true)}
        </div>
      </div>

      {/* 5. FCL após Retiradas dos Sócios (padrão oficial DRE Gerencial) */}
      <div
        role="button"
        tabIndex={0}
        onClick={onOpenDre}
        onKeyDown={(e) => handleCardKeyDown(e, onOpenDre)}
        className={`min-w-[248px] flex-1 snap-start cursor-pointer rounded-lg border bg-stone-50/70 p-3.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-amber-600/40 ${
          selectedIds.has('card-fcl-pos')
            ? 'border-amber-500 ring-2 ring-amber-500/20'
            : 'border-stone-300 hover:border-stone-500'
        }`}
        title={`Retiradas consideradas (${dre.isConsolidado ? 'Consolidado' : 'Individual'}): Dividendos ${formatBrl(fclB.dividendosConsiderados)} + Intermediação ${formatBrl(fclB.intermediacaoSaidas)} + Mútuos ${formatBrl(fclB.mutuoSaidas)}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-700">
            FCL Pós-Retiradas
          </span>
          <div className="flex items-center gap-1.5">
            <Landmark className="h-4 w-4 text-amber-700" />
            {renderCalcButton({
              id: 'card-fcl-pos',
              title: 'FCL Pós-Retiradas',
              value: fclApos,
              type: 'entrada',
              source: 'card',
              syncKey: 'FCL após Retiradas dos Sócios',
            })}
          </div>
        </div>
        <div
          className={`mt-1.5 text-lg font-bold tracking-tight tabular-nums sm:text-xl ${
            fclApos >= 0 ? 'text-slate-900' : 'text-red-700'
          }`}
        >
          {formatBrl(fclApos)}
        </div>
        <div className="mt-1.5 truncate text-[11px] text-stone-600 tabular-nums">
          Retiradas: {formatBrl(fclB.totalRetiradas, true)}{' '}
          <span className="text-stone-500">
            ({dre.isConsolidado ? 'c/ Divid.' : 'Indiv. sem Divid.'})
          </span>
        </div>
      </div>

      {/* 6. Conciliação Bancária Real (Omie Extrato) */}
      <button
        type="button"
        onClick={onOpenConciliacao}
        className="min-w-[232px] flex-1 snap-start rounded-lg border border-stone-200 bg-white p-3.5 text-left transition-colors hover:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Conciliação Omie
          </span>
          {conciliacao.pendentesQtd > 0 ? (
            <ShieldAlert className="h-4 w-4 text-amber-700" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          )}
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="text-lg font-bold tracking-tight text-slate-900 tabular-nums sm:text-xl">
            {conciliacao.totalElegiveis > 0 ? formatPercent(conciliacao.pctValor) : 'Histórico'}
          </span>
          {conciliacao.totalElegiveis > 0 && (
            <span className="text-[11px] text-stone-500 tabular-nums">
              ({conciliacao.conciliadosQtd}/{conciliacao.totalElegiveis})
            </span>
          )}
        </div>
        <div className="mt-1.5 truncate text-[11px] text-stone-600 tabular-nums">
          {conciliacao.pendentesQtd > 0 ? (
            <span className="font-medium text-amber-800">
              {conciliacao.pendentesQtd} pendente(s) · {formatBrl(conciliacao.valorPendente, true)}
            </span>
          ) : conciliacao.totalElegiveis > 0 ? (
            <span className="font-medium text-emerald-800">100% conciliado no extrato</span>
          ) : (
            <span>Período em base fixa</span>
          )}
        </div>
      </button>
    </div>
  );
}
