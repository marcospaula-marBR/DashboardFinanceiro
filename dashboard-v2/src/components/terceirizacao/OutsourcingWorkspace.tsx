"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  Building2, Plus, Trash2, Download, Calculator, Landmark, FileText, FileCheck2,
  CheckCircle2, AlertCircle, Calendar, DollarSign, Percent,
  Sparkles, RefreshCw, Layers, Copy, ShieldCheck, Save,
  RotateCcw, Check, MapPin, Tag, Users, FileSpreadsheet, ChevronDown,
  History, Clock, ShieldAlert, Database, UserCheck, Search, ChevronLeft,
  ArrowUpRight, Ban, X
} from 'lucide-react';
import { Employee } from '@/types/loans';
import {
  CustomColumn,
  DzmNfseReceipt,
  EmployeeType,
  OmieAdvanceMatchMode,
  OmieAdvanceReclassifySummary,
  OutsourcingAuditAction,
  OutsourcingAuditActor,
  OutsourcingAuditLogEntry,
  OutsourcingBlockedRowInfo,
  OutsourcingCompetenceConfig,
  OutsourcingDzmOsReceipt,
  OutsourcingOmiePayableReceipt,
  OutsourcingRow,
  OutsourcingSnapshot,
  RepassLine,
} from '@/types/outsourcing';
import {
  OutsourcingAuditService,
  computeOutsourcingMetrics,
  computeOutsourcingRowTotal,
} from '@/services/outsourcing-audit.service';
import {
  OutsourcingService,
  computeOutsourcingRemainingBalance,
  normalizeOutsourcingRowType,
  sanitizeOutsourcingRows,
} from '@/services/outsourcing.service';
import { parseOutsourcingFile, exportOutsourcingTemplate } from '@/utils/outsourcingFileParser';
import { OutsourcingPdfExportModal } from '@/components/terceirizacao/OutsourcingPdfExportModal';
import { OutsourcingRepassAiModal } from '@/components/terceirizacao/OutsourcingRepassAiModal';
import { OutsourcingOmiePayableModal } from '@/components/terceirizacao/OutsourcingOmiePayableModal';
import { OutsourcingOmieAdvancesModal } from '@/components/terceirizacao/OutsourcingOmieAdvancesModal';
import { OutsourcingDzmOsModal } from '@/components/terceirizacao/OutsourcingDzmOsModal';
import { OutsourcingDzmNfseModal } from '@/components/terceirizacao/OutsourcingDzmNfseModal';
import {
  OUTSOURCING_BANK_OPTIONS,
  mergeImportedRepasses,
} from '@/services/outsourcing-repass-ai.service';
import { buildRepassLineFromOmiePayableReceipt } from '@/services/outsourcing-omie-payable.service';
import {
  classifyRepassLineOmieOrigin,
  formatOmieLiveStatusBadge,
  type OmieLiveStatusSnapshot,
} from '@/services/outsourcing-omie-advances.service';
import { VersionBadge } from '@/components/layout/VersionBadge';

type WorkspaceTab = 'main' | 'summary' | 'settlement' | 'audit';

interface OutsourcingWorkspaceProps {
  initialCompetencia?: string;
  initialTab?: WorkspaceTab;
  initialTestMode?: boolean;
}

const BANK_OPTIONS = OUTSOURCING_BANK_OPTIONS;

