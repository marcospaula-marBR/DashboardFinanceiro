"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { ProfileDrawer } from "@/components/people/ProfileDrawer";
import { PeopleKpiCard } from "@/components/people/PeopleKpiCard";
import { DeleteConfirmDialog } from "@/components/people/DeleteConfirmDialog";
import { PayrollBatchImportModal } from "@/components/people/PayrollBatchImportModal";
import { DiannaBatchSyncModal } from "@/components/people/DiannaBatchSyncModal";
import { PeopleTable } from "@/components/people/PeopleTable";
import { KPIStatsDrawer } from "@/components/people/KPIStatsDrawer";
import { BatchPdfExportModal } from "@/components/people/BatchPdfExportModal";
import { ClearCostHistoryModal } from "@/components/people/ClearCostHistoryModal";
import { CltBatchReconciliationModal } from "@/components/people/CltBatchReconciliationModal";
import { CltImportAuditModal } from "@/components/people/CltImportAuditModal";
import { PjImportAuditModal } from "@/components/people/PjImportAuditModal";
import { BatchReplicateCostsModal } from "@/components/people/BatchReplicateCostsModal";
import { BprCockpitModal } from "@/components/people/BprCockpitModal";
import { CompetenciasCostsListModal } from "@/components/people/CompetenciasCostsListModal";
import { ProfileExportModal } from "@/components/people/ProfileExportModal";
import { VerbasReportBuilderModal } from "@/components/people/VerbasReportBuilderModal";
import { PeopleHRService, calculateRowFinancials, resolveCltCostTotal } from "@/services/people-hr.service";
import { buildCompactExecutiveContext } from "@/services/people-costs-analytics.service";
import { PeopleService } from "@/services/people.service";
import { PjAdditiveService } from "@/services/pj-additive.service";
import { BprService } from "@/services/bpr.service";
import { normalizeCompanyName } from "@/types/loans";
import type { Employee, EmploymentContract, MonthlyCost, AuditIssue, LoanStats } from "@/types/loans";
import { normalizeSearchText } from "@/lib/text-search";
import { useDataMode } from "@/contexts/DataModeContext";
import { VersionBadge } from "@/components/layout/VersionBadge";
import { LoansService, formatCurrency } from "@/services/loans.service";
import { PaymentsService, type EmployeeLoanInstallmentItem } from "@/services/payments.service";
import { motion, AnimatePresence } from "framer-motion";
import {
  Loader2, AlertCircle, Users, Eye, EyeOff, Search, Filter, X, 
  UserCog, Plus, HandCoins, Coins, Landmark, Target,
  ChevronLeft, LayoutGrid, List, HeartPulse, ShieldAlert, Award,
  ChevronDown, TrendingUp, DollarSign, Wallet, Zap, Wifi, BarChart3,
  FileText, Printer, Database, Trash2, FileSpreadsheet, FolderDown, Building2, Copy, MapPin, Table, Clock, Phone, Check, CheckSquare, GitCompare, ShieldCheck
} from "lucide-react";
import { 
  isExternalEntity, 
  calculateEmployeeHealth, 
  PeopleClassificationBadge, 
  RelationshipNatureBadge, 
  PeopleHealthBadge 
} from "@/components/people/PeopleBadges";
import { getPBClassification, inferEntityType } from "@/types/loans";
import { PeopleMobileCard } from "@/components/people/PeopleMobileCard";
import { PeopleEcosystemMap } from "@/components/people/PeopleEcosystemMap";
import { PeopleGeoLocationMap } from "@/components/people/PeopleGeoLocationMap";
import { PeopleDomainSubmenuGate, PeopleDomainSubmenuBar } from "@/components/people/PeopleDomainSubmenu";
import { isPjContractProfile } from "@/services/people-profile-pdf.service";
import {
  buildCockpitFilterSummary,
  selectAllVisibleIds,
  deselectAllVisibleIds,
} from "@/services/people-batch-selection.service";
import {
  canAccessEmployee,
  coerceAllowedPeopleScope,
  computePeopleSubmenuCounts,
  filterEmployeesByAllowedScopes,
  filterEmployeesByDomainScope,
  filterMonthlyCostsByScopedEmployees,
  getEmployeeDomainScope,
  parsePeopleScopeParam,
  resolvePeopleScopePolicy,
  toPeopleScopeQueryParam,
  type PeopleDomainScope,
} from "@/services/people-access-scope.service";

