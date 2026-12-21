"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileText,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  OutsourcingAuditLogEntry,
  OutsourcingDzmOsReceipt,
  RepassLine,
} from '@/types/outsourcing';
import {
  DZM_DEFAULT_ACCOUNT_ID,
  DZM_DEFAULT_DEPARTMENT_CODE,
  DZM_DEFAULT_DEPARTMENT_NAME,
  DZM_DEFAULT_MUNICIPAL_SERVICE_CODE,
  DZM_DEFAULT_PROJECT_ID,
  DZM_DEFAULT_PROJECT_NAME,
  DZM_DEFAULT_REVENUE_CATEGORY_CODE,
  DZM_DEFAULT_REVENUE_CATEGORY_NAME,
  DZM_DEFAULT_SERVICE_ID,
  DZM_DEFAULT_SERVICE_NAME,
  DZM_MARBRASIL_CLIENT_NAME,
  DZM_OMIE_COMPANY,
  addDaysToIso,
  buildDzmOsServiceDescription,
} from '@/services/outsourcing-dzm-os.service';
import { getCompetenceLastDayIso } from '@/services/outsourcing-omie-payable.service';

interface DzmAccountOption {
  nCodCC: number;
  descricao: string;
  tipo: string;
}

interface DzmProjectOption {
  codigo: number;
  descricao: string;
}

interface DzmDepartmentOption {
  codigo: string;
  descricao: string;
}

interface OutsourcingDzmOsModalProps {
  competencia: string;
  totalRepassado: number;
  repassLines: RepassLine[];
  isTestMode: boolean;
  previousDzmOsLogs: OutsourcingAuditLogEntry[];
  onClose: () => void;
  onSuccess: (receipt: OutsourcingDzmOsReceipt) => void;
  onProceedToInvoice?: (receipt: OutsourcingDzmOsReceipt) => void;
}