const AUDIT_ACTION_BADGE: Record<OutsourcingAuditAction, { label: string; cls: string }> = {
  SAVE:               { label: 'Salvamento',          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  IMPORT_PDF:         { label: 'Importação PDF',      cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  IMPORT_XLSX:        { label: 'Importação Planilha', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  IMPORT_REPASSES_AI:   { label: 'Repasses via IA',     cls: 'bg-teal-50 text-teal-700 border-teal-200' },
  IMPORT_OMIE_ADVANCES: { label: 'Antecipações Omie',   cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  OMIE_CONTA_PAGAR:     { label: 'Lançamento Omie',     cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  OMIE_DZM_OS:          { label: 'OS DZM → MBR',        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  OMIE_DZM_NFSE:        { label: 'NFS-e DZM → MBR',     cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  OVERWRITE_DETECTED: { label: 'Incidente Auditado',  cls: 'bg-red-50 text-red-700 border-red-200' },
  RESTORE_SNAPSHOT:   { label: 'Restauração',         cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  RESET:              { label: 'Recarga do Banco',    cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  SYNC_PEOPLE:        { label: 'Sincronização People', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
};

interface ParsedPdfEmployee {
  name: string;
  cpf?: string;
  employeeType?: string;
  valorBruto?: number;
  valorDesconto?: number;
  valorLiquido?: number;
  valorVR?: number;
  valorVT?: number;
  valorFGTS?: number;
  valorGPS?: number;
  valorAjudaCusto?: number;
  valorEmprestimo?: number;
}

interface LocationSummaryItem {
  location: string;
  count: number;
  total: number;
  valorBruto: number;
  valorDesconto: number;
  valorLiquido: number;
  valorAjudaCusto: number;
  valorBonus: number;
  valorVR: number;
  valorVT: number;
  valorSeguro: number;
  valorFGTS: number;
  valorGPS: number;
  valorDecTerceiro: number;
  valorFerias: number;
  valorEmprestimo: number;
  valorOutros: number;
}

const DecimalInput: React.FC<{
  value: number;
  onChange: (v: number) => void;
  width?: string;
  className?: string;
  ariaLabel?: string;
}> = ({ value, onChange, width = 'w-24', className = '', ariaLabel }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<string>('');

  const displayValue = isEditing ? draft : (value || 0).toFixed(2);

  const handleFocus = () => {
    setDraft((value || 0).toFixed(2));
    setIsEditing(true);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value);
  };

  const handleBlur = () => {
    setIsEditing(false);
    const parsed = parseFloat(draft.replace(',', '.')) || 0;
    onChange(parsed);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={displayValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      className={`${width} min-h-[38px] text-right bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-100 transition-all ${className}`}
    />
  );
};

function fmt(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatCompetenciaPtBr(comp: string): string {
  const m = String(comp || '').trim().match(/^(\d{4})-(\d{2})/);
  return m ? `${m[2]}/${m[1]}` : comp || '-';
}

export const OutsourcingWorkspace: React.FC<OutsourcingWorkspaceProps> = ({
  initialCompetencia,
  initialTab = 'main',
  initialTestMode = false,
}) => {
  const [competencia, setCompetencia] = useState<string>(() => {
    if (initialCompetencia && /^\d{4}-\d{2}/.test(initialCompetencia)) {
      return initialCompetencia.slice(0, 7);
    }
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [isTestMode] = useState<boolean>(initialTestMode);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingPeople, setSyncingPeople] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [blockedPjNotices, setBlockedPjNotices] = useState<OutsourcingBlockedRowInfo[]>([]);
  const [expandedMobileRowId, setExpandedMobileRowId] = useState<string | null>(null);

  const [eligibleEmployees, setEligibleEmployees] = useState<Employee[]>([]);
  const [savedCompetences, setSavedCompetences] = useState<string[]>([]);
  const [rows, setRows] = useState<OutsourcingRow[]>([]);
  const [customColumns, setCustomColumns] = useState<CustomColumn[]>([]);
  const [newColName, setNewColName] = useState('');
  const [isAddingCol, setIsAddingCol] = useState(false);

  const [taxInputMode, setTaxInputMode] = useState<'rate' | 'amount'>('rate');
  const [taxRate, setTaxRate] = useState<number>(5.0);
  const [taxFixedAmount, setTaxFixedAmount] = useState<number>(0);

  const [adminFeeMode, setAdminFeeMode] = useState<'rate' | 'amount'>('rate');
  const [adminFeeRate, setAdminFeeRate] = useState<number>(10.0);
  const [adminFeeFixedAmount, setAdminFeeFixedAmount] = useState<number>(0);

  const [repassLines, setRepassLines] = useState<RepassLine[]>([]);
  const [savedTimestamp, setSavedTimestamp] = useState<string | null>(null);
  const [lastPeopleSyncAt, setLastPeopleSyncAt] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<OutsourcingAuditLogEntry[]>([]);
  const [competenceSnapshots, setCompetenceSnapshots] = useState<OutsourcingSnapshot[]>([]);
  const [auditFilterScope, setAuditFilterScope] = useState<'current' | 'all'>('current');
  const [auditActionFilter, setAuditActionFilter] = useState<'ALL' | 'SAVE' | 'IMPORT' | 'RESTORE' | 'SYNC' | 'INCIDENT'>('ALL');
  const [auditSearchTerm, setAuditSearchTerm] = useState('');
  const [pendingRestoreReview, setPendingRestoreReview] = useState<string | null>(null);
  const [currentActor, setCurrentActor] = useState<OutsourcingAuditActor | null>(null);
  const [isEditingOperator, setIsEditingOperator] = useState(false);
  const [operatorDraft, setOperatorDraft] = useState('');

  const topScrollRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const isScrollingRef = useRef<'top' | 'table' | null>(null);
  const phantomRef = useRef<HTMLDivElement>(null);

  const spreadsheetInputRef = useRef<HTMLInputElement>(null);
  const [spreadsheetImporting, setSpreadsheetImporting] = useState(false);
  const [targetDocType, setTargetDocType] = useState<'auto' | 'extrato_mensal' | 'va' | 'vt'>('auto');
  const [showImportMenu, setShowImportMenu] = useState(false);

  const [isPdfExportModalOpen, setIsPdfExportModalOpen] = useState(false);
  const [isRepassAiModalOpen, setIsRepassAiModalOpen] = useState(false);
  const [isOmiePayableModalOpen, setIsOmiePayableModalOpen] = useState(false);
  const [isOmieAdvancesModalOpen, setIsOmieAdvancesModalOpen] = useState(false);
  const [isDzmOsModalOpen, setIsDzmOsModalOpen] = useState(false);
  const [isDzmNfseModalOpen, setIsDzmNfseModalOpen] = useState(false);
  const [initialNfseOsCode, setInitialNfseOsCode] = useState<number | null>(null);
  const [omieLiveStatuses, setOmieLiveStatuses] = useState<Record<number, OmieLiveStatusSnapshot>>({});
  const [checkingOmieStatusIds, setCheckingOmieStatusIds] = useState<number[]>([]);
  const skipNextLoadRef = useRef(false);
  const hasInitializedCompRef = useRef(false);

  // Sincroniza URL (?comp=YYYY-MM&tab=...) sem recarregar a página
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('comp', competencia.slice(0, 7));
    url.searchParams.set('tab', activeTab);
    if (isTestMode) url.searchParams.set('test', '1');
    else url.searchParams.delete('test');
    window.history.replaceState({}, '', url.pathname + url.search);
  }, [competencia, activeTab, isTestMode]);

  const applyCompetenceConfigToState = useCallback(
    (cfg: Partial<OutsourcingCompetenceConfig> | null, compKey: string) => {
      if (cfg) {
        setTaxInputMode(cfg.taxInputMode || 'rate');
        setTaxRate(cfg.taxRate !== undefined && cfg.taxRate !== null ? parseFloat(String(cfg.taxRate)) : 5.0);
        setTaxFixedAmount(parseFloat(String(cfg.taxFixedAmount)) || 0);
        setAdminFeeMode(cfg.adminFeeMode || 'rate');
        setAdminFeeRate(cfg.adminFeeRate !== undefined && cfg.adminFeeRate !== null ? parseFloat(String(cfg.adminFeeRate)) : 10.0);
        setAdminFeeFixedAmount(parseFloat(String(cfg.adminFeeFixedAmount)) || 0);
        setSavedTimestamp(cfg.saved_at || null);
        setLastPeopleSyncAt(cfg.last_people_sync_at || null);
        setCustomColumns(Array.isArray(cfg.customColumns) ? cfg.customColumns : []);
        if (Array.isArray(cfg.repassLines) && cfg.repassLines.length > 0) {
          setRepassLines(cfg.repassLines);
        } else {
          setRepassLines([{
            id: `rep-${Date.now()}`,
            date: new Date().toISOString().split('T')[0],
            bank: 'Omie.Cash',
            amount: 0,
            notes: '',
          }]);
        }
        return;
      }

      if (typeof window !== 'undefined') {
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
          notes: '',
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
        setLastPeopleSyncAt(null);

        const savedCols = localStorage.getItem(`outsourcing_cols_${compKey}${isTestMode ? '_test' : ''}`);
        if (savedCols) {
          try { setCustomColumns(JSON.parse(savedCols)); } catch { setCustomColumns([]); }
        } else {
          setCustomColumns([]);
        }
      }
    },
    [isTestMode]
  );

  const loadData = useCallback(async (comp: string) => {
    if (skipNextLoadRef.current) {
      skipNextLoadRef.current = false;
      return;
    }
    setLoading(true);
    setError(null);
    setPendingRestoreReview(null);
    setBlockedPjNotices([]);

    try {
      const loaded = await OutsourcingService.loadCompetenceData(comp, isTestMode);
      setCurrentActor(loaded.actor);
      setOperatorDraft(OutsourcingAuditService.getOperatorOverride());
      setEligibleEmployees(loaded.eligibleEmployees);
      setSavedCompetences(loaded.savedCompetences);
      setAuditLogs(loaded.auditLogs);
      setCompetenceSnapshots(loaded.competenceSnapshots);

      if (loaded.blockedPjRows.length > 0) {
        setBlockedPjNotices(loaded.blockedPjRows);
      }

      // Se a competência atual não tem dados e é a primeira carga sem ?comp na URL,
      // mantemos o mês selecionado ou permitimos clicar rapidamente nas competências salvas.
      applyCompetenceConfigToState(loaded.config, comp);
      setRows(loaded.rows);

      if (
        !hasInitializedCompRef.current &&
        !initialCompetencia &&
        loaded.source === 'generated_from_employees' &&
        loaded.savedCompetences.length > 0
      ) {
        hasInitializedCompRef.current = true;
        const latestSaved = loaded.savedCompetences[0];
        if (latestSaved && latestSaved !== comp.slice(0, 7)) {
          setCompetencia(latestSaved);
          return;
        }
      }
      hasInitializedCompRef.current = true;
    } catch (err: unknown) {
      console.error('Erro ao carregar terceirização:', err);
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados da competência.');
    } finally {
      setLoading(false);
    }
  }, [applyCompetenceConfigToState, initialCompetencia, isTestMode]);

  useEffect(() => {
    loadData(competencia);
  }, [competencia, loadData]);

  // ResizeObserver da barra de rolagem horizontal sincronizada
  useEffect(() => {
    const tableEl = tableScrollRef.current;
    if (!tableEl) return;

    const syncPhantomWidth = () => {
      if (phantomRef.current && tableEl) {
        phantomRef.current.style.width = `${tableEl.scrollWidth}px`;
      }
    };

    syncPhantomWidth();
    const ro = new ResizeObserver(() => syncPhantomWidth());
    const tableInner = tableEl.querySelector('table');
    if (tableInner) ro.observe(tableInner);
    ro.observe(tableEl);
    return () => ro.disconnect();
  }, [activeTab]);

  useEffect(() => {
    const tableEl = tableScrollRef.current;
    if (!tableEl || !phantomRef.current) return;
    const t = setTimeout(() => {
      if (phantomRef.current && tableEl) {
        phantomRef.current.style.width = `${tableEl.scrollWidth}px`;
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
      topScrollRef.current.scrollLeft = tableScrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => { isScrollingRef.current = null; });
  };

  const handleSaveOperatorName = async () => {
    OutsourcingAuditService.setOperatorOverride(operatorDraft);
    const refreshed = await OutsourcingAuditService.resolveCurrentActor();
    setCurrentActor(refreshed);
    setIsEditingOperator(false);
  };

  // ── Importação XLSX/CSV e PDF (com bloqueio estrito PJ/MEI) ──
  const handleSpreadsheetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (fileList.length === 0) return;
    setSpreadsheetImporting(true);
    setError(null);

    try {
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
      const allBlockedNotices: OutsourcingBlockedRowInfo[] = [];
      let hasPdf = false;
      let hasSpreadsheet = false;

      for (const file of sortedFiles) {
        const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
        importedFileNames.push(file.name);

        if (isPdf) {
          hasPdf = true;
          const formData = new FormData();
          formData.append('file', file);
          if (targetDocType !== 'auto') {
            formData.append('docType', targetDocType);
          }

          const res = await fetch('/api/terceirizacao/parse-pdf', {
            method: 'POST',
            body: formData,
          });
          const data = await res.json();

          if (Array.isArray(data.blockedPjEmployees)) {
            for (const bName of data.blockedPjEmployees) {
              allBlockedNotices.push({
                name: String(bName),
                reason: `Bloqueado na importação do PDF "${file.name}" (vínculo PJ/MEI proibido).`,
              });
            }
          }

          if (!res.ok || !data.success) {
            throw new Error(data.error || `Falha ao processar o arquivo "${file.name}".`);
          }
          if (!data.employees || data.employees.length === 0) {
            throw new Error(`Nenhum colaborador CLT ou verba foi identificado no PDF "${file.name}".`);
          }

          const docType: string = data.docType || 'extrato_mensal';
          const pdfDetectedComp: string = data.competencia || activeTargetComp;

          if (docType === 'va' || docType === 'vt') {
            const fieldKey = docType === 'va' ? 'valorVR' : 'valorVT';
            const labelDoc = docType === 'va' ? 'VA (Alimentação/Refeição)' : 'VT (Transporte)';
            const normName = (n: string) =>
              n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

            let enrichedCount = 0;
            let newCount = 0;

            const pdfEmployees = data.employees as ParsedPdfEmployee[];
            const pdfMap = new Map<string, number>(
              pdfEmployees.map((emp) => [
                normName(emp.name),
                parseFloat(String(fieldKey === 'valorVR' ? emp.valorVR || 0 : emp.valorVT || 0)),
              ])
            );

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

            const existingNorms = new Set(updatedRows.map(r => normName(r.name)));
            const extraRows: OutsourcingRow[] = [];
            for (const pdfEmp of pdfEmployees) {
              const normPdf = normName(pdfEmp.name);
              const alreadyMapped = [...existingNorms].some(n => n.includes(normPdf) || normPdf.includes(n));
              if (!alreadyMapped) {
                newCount++;
                const peopleMatch = eligibleEmployees.find(emp => {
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
                  customValues: {},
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
                const [targetCloudCfg, targetSnaps] = await Promise.all([
                  OutsourcingService.fetchCompetenceConfigOnly(cleanNewComp, isTestMode),
                  OutsourcingAuditService.fetchCompetenceSnapshots(cleanNewComp, 10),
                ]);
                setCompetenceSnapshots(targetSnaps);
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

            const mappedRows: OutsourcingRow[] = (data.employees as ParsedPdfEmployee[]).map((pdfEmp, idx: number) => {
              const targetCpf = cleanCpf(pdfEmp.cpf || '');
              const normPdf = normName(pdfEmp.name || '');

              let match = targetCpf ? eligibleEmployees.find(emp => {
                const empCpf = cleanCpf(emp.document_id || '');
                return empCpf === targetCpf;
              }) : null;

              if (!match && pdfEmp.name) {
                match = eligibleEmployees.find(emp => {
                  const normEmp = normName(emp.name);
                  return normEmp === normPdf || normEmp.includes(normPdf) || normPdf.includes(normEmp);
                });
              }

              const existingRow = currentRows.find(r =>
                (match && r.employeeId === match.id) ||
                (r.name && normName(r.name) === normPdf)
              );

              const bruto = parseFloat(String(pdfEmp.valorBruto || 0));
              const desc = parseFloat(String(pdfEmp.valorDesconto || 0));
              const liq = parseFloat(String(pdfEmp.valorLiquido || (bruto - desc)));
              const tipoVinculo: EmployeeType = normalizeOutsourcingRowType(pdfEmp.employeeType, true) || 'CLT';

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
                  customValues: existingRow?.customValues || {},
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
                  customValues: existingRow?.customValues || {},
                };
              }
            });

            currentRows = mappedRows;
            const mismatchNote = appliedOnMismatch ? ` [aplicado na competência ${activeTargetComp}]` : '';
            importSummaries.push(`Folha de Pagamento (${activeTargetComp}): ${data.totalParsed} CLT(s) (${matchedCount} vinculados${newCount > 0 ? `, ${newCount} novos` : ''})${mismatchNote}`);
          }
        } else {
          hasSpreadsheet = true;
          const buffer = await file.arrayBuffer();
          const result = parseOutsourcingFile(buffer);

          if (result.blockedPjNames.length > 0) {
            for (const bName of result.blockedPjNames) {
              allBlockedNotices.push({
                name: bName,
                reason: `Bloqueado na planilha "${file.name}" (vínculo PJ/MEI proibido).`,
              });
            }
          }

          if (result.rows.length === 0) {
            if (result.blockedPjNames.length > 0) {
              throw new Error(`Todos os registros da planilha "${file.name}" possuem vínculo PJ/MEI e foram bloqueados pela regra Exclusivo CLT.`);
            }
            throw new Error(`Nenhum colaborador CLT ou verba foi identificado na planilha "${file.name}".`);
          }

          const mappedRows: OutsourcingRow[] = result.rows.map(r => {
            const match = eligibleEmployees.find(emp =>
              emp.name.toLowerCase().trim() === r.name.toLowerCase().trim() ||
              emp.name.toLowerCase().includes(r.name.toLowerCase()) ||
              r.name.toLowerCase().includes(emp.name.toLowerCase())
            );
            return {
              ...r,
              employeeType: 'CLT',
              employeeId: match?.id || r.employeeId,
            };
          });

          if (result.detectedTaxRate !== undefined && result.detectedTaxRate > 0) {
            setTaxInputMode('rate');
            setTaxRate(result.detectedTaxRate);
            activeTaxInputMode = 'rate';
            activeTaxRate = result.detectedTaxRate;
          }

          currentRows = mappedRows;
          importSummaries.push(`Planilha "${file.name}": ${result.totalParsed} colaborador(es) CLT`);
        }
      }

      const finalSanitized = sanitizeOutsourcingRows(currentRows, { allowLegacyEstagio: true });
      currentRows = finalSanitized.validRows;
      if (finalSanitized.blockedPjRows.length > 0) {
        allBlockedNotices.push(...finalSanitized.blockedPjRows);
      }

      setBlockedPjNotices(allBlockedNotices);

      try {
        localStorage.setItem(
          `outsourcing_rows_${activeTargetComp}${isTestMode ? '_test' : ''}`,
          JSON.stringify(currentRows)
        );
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
        details: `Arquivos: ${importedFileNames.join(', ')}${allBlockedNotices.length > 0 ? ` | PJ/MEI bloqueados: ${allBlockedNotices.map(b => b.name).join(', ')}` : ''} (aguardando clique em "Salvar Apuração").`,
        metrics: importMetrics,
      };
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(importEntry);
      setAuditLogs(updatedLogs);

      setSaveSuccessMessage(
        `Robô: ${fileList.length > 1 ? `${fileList.length} relatórios importados! ` : ''}${importSummaries.join(' | ')}.`
      );
      setTimeout(() => setSaveSuccessMessage(null), 9000);
    } catch (err: unknown) {
      console.error('Erro ao importar arquivo:', err);
      setError(`Erro na importação: ${err instanceof Error ? err.message : 'Arquivo inválido.'}`);
    } finally {
      setSpreadsheetImporting(false);
      setTargetDocType('auto');
      if (spreadsheetInputRef.current) spreadsheetInputRef.current.value = '';
    }
  };

  // ── Salvar Apuração (NÃO sobrescreve people_monthly_costs) ──
  const handleSaveSettlement = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await OutsourcingService.saveCompetenceSettlement({
        competencia,
        isTestMode,
        taxInputMode,
        taxRate,
        taxFixedAmount,
        adminFeeMode,
        adminFeeRate,
        adminFeeFixedAmount,
        repassLines,
        customColumns,
        rows,
        lastPeopleSyncAt,
      });

      setRows(result.sanitizedRows);
      setAuditLogs(result.auditLogs);
      setCompetenceSnapshots(result.competenceSnapshots);
      setCurrentActor(result.actor);
      setPendingRestoreReview(null);
      setSavedTimestamp(result.savedAt);

      if (result.blockedPjRows.length > 0) {
        setBlockedPjNotices(result.blockedPjRows);
      }
      setSavedCompetences(prev => {
        const clean = competencia.slice(0, 7);
        return prev.includes(clean) ? prev : [clean, ...prev].sort((a, b) => b.localeCompare(a));
      });

      setSaveSuccessMessage(
        `Apuração CLT de ${formatCompetenciaPtBr(competencia)} salva na nuvem! Use "Sincronizar com People" quando quiser enviar os custos para o People.`
      );
      setTimeout(() => setSaveSuccessMessage(null), 7000);
    } catch (err: unknown) {
      console.error('Erro ao salvar apuração:', err);
      setError(`Erro ao salvar: ${err instanceof Error ? err.message : 'Verifique sua conexão.'}`);
    } finally {
      setSaving(false);
    }
  };

  // ── Sincronização Explícita com People (people_monthly_costs) ──
  const handleSyncToPeople = async () => {
    const cleanComp = competencia.slice(0, 7);
    const confirmed = window.confirm(
      `Sincronizar os custos de ${formatCompetenciaPtBr(cleanComp)} para a tabela de custos mensais do People (${isTestMode ? 'people_monthly_costs_test' : 'people_monthly_costs'})?\n\n` +
      `• Apenas colaboradores CLT vinculados ao cadastro do People serão sincronizados.\n` +
      `• Registros PJ/MEI são permanentemente bloqueados.\n` +
      `• Essa ação atualizará/inserirá o custo mensal da competência no People e ficará registrada na auditoria.`
    );
    if (!confirmed) return;

    setSyncingPeople(true);
    setError(null);
    try {
      const res = await OutsourcingService.syncToPeopleMonthlyCosts({
        competencia: cleanComp,
        isTestMode,
        rows,
        employees: eligibleEmployees,
        configSnapshot: {
          taxInputMode,
          taxRate,
          taxFixedAmount,
          adminFeeMode,
          adminFeeRate,
          adminFeeFixedAmount,
          repassLines,
          customColumns,
        },
      });

      setLastPeopleSyncAt(res.syncedAt);
      setAuditLogs(res.auditLogs);

      if (res.blockedPjNames.length > 0) {
        setBlockedPjNotices(
          res.blockedPjNames.map(name => ({
            name,
            reason: 'Bloqueado na sincronização com People (regra Exclusivo CLT).',
          }))
        );
      }

      const unlinkedInfo = res.unlinkedManualNames.length > 0
        ? ` (${res.unlinkedManualNames.length} linha(s) manual(is) sem vínculo no People foram preservadas apenas aqui)`
        : '';

      setSaveSuccessMessage(
        `Sincronização com People concluída em ${formatCompetenciaPtBr(cleanComp)}: ${res.syncedCount} CLT(s) sincronizado(s) (${res.updatedCount} atualizado(s), ${res.insertedCount} novo(s))${unlinkedInfo}.`
      );
      setTimeout(() => setSaveSuccessMessage(null), 8000);
    } catch (err: unknown) {
      console.error('Erro ao sincronizar com People:', err);
      setError(`Erro na sincronização com People: ${err instanceof Error ? err.message : 'Verifique sua conexão.'}`);
    } finally {
      setSyncingPeople(false);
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
    const sanitized = sanitizeOutsourcingRows(snapData.rows || [], { allowLegacyEstagio: true });
    applyCompetenceConfigToState(snapData, competencia);
    setRows(sanitized.validRows);

    try {
      localStorage.setItem(`outsourcing_rows_${competencia}${isTestMode ? '_test' : ''}`, JSON.stringify(sanitized.validRows));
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
    if (!window.confirm(`Recarregar competência ${competencia}? Todas as edições não salvas serão revertidas.`)) return;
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

  // ── Gerenciamento de linhas (exclusivamente CLT) ──
  const handleAddManualRow = () => {
    const newId = `manual-${Date.now()}`;
    setRows(prev => [
      ...prev,
      {
        id: newId,
        name: 'Novo Colaborador CLT (Manual)',
        location: 'Matriz',
        employeeType: 'CLT',
        isManual: true,
        valorBruto: 0,
        valorDesconto: 0,
        valorLiquido: 0,
        valorBonus: 0,
        valorComissao: 0,
        valorAjudaCusto: 0,
        valorVR: 0,
        valorVT: 0,
        valorSeguro: 0,
        valorFGTS: 0,
        valorGPS: 0,
        valorDecTerceiro: 0,
        valorFerias: 0,
        valorOutros: 0,
        valorEmprestimo: 0,
        customValues: {},
      },
    ]);
    setExpandedMobileRowId(newId);
  };

  const handleRemoveRow = (id: string) =>
    setRows(prev => prev.filter(r => r.id !== id));

  const handleRowChange = <K extends keyof OutsourcingRow>(
    id: string,
    field: K,
    value: OutsourcingRow[K]
  ) => {
    let nextValue = value;
    if (field === 'employeeType') {
      const normalized = normalizeOutsourcingRowType(value, false);
      if (!normalized) return;
      nextValue = normalized as OutsourcingRow[K];
    }

    setRows(prev =>
      prev.map(r => {
        if (r.id !== id) return r;
        const updated = { ...r, [field]: nextValue };
        if (field === 'valorBruto' || field === 'valorDesconto') {
          const bruto = parseFloat(String(field === 'valorBruto' ? nextValue : r.valorBruto)) || 0;
          const desconto = parseFloat(String(field === 'valorDesconto' ? nextValue : r.valorDesconto)) || 0;
          updated.valorLiquido = bruto - desconto;
        }
        return updated;
      })
    );
  };

  const handleCustomValueChange = (rowId: string, colId: string, val: number) =>
    setRows(prev =>
      prev.map(r =>
        r.id === rowId ? { ...r, customValues: { ...r.customValues, [colId]: val } } : r
      )
    );

  const handleAddCustomColumn = () => {
    if (!newColName.trim()) return;
    setCustomColumns(prev => [...prev, { id: `custom_${Date.now()}`, label: newColName.trim() }]);
    setNewColName('');
    setIsAddingCol(false);
  };

  const handleRemoveCustomColumn = (colId: string) => {
    setCustomColumns(prev => prev.filter(c => c.id !== colId));
    setRows(prev =>
      prev.map(r => {
        const updated = { ...r.customValues };
        delete updated[colId];
        return { ...r, customValues: updated };
      })
    );
  };

  const handleAddRepassLine = () =>
    setRepassLines(prev => [
      ...prev,
      {
        id: `rep-${Date.now()}`,
        date: new Date().toISOString().split('T')[0],
        bank: 'Omie.Cash',
        amount: 0,
        notes: '',
      },
    ]);

  const handleRemoveRepassLine = (id: string) =>
    setRepassLines(prev => prev.filter(l => l.id !== id));

  const handleRepassLineChange = <K extends keyof RepassLine>(
    id: string,
    field: K,
    value: RepassLine[K]
  ) =>
    setRepassLines(prev => prev.map(l => (l.id === id ? { ...l, [field]: value } : l)));

  const handleApplyAiRepasses = async (
    imported: Array<Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'>>,
    mode: 'append' | 'replace',
    meta: { summary: string; modelUsed?: string; fileNames: string[] }
  ) => {
    const { merged, addedCount, replacedCount, removedEmptyPlaceholder } = mergeImportedRepasses({
      existing: repassLines,
      imported,
      mode,
    });

    setRepassLines(merged);
    try {
      localStorage.setItem(
        `outsourcing_repasses_${competencia}${isTestMode ? '_test' : ''}`,
        JSON.stringify(merged)
      );
    } catch {}

    setIsRepassAiModalOpen(false);

    const updatedMetrics = computeOutsourcingMetrics({
      rows,
      repassLines: merged,
      taxInputMode,
      taxRate,
      taxFixedAmount,
      adminFeeMode,
      adminFeeRate,
      adminFeeFixedAmount,
    });

    const actionWord = mode === 'replace' ? 'Substituídos' : 'Adicionados';
    const sourcesDetail = meta.fileNames.length > 0 ? ` | Arquivos: ${meta.fileNames.join(', ')}` : ' | Origem: Texto colado';
    const placeholderNote = removedEmptyPlaceholder ? ' | Linha inicial vazia removida' : '';
    const replaceNote = mode === 'replace' ? ` (substituiu ${replacedCount} registro(s) anterior(es))` : '';

    const auditEntry: OutsourcingAuditLogEntry = {
      id: `audit-repass-ai-${Date.now()}`,
      timestamp: new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'IMPORT_REPASSES_AI',
      summary: `${actionWord} ${addedCount} repasse(s) via IA em ${competencia.slice(0, 7)}${replaceNote}`,
      details: `${meta.summary}${sourcesDetail}${placeholderNote}${meta.modelUsed ? ` | Modelo: ${meta.modelUsed}` : ''} (aguardando clique em "Salvar Apuração").`,
      metrics: updatedMetrics,
    };

    try {
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(auditEntry);
      setAuditLogs(updatedLogs);
    } catch {
      // Não bloqueia a aplicação na UI se o registro remoto de auditoria falhar temporariamente
    }

    setSaveSuccessMessage(
      `IA: ${addedCount} repasse(s) ${mode === 'replace' ? 'substituídos' : 'adicionados'} em Repasses Efetuados. Confira e clique em "Salvar Apuração" para gravar no banco.`
    );
    setTimeout(() => setSaveSuccessMessage(null), 9000);
  };

  const handleOmiePayableSuccess = async (receipt: OutsourcingOmiePayableReceipt) => {
    const newRepass = buildRepassLineFromOmiePayableReceipt(receipt);
    const { merged, removedEmptyPlaceholder } = mergeImportedRepasses({
      existing: repassLines,
      imported: [newRepass],
      mode: 'append',
    });

    setRepassLines(merged);
    try {
      localStorage.setItem(
        `outsourcing_repasses_${competencia}${isTestMode ? '_test' : ''}`,
        JSON.stringify(merged)
      );
    } catch {}

    const updatedMetrics = computeOutsourcingMetrics({
      rows,
      repassLines: merged,
      taxInputMode,
      taxRate,
      taxFixedAmount,
      adminFeeMode,
      adminFeeRate,
      adminFeeFixedAmount,
    });

    const protocolText = receipt.simulated
      ? 'SIMULADO (Modo Teste)'
      : `Protocolo Omie #${receipt.codigoLancamentoOmie}`;

    const placeholderNote = removedEmptyPlaceholder ? ' | Linha inicial vazia removida' : '';

    const auditEntry: OutsourcingAuditLogEntry = {
      id: `audit-omie-cp-${Date.now()}`,
      timestamp: receipt.createdAt || new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'OMIE_CONTA_PAGAR',
      summary: `${protocolText} · Contas a Pagar (${receipt.empresa}) de ${fmt(receipt.valorDocumento)}`,
      details: `Fornecedor: ${receipt.fornecedorNome} (#${receipt.fornecedorCodigo}) | Categoria: ${receipt.categoriaDescricao} (${receipt.categoriaCodigo}) | Vencimento: ${receipt.dataVencimento} | Doc: ${receipt.numeroDocumento || '-'} | Conta: ${receipt.contaCorrenteDescricao || 'Nenhuma'} | ID Integr.: ${receipt.codigoLancamentoIntegracao}${placeholderNote} | Adicionado automaticamente em Repasses Efetuados (aguardando clique em "Salvar Apuração").`,
      metrics: updatedMetrics,
    };

    try {
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(auditEntry);
      setAuditLogs(updatedLogs);
    } catch {
      // Mantém o fluxo mesmo se a gravação de auditoria oscilar
    }

    setSaveSuccessMessage(
      receipt.simulated
        ? `Simulação Omie (${receipt.empresa}): título de ${fmt(receipt.valorDocumento)} adicionado em Repasses Efetuados. Clique em "Salvar Apuração" para persistir.`
        : `Omie ${receipt.empresa}: Contas a Pagar #${receipt.codigoLancamentoOmie} (${fmt(receipt.valorDocumento)}) criado e adicionado em Repasses Efetuados. Clique em "Salvar Apuração" para persistir.`
    );
    setTimeout(() => setSaveSuccessMessage(null), 10000);
  };

  const handleApplyOmieAdvances = async (
    imported: Array<Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'>>,
    meta: {
      selectedCount: number;
      selectedSum: number;
      mode: OmieAdvanceMatchMode;
      reclassifySummary: OmieAdvanceReclassifySummary | null;
      reclassifyError: string | null;
    }
  ) => {
    const { merged, addedCount, removedEmptyPlaceholder } = mergeImportedRepasses({
      existing: repassLines,
      imported,
      mode: 'append',
    });

    setRepassLines(merged);
    try {
      localStorage.setItem(
        `outsourcing_repasses_${competencia}${isTestMode ? '_test' : ''}`,
        JSON.stringify(merged)
      );
    } catch {}

    const updatedMetrics = computeOutsourcingMetrics({
      rows,
      repassLines: merged,
      taxInputMode,
      taxRate,
      taxFixedAmount,
      adminFeeMode,
      adminFeeRate,
      adminFeeFixedAmount,
    });

    const reclassNote = meta.reclassifySummary
      ? meta.reclassifySummary.simulated
        ? ` | Reclassificação Omie simulada (${meta.reclassifySummary.total})`
        : ` | Omie atualizado: ${meta.reclassifySummary.updatedBoth} categ.+data, ${meta.reclassifySummary.updatedCategoryOnly} só categ., ${meta.reclassifySummary.failed} falha(s)`
      : meta.reclassifyError
        ? ` | Falha ao atualizar Omie: ${meta.reclassifyError}`
        : ' | Somente leitura no Omie';

    const auditEntry: OutsourcingAuditLogEntry = {
      id: `audit-omie-adv-${Date.now()}`,
      timestamp: new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'IMPORT_OMIE_ADVANCES',
      summary: `Conciliadas ${addedCount} Antecipação(ões) DZM do Omie (${fmt(meta.selectedSum)})`,
      details: `Modo: ${meta.mode === 'lte_target' ? 'Não ultrapassar saldo (≤)' : 'Mais próximo (±)'}${removedEmptyPlaceholder ? ' | Linha vazia inicial removida' : ''}${reclassNote} (aguardando clique em "Salvar Apuração").`,
      metrics: updatedMetrics,
    };

    try {
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(auditEntry);
      setAuditLogs(updatedLogs);
    } catch {
      // Não bloqueia a aplicação na UI se o registro de auditoria oscilar
    }

    setSaveSuccessMessage(
      `Omie Mar Brasil: ${addedCount} Antecipação(ões) DZM (${fmt(meta.selectedSum)}) adicionadas em Repasses Efetuados. Confira e clique em "Salvar Apuração".`
    );
    setTimeout(() => setSaveSuccessMessage(null), 9000);
  };

  const handleDzmOsSuccess = async (receipt: OutsourcingDzmOsReceipt) => {
    const currentMetrics = computeOutsourcingMetrics({
      rows,
      repassLines,
      taxInputMode,
      taxRate,
      taxFixedAmount,
      adminFeeMode,
      adminFeeRate,
      adminFeeFixedAmount,
    });

    const osLabel = receipt.simulated
      ? 'SIMULADA (Modo Teste)'
      : `OS #${receipt.numeroOsOmie || '-'} (ID ${receipt.codigoOsOmie})`;

    const auditEntry: OutsourcingAuditLogEntry = {
      id: `audit-dzm-os-${Date.now()}`,
      timestamp: receipt.createdAt || new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'OMIE_DZM_OS',
      summary: `${osLabel} · ${receipt.empresaEmissora} → ${receipt.clienteNome} (${fmt(receipt.valorTotal)})`,
      details: `Somente OS gerada (Etapa ${receipt.etapa}, sem emissão de NFS-e e sem baixa) | Conta: ${receipt.contaCorrenteDescricao} (${receipt.contaCorrenteId}) | Projeto: ${receipt.projetoNome} (${receipt.projetoCodigo}) | Depto: ${receipt.departamentoNome} (${receipt.departamentoCodigo}) | Competência: ${receipt.dataCompetencia} | Serviço: #${receipt.servicoCodigo} (${receipt.servicoMunicipal}) | Previsão: ${receipt.dataPrevisao} | Vencimento: ${receipt.dataVencimento} | ID Integr.: ${receipt.codigoIntegracaoOs}`,
      metrics: currentMetrics,
    };

    try {
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(auditEntry);
      setAuditLogs(updatedLogs);
    } catch {
      // Não interrompe confirmação se auditoria oscilar
    }

    setSaveSuccessMessage(
      receipt.simulated
        ? `Simulação OS DZM → Mar Brasil (${fmt(receipt.valorTotal)}) concluída (Modo Teste).`
        : `Omie DZM: OS #${receipt.numeroOsOmie || receipt.codigoOsOmie} criada (${fmt(receipt.valorTotal)}) pronta para conferência antes da NFS-e.`
    );
    setTimeout(() => setSaveSuccessMessage(null), 10000);
  };

  const handleDzmNfseSuccess = async (receipt: DzmNfseReceipt) => {
    const currentMetrics = computeOutsourcingMetrics({
      rows,
      repassLines,
      taxInputMode,
      taxRate,
      taxFixedAmount,
      adminFeeMode,
      adminFeeRate,
      adminFeeFixedAmount,
    });

    const nfLabel = receipt.simulated
      ? 'SIMULADA (Modo Teste)'
      : receipt.numeroNfse
        ? `NFS-e ${receipt.numeroNfse} (OS #${receipt.numeroOsOmie || receipt.codigoOsOmie})`
        : `OS #${receipt.numeroOsOmie || receipt.codigoOsOmie} faturada (NFS-e em processamento)`;

    const crNote = receipt.crAdjustment.adjusted
      ? `CR data_registro=${receipt.crAdjustment.dataRegistroAplicada}`
      : receipt.crAdjustment.pendingCr
        ? 'CR pendente de geração'
        : `CR erro: ${receipt.crAdjustment.error || 'n/d'}`;

    const auditEntry: OutsourcingAuditLogEntry = {
      id: `audit-dzm-nfse-${Date.now()}`,
      timestamp: receipt.createdAt || new Date().toISOString(),
      competencia: competencia.slice(0, 7),
      action: 'OMIE_DZM_NFSE',
      summary: `${nfLabel} · ${crNote}`,
      details: `${receipt.descricaoFaturamento} | RPS: ${receipt.numeroRps || '-'} | Status RPS: ${receipt.statusRps || '-'} | Doc CR: ${receipt.crAdjustment.numeroDocumento || '-'} | Sem baixa automática`,
      metrics: currentMetrics,
    };

    try {
      const { logs: updatedLogs } = await OutsourcingAuditService.recordAuditLog(auditEntry);
      setAuditLogs(updatedLogs);
    } catch {
      // Não interrompe confirmação se auditoria oscilar
    }

    setSaveSuccessMessage(
      receipt.simulated
        ? `Simulação NFS-e DZM → Mar Brasil concluída (Modo Teste).`
        : receipt.numeroNfse
          ? `NFS-e ${receipt.numeroNfse} emitida para a OS #${receipt.numeroOsOmie || receipt.codigoOsOmie} (${crNote}).`
          : `Faturamento da OS #${receipt.numeroOsOmie || receipt.codigoOsOmie} enviado ao Omie DZM (${crNote}).`
    );
    setTimeout(() => setSaveSuccessMessage(null), 10000);
  };

  // ── Cálculos financeiros ──
  const rowTotalMap = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach(r => {
      map.set(r.id, computeOutsourcingRowTotal(r));
    });
    return map;
  }, [rows]);

  const subtotal = useMemo(
    () => Array.from(rowTotalMap.values()).reduce((a, v) => a + v, 0),
    [rowTotalMap]
  );

  const calculatedTax = useMemo(
    () => (taxInputMode === 'rate' ? subtotal * (taxRate / 100) : taxFixedAmount || 0),
    [subtotal, taxInputMode, taxRate, taxFixedAmount]
  );

  const calculatedAdminFee = useMemo(
    () => (adminFeeMode === 'rate' ? subtotal * (adminFeeRate / 100) : adminFeeFixedAmount || 0),
    [subtotal, adminFeeMode, adminFeeRate, adminFeeFixedAmount]
  );

  const totalApuradoBruto = useMemo(
    () => subtotal + calculatedTax + calculatedAdminFee,
    [subtotal, calculatedTax, calculatedAdminFee]
  );

  const totalRepassado = useMemo(
    () => repassLines.reduce((a, l) => a + (l.amount || 0), 0),
    [repassLines]
  );

  const saldoRemanescente = useMemo(
    () => computeOutsourcingRemainingBalance(totalApuradoBruto, totalRepassado),
    [totalApuradoBruto, totalRepassado]
  );

  const colTotals = useMemo(
    () => ({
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
        customColumns.map(col => [
          col.id,
          rows.reduce((a, r) => a + (r.customValues?.[col.id] || 0), 0),
        ])
      ),
    }),
    [rows, customColumns]
  );

  const locationSummary = useMemo(() => {
    const map = new Map<string, LocationSummaryItem>();
    rows.forEach(r => {
      const loc = r.location || 'Não especificado';
      const ex: LocationSummaryItem = map.get(loc) || {
        location: loc,
        count: 0,
        total: 0,
        valorBruto: 0,
        valorDesconto: 0,
        valorLiquido: 0,
        valorAjudaCusto: 0,
        valorBonus: 0,
        valorVR: 0,
        valorVT: 0,
        valorSeguro: 0,
        valorFGTS: 0,
        valorGPS: 0,
        valorDecTerceiro: 0,
        valorFerias: 0,
        valorEmprestimo: 0,
        valorOutros: 0,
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

  const handleCopyReport = () => {
    let txt = `=== APURAÇÃO DE TERCEIRIZAÇÃO (CLT) — ${competencia} ===\n\n`;
    txt += `Contratados CLT: ${rows.length}\n`;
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

  const omieLinkedTitleIds = useMemo(() => {
    const ids = new Set<number>();
    for (const line of repassLines) {
      const info = classifyRepassLineOmieOrigin(line);
      if (info.omieTitleId) ids.add(info.omieTitleId);
    }
    return Array.from(ids);
  }, [repassLines]);

  const handleRefreshOmieStatuses = async (targetIds?: number[]) => {
    const ids = (targetIds && targetIds.length > 0 ? targetIds : omieLinkedTitleIds).slice(0, 30);
    if (ids.length === 0) return;

    setCheckingOmieStatusIds(prev => Array.from(new Set([...prev, ...ids])));
    try {
      const res = await fetch('/api/terceirizacao/omie-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ titleIds: ids }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        statuses?: Record<number, OmieLiveStatusSnapshot>;
      };
      if (!res.ok || !data.success || !data.statuses) {
        setError(data.error || 'Não foi possível consultar os status no Omie.');
        return;
      }
      setOmieLiveStatuses(prev => ({ ...prev, ...data.statuses }));
    } catch {
      setError('Falha de comunicação ao consultar status dos títulos no Omie.');
    } finally {
      setCheckingOmieStatusIds(prev => prev.filter(id => !ids.includes(id)));
    }
  };

  const renderRepassOmieBadge = (line: RepassLine) => {
    const origin = classifyRepassLineOmieOrigin(line);
    if (origin.kind === 'manual') return null;

    if (origin.kind === 'simulated') {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 mt-1">
          {origin.defaultLabel}
        </span>
      );
    }

    const titleId = origin.omieTitleId;
    const live = titleId ? omieLiveStatuses[titleId] : undefined;
    const isChecking = titleId ? checkingOmieStatusIds.includes(titleId) : false;

    let label = origin.defaultLabel;
    let toneCls =
      origin.kind === 'advance_paid'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : 'bg-amber-50 text-amber-800 border-amber-200';

    if (live) {
      const fmtBadge = formatOmieLiveStatusBadge(live);
      label = fmtBadge.label;
      if (fmtBadge.tone === 'emerald') toneCls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      else if (fmtBadge.tone === 'amber') toneCls = 'bg-amber-50 text-amber-800 border-amber-200';
      else if (fmtBadge.tone === 'red') toneCls = 'bg-red-50 text-red-700 border-red-200';
      else if (fmtBadge.tone === 'blue') toneCls = 'bg-blue-50 text-blue-800 border-blue-200';
      else toneCls = 'bg-slate-100 text-slate-700 border-slate-200';
    }

    return (
      <div className="flex flex-wrap items-center gap-1.5 mt-1">
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${toneCls}`}>
          <span>#{titleId}</span>
          <span>·</span>
          <span>{label}</span>
        </span>
        {titleId && (
          <button
            type="button"
            disabled={isChecking}
            onClick={() => handleRefreshOmieStatuses([titleId])}
            title="Consultar status atual deste título no Omie"
            aria-label={`Atualizar status do título Omie ${titleId}`}
            className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={10} className={isChecking ? 'animate-spin' : ''} />
            <span className="sr-only sm:not-sr-only">Status</span>
          </button>
        )}
      </div>
    );
  };

  const currentCompOmieLogs = useMemo(
    () =>
      auditLogs.filter(
        entry =>
          entry.action === 'OMIE_CONTA_PAGAR' &&
          (entry.competencia || '').slice(0, 7) === cleanActiveComp
      ),
    [auditLogs, cleanActiveComp]
  );

  const currentCompDzmOsLogs = useMemo(
    () =>
      auditLogs.filter(
        entry =>
          entry.action === 'OMIE_DZM_OS' &&
          (entry.competencia || '').slice(0, 7) === cleanActiveComp
      ),
    [auditLogs, cleanActiveComp]
  );

  const currentCompDzmNfseLogs = useMemo(
    () =>
      auditLogs.filter(
        entry =>
          entry.action === 'OMIE_DZM_NFSE' &&
          (entry.competencia || '').slice(0, 7) === cleanActiveComp
      ),
    [auditLogs, cleanActiveComp]
  );

  const filteredAuditLogs = useMemo(() => {
    const term = auditSearchTerm.trim().toLowerCase();
    return auditLogs.filter(entry => {
      if (auditFilterScope === 'current' && (entry.competencia || '').slice(0, 7) !== cleanActiveComp) {
        return false;
      }
      if (auditActionFilter === 'SAVE' && entry.action !== 'SAVE') return false;
      if (
        auditActionFilter === 'IMPORT' &&
        entry.action !== 'IMPORT_PDF' &&
        entry.action !== 'IMPORT_XLSX' &&
        entry.action !== 'IMPORT_REPASSES_AI' &&
        entry.action !== 'IMPORT_OMIE_ADVANCES'
      ) return false;
      if (auditActionFilter === 'RESTORE' && entry.action !== 'RESTORE_SNAPSHOT' && entry.action !== 'RESET') return false;
      if (
        auditActionFilter === 'SYNC' &&
        entry.action !== 'SYNC_PEOPLE' &&
        entry.action !== 'OMIE_CONTA_PAGAR' &&
        entry.action !== 'IMPORT_OMIE_ADVANCES' &&
        entry.action !== 'OMIE_DZM_OS' &&
        entry.action !== 'OMIE_DZM_NFSE'
      ) return false;
      if (auditActionFilter === 'INCIDENT' && entry.action !== 'OVERWRITE_DETECTED') return false;

      if (term) {
        const haystack = [
          entry.summary,
          entry.details,
          entry.competencia,
          entry.action,
          entry.actor?.userName,
          entry.actor?.userEmail,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [auditLogs, auditFilterScope, auditActionFilter, auditSearchTerm, cleanActiveComp]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* ══ HEADER STICKY MOBILE FIRST ══════════════════════════════════════ */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-6 py-3 shadow-xs space-y-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Esquerda: Voltar ao Início (P0) + Identidade do Módulo */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <Link
              href="/"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50 text-slate-700 hover:text-amber-800 transition-all text-xs font-bold shrink-0 active:scale-95"
            >
              <ChevronLeft size={15} />
              <span>Voltar ao Início</span>
            </Link>

            <div className="w-10 h-10 rounded-2xl bg-blue-600 hidden sm:flex items-center justify-center shadow-sm shrink-0">
              <Building2 size={20} className="text-white" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-sm sm:text-lg font-black text-slate-900 tracking-tight truncate">
                  Gestão de Terceirização
                </h1>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  <ShieldCheck size={11} />
                  Exclusivo CLT
                </span>
                {isTestMode && (
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                    Modo Teste
                  </span>
                )}
                <VersionBadge className="text-[10px] font-mono text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-lg" />
              </div>
              <p className="text-[11px] text-slate-500 truncate hidden sm:block">
                Módulo independente · Folha CLT, VA/VT, Duplo Check por localidade, Repasses e Auditoria (PJ/MEI bloqueado)
              </p>
            </div>
          </div>

          {/* Direita: Controles principais (Mobile First touch >= 44px) */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Competência */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 min-h-[44px] rounded-xl">
              <Calendar size={14} className="text-blue-600 shrink-0" />
              <label htmlFor="terceirizacao-competencia" className="text-[10px] font-bold text-slate-500 uppercase shrink-0">
                Comp.:
              </label>
              <input
                id="terceirizacao-competencia"
                type="month"
                value={competencia}
                onChange={e => setCompetencia(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none"
              />
            </div>

            {/* Recarregar */}
            <button
              type="button"
              onClick={() => loadData(competencia)}
              disabled={loading}
              title="Recarregar dados"
              aria-label="Recarregar dados"
              className="min-w-[44px] min-h-[44px] p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-600 hover:text-slate-900 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin text-blue-600' : ''} />
            </button>

            {/* Importar Planilha / PDF */}
            <input
              ref={spreadsheetInputRef}
              type="file"
              multiple
              accept=".xlsx, .xls, .csv, .pdf"
              className="hidden"
              onChange={handleSpreadsheetUpload}
            />
            <div className="relative inline-flex items-stretch rounded-xl shadow-xs">
              <button
                type="button"
                onClick={() => {
                  setTargetDocType('auto');
                  spreadsheetInputRef.current?.click();
                }}
                disabled={spreadsheetImporting}
                className="min-h-[44px] flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-l-xl text-xs font-bold transition-all active:scale-95 cursor-pointer"
                title="Importar Folha CLT (Extrato Mensal), VA ou VT. PJ/MEI é bloqueado automaticamente."
              >
                <FileSpreadsheet size={14} className={spreadsheetImporting ? 'animate-spin text-emerald-600' : ''} />
                <span>{spreadsheetImporting ? 'Lendo...' : 'Importar PDF / XLSX'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportMenu(prev => !prev)}
                disabled={spreadsheetImporting}
                aria-label="Selecionar tipo de documento para importar"
                className="min-h-[44px] px-2 bg-emerald-50 hover:bg-emerald-100 border border-l-0 border-emerald-200 text-emerald-700 rounded-r-xl transition-all cursor-pointer"
              >
                <ChevronDown size={14} />
              </button>

              {showImportMenu && (
                <div
                  className="absolute right-0 top-full mt-1.5 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-left"
                  onMouseLeave={() => setShowImportMenu(false)}
                >
                  <div className="px-3 py-1 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    3 Relatórios Suportados (Exclusivo CLT)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('auto');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left cursor-pointer"
                  >
                    <Sparkles size={14} className="text-emerald-600 shrink-0" />
                    <div>
                      <div className="font-bold">Auto-detectar Relatório</div>
                      <div className="text-[10px] text-slate-400">Identifica Folha CLT, VA ou VT</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('extrato_mensal');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left cursor-pointer"
                  >
                    <FileText size={14} className="text-blue-600 shrink-0" />
                    <div>
                      <div className="font-bold">1. Folha de Pagamento (Extrato Mensal)</div>
                      <div className="text-[10px] text-slate-400">PDF contábil CLT com proventos, descontos e encargos</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('va');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left cursor-pointer"
                  >
                    <Tag size={14} className="text-amber-600 shrink-0" />
                    <div>
                      <div className="font-bold">2. Vale Alimentação / Refeição (VA/VR)</div>
                      <div className="text-[10px] text-slate-400">Preenche coluna VR na competência atual</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDocType('vt');
                      setShowImportMenu(false);
                      spreadsheetInputRef.current?.click();
                    }}
                    className="w-full px-3 py-2.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors text-left cursor-pointer"
                  >
                    <Building2 size={14} className="text-sky-600 shrink-0" />
                    <div>
                      <div className="font-bold">3. Vale Transporte (VT)</div>
                      <div className="text-[10px] text-slate-400">Preenche coluna VT na competência atual</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Baixar Modelo XLSX */}
            <button
              type="button"
              onClick={exportOutsourcingTemplate}
              className="min-w-[44px] min-h-[44px] p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              title="Baixar planilha modelo Excel (.xlsx) Exclusivo CLT"
              aria-label="Baixar modelo XLSX"
            >
              <Download size={15} />
            </button>

            {/* Exportar PDF */}
            <button
              type="button"
              onClick={() => setIsPdfExportModalOpen(true)}
              disabled={rows.length === 0}
              className="min-h-[44px] flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-black transition-all active:scale-95 shadow-xs cursor-pointer"
            >
              <FileText size={14} />
              <span>Exportar PDF</span>
            </button>

            {/* Copiar resumo */}
            <button
              type="button"
              onClick={handleCopyReport}
              className="min-h-[44px] flex items-center gap-1.5 px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer"
              title="Copiar resumo executivo"
            >
              <Copy size={14} />
              <span className="hidden xl:inline">Copiar Resumo</span>
            </button>

            {/* Reset */}
            <button
              type="button"
              onClick={handleResetSettlement}
              className="min-w-[44px] min-h-[44px] p-2 bg-slate-50 hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-500 hover:text-red-600 rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              title="Recarregar do banco (descarta edições não salvas)"
              aria-label="Resetar edições locais"
            >
              <RotateCcw size={15} />
            </button>

            {/* Sincronizar com People (Explícito) */}
            <button
              type="button"
              onClick={handleSyncToPeople}
              disabled={syncingPeople || saving || rows.length === 0}
              className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase transition-all active:scale-95 shadow-xs cursor-pointer"
              title="Enviar custos CLT desta competência para people_monthly_costs no People (ação explícita)"
            >
              <ArrowUpRight size={14} className={syncingPeople ? 'animate-pulse' : ''} />
              <span>{syncingPeople ? 'Sincronizando...' : 'Sincronizar com People'}</span>
            </button>

            {/* Salvar */}
            <button
              type="button"
              onClick={handleSaveSettlement}
              disabled={saving || syncingPeople}
              className="min-h-[44px] flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl text-xs font-black uppercase transition-all active:scale-95 shadow-sm cursor-pointer"
            >
              <Save size={14} />
              <span>{saving ? 'Salvando...' : 'Salvar Apuração'}</span>
            </button>
          </div>
        </div>

        {/* Barra rápida de competências salvas */}
        {savedCompetences.length > 0 && (
          <div className="max-w-[1440px] mx-auto flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0">
              Competências Salvas:
            </span>
            {savedCompetences.map(comp => {
              const active = comp === cleanActiveComp;
              return (
                <button
                  key={comp}
                  type="button"
                  onClick={() => setCompetencia(comp)}
                  className={`px-2.5 py-1 min-h-[30px] rounded-lg text-[11px] font-bold border transition-all shrink-0 cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                      : 'bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border-slate-200'
                  }`}
                >
                  {formatCompetenciaPtBr(comp)}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* ══ KPI CARDS EXECUTIVOS ════════════════════════════════════════════ */}
      <section className="bg-white border-b border-slate-200 px-3 sm:px-6 py-3">
        <div className="max-w-[1440px] mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-slate-50 border border-blue-100 rounded-2xl px-4 py-3 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wide block">Subtotal Geral (CLT)</span>
              <span className="text-base sm:text-lg font-black text-blue-700 block mt-0.5">{fmt(subtotal)}</span>
              <span className="text-[10px] text-slate-500">Líquido ({fmt(colTotals.valorLiquido)}) + Verbas</span>
            </div>
            <DollarSign size={20} className="text-blue-300 shrink-0" />
          </div>

          <div className="bg-slate-50 border border-amber-100 rounded-2xl px-4 py-3 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wide block">ISS / Impostos</span>
              <span className="text-base sm:text-lg font-black text-amber-600 block mt-0.5">{fmt(calculatedTax)}</span>
              <span className="text-[10px] text-slate-500">{taxInputMode === 'rate' ? `${taxRate}%` : 'Valor fixo'}</span>
            </div>
            <Percent size={20} className="text-amber-300 shrink-0" />
          </div>

          <div className="bg-slate-50 border border-emerald-100 rounded-2xl px-4 py-3 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wide block">Total Apurado</span>
              <span className="text-base sm:text-lg font-black text-emerald-700 block mt-0.5">{fmt(totalApuradoBruto)}</span>
              <span className="text-[10px] text-slate-500">
                + Taxa admin ({adminFeeMode === 'rate' ? `${adminFeeRate}%` : fmt(adminFeeFixedAmount)})
              </span>
            </div>
            <Calculator size={20} className="text-emerald-300 shrink-0" />
          </div>

          <div className={`rounded-2xl px-4 py-3 flex items-center justify-between border ${
            saldoRemanescente <= 0.005 ? 'bg-slate-50 border-emerald-200' : 'bg-red-50/40 border-red-200'
          }`}>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wide block">Saldo Remanescente</span>
              <span className={`text-base sm:text-lg font-black block mt-0.5 ${saldoRemanescente <= 0.005 ? 'text-emerald-600' : 'text-red-600'}`}>
                {fmt(saldoRemanescente)}
              </span>
              <span className="text-[10px] text-slate-500">Repassado: {fmt(totalRepassado)}</span>
            </div>
            {saldoRemanescente <= 0.005 ? (
              <ShieldCheck size={20} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle size={20} className="text-red-400 animate-pulse shrink-0" />
            )}
          </div>
        </div>
      </section>

      {/* ══ NAVEGAÇÃO DE ABAS ═══════════════════════════════════════════════ */}
      <nav className="bg-white border-b border-slate-200 px-3 sm:px-6 overflow-x-auto">
        <div className="max-w-[1440px] mx-auto flex items-center gap-1">
          {([
            { key: 'main',       icon: Users,    label: `Contratados CLT (${rows.length})` },
            { key: 'summary',    icon: Layers,   label: `Resumo por Localidade (${locationSummary.length})` },
            { key: 'settlement', icon: Landmark, label: `Apuração & Repasses (${repassLines.length})` },
            { key: 'audit',      icon: History,  label: `Auditoria & Histórico (${auditLogs.length})` },
          ] as const).map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex items-center gap-1.5 px-4 py-3 min-h-[44px] text-xs font-bold uppercase tracking-wider border-b-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === key
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* ══ BANNERS DE FEEDBACK & BLOQUEIO PJ/MEI ═══════════════════════════ */}
      {saveSuccessMessage && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 sm:px-6 py-2.5 text-emerald-800 text-xs font-bold">
          <div className="max-w-[1440px] mx-auto flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            <span>{saveSuccessMessage}</span>
          </div>
        </div>
      )}

      {blockedPjNotices.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-3 text-amber-950 text-xs">
          <div className="max-w-[1440px] mx-auto flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Ban size={16} className="text-amber-700 shrink-0 mt-0.5" />
              <div>
                <strong className="font-black block">
                  Bloqueio Automático PJ/MEI ({blockedPjNotices.length}{' '}
                  {blockedPjNotices.length === 1 ? 'registro impedido' : 'registros impedidos'})
                </strong>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  A Terceirização é exclusiva para colaboradores CLT. Registros bloqueados:{' '}
                  <strong>{blockedPjNotices.map(b => b.name).join(', ')}</strong>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBlockedPjNotices([])}
              aria-label="Fechar aviso de bloqueio PJ"
              className="p-1.5 text-amber-700 hover:text-amber-950 rounded-lg cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {pendingRestoreReview && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 text-amber-900 text-xs">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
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
              className="px-3 py-1.5 min-h-[40px] bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold uppercase text-[11px] transition-all shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Confirmar e Salvar no Banco'}
            </button>
          </div>
        </div>
      )}

      {/* ══ CONTEÚDO PRINCIPAL ══════════════════════════════════════════════ */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto p-3 sm:p-6 space-y-4">
        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-center gap-3 text-red-700 text-xs font-bold">
            <AlertCircle size={16} className="shrink-0 text-red-500" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-red-400 hover:text-red-700 p-1 cursor-pointer">
              <X size={14} />
            </button>
          </div>
        )}

        {loading && (
          <div className="py-16 text-center space-y-3 bg-white rounded-2xl border border-slate-200">
            <RefreshCw size={28} className="animate-spin text-blue-600 mx-auto" />
            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">
              Carregando dados da competência {formatCompetenciaPtBr(competencia)}...
            </p>
          </div>
        )}

        {!loading && activeTab === 'main' && (
          <div className="space-y-3">
            {/* Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 rounded-2xl p-3 shadow-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleAddManualRow}
                  className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 shadow-xs cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Linha CLT Manual</span>
                </button>

                <button
                  type="button"
                  onClick={() => spreadsheetInputRef.current?.click()}
                  className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet size={14} />
                  <span>Importar XLSX / PDF</span>
                </button>

                {!isAddingCol ? (
                  <button
                    type="button"
                    onClick={() => setIsAddingCol(true)}
                    className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Adicionar Verba</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="Nome da verba..."
                      value={newColName}
                      onChange={e => setNewColName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleAddCustomColumn()}
                      className="min-h-[40px] bg-white border border-blue-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 outline-none w-40 focus:ring-1 focus:ring-blue-100"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomColumn}
                      className="min-h-[40px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      OK
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingCol(false)}
                      className="min-h-[40px] p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>

              <div className="text-xs text-slate-500 font-semibold flex items-center gap-3">
                <span>Líquido: <strong className="text-blue-700">{fmt(colTotals.valorLiquido)}</strong></span>
                <span>Total Geral: <strong className="text-slate-900 font-black">{fmt(subtotal)}</strong></span>
              </div>
            </div>

            {/* Mobile First: Cards Expansíveis (< 768px) */}
            <div className="md:hidden space-y-2.5">
              {rows.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500 space-y-2">
                  <p>Nenhum colaborador CLT lançado para {formatCompetenciaPtBr(competencia)}.</p>
                  <div className="flex flex-col gap-2 pt-2">
                    <button
                      type="button"
                      onClick={handleAddManualRow}
                      className="min-h-[44px] w-full bg-blue-600 text-white rounded-xl font-bold uppercase text-xs"
                    >
                      Adicionar Linha CLT
                    </button>
                    <button
                      type="button"
                      onClick={() => spreadsheetInputRef.current?.click()}
                      className="min-h-[44px] w-full bg-emerald-600 text-white rounded-xl font-bold uppercase text-xs"
                    >
                      Importar Folha PDF / XLSX
                    </button>
                  </div>
                </div>
              ) : (
                rows.map(row => {
                  const rTotal = rowTotalMap.get(row.id) || 0;
                  const isExpanded = expandedMobileRowId === row.id;
                  const isLegacyEstagio = row.employeeType === 'Estagio';
                  return (
                    <div key={row.id} className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {row.isManual ? (
                            <input
                              type="text"
                              value={row.name}
                              onChange={e => handleRowChange(row.id, 'name', e.target.value)}
                              aria-label="Nome do colaborador CLT"
                              className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs font-bold text-slate-900"
                            />
                          ) : (
                            <div className="text-sm font-black text-slate-900 leading-snug">{row.name}</div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                              isLegacyEstagio
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}>
                              {isLegacyEstagio ? 'Estágio (Legado)' : 'CLT'}
                            </span>
                            <span className="text-[11px] text-slate-500">{row.location || 'Matriz'}</span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">Total</span>
                          <span className="text-sm font-black text-emerald-700">{fmt(rTotal)}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-xl p-2 border border-slate-100">
                        <div>
                          <span className="text-slate-400 block">Bruto</span>
                          <strong className="text-blue-700">{fmt(row.valorBruto)}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Líquido</span>
                          <strong className="text-slate-900">{fmt(row.valorLiquido)}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">VA + VT</span>
                          <strong className="text-emerald-700">{fmt((row.valorVR || 0) + (row.valorVT || 0))}</strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedMobileRowId(isExpanded ? null : row.id)}
                          className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ChevronDown size={14} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                          <span>{isExpanded ? 'Recolher Verbas' : 'Editar Verbas'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.id)}
                          aria-label={`Remover ${row.name}`}
                          className="min-w-[44px] min-h-[44px] rounded-xl bg-red-50 text-red-600 hover:bg-red-100 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="pt-2 border-t border-slate-100 space-y-2.5">
                          <div>
                            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Localidade</label>
                            <input
                              type="text"
                              value={row.location}
                              onChange={e => handleRowChange(row.id, 'location', e.target.value)}
                              className="w-full min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-800"
                            />
                          </div>

                          {isLegacyEstagio && (
                            <button
                              type="button"
                              onClick={() => handleRowChange(row.id, 'employeeType', 'CLT')}
                              className="min-h-[40px] w-full px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold cursor-pointer"
                            >
                              Converter Vínculo Legado para CLT
                            </button>
                          )}

                          <div className="grid grid-cols-2 gap-2.5">
                            {([
                              ['Valor Bruto', 'valorBruto'],
                              ['Desconto (-)', 'valorDesconto'],
                              ['Adiantamento', 'valorAjudaCusto'],
                              ['Bônus', 'valorBonus'],
                              ['VR / VA', 'valorVR'],
                              ['VT', 'valorVT'],
                              ['Seguro', 'valorSeguro'],
                              ['FGTS', 'valorFGTS'],
                              ['GPS / INSS', 'valorGPS'],
                              ['13º Salário', 'valorDecTerceiro'],
                              ['Férias', 'valorFerias'],
                              ['Outros', 'valorOutros'],
                              ['Empréstimos', 'valorEmprestimo'],
                            ] as Array<[string, keyof OutsourcingRow]>).map(([label, field]) => (
                              <div key={field} className="space-y-1">
                                <span className="text-[10px] font-bold uppercase text-slate-500 block">{label}</span>
                                <DecimalInput
                                  ariaLabel={`${label} de ${row.name}`}
                                  value={Number(row[field]) || 0}
                                  onChange={v => handleRowChange(row.id, field, v)}
                                  width="w-full"
                                />
                              </div>
                            ))}

                            {customColumns.map(col => (
                              <div key={col.id} className="space-y-1">
                                <span className="text-[10px] font-bold uppercase text-slate-500 block">{col.label}</span>
                                <DecimalInput
                                  ariaLabel={`${col.label} de ${row.name}`}
                                  value={row.customValues?.[col.id] || 0}
                                  onChange={v => handleCustomValueChange(row.id, col.id, v)}
                                  width="w-full"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop: Barra sincronizada + Tabela completa com 3 colunas fixas */}
            <div className="hidden md:block space-y-2">
              <div
                ref={topScrollRef}
                onScroll={handleTopScroll}
                className="w-full overflow-x-auto bg-slate-100 border border-slate-200 rounded-xl shadow-inner cursor-pointer"
                style={{ height: '14px' }}
                title="Barra de rolagem superior sincronizada"
              >
                <div ref={phantomRef} style={{ height: '1px', minWidth: '100%' }} />
              </div>

              <div
                ref={tableScrollRef}
                onScroll={handleTableScroll}
                className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-xs relative"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-3 min-w-[200px] w-[200px] sticky left-0 bg-slate-50 z-30">Contratado CLT</th>
                      <th className="py-3 px-3 min-w-[140px] w-[140px] sticky left-[200px] bg-slate-50 z-30">Localidade</th>
                      <th className="py-3 px-2 text-right min-w-[115px] w-[115px] sticky left-[340px] bg-blue-50 text-blue-700 z-30 border-r border-slate-200 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.06)]">
                        Valor Bruto
                      </th>
                      <th className="py-3 px-2 text-right min-w-[95px] bg-red-50 text-red-700">Desconto (-)</th>
                      <th className="py-3 px-2 text-right min-w-[115px] bg-blue-100/60 text-blue-800 font-black">Valor Líquido</th>
                      <th className="py-3 px-2 min-w-[90px] text-center">Regime</th>
                      <th className="py-3 px-2 text-right min-w-[95px]">Adiantamento</th>
                      <th className="py-3 px-2 text-right min-w-[95px]">Bônus</th>
                      <th className="py-3 px-2 text-right min-w-[85px] bg-emerald-50 text-emerald-700">VR</th>
                      <th className="py-3 px-2 text-right min-w-[85px] bg-emerald-50 text-emerald-700">VT</th>
                      <th className="py-3 px-2 text-right min-w-[85px]">Seguro</th>
                      <th className="py-3 px-2 text-right min-w-[85px] bg-orange-50 text-orange-700">FGTS</th>
                      <th className="py-3 px-2 text-right min-w-[85px] bg-orange-50 text-orange-700">GPS</th>
                      <th className="py-3 px-2 text-right min-w-[85px] bg-sky-50 text-sky-700">13º Sal.</th>
                      <th className="py-3 px-2 text-right min-w-[85px] bg-sky-50 text-sky-700">Férias</th>
                      <th className="py-3 px-2 text-right min-w-[85px]">Outros</th>
                      <th className="py-3 px-2 text-right min-w-[95px] bg-cyan-50 text-cyan-800">Emprést.</th>
                      {customColumns.map(col => (
                        <th key={col.id} className="py-3 px-2 text-right min-w-[95px] bg-slate-50">
                          <div className="flex items-center justify-end gap-1">
                            <span>{col.label}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomColumn(col.id)}
                              className="text-slate-300 hover:text-red-500 p-0.5 cursor-pointer"
                              title="Remover verba"
                            >
                              <X size={10} />
                            </button>
                          </div>
                        </th>
                      ))}
                      <th className="py-3 px-3 text-right min-w-[125px] font-black text-slate-800 bg-white">Total</th>
                      <th className="py-3 px-2 w-10 text-center"></th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={22} className="py-16 text-center text-slate-400 font-medium">
                          Nenhum colaborador CLT encontrado para esta competência.{' '}
                          <button type="button" onClick={handleAddManualRow} className="text-blue-600 underline mr-2 cursor-pointer">
                            Adicionar linha CLT
                          </button>
                          ou{' '}
                          <button type="button" onClick={() => spreadsheetInputRef.current?.click()} className="text-emerald-600 underline font-bold cursor-pointer">
                            importar planilha Excel / PDF
                          </button>.
                        </td>
                      </tr>
                    ) : (
                      rows.map(row => {
                        const rTotal = rowTotalMap.get(row.id) || 0;
                        const isLegacyEstagio = row.employeeType === 'Estagio';
                        return (
                          <tr key={row.id} className="hover:bg-blue-50/30 transition-colors">
                            <td className="py-2 px-3 sticky left-0 min-w-[200px] w-[200px] bg-white z-20">
                              {row.isManual ? (
                                <input
                                  type="text"
                                  value={row.name}
                                  onChange={e => handleRowChange(row.id, 'name', e.target.value)}
                                  className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:border-blue-400"
                                />
                              ) : (
                                <span className="font-semibold text-slate-800 block truncate" title={row.name}>
                                  {row.name}
                                </span>
                              )}
                            </td>

                            <td className="py-2 px-3 sticky left-[200px] min-w-[140px] w-[140px] bg-white z-20">
                              <input
                                type="text"
                                value={row.location}
                                onChange={e => handleRowChange(row.id, 'location', e.target.value)}
                                className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 outline-none focus:border-blue-300"
                              />
                            </td>

                            <td className="py-2 px-2 text-right sticky left-[340px] min-w-[115px] w-[115px] bg-blue-50/70 z-20 border-r border-slate-200 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.06)]">
                              <DecimalInput
                                value={row.valorBruto}
                                onChange={v => handleRowChange(row.id, 'valorBruto', v)}
                                width="w-24"
                                className="font-bold text-blue-800"
                              />
                            </td>

                            <td className="py-2 px-2 text-right bg-red-50/40">
                              <DecimalInput
                                value={row.valorDesconto}
                                onChange={v => handleRowChange(row.id, 'valorDesconto', v)}
                                width="w-20"
                                className="text-red-700"
                              />
                            </td>

                            <td className="py-2 px-2 text-right bg-blue-100/40">
                              <span className="text-xs font-black text-blue-900 px-2 py-1 bg-white border border-blue-200 rounded-lg inline-block w-24 text-right">
                                {fmt(row.valorLiquido)}
                              </span>
                            </td>

                            <td className="py-2 px-2 text-center">
                              {isLegacyEstagio ? (
                                <button
                                  type="button"
                                  onClick={() => handleRowChange(row.id, 'employeeType', 'CLT')}
                                  title="Registro legado de competência histórica. Clique para converter para CLT."
                                  className="px-2 py-1 rounded-full bg-amber-50 hover:bg-blue-50 text-amber-800 hover:text-blue-700 border border-amber-200 text-[10px] font-black cursor-pointer"
                                >
                                  Estágio
                                </button>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-black uppercase">
                                  CLT
                                </span>
                              )}
                            </td>

                            <td className="py-2 px-2 text-right">
                              <DecimalInput value={row.valorAjudaCusto} onChange={v => handleRowChange(row.id, 'valorAjudaCusto', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <DecimalInput value={row.valorBonus} onChange={v => handleRowChange(row.id, 'valorBonus', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-emerald-50/40">
                              <DecimalInput value={row.valorVR} onChange={v => handleRowChange(row.id, 'valorVR', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-emerald-50/40">
                              <DecimalInput value={row.valorVT} onChange={v => handleRowChange(row.id, 'valorVT', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <DecimalInput value={row.valorSeguro} onChange={v => handleRowChange(row.id, 'valorSeguro', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-orange-50/40">
                              <DecimalInput value={row.valorFGTS} onChange={v => handleRowChange(row.id, 'valorFGTS', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-orange-50/40">
                              <DecimalInput value={row.valorGPS} onChange={v => handleRowChange(row.id, 'valorGPS', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-sky-50/40">
                              <DecimalInput value={row.valorDecTerceiro} onChange={v => handleRowChange(row.id, 'valorDecTerceiro', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-sky-50/40">
                              <DecimalInput value={row.valorFerias} onChange={v => handleRowChange(row.id, 'valorFerias', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <DecimalInput value={row.valorOutros} onChange={v => handleRowChange(row.id, 'valorOutros', v)} width="w-20" />
                            </td>
                            <td className="py-2 px-2 text-right bg-cyan-50/40">
                              <DecimalInput value={row.valorEmprestimo} onChange={v => handleRowChange(row.id, 'valorEmprestimo', v)} width="w-20" />
                            </td>
                            {customColumns.map(col => (
                              <td key={col.id} className="py-2 px-2 text-right bg-slate-50/60">
                                <DecimalInput
                                  value={row.customValues?.[col.id] || 0}
                                  onChange={v => handleCustomValueChange(row.id, col.id, v)}
                                  width="w-20"
                                />
                              </td>
                            ))}
                            <td className="py-2 px-3 text-right font-black text-emerald-700">{fmt(rTotal)}</td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.id)}
                                className="text-slate-300 hover:text-red-500 p-1.5 transition-colors cursor-pointer"
                                title="Remover linha"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>

                  <tfoot>
                    <tr className="bg-blue-600 text-white text-[10px] font-black uppercase tracking-wider border-t-2 border-blue-500">
                      <td className="py-3 px-3 sticky left-0 min-w-[200px] w-[200px] bg-blue-600 z-30">TOTAIS ({rows.length})</td>
                      <td className="py-3 px-3 sticky left-[200px] min-w-[140px] w-[140px] bg-blue-600 z-30">—</td>
                      <td className="py-3 px-2 text-right sticky left-[340px] min-w-[115px] w-[115px] bg-blue-700 z-30 border-r border-blue-500 shadow-[3px_0_5px_-2px_rgba(0,0,0,0.15)]">
                        {fmt(colTotals.valorBruto)}
                      </td>
                      <td className="py-3 px-2 text-right bg-blue-700/80">{fmt(colTotals.valorDesconto)}</td>
                      <td className="py-3 px-2 text-right bg-blue-800 font-black">{fmt(colTotals.valorLiquido)}</td>
                      <td className="py-3 px-2 text-center">CLT</td>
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
          </div>
        )}

        {!loading && activeTab === 'summary' && (
          <div className="space-y-4">
            <div className="bg-white border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <CheckCircle2 size={22} className="text-emerald-500 shrink-0" />
                <div>
                  <h2 className="text-xs font-black text-slate-800 uppercase tracking-wider">Duplo Check por Localidade</h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Consolidação por local de atendimento. O total valida o valor da apuração principal.
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Validado</span>
                <span className="text-lg font-black text-emerald-700">{fmt(subtotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {locationSummary.length === 0 ? (
                <div className="col-span-2 py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
                  Sem dados de localidade disponíveis.
                </div>
              ) : (
                locationSummary.map((ls, idx) => {
                  const pct = subtotal > 0 ? (ls.total / subtotal) * 100 : 0;
                  const colorAccents = ['border-blue-500', 'border-emerald-500', 'border-orange-500', 'border-sky-500', 'border-teal-500'];
                  const accent = colorAccents[idx % colorAccents.length];
                  return (
                    <div key={ls.location} className={`bg-white border border-slate-200 rounded-2xl p-4 shadow-xs border-l-4 ${accent}`}>
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <MapPin size={14} className="text-slate-400" />
                          <span className="font-black text-slate-800 text-sm">{ls.location}</span>
                          <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold">
                            {ls.count} CLT
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-base font-black text-slate-900">{fmt(ls.total)}</span>
                          <span className="text-[10px] text-slate-400 block">{pct.toFixed(1)}% do total</span>
                        </div>
                      </div>

                      <div className="h-1.5 bg-slate-100 rounded-full mb-3 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-blue-500 to-emerald-500 rounded-full transition-all"
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                        {[
                          { label: 'Bruto', value: ls.valorBruto, color: 'text-blue-700' },
                          { label: 'Líquido', value: ls.valorLiquido, color: 'text-blue-900 font-black' },
                          { label: 'Adiant.', value: ls.valorAjudaCusto, color: 'text-slate-700' },
                          { label: 'VR', value: ls.valorVR, color: 'text-emerald-700' },
                          { label: 'VT', value: ls.valorVT, color: 'text-emerald-700' },
                          { label: 'FGTS', value: ls.valorFGTS, color: 'text-orange-700' },
                          { label: 'GPS', value: ls.valorGPS, color: 'text-orange-700' },
                          { label: '13º', value: ls.valorDecTerceiro, color: 'text-sky-700' },
                        ].map(({ label, value, color }) =>
                          value > 0 ? (
                            <div key={label} className="bg-slate-50 rounded-lg p-1.5 text-center border border-slate-100">
                              <span className="text-slate-400 block">{label}</span>
                              <span className={`font-bold ${color} block`}>{fmt(value)}</span>
                            </div>
                          ) : null
                        )}
                      </div>

                      <div className="mt-3 flex justify-end">
                        <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                          <CheckCircle2 size={10} /> Duplo Check OK
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto shadow-xs">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Localidade</th>
                    <th className="py-3 px-3 text-center">Contratados</th>
                    <th className="py-3 px-3 text-right">Valor Bruto</th>
                    <th className="py-3 px-3 text-right">Descontos</th>
                    <th className="py-3 px-3 text-right">Valor Líquido</th>
                    <th className="py-3 px-3 text-right">Benefícios</th>
                    <th className="py-3 px-3 text-right">Encargos</th>
                    <th className="py-3 px-3 text-right">Provisões</th>
                    <th className="py-3 px-3 text-right">Empréstimos</th>
                    <th className="py-3 px-4 text-right font-black text-slate-800">Total Localidade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {locationSummary.map((ls, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-bold text-slate-800 flex items-center gap-1.5">
                        <Building2 size={12} className="text-slate-400 shrink-0" />
                        {ls.location}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full text-[10px] font-bold">
                          {ls.count} pss
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right text-blue-700 font-semibold">{fmt(ls.valorBruto || 0)}</td>
                      <td className="py-3 px-3 text-right text-red-600 font-semibold">{fmt(ls.valorDesconto || 0)}</td>
                      <td className="py-3 px-3 text-right text-blue-900 font-black">{fmt(ls.valorLiquido || 0)}</td>
                      <td className="py-3 px-3 text-right text-emerald-700 font-semibold">
                        {fmt((ls.valorVR || 0) + (ls.valorVT || 0) + (ls.valorSeguro || 0))}
                      </td>
                      <td className="py-3 px-3 text-right text-orange-700 font-semibold">
                        {fmt((ls.valorFGTS || 0) + (ls.valorGPS || 0))}
                      </td>
                      <td className="py-3 px-3 text-right text-sky-700 font-semibold">
                        {fmt((ls.valorDecTerceiro || 0) + (ls.valorFerias || 0))}
                      </td>
                      <td className="py-3 px-3 text-right text-cyan-700 font-semibold">{fmt(ls.valorEmprestimo || 0)}</td>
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

        {!loading && activeTab === 'settlement' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
                <h2 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <Percent size={14} className="text-blue-600" /> Configurações de Encargos &amp; Taxas
                </h2>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-amber-800 tracking-wider block">ISS / Impostos</span>
                      <div className="flex items-center gap-2 mt-1">
                        <button
                          type="button"
                          onClick={() => setTaxInputMode(prev => (prev === 'rate' ? 'amount' : 'rate'))}
                          className="min-h-[32px] whitespace-nowrap shrink-0 text-[10px] font-bold uppercase px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition-all cursor-pointer"
                        >
                          {taxInputMode === 'rate' ? '% Alíquota' : 'R$ Fixo'}
                        </button>
                        {taxInputMode === 'rate' ? (
                          <div className="flex items-center gap-1">
                            <DecimalInput value={taxRate} onChange={setTaxRate} width="w-20" className="border-amber-200 font-bold" />
                            <span className="text-xs font-bold text-amber-700">%</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-amber-700">R$</span>
                            <DecimalInput value={taxFixedAmount} onChange={setTaxFixedAmount} width="w-28" className="border-amber-200 font-bold" />
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-amber-700 block">Total ISS</span>
                      <span className="text-sm font-black text-amber-800">{fmt(calculatedTax)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-blue-800 tracking-wider block">Taxa Administrativa</span>
                      <div className="flex items-center gap-2 mt-1">
                        <button
                          type="button"
                          onClick={() => setAdminFeeMode(prev => (prev === 'rate' ? 'amount' : 'rate'))}
                          className="min-h-[32px] whitespace-nowrap shrink-0 text-[10px] font-bold uppercase px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 border border-blue-300 hover:bg-blue-200 transition-all cursor-pointer"
                        >
                          {adminFeeMode === 'rate' ? '% Alíquota' : 'R$ Fixo'}
                        </button>
                        {adminFeeMode === 'rate' ? (
                          <div className="flex items-center gap-1">
                            <DecimalInput value={adminFeeRate} onChange={setAdminFeeRate} width="w-20" className="border-blue-200 font-bold" />
                            <span className="text-xs font-bold text-blue-700">%</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-blue-700">R$</span>
                            <DecimalInput value={adminFeeFixedAmount} onChange={setAdminFeeFixedAmount} width="w-28" className="border-blue-200 font-bold" />
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-blue-700 block">Total Admin</span>
                      <span className="text-sm font-black text-blue-800">{fmt(calculatedAdminFee)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
                <h2 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <Calculator size={14} className="text-emerald-600" /> Resumo Financeiro
                </h2>

                <div className="space-y-2 text-xs">
                  {[
                    { label: 'Valor Bruto Total', value: colTotals.valorBruto, color: 'text-slate-700' },
                    { label: 'Descontos de Folha (-)', value: colTotals.valorDesconto, color: 'text-red-600' },
                    { label: 'Valor Líquido', value: colTotals.valorLiquido, color: 'text-blue-800 font-bold' },
                    { label: 'Subtotal Geral (Líquido + Valores)', value: subtotal, color: 'text-slate-900 font-bold' },
                    { label: `ISS / Impostos (${taxInputMode === 'rate' ? `${taxRate.toFixed(2)}%` : 'Fixo'})`, value: calculatedTax, color: 'text-amber-600' },
                    { label: `Taxa Administrativa (${adminFeeMode === 'rate' ? `${adminFeeRate.toFixed(2)}%` : fmt(adminFeeFixedAmount)})`, value: calculatedAdminFee, color: 'text-blue-600' },
                  ].map(({ label, value, color }) => (
                    <div key={label} className="flex items-center justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">{label}</span>
                      <span className={`font-bold ${color}`}>{fmt(value)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3 mt-2">
                    <span className="font-black text-emerald-800 uppercase tracking-wider">TOTAL APURADO</span>
                    <span className="text-lg font-black text-emerald-700">{fmt(totalApuradoBruto)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Repasses efetuados */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <Landmark size={14} className="text-blue-600" /> Repasses Efetuados
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  {omieLinkedTitleIds.length > 0 && (
                    <button
                      type="button"
                      disabled={checkingOmieStatusIds.length > 0}
                      onClick={() => handleRefreshOmieStatuses()}
                      className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 disabled:opacity-50 rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
                    >
                      <RefreshCw size={14} className={checkingOmieStatusIds.length > 0 ? 'animate-spin' : ''} />
                      <span>Atualizar Status Omie</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOmieAdvancesModalOpen(true)}
                    className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
                  >
                    <Landmark size={14} />
                    <span>Antecipações DZM (Omie)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRepassAiModalOpen(true)}
                    className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
                  >
                    <Sparkles size={14} />
                    <span>Importar com IA</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddRepassLine}
                    className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Novo Repasse</span>
                  </button>
                </div>
              </div>

              {/* Cards Mobile de Repasses */}
              <div className="md:hidden space-y-2.5">
                {repassLines.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
                    Nenhum repasse inserido.
                  </div>
                ) : (
                  repassLines.map(line => (
                    <div key={line.id} className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="date"
                          value={line.date}
                          onChange={e => handleRepassLineChange(line.id, 'date', e.target.value)}
                          className="min-h-[40px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveRepassLine(line.id)}
                          aria-label="Remover repasse"
                          className="min-w-[40px] min-h-[40px] text-red-500 bg-white border border-slate-200 rounded-lg flex items-center justify-center"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <select
                        value={line.bank}
                        onChange={e => handleRepassLineChange(line.id, 'bank', e.target.value)}
                        className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-800"
                      >
                        {BANK_OPTIONS.map(b => <option key={b} value={b}>{b}</option>)}
                      </select>
                      <input
                        type="text"
                        placeholder="Observações / Ref."
                        value={line.notes}
                        onChange={e => handleRepassLineChange(line.id, 'notes', e.target.value)}
                        className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-700"
                      />
                      {renderRepassOmieBadge(line)}
                      <DecimalInput
                        value={line.amount}
                        onChange={v => handleRepassLineChange(line.id, 'amount', v)}
                        width="w-full"
                        className="font-bold text-emerald-700 bg-white"
                      />
                    </div>
                  ))
                )}
              </div>

              {/* Tabela Desktop de Repasses */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4 min-w-[140px]">Data do Repasse</th>
                      <th className="py-3 px-4 min-w-[160px]">Banco de Origem</th>
                      <th className="py-3 px-4 min-w-[220px]">Observações / Ref.</th>
                      <th className="py-3 px-4 text-right min-w-[140px]">Valor (R$)</th>
                      <th className="py-3 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {repassLines.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          Nenhum repasse inserido. Clique em &quot;Novo Repasse&quot; para registrar pagamentos.
                        </td>
                      </tr>
                    ) : (
                      repassLines.map(line => (
                        <tr key={line.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-4">
                            <input
                              type="date"
                              value={line.date}
                              onChange={e => handleRepassLineChange(line.id, 'date', e.target.value)}
                              className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-400"
                            />
                          </td>
                          <td className="py-2.5 px-4">
                            <select
                              value={line.bank}
                              onChange={e => handleRepassLineChange(line.id, 'bank', e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-blue-400"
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
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-400"
                            />
                            {renderRepassOmieBadge(line)}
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
                              type="button"
                              onClick={() => handleRemoveRepassLine(line.id)}
                              className="text-slate-300 hover:text-red-500 p-1.5 transition-colors cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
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

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {omieLinkedTitleIds.length > 0 && (
                    <button
                      type="button"
                      disabled={checkingOmieStatusIds.length > 0}
                      onClick={() => handleRefreshOmieStatuses()}
                      className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 disabled:opacity-50 rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
                    >
                      <RefreshCw size={14} className={checkingOmieStatusIds.length > 0 ? 'animate-spin' : ''} />
                      <span>Atualizar Status Omie</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOmieAdvancesModalOpen(true)}
                    className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    <Landmark size={15} />
                    <span>Antecipações DZM (Omie)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRepassAiModalOpen(true)}
                    className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    <Sparkles size={15} />
                    <span>Importar com IA</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddRepassLine}
                    className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>Novo Repasse</span>
                  </button>
                </div>
                <span className="text-xs text-slate-500 font-medium">
                  {repassLines.length} {repassLines.length === 1 ? 'repasse cadastrado' : 'repasses cadastrados'}
                </span>
              </div>
            </div>

            <div className={`p-5 sm:p-6 rounded-3xl border flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-5 shadow-xs ${
              saldoRemanescente <= 0.005 ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'
            }`}>
              <div className="flex items-start sm:items-center gap-3">
                {saldoRemanescente <= 0.005 ? (
                  <CheckCircle2 className="text-emerald-600 shrink-0" size={24} />
                ) : (
                  <AlertCircle className="text-red-500 shrink-0" size={24} />
                )}
                <div className="space-y-1">
                  <h3 className={`text-xs font-black uppercase tracking-wider ${
                    saldoRemanescente <= 0.005 ? 'text-emerald-800' : 'text-red-700'
                  }`}>
                    {saldoRemanescente <= 0.005 ? 'Apuração Quitada — Sem Pendências' : 'Apuração com Saldo Devedor Pendente'}
                  </h3>
                  <p className={`text-xs ${saldoRemanescente <= 0.005 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {saldoRemanescente <= 0.005
                      ? 'Todos os repasses cobrem integralmente o Total Apurado.'
                      : `Resta repassar ${fmt(saldoRemanescente)} para quitar a competência ${competencia}.`}
                  </p>
                  {currentCompOmieLogs.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                      <Landmark size={11} />
                      {currentCompOmieLogs.length} lançamento(s) Omie nesta competência · último: {currentCompOmieLogs[0].summary}
                    </span>
                  )}
                  {currentCompDzmOsLogs.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <FileText size={11} />
                      {currentCompDzmOsLogs.length} OS DZM registrada(s) · última: {currentCompDzmOsLogs[0].summary}
                    </span>
                  )}
                  {currentCompDzmNfseLogs.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                      <FileCheck2 size={11} />
                      {currentCompDzmNfseLogs.length} NFS-e DZM registrada(s) · última: {currentCompDzmNfseLogs[0].summary}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 shrink-0">
                <div className="text-center">
                  <span className={`text-[10px] font-bold uppercase tracking-widest block ${
                    saldoRemanescente <= 0.005 ? 'text-emerald-700' : 'text-red-500'
                  }`}>
                    Saldo Remanescente
                  </span>
                  <span className={`text-2xl sm:text-3xl font-black block mt-0.5 ${
                    saldoRemanescente <= 0.005 ? 'text-emerald-700' : 'text-red-600'
                  }`}>
                    {fmt(saldoRemanescente)}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saldoRemanescente <= 0.005}
                    onClick={() => setIsOmiePayableModalOpen(true)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider shadow-xs inline-flex flex-col items-center justify-center transition-all active:scale-95 disabled:active:scale-100 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowUpRight size={15} />
                      <span>Lançar Saldo no Omie</span>
                    </span>
                    <span className={`text-[9px] font-semibold normal-case tracking-normal mt-0.5 ${
                      saldoRemanescente > 0.005 ? 'text-blue-100' : 'text-slate-500'
                    }`}>
                      {saldoRemanescente > 0.005
                        ? 'Mar Brasil · Omie.CASH · Climatização B2G'
                        : 'Sem saldo pendente para lançar'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={saldoRemanescente > 0.005 || totalRepassado <= 0}
                    onClick={() => setIsDzmOsModalOpen(true)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider shadow-xs inline-flex flex-col items-center justify-center transition-all active:scale-95 disabled:active:scale-100 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FileText size={15} />
                      <span>Gerar OS DZM (NF)</span>
                    </span>
                    <span className={`text-[9px] font-semibold normal-case tracking-normal mt-0.5 ${
                      saldoRemanescente <= 0.005 && totalRepassado > 0 ? 'text-emerald-100' : 'text-slate-500'
                    }`}>
                      {saldoRemanescente <= 0.005 && totalRepassado > 0
                        ? 'DZM → MBR · Somente OS · Caixinha'
                        : 'Disponível após quitar o saldo'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInitialNfseOsCode(null);
                      setIsDzmNfseModalOpen(true);
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-black uppercase tracking-wider shadow-xs inline-flex flex-col items-center justify-center transition-all active:scale-95 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FileCheck2 size={15} />
                      <span>Emitir NF (Faturar OS)</span>
                    </span>
                    <span className="text-[9px] font-semibold normal-case tracking-normal mt-0.5 text-teal-100">
                      DZM → MBR · NFS-e + Data Registro CR
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {!loading && activeTab === 'audit' && (
          <div className="space-y-5">
            {/* Operador da sessão */}
            <div className="bg-white border border-blue-200 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <UserCheck size={19} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
                    <span className="text-sm font-black text-slate-900 truncate">
                      {currentActor?.userName || 'Carregando operador...'}
                    </span>
                    {currentActor?.userEmail && (
                      <span className="text-xs text-slate-500 truncate">({currentActor.userEmail})</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!isEditingOperator ? (
                  <button
                    type="button"
                    onClick={() => setIsEditingOperator(true)}
                    className="px-3 py-2 min-h-[44px] bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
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
                      className="bg-slate-50 border border-blue-300 rounded-xl px-3 py-2 min-h-[44px] text-xs text-slate-800 outline-none focus:ring-1 focus:ring-blue-200 flex-1 sm:w-48"
                    />
                    <button
                      type="button"
                      onClick={handleSaveOperatorName}
                      className="px-3 py-2 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Aplicar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingOperator(false);
                        setOperatorDraft(OutsourcingAuditService.getOperatorOverride());
                      }}
                      className="px-2.5 py-2 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Cards de Integridade */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-xs flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Proteção Anti-Sobrescrita
                  </span>
                  <span className="text-sm font-black text-emerald-700 block mt-0.5">
                    Exclusivo CLT &amp; Sync Explícito
                  </span>
                  <p className="text-[11px] text-slate-500 mt-1">
                    PJ/MEI é bloqueado na origem e o People só recebe custos quando você clicar em &quot;Sincronizar com People&quot;.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-blue-200 rounded-2xl p-4 shadow-xs flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Database size={18} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Snapshots ({cleanActiveComp})
                  </span>
                  <span className="text-sm font-black text-blue-700 block mt-0.5">
                    {competenceSnapshots.length} {competenceSnapshots.length === 1 ? 'versão salva' : 'versões salvas'}
                  </span>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {savedTimestamp
                      ? `Último save: ${new Date(savedTimestamp).toLocaleString('pt-BR')}`
                      : 'Nenhum salvamento registrado na nuvem ainda.'}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-amber-200 rounded-2xl p-4 shadow-xs flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <History size={18} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Trilha de Auditoria
                  </span>
                  <span className="text-sm font-black text-slate-900 block mt-0.5">
                    {auditLogs.length} {auditLogs.length === 1 ? 'evento registrado' : 'eventos registrados'}
                  </span>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Rastreamento de importações, salvamentos, sincronizações com People e restaurações.
                  </p>
                </div>
              </div>
            </div>

            {/* Snapshots */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <RotateCcw size={14} className="text-blue-600" />
                    Versões Salvas — Snapshots de Segurança ({cleanActiveComp})
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Restaure em 1 clique qualquer versão anterior preservada antes de alterações ou importações.
                  </p>
                </div>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full self-start sm:self-auto">
                  {competenceSnapshots.length} / 10 slots
                </span>
              </div>

              {competenceSnapshots.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  Nenhum snapshot anterior salvo para a competência {cleanActiveComp}.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {competenceSnapshots.map((snap, idx) => (
                    <div
                      key={snap.id}
                      className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                        idx === 0 ? 'bg-blue-50/30 border-blue-200' : 'bg-slate-50/50 border-slate-200'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-black text-slate-900">{snap.label}</span>
                          <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                            <Clock size={10} />
                            {new Date(snap.created_at).toLocaleString('pt-BR')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">{snap.reason}</p>
                        {snap.actor?.userName && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
                            <UserCheck size={10} />
                            <span>{snap.actor.userName}</span>
                          </div>
                        )}

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                          <div className="bg-white rounded-xl p-2 border border-slate-100">
                            <span className="text-[9px] uppercase font-bold text-slate-400 block">Contratados</span>
                            <span className="text-xs font-black text-slate-800">{snap.metrics?.rowsCount ?? 0}</span>
                          </div>
                          <div className="bg-white rounded-xl p-2 border border-slate-100">
                            <span className="text-[9px] uppercase font-bold text-slate-400 block">Bruto</span>
                            <span className="text-[11px] font-bold text-blue-700 block">{fmt(snap.metrics?.valorBruto ?? 0)}</span>
                          </div>
                          <div className="bg-white rounded-xl p-2 border border-slate-100">
                            <span className="text-[9px] uppercase font-bold text-slate-400 block">VA + VT</span>
                            <span className="text-[11px] font-bold text-emerald-700 block">
                              {fmt((snap.metrics?.valorVR ?? 0) + (snap.metrics?.valorVT ?? 0))}
                            </span>
                          </div>
                          <div className="bg-white rounded-xl p-2 border border-slate-100">
                            <span className="text-[9px] uppercase font-bold text-slate-400 block">Repassado</span>
                            <span className="text-[11px] font-bold text-slate-900 block">{fmt(snap.metrics?.totalRepassado ?? 0)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <span className="text-[11px] text-slate-500 font-semibold">
                          Total Apurado: <strong className="text-slate-900">{fmt(snap.metrics?.totalApuradoBruto ?? 0)}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRestoreSnapshot(snap)}
                          className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold uppercase transition-all active:scale-95 cursor-pointer"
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

            {/* Trilha de Auditoria */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <FileText size={14} className="text-emerald-600" />
                    Log de Auditoria &amp; Operações
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Histórico relacional de importações, salvamentos, sincronizações com People e restaurações.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setAuditFilterScope('current')}
                      className={`px-3 py-1.5 min-h-[38px] rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        auditFilterScope === 'current' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Competência {cleanActiveComp}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuditFilterScope('all')}
                      className={`px-3 py-1.5 min-h-[38px] rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        auditFilterScope === 'all' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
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
                    className="flex items-center gap-1.5 px-3 py-2 min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Exportar CSV ({filteredAuditLogs.length})</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {([
                    { key: 'ALL', label: 'Todos' },
                    { key: 'SAVE', label: 'Salvamentos' },
                    { key: 'SYNC', label: 'Sincronizações' },
                    { key: 'IMPORT', label: 'Importações' },
                    { key: 'RESTORE', label: 'Restaurações' },
                    { key: 'INCIDENT', label: 'Incidentes' },
                  ] as const).map(opt => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setAuditActionFilter(opt.key)}
                      className={`px-3 py-1.5 min-h-[38px] rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        auditActionFilter === opt.key
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-white text-slate-500 border-slate-200 hover:text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearchTerm}
                    onChange={e => setAuditSearchTerm(e.target.value)}
                    placeholder="Buscar por resumo, competência ou usuário..."
                    aria-label="Buscar nos logs de auditoria"
                    className="w-full pl-9 pr-3 py-2 min-h-[44px] text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-400"
                  />
                </div>
              </div>

              {filteredAuditLogs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  Nenhum evento de auditoria registrado para este filtro.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredAuditLogs.map(entry => {
                    const badge = AUDIT_ACTION_BADGE[entry.action] || {
                      label: entry.action,
                      cls: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    return (
                      <div key={entry.id} className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 bg-slate-50/40 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                              Comp. {entry.competencia}
                            </span>
                            {entry.actor?.userName && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 border border-blue-100 text-blue-700">
                                <UserCheck size={10} />
                                <span>{entry.actor.userName}</span>
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                            <Clock size={11} />
                            {new Date(entry.timestamp).toLocaleString('pt-BR')}
                          </span>
                        </div>

                        <p className="text-xs font-bold text-slate-900">{entry.summary}</p>
                        {entry.details && <p className="text-[11px] text-slate-600 leading-relaxed">{entry.details}</p>}

                        {entry.metrics && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-slate-700">
                              Colab: {entry.metrics.rowsCount}
                            </span>
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-blue-700">
                              Bruto: {fmt(entry.metrics.valorBruto)}
                            </span>
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-slate-700">
                              Líq: {fmt(entry.metrics.valorLiquido)}
                            </span>
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-emerald-700">
                              VA: {fmt(entry.metrics.valorVR)}
                            </span>
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-emerald-700">
                              VT: {fmt(entry.metrics.valorVT)}
                            </span>
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-slate-900">
                              Apurado: {fmt(entry.metrics.totalApuradoBruto)}
                            </span>
                            <span className="bg-white border border-slate-200 px-2 py-0.5 rounded-md font-semibold text-amber-700">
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
      </main>

      {/* ══ FOOTER ══════════════════════════════════════════════════════════ */}
      <footer className="bg-white border-t border-slate-200 px-4 sm:px-6 py-3.5 text-xs">
        <div className="max-w-[1440px] mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 font-medium">
            <span>Competência: <strong className="text-slate-800">{formatCompetenciaPtBr(competencia)}</strong></span>
            <span>Contratados CLT: <strong className="text-slate-800">{rows.length}</strong></span>
            {savedTimestamp && (
              <span className="text-emerald-700 font-bold flex items-center gap-1">
                <Check size={12} />
                Salvo em {new Date(savedTimestamp).toLocaleDateString('pt-BR')} às{' '}
                {new Date(savedTimestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
            {lastPeopleSyncAt && (
              <span className="text-teal-700 font-bold flex items-center gap-1">
                <ArrowUpRight size={12} />
                People sincronizado em {new Date(lastPeopleSyncAt).toLocaleDateString('pt-BR')} às{' '}
                {new Date(lastPeopleSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
            <button
              type="button"
              onClick={handleSyncToPeople}
              disabled={syncingPeople || saving || rows.length === 0}
              className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl font-black uppercase text-xs transition-all active:scale-95 cursor-pointer"
            >
              <ArrowUpRight size={14} />
              <span>{syncingPeople ? 'Sincronizando...' : 'Sincronizar com People'}</span>
            </button>
            <button
              type="button"
              onClick={handleSaveSettlement}
              disabled={saving || syncingPeople}
              className="min-h-[44px] flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-black uppercase text-xs transition-all active:scale-95 shadow-xs cursor-pointer"
            >
              <Save size={14} />
              <span>{saving ? 'Salvando...' : 'Salvar Apuração'}</span>
            </button>
          </div>
        </div>
      </footer>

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

      {isRepassAiModalOpen && (
        <OutsourcingRepassAiModal
          competencia={competencia}
          totalApuradoBruto={totalApuradoBruto}
          existingRepassLines={repassLines}
          onClose={() => setIsRepassAiModalOpen(false)}
          onApply={handleApplyAiRepasses}
        />
      )}

      {isOmiePayableModalOpen && (
        <OutsourcingOmiePayableModal
          competencia={competencia}
          totalApuradoBruto={totalApuradoBruto}
          totalRepassado={totalRepassado}
          saldoRemanescente={saldoRemanescente}
          rowsCount={rows.length}
          isTestMode={isTestMode}
          previousOmieLogs={currentCompOmieLogs}
          onClose={() => setIsOmiePayableModalOpen(false)}
          onSuccess={handleOmiePayableSuccess}
        />
      )}

      {isOmieAdvancesModalOpen && (
        <OutsourcingOmieAdvancesModal
          competencia={competencia}
          saldoRemanescente={saldoRemanescente}
          existingRepassLines={repassLines}
          isTestMode={isTestMode}
          onClose={() => setIsOmieAdvancesModalOpen(false)}
          onLaunchResidualOmie={() => {
            setIsOmieAdvancesModalOpen(false);
            setIsOmiePayableModalOpen(true);
          }}
          onApply={handleApplyOmieAdvances}
        />
      )}

      {isDzmOsModalOpen && (
        <OutsourcingDzmOsModal
          competencia={competencia}
          totalRepassado={totalRepassado}
          repassLines={repassLines}
          isTestMode={isTestMode}
          previousDzmOsLogs={currentCompDzmOsLogs}
          onClose={() => setIsDzmOsModalOpen(false)}
          onSuccess={handleDzmOsSuccess}
          onProceedToInvoice={(receipt) => {
            setIsDzmOsModalOpen(false);
            setInitialNfseOsCode(receipt.codigoOsOmie || null);
            setIsDzmNfseModalOpen(true);
          }}
        />
      )}

      {isDzmNfseModalOpen && (
        <OutsourcingDzmNfseModal
          competencia={competencia}
          isTestMode={isTestMode}
          initialOsCode={initialNfseOsCode}
          previousNfseLogs={currentCompDzmNfseLogs}
          onClose={() => {
            setIsDzmNfseModalOpen(false);
            setInitialNfseOsCode(null);
          }}
          onSuccess={handleDzmNfseSuccess}
        />
      )}
    </div>
  );
};
