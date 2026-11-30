'use client';

import React, { useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
} from 'lucide-react';
import type {
  DreStudioConciliacaoFilter,
  DreStudioLedgerResponse,
  LancamentoUnificado,
} from '@/types/dre-studio';
import { ConciliacaoBadge } from './ConciliacaoBadge';
import { computeDaysDiff, formatBrl, formatIsoDateBr } from './formatters';

interface LedgerTableProps {
  data: DreStudioLedgerResponse | null;
  loading: boolean;
  error: string | null;
  search: string;
  onSearchChange: (val: string) => void;
  conciliadoFilter: DreStudioConciliacaoFilter;
  onConciliadoFilterChange: (f: DreStudioConciliacaoFilter) => void;
  page: number;
  onPageChange: (p: number) => void;
  onRetry: () => void;
}

function ItemDetailBlock({ item }: { item: LancamentoUnificado }) {
  const delay = computeDaysDiff(item.dataVencimento, item.dataPagamento);
  const ret = item.impostosRetidos;

  return (
    <div className="grid grid-cols-1 gap-2 rounded-md border border-stone-200 bg-stone-50 p-3 text-[11px] text-stone-700 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <span className="block font-semibold text-stone-500">Datas</span>
        <span>Reg.: {formatIsoDateBr(item.dataRegistro)} · Venc.: {formatIsoDateBr(item.dataVencimento)}</span>
        <span className="block">
          Pagto: {formatIsoDateBr(item.dataPagamento)}
          {delay !== null && (
            <span className={delay > 0 ? ' font-semibold text-red-700' : ' text-emerald-700'}>
              {' '}
              ({delay > 0 ? `+${delay}d atraso` : delay === 0 ? 'no venc.' : `${delay}d antes`})
            </span>
          )}
        </span>
      </div>

      <div>
        <span className="block font-semibold text-stone-500">Documento & Vínculos</span>
        <span>
          Doc.: {item.numeroDocumento || '—'} · Parcela: {item.numeroParcela || '—'}
        </span>
        <span className="block">
          Contrato: {item.contratoOmie || '—'} · CNPJ/CPF: {item.cnpjCpf || '—'}
        </span>
      </div>

      <div>
        <span className="block font-semibold text-stone-500">Valores & Retenções</span>
        <span>
          Doc. Bruto: {formatBrl(item.valorDocumento)} · Pago: {formatBrl(item.valorPago)}
        </span>
        {ret && ret.total > 0 ? (
          <span className="block text-amber-800">
            Retenções ({formatBrl(ret.total)}): IR {formatBrl(ret.ir)}, ISS {formatBrl(ret.iss)}, PIS{' '}
            {formatBrl(ret.pis)}, COFINS {formatBrl(ret.cofins)}, CSLL {formatBrl(ret.csll)}
          </span>
        ) : (
          <span className="block text-stone-500">Sem impostos retidos na fonte</span>
        )}
      </div>

      <div>
        <span className="block font-semibold text-stone-500">Rastreabilidade</span>
        <span>
          Origem: {item.origem} {item.omieId ? `#${item.omieId}` : ''} · Incluído por:{' '}
          {item.autorInclusao || '—'}
        </span>
        {item.baixasQtd && item.baixasQtd > 1 && (
          <span className="block text-amber-800">Baixas parciais agregadas: {item.baixasQtd}</span>
        )}
        {item.chaveNfe && <span className="block truncate">NF-e: {item.chaveNfe}</span>}
      </div>

      {item.rateios && item.rateios.length > 1 && (
        <div className="sm:col-span-2 lg:col-span-4">
          <span className="font-semibold text-stone-500">Rateio de Departamentos: </span>
          {item.rateios
            .map((rt) => `${rt.departamento} (${rt.percentual}% · ${formatBrl(rt.valor)})`)
            .join(' | ')}
        </div>
      )}

      {item.observacao && (
        <div className="sm:col-span-2 lg:col-span-4">
          <span className="font-semibold text-stone-500">Observação: </span>
          <span>{item.observacao}</span>
        </div>
      )}
    </div>
  );
}

