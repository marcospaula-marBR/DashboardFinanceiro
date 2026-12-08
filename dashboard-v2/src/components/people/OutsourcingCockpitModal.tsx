import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X, Building2, Plus, Trash2, Download, Calculator, Landmark, FileText,
  CheckCircle2, AlertCircle, Calendar, DollarSign, Percent, ChevronRight,
  Sparkles, RefreshCw, Edit3, Layers, Copy, ShieldCheck, ArrowRight, Save,
  RotateCcw, Check, MapPin, Upload, Tag, Users, FileSpreadsheet, ArrowLeftRight, ChevronDown,
  History, Clock, ShieldAlert, Database, UserCheck, Search
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { PeopleHRService } from '@/services/people-hr.service';
import { Employee } from '@/types/loans';
import { parseOutsourcingFile, exportOutsourcingTemplate } from '@/utils/outsourcingFileParser';
import {
  OutsourcingAuditService,
  CustomColumn,
  EmployeeType,
  OutsourcingRow,
  RepassLine,
  OutsourcingAuditAction,
  OutsourcingAuditActor,
  OutsourcingAuditMetrics,
  OutsourcingAuditLogEntry,
  OutsourcingCompetenceConfig,
  OutsourcingSnapshot,
  computeOutsourcingRowTotal,
  computeOutsourcingMetrics,
  computeOutsourcingMetricsFromConfig,
  areOutsourcingConfigsEquivalent,
} from '@/services/outsourcing-audit.service';
import { OutsourcingPdfExportModal } from './OutsourcingPdfExportModal';

// ─────────────────────────────────────────────
// TIPOS (re-exportados para compatibilidade)
// ─────────────────────────────────────────────

export type {
  CustomColumn,
  EmployeeType,
  OutsourcingRow,
  RepassLine,
  OutsourcingAuditAction,
  OutsourcingAuditActor,
  OutsourcingAuditMetrics,
  OutsourcingAuditLogEntry,
  OutsourcingCompetenceConfig,
  OutsourcingSnapshot,
};

interface OutsourcingCockpitModalProps {
  isOpen: boolean;
  onClose: () => void;
  isTestMode?: boolean;
}

// ─────────────────────────────────────────────
// CONSTANTES
// ─────────────────────────────────────────────

const BANK_OPTIONS = [
  'Itaú', 'Bradesco', 'Banco do Brasil', 'Santander', 'Inter',
  'BTG Pactual', 'Caixa Econômica', 'Omie.Cash', 'Pix / Caixinha', 'Outro'
];

const EMPLOYEE_TYPE_CONFIG: Record<EmployeeType, { label: string; color: string; bg: string; border: string }> = {
  CLT:     { label: 'CLT',     color: 'text-blue-700',   bg: 'bg-blue-100',   border: 'border-blue-300' },
  PJ:      { label: 'PJ/MEI',  color: 'text-violet-700', bg: 'bg-violet-100', border: 'border-violet-300' },
  Estagio: { label: 'Estágio', color: 'text-orange-700', bg: 'bg-orange-100', border: 'border-orange-300' },
  Outro:   { label: 'Outro',   color: 'text-gray-600',   bg: 'bg-gray-100',   border: 'border-gray-300' },
};

// ─────────────────────────────────────────────
// COMPONENTE DE INPUT NUMÉRICO COM 2 CASAS DECIMAIS
// Nota: onChange só notifica o pai no onBlur para evitar
// re-renders que causam perda de foco durante a digitação.
// ─────────────────────────────────────────────

const DecimalInput: React.FC<{
  value: number;
  onChange: (v: number) => void;
  width?: string;
  className?: string;
}> = ({ value, onChange, width = 'w-24', className = '' }) => {
  const [localVal, setLocalVal] = useState<string>(() => (value || 0).toFixed(2));
  const isFocused = useRef(false);

  // Sincroniza externamente apenas quando NÃO está em edição
  useEffect(() => {
    if (!isFocused.current) {
      const num = parseFloat(localVal) || 0;
      if (Math.abs(num - (value || 0)) > 0.005) {
        setLocalVal((value || 0).toFixed(2));
      }
    }
  }, [value]);

  const handleFocus = () => { isFocused.current = true; };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Só atualiza o estado local — NÃO chama o pai aqui
    setLocalVal(e.target.value);
  };

  const handleBlur = () => {
    isFocused.current = false;
    const parsed = parseFloat(localVal.replace(',', '.')) || 0;
    const formatted = parsed.toFixed(2);
    setLocalVal(formatted);
    onChange(parsed); // Notifica o pai apenas ao sair do campo
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={localVal}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      className={`${width} text-right bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs font-semibold text-gray-800 outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-100 transition-all ${className}`}
    />
  );
};

// ─────────────────────────────────────────────
// COMPONENTE PRINCIPAL
// ─────────────────────────────────────────────

