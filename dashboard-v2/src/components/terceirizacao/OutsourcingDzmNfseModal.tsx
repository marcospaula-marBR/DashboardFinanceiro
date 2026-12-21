"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  DzmNfseReceipt,
  DzmOpenOsSummary,
  OutsourcingAuditLogEntry,
} from '@/types/outsourcing';
import { DZM_MARBRASIL_CLIENT_NAME, DZM_OMIE_COMPANY } from '@/services/outsourcing-dzm-os.service';
import { resolveDefaultNfseDataRegistroIso } from '@/services/outsourcing-dzm-nfse.service';

interface OutsourcingDzmNfseModalProps {
  competencia: string;
  isTestMode: boolean;
  initialOsCode?: number | null;
  previousNfseLogs: OutsourcingAuditLogEntry[];
  onClose: () => void;
  onSuccess: (receipt: DzmNfseReceipt) => void;
}

function fmtMoney(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const OutsourcingDzmNfseModal: React.FC<OutsourcingDzmNfseModalProps> = ({
  competencia,
  isTestMode,
  initialOsCode,
  previousNfseLogs,
  onClose,
  onSuccess,
}) => {
  const cleanComp = competencia.slice(0, 7);

  const [listTab, setListTab] = useState<'open' | 'invoiced'>('open');
  const [loading, setLoading] = useState(true);
  const [validating, setValidating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationNotice, setValidationNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [openOrders, setOpenOrders] = useState<DzmOpenOsSummary[]>([]);
  const [invoicedOrders, setInvoicedOrders] = useState<DzmOpenOsSummary[]>([]);
  const [selectedOsCode, setSelectedOsCode] = useState<number | null>(null);
  const [dataRegistro, setDataRegistro] = useState<string>(() =>
    resolveDefaultNfseDataRegistroIso(cleanComp, null)
  );
  const [confirmFiscal, setConfirmFiscal] = useState(false);
  const [receipt, setReceipt] = useState<DzmNfseReceipt | null>(null);

  const applySelection = useCallback(
    (os: DzmOpenOsSummary | null) => {
      setSelectedOsCode(os ? os.codigoOsOmie : null);
      setDataRegistro(resolveDefaultNfseDataRegistroIso(cleanComp, os?.dataCompetenciaRps));
      setValidationNotice(null);
      setConfirmFiscal(false);
      setError(null);
    },
    [cleanComp]
  );

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/terceirizacao/dzm-os/invoice?competencia=${encodeURIComponent(cleanComp)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        openOrders?: DzmOpenOsSummary[];
        invoicedOrders?: DzmOpenOsSummary[];
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Não foi possível carregar as OSs da DZM.');
      }

      const opens = Array.isArray(data.openOrders) ? data.openOrders : [];
      const invs = Array.isArray(data.invoicedOrders) ? data.invoicedOrders : [];
      setOpenOrders(opens);
      setInvoicedOrders(invs);

      if (initialOsCode) {
        const matchOpen = opens.find(o => o.codigoOsOmie === initialOsCode);
        if (matchOpen) {
          setListTab('open');
          applySelection(matchOpen);
          return;
        }
        const matchInv = invs.find(o => o.codigoOsOmie === initialOsCode);
        if (matchInv) {
          setListTab('invoiced');
          applySelection(matchInv);
          return;
        }
      }

      if (opens.length > 0) {
        setListTab('open');
        const preferred = opens.find(o => o.matchesCompetencia) || opens[0];
        applySelection(preferred);
      } else if (invs.length > 0) {
        setListTab('invoiced');
        applySelection(invs.find(o => o.matchesCompetencia) || invs[0]);
      } else {
        applySelection(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao consultar OSs da DZM.');
    } finally {
      setLoading(false);
    }
  }, [cleanComp, initialOsCode, applySelection]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const currentList = listTab === 'open' ? openOrders : invoicedOrders;
  const selectedOs = useMemo(
    () =>
      [...openOrders, ...invoicedOrders].find(o => o.codigoOsOmie === selectedOsCode) || null,
    [openOrders, invoicedOrders, selectedOsCode]
  );

  const handleValidateOs = async () => {
    if (!selectedOs || validating || submitting) return;
    setValidating(true);
    setValidationNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/terceirizacao/dzm-os/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'validate',
          codigoOsOmie: selectedOs.codigoOsOmie,
          codigoIntegracaoOs: selectedOs.codigoIntegracaoOs,
          numeroOsOmie: selectedOs.numeroOsOmie,
          competencia: cleanComp,
          isTestMode,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        valid?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.success || !data.valid) {
        setValidationNotice({
          ok: false,
          text: data.error || 'O Omie DZM apontou pendências na validação desta OS.',
        });
      } else {
        setValidationNotice({
          ok: true,
          text: data.message || 'OS validada com sucesso e pronta para faturamento.',
        });
      }
    } catch (err: unknown) {
      setValidationNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao validar OS no Omie.',
      });
    } finally {
      setValidating(false);
    }
  };

  const handleInvoiceOs = async () => {
    if (!selectedOs || selectedOs.faturada || !confirmFiscal || !dataRegistro || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/terceirizacao/dzm-os/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'invoice',
          codigoOsOmie: selectedOs.codigoOsOmie,
          codigoIntegracaoOs: selectedOs.codigoIntegracaoOs,
          numeroOsOmie: selectedOs.numeroOsOmie,
          competencia: cleanComp,
          dataRegistro,
          isTestMode,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        receipt?: DzmNfseReceipt;
      };
      if (!res.ok || !data.success || !data.receipt) {
        throw new Error(data.error || 'O Omie DZM não confirmou o faturamento da OS.');
      }
      setReceipt(data.receipt);
      onSuccess(data.receipt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao emitir NFS-e da OS.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncStatusAndCr = async (targetOs?: {
    codigoOsOmie: number;
    codigoIntegracaoOs?: string;
    numeroOsOmie?: string | null;
  }) => {
    const osCode = targetOs?.codigoOsOmie || receipt?.codigoOsOmie || selectedOs?.codigoOsOmie;
    if (!osCode || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch('/api/terceirizacao/dzm-os/invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_status_and_cr',
          codigoOsOmie: osCode,
          codigoIntegracaoOs:
            targetOs?.codigoIntegracaoOs ?? receipt?.codigoIntegracaoOs ?? selectedOs?.codigoIntegracaoOs,
          numeroOsOmie: targetOs?.numeroOsOmie ?? receipt?.numeroOsOmie ?? selectedOs?.numeroOsOmie,
          competencia: cleanComp,
          dataRegistro,
          isTestMode,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        receipt?: DzmNfseReceipt;
      };
      if (!res.ok || !data.success || !data.receipt) {
        throw new Error(data.error || 'Não foi possível sincronizar status da NF e Contas a Receber.');
      }
      setReceipt(data.receipt);
      onSuccess(data.receipt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar status da NFS-e.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dzm-nfse-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[94vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <FileCheck2 size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="dzm-nfse-modal-title" className="text-sm sm:text-base font-black text-slate-900">
                  Emitir NF (Faturar OS DZM)
                </h2>
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 inline-flex items-center gap-1">
                  <Building2 size={10} />
                  {DZM_OMIE_COMPANY} → {DZM_MARBRASIL_CLIENT_NAME}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Valida a OS, emite a NFS-e na Prefeitura e grava a <strong>Data de Registro</strong> no Contas a Receber (sem baixar como pago).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {receipt ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-emerald-900">
                    {receipt.simulated
                      ? 'Simulação concluída (Modo Teste)'
                      : `Faturamento da OS #${receipt.numeroOsOmie || receipt.codigoOsOmie} processado!`}
                  </h3>
                  <p className="text-xs text-emerald-800">{receipt.descricaoFaturamento}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">NFS-e / RPS</span>
                  <span className="text-sm font-black text-slate-900 block mt-0.5">
                    {receipt.numeroNfse
                      ? `NFS-e ${receipt.numeroNfse}`
                      : 'Aguardando Prefeitura'}
                    {receipt.numeroRps ? ` · RPS ${receipt.numeroRps}` : ''}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Data de Registro (Contas a Receber)
                  </span>
                  <span
                    className={`text-sm font-black block mt-0.5 ${
                      receipt.crAdjustment.adjusted ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {receipt.crAdjustment.adjusted
                      ? `Aplicada: ${receipt.crAdjustment.dataRegistroAplicada}`
                      : receipt.crAdjustment.pendingCr
                        ? 'Título ainda não gerado (clique em Atualizar)'
                        : 'Ajuste pendente'}
                  </span>
                  {receipt.crAdjustment.numeroDocumento && (
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      Doc: {receipt.crAdjustment.numeroDocumento}
                      {receipt.crAdjustment.dataRegistroAnterior &&
                        receipt.crAdjustment.dataRegistroAnterior !== receipt.crAdjustment.dataRegistroAplicada
                        ? ` (antes: ${receipt.crAdjustment.dataRegistroAnterior})`
                        : ''}
                    </span>
                  )}
                  {(receipt.crAdjustment.projetoAplicado || receipt.crAdjustment.departamentoAplicado) && (
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      Projeto: {receipt.crAdjustment.projetoAplicado || '-'} · Depto: {receipt.crAdjustment.departamentoAplicado || '-'}
                    </span>
                  )}
                  {receipt.crAdjustment.error && (
                    <span className="text-[10px] text-red-600 block mt-0.5">
                      {receipt.crAdjustment.error}
                    </span>
                  )}
                </div>
              </div>

              {(receipt.urlPdfNfse || receipt.urlNfse) && (
                <div className="flex flex-wrap gap-2">
                  {receipt.urlPdfNfse && (
                    <a
                      href={receipt.urlPdfNfse}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink size={13} />
                      <span>Abrir PDF da NFS-e</span>
                    </a>
                  )}
                  {receipt.urlNfse && (
                    <a
                      href={receipt.urlNfse}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink size={13} />
                      <span>Consultar no Portal NFS-e</span>
                    </a>
                  )}
                </div>
              )}

              {receipt.mensagensPrefeitura.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Mensagens da Prefeitura / Omie
                  </span>
                  {receipt.mensagensPrefeitura.map((msg, idx) => (
                    <p key={idx} className="text-[11px] text-slate-700">
                      • {msg}
                    </p>
                  ))}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {!receipt.simulated && (receipt.crAdjustment.pendingCr || !receipt.crAdjustment.adjusted || !receipt.numeroNfse) && (
                <button
                  type="button"
                  onClick={() => handleSyncStatusAndCr()}
                  disabled={syncing}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {syncing ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Atualizando Status & Data de Registro...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw size={14} />
                      <span>Atualizar Status NF & Ajustar Data de Registro</span>
                    </>
                  )}
                </button>
              )}
            </div>
          ) : (
            <>
              {isTestMode && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    <strong>Modo Teste ativo:</strong> o faturamento será apenas simulado (nenhuma NFS-e real será emitida).
                  </span>
                </div>
              )}

              {previousNfseLogs.length > 0 && (
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-xs">
                  <strong>{previousNfseLogs.length}</strong> registro(s) de NFS-e nesta competência ({cleanComp}). Último: {previousNfseLogs[0].summary}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Toggle Aberto vs Faturadas */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setListTab('open');
                      applySelection(openOrders.find(o => o.matchesCompetencia) || openOrders[0] || null);
                    }}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      listTab === 'open'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    OSs em Aberto ({openOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListTab('invoiced');
                      applySelection(invoicedOrders.find(o => o.matchesCompetencia) || invoicedOrders[0] || null);
                    }}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      listTab === 'invoiced'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    OSs já Faturadas ({invoicedOrders.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={loadOrders}
                  disabled={loading}
                  className="min-h-[36px] px-3 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                  <span>Recarregar</span>
                </button>
              </div>

              {loading ? (
                <div className="py-10 text-center text-slate-500 text-xs flex flex-col items-center gap-2">
                  <Loader2 size={20} className="animate-spin text-teal-700" />
                  <span>Consultando Ordens de Serviço no Omie DZM...</span>
                </div>
              ) : currentList.length === 0 ? (
                <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                  {listTab === 'open'
                    ? 'Nenhuma OS em aberto encontrada para a MAR BRASIL na DZM.'
                    : 'Nenhuma OS faturada recente encontrada para a MAR BRASIL na DZM.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {currentList.map(os => {
                    const isSelected = os.codigoOsOmie === selectedOsCode;
                    return (
                      <button
                        key={os.codigoOsOmie}
                        type="button"
                        onClick={() => applySelection(os)}
                        className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-teal-50/70 border-teal-500 ring-1 ring-teal-500'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-slate-900">
                              OS #{os.numeroOsOmie || os.codigoOsOmie}
                            </span>
                            {os.matchesCompetencia && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                Ciclo {cleanComp.slice(5, 7)}/{cleanComp.slice(0, 4)}
                              </span>
                            )}
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              Etapa {os.etapa || '-'}
                            </span>
                          </div>
                          <span className="text-sm font-black text-emerald-700">
                            {fmtMoney(os.valorTotal)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 mt-1">
                          <span>Previsão: {os.dataPrevisao || '-'}</span>
                          <span>Venc.: {os.dataVencimento || '-'}</span>
                          <span>Competência/RPS: {os.dataCompetenciaRps || 'não preenchida'}</span>
                          <span>Projeto: {os.projetoCodigo || 'não preenchido'}</span>
                          <span>Depto: {os.departamentoCodigo || 'não preenchido'}</span>
                        </div>
                        {os.descricaoServico && (
                          <p className="text-[10px] text-slate-400 truncate mt-1">
                            {os.descricaoServico.split('|').slice(0, 2).join(' · ')}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedOs && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="dzm-nfse-data-registro"
                      className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
                    >
                      <Calendar size={13} className="text-teal-700" />
                      <span>Data de Registro (Contas a Receber / NF) *</span>
                    </label>
                    <input
                      id="dzm-nfse-data-registro"
                      type="date"
                      value={dataRegistro}
                      onChange={e => setDataRegistro(e.target.value)}
                      className="w-full sm:w-60 min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-teal-600"
                    />
                    <p className="text-[11px] text-slate-500">
                      A data de competência volta a ser gravada como <strong><code>data_registro</code></strong> no título de Contas a Receber gerado ao faturar a NF (sem efetuar baixa como pago).
                    </p>
                  </div>

                  {!selectedOs.faturada && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleValidateOs}
                          disabled={validating || submitting}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {validating ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <ShieldCheck size={14} />
                          )}
                          <span>Validar OS no Omie</span>
                        </button>
                      </div>

                      {validationNotice && (
                        <div
                          className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                            validationNotice.ok
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-red-50 border-red-200 text-red-700'
                          }`}
                        >
                          {validationNotice.ok ? (
                            <CheckCircle2 size={14} className="shrink-0 mt-0.5 text-emerald-600" />
                          ) : (
                            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-red-600" />
                          )}
                          <span>{validationNotice.text}</span>
                        </div>
                      )}

                      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmFiscal}
                          onChange={e => setConfirmFiscal(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-teal-700 shrink-0"
                        />
                        <span className="text-[11px] font-semibold text-amber-950 leading-snug">
                          Confirmo que conferi a <strong>OS #{selectedOs.numeroOsOmie || selectedOs.codigoOsOmie}</strong> ({fmtMoney(selectedOs.valorTotal)}) e desejo emitir a <strong>NFS-e definitiva na Prefeitura</strong> (ação irreversível) e ajustar a <strong>Data de Registro</strong> do Contas a Receber.
                        </span>
                      </label>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          {receipt ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
            >
              Fechar
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting || syncing}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Cancelar
              </button>
              {selectedOs && selectedOs.faturada ? (
                <button
                  type="button"
                  onClick={() => handleSyncStatusAndCr(selectedOs)}
                  disabled={syncing || !dataRegistro}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {syncing ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Sincronizando...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw size={15} />
                      <span>Consultar NF & Ajustar Data de Registro</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleInvoiceOs}
                  disabled={!selectedOs || !confirmFiscal || !dataRegistro || submitting || loading}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Emitindo NFS-e & Ajustando CR...</span>
                    </>
                  ) : (
                    <>
                      <FileCheck2 size={15} />
                      <span>
                        {isTestMode ? 'Simular Emissão NFS-e' : 'Emitir NFS-e (Faturar OS)'}
                      </span>
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
