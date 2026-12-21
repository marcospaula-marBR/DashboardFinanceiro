"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Landmark,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import type {
  OutsourcingAuditLogEntry,
  OutsourcingOmiePayableReceipt,
} from '@/types/outsourcing';
import {
  OUTSOURCING_OMIE_COMPANY,
  OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
  buildDefaultOutsourcingOmieDocNumber,
  buildDefaultOutsourcingOmieObservation,
  getCompetenceLastDayIso,
  type MinimalOmieAccount,
  type MinimalOmieCategory,
  type MinimalOmieProject,
  type MinimalOmieSupplier,
} from '@/services/outsourcing-omie-payable.service';

interface OmieDepartmentOption {
  codigo: string;
  descricao: string;
}

interface OutsourcingOmiePayableModalProps {
  competencia: string;
  totalApuradoBruto: number;
  totalRepassado: number;
  saldoRemanescente: number;
  rowsCount: number;
  isTestMode: boolean;
  previousOmieLogs: OutsourcingAuditLogEntry[];
  onClose: () => void;
  onSuccess: (receipt: OutsourcingOmiePayableReceipt) => void;
}

interface ResourcesResponse {
  success?: boolean;
  error?: string;
  defaults?: {
    category: MinimalOmieCategory | null;
    supplier: MinimalOmieSupplier | null;
    account: MinimalOmieAccount | null;
    project: MinimalOmieProject | null;
  };
  categories?: MinimalOmieCategory[];
  accounts?: MinimalOmieAccount[];
  projects?: MinimalOmieProject[];
  departments?: OmieDepartmentOption[];
  suppliers?: MinimalOmieSupplier[];
}

