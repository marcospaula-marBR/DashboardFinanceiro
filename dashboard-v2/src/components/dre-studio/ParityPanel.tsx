'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  ShieldCheck,
} from 'lucide-react';
import type { DreStudioParityResponse, DreStudioParityStatus } from '@/types/dre-studio';
import { formatBrl, formatIsoDateBr, formatPercent } from './formatters';

interface ParityPanelProps {
  parity: DreStudioParityResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectEmpresa?: (empresa: string) => void;
  onClearCanvasSliceFilters?: () => void;
}

function statusPill(status: DreStudioParityStatus) {
  switch (status) {
    case 'CONFERIDO':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Conferido
        </span>
      );
    case 'CONFERIDO_COM_RESSALVAS':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
          <ShieldCheck className="h-3.5 w-3.5" />
          Com ressalvas
        </span>
      );
    case 'DIVERGENCIA':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800">
          <AlertTriangle className="h-3.5 w-3.5" />
          Divergência
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded border border-stone-300 bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
          <Info className="h-3.5 w-3.5" />
          Sem interseção
        </span>
      );
  }
}

export function ParityPanel({
  parity,
  loading,
  error,
  onRetry,
  onSelectEmpresa,
  onClearCanvasSliceFilters,
}: ParityPanelProps) {
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-red-300 bg-red-50 p-6 text-center text-xs text-red-900">
        <p>{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[44px] rounded border border-red-400 bg-white px-4 font-semibold text-red-800 hover:bg-red-100"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (loading && !parity) {
    return (
      <div className="space-y-3">
        <div className="h-24 animate-pulse rounded-lg border border-stone-200 bg-white" />
        <div className="h-64 animate-pulse rounded-lg border border-stone-200 bg-white" />
      </div>
    );
  }

  if (!parity) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
        Nenhum dado de validação paralela carregado ainda.
      </div>
    );
  }

  const snapshotDateLabel = parity.snapshotCreatedAt
    ? formatIsoDateBr(parity.snapshotCreatedAt)
    : '—';

  return (
    <div className="space-y-4">
      {parity.canvasHasExtraFilters && parity.canvasFilterLabels && parity.canvasFilterLabels.length > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50/70 p-3.5 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="text-xs font-bold text-amber-950">
                Recorte específico ativo no Canvas:
              </strong>
              {parity.canvasFilterLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-900"
                >
                  {lbl}
                </span>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-amber-900">
              A validação abaixo compara a base integral do período e empresas selecionadas contra o snapshot oficial do{' '}
              <code>/dre</code>, pois o <code>/dre</code> não possui filtros por conta bancária, projeto, departamento, fornecedor ou conciliação.
            </p>
          </div>
          {onClearCanvasSliceFilters && (
            <button
              type="button"
              onClick={onClearCanvasSliceFilters}
              className="min-h-[44px] shrink-0 rounded-md border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100"
            >
              Ver base completa sem recortes
            </button>
          )}
        </div>
      )}

      {/* Banner executivo de status + preservação do legado */}
      <div className="rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Fase C3 — Validação Paralela Automática (DRE Studio × /dre Gerencial)
              </h3>
              {statusPill(parity.status)}
            </div>
            <p className="mt-1 text-xs text-stone-600">
              Referência: <strong>Snapshot CSV #{parity.snapshotId ?? '—'}</strong> ({snapshotDateLabel}) ·
              Tolerância exata: <strong>{formatBrl(parity.toleranciaReais)}</strong>
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-stone-700">
                Meses comparados: {parity.periodosComuns.length > 0 ? parity.periodosComuns.join(', ') : 'Nenhum'}
              </span>
              {parity.periodosSomenteStudio.length > 0 && (
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                  Exclusivos DRE Studio (pós-CSV): {parity.periodosSomenteStudio.join(', ')}
                </span>
              )}
              {parity.cmcIgnoradoSnapshot > 0 && (
                <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
                  CMC ignorado no CSV: {formatBrl(parity.cmcIgnoradoSnapshot)}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] shrink-0 rounded-md border border-stone-300 bg-stone-50 px-3 text-xs font-semibold text-slate-800 hover:bg-stone-100"
          >
            Revalidar agora
          </button>
        </div>

        {parity.observacoes.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-stone-100 pt-2.5 text-xs text-stone-700">
            {parity.observacoes.map((obs, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>{obs}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Comparativo consolidado 10 linhas */}
      {parity.linhas.length > 0 && (
        <div className="rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-200 px-4 py-3">
            <h4 className="text-sm font-bold text-slate-900">
              Comparativo Direto das Linhas DRE (Recorte em Comum)
            </h4>
            <p className="text-xs text-stone-500">
              Mesma regra de Dividendos (Consolidado vs Individual), Despesas Rateadas e exceção DZM 647 em ambos os motores.
            </p>
          </div>

          {/* Mobile cards */}
          <div className="divide-y divide-stone-100 md:hidden">
            {parity.linhas.map((l) => (
              <div
                key={l.key}
                className={`p-3 ${l.destaque ? 'bg-stone-50 font-semibold' : 'bg-white'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-900">{l.titulo}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      l.dentroTolerancia
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-amber-50 text-amber-900'
                    }`}
                  >
                    Δ {formatBrl(l.diffAbs)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-stone-600 tabular-nums">
                  <span>Studio: {formatBrl(l.studioVal)}</span>
                  <span>/dre: {formatBrl(l.legacyVal)}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="px-4 py-2.5">Linha DRE</th>
                  <th className="px-4 py-2.5 text-right">DRE Studio</th>
                  <th className="px-4 py-2.5 text-right">/dre (Snapshot CSV)</th>
                  <th className="px-4 py-2.5 text-right">Diferença (R$)</th>
                  <th className="px-4 py-2.5 text-right">Diferença (%)</th>
                  <th className="px-4 py-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {parity.linhas.map((l) => (
                  <tr
                    key={l.key}
                    className={l.destaque ? 'bg-stone-50 font-semibold' : 'bg-white hover:bg-stone-50'}
                  >
                    <td className="px-4 py-2 text-slate-900">{l.titulo}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-slate-900">
                      {formatBrl(l.studioVal)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(l.legacyVal)}
                    </td>
                    <td
                      className={`px-4 py-2 text-right tabular-nums ${
                        l.dentroTolerancia ? 'text-emerald-800' : 'text-amber-900 font-semibold'
                      }`}
                    >
                      {l.diffAbs >= 0 ? '+' : ''}
                      {formatBrl(l.diffAbs)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-stone-600">
                      {l.diffPct !== null ? formatPercent(l.diffPct, true) : '—'}
                    </td>
                    <td className="px-4 py-2 text-center">
                      {l.dentroTolerancia ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          OK
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          <Clock className="h-3.5 w-3.5" />
                          Δ &gt; R$ 1
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Matriz por Empresa */}
      {parity.porEmpresa.length > 0 && (
        <div className="rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-200 px-4 py-3">
            <h4 className="text-sm font-bold text-slate-900">
              Paridade por Empresa
            </h4>
            <p className="text-xs text-stone-500">
              Clique em uma empresa para isolar a análise apenas nela.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="px-4 py-2.5">Empresa</th>
                  <th className="px-3 py-2.5 text-right">Rec. Studio</th>
                  <th className="px-3 py-2.5 text-right">Rec. /dre</th>
                  <th className="px-3 py-2.5 text-right">Δ Receita</th>
                  <th className="px-3 py-2.5 text-right">Δ Lucro</th>
                  <th className="px-3 py-2.5 text-right">Δ FCL</th>
                  <th className="px-4 py-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {parity.porEmpresa.map((empRow) => (
                  <tr
                    key={empRow.empresa}
                    onClick={() => onSelectEmpresa && onSelectEmpresa(empRow.empresa)}
                    className={onSelectEmpresa ? 'cursor-pointer hover:bg-stone-50' : ''}
                  >
                    <td className="px-4 py-2 font-bold text-slate-900">{empRow.empresa}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-900">
                      {formatBrl(empRow.receitaStudio)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(empRow.receitaLegacy)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right tabular-nums font-semibold ${
                        Math.abs(empRow.diffReceitaAbs) <= 1 ? 'text-emerald-800' : 'text-amber-900'
                      }`}
                    >
                      {formatBrl(empRow.diffReceitaAbs)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(empRow.diffLucroAbs)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(empRow.diffFclAbs)}
                    </td>
                    <td className="px-4 py-2 text-center">{statusPill(empRow.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Comparativo mês a mês */}
      {parity.porMes.length > 0 && (
        <div className="rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-stone-200 px-4 py-3">
            <h4 className="text-sm font-bold text-slate-900">
              Paridade Mês a Mês ({parity.porMes.length} competência(s))
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="px-4 py-2.5">Mês</th>
                  <th className="px-3 py-2.5 text-right">Rec. Studio</th>
                  <th className="px-3 py-2.5 text-right">Rec. /dre</th>
                  <th className="px-3 py-2.5 text-right">Δ Receita</th>
                  <th className="px-3 py-2.5 text-right">Lucro Studio</th>
                  <th className="px-3 py-2.5 text-right">Lucro /dre</th>
                  <th className="px-3 py-2.5 text-right">FCL Studio</th>
                  <th className="px-3 py-2.5 text-right">FCL /dre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {parity.porMes.map((m) => (
                  <tr key={m.periodo} className="hover:bg-stone-50">
                    <td className="px-4 py-2 font-bold text-slate-900">{m.periodo}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-900">
                      {formatBrl(m.receitaStudio)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(m.receitaLegacy)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right tabular-nums font-semibold ${
                        Math.abs(m.diffReceitaAbs) <= 1 ? 'text-emerald-800' : 'text-amber-900'
                      }`}
                    >
                      {formatBrl(m.diffReceitaAbs)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-900">
                      {formatBrl(m.lucroStudio)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(m.lucroLegacy)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-900">
                      {formatBrl(m.fclStudio)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700">
                      {formatBrl(m.fclLegacy)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Checklist de Prontidão */}
      <div className="rounded-lg border border-stone-200 bg-white p-4">
        <h4 className="text-sm font-bold text-slate-900">
          Checklist de Prontidão para Aposentadoria dos Módulos Legados
        </h4>
        <p className="mt-0.5 text-xs text-stone-500">
          Os módulos <strong>/dre</strong>, <strong>/dre-caixa</strong> e <strong>/dre-painel</strong> continuam 100% ativos e preservados. A desativação só acontecerá após sua aprovação explícita.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {parity.checklistProntidao.map((item) => (
            <div
              key={item.id}
              className={`flex items-start gap-2 rounded-md border p-2.5 text-xs ${
                item.ok
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-amber-200 bg-amber-50/40'
              }`}
            >
              {item.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              ) : (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              )}
              <div>
                <div className="font-bold text-slate-900">{item.label}</div>
                <div className="mt-0.5 text-[11px] text-stone-600">{item.detalhe}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
