'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Minus,
  Trash2,
  X,
} from 'lucide-react';
import type { DreStudioCalcItem } from '@/types/dre-studio';
import { computeExpressCalculator } from '@/services/dre-studio/calculator.engine';
import { formatBrl } from './formatters';

interface ExpressCalculatorProps {
  items: DreStudioCalcItem[];
  onToggleItem: (item: DreStudioCalcItem) => void;
  onClearAll: () => void;
}

const SOURCE_LABELS: Record<DreStudioCalcItem['source'], string> = {
  card: 'Card',
  dre: 'DRE',
  pivot: 'Canvas',
};

export function ExpressCalculator({
  items,
  onToggleItem,
  onClearAll,
}: ExpressCalculatorProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dockPosition, setDockPosition] = useState<'top' | 'bottom'>('top');

  const summary = useMemo(() => computeExpressCalculator(items), [items]);

  if (!items || items.length === 0) {
    return null;
  }

  const handleCopy = () => {
    const formatted = formatBrl(summary.finalDisplayTotal);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(formatted).catch(() => undefined);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const positionClass =
    dockPosition === 'top'
      ? 'bottom-3 right-3 sm:right-5 sm:top-24 sm:bottom-auto'
      : 'bottom-3 right-3 sm:right-5 sm:bottom-5 sm:top-auto';

  if (isMinimized) {
    return (
      <div className={`fixed ${positionClass} z-40`}>
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          className="flex min-h-[44px] items-center gap-2.5 rounded-full border border-amber-500/40 bg-slate-900/95 px-3.5 py-2 text-white shadow-xl backdrop-blur-md transition-transform hover:scale-[1.02] active:scale-95"
          title="Expandir Calculadora Express"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/20 text-amber-400">
            <Calculator className="h-3.5 w-3.5" />
          </span>
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            {summary.count} {summary.count === 1 ? 'rubrica' : 'rubricas'}
          </span>
          <span className="font-mono text-xs font-extrabold text-white tabular-nums">
            {formatBrl(summary.finalDisplayTotal)}
          </span>
          {dockPosition === 'top' ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>
      </div>
    );
  }

  const mobileFrameClass =
    dockPosition === 'top'
      ? 'inset-x-3 bottom-3 sm:inset-x-auto sm:right-5 sm:top-24 sm:bottom-auto'
      : 'inset-x-3 bottom-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:top-auto';

  return (
    <aside
      aria-label="Calculadora Express"
      className={`fixed ${mobileFrameClass} z-40 w-auto rounded-2xl border border-amber-500/35 bg-slate-900/95 p-3.5 text-white shadow-2xl backdrop-blur-xl sm:w-[356px] sm:p-4`}
    >
      {/* Cabeçalho */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/20 text-amber-400">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Calculadora Express
            </h3>
            <p className="text-[10px] font-medium text-slate-400">
              Cards KPI + Contas DRE + Canvas
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDockPosition((p) => (p === 'top' ? 'bottom' : 'top'))}
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-amber-400 sm:inline-flex"
            title={dockPosition === 'top' ? 'Mover para o rodapé' : 'Fixar no topo'}
            aria-label={dockPosition === 'top' ? 'Mover para o rodapé' : 'Fixar no topo'}
          >
            {dockPosition === 'top' ? (
              <ArrowDownToLine className="h-3.5 w-3.5" />
            ) : (
              <ArrowUpToLine className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            title="Minimizar para pílula"
            aria-label="Minimizar calculadora"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-950/60 hover:text-red-300"
            title="Limpar seleção"
            aria-label="Limpar seleção da calculadora"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Total acumulado */}
      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {summary.isMixed ? 'Líquido DRE (Entradas − Saídas)' : 'Total Acumulado'}
          </span>
          <span className="rounded border border-amber-500/30 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
            {summary.count} {summary.count === 1 ? 'item' : 'itens'}
          </span>
        </div>

        <div className="mt-1.5 flex items-baseline justify-between gap-2">
          <span
            className={`font-mono text-xl font-black tracking-tight tabular-nums ${
              !summary.isMixed
                ? summary.finalDisplayTotal < 0
                  ? 'text-red-400'
                  : 'text-amber-400'
                : summary.runningTotal >= 0
                  ? 'text-emerald-400'
                  : 'text-red-400'
            }`}
          >
            {formatBrl(summary.finalDisplayTotal)}
          </span>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-semibold text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300"
            title="Copiar valor calculado"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copied ? 'Copiado!' : 'Copiar'}</span>
          </button>
        </div>

        {summary.isMixed && (
          <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2 text-[11px]">
            <span className="text-slate-400">Soma Absoluta:</span>
            <span className="font-mono font-bold text-slate-200 tabular-nums">
              {formatBrl(summary.totalSumAbs)}
            </span>
          </div>
        )}
      </div>

      {/* Lista de rubricas selecionadas */}
      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px]">
          <span className="font-bold uppercase tracking-wider text-slate-400">
            Rubricas Selecionadas
          </span>
          <span className="text-slate-500">Toque em × para remover</span>
        </div>

        <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-800/60 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`shrink-0 rounded border px-1 text-[9px] font-extrabold ${
                    item.type === 'entrada'
                      ? 'border-emerald-800/70 bg-emerald-950 text-emerald-400'
                      : 'border-red-800/70 bg-red-950 text-red-400'
                  }`}
                >
                  {item.type === 'entrada' ? '+' : '–'}
                </span>
                <span className="truncate font-medium text-slate-200" title={item.title}>
                  {item.title}
                </span>
                <span className="shrink-0 rounded bg-slate-700/80 px-1 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                  {SOURCE_LABELS[item.source]}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <span className="font-mono font-bold text-slate-200 tabular-nums">
                  {formatBrl(item.value)}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleItem(item)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-700 hover:text-red-300"
                  title="Remover item"
                  aria-label={`Remover ${item.title}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rodapé */}
      <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2.5 text-[11px]">
        <button
          type="button"
          onClick={onClearAll}
          className="font-medium text-slate-400 underline underline-offset-2 hover:text-slate-200"
        >
          Limpar todas ({summary.count})
        </button>
        <button
          type="button"
          onClick={() => setIsMinimized(true)}
          className="inline-flex items-center gap-1 font-bold text-amber-400 hover:text-amber-300"
        >
          <span>Minimizar</span>
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>
    </aside>
  );
}