function formatCurrency(v: number): string {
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

export const OutsourcingOmiePayableModal: React.FC<OutsourcingOmiePayableModalProps> = ({
  competencia,
  totalApuradoBruto,
  totalRepassado,
  saldoRemanescente,
  rowsCount,
  isTestMode,
  previousOmieLogs,
  onClose,
  onSuccess,
}) => {
  const cleanComp = competencia.slice(0, 7);
  const exactBalance = useMemo(
    () => Math.max(0, Number((saldoRemanescente || 0).toFixed(2))),
    [saldoRemanescente]
  );

  // Chave de idempotência estável por abertura do modal
  const clientRequestIdRef = useRef<string>(
    `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  const [loadingResources, setLoadingResources] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OutsourcingOmiePayableReceipt | null>(null);

  const [categories, setCategories] = useState<MinimalOmieCategory[]>([]);
  const [accounts, setAccounts] = useState<MinimalOmieAccount[]>([]);
  const [projects, setProjects] = useState<MinimalOmieProject[]>([]);
  const [departments, setDepartments] = useState<OmieDepartmentOption[]>([]);
  const [suppliers, setSuppliers] = useState<MinimalOmieSupplier[]>([]);

  const [categoryCode, setCategoryCode] = useState('');
  const [categoryMissingAlert, setCategoryMissingAlert] = useState(false);
  const [supplierCode, setSupplierCode] = useState<string>('');
  const [supplierMissingAlert, setSupplierMissingAlert] = useState(false);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [searchingSuppliers, setSearchingSuppliers] = useState(false);

  const [accountId, setAccountId] = useState<string>('');
  const [projectId, setProjectId] = useState<string>(String(OUTSOURCING_OMIE_DEFAULT_PROJECT_ID));
  const [departmentCode, setDepartmentCode] = useState<string>('');

  const [amountDraft, setAmountDraft] = useState<string>(exactBalance.toFixed(2));
  const [dueDate, setDueDate] = useState<string>(getTodayIsoLocal);
  const [issueDate, setIssueDate] = useState<string>(getTodayIsoLocal);
  const [entryDate, setEntryDate] = useState<string>(() => getCompetenceLastDayIso(cleanComp));
  const [docNumber, setDocNumber] = useState<string>(() => buildDefaultOutsourcingOmieDocNumber(cleanComp));
  const [observation, setObservation] = useState<string>(() =>
    buildDefaultOutsourcingOmieObservation({
      competencia: cleanComp,
      totalApuradoBruto,
      totalRepassado,
      saldoRemanescente: exactBalance,
      rowsCount,
    })
  );

  const parsedAmount = useMemo(() => parseAmountDraft(amountDraft), [amountDraft]);
  const amountDiffersFromBalance = Math.abs(parsedAmount - exactBalance) > 0.01;

  useEffect(() => {
    let active = true;
    const loadResources = async () => {
      setLoadingResources(true);
      setLoadError(null);
      try {
        const res = await fetch('/api/terceirizacao/omie-payable', { cache: 'no-store' });
        const data = (await res.json()) as ResourcesResponse;
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Falha ao consultar dados do Omie (Mar Brasil).');
        }
        if (!active) return;

        setCategories(Array.isArray(data.categories) ? data.categories : []);
        setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
        setProjects(
          Array.isArray(data.projects) && data.projects.length > 0
            ? data.projects
            : [{ codigo: OUTSOURCING_OMIE_DEFAULT_PROJECT_ID, descricao: OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME }]
        );
        setDepartments(Array.isArray(data.departments) ? data.departments : []);
        setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);

        if (data.defaults?.category?.codigo) {
          setCategoryCode(data.defaults.category.codigo);
          setCategoryMissingAlert(false);
        } else {
          setCategoryMissingAlert(true);
        }

        if (data.defaults?.supplier?.codigo_cliente_omie) {
          setSupplierCode(String(data.defaults.supplier.codigo_cliente_omie));
          setSupplierMissingAlert(false);
        } else {
          setSupplierMissingAlert(true);
        }

        if (data.defaults?.account?.nCodCC) {
          setAccountId(String(data.defaults.account.nCodCC));
        }

        if (data.defaults?.project?.codigo) {
          setProjectId(String(data.defaults.project.codigo));
        }
      } catch (err: unknown) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Erro ao conectar com o Omie.');
      } finally {
        if (active) setLoadingResources(false);
      }
    };

    loadResources();
    return () => {
      active = false;
    };
  }, []);

  const handleSearchSuppliers = async () => {
    const q = supplierSearch.trim();
    if (q.length < 2) return;
    setSearchingSuppliers(true);
    setSubmitError(null);
    try {
      const res = await fetch(
        `/api/terceirizacao/omie-payable?supplierQuery=${encodeURIComponent(q)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as { success?: boolean; suppliers?: MinimalOmieSupplier[] };
      if (res.ok && data.success && Array.isArray(data.suppliers)) {
        setSuppliers(prev => {
          const map = new Map<number, MinimalOmieSupplier>();
          for (const s of data.suppliers || []) {
            map.set(s.codigo_cliente_omie, s);
          }
          for (const s of prev) {
            if (!map.has(s.codigo_cliente_omie)) map.set(s.codigo_cliente_omie, s);
          }
          return Array.from(map.values());
        });
        if (data.suppliers.length === 1) {
          setSupplierCode(String(data.suppliers[0].codigo_cliente_omie));
          setSupplierMissingAlert(false);
        }
      }
    } catch {
      setSubmitError('Não foi possível buscar fornecedores no momento.');
    } finally {
      setSearchingSuppliers(false);
    }
  };

  const selectedCategory = useMemo(
    () => categories.find(c => c.codigo === categoryCode) || null,
    [categories, categoryCode]
  );

  const selectedSupplier = useMemo(
    () => suppliers.find(s => String(s.codigo_cliente_omie) === supplierCode) || null,
    [suppliers, supplierCode]
  );

  const selectedAccount = useMemo(
    () => accounts.find(a => String(a.nCodCC) === accountId) || null,
    [accounts, accountId]
  );

  const selectedProject = useMemo(
    () => projects.find(p => String(p.codigo) === projectId) || null,
    [projects, projectId]
  );

  const canSubmit =
    !loadingResources &&
    !submitting &&
    parsedAmount > 0 &&
    Boolean(categoryCode) &&
    Boolean(supplierCode) &&
    Boolean(dueDate) &&
    Boolean(issueDate);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/terceirizacao/omie-payable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          competencia: cleanComp,
          valorDocumento: parsedAmount,
          codigoClienteFornecedor: Number(supplierCode),
          fornecedorNome:
            selectedSupplier?.razao_social ||
            selectedSupplier?.nome_fantasia ||
            `Fornecedor #${supplierCode}`,
          codigoCategoria: categoryCode,
          categoriaDescricao: selectedCategory?.descricao || categoryCode,
          dataVencimento: dueDate,
          dataEmissao: issueDate,
          dataEntrada: entryDate || issueDate,
          idContaCorrente: accountId ? Number(accountId) : null,
          contaCorrenteDescricao: selectedAccount?.descricao || null,
          codigoProjeto: projectId ? Number(projectId) : OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
          projetoNome: selectedProject?.descricao || OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
          codigoDepartamento: departmentCode || null,
          numeroDocumento: docNumber.trim(),
          observacao: observation.trim(),
          clientRequestId: clientRequestIdRef.current,
          isTestMode,
        }),
      });

      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        receipt?: OutsourcingOmiePayableReceipt;
      };

      if (!res.ok || !data.success || !data.receipt) {
        throw new Error(data.error || 'O Omie não confirmou a criação do lançamento.');
      }

      setReceipt(data.receipt);
      onSuccess(data.receipt);
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Erro ao enviar lançamento ao Omie.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="omie-payable-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[94vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Landmark size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="omie-payable-modal-title" className="text-sm sm:text-base font-black text-slate-900">
                  Lançar Saldo no Omie
                </h2>
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 inline-flex items-center gap-1">
                  <Building2 size={10} />
                  {OUTSOURCING_OMIE_COMPANY}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Contas a Pagar · Competência {cleanComp} · Categoria &quot;{OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME}&quot;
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
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-black text-emerald-900">
                    {receipt.simulated
                      ? 'Simulação concluída (Modo Teste)'
                      : 'Lançamento criado no Omie com sucesso!'}
                  </h3>
                  <p className="text-xs text-emerald-800">
                    {receipt.simulated
                      ? 'Nenhum título real foi gravado no Omie porque o Modo Teste está ativo.'
                      : `O título foi criado no Contas a Pagar em aberto da empresa ${receipt.empresa} e registrado na trilha de auditoria.`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Protocolo Omie</span>
                  <span className="text-sm font-black text-slate-900 block mt-0.5">
                    {receipt.simulated ? 'SIMULADO' : `#${receipt.codigoLancamentoOmie}`}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Valor Lançado</span>
                  <span className="text-sm font-black text-emerald-700 block mt-0.5">
                    {formatCurrency(receipt.valorDocumento)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Fornecedor</span>
                  <span className="font-bold text-slate-800 block mt-0.5">{receipt.fornecedorNome}</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Categoria</span>
                  <span className="font-bold text-slate-800 block mt-0.5">
                    {receipt.categoriaDescricao} ({receipt.categoriaCodigo})
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Vencimento</span>
                  <span className="font-bold text-slate-800 block mt-0.5">{receipt.dataVencimento}</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">ID Integração</span>
                  <span className="font-mono font-bold text-slate-700 block mt-0.5">
                    {receipt.codigoLancamentoIntegracao}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-600">
                Este valor <strong>já foi adicionado automaticamente em Repasses Efetuados</strong>, zerando o saldo na tela. Lembre-se de clicar em <strong>Salvar Apuração</strong> para persistir no banco.
              </p>
            </div>
          ) : (
            <>
              {isTestMode && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    <strong>Modo Teste ativo:</strong> este envio será apenas simulado e não criará lançamento real no Omie.
                  </span>
                </div>
              )}

              {previousOmieLogs.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle size={14} className="text-amber-700 shrink-0" />
                    <span>
                      Atenção: já existem {previousOmieLogs.length} lançamento(s) Omie registrados nesta competência ({cleanComp}).
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-800 pl-5">
                    Último registro: {previousOmieLogs[0].summary}
                  </p>
                </div>
              )}

              {loadingResources ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
                  <Loader2 size={24} className="animate-spin text-blue-600" />
                  <span className="text-xs font-bold">
                    Consultando categorias, fornecedores e contas da {OUTSOURCING_OMIE_COMPANY} no Omie...
                  </span>
                </div>
              ) : loadError ? (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>{loadError}</span>
                </div>
              ) : (
                <>
                  {submitError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  {/* Resumo e valor */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                        Saldo Remanescente da Competência
                      </span>
                      <span className="text-lg font-black text-red-600 block">
                        {formatCurrency(exactBalance)}
                      </span>
                      <span className="text-[11px] text-slate-500 block">
                        Ao gerar no Omie, o valor será adicionado automaticamente em Repasses Efetuados, zerando o saldo na tela.
                      </span>
                    </div>

                    <div className="w-full sm:w-44 space-y-1">
                      <label htmlFor="omie-amount-input" className="text-[10px] font-bold uppercase text-slate-500 block">
                        Valor a Lançar (R$)
                      </label>
                      <input
                        id="omie-amount-input"
                        type="text"
                        inputMode="decimal"
                        value={amountDraft}
                        onChange={e => setAmountDraft(e.target.value)}
                        onBlur={() => setAmountDraft((parsedAmount || 0).toFixed(2))}
                        className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl px-3 text-right text-sm font-black text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                      {amountDiffersFromBalance && exactBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => setAmountDraft(exactBalance.toFixed(2))}
                          className="text-[10px] font-bold text-blue-700 hover:underline cursor-pointer"
                        >
                          Usar saldo exato ({formatCurrency(exactBalance)})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Categoria e Fornecedor */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="omie-category-select" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Categoria Omie *
                      </label>
                      <select
                        id="omie-category-select"
                        value={categoryCode}
                        onChange={e => {
                          setCategoryCode(e.target.value);
                          setCategoryMissingAlert(false);
                        }}
                        className={`w-full min-h-[44px] bg-white border rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-blue-500 ${
                          categoryMissingAlert ? 'border-amber-400' : 'border-slate-200'
                        }`}
                      >
                        <option value="">Selecione a categoria...</option>
                        {categories.map(cat => (
                          <option key={cat.codigo} value={cat.codigo}>
                            {cat.descricao} ({cat.codigo})
                          </option>
                        ))}
                      </select>
                      {categoryMissingAlert && (
                        <p className="text-[10px] text-amber-800 font-semibold">
                          Categoria &quot;{OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME}&quot; não foi encontrada automaticamente. Selecione abaixo.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="omie-supplier-select" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Fornecedor Omie *
                      </label>
                      <select
                        id="omie-supplier-select"
                        value={supplierCode}
                        onChange={e => {
                          setSupplierCode(e.target.value);
                          setSupplierMissingAlert(false);
                        }}
                        className={`w-full min-h-[44px] bg-white border rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-blue-500 ${
                          supplierMissingAlert ? 'border-amber-400' : 'border-slate-200'
                        }`}
                      >
                        <option value="">Selecione o fornecedor...</option>
                        {suppliers.map(sup => (
                          <option key={sup.codigo_cliente_omie} value={String(sup.codigo_cliente_omie)}>
                            {sup.razao_social || sup.nome_fantasia}
                            {sup.cnpj_cpf ? ` — ${sup.cnpj_cpf}` : ''}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-1.5 pt-0.5">
                        <input
                          type="text"
                          value={supplierSearch}
                          onChange={e => setSupplierSearch(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSearchSuppliers();
                            }
                          }}
                          placeholder="Trocar: buscar nome ou CNPJ..."
                          className="flex-1 min-h-[38px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-[11px] text-slate-800 outline-none focus:border-blue-400"
                        />
                        <button
                          type="button"
                          onClick={handleSearchSuppliers}
                          disabled={searchingSuppliers || supplierSearch.trim().length < 2}
                          className="min-w-[40px] min-h-[38px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 flex items-center justify-center disabled:opacity-50 cursor-pointer"
                          aria-label="Buscar fornecedor no Omie"
                        >
                          {searchingSuppliers ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Conta Corrente, Projeto e Departamento */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="omie-account-select" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Conta Corrente
                      </label>
                      <select
                        id="omie-account-select"
                        value={accountId}
                        onChange={e => setAccountId(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
                      >
                        <option value="">Nenhuma (apenas Contas a Pagar)</option>
                        {accounts.map(acc => (
                          <option key={acc.nCodCC} value={String(acc.nCodCC)}>
                            {acc.descricao} ({acc.nCodCC})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="omie-project-select" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Projeto Omie
                      </label>
                      <select
                        id="omie-project-select"
                        value={projectId}
                        onChange={e => setProjectId(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
                      >
                        {projects.map(proj => (
                          <option key={proj.codigo} value={String(proj.codigo)}>
                            {proj.descricao}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="omie-dept-select" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Departamento (opc.)
                      </label>
                      <select
                        id="omie-dept-select"
                        value={departmentCode}
                        onChange={e => setDepartmentCode(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
                      >
                        <option value="">Nenhum</option>
                        {departments.map(dept => (
                          <option key={dept.codigo} value={dept.codigo}>
                            {dept.descricao}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Datas */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="omie-due-date" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Vencimento *
                      </label>
                      <input
                        id="omie-due-date"
                        type="date"
                        value={dueDate}
                        onChange={e => setDueDate(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="omie-issue-date" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Emissão *
                      </label>
                      <input
                        id="omie-issue-date"
                        type="date"
                        value={issueDate}
                        onChange={e => setIssueDate(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="omie-entry-date" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                        Registro / Comp.
                      </label>
                      <input
                        id="omie-entry-date"
                        type="date"
                        value={entryDate}
                        onChange={e => setEntryDate(e.target.value)}
                        className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  {/* Documento & Observação */}
                  <div className="space-y-1">
                    <label htmlFor="omie-doc-number" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                      Número do Documento (máx. 20)
                    </label>
                    <input
                      id="omie-doc-number"
                      type="text"
                      maxLength={20}
                      value={docNumber}
                      onChange={e => setDocNumber(e.target.value)}
                      className="w-full min-h-[44px] bg-white border border-slate-200 rounded-xl px-3 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="omie-observation" className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                      Observação ({observation.length}/500)
                    </label>
                    <textarea
                      id="omie-observation"
                      rows={3}
                      maxLength={500}
                      value={observation}
                      onChange={e => setObservation(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-800 outline-none focus:border-blue-500 resize-y"
                    />
                  </div>
                </>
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
                disabled={submitting}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 disabled:opacity-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Enviando ao Omie...</span>
                  </>
                ) : (
                  <>
                    <ArrowUpRight size={15} />
                    <span>
                      {isTestMode ? 'Simular no Omie' : 'Gerar no Omie'} ({formatCurrency(parsedAmount)})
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
