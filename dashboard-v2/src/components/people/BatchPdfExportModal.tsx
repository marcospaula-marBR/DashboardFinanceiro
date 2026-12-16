"use client";

import React, { useState, useMemo } from 'react';
import {
  X, Download, Printer, FileText, CheckSquare, Square, Users, Building2, Briefcase,
  Filter, FileSpreadsheet, Search, ShieldCheck, Calculator, AlertCircle, CheckCircle2, ChevronRight, HelpCircle,
  Calendar, DollarSign, Check, Loader2, FolderArchive
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Employee, EmploymentContract, MonthlyCost, getRemunerationLabel } from '@/types/loans';
import { formatCurrency } from '@/services/loans.service';
import { PeopleService } from '@/services/people.service';
import { PaymentsService } from '@/services/payments.service';
import {
  buildHeadcountGeneralCsv,
  buildHeadcountPrintHtml,
  partitionEmployeesByLegalNature,
  renderHeadcountVectorPdf,
} from '@/services/people-headcount-report.service';
import { getCompanyLogoUrl } from './PeopleBadges';
import { formatCostOrigem, getCostOrigemBadgeStyle } from './ProfileExportModal';
import {
  buildBatchAuditCsv,
  buildBatchAuditPdfHtml,
  buildBatchProfilesFullPdfHtml,
  exportBatchProfilesConsolidatedPdf,
  exportBatchProfilesIndividualPdfs,
  exportBatchProfilesZip,
  resolveProfilePdfIdentity,
  type ProfileCostBasis,
  type ProfilePdfHistoryItem,
  type ProfilePdfLoanInstallment,
  type VectorPdfDeps,
} from '@/services/people-profile-pdf.service';
import {
  BatchSourceMode,
  filterBatchCriteriaEmployees,
  resolveSelectedBatchEmployees,
  selectAllVisibleIds,
  deselectAllVisibleIds,
  invertVisibleSelectionIds,
} from '@/services/people-batch-selection.service';
import type { PeopleDomainScope } from '@/services/people-access-scope.service';

export const getEmployeeDisplayName = (e: { name?: string; corporate_name?: string; linkType?: string; company?: string }) => {
  return resolveProfilePdfIdentity(e as Partial<Employee>).headerTitle;
};

export const getEmployeeCamada = (e: Employee): string => {
  const meta = (e.metadata as any) || {};
  const c = String(e.camada || meta.camada || '').trim();
  if (c) {
    const cLower = c.toLowerCase();
    if (cLower.includes('estrat')) return 'Estratégico';
    if (cLower.includes('tát') || cLower.includes('tat')) return 'Tático';
    if (cLower.includes('oper')) return 'Operacional';
  }
  const n = String(e.nivel || meta.nivel || '').trim();
  if (n) {
    const nLower = n.toLowerCase();
    if (nLower.includes('estrat')) return 'Estratégico';
    if (nLower.includes('tát') || nLower.includes('tat')) return 'Tático';
    if (nLower.includes('oper')) return 'Operacional';
  }
  const role = (e.job_role || '').toLowerCase();
  if (role.includes('gestor') || role.includes('diretor') || role.includes('especialista')) return 'Estratégico';
  if (role.includes('analista') || role.includes('supervisor') || role.includes('consultor') || role.includes('bpo')) return 'Tático';
  return 'Operacional';
};

export const getEmployeeNivelEnquadramento = (e: Employee): string => {
  const meta = (e.metadata as any) || {};
  const nVal = e.nivel_enquadramento || (['I', 'II', 'III'].includes(e.nivel || '') ? e.nivel : '') || meta.nivel_enquadramento || (['I', 'II', 'III'].includes(meta.grau || '') ? meta.grau : '');
  if (nVal && ['I', 'II', 'III'].includes(String(nVal).trim())) {
    return String(nVal).trim();
  }
  const grau = String(e.grau || meta.grau || '').toLowerCase();
  if (grau.includes('avan') || grau === '1') return 'I';
  if (grau.includes('inter') || grau === '2') return 'II';
  if (grau.includes('inic') || grau === '3') return 'III';
  return '-';
};

export const getEmployeeNivel = (e: Employee): string => {
  const c = getEmployeeCamada(e);
  const n = getEmployeeNivelEnquadramento(e);
  if (n && n !== '-') return `${c} (${n})`;
  return c;
};

interface BatchPdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  allEmployeesForLinks?: Employee[];
  allMonthlyCosts?: MonthlyCost[];
  allBonds?: EmploymentContract[];
  domainScope?: PeopleDomainScope | null;
  cockpitFilteredEmployees?: Employee[];
  hasCockpitFilters?: boolean;
  cockpitFilterSummary?: string[];
  initialSelectedIds?: string[];
  initialReportMode?: 'general' | 'audit' | 'full';
  isTestMode?: boolean;
}