export const OutsourcingCockpitModal: React.FC<OutsourcingCockpitModalProps> = ({
  isOpen,
  onClose,
  isTestMode = false
}) => {
  // Competência (YYYY-MM)
  const [competencia, setCompetencia] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  // Lista de todos os colaboradores do sistema (para mapear IDs ao salvar)
  const [allEmployeesList, setAllEmployeesList] = useState<Employee[]>([]);

  // Dados principais
  const [rows, setRows] = useState<OutsourcingRow[]>([]);
  const [customColumns, setCustomColumns] = useState<CustomColumn[]>([]);

  // Coluna customizada
  const [newColName, setNewColName] = useState('');
  const [isAddingCol, setIsAddingCol] = useState(false);

  // Taxas e configurações (ISS)
  const [taxInputMode, setTaxInputMode] = useState<'rate' | 'amount'>('rate');
  const [taxRate, setTaxRate] = useState<number>(5.0);
  const [taxFixedAmount, setTaxFixedAmount] = useState<number>(0);

  // Taxa de Administração (Opção % ou Valor Absoluto R$)
  const [adminFeeMode, setAdminFeeMode] = useState<'rate' | 'amount'>('rate');
  const [adminFeeRate, setAdminFeeRate] = useState<number>(10.0);
  const [adminFeeFixedAmount, setAdminFeeFixedAmount] = useState<number>(0);

  // Repasses
  const [repassLines, setRepassLines] = useState<RepassLine[]>([]);

  // Timestamp do último save
  const [savedTimestamp, setSavedTimestamp] = useState<string | null>(null);

  // Auditoria & Snapshots de Segurança
  const [auditLogs, setAuditLogs] = useState<OutsourcingAuditLogEntry[]>([]);
  const [competenceSnapshots, setCompetenceSnapshots] = useState<OutsourcingSnapshot[]>([]);
  const [auditFilterScope, setAuditFilterScope] = useState<'current' | 'all'>('current');
  const [auditActionFilter, setAuditActionFilter] = useState<'ALL' | 'SAVE' | 'IMPORT' | 'RESTORE' | 'INCIDENT'>('ALL');
  const [auditSearchTerm, setAuditSearchTerm] = useState('');
  const [pendingRestoreReview, setPendingRestoreReview] = useState<string | null>(null);
  const [currentActor, setCurrentActor] = useState<OutsourcingAuditActor | null>(null);
  const [isEditingOperator, setIsEditingOperator] = useState(false);
  const [operatorDraft, setOperatorDraft] = useState('');

  // Aba ativa
  const [activeTab, setActiveTab] = useState<'main' | 'summary' | 'settlement' | 'audit'>('main');

  // Refs para sincronização exata da barra de rolagem horizontal
  const topScrollRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const isScrollingRef = useRef<'top' | 'table' | null>(null);
  const phantomRef = useRef<HTMLDivElement>(null); // div fantasma dentro da barra superior

  // Upload XLSX/CSV e PDF refs
  const spreadsheetInputRef = useRef<HTMLInputElement>(null);
  const [spreadsheetImporting, setSpreadsheetImporting] = useState(false);
  const [targetDocType, setTargetDocType] = useState<'auto' | 'extrato_mensal' | 'va' | 'vt'>('auto');
  const [showImportMenu, setShowImportMenu] = useState(false);

  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [pdfUploading, setPdfUploading] = useState(false);
  const [isPdfExportModalOpen, setIsPdfExportModalOpen] = useState(false);
  const skipNextLoadRef = useRef(false);

  // ── ResizeObserver: monitora scrollWidth real da tabela em tempo real ──
  useEffect(() => {
    const tableEl = tableScrollRef.current;
    if (!tableEl) return;

    const syncPhantomWidth = () => {
      if (phantomRef.current && tableEl) {
        // scrollWidth = largura total do conteúdo scrollável (inclui overflow)
        phantomRef.current.style.width = tableEl.scrollWidth + 'px';
      }
    };

    // Dispara imediatamente
    syncPhantomWidth();

    // ResizeObserver detecta mudanças de tamanho do conteúdo da tabela
    const ro = new ResizeObserver(() => syncPhantomWidth());
    // Observa o elemento filho interno da tabela (onde o conteúdo cresce)
    const tableInner = tableEl.querySelector('table');
    if (tableInner) ro.observe(tableInner);
    ro.observe(tableEl);

    return () => ro.disconnect();
  }, [activeTab]); // reconnecta ao trocar de aba

  // Re-sincroniza quando linhas ou colunas mudam
  useEffect(() => {
    const tableEl = tableScrollRef.current;
    if (!tableEl || !phantomRef.current) return;
    // Pequeno delay para garantir que o DOM renderizou
    const t = setTimeout(() => {
      if (phantomRef.current && tableEl) {
        phantomRef.current.style.width = tableEl.scrollWidth + 'px';
      }
    }, 50);
    return () => clearTimeout(t);
  }, [rows.length, customColumns.length]);

  const handleTopScroll = () => {
    if (isScrollingRef.current === 'table') return;
    isScrollingRef.current = 'top';
    if (topScrollRef.current && tableScrollRef.current) {
      tableScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => { isScrollingRef.current = null; });
  };

  const handleTableScroll = () => {
    if (isScrollingRef.current === 'top') return;
    isScrollingRef.current = 'table';
    if (topScrollRef.current && tableScrollRef.current) {
      topScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => { isScrollingRef.current = null; });
  };

  // ── Formatação Monetária com 2 casas decimais estritas ──
  const fmt = (v: number) =>
    (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const applyCompetenceConfigToState = (cfg: Partial<OutsourcingCompetenceConfig> | null, compKey: string) => {
    if (cfg) {
      setTaxInputMode(cfg.taxInputMode || 'rate');
      setTaxRate(cfg.taxRate !== undefined && cfg.taxRate !== null ? parseFloat(String(cfg.taxRate)) : 5.0);
      setTaxFixedAmount(parseFloat(String(cfg.taxFixedAmount)) || 0);
      setAdminFeeMode(cfg.adminFeeMode || 'rate');
      setAdminFeeRate(cfg.adminFeeRate !== undefined && cfg.adminFeeRate !== null ? parseFloat(String(cfg.adminFeeRate)) : 10.0);
      setAdminFeeFixedAmount(parseFloat(String(cfg.adminFeeFixedAmount)) || 0);
      setSavedTimestamp(cfg.saved_at || null);
      setCustomColumns(Array.isArray(cfg.customColumns) ? cfg.customColumns : []);
      if (Array.isArray(cfg.repassLines) && cfg.repassLines.length > 0) {
        setRepassLines(cfg.repassLines);
      } else {
        setRepassLines([{
          id: `rep-${Date.now()}`,
          date: new Date().toISOString().split('T')[0],
          bank: 'Omie.Cash',
          amount: 0,
          notes: ''
        }]);
      }
      return;
    }

    const savedRep = localStorage.getItem(`outsourcing_repasses_${compKey}${isTestMode ? '_test' : ''}`);
    let repLoaded: RepassLine[] = [];
    if (savedRep) {
      try { repLoaded = JSON.parse(savedRep); } catch {}
    }
    setRepassLines(repLoaded.length > 0 ? repLoaded : [{
      id: `rep-${Date.now()}`,
      date: new Date().toISOString().split('T')[0],
      bank: 'Omie.Cash',
      amount: 0,
      notes: ''
    }]);

    const savedCfg = localStorage.getItem(`outsourcing_config_${compKey}${isTestMode ? '_test' : ''}`);
    if (savedCfg) {
      try {
        const parsed = JSON.parse(savedCfg);
        setTaxInputMode(parsed.taxInputMode || 'rate');
        setTaxRate(parsed.taxRate ?? 5.0);
        setTaxFixedAmount(parsed.taxFixedAmount || 0);
        setAdminFeeMode(parsed.adminFeeMode || 'rate');
        setAdminFeeRate(parsed.adminFeeRate ?? 10.0);
        setAdminFeeFixedAmount(parsed.adminFeeFixedAmount || 0);
        setSavedTimestamp(parsed.saved_at || null);
      } catch {
        setSavedTimestamp(null);
      }
    } else {
      setTaxInputMode('rate');
      setTaxRate(5.0);
      setTaxFixedAmount(0);
      setAdminFeeMode('rate');
      setAdminFeeRate(10.0);
      setAdminFeeFixedAmount(0);
      setSavedTimestamp(null);
    }

    const savedCols = localStorage.getItem(`outsourcing_cols_${compKey}${isTestMode ? '_test' : ''}`);
    if (savedCols) {
      try { setCustomColumns(JSON.parse(savedCols)); } catch { setCustomColumns([]); }
    } else {
      setCustomColumns([]);
    }
  };

  // ── Carregar dados ao abrir ──────────────────
  useEffect(() => {
    if (isOpen) loadData(competencia);
  }, [isOpen, competencia, isTestMode]);

  const handleSaveOperatorName = async () => {
    OutsourcingAuditService.setOperatorOverride(operatorDraft);
    const refreshed = await OutsourcingAuditService.resolveCurrentActor();
    setCurrentActor(refreshed);
    setIsEditingOperator(false);
  };

  const loadData = async (comp: string) => {
    if (skipNextLoadRef.current) {
      skipNextLoadRef.current = false;
      return;
    }
    setLoading(true);
    setError(null);
    setPendingRestoreReview(null);
    try {
      // Resolver operador autenticado (auth.uid() / profiles / override local)
      OutsourcingAuditService.resolveCurrentActor().then(actor => {
        setCurrentActor(actor);
        setOperatorDraft(OutsourcingAuditService.getOperatorOverride());
      });

      // 1. Colaboradores cadastrados
      const allEmps = await PeopleHRService.getEmployeesForPeople({ mostrarInativos: true, isTestMode });
      setAllEmployeesList(allEmps);

      const outsourced = allEmps.filter(e =>
        e.is_outsourced === true ||
        (e as any).is_outsourced === 'true' ||
        e.metadata?.is_outsourced === true
      );

      // 2. Custos mensais da competência no Supabase (busca flexível pelo mês completo)
      const cleanComp = comp.slice(0, 7); // ex: '2026-07'
      const startDate = `${cleanComp}-01`;
      const endDate = `${cleanComp}-31`;

      const costsTable = isTestMode ? 'people_monthly_costs_test' : 'people_monthly_costs';
      const { data: costsData } = await supabase
        .from(costsTable)
        .select('*')
        .gte('competencia', startDate)
        .lte('competencia', endDate);

      const costsMap = new Map<string, any>();
      (costsData || []).forEach(r => costsMap.set(r.employee_id, r));

      // 3. Parcelas de empréstimo
      const paymentsTable = isTestMode ? 'loan_payments_test' : 'loan_payments';
      const { data: loanPayments } = await supabase
        .from(paymentsTable)
        .select('*')
        .or(`month_cycle.eq.${cleanComp},month_cycle.eq.${startDate},month_cycle.eq.${comp}`);

      const loansMap = new Map<string, number>();
      (loanPayments || []).forEach((lp: any) => {
        const cur = loansMap.get(lp.employee_id) || 0;
        loansMap.set(lp.employee_id, cur + (parseFloat(String(lp.amount)) || 0));
      });

      // 4. Buscar configuração global de terceirização + trilha relacional (public.audit_logs)
      let cloudCompetenceData: any = null;
      try {
        const [globalConfigRes, relationalLogs, relationalSnaps] = await Promise.all([
          supabase
            .from('employees')
            .select('metadata')
            .eq('full_name', '__SYSTEM_GLOBAL_CONFIG__')
            .maybeSingle(),
          OutsourcingAuditService.fetchAuditLogs(200),
          OutsourcingAuditService.fetchCompetenceSnapshots(cleanComp, 10),
        ]);

        const globalConfig = globalConfigRes.data;
        if (globalConfig?.metadata?.outsourcing_configs) {
          cloudCompetenceData = globalConfig.metadata.outsourcing_configs[cleanComp] ||
            globalConfig.metadata.outsourcing_configs[comp] ||
            globalConfig.metadata.outsourcing_configs[startDate];
        }

        setAuditLogs(relationalLogs);
        setCompetenceSnapshots(relationalSnaps);
      } catch (e) {
        console.warn('Aviso ao carregar configuração de terceirização do Supabase:', e);
      }

      // 5 e 6. Repasses e configuração de taxas da competência (Nuvem Supabase + Fallback LocalStorage)
      applyCompetenceConfigToState(cloudCompetenceData || null, comp);

      // 7. Restaurar linhas da apuração (Prioridade: Nuvem Supabase -> LocalStorage -> Montagem automática)
      if (cloudCompetenceData?.rows && Array.isArray(cloudCompetenceData.rows) && cloudCompetenceData.rows.length > 0) {
        setRows(cloudCompetenceData.rows);
        if (cloudCompetenceData.customColumns && Array.isArray(cloudCompetenceData.customColumns)) {
          setCustomColumns(cloudCompetenceData.customColumns);
        }
        setLoading(false);
        return;
      }

      const savedRowsJson = localStorage.getItem(`outsourcing_rows_${comp}${isTestMode ? '_test' : ''}`);
      if (savedRowsJson) {
        try {
          const parsedRows: OutsourcingRow[] = JSON.parse(savedRowsJson);
          if (parsedRows && parsedRows.length > 0) {
            setRows(parsedRows);
            const savedCols = localStorage.getItem(`outsourcing_cols_${comp}${isTestMode ? '_test' : ''}`);
            if (savedCols) {
              try { setCustomColumns(JSON.parse(savedCols)); } catch {}
            }
            setLoading(false);
            return;
          }
        } catch (e) {
          console.warn('Erro ao restaurar linhas do localStorage:', e);
        }
      }

      // 8. Montar linhas a partir dos colaboradores do banco
      const generatedRows: OutsourcingRow[] = outsourced.map(emp => {
        const c = costsMap.get(emp.id);
        const va = c?.verbas_adicionais || {};

        const rawType = c?.employee_type || (emp as any).employment_type || emp.metadata?.tipo_vinculo || 'CLT';
        const empType: EmployeeType =
          rawType === 'PJ' || rawType === 'MEI' || rawType === 'PJ-MEI' || rawType === 'PJ-Simples' ? 'PJ' :
          rawType === 'Estagio' || rawType === 'Estágio' || rawType === 'estagio' ? 'Estagio' :
          rawType === 'CLT' ? 'CLT' : 'Outro';

        const valorBruto = parseFloat(String(c?.valor_fixo ?? emp.remuneration_fixed ?? emp.remuneration ?? 0));
        const valorDesconto = parseFloat(String(c?.valor_desconto ?? va?.valor_desconto ?? 0));
        const valorLiquido = valorBruto - valorDesconto;

        return {
          id: emp.id,
          employeeId: emp.id,
          name: emp.name,
          location: emp.service_location || emp.city || emp.neighborhood || emp.department || 'Matriz',
          employeeType: empType,
          isManual: false,
          valorBruto,
          valorDesconto,
          valorLiquido,
          valorBonus: parseFloat(String(c?.valor_bonus ?? emp.remuneration_bonus ?? 0)),
          valorComissao: parseFloat(String(c?.valor_comissao ?? emp.remuneration_commission ?? 0)),
          valorAjudaCusto: parseFloat(String(c?.valor_ajuda_custo ?? 0)),
          valorVR: parseFloat(String(c?.valor_vr ?? va?.valor_vr ?? 0)),
          valorVT: parseFloat(String(c?.valor_vt ?? va?.valor_vt ?? 0)),
          valorSeguro: parseFloat(String(c?.valor_seguro ?? va?.valor_seguro ?? 0)),
          valorFGTS: parseFloat(String(c?.valor_fgts ?? va?.valor_fgts ?? 0)),
          valorGPS: parseFloat(String(c?.valor_gps ?? va?.valor_gps ?? 0)),
          valorDecTerceiro: parseFloat(String(c?.valor_dec_terceiro ?? va?.valor_dec_terceiro ?? 0)),
          valorFerias: parseFloat(String(c?.valor_ferias ?? va?.valor_ferias ?? 0)),
          valorOutros: parseFloat(String(c?.valor_incentivos ?? 0)),
          valorEmprestimo: loansMap.get(emp.id) || 0,
          customValues: {}
        };
      });

      // Colunas customizadas
      const storageKey = `outsourcing_cols_${comp}${isTestMode ? '_test' : ''}`;
      const savedCols = localStorage.getItem(storageKey);
      if (savedCols) {
        try { setCustomColumns(JSON.parse(savedCols)); } catch {}
      } else {
        setCustomColumns([]);
      }

      setRows(generatedRows);
    } catch (err: any) {
      console.error('Erro ao carregar terceirização:', err);
      setError(err?.message || 'Erro ao carregar dados da competência.');
    } finally {
      setLoading(false);
    }
  };

  // ── Importar Planilha (XLSX / CSV) ou Relatórios PDF (Extrato Mensal, VA, VT) ───────────
  const handleSpreadsheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (fileList.length === 0) return;
    setSpreadsheetImporting(true);
    setError(null);

    try {
      // Ordenação inteligente: processa planilhas (XLSX/CSV) ou Extrato Mensal primeiro, depois VA e VT
      const sortedFiles = [...fileList].sort((a, b) => {
        const aName = a.name.toLowerCase();
        const bName = b.name.toLowerCase();
        const aIsBenefit = aName.includes('va') || aName.includes('vt') || aName.includes('vale') || aName.includes('alimenta') || aName.includes('transporte');
        const bIsBenefit = bName.includes('va') || bName.includes('vt') || bName.includes('vale') || bName.includes('alimenta') || bName.includes('transporte');
        if (!aIsBenefit && bIsBenefit) return -1;
        if (aIsBenefit && !bIsBenefit) return 1;
        return 0;
      });

      let currentRows: OutsourcingRow[] = [...rows];
      let activeTargetComp = competencia;
      let activeTaxInputMode = taxInputMode;
      let activeTaxRate = taxRate;
      let activeTaxFixedAmount = taxFixedAmount;
      let activeAdminFeeMode = adminFeeMode;
      let activeAdminFeeRate = adminFeeRate;
      let activeAdminFeeFixedAmount = adminFeeFixedAmount;
      let activeRepassLines = repassLines;

      const importSummaries: string[] = [];
      const importedFileNames: string[] = [];
      let hasPdf = false;
      let hasSpreadsheet = false;

      for (const file of sortedFiles) {
        const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
        importedFileNames.push(file.name);

        if (isPdf) {
          hasPdf = true;
          // Processamento inteligente de PDF (Extrato Mensal, VA ou VT) via Robô / API
          const formData = new FormData();
          formData.append('file', file);
          if (targetDocType !== 'auto') {
            formData.append('docType', targetDocType);
          }

          const res = await fetch('/api/people/parse-outsourcing-pdf', {
            method: 'POST',
            body: formData,
          });

          const data = await res.json();
          if (!res.ok || !data.success) {
            throw new Error(data.error || `Falha ao processar o arquivo "${file.name}".`);
          }

          if (!data.employees || data.employees.length === 0) {
            throw new Error(`Nenhum colaborador ou verba foi identificado no PDF "${file.name}".`);
          }

          const docType: string = data.docType || 'extrato_mensal';
          const pdfDetectedComp: string = data.competencia || activeTargetComp;

          // ── VA (Vale Alimentação / Refeição) ou VT (Vale Transporte) ───────────────────
          // Regra de blindagem: VA e VT são relatórios complementares e NUNCA trocam a competência ativa da tela.
          if (docType === 'va' || docType === 'vt') {
            const fieldKey = docType === 'va' ? 'valorVR' : 'valorVT';
            const labelDoc = docType === 'va' ? 'VA (Alimentação/Refeição)' : 'VT (Transporte)';
            const normName = (n: string) =>
              n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

            let enrichedCount = 0;
            let newCount = 0;

            const pdfMap = new Map<string, number>(
              data.employees.map((e: any) => [normName(e.name), parseFloat(String(e[fieldKey] || 0))])
            );

            // Enriquecer linhas existentes
            const updatedRows: OutsourcingRow[] = currentRows.map(row => {
              const normRow = normName(row.name);
              let pdfVal = pdfMap.get(normRow);
              let matchedKey = normRow;
              if (pdfVal === undefined) {
                for (const [pdfNorm, val] of pdfMap.entries()) {
                  if (normRow.includes(pdfNorm) || pdfNorm.includes(normRow)) {
                    pdfVal = val;
                    matchedKey = pdfNorm;
                    break;
                  }
                }
              }
              if (pdfVal !== undefined && pdfVal > 0) {
                enrichedCount++;
                pdfMap.delete(matchedKey);
                return { ...row, [fieldKey]: pdfVal };
              }
              return row;
            });

            // Colaboradores do PDF não encontrados nas linhas existentes → adicionar como novas linhas
            const existingNorms = new Set(updatedRows.map(r => normName(r.name)));
            const extraRows: OutsourcingRow[] = [];
            for (const pdfEmp of data.employees as any[]) {
              const normPdf = normName(pdfEmp.name);
              const alreadyMapped = [...existingNorms].some(n => n.includes(normPdf) || normPdf.includes(n));
              if (!alreadyMapped) {
                newCount++;
                const peopleMatch = allEmployeesList.find(emp => {
                  const normEmp = normName(emp.name);
                  return normEmp === normPdf || normEmp.includes(normPdf) || normPdf.includes(normEmp);
                });
                extraRows.push({
                  id: peopleMatch?.id || `pdf-${docType}-${Date.now()}-${newCount}`,
                  employeeId: peopleMatch?.id,
                  name: peopleMatch?.name || pdfEmp.name,
                  location: peopleMatch?.service_location || peopleMatch?.city || 'Matriz',
                  employeeType: 'CLT',
                  isManual: !peopleMatch,
                  valorBruto: 0,
                  valorDesconto: 0,
                  valorLiquido: 0,
                  valorBonus: 0,
                  valorComissao: 0,
                  valorAjudaCusto: 0,
                  valorVR: docType === 'va' ? parseFloat(String(pdfEmp.valorVR || 0)) : 0,
                  valorVT: docType === 'vt' ? parseFloat(String(pdfEmp.valorVT || 0)) : 0,
                  valorSeguro: 0,
                  valorFGTS: 0,
                  valorGPS: 0,
                  valorDecTerceiro: 0,
                  valorFerias: 0,
                  valorOutros: 0,
                  valorEmprestimo: 0,
                  customValues: {}
                });
              }
            }

            currentRows = [...updatedRows, ...extraRows];
            const totalFmt = data.totalGeral
              ? ` (Total: R$ ${Number(data.totalGeral).toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`
              : '';
            const compNotice = pdfDetectedComp && pdfDetectedComp !== activeTargetComp
              ? ` [aplicado em ${activeTargetComp}; PDF citava ${pdfDetectedComp}]`
              : '';
            importSummaries.push(`${labelDoc}${totalFmt}: ${enrichedCount} atualizado(s)${newCount > 0 ? `, ${newCount} novo(s)` : ''}${compNotice}`);

          // ── Extrato Mensal (holerites CLT — Domínio / Realcontabil) ──────────
          } else {
            let appliedOnMismatch = false;
            if (pdfDetectedComp && pdfDetectedComp !== activeTargetComp) {
              const shouldSwitch = window.confirm(
                `O Extrato Mensal "${file.name}" pertence à competência ${pdfDetectedComp}, mas a tela está aberta em ${activeTargetComp}.\n\n` +
                `• Clique em OK para alternar para ${pdfDetectedComp} (carregando as taxas e repasses próprios de ${pdfDetectedComp}).\n` +
                `• Clique em Cancelar para manter e importar esta folha na competência atual (${activeTargetComp}).`
              );

              if (shouldSwitch) {
                activeTargetComp = pdfDetectedComp;
                const cleanNewComp = activeTargetComp.slice(0, 7);
                let targetCloudCfg: Partial<OutsourcingCompetenceConfig> | null = null;
                try {
                  const [globalCfgRes, targetSnaps] = await Promise.all([
                    supabase
                      .from('employees')
                      .select('metadata')
                      .eq('full_name', '__SYSTEM_GLOBAL_CONFIG__')
                      .maybeSingle(),
                    OutsourcingAuditService.fetchCompetenceSnapshots(cleanNewComp, 10),
                  ]);
                  targetCloudCfg = globalCfgRes.data?.metadata?.outsourcing_configs?.[cleanNewComp] || null;
                  setCompetenceSnapshots(targetSnaps);
                } catch {}

                applyCompetenceConfigToState(targetCloudCfg, activeTargetComp);
                if (targetCloudCfg) {
                  activeTaxInputMode = targetCloudCfg.taxInputMode || 'rate';
                  activeTaxRate = targetCloudCfg.taxRate ?? 5.0;
                  activeTaxFixedAmount = Number(targetCloudCfg.taxFixedAmount) || 0;
                  activeAdminFeeMode = targetCloudCfg.adminFeeMode || 'rate';
                  activeAdminFeeRate = targetCloudCfg.adminFeeRate ?? 10.0;
                  activeAdminFeeFixedAmount = Number(targetCloudCfg.adminFeeFixedAmount) || 0;
                  activeRepassLines = Array.isArray(targetCloudCfg.repassLines) ? targetCloudCfg.repassLines : [];
                  currentRows = Array.isArray(targetCloudCfg.rows) ? [...targetCloudCfg.rows] : [];
                } else {
                  activeTaxInputMode = 'rate';
                  activeTaxRate = 5.0;
                  activeTaxFixedAmount = 0;
                  activeAdminFeeMode = 'rate';
                  activeAdminFeeRate = 10.0;
                  activeAdminFeeFixedAmount = 0;
                  activeRepassLines = [];
                  currentRows = [];
                }
              } else {
                appliedOnMismatch = true;
              }
            }

            const cleanCpf = (c: string) => (c || '').replace(/\D/g, '');
            const normName = (n: string) =>
              n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
            let matchedCount = 0;
            let newCount = 0;

            const mappedRows: OutsourcingRow[] = data.employees.map((pdfEmp: any, idx: number) => {
              const targetCpf = cleanCpf(pdfEmp.cpf);
              const normPdf = normName(pdfEmp.name || '');

              // 1. Busca prioritária por CPF
              let match = targetCpf ? allEmployeesList.find(emp => {
                const empCpf = cleanCpf(emp.document_id || (emp as any).cpf || '');
                return empCpf === targetCpf;
              }) : null;

              // 2. Busca secundária por Nome normalizado
              if (!match && pdfEmp.name) {
                match = allEmployeesList.find(emp => {
                  const normEmp = normName(emp.name);
                  return normEmp === normPdf || normEmp.includes(normPdf) || normPdf.includes(normEmp);
                });
              }

              // Preserva dados já existentes nesta linha (ex: VA/VR já importado, bônus, customValues)
              const existingRow = currentRows.find(r =>
                (targetCpf && cleanCpf((r as any).cpf || '') === targetCpf) ||
                (match && r.employeeId === match.id) ||
                (r.name && normName(r.name) === normPdf)
              );

              const bruto = parseFloat(String(pdfEmp.valorBruto || 0));
              const desc = parseFloat(String(pdfEmp.valorDesconto || 0));
              const liq = parseFloat(String(pdfEmp.valorLiquido || (bruto - desc)));
              const tipoVinculo: EmployeeType = pdfEmp.employeeType === 'Estagio' ? 'Estagio' :
                                               pdfEmp.employeeType === 'PJ' ? 'PJ' : 'CLT';

              // Preserva VR/VT já existentes se vierem vazios no extrato
              const vrVal = parseFloat(String(pdfEmp.valorVR || existingRow?.valorVR || 0));
              const vtVal = parseFloat(String(pdfEmp.valorVT || existingRow?.valorVT || 0));

              if (match) {
                matchedCount++;
                return {
                  id: match.id,
                  employeeId: match.id,
                  name: match.name,
                  location: match.service_location || match.city || match.department || 'Matriz',
                  employeeType: tipoVinculo,
                  isManual: false,
                  valorBruto: bruto,
                  valorDesconto: desc,
                  valorLiquido: liq,
                  valorBonus: existingRow?.valorBonus || 0,
                  valorComissao: existingRow?.valorComissao || 0,
                  valorAjudaCusto: parseFloat(String(pdfEmp.valorAjudaCusto || 0)),
                  valorVR: vrVal,
                  valorVT: vtVal,
                  valorSeguro: existingRow?.valorSeguro || 0,
                  valorFGTS: parseFloat(String(pdfEmp.valorFGTS || 0)),
                  valorGPS: parseFloat(String(pdfEmp.valorGPS || 0)),
                  valorDecTerceiro: existingRow?.valorDecTerceiro || 0,
                  valorFerias: existingRow?.valorFerias || 0,
                  valorOutros: existingRow?.valorOutros || 0,
                  valorEmprestimo: parseFloat(String(pdfEmp.valorEmprestimo || 0)),
                  customValues: existingRow?.customValues || {}
                };
              } else {
                newCount++;
                return {
                  id: existingRow?.id || `pdf-manual-${Date.now()}-${idx}`,
                  name: pdfEmp.name,
                  location: 'Matriz',
                  employeeType: tipoVinculo,
                  isManual: true,
                  valorBruto: bruto,
                  valorDesconto: desc,
                  valorLiquido: liq,
                  valorBonus: existingRow?.valorBonus || 0,
                  valorComissao: existingRow?.valorComissao || 0,
                  valorAjudaCusto: parseFloat(String(pdfEmp.valorAjudaCusto || 0)),
                  valorVR: vrVal,
                  valorVT: vtVal,
                  valorSeguro: existingRow?.valorSeguro || 0,
                  valorFGTS: parseFloat(String(pdfEmp.valorFGTS || 0)),
                  valorGPS: parseFloat(String(pdfEmp.valorGPS || 0)),
                  valorDecTerceiro: existingRow?.valorDecTerceiro || 0,
                  valorFerias: existingRow?.valorFerias || 0,
                  valorOutros: existingRow?.valorOutros || 0,
                  valorEmprestimo: parseFloat(String(pdfEmp.valorEmprestimo || 0)),
                  customValues: existingRow?.customValues || {}
                };
              }
            });

            currentRows = mappedRows;
            const mismatchNote = appliedOnMismatch ? ` [aplicado na competência ${activeTargetComp}]` : '';
            importSummaries.push(`Folha de Pagamento (${activeTargetComp}): ${data.totalParsed} contratados (${matchedCount} vinculados${newCount > 0 ? `, ${newCount} novos` : ''})${mismatchNote}`);
          }

        } else {
          hasSpreadsheet = true;
          // Processamento de Planilha Excel / CSV
          const buffer = await file.arrayBuffer();
          const result = parseOutsourcingFile(buffer);

          if (result.rows.length === 0) {
            throw new Error(`Nenhum colaborador ou verba foi identificado na planilha "${file.name}".`);
          }

          // Mapear IDs de colaboradores existentes pelo nome se possível
          const mappedRows: OutsourcingRow[] = result.rows.map(r => {
            const match = allEmployeesList.find(e =>
              e.name.toLowerCase().trim() === r.name.toLowerCase().trim() ||
              e.name.toLowerCase().includes(r.name.toLowerCase()) ||
              r.name.toLowerCase().includes(e.name.toLowerCase())
            );
            return {
              ...r,
              employeeId: match?.id || r.employeeId
            };
          });

          // Se a planilha continha taxa de ISS detectada, atualiza
          if (result.detectedTaxRate !== undefined && result.detectedTaxRate > 0) {
            setTaxInputMode('rate');
            setTaxRate(result.detectedTaxRate);
            activeTaxInputMode = 'rate';
            activeTaxRate = result.detectedTaxRate;
          }

          currentRows = mappedRows;
          importSummaries.push(`Planilha "${file.name}": ${result.totalParsed} contratados`);
        }
      }

      // Persiste os dados consolidados no estado e localStorage
      try {
        localStorage.setItem(`outsourcing_rows_${activeTargetComp}${isTestMode ? '_test' : ''}`, JSON.stringify(currentRows));
      } catch {}

      if (activeTargetComp !== competencia) {
        skipNextLoadRef.current = true;
        setCompetencia(activeTargetComp);
      }

      setRows(currentRows);

      const importMetrics = computeOutsourcingMetrics({
        rows: currentRows,
        repassLines: activeRepassLines,
        taxInputMode: activeTaxInputMode,
        taxRate: activeTaxRate,
        taxFixedAmount: activeTaxFixedAmount,
        adminFeeMode: activeAdminFeeMode,
        adminFeeRate: activeAdminFeeRate,
        adminFeeFixedAmount: activeAdminFeeFixedAmount,
      });

      const importEntry: OutsourcingAuditLogEntry = {
        id: `audit-import-${Date.now()}`,
        timestamp: new Date().toISOString(),
        competencia: activeTargetComp.slice(0, 7),
        action: hasPdf && !hasSpreadsheet ? 'IMPORT_PDF' : 'IMPORT_XLSX',
        summary: `Importação para ${activeTargetComp.slice(0, 7)}: ${importSummaries.join(' | ')}`,
        details: `Arquivos: ${importedFileNames.join(', ')} (aguardando clique em "Salvar Apuração" para efetivar no banco).`,
        metrics: importMetrics,
      };
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(importEntry);
      setAuditLogs(updatedLogs);

      setSaveSuccessMessage(
        `Robô: ${fileList.length > 1 ? `${fileList.length} relatórios importados com sucesso! ` : ''}${importSummaries.join(' | ')}.`
      );
      setTimeout(() => setSaveSuccessMessage(null), 9000);

    } catch (err: any) {
      console.error('Erro ao importar arquivo:', err);
      setError(`Erro na importação: ${err?.message || 'Arquivo inválido.'}`);
    } finally {
      setSpreadsheetImporting(false);
      setTargetDocType('auto');
      if (spreadsheetInputRef.current) spreadsheetInputRef.current.value = '';
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  // ── SALVAR APURAÇÃO (GARANTIA HÍBRIDA: LOCALSTORAGE + SUPABASE + SNAPSHOT + LOG) ──
  const handleSaveSettlement = async () => {
    setSaving(true);
    setError(null);
    const nowIso = new Date().toISOString();

    try {
      // 1. SALVAR NO LOCALSTORAGE (CACHE LOCAL RÁPIDO)
      localStorage.setItem(`outsourcing_rows_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(rows));
      localStorage.setItem(`outsourcing_cols_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(customColumns));
      localStorage.setItem(`outsourcing_repasses_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(repassLines));
      localStorage.setItem(`outsourcing_config_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify({
        taxInputMode, taxRate, taxFixedAmount,
        adminFeeMode, adminFeeRate, adminFeeFixedAmount,
        saved_at: nowIso
      }));

      // 2. SALVAR NO SUPABASE: REGISTRO GLOBAL DE APURAÇÃO + SNAPSHOT ANTERIOR + LOG DE AUDITORIA
      const cleanComp = competencia.slice(0, 7);
      const dbComp = `${cleanComp}-01`;
      const startDate = `${cleanComp}-01`;
      const endDate = `${cleanComp}-31`;

      const newConfigPayload: OutsourcingCompetenceConfig = {
        taxInputMode,
        taxRate,
        taxFixedAmount,
        adminFeeMode,
        adminFeeRate,
        adminFeeFixedAmount,
        repassLines,
        customColumns,
        rows,
        saved_at: nowIso,
        is_test: isTestMode
      };

      const afterMetrics = computeOutsourcingMetricsFromConfig(newConfigPayload);

      try {
        const actor = await OutsourcingAuditService.resolveCurrentActor();
        setCurrentActor(actor);

        const { data: globalRec } = await supabase
          .from('employees')
          .select('id, metadata')
          .eq('full_name', '__SYSTEM_GLOBAL_CONFIG__')
          .maybeSingle();

        const meta = (globalRec?.metadata as Record<string, any>) || {};
        const outsConfigs: Record<string, OutsourcingCompetenceConfig> = { ...(meta.outsourcing_configs || {}) };
        const outsSnapshots: Record<string, OutsourcingSnapshot[]> = { ...(meta.outsourcing_snapshots || {}) };
        const currentLogs: OutsourcingAuditLogEntry[] = Array.isArray(meta.outsourcing_audit_logs)
          ? [...meta.outsourcing_audit_logs]
          : [];

        const prevConfig = outsConfigs[cleanComp];
        let compSnaps: OutsourcingSnapshot[] = Array.isArray(outsSnapshots[cleanComp])
          ? [...outsSnapshots[cleanComp]]
          : [];

        let beforeMetrics: OutsourcingAuditMetrics | null = null;
        let createdSnapshot: OutsourcingSnapshot | null = null;
        if (prevConfig) {
          beforeMetrics = computeOutsourcingMetricsFromConfig(prevConfig);
          const latestSnap = compSnaps[0];
          if (!latestSnap || !areOutsourcingConfigsEquivalent(prevConfig, latestSnap.data)) {
            const prevDateLabel = prevConfig.saved_at
              ? new Date(prevConfig.saved_at).toLocaleString('pt-BR')
              : 'versão anterior';
            createdSnapshot = {
              id: `snap-${cleanComp}-${Date.now()}`,
              competencia: cleanComp,
              created_at: prevConfig.saved_at || nowIso,
              label: `Pré-salvamento (${prevDateLabel})`,
              reason: `Snapshot automático preservado antes da gravação de ${new Date(nowIso).toLocaleString('pt-BR')}`,
              metrics: beforeMetrics,
              data: prevConfig,
              actor,
            };
            compSnaps = [createdSnapshot, ...compSnaps].slice(0, 10);
          }
        }

        const deltaInfo = beforeMetrics
          ? `Anterior: ${beforeMetrics.rowsCount} colab., Apurado ${fmt(beforeMetrics.totalApuradoBruto)}, VA ${fmt(beforeMetrics.valorVR)}, VT ${fmt(beforeMetrics.valorVT)}, Repasses ${fmt(beforeMetrics.totalRepassado)} → Novo: ${afterMetrics.rowsCount} colab., Apurado ${fmt(afterMetrics.totalApuradoBruto)}, VA ${fmt(afterMetrics.valorVR)}, VT ${fmt(afterMetrics.valorVT)}, Repasses ${fmt(afterMetrics.totalRepassado)}.`
          : `Primeira apuração salva para ${cleanComp}: ${afterMetrics.rowsCount} contratados, Apurado ${fmt(afterMetrics.totalApuradoBruto)}, Repasses ${fmt(afterMetrics.totalRepassado)}.`;

        const saveLogEntry: OutsourcingAuditLogEntry = {
          id: `audit-save-${Date.now()}`,
          timestamp: nowIso,
          competencia: cleanComp,
          action: 'SAVE',
          summary: `Apuração de ${cleanComp} salva (${afterMetrics.rowsCount} contratados · Apurado ${fmt(afterMetrics.totalApuradoBruto)} · Repasses ${fmt(afterMetrics.totalRepassado)}).`,
          details: deltaInfo,
          metrics: afterMetrics,
          oldMetrics: beforeMetrics,
          actor,
        };

        const updatedLogs = [saveLogEntry, ...currentLogs].slice(0, 200);
        outsConfigs[cleanComp] = newConfigPayload;
        outsSnapshots[cleanComp] = compSnaps;

        const updatedMeta = {
          ...meta,
          outsourcing_configs: outsConfigs,
          outsourcing_snapshots: outsSnapshots,
          outsourcing_audit_logs: updatedLogs,
          updated_at: nowIso
        };

        if (globalRec?.id) {
          await supabase.from('employees').update({ metadata: updatedMeta }).eq('id', globalRec.id);
        } else {
          await supabase.from('employees').insert([{
            full_name: '__SYSTEM_GLOBAL_CONFIG__',
            company: 'MarBR',
            employment_type: 'CLT',
            active: false,
            status: 'Inativo',
            metadata: updatedMeta
          }]);
        }

        if (createdSnapshot) {
          await OutsourcingAuditService.recordCompetenceSnapshot(createdSnapshot, actor);
        }

        const [{ logs: relationalLogs }, relationalSnaps] = await Promise.all([
          OutsourcingAuditService.recordAuditLog(saveLogEntry, {
            oldMetrics: beforeMetrics,
            skipGlobalMetaWrite: true,
            actorOverride: actor,
          }),
          OutsourcingAuditService.fetchCompetenceSnapshots(cleanComp, 10),
        ]);

        setAuditLogs(relationalLogs);
        setCompetenceSnapshots(relationalSnaps);
      } catch (errGlobal) {
        console.error('Erro ao sincronizar snapshot de apuração no Supabase:', errGlobal);
      }

      // 3. SALVAR CUSTOS INDIVIDUAIS DOS COLABORADORES NO SUPABASE (TABELA people_monthly_costs)
      const costsTable = isTestMode ? 'people_monthly_costs_test' : 'people_monthly_costs';
      for (const row of rows) {
        let empId = row.employeeId;
        if (!empId) {
          const match = allEmployeesList.find(e =>
            e.name.toLowerCase().trim() === row.name.toLowerCase().trim()
          );
          empId = match?.id;
        }

        if (empId) {
          const extraVerbasJson = {
            valor_bruto: row.valorBruto || 0,
            valor_desconto: row.valorDesconto || 0,
            valor_liquido: row.valorLiquido || row.valorBruto || 0,
            valor_vr: row.valorVR || 0,
            valor_vt: row.valorVT || 0,
            valor_seguro: row.valorSeguro || 0,
            valor_fgts: row.valorFGTS || 0,
            valor_gps: row.valorGPS || 0,
            valor_dec_terceiro: row.valorDecTerceiro || 0,
            valor_ferias: row.valorFerias || 0,
            custom_values: row.customValues || {}
          };

          const cleanCostPayload = {
            employee_id: empId,
            competencia: dbComp,
            valor_fixo: row.valorBruto || 0,
            valor_bonus: row.valorBonus || 0,
            valor_comissao: row.valorComissao || 0,
            valor_ajuda_custo: row.valorAjudaCusto || 0,
            valor_incentivos: row.valorOutros || 0,
            valor_liquido: row.valorLiquido || row.valorBruto || 0,
            verbas_adicionais: extraVerbasJson,
            vinculo_tipo: row.employeeType === 'PJ' ? 'PJ-MEI' : row.employeeType === 'Estagio' ? 'Estagio' : 'CLT'
          };

          try {
            const { data: existingCost } = await supabase
              .from(costsTable)
              .select('id')
              .eq('employee_id', empId)
              .gte('competencia', startDate)
              .lte('competencia', endDate)
              .maybeSingle();

            if (existingCost?.id) {
              await supabase.from(costsTable).update(cleanCostPayload).eq('id', existingCost.id);
            } else {
              await supabase.from(costsTable).insert([cleanCostPayload]);
            }
          } catch (errRow: any) {
            console.warn(`Aviso ao salvar custo do colaborador ${row.name} no Supabase:`, errRow);
          }
        }
      }

      setPendingRestoreReview(null);
      setSavedTimestamp(nowIso);
      setSaveSuccessMessage(`Apuração de ${competencia} salva e sincronizada com a nuvem para todos os usuários!`);
      setTimeout(() => setSaveSuccessMessage(null), 5000);
    } catch (err: any) {
      console.error('Erro ao salvar:', err);
      setError(`Erro ao salvar: ${err?.message || 'Verifique sua conexão.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreSnapshot = async (snapshot: OutsourcingSnapshot) => {
    const formattedDate = new Date(snapshot.created_at).toLocaleString('pt-BR');
    const confirmed = window.confirm(
      `Restaurar a versão "${snapshot.label}" (${formattedDate}) na competência ${competencia}?\n\n` +
      `Os valores da tela serão substituídos pelos deste snapshot (${snapshot.metrics.rowsCount} contratados, Apurado ${fmt(snapshot.metrics.totalApuradoBruto)}). ` +
      `Em seguida, clique em "Salvar Apuração" para confirmar a gravação definitiva no banco de dados.`
    );
    if (!confirmed) return;

    const snapData = snapshot.data;
    applyCompetenceConfigToState(snapData, competencia);
    setRows(Array.isArray(snapData.rows) ? snapData.rows : []);

    try {
      localStorage.setItem(`outsourcing_rows_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(snapData.rows || []));
      localStorage.setItem(`outsourcing_cols_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(snapData.customColumns || []));
      localStorage.setItem(`outsourcing_repasses_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(snapData.repassLines || []));
    } catch {}

    const restoreLog: OutsourcingAuditLogEntry = {
      id: `audit-restore-${Date.now()}`,
      timestamp: new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'RESTORE_SNAPSHOT',
      summary: `Versão restaurada para revisão em ${competencia.slice(0, 7)}: ${snapshot.label}`,
      details: `Snapshot de ${formattedDate} carregado na tela (${snapshot.metrics.rowsCount} contratados · Apurado ${fmt(snapshot.metrics.totalApuradoBruto)}).`,
      metrics: snapshot.metrics,
    };
    const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(restoreLog);
    setAuditLogs(updatedLogs);

    setPendingRestoreReview(snapshot.label);
    setActiveTab('main');
    setSaveSuccessMessage(`Snapshot "${snapshot.label}" carregado para revisão! Clique em "Salvar Apuração" para efetivar no banco.`);
  };

  const handleResetSettlement = async () => {
    if (!confirm(`Recarregar competência ${competencia}? Todas as edições não salvas serão revertidas.`)) return;
    localStorage.removeItem(`outsourcing_rows_${competencia}${isTestMode ? '_test' : ''}`);
    const resetLog: OutsourcingAuditLogEntry = {
      id: `audit-reset-${Date.now()}`,
      timestamp: new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'RESET',
      summary: `Edições locais descartadas e dados recarregados do Supabase para ${competencia.slice(0, 7)}.`,
    };
    await OutsourcingAuditService.recordAuditLog(resetLog);
    await loadData(competencia);
  };

  // ── Gerenciamento de linhas ──────────────────
  const handleAddManualRow = () => {
    setRows(prev => [...prev, {
      id: `manual-${Date.now()}`,
      name: 'Novo Terceirizado (Manual)',
      location: 'Matriz',
      employeeType: 'CLT',
      isManual: true,
      valorBruto: 0, valorDesconto: 0, valorLiquido: 0,
      valorBonus: 0, valorComissao: 0, valorAjudaCusto: 0,
      valorVR: 0, valorVT: 0, valorSeguro: 0, valorFGTS: 0, valorGPS: 0,
      valorDecTerceiro: 0, valorFerias: 0, valorOutros: 0, valorEmprestimo: 0,
      customValues: {}
    }]);
  };

  const handleRemoveRow = (id: string) =>
    setRows(prev => prev.filter(r => r.id !== id));

  const handleRowChange = (id: string, field: keyof OutsourcingRow, value: any) => {
    setRows(prev => prev.map(r => {
      if (r.id === id) {
        const updated = { ...r, [field]: value };
        // Atualizar Valor Líquido automaticamente ao editar Bruto ou Desconto
        if (field === 'valorBruto' || field === 'valorDesconto') {
          const bruto = parseFloat(String(field === 'valorBruto' ? value : r.valorBruto)) || 0;
          const desconto = parseFloat(String(field === 'valorDesconto' ? value : r.valorDesconto)) || 0;
          updated.valorLiquido = bruto - desconto;
        }
        return updated;
      }
      return r;
    }));
  };

  const handleCustomValueChange = (rowId: string, colId: string, val: number) =>
    setRows(prev => prev.map(r =>
      r.id === rowId ? { ...r, customValues: { ...r.customValues, [colId]: val } } : r
    ));

  // ── Colunas customizadas ─────────────────────
  const handleAddCustomColumn = () => {
    if (!newColName.trim()) return;
    setCustomColumns(prev => [...prev, { id: `custom_${Date.now()}`, label: newColName.trim() }]);
    setNewColName('');
    setIsAddingCol(false);
  };

  const handleRemoveCustomColumn = (colId: string) => {
    setCustomColumns(prev => prev.filter(c => c.id !== colId));
    setRows(prev => prev.map(r => {
      const updated = { ...r.customValues };
      delete updated[colId];
      return { ...r, customValues: updated };
    }));
  };

  // ── Repasses ────────────────────────────────
  const handleAddRepassLine = () =>
    setRepassLines(prev => [...prev, {
      id: `rep-${Date.now()}`,
      date: new Date().toISOString().split('T')[0],
      bank: 'Omie.Cash',
      amount: 0,
      notes: ''
    }]);

  const handleRemoveRepassLine = (id: string) =>
    setRepassLines(prev => prev.filter(l => l.id !== id));

  const handleRepassLineChange = (id: string, field: keyof RepassLine, value: any) =>
    setRepassLines(prev => prev.map(l => l.id === id ? { ...l, [field]: value } : l));

  // ── Upload PDF (reaproveita pipeline inteligente do Robô) ───────
  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    return handleSpreadsheetUpload(e);
  };

  // ── Cálculos financeiros ─────────────────────
  // O valor total é a soma do valor líquido mais todas as demais colunas
  const rowTotalMap = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach(r => {
      map.set(r.id, computeOutsourcingRowTotal(r));
    });
    return map;
  }, [rows]);

  const subtotal = useMemo(() =>
    Array.from(rowTotalMap.values()).reduce((a, v) => a + v, 0),
    [rowTotalMap]
  );

  const calculatedTax = useMemo(() =>
    taxInputMode === 'rate' ? subtotal * (taxRate / 100) : (taxFixedAmount || 0),
    [subtotal, taxInputMode, taxRate, taxFixedAmount]
  );

  // Taxa de administração (% ou R$ Absoluto)
  const calculatedAdminFee = useMemo(() =>
    adminFeeMode === 'rate' ? subtotal * (adminFeeRate / 100) : (adminFeeFixedAmount || 0),
    [subtotal, adminFeeMode, adminFeeRate, adminFeeFixedAmount]
  );

  const totalApuradoBruto = useMemo(() =>
    subtotal + calculatedTax + calculatedAdminFee,
    [subtotal, calculatedTax, calculatedAdminFee]
  );

  const totalRepassado = useMemo(() =>
    repassLines.reduce((a, l) => a + (l.amount || 0), 0),
    [repassLines]
  );

  const saldoRemanescente = useMemo(() =>
    totalApuradoBruto - totalRepassado,
    [totalApuradoBruto, totalRepassado]
  );

  // Totais por coluna com 2 casas decimais
  const colTotals = useMemo(() => ({
    valorBruto: rows.reduce((a, r) => a + (r.valorBruto || 0), 0),
    valorDesconto: rows.reduce((a, r) => a + (r.valorDesconto || 0), 0),
    valorLiquido: rows.reduce((a, r) => a + (r.valorLiquido || 0), 0),
    valorBonus: rows.reduce((a, r) => a + (r.valorBonus || 0), 0),
    valorComissao: rows.reduce((a, r) => a + (r.valorComissao || 0), 0),
    valorAjudaCusto: rows.reduce((a, r) => a + (r.valorAjudaCusto || 0), 0),
    valorVR: rows.reduce((a, r) => a + (r.valorVR || 0), 0),
    valorVT: rows.reduce((a, r) => a + (r.valorVT || 0), 0),
    valorSeguro: rows.reduce((a, r) => a + (r.valorSeguro || 0), 0),
    valorFGTS: rows.reduce((a, r) => a + (r.valorFGTS || 0), 0),
    valorGPS: rows.reduce((a, r) => a + (r.valorGPS || 0), 0),
    valorDecTerceiro: rows.reduce((a, r) => a + (r.valorDecTerceiro || 0), 0),
    valorFerias: rows.reduce((a, r) => a + (r.valorFerias || 0), 0),
    valorOutros: rows.reduce((a, r) => a + (r.valorOutros || 0), 0),
    valorEmprestimo: rows.reduce((a, r) => a + (r.valorEmprestimo || 0), 0),
    custom: Object.fromEntries(
      customColumns.map(col => [col.id, rows.reduce((a, r) => a + (r.customValues?.[col.id] || 0), 0)])
    )
  }), [rows, customColumns]);

  // Resumo por localidade
  const locationSummary = useMemo(() => {
    const map = new Map<string, any>();
    rows.forEach(r => {
      const loc = r.location || 'Não especificado';
      const ex = map.get(loc) || {
        location: loc, count: 0, total: 0,
        valorBruto: 0, valorDesconto: 0, valorLiquido: 0,
        valorAjudaCusto: 0, valorBonus: 0, valorVR: 0, valorVT: 0,
        valorSeguro: 0, valorFGTS: 0, valorGPS: 0,
        valorDecTerceiro: 0, valorFerias: 0, valorEmprestimo: 0, valorOutros: 0
      };
      ex.count++;
      ex.total += rowTotalMap.get(r.id) || 0;
      ex.valorBruto += r.valorBruto || 0;
      ex.valorDesconto += r.valorDesconto || 0;
      ex.valorLiquido += r.valorLiquido || 0;
      ex.valorAjudaCusto += r.valorAjudaCusto || 0;
      ex.valorBonus += r.valorBonus || 0;
      ex.valorVR += r.valorVR || 0;
      ex.valorVT += r.valorVT || 0;
      ex.valorSeguro += r.valorSeguro || 0;
      ex.valorFGTS += r.valorFGTS || 0;
      ex.valorGPS += r.valorGPS || 0;
      ex.valorDecTerceiro += r.valorDecTerceiro || 0;
      ex.valorFerias += r.valorFerias || 0;
      ex.valorEmprestimo += r.valorEmprestimo || 0;
      ex.valorOutros += r.valorOutros || 0;

      map.set(loc, ex);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [rows, rowTotalMap]);

  // ── Copiar relatório executivo ────────────────
  const handleCopyReport = () => {
    let txt = `=== APURAÇÃO DE TERCEIRIZAÇÃO — ${competencia} ===\n\n`;
    txt += `Contratados: ${rows.length}\n`;
    txt += `Valor Bruto Total: ${fmt(colTotals.valorBruto)}\n`;
    txt += `Descontos de Folha: ${fmt(colTotals.valorDesconto)}\n`;
    txt += `Valor Líquido: ${fmt(colTotals.valorLiquido)}\n`;
    txt += `Subtotal de Valores & Custos: ${fmt(subtotal)}\n`;
    txt += `ISS/Impostos (${taxInputMode === 'rate' ? `${taxRate}%` : 'Fixo'}): ${fmt(calculatedTax)}\n`;
    txt += `Taxa Administrativa (${adminFeeMode === 'rate' ? `${adminFeeRate}%` : fmt(adminFeeFixedAmount)}): ${fmt(calculatedAdminFee)}\n`;
    txt += `TOTAL APURADO BRUTO: ${fmt(totalApuradoBruto)}\n`;
    txt += `--------------------------------------------\n`;
    txt += `TOTAL REPASSADO: ${fmt(totalRepassado)}\n`;
    txt += `SALDO REMANESCENTE: ${fmt(saldoRemanescente)}\n\n`;
    txt += `=== RESUMO POR LOCALIDADE ===\n`;
    locationSummary.forEach(ls => {
      txt += `- ${ls.location}: ${ls.count} colab(s) | ${fmt(ls.total)}\n`;
    });
    navigator.clipboard.writeText(txt);
    setSaveSuccessMessage('Resumo executivo copiado para a área de transferência!');
    setTimeout(() => setSaveSuccessMessage(null), 3000);
  };

  const cleanActiveComp = competencia.slice(0, 7);

  const filteredAuditLogs = useMemo(() => {
    const term = auditSearchTerm.trim().toLowerCase();
    return auditLogs.filter(entry => {
      if (auditFilterScope === 'current' && (entry.competencia || '').slice(0, 7) !== cleanActiveComp) {
        return false;
      }
      if (auditActionFilter === 'SAVE' && entry.action !== 'SAVE') return false;
      if (auditActionFilter === 'IMPORT' && entry.action !== 'IMPORT_PDF' && entry.action !== 'IMPORT_XLSX') return false;
      if (auditActionFilter === 'RESTORE' && entry.action !== 'RESTORE_SNAPSHOT' && entry.action !== 'RESET') return false;
      if (auditActionFilter === 'INCIDENT' && entry.action !== 'OVERWRITE_DETECTED') return false;

      if (term) {
        const haystack = [
          entry.summary,
          entry.details,
          entry.competencia,
          entry.action,
          entry.actor?.userName,
          entry.actor?.userEmail,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [auditLogs, auditFilterScope, auditActionFilter, auditSearchTerm, cleanActiveComp]);

  const AUDIT_ACTION_BADGE: Record<OutsourcingAuditAction, { label: string; cls: string }> = {
    SAVE:               { label: 'Salvamento',         cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    IMPORT_PDF:         { label: 'Importação PDF',     cls: 'bg-blue-50 text-blue-700 border-blue-200' },
    IMPORT_XLSX:        { label: 'Importação Planilha', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
    OVERWRITE_DETECTED: { label: 'Incidente Auditado', cls: 'bg-red-50 text-red-700 border-red-200' },
    RESTORE_SNAPSHOT:   { label: 'Restauração',        cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    RESET:              { label: 'Recarga do Banco',   cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  };

  if (!isOpen) return null;

  // ═══════════════════════════════════════════════
  // RENDER PRINCIPAL
  // ═══════════════════════════════════════════════
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
      {/* Modal — tema light */}
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-[1440px] h-[92vh] flex flex-col overflow-hidden text-gray-800 border border-gray-100">

        {/* ══ HEADER ══════════════════════════════════════════════ */}
        <header className="px-5 sm:px-7 py-4 bg-white border-b border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600 flex items-center justify-center shadow-sm">
              <Building2 size={20} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-gray-900 tracking-tight">Gestão de Terceirização</h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-600 border border-blue-200">
                  PeopleCockpit
                </span>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                Bruto · Descontos · Líquido · Duplo check por localidade · Importação XLSX/CSV · Repasses
              </p>
            </div>
          </div>

          {/* Controles do header */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Seletor de competência */}
            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-xl">
              <Calendar size={13} className="text-blue-500 shrink-0" />
              <label className="text-[10px] font-bold text-gray-400 uppercase shrink-0">Competência:</label>
              <input
                type="month"
                value={competencia}
                onChange={e => setCompetencia(e.target.value)}
                className="bg-transparent text-xs font-bold text-gray-700 outline-none"
              />
            </div>

            {/* Recarregar */}
            <button
              onClick={() => loadData(competencia)}
              disabled={loading}
              title="Recarregar dados"
              className="p-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl text-gray-500 hover:text-gray-800 transition-all active:scale-95"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin text-blue-500' : ''} />
            </button>

            {/* Importar Planilha (XLSX / CSV) ou Relatórios PDF (Folha, VA, VT) */}
            <input
              ref={spreadsheetInputRef}
              type="file"
              multiple
              accept=".xlsx, .xls, .csv, .pdf"
              className="hidden"
              onChange={handleSpreadsheetUpload}
            />
            <div className="relative inline-flex items-stretch rounded-xl shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setTargetDocType('auto');
                  spreadsheetInputRef.current?.click();
                }}
                disabled={spreadsheetImporting}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-l-xl text-xs font-bold transition-all active:scale-95"
                title="Importar Folha de Pagamento (Extrato Mensal), Vale Alimentação (VA) ou Vale Transporte (VT). Permite seleção individual ou múltipla!"
              >
                <FileSpreadsheet size={13} className={spreadsheetImporting ? 'animate-spin text-emerald-600' : ''} />
                <span>{spreadsheetImporting ? 'Lendo Arquivo(s)...' : 'Importar Planilha / PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportMenu(prev => !prev)}
                disabled={spreadsheetImporting}
                className="px-1.5 bg-emerald-50 hover:bg-emerald-100 border border-l-0 border-emerald-200 text-emerald-700 rounded-r-xl transition-all"
                title="Escolher tipo específico de relatório"
              >
                <ChevronDown size={13} />
              </button>

              {showImportMenu && (
                <div
                  className="absolute right-0 top-full mt-1.5 w-72 bg-white rounded-xl shadow-xl border border-gray-200 py-1.5 z-50 text-left"
                  onMouseLeave={() => setShowImportMenu(false)}
                >
                  <div className="px-3 py-1 border-b border-gray-100 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                    3 Relatórios Suportados (PDF / XLSX)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('auto');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2 text-xs text-gray-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left"
                  >
                    <Sparkles size={14} className="text-emerald-600 flex-shrink-0" />
                    <div>
                      <div className="font-bold">✨ Auto-detectar Relatório</div>
                      <div className="text-[10px] text-gray-400">Identifica se é Folha, VA ou VT (aceita seleção múltipla)</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('extrato_mensal');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2 text-xs text-gray-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left"
                  >
                    <FileText size={14} className="text-blue-600 flex-shrink-0" />
                    <div>
                      <div className="font-bold">1. Folha de Pagamento (Extrato Mensal)</div>
                      <div className="text-[10px] text-gray-400">PDF contábil com salários, proventos, descontos e encargos</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('va');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2 text-xs text-gray-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left"
                  >
                    <Tag size={14} className="text-amber-600 flex-shrink-0" />
                    <div>
                      <div className="font-bold">2. Vale Alimentação / Refeição (VA/VR)</div>
                      <div className="text-[10px] text-gray-400">PDF de VA/VR ou Cesta Básica — preenche coluna VA</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('vt');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2 text-xs text-gray-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left"
                  >
                    <Building2 size={14} className="text-indigo-600 flex-shrink-0" />
                    <div>
                      <div className="font-bold">3. Vale Transporte (VT)</div>
                      <div className="text-[10px] text-gray-400">PDF de itinerários de ônibus — preenche coluna VT</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Baixar Modelo XLSX */}
            <button
              onClick={exportOutsourcingTemplate}
              className="p-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-500 hover:text-gray-800 rounded-xl transition-all active:scale-95"
              title="Baixar planilha modelo Excel (.xlsx) pré-formatada"
            >
              <Download size={14} />
            </button>

            {/* Exportar Relatório PDF com Filtros */}
            <button
              type="button"
              onClick={() => setIsPdfExportModalOpen(true)}
              disabled={rows.length === 0}
              title="Configurar filtros, selecionar colaboradores e exportar relatório PDF"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-black transition-all active:scale-95 shadow-sm cursor-pointer"
            >
              <FileText size={13} /> <span>Exportar PDF</span>
            </button>

            {/* Copiar resumo */}
            <button
              onClick={handleCopyReport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-600 rounded-xl text-xs font-bold transition-all active:scale-95"
            >
              <Copy size={13} /> <span className="hidden sm:inline">Copiar Resumo</span>
            </button>

            {/* Reset */}
            <button
              onClick={handleResetSettlement}
              className="p-2 bg-gray-50 hover:bg-red-50 border border-gray-200 hover:border-red-200 text-gray-400 hover:text-red-500 rounded-xl transition-all active:scale-95"
              title="Recarregar do banco (perde edições não salvas)"
            >
              <RotateCcw size={14} />
            </button>

            {/* Salvar */}
            <button
              onClick={handleSaveSettlement}
              disabled={saving}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase transition-all active:scale-95 shadow-sm disabled:opacity-60"
            >
              <Save size={14} />
              {saving ? 'Salvando...' : 'Salvar Apuração'}
            </button>

            {/* Fechar */}
            <button
              onClick={onClose}
              className="p-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-400 hover:text-gray-800 rounded-xl transition-all active:scale-95"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* ══ KPI CARDS ═══════════════════════════════════════════ */}
        <div className="px-5 sm:px-7 py-3 bg-gray-50 border-b border-gray-100 grid grid-cols-2 md:grid-cols-4 gap-3 shrink-0">
          {/* Subtotal Verbas */}
          <div className="bg-white border border-blue-100 rounded-2xl px-4 py-3 flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[10px] font-bold uppercase text-gray-400 tracking-wide block">Subtotal Geral</span>
              <span className="text-base font-black text-blue-700 block mt-0.5">{fmt(subtotal)}</span>
              <span className="text-[9px] text-gray-400">Líquido ({fmt(colTotals.valorLiquido)}) + Valores</span>
            </div>
            <DollarSign size={20} className="text-blue-200" />
          </div>

          {/* ISS / Impostos */}
          <div className="bg-white border border-amber-100 rounded-2xl px-4 py-3 flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[10px] font-bold uppercase text-gray-400 tracking-wide block">ISS / Impostos</span>
              <span className="text-base font-black text-amber-600 block mt-0.5">{fmt(calculatedTax)}</span>
              <span className="text-[9px] text-gray-400">{taxInputMode === 'rate' ? `${taxRate}%` : 'Valor fixo'}</span>
            </div>
            <Percent size={20} className="text-amber-200" />
          </div>

          {/* Total Apurado (com Taxa Admin) */}
          <div className="bg-white border border-emerald-100 rounded-2xl px-4 py-3 flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[10px] font-bold uppercase text-gray-400 tracking-wide block">Total Apurado</span>
              <span className="text-base font-black text-emerald-700 block mt-0.5">{fmt(totalApuradoBruto)}</span>
              <span className="text-[9px] text-gray-400">
                + Taxa admin ({adminFeeMode === 'rate' ? `${adminFeeRate}%` : fmt(adminFeeFixedAmount)})
              </span>
            </div>
            <Calculator size={20} className="text-emerald-200" />
          </div>

          {/* Saldo Remanescente */}
          <div className={`rounded-2xl px-4 py-3 flex items-center justify-between shadow-sm border ${
            saldoRemanescente <= 0
              ? 'bg-white border-emerald-100'
              : 'bg-white border-red-100'
          }`}>
            <div>
              <span className="text-[10px] font-bold uppercase text-gray-400 tracking-wide block">Saldo Remanescente</span>
              <span className={`text-base font-black block mt-0.5 ${saldoRemanescente <= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                {fmt(saldoRemanescente)}
              </span>
            </div>
            {saldoRemanescente <= 0
              ? <ShieldCheck size={20} className="text-emerald-300" />
              : <AlertCircle size={20} className="text-red-300 animate-pulse" />
            }
          </div>
        </div>

        {/* ══ NAVEGAÇÃO DE ABAS ══════════════════════════════════ */}
        <div className="px-5 sm:px-7 bg-white border-b border-gray-100 flex items-center gap-1 overflow-x-auto shrink-0">
          {([
            { key: 'main',       icon: Users,    label: `Contratados Terceirizados (${rows.length})` },
            { key: 'summary',    icon: Layers,   label: `Resumo por Localidade (${locationSummary.length})` },
            { key: 'settlement', icon: Landmark, label: `Apuração & Repasses (${repassLines.length})` },
            { key: 'audit',      icon: History,  label: `Auditoria & Histórico (${auditLogs.length})` }
          ] as const).map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`flex items-center gap-1.5 px-4 py-3 min-h-[44px] text-xs font-bold uppercase tracking-wider border-b-2 transition-all whitespace-nowrap ${
                activeTab === key
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-gray-400 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        {/* ══ MENSAGENS ══════════════════════════════════════════ */}
        {saveSuccessMessage && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 flex items-center gap-2 text-emerald-700 text-xs font-bold animate-in fade-in duration-150 shrink-0">
            <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
            {saveSuccessMessage}
          </div>
        )}

        {pendingRestoreReview && (
          <div className="bg-amber-50 border-b border-amber-200 px-5 sm:px-7 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-amber-900 text-xs shrink-0">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert size={15} className="text-amber-600 shrink-0" />
              <span>
                Versão restaurada em revisão na tela: <strong>{pendingRestoreReview}</strong>. Confirme o salvamento para persistir no banco.
              </span>
            </div>
            <button
              type="button"
              onClick={handleSaveSettlement}
              disabled={saving}
              className="px-3 py-1.5 min-h-[36px] bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold uppercase text-[11px] transition-all shrink-0 disabled:opacity-60"
            >
              {saving ? 'Salvando...' : 'Confirmar e Salvar no Banco'}
            </button>
          </div>
        )}

        {/* ══ CONTEÚDO PRINCIPAL ═════════════════════════════════ */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-gray-50 space-y-4">

          {/* Estado de erro */}
          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-center gap-3 text-red-700 text-xs font-bold">
              <AlertCircle size={16} className="shrink-0 text-red-400" />
              {error}
              <button onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-700"><X size={13} /></button>
            </div>
          )}

          {/* Loading */}
          {loading && (
            <div className="py-16 text-center space-y-3">
              <RefreshCw size={28} className="animate-spin text-blue-500 mx-auto" />
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Carregando dados da competência...</p>
            </div>
          )}

          {!loading && (
            <>
              {/* ══ ABA 1 — COLABORADORES ═══════════════════════════ */}
              {activeTab === 'main' && (
                <div className="space-y-3">
                  {/* Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={handleAddManualRow}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 shadow-sm"
                      >
                        <Plus size={13} /> Linha Manual
                      </button>

                      <button
                        onClick={() => spreadsheetInputRef.current?.click()}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 shadow-sm"
                      >
                        <FileSpreadsheet size={13} /> Importar XLSX / CSV
                      </button>

                      {!isAddingCol ? (
                        <button
                          onClick={() => setIsAddingCol(true)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-600 rounded-xl text-xs font-bold uppercase transition-all active:scale-95"
                        >
                          <Plus size={13} /> Adicionar Verba
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 animate-in fade-in duration-150">
                          <input
                            type="text"
                            placeholder="Nome da verba..."
                            value={newColName}
                            onChange={e => setNewColName(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleAddCustomColumn()}
                            className="bg-white border border-blue-300 rounded-xl px-3 py-1.5 text-xs text-gray-800 outline-none w-40 focus:ring-1 focus:ring-blue-100"
                            autoFocus
                          />
                          <button
                            onClick={handleAddCustomColumn}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                          >OK</button>
                          <button onClick={() => setIsAddingCol(false)} className="p-1.5 text-gray-400 hover:text-gray-700">
                            <X size={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="text-xs text-gray-500 font-semibold flex items-center gap-3">
                      <span>Líquido: <strong className="text-blue-700">{fmt(colTotals.valorLiquido)}</strong></span>
                      <span>Total Geral: <strong className="text-gray-900 font-black">{fmt(subtotal)}</strong></span>
                    </div>
                  </div>

                  {/* ── BARRA DE ROLAGEM HORIZONTAL SUPERIOR SINCRONIZADA EM TEMPO REAL ── */}
                  {/* O div interno (phantomRef) tem sua largura definida diretamente pelo ResizeObserver */}
                  <div
                    ref={topScrollRef}
                    onScroll={handleTopScroll}
                    className="w-full overflow-x-auto bg-gray-100/90 border border-gray-200 rounded-xl shadow-inner cursor-pointer"
                    style={{ height: '14px' }}
                    title="Barra de rolagem superior sincronizada"
                  >
                    <div ref={phantomRef} style={{ height: '1px', minWidth: '100%' }} />
                  </div>

                  {/* ── TABELA PRINCIPAL COM COLUNAS FIXAS À ESQUERDA ── */}
                  <div
                    ref={tableScrollRef}
                    onScroll={handleTableScroll}
                    className="bg-white border border-gray-100 rounded-2xl overflow-x-auto shadow-sm relative"
                  >
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-100 text-[10px] font-black uppercase tracking-wider text-gray-400">
                          {/* 1. Colaborador (FIXO) */}
                          <th className="py-3 px-3 min-w-[190px] w-[190px] sticky left-0 bg-gray-50 z-30">
                            Contratado
                          </th>
                          {/* 2. Localidade (FIXO) */}
                          <th className="py-3 px-3 min-w-[140px] w-[140px] sticky left-[190px] bg-gray-50 z-30">
                            Localidade
                          </th>
                          {/* 3. Valor Bruto (FIXO com borda divisória) */}
                          <th className="py-3 px-2 text-right min-w-[115px] w-[115px] sticky left-[330px] bg-blue-50/90 text-blue-700 z-30 border-r border-gray-200 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.06)]">
                            Valor Bruto
                          </th>

                          {/* Demais colunas que rolam livremente */}
                          <th className="py-3 px-2 text-right min-w-[95px] bg-red-50 text-red-700">Desconto (-)</th>
                          <th className="py-3 px-2 text-right min-w-[115px] bg-blue-100/60 text-blue-800 font-black">Valor Líquido</th>
                          <th className="py-3 px-2 min-w-[75px] text-center">Tipo</th>
                          <th className="py-3 px-2 text-right min-w-[95px]">Adiantamento</th>
                          <th className="py-3 px-2 text-right min-w-[95px]">Bônus</th>
                          <th className="py-3 px-2 text-right min-w-[85px] bg-green-50 text-green-700">VR</th>
                          <th className="py-3 px-2 text-right min-w-[85px] bg-green-50 text-green-700">VT</th>
                          <th className="py-3 px-2 text-right min-w-[85px]">Seguro</th>
                          <th className="py-3 px-2 text-right min-w-[85px] bg-orange-50 text-orange-700">FGTS</th>
                          <th className="py-3 px-2 text-right min-w-[85px] bg-orange-50 text-orange-700">GPS</th>
                          <th className="py-3 px-2 text-right min-w-[85px] bg-purple-50 text-purple-700">13º Sal.</th>
                          <th className="py-3 px-2 text-right min-w-[85px] bg-purple-50 text-purple-700">Férias</th>
                          <th className="py-3 px-2 text-right min-w-[85px]">Outros</th>
                          <th className="py-3 px-2 text-right min-w-[95px] bg-indigo-50 text-indigo-700">Emprést.</th>
                          {/* Colunas customizadas */}
                          {customColumns.map(col => (
                            <th key={col.id} className="py-3 px-2 text-right min-w-[95px] bg-gray-50">
                              <div className="flex items-center justify-end gap-1">
                                <span>{col.label}</span>
                                <button
                                  onClick={() => handleRemoveCustomColumn(col.id)}
                                  className="text-gray-300 hover:text-red-400 p-0.5"
                                  title="Remover verba"
                                >
                                  <X size={10} />
                                </button>
                              </div>
                            </th>
                          ))}
                          <th className="py-3 px-3 text-right min-w-[125px] font-black text-gray-800 bg-white">Total</th>
                          <th className="py-3 px-2 w-8 text-center"></th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-gray-50">
                        {rows.length === 0 ? (
                          <tr>
                            <td colSpan={22} className="py-16 text-center text-gray-400 font-medium">
                              Nenhum contratado terceirizado encontrado para esta competência.{' '}
                              <button onClick={handleAddManualRow} className="text-blue-500 underline mr-2">
                                Adicionar linha manual
                              </button>
                              ou{' '}
                              <button onClick={() => spreadsheetInputRef.current?.click()} className="text-emerald-600 underline font-bold">
                                importar planilha Excel / CSV
                              </button>.
                            </td>
                          </tr>
                        ) : rows.map(row => {
                          const rTotal = rowTotalMap.get(row.id) || 0;
                          return (
                            <tr key={row.id} className="hover:bg-blue-50/30 transition-colors">
                              {/* 1. Nome (FIXO) */}
                              <td className="py-2 px-3 sticky left-0 min-w-[190px] w-[190px] bg-white hover:bg-blue-50/30 z-20">
                                {row.isManual ? (
                                  <input
                                    type="text"
                                    value={row.name}
                                    onChange={e => handleRowChange(row.id, 'name', e.target.value)}
                                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs font-bold text-gray-800 outline-none focus:border-blue-400"
                                  />
                                ) : (
                                  <span className="font-semibold text-gray-800 block truncate" title={row.name}>{row.name}</span>
                                )}
                              </td>

                              {/* 2. Localidade (FIXO) */}
                              <td className="py-2 px-3 sticky left-[190px] min-w-[140px] w-[140px] bg-white hover:bg-blue-50/30 z-20">
                                <input
                                  type="text"
                                  value={row.location}
                                  onChange={e => handleRowChange(row.id, 'location', e.target.value)}
                                  className="w-full bg-gray-50 border border-gray-100 rounded-lg px-2 py-1 text-xs text-gray-600 outline-none focus:border-blue-300"
                                />
                              </td>

                              {/* 3. Valor Bruto (FIXO com borda divisória) */}
                              <td className="py-2 px-2 text-right sticky left-[330px] min-w-[115px] w-[115px] bg-blue-50/70 hover:bg-blue-50 z-20 border-r border-gray-200 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.06)]">
                                <DecimalInput
                                  value={row.valorBruto}
                                  onChange={v => handleRowChange(row.id, 'valorBruto', v)}
                                  width="w-24"
                                  className="font-bold text-blue-800"
                                />
                              </td>

                              {/* Desconto (-) */}
                              <td className="py-2 px-2 text-right bg-red-50/40">
                                <DecimalInput
                                  value={row.valorDesconto}
                                  onChange={v => handleRowChange(row.id, 'valorDesconto', v)}
                                  width="w-20"
                                  className="text-red-700"
                                />
                              </td>

                              {/* Valor Líquido (Auto Calculado: Bruto - Desconto) */}
                              <td className="py-2 px-2 text-right bg-blue-100/40">
                                <span className="text-xs font-black text-blue-900 px-2 py-1 bg-white/90 border border-blue-200 rounded-lg inline-block w-24 text-right">
                                  {fmt(row.valorLiquido)}
                                </span>
                              </td>

                              {/* Tipo */}
                              <td className="py-2 px-2 text-center">
                                <select
                                  value={row.employeeType}
                                  onChange={e => handleRowChange(row.id, 'employeeType', e.target.value as EmployeeType)}
                                  className="bg-transparent text-[10px] font-bold outline-none cursor-pointer text-center"
                                  title="Tipo de vínculo"
                                >
                                  {(Object.keys(EMPLOYEE_TYPE_CONFIG) as EmployeeType[]).map(t => (
                                    <option key={t} value={t}>{EMPLOYEE_TYPE_CONFIG[t].label}</option>
                                  ))}
                                </select>
                              </td>

                              {/* Adiantamento */}
                              <td className="py-2 px-2 text-right">
                                <DecimalInput value={row.valorAjudaCusto} onChange={v => handleRowChange(row.id, 'valorAjudaCusto', v)} width="w-20" />
                              </td>
                              {/* Bônus */}
                              <td className="py-2 px-2 text-right">
                                <DecimalInput value={row.valorBonus} onChange={v => handleRowChange(row.id, 'valorBonus', v)} width="w-20" />
                              </td>
                              {/* VR */}
                              <td className="py-2 px-2 text-right bg-green-50/40">
                                <DecimalInput value={row.valorVR} onChange={v => handleRowChange(row.id, 'valorVR', v)} width="w-20" />
                              </td>
                              {/* VT */}
                              <td className="py-2 px-2 text-right bg-green-50/40">
                                <DecimalInput value={row.valorVT} onChange={v => handleRowChange(row.id, 'valorVT', v)} width="w-20" />
                              </td>
                              {/* Seguro */}
                              <td className="py-2 px-2 text-right">
                                <DecimalInput value={row.valorSeguro} onChange={v => handleRowChange(row.id, 'valorSeguro', v)} width="w-20" />
                              </td>
                              {/* FGTS */}
                              <td className="py-2 px-2 text-right bg-orange-50/40">
                                <DecimalInput value={row.valorFGTS} onChange={v => handleRowChange(row.id, 'valorFGTS', v)} width="w-20" />
                              </td>
                              {/* GPS */}
                              <td className="py-2 px-2 text-right bg-orange-50/40">
                                <DecimalInput value={row.valorGPS} onChange={v => handleRowChange(row.id, 'valorGPS', v)} width="w-20" />
                              </td>
                              {/* 13º */}
                              <td className="py-2 px-2 text-right bg-purple-50/40">
                                <DecimalInput value={row.valorDecTerceiro} onChange={v => handleRowChange(row.id, 'valorDecTerceiro', v)} width="w-20" />
                              </td>
                              {/* Férias */}
                              <td className="py-2 px-2 text-right bg-purple-50/40">
                                <DecimalInput value={row.valorFerias} onChange={v => handleRowChange(row.id, 'valorFerias', v)} width="w-20" />
                              </td>
                              {/* Outros */}
                              <td className="py-2 px-2 text-right">
                                <DecimalInput value={row.valorOutros} onChange={v => handleRowChange(row.id, 'valorOutros', v)} width="w-20" />
                              </td>
                              {/* Empréstimos */}
                              <td className="py-2 px-2 text-right bg-indigo-50/40">
                                <DecimalInput value={row.valorEmprestimo} onChange={v => handleRowChange(row.id, 'valorEmprestimo', v)} width="w-20" />
                              </td>
                              {/* Custom */}
                              {customColumns.map(col => (
                                <td key={col.id} className="py-2 px-2 text-right bg-gray-50/60">
                                  <DecimalInput
                                    value={row.customValues?.[col.id] || 0}
                                    onChange={v => handleCustomValueChange(row.id, col.id, v)}
                                    width="w-20"
                                  />
                                </td>
                              ))}
                              {/* Total (Líquido + Demais Colunas) */}
                              <td className="py-2 px-3 text-right font-black text-emerald-700">
                                {fmt(rTotal)}
                              </td>
                              {/* Ações */}
                              <td className="py-2 px-2 text-center">
                                <button
                                  onClick={() => handleRemoveRow(row.id)}
                                  className="text-gray-300 hover:text-red-400 p-1 transition-colors"
                                  title="Remover linha"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>

                      {/* Footer com totais */}
                      <tfoot>
                        <tr className="bg-blue-600 text-white text-[10px] font-black uppercase tracking-wider border-t-2 border-blue-500">
                          {/* Colunas fixas no rodapé */}
                          <td className="py-3 px-3 sticky left-0 min-w-[190px] w-[190px] bg-blue-600 z-30">
                            TOTAIS ({rows.length})
                          </td>
                          <td className="py-3 px-3 sticky left-[190px] min-w-[140px] w-[140px] bg-blue-600 z-30">
                            —
                          </td>
                          <td className="py-3 px-2 text-right sticky left-[330px] min-w-[115px] w-[115px] bg-blue-700 z-30 border-r border-blue-500 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.15)]">
                            {fmt(colTotals.valorBruto)}
                          </td>

                          {/* Demais totais */}
                          <td className="py-3 px-2 text-right bg-blue-700/80">{fmt(colTotals.valorDesconto)}</td>
                          <td className="py-3 px-2 text-right bg-blue-800 font-black">{fmt(colTotals.valorLiquido)}</td>
                          <td className="py-3 px-2 text-center">—</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorAjudaCusto)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorBonus)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorVR)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorVT)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorSeguro)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorFGTS)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorGPS)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorDecTerceiro)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorFerias)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorOutros)}</td>
                          <td className="py-3 px-2 text-right">{fmt(colTotals.valorEmprestimo)}</td>
                          {customColumns.map(col => (
                            <td key={col.id} className="py-3 px-2 text-right">
                              {fmt(colTotals.custom[col.id] || 0)}
                            </td>
                          ))}
                          <td className="py-3 px-3 text-right text-base font-black">{fmt(subtotal)}</td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* ══ ABA 2 — RESUMO POR LOCALIDADE ══════════════════ */}
              {activeTab === 'summary' && (
                <div className="space-y-4">
                  {/* Header da aba */}
                  <div className="bg-white border border-emerald-100 rounded-2xl p-4 flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 size={22} className="text-emerald-500 shrink-0" />
                      <div>
                        <h3 className="text-xs font-black text-gray-800 uppercase tracking-wider">Duplo Check por Localidade</h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Consolidação por local de atendimento. O total valida o valor da apuração principal.
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] font-bold text-gray-400 uppercase block">Total Validado</span>
                      <span className="text-lg font-black text-emerald-700">{fmt(subtotal)}</span>
                    </div>
                  </div>

                  {/* Cards por localidade */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {locationSummary.length === 0 ? (
                      <div className="col-span-2 py-12 text-center text-gray-400">Sem dados de localidade disponíveis.</div>
                    ) : locationSummary.map((ls, idx) => {
                      const pct = subtotal > 0 ? (ls.total / subtotal) * 100 : 0;
                      const colorAccents = ['border-blue-400', 'border-emerald-400', 'border-orange-400', 'border-purple-400', 'border-pink-400'];
                      const accent = colorAccents[idx % colorAccents.length];
                      return (
                        <div key={ls.location} className={`bg-white border border-gray-100 rounded-2xl p-4 shadow-sm border-l-4 ${accent}`}>
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                              <MapPin size={14} className="text-gray-400" />
                              <span className="font-black text-gray-800 text-sm">{ls.location}</span>
                              <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full font-bold">
                                {ls.count} colab.
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-base font-black text-gray-900">{fmt(ls.total)}</span>
                              <span className="text-[10px] text-gray-400 block">{pct.toFixed(1)}% do total</span>
                            </div>
                          </div>

                          {/* Barra proporcional */}
                          <div className="h-1.5 bg-gray-100 rounded-full mb-3 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-blue-400 to-emerald-400 rounded-full transition-all"
                              style={{ width: `${Math.min(pct, 100)}%` }}
                            />
                          </div>

                          {/* Detalhamento de verbas com 2 casas decimais */}
                          <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                            {[
                              { label: 'Bruto', value: ls.valorBruto, color: 'text-blue-700' },
                              { label: 'Líquido', value: ls.valorLiquido, color: 'text-blue-900 font-black' },
                              { label: 'Adit.', value: ls.valorAjudaCusto, color: 'text-gray-700' },
                              { label: 'VR', value: ls.valorVR, color: 'text-green-700' },
                              { label: 'VT', value: ls.valorVT, color: 'text-green-700' },
                              { label: 'FGTS', value: ls.valorFGTS, color: 'text-orange-700' },
                              { label: 'GPS', value: ls.valorGPS, color: 'text-orange-700' },
                              { label: '13º', value: ls.valorDecTerceiro, color: 'text-purple-700' },
                            ].map(({ label, value, color }) => (
                              value > 0 && (
                                <div key={label} className="bg-gray-50 rounded-lg p-1.5 text-center">
                                  <span className="text-gray-400 block">{label}</span>
                                  <span className={`font-bold ${color} block`}>
                                    {fmt(value)}
                                  </span>
                                </div>
                              )
                            ))}
                          </div>

                          {/* Badge duplo check */}
                          <div className="mt-3 flex justify-end">
                            <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                              <CheckCircle2 size={10} /> Duplo Check ✓
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Tabela consolidada */}
                  <div className="bg-white border border-gray-100 rounded-2xl overflow-x-auto shadow-sm">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-100 text-[10px] font-black uppercase tracking-wider text-gray-400">
                          <th className="py-3 px-4">Localidade</th>
                          <th className="py-3 px-3 text-center">Contratados</th>
                          <th className="py-3 px-3 text-right">Valor Bruto</th>
                          <th className="py-3 px-3 text-right">Descontos</th>
                          <th className="py-3 px-3 text-right">Valor Líquido</th>
                          <th className="py-3 px-3 text-right">Benefícios</th>
                          <th className="py-3 px-3 text-right">Encargos</th>
                          <th className="py-3 px-3 text-right">Provisões</th>
                          <th className="py-3 px-3 text-right">Empréstimos</th>
                          <th className="py-3 px-4 text-right font-black text-gray-800">Total Localidade</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {locationSummary.map((ls, idx) => (
                          <tr key={idx} className="hover:bg-gray-50 transition-colors">
                            <td className="py-3 px-4 font-bold text-gray-800 flex items-center gap-1.5">
                              <Building2 size={12} className="text-gray-400 shrink-0" />
                              {ls.location}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                {ls.count} pss
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right text-blue-700 font-semibold">{fmt(ls.valorBruto || 0)}</td>
                            <td className="py-3 px-3 text-right text-red-600 font-semibold">{fmt(ls.valorDesconto || 0)}</td>
                            <td className="py-3 px-3 text-right text-blue-900 font-black">{fmt(ls.valorLiquido || 0)}</td>
                            <td className="py-3 px-3 text-right text-green-700 font-semibold">
                              {fmt((ls.valorVR || 0) + (ls.valorVT || 0) + (ls.valorSeguro || 0))}
                            </td>
                            <td className="py-3 px-3 text-right text-orange-700 font-semibold">
                              {fmt((ls.valorFGTS || 0) + (ls.valorGPS || 0))}
                            </td>
                            <td className="py-3 px-3 text-right text-purple-700 font-semibold">
                              {fmt((ls.valorDecTerceiro || 0) + (ls.valorFerias || 0))}
                            </td>
                            <td className="py-3 px-3 text-right text-indigo-700 font-semibold">{fmt(ls.valorEmprestimo || 0)}</td>
                            <td className="py-3 px-4 text-right font-black text-emerald-700 text-sm">{fmt(ls.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-blue-600 text-white text-[10px] font-black uppercase">
                          <td className="py-3 px-4">TOTAL CONSOLIDADO</td>
                          <td className="py-3 px-3 text-center">{rows.length}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorBruto)}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorDesconto)}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorLiquido)}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorVR + colTotals.valorVT + colTotals.valorSeguro)}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorFGTS + colTotals.valorGPS)}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorDecTerceiro + colTotals.valorFerias)}</td>
                          <td className="py-3 px-3 text-right">{fmt(colTotals.valorEmprestimo)}</td>
                          <td className="py-3 px-4 text-right text-base font-black">{fmt(subtotal)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* ══ ABA 3 — APURAÇÃO & REPASSES ═════════════════════ */}
              {activeTab === 'settlement' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                    {/* Configurações de encargos & taxas */}
                    <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm space-y-4">
                      <h3 className="text-xs font-black text-gray-700 uppercase tracking-wider flex items-center gap-2">
                        <Percent size={14} className="text-blue-500" /> Configurações de Encargos & Taxas
                      </h3>

                      <div className="space-y-3">
                        {/* ISS */}
                        <div className="flex items-center justify-between gap-4 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
                          <div>
                            <span className="text-[10px] font-bold uppercase text-amber-700 tracking-wider block">ISS / Impostos</span>
                            <div className="flex items-center gap-2 mt-1">
                              <button
                                onClick={() => setTaxInputMode(prev => prev === 'rate' ? 'amount' : 'rate')}
                                className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200 hover:bg-amber-200 transition-all"
                              >
                                {taxInputMode === 'rate' ? '% Alíquota' : 'R$ Fixo'}
                              </button>
                              {taxInputMode === 'rate' ? (
                                <div className="flex items-center gap-1">
                                  <DecimalInput
                                    value={taxRate}
                                    onChange={v => setTaxRate(v)}
                                    width="w-20"
                                    className="border-amber-200 font-bold"
                                  />
                                  <span className="text-xs font-bold text-amber-600">%</span>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-bold text-amber-600">R$</span>
                                  <DecimalInput
                                    value={taxFixedAmount}
                                    onChange={v => setTaxFixedAmount(v)}
                                    width="w-28"
                                    className="border-amber-200 font-bold"
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-amber-600 block">Total ISS</span>
                            <span className="text-sm font-black text-amber-700">{fmt(calculatedTax)}</span>
                          </div>
                        </div>

                        {/* Taxa Administrativa (Opção % ou Valor Fixo R$) */}
                        <div className="flex items-center justify-between gap-4 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3">
                          <div>
                            <span className="text-[10px] font-bold uppercase text-blue-700 tracking-wider block">Taxa Administrativa</span>
                            <div className="flex items-center gap-2 mt-1">
                              <button
                                onClick={() => setAdminFeeMode(prev => prev === 'rate' ? 'amount' : 'rate')}
                                className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-blue-100 text-blue-700 border border-blue-200 hover:bg-blue-200 transition-all"
                              >
                                {adminFeeMode === 'rate' ? '% Alíquota' : 'R$ Fixo'}
                              </button>
                              {adminFeeMode === 'rate' ? (
                                <div className="flex items-center gap-1">
                                  <DecimalInput
                                    value={adminFeeRate}
                                    onChange={v => setAdminFeeRate(v)}
                                    width="w-20"
                                    className="border-blue-200 font-bold"
                                  />
                                  <span className="text-xs font-bold text-blue-600">%</span>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-bold text-blue-600">R$</span>
                                  <DecimalInput
                                    value={adminFeeFixedAmount}
                                    onChange={v => setAdminFeeFixedAmount(v)}
                                    width="w-28"
                                    className="border-blue-200 font-bold"
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-blue-600 block">Total Admin</span>
                            <span className="text-sm font-black text-blue-700">{fmt(calculatedAdminFee)}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Resumo financeiro */}
                    <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm space-y-3">
                      <h3 className="text-xs font-black text-gray-700 uppercase tracking-wider flex items-center gap-2">
                        <Calculator size={14} className="text-emerald-500" /> Resumo Financeiro
                      </h3>

                      <div className="space-y-2 text-xs">
                        {[
                          { label: 'Valor Bruto Total', value: colTotals.valorBruto, color: 'text-gray-700' },
                          { label: 'Descontos de Folha (-)', value: colTotals.valorDesconto, color: 'text-red-600' },
                          { label: 'Valor Líquido', value: colTotals.valorLiquido, color: 'text-blue-800 font-bold' },
                          { label: 'Subtotal Geral (Líquido + Valores)', value: subtotal, color: 'text-gray-900 font-bold' },
                          { label: `ISS / Impostos (${taxInputMode === 'rate' ? `${taxRate.toFixed(2)}%` : 'Fixo'})`, value: calculatedTax, color: 'text-amber-600' },
                          { label: `Taxa Administrativa (${adminFeeMode === 'rate' ? `${adminFeeRate.toFixed(2)}%` : fmt(adminFeeFixedAmount)})`, value: calculatedAdminFee, color: 'text-blue-600' },
                        ].map(({ label, value, color }) => (
                          <div key={label} className="flex items-center justify-between py-1.5 border-b border-gray-50">
                            <span className="text-gray-500 font-medium">{label}</span>
                            <span className={`font-bold ${color}`}>{fmt(value)}</span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between py-2 bg-emerald-50 border border-emerald-100 rounded-xl px-3 mt-2">
                          <span className="font-black text-emerald-800 uppercase tracking-wider">TOTAL APURADO</span>
                          <span className="text-lg font-black text-emerald-700">{fmt(totalApuradoBruto)}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tabela de repasses */}
                  <div className="bg-white border border-gray-100 rounded-2xl p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black text-gray-700 uppercase tracking-wider flex items-center gap-2">
                        <Landmark size={14} className="text-blue-500" /> Repasses Efetuados
                      </h3>
                      <button
                        onClick={handleAddRepassLine}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95"
                      >
                        <Plus size={13} /> Novo Repasse
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-gray-100">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-gray-50 border-b border-gray-100 text-[10px] font-black uppercase tracking-wider text-gray-400">
                            <th className="py-3 px-4 min-w-[140px]">Data do Repasse</th>
                            <th className="py-3 px-4 min-w-[160px]">Banco de Origem</th>
                            <th className="py-3 px-4 min-w-[220px]">Observações / Ref.</th>
                            <th className="py-3 px-4 text-right min-w-[140px]">Valor (R$)</th>
                            <th className="py-3 px-2 w-8"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {repassLines.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-gray-400">
                                Nenhum repasse inserido. Clique em "Novo Repasse" para registrar pagamentos.
                              </td>
                            </tr>
                          ) : repassLines.map(line => (
                            <tr key={line.id} className="hover:bg-gray-50 transition-colors">
                              <td className="py-2.5 px-4">
                                <input
                                  type="date"
                                  value={line.date}
                                  onChange={e => handleRepassLineChange(line.id, 'date', e.target.value)}
                                  className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs text-gray-800 outline-none focus:border-blue-400"
                                />
                              </td>
                              <td className="py-2.5 px-4">
                                <select
                                  value={line.bank}
                                  onChange={e => handleRepassLineChange(line.id, 'bank', e.target.value)}
                                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs font-bold text-gray-800 outline-none focus:border-blue-400"
                                >
                                  {BANK_OPTIONS.map(b => <option key={b} value={b}>{b}</option>)}
                                </select>
                              </td>
                              <td className="py-2.5 px-4">
                                <input
                                  type="text"
                                  placeholder="Ex: Adiantamento, Parcela 1/2..."
                                  value={line.notes}
                                  onChange={e => handleRepassLineChange(line.id, 'notes', e.target.value)}
                                  className="w-full bg-gray-50 border border-gray-100 rounded-lg px-2 py-1 text-xs text-gray-700 outline-none focus:border-blue-400"
                                />
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <DecimalInput
                                  value={line.amount}
                                  onChange={v => handleRepassLineChange(line.id, 'amount', v)}
                                  width="w-32"
                                  className="font-bold text-emerald-700"
                                />
                              </td>
                              <td className="py-2.5 px-2 text-center">
                                <button
                                  onClick={() => handleRemoveRepassLine(line.id)}
                                  className="text-gray-300 hover:text-red-400 p-1 transition-colors"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-blue-50 border-t-2 border-blue-100 text-xs font-black">
                            <td colSpan={3} className="py-3 px-4 uppercase tracking-wider text-blue-700">
                              Total de Repasses Efetuados ({repassLines.length})
                            </td>
                            <td className="py-3 px-4 text-right text-blue-700 text-sm font-black">{fmt(totalRepassado)}</td>
                            <td></td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Ação rápida no rodapé para listas longas */}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={handleAddRepassLine}
                        className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all active:scale-95"
                      >
                        <Plus size={15} />
                        <span>+ Novo Repasse</span>
                      </button>

                      <span className="text-xs text-gray-500 font-medium">
                        {repassLines.length} {repassLines.length === 1 ? 'repasse cadastrado' : 'repasses cadastrados'}
                      </span>
                    </div>
                  </div>

                  {/* Card saldo final */}
                  <div className={`p-6 rounded-3xl border flex flex-col md:flex-row items-center justify-between gap-5 shadow-sm transition-colors ${
                    saldoRemanescente <= 0
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-red-50 border-red-200'
                  }`}>
                    <div className="flex items-center gap-3">
                      {saldoRemanescente <= 0
                        ? <CheckCircle2 className="text-emerald-500 shrink-0" size={24} />
                        : <AlertCircle className="text-red-400 shrink-0" size={24} />
                      }
                      <div>
                        <h4 className={`text-xs font-black uppercase tracking-wider ${
                          saldoRemanescente <= 0 ? 'text-emerald-800' : 'text-red-700'
                        }`}>
                          {saldoRemanescente <= 0
                            ? 'Apuração Quitada — Sem Pendências'
                            : 'Apuração com Saldo Devedor Pendente'
                          }
                        </h4>
                        <p className={`text-xs mt-0.5 ${saldoRemanescente <= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                          {saldoRemanescente <= 0
                            ? 'Todos os repasses cobrem integralmente o Total Apurado.'
                            : `Resta repassar ${fmt(saldoRemanescente)} para quitar a competência ${competencia}.`
                          }
                        </p>
                      </div>
                    </div>
                    <div className="text-center shrink-0">
                      <span className={`text-[10px] font-bold uppercase tracking-widest block ${
                        saldoRemanescente <= 0 ? 'text-emerald-600' : 'text-red-500'
                      }`}>Saldo Remanescente</span>
                      <span className={`text-3xl font-black block mt-0.5 ${
                        saldoRemanescente <= 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}>
                        {fmt(saldoRemanescente)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* ══ ABA 4 — AUDITORIA DE LOG & SNAPSHOTS ══════════════ */}
              {activeTab === 'audit' && (
                <div className="space-y-5">
                  {/* Card de Identificação do Operador & Persistência Relacional */}
                  <div className="bg-white border border-blue-100 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <UserCheck size={19} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            Operador da Sessão
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Tabela Relacional audit_logs Ativa
                          </span>
                          {currentActor?.source === 'supabase_auth' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                              Auth Supabase (auth.uid)
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-sm font-black text-gray-900 truncate">
                            {currentActor?.userName || 'Carregando operador...'}
                          </span>
                          {currentActor?.userEmail && (
                            <span className="text-xs text-gray-500 truncate">({currentActor.userEmail})</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isEditingOperator ? (
                        <button
                          type="button"
                          onClick={() => setIsEditingOperator(true)}
                          className="px-3 py-2 min-h-[40px] bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 rounded-xl text-xs font-bold transition-all"
                        >
                          Definir Operador Local
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                          <input
                            type="text"
                            value={operatorDraft}
                            onChange={e => setOperatorDraft(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleSaveOperatorName()}
                            placeholder="Nome do operador..."
                            aria-label="Nome do operador"
                            className="bg-gray-50 border border-blue-300 rounded-xl px-3 py-2 min-h-[40px] text-xs text-gray-800 outline-none focus:ring-1 focus:ring-blue-200 flex-1 sm:w-48"
                          />
                          <button
                            type="button"
                            onClick={handleSaveOperatorName}
                            className="px-3 py-2 min-h-[40px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                          >
                            Aplicar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingOperator(false);
                              setOperatorDraft(OutsourcingAuditService.getOperatorOverride());
                            }}
                            className="px-2.5 py-2 min-h-[40px] bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl text-xs font-bold"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Resumo de Integridade & Proteção Cloud */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="bg-white border border-emerald-100 rounded-2xl p-4 shadow-sm flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <ShieldCheck size={18} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                          Proteção Anti-Sobrescrita
                        </span>
                        <span className="text-sm font-black text-emerald-700 block mt-0.5">
                          Trava de Competência Ativa
                        </span>
                        <p className="text-[11px] text-gray-500 mt-1">
                          Relatórios VA/VT não alternam a competência {cleanActiveComp} e todo salvamento gera snapshot prévio.
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-blue-100 rounded-2xl p-4 shadow-sm flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <Database size={18} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                          Snapshots ({cleanActiveComp})
                        </span>
                        <span className="text-sm font-black text-blue-700 block mt-0.5">
                          {competenceSnapshots.length} {competenceSnapshots.length === 1 ? 'versão salva' : 'versões salvas'}
                        </span>
                        <p className="text-[11px] text-gray-500 mt-1">
                          {savedTimestamp
                            ? `Último save: ${new Date(savedTimestamp).toLocaleString('pt-BR')}`
                            : 'Nenhum salvamento registrado na nuvem ainda.'}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-amber-100 rounded-2xl p-4 shadow-sm flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <History size={18} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                          Trilha de Auditoria
                        </span>
                        <span className="text-sm font-black text-gray-900 block mt-0.5">
                          {auditLogs.length} {auditLogs.length === 1 ? 'evento registrado' : 'eventos registrados'}
                        </span>
                        <p className="text-[11px] text-gray-500 mt-1">
                          Rastreamento relacional de importações, salvamentos, restaurações e usuário responsável.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Versões Salvas (Snapshots de Segurança) */}
                  <div className="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
                      <div>
                        <h3 className="text-xs font-black text-gray-800 uppercase tracking-wider flex items-center gap-2">
                          <RotateCcw size={14} className="text-blue-600" />
                          Versões Salvas — Snapshots de Segurança ({cleanActiveComp})
                        </h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Restaure em 1 clique qualquer versão anterior preservada antes de alterações ou importações.
                        </p>
                      </div>
                      <span className="text-[11px] font-bold text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full self-start sm:self-auto">
                        {competenceSnapshots.length} / 10 slots
                      </span>
                    </div>

                    {competenceSnapshots.length === 0 ? (
                      <div className="py-10 text-center text-xs text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                        Nenhum snapshot anterior salvo para a competência {cleanActiveComp}. Ao salvar alterações futuras, versões anteriores aparecerão aqui.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {competenceSnapshots.map((snap, idx) => (
                          <div
                            key={snap.id}
                            className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                              idx === 0
                                ? 'bg-blue-50/30 border-blue-200'
                                : 'bg-gray-50/50 border-gray-200'
                            }`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-black text-gray-900">{snap.label}</span>
                                <span className="text-[10px] font-bold text-gray-500 flex items-center gap-1 bg-white px-2 py-0.5 rounded-full border border-gray-200">
                                  <Clock size={10} />
                                  {new Date(snap.created_at).toLocaleString('pt-BR')}
                                </span>
                              </div>
                              <p className="text-[11px] text-gray-500">{snap.reason}</p>
                              {snap.actor?.userName && (
                                <div className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
                                  <UserCheck size={10} />
                                  <span>{snap.actor.userName}</span>
                                </div>
                              )}

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                                <div className="bg-white rounded-xl p-2 border border-gray-100">
                                  <span className="text-[9px] uppercase font-bold text-gray-400 block">Contratados</span>
                                  <span className="text-xs font-black text-gray-800">{snap.metrics?.rowsCount ?? 0}</span>
                                </div>
                                <div className="bg-white rounded-xl p-2 border border-gray-100">
                                  <span className="text-[9px] uppercase font-bold text-gray-400 block">Bruto / Líq.</span>
                                  <span className="text-[11px] font-bold text-blue-700 block">{fmt(snap.metrics?.valorBruto ?? 0)}</span>
                                </div>
                                <div className="bg-white rounded-xl p-2 border border-gray-100">
                                  <span className="text-[9px] uppercase font-bold text-gray-400 block">VA + VT</span>
                                  <span className="text-[11px] font-bold text-emerald-700 block">
                                    {fmt((snap.metrics?.valorVR ?? 0) + (snap.metrics?.valorVT ?? 0))}
                                  </span>
                                </div>
                                <div className="bg-white rounded-xl p-2 border border-gray-100">
                                  <span className="text-[9px] uppercase font-bold text-gray-400 block">Repassado</span>
                                  <span className="text-[11px] font-bold text-gray-900 block">{fmt(snap.metrics?.totalRepassado ?? 0)}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-gray-100">
                              <span className="text-[11px] text-gray-500 font-semibold">
                                Total Apurado: <strong className="text-gray-900">{fmt(snap.metrics?.totalApuradoBruto ?? 0)}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRestoreSnapshot(snap)}
                                className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95"
                              >
                                <RotateCcw size={13} />
                                <span>Restaurar Versão</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Trilha de Auditoria de Log */}
                  <div className="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                      <div>
                        <h3 className="text-xs font-black text-gray-800 uppercase tracking-wider flex items-center gap-2">
                          <FileText size={14} className="text-emerald-600" />
                          Log de Auditoria & Operações
                        </h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Histórico relacional imutável de importações, salvamentos, restaurações e detecções de inconsistência.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setAuditFilterScope('current')}
                            className={`px-3 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold transition-all ${
                              auditFilterScope === 'current'
                                ? 'bg-white text-blue-700 shadow-sm'
                                : 'text-gray-500 hover:text-gray-800'
                            }`}
                          >
                            Competência {cleanActiveComp}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAuditFilterScope('all')}
                            className={`px-3 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold transition-all ${
                              auditFilterScope === 'all'
                                ? 'bg-white text-blue-700 shadow-sm'
                                : 'text-gray-500 hover:text-gray-800'
                            }`}
                          >
                            Todas ({auditLogs.length})
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            OutsourcingAuditService.exportAuditLogsToCsv(
                              filteredAuditLogs,
                              auditFilterScope === 'current' ? cleanActiveComp : 'todas'
                            )
                          }
                          disabled={filteredAuditLogs.length === 0}
                          className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50"
                        >
                          <Download size={13} />
                          <span>Exportar CSV ({filteredAuditLogs.length})</span>
                        </button>
                      </div>
                    </div>

                    {/* Filtros por Tipo de Operação + Busca */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {([
                          { key: 'ALL', label: 'Todos' },
                          { key: 'SAVE', label: 'Salvamentos' },
                          { key: 'IMPORT', label: 'Importações' },
                          { key: 'RESTORE', label: 'Restaurações' },
                          { key: 'INCIDENT', label: 'Incidentes' },
                        ] as const).map(opt => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setAuditActionFilter(opt.key)}
                            className={`px-3 py-1.5 min-h-[36px] rounded-xl text-[11px] font-bold border transition-all ${
                              auditActionFilter === opt.key
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-white text-gray-500 border-gray-200 hover:text-gray-800 hover:bg-gray-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="relative w-full md:w-72">
                        <Search size={14} className="text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={auditSearchTerm}
                          onChange={e => setAuditSearchTerm(e.target.value)}
                          placeholder="Buscar por resumo, competência ou usuário..."
                          aria-label="Buscar nos logs de auditoria"
                          className="w-full pl-9 pr-3 py-2 min-h-[40px] text-xs bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-100"
                        />
                      </div>
                    </div>

                    {filteredAuditLogs.length === 0 ? (
                      <div className="py-10 text-center text-xs text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                        Nenhum evento de auditoria registrado para este filtro.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {filteredAuditLogs.map(entry => {
                          const badge = AUDIT_ACTION_BADGE[entry.action] || {
                            label: entry.action,
                            cls: 'bg-gray-100 text-gray-700 border-gray-200'
                          };
                          return (
                            <div
                              key={entry.id}
                              className="p-3.5 sm:p-4 rounded-2xl border border-gray-100 bg-gray-50/40 hover:bg-gray-50 transition-colors space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-gray-200 text-gray-700">
                                    Comp. {entry.competencia}
                                  </span>
                                  {entry.actor?.userName && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 border border-blue-100 text-blue-700">
                                      <UserCheck size={10} />
                                      <span>{entry.actor.userName}</span>
                                      {entry.actor.userEmail && (
                                        <span className="text-blue-500 font-medium hidden sm:inline">
                                          · {entry.actor.userEmail}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] font-semibold text-gray-500 flex items-center gap-1">
                                  <Clock size={11} />
                                  {new Date(entry.timestamp).toLocaleString('pt-BR')}
                                </span>
                              </div>

                              <p className="text-xs font-bold text-gray-900">{entry.summary}</p>
                              {entry.details && (
                                <p className="text-[11px] text-gray-600 leading-relaxed">{entry.details}</p>
                              )}

                              {entry.metrics && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-gray-700">
                                    Colab: {entry.metrics.rowsCount}
                                  </span>
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-blue-700">
                                    Bruto: {fmt(entry.metrics.valorBruto)}
                                  </span>
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-gray-700">
                                    Líq: {fmt(entry.metrics.valorLiquido)}
                                  </span>
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-emerald-700">
                                    VA: {fmt(entry.metrics.valorVR)}
                                  </span>
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-emerald-700">
                                    VT: {fmt(entry.metrics.valorVT)}
                                  </span>
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-gray-900">
                                    Apurado: {fmt(entry.metrics.totalApuradoBruto)}
                                  </span>
                                  <span className="bg-white border border-gray-200 px-2 py-0.5 rounded-md font-semibold text-amber-700">
                                    Repasses ({entry.metrics.repassCount}): {fmt(entry.metrics.totalRepassado)}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* ══ FOOTER ══════════════════════════════════════════════ */}
        <footer className="px-5 sm:px-7 py-3 bg-white border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-4 text-gray-400 font-medium">
            <span>Competência: <strong className="text-gray-700">{competencia}</strong></span>
            <span>Contratados: <strong className="text-gray-700">{rows.length}</strong></span>
            {savedTimestamp && (
              <span className="text-emerald-600 font-bold flex items-center gap-1">
                <Check size={12} />
                Salvo em {new Date(savedTimestamp).toLocaleDateString('pt-BR')} às{' '}
                {new Date(savedTimestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="px-5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold uppercase text-xs transition-all active:scale-95"
            >
              Fechar
            </button>
            <button
              onClick={handleSaveSettlement}
              disabled={saving}
              className="flex items-center gap-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black uppercase text-xs transition-all active:scale-95 shadow-sm disabled:opacity-60"
            >
              <Save size={14} /> {saving ? 'Salvando...' : 'Salvar Apuração'}
            </button>
          </div>
        </footer>
      </div>

      {isPdfExportModalOpen && (
        <OutsourcingPdfExportModal
          onClose={() => setIsPdfExportModalOpen(false)}
          competencia={competencia}
          isTestMode={isTestMode}
          dataset={{
            allRows: rows,
            customColumns,
            repassLines,
            taxInputMode,
            taxRate,
            taxFixedAmount,
            adminFeeMode,
            adminFeeRate,
            adminFeeFixedAmount,
          }}
        />
      )}
    </div>
  );
};