export function LedgerTable({
  data,
  loading,
  error,
  search,
  onSearchChange,
  conciliadoFilter,
  onConciliadoFilterChange,
  page,
  onPageChange,
  onRetry,
}: LedgerTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const items = data?.items || [];
  const totalCount = data?.totalCount || 0;
  const totalPages = data?.totalPages || 1;

  return (
    <div className="rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-stone-200 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Lançamentos Analíticos ({totalCount.toLocaleString('pt-BR')})
          </h3>
          <p className="text-[11px] text-stone-500">
            Paginação econômica de 50 itens com status real do extrato Omie e retenções.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Buscar fornecedor, NF, categoria..."
              aria-label="Buscar lançamentos"
              className="min-h-[44px] w-full rounded-md border border-stone-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none sm:w-64"
            />
          </div>

          <div className="flex gap-1 rounded-md border border-stone-200 bg-stone-50 p-1">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'conciliado', label: 'Conciliados' },
                { id: 'pendente', label: 'Pendentes' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onConciliadoFilterChange(opt.id)}
                className={`min-h-[36px] rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  conciliadoFilter === opt.id
                    ? 'bg-slate-900 text-white'
                    : 'text-stone-700 hover:bg-stone-200/70'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {data?.hasHistoricalConsolidated && (
        <div className="flex items-start gap-2 border-b border-stone-200 bg-stone-100/80 px-4 py-2.5 text-xs text-stone-700">
          <Archive className="mt-0.5 h-4 w-4 shrink-0 text-stone-600" />
          <span>
            Este recorte contém lançamentos <strong>Histórico consolidado</strong> (base fixa pré-Omie). O detalhamento para em Categoria porque não há fornecedor, NF ou extrato bancário nesse período.
          </span>
        </div>
      )}

      {error && (
        <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
          <p className="text-xs font-medium text-red-700">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] rounded border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-100"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!error && loading && (
        <div className="space-y-2 p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded bg-stone-100" />
          ))}
        </div>
      )}

      {!error && !loading && items.length === 0 && (
        <div className="p-8 text-center text-xs text-stone-500">
          Nenhum lançamento encontrado para os filtros atuais.
        </div>
      )}

      {!error && !loading && items.length > 0 && (
        <>
          {/* MOBILE (< md): Cartões expansíveis */}
          <div className="divide-y divide-stone-100 md:hidden">
            {items.map((it) => {
              const isOpen = expandedId === it.id;
              return (
                <div key={it.id} className="p-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : it.id)}
                    className="flex min-h-[44px] w-full flex-col gap-1.5 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{it.fornecedor}</span>
                      <span
                        className={`shrink-0 text-xs font-bold tabular-nums ${
                          it.sinal > 0 ? 'text-emerald-800' : 'text-red-700'
                        }`}
                      >
                        {it.sinal > 0 ? '+' : '-'} {formatBrl(it.valor)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
                      <span className="truncate">
                        {it.empresa} · {it.categoria}
                      </span>
                      <span>{formatIsoDateBr(it.dataEfetiva)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <ConciliacaoBadge
                        situacao={it.situacaoExtrato}
                        conciliado={it.conciliado}
                        dataConciliacao={it.dataConciliacao}
                        compact
                      />
                      <span className="flex items-center gap-1 text-[11px] text-stone-500">
                        {it.contaCorrente}
                        {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </span>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="mt-2">
                      <ItemDetailBlock item={it} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* DESKTOP (>= md): Tabela analítica */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="w-8 px-2 py-2.5" />
                  <th className="px-3 py-2.5">Data</th>
                  <th className="px-3 py-2.5">Empresa</th>
                  <th className="px-3 py-2.5">Fornecedor / Cliente</th>
                  <th className="px-3 py-2.5">Categoria (DRE)</th>
                  <th className="px-3 py-2.5">Conta Corrente</th>
                  <th className="px-3 py-2.5">Conciliação</th>
                  <th className="px-3 py-2.5 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((it) => {
                  const isOpen = expandedId === it.id;
                  return (
                    <React.Fragment key={it.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : it.id)}
                        className="cursor-pointer hover:bg-stone-50"
                      >
                        <td className="px-2 py-2 text-stone-400">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4 text-slate-800" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-stone-700 tabular-nums">
                          {formatIsoDateBr(it.dataEfetiva)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-900">
                          {it.empresa}
                        </td>
                        <td className="max-w-[220px] truncate px-3 py-2 text-slate-800">
                          {it.fornecedor}
                        </td>
                        <td className="max-w-[240px] px-3 py-2">
                          <div className="truncate font-medium text-slate-900">{it.categoria}</div>
                          <div className="truncate text-[10px] text-stone-500">{it.dreBucket}</div>
                        </td>
                        <td className="max-w-[160px] truncate px-3 py-2 text-stone-600">
                          {it.contaCorrente}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <ConciliacaoBadge
                            situacao={it.situacaoExtrato}
                            conciliado={it.conciliado}
                            dataConciliacao={it.dataConciliacao}
                          />
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums ${
                            it.sinal > 0 ? 'text-emerald-800' : 'text-red-700'
                          }`}
                        >
                          {it.sinal > 0 ? '+' : '-'} {formatBrl(it.valor)}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={8} className="bg-stone-50/60 px-4 py-2.5">
                            <ItemDetailBlock item={it} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* PAGINAÇÃO */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 px-4 py-3 text-xs text-stone-600">
            <span>
              Página <strong>{page}</strong> de <strong>{totalPages}</strong> ({totalCount.toLocaleString('pt-BR')} lançamentos)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="flex min-h-[44px] items-center gap-1 rounded border border-stone-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-stone-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Anterior</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => onPageChange(page + 1)}
                className="flex min-h-[44px] items-center gap-1 rounded border border-stone-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-stone-50 disabled:opacity-40"
              >
                <span>Próxima</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
