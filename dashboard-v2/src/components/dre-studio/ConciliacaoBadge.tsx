'use client';

import React from 'react';
import { AlertCircle, Archive, CheckCircle2, Clock, MinusCircle } from 'lucide-react';
import { formatIsoDateBr } from './formatters';

interface ConciliacaoBadgeProps {
  situacao: string;
  conciliado: boolean | null;
  dataConciliacao?: string;
  compact?: boolean;
}

export function ConciliacaoBadge({
  situacao,
  conciliado,
  dataConciliacao,
  compact = false,
}: ConciliacaoBadgeProps) {
  const sit = String(situacao || '').trim();
  const sitLow = sit.toLowerCase();

  if (sitLow === 'histórico consolidado' || conciliado === null) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-stone-300 bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700"
        title="Período pré-corte da empresa (base fixa manual sem detalhe de extrato)"
      >
        <Archive className="h-3.5 w-3.5 shrink-0 text-stone-500" />
        <span>{compact ? 'Histórico' : 'Histórico consolidado'}</span>
      </span>
    );
  }

  if (conciliado || sitLow === 'conciliado') {
    const dt = formatIsoDateBr(dataConciliacao);
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
        title={dataConciliacao ? `Conciliado no extrato Omie em ${dt}` : 'Conciliado no extrato Omie'}
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
        <span>Conciliado</span>
        {!compact && dataConciliacao && (
          <span className="text-[10px] text-emerald-700/80">· {dt}</span>
        )}
      </span>
    );
  }

  if (sitLow.includes('parcial')) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
        title="Parte das baixas foi conciliada no extrato Omie; verifique as parcelas pendentes"
      >
        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
        <span>{compact ? 'Parcial' : 'Parcialmente conciliado'}</span>
      </span>
    );
  }

  if (sitLow.includes('não conciliado') || sitLow.includes('nao conciliado')) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
        title="Movimento presente no extrato Omie, porém ainda não conciliado"
      >
        <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
        <span>Não conciliado</span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-600"
      title={sit || 'Título em aberto ou sem correspondência no extrato Omie'}
    >
      <MinusCircle className="h-3.5 w-3.5 shrink-0 text-stone-500" />
      <span>{sit || 'Sem extrato'}</span>
    </span>
  );
}
