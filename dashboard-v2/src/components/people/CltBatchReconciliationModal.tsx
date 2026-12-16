"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GitCompare,
  History,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Table,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  CltAuditCategory,
  CltBatchWarning,
  CltExtractedEntry,
  CltParsedFileResult,
  CltPayrollExceptionRubrica,
  CltPayrollPayload,
  PayrollExceptionBlock,
} from "@/services/people-clt-batch-parser.service";
import {
  applyLearnedRulesToPayrollPayload,
  loadLearnedPayrollRubricaRules,
  normalizePayrollRubricaRuleKey,
  PAYROLL_EXCEPTION_BLOCK_LABELS,
  recomputePayrollPayloadFromExceptions,
  saveLearnedPayrollRubricaRule,
  type LearnedPayrollRubricaRule,
} from "@/services/people-clt-payroll-exceptions.service";
import {
  buildPendingDivergencesFromAuditReport,
  buildSubDiffExecutiveExplanation,
  deserializeRobotAuditSession,
  generateRobotAuditReportCsv,
  generateRobotAuditReportHtml,
  ROBOT_AUDIT_SESSION_STORAGE_KEY,
  runBidirectionalCltAudit,
  selectRobotSubRubricaOnlyItems,
  serializeRobotAuditSession,
  type RobotAcknowledgedDecision,
  type RobotAuditItem,
  type RobotAuditItemStatus,
  type RobotAuditReport,
} from "@/services/people-clt-robot-auditor.service";
import {
  ALL_AUDIT_CATEGORIES,
  buildCltReconciliationPlan,
  buildNonDestructiveCommitAndDivergences,
  computeReconciliationStats,
  HR_CATEGORY_LABELS,
  PendingDivergenceItem,
  ReconciliationCell,
  ReconciliationRow,
  relinkReconciliationRow,
  updateCellDecision,
  type CellResolutionDecision,
} from "@/services/people-clt-reconciliation.service";
import {
  CltDivergenceBatchRecord,
  createPreCommitImportSnapshot,
  listCltImportDivergences,
  saveCltImportDivergences,
  updateCltDivergenceItemStatus,
} from "@/services/people-cost-import-audit.service";
import {
  generateDivergenceReportCsv,
  generateDivergenceReportHtml,
} from "@/services/people-clt-divergence-report.service";
import {
  buildCltBenefitsCoverageMatrix,
  CLT_GAP_LABELS,
  CltGapType,
  generateCoverageGapsCsv,
} from "@/services/people-clt-coverage-audit.service";
import { calculateRowFinancials, PeopleHRService } from "@/services/people-hr.service";
import { formatCurrency } from "@/services/loans.service";
import type { Employee, MonthlyCost } from "@/types/loans";

interface CltBatchReconciliationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  employees: Employee[];
  monthlyCosts?: MonthlyCost[];
  initialTab?: "reconcile" | "robot_audit" | "divergences" | "coverage";
}

type StatusFilter = "ALL" | "CONFLICT" | "PENDING" | "NEW" | "UNMATCHED" | "MATCHED";

function formatCompShort(comp: string): string {
  if (!comp) return "-";
  const p = comp.split("-");
  if (p.length >= 2) return `${p[1]}/${p[0]}`;
  return comp;
}