// Custom MultiSelect Dropdown Component
const MultiSelectDropdown = ({ 
  options, 
  value, 
  onChange, 
  placeholder 
}: { 
  options: { label: string; value: string }[], 
  value: string[], 
  onChange: (val: string[]) => void, 
  placeholder: string 
}) => {
  const [isOpen, setIsOpen] = useState(false);
  
  return (
    <div className="relative">
      <div 
        className="w-full text-xs bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 cursor-pointer text-white flex justify-between items-center transition-all hover:bg-slate-700"
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="truncate text-slate-300">
          {value.length === 0 ? placeholder : `${value.length} selecionado(s)`}
        </span>
        <span className="text-[10px] text-slate-500">▼</span>
      </div>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="absolute top-full mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto p-1 scrollbar-thin scrollbar-thumb-slate-600">
            {options.map(opt => (
              <label key={opt.value} className="flex items-center gap-2 px-2 py-2 hover:bg-slate-700 rounded-lg cursor-pointer text-xs text-slate-200 transition-colors">
                <input 
                  type="checkbox" 
                  className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500/20 w-3.5 h-3.5"
                  checked={value.includes(opt.value)}
                  onChange={(e) => {
                    if (e.target.checked) onChange([...value, opt.value]);
                    else onChange(value.filter(v => v !== opt.value));
                  }}
                />
                <span className="truncate">{opt.label}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default function PeoplePage() {
  const { isTestMode } = useDataMode();
  
  // Drawer / modal states
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<string | undefined>(undefined);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'pessoal' | 'endereco' | 'complementar' | 'fichaExecutiva' | 'trajetoria' | 'custo' | 'auditoria' | 'acessos'>('pessoal');
  const [drawerInitialEditMode, setDrawerInitialEditMode] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isPayrollBatchModalOpen, setIsPayrollBatchModalOpen] = useState(false);
  const [isBatchPdfModalOpen, setIsBatchPdfModalOpen] = useState(false);
  const [isBatchSelectionMode, setIsBatchSelectionMode] = useState(false);
  const [selectedBatchEmployeeIds, setSelectedBatchEmployeeIds] = useState<string[]>([]);
  const [batchModalInitialMode, setBatchModalInitialMode] = useState<'general' | 'audit' | 'full'>('general');
  const [exportTargetEmp, setExportTargetEmp] = useState<Partial<Employee> | null>(null);
  const [exportTargetHistory, setExportTargetHistory] = useState<any[]>([]);
  const [exportTargetBonds, setExportTargetBonds] = useState<EmploymentContract[]>([]);
  const [exportTargetPrevProfile, setExportTargetPrevProfile] = useState<Partial<Employee> | null>(null);
  const [exportTargetLoanSummary, setExportTargetLoanSummary] = useState<{ totalTaken: number; totalReceived: number; balance: number } | null>(null);
  const [exportTargetLoanInstallments, setExportTargetLoanInstallments] = useState<EmployeeLoanInstallmentItem[]>([]);
  const [isDiannaBatchModalOpen, setIsDiannaBatchModalOpen] = useState(false);
  const [isClearCostHistoryModalOpen, setIsClearCostHistoryModalOpen] = useState(false);
  const [isCltImportModalOpen, setIsCltImportModalOpen] = useState(false);
  const [isCltBatchReconcileModalOpen, setIsCltBatchReconcileModalOpen] = useState(false);
  const [cltBatchInitialTab, setCltBatchInitialTab] = useState<"reconcile" | "robot_audit">("reconcile");
  const [isVerbasReportModalOpen, setIsVerbasReportModalOpen] = useState(false);
  const [isPjImportModalOpen, setIsPjImportModalOpen] = useState(false);
  const [isBatchReplicateModalOpen, setIsBatchReplicateModalOpen] = useState(false);
  const [isBprModalOpen, setIsBprModalOpen] = useState(false);
  const [isCompetenciasCostsModalOpen, setIsCompetenciasCostsModalOpen] = useState(false);
  const [compListSearch, setCompListSearch] = useState<string>('');
  const [compListCompetencia, setCompListCompetencia] = useState<string>('all');
  const [includeCltThirdPartyAndFgts, setIncludeCltThirdPartyAndFgts] = useState<boolean>(true);
  const [isImportMenuOpen, setIsImportMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  
  // C-Level Executive Drawer States
  const [activeKpiMode, setActiveKpiMode] = useState<"headcount" | "headcount_clt" | "headcount_pj" | "payroll_clt" | "payroll_pj" | "loans" | "health" | "audit" | "strategic" | "nopbid" | null>(null);
  const [isKpiDrawerOpen, setIsKpiDrawerOpen] = useState(false);
  const [loanStats, setLoanStats] = useState<LoanStats | null>(null);

  // UI states
  const [showValues, setShowValues] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'map' | 'geomap'>('grid');
  
  // Pagination for grid mode
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(12);
  const [expandAllCards, setExpandAllCards] = useState(false);

  // Filters state
  const [filterSearch, setFilterSearch] = useState('');
  const [filterEmpresa, setFilterEmpresa] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<string[]>([]);
  const [filterVinculo, setFilterVinculo] = useState<string[]>([]);
  const [filterSetor, setFilterSetor] = useState<string[]>([]);
  const [filterGrau, setFilterGrau] = useState<string[]>([]);
  const [filterTerceirizado, setFilterTerceirizado] = useState<string[]>([]);
  const [filterLocalPrestacao, setFilterLocalPrestacao] = useState<string[]>([]);
  const [filterRegimeTributario, setFilterRegimeTributario] = useState<string[]>([]);
  const [showInativos, setShowInativos] = useState(false);
  const hasInitializedSessionInativosRef = useRef(false);

  // Novas variáveis de filtros do Cockpit
  const [filterEntityType, setFilterEntityType] = useState<string[]>([]);
  const [filterRelationshipNature, setFilterRelationshipNature] = useState<string[]>([]);
  const [filterLevel, setFilterLevel] = useState<string[]>([]);
  const [filterCamada, setFilterCamada] = useState<string[]>([]);
  const [filterNivel, setFilterNivel] = useState<string[]>([]);
  const [filterQuality, setFilterQuality] = useState<string[]>([]);
  const [filterHasPbId, setFilterHasPbId] = useState<string[]>([]);
  const [filterBpr, setFilterBpr] = useState<string[]>([]);
  
  // Insights & Alerts states
  const [noRaiseMonths, setNoRaiseMonths] = useState(6);
  const [isCostSectionOpen, setIsCostSectionOpen] = useState(false);
  const [costDetailMode, setCostDetailMode] = useState<'fixo'|'extras'|'bonus'|'comissao'|'incentivos'|'beneficios'|'decimo_ferias'|'conectividade'|'total'|null>(null);
  const [noPromoMonths, setNoPromoMonths] = useState(6);
  const [noGradeMonths, setNoGradeMonths] = useState(6);
  const [noNivelMonths, setNoNivelMonths] = useState(6);
  const [filterInsight, setFilterInsight] = useState<string | null>(null);

  // Data states
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [filteredEmployees, setFilteredEmployees] = useState<Employee[]>([]);
  const [monthlyCosts, setMonthlyCosts] = useState<MonthlyCost[]>([]);
  const [allAuditIssues, setAllAuditIssues] = useState<Record<string, AuditIssue[]>>({});

  // Governança & Segregação de Acesso RH (CLT/Estágio) vs. Jurídico (PJ/MEI) — pronto para Auth/RBAC
  const scopePolicy = useMemo(() => resolvePeopleScopePolicy('admin'), []);
  const [activeScope, setActiveScope] = useState<PeopleDomainScope | null>(() => scopePolicy.defaultScope);
  const hasInitializedUrlScopeRef = useRef(false);

  // Loading / error states
  const [isLoadingEmployees, setIsLoadingEmployees] = useState(true);
  const [isLoadingCosts, setIsLoadingCosts] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleSelectDomainScope = (nextScope: PeopleDomainScope | null) => {
    const targetScope = nextScope === null
      ? (scopePolicy.canSwitchScope ? null : scopePolicy.defaultScope)
      : coerceAllowedPeopleScope(nextScope, scopePolicy);

    setActiveScope(targetScope);
    setFilterVinculo([]);
    setFilterEntityType([]);
    setFilterRelationshipNature([]);
    setFilterRegimeTributario([]);
    setFilterInsight(null);
    setCurrentPage(1);
    setIsImportMenuOpen(false);
    setIsBatchSelectionMode(false);
    setSelectedBatchEmployeeIds([]);

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (targetScope) {
        url.searchParams.set('scope', toPeopleScopeQueryParam(targetScope));
      } else {
        url.searchParams.delete('scope');
      }
      window.history.replaceState({}, '', url.toString());
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const savedPref = window.sessionStorage.getItem('people_show_inativos_session');
      if (savedPref === 'true') {
        setShowInativos(true);
      }
    } catch {
      // Ignore storage access errors
    } finally {
      hasInitializedSessionInativosRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !hasInitializedSessionInativosRef.current) return;
    try {
      window.sessionStorage.setItem('people_show_inativos_session', showInativos ? 'true' : 'false');
    } catch {
      // Ignore storage access errors
    }
  }, [showInativos]);

  useEffect(() => { 
    fetchData(); 
  }, [isTestMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!hasInitializedUrlScopeRef.current) {
      hasInitializedUrlScopeRef.current = true;
      const params = new URLSearchParams(window.location.search);
      const urlScope = parsePeopleScopeParam(params.get('scope'));
      if (urlScope) {
        const coerced = coerceAllowedPeopleScope(urlScope, scopePolicy);
        if (coerced) setActiveScope(coerced);
      }
    }
  }, [scopePolicy]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const empId = params.get('employeeId');
      if (empId) {
        const targetEmp = employees.find(e => e.id === empId);
        if (targetEmp) {
          const targetScope = getEmployeeDomainScope(targetEmp);
          if (scopePolicy.allowedScopes.includes(targetScope)) {
            setActiveScope(targetScope);
            setSelectedEmployee(empId);
            setIsProfileDrawerOpen(true);
          }
        }
      }
    }
  }, [employees, scopePolicy]);

  const submenuCounts = useMemo(
    () => computePeopleSubmenuCounts(employees, scopePolicy),
    [employees, scopePolicy]
  );

  const scopedEmployees = useMemo(
    () => filterEmployeesByDomainScope(employees, activeScope, scopePolicy),
    [employees, activeScope, scopePolicy]
  );

  const scopedMonthlyCosts = useMemo(
    () => filterMonthlyCostsByScopedEmployees(monthlyCosts, scopedEmployees),
    [monthlyCosts, scopedEmployees]
  );

  const bprEmployees = useMemo(
    () => filterEmployeesByAllowedScopes(employees, scopePolicy),
    [employees, scopePolicy]
  );

  const bprMonthlyCosts = useMemo(
    () => filterMonthlyCostsByScopedEmployees(monthlyCosts, bprEmployees),
    [monthlyCosts, bprEmployees]
  );

  useEffect(() => {
    if (typeof window !== 'undefined') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).getPageContext = () => {
        if (!activeScope) {
          return {
            pageType: 'PEOPLE_DOMAIN_SUBMENU',
            dataSummary: 'Submenu inicial do módulo People aguardando seleção entre Quadro Interno (RH) e Contratos PJ (Jurídico).',
            employees: [],
            monthlyCostsSummary: null,
          };
        }
        return {
          pageType: activeScope === 'juridico_pj' ? 'PEOPLE_JURIDICO_PJ' : 'PEOPLE_RH_CLT',
          domainScope: activeScope,
          dataSummary: activeScope === 'juridico_pj'
            ? `Gestão Jurídica de Contratos PJ/MEI da Mar Brasil. Total de empresas contratadas no escopo: ${scopedEmployees.length}.`
            : `Gestão de Recursos Humanos (CLT e Estágio) da Mar Brasil. Total de colaboradores no escopo: ${scopedEmployees.length}.`,
          employees: scopedEmployees.map(e => ({
            id: e.id,
            name: activeScope === 'juridico_pj' ? (e.corporate_name || e.pj_type || e.name) : e.name,
            company: e.company,
            linkType: e.linkType,
            status: e.status,
            job_role: e.job_role,
            department: e.department,
            start_date: e.start_date,
            remuneration: showValues ? e.remuneration : '••••••',
            remuneration_fixed: showValues ? e.remuneration_fixed : '••••••',
            remuneration_bonus: showValues ? e.remuneration_bonus : '••••••',
            remuneration_commission: showValues ? e.remuneration_commission : '••••••',
            balance: showValues ? e.balance : '••••••'
          })),
          monthlyCostsSummary: buildCompactExecutiveContext(scopedMonthlyCosts, scopedEmployees, showValues)
        };
      };
    }
    return () => {
      if (typeof window !== 'undefined') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        delete (window as any).getPageContext;
      }
    };
  }, [activeScope, scopedEmployees, scopedMonthlyCosts, showValues]);

  // Reset pagination when filter values change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    filterSearch,
    filterEmpresa,
    filterStatus,
    filterVinculo,
    filterSetor,
    filterGrau,
    filterTerceirizado,
    filterLocalPrestacao,
    filterRegimeTributario,
    filterEntityType,
    filterRelationshipNature,
    filterLevel,
    filterQuality,
    filterHasPbId,
    filterBpr,
    showInativos,
    filterInsight
  ]);

  // Verificar se há filtros ativos
  const hasActiveFilters = useMemo(() => {
    return (
      filterSearch !== '' ||
      filterEmpresa.length > 0 ||
      filterStatus.length > 0 ||
      filterVinculo.length > 0 ||
      filterSetor.length > 0 ||
      filterGrau.length > 0 ||
      filterTerceirizado.length > 0 ||
      filterLocalPrestacao.length > 0 ||
      filterRegimeTributario.length > 0 ||
      filterEntityType.length > 0 ||
      filterRelationshipNature.length > 0 ||
      filterLevel.length > 0 ||
      filterCamada.length > 0 ||
      filterNivel.length > 0 ||
      filterQuality.length > 0 ||
      filterHasPbId.length > 0 ||
      filterBpr.length > 0 ||
      showInativos ||
      filterInsight !== null
    );
  }, [
    filterSearch, filterEmpresa, filterStatus, filterVinculo, filterSetor, filterGrau,
    filterTerceirizado, filterLocalPrestacao, filterRegimeTributario,
    filterEntityType, filterRelationshipNature, filterLevel, filterCamada, filterNivel, filterQuality, filterHasPbId, filterBpr,
    showInativos, filterInsight
  ]);

  // ----- 10 KPIs Reativos do Cockpit baseados em Runtime -----
  const cockpitKpis = useMemo(() => {
    // Apenas ativos na visão filtrada
    const activeFiltered = filteredEmployees.filter(e => e.status !== 'Inativo');
    
    // CLT/Estágio Físicos
    const cltList = activeFiltered.filter(e => !isPjContractProfile(e));
    const onlyCltCount = cltList.filter(e => {
      const lk = (e.linkType || '').toLowerCase();
      return !lk.includes('estag') && !lk.includes('estág');
    }).length;
    const estagioCount = cltList.length - onlyCltCount;
    const cltCount = cltList.length;
    
    // PJ / Externos
    const pjList = activeFiltered.filter(e => isPjContractProfile(e));
    const meiCount = pjList.filter(e => (e.linkType || '').toUpperCase().includes('MEI') || (e.tax_regime || '').toUpperCase().includes('MEI')).length;
    const otherPjCount = pjList.length - meiCount;
    const pjCount = pjList.length;
    
    // Custo CLT (Fixo + Bônus + Comissões)
    const cltCostFixed = cltList.reduce((sum, e) => sum + (e.remuneration_fixed || e.remuneration || 0), 0);
    const cltCostBonus = cltList.reduce((sum, e) => sum + (e.remuneration_bonus || 0) + (e.remuneration_commission || 0), 0);
    const cltCostTotal = cltCostFixed + cltCostBonus;
    
    // Custo PJ (Fixo + Bônus + Comissões)
    const pjCostFixed = pjList.reduce((sum, e) => sum + (e.remuneration_fixed || e.remuneration || 0), 0);
    const pjCostBonus = pjList.reduce((sum, e) => sum + (e.remuneration_bonus || 0) + (e.remuneration_commission || 0), 0);
    const pjCostTotal = pjCostFixed + pjCostBonus;
    
    // Saldo Devedor Consignado (leitura runtime segura)
    const totalLoansDebt = activeFiltered.reduce((sum, e) => sum + (e.balance || 0), 0);
    
    // Alertas de Auditoria
    const totalAuditIssues = activeFiltered.reduce((sum, e) => {
      const issues = allAuditIssues[e.id] || [];
      return sum + issues.length;
    }, 0);
    
    // Saúde Cadastral Crítica
    const criticalHealthCount = activeFiltered.filter(e => {
      const health = calculateEmployeeHealth(e);
      return health.status === "Crítico";
    }).length;
    
    // Estrutura de Camadas (E, T, O) — usa e.camada (campo correto: Estratégico|Tático|Operacional)
    const camadaECount = activeFiltered.filter(e => {
      const c = e.camada || (getPBClassification(e.camada, e.nivel).startsWith("E") ? "Estratégico" : "");
      return c === "Estratégico" || c.toUpperCase().startsWith("E");
    }).length;

    const camadaTCount = activeFiltered.filter(e => {
      const c = e.camada || (getPBClassification(e.camada, e.nivel).startsWith("T") ? "Tático" : "");
      return c === "Tático" || c.toUpperCase().startsWith("T");
    }).length;

    const camadaOCount = activeFiltered.filter(e => {
      const c = e.camada || (getPBClassification(e.camada, e.nivel).startsWith("O") ? "Operacional" : "");
      return c === "Operacional" || c.toUpperCase().startsWith("O");
    }).length;

    const totalCamadasCount = camadaECount + camadaTCount + camadaOCount;
    
    // Cadastros sem PB-ID
    const noPbIdCount = activeFiltered.filter(e => !(e.pbId || e.metadata?.pbId)).length;
    
    return {
      totalCount: activeFiltered.length,
      cltCount,
      onlyCltCount,
      estagioCount,
      pjCount,
      meiCount,
      otherPjCount,
      cltCostFixed,
      cltCostBonus,
      cltCostTotal,
      pjCostFixed,
      pjCostBonus,
      pjCostTotal,
      totalLoansDebt,
      totalAuditIssues,
      criticalHealthCount,
      strategicCount: totalCamadasCount,
      camadaECount,
      camadaTCount,
      camadaOCount,
      totalCamadasCount,
      noPbIdCount
    };
  }, [filteredEmployees, allAuditIssues]);

  // ⚡ Pré-indexação O(N) de custos por colaborador (elimina varreduras O(N*M) em renders/modais)
  const monthlyCostsByEmployeeMap = useMemo(() => {
    const map = new Map<string, MonthlyCost[]>();
    for (const cost of scopedMonthlyCosts) {
      if (!cost.employee_id) continue;
      const list = map.get(cost.employee_id);
      if (list) {
        list.push(cost);
      } else {
        map.set(cost.employee_id, [cost]);
      }
    }
    return map;
  }, [scopedMonthlyCosts]);

  // 💰 Custos Históricos — agrega monthlyCosts dos colaboradores filtrados via PeopleHRService.computeCostStats
  const historicalCostsSummary = useMemo(() => {
    const count = filteredEmployees.length || 1;

    let totalFixo = 0;
    let totalExtras = 0;
    let totalBonus = 0;
    let totalBeneficios = 0;
    let totalDecimoFerias = 0;
    let totalGeral = 0;
    let totalRetidosTerceirosComFgts = 0;
    let totalAbatimentosCusto = 0;

    filteredEmployees.forEach(emp => {
      const empCosts = monthlyCostsByEmployeeMap.get(emp.id) || [];
      const stats = PeopleHRService.computeCostStats(empCosts);
      if (stats) {
        totalFixo += (stats.fixedTotal || 0);
        totalExtras += (stats.horaExtraTotal || 0) + (stats.adicionalNotTotal || 0);
        totalBonus += (stats.bonusTotal || 0) + (stats.commissionTotal || 0) + (stats.incentivosTotal || 0);
        totalBeneficios += (stats.beneficiosTotal || 0) + (emp.remuneration_connectivity || 0);
        totalDecimoFerias += (stats.decimoTerceiroTotal || 0) + (stats.feriasTotal || 0) + (stats.rescisaoTotal || 0);

        empCosts.forEach(c => {
          const isCLT = c.vinculo_tipo === 'CLT' || emp.linkType === 'CLT';
          const fin = calculateRowFinancials(c, isCLT);
          totalGeral += isCLT
            ? resolveCltCostTotal(fin, includeCltThirdPartyAndFgts)
            : fin.realTotal;
          if (isCLT) {
            totalRetidosTerceirosComFgts += fin.retidosTerceirosComFgts;
            totalAbatimentosCusto += fin.descontosAbatimentoCusto;
          }
        });
      } else {
        totalBeneficios += (emp.remuneration_connectivity || 0);
      }
    });

    return {
      totalFixo,          avgFixo: totalFixo / count,
      totalExtras,        avgExtras: totalExtras / count,
      totalBonus,         avgBonus: totalBonus / count,
      totalBeneficios,    avgBeneficios: totalBeneficios / count,
      totalDecimoFerias,  avgDecimoFerias: totalDecimoFerias / count,
      totalGeral,         avgGeral: totalGeral / count,
      totalRetidosTerceirosComFgts,
      totalAbatimentosCusto,
      count,
      recordCount: filteredEmployees.length,
    };
  }, [filteredEmployees, monthlyCostsByEmployeeMap, includeCltThirdPartyAndFgts]);

  const inactiveInFilteredCount = useMemo(() => {
    return filteredEmployees.filter(e => {
      const st = String(e.status || '').trim().toLowerCase();
      return (
        st === 'inativo' ||
        st === 'desligado' ||
        st === 'demitido' ||
        (e as unknown as Record<string, unknown>).active === false
      );
    }).length;
  }, [filteredEmployees]);

  // Unique filter options from data (estritamente dentro do domínio ativo)
  const setores = useMemo(() => {
    const s = new Set(
      scopedEmployees
        .map(e => e.department)
        .filter(Boolean)
        .map(d => {
           const str = String(d).trim();
           return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
        })
    );
    return Array.from(s).sort() as string[];
  }, [scopedEmployees]);

  const graus = useMemo(() => {
    const defaultGraus = ['I', 'II', 'III'];
    const s = new Set([...defaultGraus, ...scopedEmployees.map(e => e.grau).filter(Boolean) as string[]]);
    return Array.from(s).sort();
  }, [scopedEmployees]);

  // Base filtering logic (aplica filtros somente sobre scopedEmployees)
  const baseFilteredEmployees = useMemo(() => {
    let result = [...scopedEmployees];
    const explicitlyShowingInativos = filterStatus.includes('Inativo');
    if (!showInativos && !explicitlyShowingInativos) {
      result = result.filter(e => {
        const st = String(e.status || '').trim().toLowerCase();
        return (
          st !== 'inativo' &&
          st !== 'desligado' &&
          st !== 'demitido' &&
          (e as unknown as Record<string, unknown>).active !== false
        );
      });
    }

    if (filterSearch) {
      const t = normalizeSearchText(filterSearch);
      if (t) {
        result = result.filter(e =>
          normalizeSearchText(e.name).includes(t) ||
          normalizeSearchText(e.corporate_name).includes(t) ||
          normalizeSearchText(e.responsible_name).includes(t) ||
          normalizeSearchText(e.document_id).includes(t) ||
          normalizeSearchText(e.responsible_cpf).includes(t) ||
          normalizeSearchText(e.pj_type).includes(t) ||
          normalizeSearchText(e.job_role).includes(t)
        );
      }
    }
    if (filterEmpresa.length > 0) {
      const normFilters = filterEmpresa.map(f => normalizeCompanyName(f));
      result = result.filter(e => normFilters.includes(normalizeCompanyName(e.company)));
    }
    if (filterStatus.length > 0) result = result.filter(e => filterStatus.includes(e.status || ''));
    if (filterVinculo.length > 0) {
      result = result.filter(e => {
        const lk = e.linkType || '';
        const isEstagio = lk.toLowerCase().includes('estag') || lk.toLowerCase().includes('estág');
        if (filterVinculo.includes('Estagiário') && isEstagio) return true;
        return filterVinculo.includes(lk);
      });
    }
    
    // Filtro por Performance BPR (Ciclo Atual)
    if (filterBpr.length > 0) {
      const currentYear = new Date().getFullYear();
      result = result.filter(e => {
        const rawScores = e.bpr_monthly_scores || e.metadata?.bpr_monthly_scores;
        const perf = BprService.calculateCyclePerformance(rawScores, 'ciclo_2', currentYear);
        if (filterBpr.includes('performing') && perf.performanceFactor > 0) return true;
        if (filterBpr.includes('100') && perf.performanceFactor === 1.0) return true;
        if (filterBpr.includes('75') && perf.performanceFactor === 0.75) return true;
        if (filterBpr.includes('0') && perf.performanceFactor === 0.0) return true;
        return false;
      });
    }
    
    // Filtro por Tipo de Entidade (PF vs PJ)
    if (filterEntityType.length > 0) {
      result = result.filter(e => {
        const type = inferEntityType(e);
        const isPF = !isExternalEntity(type);
        return (
          (filterEntityType.includes("internal_person") && isPF) ||
          (filterEntityType.includes("legal_entity") && !isPF)
        );
      });
    }

    // Filtro por Natureza da Relação
    if (filterRelationshipNature.length > 0) {
      result = result.filter(e => {
        const nat = e.relationshipNature || '';
        const mappedNat = nat === 'clt_internal' ? 'CLT' : nat === 'pj_specialized' ? 'PJ-MEI' : nat === 'accredited_company' ? 'PJ-Simples' : nat;
        return filterRelationshipNature.includes(nat) || filterRelationshipNature.includes(mappedNat);
      });
    }

    // Filtro por Nível PB (E, T, O) — usa camada como campo primário
    if (filterLevel.length > 0) {
      result = result.filter(e => {
        const classification = getPBClassification(e.camada, e.nivel);
        const lvl = classification.charAt(0);
        return filterLevel.includes(lvl);
      });
    }

    // Filtro por Camada (Estratégico, Tático, Operacional)
    if (filterCamada.length > 0) {
      result = result.filter(e => {
        const c = e.camada || (getPBClassification(e.camada, e.nivel).startsWith("E") ? "Estratégico" : getPBClassification(e.camada, e.nivel).startsWith("T") ? "Tático" : "Operacional");
        return filterCamada.includes(c) || filterCamada.includes(c.charAt(0));
      });
    }

    // Filtro por Nível (I, II, III)
    if (filterNivel.length > 0) {
      result = result.filter(e => {
        const n = e.nivel_enquadramento || e.nivel || '';
        return filterNivel.includes(n);
      });
    }

    // Filtro por Qualidade Cadastral
    if (filterQuality.length > 0) {
      result = result.filter(e => {
        const health = calculateEmployeeHealth(e);
        return filterQuality.includes(health.status);
      });
    }

    // Filtro por Existência de PB-ID
    if (filterHasPbId.length > 0) {
      result = result.filter(e => {
        const hasId = !!(e.pbId || e.metadata?.pbId);
        return (
          (filterHasPbId.includes("sim") && hasId) ||
          (filterHasPbId.includes("nao") && !hasId)
        );
      });
    }

    if (filterSetor.length > 0) {
      const lowerFilterSetor = filterSetor.map(s => normalizeSearchText(s));
      result = result.filter(e => {
         const dept = normalizeSearchText(e.department);
         return lowerFilterSetor.includes(dept) || filterSetor.includes(e.department || '');
      });
    }
    if (filterGrau.length > 0) result = result.filter(e => filterGrau.includes(e.grau || ''));
    
    if (filterTerceirizado.length > 0) {
      result = result.filter(e => filterTerceirizado.includes(e.is_outsourced ? 'true' : 'false'));
    }
    if (filterLocalPrestacao.length > 0) {
      const normLocations = filterLocalPrestacao.map(l => normalizeSearchText(l));
      result = result.filter(e =>
        normLocations.includes(normalizeSearchText(e.service_location)) ||
        filterLocalPrestacao.includes(e.service_location || '')
      );
    }
    if (filterRegimeTributario.length > 0) {
      result = result.filter(e => filterRegimeTributario.includes(e.tax_regime || ''));
    }
    
    return result;
  }, [
    scopedEmployees, filterSearch, filterEmpresa, filterStatus, filterVinculo, filterSetor, filterGrau,
    filterTerceirizado, filterLocalPrestacao, filterRegimeTributario,
    filterEntityType, filterRelationshipNature, filterLevel, filterQuality, filterHasPbId, filterBpr,
    showInativos
  ]);

  // Apply insight alerts filters
  useEffect(() => {
    let result = [...baseFilteredEmployees];
    
    if (filterInsight) {
      const now = new Date();
      result = result.filter(e => {
        if (filterInsight === 'glosa') return !!e.has_invoice_glosa;
        if (filterInsight === 'emprestimo') return (e.balance || 0) > 0;
        if (filterInsight === 'aditivo_pendente') return PjAdditiveService.checkPendingAdditiveSla(e.links_aditivos).hasPending;
        
        if (filterInsight === 'aumento') {
          const d = new Date((e.last_raise_date || e.start_date || '') + 'T00:00:00');
          if (isNaN(d.getTime())) return false;
          const diffMonths = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
          return diffMonths >= noRaiseMonths;
        }
        if (filterInsight === 'promocao') {
          const d = new Date((e.department_start_date || e.start_date || '') + 'T00:00:00');
          if (isNaN(d.getTime())) return false;
          const diffMonths = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
          return diffMonths >= noPromoMonths;
        }
        if (filterInsight === 'grau') {
          const d = new Date((e.last_grade_date || e.start_date || '') + 'T00:00:00');
          if (isNaN(d.getTime())) return false;
          const diffMonths = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
          return diffMonths >= noGradeMonths;
        }
        if (filterInsight === 'nivel') {
          const d = new Date((e.last_grade_date || e.start_date || '') + 'T00:00:00');
          if (isNaN(d.getTime())) return false;
          const diffMonths = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
          return diffMonths >= noNivelMonths;
        }
        return true;
      });
    }
    
    setFilteredEmployees(result);
  }, [baseFilteredEmployees, filterInsight, noRaiseMonths, noPromoMonths, noGradeMonths, noNivelMonths]);

  // Pagination slice for grid view
  const paginatedGridEmployees = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredEmployees.slice(start, start + itemsPerPage);
  }, [filteredEmployees, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(filteredEmployees.length / itemsPerPage) || 1;

  const fetchData = async () => {
    setError(null);
    
    try {
      setIsLoadingEmployees(true);
      const employeesData = await PeopleHRService.getEmployeesForPeople({ mostrarInativos: true, isTestMode });
      const cleanData = employeesData.filter(e => 
        e.name !== '__SYSTEM_GLOBAL_CONFIG__' && 
        !e.name?.toUpperCase().includes('SYSTEM_GLOBAL') && 
        !e.corporate_name?.toUpperCase().includes('SYSTEM_GLOBAL')
      );
      setEmployees(cleanData);
    } catch { 
      setError('Falha ao carregar contratados'); 
    } finally { 
      setIsLoadingEmployees(false); 
    }

    try {
      setIsLoadingCosts(true);
      const costsData = await PeopleHRService.getAllMonthlyCosts();
      setMonthlyCosts(costsData);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingCosts(false);
    }

    try {
      const auditData = await PeopleHRService.getAuditInconsistencies();
      setAllAuditIssues(auditData);
    } catch (err) { 
      console.error('Erro ao auditar base de dados:', err);
    }

    try {
      const statsData = await LoansService.getStats(isTestMode);
      setLoanStats(statsData);
    } catch (err) {
      console.error('Erro ao carregar estatísticas de empréstimos:', err);
    }
  };

  const handleClearFilters = () => {
    setFilterSearch('');
    setFilterEmpresa([]);
    setFilterStatus([]);
    setFilterVinculo([]);
    setFilterSetor([]);
    setFilterGrau([]);
    setFilterTerceirizado([]);
    setFilterLocalPrestacao([]);
    setFilterRegimeTributario([]);
    setFilterEntityType([]);
    setFilterRelationshipNature([]);
    setFilterLevel([]);
    setFilterCamada([]);
    setFilterNivel([]);
    setFilterQuality([]);
    setFilterHasPbId([]);
    setFilterBpr([]);
    setFilterStatus([]);
    setFilterInsight(null);
    setShowInativos(false);
    setSelectedBatchEmployeeIds([]);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem('people_show_inativos_session', 'false');
      } catch {
        // Ignore storage access errors
      }
    }
  };

  const cockpitFilterSummary = useMemo(
    () =>
      buildCockpitFilterSummary({
        filterSearch,
        filterEmpresa,
        filterStatus,
        filterVinculo,
        filterSetor,
        filterCamada,
        filterNivel,
        filterGrau,
        filterTerceirizado,
        filterLocalPrestacao,
        filterRegimeTributario,
        showInativos,
        filterInsight,
      }),
    [
      filterSearch,
      filterEmpresa,
      filterStatus,
      filterVinculo,
      filterSetor,
      filterCamada,
      filterNivel,
      filterGrau,
      filterTerceirizado,
      filterLocalPrestacao,
      filterRegimeTributario,
      showInativos,
      filterInsight,
    ]
  );

  const activeBatchSelectedIds = useMemo(() => {
    if (selectedBatchEmployeeIds.length === 0) return [];
    const filteredSet = new Set(filteredEmployees.map(e => e.id));
    return selectedBatchEmployeeIds.filter(id => filteredSet.has(id));
  }, [filteredEmployees, selectedBatchEmployeeIds]);

  const handleToggleBatchEmployee = (id: string) => {
    setSelectedBatchEmployeeIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllVisibleBatch = (visibleIds: string[]) => {
    const visibleEmployees = filteredEmployees.filter(e => visibleIds.includes(e.id));
    setSelectedBatchEmployeeIds(prev => {
      const prevSet = new Set(prev);
      const allSelected = visibleIds.length > 0 && visibleIds.every(id => prevSet.has(id));
      return allSelected
        ? deselectAllVisibleIds(prev, visibleEmployees)
        : selectAllVisibleIds(prev, visibleEmployees);
    });
  };

  const handleSelectAllFilteredBatch = () => {
    setSelectedBatchEmployeeIds(filteredEmployees.map(e => e.id));
  };

  const handleClearBatchSelection = () => {
    setSelectedBatchEmployeeIds([]);
  };

  const handleOpenBatchModal = (mode: 'general' | 'audit' | 'full') => {
    setBatchModalInitialMode(mode);
    setIsBatchPdfModalOpen(true);
  };

  const insightCounts = useMemo(() => {
    const now = new Date();
    let glosa = 0;
    let emprestimo = 0;
    let aumento = 0;
    let promocao = 0;
    let grau = 0;
    let nivel = 0;
    let aditivoPendente = 0;
    let aditivoOverdue = 0;

    baseFilteredEmployees.forEach(e => {
      if (e.has_invoice_glosa) glosa++;
      if ((e.balance || 0) > 0) emprestimo++;
      const sla = PjAdditiveService.checkPendingAdditiveSla(e.links_aditivos);
      if (sla.hasPending) {
        aditivoPendente++;
        if (sla.isOverdue) aditivoOverdue++;
      }
      
      const dRaise = new Date((e.last_raise_date || e.start_date || '') + 'T00:00:00');
      if (!isNaN(dRaise.getTime())) {
        const diffMonths = (now.getFullYear() - dRaise.getFullYear()) * 12 + (now.getMonth() - dRaise.getMonth());
        if (diffMonths >= noRaiseMonths) aumento++;
      }

      const dPromo = new Date((e.department_start_date || e.start_date || '') + 'T00:00:00');
      if (!isNaN(dPromo.getTime())) {
        const diffMonths = (now.getFullYear() - dPromo.getFullYear()) * 12 + (now.getMonth() - dPromo.getMonth());
        if (diffMonths >= noPromoMonths) promocao++;
      }

      const dGrade = new Date((e.last_grade_date || e.start_date || '') + 'T00:00:00');
      if (!isNaN(dGrade.getTime())) {
        const diffMonths = (now.getFullYear() - dGrade.getFullYear()) * 12 + (now.getMonth() - dGrade.getMonth());
        if (diffMonths >= noGradeMonths) grau++;
      }

      const dNivel = new Date((e.last_grade_date || e.start_date || '') + 'T00:00:00');
      if (!isNaN(dNivel.getTime())) {
        const diffMonths = (now.getFullYear() - dNivel.getFullYear()) * 12 + (now.getMonth() - dNivel.getMonth());
        if (diffMonths >= noNivelMonths) nivel++;
      }
    });
    return { glosa, emprestimo, aumento, promocao, grau, nivel, aditivoPendente, aditivoOverdue };
  }, [baseFilteredEmployees, noRaiseMonths, noPromoMonths, noGradeMonths, noNivelMonths]);

  const handleOpenSinglePdfExport = async (emp: Employee) => {
    if (!canAccessEmployee(emp, activeScope, scopePolicy)) return;
    const ownTaken = Number(emp.totalTaken || 0);
    const ownReceived = Number(emp.totalReceived || 0);
    const ownBalance = Number(emp.balance || 0);
    setExportTargetEmp(emp);
    setExportTargetHistory([]);
    setExportTargetBonds([]);
    setExportTargetPrevProfile(null);
    setExportTargetLoanInstallments([]);
    setExportTargetLoanSummary(
      ownTaken > 0 || ownReceived > 0 || ownBalance > 0
        ? { totalTaken: ownTaken, totalReceived: ownReceived, balance: ownBalance }
        : null
    );
    try {
      const [fullProfile, hist, bds] = await Promise.all([
        PeopleService.getEmployeeProfile(emp.id, isTestMode),
        PeopleService.getEmployeeHistory(emp.id, isTestMode),
        PeopleHRService.getEmploymentContracts(emp.id),
      ]);
      if (fullProfile) {
        const mergedProfile: Partial<Employee> = {
          ...fullProfile,
          totalTaken: emp.totalTaken ?? fullProfile.totalTaken ?? 0,
          totalReceived: emp.totalReceived ?? fullProfile.totalReceived ?? 0,
          balance: emp.balance ?? fullProfile.balance ?? 0,
        };
        setExportTargetEmp(mergedProfile);
        const prevId = fullProfile.linked_previous_employee_id || fullProfile.metadata?.linked_previous_employee_id;
        let combinedTaken = Number(mergedProfile.totalTaken || 0);
        let combinedReceived = Number(mergedProfile.totalReceived || 0);
        let combinedBalance = Number(mergedProfile.balance || 0);
        if (prevId) {
          const prevFromList = employees.find(e => e.id === prevId);
          const prevProf = await PeopleService.getEmployeeProfile(prevId, isTestMode);
          if (prevProf && scopePolicy.allowedScopes.includes(getEmployeeDomainScope(prevProf))) {
            const mergedPrev: Partial<Employee> = {
              ...prevProf,
              totalTaken: prevFromList?.totalTaken ?? prevProf.totalTaken ?? 0,
              totalReceived: prevFromList?.totalReceived ?? prevProf.totalReceived ?? 0,
              balance: prevFromList?.balance ?? prevProf.balance ?? 0,
            };
            setExportTargetPrevProfile(mergedPrev);
            if (fullProfile.is_unified_history !== false) {
              combinedTaken += Number(mergedPrev.totalTaken || 0);
              combinedReceived += Number(mergedPrev.totalReceived || 0);
              combinedBalance += Number(mergedPrev.balance || 0);
            }
          } else if (prevFromList && fullProfile.is_unified_history !== false) {
            combinedTaken += Number(prevFromList.totalTaken || 0);
            combinedReceived += Number(prevFromList.totalReceived || 0);
            combinedBalance += Number(prevFromList.balance || 0);
          }
        }
        setExportTargetLoanSummary(
          combinedTaken > 0 || combinedReceived > 0 || combinedBalance > 0
            ? { totalTaken: combinedTaken, totalReceived: combinedReceived, balance: combinedBalance }
            : null
        );
        try {
          const targetIds = prevId ? [emp.id, prevId] : [emp.id];
          const instByEmp = await PaymentsService.getInstallmentsByEmployeesBatch(targetIds, isTestMode);
          const flatInst = targetIds.flatMap(tid => instByEmp[tid] || []);
          setExportTargetLoanInstallments(flatInst);
        } catch {
          setExportTargetLoanInstallments([]);
        }
      }
      if (hist) setExportTargetHistory(hist);
      if (bds) setExportTargetBonds(bds);
    } catch (err) {
      console.error('Erro ao carregar dados complementares para exportação PDF:', err);
    }
  };

  const handleEmployeeClick = (employeeId: string, initialTab?: 'pessoal' | 'endereco' | 'complementar' | 'fichaExecutiva' | 'trajetoria' | 'custo' | 'auditoria' | 'acessos') => {
    const targetEmp = employees.find(e => e.id === employeeId);
    if (targetEmp && !canAccessEmployee(targetEmp, activeScope, scopePolicy)) return;
    setSelectedEmployee(employeeId);
    setDrawerInitialTab(initialTab || 'pessoal');
    setIsProfileDrawerOpen(true);
  };

  const handleFilterSelect = (type: 'company' | 'department' | 'job_role' | 'responsible_name' | 'linkType' | 'nature' | 'name' | 'level' | 'location', value: string) => {
    if (type === 'name' || type === 'responsible_name' || type === 'job_role') {
      setFilterSearch(value);
    } else if (type === 'company') {
      setFilterEmpresa([value]);
    } else if (type === 'location') {
      setFilterLocalPrestacao([value]);
    } else if (type === 'department') {
      setFilterSetor([value]);
    } else if (type === 'nature') {
      setFilterRelationshipNature([value]);
    } else if (type === 'level') {
      setFilterLevel([value]);
    }
  };

  const handleCreateEmployeeClick = () => {
    setSelectedEmployee(undefined);
    setIsProfileDrawerOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await PeopleHRService.deleteEmployee(deleteTarget.id);
      setDeleteTarget(null);
      await fetchData();
    } catch (err: unknown) {
      const error = err as Error;
      alert(error.message || 'Erro ao excluir contratado');
    }
  };

  if (!activeScope) {
    return (
      <>
        <PeopleDomainSubmenuGate
          policy={scopePolicy}
          counts={submenuCounts}
          isLoading={isLoadingEmployees}
          loadError={error}
          onRetryLoad={fetchData}
          onSelectScope={handleSelectDomainScope}
          onOpenBpr={() => setIsBprModalOpen(true)}
        />
        <BprCockpitModal
          isOpen={isBprModalOpen}
          onClose={() => setIsBprModalOpen(false)}
          employees={bprEmployees}
          monthlyCosts={bprMonthlyCosts}
          scopePolicy={scopePolicy}
          isLoadingEmployees={isLoadingEmployees}
          loadError={error}
          onRetryLoad={fetchData}
        />
      </>
    );
  }

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden font-sans">
      {/* ── LEFT SIDEBAR (Dark Navy) ── */}
      <aside className={`${isSidebarCollapsed ? 'w-[56px]' : 'w-[280px]'} bg-slate-900 text-slate-100 flex flex-col border-r border-slate-800 shrink-0 hidden md:flex transition-all duration-300 ease-in-out overflow-hidden`}>
        {/* Sidebar Header */}
        <div className={`${isSidebarCollapsed ? 'p-3' : 'p-6'} border-b border-slate-800 transition-all duration-300`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-md shrink-0">
              <Users size={18} />
            </div>
            {!isSidebarCollapsed && (
              <div>
                <h2 className="text-sm font-black tracking-wider leading-tight">PeopleBoard</h2>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[9px] font-bold text-slate-500 uppercase leading-none">Executive Cockpit</span>
                  <VersionBadge className="text-[9px] font-mono text-slate-400 bg-slate-800/80 px-1 py-0.5 rounded-sm" />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sidebar Filters */}
        <div className={`flex-1 ${isSidebarCollapsed ? 'hidden' : 'p-6 space-y-5'} overflow-y-auto transition-all duration-300`}>
          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Busca Rápida</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={14} />
              <input
                value={filterSearch}
                onChange={e => setFilterSearch(e.target.value)}
                placeholder={activeScope === 'juridico_pj' ? 'Razão social, CNPJ, resp. legal...' : 'Nome, CPF, cargo...'}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-800 border border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-white placeholder-slate-500 transition-all"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Natureza PB</label>
            <MultiSelectDropdown
              value={filterRelationshipNature}
              onChange={setFilterRelationshipNature}
              placeholder="Todas as Naturezas"
              options={
                activeScope === 'juridico_pj'
                  ? [
                      { label: 'PJ-MEI', value: 'PJ-MEI' },
                      { label: 'PJ-Simples', value: 'PJ-Simples' }
                    ]
                  : [
                      { label: 'CLT', value: 'CLT' }
                    ]
              }
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Nível PB</label>
            <MultiSelectDropdown
              value={filterLevel}
              onChange={setFilterLevel}
              placeholder="Todos os Níveis"
              options={[
                { label: 'Estratégico (E)', value: 'E' },
                { label: 'Tático (T)', value: 'T' },
                { label: 'Operacional (O)', value: 'O' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Qualidade Cadastral</label>
            <MultiSelectDropdown
              value={filterQuality}
              onChange={setFilterQuality}
              placeholder="Todas as Qualidades"
              options={[
                { label: 'Completo (100%)', value: 'Completo' },
                { label: 'Atenção (80-99%)', value: 'Atenção' },
                { label: 'Incompleto (50-79%)', value: 'Incompleto' },
                { label: 'Crítico (<50%)', value: 'Crítico' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Possui PB-ID</label>
            <MultiSelectDropdown
              value={filterHasPbId}
              onChange={setFilterHasPbId}
              placeholder="Ambos"
              options={[
                { label: 'Sim', value: 'sim' },
                { label: 'Não', value: 'nao' }
              ]}
            />
          </div>

          {/* Performance BPR */}
          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1">
              <Coins size={11} /> Performance BPR
            </label>
            <MultiSelectDropdown
              value={filterBpr}
              onChange={setFilterBpr}
              placeholder="Todos os Integrantes"
              options={[
                { label: '🔥 Performando (100% ou 75%)', value: 'performing' },
                { label: '⭐ 100% do Bônus (Meta 100%)', value: '100' },
                { label: '⚡ 75% do Bônus (Meta 90% a 99%)', value: '75' },
                { label: '✕ 0% — Inelegível (Meta < 90%)', value: '0' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Empresa</label>
            <MultiSelectDropdown
              value={filterEmpresa}
              onChange={setFilterEmpresa}
              placeholder="Todas as Empresas"
              options={[
                { label: 'Mar Brasil (MarBR)', value: 'MarBR' },
                { label: 'DZM', value: 'DZM' },
                { label: 'G2', value: 'G2' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Status</label>
            <MultiSelectDropdown
              value={filterStatus}
              onChange={setFilterStatus}
              placeholder="Todos os Status"
              options={[
                { label: 'Ativo', value: 'Ativo' },
                { label: 'Férias', value: 'Férias' },
                { label: 'Inativo', value: 'Inativo' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Regime Histórico</label>
            <MultiSelectDropdown
              value={filterVinculo}
              onChange={setFilterVinculo}
              placeholder="Todos os Regimes"
              options={
                activeScope === 'juridico_pj'
                  ? [
                      { label: 'PJ', value: 'PJ' },
                      { label: 'MEI', value: 'MEI' }
                    ]
                  : [
                      { label: 'CLT', value: 'CLT' },
                      { label: 'Estagiário', value: 'Estagiário' }
                    ]
              }
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Local de Prestação</label>
            <MultiSelectDropdown
              value={filterLocalPrestacao}
              onChange={setFilterLocalPrestacao}
              placeholder="Todos os Locais"
              options={[
                { label: 'Escritório', value: 'Escritório' },
                { label: 'Home Office', value: 'Home Office' },
                { label: 'Cliente', value: 'Cliente' },
                { label: 'Híbrido', value: 'Híbrido' }
              ]}
            />
          </div>

          {activeScope === 'juridico_pj' && (
            <div className="space-y-1.5">
              <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Regime Tributário</label>
              <MultiSelectDropdown
                value={filterRegimeTributario}
                onChange={setFilterRegimeTributario}
                placeholder="Todos os Regimes (PJ)"
                options={[
                  { label: 'MEI', value: 'MEI' },
                  { label: 'Simples Nacional', value: 'Simples Nacional' },
                  { label: 'Lucro Presumido', value: 'Lucro Presumido' },
                  { label: 'Lucro Real', value: 'Lucro Real' }
                ]}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Setor</label>
            <MultiSelectDropdown
              value={filterSetor}
              onChange={setFilterSetor}
              placeholder="Todos os Setores"
              options={setores.map(s => ({ label: s, value: s }))}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Camada</label>
            <MultiSelectDropdown
              value={filterCamada}
              onChange={setFilterCamada}
              placeholder="Todas as Camadas"
              options={[
                { label: 'Estratégico', value: 'Estratégico' },
                { label: 'Tático', value: 'Tático' },
                { label: 'Operacional', value: 'Operacional' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Grau de Maturidade</label>
            <MultiSelectDropdown
              value={filterGrau}
              onChange={setFilterGrau}
              placeholder="Todos os Graus"
              options={[
                { label: 'Iniciante', value: 'Iniciante' },
                { label: 'Intermediário', value: 'Intermediário' },
                { label: 'Avançado', value: 'Avançado' }
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Nível</label>
            <MultiSelectDropdown
              value={filterNivel}
              onChange={setFilterNivel}
              placeholder="Todos os Níveis"
              options={[
                { label: 'I', value: 'I' },
                { label: 'II', value: 'II' },
                { label: 'III', value: 'III' }
              ]}
            />
          </div>

          <div className="pt-2">
            <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-400 hover:text-slate-200">
              <input
                type="checkbox"
                checked={showInativos}
                onChange={e => setShowInativos(e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500 border-slate-700 bg-slate-800 w-4 h-4"
              />
              <span>Incluir Inativos</span>
            </label>
          </div>

          <div className="pt-4 border-t border-slate-800">
            <button
              onClick={handleClearFilters}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 border border-slate-700 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-all active:scale-95 uppercase"
            >
              <X size={13} /> Limpar Filtros
            </button>
          </div>
        </div>

        {/* Sidebar Footer with Branding */}
        {!isSidebarCollapsed && (
          <div className="p-6 border-t border-slate-800 bg-slate-950/40 text-center">
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest leading-none">Mar Brasil</p>
            <p className="text-[8px] text-slate-600 font-semibold uppercase leading-none mt-1">HR Intelligence © 2026</p>
          </div>
        )}
      </aside>

      {/* ── MOBILE SIDEBAR OVERLAY ── */}
      <AnimatePresence>
        {isMobileSidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden"
              onClick={() => setIsMobileSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed left-0 top-0 bottom-0 w-[280px] bg-slate-900 text-slate-100 z-50 p-6 flex flex-col gap-5 border-r border-slate-800 md:hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white">
                    <Users size={16} />
                  </div>
                  <div>
                    <h2 className="text-xs font-black uppercase">Filtros Cockpit</h2>
                  </div>
                </div>
                <button onClick={() => setIsMobileSidebarOpen(false)} className="text-slate-400 hover:text-white">
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto pr-1">
                {/* Search */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Busca Rápida</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={14} />
                    <input
                      value={filterSearch}
                      onChange={e => setFilterSearch(e.target.value)}
                      placeholder={activeScope === 'juridico_pj' ? 'Razão social, CNPJ, resp. legal...' : 'Nome, CPF, cargo...'}
                      className="w-full pl-9 pr-3 py-2 text-xs bg-slate-800 border border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-white placeholder-slate-500 transition-all"
                    />
                  </div>
                </div>

                {/* Relationship Nature select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Natureza PB</label>
                  <MultiSelectDropdown
                    value={filterRelationshipNature}
                    onChange={setFilterRelationshipNature}
                    placeholder="Todas as Naturezas"
                    options={
                      activeScope === 'juridico_pj'
                        ? [
                            { label: 'PJ-MEI', value: 'PJ-MEI' },
                            { label: 'PJ-Simples', value: 'PJ-Simples' }
                          ]
                        : [
                            { label: 'CLT', value: 'CLT' }
                          ]
                    }
                  />
                </div>

                {/* Level select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Nível PB</label>
                  <MultiSelectDropdown
                    value={filterLevel}
                    onChange={setFilterLevel}
                    placeholder="Todos os Níveis"
                    options={[
                      { label: 'Estratégico (E)', value: 'E' },
                      { label: 'Tático (T)', value: 'T' },
                      { label: 'Operacional (O)', value: 'O' }
                    ]}
                  />
                </div>

                {/* Quality select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Qualidade Cadastral</label>
                  <MultiSelectDropdown
                    value={filterQuality}
                    onChange={setFilterQuality}
                    placeholder="Todas as Qualidades"
                    options={[
                      { label: 'Completo (100%)', value: 'Completo' },
                      { label: 'Atenção (80-99%)', value: 'Atenção' },
                      { label: 'Incompleto (50-79%)', value: 'Incompleto' },
                      { label: 'Crítico (<50%)', value: 'Crítico' }
                    ]}
                  />
                </div>

                {/* Has PB ID select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Possui PB-ID</label>
                  <MultiSelectDropdown
                    value={filterHasPbId}
                    onChange={setFilterHasPbId}
                    placeholder="Ambos"
                    options={[
                      { label: 'Sim', value: 'sim' },
                      { label: 'Não', value: 'nao' }
                    ]}
                  />
                </div>

                {/* Performance BPR select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1">
                    <Coins size={11} /> Performance BPR
                  </label>
                  <MultiSelectDropdown
                    value={filterBpr}
                    onChange={setFilterBpr}
                    placeholder="Todos os Integrantes"
                    options={[
                      { label: '🔥 Performando (100% ou 75%)', value: 'performing' },
                      { label: '⭐ 100% do Bônus (Meta 100%)', value: '100' },
                      { label: '⚡ 75% do Bônus (Meta 90% a 99%)', value: '75' },
                      { label: '✕ 0% — Inelegível (Meta < 90%)', value: '0' }
                    ]}
                  />
                </div>

                {/* Company select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Empresa</label>
                  <MultiSelectDropdown
                    value={filterEmpresa}
                    onChange={setFilterEmpresa}
                    placeholder="Todas as Empresas"
                    options={[
                      { label: 'Mar Brasil (MarBR)', value: 'MarBR' },
                      { label: 'DZM', value: 'DZM' },
                      { label: 'G2', value: 'G2' }
                    ]}
                  />
                </div>

                {/* Status select */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Status</label>
                  <MultiSelectDropdown
                    value={filterStatus}
                    onChange={setFilterStatus}
                    placeholder="Todos os Status"
                    options={[
                      { label: 'Ativo', value: 'Ativo' },
                      { label: 'Férias', value: 'Férias' },
                      { label: 'Inativo', value: 'Inativo' }
                    ]}
                  />
                </div>

                <div className="pt-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-400 hover:text-slate-200">
                    <input
                      type="checkbox"
                      checked={showInativos}
                      onChange={e => setShowInativos(e.target.checked)}
                      className="rounded text-emerald-600 focus:ring-emerald-500 border-slate-700 bg-slate-800 w-4 h-4"
                    />
                    <span>Incluir Inativos</span>
                  </label>
                </div>

                <div className="pt-4 border-t border-slate-800">
                  <button
                    onClick={() => {
                      handleClearFilters();
                      setIsMobileSidebarOpen(false);
                    }}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2 border border-slate-700 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-all active:scale-95 uppercase"
                  >
                    <X size={13} /> Limpar Filtros
                  </button>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* ── MAIN CONTENT AREA (Scrollable) ── */}
      <main className="flex-1 overflow-y-auto flex flex-col bg-slate-50">
        
        {/* Header bar */}
        <header className="bg-white border-b border-slate-200 py-3 px-4 shrink-0 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            {/* Desktop Sidebar Toggle */}
            <button
              onClick={() => setIsSidebarCollapsed(v => !v)}
              className="hidden md:flex items-center justify-center w-8 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-700 transition-all shadow-sm active:scale-95"
              title={isSidebarCollapsed ? 'Expandir filtros' : 'Recolher filtros'}
            >
              <ChevronLeft size={15} className={`transition-transform duration-300 ${isSidebarCollapsed ? 'rotate-180' : ''}`} />
            </button>
            <Link
              href="/"
              className="flex items-center gap-1.5 p-2 px-3 rounded-xl border border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50 text-slate-600 hover:text-amber-700 transition-all shadow-sm duration-200 active:scale-95 text-xs font-bold"
            >
              <ChevronLeft size={14} />
              <span className="hidden sm:inline">Voltar ao Início</span>
            </Link>
            {/* Mobile Sidebar Toggle */}
            <button className="md:hidden p-2 text-slate-500 hover:bg-slate-100 rounded-xl" onClick={() => setIsMobileSidebarOpen(true)}>
              <Filter size={18} />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {/* Privacy toggle */}
            <button
              onClick={() => setShowValues(v => !v)}
              className={`flex items-center justify-center w-9 h-9 rounded-xl border transition-all ${
                showValues
                  ? 'border-slate-200 text-slate-400 hover:bg-slate-100'
                  : 'border-amber-300 bg-amber-50 text-amber-600 ring-2 ring-amber-100'
              }`}
              title={showValues ? 'Ocultar valores sensíveis' : 'Exibir valores sensíveis'}
            >
              {showValues ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>

            {/* Itens por Página selector */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 shadow-sm text-xs text-slate-500 font-bold shrink-0">
              <span className="text-[9px] text-slate-400 uppercase tracking-tight">Exibir:</span>
              <select
                value={itemsPerPage}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  setItemsPerPage(val);
                  setCurrentPage(1);
                }}
                className="bg-transparent border-none text-slate-700 font-extrabold focus:ring-0 p-0 text-xs cursor-pointer focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={12}>12</option>
                <option value={24}>24</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            {/* Toggle view mode Cards vs Table vs Map */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 shrink-0 shadow-inner">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all flex items-center justify-center ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-800 shadow-sm border border-slate-200'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
                title="Exibição em Cards"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all flex items-center justify-center ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-800 shadow-sm border border-slate-200'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
                title="Exibição em Tabela"
              >
                <List size={15} />
              </button>
              <button
                onClick={() => setViewMode('map')}
                className={`p-1.5 rounded-lg transition-all flex items-center justify-center ${
                  viewMode === 'map'
                    ? 'bg-white text-slate-800 shadow-sm border border-slate-200'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
                title="Mapa de Ecossistema (Órbitas & Regimes)"
              >
                <Target size={15} />
              </button>
              <button
                onClick={() => setViewMode('geomap')}
                className={`p-1.5 rounded-lg transition-all flex items-center justify-center ${
                  viewMode === 'geomap'
                    ? 'bg-white text-indigo-700 shadow-sm border border-slate-200'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
                title="Mapa Geográfico: Moradias vs. Postos de Trabalho & Rotas"
              >
                <MapPin size={15} />
              </button>
            </div>

            {/* BOTÃO ATALHO: MAPA GEOGRÁFICO & POSTOS */}
            <button
              onClick={() => setViewMode('geomap')}
              className={`flex items-center gap-1.5 px-4 py-2 border rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-sm ${
                viewMode === 'geomap'
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-md'
                  : 'border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
              }`}
              title="Visualizar Mapa Geográfico de Moradias e Postos de Trabalho"
            >
              <MapPin size={14} /> Postos &amp; Rotas
            </button>

            {/* Botão de Empréstimos Corporativos (visível tanto para CLT quanto PJ/MEI) */}
            <Link
              href="/emprestimos"
              className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase"
              title="Ir para o módulo de Empréstimos Corporativos / Operações"
            >
              <HandCoins size={14} /> Empréstimos
            </Link>

            {/* Atalho Terceirização Standalone (exclusivo CLT) */}
            {activeScope === 'rh_clt' && (
              <Link
                href="/terceirizacao"
                className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] border border-slate-300 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-md"
                title="Ir para o módulo independente de Terceirização (Exclusivo CLT)"
              >
                <Building2 size={15} /> Terceirização
              </Link>
            )}

            {/* Modo Seleção em Lote no Cockpit */}
            <button
              type="button"
              onClick={() => setIsBatchSelectionMode(prev => !prev)}
              className={`flex items-center gap-1.5 px-4 py-2 min-h-[40px] border rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-sm ${
                isBatchSelectionMode
                  ? 'border-blue-500 bg-blue-600 text-white hover:bg-blue-700'
                  : 'border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700'
              }`}
              title="Ativar checkboxes nos cards e na tabela para selecionar múltiplos colaboradores para PDF em lote"
            >
              <CheckSquare size={15} />
              <span>{isBatchSelectionMode ? `Seleção Ativa (${activeBatchSelectedIds.length})` : 'Selecionar em Lote'}</span>
            </button>

            {/* Atalho Direto: Fichas PDF em Lote */}
            <button
              type="button"
              onClick={() => handleOpenBatchModal('full')}
              className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-sm"
              title="Gerar, baixar ou imprimir fichas cadastrais completas em lote respeitando filtros e seleção"
            >
              <Printer size={15} className="text-blue-600" />
              <span>Fichas PDF (Lote)</span>
            </button>

            {/* Botão Exportar Lote PDF */}
            <button
              type="button"
              onClick={() => handleOpenBatchModal('general')}
              className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-sm"
              title="Gerar relatórios customizados de colaboradores (headcount), auditoria de custos e fichas cadastrais (PDF / Impressão)"
            >
              <FileText size={15} /> Gerar Relatórios
            </button>

            {/* BOTÃO ATALHO: BPR (BÔNUS POR PARTICIPAÇÃO NOS RESULTADOS) */}
            <button
              onClick={() => setIsBprModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 border border-amber-400/80 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-md shadow-amber-500/20 cursor-pointer"
              title="Apuração e Rateio do BPR (Bônus por Participação nos Resultados)"
            >
              <Award size={15} /> BPR (Bônus)
            </button>

            {/* PASTA DE IMPORTAÇÕES (Central Executiva de Cargas) */}
            <div className="relative">
              <button
                onClick={() => setIsImportMenuOpen(!isImportMenuOpen)}
                className="flex items-center gap-2 px-4 py-2 border border-teal-300 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black transition-all active:scale-95 shrink-0 uppercase shadow-md"
                title="Central de Importações de Planilhas e Extratos"
              >
                <FolderDown size={15} />
                <span>Central de Importações</span>
                <ChevronDown size={14} className={`transition-transform duration-200 ${isImportMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {isImportMenuOpen && (
                <>
                  {/* Backdrop para fechar menu ao clicar fora */}
                  <div className="fixed inset-0 z-40" onClick={() => setIsImportMenuOpen(false)} />
                  
                  <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-200/90 py-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-4 py-2 border-b border-slate-100 font-extrabold text-[11px] uppercase tracking-wider text-slate-400">
                      Importações de Planilhas
                    </div>
                    
                    {/* Option: Importar Planilha CLT */}
                    {activeScope === 'rh_clt' && (
                      <button
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          setIsCltImportModalOpen(true);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-emerald-700 flex items-center gap-2.5 transition-colors"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div>
                          <div className="font-extrabold">Importar Planilha CLT</div>
                          <div className="text-[10px] text-slate-400 font-normal">Holerites, Valores e Rescisões (.xlsx / .csv)</div>
                        </div>
                      </button>
                    )}

                    {/* Option: Importar Dianna (PJ) */}
                    {activeScope === 'juridico_pj' && (
                      <button
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          setIsPjImportModalOpen(true);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-teal-700 flex items-center gap-2.5 transition-colors"
                      >
                        <Building2 className="w-4 h-4 text-teal-600 shrink-0" />
                        <div>
                          <div className="font-extrabold">Importar Dianna (PJ)</div>
                          <div className="text-[10px] text-slate-400 font-normal">Fixo, Bônus, Comissões e Glosas (.xlsx)</div>
                        </div>
                      </button>
                    )}

                    {/* Option: Importar Dianna (CLT) */}
                    {activeScope === 'rh_clt' && (
                      <button
                        onClick={() => {
                          setIsImportMenuOpen(false);
                          setIsDiannaBatchModalOpen(true);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-amber-700 flex items-center gap-2.5 transition-colors"
                      >
                        <Database className="w-4 h-4 text-amber-600 shrink-0" />
                        <div>
                          <div className="font-extrabold">Importar Dianna (CLT)</div>
                          <div className="text-[10px] text-slate-400 font-normal">Base Legada e Histórico CLT Nova</div>
                        </div>
                      </button>
                    )}

                    {/* Option: Replicar Competência em Lote */}
                    <button
                      onClick={() => {
                        setIsImportMenuOpen(false);
                        setIsBatchReplicateModalOpen(true);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-teal-700 flex items-center gap-2.5 transition-colors border-t border-slate-100"
                    >
                      <Copy className="w-4 h-4 text-teal-600 shrink-0" />
                      <div>
                        <div className="font-extrabold">Replicar Competência em Lote</div>
                        <div className="text-[10px] text-slate-400 font-normal">Inserir novo mês com base no anterior</div>
                      </div>
                    </button>

                    {activeScope === 'rh_clt' && (
                      <>
                        <div className="px-4 py-2 border-t border-slate-100 font-extrabold text-[11px] uppercase tracking-wider text-slate-400 mt-1">
                          Arquivos PDF &amp; Extratos
                        </div>

                        {/* Option: Robô Auditor Bidirecional (Arquivo × Sistema) */}
                        <button
                          onClick={() => {
                            setIsImportMenuOpen(false);
                            setCltBatchInitialTab("robot_audit");
                            setIsCltBatchReconcileModalOpen(true);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-800 bg-sky-50/70 hover:bg-sky-100/70 hover:text-sky-900 flex items-center gap-2.5 transition-colors border-b border-sky-100"
                        >
                          <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                          <div>
                            <div className="font-extrabold">Robô Auditor (Arquivo × Sistema)</div>
                            <div className="text-[10px] text-sky-700 font-semibold">Leitura PDF / CSV / Excel · Bidirecional Somente-Leitura</div>
                          </div>
                        </button>

                        {/* Option: Relatório Configurável por Verbas / Benefícios */}
                        <button
                          onClick={() => {
                            setIsImportMenuOpen(false);
                            setIsVerbasReportModalOpen(true);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-emerald-50/60 hover:text-emerald-900 flex items-center gap-2.5 transition-colors border-b border-slate-100"
                        >
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                          <div>
                            <div className="font-extrabold">Relatório por Verbas / Benefícios</div>
                            <div className="text-[10px] text-slate-500 font-normal">Matriz ou Analítico (VT, VR, VA, Nível, Bônus, Folha)</div>
                          </div>
                        </button>

                        {/* Option: Conciliação CLT em Lote (Multi-PDF) */}
                        <button
                          onClick={() => {
                            setIsImportMenuOpen(false);
                            setCltBatchInitialTab("reconcile");
                            setIsCltBatchReconcileModalOpen(true);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-800 bg-emerald-50/70 hover:bg-emerald-100/70 hover:text-emerald-900 flex items-center gap-2.5 transition-colors border-b border-emerald-100"
                        >
                          <GitCompare className="w-4 h-4 text-emerald-600 shrink-0" />
                          <div>
                            <div className="font-extrabold">Conciliação CLT (Multi-PDF)</div>
                            <div className="text-[10px] text-emerald-700 font-semibold">Auditoria VT, VR, VA/Flash, Nível, Bônus &amp; Divergências</div>
                          </div>
                        </button>

                        {/* Option: Importar Folha PDF */}
                        <button
                          onClick={() => {
                            setIsImportMenuOpen(false);
                            setIsPayrollBatchModalOpen(true);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors"
                        >
                          <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                          <div>
                            <div className="font-extrabold">Importar Folha (PDF)</div>
                            <div className="text-[10px] text-slate-400 font-normal">Extrato Mensal Consolidado em Lote</div>
                          </div>
                        </button>
                      </>
                    )}

                    <div className="px-4 py-2 border-t border-slate-100 font-extrabold text-[11px] uppercase tracking-wider text-slate-400 mt-1">
                      Manutenção de Dados
                    </div>

                    {/* Option: Competências em Lista */}
                    <button
                      onClick={() => {
                        setIsImportMenuOpen(false);
                        setIsCompetenciasCostsModalOpen(true);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-emerald-700 flex items-center gap-2.5 transition-colors"
                    >
                      <Table className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div>
                        <div className="font-extrabold">Competências em Lista</div>
                        <div className="text-[10px] text-slate-400 font-normal">Visualizar, editar ou excluir histórico</div>
                      </div>
                    </button>

                    {/* Option: Limpar Histórico */}
                    <button
                      onClick={() => {
                        setIsImportMenuOpen(false);
                        setIsClearCostHistoryModalOpen(true);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-bold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 transition-colors"
                    >
                      <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
                      <div>
                        <div className="font-extrabold">Limpar Histórico</div>
                        <div className="text-[10px] text-rose-400 font-normal">Excluir lançamentos por período</div>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Create new employee/contractor button */}
            <button
              onClick={handleCreateEmployeeClick}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md transition-all active:scale-95 shrink-0 uppercase"
            >
              <Plus size={14} /> {activeScope === 'juridico_pj' ? 'Novo PJ' : 'Adicionar'}
            </button>
          </div>
        </header>

        {/* Content Body */}
        <div className="p-4 sm:p-6 max-w-[1400px] w-full mx-auto space-y-6 flex-1">
          
          {/* Barra de Submenu / Alternância de Escopo RH x Jurídico */}
          <PeopleDomainSubmenuBar
            activeScope={activeScope}
            policy={scopePolicy}
            counts={submenuCounts}
            onSelectScope={handleSelectDomainScope}
            onReturnToMenu={() => handleSelectDomainScope(null)}
          />

          {/* Error notifications */}
          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-center gap-3 text-red-700 animate-in fade-in duration-200 shadow-sm">
              <AlertCircle size={20} className="shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider">{error}</span>
              <button 
                onClick={fetchData}
                className="ml-auto text-[10px] font-black uppercase underline hover:no-underline bg-white border border-red-200 rounded-lg px-3 py-1 text-red-600 hover:bg-red-50"
              >
                Recarregar
              </button>
            </div>
          )}

          {/* Banner Indicador de Base Filtrada */}
          {hasActiveFilters && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 px-4 flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center gap-2">
                <span className="text-xs text-amber-800 font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <Filter size={14} className="animate-pulse" />
                  Visualização Filtrada (Base Filtrada)
                </span>
                <span className="text-[10px] font-medium text-amber-600">
                  Os KPIs abaixo estão refletindo apenas os critérios de filtros ativos.
                </span>
              </div>
              <button 
                onClick={handleClearFilters}
                className="text-[10px] font-black text-amber-700 bg-white border border-amber-200 hover:bg-amber-100 hover:border-amber-300 rounded-xl px-4 py-1.5 uppercase transition-all active:scale-95 shadow-sm"
              >
                Limpar Todos os Filtros
              </button>
            </div>
          )}

          {/* ── Domain-Segregated Cockpit KPI Cards (RH vs. Jurídico) ── */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {activeScope === 'rh_clt' ? (
              <>
                <PeopleKpiCard
                  title="Quadro Interno (RH)"
                  value={cockpitKpis.totalCount}
                  icon={<Users size={20} />}
                  color="slate"
                  onClick={() => { setActiveKpiMode('headcount_clt'); setIsKpiDrawerOpen(true); }}
                  sub="Empregados CLT e Estagiários ativos"
                  breakdown={[
                    { label: "CLT", value: String(cockpitKpis.onlyCltCount) },
                    { label: "Estágio", value: String(cockpitKpis.estagioCount) },
                  ]}
                />
                <PeopleKpiCard
                  title="Custo Mensal CLT/Est."
                  value={showValues ? formatCurrency(cockpitKpis.cltCostTotal) : '••••••'}
                  icon={<Coins size={20} />}
                  color="emerald"
                  onClick={() => { setActiveKpiMode('payroll_clt'); setIsKpiDrawerOpen(true); }}
                  sub="Soma das remunerações e bolsas ativas"
                  breakdown={[
                    { label: "Fixo", value: showValues ? formatCurrency(cockpitKpis.cltCostFixed) : '••••' },
                    { label: "Bônus / Variável", value: showValues ? formatCurrency(cockpitKpis.cltCostBonus) : '••••' },
                  ]}
                />
                <PeopleKpiCard
                  title="Saldo Consignado"
                  value={showValues ? formatCurrency(cockpitKpis.totalLoansDebt) : '••••••'}
                  icon={<HandCoins size={20} />}
                  color="slate"
                  onClick={() => { setActiveKpiMode('loans'); setIsKpiDrawerOpen(true); }}
                  sub="Capital ativo em empréstimos internos"
                />
                <PeopleKpiCard
                  title="Camada"
                  value={cockpitKpis.totalCamadasCount}
                  icon={<Target size={20} />}
                  color="blue"
                  onClick={() => { setActiveKpiMode('strategic'); setIsKpiDrawerOpen(true); }}
                  sub="Estrutura de Camadas (E, T, O)"
                  breakdown={[
                    { label: "Estratégico (E)", value: String(cockpitKpis.camadaECount) },
                    { label: "Tático (T)", value: String(cockpitKpis.camadaTCount) },
                    { label: "Operacional (O)", value: String(cockpitKpis.camadaOCount) },
                  ]}
                />
                <PeopleKpiCard
                  title="Saúde Crítica"
                  value={cockpitKpis.criticalHealthCount}
                  icon={<HeartPulse size={20} />}
                  color="red"
                  onClick={() => { setActiveKpiMode('health'); setIsKpiDrawerOpen(true); }}
                  sub="Cadastros com qualidade Crítica (<50%)"
                />
                <PeopleKpiCard
                  title="Alertas Auditoria"
                  value={cockpitKpis.totalAuditIssues}
                  icon={<AlertCircle size={20} />}
                  color={cockpitKpis.totalAuditIssues > 0 ? "rose" : "emerald"}
                  onClick={() => { setActiveKpiMode('audit'); setIsKpiDrawerOpen(true); }}
                  sub="Erros de datas/regime de trabalho"
                />
                <PeopleKpiCard
                  title="Sem PB-ID"
                  value={cockpitKpis.noPbIdCount}
                  icon={<ShieldAlert size={20} />}
                  color="amber"
                  onClick={() => { setActiveKpiMode('nopbid'); setIsKpiDrawerOpen(true); }}
                  sub="Cadastros sem ID Diana PB associado"
                />
              </>
            ) : (
              <>
                <PeopleKpiCard
                  title="Empresas Contratadas (PJ)"
                  value={cockpitKpis.pjCount}
                  icon={<Landmark size={20} />}
                  color="teal"
                  onClick={() => { setActiveKpiMode('headcount_pj'); setIsKpiDrawerOpen(true); }}
                  sub="CNPJs contratados ativos no escopo"
                  breakdown={[
                    { label: "MEI", value: String(cockpitKpis.meiCount) },
                    { label: "Demais PJ", value: String(cockpitKpis.otherPjCount) },
                  ]}
                />
                <PeopleKpiCard
                  title="Honorários PJ (Mensal)"
                  value={showValues ? formatCurrency(cockpitKpis.pjCostTotal) : '••••••'}
                  icon={<Coins size={20} />}
                  color="amber"
                  onClick={() => { setActiveKpiMode('payroll_pj'); setIsKpiDrawerOpen(true); }}
                  sub="Soma dos contratos PJ/MEI ativos"
                  breakdown={[
                    { label: "Fixo", value: showValues ? formatCurrency(cockpitKpis.pjCostFixed) : '••••' },
                    { label: "Bônus / Variável", value: showValues ? formatCurrency(cockpitKpis.pjCostBonus) : '••••' },
                  ]}
                />
                <PeopleKpiCard
                  title="Saldo Empréstimos"
                  value={showValues ? formatCurrency(cockpitKpis.totalLoansDebt) : '••••••'}
                  icon={<HandCoins size={20} />}
                  color="slate"
                  onClick={() => { setActiveKpiMode('loans'); setIsKpiDrawerOpen(true); }}
                  sub="Capital ativo em operações no escopo PJ"
                />
                <PeopleKpiCard
                  title="Aditivos ZapSign"
                  value={insightCounts.aditivoPendente}
                  icon={<Clock size={20} />}
                  color={insightCounts.aditivoOverdue > 0 ? "amber" : "emerald"}
                  onClick={() => setFilterInsight(filterInsight === 'aditivo_pendente' ? null : 'aditivo_pendente')}
                  isActive={filterInsight === 'aditivo_pendente'}
                  sub={insightCounts.aditivoOverdue > 0 ? `${insightCounts.aditivoOverdue} com SLA > 5d` : "Pendentes de assinatura"}
                />
                <PeopleKpiCard
                  title="Camada"
                  value={cockpitKpis.totalCamadasCount}
                  icon={<Target size={20} />}
                  color="slate"
                  onClick={() => { setActiveKpiMode('strategic'); setIsKpiDrawerOpen(true); }}
                  sub="Estrutura de Camadas (E, T, O)"
                  breakdown={[
                    { label: "Estratégico (E)", value: String(cockpitKpis.camadaECount) },
                    { label: "Tático (T)", value: String(cockpitKpis.camadaTCount) },
                    { label: "Operacional (O)", value: String(cockpitKpis.camadaOCount) },
                  ]}
                />
                <PeopleKpiCard
                  title="Saúde Crítica"
                  value={cockpitKpis.criticalHealthCount}
                  icon={<HeartPulse size={20} />}
                  color="red"
                  onClick={() => { setActiveKpiMode('health'); setIsKpiDrawerOpen(true); }}
                  sub="Cadastros com qualidade Crítica (<50%)"
                />
                <PeopleKpiCard
                  title="Alertas Auditoria"
                  value={cockpitKpis.totalAuditIssues}
                  icon={<AlertCircle size={20} />}
                  color={cockpitKpis.totalAuditIssues > 0 ? "rose" : "emerald"}
                  onClick={() => { setActiveKpiMode('audit'); setIsKpiDrawerOpen(true); }}
                  sub="Erros de datas/regime contratual"
                />
                <PeopleKpiCard
                  title="Sem PB-ID"
                  value={cockpitKpis.noPbIdCount}
                  icon={<ShieldAlert size={20} />}
                  color="amber"
                  onClick={() => { setActiveKpiMode('nopbid'); setIsKpiDrawerOpen(true); }}
                  sub="Contratos sem ID Diana PB associado"
                />
              </>
            )}
          </div>

          {/* 💰 Custos Históricos — Expansível */}
          <div className="mt-6">
            {/* Banner Toggle + Ação Lista */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                onClick={() => setIsCostSectionOpen(v => !v)}
                className="flex-1 flex items-center justify-between px-5 py-4 rounded-2xl bg-white border border-slate-200 hover:border-emerald-300 hover:shadow-md transition-all shadow-sm group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-100 text-emerald-600 shrink-0">
                    <BarChart3 size={18} />
                  </div>
                  <div className="text-left">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-black text-slate-400 uppercase tracking-wider">Custos Históricos</p>
                      {(inactiveInFilteredCount > 0 || showInativos || filterStatus.includes('Inativo')) ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">
                          Inclui {inactiveInFilteredCount} encerrado{inactiveInFilteredCount !== 1 ? 's' : ''}/inativo{inactiveInFilteredCount !== 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Somente Ativos
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-slate-700 mt-0.5">
                      {historicalCostsSummary.recordCount} contratado{historicalCostsSummary.recordCount !== 1 ? 's' : ''} filtrado{historicalCostsSummary.recordCount !== 1 ? 's' : ''}
                    </p>
                  </div>
                  {!isCostSectionOpen && showValues && (
                    <span className="ml-2 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                      Total: {formatCurrency(historicalCostsSummary.totalGeral)}
                    </span>
                  )}
                </div>
                <ChevronDown
                  size={18}
                  className={`text-slate-400 transition-transform duration-300 group-hover:text-emerald-600 ${
                    isCostSectionOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {activeScope === 'rh_clt' && (
                <div
                  className="inline-flex items-center p-1 rounded-2xl bg-slate-100 border border-slate-200 shadow-sm shrink-0"
                  role="group"
                  aria-label="Incluir repasses a terceiros e FGTS no custo histórico CLT"
                >
                  <button
                    type="button"
                    onClick={() => setIncludeCltThirdPartyAndFgts(true)}
                    className={`min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                      includeCltThirdPartyAndFgts
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                    }`}
                    title="Custo Empresa: mantém INSS, IRRF, Consignado, Pensão + FGTS e abate apenas VT 6%, Faltas e Desc. Benefícios."
                  >
                    Com Repasses + FGTS
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeCltThirdPartyAndFgts(false)}
                    className={`min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                      !includeCltThirdPartyAndFgts
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                    }`}
                    title="Visão Líquido Folha: subtrai todos os descontos e não soma FGTS."
                  >
                    Sem Repasses / FGTS
                  </button>
                </div>
              )}

              <button
                onClick={() => setIsCompetenciasCostsModalOpen(true)}
                className="flex items-center justify-center gap-2 px-5 py-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-slate-800 hover:border-slate-700 shadow-sm transition-all text-xs font-black uppercase tracking-wider shrink-0 active:scale-98"
                title="Visualizar histórico de competências em lista com opções de editar e excluir"
              >
                <Table size={16} className="text-emerald-400" />
                <span>Ver Competências em Lista</span>
              </button>
            </div>

            {isCostSectionOpen && activeScope === 'rh_clt' && (historicalCostsSummary.totalRetidosTerceirosComFgts > 0 || historicalCostsSummary.totalAbatimentosCusto > 0) && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-bold tabular-nums">
                    Bloco 1 — Retidos p/ Terceiros + FGTS: {showValues ? formatCurrency(historicalCostsSummary.totalRetidosTerceirosComFgts) : '••••••'}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 font-bold tabular-nums">
                    Bloco 2 — Abatimentos Reais de Custo (VT 6% / Faltas / Desc. Benef.): −{showValues ? formatCurrency(historicalCostsSummary.totalAbatimentosCusto) : '••••••'}
                  </span>
                </div>
                <span className="font-semibold text-slate-500">
                  Visão: {includeCltThirdPartyAndFgts ? 'Com Repasses + FGTS (Custo Empresa)' : 'Sem Repasses / FGTS (Líquido Folha)'}
                </span>
              </div>
            )}

            {isCostSectionOpen && (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">

                {/* Card: Fixo */}
                <div
                  onClick={() => setCostDetailMode('fixo')}
                  className="flex flex-col gap-3 p-5 rounded-2xl border border-blue-100 bg-blue-50 cursor-pointer hover:-translate-y-1 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-blue-100 text-blue-600 shrink-0">
                      <DollarSign size={20} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Valor Contrato</p>
                  </div>
                  <p className="text-2xl font-black leading-tight text-blue-700">
                    {showValues ? formatCurrency(historicalCostsSummary.totalFixo) : '••••••'}
                  </p>
                  <p className="text-[11px] text-slate-500">Média: {showValues ? formatCurrency(historicalCostsSummary.avgFixo) : '•••'}</p>
                </div>

                {/* Card: HE & Noturno */}
                <div
                  onClick={() => setCostDetailMode('extras')}
                  className="flex flex-col gap-3 p-5 rounded-2xl border border-amber-100 bg-amber-50 cursor-pointer hover:-translate-y-1 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-amber-100 text-amber-600 shrink-0">
                      <Zap size={20} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">HE & Noturno</p>
                  </div>
                  <p className="text-2xl font-black leading-tight text-amber-700">
                    {showValues ? formatCurrency(historicalCostsSummary.totalExtras) : '••••••'}
                  </p>
                  <p className="text-[11px] text-slate-500">Média: {showValues ? formatCurrency(historicalCostsSummary.avgExtras) : '•••'}</p>
                </div>

                {/* Card: Bônus & Comissões */}
                <div
                  onClick={() => setCostDetailMode('bonus')}
                  className="flex flex-col gap-3 p-5 rounded-2xl border border-emerald-100 bg-emerald-50 cursor-pointer hover:-translate-y-1 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-emerald-100 text-emerald-600 shrink-0">
                      <TrendingUp size={20} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Bônus & Comissões</p>
                  </div>
                  <p className="text-2xl font-black leading-tight text-emerald-700">
                    {showValues ? formatCurrency(historicalCostsSummary.totalBonus) : '••••••'}
                  </p>
                  <p className="text-[11px] text-slate-500">Média: {showValues ? formatCurrency(historicalCostsSummary.avgBonus) : '•••'}</p>
                </div>

                {/* Card: Benefícios */}
                <div
                  onClick={() => setCostDetailMode('beneficios')}
                  className="flex flex-col gap-3 p-5 rounded-2xl border border-cyan-100 bg-cyan-50 cursor-pointer hover:-translate-y-1 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-cyan-100 text-cyan-600 shrink-0">
                      <Wifi size={20} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Benefícios</p>
                  </div>
                  <p className="text-2xl font-black leading-tight text-cyan-700">
                    {showValues ? formatCurrency(historicalCostsSummary.totalBeneficios) : '••••••'}
                  </p>
                  <p className="text-[11px] text-slate-500">Média: {showValues ? formatCurrency(historicalCostsSummary.avgBeneficios) : '•••'}</p>
                </div>

                {/* Card: 13º & Férias */}
                <div
                  onClick={() => setCostDetailMode('decimo_ferias')}
                  className="flex flex-col gap-3 p-5 rounded-2xl border border-indigo-100 bg-indigo-50 cursor-pointer hover:-translate-y-1 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-indigo-100 text-indigo-600 shrink-0">
                      <Coins size={20} />
                    </div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">13º & Férias</p>
                  </div>
                  <p className="text-2xl font-black leading-tight text-indigo-700">
                    {showValues ? formatCurrency(historicalCostsSummary.totalDecimoFerias) : '••••••'}
                  </p>
                  <p className="text-[11px] text-slate-500">Média: {showValues ? formatCurrency(historicalCostsSummary.avgDecimoFerias) : '•••'}</p>
                </div>

                {/* Card: Total Geral */}
                <div
                  onClick={() => setCostDetailMode('total')}
                  className="flex flex-col gap-3 p-5 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 cursor-pointer hover:-translate-y-1 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-emerald-200 text-emerald-700 shrink-0">
                      <Wallet size={20} />
                    </div>
                    <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">
                      {activeScope === 'rh_clt'
                        ? (includeCltThirdPartyAndFgts ? 'Total Geral (c/ Rep+FGTS)' : 'Total Geral (Líquido)')
                        : 'Total Geral'}
                    </p>
                  </div>
                  <p className="text-2xl font-black leading-tight text-emerald-700">
                    {showValues ? formatCurrency(historicalCostsSummary.totalGeral) : '••••••'}
                  </p>
                  <p className="text-[11px] text-slate-500">Média: {showValues ? formatCurrency(historicalCostsSummary.avgGeral) : '•••'}</p>
                </div>
              </div>
            )}
          </div>

          {/* 📄 Modal Auditoria de Custos */}
          {costDetailMode && (
            <div
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 md:p-6"
              onClick={() => setCostDetailMode(null)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 15 }}
                transition={{ type: 'spring', damping: 30, stiffness: 240 }}
                className="w-full max-w-2xl h-[80vh] bg-slate-900 text-slate-100 flex flex-col border border-slate-800 shadow-2xl rounded-2xl overflow-hidden"
                onClick={e => e.stopPropagation()}
              >
                {/* Modal Header */}
                {(() => {
                  const modeLabels: Record<string, { title: string; icon: ReactNode; color: string }> = {
                    fixo:          { title: 'Valor Contrato (Fixo) por Contratado',         icon: <DollarSign size={20} />, color: 'text-blue-400' },
                    extras:        { title: 'Horas Extras & Adic. Noturno por Contratado', icon: <Zap size={20} />,        color: 'text-amber-400' },
                    bonus:         { title: 'Bônus & Comissões por Contratado',            icon: <TrendingUp size={20} />, color: 'text-emerald-400' },
                    beneficios:    { title: 'Benefícios & Conectividade por Contratado',   icon: <Wifi size={20} />,       color: 'text-cyan-400' },
                    decimo_ferias: { title: '13º, Férias & Rescisão por Contratado',         icon: <Coins size={20} />,      color: 'text-indigo-400' },
                    total:         { title: 'Total Geral Desembolsado por Contratado',     icon: <Wallet size={20} />,     color: 'text-emerald-400' },
                  };
                  const { title: modalTitle, icon: modalIcon, color: modalColor } = modeLabels[costDetailMode] || modeLabels['total'];

                  // Group by employee_id via PeopleHRService.computeCostStats (O(1) lookup)
                  const costByEmployee = filteredEmployees.map(emp => {
                    const empCosts = monthlyCostsByEmployeeMap.get(emp.id) || [];
                    const stats = PeopleHRService.computeCostStats(empCosts);
                    const totalFixoEmp       = stats?.fixedTotal || 0;
                    const totalExtrasEmp     = (stats?.horaExtraTotal || 0) + (stats?.adicionalNotTotal || 0);
                    const totalBonusEmp      = (stats?.bonusTotal || 0) + (stats?.commissionTotal || 0) + (stats?.incentivosTotal || 0);
                    const totalBeneficiosEmp = (stats?.beneficiosTotal || 0) + (emp.remuneration_connectivity || 0);
                    const totalDecimoEmp     = (stats?.decimoTerceiroTotal || 0) + (stats?.feriasTotal || 0) + (stats?.rescisaoTotal || 0);
                    const totalGeralEmp      = empCosts.reduce((sum, c) => {
                      const isCLT = c.vinculo_tipo === 'CLT' || emp.linkType === 'CLT';
                      const fin = calculateRowFinancials(c, isCLT);
                      return sum + (isCLT ? resolveCltCostTotal(fin, includeCltThirdPartyAndFgts) : fin.realTotal);
                    }, 0);

                    const value = costDetailMode === 'fixo'          ? totalFixoEmp
                                : costDetailMode === 'extras'        ? totalExtrasEmp
                                : costDetailMode === 'bonus'         ? totalBonusEmp
                                : costDetailMode === 'beneficios'    ? totalBeneficiosEmp
                                : costDetailMode === 'decimo_ferias' ? totalDecimoEmp
                                : totalGeralEmp;

                    return { emp, value, totalGeralEmp, months: empCosts.length };
                  }).filter(r => r.value > 0).sort((a, b) => b.value - a.value);

                  const grandTotal = costByEmployee.reduce((s, r) => s + r.value, 0);

                  return (
                    <>
                      <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/20 shrink-0">
                        <div className="flex items-center gap-4">
                          <div className={`w-12 h-12 rounded-xl bg-slate-800 flex items-center justify-center border border-slate-700 ${modalColor}`}>
                            {modalIcon}
                          </div>
                          <div>
                            <h2 className="text-sm font-black tracking-widest uppercase text-slate-100">{modalTitle}</h2>
                            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                              {costByEmployee.length} contratado{costByEmployee.length !== 1 ? 's' : ''} com lançamentos &bull; Total: {showValues ? formatCurrency(grandTotal) : '••••••'}
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={() => setCostDetailMode(null)}
                          className="w-9 h-9 rounded-xl border border-slate-800 bg-slate-900/50 flex items-center justify-center text-slate-400 hover:text-white hover:border-slate-700 hover:bg-slate-800 transition-all"
                        >
                          <X size={16} />
                        </button>
                      </div>

                      <div className="flex-1 overflow-y-auto">
                        {costByEmployee.length === 0 ? (
                          <div className="flex flex-col items-center justify-center h-full gap-4 text-slate-500">
                            <BarChart3 size={40} className="opacity-30" />
                            <p className="text-sm font-bold uppercase tracking-wider">Nenhum lançamento encontrado</p>
                          </div>
                        ) : (
                          <table className="w-full text-sm">
                            <thead className="sticky top-0 bg-slate-950 z-10">
                              <tr className="text-left border-b border-slate-800">
                                <th className="px-6 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400">#</th>
                                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Contratado</th>
                                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400 text-right">Total Acumulado</th>
                                <th className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400 text-right">% do Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {costByEmployee.map((row, idx) => (
                                <tr key={row.emp.id} className="border-b border-slate-800/50 hover:bg-slate-800/30 transition-colors">
                                  <td className="px-6 py-3 text-slate-500 text-xs font-bold align-top">{idx + 1}</td>
                                  <td className="px-4 py-3 align-top">
                                    <p className="font-bold text-slate-100 text-sm">{row.emp.name}</p>
                                    <p className="text-[10px] text-slate-500">{row.emp.job_role || row.emp.linkType}</p>
                                  </td>
                                  <td className="px-4 py-3 text-right align-top">
                                    <span className={`font-black tabular-nums ${modalColor}`}>
                                      {showValues ? formatCurrency(row.value) : '••••••'}
                                    </span>
                                    {row.months > 0 && (
                                      <p className="text-[10px] text-slate-500 mt-0.5">
                                        Média: {showValues ? formatCurrency(row.value / row.months) : '•••'}/mês
                                        <span className="ml-1 text-slate-600">· {row.months}mês{row.months !== 1 ? 'es' : ''}</span>
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 text-right align-top">
                                    <div className="flex flex-col items-end gap-1">
                                      <span className="text-xs font-bold text-slate-300">
                                        {grandTotal > 0 ? ((row.value / grandTotal) * 100).toFixed(1) : '0.0'}%
                                      </span>
                                      <div className="w-20 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                        <div
                                           className={`h-full rounded-full ${modalColor.replace('text-', 'bg-')}`}
                                           style={{ width: `${grandTotal > 0 ? (row.value / grandTotal) * 100 : 0}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                             </tbody>
                             <tfoot>
                               <tr className="border-t-2 border-slate-700 bg-slate-950/40">
                                <td colSpan={2} className="px-6 py-3 text-xs font-black uppercase tracking-widest text-slate-300">Total Acumulado</td>
                                <td className="px-4 py-3 text-right">
                                  <span className={`text-base font-black tabular-nums ${modalColor}`}>
                                    {showValues ? formatCurrency(grandTotal) : '••••••'}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-right text-xs font-bold text-slate-400">100%</td>
                              </tr>
                              <tr className="bg-slate-950/20">
                                <td colSpan={2} className="px-6 py-3 text-[10px] font-black uppercase tracking-widest text-slate-500">
                                  Média por contratado / mês
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <span className="text-sm font-bold tabular-nums text-slate-400">
                                    {showValues && costByEmployee.length > 0 ? (() => {
                                      const totalMonths = costByEmployee.reduce((s, r) => s + (r.months || 1), 0);
                                      return formatCurrency(grandTotal / (totalMonths || costByEmployee.length));
                                    })() : '••••••'}
                                  </span>
                                  <p className="text-[10px] text-slate-600 mt-0.5">
                                    {costByEmployee.length} contrat. · {costByEmployee.reduce((s, r) => s + r.months, 0)} meses no total
                                  </p>
                                </td>
                                <td className="px-4 py-3 text-[10px] text-slate-500">
                                  Média geral
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        )}
                      </div>
                    </>
                  );
                })()}
              </motion.div>
            </div>
          )}

          {/* 🌟 Alertas & Filtros de Insights 🌟 */}
          <div className="mt-8 flex flex-col gap-4">
             <div className="flex items-center justify-between gap-4">
               <div className="flex items-center gap-2">
                 <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                   <Target size={18} className="text-teal-700"/> Monitoramento de Contratos
                 </h3>
                 {filterInsight && (
                   <button onClick={() => setFilterInsight(null)} className="ml-2 text-[10px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-3 py-1 rounded-full hover:bg-slate-200 hover:text-slate-800 transition-colors uppercase">
                     Limpar Filtro
                   </button>
                 )}
               </div>

                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex flex-col">
                     <label className="text-[9px] font-bold text-slate-500 uppercase mb-0.5">Janela R$ Base</label>
                     <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 shadow-sm">
                       <input
                         type="number"
                         min={1}
                         value={noRaiseMonths}
                         onChange={e => setNoRaiseMonths(Math.max(1, parseInt(e.target.value) || 1))}
                         className="w-10 bg-transparent text-xs font-black outline-none text-slate-800 dark:text-slate-200"
                       />
                       <span className="text-[9px] font-bold text-slate-400 uppercase">Meses</span>
                     </div>
                  </div>
                  <div className="flex flex-col">
                     <label className="text-[9px] font-bold text-slate-500 uppercase mb-0.5">Janela Camada</label>
                     <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 shadow-sm">
                       <input
                         type="number"
                         min={1}
                         value={noPromoMonths}
                         onChange={e => setNoPromoMonths(Math.max(1, parseInt(e.target.value) || 1))}
                         className="w-10 bg-transparent text-xs font-black outline-none text-slate-800 dark:text-slate-200"
                       />
                       <span className="text-[9px] font-bold text-slate-400 uppercase">Meses</span>
                     </div>
                  </div>
                  <div className="flex flex-col">
                     <label className="text-[9px] font-bold text-slate-500 uppercase mb-0.5">Janela Grau</label>
                     <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 shadow-sm">
                       <input
                         type="number"
                         min={1}
                         value={noGradeMonths}
                         onChange={e => setNoGradeMonths(Math.max(1, parseInt(e.target.value) || 1))}
                         className="w-10 bg-transparent text-xs font-black outline-none text-slate-800 dark:text-slate-200"
                       />
                       <span className="text-[9px] font-bold text-slate-400 uppercase">Meses</span>
                     </div>
                  </div>
                  <div className="flex flex-col">
                     <label className="text-[9px] font-bold text-slate-500 uppercase mb-0.5">Janela Nível</label>
                     <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 shadow-sm">
                       <input
                         type="number"
                         min={1}
                         value={noNivelMonths}
                         onChange={e => setNoNivelMonths(Math.max(1, parseInt(e.target.value) || 1))}
                         className="w-10 bg-transparent text-xs font-black outline-none text-slate-800 dark:text-slate-200"
                       />
                       <span className="text-[9px] font-bold text-slate-400 uppercase">Meses</span>
                     </div>
                  </div>
                </div>
             </div>

             <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 mt-2">
               {activeScope === 'juridico_pj' && (
                 <>
                   <PeopleKpiCard
                     title="Aditivos ZapSign"
                     value={insightCounts.aditivoPendente}
                     icon={<Clock size={20} />}
                     color={insightCounts.aditivoOverdue > 0 ? "amber" : "emerald"}
                     onClick={() => setFilterInsight(filterInsight === 'aditivo_pendente' ? null : 'aditivo_pendente')}
                     isActive={filterInsight === 'aditivo_pendente'}
                     sub={insightCounts.aditivoOverdue > 0 ? `${insightCounts.aditivoOverdue} com SLA > 5d` : "Pendentes de assinatura"}
                   />
                   <PeopleKpiCard
                     title="Glosa na NF"
                     value={insightCounts.glosa}
                     icon={<AlertCircle size={20} />}
                     color="amber"
                     onClick={() => setFilterInsight(filterInsight === 'glosa' ? null : 'glosa')}
                     isActive={filterInsight === 'glosa'}
                     sub="Divergência ou Punição"
                   />
                 </>
               )}
               <PeopleKpiCard
                 title="Com Empréstimo"
                 value={insightCounts.emprestimo}
                 icon={<Coins size={20} />}
                 color="blue"
                 onClick={() => setFilterInsight(filterInsight === 'emprestimo' ? null : 'emprestimo')}
                 isActive={filterInsight === 'emprestimo'}
                 sub="Saldo devedor ativo"
               />
               <PeopleKpiCard
                 title="Mesmo R$ Base"
                 value={insightCounts.aumento}
                 icon={<UserCog size={20} />}
                 color="rose"
                 onClick={() => setFilterInsight(filterInsight === 'aumento' ? null : 'aumento')}
                 isActive={filterInsight === 'aumento'}
                 sub={`Há mais de ${noRaiseMonths} meses`}
               />
               <PeopleKpiCard
                 title="Mesma Camada"
                 value={insightCounts.promocao}
                 icon={<Target size={20} />}
                 color="blue"
                 onClick={() => setFilterInsight(filterInsight === 'promocao' ? null : 'promocao')}
                 isActive={filterInsight === 'promocao'}
                 sub={`Há mais de ${noPromoMonths} meses`}
               />
               <PeopleKpiCard
                 title="Mesmo Grau"
                 value={insightCounts.grau}
                 icon={<Award size={20} />}
                 color="emerald"
                 onClick={() => setFilterInsight(filterInsight === 'grau' ? null : 'grau')}
                 isActive={filterInsight === 'grau'}
                 sub={`Há mais de ${noGradeMonths} meses`}
               />
               <PeopleKpiCard
                 title="Mesmo Nível"
                 value={insightCounts.nivel}
                 icon={<Award size={20} />}
                 color="teal"
                 onClick={() => setFilterInsight(filterInsight === 'nivel' ? null : 'nivel')}
                 isActive={filterInsight === 'nivel'}
                 sub={`Há mais de ${noNivelMonths} meses`}
               />
             </div>
          </div>

          {/* ⚡ Painel Executivo de Cobrança Rápida via WhatsApp (Ativo ao filtrar Aditivos ZapSign) */}
          {filterInsight === 'aditivo_pendente' && (
            <div className="mt-6 p-4 sm:p-5 bg-gradient-to-r from-amber-50 via-white to-emerald-50/40 border border-amber-200 rounded-2xl shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/60 pb-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Clock size={20} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900">
                        Central de Cobrança de Assinaturas — Termos Aditivos PJ (ZapSign)
                      </h4>
                      <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                        SLA 5 Dias
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Dispare um lembrete padronizado no WhatsApp em 1 clique para o representante legal concluir a assinatura eletrônica ou abra o prontuário para anexar o PDF assinado.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFilterInsight(null)}
                  className="self-start sm:self-center px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-2xs"
                >
                  <X size={13} /> Fechar Filtro
                </button>
              </div>

              {filteredEmployees.length === 0 ? (
                <div className="py-4 text-center text-xs font-semibold text-emerald-700 bg-emerald-50/60 rounded-xl border border-emerald-200">
                  🎉 Excelente! Nenhum prestador PJ possui Termo Aditivo pendente de assinatura no ZapSign no momento.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredEmployees.map((emp) => {
                    const sla = PjAdditiveService.checkPendingAdditiveSla(emp.links_aditivos);
                    const waUrl = PjAdditiveService.buildZapSignReminderWhatsAppUrl(emp, sla);
                    const displayName = emp.corporate_name || emp.name;
                    return (
                      <div
                        key={`pending-sla-${emp.id}`}
                        className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                          sla.isOverdue
                            ? 'bg-amber-50/90 border-amber-300'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-900 truncate">{displayName}</span>
                            <span className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-full ${
                              sla.isOverdue ? 'bg-amber-600 text-white' : 'bg-blue-100 text-blue-800'
                            }`}>
                              {sla.isOverdue ? `⚠️ SLA Estourado (${sla.daysElapsed}d)` : `Em Assinatura (${sla.daysElapsed}d)`}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            Rep.: {emp.responsible_name || emp.name} • {emp.company || 'MarBR'} • Tel.: {emp.phone_professional || emp.phone || 'Não informado'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
                              title="Abrir WhatsApp com mensagem padronizada de cobrança do aditivo"
                            >
                              <Phone size={12} />
                              <span>Lembrete WhatsApp</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(PjAdditiveService.buildZapSignReminderText(emp, sla));
                                alert('Texto do lembrete copiado para a área de transferência!');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
                              title="Sem telefone cadastrado — clique para copiar a mensagem de lembrete"
                            >
                              <Copy size={12} />
                              <span>Copiar Lembrete</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleEmployeeClick(emp.id, 'pessoal')}
                            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold transition-all"
                            title="Abrir prontuário para anexar o aditivo assinado"
                          >
                            Ficha
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── Barra Executiva de Seleção Múltipla em Lote ── */}
          {isBatchSelectionMode && (
            <div className="mt-6 bg-slate-900 text-white rounded-2xl p-4 shadow-lg border border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30 text-[11px] font-black uppercase">
                    <CheckSquare size={13} /> Seleção em Lote
                  </span>
                  <span className="text-sm font-black text-white">
                    {activeBatchSelectedIds.length} selecionado(s) no filtro atual
                  </span>
                  <span className="text-xs text-slate-400 font-bold">
                    ({filteredEmployees.length} registros visíveis)
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">
                  Toque nos cards ou marque as linhas da tabela para incluir/remover colaboradores antes de emitir os PDFs.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllFilteredBatch}
                  disabled={filteredEmployees.length === 0}
                  className="px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-100 disabled:opacity-40 transition-all"
                >
                  Marcar todos do filtro ({filteredEmployees.length})
                </button>
                <button
                  type="button"
                  onClick={handleClearBatchSelection}
                  disabled={activeBatchSelectedIds.length === 0}
                  className="px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-300 disabled:opacity-40 transition-all"
                >
                  Limpar seleção
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenBatchModal('full')}
                  disabled={filteredEmployees.length === 0}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black uppercase flex items-center gap-1.5 shadow-md disabled:opacity-40 transition-all"
                >
                  <Printer size={14} />
                  <span>Gerar Fichas PDF ({activeBatchSelectedIds.length > 0 ? activeBatchSelectedIds.length : filteredEmployees.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenBatchModal('general')}
                  disabled={filteredEmployees.length === 0}
                  className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase flex items-center gap-1.5 shadow-md disabled:opacity-40 transition-all"
                >
                  <FileText size={14} />
                  <span>Relatório Geral ({activeBatchSelectedIds.length > 0 ? activeBatchSelectedIds.length : filteredEmployees.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsBatchSelectionMode(false)}
                  className="px-3 py-2.5 min-h-[44px] rounded-xl bg-transparent hover:bg-slate-800 border border-slate-600 text-xs font-bold text-slate-300 flex items-center gap-1 transition-all"
                >
                  <X size={14} />
                  <span>Sair da Seleção</span>
                </button>
              </div>
            </div>
          )}

          {/* ── Main List/Grid rendering ── */}
          {isLoadingEmployees ? (
            <div className="p-12 flex items-center justify-center bg-white rounded-2xl border border-slate-200 shadow-sm mt-6">
              <Loader2 className="w-8 h-8 text-emerald-600 animate-spin" />
            </div>
          ) : viewMode === 'geomap' ? (
            <PeopleGeoLocationMap
              employees={filteredEmployees}
              onEmployeeClick={handleEmployeeClick}
              showValues={showValues}
            />
          ) : viewMode === 'map' ? (
            <PeopleEcosystemMap
              employees={filteredEmployees}
              onEmployeeClick={handleEmployeeClick}
              showValues={showValues}
            />
          ) : viewMode === 'table' ? (
            <PeopleTable
              employees={filteredEmployees}
              allEmployees={scopedEmployees}
              monthlyCosts={scopedMonthlyCosts}
              onEdit={handleEmployeeClick}
              onDelete={(emp) => setDeleteTarget(emp)}
              onEmployeeClick={handleEmployeeClick}
              showValues={showValues}
              auditIssues={allAuditIssues}
              noRaiseMonths={noRaiseMonths}
              noPromoMonths={noPromoMonths}
              noGradeMonths={noGradeMonths}
              itemsPerPage={itemsPerPage}
              onFilterSelect={handleFilterSelect}
              hasActiveFilters={hasActiveFilters}
              onClearFilters={handleClearFilters}
              onExportPdf={handleOpenSinglePdfExport}
              filterPendingAdditive={filterInsight === 'aditivo_pendente'}
              onTogglePendingAdditive={() => setFilterInsight(filterInsight === 'aditivo_pendente' ? null : 'aditivo_pendente')}
              pendingAdditiveCount={insightCounts.aditivoPendente}
              overdueAdditiveCount={insightCounts.aditivoOverdue}
              selectionMode={isBatchSelectionMode}
              selectedIds={activeBatchSelectedIds}
              onToggleSelect={handleToggleBatchEmployee}
              onToggleSelectAllVisible={handleToggleSelectAllVisibleBatch}
            />
          ) : (
            <div>
              {/* Top controls/pagination for Grid View */}
              <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm mt-6 flex-wrap gap-2">
                <div className="flex items-center gap-3">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-tight">
                    Exibição em Cards
                    <span className="bg-slate-50 px-2 py-0.5 rounded border border-slate-200 text-[10px] text-slate-500 font-bold ml-2">
                      {filteredEmployees.length} REGISTROS
                    </span>
                  </h3>
                  
                  {/* Expand All Toggle inside the card view bar */}
                  <button
                    onClick={() => setExpandAllCards(!expandAllCards)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0 uppercase shadow-sm ${
                      expandAllCards
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700 font-black'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-bold'
                    }`}
                    title={expandAllCards ? 'Recolher detalhes de todos os cards' : 'Expandir detalhes de todos os cards'}
                  >
                    <span>{expandAllCards ? 'Recolher Cards' : 'Expandir Cards'}</span>
                  </button>

                  {/* Filtro Rápido: Aditivos PJ Pendentes no ZapSign (somente Jurídico PJ) */}
                  {activeScope === 'juridico_pj' && (
                    <button
                      type="button"
                      onClick={() => setFilterInsight(filterInsight === 'aditivo_pendente' ? null : 'aditivo_pendente')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0 uppercase shadow-sm ${
                        filterInsight === 'aditivo_pendente'
                          ? 'border-amber-400 bg-amber-100 text-amber-900 font-black ring-2 ring-amber-400/30'
                          : insightCounts.aditivoOverdue > 0
                          ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                      }`}
                      title="Filtrar apenas contratadas PJ com Termo Aditivo pendente de assinatura no ZapSign"
                    >
                      <Clock size={13} className={insightCounts.aditivoOverdue > 0 || filterInsight === 'aditivo_pendente' ? 'text-amber-600' : 'text-emerald-600'} />
                      <span>Aditivos Pendentes ZapSign</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                        filterInsight === 'aditivo_pendente' || insightCounts.aditivoOverdue > 0
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                        {insightCounts.aditivoPendente}
                      </span>
                    </button>
                  )}

                  {/* Botão Limpar Filtros na barra superior de Cards */}
                  {hasActiveFilters && (
                    <button
                      onClick={handleClearFilters}
                      className="flex items-center gap-1.5 px-3 py-1.5 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl text-xs font-bold transition-all active:scale-95 shrink-0 uppercase shadow-sm"
                      title="Limpar todos os filtros ativos"
                    >
                      <X size={13} />
                      <span>Limpar Filtros</span>
                    </button>
                  )}
                </div>
                
                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
                    >
                      ANTERIOR
                    </button>
                    <span className="text-[10px] font-bold text-slate-500 uppercase">
                      Pág {currentPage} de {totalPages}
                    </span>
                    <button 
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
                    >
                      PRÓXIMO
                    </button>
                  </div>
                )}
              </div>

              {/* Grid de Cards responsivo */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mt-4">
                {paginatedGridEmployees.length === 0 ? (
                  <p className="py-12 text-center text-slate-400 text-sm italic col-span-full bg-white rounded-2xl border border-slate-200 shadow-sm">
                    Nenhum contratado encontrado para os filtros selecionados.
                  </p>
                ) : (
                  paginatedGridEmployees.map(emp => {
                    const empIssues = allAuditIssues[emp.id] || [];
                    const now = new Date();
                    const hasGlosa = !!emp.has_invoice_glosa;
                    const hasLoan = (emp.balance || 0) > 0;
                    let hasNoRaise = false;
                    let hasNoPromo = false;
                    let hasNoGrade = false;

                    if (noRaiseMonths) {
                      const dRaise = new Date((emp.last_raise_date || emp.start_date || '') + 'T00:00:00');
                      if (!isNaN(dRaise.getTime())) {
                        const diffMonths = (now.getFullYear() - dRaise.getFullYear()) * 12 + (now.getMonth() - dRaise.getMonth());
                        hasNoRaise = diffMonths >= noRaiseMonths;
                      }
                    }
                    
                    if (noPromoMonths) {
                      const dPromo = new Date((emp.department_start_date || emp.start_date || '') + 'T00:00:00');
                      if (!isNaN(dPromo.getTime())) {
                        const diffMonths = (now.getFullYear() - dPromo.getFullYear()) * 12 + (now.getMonth() - dPromo.getMonth());
                        hasNoPromo = diffMonths >= noPromoMonths;
                      }
                    }

                    if (noGradeMonths) {
                      const dGrade = new Date((emp.last_grade_date || emp.start_date || '') + 'T00:00:00');
                      if (!isNaN(dGrade.getTime())) {
                        const diffMonths = (now.getFullYear() - dGrade.getFullYear()) * 12 + (now.getMonth() - dGrade.getMonth());
                        hasNoGrade = diffMonths >= noGradeMonths;
                      }
                    }

                    const empCosts = monthlyCostsByEmployeeMap.get(emp.id) || [];
                    const stats = PeopleHRService.computeCostStats(empCosts);
                    const historicoCustoTotal = stats?.total;
                    const historicoCustoMedio = stats?.average;

                    return (
                      <PeopleMobileCard
                        key={emp.id}
                        employee={emp}
                        allEmployees={scopedEmployees}
                        onClick={handleEmployeeClick}
                        onEdit={handleEmployeeClick}
                        onDelete={(e) => setDeleteTarget(e)}
                        showValues={showValues}
                        hasAuditIssues={empIssues.length > 0}
                        hasGlosa={hasGlosa}
                        hasLoan={hasLoan}
                        hasNoRaise={hasNoRaise}
                        hasNoPromo={hasNoPromo}
                        hasNoGrade={hasNoGrade}
                        noRaiseMonths={noRaiseMonths}
                        noPromoMonths={noPromoMonths}
                        noGradeMonths={noGradeMonths}
                        historicoCustoTotal={historicoCustoTotal}
                        historicoCustoMedio={historicoCustoMedio}
                        expandAll={expandAllCards}
                        onFilterSelect={handleFilterSelect}
                        onExportPdf={handleOpenSinglePdfExport}
                        selectionMode={isBatchSelectionMode}
                        isSelected={activeBatchSelectedIds.includes(emp.id)}
                        onToggleSelect={handleToggleBatchEmployee}
                      />
                    );
                  })
                )}
              </div>

              {/* Controles de Paginação do Grid */}
              <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm mt-6 flex-wrap gap-2">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-tight">
                  Exibição em Cards
                  <span className="bg-slate-50 px-2 py-0.5 rounded border border-slate-200 text-[10px] text-slate-500 font-bold ml-2">
                    {filteredEmployees.length} REGISTROS
                  </span>
                </h3>
                
                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
                    >
                      ANTERIOR
                    </button>
                    <span className="text-[10px] font-bold text-slate-500 uppercase">
                      Pág {currentPage} de {totalPages}
                    </span>
                    <button 
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="p-1.5 px-4 bg-white border border-slate-200 rounded-lg text-[10px] font-black text-slate-600 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
                    >
                      PRÓXIMO
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        <footer className="mt-auto py-6 px-6 border-t border-slate-200 flex flex-col md:flex-row justify-between items-center gap-4 bg-white shrink-0">
          <p className="text-xs text-slate-400">
            © 2026 Mar Brasil - People Cockpit
          </p>
        </footer>

      </main>

      {/* ── DRAWERS AND MODALS ── */}
      <ProfileDrawer
        isOpen={isProfileDrawerOpen}
        setores={setores}
        initialTab={drawerInitialTab}
        defaultLinkType={activeScope === 'juridico_pj' ? 'PJ' : 'CLT'}
        onOpenBatchAudit={() => setIsBatchPdfModalOpen(true)}
        onOpenCompetenciasList={(empName, comp) => {
          setCompListSearch(empName || '');
          setCompListCompetencia(comp || 'all');
          setIsProfileDrawerOpen(false);
          setIsCompetenciasCostsModalOpen(true);
        }}
        onClose={() => {
          setIsProfileDrawerOpen(false);
          setSelectedEmployee(undefined);
          setDrawerInitialTab('pessoal');
        }}
        employeeId={selectedEmployee}
        onDataChanged={(newId) => {
          fetchData();
          if (newId && selectedEmployee !== newId) {
            setSelectedEmployee(newId);
          }
        }}
      />

      <DeleteConfirmDialog
        isOpen={deleteTarget !== null}
        employeeName={deleteTarget?.name || ""}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />

      <KPIStatsDrawer
        isOpen={isKpiDrawerOpen}
        onClose={() => {
          setIsKpiDrawerOpen(false);
          setActiveKpiMode(null);
        }}
        mode={activeKpiMode}
        employees={filteredEmployees}
        monthlyCosts={scopedMonthlyCosts}
        loanStats={loanStats}
        auditIssues={Object.fromEntries(Object.entries(allAuditIssues).filter(([id]) => filteredEmployees.some(e => e.id === id)))}
      />

      <PayrollBatchImportModal
        isOpen={isPayrollBatchModalOpen}
        onClose={() => setIsPayrollBatchModalOpen(false)}
        onSuccess={() => {
          fetchData();
        }}
        employees={scopedEmployees}
        isTestMode={isTestMode}
      />

      {isBatchPdfModalOpen && (
        <BatchPdfExportModal
          isOpen={isBatchPdfModalOpen}
          onClose={() => setIsBatchPdfModalOpen(false)}
          employees={scopedEmployees}
          allEmployeesForLinks={employees}
          allMonthlyCosts={scopedMonthlyCosts}
          domainScope={activeScope}
          cockpitFilteredEmployees={filteredEmployees}
          hasCockpitFilters={hasActiveFilters}
          cockpitFilterSummary={cockpitFilterSummary}
          initialSelectedIds={activeBatchSelectedIds}
          initialReportMode={batchModalInitialMode}
          isTestMode={isTestMode}
        />
      )}

      {exportTargetEmp && (
        <ProfileExportModal
          isOpen={Boolean(exportTargetEmp)}
          onClose={() => {
            setExportTargetEmp(null);
            setExportTargetHistory([]);
            setExportTargetBonds([]);
            setExportTargetPrevProfile(null);
            setExportTargetLoanSummary(null);
            setExportTargetLoanInstallments([]);
          }}
          profile={exportTargetEmp}
          history={exportTargetHistory}
          bonds={exportTargetBonds}
          loanSummary={exportTargetLoanSummary}
          loanInstallments={exportTargetLoanInstallments}
          costs={
            exportTargetPrevProfile?.id && exportTargetPrevProfile.id !== exportTargetEmp.id
              ? [
                  ...(exportTargetEmp.id ? (monthlyCostsByEmployeeMap.get(exportTargetEmp.id) || []) : []),
                  ...(monthlyCostsByEmployeeMap.get(exportTargetPrevProfile.id) || []),
                ]
              : (exportTargetEmp.id ? (monthlyCostsByEmployeeMap.get(exportTargetEmp.id) || []) : [])
          }
          previousProfile={exportTargetPrevProfile}
          previousCosts={exportTargetPrevProfile?.id ? (monthlyCostsByEmployeeMap.get(exportTargetPrevProfile.id) || []) : []}
          onOpenBatchAudit={() => {
            setExportTargetEmp(null);
            setIsBatchPdfModalOpen(true);
          }}
        />
      )}

      <DiannaBatchSyncModal
        isOpen={isDiannaBatchModalOpen}
        onClose={() => setIsDiannaBatchModalOpen(false)}
        onSuccess={() => {
          fetchData();
        }}
        employees={scopedEmployees}
      />

      <ClearCostHistoryModal
        isOpen={isClearCostHistoryModalOpen}
        onClose={() => setIsClearCostHistoryModalOpen(false)}
        availableCompetencias={Array.from(new Set(scopedMonthlyCosts.map(c => c.competencia))).sort()}
        onSuccess={() => {
          fetchData();
        }}
      />

      <CltImportAuditModal
        isOpen={isCltImportModalOpen}
        onClose={() => setIsCltImportModalOpen(false)}
        onSuccess={() => {
          fetchData();
        }}
        existingEmployees={scopedEmployees}
      />

      <CltBatchReconciliationModal
        isOpen={isCltBatchReconcileModalOpen}
        onClose={() => setIsCltBatchReconcileModalOpen(false)}
        onSuccess={() => {
          fetchData();
        }}
        employees={scopedEmployees}
        monthlyCosts={scopedMonthlyCosts}
        initialTab={cltBatchInitialTab}
      />

      <VerbasReportBuilderModal
        isOpen={isVerbasReportModalOpen}
        onClose={() => setIsVerbasReportModalOpen(false)}
        employees={scopedEmployees}
        monthlyCosts={scopedMonthlyCosts}
        defaultVinculo={activeScope === 'juridico_pj' ? 'PJ' : 'CLT'}
      />

      <PjImportAuditModal
        isOpen={isPjImportModalOpen}
        onClose={() => setIsPjImportModalOpen(false)}
        onImportSuccess={() => {
          fetchData();
        }}
        existingEmployees={scopedEmployees}
      />

      <BatchReplicateCostsModal
        isOpen={isBatchReplicateModalOpen}
        onClose={() => setIsBatchReplicateModalOpen(false)}
        onSuccess={() => {
          fetchData();
        }}
      />

      <BprCockpitModal
        isOpen={isBprModalOpen}
        onClose={() => setIsBprModalOpen(false)}
        employees={bprEmployees}
        monthlyCosts={bprMonthlyCosts}
        scopePolicy={scopePolicy}
        isLoadingEmployees={isLoadingEmployees}
        loadError={error}
        onRetryLoad={fetchData}
      />

      <CompetenciasCostsListModal
        isOpen={isCompetenciasCostsModalOpen}
        onClose={() => setIsCompetenciasCostsModalOpen(false)}
        employees={scopedEmployees}
        filteredEmployees={filteredEmployees}
        monthlyCosts={scopedMonthlyCosts}
        showValues={showValues}
        initialSearch={compListSearch}
        initialCompetencia={compListCompetencia}
        onCostDeleted={fetchData}
        onEditCost={(_cost, emp) => {
          if (emp) {
            handleEmployeeClick(emp.id, 'custo');
          }
        }}
      />
    </div>
  );
}