export function BatchPdfExportModal({
  isOpen,
  onClose,
  employees,
  allEmployeesForLinks,
  allMonthlyCosts = [],
  allBonds = [],
  domainScope = null,
  cockpitFilteredEmployees,
  hasCockpitFilters = false,
  cockpitFilterSummary = [],
  initialSelectedIds = [],
  initialReportMode = 'general',
  isTestMode = false,
}: BatchPdfExportModalProps) {
  const hasCockpitList = Array.isArray(cockpitFilteredEmployees);
  const defaultSourceMode: BatchSourceMode =
    hasCockpitList && (initialSelectedIds.length > 0 || hasCockpitFilters)
      ? 'cockpit_filtered'
      : 'all_scope';

  // Modo do relatório e formato
  const [reportMode, setReportMode] = useState<'general' | 'audit' | 'full'>(initialReportMode);
  const [exportFormat, setExportFormat] = useState<'pdf' | 'csv'>('pdf');
  const [sourceMode, setSourceMode] = useState<BatchSourceMode>(defaultSourceMode);

  // Filtros de seleção gerais
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([]);
  const [selectedLinkTypes, setSelectedLinkTypes] = useState<string[]>([]);
  const [selectedCamadas, setSelectedCamadas] = useState<string[]>([]);
  const [selectedNiveis, setSelectedNiveis] = useState<string[]>([]);
  // null = todos os registros do recorte atual; array explícito = seleção nominal por checkboxes
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[] | null>(() =>
    initialSelectedIds.length > 0 ? [...initialSelectedIds] : null
  );
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [searchEmployeeQuery, setSearchEmployeeQuery] = useState('');

  // Novos Filtros Especializados de Relatório (Status, Período e Exibições)
  const [selectedStatus, setSelectedStatus] = useState<'active' | 'all' | 'inactive' | 'ferias'>('active');
  const [dateFilterType, setDateFilterType] = useState<'admission' | 'resignation' | 'cycle'>('admission');
  const [isPeriodFilterActive, setIsPeriodFilterActive] = useState(false);
  const [periodStartDate, setPeriodStartDate] = useState('');
  const [periodEndDate, setPeriodEndDate] = useState('');
  const [includeFinancials, setIncludeFinancials] = useState(true);
  const [includeSummaryCards, setIncludeSummaryCards] = useState(true);
  const [includeSignatures, setIncludeSignatures] = useState(true);

  // Módulos a incluir (no modo ficha cadastral completa)
  const [includePersonal, setIncludePersonal] = useState(true);
  const [includeContractual, setIncludeContractual] = useState(true);
  const [includeAddressContact, setIncludeAddressContact] = useState(true);
  const [includeBanking, setIncludeBanking] = useState(true);
  const [includeRemuneration, setIncludeRemuneration] = useState(true);
  const [includeTrajectory, setIncludeTrajectory] = useState(true);
  const [includeCostsHistory, setIncludeCostsHistory] = useState(true);
  const [includeCostsChart, setIncludeCostsChart] = useState(true);
  const [includeLoans, setIncludeLoans] = useState(true);
  const [includeLoanInstallments, setIncludeLoanInstallments] = useState(false);
  const [includeCompanyDisbursement, setIncludeCompanyDisbursement] = useState(true);
  const [includeEmployeeReceived, setIncludeEmployeeReceived] = useState(false);
  const costBasis: ProfileCostBasis =
    includeCompanyDisbursement && includeEmployeeReceived
      ? 'both'
      : includeEmployeeReceived
        ? 'employee_received'
        : 'company_disbursement';
  const toggleCompanyDisbursement = () => {
    if (includeCompanyDisbursement && !includeEmployeeReceived) return;
    setIncludeCompanyDisbursement(!includeCompanyDisbursement);
  };
  const toggleEmployeeReceived = () => {
    if (includeEmployeeReceived && !includeCompanyDisbursement) return;
    setIncludeEmployeeReceived(!includeEmployeeReceived);
  };

  // Estados de processamento de PDF em lote (Modo Fichas Completas)
  const [isExportingFull, setIsExportingFull] = useState(false);
  const [fullProgress, setFullProgress] = useState<{ current: number; total: number; currentName: string } | null>(null);
  const [fullExportError, setFullExportError] = useState<string | null>(null);

  // Lista de empresas, setores e vínculos únicos
  const companies = useMemo(() => {
    return Array.from(new Set(employees.map(e => e.company).filter(Boolean))).sort() as string[];
  }, [employees]);

  const departments = useMemo(() => {
    return Array.from(new Set(employees.map(e => e.department).filter(Boolean))).sort() as string[];
  }, [employees]);

  const linkTypes = useMemo(() => {
    return Array.from(new Set(employees.map(e => e.linkType).filter(Boolean))).sort() as string[];
  }, [employees]);

  const camadas = useMemo(() => {
    return ['Estratégico', 'Tático', 'Operacional'];
  }, []);

  const niveis = useMemo(() => {
    return ['I', 'II', 'III'];
  }, []);

  // Contagens dinâmicas por camada e nível
  const camadaCounts = useMemo(() => {
    const counts: Record<string, number> = { 'Estratégico': 0, 'Tático': 0, 'Operacional': 0 };
    employees.forEach(e => {
      const c = getEmployeeCamada(e);
      if (counts[c] !== undefined) counts[c]++;
    });
    return counts;
  }, [employees]);

  const nivelCounts = useMemo(() => {
    const counts: Record<string, number> = { 'I': 0, 'II': 0, 'III': 0 };
    employees.forEach(e => {
      const n = getEmployeeNivelEnquadramento(e);
      if (counts[n] !== undefined) counts[n]++;
    });
    return counts;
  }, [employees]);

  // Lista de anos disponíveis nas competências
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    allMonthlyCosts.forEach(c => {
      if (c.competencia && c.competencia.length >= 4) {
        years.add(c.competencia.slice(0, 4));
      }
    });
    return Array.from(years).sort().reverse();
  }, [allMonthlyCosts]);

  // Colaboradores visíveis no recorte/filtro (antes da filtragem pelos checkboxes individuais)
  const criteriaEmployees = useMemo(() => {
    return filterBatchCriteriaEmployees({
      allEmployees: employees,
      cockpitFilteredEmployees,
      criteria: {
        sourceMode,
        status: selectedStatus,
        companies: selectedCompanies,
        departments: selectedDepartments,
        linkTypes: selectedLinkTypes,
        camadas: selectedCamadas,
        niveis: selectedNiveis,
        isPeriodFilterActive,
        dateFilterType,
        periodStartDate,
        periodEndDate,
        searchQuery: searchEmployeeQuery,
      },
    });
  }, [
    employees,
    cockpitFilteredEmployees,
    sourceMode,
    selectedStatus,
    selectedCompanies,
    selectedDepartments,
    selectedLinkTypes,
    selectedCamadas,
    selectedNiveis,
    isPeriodFilterActive,
    dateFilterType,
    periodStartDate,
    periodEndDate,
    searchEmployeeQuery,
  ]);

  // Colaboradores efetivamente selecionados dentro do recorte visível
  const targetEmployees = useMemo(
    () => resolveSelectedBatchEmployees(criteriaEmployees, selectedEmployeeIds),
    [criteriaEmployees, selectedEmployeeIds]
  );

  const selectedIdSet = useMemo(() => {
    if (selectedEmployeeIds === null) {
      return new Set(criteriaEmployees.map(e => e.id));
    }
    return new Set(selectedEmployeeIds);
  }, [criteriaEmployees, selectedEmployeeIds]);

  const handleToggleEmployeeCheckbox = (employeeId: string) => {
    setSelectedEmployeeIds(prev => {
      const base = prev === null ? criteriaEmployees.map(e => e.id) : prev;
      return base.includes(employeeId)
        ? base.filter(id => id !== employeeId)
        : [...base, employeeId];
    });
  };

  const handleSelectAllVisibleEmployees = () => {
    setSelectedEmployeeIds(prev => {
      const base = prev === null ? criteriaEmployees.map(e => e.id) : prev;
      return selectAllVisibleIds(base, criteriaEmployees);
    });
  };

  const handleDeselectVisibleEmployees = () => {
    setSelectedEmployeeIds(prev => {
      const base = prev === null ? criteriaEmployees.map(e => e.id) : prev;
      return deselectAllVisibleIds(base, criteriaEmployees);
    });
  };

  const handleInvertVisibleEmployees = () => {
    setSelectedEmployeeIds(prev => {
      const base = prev === null ? criteriaEmployees.map(e => e.id) : prev;
      return invertVisibleSelectionIds(base, criteriaEmployees);
    });
  };

  const handleSwitchSourceMode = (nextMode: BatchSourceMode) => {
    setSourceMode(nextMode);
    // Reset nominal check mask when switching scope origin so user doesn't hit unexpected empty sets
    setSelectedEmployeeIds(null);
  };

  // Particionamento jurídico e KPIs do modo Geral (CLT, Estágio e PJ/MEI segregados)
  const headcountPartition = useMemo(
    () => partitionEmployeesByLegalNature(targetEmployees),
    [targetEmployees]
  );

  const reportKpis = useMemo(() => ({
    totalEmployees: headcountPartition.grandSummary.totalCount,
    totalRemuneration: headcountPartition.grandSummary.totalValue,
    cltCount: headcountPartition.cltSummary.count,
    cltTotal: headcountPartition.cltSummary.totalValue,
    estagioCount: headcountPartition.estagioSummary.count,
    estagioTotal: headcountPartition.estagioSummary.totalValue,
    pjCount: headcountPartition.pjSummary.count,
    pjTotal: headcountPartition.pjSummary.totalValue,
    otherCount: headcountPartition.estagioSummary.count,
    activeCount: headcountPartition.grandSummary.activeCount,
    inactiveCount: headcountPartition.grandSummary.inactiveCount,
    isMixed: headcountPartition.grandSummary.isMixed,
  }), [headcountPartition]);

  // Total de competências a serem auditadas no escopo filtrado
  const filteredCostsScope = useMemo(() => {
    const targetIds = new Set(targetEmployees.map(e => e.id));
    return allMonthlyCosts.filter(c => {
      if (!targetIds.has(c.employee_id)) return false;
      if (selectedYear !== 'all') {
        return c.competencia.startsWith(selectedYear);
      }
      return true;
    });
  }, [targetEmployees, allMonthlyCosts, selectedYear]);

  if (!isOpen) return null;

  // Sanitizador de texto para CSV
  const sanitize = (val: any) => `"${String(val || '').replace(/"/g, '""')}"`;
  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('pt-BR');
    } catch {
      return dateStr;
    }
  };

  // EXPORTAÇÃO CSV
  const handleExportBatchCSV = () => {
    if (targetEmployees.length === 0) {
      alert('Nenhum contratado selecionado para geração em lote.');
      return;
    }

    let csv = '';

    // MODO 0: RELATÓRIO GERAL SEGREGADO POR NATUREZA JURÍDICA (CSV)
    if (reportMode === 'general') {
      csv = buildHeadcountGeneralCsv(targetEmployees, includeFinancials, new Date());

      const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Relatorio_Quadro_Natureza_Juridica_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    const auditScopeLabel =
      [
        domainScope === 'juridico_pj' ? 'Jurídico • PJ / MEI' : domainScope === 'rh_clt' ? 'RH • CLT & Estágio' : null,
        selectedCompanies.length > 0 ? selectedCompanies.join(', ') : null,
      ]
        .filter(Boolean)
        .join(' • ') || undefined;

    if (reportMode === 'audit') {
      csv = buildBatchAuditCsv({
        employees: targetEmployees,
        allMonthlyCosts,
        selectedYear,
        scopeLabel: auditScopeLabel,
        costBasis,
      });

      const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Auditoria_Consolidada_Lote_${selectedYear !== 'all' ? selectedYear : 'Total'}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    // MODO 2: FICHA CADASTRAL COMPLETA EM CSV
    csv += `Nome;CPF;RG;Razao Social;CNPJ;Resp Legal;Empresa;Regime;Setor;Cargo;Cidade;UF;Email;Telefone;Chave PIX;Valor Contrato;Status
`;
    targetEmployees.forEach(e => {
      csv += `${sanitize(e.name)};${sanitize(e.document_id)};${sanitize(e.document_rg)};${sanitize(e.corporate_name)};${sanitize(e.pj_type)};${sanitize(e.responsible_name)};${sanitize(e.company)};${sanitize(e.linkType)};${sanitize(e.department)};${sanitize(e.job_role)};${sanitize(e.city)};${sanitize(e.state)};${sanitize(e.email_professional || e.email)};${sanitize(e.phone_professional || e.phone)};${sanitize(e.pix_key)};${(e.remuneration_fixed || e.remuneration || 0).toFixed(2)};${sanitize(e.status)}
`;
    });

    const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Fichas_Cadastrais_Lote_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Constroi metadados de cabecalho respeitando heranca do Cockpit ou filtros avancados
  const buildGeneralReportOptions = () => {
    const isCockpitSource = sourceMode === 'cockpit_filtered';
    const hasInactiveSelection = targetEmployees.some((emp) => {
      const st = String(emp.status || '').toLowerCase();
      return st === 'inativo' || st === 'desligado' || st === 'demitido' || Boolean((emp as Employee & { active?: boolean }).active === false);
    });

    const statusLabel = isCockpitSource
      ? 'Filtro Herdado do Cockpit'
      : selectedStatus === 'active'
        ? 'Somente Ativos'
        : selectedStatus === 'inactive'
          ? 'Somente Desligados/Inativos'
          : selectedStatus === 'ferias'
            ? 'Férias/Afastados'
            : 'Todos os Status';

    const companiesLabel = isCockpitSource
      ? cockpitFilterSummary.length > 0
        ? cockpitFilterSummary.join(' • ')
        : 'Escopo Atual do Cockpit'
      : selectedCompanies.length > 0
        ? selectedCompanies.join(', ')
        : 'Todas as Empresas';

    const linksLabel = isCockpitSource
      ? 'Recorte Direto do Cockpit'
      : selectedLinkTypes.length > 0
        ? selectedLinkTypes.join(', ')
        : 'Todas as Naturezas';

    const camadasLabel = !isCockpitSource && selectedCamadas.length > 0 ? ` • CAMADAS: ${selectedCamadas.join(', ')}` : '';
    const niveisLabel = !isCockpitSource && selectedNiveis.length > 0 ? ` • NÍVEIS: ${selectedNiveis.join(', ')}` : '';
    const dateLabel = isCockpitSource
      ? 'Conforme filtros aplicados na tela People'
      : isPeriodFilterActive
        ? dateFilterType === 'cycle'
          ? `Ciclo Completo BPR: de ${periodStartDate ? periodStartDate.split('-').reverse().join('/') : 'início'} até ${periodEndDate ? periodEndDate.split('-').reverse().join('/') : 'fim'}`
          : `${dateFilterType === 'admission' ? 'Início / Admissão' : 'Encerramento / Desligamento'}: de ${periodStartDate ? periodStartDate.split('-').reverse().join('/') : 'início'} até ${periodEndDate ? periodEndDate.split('-').reverse().join('/') : 'hoje'}`
        : 'Histórico Geral Completo';

    return {
      companiesLabel,
      linksLabel,
      camadasLabel,
      niveisLabel,
      statusLabel,
      dateLabel,
      showResignationColumn: isCockpitSource ? hasInactiveSelection : selectedStatus !== 'active',
      includeFinancials,
      includeSummaryCards,
      includeSignatures,
      generatedAt: new Date(),
    };
  };

  // EXPORTAÇÃO PDF VETORIAL (MODO GERAL — SEGREGADO POR NATUREZA JURÍDICA)
  const handleExportGeneralPdf = () => {
    if (targetEmployees.length === 0) {
      alert('Nenhum registro encontrado com os filtros selecionados.');
      return;
    }

    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4'
    });

    renderHeadcountVectorPdf(doc as any, autoTable as any, targetEmployees, buildGeneralReportOptions());

    doc.save(`Relatorio_Quadro_Natureza_Juridica_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  // EXPORTAÇÃO IMPRESSÃO EM HTML (MODO GERAL, AUDITORIA OU FICHAS)
  const handleExportBatchPDF = () => {
    if (targetEmployees.length === 0) {
      alert('Nenhum contratado selecionado para geração.');
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita pop-ups no seu navegador para imprimir o relatório em PDF.');
      return;
    }

    // MODO 0: RELATÓRIO GERAL SEGREGADO POR NATUREZA JURÍDICA (IMPRESSÃO HTML)
    if (reportMode === 'general') {
      const generalHtml = buildHeadcountPrintHtml(targetEmployees, buildGeneralReportOptions());

      printWindow.document.open();
      printWindow.document.write(generalHtml);
      printWindow.document.close();
      return;
    }

    // MODO 1: RELATÓRIO CONSOLIDADO DE AUDITORIA DE FATURAMENTO E CUSTOS
    if (reportMode === 'audit') {
      const auditScopeLabel =
        [
          domainScope === 'juridico_pj' ? 'Jurídico • PJ / MEI' : domainScope === 'rh_clt' ? 'RH • CLT & Estágio' : null,
          selectedCompanies.length > 0 ? selectedCompanies.join(', ') : null,
        ]
          .filter(Boolean)
          .join(' • ') || undefined;

      const auditBatchHtml = buildBatchAuditPdfHtml({
        employees: targetEmployees,
        allMonthlyCosts,
        selectedYear,
        scopeLabel: auditScopeLabel,
        costBasis,
      });

      printWindow.document.open();
      printWindow.document.write(auditBatchHtml);
      printWindow.document.close();
      return;
    }

    // MODO 2: FICHAS CADASTRAIS COMPLETAS EM LOTE (1 ficha por página)
    const batchHtml = buildBatchProfilesFullPdfHtml({
      employees: targetEmployees,
      allEmployees: allEmployeesForLinks || employees,
      allMonthlyCosts,
      options: {
        includePersonal,
        includeContractual,
        includeAddressContact,
        includeBanking,
        includeRemuneration,
        includeTrajectory,
        includeCostsHistory,
        includeCostsChart,
        includeLoans,
        includeLoanInstallments: includeLoans && includeLoanInstallments,
        costBasis,
      },
      getCompanyLogoUrl,
    });

    printWindow.document.open();
    printWindow.document.write(batchHtml);
    printWindow.document.close();
  };

  const loadBatchHistoryIfNeeded = async (targets: Employee[]): Promise<Record<string, ProfilePdfHistoryItem[]>> => {
    if (!includeTrajectory && !includeCostsChart) return {};
    try {
      const rawHistory = await PeopleService.getEmployeesHistoryBatch(
        targets.map(e => e.id),
        isTestMode
      );
      return rawHistory as unknown as Record<string, ProfilePdfHistoryItem[]>;
    } catch (err) {
      console.warn('Falha ao carregar histórico em lote; gerando fichas sem trilha histórica completa.', err);
      return {};
    }
  };

  const loadBatchLoanInstallmentsIfNeeded = async (
    targets: Employee[]
  ): Promise<Record<string, ProfilePdfLoanInstallment[]>> => {
    if (!includeLoans || !includeLoanInstallments) return {};
    try {
      const ids = Array.from(
        new Set(
          targets.flatMap((e) => [e.id, e.linked_previous_employee_id].filter((id): id is string => Boolean(id)))
        )
      );
      if (ids.length === 0) return {};
      return await PaymentsService.getInstallmentsByEmployeesBatch(ids, isTestMode);
    } catch (err) {
      console.warn('Falha ao carregar extrato de parcelas em lote; gerando fichas sem detalhamento de parcelas.', err);
      return {};
    }
  };

  const getFullProfileParams = (
    historyByEmployeeId: Record<string, ProfilePdfHistoryItem[]>,
    loanInstallmentsByEmployeeId: Record<string, ProfilePdfLoanInstallment[]>
  ) => ({
    employees: targetEmployees,
    allEmployees: allEmployeesForLinks || employees,
    allMonthlyCosts,
    historyByEmployeeId,
    loanInstallmentsByEmployeeId,
    options: {
      includePersonal,
      includeContractual,
      includeAddressContact,
      includeBanking,
      includeRemuneration,
      includeTrajectory,
      includeCostsHistory,
      includeCostsChart,
      includeLoans,
      includeLoanInstallments: includeLoans && includeLoanInstallments,
      costBasis,
    },
    getCompanyLogoUrl,
  });

  const handlePrintFullProfiles = async () => {
        if (targetEmployees.length === 0) {
          alert('Nenhum contratado selecionado para geração.');
          return;
        }

        const printWindow = window.open('', '_blank');
        if (!printWindow) {
          alert('Por favor, permita pop-ups no seu navegador para imprimir as fichas em PDF.');
          return;
        }

        setFullExportError(null);
        setIsExportingFull(true);
        setFullProgress({ current: 0, total: targetEmployees.length, currentName: 'Carregando histórico e diagramando fichas...' });

        try {
          printWindow.document.open();
          printWindow.document.write('<html><body style="font-family:sans-serif;padding:24px;color:#0f172a;"><h3>Gerando fichas cadastrais em lote... Aguarde um instante.</h3></body></html>');
          printWindow.document.close();

          const [historyByEmployeeId, loanInstallmentsByEmployeeId] = await Promise.all([
            loadBatchHistoryIfNeeded(targetEmployees),
            loadBatchLoanInstallmentsIfNeeded(targetEmployees),
          ]);
          const batchHtml = buildBatchProfilesFullPdfHtml(
            getFullProfileParams(historyByEmployeeId, loanInstallmentsByEmployeeId)
          );

          printWindow.document.open();
          printWindow.document.write(batchHtml);
          printWindow.document.close();
        } catch (err) {
          console.error('Erro ao imprimir fichas em lote:', err);
          setFullExportError('Não foi possível montar a visualização de impressão das fichas.');
          printWindow.close();
        } finally {
          setIsExportingFull(false);
          setFullProgress(null);
        }
      };

      const handleDownloadConsolidatedFullPdf = async () => {
        if (targetEmployees.length === 0) {
          alert('Nenhum contratado selecionado para geração.');
          return;
        }

        setFullExportError(null);
        setIsExportingFull(true);
        setFullProgress({ current: 0, total: targetEmployees.length, currentName: 'Consolidando PDF único...' });

        try {
          const [historyByEmployeeId, loanInstallmentsByEmployeeId] = await Promise.all([
            loadBatchHistoryIfNeeded(targetEmployees),
            loadBatchLoanInstallmentsIfNeeded(targetEmployees),
          ]);
          await exportBatchProfilesConsolidatedPdf(
            getFullProfileParams(historyByEmployeeId, loanInstallmentsByEmployeeId),
            {
              jsPdfCtor: jsPDF as unknown as NonNullable<VectorPdfDeps['jsPdfCtor']>,
              autoTableFn: autoTable as unknown as NonNullable<VectorPdfDeps['autoTableFn']>,
            }
          );
        } catch (err) {
          console.error('Erro ao gerar PDF único consolidado:', err);
          setFullExportError('Erro ao gerar o arquivo PDF único consolidado. Tente novamente.');
        } finally {
          setIsExportingFull(false);
          setFullProgress(null);
        }
      };

      const handleDownloadIndividualFullPdfs = async () => {
        if (targetEmployees.length === 0) {
          alert('Nenhum contratado selecionado para geração.');
          return;
        }

        if (
          targetEmployees.length > 15 &&
          typeof window !== 'undefined' &&
          !window.confirm(
            `Você está prestes a baixar ${targetEmployees.length} arquivos PDF individuais no seu dispositivo. Deseja continuar?`
          )
        ) {
          return;
        }

        setFullExportError(null);
        setIsExportingFull(true);
        setFullProgress({ current: 0, total: targetEmployees.length, currentName: 'Preparando arquivos individuais...' });

        try {
          const [historyByEmployeeId, loanInstallmentsByEmployeeId] = await Promise.all([
            loadBatchHistoryIfNeeded(targetEmployees),
            loadBatchLoanInstallmentsIfNeeded(targetEmployees),
          ]);
          await exportBatchProfilesIndividualPdfs(
            getFullProfileParams(historyByEmployeeId, loanInstallmentsByEmployeeId),
            (progress) => setFullProgress({ current: progress.current, total: progress.total, currentName: progress.label }),
            {
              jsPdfCtor: jsPDF as unknown as NonNullable<VectorPdfDeps['jsPdfCtor']>,
              autoTableFn: autoTable as unknown as NonNullable<VectorPdfDeps['autoTableFn']>,
            }
          );
        } catch (err) {
          console.error('Erro ao gerar PDFs individuais em lote:', err);
          setFullExportError('Ocorreu uma falha durante o download dos PDFs individuais.');
        } finally {
          setIsExportingFull(false);
          setFullProgress(null);
        }
      };

      const handleDownloadZipFullPdfs = async () => {
        if (targetEmployees.length === 0) {
          alert('Nenhum contratado selecionado para geração.');
          return;
        }

        setFullExportError(null);
        setIsExportingFull(true);
        setFullProgress({ current: 0, total: targetEmployees.length, currentName: 'Preparando pacote ZIP com fichas individuais...' });

        try {
          const [historyByEmployeeId, loanInstallmentsByEmployeeId] = await Promise.all([
            loadBatchHistoryIfNeeded(targetEmployees),
            loadBatchLoanInstallmentsIfNeeded(targetEmployees),
          ]);
          await exportBatchProfilesZip(
            getFullProfileParams(historyByEmployeeId, loanInstallmentsByEmployeeId),
            (progress) =>
              setFullProgress({
                current: progress.current,
                total: progress.total,
                currentName: `Compactando ${progress.label}`,
              }),
            {
              jsPdfCtor: jsPDF as unknown as NonNullable<VectorPdfDeps['jsPdfCtor']>,
              autoTableFn: autoTable as unknown as NonNullable<VectorPdfDeps['autoTableFn']>,
            }
          );
        } catch (err) {
          console.error('Erro ao gerar pacote ZIP com fichas PDF:', err);
          setFullExportError('Não foi possível gerar o pacote ZIP com as fichas individuais. Tente novamente.');
        } finally {
          setIsExportingFull(false);
          setFullProgress(null);
        }
      };

      return(
    <div className = "fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4" >
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">

            {/* Header */}
            <div className="p-5 border-b border-slate-100 bg-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 flex items-center justify-center text-slate-950 shrink-0 shadow-md font-black">
                  {reportMode === 'general' ? <Users size={20} /> : reportMode === 'audit' ? <Calculator size={20} /> : <Printer size={20} />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-black uppercase tracking-wide">
                      Central de Emissão de Relatórios — People
                    </h2>
                    {domainScope && (
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider border ${domainScope === 'juridico_pj'
                          ? 'bg-teal-900/60 text-teal-200 border-teal-600'
                          : 'bg-blue-900/60 text-blue-200 border-blue-600'
                          }`}
                      >
                        {domainScope === 'juridico_pj' ? 'Jurídico • PJ / MEI' : 'RH • CLT & Estágio'}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-amber-400 text-slate-950">
                      {targetEmployees.length} Selecionados
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {reportMode === 'general'
                      ? 'Gere a relação nominal executiva customizada com filtros de status, regimes, datas e opções financeiras'
                      : reportMode === 'audit'
                        ? 'Geração consolidada de auditoria de múltiplos contratados com batimento de fontes e valores previstos'
                        : 'Gere relatórios executivos cadastrais consolidados para múltiplos contratados'}
                  </p>
                </div>
              </div>
              <button onClick={onClose} className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer">
                <X size={20} />
              </button>
            </div>

            {/* Barra de Seleção de Modo (3 Abas Unificadas) */}
            <div className="px-6 pt-3.5 pb-2 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setReportMode('general')}
                className={`flex-1 min-w-[200px] py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${reportMode === 'general'
                  ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
              >
                <Users size={16} />
                <span>Relação Geral de Colaboradores (Quadro / Headcount)</span>
              </button>
              <button
                type="button"
                onClick={() => setReportMode('audit')}
                className={`flex-1 min-w-[180px] py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${reportMode === 'audit'
                  ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
              >
                <ShieldCheck size={16} />
                <span>Auditoria de Custos &amp; Faturamento</span>
              </button>
              <button
                type="button"
                onClick={() => setReportMode('full')}
                className={`flex-1 min-w-[180px] py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${reportMode === 'full'
                  ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
              >
                <FileText size={16} />
                <span>Fichas Cadastrais (Dossiê)</span>
              </button>
            </div>

            {/* Barra de Formato (PDF vs CSV) */}
            <div className="px-6 py-2.5 bg-slate-100/60 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                <span>Formato de Saída:</span>
                <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
                  <button
                    type="button"
                    onClick={() => setExportFormat('pdf')}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${exportFormat === 'pdf' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    <Printer size={13} />
                    Documento PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat('csv')}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${exportFormat === 'csv' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    <FileSpreadsheet size={13} />
                    Planilha Excel / CSV
                  </button>
                </div>
              </div>

              {/* Filtro de Ano na Auditoria */}
              {reportMode === 'audit' && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold text-slate-600">Ano da Competência:</span>
                  <select
                    value={selectedYear}
                    onChange={e => setSelectedYear(e.target.value)}
                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800 outline-none"
                  >
                    <option value="all">Todas as Competências</option>
                    {availableYears.map(yr => (
                      <option key={yr} value={yr}>Ano {yr}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Content */}
            <div className="p-6 overflow-y-auto flex-1 space-y-5">

              {/* Card de Prévia Executiva em Tempo Real (Modo Geral — Segregado por Natureza Jurídica) */}
              {reportMode === 'general' && (
                <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-md space-y-3 font-sans">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Prévia do Recorte Selecionado (Segregado por Natureza Jurídica)
                    </span>
                    <span className="text-xs font-black text-amber-400">
                      {targetEmployees.length} de {employees.length} registros
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-800/80 p-2.5 rounded-xl border border-blue-900/60">
                      <span className="text-[10px] text-blue-300 uppercase tracking-wider block font-bold">Empregados CLT</span>
                      <strong className="text-sm font-black text-white block">{reportKpis.cltCount} CLT</strong>
                      {includeFinancials && reportKpis.cltCount > 0 && (
                        <span className="text-[10px] text-slate-300 font-bold tabular-nums">{formatCurrency(reportKpis.cltTotal)}</span>
                      )}
                    </div>
                    <div className="bg-slate-800/80 p-2.5 rounded-xl border border-amber-900/60">
                      <span className="text-[10px] text-amber-300 uppercase tracking-wider block font-bold">Estágio (Lei 11.788)</span>
                      <strong className="text-sm font-black text-white block">{reportKpis.estagioCount} Estágio</strong>
                      {includeFinancials && reportKpis.estagioCount > 0 && (
                        <span className="text-[10px] text-slate-300 font-bold tabular-nums">{formatCurrency(reportKpis.estagioTotal)}</span>
                      )}
                    </div>
                    <div className="bg-slate-800/80 p-2.5 rounded-xl border border-teal-900/60">
                      <span className="text-[10px] text-teal-300 uppercase tracking-wider block font-bold">Contratadas PJ / MEI</span>
                      <strong className="text-sm font-black text-white block">{reportKpis.pjCount} PJ/MEI</strong>
                      {includeFinancials && reportKpis.pjCount > 0 && (
                        <span className="text-[10px] text-slate-300 font-bold tabular-nums">{formatCurrency(reportKpis.pjTotal)}</span>
                      )}
                    </div>
                    <div className="bg-slate-800/80 p-2.5 rounded-xl border border-emerald-800/70">
                      <span className="text-[10px] text-emerald-300 uppercase tracking-wider block font-bold">
                        {reportKpis.isMixed ? 'Compromisso Mensal (Grupo)' : reportKpis.pjCount > 0 && reportKpis.cltCount === 0 ? 'Honorários Mensais (PJ)' : 'Massa Base Mensal'}
                      </span>
                      <strong className="text-sm font-black text-emerald-400 tabular-nums block">
                        {includeFinancials ? formatCurrency(reportKpis.totalRemuneration) : 'Oculto'}
                      </strong>
                      <span className="text-[10px] text-slate-400">{reportKpis.activeCount} Ativos &bull; {reportKpis.inactiveCount} Inativos</span>
                    </div>
                  </div>
                  {reportKpis.isMixed && reportKpis.pjCount > 0 && (
                    <div className="text-[11px] text-teal-200 bg-teal-950/50 border border-teal-800/60 rounded-xl px-3 py-1.5">
                      <strong>Conformidade Jurídica Ativa:</strong> No PDF e na Impressão, Empregados CLT, Estagiários e Empresas Contratadas (PJ/MEI) serão emitidos em seções independentes, com o Caderno PJ em página própria destacável e assinatura de Gestão de Contratos.
                    </div>
                  )}
                </div>
              )}

              {/* Banner Explicativo do Modo Auditoria */}
              {reportMode === 'audit' && (
                <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-3 shadow-xs">
                  <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
                    <ShieldCheck size={18} />
                  </div>
                  <div className="text-xs text-slate-700">
                    <span className="font-black text-slate-900 uppercase tracking-wide block mb-0.5">
                      Auditoria Consolidada de Múltiplos Contratados
                    </span>
                    Gera uma conciliação completa abrangendo os {targetEmployees.length} colaboradores selecionados e suas {filteredCostsScope.length} competências lançadas. Permite auditar instantaneamente cada valor lançado contra a fonte correspondente (Planilha Dianna, Lançamento Manual, Folha CLT, OCR) e contrastar com o valor contratual previsto.
                  </div>
                </div>
              )}

              {/* 0. ORIGEM DO RECORTE (HERDAR COCKPIT VS FILTROS PRÓPRIOS) */}
              {hasCockpitList && (
                <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                      <Filter size={14} className="text-blue-600" />
                      <span>0. Origem dos Registros</span>
                    </label>
                    <span className="text-[11px] font-bold text-slate-600">
                      Escopo atual: {targetEmployees.length} selecionado(s) de {criteriaEmployees.length} no recorte
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleSwitchSourceMode('cockpit_filtered')}
                      className={`p-3 min-h-[44px] rounded-xl border text-left transition-all cursor-pointer ${sourceMode === 'cockpit_filtered'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <div className="text-xs font-black">
                        Herdar Filtro Atual do Cockpit ({cockpitFilteredEmployees?.length ?? 0})
                      </div>
                      <div className={`text-[10px] mt-0.5 ${sourceMode === 'cockpit_filtered' ? 'text-blue-100' : 'text-slate-400'}`}>
                        Usa exatamente a lista visível na tela principal do People
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchSourceMode('all_scope')}
                      className={`p-3 min-h-[44px] rounded-xl border text-left transition-all cursor-pointer ${sourceMode === 'all_scope'
                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <div className="text-xs font-black">
                        Usar Filtros Próprios do Relatório ({employees.length})
                      </div>
                      <div className={`text-[10px] mt-0.5 ${sourceMode === 'all_scope' ? 'text-slate-900' : 'text-slate-400'}`}>
                        Filtre por status, período, empresa, setor e vínculo abaixo
                      </div>
                    </button>
                  </div>

                  {sourceMode === 'cockpit_filtered' && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {cockpitFilterSummary.length > 0 ? (
                        cockpitFilterSummary.map(pill => (
                          <span
                            key={pill}
                            className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold"
                          >
                            {pill}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-slate-500 font-medium">
                          Nenhum filtro específico aplicado no Cockpit (exibindo ativos do escopo atual).
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 1. SELEÇÃO DE STATUS (VISÍVEL EM TODOS OS MODOS QUANDO EM FILTROS PRÓPRIOS) */}
              {sourceMode === 'all_scope' && (
                <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-800 block">
                    1. Status de Atividade
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'active', label: 'Somente Ativos', desc: 'Colaboradores com contrato ativo' },
                      { id: 'all', label: 'Todos', desc: 'Ativos + Desligados' },
                      { id: 'inactive', label: 'Somente Inativos / Desligados', desc: 'Histórico de rescisões' },
                      { id: 'ferias', label: 'Férias / Afastados', desc: 'Ausências temporárias' }
                    ].map(item => {
                      const isSel = selectedStatus === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedStatus(item.id as any)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${isSel
                            ? 'bg-amber-500 text-slate-950 font-black border-amber-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                          <div className="text-xs font-bold leading-tight">{item.label}</div>
                          <div className={`text-[10px] mt-0.5 ${isSel ? 'text-slate-900' : 'text-slate-400'}`}>{item.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. FILTRO DE PERÍODO DE CONTRATAÇÃO / DESLIGAMENTO */}
              {sourceMode === 'all_scope' && (
                <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                      <Calendar size={14} className="text-amber-600" />
                      <span>2. Período de Contratação / Rescisão</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={isPeriodFilterActive}
                        onChange={e => setIsPeriodFilterActive(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300 cursor-pointer"
                      />
                      <span>Filtrar por intervalo de datas</span>
                    </label>
                  </div>

                  {isPeriodFilterActive && (
                    <div className="space-y-3 pt-2 border-t border-slate-200/80">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-600">Critério de Data:</span>
                          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 p-0.5 bg-white">
                            <button
                              type="button"
                              onClick={() => setDateFilterType('admission')}
                              className={`px-3 py-1 rounded-md font-bold transition-all cursor-pointer ${dateFilterType === 'admission' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              Período de Admissão
                            </button>
                            <button
                              type="button"
                              onClick={() => setDateFilterType('resignation')}
                              className={`px-3 py-1 rounded-md font-bold transition-all cursor-pointer ${dateFilterType === 'resignation' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              Período de Desligamento
                            </button>
                            <button
                              type="button"
                              onClick={() => setDateFilterType('cycle')}
                              className={`px-3 py-1 rounded-md font-bold transition-all cursor-pointer ${dateFilterType === 'cycle' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              Ciclo Completo / Vigência Ativa (BPR)
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setDateFilterType('cycle');
                            setIsPeriodFilterActive(true);
                            setPeriodStartDate('2026-01-01');
                            setPeriodEndDate('2026-06-30');
                            setSelectedStatus('active');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 text-xs font-black transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                          title="Preenche automaticamente 01/01/2026 a 30/06/2026 com status ativo para elegibilidade BPR"
                        >
                          <CheckCircle2 size={13} className="text-emerald-600" />
                          <span>✨ Preset BPR: 1º Semestre 2026 (01/01 a 30/06)</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                            {dateFilterType === 'cycle' ? 'Início do Ciclo (Admitido até)' : dateFilterType === 'admission' ? 'Data Inicial (A partir de)' : 'Desligamento (A partir de)'}
                          </label>
                          <input
                            type="date"
                            value={periodStartDate}
                            onChange={e => setPeriodStartDate(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                            {dateFilterType === 'cycle' ? 'Término do Ciclo (Sem rescisão antes de)' : dateFilterType === 'admission' ? 'Data Final (Até)' : 'Desligamento (Até)'}
                          </label>
                          <input
                            type="date"
                            value={periodEndDate}
                            onChange={e => setPeriodEndDate(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                          />
                        </div>
                      </div>
                      {dateFilterType === 'cycle' && (
                        <p className="text-[11px] text-emerald-800 bg-emerald-50/90 p-2.5 rounded-xl border border-emerald-200">
                          💡 <strong>Elegibilidade de Ciclo BPR:</strong> Filtra colaboradores admitidos até o início do ciclo ({periodStartDate ? periodStartDate.split('-').reverse().join('/') : '01/01/2026'}) que continuaram ativos no quadro sem demissão até o encerramento do semestre ({periodEndDate ? periodEndDate.split('-').reverse().join('/') : '30/06/2026'}).
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 3. FILTROS DE ESCOPO DA EQUIPE (EMPRESA, SETOR, REGIME) */}
              {sourceMode === 'all_scope' && (
                <div className="space-y-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <Filter size={14} className="text-amber-600" />
                      3. Filtros de Empresa, Setor e Regime ({criteriaEmployees.length} de {employees.length} no recorte)
                    </span>
                  </h3>

                  {/* Filtro Empresa */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-bold uppercase text-slate-500">Filtrar por Empresa Contratante</label>
                      <div className="flex items-center gap-2 text-[10px] font-bold">
                        <button onClick={() => setSelectedCompanies([...companies])} className="text-amber-600 hover:underline cursor-pointer">Todas</button>
                        <span className="text-slate-300">|</span>
                        <button onClick={() => setSelectedCompanies([])} className="text-slate-400 hover:underline cursor-pointer">Limpar</button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {companies.map(c => {
                        const sel = selectedCompanies.includes(c);
                        return (
                          <button
                            key={c}
                            onClick={() => setSelectedCompanies(sel ? selectedCompanies.filter(x => x !== c) : [...selectedCompanies, c])}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${sel ? 'bg-amber-500 text-slate-950 font-black border-amber-500 shadow-xs' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                          >
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Filtro Vínculo / Regime */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-bold uppercase text-slate-500">Filtrar por Regime / Tipo de Vínculo</label>
                      <div className="flex items-center gap-2 text-[10px] font-bold">
                        <button onClick={() => setSelectedLinkTypes([...linkTypes])} className="text-amber-600 hover:underline cursor-pointer">Todos</button>
                        <span className="text-slate-300">|</span>
                        <button onClick={() => setSelectedLinkTypes([])} className="text-slate-400 hover:underline cursor-pointer">Limpar</button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {linkTypes.map(l => {
                        const sel = selectedLinkTypes.includes(l);
                        return (
                          <button
                            key={l}
                            onClick={() => setSelectedLinkTypes(sel ? selectedLinkTypes.filter(x => x !== l) : [...selectedLinkTypes, l])}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${sel ? 'bg-amber-500 text-slate-950 font-black border-amber-500 shadow-xs' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                          >
                            {l}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Filtro Setor */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-bold uppercase text-slate-500">Filtrar por Setor / Departamento</label>
                      <div className="flex items-center gap-2 text-[10px] font-bold">
                        <button onClick={() => setSelectedDepartments([...departments])} className="text-amber-600 hover:underline cursor-pointer">Todos</button>
                        <span className="text-slate-300">|</span>
                        <button onClick={() => setSelectedDepartments([])} className="text-slate-400 hover:underline cursor-pointer">Limpar</button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {departments.map(d => {
                        const sel = selectedDepartments.includes(d);
                        return (
                          <button
                            key={d}
                            onClick={() => setSelectedDepartments(sel ? selectedDepartments.filter(x => x !== d) : [...selectedDepartments, d])}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer ${sel ? 'bg-amber-500 text-slate-950 font-black border-amber-500' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}`}
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Filtro por Camada / Perfil BPR */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-bold uppercase text-slate-500">Filtrar por Perfil / Camada BPR</label>
                      <div className="flex items-center gap-2 text-[10px] font-bold">
                        <button onClick={() => setSelectedCamadas([...camadas])} className="text-amber-600 hover:underline cursor-pointer">Todas</button>
                        <span className="text-slate-300">|</span>
                        <button onClick={() => setSelectedCamadas([])} className="text-slate-400 hover:underline cursor-pointer">Limpar</button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {camadas.map(c => {
                        const sel = selectedCamadas.includes(c);
                        const count = camadaCounts[c] || 0;
                        return (
                          <button
                            key={c}
                            onClick={() => setSelectedCamadas(sel ? selectedCamadas.filter(x => x !== c) : [...selectedCamadas, c])}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${sel ? 'bg-amber-500 text-slate-950 font-black border-amber-500 shadow-xs' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                          >
                            <span>{c}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-black ${sel ? 'bg-slate-950 text-amber-400' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Filtro por Nível de Enquadramento */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-bold uppercase text-slate-500">Filtrar por Nível de Enquadramento</label>
                      <div className="flex items-center gap-2 text-[10px] font-bold">
                        <button onClick={() => setSelectedNiveis([...niveis])} className="text-amber-600 hover:underline cursor-pointer">Todos</button>
                        <span className="text-slate-300">|</span>
                        <button onClick={() => setSelectedNiveis([])} className="text-slate-400 hover:underline cursor-pointer">Limpar</button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {niveis.map(n => {
                        const sel = selectedNiveis.includes(n);
                        const count = nivelCounts[n] || 0;
                        return (
                          <button
                            key={n}
                            onClick={() => setSelectedNiveis(sel ? selectedNiveis.filter(x => x !== n) : [...selectedNiveis, n])}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${sel ? 'bg-amber-500 text-slate-950 font-black border-amber-500 shadow-xs' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                          >
                            <span>Nível {n}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-black ${sel ? 'bg-slate-950 text-amber-400' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* MÚLTIPLA SELEÇÃO INDIVIDUAL POR CHECKBOXES DENTRO DO RECORTE */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                      <CheckSquare size={14} className="text-blue-600" />
                      <span>Seleção Individual em Lote</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Refine quais colaboradores dentro do filtro serão incluídos nos PDFs gerados.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-slate-900 text-amber-400 text-[11px] font-black self-start sm:self-auto">
                    Selecionados: {targetEmployees.length} de {criteriaEmployees.length}
                  </span>
                </div>

                {/* Busca rápida + Ações em massa */}
                <div className="flex flex-col md:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchEmployeeQuery}
                      onChange={e => setSearchEmployeeQuery(e.target.value)}
                      placeholder="Buscar por nome, razão social, CNPJ/CPF, empresa ou cargo..."
                      className="w-full min-h-[44px] bg-white border border-slate-300 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                    />
                    {searchEmployeeQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchEmployeeQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                        aria-label="Limpar busca"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAllVisibleEmployees}
                      disabled={criteriaEmployees.length === 0}
                      className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-slate-700 hover:text-blue-700 disabled:opacity-40 transition-all cursor-pointer"
                    >
                      Marcar todos
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectVisibleEmployees}
                      disabled={criteriaEmployees.length === 0}
                      className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-600 disabled:opacity-40 transition-all cursor-pointer"
                    >
                      Desmarcar visíveis
                    </button>
                    <button
                      type="button"
                      onClick={handleInvertVisibleEmployees}
                      disabled={criteriaEmployees.length === 0}
                      className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-600 disabled:opacity-40 transition-all cursor-pointer"
                    >
                      Inverter
                    </button>
                  </div>
                </div>

                {/* Lista com Checkboxes */}
                {criteriaEmployees.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 bg-white rounded-xl border border-dashed border-slate-300">
                    Nenhum colaborador encontrado para os filtros aplicados no recorte atual.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {criteriaEmployees.map(emp => {
                      const isChecked = selectedIdSet.has(emp.id);
                      const identity = resolveProfilePdfIdentity(emp);
                      const stLower = String(emp.status || '').toLowerCase();
                      const isInactive = stLower === 'inativo' || stLower === 'desligado' || stLower === 'demitido' || Boolean((emp as Employee & { active?: boolean }).active === false);
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => handleToggleEmployeeCheckbox(emp.id)}
                          aria-pressed={isChecked}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-all cursor-pointer ${isChecked
                            ? 'bg-blue-50/70 border-blue-300 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100/70'
                            }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-all ${isChecked
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-300 text-transparent'
                                }`}
                            >
                              <Check size={12} strokeWidth={3} />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-slate-900 truncate">
                                {identity.headerTitle}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {emp.company || 'Sem empresa'} &bull; {emp.department || 'Sem setor'} &bull; {emp.linkType || 'Sem regime'}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0 ${isInactive
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-emerald-100 text-emerald-800'
                              }`}
                          >
                            {emp.status || (isInactive ? 'Inativo' : 'Ativo')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 4. OPÇÕES EXECUTIVAS DO RELATÓRIO (VALORES FINANCEIROS, CARDS, ASSINATURAS) */}
              {reportMode === 'general' && (
                <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-800 block">
                    4. Opções e Seções do Relatório
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={includeFinancials}
                        onChange={e => setIncludeFinancials(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300 mt-0.5 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold text-slate-800 block">Exibir Valores Financeiros</span>
                        <span className="text-[10px] text-slate-500 block">Remuneração / honorários contratuais e somatório</span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={includeSummaryCards}
                        onChange={e => setIncludeSummaryCards(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300 mt-0.5 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold text-slate-800 block">Cards de Indicadores</span>
                        <span className="text-[10px] text-slate-500 block">Headcount, CLT vs PJ, ativos/inativos e massa salarial</span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={includeSignatures}
                        onChange={e => setIncludeSignatures(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300 mt-0.5 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold text-slate-800 block">Bloco de Assinaturas</span>
                        <span className="text-[10px] text-slate-500 block">Campos formais de validação de RH e Diretoria</span>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              {/* Opções das Fichas Cadastrais Completas */}
              {reportMode === 'full' && (
                <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Módulos a Incluir em Cada Ficha Cadastral (Paridade com Dossiê Individual)
                    </h3>
                    <span className="text-[10px] font-bold text-slate-500">
                      1 ficha completa por página &bull; Blindagem PJ/MEI ativa
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includePersonal} onChange={e => setIncludePersonal(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>1. Dados Pessoais / PJ</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeContractual} onChange={e => setIncludeContractual(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>2. Contratuais &amp; Vínculo</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeAddressContact} onChange={e => setIncludeAddressContact(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>3. Endereço &amp; Contato</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeBanking} onChange={e => setIncludeBanking(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>4. Bancários &amp; PIX</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeRemuneration} onChange={e => setIncludeRemuneration(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>5. Remuneração / Honorários</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeTrajectory} onChange={e => setIncludeTrajectory(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>6. Trajetória &amp; Evolução</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeCostsHistory} onChange={e => setIncludeCostsHistory(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>7. Histórico de Custos</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeCostsChart} onChange={e => setIncludeCostsChart(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>8. Gráfico SVG (Impressão)</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-bold text-slate-700">
                      <input type="checkbox" checked={includeLoans} onChange={e => setIncludeLoans(e.target.checked)} className="w-4 h-4 text-amber-500 rounded border-slate-300" />
                      <span>9. Empréstimos Corporativos</span>
                    </label>
                    <label
                      className={`flex items-center gap-2 min-h-[40px] px-2.5 py-1.5 rounded-xl border font-bold transition-opacity ${
                        includeLoans
                          ? 'bg-white border-slate-200 text-slate-700 cursor-pointer'
                          : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={includeLoans && includeLoanInstallments}
                        disabled={!includeLoans}
                        onChange={e => setIncludeLoanInstallments(e.target.checked)}
                        className="w-4 h-4 text-amber-500 rounded border-slate-300"
                      />
                      <span>9b. Extrato de Parcelas (Empréstimos)</span>
                    </label>
                  </div>

                  {fullProgress && (
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center gap-2.5 text-xs text-blue-900 font-bold">
                      <Loader2 size={15} className="animate-spin text-blue-600 shrink-0" />
                      <span>
                        {fullProgress.total > 0 && fullProgress.current > 0
                          ? `Processando ficha ${fullProgress.current} de ${fullProgress.total}: ${fullProgress.currentName}`
                          : fullProgress.currentName}
                      </span>
                    </div>
                  )}

                  {fullExportError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs text-rose-800 font-bold">
                      <AlertCircle size={15} className="text-rose-600 shrink-0" />
                      <span>{fullExportError}</span>
                    </div>
                  )}
                </div>
              )}

              {(reportMode === 'full' || reportMode === 'audit') && domainScope !== 'juridico_pj' && (
                <div className="space-y-2 bg-white p-4 rounded-2xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Base de Cálculo dos Custos (CLT / Estágio)
                    </h3>
                    <span className="text-[10px] font-bold text-slate-500">
                      Marque uma ou as duas opções — com ambas, Desembolso da Empresa é exibido na última coluna
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <button
                      type="button"
                      onClick={toggleCompanyDisbursement}
                      className={`text-left p-3 min-h-[44px] rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                        includeCompanyDisbursement
                          ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span className={`mt-0.5 shrink-0 ${includeCompanyDisbursement ? 'text-emerald-600' : 'text-slate-400'}`}>
                        {includeCompanyDisbursement ? <CheckSquare size={16} /> : <Square size={16} />}
                      </span>
                      <div>
                        <div className="font-black text-slate-900">
                          Total de Desembolso da Empresa
                        </div>
                        <div className="text-[10px] text-slate-600 mt-0.5">
                          Todos os custos (Proventos + FGTS + Retidos + Benefícios, abatendo VT 6%/Faltas)
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={toggleEmployeeReceived}
                      className={`text-left p-3 min-h-[44px] rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                        includeEmployeeReceived
                          ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/20'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span className={`mt-0.5 shrink-0 ${includeEmployeeReceived ? 'text-amber-600' : 'text-slate-400'}`}>
                        {includeEmployeeReceived ? <CheckSquare size={16} /> : <Square size={16} />}
                      </span>
                      <div>
                        <div className="font-black text-slate-900">
                          Somente Recebido pelo Colaborador
                        </div>
                        <div className="text-[10px] text-slate-600 mt-0.5">
                          Líquido da folha + Adiantamento + Benefícios (sem INSS/IRRF/FGTS retidos)
                        </div>
                      </div>
                    </button>
                  </div>
                </div>
              )}

            </div>

            {/* Footer */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={isExportingFull}
                className="px-5 py-2.5 min-h-[44px] bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs uppercase cursor-pointer transition-colors text-center disabled:opacity-50"
              >
                Cancelar
              </button>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {reportMode === 'general' && exportFormat === 'pdf' ? (
                  <>
                    <button
                      type="button"
                      onClick={handleExportBatchPDF}
                      disabled={targetEmployees.length === 0}
                      className="px-4 py-2.5 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold rounded-xl text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                      title="Abrir pré-visualização formatada para impressão direta ou salvar como PDF"
                    >
                      <Printer size={15} />
                      <span>Visualizar Impressão</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportGeneralPdf}
                      disabled={targetEmployees.length === 0}
                      className="px-6 py-2.5 min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs uppercase tracking-wider shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                      title="Baixar arquivo PDF vetorial oficial timbrado"
                    >
                      <Download size={15} />
                      <span>Baixar Arquivo PDF ({targetEmployees.length})</span>
                    </button>
                  </>
                ) : reportMode === 'full' && exportFormat === 'pdf' ? (
                  <>
                    <button
                      type="button"
                      onClick={handlePrintFullProfiles}
                      disabled={targetEmployees.length === 0 || isExportingFull}
                      className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold rounded-xl text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                      title="Abrir pré-visualização HTML formatada (1 ficha por página) para imprimir ou salvar PDF pelo navegador"
                    >
                      <Printer size={15} />
                      <span>Visualizar / Imprimir ({targetEmployees.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadConsolidatedFullPdf}
                      disabled={targetEmployees.length === 0 || isExportingFull}
                      className="px-4 py-2.5 min-h-[44px] bg-blue-600 hover:bg-blue-500 text-white font-black rounded-xl text-xs uppercase flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/20 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                      title="Gerar e baixar 1 arquivo PDF único consolidando todas as fichas selecionadas (1 ficha por página)"
                    >
                      {isExportingFull ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                      <span>Baixar PDF Único ({targetEmployees.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadZipFullPdfs}
                      disabled={targetEmployees.length === 0 || isExportingFull}
                      className="px-4 py-2.5 min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs uppercase flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                      title="Baixar 1 arquivo .ZIP contendo todas as fichas individuais em PDF em um único download"
                    >
                      {isExportingFull ? <Loader2 size={15} className="animate-spin" /> : <FolderArchive size={15} />}
                      <span>Baixar ZIP ({targetEmployees.length} PDFs)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadIndividualFullPdfs}
                      disabled={targetEmployees.length === 0 || isExportingFull}
                      className="px-4 py-2.5 min-h-[44px] bg-teal-700 hover:bg-teal-600 text-white font-black rounded-xl text-xs uppercase flex items-center justify-center gap-1.5 shadow-md shadow-teal-700/20 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
                      title="Baixar cada PDF separadamente diretamente pelo navegador"
                    >
                      {isExportingFull ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                      <span>Baixar Soltos ({targetEmployees.length})</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={exportFormat === 'pdf' ? handleExportBatchPDF : handleExportBatchCSV}
                    disabled={targetEmployees.length === 0}
                    className="flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] bg-gradient-to-r from-amber-400 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-black rounded-xl text-xs uppercase shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    {exportFormat === 'pdf' ? <Printer size={15} /> : <FileSpreadsheet size={15} />}
                    <span>
                      {exportFormat === 'pdf'
                        ? (reportMode === 'audit' ? `Gerar PDF de Auditoria (${targetEmployees.length} Contratados)` : `Gerar Fichas em PDF (${targetEmployees.length})`)
                        : `Exportar Planilha CSV Consolidada (${targetEmployees.length})`
                      }
                    </span>
                  </button>
                )}
              </div>
            </div>

          </div>
    </div >
  );
}