export function CltBatchReconciliationModal({
  isOpen,
  onClose,
  onSuccess,
  employees,
  monthlyCosts: propMonthlyCosts,
  initialTab = "reconcile",
}: CltBatchReconciliationModalProps) {
  const [activeTab, setActiveTab] = useState<"reconcile" | "robot_audit" | "divergences" | "coverage">(initialTab);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Aba: Robô Auditor Bidirecional (Arquivo × Sistema, Somente-Leitura)
  const [robotFiles, setRobotFiles] = useState<File[]>([]);
  const [robotDefaultCategory, setRobotDefaultCategory] = useState<CltAuditCategory | "AUTO">("AUTO");
  const [robotDefaultComp, setRobotDefaultComp] = useState<string>("");
  const [robotDefaultCompany, setRobotDefaultCompany] = useState<string>("");
  const [robotIsParsing, setRobotIsParsing] = useState(false);
  const [robotProgressText, setRobotProgressText] = useState("");
  const [robotProgressPct, setRobotProgressPct] = useState(0);
  const [robotError, setRobotError] = useState<string | null>(null);
  const [robotParsedFiles, setRobotParsedFiles] = useState<CltParsedFileResult[]>([]);
  const [robotReport, setRobotReport] = useState<RobotAuditReport | null>(null);
  const [robotStatusFilter, setRobotStatusFilter] = useState<"ISSUES" | "ALL" | RobotAuditItemStatus>("ISSUES");
  const [robotCategoryFilter, setRobotCategoryFilter] = useState<"ALL" | CltAuditCategory>("ALL");
  const [robotCompanyFilter, setRobotCompanyFilter] = useState<string>("ALL");
  const [robotSearch, setRobotSearch] = useState<string>("");
  const [robotIsSavingDivs, setRobotIsSavingDivs] = useState(false);
  const [robotIsApplyingSubRubricas, setRobotIsApplyingSubRubricas] = useState(false);
  const [robotLoadedCosts, setRobotLoadedCosts] = useState<MonthlyCost[]>([]);
  const [robotAcknowledgedMap, setRobotAcknowledgedMap] = useState<Record<string, RobotAcknowledgedDecision>>({});
  const [selectedRobotItem, setSelectedRobotItem] = useState<RobotAuditItem | null>(null);
  const [robotDetailNote, setRobotDetailNote] = useState<string>("");
  const [robotDetailManualAmount, setRobotDetailManualAmount] = useState<string>("");
  const [robotDetailPersistDiv, setRobotDetailPersistDiv] = useState<boolean>(true);
  const [robotDetailLinkEmpId, setRobotDetailLinkEmpId] = useState<string>("");
  const [robotDetailBusy, setRobotDetailBusy] = useState<boolean>(false);
  const [robotDetailError, setRobotDetailError] = useState<string | null>(null);
  const [robotFileNames, setRobotFileNames] = useState<string[]>([]);
  const [isRobotReconcileOverlayOpen, setIsRobotReconcileOverlayOpen] = useState(false);
  const [isRobotDivOverlayOpen, setIsRobotDivOverlayOpen] = useState(false);
  const prevIsOpenRef = useRef(false);
  const prevInitialTabRef = useRef(initialTab);

  // Etapa 1: Upload Multi-PDF
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [parsingProgressText, setParsingProgressText] = useState("");
  const [parsingPercent, setParsingPercent] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedFiles, setParsedFiles] = useState<CltParsedFileResult[]>([]);

  // Etapa 2: Auditoria & Conciliação
  const [step, setStep] = useState<"upload" | "audit" | "done">("upload");
  const [existingCosts, setExistingCosts] = useState<MonthlyCost[]>([]);
  const [rows, setRows] = useState<ReconciliationRow[]>([]);
  const [allWarnings, setAllWarnings] = useState<CltBatchWarning[]>([]);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [hideResolvedConflicts, setHideResolvedConflicts] = useState(false);

  // Edição inline rápida na Mesa de Auditoria
  const [editingCellKey, setEditingCellKey] = useState<string | null>(null);
  const [editCellAmount, setEditCellAmount] = useState<string>("");
  const [editPayrollDraft, setEditPayrollDraft] = useState<{
    inss: string;
    irrf: string;
    consig: string;
    pensao: string;
    fgts: string;
    descVt6: string;
    faltas: string;
    descBenef: string;
    afastamentos: string;
    estouro: string;
    circPagoMes: string;
    adiant: string;
  } | null>(null);
  const [learnedRubricaRules, setLearnedRubricaRules] = useState<Record<string, LearnedPayrollRubricaRule>>({});
  const [isAnalyzingExceptionsAi, setIsAnalyzingExceptionsAi] = useState(false);

  // Aba 3: Cobertura & Lacunas CLT + Lançamento Rápido em Lacunas
  const [coverageCosts, setCoverageCosts] = useState<MonthlyCost[]>(propMonthlyCosts || []);
  const [isLoadingCoverage, setIsLoadingCoverage] = useState(false);
  const [covSearch, setCovSearch] = useState("");
  const [covEmpresa, setCovEmpresa] = useState<string>("ALL");
  const [covGapFilter, setCovGapFilter] = useState<"ALL" | "WITH_GAPS" | CltGapType>("WITH_GAPS");
  const [quickGapTarget, setQuickGapTarget] = useState<{
    employeeId: string;
    employeeName: string;
    empresa: string;
    competencia: string;
    existingCostId?: string;
  } | null>(null);
  const [quickGapDraft, setQuickGapDraft] = useState({
    valor_holerite: 0,
    valor_adiantamento: 0,
    inss_empregado: 0,
    irrf_empregado: 0,
    valor_consignado: 0,
    valor_pensao_alimenticia: 0,
    valor_fgts: 0,
    desconto_vt: 0,
    valor_faltas: 0,
    desconto_beneficios_folha: 0,
    valor_vt: 0,
    valor_vr: 0,
    valor_cesta: 0,
    valor_nivel: 0,
    valor_bonus: 0,
    ajuda_custo_extra: 0,
  });
  const [isSavingQuickGap, setIsSavingQuickGap] = useState(false);

  // Filtros de Auditoria
  const [searchQuery, setSearchQuery] = useState("");
  const [compFilter, setCompFilter] = useState<string>("ALL");
  const [empresaFilter, setEmpresaFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [expandedWarningsOpen, setExpandedWarningsOpen] = useState(false);

  // Etapa 3: Commit & Resultado
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<{
    committedCount: number;
    competenciasCount: number;
    divergencesCount: number;
    savedDivergences: PendingDivergenceItem[];
    snapshotCount: number;
  } | null>(null);

  // Aba Histórico de Divergências
  const [divergenceBatches, setDivergenceBatches] = useState<CltDivergenceBatchRecord[]>([]);
  const [isLoadingDivergences, setIsLoadingDivergences] = useState(false);
  const [divStatusFilter, setDivStatusFilter] = useState<"ALL" | "PENDENTE" | "RESOLVIDA" | "DESCARTADA">("PENDENTE");
  const [divCompFilter, setDivCompFilter] = useState<string>("ALL");
  const [divSearch, setDivSearch] = useState("");
  const [updatingDivId, setUpdatingDivId] = useState<string | null>(null);

  const cltEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.linkType !== "PJ" && e.linkType !== "MEI")
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [employees]
  );

  const loadDivergences = useCallback(async () => {
    try {
      setIsLoadingDivergences(true);
      const list = await listCltImportDivergences(60);
      setDivergenceBatches(list);
    } finally {
      setIsLoadingDivergences(false);
    }
  }, []);

  const loadCoverageCosts = useCallback(async () => {
    if (propMonthlyCosts && propMonthlyCosts.length > 0) {
      setCoverageCosts(propMonthlyCosts);
      return;
    }
    try {
      setIsLoadingCoverage(true);
      const year = new Date().getFullYear();
      const months: string[] = [];
      for (let m = 1; m <= 12; m++) {
        months.push(`${year}-${String(m).padStart(2, "0")}-01`);
      }
      const chunks = await Promise.all(
        months.map((comp) => PeopleHRService.getMonthlyCostsByCompetencia(comp, "CLT").catch(() => [] as MonthlyCost[]))
      );
      setCoverageCosts(chunks.flat());
    } finally {
      setIsLoadingCoverage(false);
    }
  }, [propMonthlyCosts]);

  useEffect(() => {
    const justOpened = isOpen && !prevIsOpenRef.current;
    const initialTabChangedWhileOpen = isOpen && prevInitialTabRef.current !== initialTab;
    prevIsOpenRef.current = isOpen;
    prevInitialTabRef.current = initialTab;

    if (!isOpen) return;
    if (justOpened || initialTabChangedWhileOpen) {
      setActiveTab(initialTab);
      if (initialTab === "divergences") {
        void loadDivergences();
      } else if (initialTab === "coverage") {
        void loadCoverageCosts();
      }
    }
  }, [isOpen, initialTab, loadDivergences, loadCoverageCosts]);

  useEffect(() => {
    if (isOpen && propMonthlyCosts) {
      setCoverageCosts(propMonthlyCosts);
    }
  }, [isOpen, propMonthlyCosts]);

  useEffect(() => {
    if (isOpen && activeTab === "divergences" && divergenceBatches.length === 0) {
      void loadDivergences();
    }
    if (isOpen && activeTab === "coverage" && coverageCosts.length === 0 && !isLoadingCoverage) {
      void loadCoverageCosts();
    }
  }, [isOpen, activeTab, divergenceBatches.length, coverageCosts.length, isLoadingCoverage, loadDivergences, loadCoverageCosts]);

  useEffect(() => {
    if (!actionToast) return;
    const t = setTimeout(() => setActionToast(null), 3200);
    return () => clearTimeout(t);
  }, [actionToast]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (robotParsedFiles.length === 0) return;
    const effectiveNames =
      robotFileNames.length > 0 ? robotFileNames : robotParsedFiles.map((f) => f.fileName);
    const serialized = serializeRobotAuditSession({
      fileNames: effectiveNames,
      parsedFiles: robotParsedFiles,
      acknowledgedMap: robotAcknowledgedMap,
      savedAt: new Date().toISOString(),
    });
    if (serialized) {
      try {
        window.sessionStorage.setItem(ROBOT_AUDIT_SESSION_STORAGE_KEY, serialized);
      } catch {
        // Ignora limite de quota do sessionStorage mantendo estado em memória
      }
    }
  }, [robotParsedFiles, robotAcknowledgedMap, robotFileNames]);

  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    if (robotParsedFiles.length > 0 || robotIsParsing) return;
    const restored = deserializeRobotAuditSession(
      window.sessionStorage.getItem(ROBOT_AUDIT_SESSION_STORAGE_KEY)
    );
    if (!restored || restored.parsedFiles.length === 0) return;

    let cancelled = false;
    const hydrateRestoredAudit = async () => {
      try {
        const rules = await loadLearnedPayrollRubricaRules().catch(
          () => ({}) as Record<string, LearnedPayrollRubricaRule>
        );
        if (cancelled) return;
        setLearnedRubricaRules(rules);
        const entries = restored.parsedFiles.flatMap((f) =>
          f.entries.map((e) =>
            e.payrollPayload
              ? { ...e, payrollPayload: applyLearnedRulesToPayrollPayload(e.payrollPayload, rules) }
              : e
          )
        );
        const warnings = restored.parsedFiles.flatMap((f) => f.warnings);
        const comps = Array.from(new Set(restored.parsedFiles.flatMap((f) => f.competencias))).sort();
        const costsArrays = await Promise.all(
          comps.map((comp) =>
            PeopleHRService.getMonthlyCostsByCompetencia(comp).catch(() => [] as MonthlyCost[])
          )
        );
        if (cancelled) return;
        const loadedExisting = costsArrays.flat();
        const report = runBidirectionalCltAudit({
          entries,
          warnings,
          employees,
          existingCosts: loadedExisting,
          acknowledgedKeys: restored.acknowledgedMap,
        });
        setRobotParsedFiles(restored.parsedFiles);
        setRobotFileNames(restored.fileNames);
        setRobotAcknowledgedMap(restored.acknowledgedMap);
        setRobotLoadedCosts(loadedExisting);
        setRobotReport(report);
        setRobotStatusFilter(report.summary.issuesCount > 0 ? "ISSUES" : "ALL");
      } catch {
        // Ignora falha silenciosa de hidratação da sessão
      }
    };
    void hydrateRestoredAudit();
    return () => {
      cancelled = true;
    };
  }, [isOpen, robotParsedFiles.length, robotIsParsing, employees]);

  const stats = useMemo(() => computeReconciliationStats(rows), [rows]);

  const availableComps = useMemo(
    () => Array.from(new Set(rows.map((r) => r.competencia))).sort().reverse(),
    [rows]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (compFilter !== "ALL" && row.competencia !== compFilter) return false;
      if (empresaFilter !== "ALL" && row.empresa !== empresaFilter) return false;
      if (q) {
        const hay = `${row.matchedEmployeeName} ${row.extractedName} ${row.extractedCpf}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const cellValues = Object.values(row.cells).filter((c): c is ReconciliationCell => Boolean(c));
      if (categoryFilter !== "ALL" && !row.cells[categoryFilter as CltAuditCategory]) {
        return false;
      }

      if (statusFilter === "UNMATCHED") return !row.matchedEmployeeId && !row.isIgnored;
      if (statusFilter === "CONFLICT") {
        if (row.isIgnored) return false;
        const conflicts = cellValues.filter((c) => c.status === "CONFLICT");
        if (conflicts.length === 0) return false;
        if (hideResolvedConflicts) {
          return conflicts.some((c) => c.decision === "PENDING_DIVERGENCE" || c.decision === "KEEP_CURRENT");
        }
        return true;
      }
      if (statusFilter === "PENDING") {
        return (
          !row.isIgnored &&
          (!row.matchedEmployeeId ||
            cellValues.some(
              (c) =>
                c.decision === "PENDING_DIVERGENCE" ||
                (c.status === "CONFLICT" && c.decision === "KEEP_CURRENT")
            ))
        );
      }
      if (statusFilter === "NEW") return !row.isIgnored && cellValues.some((c) => c.status === "NEW");
      if (statusFilter === "MATCHED") {
        return !row.isIgnored && cellValues.length > 0 && cellValues.every((c) => c.status === "MATCHED");
      }
      return true;
    });
  }, [rows, compFilter, empresaFilter, categoryFilter, statusFilter, hideResolvedConflicts, searchQuery]);

  const coverageMatrix = useMemo(
    () =>
      buildCltBenefitsCoverageMatrix({
        employees,
        monthlyCosts: coverageCosts,
        empresaFilter: covEmpresa,
        gapFilter: covGapFilter,
        search: covSearch,
      }),
    [employees, coverageCosts, covEmpresa, covGapFilter, covSearch]
  );

  const flattenedDivergences = useMemo(() => {
    const items: Array<PendingDivergenceItem & { batchId: string; batchCreatedAt: string }> = [];
    for (const batch of divergenceBatches) {
      for (const it of batch.items) {
        items.push({ ...it, batchId: batch.id, batchCreatedAt: batch.createdAt });
      }
    }
    return items;
  }, [divergenceBatches]);

  const filteredDivergences = useMemo(() => {
    const q = divSearch.trim().toLowerCase();
    return flattenedDivergences.filter((it) => {
      if (divStatusFilter !== "ALL" && it.status !== divStatusFilter) return false;
      if (divCompFilter !== "ALL" && it.competencia !== divCompFilter) return false;
      if (q) {
        const hay = `${it.employeeName} ${it.cpf} ${it.categoryLabel} ${it.reason} ${it.sourceSummary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [flattenedDivergences, divStatusFilter, divCompFilter, divSearch]);

  const divAvailableComps = useMemo(
    () => Array.from(new Set(flattenedDivergences.map((i) => i.competencia).filter(Boolean))).sort().reverse(),
    [flattenedDivergences]
  );

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const pdfs = Array.from(fileList).filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );
    if (pdfs.length === 0) {
      setParseError("Selecione apenas arquivos no formato PDF.");
      return;
    }
    setParseError(null);
    setSelectedFiles((prev) => {
      const seen = new Set(prev.map((p) => `${p.name}_${p.size}`));
      const next = [...prev];
      for (const f of pdfs) {
        if (!seen.has(`${f.name}_${f.size}`)) next.push(f);
      }
      return next;
    });
  };

  const handleParseAllFiles = async () => {
    if (selectedFiles.length === 0) return;
    setIsParsing(true);
    setParseError(null);
    setParsingPercent(0);
    setParsingProgressText("Iniciando leitura dos relatórios PDF...");

    try {
      // Envia 1 PDF por requisição para evitar erro HTTP 413 (limite de 4,5 MB da Vercel) quando o usuário sobe vários PDFs juntos
      const filesRes: CltParsedFileResult[] = [];
      for (let i = 0; i < selectedFiles.length; i++) {
        const f = selectedFiles[i];
        setParsingProgressText(`Lendo arquivo ${i + 1} de ${selectedFiles.length}: ${f.name}...`);
        setParsingPercent(Math.round(((i + 0.35) / selectedFiles.length) * 100));

        const formData = new FormData();
        formData.append("type", "clt_multi_batch");
        formData.append("files", f);

        const res = await fetch("/api/people/parse-payroll-batch", {
          method: "POST",
          body: formData,
        });

        const rawText = await res.text();
        let json: { error?: string; files?: CltParsedFileResult[] } = {};
        try {
          json = rawText ? JSON.parse(rawText) : {};
        } catch {
          json = {};
        }

        if (!res.ok) {
          if (res.status === 413) {
            throw new Error(`O arquivo "${f.name}" excedeu o limite de upload (4,5 MB) da requisição.`);
          }
          throw new Error(json.error || `Falha ao extrair "${f.name}" (HTTP ${res.status}).`);
        }

        if (Array.isArray(json.files)) {
          filesRes.push(...json.files);
        }
        setParsingPercent(Math.round(((i + 1) / selectedFiles.length) * 100));
      }

      const rules = await loadLearnedPayrollRubricaRules();
      setLearnedRubricaRules(rules);
      const entries = filesRes.flatMap((f) =>
        f.entries.map((e) =>
          e.payrollPayload
            ? { ...e, payrollPayload: applyLearnedRulesToPayrollPayload(e.payrollPayload, rules) }
            : e
        )
      );
      const warnings = filesRes.flatMap((f) => f.warnings);
      const competencias: string[] = Array.from(new Set(filesRes.flatMap((f) => f.competencias))).sort();

      if (entries.length === 0) {
        throw new Error("Nenhum lançamento CLT identificável foi encontrado nos PDFs enviados.");
      }

      setParsingProgressText("Comparando com os lançamentos já existentes no banco...");
      const costsArrays = await Promise.all(
        competencias.map((comp) =>
          PeopleHRService.getMonthlyCostsByCompetencia(comp).catch(() => [] as MonthlyCost[])
        )
      );
      const loadedExisting = costsArrays.flat();

      const plan = buildCltReconciliationPlan({
        entries,
        employees,
        existingCosts: loadedExisting,
        warnings,
      });

      setParsedFiles(filesRes);
      setExistingCosts(loadedExisting);
      setAllWarnings(warnings);
      setRows(plan.rows);
      setCompFilter("ALL");
      setEmpresaFilter("ALL");
      setCategoryFilter("ALL");
      setHideResolvedConflicts(false);
      setStatusFilter(plan.stats.conflictCellsCount > 0 ? "CONFLICT" : "ALL");
      setStep("audit");
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Erro ao processar lote de PDFs.");
    } finally {
      setIsParsing(false);
      setParsingProgressText("");
      setParsingPercent(0);
    }
  };

  const hasTabularInRobotQueue = useMemo(
    () =>
      robotFiles.some((f) => {
        const lower = f.name.toLowerCase();
        return lower.endsWith(".csv") || lower.endsWith(".xlsx") || lower.endsWith(".xls");
      }),
    [robotFiles]
  );

  const robotFilteredItems = useMemo(() => {
    if (!robotReport) return [];
    const q = robotSearch.trim().toLowerCase();
    return robotReport.items.filter((it) => {
      if (robotStatusFilter === "ISSUES" && (it.status === "MATCHED" || it.status === "ACKNOWLEDGED")) {
        return false;
      }
      if (
        robotStatusFilter !== "ALL" &&
        robotStatusFilter !== "ISSUES" &&
        it.status !== robotStatusFilter
      ) {
        return false;
      }
      if (robotCategoryFilter !== "ALL" && it.category !== robotCategoryFilter) return false;
      if (robotCompanyFilter !== "ALL" && it.company !== robotCompanyFilter) return false;
      if (q) {
        const hay = `${it.employeeName} ${it.cpf} ${it.categoryLabel} ${it.note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [robotReport, robotStatusFilter, robotCategoryFilter, robotCompanyFilter, robotSearch]);

  const handleAddRobotFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const valid = Array.from(files).filter((f) => {
      const n = f.name.toLowerCase();
      return n.endsWith(".pdf") || n.endsWith(".csv") || n.endsWith(".xlsx") || n.endsWith(".xls");
    });
    setRobotFiles((prev) => {
      const seen = new Set(prev.map((p) => `${p.name}::${p.size}`));
      const next = [...prev];
      for (const f of valid) {
        const key = `${f.name}::${f.size}`;
        if (!seen.has(key)) next.push(f);
      }
      return next;
    });
    setRobotError(null);
  };

  const handleRunRobotAudit = async () => {
    if (robotFiles.length === 0) return;
    setRobotIsParsing(true);
    setRobotError(null);
    setRobotProgressText("Iniciando leitura dos relatórios em modo somente-leitura...");
    setRobotProgressPct(5);

    try {
      const filesRes: CltParsedFileResult[] = [];
      for (let i = 0; i < robotFiles.length; i++) {
        const f = robotFiles[i];
        setRobotProgressText(`Auditando arquivo ${i + 1} de ${robotFiles.length}: ${f.name}...`);
        setRobotProgressPct(Math.round(((i + 0.35) / robotFiles.length) * 100));

        const formData = new FormData();
        formData.append("type", "clt_multi_batch");
        formData.append("files", f);
        if (robotDefaultCategory !== "AUTO") formData.append("defaultCategory", robotDefaultCategory);
        if (robotDefaultComp.trim()) {
          const ym = robotDefaultComp.trim().slice(0, 7);
          formData.append("defaultCompetencia", `${ym}-01`);
        }
        if (robotDefaultCompany.trim()) formData.append("defaultCompany", robotDefaultCompany.trim());

        const res = await fetch("/api/people/parse-payroll-batch", {
          method: "POST",
          body: formData,
        });

        const rawText = await res.text();
        let json: { error?: string; files?: CltParsedFileResult[] } = {};
        try {
          json = rawText ? JSON.parse(rawText) : {};
        } catch {
          json = {};
        }

        if (!res.ok) {
          if (res.status === 413) {
            throw new Error(`O arquivo "${f.name}" excedeu o limite de upload (4,5 MB) da requisição.`);
          }
          throw new Error(json.error || `Falha ao ler "${f.name}" (HTTP ${res.status}).`);
        }

        if (Array.isArray(json.files)) {
          filesRes.push(...json.files);
        }
        setRobotProgressPct(Math.round(((i + 1) / robotFiles.length) * 100));
      }

      const rules = await loadLearnedPayrollRubricaRules();
      setLearnedRubricaRules(rules);
      const entries = filesRes.flatMap((f) =>
        f.entries.map((e) =>
          e.payrollPayload
            ? { ...e, payrollPayload: applyLearnedRulesToPayrollPayload(e.payrollPayload, rules) }
            : e
        )
      );
      const warnings = filesRes.flatMap((f) => f.warnings);
      const competencias = Array.from(new Set(filesRes.flatMap((f) => f.competencias))).sort();

      if (entries.length === 0) {
        throw new Error(
          "Nenhum lançamento identificável foi encontrado. Para CSV/Excel, verifique se há coluna 'Colaborador/Nome' e competência válida."
        );
      }

      setRobotProgressText("Cruzando Arquivo × Sistema bidirecionalmente...");
      const costsArrays = await Promise.all(
        competencias.map((comp) =>
          PeopleHRService.getMonthlyCostsByCompetencia(comp).catch(() => [] as MonthlyCost[])
        )
      );
      const loadedExisting = costsArrays.flat();
      const report = runBidirectionalCltAudit({
        entries,
        warnings,
        employees,
        existingCosts: loadedExisting,
        acknowledgedKeys: robotAcknowledgedMap,
      });

      setRobotParsedFiles(filesRes);
      setRobotFileNames(robotFiles.map((f) => f.name));
      setRobotLoadedCosts(loadedExisting);
      setRobotReport(report);
      setRobotStatusFilter(report.summary.issuesCount > 0 ? "ISSUES" : "ALL");
      setRobotCategoryFilter("ALL");
      setRobotCompanyFilter("ALL");
      setRobotSearch("");
      setActionToast(
        `Robô Auditor concluiu ${report.summary.totalItems} apontamentos (${report.summary.adherencePct.toFixed(1)}% de aderência).`
      );
    } catch (err) {
      setRobotError(err instanceof Error ? err.message : "Erro ao executar o Robô Auditor.");
    } finally {
      setRobotIsParsing(false);
      setRobotProgressText("");
      setRobotProgressPct(0);
    }
  };

  const handlePrintRobotAuditReport = (onlyIssues: boolean) => {
    if (!robotReport) return;
    const activeNames = robotFileNames.length > 0 ? robotFileNames : robotFiles.map((f) => f.name);
    const html = generateRobotAuditReportHtml(robotReport, {
      fileNames: activeNames,
      onlyIssues,
    });
    const w = window.open("", "_blank");
    if (!w) {
      alert("Habilite popups no navegador para abrir o laudo de auditoria.");
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const handleDownloadRobotAuditCsv = (onlyIssues: boolean) => {
    if (!robotReport) return;
    const csv = generateRobotAuditReportCsv(robotReport, { onlyIssues });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `laudo_robo_auditor_clt_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRegisterRobotDivergences = async () => {
    if (!robotReport) return;
    const divs = buildPendingDivergencesFromAuditReport(robotReport);
    if (divs.length === 0) {
      setActionToast("Nenhuma divergência pendente para registrar.");
      return;
    }
    const activeNames = robotFileNames.length > 0 ? robotFileNames : robotFiles.map((f) => f.name);
    setRobotIsSavingDivs(true);
    try {
      await saveCltImportDivergences(
        {
          fileNames: activeNames,
          competencias: robotReport.byCompetencia.map((c) => c.competencia),
          batchNote: "Auditoria Bidirecional via Robô Auditor (Somente-Leitura)",
        },
        divs
      );
      await loadDivergences();
      setActionToast(`${divs.length} divergência(s) registrada(s) no histórico para tratativas.`);
      setIsRobotDivOverlayOpen(true);
    } catch (err) {
      setRobotError(err instanceof Error ? err.message : "Erro ao salvar divergências.");
    } finally {
      setRobotIsSavingDivs(false);
    }
  };

  const handleApplyAllSubRubricasOnly = async () => {
    if (!robotReport || robotSubRubricaOnlyItems.length === 0) return;

    const count = robotSubRubricaOnlyItems.length;
    const confirmed = window.confirm(
      `Atualizar sub-rubricas de ${count} apontamento(s) de Folha Mensal?\n\n` +
        "• Apenas registros em que os Proventos já conferem com o banco (divergência somente em INSS, VT 6%, FGTS, Faltas, etc.) serão atualizados.\n" +
        "• VT, VR, VA/Flash, Valor Nível e Bonificação já gravados no banco permanecem 100% preservados.\n" +
        "• Será gravado 1 snapshot de rollback por competência antes de aplicar."
    );
    if (!confirmed) return;

    const activeNames = robotFileNames.length > 0 ? robotFileNames : robotFiles.map((f) => f.name);
    setRobotIsApplyingSubRubricas(true);
    setRobotError(null);
    try {
      const eligiblePairKeys = new Set(
        robotSubRubricaOnlyItems.map((it) => `${it.employeeId}::${it.competencia}`)
      );
      const entries = robotSubRubricaOnlyItems.flatMap((it) =>
        it.entries.map((e) =>
          e.payrollPayload
            ? { ...e, payrollPayload: applyLearnedRulesToPayrollPayload(e.payrollPayload, learnedRubricaRules) }
            : e
        )
      );

      const plan = buildCltReconciliationPlan({
        entries,
        employees,
        existingCosts: robotLoadedCosts,
        warnings: [],
      });

      const approvedRows = plan.rows
        .filter((r) => Boolean(r.matchedEmployeeId) && eligiblePairKeys.has(`${r.matchedEmployeeId}::${r.competencia}`) && Boolean(r.cells.FOLHA))
        .map((r) =>
          updateCellDecision(r, "FOLHA", {
            decision: "USE_NEW",
            auditorNote: "Atualização em lote de sub-rubricas (Proventos conferidos) via Robô Auditor",
          })
        );

      const { commitPayloads, touchedCompetencias } = buildNonDestructiveCommitAndDivergences(
        approvedRows,
        robotLoadedCosts,
        []
      );

      if (commitPayloads.length === 0) {
        setActionToast("Nenhuma alteração elegível gerada para os itens selecionados.");
        return;
      }

      let snapshotCount = 0;
      for (const comp of touchedCompetencias) {
        const payloadsInComp = commitPayloads.filter((p) => p.competencia === comp);
        const empIds = payloadsInComp.map((p) => String(p.employee_id || "")).filter(Boolean);
        const empSet = new Set(empIds);
        const prevRows = robotLoadedCosts.filter(
          (c) => String(c.competencia || "").slice(0, 10) === comp && empSet.has(c.employee_id)
        );
        const totalAmt = payloadsInComp.reduce((s, p) => s + Number(p.valor_liquido || 0), 0);

        const snapId = await createPreCommitImportSnapshot({
          competencia: comp,
          scope: "CLT_FOLHA",
          engine: "deterministic_clt_robot_subrubricas",
          fileName: activeNames.join(", ").slice(0, 140),
          fileHash: null,
          previousRows: prevRows,
          committedEmployeeIds: empIds,
          totalAmountCommitted: totalAmt,
        });
        if (snapId) snapshotCount += 1;
      }

      await PeopleHRService.saveMonthlyCostsBatch(commitPayloads);

      const refreshedByComp = await Promise.all(
        touchedCompetencias.map(async (comp) => ({
          comp,
          rows: await PeopleHRService.getMonthlyCostsByCompetencia(comp).catch(() => [] as MonthlyCost[]),
        }))
      );
      const touchedSet = new Set(touchedCompetencias);
      const refreshedFlat = refreshedByComp.flatMap((x) => x.rows);

      const nextCosts = [
        ...robotLoadedCosts.filter((c) => !touchedSet.has(String(c.competencia || "").slice(0, 10))),
        ...refreshedFlat,
      ];
      setCoverageCosts((prev) => [
        ...prev.filter((c) => !touchedSet.has(String(c.competencia || "").slice(0, 10))),
        ...refreshedFlat,
      ]);

      const nextAckMap = { ...robotAcknowledgedMap };
      for (const it of robotSubRubricaOnlyItems) {
        if (!it.employeeId) continue;
        const ackKey = `${it.employeeId}::${it.competencia.slice(0, 7)}::FOLHA`;
        if (nextAckMap[ackKey]) delete nextAckMap[ackKey];
      }
      setRobotAcknowledgedMap(nextAckMap);

      refreshRobotAuditState(nextCosts, nextAckMap);
      setActionToast(
        `${commitPayloads.length} registro(s) tiveram sub-rubricas atualizadas com sucesso (${snapshotCount} snapshot(s) de rollback).`
      );
      onSuccess();
    } catch (err) {
      setRobotError(err instanceof Error ? err.message : "Erro ao atualizar sub-rubricas em lote.");
    } finally {
      setRobotIsApplyingSubRubricas(false);
    }
  };

  const robotSubRubricaOnlyItems = useMemo(
    () => (robotReport ? selectRobotSubRubricaOnlyItems(robotReport.items) : []),
    [robotReport]
  );

  const refreshRobotAuditState = useCallback(
    (
      nextCosts: MonthlyCost[],
      nextAckMap: Record<string, RobotAcknowledgedDecision>,
      focusItemId?: string | null
    ): RobotAuditReport | null => {
      if (robotParsedFiles.length === 0) return null;
      const entries = robotParsedFiles.flatMap((f) =>
        f.entries.map((e) =>
          e.payrollPayload
            ? { ...e, payrollPayload: applyLearnedRulesToPayrollPayload(e.payrollPayload, learnedRubricaRules) }
            : e
        )
      );
      const warnings = robotParsedFiles.flatMap((f) => f.warnings);
      const report = runBidirectionalCltAudit({
        entries,
        warnings,
        employees,
        existingCosts: nextCosts,
        acknowledgedKeys: nextAckMap,
      });
      setRobotLoadedCosts(nextCosts);
      setRobotReport(report);
      if (focusItemId) {
        const updatedItem = report.items.find((x) => x.id === focusItemId) || null;
        setSelectedRobotItem(updatedItem);
      }
      return report;
    },
    [robotParsedFiles, learnedRubricaRules, employees]
  );

  const openRobotItemDetail = (item: RobotAuditItem) => {
    setSelectedRobotItem(item);
    setRobotDetailNote(item.acknowledgedNote || item.note || "");
    setRobotDetailManualAmount(
      String(item.fileValue > 0 ? item.fileValue.toFixed(2) : item.systemValue.toFixed(2))
    );
    setRobotDetailPersistDiv(true);
    setRobotDetailLinkEmpId(item.employeeId || "");
    setRobotDetailError(null);
  };

  const commitRobotSingleItemOverride = async (
    item: RobotAuditItem,
    mode: "USE_FILE" | "MANUAL_AMOUNT",
    manualValue?: number
  ) => {
    const targetEmpId = item.employeeId || robotDetailLinkEmpId;
    if (!targetEmpId) {
      setRobotDetailError("Selecione o colaborador oficial para vincular antes de gravar no banco.");
      return;
    }
    const targetEmp = employees.find((e) => e.id === targetEmpId);
    if (!targetEmp) {
      setRobotDetailError("Colaborador selecionado não encontrado no cadastro.");
      return;
    }

    setRobotDetailBusy(true);
    setRobotDetailError(null);
    try {
      const normalizedEntries: CltExtractedEntry[] =
        item.entries.length > 0
          ? item.entries.map((e) => ({
              ...e,
              payrollPayload: e.payrollPayload
                ? applyLearnedRulesToPayrollPayload(e.payrollPayload, learnedRubricaRules)
                : undefined,
            }))
          : [
              {
                id: `manual-${item.id}-${Date.now()}`,
                layoutType: "PLANILHA_TABULAR",
                category: item.category,
                subSource: item.category,
                fileName: "Ajuste Manual Auditor",
                pageNumber: 1,
                competencia: item.competencia,
                empresa: item.company || targetEmp.company || "MAR BRASIL",
                employeeName: targetEmp.name,
                cpf: targetEmp.document_id || item.cpf || "",
                amount: mode === "MANUAL_AMOUNT" ? Number(manualValue || 0) : item.fileValue,
                isAdditive: false,
              },
            ];

      const plan = buildCltReconciliationPlan({
        entries: normalizedEntries,
        employees,
        existingCosts: robotLoadedCosts,
        warnings: [],
      });
      if (plan.rows.length === 0) {
        throw new Error("Não foi possível montar o plano de gravação para este apontamento.");
      }

      let row = plan.rows[0];
      if (row.matchedEmployeeId !== targetEmp.id) {
        row = relinkReconciliationRow(row, targetEmp, robotLoadedCosts);
      }

      row = updateCellDecision(row, item.category, {
        decision: "USE_NEW",
        overrideAmount: mode === "MANUAL_AMOUNT" ? manualValue : undefined,
        auditorNote: robotDetailNote.trim() || undefined,
      });

      const { commitPayloads } = buildNonDestructiveCommitAndDivergences([row], robotLoadedCosts, []);
      if (commitPayloads.length === 0) {
        throw new Error("Nenhuma alteração pendente gerada para gravação.");
      }

      await PeopleHRService.saveMonthlyCostsBatch(commitPayloads);

      const refreshedComp = await PeopleHRService.getMonthlyCostsByCompetencia(item.competencia).catch(
        () => [] as MonthlyCost[]
      );
      const nextCosts = [
        ...robotLoadedCosts.filter((c) => String(c.competencia || "").slice(0, 10) !== item.competencia),
        ...refreshedComp,
      ];
      setCoverageCosts((prev) => [
        ...prev.filter((c) => String(c.competencia || "").slice(0, 10) !== item.competencia),
        ...refreshedComp,
      ]);

      const compYm = item.competencia.slice(0, 7);
      const ackKey = `${targetEmp.id}::${compYm}::${item.category}`;
      const nextAckMap = { ...robotAcknowledgedMap };
      if (nextAckMap[ackKey]) {
        delete nextAckMap[ackKey];
        setRobotAcknowledgedMap(nextAckMap);
      }

      refreshRobotAuditState(nextCosts, nextAckMap);
      setSelectedRobotItem(null);
      setActionToast(
        mode === "USE_FILE"
          ? `${targetEmp.name} · ${item.categoryLabel} atualizado no banco (${formatCurrency(item.fileValue)}).`
          : `${targetEmp.name} · ${item.categoryLabel} salvo manualmente (${formatCurrency(Number(manualValue || 0))}).`
      );
      onSuccess();
    } catch (err) {
      setRobotDetailError(err instanceof Error ? err.message : "Erro ao salvar apontamento no banco.");
    } finally {
      setRobotDetailBusy(false);
    }
  };

  const handleRobotKeepCurrent = async (item: RobotAuditItem) => {
    const targetEmpId = item.employeeId || robotDetailLinkEmpId;
    if (!targetEmpId) {
      setRobotDetailError("Selecione o colaborador oficial ou envie para a Conciliação.");
      return;
    }
    const targetEmp = employees.find((e) => e.id === targetEmpId);
    const compYm = item.competencia.slice(0, 7);
    const ackKey = `${targetEmpId}::${compYm}::${item.category}`;
    const noteText = robotDetailNote.trim();

    setRobotDetailBusy(true);
    setRobotDetailError(null);
    try {
      const nextAckMap: Record<string, RobotAcknowledgedDecision> = {
        ...robotAcknowledgedMap,
        [ackKey]: {
          decision: "KEEP_CURRENT",
          note: noteText || undefined,
        },
      };

      if (robotDetailPersistDiv) {
        const divItem: PendingDivergenceItem = {
          id: `robot_keep_${item.id}_${Date.now()}`,
          competencia: item.competencia,
          empresa: item.company || targetEmp?.company || "",
          employeeId: targetEmpId,
          employeeName: targetEmp?.name || item.employeeName,
          cpf: targetEmp?.document_id || item.cpf || "",
          category: item.category,
          categoryLabel: item.categoryLabel,
          currentValue: item.systemValue,
          reportedValue: item.fileValue,
          deltaAbs: item.diffAmount,
          deltaPct: item.diffPct,
          decisionTaken: "KEEP_CURRENT",
          reason: noteText || item.note || "Confirmado manter valor atual via Robô Auditor",
          sourceSummary: item.sourceDetails || item.sourceFiles.join(", "),
          auditorNote: noteText || undefined,
          status: "PENDENTE",
        };
        const activeNames = robotFileNames.length > 0 ? robotFileNames : robotFiles.map((f) => f.name);
        await saveCltImportDivergences(
          {
            fileNames: activeNames,
            competencias: [item.competencia],
            batchNote: `Tratativa unitária via Robô Auditor (${targetEmp?.name || item.employeeName} · ${item.categoryLabel})`,
          },
          [divItem]
        );
        void loadDivergences();
      }

      setRobotAcknowledgedMap(nextAckMap);
      refreshRobotAuditState(robotLoadedCosts, nextAckMap);
      setSelectedRobotItem(null);
      setActionToast(
        `Mantido atual (${formatCurrency(item.systemValue)}) para ${targetEmp?.name || item.employeeName}${
          robotDetailPersistDiv ? " e registrado em Divergências Pendentes." : "."
        }`
      );
    } catch (err) {
      setRobotDetailError(err instanceof Error ? err.message : "Erro ao confirmar tratativa.");
    } finally {
      setRobotDetailBusy(false);
    }
  };

  const handleSendRobotToReconciliation = (focus?: {
    searchQuery?: string;
    compFilter?: string;
    categoryFilter?: CltAuditCategory | "ALL";
  }) => {
    if (robotParsedFiles.length === 0) return;
    const entries = robotParsedFiles.flatMap((f) =>
      f.entries.map((e) =>
        e.payrollPayload
          ? { ...e, payrollPayload: applyLearnedRulesToPayrollPayload(e.payrollPayload, learnedRubricaRules) }
          : e
      )
    );
    const warnings = robotParsedFiles.flatMap((f) => f.warnings);
    const plan = buildCltReconciliationPlan({
      entries,
      employees,
      existingCosts: robotLoadedCosts,
      warnings,
    });
    setParsedFiles(robotParsedFiles);
    setExistingCosts(robotLoadedCosts);
    setAllWarnings(warnings);
    setRows(plan.rows);
    setSearchQuery(focus?.searchQuery || "");
    setCompFilter(focus?.compFilter || "ALL");
    setEmpresaFilter("ALL");
    setCategoryFilter(focus?.categoryFilter || "ALL");
    setHideResolvedConflicts(false);
    setStatusFilter(focus?.searchQuery ? "ALL" : plan.stats.conflictCellsCount > 0 ? "CONFLICT" : "ALL");
    setStep("audit");
    setSelectedRobotItem(null);
    setIsRobotDivOverlayOpen(false);
    setIsRobotReconcileOverlayOpen(true);
    setActionToast(
      focus?.searchQuery
        ? `Abrindo ${focus.searchQuery} em janela sobreposta (Robô Auditor preservado).`
        : "Conciliação aberta em nova janela (Robô Auditor preservado abaixo)."
    );
  };

  const handleRowCellUpdate = (
    rowId: string,
    category: CltAuditCategory,
    updates: {
      decision?: CellResolutionDecision;
      selectedCandidateId?: string;
      auditorNote?: string;
      overrideAmount?: number;
      overridePayrollPatch?: Partial<CltPayrollPayload>;
    }
  ) => {
    let feedbackMsg = "";
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const nextRow = updateCellDecision(r, category, updates);
        const updatedCell = nextRow.cells[category];
        if ((updates.decision || updates.overrideAmount !== undefined) && updatedCell) {
          const verb =
            updatedCell.decision === "USE_NEW"
              ? `Usar Novo (${formatCurrency(updatedCell.effectiveNewValue)} pronto p/ homologar)`
              : updatedCell.decision === "ADD_COMPLEMENT"
                ? `Somar (${formatCurrency(updatedCell.effectiveNewValue)} pronto p/ homologar)`
                : updatedCell.decision === "KEEP_CURRENT"
                  ? "Manter Atual (registrará divergência)"
                  : "Pendência (irá p/ relatório de tratativas)";
          feedbackMsg = `${r.matchedEmployeeName} • ${updatedCell.categoryLabel} → ${verb}`;
        }
        return nextRow;
      })
    );
    if (feedbackMsg) setActionToast(feedbackMsg);
  };

  const openInlineCellEditor = (rowId: string, cell: ReconciliationCell) => {
    setEditingCellKey(`${rowId}__${cell.category}`);
    setEditCellAmount(String(cell.proposedValue || 0));
    if (cell.category === "FOLHA" && cell.payrollPayload) {
      const p = cell.payrollPayload;
      setEditPayrollDraft({
        inss: String(p.inss_empregado || 0),
        irrf: String(p.irrf_empregado || 0),
        consig: String(p.valor_consignado || 0),
        pensao: String(p.valor_pensao_alimenticia || 0),
        fgts: String(p.valor_fgts || 0),
        descVt6: String(p.desconto_vt_6 || 0),
        faltas: String(p.valor_faltas || 0),
        descBenef: String(p.desconto_beneficios_folha || 0),
        afastamentos: String(p.desconto_afastamentos || 0),
        estouro: String(p.desconto_estouro_anterior || 0),
        circPagoMes: String(p.circulacao_pago_mes || 0),
        adiant: String(p.valor_adiantamento || 0),
      });
    } else {
      setEditPayrollDraft(null);
    }
  };

  const applyInlineCellEdit = (rowId: string, cell: ReconciliationCell) => {
    const parsedAmt = Math.max(0, parseFloat(editCellAmount.replace(",", ".")) || 0);
    let payrollPatch: Partial<CltPayrollPayload> | undefined;
    if (cell.category === "FOLHA" && editPayrollDraft) {
      const n = (s: string) => Math.max(0, parseFloat(String(s).replace(",", ".")) || 0);
      const inss = n(editPayrollDraft.inss);
      const irrf = n(editPayrollDraft.irrf);
      const consig = n(editPayrollDraft.consig);
      const pensao = n(editPayrollDraft.pensao);
      const fgts = n(editPayrollDraft.fgts);
      const descVt6 = n(editPayrollDraft.descVt6);
      const faltas = n(editPayrollDraft.faltas);
      const descBenef = n(editPayrollDraft.descBenef);
      const afastamentos = n(editPayrollDraft.afastamentos);
      const estouro = n(editPayrollDraft.estouro);
      const circPagoMes = n(editPayrollDraft.circPagoMes);
      const adiant = n(editPayrollDraft.adiant);
      const totalDesc = Math.round(
        (inss + irrf + consig + pensao + descVt6 + faltas + descBenef + afastamentos + estouro + circPagoMes + adiant) * 100
      ) / 100;
      payrollPatch = {
        valor_holerite: parsedAmt,
        inss_empregado: inss,
        irrf_empregado: irrf,
        valor_consignado: consig,
        valor_pensao_alimenticia: pensao,
        valor_fgts: fgts,
        desconto_vt_6: descVt6,
        valor_faltas: faltas,
        desconto_beneficios_folha: descBenef,
        desconto_afastamentos: afastamentos,
        desconto_estouro_anterior: estouro,
        circulacao_pago_mes: circPagoMes,
        valor_adiantamento: adiant,
        valor_descontos: totalDesc,
        valor_folha_liquido: Math.max(0, Math.round((parsedAmt - totalDesc) * 100) / 100),
      };
    }

    handleRowCellUpdate(rowId, cell.category, {
      overrideAmount: parsedAmt,
      overridePayrollPatch: payrollPatch,
      decision: "USE_NEW",
    });
    setEditingCellKey(null);
    setEditPayrollDraft(null);
  };

  const unclassifiedFolhaCount = useMemo(() => {
    let count = 0;
    for (const r of rows) {
      if (r.isIgnored) continue;
      const exs = r.cells.FOLHA?.payrollPayload?.exception_rubricas || [];
      count += exs.filter((e) => e.block === "UNCLASSIFIED").length;
    }
    return count;
  }, [rows]);

  const handleChangeExceptionBlock = (
    rowId: string,
    cell: ReconciliationCell,
    exIndex: number,
    newBlock: PayrollExceptionBlock
  ) => {
    if (!cell.payrollPayload) return;
    const list = [...(cell.payrollPayload.exception_rubricas || [])];
    const target = list[exIndex];
    if (!target) return;
    list[exIndex] = {
      ...target,
      block: newBlock,
      source: "manual",
      explanation: `Classificado manualmente para ${PAYROLL_EXCEPTION_BLOCK_LABELS[newBlock]}.`,
    };
    const nextPayload = recomputePayrollPayloadFromExceptions(cell.payrollPayload, list);
    handleRowCellUpdate(rowId, "FOLHA", { overridePayrollPatch: nextPayload });
    setActionToast(`Rubrica ${target.codigo || target.descricao} → ${PAYROLL_EXCEPTION_BLOCK_LABELS[newBlock]}`);
  };

  const handleMemorizeExceptionRule = async (ex: CltPayrollExceptionRubrica) => {
    if (ex.block === "UNCLASSIFIED") {
      setActionToast("Escolha um bloco (1, 2, 3A ou 3B) antes de memorizar a regra.");
      return;
    }
    const rule: LearnedPayrollRubricaRule = {
      ruleKey: normalizePayrollRubricaRuleKey(ex.codigo, ex.descricao),
      codigo: ex.codigo,
      descricao: ex.descricao,
      block: ex.block,
      updatedAt: new Date().toISOString(),
      note: ex.explanation,
    };
    const updated = await saveLearnedPayrollRubricaRule(rule);
    setLearnedRubricaRules(updated);
    setActionToast(`Regra memorizada: "${ex.codigo} ${ex.descricao}" sempre irá para ${PAYROLL_EXCEPTION_BLOCK_LABELS[ex.block]}.`);
  };

  const handleAnalyzeExceptionsWithAi = async (onlyRowId?: string) => {
    const candidates = rows
      .filter((r) => !r.isIgnored && (!onlyRowId || r.rowId === onlyRowId))
      .map((r) => {
        const p = r.cells.FOLHA?.payrollPayload;
        const exList = (p?.exception_rubricas || []).filter((e) =>
          onlyRowId ? true : e.block === "UNCLASSIFIED"
        );
        return {
          rowId: r.rowId,
          employeeName: r.matchedEmployeeName,
          competencia: r.competencia,
          rubricasProventos: p?.rubricas_proventos || [],
          exceptionRubricas: exList.map((e) => ({
            codigo: e.codigo,
            descricao: e.descricao,
            valor: e.valor,
            mirrorProvento: e.mirrorProvento || null,
          })),
        };
      })
      .filter((it) => it.exceptionRubricas.length > 0);

    if (candidates.length === 0) {
      setActionToast("Nenhuma rubrica excepcional pendente de análise por IA.");
      return;
    }

    setIsAnalyzingExceptionsAi(true);
    try {
      const res = await fetch("/api/people/classify-payroll-exceptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: candidates }),
      });
      const json = (await res.json()) as {
        suggestions?: Array<{
          rowId: string;
          codigo: string;
          descricao: string;
          suggestedBlock: Exclude<PayrollExceptionBlock, "UNCLASSIFIED">;
          confidence: "alta" | "media" | "baixa";
          explanation: string;
        }>;
        engine?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(json.error || `Erro HTTP ${res.status}`);
      }

      const suggestions = json.suggestions || [];
      setRows((prev) =>
        prev.map((r) => {
          const folhaCell = r.cells.FOLHA;
          if (!folhaCell?.payrollPayload) return r;
          const rowSugs = suggestions.filter((s) => s.rowId === r.rowId);
          if (rowSugs.length === 0) return r;

          const updatedExs = (folhaCell.payrollPayload.exception_rubricas || []).map((ex) => {
            const matchSug = rowSugs.find(
              (s) =>
                (s.codigo && ex.codigo && s.codigo === ex.codigo) ||
                s.descricao.toLowerCase() === ex.descricao.toLowerCase()
            );
            if (!matchSug) return ex;
            return {
              ...ex,
              block: matchSug.suggestedBlock,
              source: "ai_suggested" as const,
              confidence: matchSug.confidence,
              explanation: matchSug.explanation,
            };
          });
          const nextPayload = recomputePayrollPayloadFromExceptions(folhaCell.payrollPayload, updatedExs);
          return updateCellDecision(r, "FOLHA", { overridePayrollPatch: nextPayload });
        })
      );
      setActionToast(
        `IA analisou ${suggestions.length} rubrica(s) (${json.engine === "gemini_2_5_flash" ? "Gemini 2.5 Flash" : "Heurística"}) — revise e clique em Memorizar se desejar.`
      );
    } catch (err) {
      setActionToast(err instanceof Error ? err.message : "Falha ao consultar classificador de IA.");
    } finally {
      setIsAnalyzingExceptionsAi(false);
    }
  };

  const openQuickGapEditor = (
    employeeId: string,
    employeeName: string,
    empresa: string,
    competencia: string
  ) => {
    const normComp = competencia.slice(0, 7);
    const existing =
      robotLoadedCosts.find(
        (c) => c.employee_id === employeeId && String(c.competencia || "").slice(0, 7) === normComp
      ) ||
      coverageCosts.find(
        (c) => c.employee_id === employeeId && String(c.competencia || "").slice(0, 7) === normComp
      );
    const ad = (existing?.verbas_adicionais as Record<string, unknown> | undefined) || {};
    const vNivel = Number(ad.valor_nivel !== undefined ? ad.valor_nivel : existing?.valor_ajuda_custo || 0);
    const vAjudaExtra = Number(ad.ajuda_custo_extra || 0);

    setQuickGapTarget({
      employeeId,
      employeeName,
      empresa,
      competencia: `${normComp}-01`,
      existingCostId: existing?.id,
    });
    setQuickGapDraft({
      valor_holerite: Number(existing?.valor_holerite || existing?.valor_fixo || 0),
      valor_adiantamento: Number(existing?.valor_adiantamento || 0),
      inss_empregado: Number(existing?.inss_empregado || ad.inss_empregado || 0),
      irrf_empregado: Number(existing?.irrf_empregado || ad.irrf_empregado || 0),
      valor_consignado: Number(existing?.valor_consignado || ad.valor_consignado || 0),
      valor_pensao_alimenticia: Number(existing?.valor_pensao_alimenticia || ad.valor_pensao_alimenticia || 0),
      valor_fgts: Number(existing?.valor_fgts || ad.valor_fgts || 0),
      desconto_vt: Number(ad.desconto_vt || 0),
      valor_faltas: Number(existing?.valor_faltas || ad.valor_faltas || 0),
      desconto_beneficios_folha: Number(ad.desconto_beneficios_folha || 0),
      valor_vt: Number(existing?.valor_vt || 0),
      valor_vr: Number(existing?.valor_vr || 0),
      valor_cesta: Number(existing?.valor_cesta || 0),
      valor_nivel: vNivel,
      valor_bonus: Number(existing?.valor_bonus || 0),
      ajuda_custo_extra: vAjudaExtra,
    });
  };

  const quickGapPreview = useMemo(() => {
    const d = quickGapDraft;
    const totalDescontos =
      d.inss_empregado +
      d.irrf_empregado +
      d.valor_consignado +
      d.valor_pensao_alimenticia +
      d.desconto_vt +
      d.valor_faltas +
      d.desconto_beneficios_folha +
      d.valor_adiantamento;
    return calculateRowFinancials(
      {
        valor_fixo: d.valor_holerite,
        valor_holerite: d.valor_holerite,
        valor_adiantamento: d.valor_adiantamento,
        inss_empregado: d.inss_empregado,
        irrf_empregado: d.irrf_empregado,
        valor_consignado: d.valor_consignado,
        valor_pensao_alimenticia: d.valor_pensao_alimenticia,
        valor_fgts: d.valor_fgts,
        valor_faltas: d.valor_faltas,
        valor_descontos: Math.round(totalDescontos * 100) / 100,
        valor_vt: d.valor_vt,
        valor_vr: d.valor_vr,
        valor_cesta: d.valor_cesta,
        valor_bonus: d.valor_bonus,
        valor_ajuda_custo: Math.round((d.valor_nivel + d.ajuda_custo_extra) * 100) / 100,
        verbas_adicionais: {
          desconto_vt: d.desconto_vt,
          desconto_beneficios_folha: d.desconto_beneficios_folha,
          desconto_adiantamento: d.valor_adiantamento,
        },
      },
      true
    );
  }, [quickGapDraft]);

  const handleSaveQuickGap = async () => {
    if (!quickGapTarget) return;
    setIsSavingQuickGap(true);
    try {
      const d = quickGapDraft;
      const totalDescontos =
        Math.round(
          (d.inss_empregado +
            d.irrf_empregado +
            d.valor_consignado +
            d.valor_pensao_alimenticia +
            d.desconto_vt +
            d.valor_faltas +
            d.desconto_beneficios_folha +
            d.valor_adiantamento) *
            100
        ) / 100;

      const saved = await PeopleHRService.upsertMonthlyCost({
        employee_id: quickGapTarget.employeeId,
        competencia: quickGapTarget.competencia,
        vinculo_tipo: "CLT",
        valor_fixo: d.valor_holerite,
        valor_holerite: d.valor_holerite,
        valor_adiantamento: d.valor_adiantamento,
        inss_empregado: d.inss_empregado,
        irrf_empregado: d.irrf_empregado,
        valor_consignado: d.valor_consignado,
        valor_pensao_alimenticia: d.valor_pensao_alimenticia,
        valor_fgts: d.valor_fgts,
        valor_faltas: d.valor_faltas,
        valor_descontos: totalDescontos,
        valor_vt: d.valor_vt,
        valor_vr: d.valor_vr,
        valor_cesta: d.valor_cesta,
        valor_bonus: d.valor_bonus,
        valor_incentivos: 0,
        valor_ajuda_custo: Math.round((d.valor_nivel + d.ajuda_custo_extra) * 100) / 100,
        valor_liquido: quickGapPreview.realTotal,
        origem: "manual",
        observacao: `Lançamento rápido via Auditoria de Cobertura (${formatCompShort(quickGapTarget.competencia)})`,
        verbas_adicionais: {
          valor_nivel: d.valor_nivel,
          ajuda_custo_extra: d.ajuda_custo_extra,
          desconto_vt: d.desconto_vt,
          desconto_beneficios_folha: d.desconto_beneficios_folha,
          desconto_adiantamento: d.valor_adiantamento,
          inss_empregado: d.inss_empregado,
          irrf_empregado: d.irrf_empregado,
          valor_consignado: d.valor_consignado,
          valor_pensao_alimenticia: d.valor_pensao_alimenticia,
          valor_fgts: d.valor_fgts,
          valor_faltas: d.valor_faltas,
        },
      });

      setCoverageCosts((prev) => {
        const idx = prev.findIndex(
          (c) =>
            c.employee_id === quickGapTarget.employeeId &&
            String(c.competencia || "").slice(0, 7) === quickGapTarget.competencia.slice(0, 7)
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [saved, ...prev];
      });

      if (robotParsedFiles.length > 0) {
        const nextRobotCosts = (() => {
          const idx = robotLoadedCosts.findIndex(
            (c) =>
              c.employee_id === quickGapTarget.employeeId &&
              String(c.competencia || "").slice(0, 7) === quickGapTarget.competencia.slice(0, 7)
          );
          if (idx >= 0) {
            const next = [...robotLoadedCosts];
            next[idx] = saved;
            return next;
          }
          return [saved, ...robotLoadedCosts];
        })();
        refreshRobotAuditState(nextRobotCosts, robotAcknowledgedMap, selectedRobotItem?.id);
      }

      setActionToast(
        `Lançamento salvo: ${quickGapTarget.employeeName} (${formatCompShort(quickGapTarget.competencia)}) — Com Repasses+FGTS: ${formatCurrency(quickGapPreview.custoEmpresaTotal)}`
      );
      setQuickGapTarget(null);
      onSuccess();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Erro ao salvar lançamento rápido CLT.");
    } finally {
      setIsSavingQuickGap(false);
    }
  };

  const handleRelinkRow = (rowId: string, employeeId: string) => {
    const emp = cltEmployees.find((e) => e.id === employeeId) || null;
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? relinkReconciliationRow(r, emp, existingCosts) : r)));
  };

  const handleToggleIgnoreRow = (rowId: string) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, isIgnored: !r.isIgnored } : r)));
  };

  const handleBulkResolveFilteredConflicts = (decision: CellResolutionDecision) => {
    const targetIds = new Set(filteredRows.map((r) => r.rowId));
    let affected = 0;
    setRows((prev) =>
      prev.map((r) => {
        if (!targetIds.has(r.rowId) || r.isIgnored) return r;
        let next = r;
        for (const [cat, cell] of Object.entries(r.cells) as Array<[CltAuditCategory, ReconciliationCell | undefined]>) {
          if (!cell) continue;
          if (categoryFilter !== "ALL" && cat !== categoryFilter) continue;
          if (cell.status === "CONFLICT") {
            next = updateCellDecision(next, cat, { decision });
            affected += 1;
          }
        }
        return next;
      })
    );
    if (affected > 0) {
      const label =
        decision === "USE_NEW"
          ? "Usar Novo"
          : decision === "KEEP_CURRENT"
            ? "Manter Atual"
            : "Pendência";
      setActionToast(`${affected} conflito(s) marcado(s) como "${label}". Clique em "Homologar & Registrar Pendências" no rodapé para confirmar.`);
    }
  };

  const handleCommit = async () => {
    setIsCommitting(true);
    setParseError(null);
    try {
      const { commitPayloads, pendingDivergences, touchedCompetencias } =
        buildNonDestructiveCommitAndDivergences(rows, existingCosts, allWarnings);

      if (commitPayloads.length === 0 && pendingDivergences.length === 0) {
        alert("Nenhuma alteração aprovada ou divergência pendente para registrar.");
        setIsCommitting(false);
        return;
      }

      let snapshotCount = 0;
      const fileNames = parsedFiles.map((f) => f.fileName);

      if (commitPayloads.length > 0) {
        // Cria 1 snapshot pré-lote por competência afetada para permitir rollback em 1 clique
        for (const comp of touchedCompetencias) {
          const payloadsInComp = commitPayloads.filter((p) => p.competencia === comp);
          const empIds = payloadsInComp.map((p) => String(p.employee_id || "")).filter(Boolean);
          const empSet = new Set(empIds);
          const prevRows = existingCosts.filter(
            (c) => String(c.competencia || "").slice(0, 10) === comp && empSet.has(c.employee_id)
          );
          const totalAmt = payloadsInComp.reduce((s, p) => s + Number(p.valor_liquido || 0), 0);

          const snapId = await createPreCommitImportSnapshot({
            competencia: comp,
            scope: "CLT_FOLHA",
            engine: "deterministic_clt_multi_pdf",
            fileName: fileNames.join(", ").slice(0, 140),
            fileHash: parsedFiles.map((f) => f.fileHash).filter(Boolean).join("|").slice(0, 128) || null,
            previousRows: prevRows,
            committedEmployeeIds: empIds,
            totalAmountCommitted: totalAmt,
          });
          if (snapId) snapshotCount += 1;
        }

        await PeopleHRService.saveMonthlyCostsBatch(commitPayloads);
      }

      if (pendingDivergences.length > 0) {
        await saveCltImportDivergences(
          {
            fileNames,
            competencias: availableComps,
            batchNote: `Conciliação Multi-PDF (${commitPayloads.length} gravados, ${pendingDivergences.length} divergências registradas).`,
          },
          pendingDivergences
        );
        void loadDivergences();
      }

      setCommitResult({
        committedCount: commitPayloads.length,
        competenciasCount: touchedCompetencias.length,
        divergencesCount: pendingDivergences.length,
        savedDivergences: pendingDivergences,
        snapshotCount,
      });
      setStep("done");

      // Atualiza o mapa de decisões "Manter Atual" e reexecuta o Robô Auditor em segundo plano (sem mudar de aba)
      const nextAckMap: Record<string, RobotAcknowledgedDecision> = { ...robotAcknowledgedMap };
      for (const r of rows) {
        if (!r.matchedEmployeeId || r.isIgnored) continue;
        const compYm = String(r.competencia || "").slice(0, 7);
        if (!compYm) continue;
        for (const cat of ALL_AUDIT_CATEGORIES) {
          const cell = r.cells[cat];
          if (cell && cell.decision === "KEEP_CURRENT") {
            nextAckMap[`${r.matchedEmployeeId}::${compYm}::${cat}`] = {
              decision: "KEEP_CURRENT",
              note: cell.auditorNote,
            };
          }
        }
      }
      setRobotAcknowledgedMap(nextAckMap);

      if (robotParsedFiles.length > 0) {
        const robotEntries = robotParsedFiles.flatMap((f) => f.entries);
        const robotWarnings = robotParsedFiles.flatMap((f) => f.warnings);
        const robotComps = Array.from(new Set(robotParsedFiles.flatMap((f) => f.competencias))).sort();
        const refreshedArrays = await Promise.all(
          robotComps.map((comp) =>
            PeopleHRService.getMonthlyCostsByCompetencia(comp).catch(() => [] as MonthlyCost[])
          )
        );
        const refreshedCosts = refreshedArrays.flat();
        const refreshedReport = runBidirectionalCltAudit({
          entries: robotEntries,
          warnings: robotWarnings,
          employees,
          existingCosts: refreshedCosts,
          acknowledgedKeys: nextAckMap,
        });
        setRobotLoadedCosts(refreshedCosts);
        setRobotReport(refreshedReport);
      }

      if (commitPayloads.length > 0) {
        onSuccess();
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Erro ao homologar conciliação CLT.");
    } finally {
      setIsCommitting(false);
    }
  };

  const openPrintDivergenceReport = (items: PendingDivergenceItem[], filesLabel?: string[]) => {
    const html = generateDivergenceReportHtml(items, {
      fileNames: filesLabel || parsedFiles.map((f) => f.fileName),
      filterLabel: activeTab === "divergences" ? `Status: ${divStatusFilter}` : "Divergências Pendentes do Lote",
    });
    const win = window.open("", "_blank");
    if (!win) {
      alert("Permita pop-ups para visualizar e imprimir o relatório de divergências.");
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        // usuário pode imprimir manualmente na janela aberta
      }
    }, 350);
  };

  const downloadCsvDivergenceReport = (items: PendingDivergenceItem[], prefix = "divergencias-clt") => {
    const csv = generateDivergenceReportCsv(items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleUpdateDivergenceStatus = async (
    batchId: string,
    itemId: string,
    nextStatus: PendingDivergenceItem["status"]
  ) => {
    const key = `${batchId}_${itemId}`;
    setUpdatingDivId(key);
    try {
      const note =
        nextStatus !== "PENDENTE"
          ? window.prompt("Deseja registrar uma observação da tratativa? (opcional)", "") ?? undefined
          : undefined;
      await updateCltDivergenceItemStatus(batchId, itemId, nextStatus, note);
      await loadDivergences();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Falha ao atualizar status.");
    } finally {
      setUpdatingDivId(null);
    }
  };

  const resetWorkflow = () => {
    setSelectedFiles([]);
    setParsedFiles([]);
    setRows([]);
    setAllWarnings([]);
    setCommitResult(null);
    setParseError(null);
    setStep("upload");
  };

  const renderReconcileFooter = (inOverlay: boolean) => (
    <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
      <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-3">
        <span>
          <strong className="text-emerald-700 dark:text-emerald-400">{stats.approvedCellsCount}</strong> células para gravar (preservando demais campos)
        </span>
        <span>•</span>
        <span>
          <strong className="text-amber-700 dark:text-amber-400">{stats.pendingDivergenceCount + stats.unmatchedRowsCount}</strong> divergências/pendências para tratativa
        </span>
      </div>
      <div className="flex items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => {
            if (inOverlay) {
              setIsRobotReconcileOverlayOpen(false);
            } else {
              resetWorkflow();
            }
          }}
          className="min-h-[44px] px-4 py-2 rounded-2xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          {inOverlay ? (
            <>
              <ArrowLeft size={14} />
              <span>Voltar ao Robô Auditor</span>
            </>
          ) : (
            <span>Voltar / Trocar PDFs</span>
          )}
        </button>
        <button
          type="button"
          disabled={isCommitting}
          onClick={handleCommit}
          className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-black flex items-center gap-2 shadow-sm cursor-pointer"
        >
          {isCommitting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Homologando...</span>
            </>
          ) : (
            <>
              <ShieldCheck size={16} />
              <span>Homologar &amp; Registrar Pendências</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center ${
        isFullscreen ? "p-0" : "p-0 sm:p-4"
      } bg-slate-950/80 backdrop-blur-sm`}
    >
      <div
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${
          isFullscreen
            ? "w-screen h-screen rounded-none max-w-none max-h-none border-0"
            : "w-full h-full sm:h-auto sm:max-w-7xl sm:max-h-[95vh] rounded-none sm:rounded-3xl"
        } flex flex-col shadow-2xl overflow-hidden`}
      >
        {/* HEADER */}
        <div className="p-3 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <GitCompare size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-lg font-black text-slate-900 dark:text-white truncate">
                Auditoria &amp; Conciliação CLT em Lote (Multi-PDF)
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Merge não-destrutivo por categoria RH (Valor Nível, Bonificação, VT, VR, VA/Flash e Folha) + tratativas.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex bg-slate-200/70 dark:bg-slate-800 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setIsRobotReconcileOverlayOpen(false);
                  setIsRobotDivOverlayOpen(false);
                  setActiveTab("reconcile");
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeTab === "reconcile"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <FileCheck2 size={14} />
                <span>Conciliar PDFs</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRobotReconcileOverlayOpen(false);
                  setIsRobotDivOverlayOpen(false);
                  setActiveTab("robot_audit");
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeTab === "robot_audit"
                    ? "bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <ShieldCheck size={14} />
                <span>Robô Auditor</span>
                {robotReport && robotReport.summary.issuesCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-rose-500 text-white font-black">
                    {robotReport.summary.issuesCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRobotReconcileOverlayOpen(false);
                  setIsRobotDivOverlayOpen(false);
                  setActiveTab("divergences");
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeTab === "divergences"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <History size={14} />
                <span>Divergências Pendentes</span>
                {flattenedDivergences.filter((i) => i.status === "PENDENTE").length > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500 text-white font-black">
                    {flattenedDivergences.filter((i) => i.status === "PENDENTE").length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRobotReconcileOverlayOpen(false);
                  setIsRobotDivOverlayOpen(false);
                  setActiveTab("coverage");
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeTab === "coverage"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <Table size={14} />
                <span>Cobertura &amp; Lacunas</span>
                {coverageMatrix.summary.totalGaps > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-rose-500 text-white font-black">
                    {coverageMatrix.summary.totalGaps}
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="hidden sm:flex min-h-[40px] px-2.5 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Alternar tela cheia"
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Fechar modal"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* BODY */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
          {parseError && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-300">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
              <span className="font-semibold">{parseError}</span>
            </div>
          )}

          {actionToast && (
            <div className="sticky top-0 z-20 p-2.5 bg-emerald-600 text-white rounded-2xl shadow-lg flex items-center justify-between gap-2 text-xs font-bold animate-in fade-in">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 size={15} className="shrink-0" />
                <span className="truncate">{actionToast}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionToast(null)}
                className="px-2 py-0.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-[10px] font-black shrink-0"
              >
                OK
              </button>
            </div>
          )}

          {/* ─── ABA 1: CONCILIAÇÃO MULTI-PDF (TAMBÉM ABERTA EM JANELA SOBREPOSTA AO ROBÔ AUDITOR) ─── */}
          {(activeTab === "reconcile" || isRobotReconcileOverlayOpen) && (
            <div
              className={
                isRobotReconcileOverlayOpen
                  ? "fixed inset-0 z-[85] flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
                  : ""
              }
            >
              <div
                className={
                  isRobotReconcileOverlayOpen
                    ? "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-6xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden"
                    : ""
                }
              >
                {isRobotReconcileOverlayOpen && (
                  <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div>
                      <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <FileCheck2 size={16} className="text-emerald-600" />
                        <span>Mesa de Conciliação CLT (sobreposta ao Robô Auditor)</span>
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Seu relatório do Robô Auditor permanece preservado abaixo sem precisar reenviar arquivos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsRobotReconcileOverlayOpen(false)}
                      className="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft size={14} />
                      <span>Voltar ao Robô Auditor (manter relatório)</span>
                    </button>
                  </div>
                )}
                <div className={isRobotReconcileOverlayOpen ? "flex-1 overflow-y-auto p-3 sm:p-5 space-y-4" : "space-y-4"}>
              {/* STEP 1: UPLOAD MULTI-PDF */}
              {!isRobotReconcileOverlayOpen && step === "upload" && (
                <div className="space-y-4 max-w-4xl mx-auto">
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleAddFiles(e.dataTransfer.files);
                    }}
                    className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 rounded-3xl p-6 sm:p-10 text-center bg-slate-50/70 dark:bg-slate-900/50 transition-colors"
                  >
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center mb-3">
                      <Upload size={24} />
                    </div>
                    <h4 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                      Arraste todos os PDFs CLT de uma vez
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-xl mx-auto">
                      Suporta Extratos Domínio (DZM e Mar Brasil), VT + Flash + Diferenças, VR/VA Mar Brasil, Matriz VA e Planilha Nível &amp; Bonificação (múltiplas competências no mesmo envio).
                    </p>

                    <label className="mt-4 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white rounded-2xl text-xs sm:text-sm font-bold cursor-pointer shadow-sm">
                      <Plus size={16} />
                      <span>Selecionar Arquivos PDF</span>
                      <input
                        type="file"
                        accept="application/pdf"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          handleAddFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>

                  {selectedFiles.length > 0 && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          {selectedFiles.length} arquivo(s) na fila de leitura
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedFiles([])}
                          className="text-xs font-bold text-rose-600 hover:text-rose-700 min-h-[36px] px-2"
                        >
                          Limpar fila
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {selectedFiles.map((f, idx) => (
                          <div
                            key={`${f.name}_${f.size}`}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText size={16} className="text-emerald-600 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {f.name}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {(f.size / 1024).toFixed(1)} KB
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-lg"
                              aria-label={`Remover ${f.name}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className="pt-2 flex flex-col gap-3 border-t border-slate-100 dark:border-slate-800">
                        {isParsing && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                              <span>{parsingProgressText || "Processando arquivos PDF..."}</span>
                              <span>{parsingPercent}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 transition-all duration-300"
                                style={{ width: `${Math.max(5, parsingPercent)}%` }}
                              />
                            </div>
                          </div>
                        )}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                            <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                            <span>
                              Nenhuma alteração será gravada no Supabase antes da sua auditoria campo a campo.
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={isParsing}
                            onClick={handleParseAllFiles}
                            className="min-h-[44px] px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-2xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                          >
                            {isParsing ? (
                              <>
                                <Loader2 size={16} className="animate-spin" />
                                <span>{parsingProgressText || "Processando PDFs..."}</span>
                              </>
                            ) : (
                              <>
                                <GitCompare size={16} />
                                <span>Analisar &amp; Abrir Mesa de Auditoria</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: MESA DE AUDITORIA CAMPO-A-CAMPO */}
              {step === "audit" && (
                <div className="space-y-4">
                  {/* KPIs EXECUTIVOS */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] font-bold uppercase text-slate-500">Competências</div>
                      <div className="text-lg font-black text-slate-900 dark:text-white">
                        {stats.competenciasCount}
                      </div>
                      <div className="text-[10px] text-slate-500">{stats.totalRows} linhas</div>
                    </div>
                    <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                      <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                        Novos / Aprovados
                      </div>
                      <div className="text-lg font-black text-emerald-800 dark:text-emerald-300">
                        {stats.approvedCellsCount}
                      </div>
                      <div className="text-[10px] text-emerald-700/80">{stats.newCellsCount} células inéditas</div>
                    </div>
                    <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                      <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
                        Conflitos Detectados
                      </div>
                      <div className="text-lg font-black text-amber-800 dark:text-amber-300">
                        {stats.conflictCellsCount}
                      </div>
                      <div className="text-[10px] text-amber-700/80">
                        {stats.pendingDivergenceCount} p/ tratativa
                      </div>
                    </div>
                    <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                      <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400">
                        Não Vinculados
                      </div>
                      <div className="text-lg font-black text-rose-800 dark:text-rose-300">
                        {stats.unmatchedRowsCount}
                      </div>
                      <div className="text-[10px] text-rose-700/80">Vincular ou pendente</div>
                    </div>
                    <div className="col-span-2 sm:col-span-1 p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
                      <div className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400">
                        Impacto Líquido Previsto
                      </div>
                      <div className="text-lg font-black text-sky-900 dark:text-sky-200 tabular-nums">
                        {stats.netImpactAbs >= 0 ? "+" : ""}
                        {formatCurrency(stats.netImpactAbs)}
                      </div>
                      <div className="text-[10px] text-sky-700/80 tabular-nums">
                        Atual {formatCurrency(stats.totalCurrentInScope)}
                      </div>
                    </div>
                  </div>

                  {unclassifiedFolhaCount > 0 && (
                    <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
                        <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                        <span>
                          Detectadas <strong>{unclassifiedFolhaCount} rubrica(s) de desconto inéditas/excepcionais</strong> na folha que precisam ser enquadradas nos 3 blocos contábeis.
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isAnalyzingExceptionsAi}
                        onClick={() => handleAnalyzeExceptionsWithAi()}
                        className="min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
                      >
                        {isAnalyzingExceptionsAi ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} className="text-emerald-400" />}
                        <span>Analisar Exceções com IA ({unclassifiedFolhaCount})</span>
                      </button>
                    </div>
                  )}

                  {/* ALERTAS ESTRUTURAIS DOS DOCUMENTOS */}
                  {allWarnings.length > 0 && (
                    <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-200">
                          <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                          <span>
                            {allWarnings.length} alerta(s) estruturais nos PDFs (páginas duplicadas, competências mistas, Pró-Labore ignorado)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpandedWarningsOpen(!expandedWarningsOpen)}
                          className="min-h-[36px] px-3 text-xs font-bold text-amber-800 dark:text-amber-200 bg-white/80 dark:bg-slate-900 rounded-xl border border-amber-300 dark:border-amber-700"
                        >
                          {expandedWarningsOpen ? "Recolher Alertas" : "Ver Detalhes"}
                        </button>
                      </div>
                      {expandedWarningsOpen && (
                        <div className="mt-2.5 space-y-1.5 max-h-44 overflow-y-auto text-[11px] text-amber-900 dark:text-amber-100">
                          {allWarnings.map((w) => (
                            <div
                              key={w.id}
                              className="p-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200 dark:border-amber-900 flex items-start gap-2"
                            >
                              <Info size={13} className="shrink-0 mt-0.5 text-amber-600" />
                              <span>
                                <strong>[{w.fileName} p.{w.pageNumber}]</strong> {w.message}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* BARRA DE FILTROS E AÇÕES EM MASSA */}
                  <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                      <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Buscar colaborador ou CPF..."
                          className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
                        />
                      </div>

                      <select
                        value={compFilter}
                        onChange={(e) => setCompFilter(e.target.value)}
                        className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100"
                      >
                        <option value="ALL">Todas Competências ({availableComps.length})</option>
                        {availableComps.map((c) => (
                          <option key={c} value={c}>
                            {formatCompShort(c)}
                          </option>
                        ))}
                      </select>

                      <select
                        value={empresaFilter}
                        onChange={(e) => setEmpresaFilter(e.target.value)}
                        className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100"
                      >
                        <option value="ALL">Todas Empresas</option>
                        <option value="DZM">DZM</option>
                        <option value="MarBR">MarBR</option>
                      </select>

                      <select
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                        className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100"
                      >
                        <option value="ALL">Todas Verbas / Categorias</option>
                        {ALL_AUDIT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {HR_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>

                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                        className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100"
                      >
                        <option value="CONFLICT">Somente Conflitos</option>
                        <option value="PENDING">Pendências / Não Resolvidos</option>
                        <option value="NEW">Novos Lançamentos</option>
                        <option value="UNMATCHED">Não Vinculados</option>
                        <option value="MATCHED">Já Conciliados (Iguais)</option>
                        <option value="ALL">Todos ({rows.length})</option>
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-[11px] font-bold text-slate-500">
                          Exibindo {filteredRows.length} de {rows.length} registros
                        </span>
                        {statusFilter === "CONFLICT" && (
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hideResolvedConflicts}
                              onChange={(e) => setHideResolvedConflicts(e.target.checked)}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span>Ocultar conflitos já decididos</span>
                          </label>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleBulkResolveFilteredConflicts("USE_NEW")}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Usar Novo (Conflitos Visíveis)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkResolveFilteredConflicts("KEEP_CURRENT")}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                        >
                          Manter Atual (Registrar Divergência)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkResolveFilteredConflicts("PENDING_DIVERGENCE")}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Deixar Pendente
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* LISTA DE AUDITORIA MOBILE-FIRST (CARDS POR COLABORADOR/COMPETÊNCIA) */}
                  {filteredRows.length === 0 ? (
                    <div className="p-8 text-center rounded-2xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      Nenhum lançamento encontrado para os filtros aplicados.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredRows.map((row) => {
                        const visibleCells = ALL_AUDIT_CATEGORIES.map((c) => row.cells[c]).filter(
                          (c): c is ReconciliationCell =>
                            Boolean(c) && (categoryFilter === "ALL" || c?.category === categoryFilter)
                        );
                        if (visibleCells.length === 0) return null;

                        return (
                          <div
                            key={row.rowId}
                            className={`rounded-2xl border p-3 sm:p-4 transition-all ${
                              row.isIgnored
                                ? "bg-slate-100/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-60"
                                : !row.matchedEmployeeId
                                  ? "bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900"
                                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-2xs"
                            }`}
                          >
                            {/* Cabeçalho da linha */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-black">
                                    {formatCompShort(row.competencia)}
                                  </span>
                                  {row.empresa && (
                                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                                      {row.empresa}
                                    </span>
                                  )}
                                  <span className="text-sm font-black text-slate-900 dark:text-white truncate">
                                    {row.matchedEmployeeName}
                                  </span>
                                  {row.matchMethod === "FUZZY_NAME" && (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold">
                                      Nome aprox. ({Math.round(row.matchScore * 100)}%) • PDF: {row.extractedName}
                                    </span>
                                  )}
                                  {row.hasExistingCostInDb && (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                                      Já possui mês no banco
                                    </span>
                                  )}
                                </div>
                                {row.extractedCpf && (
                                  <div className="text-[11px] text-slate-500">CPF PDF: {row.extractedCpf}</div>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {!row.matchedEmployeeId && (
                                  <select
                                    value=""
                                    onChange={(e) => handleRelinkRow(row.rowId, e.target.value)}
                                    className="min-h-[40px] max-w-xs px-2.5 rounded-xl border border-rose-300 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100"
                                  >
                                    <option value="">Vincular colaborador CLT...</option>
                                    {cltEmployees.map((emp) => (
                                      <option key={emp.id} value={emp.id}>
                                        {emp.name} ({emp.company})
                                      </option>
                                    ))}
                                  </select>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleToggleIgnoreRow(row.rowId)}
                                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  {row.isIgnored ? "Reativar linha" : "Ignorar linha"}
                                </button>
                              </div>
                            </div>

                            {row.warnings.length > 0 && (
                              <div className="mt-2 space-y-1">
                                {row.warnings.map((w) => (
                                  <div
                                    key={w.id}
                                    className="px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 font-semibold"
                                  >
                                    {w.message}
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Células por categoria RH */}
                            {!row.isIgnored && (
                              <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                                {visibleCells.map((cell) => {
                                  const isConflict = cell.status === "CONFLICT";
                                  const isNew = cell.status === "NEW";
                                  const isApprovedNew = cell.decision === "USE_NEW";
                                  const isApprovedSum = cell.decision === "ADD_COMPLEMENT";
                                  const isKeptCurrent = isConflict && cell.decision === "KEEP_CURRENT";
                                  const isPendingDecision =
                                    cell.decision === "PENDING_DIVERGENCE" || isKeptCurrent;

                                  const badgeText = isConflict
                                    ? isApprovedNew
                                      ? "✓ APROVADO · USAR NOVO"
                                      : isApprovedSum
                                        ? "✓ APROVADO · SOMAR"
                                        : isKeptCurrent
                                          ? "MANTIDO · IRÁ P/ DIVERGÊNCIAS"
                                          : "CONFLITO · PENDENTE"
                                    : isNew
                                      ? isApprovedNew
                                        ? "NOVO · PRONTO P/ GRAVAR"
                                        : "NOVO · PENDENTE"
                                      : "IGUAL";

                                  const isFolhaWithSubDiff =
                                    cell.category === "FOLHA" &&
                                    Math.abs(cell.deltaAbs) <= 0.01 &&
                                    (cell.payrollSubDiffs?.length || 0) > 0;
                                  const subDiffTotal = (cell.payrollSubDiffs || []).reduce(
                                    (s, d) => s + Math.abs(d.diffAmount),
                                    0
                                  );
                                  const actionCaption =
                                    cell.decision === "USE_NEW"
                                      ? isFolhaWithSubDiff
                                        ? `Atualizará as sub-rubricas divergentes no banco (mantendo Proventos em ${formatCurrency(cell.effectiveNewValue)}) ao homologar.`
                                        : `Gravará ${formatCurrency(cell.effectiveNewValue)} no banco ao clicar em Homologar.`
                                      : cell.decision === "ADD_COMPLEMENT"
                                        ? `Somará ${formatCurrency(cell.currentValue)} + ${formatCurrency(cell.proposedValue)} = ${formatCurrency(cell.effectiveNewValue)} ao homologar.`
                                        : cell.decision === "KEEP_CURRENT"
                                          ? `Manterá ${formatCurrency(cell.currentValue)} no banco e registrará divergência para tratativa.`
                                          : "Não gravará agora — ficará salvo em Divergências Pendentes.";

                                  return (
                                    <div
                                      key={cell.category}
                                      className={`rounded-xl border p-3 space-y-2 transition-colors ${
                                        isConflict && (isApprovedNew || isApprovedSum)
                                          ? "border-emerald-400 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30"
                                          : isPendingDecision
                                            ? "border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20"
                                            : isNew
                                              ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20"
                                              : "border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-black text-slate-900 dark:text-white">
                                          {cell.categoryLabel}
                                          {cell.nivelLabel ? ` (${cell.nivelLabel})` : ""}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (editingCellKey === `${row.rowId}__${cell.category}`) {
                                                setEditingCellKey(null);
                                              } else {
                                                openInlineCellEditor(row.rowId, cell);
                                              }
                                            }}
                                            className="min-h-[26px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-700 flex items-center gap-1 cursor-pointer"
                                            title="Ajustar valor antes de homologar"
                                          >
                                            <Edit3 size={10} />
                                            <span>Editar</span>
                                          </button>
                                          <span
                                            className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                              isConflict && isApprovedNew
                                                ? "bg-emerald-600 text-white"
                                                : isConflict && isApprovedSum
                                                  ? "bg-sky-600 text-white"
                                                  : isKeptCurrent
                                                    ? "bg-slate-700 text-white"
                                                    : isConflict
                                                      ? "bg-amber-200/80 text-amber-900"
                                                      : isNew
                                                        ? "bg-emerald-200/80 text-emerald-900"
                                                        : "bg-slate-200 text-slate-700"
                                            }`}
                                          >
                                            {badgeText}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Comparação Atual x Relatório x Delta */}
                                      <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-white dark:bg-slate-900 rounded-lg p-2 border border-slate-200/70 dark:border-slate-700">
                                        <div>
                                          <div className="text-[9px] font-bold uppercase text-slate-400">
                                            {cell.category === "FOLHA" ? "Proventos (Banco)" : "Banco Atual"}
                                          </div>
                                          <div className="font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                                            {formatCurrency(cell.currentValue)}
                                          </div>
                                        </div>
                                        <div>
                                          <div className="text-[9px] font-bold uppercase text-slate-400">
                                            {cell.category === "FOLHA" ? "Proventos (PDF)" : "Relatório PDF"}
                                          </div>
                                          <div className="font-black text-slate-900 dark:text-white tabular-nums">
                                            {formatCurrency(cell.proposedValue)}
                                          </div>
                                        </div>
                                        <div className="text-right">
                                          <div className="text-[9px] font-bold uppercase text-slate-400">Diferença</div>
                                          {isFolhaWithSubDiff ? (
                                            <div className="font-black text-amber-700 dark:text-amber-300 tabular-nums">
                                              <span>Sub-rubricas</span>
                                              <div className="text-[10px]">Δ {formatCurrency(subDiffTotal)}</div>
                                            </div>
                                          ) : (
                                            <div
                                              className={`font-black tabular-nums ${
                                                Math.abs(cell.deltaAbs) <= 0.01
                                                  ? "text-slate-500"
                                                  : cell.deltaAbs > 0
                                                    ? "text-sky-700 dark:text-sky-400"
                                                    : "text-rose-600"
                                              }`}
                                            >
                                              {cell.deltaAbs >= 0 ? "+" : ""}
                                              {formatCurrency(cell.deltaAbs)}
                                              {cell.deltaPct !== null ? ` (${cell.deltaPct > 0 ? "+" : ""}${cell.deltaPct.toFixed(1)}%)` : ""}
                                            </div>
                                          )}
                                        </div>
                                      </div>

                                      {/* Conflito entre fontes do PDF (ex.: VA Matriz x Flash Flexível) */}
                                      {cell.candidateOptions.length > 1 && (
                                        <div className="space-y-1">
                                          <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                            Fonte do Relatório:
                                          </div>
                                          <select
                                            value={cell.selectedCandidateId}
                                            onChange={(e) =>
                                              handleRowCellUpdate(row.rowId, cell.category, {
                                                selectedCandidateId: e.target.value,
                                              })
                                            }
                                            className="w-full min-h-[38px] px-2 rounded-lg border border-amber-300 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-800 dark:text-slate-100"
                                          >
                                            {cell.candidateOptions.map((opt) => (
                                              <option key={opt.id} value={opt.id}>
                                                {opt.label}: {formatCurrency(opt.amount)}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      )}

                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={cell.sources.map((s) => `${s.fileName} p.${s.pageNumber}: R$ ${s.amount.toFixed(2)}`).join(" + ")}>
                                        Origem:{" "}
                                        {cell.sources
                                          .map((s) => `${s.fileName} p.${s.pageNumber} (${formatCurrency(s.amount)})`)
                                          .join(" + ")}
                                      </div>

                                      {/* Divergências detectadas em sub-rubricas da Folha mesmo quando Proventos empatam */}
                                      {cell.payrollSubDiffs && cell.payrollSubDiffs.length > 0 && (
                                        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-1.5 text-[10px] text-amber-950 dark:text-amber-100">
                                          <div className="font-black uppercase flex items-center gap-1 text-amber-900 dark:text-amber-200">
                                            <AlertTriangle size={12} className="text-amber-600 shrink-0" />
                                            <span>
                                              O que está divergindo (Banco Atual × PDF Novo)
                                            </span>
                                          </div>
                                          <p className="text-[10px] text-amber-800 dark:text-amber-300 leading-snug">
                                            {Math.abs(cell.deltaAbs) <= 0.01
                                              ? `Os Proventos já conferem no banco (${formatCurrency(cell.currentValue)}), mas ${cell.payrollSubDiffs.length} rubrica(s) de descontos/encargos estão zeradas ou diferentes no Banco Atual:`
                                              : `${cell.payrollSubDiffs.length} sub-rubrica(s) com diferença entre Banco Atual e PDF Novo:`}
                                          </p>
                                          <div className="grid grid-cols-12 gap-1 font-black text-[9px] uppercase text-amber-800/80 dark:text-amber-300/80 border-b border-amber-200 dark:border-amber-800 pb-0.5">
                                            <span className="col-span-5">Rubrica</span>
                                            <span className="col-span-2 text-right">Banco Atual</span>
                                            <span className="col-span-2 text-right">PDF Novo</span>
                                            <span className="col-span-3 text-right">Diferença</span>
                                          </div>
                                          {cell.payrollSubDiffs.map((sd) => (
                                            <div key={sd.field} className="grid grid-cols-12 items-center gap-1">
                                              <span className="col-span-5 font-bold truncate" title={sd.label}>{sd.label}</span>
                                              <span className="col-span-2 text-right tabular-nums text-rose-700 dark:text-rose-300 font-semibold">
                                                {formatCurrency(sd.systemValue)}
                                              </span>
                                              <span className="col-span-2 text-right tabular-nums font-black text-emerald-800 dark:text-emerald-300">
                                                {formatCurrency(sd.fileValue)}
                                              </span>
                                              <span className="col-span-3 text-right tabular-nums font-black text-amber-900 dark:text-amber-200">
                                                {sd.diffAmount > 0 ? "+" : ""}
                                                {formatCurrency(sd.diffAmount)}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                      {/* Quadro Contábil de 3 Blocos + Exceções para Folha Mensal (Proventos) */}
                                      {cell.category === "FOLHA" && cell.payrollPayload && (() => {
                                        const p = cell.payrollPayload;
                                        const bl1 =
                                          p.retidos_terceiros_com_fgts ??
                                          ((p.inss_empregado || 0) +
                                            (p.irrf_empregado || 0) +
                                            (p.valor_consignado || 0) +
                                            (p.valor_pensao_alimenticia || 0) +
                                            (p.outros_retidos_terceiros || 0) +
                                            (p.valor_fgts || 0));
                                        const bl2 =
                                          p.descontos_abatimento_custo ??
                                          ((p.desconto_vt_6 || 0) +
                                            (p.valor_faltas || 0) +
                                            (p.desconto_beneficios_folha || 0) +
                                            (p.desconto_afastamentos || 0) +
                                            (p.desconto_estouro_anterior || 0) +
                                            (p.outros_abatimentos_custo || 0) +
                                            (p.circulacao_ja_pago_anterior || 0));
                                        const circPagoMes = p.circulacao_pago_mes || 0;
                                        const folhaComRepassesFgts = Math.max(0, (p.valor_holerite || 0) - bl2) + (p.valor_fgts || 0);
                                        const folhaSemRepasses = (p.valor_folha_liquido || 0) + (p.valor_adiantamento || 0) + circPagoMes;
                                        const exRubricas = p.exception_rubricas || [];
                                        const unclassifiedInCell = exRubricas.filter((e) => e.block === "UNCLASSIFIED").length;

                                        return (
                                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 space-y-1.5 text-[10px]">
                                            <div className="px-1.5 py-1 rounded bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[9px] font-black uppercase text-sky-900 dark:text-sky-200">
                                              Prévia do Novo PDF — Composição que será gravada no banco ao clicar em &quot;Usar Novo&quot;
                                            </div>
                                            <div className="flex items-center justify-between font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1">
                                              <span>Proventos (Folha Mensal):</span>
                                              <span className="tabular-nums">{formatCurrency(p.valor_holerite)}</span>
                                            </div>
                                            <div className="grid grid-cols-1 gap-1">
                                              <div className="p-1.5 rounded bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800">
                                                <div className="flex justify-between font-black text-sky-900 dark:text-sky-200">
                                                  <span>Bloco 1 — Retidos Terceiros + FGTS</span>
                                                  <span className="tabular-nums">{formatCurrency(bl1)}</span>
                                                </div>
                                                <div className="text-[9px] text-sky-800/80 dark:text-sky-300/80 flex flex-wrap gap-x-2">
                                                  <span>INSS {formatCurrency(p.inss_empregado)}</span>
                                                  {p.irrf_empregado > 0 && <span>IRRF {formatCurrency(p.irrf_empregado)}</span>}
                                                  {p.valor_consignado > 0 && <span>Empr./Consig. {formatCurrency(p.valor_consignado)}</span>}
                                                  {p.valor_pensao_alimenticia > 0 && <span>Pensão {formatCurrency(p.valor_pensao_alimenticia)}</span>}
                                                  {(p.outros_retidos_terceiros || 0) > 0 && <span>Outros Rep. {formatCurrency(p.outros_retidos_terceiros || 0)}</span>}
                                                  <span>FGTS {formatCurrency(p.valor_fgts)}</span>
                                                </div>
                                              </div>
                                              <div className="p-1.5 rounded bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800">
                                                <div className="flex justify-between font-black text-rose-900 dark:text-rose-200">
                                                  <span>Bloco 2 — Abatimentos Reais de Custo</span>
                                                  <span className="tabular-nums">-{formatCurrency(bl2)}</span>
                                                </div>
                                                <div className="text-[9px] text-rose-800/80 dark:text-rose-300/80 flex flex-wrap gap-x-2">
                                                  <span>VT 6% {formatCurrency(p.desconto_vt_6)}</span>
                                                  {p.valor_faltas > 0 && <span>Faltas {formatCurrency(p.valor_faltas)}</span>}
                                                  {(p.desconto_beneficios_folha || 0) > 0 && <span>Desc. Benef. {formatCurrency(p.desconto_beneficios_folha)}</span>}
                                                  {(p.desconto_afastamentos || 0) > 0 && <span>Afastamento {formatCurrency(p.desconto_afastamentos || 0)}</span>}
                                                  {(p.desconto_estouro_anterior || 0) > 0 && <span>Estouro Ant. {formatCurrency(p.desconto_estouro_anterior || 0)}</span>}
                                                  {(p.outros_abatimentos_custo || 0) > 0 && <span>Outros Abat. {formatCurrency(p.outros_abatimentos_custo || 0)}</span>}
                                                  {(p.circulacao_ja_pago_anterior || 0) > 0 && <span>Pago Mês Ant. {formatCurrency(p.circulacao_ja_pago_anterior || 0)}</span>}
                                                </div>
                                              </div>
                                              {(circPagoMes > 0 || (p.circulacao_ja_pago_anterior || 0) > 0) && (
                                                <div className="p-1.5 rounded bg-teal-50/80 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800">
                                                  <div className="flex justify-between font-black text-teal-900 dark:text-teal-200">
                                                    <span>Bloco 3 — Circulação Legal / Pago Fora da Folha</span>
                                                    <span className="tabular-nums">{formatCurrency(circPagoMes || (p.circulacao_ja_pago_anterior || 0))}</span>
                                                  </div>
                                                  <div className="text-[9px] text-teal-800/85 dark:text-teal-300/85">
                                                    {circPagoMes > 0
                                                      ? "Líquido Rescisão / Férias / 13º pago na competência (não tratado como desconto)."
                                                      : "Sinalizado como já pago em competência anterior (abatido para evitar dupla contagem)."}
                                                  </div>
                                                </div>
                                              )}
                                            </div>

                                            {exRubricas.length > 0 && (
                                              <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
                                                <div className="flex flex-wrap items-center justify-between gap-1">
                                                  <span className="text-[9px] font-black uppercase text-slate-700 dark:text-slate-200 flex items-center gap-1">
                                                    Exceções &amp; Rubricas Especiais ({exRubricas.length})
                                                    {unclassifiedInCell > 0 && (
                                                      <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900">
                                                        {unclassifiedInCell} p/ revisar
                                                      </span>
                                                    )}
                                                  </span>
                                                  <button
                                                    type="button"
                                                    disabled={isAnalyzingExceptionsAi}
                                                    onClick={() => handleAnalyzeExceptionsWithAi(row.rowId)}
                                                    className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-[9px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                                    title="Classificar rubricas excepcionais deste colaborador usando IA"
                                                  >
                                                    <Sparkles size={10} className="text-emerald-400" />
                                                    <span>{isAnalyzingExceptionsAi ? "Analisando..." : "IA"}</span>
                                                  </button>
                                                </div>
                                                <div className="space-y-1">
                                                  {exRubricas.map((ex, exIdx) => (
                                                    <div
                                                      key={`${ex.codigo}-${ex.descricao}-${exIdx}`}
                                                      className="p-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1"
                                                    >
                                                      <div className="flex items-center justify-between gap-1 text-[9px]">
                                                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                                          {ex.codigo} {ex.descricao}
                                                        </span>
                                                        <span className="font-black tabular-nums text-slate-900 dark:text-white shrink-0">
                                                          {formatCurrency(ex.valor)}
                                                        </span>
                                                      </div>
                                                      {ex.mirrorProvento && (
                                                        <div className="text-[9px] font-semibold text-sky-700 dark:text-sky-300">
                                                          Espelho P: {ex.mirrorProvento.codigo} {ex.mirrorProvento.descricao} ({formatCurrency(ex.mirrorProvento.valor)})
                                                        </div>
                                                      )}
                                                      {ex.explanation && (
                                                        <div className="text-[9px] text-slate-500 dark:text-slate-400">
                                                          {ex.explanation}
                                                        </div>
                                                      )}
                                                      <div className="flex flex-wrap items-center gap-1">
                                                        <select
                                                          value={ex.block}
                                                          onChange={(e) =>
                                                            handleChangeExceptionBlock(
                                                              row.rowId,
                                                              cell,
                                                              exIdx,
                                                              e.target.value as PayrollExceptionBlock
                                                            )
                                                          }
                                                          className="flex-1 min-h-[28px] px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[9px] font-bold"
                                                        >
                                                          <option value="BLOCO_3_CIRCULACAO_PAGO_MES">3A · Circulação Pago no Mês</option>
                                                          <option value="BLOCO_3_CIRCULACAO_MES_ANTERIOR">3B · Circulação Já Pago Antes</option>
                                                          <option value="BLOCO_2_ABATIMENTO_CUSTO">2 · Abatimento Real Custo</option>
                                                          <option value="BLOCO_1_TERCEIROS">1 · Repasse a Terceiros</option>
                                                          <option value="UNCLASSIFIED">Revisar (Não Classificada)</option>
                                                        </select>
                                                        {ex.block !== "UNCLASSIFIED" && (
                                                          <button
                                                            type="button"
                                                            onClick={() => handleMemorizeExceptionRule(ex)}
                                                            className="min-h-[28px] px-2 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[9px] font-black cursor-pointer"
                                                            title="Memorizar esta rubrica para próximas folhas"
                                                          >
                                                            Memorizar
                                                          </button>
                                                        )}
                                                      </div>
                                                    </div>
                                                  ))}
                                                </div>
                                              </div>
                                            )}

                                            <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-[9px] font-bold text-slate-600 dark:text-slate-300">
                                              <span>Custo Folha c/ Repasses+FGTS: <strong className="text-emerald-700 dark:text-emerald-400">{formatCurrency(folhaComRepassesFgts)}</strong></span>
                                              <span>s/ Repasses (Pago Colab.): <strong>{formatCurrency(folhaSemRepasses)}</strong></span>
                                            </div>
                                          </div>
                                        );
                                      })()}

                                      {/* Editor Inline de Revisão Rápida */}
                                      {editingCellKey === `${row.rowId}__${cell.category}` && (
                                        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-emerald-400 space-y-2 text-[10px]">
                                          <div>
                                            <label className="font-bold text-slate-600 dark:text-slate-300 block mb-0.5">
                                              {cell.category === "FOLHA" ? "Proventos (Folha Mensal) R$" : `Novo valor (${cell.categoryLabel}) R$`}
                                            </label>
                                            <input
                                              type="number"
                                              step="0.01"
                                              value={editCellAmount}
                                              onChange={(e) => setEditCellAmount(e.target.value)}
                                              className="w-full min-h-[36px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-black text-slate-900 dark:text-white"
                                            />
                                          </div>
                                          {editPayrollDraft && (
                                            <div className="grid grid-cols-3 gap-1.5">
                                              <div>
                                                <label className="text-[9px] font-bold text-sky-700 block">INSS</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.inss} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, inss: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-sky-700 block">Empr./Consig.</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.consig} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, consig: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-sky-700 block">FGTS</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.fgts} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, fgts: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-rose-700 block">VT 6%</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.descVt6} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, descVt6: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-rose-700 block">Faltas</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.faltas} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, faltas: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-rose-700 block">Afastamento</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.afastamentos} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, afastamentos: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-rose-700 block">Estouro Ant.</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.estouro} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, estouro: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-teal-700 block">Líq. Resc./Fér.</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.circPagoMes} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, circPagoMes: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                              <div>
                                                <label className="text-[9px] font-bold text-slate-600 block">Adiant.</label>
                                                <input type="number" step="0.01" value={editPayrollDraft.adiant} onChange={(e) => setEditPayrollDraft({ ...editPayrollDraft, adiant: e.target.value })} className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-bold" />
                                              </div>
                                            </div>
                                          )}
                                          <div className="flex justify-end gap-1.5 pt-1">
                                            <button
                                              type="button"
                                              onClick={() => setEditingCellKey(null)}
                                              className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-[10px] font-bold text-slate-600 cursor-pointer"
                                            >
                                              Cancelar
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => applyInlineCellEdit(row.rowId, cell)}
                                              className="min-h-[32px] px-3 rounded-lg bg-emerald-600 text-white text-[10px] font-black cursor-pointer"
                                            >
                                              Aplicar Ajuste
                                            </button>
                                          </div>
                                        </div>
                                      )}

                                      {/* Decisão explícita campo-a-campo */}
                                      {cell.status !== "MATCHED" && (
                                        <div className="space-y-1.5 pt-1">
                                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleRowCellUpdate(row.rowId, cell.category, { decision: "USE_NEW" });
                                              }}
                                              className={`min-h-[40px] px-2 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 ${
                                                cell.decision === "USE_NEW"
                                                  ? "bg-emerald-600 text-white shadow-2xs ring-2 ring-emerald-300"
                                                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-400"
                                              }`}
                                            >
                                              {cell.decision === "USE_NEW" && <Check size={12} />}
                                              <span>Usar Novo</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleRowCellUpdate(row.rowId, cell.category, {
                                                  decision: "KEEP_CURRENT",
                                                });
                                              }}
                                              className={`min-h-[40px] px-2 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 ${
                                                cell.decision === "KEEP_CURRENT"
                                                  ? "bg-slate-800 text-white shadow-2xs ring-2 ring-slate-400"
                                                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400"
                                              }`}
                                            >
                                              {cell.decision === "KEEP_CURRENT" && <Check size={12} />}
                                              <span>Manter Atual</span>
                                            </button>
                                            {cell.currentValue > 0 && cell.category !== "FOLHA" && (
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleRowCellUpdate(row.rowId, cell.category, {
                                                    decision: "ADD_COMPLEMENT",
                                                  });
                                                }}
                                                className={`min-h-[40px] px-2 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 ${
                                                  cell.decision === "ADD_COMPLEMENT"
                                                    ? "bg-sky-600 text-white shadow-2xs ring-2 ring-sky-300"
                                                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-sky-400"
                                                }`}
                                              >
                                                {cell.decision === "ADD_COMPLEMENT" && <Check size={12} />}
                                                <span>Somar</span>
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleRowCellUpdate(row.rowId, cell.category, {
                                                  decision: "PENDING_DIVERGENCE",
                                                });
                                              }}
                                              className={`min-h-[40px] px-2 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 ${
                                                cell.decision === "PENDING_DIVERGENCE"
                                                  ? "bg-amber-500 text-white shadow-2xs ring-2 ring-amber-300"
                                                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                                              }`}
                                            >
                                              {cell.decision === "PENDING_DIVERGENCE" && <Check size={12} />}
                                              <span>Pendência</span>
                                            </button>
                                          </div>
                                          <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 px-1">
                                            {actionCaption}
                                          </div>

                                          {isPendingDecision && (
                                            <input
                                              type="text"
                                              value={cell.auditorNote || ""}
                                              onChange={(e) =>
                                                handleRowCellUpdate(row.rowId, cell.category, {
                                                  auditorNote: e.target.value,
                                                })
                                              }
                                              placeholder="Nota p/ relatório de tratativas (opcional)..."
                                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-amber-300 bg-white dark:bg-slate-900 text-[11px] text-slate-800 dark:text-slate-200"
                                            />
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: CONCLUÍDO + RELATÓRIO DE DIVERGÊNCIAS */}
              {step === "done" && commitResult && (
                <div className="max-w-3xl mx-auto py-4 space-y-4">
                  <div className="p-6 rounded-3xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-center space-y-2">
                    <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
                    <h4 className="text-lg font-black text-slate-900 dark:text-white">
                      Conciliação CLT Homologada com Segurança
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      <strong>{commitResult.committedCount}</strong> registro(s) atualizado(s) em{" "}
                      <strong>{commitResult.competenciasCount}</strong> competência(s) •{" "}
                      <strong>{commitResult.snapshotCount}</strong> snapshot(s) de rollback gravado(s).
                    </p>
                  </div>

                  {commitResult.divergencesCount > 0 && (
                    <div className="p-5 rounded-3xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <Clock size={20} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <h5 className="text-sm font-black text-slate-900 dark:text-white">
                            {commitResult.divergencesCount} Divergência(s) Registrada(s) para Tratativas
                          </h5>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            Os lançamentos mantidos ou deixados como pendentes foram salvos no Histórico de Divergências. Gere agora o relatório final para envio ao RH/Contabilidade:
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openPrintDivergenceReport(commitResult.savedDivergences)}
                          className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-2"
                        >
                          <Printer size={15} />
                          <span>Imprimir / Salvar PDF de Divergências</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadCsvDivergenceReport(commitResult.savedDivergences)}
                          className="min-h-[44px] px-4 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-2"
                        >
                          <Download size={15} />
                          <span>Exportar CSV</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isRobotReconcileOverlayOpen) {
                              setIsRobotReconcileOverlayOpen(false);
                              setIsRobotDivOverlayOpen(true);
                            } else {
                              setActiveTab("divergences");
                            }
                          }}
                          className="min-h-[44px] px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
                        >
                          <History size={15} />
                          <span>Abrir Aba de Tratativas</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    {isRobotReconcileOverlayOpen ? (
                      <button
                        type="button"
                        onClick={() => setIsRobotReconcileOverlayOpen(false)}
                        className="min-h-[44px] px-5 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowLeft size={14} />
                        <span>Voltar ao Robô Auditor (manter relatório)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={resetWorkflow}
                        className="min-h-[44px] px-5 py-2 rounded-2xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        Iniciar Nova Conciliação
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setIsRobotReconcileOverlayOpen(false);
                        onClose();
                      }}
                      className="min-h-[44px] px-5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Concluir e Fechar
                    </button>
                  </div>
                </div>
              )}
                </div>
                {isRobotReconcileOverlayOpen && step === "audit" && renderReconcileFooter(true)}
              </div>
            </div>
          )}

          {/* ─── ABA 2: HISTÓRICO DE DIVERGÊNCIAS PENDENTES (TAMBÉM ABERTA EM JANELA SOBREPOSTA) ─── */}
          {(activeTab === "divergences" || isRobotDivOverlayOpen) && (
            <div
              className={
                isRobotDivOverlayOpen
                  ? "fixed inset-0 z-[85] flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
                  : ""
              }
            >
              <div
                className={
                  isRobotDivOverlayOpen
                    ? "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-6xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden"
                    : ""
                }
              >
                {isRobotDivOverlayOpen && (
                  <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div>
                      <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <History size={16} className="text-amber-600" />
                        <span>Divergências Pendentes Registradas (sobrepostas ao Robô Auditor)</span>
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Seu relatório do Robô Auditor permanece preservado abaixo sem precisar reenviar arquivos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsRobotDivOverlayOpen(false)}
                      className="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft size={14} />
                      <span>Voltar ao Robô Auditor (manter relatório)</span>
                    </button>
                  </div>
                )}
                <div className={isRobotDivOverlayOpen ? "flex-1 overflow-y-auto p-3 sm:p-5 space-y-4" : "space-y-4"}>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-[240px]">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={divSearch}
                      onChange={(e) => setDivSearch(e.target.value)}
                      placeholder="Buscar no histórico..."
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                    />
                  </div>
                  <select
                    value={divStatusFilter}
                    onChange={(e) => setDivStatusFilter(e.target.value as typeof divStatusFilter)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="PENDENTE">Pendentes</option>
                    <option value="RESOLVIDA">Resolvidas</option>
                    <option value="DESCARTADA">Descartadas</option>
                    <option value="ALL">Todas ({flattenedDivergences.length})</option>
                  </select>
                  <select
                    value={divCompFilter}
                    onChange={(e) => setDivCompFilter(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="ALL">Todas Competências</option>
                    {divAvailableComps.map((c) => (
                      <option key={c} value={c}>
                        {formatCompShort(c)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={loadDivergences}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold flex items-center gap-1.5"
                  >
                    <RefreshCw size={14} className={isLoadingDivergences ? "animate-spin" : ""} />
                    <span>Atualizar</span>
                  </button>
                  <button
                    type="button"
                    disabled={filteredDivergences.length === 0}
                    onClick={() => openPrintDivergenceReport(filteredDivergences, [])}
                    className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Printer size={14} />
                    <span>Relatório PDF (Tratativas)</span>
                  </button>
                  <button
                    type="button"
                    disabled={filteredDivergences.length === 0}
                    onClick={() => downloadCsvDivergenceReport(filteredDivergences, "historico-divergencias-clt")}
                    className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Download size={14} />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {isLoadingDivergences ? (
                <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  <span>Carregando histórico de divergências...</span>
                </div>
              ) : filteredDivergences.length === 0 ? (
                <div className="p-10 text-center rounded-2xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  Nenhuma divergência encontrada neste filtro.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredDivergences.map((item) => {
                    const isUpdating = updatingDivId === `${item.batchId}_${item.id}`;
                    return (
                      <div
                        key={`${item.batchId}_${item.id}`}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-[10px] font-black">
                              {formatCompShort(item.competencia)}
                            </span>
                            <span className="text-xs font-black text-slate-900 dark:text-white">
                              {item.employeeName}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                              {item.categoryLabel}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                item.status === "RESOLVIDA"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : item.status === "DESCARTADA"
                                    ? "bg-slate-200 text-slate-700"
                                    : "bg-amber-100 text-amber-900"
                              }`}
                            >
                              {item.status}
                            </span>
                          </div>
                          <div className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                            {item.reason}
                          </div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                            <span>Banco: {formatCurrency(item.currentValue)}</span>
                            <span>Relatório: {formatCurrency(item.reportedValue)}</span>
                            <span className="font-bold text-slate-800 dark:text-slate-200">
                              Δ {formatCurrency(item.deltaAbs)}
                              {item.deltaPct !== null ? ` (${item.deltaPct.toFixed(1)}%)` : ""}
                            </span>
                            <span>Origem: {item.sourceSummary}</span>
                          </div>
                          {item.auditorNote && (
                            <div className="text-[11px] text-sky-700 dark:text-sky-400">
                              Obs. auditor: {item.auditorNote}
                            </div>
                          )}
                          {item.resolutionNote && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              Tratativa: {item.resolutionNote}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {item.status !== "RESOLVIDA" && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateDivergenceStatus(item.batchId, item.id, "RESOLVIDA")}
                              className="min-h-[40px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                            >
                              <Check size={14} />
                              <span>Resolvida</span>
                            </button>
                          )}
                          {item.status !== "DESCARTADA" && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateDivergenceStatus(item.batchId, item.id, "DESCARTADA")}
                              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1"
                            >
                              <Archive size={14} />
                              <span>Descartar</span>
                            </button>
                          )}
                          {item.status !== "PENDENTE" && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateDivergenceStatus(item.batchId, item.id, "PENDENTE")}
                              className="min-h-[40px] px-3 rounded-xl border border-amber-300 text-amber-800 text-xs font-bold"
                            >
                              Reabrir
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
                </div>
              </div>
            </div>
          )}

          {/* ─── ABA: ROBÔ AUDITOR BIDIRECIONAL (ARQUIVO × SISTEMA, SOMENTE-LEITURA) ─── */}
          {activeTab === "robot_audit" && (
            <div className="space-y-4">
              <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-col gap-1 text-sky-900 dark:text-sky-200">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={16} className="text-sky-600 shrink-0" />
                    <span>
                      <strong>Modo Somente-Leitura:</strong> cruza PDFs (Domínio, VT, VR, VA/Flash, Nível &amp; Bônus) ou planilhas <strong>CSV / Excel</strong> nos dois sentidos (<em>Arquivo → Sistema</em> e <em>Sistema → Arquivo</em>) sem alterar nenhum dado no banco.
                    </span>
                  </div>
                  {robotReport && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                      Sessão preservada ({(robotFileNames.length > 0 ? robotFileNames : robotParsedFiles.map((f) => f.fileName)).length} arquivo(s)) — detalhar ou conciliar abre em janela sobreposta sem perder este relatório.
                    </span>
                  )}
                </div>
                {robotReport && (
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        window.sessionStorage.removeItem(ROBOT_AUDIT_SESSION_STORAGE_KEY);
                      }
                      setRobotReport(null);
                      setRobotFiles([]);
                      setRobotFileNames([]);
                      setRobotParsedFiles([]);
                      setRobotError(null);
                      setIsRobotReconcileOverlayOpen(false);
                      setIsRobotDivOverlayOpen(false);
                      setSelectedRobotItem(null);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-800 dark:text-sky-200 font-bold text-[11px] cursor-pointer"
                  >
                    Nova Auditoria
                  </button>
                )}
              </div>

              {robotError && (
                <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200 flex items-center gap-2">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>{robotError}</span>
                </div>
              )}

              {!robotReport && (
                <div className="max-w-3xl mx-auto space-y-4">
                  <label
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleAddRobotFiles(e.dataTransfer.files);
                    }}
                    className="block border-2 border-dashed border-sky-300 dark:border-sky-800 rounded-2xl p-6 sm:p-8 text-center bg-slate-50 dark:bg-slate-800/40 hover:border-sky-500 transition-colors cursor-pointer"
                  >
                    <Upload className="mx-auto mb-2.5 text-sky-600" size={28} />
                    <div className="text-sm font-black text-slate-800 dark:text-slate-100">
                      Arraste ou selecione os arquivos para o Robô Auditor
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Aceita PDFs oficiais (Domínio, VT, VR, VA/Flash, Bonificação) e planilhas <strong>.XLSX, .XLS ou .CSV</strong>
                    </p>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => handleAddRobotFiles(e.target.files)}
                    />
                  </label>

                  {robotFiles.length > 0 && (
                    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase text-slate-600 dark:text-slate-300">
                          {robotFiles.length} arquivo(s) selecionado(s)
                        </span>
                        <button
                          type="button"
                          onClick={() => setRobotFiles([])}
                          className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Limpar fila
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {robotFiles.map((f, idx) => (
                          <div
                            key={`${f.name}-${idx}`}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileSpreadsheet size={14} className="text-sky-600 shrink-0" />
                              <span className="truncate font-bold">{f.name}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setRobotFiles((prev) => prev.filter((_, pIdx) => pIdx !== idx))
                              }
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label="Remover arquivo"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>

                      {hasTabularInRobotQueue && (
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 block mb-1">
                              Categoria Padrão (Planilha)
                            </label>
                            <select
                              value={robotDefaultCategory}
                              onChange={(e) =>
                                setRobotDefaultCategory(e.target.value as CltAuditCategory | "AUTO")
                              }
                              className="w-full min-h-[38px] px-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-bold"
                            >
                              <option value="AUTO">Detectar Automático</option>
                              <option value="VT">Vale Transporte (VT)</option>
                              <option value="VR">Vale Refeição (VR)</option>
                              <option value="VA_CESTA">VA / Cesta / Flash</option>
                              <option value="BONIFICACAO">Bonificação</option>
                              <option value="VALOR_NIVEL">Valor Nível</option>
                              <option value="AJUDA_CUSTO">Ajuda de Custo</option>
                              <option value="FOLHA">Folha (Proventos)</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 block mb-1">
                              Competência Padrão (se sem mês)
                            </label>
                            <input
                              type="month"
                              value={robotDefaultComp}
                              onChange={(e) => setRobotDefaultComp(e.target.value)}
                              className="w-full min-h-[38px] px-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 block mb-1">
                              Empresa (Opcional)
                            </label>
                            <select
                              value={robotDefaultCompany}
                              onChange={(e) => setRobotDefaultCompany(e.target.value)}
                              className="w-full min-h-[38px] px-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-bold"
                            >
                              <option value="">Detectar / Pelo Cadastro</option>
                              <option value="DZM">DZM</option>
                              <option value="MarBR">Mar Brasil (MarBR)</option>
                              <option value="G2">G2</option>
                            </select>
                          </div>
                        </div>
                      )}

                      {robotIsParsing && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-[11px] font-bold text-sky-700 dark:text-sky-300">
                            <span>{robotProgressText}</span>
                            <span>{robotProgressPct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-sky-600 transition-all duration-300"
                              style={{ width: `${robotProgressPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={robotIsParsing}
                          onClick={handleRunRobotAudit}
                          className="min-h-[44px] w-full sm:w-auto px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-2 shadow-md cursor-pointer"
                        >
                          {robotIsParsing ? (
                            <Loader2 size={16} className="animate-spin" />
                          ) : (
                            <ShieldCheck size={16} />
                          )}
                          <span>Executar Robô Auditor (Somente-Leitura)</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {robotReport && (
                <div className="space-y-4">
                  {/* KPIs de Conformidade (Clicáveis para filtrar) */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setRobotStatusFilter("MATCHED")}
                      className={`text-left p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border transition-all cursor-pointer min-h-[44px] ${
                        robotStatusFilter === "MATCHED"
                          ? "border-emerald-600 ring-2 ring-emerald-500/30 shadow-sm"
                          : "border-emerald-300 dark:border-emerald-800 hover:border-emerald-500"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">Aderência</div>
                      <div className="text-xl font-black text-emerald-800 dark:text-emerald-200 tabular-nums">
                        {robotReport.summary.adherencePct.toFixed(1)}%
                      </div>
                      <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400">
                        {robotReport.summary.matchedCount + robotReport.summary.acknowledgedCount} de {robotReport.summary.totalItems}
                        {robotReport.summary.acknowledgedCount > 0 ? ` (${robotReport.summary.acknowledgedCount} mant.)` : ""}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRobotStatusFilter("DIVERGENT")}
                      className={`text-left p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border transition-all cursor-pointer min-h-[44px] ${
                        robotStatusFilter === "DIVERGENT"
                          ? "border-amber-600 ring-2 ring-amber-500/30 shadow-sm"
                          : "border-amber-300 dark:border-amber-800 hover:border-amber-500"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase text-amber-700 dark:text-amber-300">Divergentes</div>
                      <div className="text-xl font-black text-amber-800 dark:text-amber-200 tabular-nums">
                        {robotReport.summary.divergentCount}
                      </div>
                      <div className="text-[10px] text-amber-700/80">Valor ou rubrica diferente</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRobotStatusFilter("ONLY_IN_SYSTEM")}
                      className={`text-left p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border transition-all cursor-pointer min-h-[44px] ${
                        robotStatusFilter === "ONLY_IN_SYSTEM"
                          ? "border-rose-600 ring-2 ring-rose-500/30 shadow-sm"
                          : "border-rose-300 dark:border-rose-800 hover:border-rose-500"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase text-rose-700 dark:text-rose-300">Só no Sistema</div>
                      <div className="text-xl font-black text-rose-800 dark:text-rose-200 tabular-nums">
                        {robotReport.summary.onlyInSystemCount}
                      </div>
                      <div className="text-[10px] text-rose-700/80">Ausente no arquivo</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRobotStatusFilter("ONLY_IN_FILE")}
                      className={`text-left p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border transition-all cursor-pointer min-h-[44px] ${
                        robotStatusFilter === "ONLY_IN_FILE"
                          ? "border-sky-600 ring-2 ring-sky-500/30 shadow-sm"
                          : "border-sky-300 dark:border-sky-800 hover:border-sky-500"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase text-sky-700 dark:text-sky-300">Só no Arquivo</div>
                      <div className="text-xl font-black text-sky-800 dark:text-sky-200 tabular-nums">
                        {robotReport.summary.onlyInFileCount}
                      </div>
                      <div className="text-[10px] text-sky-700/80">Faltando no banco</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRobotStatusFilter("ALL")}
                      className={`text-left p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border transition-all cursor-pointer min-h-[44px] ${
                        robotStatusFilter === "ALL"
                          ? "border-slate-700 ring-2 ring-slate-400/30 shadow-sm"
                          : "border-slate-200 dark:border-slate-700 hover:border-slate-400"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase text-slate-500">Total Arquivo</div>
                      <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                        {formatCurrency(robotReport.summary.totalFileAmount)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Sistema: {formatCurrency(robotReport.summary.totalSystemAmount)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRobotStatusFilter(
                          robotReport.summary.unmatchedCount > 0 ? "UNMATCHED" : "ISSUES"
                        )
                      }
                      className={`text-left p-3 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white border transition-all cursor-pointer min-h-[44px] ${
                        robotStatusFilter === "UNMATCHED" || robotStatusFilter === "ISSUES"
                          ? "border-amber-400 ring-2 ring-amber-400/30 shadow-sm"
                          : "border-slate-800 hover:border-slate-600"
                      }`}
                    >
                      <div className="text-[10px] font-black uppercase text-slate-400">Δ Líquido</div>
                      <div className="text-sm sm:text-base font-black tabular-nums mt-0.5">
                        {robotReport.summary.netDiffAmount > 0 ? "+" : ""}
                        {formatCurrency(robotReport.summary.netDiffAmount)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Não ident.: {robotReport.summary.unmatchedCount}
                      </div>
                    </button>
                  </div>

                  {/* Ações Rápidas do Laudo & Pontes Opcionais */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePrintRobotAuditReport(true)}
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer size={14} /> Laudo Divergências (PDF)
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintRobotAuditReport(false)}
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer size={14} /> Laudo Completo
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadRobotAuditCsv(false)}
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download size={14} /> CSV Auditoria
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {robotSubRubricaOnlyItems.length > 0 && (
                        <button
                          type="button"
                          disabled={robotIsApplyingSubRubricas || robotIsSavingDivs}
                          onClick={handleApplyAllSubRubricasOnly}
                          title="Aplica no banco em 1 clique apenas as linhas de Folha onde Proventos já conferem e faltavam descontos/FGTS (preserva VT/VR/VA/Bônus e gera snapshot de rollback)"
                          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {robotIsApplyingSubRubricas ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          <span>Atualizar Sub-rubricas ({robotSubRubricaOnlyItems.length})</span>
                        </button>
                      )}
                      {robotReport.summary.issuesCount > 0 && (
                        <button
                          type="button"
                          disabled={robotIsSavingDivs || robotIsApplyingSubRubricas}
                          onClick={handleRegisterRobotDivergences}
                          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {robotIsSavingDivs ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <History size={14} />
                          )}
                          <span>Registrar Pendências ({robotReport.summary.issuesCount})</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSendRobotToReconciliation()}
                        className="min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>Enviar p/ Conciliação</span>
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Filtros da Auditoria */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          { k: "ISSUES", label: `Divergências & Lacunas (${robotReport.summary.issuesCount})` },
                          { k: "DIVERGENT", label: `Divergentes (${robotReport.summary.divergentCount})` },
                          { k: "ONLY_IN_SYSTEM", label: `Só Sistema (${robotReport.summary.onlyInSystemCount})` },
                          { k: "ONLY_IN_FILE", label: `Só Arquivo (${robotReport.summary.onlyInFileCount})` },
                          ...(robotReport.summary.acknowledgedCount > 0
                            ? [{ k: "ACKNOWLEDGED" as const, label: `Mantidos (${robotReport.summary.acknowledgedCount})` }]
                            : []),
                          { k: "MATCHED", label: `Conferidos (${robotReport.summary.matchedCount})` },
                          { k: "ALL", label: `Todos (${robotReport.summary.totalItems})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.k}
                          type="button"
                          onClick={() => setRobotStatusFilter(tab.k)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                            robotStatusFilter === tab.k
                              ? "bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900"
                              : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <select
                      value={robotCategoryFilter}
                      onChange={(e) => setRobotCategoryFilter(e.target.value as "ALL" | CltAuditCategory)}
                      className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                    >
                      <option value="ALL">Todas as Verbas</option>
                      {robotReport.byCategory.map((c) => (
                        <option key={c.category} value={c.category}>
                          {c.categoryLabel} ({c.totalItems})
                        </option>
                      ))}
                    </select>

                    <select
                      value={robotCompanyFilter}
                      onChange={(e) => setRobotCompanyFilter(e.target.value)}
                      className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                    >
                      <option value="ALL">Todas Empresas</option>
                      {Array.from(new Set(robotReport.items.map((it) => it.company).filter((c) => c && c !== "-")))
                        .sort((a, b) => a.localeCompare(b, "pt-BR"))
                        .map((comp) => (
                          <option key={comp} value={comp}>
                            {comp}
                          </option>
                        ))}
                    </select>

                    <div className="relative flex-1 min-w-[180px]">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={robotSearch}
                        onChange={(e) => setRobotSearch(e.target.value)}
                        placeholder="Filtrar colaborador ou observação..."
                        className="w-full min-h-[34px] pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                  </div>

                  {/* Mobile Cards */}
                  <div className="sm:hidden space-y-2">
                    {robotFilteredItems.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 border border-dashed rounded-2xl">
                        Nenhum apontamento encontrado neste filtro.
                      </div>
                    ) : (
                      robotFilteredItems.map((it) => {
                        const hasSubDiffOnly =
                          Math.abs(it.diffAmount) <= 0.01 && (it.subDiffsAbsTotal || 0) > 0.01;
                        return (
                        <div
                          key={it.id}
                          onClick={() => openRobotItemDetail(it)}
                          className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-400 space-y-2 cursor-pointer transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                  it.status === "MATCHED"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : it.status === "ACKNOWLEDGED"
                                    ? "bg-teal-100 text-teal-800"
                                    : it.status === "DIVERGENT"
                                    ? "bg-amber-100 text-amber-800"
                                    : it.status === "ONLY_IN_SYSTEM"
                                    ? "bg-rose-100 text-rose-800"
                                    : it.status === "ONLY_IN_FILE"
                                    ? "bg-sky-100 text-sky-800"
                                    : "bg-slate-200 text-slate-700"
                                }`}
                              >
                                {it.status === "MATCHED"
                                  ? "Conferido"
                                  : it.status === "ACKNOWLEDGED"
                                  ? "Mantido (Tratativa)"
                                  : it.status === "DIVERGENT"
                                  ? "Divergente"
                                  : it.status === "ONLY_IN_SYSTEM"
                                  ? "Só no Sistema"
                                  : it.status === "ONLY_IN_FILE"
                                  ? "Só no Arquivo"
                                  : "Não Identificado"}
                              </span>
                              <p className="text-xs font-black mt-1">
                                {it.employeeName}
                                {it.isInactiveEmployee && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] uppercase">
                                    Inativo
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {formatCompShort(it.competencia)} · {it.company} · {it.categoryLabel}
                              </p>
                            </div>
                            <div className="text-right">
                              {hasSubDiffOnly ? (
                                <div>
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-black uppercase">
                                    Sub-rubricas
                                  </span>
                                  <div className="text-xs font-black text-amber-700 tabular-nums mt-0.5">
                                    Δ {formatCurrency(it.subDiffsAbsTotal || 0)}
                                  </div>
                                </div>
                              ) : (
                                <span
                                  className={`text-xs font-black tabular-nums ${
                                    Math.abs(it.diffAmount) <= 0.01
                                      ? "text-emerald-700"
                                      : "text-rose-700"
                                  }`}
                                >
                                  {it.diffAmount > 0 ? "+" : ""}
                                  {formatCurrency(it.diffAmount)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/60 p-2 rounded-xl">
                            <div>
                              <span className="text-slate-400 block text-[9px] font-bold uppercase">Arquivo</span>
                              <strong className="tabular-nums">{formatCurrency(it.fileValue)}</strong>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[9px] font-bold uppercase">Sistema</span>
                              <strong className="tabular-nums">{formatCurrency(it.systemValue)}</strong>
                            </div>
                          </div>
                          {(it.note || (it.subFieldDiffs && it.subFieldDiffs.length > 0)) && (
                            <div className="text-[10px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2 rounded-xl space-y-1">
                              {it.note && <p className="font-semibold">{it.note}</p>}
                              {it.subFieldDiffs?.map((sd) => (
                                <p key={sd.field}>
                                  • <strong>{sd.label}:</strong> Arq {formatCurrency(sd.fileValue)} × Sis {formatCurrency(sd.systemValue)}
                                </p>
                              ))}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openRobotItemDetail(it);
                            }}
                            className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-black text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5"
                          >
                            <Edit3 size={13} /> Detalhar / Conciliar
                          </button>
                        </div>
                        );
                      })
                    )}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden sm:block rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[380px]">
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-900 text-slate-100 z-10">
                        <tr>
                          <th className="px-3 py-2.5 text-left text-[10px] font-black uppercase">Status</th>
                          <th className="px-2.5 py-2.5 text-left text-[10px] font-black uppercase">Comp.</th>
                          <th className="px-2.5 py-2.5 text-left text-[10px] font-black uppercase">Empresa</th>
                          <th className="px-3 py-2.5 text-left text-[10px] font-black uppercase">Colaborador</th>
                          <th className="px-2.5 py-2.5 text-left text-[10px] font-black uppercase">Verba</th>
                          <th className="px-3 py-2.5 text-right text-[10px] font-black uppercase">Arquivo</th>
                          <th className="px-3 py-2.5 text-right text-[10px] font-black uppercase">Sistema</th>
                          <th className="px-3 py-2.5 text-right text-[10px] font-black uppercase">Diferença (Δ)</th>
                          <th className="px-3 py-2.5 text-left text-[10px] font-black uppercase">Diagnóstico</th>
                          <th className="px-3 py-2.5 text-right text-[10px] font-black uppercase">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {robotFilteredItems.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="p-8 text-center text-slate-500">
                              Nenhum apontamento encontrado neste filtro.
                            </td>
                          </tr>
                        ) : (
                          robotFilteredItems.map((it) => {
                            const hasSubDiffOnly =
                              Math.abs(it.diffAmount) <= 0.01 && (it.subDiffsAbsTotal || 0) > 0.01;
                            return (
                            <tr
                              key={it.id}
                              onClick={() => openRobotItemDetail(it)}
                              className="hover:bg-emerald-50/50 dark:hover:bg-slate-800/70 align-top cursor-pointer transition-colors"
                            >
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                    it.status === "MATCHED"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : it.status === "ACKNOWLEDGED"
                                      ? "bg-teal-100 text-teal-800"
                                      : it.status === "DIVERGENT"
                                      ? "bg-amber-100 text-amber-800"
                                      : it.status === "ONLY_IN_SYSTEM"
                                      ? "bg-rose-100 text-rose-800"
                                      : it.status === "ONLY_IN_FILE"
                                      ? "bg-sky-100 text-sky-800"
                                      : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  {it.status === "MATCHED"
                                    ? "Conferido"
                                    : it.status === "ACKNOWLEDGED"
                                    ? "Mantido (Tratativa)"
                                    : it.status === "DIVERGENT"
                                    ? "Divergente"
                                    : it.status === "ONLY_IN_SYSTEM"
                                    ? "Só Sistema"
                                    : it.status === "ONLY_IN_FILE"
                                    ? "Só Arquivo"
                                    : "Não Ident."}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 font-mono text-[11px] whitespace-nowrap">
                                {formatCompShort(it.competencia)}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">{it.company}</td>
                              <td className="px-3 py-2">
                                <div className="font-bold hover:text-emerald-700">
                                  {it.employeeName}
                                  {it.isInactiveEmployee && (
                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                                      Inativo
                                    </span>
                                  )}
                                </div>
                                {it.cpf && <div className="text-[10px] text-slate-400 font-mono">{it.cpf}</div>}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap font-semibold">{it.categoryLabel}</td>
                              <td className="px-3 py-2 text-right tabular-nums font-bold whitespace-nowrap">
                                {formatCurrency(it.fileValue)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums font-bold whitespace-nowrap">
                                {formatCurrency(it.systemValue)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                {hasSubDiffOnly ? (
                                  <div>
                                    <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-black uppercase">
                                      Sub-rubricas
                                    </span>
                                    <div className="font-black text-amber-700 dark:text-amber-400 mt-0.5">
                                      Δ {formatCurrency(it.subDiffsAbsTotal || 0)}
                                    </div>
                                    <div className="text-[9px] text-slate-400">Proventos OK</div>
                                  </div>
                                ) : (
                                  <>
                                    <span
                                      className={`font-black ${
                                        Math.abs(it.diffAmount) <= 0.01
                                          ? "text-emerald-700"
                                          : it.diffAmount > 0
                                          ? "text-sky-700"
                                          : "text-rose-700"
                                      }`}
                                    >
                                      {it.diffAmount > 0 ? "+" : ""}
                                      {formatCurrency(it.diffAmount)}
                                    </span>
                                    {it.diffPct !== null && Math.abs(it.diffAmount) > 0.01 && (
                                      <div className="text-[10px] text-slate-400">
                                        {it.diffPct > 0 ? "+" : ""}
                                        {it.diffPct.toFixed(1)}%
                                      </div>
                                    )}
                                  </>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                                <div>{it.note || it.sourceDetails || "—"}</div>
                                {it.subFieldDiffs && it.subFieldDiffs.length > 0 && (
                                  <div className="mt-1 p-1.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] text-amber-900 dark:text-amber-200 space-y-0.5">
                                    {it.subFieldDiffs.map((sd) => (
                                      <div key={sd.field}>
                                        <strong>{sd.label}:</strong> Arq {formatCurrency(sd.fileValue)} × Sis {formatCurrency(sd.systemValue)}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openRobotItemDetail(it);
                                  }}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 text-[10px] font-black transition-colors cursor-pointer"
                                >
                                  Detalhar
                                </button>
                              </td>
                            </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ─── ABA 3: MATRIZ DE COBERTURA & LACUNAS CLT ─── */}
          {activeTab === "coverage" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-bold uppercase text-slate-500">CLTs Auditados</div>
                  <div className="text-lg font-black text-slate-900 dark:text-white">{coverageMatrix.summary.totalEmployees}</div>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                  <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400">Com Lacunas</div>
                  <div className="text-lg font-black text-rose-800 dark:text-rose-300">{coverageMatrix.summary.employeesWithGaps}</div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">Meses s/ VT</div>
                  <div className="text-lg font-black text-amber-800 dark:text-amber-300">{coverageMatrix.summary.missingVtCount}</div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">Meses s/ VA/VR</div>
                  <div className="text-lg font-black text-amber-800 dark:text-amber-300">{coverageMatrix.summary.missingVaVrCount}</div>
                </div>
                <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
                  <div className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400">Benefício s/ Folha</div>
                  <div className="text-lg font-black text-sky-800 dark:text-sky-300">{coverageMatrix.summary.benefitWithoutPayrollCount}</div>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                  <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400">Meses em Aberto</div>
                  <div className="text-lg font-black text-rose-800 dark:text-rose-300">{coverageMatrix.summary.missingPayrollCount}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-[240px]">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={covSearch}
                      onChange={(e) => setCovSearch(e.target.value)}
                      placeholder="Buscar colaborador CLT..."
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                    />
                  </div>
                  <select
                    value={covEmpresa}
                    onChange={(e) => setCovEmpresa(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="ALL">Todas Empresas</option>
                    <option value="DZM">DZM</option>
                    <option value="MarBR">MarBR</option>
                  </select>
                  <select
                    value={covGapFilter}
                    onChange={(e) => setCovGapFilter(e.target.value as typeof covGapFilter)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                  >
                    <option value="WITH_GAPS">Somente com Lacunas</option>
                    <option value="MISSING_VT">Sem VT lançado</option>
                    <option value="MISSING_VA_VR">Sem VA/VR lançado</option>
                    <option value="BENEFIT_WITHOUT_PAYROLL">Benefício sem Folha</option>
                    <option value="MISSING_PAYROLL_IN_MONTH">Mês em aberto sem lançamento</option>
                    <option value="ALL">Todos os Colaboradores</option>
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={coverageMatrix.summary.totalGaps === 0}
                    onClick={() => {
                      const csv = generateCoverageGapsCsv(coverageMatrix);
                      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `lacunas-cobertura-clt-${new Date().toISOString().slice(0, 10)}.csv`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    }}
                    className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Exportar CSV de Lacunas</span>
                  </button>
                </div>
              </div>

              {isLoadingCoverage ? (
                <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  <span>Analisando cobertura mensal dos colaboradores CLT...</span>
                </div>
              ) : coverageMatrix.rows.length === 0 ? (
                <div className="p-10 text-center rounded-2xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  Nenhuma lacuna ou registro encontrado para este filtro.
                </div>
              ) : (
                <>
                  {/* Visão Mobile First (Cards expansíveis) */}
                  <div className="space-y-2.5 lg:hidden">
                    {coverageMatrix.rows.map((r) => (
                      <div
                        key={r.employeeId}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-black text-slate-900 dark:text-white">{r.employeeName}</div>
                            <div className="text-[10px] text-slate-500">
                              {r.empresa} • {r.linkType} • {r.status}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              r.totalGaps > 0 ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {r.totalGaps > 0 ? `${r.totalGaps} lacuna(s)` : "Completo"}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {coverageMatrix.competencias.map((comp) => {
                            const cell = r.months[comp];
                            if (!cell) return null;
                            const hasGap = cell.gaps.length > 0;
                            return (
                              <button
                                type="button"
                                key={comp}
                                onClick={() => openQuickGapEditor(r.employeeId, r.employeeName, r.empresa, comp)}
                                className={`p-2 rounded-xl border text-[10px] text-left cursor-pointer transition-all hover:ring-2 hover:ring-emerald-400 ${
                                  hasGap
                                    ? "bg-amber-50/70 border-amber-200 text-amber-900"
                                    : cell.hasFolha
                                      ? "bg-emerald-50/60 border-emerald-200 text-emerald-900"
                                      : "bg-slate-50 border-slate-200 text-slate-500"
                                }`}
                              >
                                <div className="font-black flex items-center justify-between gap-1">
                                  <span>{formatCompShort(comp)}</span>
                                  <Edit3 size={10} className="opacity-60" />
                                </div>
                                <div>
                                  {cell.gaps.length > 0
                                    ? cell.gaps.map((g) => CLT_GAP_LABELS[g]).join(" • ")
                                    : cell.hasFolha
                                      ? `Folha ${formatCurrency(cell.folhaAmount)}`
                                      : "Lançar mês"}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Visão Desktop (Matriz Horizontal Mês × Colaborador) */}
                  <div className="hidden lg:block overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-900 text-white text-[10px] uppercase">
                          <th className="p-2.5 sticky left-0 bg-slate-900 z-10 min-w-[220px]">Colaborador CLT</th>
                          <th className="p-2.5 text-center">Lacunas</th>
                          {coverageMatrix.competencias.map((comp) => (
                            <th key={comp} className="p-2.5 text-center whitespace-nowrap">
                              {formatCompShort(comp)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {coverageMatrix.rows.map((r, idx) => (
                          <tr
                            key={r.employeeId}
                            className={`border-b border-slate-100 dark:border-slate-800 ${
                              idx % 2 === 0 ? "bg-white dark:bg-slate-900" : "bg-slate-50/60 dark:bg-slate-900/50"
                            }`}
                          >
                            <td className="p-2.5 sticky left-0 bg-inherit z-10">
                              <div className="font-bold text-slate-900 dark:text-white">{r.employeeName}</div>
                              <div className="text-[10px] text-slate-500">
                                {r.empresa} • {r.linkType} • {r.status}
                              </div>
                            </td>
                            <td className="p-2.5 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  r.totalGaps > 0 ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {r.totalGaps}
                              </span>
                            </td>
                            {coverageMatrix.competencias.map((comp) => {
                              const cell = r.months[comp];
                              if (!cell) return <td key={comp} className="p-2 text-center text-slate-300">-</td>;
                              const isSevere =
                                cell.gaps.includes("BENEFIT_WITHOUT_PAYROLL") ||
                                cell.gaps.includes("MISSING_PAYROLL_IN_MONTH");
                              const isWarn = cell.gaps.length > 0 && !isSevere;
                              const ok = cell.gaps.length === 0 && (cell.hasFolha || cell.hasVt || cell.hasVa || cell.hasVr);
                              const tooltip = [
                                `Folha: ${formatCurrency(cell.folhaAmount)}`,
                                `VT: ${formatCurrency(cell.vtAmount)}`,
                                `VR: ${formatCurrency(cell.vrAmount)}`,
                                `VA/Flash: ${formatCurrency(cell.vaAmount)}`,
                                `Valor Nível: ${formatCurrency(cell.valorNivelAmount)}`,
                                `Bonificação: ${formatCurrency(cell.bonusAmount)}`,
                                cell.gaps.length > 0 ? `Lacunas: ${cell.gaps.map((g) => CLT_GAP_LABELS[g]).join(", ")}` : "",
                              ]
                                .filter(Boolean)
                                .join(" | ");

                              return (
                                <td key={comp} className="p-1.5 text-center" title={`${tooltip} | Clique para lançar/editar`}>
                                  <button
                                    type="button"
                                    onClick={() => openQuickGapEditor(r.employeeId, r.employeeName, r.empresa, comp)}
                                    className={`inline-flex flex-col items-center justify-center px-2 py-1 rounded-lg text-[10px] font-bold min-w-[74px] cursor-pointer transition-all hover:ring-2 hover:ring-emerald-500 ${
                                      isSevere
                                        ? "bg-rose-100 text-rose-900 border border-rose-200"
                                        : isWarn
                                          ? "bg-amber-100 text-amber-900 border border-amber-200"
                                          : ok
                                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                            : "bg-slate-100 text-slate-500 hover:text-slate-800"
                                    }`}
                                  >
                                    {cell.gaps.length > 0 ? (
                                      <span>
                                        {cell.gaps.includes("MISSING_PAYROLL_IN_MONTH")
                                          ? "S/ Mês"
                                          : cell.gaps.includes("BENEFIT_WITHOUT_PAYROLL")
                                            ? "S/ Folha"
                                            : cell.gaps
                                                .map((g) => (g === "MISSING_VT" ? "S/ VT" : "S/ VA/VR"))
                                                .join(" + ")}
                                      </span>
                                    ) : ok ? (
                                      <span>OK</span>
                                    ) : (
                                      <span>+ Lançar</span>
                                    )}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* FOOTER FIXO NA ETAPA DE AUDITORIA */}
        {activeTab === "reconcile" && !isRobotReconcileOverlayOpen && step === "audit" && renderReconcileFooter(false)}
      </div>

      {/* SUB-MODAL DETALHAMENTO & CONCILIAÇÃO DE APONTAMENTO DO ROBÔ AUDITOR */}
      {selectedRobotItem && (() => {
        const item = selectedRobotItem;
        const resolvedEmpId = item.employeeId || robotDetailLinkEmpId;
        const compYm = item.competencia.slice(0, 7);
        const sysCost = resolvedEmpId
          ? robotLoadedCosts.find(
              (c) => c.employee_id === resolvedEmpId && String(c.competencia || "").slice(0, 7) === compYm
            )
          : undefined;
        const sysFin = sysCost ? calculateRowFinancials(sysCost, true) : null;
        const latestPayload = [...item.entries].reverse().find((e) => Boolean(e.payrollPayload))?.payrollPayload;
        const effectivePayload = latestPayload
          ? applyLearnedRulesToPayrollPayload(latestPayload, learnedRubricaRules)
          : undefined;
        const execInfo = buildSubDiffExecutiveExplanation(item);
        const hasSubDiffOnly = execInfo.isSubDiffOnly;
        const parsedManualVal = parseFloat(robotDetailManualAmount.replace(",", "."));
        const isManualValid = Number.isFinite(parsedManualVal) && parsedManualVal >= 0;

        const compareRows: Array<{ label: string; arq: number; sis: number }> =
          item.category === "FOLHA" && effectivePayload
            ? [
                { label: "Proventos (Folha Mensal)", arq: effectivePayload.valor_holerite || 0, sis: sysFin?.proventosFolha || 0 },
                { label: "Bloco 1: INSS Retido", arq: effectivePayload.inss_empregado || 0, sis: sysFin?.inss || 0 },
                { label: "Bloco 1: IRRF Retido", arq: effectivePayload.irrf_empregado || 0, sis: sysFin?.irrf || 0 },
                { label: "Bloco 1: Consignado / Empréstimo", arq: effectivePayload.valor_consignado || 0, sis: sysFin?.consig || 0 },
                { label: "Bloco 1: Pensão / Outros Repasses", arq: effectivePayload.valor_pensao_alimenticia || 0, sis: sysFin?.pensao || 0 },
                { label: "Bloco 1: FGTS (8%)", arq: effectivePayload.valor_fgts || 0, sis: sysFin?.fgts || 0 },
                { label: "Bloco 2: Desconto VT (6%)", arq: effectivePayload.desconto_vt_6 || 0, sis: sysFin?.descVt || 0 },
                { label: "Bloco 2: Faltas Descontadas", arq: effectivePayload.valor_faltas || 0, sis: sysFin?.faltas || 0 },
                { label: "Bloco 2: Desc. VR/VA em Folha", arq: effectivePayload.desconto_beneficios_folha || 0, sis: sysFin?.descBeneficiosFolha || 0 },
                { label: "Bloco 2: Afastamentos (988)", arq: effectivePayload.desconto_afastamentos || 0, sis: sysFin?.descAfastamentos || 0 },
                { label: "Bloco 2: Estouro Ant. (991)", arq: effectivePayload.desconto_estouro_anterior || 0, sis: sysFin?.descEstouroAnterior || 0 },
                { label: "Bloco 3A: Circulação Pago Mês", arq: effectivePayload.circulacao_pago_mes || 0, sis: sysFin?.circulacaoPagoMes || 0 },
                { label: "Bloco 3B: Circulação Já Pago Antes", arq: effectivePayload.circulacao_ja_pago_anterior || 0, sis: sysFin?.circulacaoMesAnterior || 0 },
              ]
            : [];

        return (
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono font-bold">
                      {formatCompShort(item.competencia)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">
                      {item.company}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-black">
                      {item.categoryLabel}
                    </span>
                    {hasSubDiffOnly && (
                      <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-black uppercase">
                        Divergência em Sub-rubricas
                      </span>
                    )}
                  </div>
                  <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                    {item.employeeName}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {item.cpf ? `CPF ${item.cpf} · ` : ""}
                    {item.sourceDetails || "Sem origem de arquivo associada"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRobotItem(null)}
                  className="p-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-4 text-xs">
                {robotDetailError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 text-rose-800 dark:text-rose-200 font-bold">
                    {robotDetailError}
                  </div>
                )}

                <div
                  className={`p-3 rounded-2xl border space-y-1 ${
                    execInfo.isSubDiffOnly
                      ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 text-amber-950 dark:text-amber-100"
                      : "bg-sky-50 dark:bg-sky-950/30 border-sky-200 text-sky-950 dark:text-sky-100"
                  }`}
                >
                  <div className="font-black text-[11px] flex items-center gap-1.5">
                    <AlertTriangle size={14} className={execInfo.isSubDiffOnly ? "text-amber-600 shrink-0" : "text-sky-600 shrink-0"} />
                    <span>{execInfo.headline}</span>
                  </div>
                  <p className="text-[11px] opacity-90">{execInfo.actionHint}</p>
                </div>

                {/* Resumo Principal Arquivo vs Sistema */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
                    <div className="text-[10px] font-black uppercase text-sky-700 dark:text-sky-300">Valor no Arquivo</div>
                    <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {formatCurrency(item.fileValue)}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] font-black uppercase text-slate-500">Valor Atual no Sistema</div>
                    <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {formatCurrency(item.systemValue)}
                    </div>
                  </div>
                  <div
                    className={`p-3 rounded-2xl border ${
                      hasSubDiffOnly
                        ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300"
                        : Math.abs(item.diffAmount) <= 0.01
                        ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200"
                        : "bg-rose-50 dark:bg-rose-950/30 border-rose-200"
                    }`}
                  >
                    <div className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300">
                      {hasSubDiffOnly ? "Diferença em Sub-rubricas" : "Diferença (Δ)"}
                    </div>
                    <div
                      className={`text-lg font-black tabular-nums mt-0.5 ${
                        hasSubDiffOnly
                          ? "text-amber-700"
                          : Math.abs(item.diffAmount) <= 0.01
                          ? "text-emerald-700"
                          : "text-rose-700"
                      }`}
                    >
                      {hasSubDiffOnly
                        ? `Δ ${formatCurrency(item.subDiffsAbsTotal || 0)}`
                        : `${item.diffAmount > 0 ? "+" : ""}${formatCurrency(item.diffAmount)}`}
                    </div>
                  </div>
                </div>

                {/* Vinculação se Colaborador Não Identificado */}
                {!item.employeeId && (
                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 space-y-2">
                    <div className="text-[11px] font-black uppercase text-amber-900 dark:text-amber-200">
                      Colaborador Não Identificado Automaticamente — Vincular Cadastro Oficial
                    </div>
                    <select
                      value={robotDetailLinkEmpId}
                      onChange={(e) => setRobotDetailLinkEmpId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-amber-400 bg-white dark:bg-slate-900 text-xs font-bold"
                    >
                      <option value="">-- Selecionar colaborador CLT oficial --</option>
                      {cltEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} ({emp.company || "N/A"})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Comparativo Detalhado dos 3 Blocos quando Folha Mensal */}
                {compareRows.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <div className="px-3 py-2 bg-slate-900 text-white text-[10px] font-black uppercase">
                      Conferência Campo a Campo da Folha (Proventos + Blocos 1, 2 e 3)
                    </div>
                    <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-[9px] font-black uppercase text-slate-600 dark:text-slate-300 grid grid-cols-12 gap-2 border-b border-slate-200 dark:border-slate-700">
                      <span className="col-span-5">Rubrica da Folha</span>
                      <span className="col-span-2 text-right">PDF Novo</span>
                      <span className="col-span-2 text-right">Banco Atual</span>
                      <span className="col-span-3 text-right">Diferença</span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                      {compareRows
                        .filter((cr) => cr.arq > 0.01 || cr.sis > 0.01)
                        .map((cr) => {
                          const delta = Math.round((cr.arq - cr.sis) * 100) / 100;
                          const isDiff = Math.abs(delta) > 0.01;
                          return (
                            <div
                              key={cr.label}
                              className={`px-3 py-1.5 grid grid-cols-12 items-center gap-2 text-[11px] ${
                                isDiff ? "bg-amber-50/80 dark:bg-amber-950/30 font-bold" : ""
                              }`}
                            >
                              <div className="col-span-5 text-slate-800 dark:text-slate-200">{cr.label}</div>
                              <div className="col-span-2 text-right tabular-nums">{formatCurrency(cr.arq)}</div>
                              <div className="col-span-2 text-right tabular-nums text-slate-500">
                                {formatCurrency(cr.sis)}
                              </div>
                              <div
                                className={`col-span-3 text-right tabular-nums font-black ${
                                  isDiff ? "text-amber-700 dark:text-amber-300" : "text-emerald-700"
                                }`}
                              >
                                {isDiff ? `${delta > 0 ? "+" : ""}${formatCurrency(delta)}` : "OK"}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                {/* Edição Manual + Observação */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 block mb-1">
                        Editar Valor da Verba Manualmente (R$)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          step="0.01"
                          value={robotDetailManualAmount}
                          onChange={(e) => setRobotDetailManualAmount(e.target.value)}
                          className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-black tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={robotDetailBusy || !isManualValid || (item.status === "ONLY_IN_SYSTEM" && !resolvedEmpId)}
                          onClick={() => commitRobotSingleItemOverride(item, "MANUAL_AMOUNT", parsedManualVal)}
                          className="min-h-[44px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                        >
                          Salvar Manual
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 block mb-1">
                        Justificativa / Nota de Auditoria
                      </label>
                      <input
                        type="text"
                        value={robotDetailNote}
                        onChange={(e) => setRobotDetailNote(e.target.value)}
                        placeholder="Ex.: Desconto 6% ajustado, tratado com RH..."
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={robotDetailPersistDiv}
                      onChange={(e) => setRobotDetailPersistDiv(e.target.checked)}
                      className="rounded"
                    />
                    <span>Ao clicar em &quot;Manter Atual&quot;, também gravar no Histórico de Divergências Pendentes</span>
                  </label>
                </div>
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row flex-wrap gap-2 justify-between">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={robotDetailBusy}
                    onClick={() => setSelectedRobotItem(null)}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft size={14} /> Voltar ao Robô
                  </button>
                  {resolvedEmpId && (
                    <button
                      type="button"
                      disabled={robotDetailBusy}
                      onClick={() => {
                        const empObj = employees.find((e) => e.id === resolvedEmpId);
                        openQuickGapEditor(
                          resolvedEmpId,
                          empObj?.name || item.employeeName,
                          item.company || empObj?.company || "",
                          item.competencia
                        );
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 size={14} /> Editor 3 Blocos
                    </button>
                  )}
                  {item.entries.length > 0 && (
                    <button
                      type="button"
                      disabled={robotDetailBusy}
                      onClick={() =>
                        handleSendRobotToReconciliation({
                          searchQuery: item.employeeName,
                          compFilter: item.competencia,
                          categoryFilter: item.category,
                        })
                      }
                      className="min-h-[44px] px-3 rounded-xl border border-sky-300 bg-sky-50 text-sky-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowRight size={14} /> Abrir na Conciliação
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={robotDetailBusy}
                    onClick={() => handleRobotKeepCurrent(item)}
                    className="min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check size={14} /> Manter Atual (Confirmar)
                  </button>
                  {item.status !== "ONLY_IN_SYSTEM" && (
                    <button
                      type="button"
                      disabled={robotDetailBusy}
                      onClick={() => commitRobotSingleItemOverride(item, "USE_FILE")}
                      className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {robotDetailBusy ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Save size={14} />
                      )}
                      <span>Aplicar Arquivo no Banco Agora</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SUB-MODAL LANÇAMENTO RÁPIDO CLT NA LACUNA */}
      {quickGapTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  Lançamento Rápido CLT — {quickGapTarget.employeeName}
                </h4>
                <p className="text-xs text-slate-500">
                  {quickGapTarget.empresa} • Competência {formatCompShort(quickGapTarget.competencia)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickGapTarget(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 block mb-1">
                    Folha Mensal (Proventos) R$
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={quickGapDraft.valor_holerite}
                    onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_holerite: parseFloat(e.target.value) || 0 }))}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 block mb-1">
                    Adiantamento Salarial (dia 20) R$
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={quickGapDraft.valor_adiantamento}
                    onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_adiantamento: parseFloat(e.target.value) || 0 }))}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                  />
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-800 space-y-2">
                <div className="text-[11px] font-black uppercase text-sky-900 dark:text-sky-200">
                  Bloco 1 — Retidos p/ Repasse a Terceiros + FGTS (mantém como custo)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">INSS</label>
                    <input type="number" step="0.01" value={quickGapDraft.inss_empregado} onChange={(e) => setQuickGapDraft((p) => ({ ...p, inss_empregado: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">IRRF</label>
                    <input type="number" step="0.01" value={quickGapDraft.irrf_empregado} onChange={(e) => setQuickGapDraft((p) => ({ ...p, irrf_empregado: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Empréstimos</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_consignado} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_consignado: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Pensão</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_pensao_alimenticia} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_pensao_alimenticia: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">FGTS (8%)</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_fgts} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_fgts: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 space-y-2">
                <div className="text-[11px] font-black uppercase text-rose-900 dark:text-rose-200">
                  Bloco 2 — Descontos que Abatem Custo (deixa de ser custo da empresa)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">VT 6% (Folha)</label>
                    <input type="number" step="0.01" value={quickGapDraft.desconto_vt} onChange={(e) => setQuickGapDraft((p) => ({ ...p, desconto_vt: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Faltas / Atrasos</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_faltas} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_faltas: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Desc. VR/VA (Folha)</label>
                    <input type="number" step="0.01" value={quickGapDraft.desconto_beneficios_folha} onChange={(e) => setQuickGapDraft((p) => ({ ...p, desconto_beneficios_folha: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-2">
                <div className="text-[11px] font-black uppercase text-emerald-900 dark:text-emerald-200">
                  Benefícios &amp; Verbas RH
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Vale Transporte (VT)</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_vt} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_vt: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Vale Refeição (VR)</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_vr} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_vr: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">VA / Cesta / Flash</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_cesta} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_cesta: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Valor Nível</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_nivel} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_nivel: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Bonificação</label>
                    <input type="number" step="0.01" value={quickGapDraft.valor_bonus} onChange={(e) => setQuickGapDraft((p) => ({ ...p, valor_bonus: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 block">Ajuda de Custo Extra</label>
                    <input type="number" step="0.01" value={quickGapDraft.ajuda_custo_extra} onChange={(e) => setQuickGapDraft((p) => ({ ...p, ajuda_custo_extra: parseFloat(e.target.value) || 0 }))} className="w-full min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 font-bold" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-2xl bg-slate-900 text-white">
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-400">Com Repasses + FGTS (Custo Empresa)</div>
                  <div className="text-base font-black text-emerald-400 tabular-nums">
                    {formatCurrency(quickGapPreview.custoEmpresaTotal)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold text-slate-400">Sem Repasses/FGTS (Líquido Folha)</div>
                  <div className="text-base font-black text-sky-300 tabular-nums">
                    {formatCurrency(quickGapPreview.realTotal)}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickGapTarget(null)}
                className="min-h-[44px] px-4 rounded-2xl border border-slate-300 text-xs font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingQuickGap}
                onClick={handleSaveQuickGap}
                className="min-h-[44px] px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black flex items-center gap-2 cursor-pointer"
              >
                {isSavingQuickGap ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>Salvar Lançamento</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