function fmtMoney(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getTodayIsoLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function parseAmountDraft(raw: string): number {
  let s = String(raw || '').trim().replace(/R\$\s*/gi, '').replace(/\s+/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : 0;
}

export const OutsourcingDzmOsModal: React.FC<OutsourcingDzmOsModalProps> = ({
  competencia,
  totalRepassado,
  repassLines,
  isTestMode,
  previousDzmOsLogs,
  onClose,
  onSuccess,
  onProceedToInvoice,
}) => {
  const cleanComp = competencia.slice(0, 7);
  const defaultDesc = useMemo(
    () => buildDzmOsServiceDescription(cleanComp, repassLines),
    [cleanComp, repassLines]
  );
  const exactTotal = useMemo(
    () => Math.max(0, Number((totalRepassado || 0).toFixed(2))),
    [totalRepassado]
  );

  const clientRequestIdRef = useRef<string>(
    `os-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OutsourcingDzmOsReceipt | null>(null);

  const [accounts, setAccounts] = useState<DzmAccountOption[]>([
    { nCodCC: DZM_DEFAULT_ACCOUNT_ID, descricao: 'Caixinha', tipo: 'CX' },
  ]);
  const [accountId, setAccountId] = useState<string>(String(DZM_DEFAULT_ACCOUNT_ID));
  const [projects, setProjects] = useState<DzmProjectOption[]>([
    { codigo: DZM_DEFAULT_PROJECT_ID, descricao: DZM_DEFAULT_PROJECT_NAME },
  ]);
  const [projectId, setProjectId] = useState<string>(String(DZM_DEFAULT_PROJECT_ID));
  const [departments, setDepartments] = useState<DzmDepartmentOption[]>([
    { codigo: DZM_DEFAULT_DEPARTMENT_CODE, descricao: DZM_DEFAULT_DEPARTMENT_NAME },
  ]);
  const [departmentCode, setDepartmentCode] = useState<string>(DZM_DEFAULT_DEPARTMENT_CODE);
  const [etapa, setEtapa] = useState<'50' | '10'>('50');
  const [amountDraft, setAmountDraft] = useState<string>(exactTotal.toFixed(2));
  const [competenceDate, setCompetenceDate] = useState<string>(() => getCompetenceLastDayIso(cleanComp));
  const [forecastDate, setForecastDate] = useState<string>(getTodayIsoLocal);
  const [dueDate, setDueDate] = useState<string>(() => addDaysToIso(getTodayIsoLocal(), 5));
  const [municipalCode, setMunicipalCode] = useState<string>(DZM_DEFAULT_MUNICIPAL_SERVICE_CODE);
  const [description, setDescription] = useState<string>(defaultDesc);
  const [dadosAdicionais, setDadosAdicionais] = useState<string>('');

  const parsedAmount = useMemo(() => parseAmountDraft(amountDraft), [amountDraft]);

  useEffect(() => {
    let active = true;
    const loadResources = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/terceirizacao/dzm-os', { cache: 'no-store' });
        const data = (await res.json()) as {
          success?: boolean;
          accounts?: DzmAccountOption[];
          projects?: DzmProjectOption[];
          departments?: DzmDepartmentOption[];
          defaults?: {
            account?: DzmAccountOption;
            project?: DzmProjectOption;
            department?: DzmDepartmentOption;
          };
        };
        if (!active) return;
        if (res.ok && data.success) {
          if (Array.isArray(data.accounts) && data.accounts.length > 0) {
            setAccounts(data.accounts);
            if (data.defaults?.account?.nCodCC) {
              setAccountId(String(data.defaults.account.nCodCC));
            }
          }
          if (Array.isArray(data.projects) && data.projects.length > 0) {
            setProjects(data.projects);
            if (data.defaults?.project?.codigo) {
              setProjectId(String(data.defaults.project.codigo));
            }
          }
          if (Array.isArray(data.departments) && data.departments.length > 0) {
            setDepartments(data.departments);
            if (data.defaults?.department?.codigo) {
              setDepartmentCode(String(data.defaults.department.codigo));
            }
          }
        }
      } catch {
        // Mantém fallbacks locais Caixinha (11336184940), DZM - Terceirização (projeto e departamento)
      } finally {
        if (active) setLoading(false);
      }
    };
    loadResources();
    return () => {
      active = false;
    };
  }, []);

  const selectedAccount = useMemo(
    () => accounts.find(a => String(a.nCodCC) === accountId) || null,
    [accounts, accountId]
  );

  const selectedProject = useMemo(
    () => projects.find(p => String(p.codigo) === projectId) || null,
    [projects, projectId]
  );

  const selectedDepartment = useMemo(
    () => departments.find(d => String(d.codigo) === departmentCode) || null,
    [departments, departmentCode]
  );

  const canSubmit =
    !loading &&
    !submitting &&
    parsedAmount > 0 &&
    Boolean(competenceDate) &&
    Boolean(forecastDate) &&
    Boolean(dueDate) &&
    description.trim().length > 0;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/terceirizacao/dzm-os', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          competencia: cleanComp,
          valorTotal: parsedAmount,
          dataCompetencia: competenceDate,
          dataPrevisao: forecastDate,
          dataVencimento: dueDate,
          idContaCorrente: Number(accountId) || DZM_DEFAULT_ACCOUNT_ID,
          contaCorrenteDescricao: selectedAccount?.descricao || 'Caixinha',
          codigoProjeto: Number(projectId) || DZM_DEFAULT_PROJECT_ID,
          projetoNome: selectedProject?.descricao || DZM_DEFAULT_PROJECT_NAME,
          codigoDepartamento: departmentCode || DZM_DEFAULT_DEPARTMENT_CODE,
          departamentoNome: selectedDepartment?.descricao || DZM_DEFAULT_DEPARTMENT_NAME,
          codigoServicoMunicipal: municipalCode.trim() || DZM_DEFAULT_MUNICIPAL_SERVICE_CODE,
          etapa,
          descricaoServico: description.trim(),
          dadosAdicionaisNf: dadosAdicionais.trim(),
          clientRequestId: clientRequestIdRef.current,
          isTestMode,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        receipt?: OutsourcingDzmOsReceipt;
      };
      if (!res.ok || !data.success || !data.receipt) {
        throw new Error(data.error || 'O Omie DZM não confirmou a criação da OS.');
      }
      setReceipt(data.receipt);
      onSuccess(data.receipt);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar OS na DZM.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dzm-os-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[94vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <FileText size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="dzm-os-modal-title" className="text-sm sm:text-base font-black text-slate-900">
                  Gerar OS na DZM (Pré-NF)
                </h2>
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                  <Building2 size={10} />
                  {DZM_OMIE_COMPANY} → {DZM_MARBRASIL_CLIENT_NAME}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Serviço: {DZM_DEFAULT_SERVICE_NAME} (#{DZM_DEFAULT_SERVICE_ID}) · Categoria {DZM_DEFAULT_REVENUE_CATEGORY_CODE}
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
            <div className="space-y-4 py-1">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-emerald-900">
                    {receipt.simulated
                      ? 'Simulação da OS concluída (Modo Teste)'
                      : 'Ordem de Serviço criada no Omie DZM!'}
                  </h3>
                  <p className="text-xs text-emerald-800">
                    {receipt.simulated
                      ? 'Nenhuma OS real foi criada porque o Modo Teste está ativo.'
                      : 'Nenhuma NFS-e foi emitida e nenhuma baixa foi lançada. Confira a OS no Omie DZM antes de faturar.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Número / Código OS</span>
                  <span className="text-sm font-black text-slate-900 block mt-0.5">
                    {receipt.simulated
                      ? 'SIMULADA'
                      : `OS #${receipt.numeroOsOmie || '-'} (ID ${receipt.codigoOsOmie})`}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Valor Total</span>
                  <span className="text-sm font-black text-emerald-700 block mt-0.5">
                    {fmtMoney(receipt.valorTotal)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Conta Corrente</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {receipt.contaCorrenteDescricao} ({receipt.contaCorrenteId})
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Projeto</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {receipt.projetoNome} ({receipt.projetoCodigo})
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Departamento</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {receipt.departamentoNome} ({receipt.departamentoCodigo})
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Data de Competência (RPS)</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {receipt.dataCompetencia}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">ID Integração</span>
                  <span className="font-mono font-bold text-slate-700 block mt-0.5">
                    {receipt.codigoIntegracaoOs}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-blue-700" />
                <span>
                  <strong>Geração segura:</strong> cria <strong>somente a Ordem de Serviço (OS)</strong> no Omie da DZM para conferência. Não emite NFS-e definitiva nem efetua baixa de Contas a Receber.
                </span>
              </div>

              {isTestMode && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    <strong>Modo Teste ativo:</strong> este envio será apenas simulado.
                  </span>
                </div>
              )}

              {previousDzmOsLogs.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle size={14} className="text-amber-700 shrink-0" />
                    <span>
                      Já existem {previousDzmOsLogs.length} OS(s) DZM registradas nesta competência ({cleanComp}).
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-800 pl-5">Última: {previousDzmOsLogs[0].summary}</p>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="dzm-os-amount" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Valor Total da OS (R$) *
                  </label>
                  <input
                    id="dzm-os-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountDraft}
                    onChange={e => setAmountDraft(e.target.value)}
                    onBlur={() => setAmountDraft((parsedAmount || 0).toFixed(2))}
                    className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 text-right text-sm font-black text-emerald-700 outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-account" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Conta Corrente (DZM) *
                  </label>
                  <select
                    id="dzm-os-account"
                    value={accountId}
                    onChange={e => setAccountId(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                  >
                    {accounts.map(acc => (
                      <option key={acc.nCodCC} value={String(acc.nCodCC)}>
                        {acc.descricao} ({acc.nCodCC})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-project" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Projeto (DZM) *
                  </label>
                  <select
                    id="dzm-os-project"
                    value={projectId}
                    onChange={e => setProjectId(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                  >
                    {projects.map(proj => (
                      <option key={proj.codigo} value={String(proj.codigo)}>
                        {proj.descricao} ({proj.codigo})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-department" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Departamento (DZM) *
                  </label>
                  <select
                    id="dzm-os-department"
                    value={departmentCode}
                    onChange={e => setDepartmentCode(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                  >
                    {departments.map(dept => (
                      <option key={dept.codigo} value={String(dept.codigo)}>
                        {dept.descricao} ({dept.codigo})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-competence" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Data de Competência (OS / RPS) *
                  </label>
                  <input
                    id="dzm-os-competence"
                    type="date"
                    value={competenceDate}
                    onChange={e => setCompetenceDate(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-slate-400 block">
                    Enviada no campo <code>dDataRps</code> (Data de Competência da OS/NFS-e)
                  </span>
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-etapa" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Etapa Inicial no Omie
                  </label>
                  <select
                    id="dzm-os-etapa"
                    value={etapa}
                    onChange={e => setEtapa(e.target.value === '10' ? '10' : '50')}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                  >
                    <option value="50">50 — Faturar (Pronta p/ conferência e NF)</option>
                    <option value="10">10 — Primeira Etapa (Rascunho inicial)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-mun-code" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Código Serviço Municipal
                  </label>
                  <input
                    id="dzm-os-mun-code"
                    type="text"
                    value={municipalCode}
                    onChange={e => setMunicipalCode(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-forecast" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Data de Previsão *
                  </label>
                  <input
                    id="dzm-os-forecast"
                    type="date"
                    value={forecastDate}
                    onChange={e => setForecastDate(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="dzm-os-due" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                    Vencimento da Parcela *
                  </label>
                  <input
                    id="dzm-os-due"
                    type="date"
                    value={dueDate}
                    onChange={e => setDueDate(e.target.value)}
                    className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="dzm-os-desc" className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                    Descrição do Serviço (padrão OS #59 — &quot;|&quot; quebra linha na NF)
                  </label>
                  <button
                    type="button"
                    onClick={() => setDescription(defaultDesc)}
                    className="text-[10px] font-bold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw size={11} />
                    Restaurar padrão
                  </button>
                </div>
                <textarea
                  id="dzm-os-desc"
                  rows={4}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-800 outline-none focus:border-emerald-500 resize-y font-mono"
                />
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-0.5 max-h-32 overflow-y-auto">
                  <span className="text-[9px] font-bold uppercase text-slate-400 block mb-1">
                    Prévia das linhas na NFS-e
                  </span>
                  {description.split('|').map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="dzm-os-extra" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                  Dados Adicionais NF (opcional)
                </label>
                <input
                  id="dzm-os-extra"
                  type="text"
                  value={dadosAdicionais}
                  onChange={e => setDadosAdicionais(e.target.value)}
                  placeholder="Opcional — informações complementares da nota"
                  className="w-full min-h-[40px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-[10px] text-slate-500">
                Categoria fixa: <strong>{DZM_DEFAULT_REVENUE_CATEGORY_NAME} ({DZM_DEFAULT_REVENUE_CATEGORY_CODE})</strong> · Sem retenções na fonte.
              </p>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          {receipt ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                Fechar
              </button>
              {!receipt.simulated && receipt.codigoOsOmie && onProceedToInvoice && (
                <button
                  type="button"
                  onClick={() => onProceedToInvoice(receipt)}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FileText size={15} />
                  <span>Emitir NF desta OS</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Gerando OS na DZM...</span>
                  </>
                ) : (
                  <>
                    <FileText size={15} />
                    <span>
                      {isTestMode ? 'Simular OS na DZM' : 'Gerar OS na DZM'} ({fmtMoney(parsedAmount)})
                    </span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
