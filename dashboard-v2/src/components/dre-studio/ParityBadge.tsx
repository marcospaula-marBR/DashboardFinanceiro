'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldCheck } from 'lucide-react';
import type { DreStudioParityResponse } from '@/types/dre-studio';
import { formatBrl } from './formatters';

interface ParityBadgeProps {
  parity: DreStudioParityResponse | null;
  loading: boolean;
  onClick: () => void;
}

export function ParityBadge({ parity, loading, onClick }: ParityBadgeProps) {
  if (loading && !parity) {
    return (
      <div className="inline-flex min-h-[40px] w-40 animate-pulse items-center rounded-md border border-stone-200 bg-stone-100 px-3" />
    );
  }

  if (!parity) return null;

  const hasSlice = Boolean(parity.canvasHasExtraFilters);
  const sliceSummary = (parity.canvasFilterLabels || []).join(' · ');
  const slicePill = hasSlice ? (
    <span className="ml-0.5 rounded border border-stone-300/80 bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
      Base geral
    </span>
  ) : null;
  const sliceSuffixTitle = hasSlice
    ? ` (Validado na base geral do período/empresas; recorte ativo no Canvas: ${sliceSummary})`
    : '';

  if (parity.status === 'CONFERIDO') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100"
        title={`Receita, Lucro e FCL com paridade <= R$ 1,00 frente ao /dre oficial${sliceSuffixTitle}`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
        <span>Conferido com /dre ✓</span>
        {slicePill}
      </button>
    );
  }

  if (parity.status === 'CONFERIDO_COM_RESSALVAS') {
    const pct = parity.resumoDivergencia.receitaPct;
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100"
        title={`Clique para abrir a validação paralela detalhada contra o /dre${sliceSuffixTitle}`}
      >
        <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
        <span>
          Paridade /dre · Δ Rec {formatBrl(parity.resumoDivergencia.receitaAbs, true)}
          {pct !== null ? ` (${pct.toFixed(1)}%)` : ''}
        </span>
        {slicePill}
      </button>
    );
  }

  if (parity.status === 'DIVERGENCIA') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 text-xs font-semibold text-red-900 transition-colors hover:bg-red-100"
        title={`Diferença acima da tolerância de 1,5% em relação ao /dre. Clique para auditar.${sliceSuffixTitle}`}
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
        <span>
          Divergência /dre · Δ {formatBrl(parity.resumoDivergencia.receitaAbs, true)}
        </span>
        {slicePill}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-stone-300 bg-stone-50 px-3 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-100"
      title={`Meses sem interseção com o último snapshot CSV do /dre${sliceSuffixTitle}`}
    >
      <Info className="h-4 w-4 shrink-0 text-stone-500" />
      <span>Pós-snapshot /dre</span>
      {slicePill}
    </button>
  );
}
