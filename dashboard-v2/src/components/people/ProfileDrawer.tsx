"use client";

import { useState, useEffect, useRef } from "react";
import { X, UserRound, MapPin, GraduationCap, Loader2, Save, Upload, PenBox, CheckCircle2, Files, FileText, Trash2, ExternalLink, Briefcase, Coins, AlertCircle, Phone, Home, Building2, Search, Plus, Copy, Database, ArrowUpRight, ArrowDownRight, ArrowLeftRight, Network, Edit3, Filter, Download, BarChart3, Link as LinkIcon, KeyRound, ShieldAlert, CheckSquare, Square, Shield, Users, LayoutGrid, List, SlidersHorizontal, Sparkles, Clock } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, LabelList, CartesianGrid } from 'recharts';
import { Employee, EmploymentContract, MonthlyCost, getRemunerationLabel, AuditIssue, RelationshipNature, EmployeeSystemAccess, SystemItem, inferEntityType, resolveIsPjEmployment } from "@/types/loans";
import { PeopleService } from "@/services/people.service";
import { PeopleHRService, calculateRowFinancials, resolveCltCostTotal } from "@/services/people-hr.service";
import {
  buildCompetenciaMilestoneMap,
  classifyHistoryEventCategory,
  detectProfileHistoryChanges,
  formatHistoryEventDisplayType,
  MILESTONE_VISUALS,
} from "@/services/people-history-milestones.service";
import { EmploymentBondTimeline } from "./EmploymentBondTimeline";
import { LoansService, formatCurrency } from "@/services/loans.service";
import { PaymentsService, type EmployeeLoanInstallmentItem } from "@/services/payments.service";
import { useDataMode } from "@/contexts/DataModeContext";
import { isExternalEntity, formatCompanyTime, calculateCombinedCompanyTime, RELATIONSHIP_NATURE_LABELS } from "./PeopleBadges";
import { ProfileExportModal } from "./ProfileExportModal";
import { ClearCostHistoryModal } from "./ClearCostHistoryModal";
import { SystemsCatalogService } from "@/services/systems-catalog.service";
import { OffboardingChecklistModal } from "./OffboardingChecklistModal";
import { SystemAppIcon } from "./SystemAppIcon";
import { GRUPO_EMPRESAS, formatPjRole } from "@/types/loans";
import { PjContractAdditiveModal } from "./PjContractAdditiveModal";
import { PjAdditiveService } from "@/services/pj-additive.service";

interface HistoryItem {
  id: string;
  employee_id?: string;
  event_type: string;
  change_date: string;
  previous_value?: string;
  new_value?: string;
  observations?: string;
  created_at?: string;
}

const MERGE_FIELDS = [
  { key: 'name', label: 'Representante' },
  { key: 'document_id', label: 'CPF' },
  { key: 'document_rg', label: 'RG' },
  { key: 'corporate_name', label: 'Razão Social' },
  { key: 'pj_type', label: 'CNPJ' },
  { key: 'linkType', label: 'Regime' },
  { key: 'company', label: 'Empresa' },
  { key: 'remuneration_fixed', label: 'Valor Contrato', isCurrency: true },
  { key: 'remuneration_bonus', label: 'Bônus', isCurrency: true },
  { key: 'remuneration_connectivity', label: 'Conectividade', isCurrency: true },
  { key: 'remuneration_incentives', label: 'Incentivos', isCurrency: true },
  { key: 'email', label: 'E-mail Pessoal' },
  { key: 'phone', label: 'Telefone Pessoal' },
  { key: 'email_professional', label: 'E-mail Profissional' },
  { key: 'phone_professional', label: 'Telefone Profissional' },
  { key: 'zip_code', label: 'CEP Residencial' },
  { key: 'street', label: 'Logradouro' },
  { key: 'number', label: 'Número' },
  { key: 'neighborhood', label: 'Bairro' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF' },
  { key: 'status', label: 'Status Cadastral' },
  { key: 'resignation_date', label: 'Data de Encerramento / Distrato', isDate: true },
  { key: 'status_end_date', label: 'Fim de Status', isDate: true },
  { key: 'start_date', label: 'Início Contrato', isDate: true },
  { key: 'contract_expiry_date', label: 'Vencimento Contrato', isDate: true },
  { key: 'job_role', label: 'Escopo' },
  { key: 'department', label: 'Setor / Departamento' },
  { key: 'department_start_date', label: 'Início no Setor/Escopo', isDate: true },
  { key: 'responsible_name', label: 'Nome do Responsável' },
  { key: 'responsible_cpf', label: 'CPF do Responsável' },
  { key: 'degree', label: 'Grau de Instrução' },
];

const parseVerbasAdicionaisList = (rawVerbas: any): { name: string; value: number }[] => {
  if (!rawVerbas || typeof rawVerbas !== 'object') return [];
  const internalMetaKeys = new Set([
    'valor_vr', 'valor_vt', 'valor_cesta', 'valor_ajuda_custo', 'valor_gps',
    'valor_fgts', 'valor_bruto', 'valor_liquido', 'valor_desconto', 'valor_ferias',
    'valor_dec_terceiro', 'valor_seguro', 'custom_values', 'inss_empregado',
    'irrf_empregado', 'salario_familia', 'inss', 'irrf', 'fgts'
  ]);
  const list: { name: string; value: number }[] = [];
  Object.entries(rawVerbas).forEach(([name, val]) => {
    if (internalMetaKeys.has(name.toLowerCase())) return;
    const num = typeof val === 'number' ? val : parseFloat(String(val));
    if (!isNaN(num) && Number.isFinite(num) && typeof val !== 'object') {
      list.push({ name, value: num });
    }
  });
  return list;
};

interface ProfileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  employeeId?: string; // Se undef, é modo Criação
  onDataChanged?: (id?: string) => void;
  isTestMode?: boolean;
  setores?: string[];
  initialTab?: 'pessoal' | 'endereco' | 'complementar' | 'fichaExecutiva' | 'trajetoria' | 'custo' | 'auditoria' | 'acessos' | 'bpr';
  initialEditMode?: boolean;
  defaultLinkType?: 'CLT' | 'PJ';
  onOpenBatchAudit?: () => void;
  onOpenCompetenciasList?: (employeeName?: string, competencia?: string) => void;
}

export function ProfileDrawer({ isOpen, onClose, employeeId, onDataChanged, isTestMode: propIsTestMode, setores = [], initialTab = 'pessoal', initialEditMode = false, defaultLinkType = 'CLT', onOpenBatchAudit, onOpenCompetenciasList }: ProfileDrawerProps) {
  const { isTestMode: contextIsTestMode } = useDataMode();
  const isTestMode = propIsTestMode ?? contextIsTestMode;
  
  const [profile, setProfile] = useState<Partial<Employee>>({});
  const isPJ = resolveIsPjEmployment(profile) || isExternalEntity(inferEntityType(profile));
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Abas: 'pessoal', 'endereco', 'complementar', 'fichaExecutiva', 'trajetoria', 'custo', 'auditoria', 'acessos', 'bpr'
  const [activeTab, setActiveTab] = useState<'pessoal' | 'endereco' | 'complementar' | 'fichaExecutiva' | 'trajetoria' | 'custo' | 'auditoria' | 'acessos' | 'bpr'>(initialTab);

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab, employeeId]);
  const [isOffboardingOpen, setIsOffboardingOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [bonds, setBonds] = useState<EmploymentContract[]>([]);
  const [costs, setCosts] = useState<MonthlyCost[]>([]);
  const [auditIssues, setAuditIssues] = useState<AuditIssue[]>([]);
  const [loanSummary, setLoanSummary] = useState<{ totalTaken: number; totalReceived: number; balance: number } | null>(null);
  const [loanInstallments, setLoanInstallments] = useState<EmployeeLoanInstallmentItem[]>([]);
  const [bprYear, setBprYear] = useState<number>(new Date().getFullYear());

  // PJ Contract Additive & ZapSign state
  const [isPjAdditiveModalOpen, setIsPjAdditiveModalOpen] = useState(false);
  const [isPjAdditiveStandalone, setIsPjAdditiveStandalone] = useState(false);
  const [pjAdditiveChangeData, setPjAdditiveChangeData] = useState<{
    previousRemuneration?: number;
    newRemuneration?: number;
    previousRole?: string;
    newRole?: string;
  }>({});
  const bypassAdditiveCheckRef = useRef(false);

  // Auditoria quick cost editor state
  const [editingCost, setEditingCost] = useState<MonthlyCost | null>(null);
  const [editingCostCompetencia, setEditingCostCompetencia] = useState('');
  const [editingCostType, setEditingCostType] = useState<'CLT' | 'MEI'>('CLT');
  const [editingCostFixo, setEditingCostFixo] = useState(0);
  const [editingCostBonus, setEditingCostBonus] = useState(0);
  const [editingCostComissao, setEditingCostComissao] = useState(0);
  const [editingCostIncentivos, setEditingCostIncentivos] = useState(0);
  const [editingCostConectividade, setEditingCostConectividade] = useState(0);
  const [editingCostGlosaBase, setEditingCostGlosaBase] = useState(0);
  const [editingCostGlosaBonus, setEditingCostGlosaBonus] = useState(0);
  const [editingCostDeducoes, setEditingCostDeducoes] = useState(0);
  const [editingCostHolerite, setEditingCostHolerite] = useState(0);
  const [editingCostAdiantamento, setEditingCostAdiantamento] = useState(0);
  const [editingCostHoraExtra, setEditingCostHoraExtra] = useState(0);
  const [editingCostAdicionalNot, setEditingCostAdicionalNot] = useState(0);
  const [editingCostVR, setEditingCostVR] = useState(0);
  const [editingCostVT, setEditingCostVT] = useState(0);
  const [editingCostCesta, setEditingCostCesta] = useState(0);
  const [editingCostFerias, setEditingCostFerias] = useState(0);
  const [editingCostRescisao, setEditingCostRescisao] = useState(0);
  const [editingCostDecimoTerceiro, setEditingCostDecimoTerceiro] = useState(0);
  const [editingCostDescontos, setEditingCostDescontos] = useState(0);
  const [editingCostFaltas, setEditingCostFaltas] = useState(0);
  const [editingCostDiasFaltas, setEditingCostDiasFaltas] = useState(0);
  const [editingCostConsignado, setEditingCostConsignado] = useState(0);
  const [editingCostBancoHoras, setEditingCostBancoHoras] = useState(0);
  const [editingCostObservacao, setEditingCostObservacao] = useState('');
  const [isParsingPayroll, setIsParsingPayroll] = useState(false);
  const [saveCostError, setSaveCostError] = useState<string | null>(null);

  // Estados para verbas adicionais extra-folha customizadas
  const [verbaDetailModal, setVerbaDetailModal] = useState<{
    title: string;
    items: { label: string; total: number; average: number }[];
    total: number;
    average: number;
  } | null>(null);
  const [editingCostVerbasAdicionais, setEditingCostVerbasAdicionais] = useState<{ name: string; value: number }[]>([]);
  const [newVerbaName, setNewVerbaName] = useState('');
  const [newVerbaValue, setNewVerbaValue] = useState(0);

  // Estados dos filtros de período e data
  const [costPeriodFilter, setCostPeriodFilter] = useState<'all' | '3m' | '6m' | '12m' | 'custom'>('all');
  const [costSelectedYears, setCostSelectedYears] = useState<string[]>([]);
  const [costSelectedMonths, setCostSelectedMonths] = useState<string[]>([]);
  const [costViewMode, setCostViewMode] = useState<'table' | 'cards'>('table');
  const [showDetailedVerbas, setShowDetailedVerbas] = useState<boolean>(false);
  const [isClearHistoryModalOpen, setIsClearHistoryModalOpen] = useState(false);
  const [isSearchingCEP, setIsSearchingCEP] = useState(false);
  const [cepError, setCepError] = useState<string | null>(null);
  const [isSearchingCNPJCEP, setIsSearchingCNPJCEP] = useState(false);
  const [cnpjCepError, setCnpjCepError] = useState<string | null>(null);
  const [isParsingContract, setIsParsingContract] = useState(false);
  const [serviceLocations, setServiceLocations] = useState<string[]>([]);

  // Estados para busca de colaboradores cadastrados
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportOnlyCosts, setExportOnlyCosts] = useState(false);
  const [isSearchExistingOpen, setIsSearchExistingOpen] = useState(false);
  const [isDiannaImportOpen, setIsDiannaImportOpen] = useState(false);
  const [diannaResults, setDiannaResults] = useState<any[]>([]);
  const [selectedDiannaRows, setSelectedDiannaRows] = useState<number[]>([]);
  const [isImportingDianna, setIsImportingDianna] = useState(false);
  const [diannaSearchFilter, setDiannaSearchFilter] = useState('');
  const [allEmployees, setAllEmployees] = useState<Employee[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchingExisting, setIsSearchingExisting] = useState(false);
  const [newRelEmployeeId, setNewRelEmployeeId] = useState("");
  const [newRelType, setNewRelType] = useState<"equivalent" | "orientadora" | "apoiada">("equivalent");

  // Estados para mesclagem de dados (PDF vs Banco)
  const [pendingMerge, setPendingMerge] = useState<{
    existingProfile: Partial<Employee>;
    incomingData: Partial<Employee>;
    existingHistory: HistoryItem[];
    existingBonds: EmploymentContract[];
    existingCosts: MonthlyCost[];
    fileLink?: string;
    contractDate?: string;
  } | null>(null);
  const [selectedMergeFields, setSelectedMergeFields] = useState<Record<string, 'existing' | 'incoming'>>({});
  const [pendingHistoryItems, setPendingHistoryItems] = useState<any[]>([]);

  // Vínculos & Histórico CRUD
  const [editingBond, setEditingBond] = useState<Partial<EmploymentContract> | null>(null);
  const [isSavingBond, setIsSavingBond] = useState(false);
  const [editingHistoryItem, setEditingHistoryItem] = useState<Partial<HistoryItem> | null>(null);
  const [isSavingHistoryItem, setIsSavingHistoryItem] = useState(false);
  const [includeThirdPartyAndFgts, setIncludeThirdPartyAndFgts] = useState(true);

  const handleSaveBond = async (bondData: Partial<EmploymentContract>) => {
    if (!profile.id) {
      alert("Salve a ficha cadastral do contratado antes de gerenciar regimes.");
      return;
    }
    setIsSavingBond(true);
    try {
      if (bondData.id) {
        await PeopleHRService.updateEmploymentContract(bondData.id, bondData);
      } else {
        await PeopleHRService.insertEmploymentContract({
          ...bondData,
          employee_id: profile.id
        });
      }
      const updatedBonds = await PeopleHRService.getEmploymentContracts(profile.id);
      setBonds(updatedBonds || []);
      setEditingBond(null);
    } catch (err: any) {
      alert("Erro ao salvar regime: " + err.message);
    } finally {
      setIsSavingBond(false);
    }
  };

  const handleDeleteBond = async (bondId: string) => {
    if (!confirm("Tem certeza que deseja excluir esta transição de regime? Isso poderá alterar a linha do tempo do contratado.")) return;
    try {
      await PeopleHRService.deleteEmploymentContract(bondId);
      if (profile.id) {
        const updatedBonds = await PeopleHRService.getEmploymentContracts(profile.id);
        setBonds(updatedBonds || []);
      }
    } catch (err: any) {
      alert("Erro ao excluir regime: " + err.message);
    }
  };

  const handleSaveHistoryItem = async (histData: Partial<HistoryItem>) => {
    if (!profile.id) {
      alert("Salve a ficha cadastral do contratado antes de gerenciar o histórico.");
      return;
    }
    setIsSavingHistoryItem(true);
    try {
      const evType = histData.event_type || (isPJ ? 'Escopo' : 'Função');
      const chDate = histData.change_date || new Date().toISOString().split('T')[0];
      if (histData.id) {
        await PeopleService.updateHistoryItem(
          histData.id,
          {
            event_type: evType,
            change_date: chDate,
            previous_value: histData.previous_value,
            new_value: histData.new_value,
            observations: histData.observations,
          },
          isTestMode
        );
      } else {
        await PeopleService.insertHistoryItem(
          {
            employee_id: profile.id,
            event_type: evType,
            change_date: chDate,
            previous_value: histData.previous_value,
            new_value: histData.new_value,
            observations: histData.observations,
          },
          isTestMode
        );
      }
      const updatedHistory = await PeopleService.getEmployeeHistory(profile.id, isTestMode);
      setHistory(updatedHistory || []);
      setEditingHistoryItem(null);
    } catch (err: any) {
      alert("Erro ao salvar item do histórico: " + err.message);
    } finally {
      setIsSavingHistoryItem(false);
    }
  };

  const handleDeleteHistoryItem = async (histId: string) => {
    if (!confirm("Tem certeza que deseja excluir este evento do histórico?")) return;
    try {
      await PeopleService.deleteHistoryItem(histId, isTestMode);
      if (profile.id) {
        const updatedHistory = await PeopleService.getEmployeeHistory(profile.id, isTestMode);
        setHistory(updatedHistory || []);
      }
    } catch (err: any) {
      alert("Erro ao excluir item do histórico: " + err.message);
    }
  };

  const formatHistoryType = (type?: string) => {
    if (!type) return 'Escopo';
    const t = type.trim();
    if (t === 'Cargo' || t.toLowerCase() === 'cargo' || t.toLowerCase() === 'função') return 'Escopo';
    if (t === 'Remuneração' || t.toLowerCase() === 'remuneração') return 'Honorários';
    return t;
  };

  const formatHistoryObservations = (obs?: string) => {
    if (!obs) return '';
    let res = obs
      .replace(/\bCargo alterado\b/g, 'Escopo alterado')
      .replace(/\bCargo registrado\b/g, 'Escopo registrado')
      .replace(/\bCargo\b/g, 'Escopo')
      .replace(/\bcargo\b/g, 'escopo')
      .replace(/\bCARGO\b/g, 'ESCOPO')
      .replace(/\bFunção\b/g, 'Escopo')
      .replace(/\bfunção\b/g, 'escopo')
      .replace(/\bRemuneração\b/g, 'Honorários')
      .replace(/\bremuneração\b/g, 'honorários')
      .replace(/\bREMUNERAÇÃO\b/g, 'HONORÁRIOS')
      .replace(/\bSalário\b/g, 'Valor Contrato')
      .replace(/\bsalário\b/g, 'valor contrato');

    const isPjContract = resolveIsPjEmployment(profile);
    if (isPjContract) {
      res = res.replace(/'([^']+)'/g, (match, p1) => {
        const t = p1.trim();
        if (t && t !== '-' && !t.toLowerCase().startsWith('terceirizado') && !t.startsWith('R$') && !/^[\d.,/ -]+$/.test(t)) {
          return `'Terceirizado ${t}'`;
        }
        return match;
      });
    }
    return res;
  };

  useEffect(() => {
    if (isOpen) {
      if (employeeId) {
        setIsEditMode(Boolean(initialEditMode));
        fetchProfile(employeeId);
      } else {
        // Modo criação
        setProfile({
          company: 'MarBR',
          linkType: defaultLinkType,
          status: 'Ativo',
          remuneration: 0
        });
        setBonds([]);
        setCosts([]);
        setIsEditMode(true);
      }

      // Abre na tab correta se especificado na URL ou prop initialTab
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab');
        if (tab) {
          setActiveTab(tab as any);
        } else if (initialTab) {
          setActiveTab(initialTab);
        } else {
          setActiveTab('pessoal');
        }
      } else if (initialTab) {
        setActiveTab(initialTab);
      } else {
        setActiveTab('pessoal');
      }
    } else {
      // Limpar estado qnd fecha
      setProfile({});
      setError(null);
    }
  }, [isOpen, employeeId, isTestMode, initialTab, initialEditMode]);

  // Fetch distinct service locations for autocomplete
  useEffect(() => {
    if (isOpen) {
      PeopleService.getDistinctValues('service_location', isTestMode).then(setServiceLocations).catch(() => {});
    }
  }, [isOpen, isTestMode]);

  useEffect(() => {
    if (isOpen) {
      setIsSearchingExisting(true);
      PeopleHRService.getEmployeesForPeople({ mostrarInativos: true, isTestMode })
        .then(setAllEmployees)
        .catch(err => console.error("Erro ao buscar colaboradores", err))
        .finally(() => setIsSearchingExisting(false));
      SystemsCatalogService.fetchSystemsAsync().catch(() => {});
    }
  }, [isOpen, isTestMode]);

  const handleLoadExistingEmployee = async (id: string) => {
    setIsLoading(true);
    try {
      const [data, hist, bondsData, costsData] = await Promise.all([
        PeopleService.getEmployeeProfile(id, isTestMode),
        PeopleService.getEmployeeHistory(id, isTestMode),
        PeopleHRService.getEmploymentContracts(id),
        PeopleHRService.getMonthlyCosts(id)
      ]);
      if (!data) throw new Error("Contratado não encontrado");

      // Se for um novo cadastro e já houver dados preenchidos (ex: PDF importado), abre a mesclagem
      if (!profile.id && (profile.name || profile.document_id || profile.corporate_name)) {
        initializeMerge(data, profile as Employee, hist || [], bondsData || [], costsData || [], undefined);
        setIsSearchExistingOpen(false);
        return;
      }

      setProfile(data);
      setHistory(hist || []);
      setBonds(bondsData || []);
      setCosts(costsData || []);

      try {
        const loansEmps = await LoansService.getEmployees({ showAll: true }, isTestMode);
        const prevId = data.linked_previous_employee_id;
        const empLoan = loansEmps.find(e => e.id === id);
        const prevEmpLoan = prevId && data.is_unified_history !== false ? loansEmps.find(e => e.id === prevId) : undefined;
        const totalTaken = (empLoan?.totalTaken || 0) + (prevEmpLoan?.totalTaken || 0);
        const totalReceived = (empLoan?.totalReceived || 0) + (prevEmpLoan?.totalReceived || 0);
        const balance = (empLoan?.balance || 0) + (prevEmpLoan?.balance || 0);
        if (empLoan || prevEmpLoan) {
          setLoanSummary(
            totalTaken > 0 || totalReceived > 0 || balance > 0
              ? { totalTaken, totalReceived, balance }
              : null
          );
        } else {
          setLoanSummary(null);
        }
        const targetIds = prevId ? [id, prevId] : [id];
        const instByEmp = await PaymentsService.getInstallmentsByEmployeesBatch(targetIds, isTestMode);
        setLoanInstallments(targetIds.flatMap(tid => instByEmp[tid] || []));
      } catch {
        setLoanSummary(null);
        setLoanInstallments([]);
      }

      setIsEditMode(true);
      setIsSearchExistingOpen(false);
    } catch (err: any) {
      alert(err.message || "Erro ao carregar contratado");
    } finally {
      setIsLoading(false);
    }
  };

  const filteredEmployees = allEmployees.filter(emp => {
    const term = searchQuery.toLowerCase();
    const nameMatch = emp.name?.toLowerCase().includes(term);
    const roleMatch = emp.job_role?.toLowerCase().includes(term);
    const cpfMatch = emp.document_id?.replace(/\D/g, '').includes(term);
    const cnpjMatch = emp.pj_type?.replace(/\D/g, '').includes(term);
    return nameMatch || roleMatch || cpfMatch || cnpjMatch;
  });

  const [previousEmployeeProfile, setPreviousEmployeeProfile] = useState<Partial<Employee> | null>(null);
  const [previousCosts, setPreviousCosts] = useState<MonthlyCost[]>([]);
  const [previousHistory, setPreviousHistory] = useState<HistoryItem[]>([]);

  const fetchProfile = async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const [data, hist, bondsData, costsData] = await Promise.all([
        PeopleService.getEmployeeProfile(id, isTestMode),
        PeopleService.getEmployeeHistory(id, isTestMode),
        PeopleHRService.getEmploymentContracts(id),
        PeopleHRService.getMonthlyCosts(id)
      ]);
      setProfile(data || {});
      setBonds(bondsData || []);

      let mergedCosts = costsData || [];
      let mergedHistory = hist || [];
      setPreviousEmployeeProfile(null);
      setPreviousCosts([]);
      setPreviousHistory([]);

      if (data?.linked_previous_employee_id) {
        try {
          const [prevProfile, prevCosts, prevHist] = await Promise.all([
            PeopleService.getEmployeeProfile(data.linked_previous_employee_id, isTestMode),
            PeopleHRService.getMonthlyCosts(data.linked_previous_employee_id),
            PeopleService.getEmployeeHistory(data.linked_previous_employee_id, isTestMode)
          ]);
          if (prevProfile) setPreviousEmployeeProfile(prevProfile);
          if (prevCosts) setPreviousCosts(prevCosts);
          if (prevHist) setPreviousHistory(prevHist as any);

          if (prevCosts && prevCosts.length > 0 && data.is_unified_history !== false) {
            const currentComps = new Set((costsData || []).map((c: MonthlyCost) => c.competencia));
            const filteredPrev = prevCosts.filter((c: MonthlyCost) => !currentComps.has(c.competencia));
            mergedCosts = [...filteredPrev, ...(costsData || [])];
          }

          if (prevHist && prevHist.length > 0 && data.is_unified_history !== false) {
            const currentHistIds = new Set((hist || []).map(h => h.id));
            const filteredPrevHist = (prevHist as any[]).filter(h => !currentHistIds.has(h.id));
            mergedHistory = [...filteredPrevHist, ...(hist || [])].sort(
              (a, b) => new Date(b.change_date || b.created_at || 0).getTime() - new Date(a.change_date || a.created_at || 0).getTime()
            );
          }
        } catch (linkErr) {
          console.warn("Erro ao buscar dados do vinculo CLT/anterior:", linkErr);
        }
      }

      setCosts(mergedCosts);
      setHistory(mergedHistory);

      // Buscar posição de empréstimos corporativos (atual + vínculo anterior se unificado)
      try {
        const loansEmps = await LoansService.getEmployees({ showAll: true }, isTestMode);
        const prevId = data?.linked_previous_employee_id;
        const empLoan = loansEmps.find(e => e.id === id);
        const prevEmpLoan = prevId && data?.is_unified_history !== false ? loansEmps.find(e => e.id === prevId) : undefined;
        const totalTaken = (empLoan?.totalTaken || 0) + (prevEmpLoan?.totalTaken || 0);
        const totalReceived = (empLoan?.totalReceived || 0) + (prevEmpLoan?.totalReceived || 0);
        const balance = (empLoan?.balance || 0) + (prevEmpLoan?.balance || 0);
        if (empLoan || prevEmpLoan) {
          setLoanSummary(
            totalTaken > 0 || totalReceived > 0 || balance > 0
              ? { totalTaken, totalReceived, balance }
              : null
          );
        } else {
          setLoanSummary(null);
        }
        const targetIds = prevId ? [id, prevId] : [id];
        const instByEmp = await PaymentsService.getInstallmentsByEmployeesBatch(targetIds, isTestMode);
        setLoanInstallments(targetIds.flatMap(tid => instByEmp[tid] || []));
      } catch {
        setLoanSummary(null);
        setLoanInstallments([]);
      }
    } catch (err: unknown) {
      const error = err as Error;
      setError(error.message || 'Erro ao carregar Ficha RH');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      if (!profile.name || !profile.company) {
        throw new Error('Nome e Empresa são obrigatórios.');
      }

      // Validação de similaridade do local de prestação de serviços (Bug 1)
      let currentServiceLocation = profile.service_location;
      if (currentServiceLocation && currentServiceLocation.trim() !== '') {
        const cleanString = (str: string) => str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").trim();
        const cleanLoc = cleanString(currentServiceLocation);
        
        const similar = serviceLocations.find(loc => {
          const cleanExisting = cleanString(loc);
          return cleanExisting === cleanLoc && loc !== currentServiceLocation;
        });

        if (similar) {
          const confirmMsg = `O local de prestação '${currentServiceLocation}' é muito similar a '${similar}', que já existe no sistema.\n\nDeseja utilizar '${similar}' para manter a padronização dos dados?`;
          if (confirm(confirmMsg)) {
            currentServiceLocation = similar;
            profile.service_location = similar;
          }
        }
      }

      // Validação de e-mails com regex simples
      if (profile.email && !validateEmail(profile.email)) {
        throw new Error('E-mail pessoal inválido.');
      }
      if (profile.email_professional && !validateEmail(profile.email_professional)) {
        throw new Error('E-mail profissional inválido.');
      }

      // Validação de telefones (com DDD)
      if (profile.phone) {
        const cleanPhone = profile.phone.replace(/\D/g, '');
        if (cleanPhone.length < 10 || cleanPhone.length > 11) {
          throw new Error('Telefone pessoal deve conter exatamente 10 ou 11 dígitos (com DDD).');
        }
      }
      if (profile.phone_professional) {
        const cleanPhone = profile.phone_professional.replace(/\D/g, '');
        if (cleanPhone.length < 10 || cleanPhone.length > 11) {
          throw new Error('Telefone profissional deve conter exatamente 10 ou 11 dígitos (com DDD).');
        }
      }

      // Validação de CPF (Pessoal ou Responsável Legal)
      const isPJ = profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile));
      const cpfToValidate = isPJ
        ? (profile.responsible_cpf || (profile.document_id && profile.document_id.replace(/\D/g, '').length === 11 ? profile.document_id : ''))
        : profile.document_id;

      if (cpfToValidate) {
        const cleanCpf = cpfToValidate.replace(/\D/g, '');
        if (cleanCpf.length > 0) {
          if (cleanCpf.length !== 11) {
            throw new Error('CPF deve conter exatamente 11 dígitos.');
          }
          if (!isValidCPF(cpfToValidate)) {
            throw new Error('CPF inválido (dígitos verificadores incorretos).');
          }
        }
      }

      // Validação de CPF do responsável legal (se preenchido e for PJ)
      if (isPJ && profile.responsible_cpf) {
        const cleanRespCpf = profile.responsible_cpf.replace(/\D/g, '');
        if (cleanRespCpf.length > 0) {
          if (cleanRespCpf.length !== 11) {
            throw new Error('CPF do responsável deve conter exatamente 11 dígitos.');
          }
          if (!isValidCPF(profile.responsible_cpf)) {
            throw new Error('CPF do responsável inválido (dígitos verificadores incorretos).');
          }
        }
      }

      // Validação de CNPJ (se for PJ)
      if (profile.linkType === 'PJ') {
        if (!profile.pj_type) {
          throw new Error('CNPJ é obrigatório para contratados com regime PJ.');
        }
        const cleanCnpj = profile.pj_type.replace(/\D/g, '');
        if (cleanCnpj.length !== 14) {
          throw new Error('CNPJ da empresa deve conter exatamente 14 dígitos.');
        }
        if (!isValidCNPJ(profile.pj_type)) {
          throw new Error('CNPJ da empresa inválido (dígitos verificadores incorretos).');
        }
      }
      
      // Guarda os vínculos antigos antes de salvar, pois salvar sobrescreve a base de dados
      const oldProfile = employeeId ? await PeopleService.getEmployeeProfile(employeeId, isTestMode) : null;
      const oldRels = oldProfile?.relationships || [];

      // Se for PJ, checar se houve alterações contratuais relevantes para perguntar sobre Termo Aditivo (geração opcional)
      if (isPJ && oldProfile && employeeId && !bypassAdditiveCheckRef.current) {
        const prevAmount = (oldProfile.remuneration_fixed || oldProfile.remuneration || 0);
        const currentAmount = (profile.remuneration_fixed || profile.remuneration || 0);
        const prevRole = (oldProfile.job_role || '').trim();
        const currentRole = (profile.job_role || '').trim();
        const normalizedPrevRole = formatPjRole(prevRole).trim().toLowerCase();
        const normalizedCurrentRole = formatPjRole(currentRole).trim().toLowerCase();
        const prevCompany = (oldProfile.company || '').trim().toLowerCase();
        const currentCompany = (profile.company || '').trim().toLowerCase();

        const hasSignificantContractChange =
          (currentAmount > 0 && prevAmount > 0 && currentAmount !== prevAmount) ||
          (Boolean(currentRole) && Boolean(prevRole) && normalizedCurrentRole !== normalizedPrevRole) ||
          (Boolean(currentCompany) && Boolean(prevCompany) && currentCompany !== prevCompany);

        if (hasSignificantContractChange) {
          setIsSaving(false);
          setPjAdditiveChangeData({
            previousRemuneration: prevAmount,
            newRemuneration: currentAmount,
            previousRole: prevRole,
            newRole: currentRole,
          });
          setIsPjAdditiveStandalone(false);
          setIsPjAdditiveModalOpen(true);
          return;
        }
      }

      // Se for PJ, assegurar que o Escopo inicie com "Terceirizado "
      if (isPJ && profile.job_role) {
        profile.job_role = formatPjRole(profile.job_role);
      }

      const saved = await PeopleService.saveEmployeeProfile(profile, isTestMode, !employeeId);
      
      // Sincronização bidirecional de relacionamentos (Organograma)
      if (profile.relationships !== undefined) {
        // Envolvemos num try/catch para não quebrar o salvamento principal em caso de erro na sync
        try {
          await PeopleService.syncBidirectionalRelationships(saved.id, oldRels, profile.relationships, isTestMode);
        } catch (syncErr) {
          console.error("Erro ao sincronizar vínculos bidirecionais:", syncErr);
        }
      }
      
      // Se houver itens de histórico pendentes do merge, salvamos agora
      if (pendingHistoryItems.length > 0 && saved.id) {
        await Promise.all(
          pendingHistoryItems.map(item => 
            PeopleService.insertHistoryItem({ ...item, employee_id: saved.id }, isTestMode)
          )
        );
        // Atualiza a lista local de histórico
        const updatedHist = await PeopleService.getEmployeeHistory(saved.id, isTestMode);
        setHistory(updatedHist || []);
        setPendingHistoryItems([]);
      }

      // Registro automático de marcos de evolução (Remuneração, Função/Escopo, Camada, Nível, Grau)
      if (oldProfile && saved?.id) {
        try {
          const autoChanges = detectProfileHistoryChanges(oldProfile, profile, {
            changeDate: new Date().toISOString().split('T')[0],
            isPJ,
            skipRemunerationAndRole: bypassAdditiveCheckRef.current,
          });
          if (autoChanges.length > 0) {
            await Promise.all(
              autoChanges.map(item =>
                PeopleService.insertHistoryItem({ ...item, employee_id: saved.id }, isTestMode)
              )
            );
            const updatedHist = await PeopleService.getEmployeeHistory(saved.id, isTestMode);
            setHistory(updatedHist || []);
          }
        } catch (histErr) {
          console.error('Erro ao registrar histórico automático de evolução:', histErr);
        }
      }

      // Sincroniza estado local do drawer com o cargo/regime efetivamente salvo
      if (saved?.id) {
        setProfile(prev => ({
          ...prev,
          id: saved.id || prev.id,
          job_role: saved.job_role ?? prev.job_role,
          pj_type: isPJ ? (saved.pj_type ?? prev.pj_type) : undefined,
        }));
      }
      
      setIsEditMode(false);
      if (onDataChanged) onDataChanged(saved.id);
      
    } catch (err: unknown) {
      const error = err as Error;
      setError(error.message || 'Erro ao salvar os dados.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenStandalonePjAdditive = () => {
    const currentAmt = profile.remuneration_fixed || profile.remuneration || 0;
    const currentJobRole = profile.job_role || '';
    setPjAdditiveChangeData({
      previousRemuneration: currentAmt,
      newRemuneration: currentAmt,
      previousRole: currentJobRole,
      newRole: currentJobRole,
    });
    setIsPjAdditiveStandalone(true);
    setIsPjAdditiveModalOpen(true);
  };

  const handleSaveWithoutAdditive = async (overrides?: { newRemuneration?: number; newRole?: string }) => {
    setIsPjAdditiveModalOpen(false);
    if (overrides) {
      if (typeof overrides.newRemuneration === 'number' && !Number.isNaN(overrides.newRemuneration)) {
        profile.remuneration_fixed = overrides.newRemuneration;
        profile.remuneration =
          overrides.newRemuneration +
          (profile.remuneration_bonus || 0) +
          (profile.remuneration_commission || 0) +
          (profile.remuneration_connectivity || 0) +
          (profile.remuneration_incentives || 0);
      }
      if (typeof overrides.newRole === 'string' && overrides.newRole.trim()) {
        profile.job_role = overrides.newRole.trim();
      }
      setProfile({ ...profile });
    }
    bypassAdditiveCheckRef.current = true;
    try {
      await handleSave();
    } finally {
      bypassAdditiveCheckRef.current = false;
    }
  };

  const handleConfirmPjAdditive = async (data: {
    startDate: string;
    vigencia: string;
    additionalNotes?: string;
    newRemuneration: number;
    newRole: string;
  }) => {
    try {
      const updatedProfile = {
        ...profile,
        remuneration_fixed: data.newRemuneration,
        remuneration:
          data.newRemuneration +
          (profile.remuneration_bonus || 0) +
          (profile.remuneration_commission || 0) +
          (profile.remuneration_connectivity || 0) +
          (profile.remuneration_incentives || 0),
        job_role: formatPjRole(data.newRole),
      };

      const newLinks = PjAdditiveService.appendPendingAdditiveToLinks(
        profile.links_aditivos,
        { date: data.startDate, amount: data.newRemuneration, role: data.newRole }
      );
      updatedProfile.links_aditivos = newLinks;

      bypassAdditiveCheckRef.current = true;
      const saved = await PeopleService.saveEmployeeProfile(updatedProfile, isTestMode, !employeeId);
      bypassAdditiveCheckRef.current = false;

      if (saved?.id) {
        await PeopleService.insertHistoryItem({
          employee_id: saved.id,
          event_type: 'Aditivo PJ (ZapSign)',
          change_date: data.startDate,
          old_salary: pjAdditiveChangeData.previousRemuneration || 0,
          new_salary: data.newRemuneration,
          old_role: pjAdditiveChangeData.previousRole || null,
          new_role: formatPjRole(data.newRole),
          observations: `Minuta de Termo Aditivo PJ gerada para ZapSign (Pendente de Assinatura). De: R$ ${pjAdditiveChangeData.previousRemuneration || 0} -> Para: R$ ${data.newRemuneration.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}, Novo Escopo: ${formatPjRole(data.newRole)}. Vigência: ${data.vigencia}.${data.additionalNotes ? ' Observações: ' + data.additionalNotes : ''} (SLA: 5 dias para anexar assinado)`,
        }, isTestMode);

        const updatedHist = await PeopleService.getEmployeeHistory(saved.id, isTestMode);
        setHistory(updatedHist || []);
      }

      setProfile(updatedProfile);
      setIsEditMode(false);
      if (onDataChanged) onDataChanged(saved?.id || profile.id);
    } catch (err: any) {
      alert('Erro ao salvar aditivo no prontuário: ' + err.message);
      throw err;
    }
  };

  const handleChange = <K extends keyof Employee>(field: K, value: Employee[K]) => {
    setProfile(prev => {
      const next = { ...prev, [field]: value };
      
      // Se mudar o Vínculo (linkType), atualizar reativamente a Natureza da Relação (relationshipNature)
      if (field === 'linkType') {
        if (value === 'CLT') {
          next.relationshipNature = 'CLT';
        } else if (value === 'PJ') {
          next.relationshipNature = 'PJ-MEI';
        } else if (value === 'Estagiário') {
          next.relationshipNature = 'CLT';
        }
      }

      // Se mudar o Grau, atualizar a data de alteração do grau
      if (field === 'grau') {
        next.last_grade_date = new Date().toISOString().split('T')[0];
      }

      // Se o vínculo for ou mudar para PJ, sincronizar de forma reativa os dados do responsável legal
      if (next.linkType === 'PJ') {
        if (field === 'name' || field === 'linkType') {
          next.responsible_name = next.name || '';
        }
        if (field === 'document_id' || field === 'responsible_cpf' || field === 'linkType') {
          const cleanDoc = (next.document_id || '').replace(/\D/g, '');
          const cleanResp = (next.responsible_cpf || '').replace(/\D/g, '');
          if (cleanResp.length === 11) {
            next.document_id = next.responsible_cpf;
          } else if (cleanDoc.length === 11) {
            next.responsible_cpf = next.document_id;
          }
        }
      }
      
      // Auto-identificação do regime tributário baseado na Razão Social
      if (field === 'corporate_name') {
        const name = (value as string || '').toUpperCase();
        if (name) {
          const isMei = !name.includes('LTDA') && !name.includes('S.A.') && !name.includes('S/A') && !name.includes('LIMITADA') || name.includes('MEI') || name.includes('MICROEMPREENDEDOR INDIVIDUAL');
          next.tax_regime = isMei ? 'MEI' : 'Simples Nacional';
        }
      }
      return next;
    });
  };

  const handleAddRelationship = () => {
    if (!newRelEmployeeId) return;
    const currentRels = profile.relationships || [];
    if (currentRels.some(r => r.employee_id === newRelEmployeeId)) {
      alert("Este contratado já está relacionado a este perfil.");
      return;
    }
    const updated = [
      ...currentRels,
      { employee_id: newRelEmployeeId, relation_type: newRelType }
    ];
    setProfile(prev => ({
      ...prev,
      relationships: updated
    }));
    setNewRelEmployeeId("");
    setNewRelType("equivalent");
  };

  const handleRemoveRelationship = (targetId: string) => {
    const currentRels = profile.relationships || [];
    const updated = currentRels.filter(r => r.employee_id !== targetId);
    setProfile(prev => ({
      ...prev,
      relationships: updated
    }));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Gera ID temporário se ainda não houver (novo colaborador)
    let targetId = profile.id;
    if (!targetId) {
      targetId = crypto.randomUUID();
    }

    setIsSaving(true);
    try {
      const url = await PeopleService.uploadProfilePhoto(targetId, file, isTestMode, profile.photo_url);

      // Atualiza apenas photo_url via updater funcional (preserva todos os campos editados)
      setProfile(prev => ({ ...prev, photo_url: url, id: targetId }));

      // Persiste a foto no banco apenas se o colaborador já existia (prop employeeId presente)
      if (employeeId) {
        await PeopleService.updatePhotoUrl(employeeId, url, isTestMode);
        if (onDataChanged) onDataChanged(employeeId);
      }
    } catch (err: unknown) {
      const error = err as Error;
      setError(error.message);
    } finally {
      setIsSaving(false);
    }
  };



  const handleAdditiveUpload = async (e: React.ChangeEvent<HTMLInputElement>, historyId?: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Gera ID temporário se ainda não houver (novo colaborador)
    let targetId = profile.id;
    if (!targetId) {
      targetId = crypto.randomUUID();
      setProfile(prev => ({ ...prev, id: targetId }));
    }
    
    setIsSaving(true);
    try {
      const url = await PeopleService.uploadAdditiveFile(targetId, file, isTestMode);
      const dateStr = new Date().toLocaleDateString('pt-BR');
      const markdownLink = `[Anexo ${dateStr}](${url})`;

      if (historyId) {
        // Vincula a um item específico do histórico
        const item = history.find(h => h.id === historyId);
        const newObs = (item?.observations || '') + (item?.observations ? '\n' : '') + markdownLink;
        await PeopleService.updateHistoryItem(historyId, { observations: newObs }, isTestMode);
        // Atualiza localmente
        setHistory(prev => prev.map(h => h.id === historyId ? { ...h, observations: newObs } : h));
      } else {
        // Vincula ao campo geral de aditivos do perfil
        // Vincula ao campo geral de aditivos do perfil
        // Se houver aditivo pendente de assinatura, resolve para assinado via PjAdditiveService
        const newText = PjAdditiveService.resolvePendingAdditiveInLinks(profile.links_aditivos, url, dateStr);
        handleChange('links_aditivos', newText);
        // Persiste apenas se o colaborador já existe no banco
        if (employeeId) {
          await PeopleService.saveEmployeeProfile({ ...profile, links_aditivos: newText }, isTestMode);
          await PeopleService.insertHistoryItem({
            employee_id: employeeId,
            event_type: 'Aditivo PJ Assinado',
            change_date: new Date().toISOString().split('T')[0],
            observations: `Contrato/Aditivo assinado no ZapSign anexado com sucesso. [Ver Documento Assinado](${url})`,
          }, isTestMode);
          const updatedHist = await PeopleService.getEmployeeHistory(employeeId, isTestMode);
          setHistory(updatedHist || []);
        }
      }
      if (employeeId && onDataChanged) onDataChanged();
    } catch (err: unknown) {
       const error = err as Error;
       setError(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleBaseContractUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Gera ID temporário se ainda não houver (novo colaborador)
    let targetId = profile.id;
    if (!targetId) {
      targetId = crypto.randomUUID();
      setProfile(prev => ({ ...prev, id: targetId }));
    }
    
    setIsSaving(true);
    try {
      const url = await PeopleService.uploadAdditiveFile(targetId, file, isTestMode);
      const currentText = profile.links_contratos ? profile.links_contratos + '\n' : '';
      const newText = currentText + `[Documento Base ${new Date().toLocaleDateString('pt-BR')}](${url})`;
      
      handleChange('links_contratos', newText);
      // Persiste apenas se o colaborador já existe no banco
      if (employeeId) {
        await PeopleService.saveEmployeeProfile({ ...profile, links_contratos: newText }, isTestMode);
        if (onDataChanged) onDataChanged();
      }
    } catch (err: unknown) {
       const error = err as Error;
       setError(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const mapParsedDataToEmployee = (data: any, prev: Partial<Employee>, contractUrl?: string, markdownLink?: string): Partial<Employee> => {
    const next = { ...prev };
    
    if (data.name) next.name = data.name;
    if (data.document_id) next.document_id = formatCPF(data.document_id);
    if (data.document_rg) next.document_rg = data.document_rg;
    if (data.corporate_name) next.corporate_name = data.corporate_name;
    if (data.linkType) next.linkType = data.linkType;
    if (data.job_role) next.job_role = data.job_role;
    if (data.remuneration_bonus !== undefined && data.remuneration_bonus !== null) {
      const currentBonus = prev.remuneration_bonus || 0;
      const newBonus = parseFloat(String(data.remuneration_bonus)) || 0;
      next.remuneration_bonus = Math.max(currentBonus, newBonus);
    }
    if (data.remuneration_incentives !== undefined && data.remuneration_incentives !== null) {
      const newIncentives = parseFloat(String(data.remuneration_incentives)) || 0;
      if (newIncentives > 0) next.remuneration_incentives = newIncentives;
    }
    if (data.remuneration_connectivity !== undefined && data.remuneration_connectivity !== null) {
      const newConn = parseFloat(String(data.remuneration_connectivity)) || 0;
      if (newConn > 0) next.remuneration_connectivity = newConn;
    }
    if (data.remuneration_fixed) {
      next.remuneration_fixed = data.remuneration_fixed;
    }
    next.remuneration = (next.remuneration_fixed || 0) + (next.remuneration_bonus || 0) + (next.remuneration_commission || 0) + (next.remuneration_connectivity || 0) + (next.remuneration_incentives || 0);
    if (data.executive_summary && !prev.executive_summary) {
      next.executive_summary = data.executive_summary;
    }
    if (data.email) next.email = data.email;
    if (data.phone) next.phone = formatPhone(data.phone);
    if (data.zip_code) next.zip_code = formatCEP(data.zip_code);
    if (data.street) next.street = data.street;
    if (data.number) next.number = data.number;
    if (data.neighborhood) next.neighborhood = data.neighborhood;
    if (data.city) next.city = data.city;
    if (data.state) next.state = data.state;
    if (data.cnpj_zip_code) next.cnpj_zip_code = formatCEP(data.cnpj_zip_code);
    if (data.cnpj_street) next.cnpj_street = data.cnpj_street;
    if (data.cnpj_number) next.cnpj_number = data.cnpj_number;
    if (data.cnpj_complement) next.cnpj_complement = data.cnpj_complement;
    if (data.cnpj_neighborhood) next.cnpj_neighborhood = data.cnpj_neighborhood;
    if (data.cnpj_city) next.cnpj_city = data.cnpj_city;
    if (data.cnpj_state) next.cnpj_state = data.cnpj_state;
    if (data.responsible_name) next.responsible_name = data.responsible_name;
    if (data.responsible_cpf) next.responsible_cpf = formatCPF(data.responsible_cpf);
    
    if (data.phone_professional) next.phone_professional = formatPhone(data.phone_professional);
    if (data.email_professional) next.email_professional = data.email_professional;

    if (data.contracting_company) {
      const resolved = resolveCompany(data.contracting_company);
      if (resolved) next.company = resolved;
    }

    // Tratamento Robusto de Distratos / Rescisões
    const isDistrato = data.document_type === 'Distrato' || 
      (data.document_title && (
        data.document_title.toLowerCase().includes('distrato') || 
        data.document_title.toLowerCase().includes('rescis') || 
        data.document_title.toLowerCase().includes('encerra') ||
        data.document_title.toLowerCase().includes('quita') ||
        data.document_title.toLowerCase().includes('resili')
      )) ||
      data.status === 'Inativo' ||
      !!data.termination_date;

    if (isDistrato) {
      next.status = 'Inativo';
      const termDate = data.termination_date || data.resignation_date || data.contract_expiry_date || data.signature_date || new Date().toISOString().split('T')[0];
      next.resignation_date = termDate;
      next.status_end_date = termDate;
      next.contract_expiry_date = termDate;
    } else {
      if (data.status) next.status = data.status;
      if (data.contract_expiry_date) {
        next.contract_expiry_date = getLatestDate(prev.contract_expiry_date, data.contract_expiry_date);
      }
    }

    if (data.start_date) {
      next.start_date = getOldestDate(prev.start_date, data.start_date);
    }
    if (data.job_role || data.department) {
      next.department_start_date = data.signature_date || data.start_date || new Date().toISOString().split('T')[0];
    }

    if (next.linkType === 'PJ') {
      if (!next.responsible_name) next.responsible_name = next.name || '';
      if (!next.responsible_cpf) next.responsible_cpf = next.document_id || '';
      if (data.cnpj || data.pj_type) next.pj_type = formatCNPJ(data.cnpj || data.pj_type);
    }

    if (next.corporate_name) {
      const name = (next.corporate_name || '').toUpperCase();
      const isMei = !name.includes('LTDA') && !name.includes('S.A.') && !name.includes('S/A') && !name.includes('LIMITADA') || name.includes('MEI') || name.includes('MICROEMPREENDEDOR INDIVIDUAL');
      next.tax_regime = isMei ? 'MEI' : 'Simples Nacional';
    }

    if (contractUrl && markdownLink) {
      const currentText = next.links_contratos ? next.links_contratos + '\n' : '';
      next.links_contratos = currentText + markdownLink;
    }

    return next;
  };

  const initializeMerge = (
    existing: Partial<Employee>,
    incoming: Partial<Employee>,
    hist: HistoryItem[],
    bondsData: EmploymentContract[],
    costsData: MonthlyCost[],
    fileLink?: string,
    contractDate?: string
  ) => {
    const cleanVal = (val: any) => {
      if (val === undefined || val === null) return '';
      return String(val).replace(/\D/g, '').trim();
    };
    
    const cleanStr = (val: any) => {
      if (val === undefined || val === null) return '';
      return String(val).trim().toLowerCase();
    };

    const isDifferent = (key: string, existingVal: any, incomingVal: any) => {
      if (incomingVal === undefined || incomingVal === null || incomingVal === '') return false;
      if (existingVal === undefined || existingVal === null || existingVal === '') return true;
      
      if (['document_id', 'pj_type', 'zip_code', 'phone', 'phone_professional', 'cnpj_zip_code', 'responsible_cpf'].includes(key)) {
        return cleanVal(existingVal) !== cleanVal(incomingVal);
      }
      if (['remuneration_fixed', 'remuneration_bonus', 'remuneration_connectivity', 'remuneration_incentives'].includes(key)) {
        return Number(existingVal || 0) !== Number(incomingVal || 0);
      }
      return cleanStr(existingVal) !== cleanStr(incomingVal);
    };

    const isFieldOlderThanCurrentActive = (fieldKey: string, contractDateStr?: string) => {
      if (!contractDateStr) return false;
      if (fieldKey === 'job_role' || fieldKey === 'department' || fieldKey === 'department_start_date') {
        const activeDate = existing.department_start_date || existing.start_date;
        return !!(activeDate && contractDateStr < activeDate);
      }
      if (fieldKey.startsWith('remuneration_') || fieldKey === 'remuneration') {
        const activeDate = existing.last_raise_date || existing.start_date;
        return !!(activeDate && contractDateStr < activeDate);
      }
      if (fieldKey === 'start_date') {
        const activeDate = existing.start_date;
        return !!(activeDate && contractDateStr > activeDate);
      }
      return false;
    };

    const defaults: Record<string, 'existing' | 'incoming'> = {};
    
    MERGE_FIELDS.forEach(field => {
      const existingVal = existing[field.key as keyof Employee];
      const incomingVal = incoming[field.key as keyof Employee];
      
      if (isDifferent(field.key, existingVal, incomingVal)) {
        if (!existingVal && incomingVal) {
          defaults[field.key] = 'incoming';
        } else if (isFieldOlderThanCurrentActive(field.key, contractDate)) {
          defaults[field.key] = 'existing';
        } else if (field.key === 'start_date') {
          const d1 = existing.start_date;
          const d2 = incoming.start_date;
          if (d1 && d2) {
            defaults[field.key] = d1 <= d2 ? 'existing' : 'incoming';
          } else {
            defaults[field.key] = d1 ? 'existing' : 'incoming';
          }
        } else if ([
          'status', 'resignation_date', 'status_end_date',
          'job_role', 'department', 'department_start_date',
          'remuneration_fixed', 'remuneration_bonus', 'remuneration_incentives', 'remuneration_connectivity',
          'contract_expiry_date', 'corporate_name', 'pj_type', 'links_contratos', 'links_aditivos'
        ].includes(field.key)) {
          defaults[field.key] = 'incoming';
        } else {
          defaults[field.key] = 'existing';
        }
      }
    });

    setPendingMerge({
      existingProfile: existing,
      incomingData: incoming,
      existingHistory: hist,
      existingBonds: bondsData,
      existingCosts: costsData,
      fileLink,
      contractDate
    });
    setSelectedMergeFields(defaults);
  };

  const handleConfirmMerge = async () => {
    if (!pendingMerge) return;

    const { existingProfile, incomingData, existingHistory, existingBonds, existingCosts, fileLink, contractDate } = pendingMerge;
    const mergedProfile = { ...existingProfile };
    const historyChanges: string[] = [];
    const changeDate = new Date().toISOString().split('T')[0];

    MERGE_FIELDS.forEach(field => {
      const selection = selectedMergeFields[field.key];
      const incomingVal = incomingData[field.key as keyof Employee];
      const existingVal = existingProfile[field.key as keyof Employee];

      if (selection === 'incoming') {
        (mergedProfile as any)[field.key] = incomingVal;
        
        if (field.key === 'job_role' && existingVal !== incomingVal) {
          const isPJMerge = existingProfile.linkType === 'PJ' || existingProfile.linkType === 'MEI' || incomingData.linkType === 'PJ' || incomingData.linkType === 'MEI';
          const fromRole = isPJMerge ? formatPjRole(existingVal) : (existingVal || '-');
          const toRole = isPJMerge ? formatPjRole(incomingVal) : (incomingVal || '-');
          historyChanges.push(`Escopo alterado de '${fromRole}' para '${toRole}'`);
        } else if (field.key === 'department' && existingVal !== incomingVal) {
          historyChanges.push(`Setor/Departamento alterado de '${existingVal || '-'}' para '${incomingVal}'`);
        } else if (field.key === 'remuneration_fixed' && Number(existingVal || 0) !== Number(incomingVal || 0)) {
          historyChanges.push(`Honorários alterados de ${formatCurrency(Number(existingVal || 0))} para ${formatCurrency(Number(incomingVal || 0))}`);
        } else if (field.key === 'remuneration_incentives' && Number(existingVal || 0) !== Number(incomingVal || 0)) {
          historyChanges.push(`Incentivos alterados de ${formatCurrency(Number(existingVal || 0))} para ${formatCurrency(Number(incomingVal || 0))}`);
        } else if (field.key === 'remuneration_connectivity' && Number(existingVal || 0) !== Number(incomingVal || 0)) {
          historyChanges.push(`Conectividade alterada de ${formatCurrency(Number(existingVal || 0))} para ${formatCurrency(Number(incomingVal || 0))}`);
        }
      } else {
        (mergedProfile as any)[field.key] = existingVal !== undefined ? existingVal : incomingVal;
        
        // Se a seleção foi manter o existente (porque o contrato é antigo), ainda assim registramos a trajetória do valor antigo se ele for diferente!
        if (existingVal !== incomingVal && incomingVal !== undefined && incomingVal !== null && incomingVal !== '') {
          if (field.key === 'job_role') {
            const isPJMerge = existingProfile.linkType === 'PJ' || existingProfile.linkType === 'MEI' || incomingData.linkType === 'PJ' || incomingData.linkType === 'MEI';
            const roleVal = isPJMerge ? formatPjRole(incomingVal) : incomingVal;
            historyChanges.push(`Escopo registrado como '${roleVal}'`);
          } else if (field.key === 'department') {
            historyChanges.push(`Setor/Departamento registrado como '${incomingVal}'`);
          } else if (field.key === 'remuneration_fixed') {
            historyChanges.push(`Honorários registrados como ${formatCurrency(Number(incomingVal))}`);
          } else if (field.key === 'remuneration_incentives') {
            historyChanges.push(`Incentivos registrados como ${formatCurrency(Number(incomingVal))}`);
          } else if (field.key === 'remuneration_connectivity') {
            historyChanges.push(`Conectividade registrada como ${formatCurrency(Number(incomingVal))}`);
          }
        }
      }
    });

    if (fileLink) {
      const currentText = mergedProfile.links_contratos ? mergedProfile.links_contratos + '\n' : '';
      if (!currentText.includes(fileLink)) {
        mergedProfile.links_contratos = currentText + fileLink;
      }
    }

    const newHistoryItems: any[] = [];
    const eventDate = contractDate || incomingData.department_start_date || changeDate;
    
    historyChanges.forEach(changeText => {
      let event_type = 'Outro';
      if (changeText.startsWith("Cargo") || changeText.startsWith("Escopo")) event_type = "Escopo";
      else if (changeText.startsWith("Setor/Departamento") || changeText.startsWith("Setor")) event_type = "Setor";
      else if (changeText.startsWith("Remuneração") || changeText.startsWith("Honorários") || changeText.startsWith("Incentivos") || changeText.startsWith("Conectividade")) event_type = "Honorários";

      newHistoryItems.push({
        employee_id: mergedProfile.id || '',
        event_type,
        change_date: eventDate,
        observations: `${changeText} (via importação de contrato PDF)`
      });
    });
    
    setPendingHistoryItems(prev => [...prev, ...newHistoryItems]);

    // Recalcular a remuneração total do perfil mesclado com base em seus componentes individuais
    mergedProfile.remuneration = (mergedProfile.remuneration_fixed || 0) + (mergedProfile.remuneration_bonus || 0) + (mergedProfile.remuneration_commission || 0) + (mergedProfile.remuneration_connectivity || 0) + (mergedProfile.remuneration_incentives || 0);

    setProfile(mergedProfile);
    setHistory(existingHistory);
    setBonds(existingBonds);
    setCosts(existingCosts);
    setIsEditMode(true);
    setPendingMerge(null);
    setSelectedMergeFields({});

    alert('Mesclagem aplicada temporariamente! Revise os dados na ficha e clique em "Salvar" para gravar definitivamente no banco.');
  };

  const handleParseContractPDF = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsingContract(true);
    setError(null);
    let uploadedContractUrl: string | null = null;
    let contractUrlAttached = false;
    try {
      // 1. Upload do PDF do contrato para o Supabase Storage primeiro.
      // Se não houver ID (novo colaborador), geramos um ID temporário seguro para a pasta de upload.
      const uploadId = profile.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'temp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11));
      
      const contractUrl = await PeopleService.uploadAdditiveFile(uploadId, file, isTestMode);
      uploadedContractUrl = contractUrl;
      const dateStr = new Date().toLocaleDateString('pt-BR');
      let markdownLink = `[Documento ${dateStr}](${contractUrl})`;

      // 2. Chamar a API de parsing enviando a URL do arquivo no corpo JSON.
      // Isso consome poucos bytes do cliente para o Vercel, contornando a restrição de tamanho.
      const res = await fetch('/api/people/parse-contract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileUrl: contractUrl }),
      });

      const responseText = await res.text();
      
      if (!res.ok) {
        let errMsg = 'Falha ao processar PDF do contrato.';
        try {
          const parsed = JSON.parse(responseText);
          errMsg = parsed.error || errMsg;
        } catch {
          if (responseText.trim().startsWith('<')) {
            errMsg = `Erro no servidor (${res.status}). A API do Gemini falhou ou o tempo limite foi excedido.`;
          } else {
            errMsg = responseText.slice(0, 200) || errMsg;
          }
        }
        throw new Error(errMsg);
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        throw new Error(responseText.slice(0, 200) || 'A resposta do servidor não é um JSON válido.');
      }
      
      // Buscar se o colaborador já existe na base (Ordem: CNPJ -> CPF -> Nome)
      const existing = await PeopleService.findEmployeeByUniqueKeys({
        cnpj: data.cnpj || data.pj_type,
        cpf: data.document_id,
        name: data.name
      }, isTestMode);

      if (existing) {
        setIsLoading(true);
        try {
          const [existingProfile, hist, bondsData, costsData] = await Promise.all([
            PeopleService.getEmployeeProfile(existing.id, isTestMode),
            PeopleService.getEmployeeHistory(existing.id, isTestMode),
            PeopleHRService.getEmploymentContracts(existing.id),
            PeopleHRService.getMonthlyCosts(existing.id)
          ]);
          
          if (!existingProfile) {
            throw new Error('Não foi possível carregar a ficha cadastral do contratado existente.');
          }

          const incomingMapped = mapParsedDataToEmployee(data, profile);
          
          let docTitle = data.document_title || data.document_type || 'Documento';
          if (data.document_type === 'Aditivo' && data.additive_changes) {
            docTitle = `Aditivo (${data.additive_changes})`;
          }
          const signDateStr = data.signature_date 
            ? new Date(data.signature_date + "T12:00:00").toLocaleDateString('pt-BR') 
            : dateStr;
          
          let updatedMarkdownLink = `[${docTitle} ${signDateStr}](${contractUrl})`;

          contractUrlAttached = true;
          initializeMerge(existingProfile, incomingMapped, hist || [], bondsData || [], costsData || [], updatedMarkdownLink, data.signature_date || data.start_date);
        } catch (loadErr: unknown) {
          const error = loadErr as Error;
          console.error('Erro ao carregar dados do contratado existente:', error);
          setError('Falha ao carregar contratado existente.');
        } finally {
          setIsLoading(false);
          setIsParsingContract(false);
        }
        return;
      }
      
      // Histórico de Mudança Automático para Aditivos
      const docDate = data.signature_date || data.start_date || new Date().toISOString().split('T')[0];
      if (profile.id) {
        if (data.job_role && data.job_role !== profile.job_role) {
          const isPJDoc = profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile));
          const fromRole = isPJDoc ? formatPjRole(profile.job_role) : (profile.job_role || '-');
          const toRole = isPJDoc ? formatPjRole(data.job_role) : (data.job_role || '-');
          setPendingHistoryItems(h => [...h, {
            employee_id: profile.id || '',
            event_type: 'Escopo',
            change_date: docDate,
            observations: `Escopo alterado de '${fromRole}' para '${toRole}' (via importação de contrato PDF)`
          }]);
        }
        if (data.department && data.department !== profile.department) {
          setPendingHistoryItems(h => [...h, {
            employee_id: profile.id || '',
            event_type: 'Setor',
            change_date: docDate,
            observations: `Setor/Departamento alterado de '${profile.department || '-'}' para '${data.department}' (via importação de contrato PDF)`
          }]);
        }
        if (data.remuneration_fixed !== undefined && data.remuneration_fixed !== null && Number(data.remuneration_fixed || 0) !== Number(profile.remuneration_fixed || 0)) {
          setPendingHistoryItems(h => [...h, {
            employee_id: profile.id || '',
            event_type: 'Honorários',
            change_date: docDate,
            observations: `Honorários alterados de ${formatCurrency(Number(profile.remuneration_fixed || 0))} para ${formatCurrency(Number(data.remuneration_fixed || 0))} (via importação de contrato PDF)`
          }]);
        }
        if (data.remuneration_incentives !== undefined && data.remuneration_incentives !== null && Number(data.remuneration_incentives || 0) !== Number(profile.remuneration_incentives || 0)) {
          setPendingHistoryItems(h => [...h, {
            employee_id: profile.id || '',
            event_type: 'Remuneração',
            change_date: docDate,
            observations: `Incentivos alterados de ${formatCurrency(Number(profile.remuneration_incentives || 0))} para ${formatCurrency(Number(data.remuneration_incentives || 0))} (via importação de contrato PDF)`
          }]);
        }
        if (data.remuneration_connectivity !== undefined && data.remuneration_connectivity !== null && Number(data.remuneration_connectivity || 0) !== Number(profile.remuneration_connectivity || 0)) {
          setPendingHistoryItems(h => [...h, {
            employee_id: profile.id || '',
            event_type: 'Remuneração',
            change_date: docDate,
            observations: `Conectividade alterada de ${formatCurrency(Number(profile.remuneration_connectivity || 0))} para ${formatCurrency(Number(data.remuneration_connectivity || 0))} (via importação de contrato PDF)`
          }]);
        }
      }

      // Mesclar os dados extraídos no profile
      contractUrlAttached = true;
      setProfile(prev => {
        const next = { ...prev };
        
        if (data.job_role) next.job_role = data.job_role;
        if (data.name) next.name = data.name;
        if (data.document_id) next.document_id = formatCPF(data.document_id);
        if (data.document_rg) next.document_rg = data.document_rg;
        if (data.corporate_name) next.corporate_name = data.corporate_name;
        if (data.linkType) next.linkType = data.linkType;
        if (data.remuneration_bonus !== undefined && data.remuneration_bonus !== null) {
          const currentBonus = prev.remuneration_bonus || 0;
          const newBonus = parseFloat(String(data.remuneration_bonus)) || 0;
          next.remuneration_bonus = Math.max(currentBonus, newBonus);
        }
        if (data.remuneration_incentives !== undefined && data.remuneration_incentives !== null) {
          const newIncentives = parseFloat(String(data.remuneration_incentives)) || 0;
          if (newIncentives > 0) next.remuneration_incentives = newIncentives;
        }
        if (data.remuneration_connectivity !== undefined && data.remuneration_connectivity !== null) {
          const newConn = parseFloat(String(data.remuneration_connectivity)) || 0;
          if (newConn > 0) next.remuneration_connectivity = newConn;
        }
        if (data.remuneration_fixed) {
          next.remuneration_fixed = data.remuneration_fixed;
        }
        next.remuneration = (next.remuneration_fixed || 0) + (next.remuneration_bonus || 0) + (next.remuneration_commission || 0) + (next.remuneration_connectivity || 0) + (next.remuneration_incentives || 0);
        
        // Ficha Executiva: preencher automaticamente se a IA extraiu o resumo
        if (data.executive_summary && !prev.executive_summary) {
          next.executive_summary = data.executive_summary;
        }
        if (data.email) next.email = data.email;
        if (data.phone) next.phone = formatPhone(data.phone);
        if (data.zip_code) next.zip_code = formatCEP(data.zip_code);
        if (data.street) next.street = data.street;
        if (data.number) next.number = data.number;
        if (data.neighborhood) next.neighborhood = data.neighborhood;
        if (data.city) next.city = data.city;
        if (data.state) next.state = data.state;
        if (data.cnpj_zip_code) next.cnpj_zip_code = formatCEP(data.cnpj_zip_code);
        if (data.cnpj_street) next.cnpj_street = data.cnpj_street;
        if (data.cnpj_number) next.cnpj_number = data.cnpj_number;
        if (data.cnpj_neighborhood) next.cnpj_neighborhood = data.cnpj_neighborhood;
        if (data.cnpj_city) next.cnpj_city = data.cnpj_city;
        if (data.cnpj_state) next.cnpj_state = data.cnpj_state;
        if (data.responsible_name) next.responsible_name = data.responsible_name;
        if (data.responsible_cpf) next.responsible_cpf = formatCPF(data.responsible_cpf);
        
        // Novos campos profissional
        if (data.phone_professional) next.phone_professional = formatPhone(data.phone_professional);
        if (data.email_professional) next.email_professional = data.email_professional;

        // Empresa Contratante
        if (data.contracting_company) {
          const resolved = resolveCompany(data.contracting_company);
          if (resolved) next.company = resolved;
        }

        // Tratamento de Distrato / Rescisão / Encerramento
        const isDistrato = data.document_type === 'Distrato' || 
          (data.document_title && (
            data.document_title.toLowerCase().includes('distrato') || 
            data.document_title.toLowerCase().includes('rescis') || 
            data.document_title.toLowerCase().includes('encerra') ||
            data.document_title.toLowerCase().includes('quita') ||
            data.document_title.toLowerCase().includes('resili')
          )) ||
          data.status === 'Inativo' ||
          !!data.termination_date;

        // Datas: Admissão (Mais antiga) e Vencimento (Maior/Mais recente)
        if (data.start_date && !isDistrato) {
          next.start_date = getOldestDate(prev.start_date, data.start_date);
        }
        if (data.job_role || data.department) {
          next.department_start_date = data.signature_date || data.start_date || new Date().toISOString().split('T')[0];
        }
        if (data.contract_expiry_date && !isDistrato) {
          next.contract_expiry_date = getLatestDate(prev.contract_expiry_date, data.contract_expiry_date);
        }

        // Se for distrato ou houver data de encerramento/rescisao
        if (isDistrato) {
          const endDate = data.termination_date || data.resignation_date || data.contract_expiry_date || data.signature_date || new Date().toISOString().split('T')[0];
          next.contract_expiry_date = endDate;
          next.resignation_date = endDate;
          next.status_end_date = endDate;
          next.status = 'Inativo';
        }

        // Se for PJ e não houver responsável_name ou responsável_cpf, sincronizar reativamente
        if (next.linkType === 'PJ') {
          if (!next.responsible_name) next.responsible_name = next.name || '';
          if (!next.responsible_cpf) next.responsible_cpf = next.document_id || '';
          if (data.cnpj || data.pj_type) next.pj_type = formatCNPJ(data.cnpj || data.pj_type);
        }

        // Se o corporate_name estiver presente, auto-identificar regime tributário
        if (next.corporate_name) {
          const name = (next.corporate_name || '').toUpperCase();
          const isMei = !name.includes('LTDA') && !name.includes('S.A.') && !name.includes('S/A') && !name.includes('LIMITADA') || name.includes('MEI') || name.includes('MICROEMPREENDEDOR INDIVIDUAL');
          next.tax_regime = isMei ? 'MEI' : 'Simples Nacional';
        }

        if (contractUrl) {
          let docTitle = data.document_title || data.document_type || 'Documento';
          if (data.document_type === 'Aditivo' && data.additive_changes) {
            docTitle = `Aditivo (${data.additive_changes})`;
          }
          const signDateStr = data.signature_date 
            ? new Date(data.signature_date + "T12:00:00").toLocaleDateString('pt-BR') 
            : dateStr;
            
          const linkStr = `[${docTitle} ${signDateStr}](${contractUrl})`;
          
          if (data.document_type === 'Aditivo') {
             const currentAditivos = next.links_aditivos ? next.links_aditivos + '\n' : '';
             next.links_aditivos = currentAditivos + linkStr;
          } else {
             const currentText = next.links_contratos ? next.links_contratos + '\n' : '';
             next.links_contratos = currentText + linkStr;
          }
        }

        return next;
      });

      alert(profile.id 
        ? 'Contrato importado, salvo no storage e analisado por IA com sucesso! Os campos foram auto-preenchidos.'
        : 'Contrato importado e analisado por IA com sucesso! Os campos foram auto-preenchidos.'
      );
    } catch (err: unknown) {
      if (uploadedContractUrl && !contractUrlAttached) {
        void PeopleService.removeContractStorageFile(uploadedContractUrl);
      }
      const error = err as Error;
      console.error(error);
      setError(error.message || 'Erro ao analisar o contrato.');
    } finally {
      setIsParsingContract(false);
    }
  };

  const handleDeleteLink = async (field: 'links_aditivos' | 'links_contratos', linkToRemove: string) => {
    if (!confirm('Deseja realmente remover este anexo?')) return;
    
    const currentText = profile[field] || '';
    const newText = currentText.split('\n').filter(line => !line.includes(linkToRemove)).join('\n');
    
    setIsSaving(true);
    try {
      handleChange(field, newText);
      if (employeeId) {
        await PeopleService.saveEmployeeProfile({ ...profile, [field]: newText }, isTestMode);
        if (onDataChanged) onDataChanged();
      }
    } catch (err: unknown) {
      const error = err as Error;
      setError(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  // Helper ui classes
  const inputClass = `w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-base text-slate-700 dark:text-slate-200 outline-none transition-all ${isEditMode ? 'focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500' : 'bg-transparent border-transparent px-0 font-semibold text-slate-900 dark:text-white'}`;
  const labelClass = "text-xs font-black tracking-wider text-slate-400 dark:text-slate-500 uppercase mb-1.5 block";

  const formatMonthCompetenciaBR = (dateStr: string) => {
    const parts = dateStr.split('-');
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const monthIdx = parseInt(parts[1], 10) - 1;
    return `${months[monthIdx]}/${parts[0]}`;
  };

  const formatDateBR = (dateStr?: string | null) => {
    const raw = String(dateStr || '').trim();
    if (!raw) return '—';
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) return raw;
    const isoPart = raw.split('T')[0].split(' ')[0];
    const parts = isoPart.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
    }
    return raw;
  };

  useEffect(() => {
    if (profile.id) {
      const issues = PeopleHRService.auditEmployee(profile.id, bonds, costs, profile.start_date || undefined);
      setAuditIssues(issues);
    } else {
      setAuditIssues([]);
    }
  }, [profile.id, profile.start_date, bonds, costs]);

  const resolveCompany = (companyStr: string): string => {
    const norm = (companyStr || '').toUpperCase();
    if (norm.includes('G2')) return 'G2';
    if (norm.includes('MAR BRASIL') || norm.includes('MARBR') || norm.includes('MAR BR')) return 'MarBR';
    if (norm.includes('DZM') || norm.includes('D.Z.M') || norm.includes('D Z M') || norm.includes('DIANNA')) return 'DZM';
    return '';
  };

  const getOldestDate = (d1?: string | null, d2?: string | null): string => {
    if (!d1 && !d2) return '';
    if (!d1) return d2 || '';
    if (!d2) return d1 || '';
    // Comparação de string YYYY-MM-DD
    return d1 < d2 ? d1 : d2;
  };

  const getLatestDate = (d1?: string | null, d2?: string | null): string => {
    if (!d1 && !d2) return '';
    if (!d1) return d2 || '';
    if (!d2) return d1 || '';
    // Comparação de string YYYY-MM-DD
    return d1 > d2 ? d1 : d2;
  };

  const formatCEP = (value: string) => {
    const clean = value.replace(/\D/g, '');
    if (clean.length > 5) {
      return `${clean.slice(0, 5)}-${clean.slice(5, 8)}`;
    }
    return clean;
  };

  const formatCPF = (value: string) => {
    const clean = value.replace(/\D/g, '');
    const truncated = clean.slice(0, 11);
    if (truncated.length <= 3) return truncated;
    if (truncated.length <= 6) return `${truncated.slice(0, 3)}.${truncated.slice(3)}`;
    if (truncated.length <= 9) return `${truncated.slice(0, 3)}.${truncated.slice(3, 6)}.${truncated.slice(6)}`;
    return `${truncated.slice(0, 3)}.${truncated.slice(3, 6)}.${truncated.slice(6, 9)}-${truncated.slice(9)}`;
  };

  const formatCNPJ = (value: string) => {
    const clean = value.replace(/\D/g, '');
    const truncated = clean.slice(0, 14);
    if (truncated.length <= 2) return truncated;
    if (truncated.length <= 5) return `${truncated.slice(0, 2)}.${truncated.slice(2)}`;
    if (truncated.length <= 8) return `${truncated.slice(0, 2)}.${truncated.slice(2, 5)}.${truncated.slice(5)}`;
    if (truncated.length <= 12) return `${truncated.slice(0, 2)}.${truncated.slice(2, 5)}.${truncated.slice(5, 8)}/${truncated.slice(8)}`;
    return `${truncated.slice(0, 2)}.${truncated.slice(2, 5)}.${truncated.slice(5, 8)}/${truncated.slice(8, 12)}-${truncated.slice(12)}`;
  };

  const formatPhone = (value: string) => {
    const clean = value.replace(/\D/g, '');
    const truncated = clean.slice(0, 11);
    if (truncated.length <= 2) return truncated;
    if (truncated.length <= 6) return `(${truncated.slice(0, 2)}) ${truncated.slice(2)}`;
    if (truncated.length <= 10) return `(${truncated.slice(0, 2)}) ${truncated.slice(2, 6)}-${truncated.slice(6)}`;
    return `(${truncated.slice(0, 2)}) ${truncated.slice(2, 7)}-${truncated.slice(7)}`;
  };

  const handleCPFChange = (val: string) => {
    const formatted = formatCPF(val);
    handleChange('document_id', formatted);
    handleChange('responsible_cpf', formatted);
  };

  const handleCNPJChange = (val: string) => {
    const formatted = formatCNPJ(val);
    handleChange('pj_type', formatted);
  };

  const handlePhoneChange = (val: string) => {
    const formatted = formatPhone(val);
    handleChange('phone', formatted);
  };

  const handleProfessionalPhoneChange = (val: string) => {
    const formatted = formatPhone(val);
    handleChange('phone_professional', formatted);
  };

  const isValidCPF = (cpf: string) => {
    const clean = cpf.replace(/\D/g, '');
    if (clean.length !== 11) return false;
    if (/^(\d)\1{10}$/.test(clean)) return false;
    
    let sum = 0;
    let remainder;
    
    for (let i = 1; i <= 9; i++) {
      sum += parseInt(clean.substring(i - 1, i)) * (11 - i);
    }
    remainder = (sum * 10) % 11;
    if (remainder === 10 || remainder === 11) remainder = 0;
    if (remainder !== parseInt(clean.substring(9, 10))) return false;
    
    sum = 0;
    for (let i = 1; i <= 10; i++) {
      sum += parseInt(clean.substring(i - 1, i)) * (12 - i);
    }
    remainder = (sum * 10) % 11;
    if (remainder === 10 || remainder === 11) remainder = 0;
    if (remainder !== parseInt(clean.substring(10, 11))) return false;
    
    return true;
  };

  const isValidCNPJ = (cnpj: string) => {
    const clean = cnpj.replace(/\D/g, '');
    if (clean.length !== 14) return false;
    if (/^(\d)\1{13}$/.test(clean)) return false;
    
    let size = clean.length - 2;
    let numbers = clean.substring(0, size);
    const digits = clean.substring(size);
    let sum = 0;
    let pos = size - 7;
    
    for (let i = size; i >= 1; i--) {
      sum += parseInt(numbers.charAt(size - i)) * pos--;
      if (pos < 2) pos = 9;
    }
    
    let result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
    if (result !== parseInt(digits.charAt(0))) return false;
    
    size = size + 1;
    numbers = clean.substring(0, size);
    sum = 0;
    pos = size - 7;
    
    for (let i = size; i >= 1; i--) {
      sum += parseInt(numbers.charAt(size - i)) * pos--;
      if (pos < 2) pos = 9;
    }
    
    result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
    if (result !== parseInt(digits.charAt(1))) return false;
    
    return true;
  };

  const validateEmail = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,10}$/.test(email);
  };

  const handleCEPChange = (val: string) => {
    const formatted = formatCEP(val);
    handleChange('zip_code', formatted);
    
    const clean = formatted.replace(/\D/g, '');
    if (clean.length === 8) {
      handleBuscarCEP(clean);
    }
  };

  const handleBuscarCEP = async (cepParaBuscar?: string) => {
    const rawCep = cepParaBuscar || profile.zip_code || '';
    const cepLimpo = rawCep.replace(/\D/g, '');
    if (!cepLimpo || cepLimpo.length !== 8) {
      setCepError('CEP inválido');
      return;
    }
    
    setIsSearchingCEP(true);
    setCepError(null);
    
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await res.json();
      if (data.erro) {
        setCepError('CEP não encontrado');
      } else {
        setProfile(prev => ({
          ...prev,
          street: data.logradouro || '',
          neighborhood: data.bairro || '',
          city: data.localidade || '',
          state: data.uf || '',
          endereco_completo: `${data.logradouro || ''}, ${data.bairro || ''}, ${data.localidade || ''} - ${data.uf || ''}, CEP: ${data.cep || ''}`
        }));
      }
    } catch (e) {
      console.error('Erro ao buscar CEP', e);
      setCepError('Erro de conexão');
    } finally {
      setIsSearchingCEP(false);
    }
  };

  const handleCNPJCEPChange = (val: string) => {
    const formatted = formatCEP(val);
    handleChange('cnpj_zip_code', formatted);
    
    const clean = formatted.replace(/\D/g, '');
    if (clean.length === 8) {
      handleBuscarCNPJCEP(clean);
    }
  };

  const handleBuscarCNPJCEP = async (cepParaBuscar?: string) => {
    const rawCep = cepParaBuscar || profile.cnpj_zip_code || '';
    const cepLimpo = rawCep.replace(/\D/g, '');
    if (!cepLimpo || cepLimpo.length !== 8) {
      setCnpjCepError('CEP inválido');
      return;
    }
    
    setIsSearchingCNPJCEP(true);
    setCnpjCepError(null);
    
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await res.json();
      if (data.erro) {
        setCnpjCepError('CEP não encontrado');
      } else {
        setProfile(prev => ({
          ...prev,
          cnpj_street: data.logradouro || '',
          cnpj_neighborhood: data.bairro || '',
          cnpj_city: data.localidade || '',
          cnpj_state: data.uf || ''
        }));
      }
    } catch (e) {
      console.error('Erro ao buscar CEP da empresa', e);
      setCnpjCepError('Erro de conexão');
    } finally {
      setIsSearchingCNPJCEP(false);
    }
  };

  const handleBuscarCEPPorEndereco = async (isCNPJ = false) => {
    const street = isCNPJ ? (profile.cnpj_street || '') : (profile.street || '');
    const city = isCNPJ ? (profile.cnpj_city || '') : (profile.city || '');
    const state = isCNPJ ? (profile.cnpj_state || 'SP') : (profile.state || 'SP');

    if (!street || street.length < 3 || !city) {
      if (isCNPJ) setCnpjCepError('Preencha Logradouro e Cidade');
      else setCepError('Preencha Logradouro e Cidade');
      return;
    }

    if (isCNPJ) setIsSearchingCNPJCEP(true);
    else setIsSearchingCEP(true);

    try {
      const res = await fetch(`https://viacep.com.br/ws/${encodeURIComponent(state)}/${encodeURIComponent(city)}/${encodeURIComponent(street)}/json/`);
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0 && data[0].cep) {
        const match = data[0];
        if (isCNPJ) {
          setProfile(prev => ({
            ...prev,
            cnpj_zip_code: match.cep,
            cnpj_neighborhood: prev.cnpj_neighborhood || match.bairro || '',
            cnpj_city: prev.cnpj_city || match.localidade || '',
            cnpj_state: prev.cnpj_state || match.uf || ''
          }));
          setCnpjCepError(null);
        } else {
          setProfile(prev => ({
            ...prev,
            zip_code: match.cep,
            neighborhood: prev.neighborhood || match.bairro || '',
            city: prev.city || match.localidade || '',
            state: prev.state || match.uf || ''
          }));
          setCepError(null);
        }
      } else {
        if (isCNPJ) setCnpjCepError('CEP não localizado');
        else setCepError('CEP não localizado');
      }
    } catch {
      if (isCNPJ) setCnpjCepError('Erro na busca de CEP');
      else setCepError('Erro na busca de CEP');
    } finally {
      if (isCNPJ) setIsSearchingCNPJCEP(false);
      else setIsSearchingCEP(false);
    }
  };

  const handleCopyAddress = (checked: boolean) => {
    if (checked) {
      setProfile(prev => ({
        ...prev,
        cnpj_zip_code: prev.zip_code || '',
        cnpj_street: prev.street || '',
        cnpj_number: prev.number || '',
        cnpj_complement: prev.complement || '',
        cnpj_neighborhood: prev.neighborhood || '',
        cnpj_city: prev.city || '',
        cnpj_state: prev.state || ''
      }));
    } else {
      setProfile(prev => ({
        ...prev,
        cnpj_zip_code: '',
        cnpj_street: '',
        cnpj_number: '',
        cnpj_complement: '',
        cnpj_neighborhood: '',
        cnpj_city: '',
        cnpj_state: ''
      }));
    }
  };

  const handleParsePayrollPDF = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsingPayroll(true);
    setSaveCostError(null);
    let uploadedTempPayrollUrl: string | null = null;
    try {
      // 1. Upload do PDF do holerite
      const uploadId = profile.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'temp_' + Date.now());
      const payrollUrl = await PeopleService.uploadAdditiveFile(uploadId, file, isTestMode);
      uploadedTempPayrollUrl = payrollUrl;

      // 2. Chamar API de parse do holerite
      const res = await fetch('/api/people/parse-payroll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileUrl: payrollUrl }),
      });

      const responseText = await res.text();
      
      if (!res.ok) {
        let errMsg = 'Falha ao processar PDF do holerite.';
        try {
          const parsed = JSON.parse(responseText);
          errMsg = parsed.error || errMsg;
        } catch {
          if (responseText.trim().startsWith('<')) {
            errMsg = `Erro no servidor (${res.status}). A API do Gemini falhou ou o tempo limite foi excedido.`;
          } else {
            errMsg = responseText.slice(0, 200) || errMsg;
          }
        }
        throw new Error(errMsg);
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        throw new Error(responseText.slice(0, 200) || 'A resposta do servidor não é um JSON válido.');
      }

      // Validação de segurança: verificar se o nome bate com o colaborador atual
      if (data.name && profile.name) {
        const docName = data.name.toLowerCase();
        const profName = profile.name.toLowerCase();
        
        // Se não houver correspondência parcial de nome
        const hasCommonName = docName.split(' ').some((word: string) => word.length > 3 && profName.includes(word));
        if (!hasCommonName) {
          if (!confirm(`Aviso: O holerite lido pertence a "${data.name}", mas o cadastro atual é de "${profile.name}". Deseja importar mesmo assim?`)) {
            return;
          }
        }
      }

      // Seta todos os estados com os dados extraídos pelo OCR
      if (data.competencia) setEditingCostCompetencia(data.competencia);
      setEditingCostFixo(data.valor_fixo || 0);
      setEditingCostHolerite(data.valor_holerite || data.valor_fixo || 0);
      setEditingCostAdiantamento(data.valor_adiantamento || 0);
      setEditingCostHoraExtra(data.valor_hora_extra || 0);
      setEditingCostAdicionalNot(data.valor_adicional_not || 0);
      setEditingCostVR(data.valor_vr || 0);
      setEditingCostVT(data.valor_vt || 0);
      setEditingCostCesta(data.valor_cesta || 0);
      setEditingCostFerias(data.valor_ferias || 0);
      setEditingCostRescisao(data.valor_rescisao || 0);
      setEditingCostDecimoTerceiro(data.valor_decimo_terceiro || 0);
      setEditingCostDescontos(data.valor_descontos || 0);
      setEditingCostFaltas(data.valor_faltas || 0);
      setEditingCostDiasFaltas(data.dias_faltas || 0);
      setEditingCostConsignado(data.valor_consignado || 0);
      setEditingCostBancoHoras(data.banco_horas || 0);
      setEditingCostBonus(data.valor_bonus || 0);
      setEditingCostComissao(data.valor_comissao || 0);
      setEditingCostIncentivos(data.valor_incentivos || 0);
      setEditingCostConectividade(data.valor_ajuda_custo || 0);
      setEditingCostVerbasAdicionais([]);
      
      if (data.observacao) {
        setEditingCostObservacao(data.observacao);
      } else {
        setEditingCostObservacao(`Importado via OCR em ${new Date().toLocaleDateString('pt-BR')}`);
      }

    } catch (err: any) {
      setSaveCostError(err.message || 'Erro ao ler holerite.');
    } finally {
      if (uploadedTempPayrollUrl) {
        void PeopleService.removeContractStorageFile(uploadedTempPayrollUrl);
      }
      setIsParsingPayroll(false);
    }
  };

  const handleSaveCost = async () => {
    if (!editingCost) return;
    setSaveCostError(null);
    try {
      if (!profile.start_date) {
        throw new Error('A data de início de contrato original do contratado precisa estar preenchida.');
      }
      
      const startYearMonth = profile.start_date.slice(0, 7);
      const costYearMonth = editingCostCompetencia.slice(0, 7);
      
      if (costYearMonth < startYearMonth) {
        throw new Error(`Bloqueio de Auditoria: A competência ${formatMonthCompetenciaBR(editingCostCompetencia)} é anterior ao mês de início de contrato (${formatDateBR(profile.start_date)}).`);
      }
      
      const isCLT = editingCostType === 'CLT';
      
      // Converte a lista de verbas adicionais temporária para record com estrita validação numérica
      const verbasObj: Record<string, number> = {};
      let verbasAdicionaisSoma = 0;
      editingCostVerbasAdicionais.forEach(v => {
        const name = String(v.name || '').trim();
        const num = typeof v.value === 'number' ? v.value : parseFloat(String(v.value));
        if (name && !isNaN(num) && Number.isFinite(num) && num !== 0) {
          verbasObj[name] = num;
          verbasAdicionaisSoma += num;
        }
      });

      // Benefícios totais (VR, VT, Cesta Alimentação, Ajuda Custo / Conectividade)
      const totalBeneficiosCLT = (editingCostVR || 0) + (editingCostVT || 0) + (editingCostCesta || 0) + (editingCostConectividade || 0);

      const computedLiquido = isCLT
        ? Math.round((
            ((editingCostFixo || 0) + (editingCostHoraExtra || 0) + (editingCostAdicionalNot || 0) + (editingCostFerias || 0) + (editingCostDecimoTerceiro || 0) + (editingCostBonus || 0) + (editingCostComissao || 0) + (editingCostIncentivos || 0) + (editingCostRescisao || 0) + totalBeneficiosCLT + verbasAdicionaisSoma)
            - ((editingCostDescontos || 0) + (editingCostFaltas || 0) + (editingCostConsignado || 0) + (editingCostGlosaBase || 0) + (editingCostGlosaBonus || 0) + (editingCostDeducoes || 0))
          ) * 100) / 100
        : Math.round((
            ((editingCostFixo || 0) + (editingCostBonus || 0) + (editingCostComissao || 0) + (editingCostIncentivos || 0) + (editingCostConectividade || 0) + verbasAdicionaisSoma)
            - ((editingCostGlosaBase || 0) + (editingCostGlosaBonus || 0) + (editingCostDeducoes || 0))
          ) * 100) / 100;

      const payload = {
        competencia: editingCostCompetencia,
        valor_liquido: computedLiquido,
        valor_fixo: editingCostFixo,
        valor_bonus: editingCostBonus,
        valor_comissao: editingCostComissao,
        valor_incentivos: editingCostIncentivos,
        valor_ajuda_custo: editingCostConectividade,
        valor_glosa_base: editingCostGlosaBase,
        valor_glosa_bonus: editingCostGlosaBonus,
        valor_deducoes: editingCostDeducoes,
        vinculo_tipo: editingCostType,
        origem: editingCost.id ? editingCost.origem : 'manual',
        
        // Novos campos CLT
        valor_holerite: isCLT ? editingCostHolerite : undefined,
        valor_adiantamento: isCLT ? editingCostAdiantamento : undefined,
        valor_hora_extra: isCLT ? editingCostHoraExtra : undefined,
        valor_adicional_not: isCLT ? editingCostAdicionalNot : undefined,
        valor_vr: isCLT ? editingCostVR : undefined,
        valor_vt: isCLT ? editingCostVT : undefined,
        valor_cesta: isCLT ? editingCostCesta : undefined,
        valor_ferias: isCLT ? editingCostFerias : undefined,
        valor_rescisao: isCLT ? editingCostRescisao : undefined,
        valor_decimo_terceiro: isCLT ? editingCostDecimoTerceiro : undefined,
        valor_descontos: isCLT ? editingCostDescontos : undefined,
        valor_faltas: isCLT ? editingCostFaltas : undefined,
        dias_faltas: isCLT ? editingCostDiasFaltas : undefined,
        valor_consignado: isCLT ? editingCostConsignado : undefined,
        banco_horas: isCLT ? editingCostBancoHoras : undefined,
        observacao: editingCostObservacao || undefined,
        verbas_adicionais: Object.keys(verbasObj).length > 0 ? verbasObj : undefined
      };

      // Inativação reativa automática do colaborador caso haja rescisão CLT
      if (isCLT && editingCostRescisao > 0) {
        const updatedProfile = {
          ...profile,
          status: 'Inativo' as const,
          active: false,
          status_end_date: editingCostCompetencia,
          resignation_date: editingCostCompetencia
        };
        await PeopleService.saveEmployeeProfile(updatedProfile, false, false);
        setProfile(updatedProfile);
      }

      if (editingCost.id) {
        await PeopleHRService.updateMonthlyCost(editingCost.id, payload);
        setCosts(prev => prev.map(c => c.id === editingCost.id ? { ...c, ...payload } : c));
      } else {
        const newCost = await PeopleHRService.insertMonthlyCost({ ...payload, employee_id: profile.id } as any);
        setCosts(prev => [...prev, newCost]);
      }
      
      setEditingCost(null);
      if (onDataChanged) onDataChanged();
    } catch (err: unknown) {
      const error = err as Error;
      setSaveCostError(error.message);
    }
  };

  const handleDeleteCost = async (costId: string) => {
    if (!confirm('Deseja realmente excluir permanentemente este lançamento de custo para corrigir a inconsistência?')) return;
    try {
      await PeopleHRService.deleteMonthlyCost(costId);
      setCosts(prev => prev.filter(c => c.id !== costId));
      setEditingCost(null);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      console.error(err);
      alert('Erro ao excluir custo.');
    }
  };

  const handleSearchDianna = async () => {
    setIsSearchingExisting(true);
    setDiannaResults([]);
    setSelectedDiannaRows([]);
    setDiannaSearchFilter('');
    try {
      const res = await fetch('/dianna_source.json');
      if (!res.ok) throw new Error('Não foi possível carregar a fonte Dianna (dianna_source.json). O Data Lake precisa ser gerado primeiro.');
      const data = await res.json();
      
      const queryWords = (profile.name || '').toLowerCase().trim().split(' ').filter((w: string) => w.length > 2);
      
      let matched = data.filter((row: any) => {
        if (!row.nome_bruto) return false;
        const n = row.nome_bruto.toLowerCase();
        return queryWords.every((w: string) => n.includes(w));
      });

      if (matched.length === 0 && queryWords.length > 0) {
        matched = data.filter((row: any) => {
          if (!row.nome_bruto) return false;
          const n = row.nome_bruto.toLowerCase();
          return queryWords.some((w: string) => n.includes(w));
        });
      }
      
      setDiannaResults(matched);
      setIsDiannaImportOpen(true);
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Erro ao buscar no Data Lake Dianna.');
    } finally {
      setIsSearchingExisting(false);
    }
  };

  const handleImportDiannaSelected = async () => {
    if (selectedDiannaRows.length === 0) return;
    setIsImportingDianna(true);
    try {
      const itemsToImport = selectedDiannaRows.map(index => diannaResults[index]);
      
      // Run sequentially to keep it simple and safe
      const newCosts: MonthlyCost[] = [];
      for (const item of itemsToImport) {
        const payload = {
          employee_id: profile.id,
          competencia: item.competencia,
          valor_liquido: item.valor_total,
          valor_fixo: item.valor_total,
          valor_bonus: 0,
          valor_comissao: 0,
          vinculo_tipo: profile.linkType === 'CLT' ? 'CLT' : 'MEI',
          origem: 'dianna_import'
        };
        const newCost = await PeopleHRService.insertMonthlyCost(payload as any);
        newCosts.push(newCost);
      }
      
      setCosts(prev => [...prev, ...newCosts]);
      setIsDiannaImportOpen(false);
      setSelectedDiannaRows([]);
      if (onDataChanged) onDataChanged();
      alert(`${newCosts.length} lançamentos importados com sucesso!`);
    } catch (err: any) {
      console.error(err);
      alert('Erro ao importar dados. ' + err.message);
    } finally {
      setIsImportingDianna(false);
    }
  };

  const handleClose = () => {
    if (isEditMode) {
      if (confirm("Você possui alterações não salvas. Deseja realmente sair e descartar as alterações?")) {
        onClose();
      }
    } else {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 md:p-6 overflow-hidden"
          onClick={(e) => {
            if (!isEditMode && e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ type: "spring", damping: 30, stiffness: 250 }}
            className="bg-white dark:bg-slate-950 rounded-[32px] border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
          {/* Menu Fixo Topo */}
          {(() => {
            const isPJ = profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile));
            return (
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white/80 dark:bg-slate-950/80 backdrop-blur-md shrink-0">
                <div className="flex items-center gap-3">
                   <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/20 flex items-center justify-center text-emerald-600">
                      {isPJ ? <Building2 size={20} /> : <UserRound size={20} />}
                   </div>
                   <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                        {employeeId ? (isPJ ? (profile.corporate_name || 'Ficha do Prestador de Serviços (PJ)') : 'Ficha do Contratado') : (isPJ ? 'Novo Prestador PJ / Fornecedor' : 'Novo Contratado')}
                      </h2>
                      <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                        {isPJ ? 'Gestão de Contratos & Parceiros (PJ)' : 'Perfil Recursos Humanos'}
                      </p>
                   </div>
                </div>
                
                <div className="flex gap-2">
                  {employeeId && !isEditMode && (
                    <>
                      <button
                        onClick={() => setIsExportModalOpen(true)}
                        className="flex items-center gap-1.5 p-2 px-3 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 rounded-lg transition-all text-amber-950 font-bold text-xs shadow-xs active:scale-95 cursor-pointer"
                        title={isPJ ? "Exportar Ficha do Prestador (PDF/CSV)" : "Exportar Ficha do Contratado (PDF/CSV)"}
                      >
                        <Download size={14} />
                        <span>Exportar Ficha</span>
                      </button>
                      <a 
                        href={`/emprestimos?employeeId=${employeeId}`}
                        className="flex items-center gap-1.5 p-2 px-3 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-900/50 rounded-lg transition-all text-amber-700 dark:text-amber-500 font-semibold text-xs border border-amber-200 dark:border-amber-900/50"
                        title="Gerenciar Adiantamentos / Empréstimos"
                      >
                        <Coins size={14} />
                        <span>Empréstimos</span>
                      </a>
                      <button 
                        onClick={() => setIsEditMode(true)}
                        className="p-2 bg-slate-100 hover:bg-slate-200 rounded-lg transition-all text-slate-600"
                        title="Editar Ficha"
                      >
                        <PenBox size={18} />
                      </button>
                    </>
                  )}
                  {isEditMode && (
                    <>
                      {!employeeId && (
                        <button
                          type="button"
                          onClick={() => setIsSearchExistingOpen(true)}
                          className="flex items-center gap-1.5 p-2 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-all text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700"
                        >
                          <Search size={14} />
                          <span>Já é cadastrado?</span>
                        </button>
                      )}
                      <label className={`flex items-center gap-2 p-2 px-3 bg-blue-600 hover:bg-blue-700 rounded-lg transition-all text-white font-semibold text-xs cursor-pointer select-none ${isParsingContract ? 'opacity-70 pointer-events-none' : ''}`}>
                        {isParsingContract ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                        <span>Importar Contrato / Distrato (PDF)</span>
                        <input 
                          type="file" 
                          className="hidden" 
                          accept=".pdf" 
                          onChange={handleParseContractPDF} 
                          disabled={isParsingContract} 
                        />
                      </label>
                      
                      <button 
                        onClick={handleSave}
                        disabled={isSaving || isParsingContract}
                        className="flex items-center gap-2 p-2 px-3 bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-all text-white font-semibold text-xs"
                      >
                        {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        Salvar
                      </button>
                    </>
                  )}
                  <button 
                    onClick={handleClose}
                    className="p-2 hover:bg-slate-100 rounded-lg transition-all text-slate-400 hover:text-red-500"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Abas */}
          {(() => {
            const isPJ = profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile));
            return (
              <div className="flex border-b border-slate-100 px-6 shrink-0 bg-slate-50/50 overflow-x-auto whitespace-nowrap scrollbar-none">
                <button 
                  onClick={() => setActiveTab('pessoal')}
                  className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all ${activeTab === 'pessoal' ? 'border-emerald-600 text-emerald-600 font-extrabold' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                >
                  {isPJ ? 'Empresa & Prestador' : 'Info Pessoal'}
                </button>
                <button 
                  onClick={() => setActiveTab('endereco')}
                  className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all ${activeTab === 'endereco' ? 'border-emerald-600 text-emerald-600 font-extrabold' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                >
                  {isPJ ? 'Contato & Sede PJ' : 'Contato & Endereço'}
                </button>
                <button 
                  onClick={() => setActiveTab('complementar')}
                  className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all ${activeTab === 'complementar' ? 'border-emerald-600 text-emerald-600 font-extrabold' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                >
                  Dados Auxiliares
                </button>
                <button 
                  onClick={() => setActiveTab('fichaExecutiva')}
                  className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all ${activeTab === 'fichaExecutiva' ? 'border-emerald-600 text-emerald-600 font-extrabold' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                >
                  Ficha Executiva
                </button>
                {employeeId && (
                  <>
                    <button 
                      onClick={() => setActiveTab('trajetoria')}
                      className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all ${activeTab === 'trajetoria' ? 'border-emerald-600 text-emerald-600 font-extrabold' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                    >
                      Tempo de Serviços
                    </button>
                    <button 
                      onClick={() => setActiveTab('custo')}
                      className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all ${activeTab === 'custo' ? 'border-emerald-600 text-emerald-600 font-extrabold' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
                    >
                      {isPJ ? 'Faturamento & Custos' : 'Custo Histórico'}
                    </button>
                    <button 
                      onClick={() => setActiveTab('auditoria')}
                      className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all flex items-center gap-1.5 ${
                        activeTab === 'auditoria' 
                          ? 'border-emerald-600 text-emerald-600 font-extrabold' 
                          : auditIssues.length > 0 
                            ? 'border-transparent text-amber-500 hover:text-amber-600' 
                            : 'border-transparent text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <span>Auditoria</span>
                      {auditIssues.length > 0 && (
                        <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                          {auditIssues.length}
                        </span>
                      )}
                    </button>
                    <button 
                      onClick={() => setActiveTab('acessos')}
                      className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all flex items-center gap-1.5 ${
                        activeTab === 'acessos' 
                          ? 'border-indigo-600 text-indigo-600 font-extrabold' 
                          : 'border-transparent text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <KeyRound size={13} className={activeTab === 'acessos' ? 'text-indigo-600' : 'text-slate-400'} />
                      <span>Acessos &amp; Sistemas</span>
                      {((profile.system_accesses || (profile.metadata as any)?.system_accesses || []).length > 0) && (
                        <span className="px-1.5 py-0.2 rounded-full bg-indigo-100 text-indigo-800 text-[9px] font-black">
                          {(profile.system_accesses || (profile.metadata as any)?.system_accesses || []).length}
                        </span>
                      )}
                    </button>

                    <button 
                      onClick={() => setActiveTab('bpr')}
                      className={`px-5 py-4 text-xs font-black tracking-wider uppercase border-b-2 transition-all flex items-center gap-1.5 ${
                        activeTab === 'bpr' 
                          ? 'border-amber-500 text-amber-500 font-extrabold' 
                          : 'border-transparent text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <Coins size={13} className={activeTab === 'bpr' ? 'text-amber-500' : 'text-slate-400'} />
                      <span>BPR &amp; Entregáveis</span>
                    </button>
                  </>
                )}
              </div>
            );
          })()}

           {/* Corpo Escrolável */}
          <div className="p-6 overflow-y-auto flex-1">
            {isLoading ? (
              <div className="h-full flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
              </div>
            ) : (
               <div className="space-y-6">
                 {error && (
                   <div className="p-3 bg-red-50 text-red-700 text-xs rounded-xl flex items-center gap-2 border border-red-200">
                     <X size={16} /> {error}
                   </div>
                 )}

                 {/* ------------- ABA PESSOAL ------------- */}
                 {activeTab === 'pessoal' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                      
                      {/* Avatar & Header */}
                      <div className="flex items-start gap-4">
                        <div className="relative group">
                          <img 
                            src={profile.photo_url || profile.avatar || "https://ui-avatars.com/api/?name=" + (profile.name || "Colab") + "&background=random"} 
                            alt="Avatar" 
                            className="w-20 h-20 rounded-2xl object-cover border-4 border-white shadow-sm"
                          />
                          {isEditMode && (
                            <label className="absolute inset-0 bg-black/50 text-white rounded-2xl flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity">
                              <Upload size={18} className="mb-1" />
                              <span className="text-[10px] font-bold">Trocar</span>
                              <input type="file" className="hidden" accept="image/*" onChange={handlePhotoUpload} />
                            </label>
                          )}
                        </div>
                        
                        <div className="flex-1 space-y-2">
                          {isEditMode && (
                            <div className="mb-2">
                              <input 
                                type="text" 
                                value={profile.photo_url || profile.avatar || ''} 
                                onChange={e => handleChange('photo_url', e.target.value)} 
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-3 outline-none focus:border-emerald-500"
                                placeholder="Ou cole a URL da foto aqui..."
                              />
                            </div>
                          )}
                          <div>
                            <label className={labelClass}>Representante</label>
                            <input 
                              type="text" 
                              value={profile.name || ''} 
                              onChange={e => handleChange('name', e.target.value)} 
                              readOnly={!isEditMode}
                              className={`text-2xl font-black w-full outline-none bg-transparent ${isEditMode ? 'border-b border-slate-300 border-dashed focus:border-emerald-500 py-1' : 'text-slate-900 dark:text-white'}`}
                              placeholder="Maria José..."
                            />
                          </div>
                          <div className="flex gap-4">
                             <div className="flex-1">
                              <label className={labelClass}>Regime</label>
                              {isEditMode ? (
                                <select value={profile.linkType || 'CLT'} onChange={e => handleChange('linkType', e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-2">
                                  <option value="CLT">CLT</option>
                                  <option value="PJ">PJ</option>
                                  <option value="Estagiário">Estagiário</option>
                                </select>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">{profile.linkType || '-'}</span>
                              )}
                             </div>
                             <div className="flex-1">
                              <label className={labelClass}>Empresa</label>
                               {isEditMode ? (
                                <select value={profile.company || 'MarBR'} onChange={e => handleChange('company', e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-2">
                                  <option value="MarBR">MarBR</option>
                                  <option value="DZM">DZM</option>
                                  <option value="G2">G2</option>
                                </select>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">{profile.company || '-'}</span>
                              )}
                             </div>
                             <div className="flex-1">
                              <label className={labelClass}>Camada</label>
                              {isEditMode ? (
                                <select value={profile.camada || ''} onChange={e => handleChange('camada', e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-2">
                                  <option value="">Selecione...</option>
                                  <option value="Estratégico">Estratégico</option>
                                  <option value="Tático">Tático</option>
                                  <option value="Operacional">Operacional</option>
                                </select>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">{profile.camada || '-'}</span>
                              )}
                             </div>
                             <div className="flex-1">
                              <label className={labelClass}>Grau</label>
                              {isEditMode ? (
                                <select value={profile.grau || ''} onChange={e => handleChange('grau', e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-2">
                                  <option value="">Selecione...</option>
                                  <option value="Iniciante">Iniciante</option>
                                  <option value="Intermediário">Intermediário</option>
                                  <option value="Avançado">Avançado</option>
                                </select>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">{profile.grau || '-'}</span>
                              )}
                             </div>
                             <div className="flex-1">
                              <label className={labelClass}>Nível</label>
                              {isEditMode ? (
                                <select value={profile.nivel_enquadramento || profile.nivel || ''} onChange={e => { handleChange('nivel_enquadramento', e.target.value); handleChange('nivel', e.target.value); }} className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-2">
                                  <option value="">Selecione...</option>
                                  <option value="I">I</option>
                                  <option value="II">II</option>
                                  <option value="III">III</option>
                                </select>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">{profile.nivel_enquadramento || (['I', 'II', 'III'].includes(profile.grau || '') ? profile.grau : '-') || '-'}</span>
                              )}
                             </div>
                           </div>
                          
                          <div>
                            <label className={labelClass}>Natureza da Relação (Diana PB)</label>
                            {isEditMode ? (
                              <select 
                                value={profile.relationshipNature || ''} 
                                onChange={e => handleChange('relationshipNature', e.target.value as RelationshipNature)} 
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs py-1.5 px-2 outline-none focus:border-emerald-500"
                              >
                                <option value="">Selecione...</option>
                                <option value="CLT">CLT</option>
                                <option value="PJ-MEI">PJ-MEI</option>
                                <option value="PJ-Simples">PJ-Simples</option>
                              </select>
                            ) : (
                              <div className="text-xs font-semibold bg-slate-100 px-2 py-1 rounded text-slate-700 mt-1 self-start inline-block uppercase">
                                {profile.relationshipNature ? (RELATIONSHIP_NATURE_LABELS[profile.relationshipNature] || profile.relationshipNature) : 'Não Definido'}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Loans Indicator & Redirect */}
                      {profile.id && (profile.totalTaken || 0) > 0 && (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3 shadow-sm animate-in fade-in zoom-in-95 duration-200">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-700 shrink-0">
                              <Coins size={16} />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-slate-800">
                                Registro de Empréstimos Consignados
                              </p>
                              <p className="text-[10px] text-slate-500 font-medium">
                                {profile.balance && profile.balance > 0 
                                  ? `Possui saldo devedor ativo de ${formatCurrency(profile.balance)}`
                                  : 'Já realizou empréstimo(s) no passado (atualmente quitado)'}
                              </p>
                            </div>
                          </div>
                          <a 
                            href="/emprestimos" 
                            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-black uppercase flex items-center gap-1 shrink-0 shadow-sm transition-all active:scale-95"
                          >
                            <ExternalLink size={10} /> Detalhes
                          </a>
                        </div>
                      )}

                      {/* Fields */}
                      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className={`${labelClass} mb-0 flex items-center gap-1.5`}>
                              <UserRound size={12} className={profile.linkType === 'PJ' ? "text-blue-500" : "text-slate-400"} />
                              <span>{profile.linkType === 'PJ' ? 'CPF (Prestador / Pessoa Física)' : 'CPF'}</span>
                            </label>
                            {profile.linkType === 'PJ' && (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 tracking-wider">
                                Pessoa Física
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <input 
                              type="text" 
                              value={(() => {
                                const resp = profile.responsible_cpf || '';
                                const doc = profile.document_id || '';
                                if (resp.replace(/\D/g, '').length === 11) return resp;
                                if (doc.replace(/\D/g, '').length === 11) return doc;
                                return resp || (doc.replace(/\D/g, '').length !== 14 ? doc : '');
                              })()} 
                              onChange={e => handleCPFChange(e.target.value)} 
                              readOnly={!isEditMode} 
                              className={`${inputClass} pr-8 ${(() => {
                                const cur = (profile.responsible_cpf || profile.document_id || '').replace(/\D/g, '');
                                if (cur.length === 0) return '';
                                if (cur.length === 11 && isValidCPF(profile.responsible_cpf || profile.document_id || '')) return 'border-emerald-500/70 focus:border-emerald-500 bg-emerald-50/10';
                                if (cur.length < 11) return 'border-amber-400/80 focus:border-amber-500 bg-amber-50/10';
                                return 'border-rose-400/80 focus:border-rose-500 bg-rose-50/10';
                              })()}`} 
                              placeholder="000.000.000-00"
                            />
                            {/* Ícone de status em tempo real */}
                            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                              {(() => {
                                const cur = (profile.responsible_cpf || profile.document_id || '').replace(/\D/g, '');
                                if (cur.length === 0) return null;
                                if (cur.length === 11 && isValidCPF(profile.responsible_cpf || profile.document_id || '')) {
                                  return <CheckCircle2 size={14} className="text-emerald-500" />;
                                }
                                if (cur.length < 11) {
                                  return <AlertCircle size={14} className="text-amber-500" />;
                                }
                                return <AlertCircle size={14} className="text-rose-500" />;
                              })()}
                            </div>
                          </div>
                          {/* Helper / Validação em tempo real */}
                          {(() => {
                            const cur = (profile.responsible_cpf || profile.document_id || '').replace(/\D/g, '');
                            if (cur.length === 0) {
                              return profile.linkType === 'PJ' ? (
                                <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                                  <UserRound size={10} className="text-blue-500 shrink-0" />
                                  Documento do prestador físico titular. Não use o CNPJ aqui.
                                </p>
                              ) : null;
                            }
                            if (cur.length === 11 && isValidCPF(profile.responsible_cpf || profile.document_id || '')) {
                              return (
                                <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1">
                                  <CheckCircle2 size={11} className="shrink-0" />
                                  CPF pessoal autêntico e validado (11 dígitos).
                                </p>
                              );
                            }
                            if (cur.length < 11) {
                              return (
                                <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
                                  <AlertCircle size={11} className="shrink-0" />
                                  {cur.length} de 11 dígitos preenchidos.
                                </p>
                              );
                            }
                            return (
                              <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1">
                                <AlertCircle size={11} className="shrink-0" />
                                Dígitos verificadores do CPF inválidos.
                              </p>
                            );
                          })()}
                        </div>
                        <div>
                          <label className={labelClass}>RG</label>
                          <input type="text" value={profile.document_rg || ''} onChange={e => handleChange('document_rg', e.target.value)} readOnly={!isEditMode} className={inputClass} placeholder="00.000.000-0"/>
                        </div>
                        <div>
                          <label className={labelClass}>E-mail Profissional</label>
                          <input 
                            type="email" 
                            value={profile.email_professional || ''} 
                            onChange={e => handleChange('email_professional', e.target.value)} 
                            readOnly={!isEditMode} 
                            className={inputClass} 
                            placeholder="usuario@empresa.com"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Telefone Profissional</label>
                          <input 
                            type="text" 
                            value={profile.phone_professional || ''} 
                            onChange={e => handleProfessionalPhoneChange(e.target.value)} 
                            readOnly={!isEditMode} 
                            className={inputClass} 
                            placeholder="(00) 00000-0000"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>{getRemunerationLabel(profile.linkType || 'CLT').full}</label>
                          <input 
                            type="number" 
                            step="0.01" 
                            value={
                              profile.remuneration_fixed !== undefined && profile.remuneration_fixed !== null
                                ? (Number(profile.remuneration_fixed) === 0 && (Number(profile.remuneration) || 0) > 0 ? profile.remuneration : profile.remuneration_fixed)
                                : ((profile.remuneration !== undefined && profile.remuneration !== null && Number(profile.remuneration) > 0) ? profile.remuneration : '')
                            } 
                            onChange={e => {
                              const rawVal = e.target.value;
                              const val = rawVal === '' ? '' : parseFloat(rawVal);
                              handleChange('remuneration_fixed', val as any);
                              const numVal = typeof val === 'number' ? val : 0;
                              const tot = numVal + (Number(profile.remuneration_bonus) || 0) + (Number(profile.remuneration_commission) || 0) + (Number(profile.remuneration_connectivity) || 0) + (Number(profile.remuneration_incentives) || 0);
                              handleChange('remuneration', tot);
                            }} 
                            readOnly={!isEditMode} 
                            className={inputClass} 
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Bônus</label>
                          <input 
                            type="number" 
                            step="0.01" 
                            value={profile.remuneration_bonus ?? ''} 
                            onChange={e => {
                              const rawVal = e.target.value;
                              const val = rawVal === '' ? '' : parseFloat(rawVal);
                              handleChange('remuneration_bonus', val as any);
                              const numVal = typeof val === 'number' ? val : 0;
                              const baseVal = (Number(profile.remuneration_fixed) || Number(profile.remuneration) || 0);
                              const tot = baseVal + numVal + (Number(profile.remuneration_commission) || 0) + (Number(profile.remuneration_connectivity) || 0) + (Number(profile.remuneration_incentives) || 0);
                              handleChange('remuneration', tot);
                            }} 
                            readOnly={!isEditMode} 
                            className={inputClass} 
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Conectividade</label>
                          <input 
                            type="number" 
                            step="0.01" 
                            value={profile.remuneration_connectivity ?? ''} 
                            onChange={e => {
                              const rawVal = e.target.value;
                              const val = rawVal === '' ? '' : parseFloat(rawVal);
                              handleChange('remuneration_connectivity', val as any);
                              const numVal = typeof val === 'number' ? val : 0;
                              const baseVal = (Number(profile.remuneration_fixed) || Number(profile.remuneration) || 0);
                              const tot = baseVal + (Number(profile.remuneration_bonus) || 0) + (Number(profile.remuneration_commission) || 0) + numVal + (Number(profile.remuneration_incentives) || 0);
                              handleChange('remuneration', tot);
                            }} 
                            readOnly={!isEditMode} 
                            className={inputClass} 
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Incentivos</label>
                          <input 
                            type="number" 
                            step="0.01" 
                            value={profile.remuneration_incentives ?? ''} 
                            onChange={e => {
                              const rawVal = e.target.value;
                              const val = rawVal === '' ? '' : parseFloat(rawVal);
                              handleChange('remuneration_incentives', val as any);
                              const numVal = typeof val === 'number' ? val : 0;
                              const baseVal = (Number(profile.remuneration_fixed) || Number(profile.remuneration) || 0);
                              const tot = baseVal + (Number(profile.remuneration_bonus) || 0) + (Number(profile.remuneration_commission) || 0) + (Number(profile.remuneration_connectivity) || 0) + numVal;
                              handleChange('remuneration', tot);
                            }} 
                            readOnly={!isEditMode} 
                            className={inputClass} 
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Plano de Comissão</label>
                          <select
                              value={profile.commission_plan || ''}
                              onChange={e => handleChange('commission_plan', e.target.value)}
                              disabled={!isEditMode}
                              className={inputClass}
                            >
                              <option value="">Sem Comissão</option>
                              <option value="Sim">Sim</option>
                              <option value="Não">Não</option>
                            </select>
                        </div>
                        <div>
                          <label className={labelClass}>{getRemunerationLabel(profile.linkType || 'CLT').bruto} (Total Geral)</label>
                          <div className="py-3 text-base text-slate-900 dark:text-white font-extrabold">
                            {formatCurrency((Number(profile.remuneration_fixed) || Number(profile.remuneration) || 0) + (Number(profile.remuneration_bonus) || 0) + (Number(profile.remuneration_commission) || 0) + (Number(profile.remuneration_connectivity) || 0) + (Number(profile.remuneration_incentives) || 0))}
                          </div>
                        </div>
                        <div>
                           <label className={labelClass}>Chave PIX</label>
                           <input type="text" value={profile.pix_key || ''} onChange={e => handleChange('pix_key', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                         </div>
                           <div>
                             <div className="flex items-center justify-between">
                               <label className={labelClass}>Início Contrato</label>
                               {!isEditMode && profile.start_date && (
                                 <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1">
                                   {profile.linked_previous_employee_id && previousEmployeeProfile?.start_date && profile.is_unified_history !== false
                                     ? (calculateCombinedCompanyTime(
                                         previousEmployeeProfile.start_date,
                                         previousEmployeeProfile.resignation_date,
                                         profile.start_date,
                                         profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined
                                       ) || formatCompanyTime(profile.start_date)) + " (CLT + PJ)"
                                     : formatCompanyTime(
                                         profile.start_date,
                                         profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined
                                       )}
                                 </span>
                               )}
                             </div>
                             <input type="date" name="start_date" value={profile.start_date || ''} onChange={e => handleChange('start_date', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div>
                             <label className={labelClass}>Vencimento Contrato/Aditivo</label>
                             <input 
                               type="date" 
                               name="contract_expiry_date" 
                               value={profile.contract_expiry_date || ''} 
                               onChange={e => handleChange('contract_expiry_date', e.target.value)} 
                               readOnly={!isEditMode} 
                               className={inputClass}
                             />
                             <span className="text-[9px] text-slate-400 mt-0.5 block">Para alertas e monitoramento de renovação</span>
                           </div>
                           <div>
                             <div className="flex items-center justify-between">
                               <label className={labelClass}>Final de Contrato</label>
                               {!isEditMode && (profile.resignation_date || profile.status_end_date) && (() => {
                                 const endDateStr = profile.resignation_date || profile.status_end_date;
                                 const isPast = endDateStr ? new Date(endDateStr + 'T12:00:00').getTime() <= new Date().getTime() : false;
                                 const isTerminated = profile.status === 'Inativo' || isPast;
                                 if (isTerminated) {
                                   return (
                                     <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-100">
                                       Encerrado
                                     </span>
                                   );
                                 }
                                 return (
                                   <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                     Término Previsto
                                   </span>
                                 );
                               })()}
                             </div>
                             <input 
                               type="date" 
                               name="resignation_date" 
                               value={profile.resignation_date || profile.status_end_date || ''} 
                               onChange={e => { 
                                 handleChange('resignation_date', e.target.value); 
                                 handleChange('status_end_date', e.target.value); 
                               }} 
                               readOnly={!isEditMode} 
                               className={inputClass}
                             />
                             <span className="text-[9px] text-slate-400 mt-0.5 block">Data fim em caso de distrato / não renovação</span>
                           </div>
                           <div>
                             <label className={labelClass}>Data Revisão Valor Base</label>
                             <input type="date" name="last_raise_date" value={profile.last_raise_date || ''} onChange={e => handleChange('last_raise_date', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                             <span className="text-[9px] text-slate-400 mt-0.5 block">Se vazio, usará o Início Contrato nos alertas</span>
                           </div>
                           <div>
                              <label className={labelClass}>Data Alteração Grau</label>
                              <input type="date" name="last_grade_date" value={profile.last_grade_date || ''} onChange={e => handleChange('last_grade_date', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                              <span className="text-[9px] text-slate-400 mt-0.5 block">Se vazio, usará o Início Contrato nos alertas</span>
                           </div>

                        {/* BLOCO DE UNIFICAÇÃO DE VÍNCULO (TRANSIÇÃO CLT -> PJ) */}
                        <div className="col-span-2 p-4 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3 mt-2 shadow-sm">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <LinkIcon className="w-4 h-4 text-emerald-600" />
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                Unificação de Cadastro (Transição CLT ➔ PJ / Múltiplos Vínculos)
                              </span>
                            </div>
                            {profile.linked_previous_employee_id && previousEmployeeProfile && (
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                  ✦ Regimes Consolidados ({previousEmployeeProfile.linkType || 'CLT'} + {profile.linkType || 'PJ'})
                                </span>
                                {isEditMode && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (confirm("Deseja desvincular este cadastro da ficha anterior?")) {
                                        handleChange('linked_previous_employee_id', '');
                                        handleChange('is_unified_history', false);
                                        setPreviousEmployeeProfile(null);
                                      } 
                                    }}
                                    className="text-[10px] font-bold text-rose-600 hover:text-rose-800 hover:underline ml-1"
                                  >
                                    Desvincular
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {profile.linked_previous_employee_id && previousEmployeeProfile ? (
                            /* CARD EXECUTIVO DE VÍNCULOS UNIFICADOS */
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {/* Bloco 1: Vínculo Anterior */}
                                <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 text-xs shadow-xs">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">1º Vínculo (Anterior)</span>
                                    <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                      {previousEmployeeProfile.linkType || 'CLT'} • Rescindido
                                    </span>
                                  </div>
                                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {previousEmployeeProfile.name}
                                  </p>
                                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Escopo / Cargo</span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300 truncate block">
                                        {previousEmployeeProfile.job_role || 'Estagiário de RH'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Empresa</span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300 block">
                                        {previousEmployeeProfile.company || 'MarBR'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Período Vigência</span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300 block">
                                        {previousEmployeeProfile.start_date ? new Date(previousEmployeeProfile.start_date + 'T12:00:00').toLocaleDateString('pt-BR') : '-'} a {previousEmployeeProfile.resignation_date ? new Date(previousEmployeeProfile.resignation_date + 'T12:00:00').toLocaleDateString('pt-BR') : 'Rescisão'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Tempo de Casa CLT</span>
                                      <span className="font-bold text-slate-700 dark:text-slate-300 block">
                                        {formatCompanyTime(previousEmployeeProfile.start_date, previousEmployeeProfile.resignation_date)}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Bloco 2: Vínculo Vigente */}
                                <div className="p-3 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 rounded-xl space-y-2 text-xs shadow-xs">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">2º Vínculo (Vigente)</span>
                                    <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                      {profile.linkType || 'PJ'} • {profile.status || 'Ativo'}
                                    </span>
                                  </div>
                                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {profile.corporate_name || profile.name}
                                  </p>
                                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Escopo Contratado</span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300 truncate block">
                                        {profile.job_role || 'Terceirizado...'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Empresa</span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300 block">
                                        {profile.company || 'MarBR'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Início Contrato</span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300 block">
                                        {profile.start_date ? new Date(profile.start_date + 'T12:00:00').toLocaleDateString('pt-BR') : '-'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] block text-slate-400 font-semibold uppercase">Tempo de Casa PJ</span>
                                      <span className="font-bold text-emerald-600 dark:text-emerald-400 block">
                                        {formatCompanyTime(profile.start_date, profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Barra Consolidada de Tempo e Opção de Soma */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                                <div>
                                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                                    Tempo Total de Casa Unificado
                                  </span>
                                  <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                                    {calculateCombinedCompanyTime(
                                      previousEmployeeProfile.start_date,
                                      previousEmployeeProfile.resignation_date,
                                      profile.start_date,
                                      profile.status === 'Inativo' ? (profile.resignation_date || profile.status_end_date) : undefined
                                    )}
                                  </span>
                                </div>
                                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={profile.is_unified_history !== false}
                                    onChange={e => handleChange('is_unified_history', e.target.checked)}
                                    disabled={!isEditMode}
                                    className="w-4 h-4 text-emerald-600 rounded border-slate-300 disabled:opacity-60"
                                  />
                                  <span>Somar tempo de casa e valores acumulados nos dois regimes</span>
                                </label>
                              </div>
                            </div>
                          ) : (
                            /* QUANDO AINDA NÃO POSSUI VÍNCULO ANTERIOR */
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className={labelClass}>Vincular ao Cadastro CLT / Anterior</label>
                                  {isEditMode && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const match = allEmployees.find(e => 
                                          e.id !== profile.id && 
                                          (e.name.toLowerCase().trim() === (profile.name || '').toLowerCase().trim() ||
                                           (e.document_id && profile.document_id && e.document_id.replace(/\D/g, '') === profile.document_id.replace(/\D/g, '')))
                                        );
                                        if (match) {
                                          handleChange('linked_previous_employee_id', match.id);
                                          handleChange('is_unified_history', true);
                                          if (profile.id) fetchProfile(profile.id);
                                        } else {
                                          alert("Nenhum outro cadastro com nome ou CPF idêntico foi encontrado para vincular automaticamente.");
                                        }
                                      }}
                                      className="text-[10px] font-bold text-emerald-600 hover:text-emerald-800 underline"
                                    >
                                      ⚡ Auto-Detectar por CPF/Nome
                                    </button>
                                  )}
                                </div>
                                {isEditMode ? (
                                  <select
                                    value={profile.linked_previous_employee_id || ''}
                                    onChange={e => {
                                      const val = e.target.value;
                                      handleChange('linked_previous_employee_id', val);
                                      if (val) {
                                        handleChange('is_unified_history', true);
                                        PeopleService.getEmployeeProfile(val, isTestMode).then(setPreviousEmployeeProfile).catch(() => {});
                                      } else {
                                        setPreviousEmployeeProfile(null);
                                      }
                                    }}
                                    className="w-full bg-white border border-slate-200 rounded-lg text-xs py-2 px-2.5 outline-none focus:border-emerald-500 font-medium"
                                  >
                                    <option value="">Nenhum (Cadastro Independente)</option>
                                    {allEmployees
                                      .filter(e => e.id !== profile.id)
                                      .map(e => (
                                        <option key={e.id} value={e.id}>
                                          🔗 {e.name} ({e.linkType || 'CLT'} - {e.status})
                                        </option>
                                      ))}
                                  </select>
                                ) : (
                                  <span className="text-xs font-semibold text-slate-500 block py-1">
                                    Nenhum vínculo anterior acumulado (Cadastro independente)
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 pb-1">
                                <label className="flex items-center gap-2 text-xs font-semibold text-slate-500 cursor-not-allowed">
                                  <input
                                    type="checkbox"
                                    checked={false}
                                    disabled={true}
                                    className="w-4 h-4 text-emerald-600 rounded border-slate-300 opacity-40"
                                  />
                                  <span>Somar tempo de casa e valores acumulados nos dois regimes</span>
                                </label>
                              </div>
                            </div>
                          )}
                        </div>
                        
                        <div className="col-span-2 mt-4">
                           <div className="flex justify-between items-center mb-2">
                              <h4 className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-2">
                                <Files size={12} /> Contratos e Documentos Base
                              </h4>
                              {profile.id && (
                                <label className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded cursor-pointer hover:bg-emerald-100 transition-all flex items-center gap-1">
                                  <Upload size={12} /> Anexar Documento
                                  <input type="file" className="hidden" onChange={handleBaseContractUpload} />
                                </label>
                              )}
                           </div>
                           <div className="space-y-2">
                              {profile.links_contratos?.split('\n').filter(l => l.trim()).map((line, idx) => {
                                const urlMatch = line.match(/\((.*?)\)/);
                                const labelMatch = line.match(/\[(.*?)\]/);
                                const url = urlMatch ? urlMatch[1] : null;
                                const label = labelMatch ? labelMatch[1] : line;
                                
                                return (
                                  <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 border border-slate-100 rounded-lg group">
                                    <div className="flex items-center gap-2 overflow-hidden">
                                      <FileText size={14} className="text-blue-500 shrink-0" />
                                      {url ? (
                                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-blue-600 hover:underline truncate">
                                          {label}
                                        </a>
                                      ) : (
                                        <span className="text-xs text-slate-600 truncate">{line}</span>
                                      )}
                                    </div>
                                    <button onClick={() => handleDeleteLink('links_contratos', line)} className="p-1 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                );
                              })}
                              {!profile.links_contratos && <p className="text-[10px] text-slate-400 italic">Nenhum documento anexado.</p>}
                           </div>
                        </div>

                        {/* Meus Aditivos Contratuais (Acesso Direto & Emissão Avulsa) */}
                        <div className="col-span-2 mt-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                           <div className="flex flex-wrap justify-between items-center mb-2 gap-2">
                              <h4 className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-2">
                                <FileText size={12} className="text-emerald-600" /> Meus Aditivos Contratuais
                              </h4>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile))) && (
                                  <button
                                    type="button"
                                    onClick={handleOpenStandalonePjAdditive}
                                    className="text-[10px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all shadow-sm"
                                    title="Gerar Termo Aditivo PJ avulso a qualquer momento (mesmo sem alteração prévia de valor ou escopo)"
                                  >
                                    <Sparkles size={11} /> Gerar Termo Aditivo Avulso
                                  </button>
                                )}
                                {profile.id && (
                                  <label className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-lg cursor-pointer hover:bg-emerald-100 border border-emerald-200 transition-all flex items-center gap-1">
                                    <Upload size={11} /> Anexar Aditivo
                                    <input type="file" className="hidden" accept=".pdf,.doc,.docx,.jpg,.png" onChange={handleAdditiveUpload} />
                                  </label>
                                )}
                              </div>
                           </div>
                           <div className="space-y-1.5">
                              {profile.links_aditivos?.split('\n').filter(l => l.trim()).map((line, idx) => {
                                const urlMatch = line.match(/\((.*?)\)/);
                                const labelMatch = line.match(/\[(.*?)\]/);
                                const url = urlMatch ? urlMatch[1] : null;
                                const label = labelMatch ? labelMatch[1] : line;
                                const isPending = line.toLowerCase().includes('pendente assinatura') || (url && url.startsWith('#pendente:'));
                                return (
                                  <div key={idx} className={`flex items-center justify-between p-2 rounded-lg border group ${isPending ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800' : 'bg-slate-50 dark:bg-slate-900/50 border-slate-100 dark:border-slate-800'}`}>
                                    <div className="flex items-center gap-2 overflow-hidden">
                                      <FileText size={13} className={isPending ? 'text-amber-600 shrink-0' : 'text-emerald-600 shrink-0'} />
                                      {url && !url.startsWith('#pendente:') ? (
                                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline truncate">
                                          {label}
                                        </a>
                                      ) : (
                                        <span className={`text-xs font-semibold truncate ${isPending ? 'text-amber-800 dark:text-amber-200' : 'text-slate-600'}`}>{label}</span>
                                      )}
                                      {isPending && (
                                        <span className="px-1.5 py-0.5 text-[9px] font-black uppercase rounded bg-amber-200/80 text-amber-900 shrink-0">
                                          Pendente
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {isPending && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const waUrl = PjAdditiveService.buildZapSignReminderWhatsAppUrl(profile);
                                            if (waUrl) {
                                              window.open(waUrl, '_blank', 'noopener,noreferrer');
                                            } else {
                                              navigator.clipboard.writeText(PjAdditiveService.buildZapSignReminderText(profile));
                                              alert('Mensagem padronizada de lembrete copiada para a área de transferência!');
                                            }
                                          }}
                                          className="text-[10px] font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 px-2 py-0.5 rounded flex items-center gap-1 transition-all"
                                          title="Disparar lembrete padronizado no WhatsApp do prestador"
                                        >
                                          <Phone size={10} /> Cobrar WhatsApp
                                        </button>
                                      )}
                                      {isPending && profile.id && (
                                        <label className="text-[10px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-2 py-0.5 rounded cursor-pointer flex items-center gap-1 transition-all">
                                          <Upload size={10} /> Assinado
                                          <input type="file" className="hidden" accept=".pdf,.doc,.docx,.jpg,.png" onChange={handleAdditiveUpload} />
                                        </label>
                                      )}
                                      <button type="button" onClick={() => handleDeleteLink('links_aditivos', line)} className="p-1 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                              {!profile.links_aditivos && <p className="text-[10px] text-slate-400 italic">Nenhum termo aditivo registrado. Use &quot;Gerar Termo Aditivo Avulso&quot; para emitir uma nova minuta ou anexe um PDF.</p>}
                           </div>
                        </div>

                        <div>
                          <label className={labelClass}>Status</label>
                           {isEditMode ? (
                                <select value={profile.status || 'Ativo'} onChange={e => handleChange('status', e.target.value as Employee['status'])} className={inputClass}>
                                  <option value="Ativo">Ativo</option>
                                  <option value="Férias">Férias</option>
                                  <option value="Inativo">Inativo</option>
                                </select>
                           ) : (
                                <div className="text-sm font-semibold flex items-center gap-2 mt-2">
                                  {profile.status === 'Ativo' ? <CheckCircle2 size={16} className="text-emerald-500" /> : <X size={16} className="text-red-500" />} 
                                  {profile.status}
                                </div>
                           )}
                        </div>

                        <div className="col-span-2 pt-4 border-t border-dashed border-slate-200">
                          {(() => {
                            const isPJ = profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile));
                            return (
                              <>
                                <h4 className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-2 mb-3">
                                  <Briefcase size={11}/> {isPJ ? 'Atuação — Área Atendida & Escopo do Serviço' : 'Posição Atual — Histórico de Setor & Escopo'}
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                  <div>
                                    <label className={labelClass}>{isPJ ? 'Área Atendida / Unidade' : 'Setor / Departamento'}</label>
                                    <input 
                                      type="text" 
                                      value={profile.department || ''} 
                                      onChange={e => {
                                        const val = e.target.value;
                                        const normalized = val ? val.charAt(0).toUpperCase() + val.slice(1) : val;
                                        handleChange('department', normalized);
                                      }} 
                                      readOnly={!isEditMode} 
                                      className={inputClass} 
                                      placeholder={isPJ ? "Ex: Operações, Jurídico..." : "Ex: Administrativo"}
                                      list="setores-list"
                                    />
                                    <datalist id="setores-list">
                                      {setores.map(s => <option key={s} value={s} />)}
                                    </datalist>
                                  </div>
                                  <div>
                                    <label className={labelClass}>Escopo</label>
                                    <input 
                                      type="text" 
                                      value={profile.job_role || ''} 
                                      onChange={e => handleChange('job_role', e.target.value)} 
                                      onBlur={() => {
                                        if (isPJ && profile.job_role) {
                                          handleChange('job_role', formatPjRole(profile.job_role));
                                        }
                                      }}
                                      readOnly={!isEditMode} 
                                      className={inputClass} 
                                      placeholder={isPJ ? "Ex: Terceirizado Consultoria em TI, Médico..." : "Ex: Analista Financeiro"}
                                    />
                                  </div>
                                  <div>
                                    <label className={labelClass}>{isPJ ? 'Início nesta Atuação / Escopo' : 'Início neste Setor/Função'}</label>
                                    <input 
                                      type="date" 
                                      value={profile.department_start_date || ''} 
                                      onChange={e => handleChange('department_start_date', e.target.value)} 
                                      readOnly={!isEditMode} 
                                      className={inputClass}
                                    />
                                  </div>
                                </div>
                              </>
                            );
                          })()}
                          <div className="mt-3 space-y-2">
                              <p className="text-[10px] font-bold text-slate-400 uppercase">Histórico de Mudanças</p>
                              {history.filter(h => {
                                const t = (h.event_type || '').toLowerCase();
                                return t.includes('setor') || t.includes('cargo') || t.includes('função') || t.includes('escopo');
                              }).map((h, i) => (
                                <div key={i} className="flex items-center gap-3 p-2 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-100 dark:border-slate-800">
                                  <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/40 px-2 py-0.5 rounded">{formatHistoryType(h.event_type)}</span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">{h.change_date ? formatDateBR(h.change_date) : '—'}</span>
                                  {h.observations && <span className="text-[10px] text-slate-600 dark:text-slate-300 truncate">{formatHistoryObservations(h.observations)}</span>}
                                </div>
                              ))}
                            </div>
                        </div>
                      </div>
                    </motion.div>
                 )}

                 {/* ------------- ABA CONTATO & ENDEREÇO ------------- */}
                 {activeTab === 'endereco' && (
                     <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                       
                       {/* Seção 1: Contatos Pessoais */}
                       <div>
                         <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-4 flex items-center gap-2">
                           <Phone size={16}/> Contatos Pessoais
                         </h4>
                         <div className="grid grid-cols-2 gap-4">
                           <div>
                             <label className={labelClass}>E-mail Pessoal</label>
                             <input type="email" value={profile.email || ''} onChange={e => handleChange('email', e.target.value)} readOnly={!isEditMode} className={inputClass} placeholder="usuario@gmail.com"/>
                           </div>
                           <div>
                             <label className={labelClass}>Telefone Pessoal</label>
                             <input type="text" value={profile.phone || ''} onChange={e => handlePhoneChange(e.target.value)} readOnly={!isEditMode} className={inputClass} placeholder="(00) 00000-0000"/>
                           </div>
                         </div>
                       </div>

                       {/* Seção 2: Endereço Residencial */}
                       <div>
                         <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-4 flex items-center gap-2">
                           <Home size={16}/> Endereço Residencial
                         </h4>
                         <div className="grid grid-cols-12 gap-4">
                           <div className="col-span-12 md:col-span-4">
                              <div className="flex justify-between items-center">
                                <label className={labelClass}>CEP</label>
                                <div className="flex items-center gap-1.5 mb-1">
                                  {isSearchingCEP && (
                                    <span className="text-[10px] text-blue-500 animate-pulse font-medium">Buscando...</span>
                                  )}
                                  {cepError && (
                                    <span className="text-[10px] text-red-500 font-medium">{cepError}</span>
                                  )}
                                  {!isSearchingCEP && !cepError && isEditMode && (
                                    <button type="button" onClick={() => handleBuscarCEP()} className="text-[10px] text-emerald-600 font-bold hover:underline">
                                      Buscar
                                    </button>
                                  )}
                                </div>
                              </div>
                              <input 
                                type="text" 
                                value={profile.zip_code || ''} 
                                onChange={e => handleCEPChange(e.target.value)} 
                                maxLength={9}
                                readOnly={!isEditMode} 
                                className={inputClass} 
                                placeholder="00000-000"
                              />
                           </div>
                           <div className="col-span-12 md:col-span-8">
                              <label className={labelClass}>Logradouro</label>
                              <input type="text" value={profile.street || ''} onChange={e => handleChange('street', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           
                           <div className="col-span-4">
                              <label className={labelClass}>Número</label>
                              <input type="text" value={profile.number || ''} onChange={e => handleChange('number', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div className="col-span-8">
                              <label className={labelClass}>Complemento</label>
                              <input type="text" value={profile.complement || ''} onChange={e => handleChange('complement', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>

                           <div className="col-span-12 md:col-span-6">
                              <label className={labelClass}>Bairro</label>
                              <input type="text" value={profile.neighborhood || ''} onChange={e => handleChange('neighborhood', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div className="col-span-9 md:col-span-4">
                              <label className={labelClass}>Cidade</label>
                              <input type="text" value={profile.city || ''} onChange={e => handleChange('city', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div className="col-span-3 md:col-span-2">
                              <label className={labelClass}>UF</label>
                              <input type="text" value={profile.state || ''} onChange={e => handleChange('state', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                         </div>
                       </div>

                       {/* Seção 3: Endereço da Empresa (CNPJ) - se for PJ */}
                       {profile.linkType === 'PJ' && (
                         <div>
                           <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-4 flex items-center gap-2">
                             <Building2 size={16}/> Endereço da Empresa (CNPJ)
                           </h4>
                           <div className="grid grid-cols-12 gap-4">
                             {isEditMode && (
                               <div className="col-span-12 flex items-center gap-2 mb-2">
                                 <input 
                                   type="checkbox" 
                                   id="copiarEndereco" 
                                   onChange={e => handleCopyAddress(e.target.checked)}
                                   className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
                                 />
                                 <label htmlFor="copiarEndereco" className="text-xs font-bold text-slate-600 cursor-pointer">
                                   Endereço da empresa é o mesmo do endereço pessoal
                                 </label>
                               </div>
                             )}

                             <div className="col-span-12 md:col-span-4">
                                <div className="flex justify-between items-center">
                                  <label className={labelClass}>CEP da Empresa</label>
                                  <div className="flex items-center gap-1.5 mb-1">
                                    {isSearchingCNPJCEP && (
                                      <span className="text-[10px] text-blue-500 animate-pulse font-medium">Buscando...</span>
                                    )}
                                    {cnpjCepError && (
                                      <span className="text-[10px] text-red-500 font-medium">{cnpjCepError}</span>
                                    )}
                                    {!isSearchingCNPJCEP && !cnpjCepError && isEditMode && (
                                      <button type="button" onClick={() => handleBuscarCNPJCEP()} className="text-[10px] text-emerald-600 font-bold hover:underline">
                                        Buscar
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <input 
                                  type="text" 
                                  value={profile.cnpj_zip_code || ''} 
                                  onChange={e => handleCNPJCEPChange(e.target.value)} 
                                  maxLength={9}
                                  readOnly={!isEditMode} 
                                  className={inputClass} 
                                  placeholder="00000-000"
                                />
                             </div>
                             <div className="col-span-12 md:col-span-8">
                                 <div className="flex justify-between items-center">
                                   <label className={labelClass}>Logradouro da Empresa</label>
                                   {isEditMode && (
                                     <button
                                       type="button"
                                       onClick={() => handleBuscarCEPPorEndereco(true)}
                                       className="text-[10px] text-indigo-600 font-bold hover:underline mb-1 flex items-center gap-1 cursor-pointer"
                                     >
                                       🔍 Buscar CEP por Endereço
                                     </button>
                                   )}
                                 </div>
                                 <input type="text" value={profile.cnpj_street || ''} onChange={e => handleChange('cnpj_street', e.target.value)} readOnly={!isEditMode} className={inputClass} placeholder="Rua / Av..."/>
                             </div>
                             
                             <div className="col-span-4">
                                <label className={labelClass}>Número</label>
                                <input type="text" value={profile.cnpj_number || ''} onChange={e => handleChange('cnpj_number', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                             </div>
                             <div className="col-span-8">
                                <label className={labelClass}>Complemento</label>
                                <input type="text" value={profile.cnpj_complement || ''} onChange={e => handleChange('cnpj_complement', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                             </div>

                             <div className="col-span-12 md:col-span-6">
                                <label className={labelClass}>Bairro</label>
                                <input type="text" value={profile.cnpj_neighborhood || ''} onChange={e => handleChange('cnpj_neighborhood', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                             </div>
                             <div className="col-span-9 md:col-span-4">
                                <label className={labelClass}>Cidade</label>
                                <input type="text" value={profile.cnpj_city || ''} onChange={e => handleChange('cnpj_city', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                             </div>
                             <div className="col-span-3 md:col-span-2">
                                <label className={labelClass}>UF</label>
                                <input type="text" value={profile.cnpj_state || ''} onChange={e => handleChange('cnpj_state', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                             </div>
                           </div>
                         </div>
                       )}

                       {/* Seção 4: Contatos de Referência & Emergência */}
                       <div>
                         <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-4 flex items-center gap-2">
                           <MapPin size={16}/> Contatos de Referência & Emergência
                         </h4>
                         <div className="grid grid-cols-2 gap-4">
                           <div>
                             <label className={labelClass}>Nome (Emergência)</label>
                             <input type="text" value={profile.emergency_contact_name || ''} onChange={e => handleChange('emergency_contact_name', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div>
                             <label className={labelClass}>Telefone (Emergência)</label>
                             <input type="text" value={profile.emergency_contact_phone || ''} onChange={e => handleChange('emergency_contact_phone', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div>
                             <label className={labelClass}>Nome (Referência Pessoal)</label>
                             <input type="text" value={profile.pessoa_referencia_nome || ''} onChange={e => handleChange('pessoa_referencia_nome', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                           <div>
                             <label className={labelClass}>Telefone (Referência Pessoal)</label>
                             <input type="text" value={profile.pessoa_referencia_telefone || ''} onChange={e => handleChange('pessoa_referencia_telefone', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                           </div>
                         </div>
                       </div>

                     </motion.div>
                  )}

                 {/* ------------- ABA COMPLEMENTAR ------------- */}
                 {activeTab === 'complementar' && (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                        
                        {/* Seção 1: Controle Trabalhista & Localidade */}
                        <div>
                          <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-4 flex items-center gap-2">
                            <Briefcase size={16}/> Controle & Localidade
                          </h4>
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className={labelClass}>Faz parte de Terceirização?</label>
                              {isEditMode ? (
                                <select 
                                  value={profile.is_outsourced ? 'true' : 'false'} 
                                  onChange={e => handleChange('is_outsourced', e.target.value === 'true')} 
                                  className={inputClass}
                                >
                                  <option value="false">Não (Contratação Direta)</option>
                                  <option value="true">Sim (Terceirizado)</option>
                                </select>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                                  {profile.is_outsourced ? 'Sim (Terceirizado)' : 'Não'}
                                </span>
                              )}
                            </div>
                            <div>
                              <label className={labelClass}>Local de Prestação do Serviço</label>
                              {isEditMode ? (
                                <>
                                  <input
                                    list="service-locations-list"
                                    value={profile.service_location || ''}
                                    onChange={e => handleChange('service_location', e.target.value)}
                                    className={inputClass}
                                    placeholder="Digite ou selecione um local..."
                                  />
                                  <datalist id="service-locations-list">
                                    {serviceLocations.map((loc, i) => (
                                      <option key={i} value={loc} />
                                    ))}
                                    <option value="Escritório" />
                                    <option value="Home Office" />
                                    <option value="Cliente" />
                                    <option value="Híbrido" />
                                  </datalist>
                                </>
                              ) : (
                                <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                                  {profile.service_location || 'Não Definido'}
                                </span>
                              )}
                            </div>
                            <div className="col-span-2 space-y-2">
                              <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 p-3 rounded-xl hover:bg-amber-100 transition-colors">
                                <input
                                  type="checkbox"
                                  checked={profile.has_invoice_glosa || false}
                                  onChange={e => isEditMode && handleChange('has_invoice_glosa', e.target.checked)}
                                  disabled={!isEditMode}
                                  className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4"
                                />
                                <span className="flex items-center gap-1.5"><AlertCircle size={14}/> Houve Glosa na última NF deste prestador (Sinalizador Manual)</span>
                              </label>

                              {/* Glosas Apuradas Automaticamente no Histórico Financeiro Mês a Mês */}
                              {(() => {
                                const glosaCosts = (costs || []).filter(c => 
                                  Number(c.valor_glosa_base || 0) > 0 || 
                                  Number(c.valor_glosa_bonus || 0) > 0 || 
                                  Number((c as any).glosa || (c as any).desconto_glosa || 0) > 0
                                );
                                if (glosaCosts.length === 0) return null;
                                return (
                                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5">
                                    <div className="flex items-center justify-between text-xs font-black text-rose-800 uppercase">
                                      <span className="flex items-center gap-1.5">
                                        <AlertCircle size={14} className="text-rose-600" />
                                        Glosas Apuradas no Histórico ({glosaCosts.length} competência{glosaCosts.length > 1 ? 's' : ''})
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                                      {glosaCosts.map(gc => {
                                        const totalG = Number(gc.valor_glosa_base || 0) + Number(gc.valor_glosa_bonus || 0) + Number((gc as any).glosa || (gc as any).desconto_glosa || 0);
                                        return (
                                          <span key={gc.id || gc.competencia} className="px-2.5 py-1 bg-white border border-rose-300 rounded-lg text-rose-800 font-mono text-xs font-bold shadow-xs">
                                            {gc.competencia}: {formatCurrency(totalG)}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </div>

                        {/* PJ Data (if applicable) */}
                        {profile.linkType === 'PJ' && (
                          <div className="space-y-4">
                            {/* Card Pedagógico de Separação Documental */}
                            <div className="p-3 bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/40 rounded-xl text-xs space-y-1">
                              <div className="flex items-center gap-1.5 font-bold text-blue-900 dark:text-blue-300 text-[11px] uppercase tracking-wider">
                                <Shield size={13} className="text-blue-600 dark:text-blue-400" /> Separação de Identificadores — PJ vs. Prestador
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                O <strong className="text-slate-900 dark:text-slate-200">CNPJ (14 dígitos)</strong> é o documento fiscal da empresa contratada emitente de NFs. O <strong className="text-slate-900 dark:text-slate-200">CPF (11 dígitos)</strong> identifica a pessoa física titular/representante, sincronizado automaticamente entre as abas.
                              </p>
                            </div>

                            <div>
                              <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-4 flex items-center gap-2">
                                <Building2 size={15} className="text-amber-500" /> Dados da Empresa (PJ)
                              </h4>
                              <div className="grid grid-cols-2 gap-4">
                                <div className="col-span-2 md:col-span-1">
                                  <div className="flex items-center justify-between mb-1">
                                    <label className={`${labelClass} mb-0 flex items-center gap-1.5`}>
                                      <Building2 size={12} className="text-amber-500" />
                                      <span>CNPJ (Empresa Contratada)</span>
                                    </label>
                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 tracking-wider">
                                      Pessoa Jurídica
                                    </span>
                                  </div>
                                  <div className="relative">
                                    <input 
                                      type="text" 
                                      value={profile.pj_type || ''} 
                                      onChange={e => handleCNPJChange(e.target.value)} 
                                      readOnly={!isEditMode} 
                                      className={`${inputClass} pr-8 ${(() => {
                                        const cur = (profile.pj_type || '').replace(/\D/g, '');
                                        if (cur.length === 0) return '';
                                        if (cur.length === 14 && isValidCNPJ(profile.pj_type || '')) return 'border-emerald-500/70 focus:border-emerald-500 bg-emerald-50/10';
                                        if (cur.length < 14) return 'border-amber-400/80 focus:border-amber-500 bg-amber-50/10';
                                        return 'border-rose-400/80 focus:border-rose-500 bg-rose-50/10';
                                      })()}`} 
                                      placeholder="00.000.000/0000-00"
                                    />
                                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                                      {(() => {
                                        const cur = (profile.pj_type || '').replace(/\D/g, '');
                                        if (cur.length === 0) return null;
                                        if (cur.length === 14 && isValidCNPJ(profile.pj_type || '')) {
                                          return <CheckCircle2 size={14} className="text-emerald-500" />;
                                        }
                                        if (cur.length < 14) {
                                          return <AlertCircle size={14} className="text-amber-500" />;
                                        }
                                        return <AlertCircle size={14} className="text-rose-500" />;
                                      })()}
                                    </div>
                                  </div>
                                  {(() => {
                                    const cur = (profile.pj_type || '').replace(/\D/g, '');
                                    if (cur.length === 0) {
                                      return (
                                        <p className="text-[10px] text-slate-400 mt-1">
                                          CNPJ da empresa contratada constante no contrato e notas fiscais.
                                        </p>
                                      );
                                    }
                                    if (cur.length === 14 && isValidCNPJ(profile.pj_type || '')) {
                                      return (
                                        <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1">
                                          <CheckCircle2 size={11} className="shrink-0" />
                                          CNPJ da empresa válido e autenticado (14 dígitos).
                                        </p>
                                      );
                                    }
                                    if (cur.length < 14) {
                                      return (
                                        <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
                                          <AlertCircle size={11} className="shrink-0" />
                                          {cur.length} de 14 dígitos preenchidos.
                                        </p>
                                      );
                                    }
                                    return (
                                      <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1">
                                        <AlertCircle size={11} className="shrink-0" />
                                        Dígitos verificadores do CNPJ incorretos.
                                      </p>
                                    );
                                  })()}
                                </div>
                                <div className="col-span-2 md:col-span-1">
                                  <label className={labelClass}>Regime Tributário</label>
                                  {isEditMode ? (
                                    <select 
                                      value={profile.tax_regime || ''} 
                                      onChange={e => handleChange('tax_regime', e.target.value)} 
                                      className={inputClass}
                                    >
                                      <option value="">Selecione o regime...</option>
                                      <option value="MEI">MEI (Microempreendedor Individual)</option>
                                      <option value="Simples Nacional">Simples Nacional</option>
                                      <option value="Lucro Presumido">Lucro Presumido</option>
                                      <option value="Lucro Real">Lucro Real</option>
                                    </select>
                                  ) : (
                                    <span className="text-sm font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                                      {profile.tax_regime || 'Não Identificado'}
                                    </span>
                                  )}
                                </div>
                                <div className="col-span-2">
                                  <label className={labelClass}>Razão Social</label>
                                  <input type="text" value={profile.corporate_name || ''} onChange={e => handleChange('corporate_name', e.target.value)} readOnly={!isEditMode} className={inputClass}/>
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className={`${labelClass} mb-0`}>Representante Legal</label>
                                    <span className="text-[9px] font-bold text-blue-700 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.2 rounded border border-blue-200 dark:border-blue-800 flex items-center gap-1">
                                      <CheckCircle2 size={10} /> Sincronizado
                                    </span>
                                  </div>
                                  <input 
                                    type="text" 
                                    value={profile.responsible_name || ''} 
                                    onChange={e => handleChange('responsible_name', e.target.value)} 
                                    readOnly={!isEditMode} 
                                    className={inputClass} 
                                    placeholder="Nome do representante legal"
                                  />
                                  <p className="text-[10px] text-slate-400 mt-1">Titular que assina e responde pela prestação.</p>
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className={`${labelClass} mb-0`}>CPF do Responsável</label>
                                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.2 rounded border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                                      <CheckCircle2 size={10} /> Sincronizado
                                    </span>
                                  </div>
                                  <input 
                                    type="text" 
                                    value={profile.responsible_cpf || (profile.document_id && profile.document_id.replace(/\D/g, '').length === 11 ? profile.document_id : '')} 
                                    onChange={e => handleCPFChange(e.target.value)} 
                                    readOnly={!isEditMode} 
                                    className={`${inputClass} font-mono text-xs`} 
                                    placeholder="000.000.000-00"
                                  />
                                  <p className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                                    <UserRound size={10} className="text-blue-500 shrink-0" />
                                    Reflete o CPF pessoal informado na aba Empresa & Prestador.
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                       <div>
                         <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white border-b pb-2.5 mb-5 flex items-center gap-2"><GraduationCap size={16}/> Background Institucional</h4>
                         <div className="grid grid-cols-1 gap-4">
                           <div>
                             <label className={labelClass}>Histórico de Formação (Grau / Curso / Instituição)</label>
                             <textarea 
                               value={profile.education_data && Array.isArray(profile.education_data) 
                                 ? profile.education_data.map(e => `${e.level} em ${e.area}`).join('\n') 
                                 : typeof profile.education_data === 'string' 
                                   ? profile.education_data 
                                   : ''} 
                               onChange={e => {
                                 const lines = e.target.value.split('\n');
                                 const parsed = lines.map(line => {
                                   const parts = line.split(' em ');
                                   return {
                                     level: parts[0] || line,
                                     area: parts[1] || ''
                                   };
                                 });
                                 handleChange('education_data', parsed);
                               }}
                               readOnly={!isEditMode} 
                               className={`${inputClass} min-h-[60px] resize-y`}
                               placeholder="Tecnólogo em Análise de Sistemas - Fatec..."
                             />
                           </div>
                           <div>
                              <div className="flex flex-wrap justify-between items-center mb-2 gap-2">
                                <label className="text-xs font-black text-slate-500 uppercase block">Meus Aditivos (Links ou Observações)</label>
                                <div className="flex items-center gap-2">
                                  {isPJ && (
                                    <button
                                      type="button"
                                      onClick={handleOpenStandalonePjAdditive}
                                      className="text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all shadow-sm"
                                      title="Gerar Termo Aditivo PJ avulso a qualquer momento (mesmo sem alteração prévia de valor ou escopo)"
                                    >
                                      <Sparkles size={13} />
                                      Gerar Termo Aditivo Avulso
                                    </button>
                                  )}
                                  {profile.id && (
                                    <label className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-lg cursor-pointer hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 border border-emerald-200 flex items-center gap-1 transition-all">
                                      <Upload size={14} />
                                      Anexar Arquivo
                                      <input type="file" className="hidden" accept=".pdf,.doc,.docx,.jpg,.png" onChange={handleAdditiveUpload} />
                                    </label>
                                  )}
                                </div>
                              </div>

                              {/* Banner de SLA de 5 Dias (se houver pendência) */}
                              {(() => {
                                const sla = PjAdditiveService.checkPendingAdditiveSla(profile.links_aditivos);
                                if (!sla.hasPending) return null;
                                return (
                                  <div className={`mb-3 p-3 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                                    sla.isOverdue
                                      ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                                      : "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200"
                                  }`}>
                                    <div className="flex items-start gap-2.5">
                                      {sla.isOverdue ? (
                                        <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                      ) : (
                                        <Clock size={16} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                                      )}
                                      <div className="space-y-0.5">
                                        <div className="flex items-center gap-2">
                                          <span className="text-xs font-black uppercase tracking-wider">
                                            {sla.isOverdue 
                                              ? `⚠️ SLA Estourado: Aditivo em Assinatura há ${sla.daysElapsed} dias` 
                                              : `Minuta em Assinatura no ZapSign (${sla.daysElapsed}d decorridos)`}
                                          </span>
                                          <span className={`px-2 py-0.2 text-[9px] font-black rounded-full uppercase ${
                                            sla.isOverdue ? "bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-100" : "bg-blue-200 dark:bg-blue-900 text-blue-900 dark:text-blue-100"
                                          }`}>
                                            {sla.isOverdue ? "> 5 dias" : "SLA 5d"}
                                          </span>
                                        </div>
                                        <p className="text-[11px] opacity-90">
                                          {sla.isOverdue 
                                            ? "A minuta foi emitida há mais de 5 dias e ainda não teve o contrato assinado anexado. Cobre o prestador ou anexe o documento final."
                                            : "Aguardando coleta de todas as assinaturas no ZapSign para anexar a versão definitiva."}
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const waUrl = PjAdditiveService.buildZapSignReminderWhatsAppUrl(profile, sla);
                                          if (waUrl) {
                                            window.open(waUrl, '_blank', 'noopener,noreferrer');
                                          } else {
                                            navigator.clipboard.writeText(PjAdditiveService.buildZapSignReminderText(profile, sla));
                                            alert('Mensagem padronizada de lembrete copiada para a área de transferência!');
                                          }
                                        }}
                                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-all flex items-center gap-1.5 shadow-sm"
                                        title="Enviar mensagem padronizada de cobrança de assinatura via WhatsApp"
                                      >
                                        <Phone size={13} />
                                        Cobrar no WhatsApp
                                      </button>
                                      <label className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 shadow-sm ${
                                        sla.isOverdue 
                                          ? "bg-amber-600 hover:bg-amber-700 text-white" 
                                          : "bg-blue-600 hover:bg-blue-700 text-white"
                                      }`}>
                                        <Upload size={13} />
                                        Anexar Contrato Assinado
                                        <input type="file" className="hidden" accept=".pdf,.doc,.docx,.jpg,.png" onChange={handleAdditiveUpload} />
                                      </label>
                                    </div>
                                  </div>
                                );
                              })()}

                              <textarea 
                               value={profile.links_aditivos || ''} 
                               onChange={e => handleChange('links_aditivos', e.target.value)} 
                               readOnly={!isEditMode} 
                               className={`${inputClass} min-h-[60px] resize-y`}
                               placeholder="Insira os links para os PDFs de aditivos ou clique em Anexar Arquivo..."
                             />
                           </div>
                         </div>
                       </div>


                     </motion.div>
                  )}

                  {/* ------------- ABA FICHA EXECUTIVA ------------- */}
                  {activeTab === 'fichaExecutiva' && (
                     <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                        
                        <div className="border-b pb-2">
                          <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
                            <UserRound size={16} className="text-emerald-600" /> Ficha Executiva
                          </h4>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="col-span-2 md:col-span-1">
                            <label className={labelClass}>Escopo do Contrato / Atuação</label>
                            <input 
                              type="text" 
                              value={profile.job_role || ''} 
                              onChange={e => handleChange('job_role', e.target.value)} 
                              onBlur={() => {
                                const isPJ = profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile));
                                if (isPJ && profile.job_role) {
                                  handleChange('job_role', formatPjRole(profile.job_role));
                                }
                              }}
                              readOnly={!isEditMode} 
                              className={inputClass} 
                              placeholder={profile.linkType === 'PJ' ? "Ex: Terceirizado Consultoria em TI..." : "Ex: Analista Financeiro..."} 
                            />
                          </div>

                          <div className="col-span-2 md:col-span-1">
                            <label className={labelClass}>Link / Anexo da Ficha Executiva Completa</label>
                            <input 
                              type="text" 
                              value={profile.executive_link || ''} 
                              onChange={e => handleChange('executive_link', e.target.value)} 
                              readOnly={!isEditMode} 
                              className={inputClass} 
                              placeholder="Ex: https://drive.google.com/..." 
                            />
                          </div>

                          <div className="col-span-2">
                            <label className={labelClass}>Resumo das Atividades</label>
                            <textarea 
                              value={profile.executive_summary || ''} 
                              onChange={e => handleChange('executive_summary', e.target.value)} 
                              readOnly={!isEditMode} 
                              className={`${inputClass} min-h-[140px] resize-y`} 
                              placeholder="Descreva detalhadamente o escopo e as principais responsabilidades desempenhadas pelo contratado..." 
                            />
                          </div>
                        </div>

                        {/* Seção de Vínculos e Interfaces Organizacionais */}
                        <div className="border-t pt-6 mt-6">
                          <div className="flex items-center justify-between mb-4">
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <Network size={14} className="text-emerald-600" /> Interfaces e Vínculos Organizacionais
                            </h4>
                            {!isEditMode && (
                              <button 
                                type="button" 
                                onClick={() => setIsEditMode(true)} 
                                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] rounded uppercase font-bold transition-colors flex items-center gap-1.5"
                              >
                                <Edit3 size={12} /> Editar Vínculos
                              </button>
                            )}
                          </div>

                          {/* Listagem de Vínculos Atuais */}
                          <div className="space-y-2 mb-4">
                            {(!profile.relationships || profile.relationships.length === 0) ? (
                              <p className="text-xs text-slate-400 italic bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800 text-center">
                                Nenhum vínculo ou interface cadastrada para esta cadeira.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {profile.relationships.map((rel, idx) => {
                                  const targetEmp = allEmployees.find(e => e.id === rel.employee_id);
                                  const targetName = targetEmp ? (isExternalEntity(targetEmp.entityType) && targetEmp.corporate_name ? targetEmp.corporate_name : targetEmp.name) : "Contratado não encontrado";
                                  const targetRole = targetEmp ? (targetEmp.job_role || "Sem Cadeira") : "";
                                  
                                  return (
                                    <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-150 dark:border-slate-800 transition-all hover:bg-slate-100/55">
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate uppercase">
                                          {targetName}
                                        </p>
                                        <p className="text-[10px] text-slate-400 font-semibold truncate">
                                          {targetRole}
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-2 ml-2 shrink-0">
                                        {rel.relation_type === 'orientadora' && (
                                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-100">
                                            <ArrowUpRight size={8} className="stroke-[3]" /> Acima
                                          </span>
                                        )}
                                        {rel.relation_type === 'apoiada' && (
                                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-sky-50 text-sky-700 border border-sky-100">
                                            <ArrowDownRight size={8} className="stroke-[3]" /> Abaixo
                                          </span>
                                        )}
                                        {rel.relation_type === 'equivalent' && (
                                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-slate-100 text-slate-750 border border-slate-200">
                                            <ArrowLeftRight size={8} className="stroke-[3]" /> Equivalente
                                          </span>
                                        )}
                                        
                                        {isEditMode && (
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveRelationship(rel.employee_id)}
                                            className="p-1 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-md transition-colors"
                                            title="Remover relacionamento"
                                          >
                                            <X size={12} />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* Formulário para Adicionar Novo Vínculo */}
                          {isEditMode && (
                            <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-150 dark:border-slate-800 space-y-3">
                              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                                Adicionar Nova Interface / Vínculo
                              </p>
                              
                              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                <div className="md:col-span-6">
                                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                                    Selecionar Integrante
                                  </label>
                                  <select
                                    value={newRelEmployeeId}
                                    onChange={e => setNewRelEmployeeId(e.target.value)}
                                    className="w-full text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-700 dark:text-slate-200"
                                  >
                                    <option value="">Selecione...</option>
                                    {allEmployees
                                      .filter(e => e.id !== profile.id && e.status !== 'Inativo')
                                      .map(e => {
                                        const name = isExternalEntity(e.entityType) && e.corporate_name ? e.corporate_name : e.name;
                                        return (
                                          <option key={e.id} value={e.id}>
                                            {name.toUpperCase()} ({e.job_role || 'Sem Cadeira'})
                                          </option>
                                        );
                                      })}
                                  </select>
                                </div>

                                <div className="md:col-span-4">
                                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                                    Grau do Vínculo
                                  </label>
                                  <select
                                    value={newRelType}
                                    onChange={e => setNewRelType(e.target.value as any)}
                                    className="w-full text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-700 dark:text-slate-200"
                                  >
                                    <option value="equivalent">Equivalente (Interface Lateral)</option>
                                    <option value="orientadora">Acima (Orientadora / Liderança)</option>
                                    <option value="apoiada">Abaixo (Apoiada / Liderados)</option>
                                  </select>
                                </div>

                                <div className="md:col-span-2">
                                  <button
                                    type="button"
                                    onClick={handleAddRelationship}
                                    className="w-full text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2 px-3 rounded-xl transition-all uppercase active:scale-95 shadow-sm"
                                  >
                                    Adicionar
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                      </motion.div>
                   )}

                 {/* ------------- ABA TRAJETÓRIA ------------- */}
                  {activeTab === 'trajetoria' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                      <div className="flex flex-wrap justify-between items-center border-b pb-2 gap-2">
                        <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
                          <Briefcase size={16} className="text-emerald-600" /> Tempo de Serviços
                        </h4>
                        <div className="flex flex-wrap items-center gap-2">
                          {profile.id && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingHistoryItem({
                                  event_type: isPJ ? 'Honorários' : 'Remuneração',
                                  change_date: new Date().toISOString().split('T')[0],
                                  previous_value: '',
                                  new_value: '',
                                  observations: '',
                                })
                              }
                              className="min-h-[36px] text-xs font-black text-slate-900 bg-amber-400 hover:bg-amber-500 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                              title="Registrar manualmente alteração de remuneração, função/escopo, camada, nível ou grau"
                            >
                              <Plus size={14} />
                              Registrar Histórico
                            </button>
                          )}
                          {(profile.linkType === 'PJ' || profile.linkType === 'MEI' || isExternalEntity(inferEntityType(profile))) && (
                            <button
                              type="button"
                              onClick={handleOpenStandalonePjAdditive}
                              className="min-h-[36px] text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                              title="Emitir um Termo Aditivo PJ avulso sob demanda"
                            >
                              <Sparkles size={13} />
                              Gerar Termo Aditivo Avulso
                            </button>
                          )}
                        </div>
                      </div>
                      
                      <EmploymentBondTimeline 
                        bonds={bonds} 
                        startDate={profile.start_date} 
                        additives={history}
                        links_contratos={profile.links_contratos}
                        links_aditivos={profile.links_aditivos}
                        status_end_date={profile.status_end_date}
                      />

                      {/* Histórico de Alterações Cadastrais (sempre acessível para consulta e inserção) */}
                      <div className="bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-200/80 p-4">
                        <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                          <div>
                            <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-300">
                              Histórico de Alterações &amp; Evolução ({history.length})
                            </h5>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              Marcos registrados aqui sinalizam automaticamente o gráfico de Custos Históricos e os relatórios PDF.
                            </p>
                          </div>
                          {profile.id && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingHistoryItem({
                                  event_type: isPJ ? 'Honorários' : 'Remuneração',
                                  change_date: new Date().toISOString().split('T')[0],
                                  previous_value: '',
                                  new_value: '',
                                  observations: '',
                                })
                              }
                              className="min-h-[36px] text-[10px] font-black uppercase text-emerald-700 hover:text-emerald-800 bg-white dark:bg-slate-800 border border-emerald-200 dark:border-slate-700 px-3 py-1.5 rounded-lg shadow-sm transition-all flex items-center gap-1 cursor-pointer"
                            >
                              <Plus size={12} />
                              Adicionar Evento
                            </button>
                          )}
                        </div>
                        {history.length === 0 ? (
                          <p className="text-xs text-slate-400 italic py-2">
                            Nenhum evento registrado. Clique em &ldquo;+ Adicionar Evento&rdquo; para sinalizar aumentos, promoções ou alterações de camada/nível/grau.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {[...history].sort((a, b) => new Date(b.change_date).getTime() - new Date(a.change_date).getTime()).map(h => {
                              const cat = classifyHistoryEventCategory(h.event_type);
                              const visual = MILESTONE_VISUALS[cat] || MILESTONE_VISUALS.outro;
                              const displayType = formatHistoryEventDisplayType(h.event_type, isPJ);
                              return (
                                <div key={h.id} className="p-3 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-xl flex items-start sm:items-center justify-between gap-3 hover:border-slate-200 dark:hover:border-slate-700 transition-all">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span
                                        style={{
                                          backgroundColor: visual.bg,
                                          color: visual.text,
                                          borderColor: visual.border,
                                        }}
                                        className="text-[10px] border px-2 py-0.5 rounded-md uppercase font-black"
                                      >
                                        {visual.shortCode ? `${visual.shortCode} • ` : ''}{displayType}
                                      </span>
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono font-medium">
                                        {new Date(h.change_date + "T12:00:00").toLocaleDateString('pt-BR')}
                                      </span>
                                      {(h.previous_value || h.new_value) && (
                                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                          {h.previous_value || '—'} → {h.new_value || '—'}
                                        </span>
                                      )}
                                    </div>
                                    {h.observations && (
                                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1.5 break-words">
                                        {formatHistoryObservations(h.observations)}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setEditingHistoryItem(h)}
                                      className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors cursor-pointer"
                                      title="Editar Evento"
                                    >
                                      <Edit3 size={14} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteHistoryItem(h.id)}
                                      className="p-2 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                                      title="Excluir Evento"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Gestão de Transições de Regimes Contratuais visíveis no modo de edição */}
                      {isEditMode && (
                        <div className="space-y-6 pt-4 border-t border-slate-100 dark:border-slate-800 animate-in fade-in slide-in-from-top-4 duration-300">
                          {/* Vínculos Contratuais */}
                          <div className="bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-200/80 p-4">
                            <div className="flex justify-between items-center mb-3">
                              <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-300">
                                Transições de Regimes (Contratos)
                              </h5>
                              <button
                                type="button"
                                onClick={() => setEditingBond({ regime: 'CLT', remuneration_base: 0, remuneration_bonus: 0, remuneration_incentives: 0, status: 'Ativo', start_date: new Date().toISOString().split('T')[0] })}
                                className="text-[10px] font-black uppercase text-emerald-600 hover:text-emerald-700 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg shadow-sm transition-all"
                              >
                                + Adicionar Regime
                              </button>
                            </div>
                            {bonds.length === 0 ? (
                              <p className="text-xs text-slate-400 italic py-2">Nenhum vínculo registrado.</p>
                            ) : (
                              <div className="space-y-2">
                                {bonds.map(b => (
                                  <div key={b.id} className="p-3 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-xl flex items-center justify-between gap-3 hover:border-slate-200 dark:hover:border-slate-700 transition-all">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-black text-slate-800 dark:text-slate-200">{b.regime}</span>
                                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded border dark:border-slate-700 uppercase">{b.contracting_company || 'MarBR'}</span>
                                        {b.status === 'Ativo' ? (
                                          <span className="text-[9px] bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/40 px-1 rounded uppercase font-bold">Ativo</span>
                                        ) : (
                                          <span className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 px-1 rounded uppercase font-bold">{b.status}</span>
                                        )}
                                      </div>
                                      <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium mt-1">
                                        Início: {b.start_date ? new Date(b.start_date + "T12:00:00").toLocaleDateString('pt-BR') : '—'} 
                                        {b.end_date ? ` | Fim: ${new Date(b.end_date + "T12:00:00").toLocaleDateString('pt-BR')}` : ''}
                                        {b.trigger_reason ? ` • Motivo: ${b.trigger_reason}` : ''}
                                      </p>
                                      {b.remuneration_base > 0 && (
                                        <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                                          Base: {formatCurrency(b.remuneration_base)}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setEditingBond(b)}
                                        className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
                                        title="Editar Regime"
                                      >
                                        <Edit3 size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteBond(b.id)}
                                        className="p-1.5 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg text-slate-400 hover:text-red-600 transition-colors"
                                        title="Excluir Regime"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ------------- ABA CUSTO HISTÓRICO ------------- */}
                  {activeTab === 'custo' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                      {/* Banner Executivo: Custo Histórico é demonstrativo / Central de Competências é a fonte única */}
                      <div className="bg-gradient-to-r from-blue-50/90 to-indigo-50/70 dark:from-blue-950/40 dark:to-indigo-950/30 border border-blue-200/80 dark:border-blue-900/40 rounded-2xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 shadow-2xs">
                            <SlidersHorizontal size={18} />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h5 className="text-xs font-black uppercase tracking-wider text-blue-950 dark:text-blue-200">
                                Demonstrativo Executivo de Custos
                              </h5>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100/80 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                Visão Sintética
                              </span>
                            </div>
                            <p className="text-[11px] text-blue-800/80 dark:text-blue-300/80 mt-0.5 leading-snug">
                              Esta ficha é exclusiva para consulta e auditoria. Todas as inserções, edições de proventos/descontos e extra-folha ocorrem na <strong>Lista por Competências</strong>.
                            </p>
                          </div>
                        </div>
                        {onOpenCompetenciasList && (
                          <button
                            type="button"
                            onClick={() => onOpenCompetenciasList(profile?.name, costs[0]?.competencia || 'all')}
                            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-sm shrink-0 active:scale-95"
                            title="Abrir Central de Competências com filtros deste colaborador"
                          >
                            <ExternalLink size={13} />
                            Ir para Central
                          </button>
                        )}
                      </div>
                      <div className="flex justify-between items-center border-b pb-2">
                        <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
                          <Coins size={16} className="text-emerald-600" /> {isPJ ? 'Histórico de Faturamento e Custos por Competência' : 'Histórico de Custos por Competência'}
                        </h4>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => {
                              setExportOnlyCosts(true);
                              setIsExportModalOpen(true);
                            }}
                            className="px-3 py-1.5 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm border border-emerald-300"
                            title="Gerar Relatório de Auditoria de Faturamento e Custos por Competência com Fontes"
                          >
                            <FileText size={14} className="text-emerald-600" />
                            Relatório de Auditoria
                          </button>
                          {onOpenBatchAudit && (
                            <button
                              onClick={onOpenBatchAudit}
                              className="px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm border border-indigo-200"
                              title="Abrir Auditoria de Faturamento e Custos com Múltiplos Colaboradores"
                            >
                              <Users size={14} className="text-indigo-600" />
                              Auditoria em Lote
                            </button>
                          )}
                          <button
                            onClick={handleSearchDianna}
                            disabled={isSearchingExisting}
                            className="px-3 py-1.5 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
                          >
                            {isSearchingExisting ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
                            Buscar na Dianna
                          </button>
                          <button
                            onClick={() => setIsClearHistoryModalOpen(true)}
                            className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm border border-rose-200"
                            title="Limpar lançamentos de custos históricos por competência"
                          >
                            <Trash2 size={14} />
                            Limpar Histórico
                          </button>
                          {costs && costs.length > 0 && (
                            <button
                              onClick={() => {
                                const lastCost = [...costs].sort((a,b) => b.competencia.localeCompare(a.competencia))[0];
                                const nextMonth = new Date(lastCost.competencia + 'T12:00:00');
                                nextMonth.setMonth(nextMonth.getMonth() + 1);
                                const nextComp = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-01`;
                                
                                setEditingCost({} as any);
                                setEditingCostCompetencia(nextComp);
                                setEditingCostType(lastCost.vinculo_tipo);
                                setEditingCostFixo(lastCost.valor_fixo !== undefined ? lastCost.valor_fixo : (lastCost.valor_liquido - ((lastCost.valor_bonus || 0) + (lastCost.valor_comissao || 0))));
                                setEditingCostBonus(lastCost.valor_bonus || 0);
                                setEditingCostComissao(lastCost.valor_comissao || 0);
                                setEditingCostIncentivos(lastCost.valor_incentivos || 0);
                                setEditingCostConectividade(lastCost.valor_ajuda_custo || 0);
                                setEditingCostGlosaBase(lastCost.valor_glosa_base || 0);
                                setEditingCostGlosaBonus(lastCost.valor_glosa_bonus || 0);
                                setEditingCostDeducoes(lastCost.valor_deducoes || 0);
                                
                                // Inicializa campos CLT anteriores
                                setEditingCostHolerite(lastCost.valor_holerite || 0);
                                setEditingCostAdiantamento(lastCost.valor_adiantamento || 0);
                                setEditingCostHoraExtra(lastCost.valor_hora_extra || 0);
                                setEditingCostAdicionalNot(lastCost.valor_adicional_not || 0);
                                setEditingCostVR(lastCost.valor_vr || 0);
                                setEditingCostVT(lastCost.valor_vt || 0);
                                setEditingCostCesta(lastCost.valor_cesta || 0);
                                setEditingCostFerias(lastCost.valor_ferias || 0);
                                setEditingCostRescisao(lastCost.valor_rescisao || 0);
                                setEditingCostDecimoTerceiro(lastCost.valor_decimo_terceiro || 0);
                                setEditingCostDescontos(lastCost.valor_descontos || 0);
                                setEditingCostFaltas(lastCost.valor_faltas || 0);
                                setEditingCostDiasFaltas(lastCost.dias_faltas || 0);
                                setEditingCostConsignado(lastCost.valor_consignado || 0);
                                setEditingCostBancoHoras(lastCost.banco_horas || 0);
                                setEditingCostVerbasAdicionais(parseVerbasAdicionaisList(lastCost.verbas_adicionais));
                                setEditingCostObservacao(lastCost.observacao || '');
                                setSaveCostError(null);
                              }}
                              className="px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
                            >
                              <Copy size={14} /> Repetir Anterior
                            </button>
                          )}
                          <button
                            onClick={() => {
                              const today = new Date();
                              const comp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
                              setEditingCost({} as any);
                              setEditingCostCompetencia(comp);
                              setEditingCostType(profile?.linkType === 'CLT' ? 'CLT' : 'MEI');
                              setEditingCostFixo(profile?.remuneration_fixed || profile?.remuneration || 0);
                              setEditingCostBonus(profile?.remuneration_bonus || 0);
                              setEditingCostComissao(profile?.remuneration_commission || 0);
                              setEditingCostIncentivos(profile?.remuneration_incentives || 0);
                              setEditingCostConectividade(profile?.remuneration_connectivity || 0);
                              setEditingCostGlosaBase(0);
                              setEditingCostGlosaBonus(0);
                              setEditingCostDeducoes(0);
                              
                              // Zera campos CLT para novo custo
                              setEditingCostHolerite(0);
                              setEditingCostAdiantamento(0);
                              setEditingCostHoraExtra(0);
                              setEditingCostAdicionalNot(0);
                              setEditingCostVR(0);
                              setEditingCostVT(0);
                              setEditingCostCesta(0);
                              setEditingCostFerias(0);
                              setEditingCostRescisao(0);
                              setEditingCostDecimoTerceiro(0);
                              setEditingCostDescontos(0);
                              setEditingCostFaltas(0);
                              setEditingCostDiasFaltas(0);
                              setEditingCostConsignado(0);
                              setEditingCostBancoHoras(0);
                              setEditingCostVerbasAdicionais([]);
                              setEditingCostObservacao('');
                              setSaveCostError(null);
                            }}
                            className="px-3 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
                          >
                            <Plus size={14} /> Novo Custo
                          </button>
                        </div>
                      </div>

                      {(() => {
                        // 1. Extrair anos e meses existentes nos dados para preencher as opções dos filtros múltiplos
                        const availableYears = Array.from(new Set(costs.map(c => c.competencia.split('-')[0]))).sort().reverse();
                        const availableMonths = [
                          { val: '01', name: 'Jan' }, { val: '02', name: 'Fev' }, { val: '03', name: 'Mar' },
                          { val: '04', name: 'Abr' }, { val: '05', name: 'Mai' }, { val: '06', name: 'Jun' },
                          { val: '07', name: 'Jul' }, { val: '08', name: 'Ago' }, { val: '09', name: 'Set' },
                          { val: '10', name: 'Out' }, { val: '11', name: 'Nov' }, { val: '12', name: 'Dez' }
                        ];

                        // 2. Filtrar reativamente a lista de custos
                        let baseList = costs.filter(c => {
                          if (costSelectedYears.length > 0) {
                            const year = c.competencia.split('-')[0];
                            if (!costSelectedYears.includes(year)) return false;
                          }
                          if (costSelectedMonths.length > 0) {
                            const month = c.competencia.split('-')[1];
                            if (!costSelectedMonths.includes(month)) return false;
                          }
                          return true;
                        });

                        // Ordena cronologicamente do mais recente para o mais antigo para visualização executiva imediata
                        baseList.sort((a, b) => b.competencia.localeCompare(a.competencia));

                        // Aplica o filtro de período rápido trazendo os últimos N lançamentos existentes
                        let filteredCosts = baseList;
                        if (costPeriodFilter === '3m') {
                          filteredCosts = baseList.slice(0, 3);
                        } else if (costPeriodFilter === '6m') {
                          filteredCosts = baseList.slice(0, 6);
                        } else if (costPeriodFilter === '12m') {
                          filteredCosts = baseList.slice(0, 12);
                        }

                        const stats = PeopleHRService.computeCostStats(filteredCosts);
                        
                        if (!stats) {
                          return (
                            <div className="space-y-4">
                              {/* Painel de Filtros (mesmo sem dados para permitir remover filtros se existirem) */}
                              <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3 shadow-sm text-left">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800/60 pb-2">
                                  <div className="flex items-center gap-1.5 text-xs font-black text-slate-500 uppercase tracking-wider">
                                    <Filter size={14} className="text-slate-400" />
                                    Filtros por Competência
                                  </div>
                                  {(costPeriodFilter !== 'all' || costSelectedYears.length > 0 || costSelectedMonths.length > 0) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCostPeriodFilter('all');
                                        setCostSelectedYears([]);
                                        setCostSelectedMonths([]);
                                      }}
                                      className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 uppercase tracking-wider"
                                    >
                                      Limpar Filtros
                                    </button>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                  <div>
                                    <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Competência Rápida</label>
                                    <select
                                      value={costPeriodFilter}
                                      onChange={e => setCostPeriodFilter(e.target.value as any)}
                                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-200"
                                    >
                                      <option value="all">Todas as Competências</option>
                                      <option value="3m">Últimas 3 Competências</option>
                                      <option value="6m">Últimas 6 Competências</option>
                                      <option value="12m">Últimas 12 Competências</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Anos de Competência</label>
                                    <div className="flex flex-wrap gap-1">
                                      {availableYears.map(year => {
                                        const selected = costSelectedYears.includes(year);
                                        return (
                                          <button
                                            type="button"
                                            key={year}
                                            onClick={() => {
                                              setCostSelectedYears(prev =>
                                                selected ? prev.filter(y => y !== year) : [...prev, year]
                                              );
                                            }}
                                            className={`px-2 py-1 text-[10px] font-bold rounded border transition-all ${
                                              selected
                                                ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-900/50 dark:text-indigo-400'
                                                : 'bg-white border-slate-200 text-slate-600 dark:bg-slate-950 dark:border-slate-850 dark:text-slate-400'
                                            }`}
                                          >
                                            {year}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                  <div>
                                    <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Competências (Mês)</label>
                                    <div className="flex flex-wrap gap-0.5 max-h-[72px] overflow-y-auto pr-1">
                                      {availableMonths.map(m => {
                                        const selected = costSelectedMonths.includes(m.val);
                                        return (
                                          <button
                                            type="button"
                                            key={m.val}
                                            onClick={() => {
                                              setCostSelectedMonths(prev =>
                                                selected ? prev.filter(month => month !== m.val) : [...prev, m.val]
                                              );
                                            }}
                                            className={`px-1.5 py-0.5 text-[9px] font-bold rounded border transition-all ${
                                              selected
                                                ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-900/50 dark:text-indigo-400'
                                                : 'bg-white border-slate-200 text-slate-600 dark:bg-slate-950 dark:border-slate-850 dark:text-slate-400'
                                            }`}
                                          >
                                            {m.name}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              <div className="text-center py-10 bg-slate-50 border border-dashed rounded-2xl">
                                <Coins className="mx-auto mb-2 text-slate-300" size={32} />
                                <p className="text-sm text-slate-500 font-bold">Sem competências de custos para os filtros aplicados.</p>
                                <p className="text-xs text-slate-400 mt-1">Os dados serão importados da planilha Dianna na Fase 2.</p>
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div className="space-y-4">
                            {/* Painel de Filtros Dinâmicos */}
                            <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3 shadow-sm text-left">
                              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800/60 pb-2">
                                <div className="flex items-center gap-1.5 text-xs font-black text-slate-500 uppercase tracking-wider">
                                  <Filter size={14} className="text-slate-400" />
                                  Filtros por Competência
                                </div>
                                {(costPeriodFilter !== 'all' || costSelectedYears.length > 0 || costSelectedMonths.length > 0) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCostPeriodFilter('all');
                                      setCostSelectedYears([]);
                                      setCostSelectedMonths([]);
                                    }}
                                    className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 uppercase tracking-wider"
                                  >
                                    Limpar Filtros
                                  </button>
                                )}
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Competência Rápida</label>
                                  <select
                                    value={costPeriodFilter}
                                    onChange={e => setCostPeriodFilter(e.target.value as any)}
                                    className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-200"
                                  >
                                    <option value="all">Todas as Competências</option>
                                    <option value="3m">Últimas 3 Competências</option>
                                    <option value="6m">Últimas 6 Competências</option>
                                    <option value="12m">Últimas 12 Competências</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Anos de Competência</label>
                                  <div className="flex flex-wrap gap-1">
                                    {availableYears.map(year => {
                                      const selected = costSelectedYears.includes(year);
                                      return (
                                        <button
                                          type="button"
                                          key={year}
                                          onClick={() => {
                                            setCostSelectedYears(prev =>
                                              selected ? prev.filter(y => y !== year) : [...prev, year]
                                            );
                                          }}
                                          className={`px-2 py-1 text-[10px] font-bold rounded border transition-all ${
                                            selected
                                              ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-900/50 dark:text-indigo-400'
                                              : 'bg-white border-slate-200 text-slate-600 dark:bg-slate-950 dark:border-slate-850 dark:text-slate-400'
                                          }`}
                                        >
                                          {year}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                                <div>
                                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Competências (Mês)</label>
                                  <div className="flex flex-wrap gap-0.5 max-h-[72px] overflow-y-auto pr-1">
                                    {availableMonths.map(m => {
                                      const selected = costSelectedMonths.includes(m.val);
                                      return (
                                        <button
                                          type="button"
                                          key={m.val}
                                          onClick={() => {
                                            setCostSelectedMonths(prev =>
                                              selected ? prev.filter(month => month !== m.val) : [...prev, m.val]
                                            );
                                          }}
                                          className={`px-1.5 py-0.5 text-[9px] font-bold rounded border transition-all ${
                                            selected
                                              ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-900/50 dark:text-indigo-400'
                                              : 'bg-white border-slate-200 text-slate-600 dark:bg-slate-950 dark:border-slate-850 dark:text-slate-400'
                                          }`}
                                        >
                                          {m.name}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Card de Posição de Empréstimos Corporativos (Total Tomado, Total Pago e Saldo Devedor) */}
                            {loanSummary && (loanSummary.totalTaken > 0 || loanSummary.balance > 0) && (
                              <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-md border border-slate-800 space-y-3 mb-4">
                                <div className="flex justify-between items-center border-b border-slate-800 pb-2.5">
                                  <div className="flex items-center gap-2">
                                    <Coins className="text-amber-400" size={18} />
                                    <h5 className="text-xs font-black uppercase tracking-wider text-slate-200">
                                      Resumo do Empréstimo Corporativo
                                    </h5>
                                  </div>
                                  <span className="text-[10px] font-bold text-amber-400 bg-amber-950/60 border border-amber-800/40 px-2.5 py-0.5 rounded-full uppercase">
                                    Posição Financeira
                                  </span>
                                </div>

                                <div className="grid grid-cols-3 gap-3">
                                  <div className="bg-slate-950/80 border border-slate-800/80 rounded-xl p-3 shadow-inner">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Tomado</span>
                                    <span className="text-sm font-black text-amber-300 tabular-nums mt-0.5 block">
                                      {formatCurrency(loanSummary.totalTaken)}
                                    </span>
                                  </div>

                                  <div className="bg-slate-950/80 border border-slate-800/80 rounded-xl p-3 shadow-inner">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Pago</span>
                                    <span className="text-sm font-black text-emerald-400 tabular-nums mt-0.5 block">
                                      {formatCurrency(loanSummary.totalReceived)}
                                    </span>
                                  </div>

                                  <div className="bg-slate-950/80 border border-slate-800/80 rounded-xl p-3 shadow-inner">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Saldo Devedor</span>
                                    <span className="text-sm font-black text-rose-400 tabular-nums mt-0.5 block">
                                      {formatCurrency(loanSummary.balance)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Dashboard de Totais e Médias — 3 PILARES EXECUTIVOS PRIMÁRIOS */}
                            <div className="space-y-4 text-left">
                              {(() => {
                                const totalRecebidoExec = (stats.total || 0) + (stats.descontosTotal || 0);
                                const totalDescontadoExec = stats.descontosTotal || 0;
                                const totalLiquidoExec = stats.total || 0;

                                return (
                                  <div className="space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                      {/* 1. Total Recebido */}
                                      <div className="bg-gradient-to-br from-emerald-500/10 via-slate-50 dark:via-slate-900 to-transparent border border-emerald-500/30 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                                        <div>
                                          <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                                              Total Recebido
                                            </span>
                                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                              Proventos + Benefícios
                                            </span>
                                          </div>
                                          <p className="text-xl sm:text-2xl font-black text-emerald-900 dark:text-emerald-200 mt-1 tabular-nums">
                                            {formatCurrency(totalRecebidoExec)}
                                          </p>
                                        </div>
                                        <div className="pt-2 border-t border-emerald-500/20 flex justify-between items-center text-[10px] text-emerald-700 dark:text-emerald-400">
                                          <span>Média: {formatCurrency(totalRecebidoExec / (stats.count || 1))}</span>
                                          <span className="font-semibold text-slate-400">{stats.count} comp{stats.count !== 1 ? 's' : ''}</span>
                                        </div>
                                      </div>

                                      {/* 2. Total Descontado */}
                                      <div className="bg-gradient-to-br from-rose-500/10 via-slate-50 dark:via-slate-900 to-transparent border border-rose-500/30 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                                        <div>
                                          <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-rose-800 dark:text-rose-400">
                                              Total Descontado
                                            </span>
                                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                              Deduções em Folha
                                            </span>
                                          </div>
                                          <p className="text-xl sm:text-2xl font-black text-rose-900 dark:text-rose-200 mt-1 tabular-nums">
                                            {formatCurrency(totalDescontadoExec)}
                                          </p>
                                        </div>
                                        <div className="pt-2 border-t border-rose-500/20 flex justify-between items-center text-[10px] text-rose-700 dark:text-rose-400">
                                          <span>Média: {formatCurrency(totalDescontadoExec / (stats.count || 1))}</span>
                                          <span className="font-semibold text-slate-400">INSS, IRRF, Faltas</span>
                                        </div>
                                      </div>

                                      {/* 3. Valor Líquido Real */}
                                      <div className="bg-gradient-to-br from-teal-600 to-emerald-700 text-white rounded-2xl p-4 shadow-md flex flex-col justify-between">
                                        <div>
                                          <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-100">
                                              Valor Líquido
                                            </span>
                                            <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-white/20 text-white">
                                              Efetivamente Pago
                                            </span>
                                          </div>
                                          <p className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                                            {formatCurrency(totalLiquidoExec)}
                                          </p>
                                        </div>
                                        <div className="pt-2 border-t border-white/20 flex justify-between items-center text-[10px] text-emerald-100">
                                          <span>Média: {formatCurrency(stats.totalAverage || 0)}</span>
                                          <span className="font-bold">Total Desembolsado</span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Botão de Alternância para Detalhamento Analítico de Rubricas */}
                                    <div className="flex items-center justify-between pt-1">
                                      <button
                                        type="button"
                                        onClick={() => setShowDetailedVerbas(prev => !prev)}
                                        className="text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1.5 transition-colors bg-slate-100 dark:bg-slate-800/60 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700"
                                      >
                                        <SlidersHorizontal size={13} />
                                        <span>{showDetailedVerbas ? 'Ocultar Detalhamento de Rubricas' : 'Exibir Detalhamento de Rubricas (HE, VT, Cesta, 13º, Férias, Descontos)'}</span>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Detalhamento Analítico Secundário (Exibido apenas quando expandido) */}
                              {showDetailedVerbas && (
                                <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800 animate-in fade-in duration-150">
                                  {profile?.linkType === 'CLT' ? (
                                    <div>
                                      <h5 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2">Resumo de Ganhos CLT (Média por Competência)</h5>
                                      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between shadow-sm">
                                          <div>
                                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Valor Contrato</p>
                                            <p className="text-sm font-black text-slate-700 dark:text-slate-200 mt-0.5 tabular-nums">
                                              {formatCurrency(stats.fixedTotal || 0)}
                                            </p>
                                          </div>
                                          <p className="text-[9px] font-bold text-slate-400 mt-1.5 pt-1 border-t border-slate-200/50 uppercase">
                                            Média: {formatCurrency(stats.fixedAverage || 0)}
                                          </p>
                                        </div>

                                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between shadow-sm">
                                          <div>
                                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Horas Extras</p>
                                            <p className="text-sm font-black text-slate-700 dark:text-slate-200 mt-0.5 tabular-nums">
                                              {formatCurrency(stats.horaExtraTotal || 0)}
                                            </p>
                                          </div>
                                          <p className="text-[9px] font-bold text-slate-400 mt-1.5 pt-1 border-t border-slate-200/50 uppercase">
                                            Média: {formatCurrency(stats.horaExtraAverage || 0)}
                                          </p>
                                        </div>

                                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between shadow-sm">
                                          <div>
                                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Adic. Noturno</p>
                                            <p className="text-sm font-black text-slate-700 dark:text-slate-200 mt-0.5 tabular-nums">
                                              {formatCurrency(stats.adicionalNotTotal || 0)}
                                            </p>
                                          </div>
                                          <p className="text-[9px] font-bold text-slate-400 mt-1.5 pt-1 border-t border-slate-200/50 uppercase">
                                            Média: {formatCurrency(stats.adicionalNotAverage || 0)}
                                          </p>
                                        </div>

                                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-between shadow-sm">
                                          <div>
                                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Adiantamento</p>
                                            <p className="text-sm font-black text-slate-700 dark:text-slate-200 mt-0.5 tabular-nums">
                                              {formatCurrency(stats.adiantamentoTotal || 0)}
                                            </p>
                                          </div>
                                          <p className="text-[9px] font-bold text-slate-400 mt-1.5 pt-1 border-t border-slate-200/50 uppercase">
                                            Média: {formatCurrency(stats.adiantamentoAverage || 0)}
                                          </p>
                                        </div>

                                        <div 
                                          onClick={() => setVerbaDetailModal({
                                            title: 'Detalhamento de Benefícios',
                                            items: [
                                              { label: 'Vale Refeição (VR)', total: stats.vrTotal, average: stats.vrTotal / stats.count },
                                              { label: 'Vale Transporte (VT)', total: stats.vtTotal, average: stats.vtTotal / stats.count },
                                              { label: 'Cesta Básica / Aux. Alimentação', total: stats.cestaTotal, average: stats.cestaTotal / stats.count },
                                              { label: 'Ajuda de Custo / Reembolso', total: stats.ajudaCustoTotal, average: stats.ajudaCustoTotal / stats.count },
                                            ],
                                            total: stats.beneficiosTotal,
                                            average: stats.beneficiosAverage
                                          })}
                                          className="bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 rounded-xl p-3 flex flex-col justify-between shadow-sm cursor-pointer hover:border-emerald-400 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/40 transition-all group"
                                          title="Clique para ver o detalhamento por valores de benefícios"
                                        >
                                          <div>
                                            <div className="flex justify-between items-center">
                                              <p className="text-[10px] font-black text-emerald-800 dark:text-emerald-500 uppercase tracking-wider">Benefícios</p>
                                              <span className="text-[8px] font-black text-emerald-600 bg-emerald-100 dark:bg-emerald-900/60 px-1 py-0.5 rounded uppercase group-hover:scale-105 transition-transform">Ver valores</span>
                                            </div>
                                            <p className="text-sm font-black text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                                              {formatCurrency(stats.beneficiosTotal || 0)}
                                            </p>
                                          </div>
                                          <p className="text-[9px] font-bold text-emerald-600 dark:text-emerald-500 mt-1.5 pt-1 border-t border-emerald-200/50 uppercase truncate">
                                            Média: {formatCurrency(stats.beneficiosAverage || 0)}
                                          </p>
                                        </div>

                                        <div 
                                          onClick={() => setVerbaDetailModal({
                                            title: 'Detalhamento de 13º Salário e Férias',
                                            items: [
                                              { label: '13º Salário (Gratificação Natalina)', total: stats.decimoTerceiroTotal, average: stats.decimoTerceiroTotal / stats.count },
                                              { label: 'Férias + 1/3 Constitucional', total: stats.feriasTotal, average: stats.feriasTotal / stats.count },
                                              { label: 'Rescisão Contratual', total: stats.rescisaoTotal, average: stats.rescisaoTotal / stats.count },
                                            ],
                                            total: stats.decimoTerceiroTotal + stats.feriasTotal + stats.rescisaoTotal,
                                            average: (stats.decimoTerceiroTotal + stats.feriasTotal + stats.rescisaoTotal) / stats.count
                                          })}
                                          className="bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 rounded-xl p-3 flex flex-col justify-between shadow-sm cursor-pointer hover:border-emerald-400 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/40 transition-all group"
                                          title="Clique para ver o detalhamento de 13º e Férias"
                                        >
                                          <div>
                                            <div className="flex justify-between items-center">
                                              <p className="text-[10px] font-black text-emerald-800 dark:text-emerald-500 uppercase tracking-wider">13º & Férias</p>
                                              <span className="text-[8px] font-black text-emerald-600 bg-emerald-100 dark:bg-emerald-900/60 px-1 py-0.5 rounded uppercase group-hover:scale-105 transition-transform">Ver valores</span>
                                            </div>
                                            <p className="text-sm font-black text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                                              {formatCurrency((stats.decimoTerceiroTotal || 0) + (stats.feriasTotal || 0))}
                                            </p>
                                          </div>
                                          <p className="text-[9px] font-bold text-emerald-600 dark:text-emerald-500 mt-1.5 pt-1 border-t border-emerald-200/50 uppercase truncate">
                                            Média: {formatCurrency(((stats.decimoTerceiroTotal || 0) + (stats.feriasTotal || 0)) / stats.count || 0)}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                   ) : null}

                                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                    <div className="md:col-span-4">
                                      <h5 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2">Descontos e Retenções Auditadas</h5>
                                      {profile?.linkType === 'CLT' ? (
                                        <div className="grid grid-cols-3 gap-3">
                                          <div className="bg-red-50/30 dark:bg-red-950/10 border border-red-100/60 dark:border-red-900/30 rounded-xl p-3 shadow-sm flex flex-col justify-between">
                                            <div>
                                              <p className="text-[10px] font-black text-red-800 dark:text-red-500 uppercase tracking-wider">Faltas</p>
                                              <p className="text-sm font-black text-red-700 dark:text-red-400 mt-0.5 tabular-nums">
                                                {formatCurrency(stats.faltasTotal || 0)}
                                              </p>
                                            </div>
                                            <p className="text-[9px] font-bold text-red-400 mt-1 border-t border-red-200/20 pt-1 uppercase">
                                              Média: {formatCurrency(stats.faltasAverage || 0)} {stats.diasFaltasTotal > 0 ? `(${stats.diasFaltasTotal.toFixed(1)}d)` : ''}
                                            </p>
                                          </div>
                                          <div className="bg-red-50/30 dark:bg-red-950/10 border border-red-100/60 dark:border-red-900/30 rounded-xl p-3 shadow-sm flex flex-col justify-between">
                                            <div>
                                              <p className="text-[10px] font-black text-red-800 dark:text-red-500 uppercase tracking-wider">Consignado</p>
                                              <p className="text-sm font-black text-red-700 dark:text-red-400 mt-0.5 tabular-nums">
                                                {formatCurrency(stats.consignadoTotal || 0)}
                                              </p>
                                            </div>
                                            <p className="text-[9px] font-bold text-red-400 mt-1 border-t border-red-200/20 pt-1 uppercase">
                                              Média: {formatCurrency(stats.consignadoAverage || 0)}
                                            </p>
                                          </div>
                                          <div 
                                            onClick={() => setVerbaDetailModal({
                                              title: 'Detalhamento de Descontos e Deduções',
                                              items: [
                                                { label: 'INSS (Previdência Social)', total: stats.inssEmpregadoTotal || 0, average: stats.inssEmpregadoAverage || 0 },
                                                { label: 'IRRF (Imposto de Renda)', total: stats.irrfEmpregadoTotal || 0, average: stats.irrfEmpregadoAverage || 0 },
                                                { label: 'Pensão Alimentícia', total: stats.pensaoAlimenticiaTotal || 0, average: stats.pensaoAlimenticiaAverage || 0 },
                                                { label: 'Outros Descontos Diversos', total: Math.max(0, (stats.descontosTotal || 0) - (stats.faltasTotal || 0) - (stats.consignadoTotal || 0) - (stats.pensaoAlimenticiaTotal || 0) - (stats.inssEmpregadoTotal || 0) - (stats.irrfEmpregadoTotal || 0)), average: Math.max(0, (stats.descontosTotal || 0) - (stats.faltasTotal || 0) - (stats.consignadoTotal || 0) - (stats.pensaoAlimenticiaTotal || 0) - (stats.inssEmpregadoTotal || 0) - (stats.irrfEmpregadoTotal || 0)) / stats.count },
                                              ],
                                              total: (stats.descontosTotal || 0) - (stats.faltasTotal || 0) - (stats.consignadoTotal || 0),
                                              average: ((stats.descontosTotal || 0) - (stats.faltasTotal || 0) - (stats.consignadoTotal || 0)) / stats.count
                                            })}
                                            className="bg-red-50/40 dark:bg-red-950/20 border border-red-200/80 dark:border-red-900/40 rounded-xl p-3 shadow-sm flex flex-col justify-between cursor-pointer hover:border-red-400 hover:bg-red-50/80 dark:hover:bg-red-950/40 transition-all group"
                                            title="Clique para ver o detalhamento dos descontos de INSS, IRRF, Pensão e outros"
                                          >
                                            <div>
                                              <div className="flex justify-between items-center">
                                                <p className="text-[10px] font-black text-red-800 dark:text-red-500 uppercase tracking-wider">Outros Descontos</p>
                                                <span className="text-[8px] font-black text-red-600 bg-red-100 dark:bg-red-900/60 px-1 py-0.5 rounded uppercase group-hover:scale-105 transition-transform">Ver valores</span>
                                              </div>
                                              <p className="text-sm font-black text-red-700 dark:text-red-400 mt-0.5 tabular-nums">
                                                {formatCurrency(stats.descontosTotal - stats.faltasTotal - stats.consignadoTotal || 0)}
                                              </p>
                                            </div>
                                            <p className="text-[9px] font-bold text-red-400 mt-1 border-t border-red-200/20 pt-1 uppercase truncate">
                                              Média: {formatCurrency(((stats.descontosTotal || 0) - (stats.faltasTotal || 0) - (stats.consignadoTotal || 0)) / stats.count || 0)}
                                            </p>
                                          </div>
                                        </div>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
 
                            {/* Toggle e Lista / Tabela de Competências Lançadas */}
                            {(() => {
                              const populateCostForm = (c: MonthlyCost) => {
                                const fixedVal = (c.valor_fixo !== undefined && c.valor_fixo !== null) 
                                  ? c.valor_fixo 
                                  : (c.valor_liquido - ((c.valor_bonus || 0) + (c.valor_comissao || 0)));
                                setEditingCost(c);
                                setEditingCostCompetencia(c.competencia);
                                setEditingCostType(c.vinculo_tipo);
                                setEditingCostFixo(fixedVal || 0);
                                setEditingCostBonus(c.valor_bonus || 0);
                                setEditingCostComissao(c.valor_comissao || 0);
                                setEditingCostIncentivos(c.valor_incentivos || 0);
                                setEditingCostConectividade(c.valor_ajuda_custo || 0);
                                setEditingCostGlosaBase(c.valor_glosa_base || 0);
                                setEditingCostGlosaBonus(c.valor_glosa_bonus || 0);
                                setEditingCostDeducoes(c.valor_deducoes || 0);
                                
                                setEditingCostHolerite(c.valor_holerite || 0);
                                setEditingCostAdiantamento(c.valor_adiantamento || 0);
                                setEditingCostHoraExtra(c.valor_hora_extra || 0);
                                setEditingCostAdicionalNot(c.valor_adicional_not || 0);
                                setEditingCostVR(c.valor_vr || 0);
                                setEditingCostVT(c.valor_vt || 0);
                                setEditingCostCesta(c.valor_cesta || 0);
                                setEditingCostFerias(c.valor_ferias || 0);
                                setEditingCostRescisao(c.valor_rescisao || 0);
                                setEditingCostDecimoTerceiro(c.valor_decimo_terceiro || 0);
                                setEditingCostDescontos(c.valor_descontos || 0);
                                setEditingCostFaltas(c.valor_faltas || 0);
                                setEditingCostDiasFaltas(c.dias_faltas || 0);
                                setEditingCostConsignado(c.valor_consignado || 0);
                                setEditingCostBancoHoras(c.banco_horas || 0);
                                setEditingCostVerbasAdicionais(parseVerbasAdicionaisList(c.verbas_adicionais));
                                setEditingCostObservacao(c.observacao || '');
                                setSaveCostError(null);
                              };

                              return (
                                <div className="space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                                    <div className="flex items-center gap-2">
                                      <h5 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                                        Competências Lançadas
                                      </h5>
                                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                        {stats.count}
                                      </span>
                                    </div>

                                    {/* Alternador de Modo de Visualização e Detalhamento */}
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {profile?.linkType === 'CLT' && (
                                        <div
                                          className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700"
                                          role="group"
                                          aria-label="Incluir repasses a terceiros e FGTS no custo histórico CLT"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => setIncludeThirdPartyAndFgts(true)}
                                            className={`min-h-[40px] sm:min-h-[28px] px-2.5 py-1 text-[10px] font-black rounded-lg transition-all cursor-pointer ${
                                              includeThirdPartyAndFgts
                                                ? 'bg-emerald-600 text-white shadow-2xs'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                            title="Custo Empresa: mantém INSS, IRRF, Pensão, Consignados + FGTS e abate apenas VT 6%, Faltas e Desc. Benefícios."
                                          >
                                            Com Repasses + FGTS
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setIncludeThirdPartyAndFgts(false)}
                                            className={`min-h-[40px] sm:min-h-[28px] px-2.5 py-1 text-[10px] font-black rounded-lg transition-all cursor-pointer ${
                                              !includeThirdPartyAndFgts
                                                ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 shadow-2xs'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                            title="Líquido Folha: subtrai todos os descontos do holerite e não soma FGTS."
                                          >
                                            Sem Repasses/FGTS
                                          </button>
                                        </div>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => setShowDetailedVerbas(prev => !prev)}
                                        className={`px-2.5 py-1 text-[10px] font-bold rounded-lg flex items-center gap-1.5 transition-all border ${
                                          showDetailedVerbas
                                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-black'
                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                        }`}
                                        title="Alternar entre visualização executiva (Recebido, Descontado, Líquido) e detalhamento completo de rubricas"
                                      >
                                        <SlidersHorizontal size={12} />
                                        <span>{showDetailedVerbas ? 'Ocultar Rubricas' : 'Ver Rubricas Detalhadas'}</span>
                                      </button>

                                      <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700">
                                        <button
                                          type="button"
                                          onClick={() => setCostViewMode('table')}
                                          className={`px-2.5 py-1 text-[10px] font-bold rounded-lg flex items-center gap-1.5 transition-all ${
                                            costViewMode === 'table'
                                              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-black'
                                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                          }`}
                                        >
                                          <List size={13} />
                                          Lista / Tabela
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setCostViewMode('cards')}
                                          className={`px-2.5 py-1 text-[10px] font-bold rounded-lg flex items-center gap-1.5 transition-all ${
                                            costViewMode === 'cards'
                                              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs font-black'
                                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                          }`}
                                        >
                                          <LayoutGrid size={13} />
                                          Cards
                                        </button>
                                      </div>
                                    </div>
                                  </div>

                                  {costViewMode === 'table' ? (
                                    /* VISÃO EM TABELA / LISTA DETALHADA */
                                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-950 shadow-sm">
                                      <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                                        <table className="w-full text-left text-xs border-collapse">
                                          <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900 z-10 border-b border-slate-200 dark:border-slate-800 shadow-2xs">
                                            <tr>
                                              <th className="px-3.5 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500">Competência</th>
                                              
                                              {showDetailedVerbas ? (
                                                <>
                                                  <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-right">Fixo / Base</th>
                                                  {profile?.linkType === 'CLT' && (
                                                    <>
                                                      <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-right">Adiantamento</th>
                                                      <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-right">HE & Noturno</th>
                                                      <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-right">Benefícios</th>
                                                      <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-right">13º & Férias</th>
                                                      <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-right">Descontos</th>
                                                    </>
                                                  )}
                                                  <th className="px-3.5 py-2.5 text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 text-right">
                                                    {profile?.linkType === 'CLT' && includeThirdPartyAndFgts ? 'Custo Empresa' : 'Total Real'}
                                                  </th>
                                                </>
                                              ) : (
                                                /* VISÃO EXECUTIVA DOS 3 PILARES */
                                                <>
                                                  <th className="px-3.5 py-2.5 text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 text-right">
                                                    {profile?.linkType === 'CLT' && includeThirdPartyAndFgts ? '1. Proventos + Benef. + FGTS' : '1. Total Recebido'}
                                                  </th>
                                                  <th className="px-3.5 py-2.5 text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400 text-right">
                                                    {profile?.linkType === 'CLT' && includeThirdPartyAndFgts ? '2. Abatimentos Custo' : '2. Total Descontado'}
                                                  </th>
                                                  <th className="px-3.5 py-2.5 text-[10px] font-black uppercase tracking-wider text-teal-700 dark:text-teal-300 text-right">
                                                    {profile?.linkType === 'CLT' && includeThirdPartyAndFgts ? '3. Custo Empresa CLT' : '3. Valor Líquido Real'}
                                                  </th>
                                                </>
                                              )}

                                              <th className="px-2.5 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-center">Origem</th>
                                              <th className="px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500 text-center sticky right-0 bg-slate-100 dark:bg-slate-900 shadow-2xs">Ações</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-medium">
                                            {filteredCosts.map((c, i) => {
                                              const fixedVal = (c.valor_fixo !== undefined && c.valor_fixo !== null) 
                                                ? c.valor_fixo 
                                                : (c.valor_liquido - ((c.valor_bonus || 0) + (c.valor_comissao || 0)));
                                              const isCLT = c.vinculo_tipo === 'CLT';
                                              const fin = calculateRowFinancials(c, isCLT);
                                              const realTotal = isCLT ? resolveCltCostTotal(fin, includeThirdPartyAndFgts) : fin.realTotal;
                                              const beneficios = fin.beneficios;
                                              const heNoturno = fin.heNoturno;
                                              const decimoFerias = fin.decimoFerias;
                                              const totalRecebidoRow = isCLT && includeThirdPartyAndFgts
                                                ? (fin.proventosFolha + fin.beneficios + fin.fgts)
                                                : (fin.realTotal + fin.descontosFolha);
                                              const totalDeduzidoRow = isCLT && includeThirdPartyAndFgts
                                                ? fin.descontosAbatimentoCusto
                                                : (c.valor_descontos || 0);

                                              return (
                                                <tr key={c.id || i} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/50 transition-colors">
                                                  <td className="px-3.5 py-2.5 align-middle whitespace-nowrap">
                                                    <span className="font-extrabold text-slate-900 dark:text-white block">
                                                      {new Date(c.competencia + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 font-mono">{c.competencia}</span>
                                                  </td>

                                                  {showDetailedVerbas ? (
                                                    <>
                                                      <td className="px-3 py-2.5 align-middle text-right tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
                                                        {formatCurrency(fixedVal || 0)}
                                                      </td>
                                                      {profile?.linkType === 'CLT' && (
                                                        <>
                                                          <td className="px-3 py-2.5 align-middle text-right tabular-nums">
                                                            {c.valor_adiantamento && c.valor_adiantamento > 0 ? (
                                                              <span className="text-blue-600 dark:text-blue-400 font-bold">+{formatCurrency(c.valor_adiantamento)}</span>
                                                            ) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                                                          </td>
                                                          <td className="px-3 py-2.5 align-middle text-right tabular-nums">
                                                            {heNoturno > 0 ? (
                                                              <span className="text-amber-600 dark:text-amber-400 font-bold">+{formatCurrency(heNoturno)}</span>
                                                            ) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                                                          </td>
                                                          <td className="px-3 py-2.5 align-middle text-right tabular-nums">
                                                            {beneficios > 0 ? (
                                                              <span className="text-cyan-700 dark:text-cyan-400 font-bold">+{formatCurrency(beneficios)}</span>
                                                            ) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                                                          </td>
                                                          <td className="px-3 py-2.5 align-middle text-right tabular-nums">
                                                            {decimoFerias > 0 ? (
                                                              <span className="text-indigo-600 dark:text-indigo-400 font-bold">+{formatCurrency(decimoFerias)}</span>
                                                            ) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                                                          </td>
                                                          <td className="px-3 py-2.5 align-middle text-right tabular-nums">
                                                            {c.valor_descontos && c.valor_descontos > 0 ? (
                                                              <span className="text-rose-600 dark:text-rose-400 font-bold">-{formatCurrency(c.valor_descontos)}</span>
                                                            ) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                                                          </td>
                                                        </>
                                                      )}
                                                      <td className="px-3.5 py-2.5 align-middle text-right tabular-nums whitespace-nowrap">
                                                        <span className="inline-block px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-black text-xs">
                                                          {formatCurrency(realTotal)}
                                                        </span>
                                                      </td>
                                                    </>
                                                  ) : (
                                                    /* LINHA EXECUTIVA COM OS 3 VALORES */
                                                    <>
                                                      <td className="px-3.5 py-2.5 align-middle text-right tabular-nums font-black text-emerald-700 dark:text-emerald-400">
                                                        {formatCurrency(totalRecebidoRow)}
                                                      </td>
                                                      <td className="px-3.5 py-2.5 align-middle text-right tabular-nums font-bold text-rose-600 dark:text-rose-400">
                                                        -{formatCurrency(totalDeduzidoRow)}
                                                      </td>
                                                      <td className="px-3.5 py-2.5 align-middle text-right tabular-nums whitespace-nowrap">
                                                        <span className="inline-block px-2.5 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 font-black text-xs">
                                                          {formatCurrency(realTotal)}
                                                        </span>
                                                      </td>
                                                    </>
                                                  )}
                                                  <td className="px-2.5 py-2.5 align-middle text-center whitespace-nowrap">
                                                    <span className="text-[10px] font-bold text-slate-400 uppercase bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                                                      {c.origem === 'dianna_import' ? 'Dianna' : (c.origem || 'Manual')}
                                                    </span>
                                                  </td>
                                                  <td className="px-3 py-2.5 align-middle text-center sticky right-0 bg-white dark:bg-slate-950 shadow-2xs whitespace-nowrap">
                                                    <div className="flex items-center justify-center gap-1">
                                                      {onOpenCompetenciasList ? (
                                                        <button
                                                          type="button"
                                                          onClick={() => onOpenCompetenciasList(profile?.name, c.competencia)}
                                                          className="p-1.5 rounded-lg text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors flex items-center gap-1 text-[11px] font-bold"
                                                          title="Ver e editar na Central de Competências"
                                                        >
                                                          <ExternalLink size={14} />
                                                          <span className="hidden sm:inline">Detalhar</span>
                                                        </button>
                                                      ) : (
                                                        <>
                                                          <button
                                                            type="button"
                                                            onClick={() => populateCostForm(c)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                                                            title="Editar lançamento desta competência"
                                                          >
                                                            <PenBox size={14} />
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() => handleDeleteCost(c.id)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                                                            title="Excluir lançamento desta competência"
                                                          >
                                                            <Trash2 size={14} />
                                                          </button>
                                                        </>
                                                      )}
                                                    </div>
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  ) : (
                                    /* VISÃO EM CARDS RESUMIDOS */
                                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-950 max-h-[350px] overflow-y-auto shadow-sm">
                                      {filteredCosts.map((c, i) => {
                                        const fixedVal = (c.valor_fixo !== undefined && c.valor_fixo !== null) 
                                          ? c.valor_fixo 
                                          : (c.valor_liquido - ((c.valor_bonus || 0) + (c.valor_comissao || 0)));
                                        return (
                                          <div key={c.id || i} className="p-3 hover:bg-slate-50/50 dark:hover:bg-slate-900/50 flex flex-col gap-2">
                                            <div className="flex justify-between items-center">
                                              <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <p className="text-sm font-black text-slate-800 dark:text-slate-200 uppercase">
                                                    <span className="text-emerald-700 dark:text-emerald-400 font-extrabold mr-1">Competência:</span>
                                                    {new Date(c.competencia + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                                                  </p>
                                                  {(() => {
                                                    const glosaVal = Number(c.valor_glosa_base || 0) + Number(c.valor_glosa_bonus || 0) + Number((c as any).glosa || (c as any).desconto_glosa || 0);
                                                    if (glosaVal <= 0) return null;
                                                    return (
                                                      <span className="px-2 py-0.5 bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-300 dark:border-rose-800 rounded-md text-[10px] font-black uppercase flex items-center gap-1">
                                                        <AlertCircle size={10} />
                                                        Glosa: {formatCurrency(glosaVal)}
                                                      </span>
                                                    );
                                                  })()}
                                                </div>
                                                <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase mt-0.5">{c.origem === 'dianna_import' ? 'Planilha Dianna' : c.origem}</p>
                                              </div>
                                              <div className="flex items-center gap-3">
                                                <div className="flex items-center gap-2">
                                                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase">
                                                    {c.vinculo_tipo === 'CLT' && includeThirdPartyAndFgts ? 'Custo Empresa:' : 'Total:'}
                                                  </span>
                                                  <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                                    {formatCurrency(resolveCltCostTotal(calculateRowFinancials(c, c.vinculo_tipo === 'CLT'), includeThirdPartyAndFgts))}
                                                  </span>
                                                </div>
                                                {onOpenCompetenciasList ? (
                                                  <button
                                                    type="button"
                                                    onClick={() => onOpenCompetenciasList(profile?.name, c.competencia)}
                                                    className="px-2.5 py-1 rounded-lg text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors flex items-center gap-1 text-[11px] font-bold border border-blue-200 dark:border-blue-900"
                                                    title="Ver e editar na Central de Competências"
                                                  >
                                                    <ExternalLink size={13} />
                                                    <span>Detalhes</span>
                                                  </button>
                                                ) : (
                                                  <>
                                                    <button
                                                      type="button"
                                                      onClick={() => populateCostForm(c)}
                                                      className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                                                      title="Editar lançamento"
                                                    >
                                                      <PenBox size={13} />
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleDeleteCost(c.id)}
                                                      className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                                                      title="Excluir lançamento"
                                                    >
                                                      <Trash2 size={13} />
                                                    </button>
                                                  </>
                                                )}
                                              </div>
                                            </div>
                                            
                                            {profile?.linkType === 'CLT' ? (
                                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/60 text-[11px] text-left">
                                                {/* Coluna de Ganhos */}
                                                <div className="space-y-1 bg-emerald-50/10 dark:bg-emerald-950/5 p-2 rounded-lg border border-emerald-100/20 text-left">
                                                  <span className="text-[9px] font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-wider block border-b border-emerald-100/20 pb-0.5 mb-1.5 font-sans">Ganhos / Proventos</span>
                                                  
                                                  <div className="flex justify-between items-center py-0.5">
                                                    <span className="text-slate-500 font-semibold">Valor Contrato:</span>
                                                    <span className="text-slate-800 dark:text-slate-200 font-extrabold tabular-nums">{formatCurrency(c.valor_fixo || 0)}</span>
                                                  </div>
                                                  {!!c.valor_adiantamento && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Adiantamento (Folha):</span>
                                                      <span className="text-blue-600 dark:text-blue-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_adiantamento)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.outros_ajustes && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Outros Recebidos:</span>
                                                      <span className="text-blue-600 dark:text-blue-400 font-extrabold tabular-nums">+{formatCurrency(c.outros_ajustes)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_hora_extra && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Horas Extras:</span>
                                                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_hora_extra)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_adicional_not && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Adicional Noturno:</span>
                                                      <span className="text-emerald-650 dark:text-emerald-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_adicional_not)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_vr && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Vale Refeição:</span>
                                                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_vr)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_vt && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Vale Transporte:</span>
                                                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_vt)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_cesta && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">VR / Cesta:</span>
                                                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_cesta)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_ajuda_custo && (
                                                    <div className="flex justify-between items-center py-0.5">
                                                      <span className="text-slate-500 font-semibold">Ajuda Custo / Conect.:</span>
                                                      <span className="text-emerald-600 dark:text-emerald-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_ajuda_custo)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_ferias && (
                                                    <div className="flex justify-between items-center py-0.5 bg-yellow-500/5 px-1 rounded">
                                                      <span className="text-amber-700 dark:text-amber-400 font-semibold">Férias + 1/3:</span>
                                                      <span className="text-amber-600 dark:text-amber-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_ferias)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_decimo_terceiro && (
                                                    <div className="flex justify-between items-center py-0.5 bg-yellow-500/5 px-1 rounded">
                                                      <span className="text-amber-700 dark:text-amber-400 font-semibold">13º Salário:</span>
                                                      <span className="text-amber-600 dark:text-amber-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_decimo_terceiro)}</span>
                                                    </div>
                                                  )}
                                                  {!!c.valor_rescisao && (
                                                    <div className="flex justify-between items-center py-0.5 bg-rose-500/5 px-1 rounded border border-rose-200/20">
                                                      <span className="text-rose-700 dark:text-rose-455 font-black uppercase text-[8px]">Verba Rescisória:</span>
                                                      <span className="text-rose-650 dark:text-rose-400 font-extrabold tabular-nums">+{formatCurrency(c.valor_rescisao)}</span>
                                                    </div>
                                                  )}
                                                  {c.verbas_adicionais && Object.entries(c.verbas_adicionais).map(([name, val]) => {
                                                    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return null;
                                                    if (['desconto_vt', 'desconto_adiantamento', 'desconto_beneficios_folha', 'desconto_afastamentos', 'desconto_estouro_anterior', 'outros_abatimentos_custo', 'outros_retidos_terceiros', 'circulacao_pago_mes', 'circulacao_ja_pago_anterior', 'inss_empregado', 'irrf_empregado', 'valor_fgts', 'valor_faltas', 'valor_consignado', 'valor_pensao_alimenticia', 'outros_ajustes'].includes(name)) return null;
                                                    return (
                                                      <div key={name} className="flex justify-between items-center py-0.5 border-t border-dashed border-slate-200/50">
                                                        <span className="text-teal-700 dark:text-teal-400 font-semibold">{name}:</span>
                                                        <span className="text-teal-700 dark:text-teal-400 font-extrabold tabular-nums">+{formatCurrency(val)}</span>
                                                      </div>
                                                    );
                                                  })}
                                                </div>

                                                {/* Coluna de Descontos (2 Blocos Contábeis) */}
                                                {(() => {
                                                  const discFin = calculateRowFinancials(c, true);
                                                  return (
                                                    <div className="space-y-1.5 bg-red-50/10 dark:bg-red-950/5 p-2 rounded-lg border border-red-100/20 text-left">
                                                      <span className="text-[9px] font-black text-red-700 dark:text-red-400 uppercase tracking-wider block border-b border-red-100/20 pb-0.5 font-sans">Descontos & Encargos (3 Blocos)</span>

                                                      {/* Bloco 1: Retidos para Terceiros + FGTS */}
                                                      <div className="p-1.5 rounded bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200/60 dark:border-sky-800/40 space-y-0.5">
                                                        <div className="flex justify-between items-center text-[9px] font-black text-sky-800 dark:text-sky-300 uppercase">
                                                          <span>Bloco 1 · Terceiros + FGTS</span>
                                                          <span className="tabular-nums">{formatCurrency(discFin.retidosTerceirosComFgts)}</span>
                                                        </div>
                                                        {discFin.inss > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">INSS Retido:</span>
                                                            <span className="text-sky-700 dark:text-sky-300 font-bold tabular-nums">-{formatCurrency(discFin.inss)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.irrf > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">IRRF Retido:</span>
                                                            <span className="text-sky-700 dark:text-sky-300 font-bold tabular-nums">-{formatCurrency(discFin.irrf)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.consig > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Emprést. / Consignado:</span>
                                                            <span className="text-sky-700 dark:text-sky-300 font-bold tabular-nums">-{formatCurrency(discFin.consig)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.pensao > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Pensão / Outros Rep.:</span>
                                                            <span className="text-sky-700 dark:text-sky-300 font-bold tabular-nums">-{formatCurrency(discFin.pensao)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.outrosRetidosTerceiros > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Outros Repasses:</span>
                                                            <span className="text-sky-700 dark:text-sky-300 font-bold tabular-nums">-{formatCurrency(discFin.outrosRetidosTerceiros)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.fgts > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">FGTS (Encargo 8%):</span>
                                                            <span className="text-sky-700 dark:text-sky-300 font-bold tabular-nums">+{formatCurrency(discFin.fgts)}</span>
                                                          </div>
                                                        )}
                                                      </div>

                                                      {/* Bloco 2: Descontos reais que abatem custo da empresa */}
                                                      <div className="p-1.5 rounded bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-800/40 space-y-0.5">
                                                        <div className="flex justify-between items-center text-[9px] font-black text-rose-800 dark:text-rose-300 uppercase">
                                                          <span>Bloco 2 · Abatimentos Custo</span>
                                                          <span className="tabular-nums">-{formatCurrency(discFin.descontosAbatimentoCusto)}</span>
                                                        </div>
                                                        {discFin.descVt > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Desc. VT (6%):</span>
                                                            <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.descVt)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.faltas > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Faltas {c.dias_faltas ? `(${c.dias_faltas.toFixed(1)}d)` : ''}:</span>
                                                            <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.faltas)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.descBeneficiosFolha > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Desc. VR / VA Folha:</span>
                                                            <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.descBeneficiosFolha)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.descAfastamentos > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Afastamentos / Aviso:</span>
                                                            <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.descAfastamentos)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.descEstouroAnterior > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Estouro Mês Anterior:</span>
                                                            <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.descEstouroAnterior)}</span>
                                                          </div>
                                                        )}
                                                        {discFin.outrosAbatimentosCusto > 0 && (
                                                          <div className="flex justify-between items-center text-[10px]">
                                                            <span className="text-slate-500">Outros Abatimentos:</span>
                                                            <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.outrosAbatimentosCusto)}</span>
                                                          </div>
                                                        )}
                                                      </div>

                                                      {/* Bloco 3: Circulação Legal / Pago Fora da Folha */}
                                                      {(discFin.circulacaoPagoMes > 0 || discFin.circulacaoMesAnterior > 0) && (
                                                        <div className="p-1.5 rounded bg-teal-50/70 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-800/40 space-y-0.5">
                                                          <div className="flex justify-between items-center text-[9px] font-black text-teal-800 dark:text-teal-300 uppercase">
                                                            <span>Bloco 3 · Circulação Resc./Férias</span>
                                                            <span className="tabular-nums">{formatCurrency(discFin.circulacaoPagoMes || discFin.circulacaoMesAnterior)}</span>
                                                          </div>
                                                          {discFin.circulacaoPagoMes > 0 && (
                                                            <div className="flex justify-between items-center text-[10px]">
                                                              <span className="text-slate-500">Pago no Mês (TRCT/Férias):</span>
                                                              <span className="text-teal-700 dark:text-teal-300 font-bold tabular-nums">{formatCurrency(discFin.circulacaoPagoMes)}</span>
                                                            </div>
                                                          )}
                                                          {discFin.circulacaoMesAnterior > 0 && (
                                                            <div className="flex justify-between items-center text-[10px]">
                                                              <span className="text-slate-500">Já Pago em Mês Anterior:</span>
                                                              <span className="text-rose-600 dark:text-rose-400 font-bold tabular-nums">-{formatCurrency(discFin.circulacaoMesAnterior)}</span>
                                                            </div>
                                                          )}
                                                        </div>
                                                      )}

                                                      {c.verbas_adicionais && Object.entries(c.verbas_adicionais).map(([name, val]) => (typeof val === 'number' && Number.isFinite(val) && val < 0) ? (
                                                        <div key={name} className="flex justify-between items-center py-0.5 border-t border-dashed border-slate-200/50 text-[10px]">
                                                          <span className="text-rose-600 dark:text-rose-400 font-semibold">{name}:</span>
                                                          <span className="text-rose-600 dark:text-rose-400 font-extrabold tabular-nums">-{formatCurrency(Math.abs(val))}</span>
                                                        </div>
                                                      ) : null)}

                                                      {!!c.banco_horas && (
                                                        <div className="flex justify-between items-center py-0.5 border-t border-dashed border-slate-200/50 mt-1 pt-1 text-[10px]">
                                                          <span className="text-sky-600 dark:text-sky-400 font-semibold">Banco de Horas:</span>
                                                          <span className="text-sky-600 dark:text-sky-400 font-extrabold tabular-nums">{c.banco_horas > 0 ? `+` : ''}{c.banco_horas}h</span>
                                                        </div>
                                                      )}
                                                    </div>
                                                  );
                                                })()}
                                              </div>
                                            ) : (
                                              <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1.5 border-t border-slate-100/50 dark:border-slate-800/50 text-[10px]">
                                                <div>
                                                  <span className="text-slate-400 dark:text-slate-500 font-bold block uppercase text-[8px]">Fixo</span>
                                                  <span className="text-slate-700 dark:text-slate-300 font-bold tabular-nums">{formatCurrency(fixedVal || 0)}</span>
                                                </div>
                                                <div>
                                                  <span className="text-slate-400 dark:text-slate-500 font-bold block uppercase text-[8px]">Bônus</span>
                                                  <span className={`font-bold tabular-nums ${c.valor_bonus ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'}`}>
                                                    {formatCurrency(c.valor_bonus || 0)}
                                                  </span>
                                                </div>
                                                <div>
                                                  <span className="text-slate-400 dark:text-slate-500 font-bold block uppercase text-[8px]">Comissão</span>
                                                  <span className={`font-bold tabular-nums ${c.valor_comissao ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400 dark:text-slate-500'}`}>
                                                    {formatCurrency(c.valor_comissao || 0)}
                                                  </span>
                                                </div>
                                                {!!c.valor_incentivos && (
                                                  <div>
                                                    <span className="text-emerald-500 font-bold block uppercase text-[8px]">Incentivos</span>
                                                    <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(c.valor_incentivos)}</span>
                                                  </div>
                                                )}
                                                {!!c.valor_ajuda_custo && (
                                                  <div>
                                                    <span className="text-emerald-500 font-bold block uppercase text-[8px]">Conectividade</span>
                                                    <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(c.valor_ajuda_custo)}</span>
                                                  </div>
                                                )}
                                                {!!c.valor_glosa_base && (
                                                  <div>
                                                    <span className="text-red-400 dark:text-red-500 font-bold block uppercase text-[8px]">Glosa Base</span>
                                                    <span className="font-bold tabular-nums text-red-600 dark:text-red-400">{formatCurrency(c.valor_glosa_base)}</span>
                                                  </div>
                                                )}
                                                {!!c.valor_glosa_bonus && (
                                                  <div>
                                                    <span className="text-red-400 dark:text-red-500 font-bold block uppercase text-[8px]">Glosa Bônus</span>
                                                    <span className="font-bold tabular-nums text-red-600 dark:text-red-400">{formatCurrency(c.valor_glosa_bonus)}</span>
                                                  </div>
                                                )}
                                                {!!c.valor_deducoes && (
                                                  <div>
                                                    <span className="text-red-400 dark:text-red-500 font-bold block uppercase text-[8px]">Deduções</span>
                                                    <span className="font-bold tabular-nums text-red-600 dark:text-red-400">{formatCurrency(c.valor_deducoes)}</span>
                                                  </div>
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
                            })()}

                              {/* Gráfico de Barras de Custo Histórico Mês a Mês com Sinalização Visual de Marcos de Evolução */}
                              {filteredCosts && filteredCosts.length > 0 && (() => {
                                const milestoneMap = buildCompetenciaMilestoneMap(history, isPJ);
                                const sortedChartData = [...filteredCosts]
                                  .sort((a, b) => a.competencia.localeCompare(b.competencia))
                                  .map(c => {
                                    const isCLT = c.vinculo_tipo === 'CLT';
                                    const realCost = resolveCltCostTotal(calculateRowFinancials(c, isCLT), includeThirdPartyAndFgts);
                                    const compParts = c.competencia.split('-');
                                    const monthsShort = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
                                    const mName = monthsShort[parseInt(compParts[1] || '1', 10) - 1];
                                    const label = `${mName}/${(compParts[0] || '').slice(2)}`;
                                    const compYM = String(c.competencia || '').slice(0, 7);
                                    const milestone = milestoneMap[compYM];
                                    const valFormatted = realCost >= 1000 ? `R$ ${(realCost / 1000).toFixed(1)}k` : `R$ ${realCost.toFixed(0)}`;
                                    return {
                                      competencia: c.competencia,
                                      competenciaYM: compYM,
                                      monthLabel: label,
                                      realCost: Math.round(realCost),
                                      formattedLabel: milestone ? `${milestone.shortCode} ${valFormatted}` : valFormatted,
                                      barColor: milestone ? milestone.barColor : MILESTONE_VISUALS.padrao.fill,
                                      barStroke: milestone ? milestone.barStroke : MILESTONE_VISUALS.padrao.stroke,
                                      milestone,
                                    };
                                  });

                                const activeChartMilestones = sortedChartData
                                  .map(d => d.milestone)
                                  .filter((m, idx, arr): m is NonNullable<typeof m> => Boolean(m) && arr.findIndex(x => x?.competenciaYM === m?.competenciaYM) === idx);

                                return (
                                  <div className="mt-6 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b dark:border-slate-800 pb-2.5">
                                      <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2">
                                        <BarChart3 size={16} className="text-emerald-600" />
                                        Evolução do Custo Histórico por Competência (Com Sinalização de Alterações)
                                      </h5>
                                      <div className="flex items-center gap-2">
                                        {profile.id && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingHistoryItem({
                                                event_type: isPJ ? 'Honorários' : 'Remuneração',
                                                change_date: new Date().toISOString().split('T')[0],
                                                previous_value: '',
                                                new_value: '',
                                                observations: '',
                                              })
                                            }
                                            className="min-h-[32px] text-[10px] font-black uppercase text-slate-900 bg-amber-300 hover:bg-amber-400 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer"
                                          >
                                            <Plus size={12} />
                                            Registrar Marco
                                          </button>
                                        )}
                                        <span className="text-[10px] font-bold text-slate-400 uppercase">
                                          {filteredCosts.length} Competência(s)
                                        </span>
                                      </div>
                                    </div>

                                    <div className="h-[280px] w-full pt-4">
                                      <ResponsiveContainer width="100%" height="100%">
                                        <BarChart
                                          data={sortedChartData}
                                          margin={{ top: 28, right: 15, left: 0, bottom: 5 }}
                                        >
                                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.5} />
                                          <XAxis
                                            dataKey="monthLabel"
                                            axisLine={false}
                                            tickLine={false}
                                            tick={{ fontSize: 10, fontWeight: 700, fill: '#64748B' }}
                                          />
                                          <YAxis
                                            axisLine={false}
                                            tickLine={false}
                                            tick={{ fontSize: 10, fontWeight: 700, fill: '#64748B' }}
                                            tickFormatter={(v) => `R$ ${(v / 1000).toFixed(0)}k`}
                                            width={50}
                                          />
                                          <Tooltip
                                            content={({ active, payload }) => {
                                              if (!active || !payload || payload.length === 0) return null;
                                              const item = payload[0].payload as (typeof sortedChartData)[number];
                                              return (
                                                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 text-xs space-y-1.5 max-w-[260px]">
                                                  <div className="font-black text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
                                                    Competência: {item.monthLabel} ({item.competenciaYM})
                                                  </div>
                                                  <div className="font-bold text-emerald-700 dark:text-emerald-400">
                                                    Custo Real: {formatCurrency(item.realCost)}
                                                  </div>
                                                  {item.milestone && (
                                                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
                                                      <div className="text-[10px] font-black uppercase text-slate-500">
                                                        Alteração(ões) Registrada(s):
                                                      </div>
                                                      {item.milestone.events.map((ev, eIdx) => (
                                                        <div key={eIdx} className="text-[11px] leading-snug text-slate-700 dark:text-slate-300">
                                                          <span className="font-black">{ev.displayType}:</span> {ev.summaryText}
                                                          {ev.observations && ev.observations !== ev.summaryText && (
                                                            <div className="text-[10px] text-slate-500">{ev.observations}</div>
                                                          )}
                                                        </div>
                                                      ))}
                                                    </div>
                                                  )}
                                                </div>
                                              );
                                            }}
                                          />
                                          <Bar dataKey="realCost" radius={[6, 6, 0, 0]} barSize={32}>
                                            {sortedChartData.map((entry, idx) => (
                                              <Cell
                                                key={`cell-${entry.competenciaYM}-${idx}`}
                                                fill={entry.barColor}
                                                stroke={entry.barStroke}
                                                strokeWidth={entry.milestone ? 1.5 : 0}
                                              />
                                            ))}
                                            <LabelList dataKey="formattedLabel" position="top" style={{ fontSize: '9.5px', fontWeight: '800', fill: '#0f172a' }} />
                                          </Bar>
                                        </BarChart>
                                      </ResponsiveContainer>
                                    </div>

                                    {/* Legenda Visual dos Marcos */}
                                    <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap gap-3 text-[10px] font-bold text-slate-600 dark:text-slate-400">
                                      {[
                                        MILESTONE_VISUALS.padrao,
                                        MILESTONE_VISUALS.remuneracao,
                                        MILESTONE_VISUALS.funcao,
                                        MILESTONE_VISUALS.estrutura,
                                        MILESTONE_VISUALS.multiplo,
                                      ].map((vis, vIdx) => (
                                        <span key={vIdx} className="inline-flex items-center gap-1.5">
                                          <span
                                            style={{ backgroundColor: vis.fill, borderColor: vis.stroke }}
                                            className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full border text-white text-[8px] font-black"
                                          >
                                            {vis.shortCode}
                                          </span>
                                          <span>{vis.label}</span>
                                        </span>
                                      ))}
                                    </div>

                                    {activeChartMilestones.length > 0 && (
                                      <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1.5">
                                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                          Marcos de Evolução Sinalizados no Período ({activeChartMilestones.length})
                                        </p>
                                        <div className="flex flex-wrap gap-1.5">
                                          {activeChartMilestones.flatMap((m) =>
                                            m.events.map((ev, eIdx) => (
                                              <span
                                                key={`${m.competenciaYM}-${eIdx}`}
                                                style={{
                                                  backgroundColor: m.badgeBg,
                                                  color: m.badgeText,
                                                  borderColor: m.badgeBorder,
                                                }}
                                                className="text-[10px] font-bold px-2 py-1 rounded-lg border"
                                              >
                                                <strong>{m.shortCode} {m.competenciaYM}</strong> • {ev.displayType}: {ev.summaryText}
                                              </span>
                                            ))
                                          )}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })()}
                    </motion.div>
                  )}

                  {/* ------------- ABA AUDITORIA ------------- */}
                  {activeTab === 'auditoria' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                      <div className="flex justify-between items-center border-b pb-2">
                        <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
                          <AlertCircle size={16} className="text-amber-500" /> Relatório de Inconsistências
                        </h4>
                        <span className="text-xs font-black bg-amber-100 text-amber-800 px-2.5 py-1 rounded uppercase">Auditoria Ativa</span>
                      </div>

                      {auditIssues.length === 0 ? (
                        <div className="text-center py-10 bg-emerald-50/50 border border-emerald-100 rounded-2xl p-6">
                          <CheckCircle2 className="mx-auto mb-2 text-emerald-500" size={32} />
                          <p className="text-sm font-bold text-emerald-800">Dados 100% Íntegros!</p>
                          <p className="text-xs text-emerald-600 mt-1">Nenhuma inconsistência de competência ou regime de vínculo detectada.</p>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <p className="text-sm text-slate-500 leading-relaxed">
                            Foram encontradas <strong className="text-slate-800">{auditIssues.length} inconsistência(s)</strong> no prontuário deste contratado. Use os botões rápidos abaixo para efetuar as correções imediatas:
                          </p>

                          <div className="space-y-3">
                            {auditIssues.map((issue) => {
                              const isError = issue.severity === 'error';
                              return (
                                <div key={issue.id} className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
                                  isError ? 'bg-red-50/50 border-red-100 text-red-900' : 'bg-amber-50/50 border-amber-100 text-amber-900'
                                }`}>
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                      <span className={`text-xs font-black px-2 py-1 rounded leading-none ${
                                        isError ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
                                      }`}>
                                        {issue.type === 'regime_mismatch' ? 'Vínculo Divergente' : 'Competência Inválida'}
                                      </span>
                                    </div>
                                    <p className="text-sm font-bold leading-relaxed">{issue.message}</p>
                                  </div>
                                  <div className="flex gap-2 shrink-0 flex-wrap">
                                    {(issue.type === 'date_before_admission' || issue.type === 'missing_start_date') && (
                                      <button 
                                        onClick={() => {
                                          setActiveTab('pessoal');
                                          setIsEditMode(true);
                                          setTimeout(() => {
                                            const el = document.getElementsByName('start_date')[0] || document.querySelector('input[type="date"]');
                                            if (el) (el as HTMLElement).focus();
                                          }, 200);
                                        }}
                                        className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-sm active:scale-95 transition-transform"
                                      >
                                        <PenBox size={13} /> Ajustar Início Contrato
                                      </button>
                                    )}

                                    {issue.details?.costId && (
                                      <button 
                                        onClick={() => {
                                          const cost = costs.find(c => c.id === issue.details?.costId);
                                          if (cost) {
                                            setEditingCost(cost);
                                            setEditingCostCompetencia(cost.competencia);
                                            setEditingCostType(cost.vinculo_tipo);
                                            setEditingCostFixo(cost.valor_fixo || 0);
                                            setEditingCostBonus(cost.valor_bonus || 0);
                                            setEditingCostComissao(cost.valor_comissao || 0);
                                            setEditingCostIncentivos(cost.valor_incentivos || 0);
                                            setEditingCostConectividade(cost.valor_ajuda_custo || 0);
                                            setEditingCostGlosaBase(cost.valor_glosa_base || 0);
                                            setEditingCostGlosaBonus(cost.valor_glosa_bonus || 0);
                                            setEditingCostDeducoes(cost.valor_deducoes || 0);
                                            
                                            // Inicializa campos específicos CLT do registro existente
                                            setEditingCostHolerite(cost.valor_holerite || 0);
                                            setEditingCostAdiantamento(cost.valor_adiantamento || 0);
                                            setEditingCostHoraExtra(cost.valor_hora_extra || 0);
                                            setEditingCostAdicionalNot(cost.valor_adicional_not || 0);
                                            setEditingCostVR(cost.valor_vr || 0);
                                            setEditingCostVT(cost.valor_vt || 0);
                                            setEditingCostCesta(cost.valor_cesta || 0);
                                            setEditingCostFerias(cost.valor_ferias || 0);
                                            setEditingCostRescisao(cost.valor_rescisao || 0);
                                            setEditingCostDecimoTerceiro(cost.valor_decimo_terceiro || 0);
                                            setEditingCostDescontos(cost.valor_descontos || 0);
                                            setEditingCostFaltas(cost.valor_faltas || 0);
                                            setEditingCostDiasFaltas(cost.dias_faltas || 0);
                                            setEditingCostConsignado(cost.valor_consignado || 0);
                                            setEditingCostBancoHoras(cost.banco_horas || 0);
                                            setEditingCostVerbasAdicionais(parseVerbasAdicionaisList(cost.verbas_adicionais));
                                            setEditingCostObservacao(cost.observacao || '');
                                            setSaveCostError(null);
                                          }
                                        }}
                                        className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-sm active:scale-95 transition-transform"
                                      >
                                        <Coins size={13} className="text-emerald-600" /> Ajustar Custo
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ─── ABA ACESSOS & SISTEMAS (GOVERNANÇA & OFFBOARDING) ─── */}
                  {activeTab === 'acessos' && (
                    <motion.div
                      key="tab-acessos"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="space-y-6"
                    >
                      {/* Banner de Segurança & Botão de Salvar */}
                      <div className="bg-slate-900 text-white rounded-3xl p-5 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                            <KeyRound size={20} />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                                Credenciais &amp; Sistemas Concedidos
                              </h4>
                              <span className="bg-indigo-500/30 text-indigo-300 text-[10px] font-black px-2.5 py-0.5 rounded-full border border-indigo-400/30">
                                {(profile.system_accesses || (profile.metadata as any)?.system_accesses || []).length} Ativos
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300 mt-0.5">
                              Mapeie acessos aos ERPs, Bancos e plataformas corporativas por empresa do Grupo.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => setIsOffboardingOpen(true)}
                            className="px-3.5 py-2.5 bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-black uppercase tracking-wider rounded-xl flex items-center gap-1.5 shadow-sm transition-all flex-1 sm:flex-none justify-center"
                          >
                            <ShieldAlert size={15} />
                            <span>Termo Offboarding</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleSave}
                            disabled={isSaving}
                            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider rounded-xl flex items-center gap-2 shadow-lg shadow-emerald-600/20 transition-all flex-1 sm:flex-none justify-center disabled:opacity-50"
                          >
                            {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                            <span>{isSaving ? 'Salvando...' : 'Salvar Acessos'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Grade de Sistemas por Categoria */}
                      {(() => {
                        const allSystems = SystemsCatalogService.getSystems();
                        const currentAccesses: EmployeeSystemAccess[] = profile.system_accesses || (profile.metadata as any)?.system_accesses || [];
                        
                        // Categorias únicas
                        const categories = Array.from(new Set(allSystems.map(s => s.category)));

                        const handleToggleSystem = (sys: SystemItem) => {
                          const exists = currentAccesses.some(a => a.system_id === sys.id);
                          let updated: EmployeeSystemAccess[];

                          if (exists) {
                            // Remover acesso
                            updated = currentAccesses.filter(a => a.system_id !== sys.id);
                          } else {
                            // Adicionar novo acesso
                            const newAccess: EmployeeSystemAccess = {
                              system_id: sys.id,
                              system_name: sys.name,
                              category: sys.category,
                              access_level: sys.default_level || 'Operacional',
                              origin: sys.origin,
                              companies: profile.company ? [profile.company] : ['Mar Brasil'],
                              company: profile.company || 'Mar Brasil',
                              user_identifier: profile.email_professional || profile.email || '',
                              granted_at: new Date().toISOString().split('T')[0],
                              is_active: true
                            };
                            updated = [...currentAccesses, newAccess];
                          }

                          handleChange('system_accesses' as any, updated as any);
                        };

                        const handleUpdateAccess = (sysId: string, patch: Partial<EmployeeSystemAccess>) => {
                          const updated = currentAccesses.map(a => {
                            if (a.system_id === sysId) {
                              return { ...a, ...patch };
                            }
                            return a;
                          });
                          handleChange('system_accesses' as any, updated as any);
                        };

                        const handleToggleCompany = (sysId: string, companyName: string) => {
                          const access = currentAccesses.find(a => a.system_id === sysId);
                          if (!access) return;

                          const currentCompanies = access.companies || (access.company ? [access.company] : []);
                          let newCompanies: string[];

                          if (currentCompanies.includes(companyName)) {
                            newCompanies = currentCompanies.filter(c => c !== companyName);
                          } else {
                            newCompanies = [...currentCompanies, companyName];
                          }

                          handleUpdateAccess(sysId, {
                            companies: newCompanies,
                            company: newCompanies[0] || ''
                          });
                        };

                        return (
                          <div className="space-y-6">
                            {categories.map(cat => {
                              const systemsInCat = allSystems.filter(s => s.category === cat);
                              if (systemsInCat.length === 0) return null;

                              return (
                                <div key={cat} className="space-y-3">
                                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                      <span className="w-2 h-2 rounded-full bg-indigo-600" />
                                      {cat}
                                    </h4>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">
                                      {systemsInCat.filter(s => currentAccesses.some(a => a.system_id === s.id)).length} de {systemsInCat.length} Ativos
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                    {systemsInCat.map(sys => {
                                      const access = currentAccesses.find(a => a.system_id === sys.id);
                                      const isGranted = !!access;
                                      const assignedCompanies = access?.companies || (access?.company ? [access.company] : []);

                                      return (
                                        <div
                                          key={sys.id}
                                          className={`p-4 rounded-3xl border transition-all ${
                                            isGranted
                                              ? 'bg-white border-indigo-400 ring-2 ring-indigo-100 shadow-sm'
                                              : 'bg-white border-slate-200 opacity-75 hover:opacity-100 hover:border-slate-300'
                                          }`}
                                        >
                                          <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                              <input
                                                type="checkbox"
                                                id={`sys-${sys.id}`}
                                                checked={isGranted}
                                                onChange={() => handleToggleSystem(sys)}
                                                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer shrink-0"
                                              />

                                              {/* Logotipo / Ícone do App */}
                                              <SystemAppIcon systemName={sys.name} category={sys.category} size="md" />

                                              <div className="min-w-0 flex-1">
                                                <label
                                                  htmlFor={`sys-${sys.id}`}
                                                  className="text-xs font-black uppercase text-slate-900 truncate block cursor-pointer tracking-tight"
                                                >
                                                  {sys.name}
                                                </label>
                                                <p className="text-[10px] text-slate-400 font-semibold truncate">
                                                  {sys.origin === 'interno' ? 'Interno' : 'Contrato Externo'}
                                                </p>
                                              </div>
                                            </div>

                                            {isGranted && (
                                              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                                ✓ Concedido
                                              </span>
                                            )}
                                          </div>

                                          {/* Campos de configuração quando concedido */}
                                          {isGranted && access && (
                                            <div className="mt-3.5 pt-3 border-t border-slate-100 space-y-3 animate-in fade-in">
                                              {/* 1. Seleção de Empresas do Grupo */}
                                              <div>
                                                <label className="text-[9px] font-black uppercase tracking-wider text-slate-500 block mb-1">
                                                  Empresas do Grupo com Acesso:
                                                </label>
                                                <div className="flex flex-wrap gap-1.5">
                                                  {GRUPO_EMPRESAS.map(empresa => {
                                                    const isChecked = assignedCompanies.includes(empresa);
                                                    return (
                                                      <button
                                                        type="button"
                                                        key={empresa}
                                                        onClick={() => handleToggleCompany(sys.id, empresa)}
                                                        className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border transition-all ${
                                                          isChecked
                                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs scale-[1.02]'
                                                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                                        }`}
                                                      >
                                                        {empresa}
                                                      </button>
                                                    );
                                                  })}
                                                </div>
                                              </div>

                                              {/* 2. Nível e Login */}
                                              <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                  <label className="text-[9px] font-black uppercase text-slate-500 block mb-0.5">
                                                    Nível de Acesso
                                                  </label>
                                                  <select
                                                    value={access.access_level || 'Operacional'}
                                                    onChange={(e) => handleUpdateAccess(sys.id, { access_level: e.target.value as any })}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:bg-white"
                                                  >
                                                    <option value="Operacional">Operacional</option>
                                                    <option value="Tático">Tático</option>
                                                    <option value="Estratégico">Estratégico</option>
                                                  </select>
                                                </div>

                                                <div>
                                                  <label className="text-[9px] font-black uppercase text-slate-500 block mb-0.5">
                                                    Login / Usuário
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={access.user_identifier || ''}
                                                    onChange={(e) => handleUpdateAccess(sys.id, { user_identifier: e.target.value })}
                                                    placeholder="Login ou e-mail"
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:bg-white"
                                                  />
                                                </div>
                                              </div>

                                              {/* 3. Observações */}
                                              <div>
                                                <input
                                                  type="text"
                                                  value={access.notes || ''}
                                                  onChange={(e) => handleUpdateAccess(sys.id, { notes: e.target.value })}
                                                  placeholder="Observações (ex: token físico nº 4, 2FA no celular institucional...)"
                                                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-[11px] text-slate-600 focus:bg-white"
                                                />
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}

                            {/* Botão de Salvar no Rodapé da Aba */}
                            <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
                              <span className="text-xs text-slate-400 font-semibold">
                                {currentAccesses.length} sistemas vinculados a este integrante
                              </span>
                              <button
                                type="button"
                                onClick={handleSave}
                                disabled={isSaving}
                                className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider rounded-xl flex items-center gap-2 shadow-md transition-all disabled:opacity-50"
                              >
                                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                                <span>{isSaving ? 'Salvando...' : 'Salvar Acessos e Sistemas'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </motion.div>
                  )}

                  {/* ─── ABA BPR & METAS (AVALIAÇÃO MENSAL E HISTÓRICO DE CICLOS) ─── */}
                  {activeTab === 'bpr' && (
                    <motion.div
                      key="tab-bpr"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="space-y-6"
                    >
                      {/* Header da Aba & Seletor de Ano */}
                      <div className="bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 text-white rounded-3xl p-5 border border-amber-800/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                            <Coins size={22} />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                                Entregáveis Mensais &amp; Elegibilidade de BPR
                              </h4>
                              <span className="bg-amber-500/30 text-amber-300 text-[10px] font-black px-2.5 py-0.5 rounded-full border border-amber-400/30">
                                Ano {bprYear}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300 mt-0.5">
                              Insira o percentual de atingimento mensal (0 a 100%). O sistema calcula a média do ciclo e aplica o fator de bônus automaticamente.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                          {/* Seletor de Ano */}
                          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                            {[2024, 2025, 2026, 2027].map(yr => (
                              <button
                                key={yr}
                                type="button"
                                onClick={() => setBprYear(yr)}
                                className={`px-2.5 py-1 text-xs font-black rounded-lg transition-all ${
                                  bprYear === yr ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                {yr}
                              </button>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={handleSave}
                            disabled={isSaving}
                            className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider rounded-xl flex items-center gap-2 shadow-lg shadow-amber-900/20 transition-all flex-1 sm:flex-none justify-center disabled:opacity-50"
                          >
                            {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                            <span>{isSaving ? 'Salvando...' : 'Salvar Entregáveis'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Regras do BPR Banner */}
                      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="flex items-center gap-2.5 bg-slate-950/60 p-2.5 rounded-xl border border-emerald-900/30">
                          <span className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-black text-xs">100%</span>
                          <div>
                            <strong className="text-emerald-400 block text-[11px]">Média = 100%</strong>
                            <span className="text-[10px] text-slate-400">Recebe 100% do bônus rateado</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 bg-slate-950/60 p-2.5 rounded-xl border border-amber-900/30">
                          <span className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-black text-xs">75%</span>
                          <div>
                            <strong className="text-amber-400 block text-[11px]">Média ≥ 90% e &lt; 100%</strong>
                            <span className="text-[10px] text-slate-400">Recebe 75% do bônus rateado</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 bg-slate-950/60 p-2.5 rounded-xl border border-rose-900/30">
                          <span className="w-6 h-6 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center font-black text-xs">0%</span>
                          <div>
                            <strong className="text-rose-400 block text-[11px]">Média &lt; 90%</strong>
                            <span className="text-[10px] text-slate-400">Sem direito ao bônus no ciclo</span>
                          </div>
                        </div>
                      </div>

                      {/* Conteúdo dos Dois Ciclos Semestrais */}
                      {(() => {
                        const currentScores: Record<string, Record<string, number>> = 
                          profile.bpr_monthly_scores || (profile.metadata as any)?.bpr_monthly_scores || {};
                        const yearScores = currentScores[String(bprYear)] || {};

                        const currentProofs: Record<string, Record<string, string>> = 
                          profile.bpr_monthly_proofs || (profile.metadata as any)?.bpr_monthly_proofs || {};
                        const yearProofs = currentProofs[String(bprYear)] || {};

                        const handleMonthChange = (monthKey: string, value: number) => {
                          const val = Math.max(0, Math.min(100, isNaN(value) ? 0 : value));
                          const updatedYear = { ...yearScores, [monthKey]: val };
                          const updatedAll = { ...currentScores, [String(bprYear)]: updatedYear };
                          
                          handleChange('bpr_monthly_scores' as any, updatedAll as any);
                          
                          // Salvar também no metadata para total compatibilidade
                          const prevMeta = profile.metadata || {};
                          handleChange('metadata' as any, { ...prevMeta, bpr_monthly_scores: updatedAll } as any);
                        };

                        const handleProofLinkChange = (monthKey: string, url: string) => {
                          const updatedYearProofs = { ...yearProofs, [monthKey]: url };
                          const updatedAllProofs = { ...currentProofs, [String(bprYear)]: updatedYearProofs };
                          
                          handleChange('bpr_monthly_proofs' as any, updatedAllProofs as any);
                          const prevMeta = profile.metadata || {};
                          handleChange('metadata' as any, { ...prevMeta, bpr_monthly_proofs: updatedAllProofs } as any);
                        };

                        const handleSetCycleBatch = (months: string[], value: number) => {
                          const updatedYear = { ...yearScores };
                          months.forEach(m => { updatedYear[m] = value; });
                          const updatedAll = { ...currentScores, [String(bprYear)]: updatedYear };
                          
                          handleChange('bpr_monthly_scores' as any, updatedAll as any);
                          const prevMeta = profile.metadata || {};
                          handleChange('metadata' as any, { ...prevMeta, bpr_monthly_scores: updatedAll } as any);
                        };

                        // Ciclo 1 (C1): 1º Semestre (Jan a Jun - Pago até Setembro)
                        const c1Months = [
                          { key: '01', label: 'Janeiro' },
                          { key: '02', label: 'Fevereiro' },
                          { key: '03', label: 'Março' },
                          { key: '04', label: 'Abril' },
                          { key: '05', label: 'Maio' },
                          { key: '06', label: 'Junho' }
                        ];

                        const hasC1Recorded = c1Months.some(m => yearScores[m.key] !== undefined && yearScores[m.key] !== null);
                        const c1Values = c1Months.map(m => (yearScores[m.key] !== undefined && yearScores[m.key] !== null && !isNaN(Number(yearScores[m.key]))) ? Number(yearScores[m.key]) : 100);
                        const c1Average = hasC1Recorded
                          ? c1Values.reduce((a, b) => a + Number(b), 0) / 6
                          : null;

                        // Ciclo 2 (C2): 2º Semestre (Jul a Dez - Pago até Março)
                        const c2Months = [
                          { key: '07', label: 'Julho' },
                          { key: '08', label: 'Agosto' },
                          { key: '09', label: 'Setembro' },
                          { key: '10', label: 'Outubro' },
                          { key: '11', label: 'Novembro' },
                          { key: '12', label: 'Dezembro' }
                        ];

                        const hasC2Recorded = c2Months.some(m => yearScores[m.key] !== undefined && yearScores[m.key] !== null);
                        const c2Values = c2Months.map(m => (yearScores[m.key] !== undefined && yearScores[m.key] !== null && !isNaN(Number(yearScores[m.key]))) ? Number(yearScores[m.key]) : 100);
                        const c2Average = hasC2Recorded
                          ? c2Values.reduce((a, b) => a + Number(b), 0) / 6
                          : null;

                        const getBadge = (avg: number | null) => {
                          if (avg === null) {
                            return (
                              <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-400 text-xs font-bold border border-slate-700">
                                Sem notas cadastradas (Padrão 100%)
                              </span>
                            );
                          }
                          if (avg >= 100) {
                            return (
                              <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-black border border-emerald-500/40 flex items-center gap-1">
                                <CheckCircle2 size={13} /> 100% do Bônus (Meta 100%)
                              </span>
                            );
                          }
                          if (avg >= 90) {
                            return (
                              <span className="px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-400 text-xs font-black border border-amber-500/40 flex items-center gap-1">
                                ⚡ 75% do Bônus (Meta {avg.toFixed(1)}%)
                              </span>
                            );
                          }
                          return (
                            <span className="px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-400 text-xs font-black border border-rose-500/40 flex items-center gap-1">
                              ✕ 0% — Inelegível (Meta {avg.toFixed(1)}% &lt; 90%)
                            </span>
                          );
                        };

                        return (
                          <div className="space-y-6">
                            {/* CICLO 1 (C1) — 1º SEMESTRE (JAN A JUN) */}
                            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
                              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h5 className="text-sm font-black text-white uppercase tracking-wider">
                                      Ciclo 1 (C1) — 1º Semestre (01/01 a 30/06)
                                    </h5>
                                    <span className="text-[10px] font-bold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-md">
                                      Pagamento até Setembro
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-400 mt-0.5">
                                    Média do semestre: <strong className="text-white font-mono">{c1Average !== null ? `${c1Average.toFixed(1)}%` : '—'}</strong>
                                  </p>
                                </div>

                                <div className="flex items-center gap-2">
                                  {getBadge(c1Average)}
                                  <button
                                    type="button"
                                    onClick={() => handleSetCycleBatch(c1Months.map(m => m.key), 100)}
                                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300 rounded-lg transition-all"
                                    title="Preencher 100% em todos os meses do 1º Semestre"
                                  >
                                    Set 100%
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                {c1Months.map(m => {
                                  const val = yearScores[m.key] !== undefined ? yearScores[m.key] : 100;
                                  const proofVal = yearProofs[m.key] || '';
                                  const compKey = `${bprYear}-${m.key}`;
                                  const monthCost = (costs || []).find(c => c.competencia && c.competencia.startsWith(compKey));
                                  const monthGlosaVal = monthCost ? (Number(monthCost.valor_glosa_base || 0) + Number(monthCost.valor_glosa_bonus || 0) + Number((monthCost as any).glosa || (monthCost as any).desconto_glosa || 0)) : 0;
                                  return (
                                    <div key={m.key} className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 space-y-2">
                                      <div className="flex justify-between items-center text-xs">
                                        <span className="font-bold text-slate-300">{m.label}</span>
                                        <span className={`font-mono font-black ${
                                          val >= 100 ? 'text-emerald-400' : val >= 90 ? 'text-amber-400' : 'text-rose-400'
                                        }`}>
                                          {val}%
                                        </span>
                                      </div>

                                      {monthGlosaVal > 0 && (
                                        <div className="flex items-center gap-1 text-[9px] font-black text-rose-400 bg-rose-950/60 border border-rose-800/60 px-1.5 py-0.5 rounded-md">
                                          <AlertCircle size={9} />
                                          <span>Glosa: {formatCurrency(monthGlosaVal)}</span>
                                        </div>
                                      )}

                                      <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        value={val}
                                        onChange={e => handleMonthChange(m.key, parseInt(e.target.value) || 0)}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-1 text-right text-xs font-black text-white font-mono outline-none focus:border-amber-500"
                                      />

                                      <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        value={val}
                                        onChange={e => handleMonthChange(m.key, parseInt(e.target.value) || 0)}
                                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                      />

                                      {/* Campo para Link de Comprovação / Auditoria */}
                                      <div className="pt-1.5 border-t border-slate-800/80">
                                        <div className="flex items-center gap-1">
                                          <input
                                            type="url"
                                            placeholder="Link comprovação..."
                                            value={proofVal}
                                            onChange={e => handleProofLinkChange(m.key, e.target.value)}
                                            className="w-full bg-slate-900 border border-slate-700/80 rounded-lg px-2 py-1 text-[10px] text-slate-300 placeholder-slate-500 outline-none focus:border-amber-400 font-mono"
                                            title="URL da comprovação da avaliação mensal para auditoria"
                                          />
                                          {proofVal && (
                                            <a
                                              href={proofVal}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="p-1 bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-400 rounded-lg transition-colors shrink-0"
                                              title="Abrir link da comprovação em nova aba"
                                            >
                                              <ExternalLink size={11} />
                                            </a>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* CICLO 2 (C2) — 2º SEMESTRE (JUL A DEZ) */}
                            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
                              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h5 className="text-sm font-black text-white uppercase tracking-wider">
                                      Ciclo 2 (C2) — 2º Semestre (01/07 a 31/12)
                                    </h5>
                                    <span className="text-[10px] font-bold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-md">
                                      Pagamento até Março (ano seguinte)
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-400 mt-0.5">
                                    Média do semestre: <strong className="text-white font-mono">{c2Average !== null ? `${c2Average.toFixed(1)}%` : '—'}</strong>
                                  </p>
                                </div>

                                <div className="flex items-center gap-2">
                                  {getBadge(c2Average)}
                                  <button
                                    type="button"
                                    onClick={() => handleSetCycleBatch(c2Months.map(m => m.key), 100)}
                                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300 rounded-lg transition-all"
                                    title="Preencher 100% em todos os meses do 2º Semestre"
                                  >
                                    Set 100%
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                {c2Months.map(m => {
                                  const val = yearScores[m.key] !== undefined ? yearScores[m.key] : 100;
                                  const proofVal = yearProofs[m.key] || '';
                                  const compKey = `${bprYear}-${m.key}`;
                                  const monthCost = (costs || []).find(c => c.competencia && c.competencia.startsWith(compKey));
                                  const monthGlosaVal = monthCost ? (Number(monthCost.valor_glosa_base || 0) + Number(monthCost.valor_glosa_bonus || 0) + Number((monthCost as any).glosa || (monthCost as any).desconto_glosa || 0)) : 0;
                                  return (
                                    <div key={m.key} className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 space-y-2">
                                      <div className="flex justify-between items-center text-xs">
                                        <span className="font-bold text-slate-300">{m.label}</span>
                                        <span className={`font-mono font-black ${
                                          val >= 100 ? 'text-emerald-400' : val >= 90 ? 'text-amber-400' : 'text-rose-400'
                                        }`}>
                                          {val}%
                                        </span>
                                      </div>

                                      {monthGlosaVal > 0 && (
                                        <div className="flex items-center gap-1 text-[9px] font-black text-rose-400 bg-rose-950/60 border border-rose-800/60 px-1.5 py-0.5 rounded-md">
                                          <AlertCircle size={9} />
                                          <span>Glosa: {formatCurrency(monthGlosaVal)}</span>
                                        </div>
                                      )}

                                      <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        value={val}
                                        onChange={e => handleMonthChange(m.key, parseInt(e.target.value) || 0)}
                                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-1 text-right text-xs font-black text-white font-mono outline-none focus:border-amber-500"
                                      />

                                      <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        value={val}
                                        onChange={e => handleMonthChange(m.key, parseInt(e.target.value) || 0)}
                                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                                      />

                                      {/* Campo para Link de Comprovação / Auditoria */}
                                      <div className="pt-1.5 border-t border-slate-800/80">
                                        <div className="flex items-center gap-1">
                                          <input
                                            type="url"
                                            placeholder="Link comprovação..."
                                            value={proofVal}
                                            onChange={e => handleProofLinkChange(m.key, e.target.value)}
                                            className="w-full bg-slate-900 border border-slate-700/80 rounded-lg px-2 py-1 text-[10px] text-slate-300 placeholder-slate-500 outline-none focus:border-amber-400 font-mono"
                                            title="URL da comprovação da avaliação mensal para auditoria"
                                          />
                                          {proofVal && (
                                            <a
                                              href={proofVal}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="p-1 bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-400 rounded-lg transition-colors shrink-0"
                                              title="Abrir link da comprovação em nova aba"
                                            >
                                              <ExternalLink size={11} />
                                            </a>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Rodapé de Ações */}
                            <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
                              <span className="text-xs text-slate-400 font-semibold">
                                Os entregáveis mensais e links comprobatórios recalculam e auditam o bônus no Cockpit do BPR.
                              </span>
                              <button
                                type="button"
                                onClick={handleSave}
                                disabled={isSaving}
                                className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider rounded-xl flex items-center gap-2 shadow-md transition-all disabled:opacity-50"
                              >
                                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                                <span>{isSaving ? 'Salvando...' : 'Salvar Entregáveis do BPR'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </motion.div>
                  )}
               </div>
            )}
          </div>
          </motion.div>
        </div>
      )}

      {/* Modal de Offboarding */}
      {isOffboardingOpen && (
        <OffboardingChecklistModal
          isOpen={isOffboardingOpen}
          onClose={() => setIsOffboardingOpen(false)}
          employee={profile as Employee}
          onRevokeAccesses={(empId, revokedSysIds) => {
            const currentAccesses: EmployeeSystemAccess[] = profile.system_accesses || (profile.metadata as any)?.system_accesses || [];
            const updated = currentAccesses.map(a => {
              if (revokedSysIds.includes(a.system_id)) {
                return { ...a, is_active: false, revoked_at: new Date().toISOString().split('T')[0] };
              }
              return a;
            });
            handleChange('system_accesses' as any, updated as any);
          }}
        />
      )}

      {/* Dynamic Inline cost editor modal */}
      {editingCost && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-xl w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-emerald-600 p-4 text-white flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm">{editingCost?.id ? 'Ajustar Lançamento de Custo' : 'Novo Lançamento de Custo'}</h4>
                <p className="text-[10px] text-emerald-100 uppercase mt-0.5">{editingCost?.id ? 'Correção rápida de inconsistência' : 'Adicionar custo histórico ou atual'}</p>
              </div>
              <div className="flex items-center gap-3">
                {editingCostType === 'CLT' && (
                  <label className={`flex items-center gap-1 px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer select-none ${isParsingPayroll ? 'opacity-50 pointer-events-none' : ''}`}>
                    {isParsingPayroll ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                    <span>Importar Holerite (PDF)</span>
                    <input
                      type="file"
                      className="hidden"
                      accept=".pdf"
                      onChange={handleParsePayrollPDF}
                      disabled={isParsingPayroll}
                    />
                  </label>
                )}
                <button onClick={() => setEditingCost(null)} className="text-white/80 hover:text-white transition-opacity">
                  <X size={18} />
                </button>
              </div>
            </div>
            
            <div className="p-5 space-y-4">
              {saveCostError && (
                <div className="p-3 bg-red-50 text-red-700 text-xs rounded-xl border border-red-200 leading-relaxed font-semibold">
                  {saveCostError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Competência Mensal</label>
                  <input 
                    type="month" 
                    value={editingCostCompetencia ? editingCostCompetencia.slice(0, 7) : ''} 
                    onChange={e => setEditingCostCompetencia(e.target.value ? `${e.target.value}-01` : '')} 
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-700 dark:text-slate-300 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                  />
                </div>

                <div>
                  <label className={labelClass}>Regime / Tipo de Vínculo</label>
                  <select 
                    value={editingCostType} 
                    onChange={e => setEditingCostType(e.target.value as 'CLT' | 'MEI')} 
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-700 dark:text-slate-300 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                  >
                    <option value="CLT">CLT</option>
                    <option value="MEI">MEI / PJ</option>
                  </select>
                </div>
              </div>

              {/* Condicional de Layout: CLT vs MEI/PJ */}
              {editingCostType === 'CLT' ? (
                /* Formulário Expandido para CLT */
                <div className="space-y-4 max-h-[350px] overflow-y-auto pr-1">
                  {/* Proventos */}
                  <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
                    <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block border-b pb-1">Proventos (Vencimentos)</span>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Valor Contrato</label>
                        <input
                          type="number"
                          value={editingCostFixo}
                          onChange={e => setEditingCostFixo(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Total Proventos (Bruto)</label>
                        <input
                          type="number"
                          value={editingCostHolerite}
                          onChange={e => setEditingCostHolerite(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Horas Extras</label>
                        <input
                          type="number"
                          value={editingCostHoraExtra}
                          onChange={e => setEditingCostHoraExtra(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Adicional Noturno</label>
                        <input
                          type="number"
                          value={editingCostAdicionalNot}
                          onChange={e => setEditingCostAdicionalNot(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Férias</label>
                        <input
                          type="number"
                          value={editingCostFerias}
                          onChange={e => setEditingCostFerias(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">13º Salário</label>
                        <input
                          type="number"
                          value={editingCostDecimoTerceiro}
                          onChange={e => setEditingCostDecimoTerceiro(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Comissão</label>
                        <input
                          type="number"
                          value={editingCostComissao}
                          onChange={e => setEditingCostComissao(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Bônus / Variável</label>
                        <input
                          type="number"
                          value={editingCostBonus}
                          onChange={e => setEditingCostBonus(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Incentivos</label>
                        <input
                          type="number"
                          value={editingCostIncentivos}
                          onChange={e => setEditingCostIncentivos(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Adiantamento</label>
                        <input
                          type="number"
                          value={editingCostAdiantamento}
                          onChange={e => setEditingCostAdiantamento(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Rescisão</label>
                        <input
                          type="number"
                          value={editingCostRescisao}
                          onChange={e => setEditingCostRescisao(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Benefícios */}
                  <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
                    <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block border-b pb-1">Benefícios</span>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Vale Refeição</label>
                        <input
                          type="number"
                          value={editingCostVR}
                          onChange={e => setEditingCostVR(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Vale Transporte</label>
                        <input
                          type="number"
                          value={editingCostVT}
                          onChange={e => setEditingCostVT(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Cesta Alimentação</label>
                        <input
                          type="number"
                          value={editingCostCesta}
                          onChange={e => setEditingCostCesta(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Ajuda Custo / Conect.</label>
                        <input
                          type="number"
                          value={editingCostConectividade}
                          onChange={e => setEditingCostConectividade(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Banco de horas */}
                  <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
                    <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block border-b pb-1">Banco de Horas</span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Saldo Banco Horas (Decimal)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={editingCostBancoHoras}
                          onChange={e => setEditingCostBancoHoras(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 font-bold tabular-nums"
                          placeholder="Ex: 10.5 ou -3.2"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Descontos e Deduções */}
                  <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3 bg-red-50/10 dark:bg-red-950/10 border-red-150/40 dark:border-red-900/20 space-y-3">
                    <span className="text-[10px] font-black text-red-500 dark:text-red-400 uppercase tracking-wider block border-b pb-1">Descontos e Glosas</span>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Descontos Holerite</label>
                        <input
                          type="number"
                          value={editingCostDescontos}
                          onChange={e => setEditingCostDescontos(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Faltas / Atrasos</label>
                        <input
                          type="number"
                          value={editingCostFaltas}
                          onChange={e => setEditingCostFaltas(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      {editingCostType === 'CLT' && (
                        <div>
                          <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Dias de Falta (Qtd)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={editingCostDiasFaltas}
                            onChange={e => setEditingCostDiasFaltas(parseFloat(e.target.value) || 0)}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                            placeholder="0.0"
                          />
                        </div>
                      )}
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Empréstimo Consignado</label>
                        <input
                          type="number"
                          value={editingCostConsignado}
                          onChange={e => setEditingCostConsignado(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Glosa Base</label>
                        <input
                          type="number"
                          value={editingCostGlosaBase}
                          onChange={e => setEditingCostGlosaBase(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Glosa Bônus</label>
                        <input
                          type="number"
                          value={editingCostGlosaBonus}
                          onChange={e => setEditingCostGlosaBonus(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Deduções</label>
                        <input
                          type="number"
                          value={editingCostDeducoes}
                          onChange={e => setEditingCostDeducoes(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 text-right outline-none focus:ring-1 focus:ring-red-500 font-bold tabular-nums"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Valores Adicionais */}
                  <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3 bg-indigo-50/10 dark:bg-indigo-950/10 border-indigo-150/40 dark:border-indigo-900/20 space-y-3">
                    <div className="flex justify-between items-center border-b border-indigo-100/30 pb-1">
                      <span className="text-[10px] font-black text-indigo-650 dark:text-indigo-400 uppercase tracking-wider block">Valores Adicionais</span>
                      <span className="text-[8px] text-slate-400 font-bold uppercase">(Positivos somam, negativos descontam)</span>
                    </div>

                    {/* Lista de Verbas Adicionadas */}
                    {editingCostVerbasAdicionais.length > 0 && (
                      <div className="space-y-1.5 max-h-[120px] overflow-y-auto pr-1">
                        {editingCostVerbasAdicionais.map((v, idx) => (
                          <div key={idx} className="flex justify-between items-center bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-lg p-2 shadow-sm text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-700 dark:text-slate-300">{v.name}</span>
                              <span className={`text-[9px] px-1.5 py-0.5 rounded font-black uppercase ${
                                v.value >= 0 
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' 
                                  : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                              }`}>
                                {v.value >= 0 ? 'Ganho' : 'Desconto'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`font-black tabular-nums ${v.value >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-650 dark:text-red-400'}`}>
                                {v.value >= 0 ? '+' : ''}{formatCurrency(v.value)}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCostVerbasAdicionais(prev => prev.filter((_, i) => i !== idx));
                                }}
                                className="text-slate-400 hover:text-red-500 transition-colors p-1"
                                title="Excluir verba"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Controles para Adicionar Nova Verba */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end pt-1 bg-slate-50/50 dark:bg-slate-900/40 p-2.5 rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                      <div className="relative text-left">
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Nome da Verba</label>
                        <input
                          type="text"
                          value={newVerbaName}
                          onChange={e => setNewVerbaName(e.target.value)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-200"
                          placeholder="Ex: Prêmio Especial, Reembolso"
                          list="verbas-sugestoes"
                        />
                        <datalist id="verbas-sugestoes">
                          <option value="Prêmio Extra" />
                          <option value="Reembolso Viagem" />
                          <option value="Reembolso KM" />
                          <option value="Abono Pecuniário" />
                          <option value="Ajuda de Custo Extra" />
                          <option value="Multa FGTS Rescisório" />
                          <option value="Seguro de Vida Coletivo" />
                          <option value="Plano de Saúde Coparticipação" />
                          <option value="Desconto Coparticipação" />
                          <option value="Ajuste de Folha" />
                        </datalist>
                      </div>

                      <div className="text-left">
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Valor (R$)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={newVerbaValue === 0 ? '' : newVerbaValue}
                          onChange={e => setNewVerbaValue(parseFloat(e.target.value) || 0)}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500 text-right font-bold tabular-nums text-slate-850 dark:text-slate-250"
                          placeholder="0.00 (Ex: -150 para desc)"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (!newVerbaName.trim()) {
                            alert('Informe o nome da verba.');
                            return;
                          }
                          if (newVerbaValue === 0) {
                            alert('Informe um valor diferente de zero.');
                            return;
                          }
                          setEditingCostVerbasAdicionais(prev => [
                            ...prev,
                            { name: newVerbaName.trim(), value: newVerbaValue }
                          ]);
                          setNewVerbaName('');
                          setNewVerbaValue(0);
                        }}
                        className="w-full bg-indigo-600 hover:bg-indigo-700 text-white rounded px-2.5 py-1.5 text-xs font-bold transition-all flex items-center justify-center gap-1 shadow-sm active:scale-98"
                      >
                        <Plus size={13} /> Adicionar Verba
                      </button>
                    </div>
                  </div>

                  {/* Observações */}
                  <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-900/30">
                    <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Observações</label>
                    <textarea
                      value={editingCostObservacao}
                      onChange={e => setEditingCostObservacao(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-750 dark:text-slate-350 outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 transition-all resize-none"
                      rows={2}
                      placeholder="Alguma nota sobre a folha ou desconto..."
                    />
                  </div>
                </div>
              ) : (
                /* Tabela de verbas clássica MEI/PJ */
                <>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Detalhamento de Valores</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCostFixo(profile?.remuneration_fixed || profile?.remuneration || 0);
                          setEditingCostBonus(profile?.remuneration_bonus || 0);
                          setEditingCostComissao(profile?.remuneration_commission || 0);
                          setEditingCostIncentivos(profile?.remuneration_incentives || 0);
                          setEditingCostConectividade(profile?.remuneration_connectivity || 0);
                        }}
                        className="px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-400 rounded-lg text-[10px] font-black uppercase transition-colors flex items-center gap-1.5 shadow-sm active:scale-95 transform"
                      >
                        <Copy size={12} /> Copiar do Contrato (Repetir Tudo)
                      </button>
                    </div>

                    <div className="border border-slate-150 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-50/50 dark:bg-slate-900/30">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                            <th className="p-2.5">Item</th>
                            <th className="p-2.5 text-right">Previsto</th>
                            <th className="p-2.5 text-center" style={{ width: '130px' }}>Pago (Real)</th>
                            <th className="p-2.5 text-right">Diferença</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-850">
                          {/* Fixo */}
                          <tr>
                            <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">Valor Contrato</td>
                            <td className="p-2.5 text-right font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatCurrency(profile?.remuneration_fixed || profile?.remuneration || 0)}
                            </td>
                            <td className="p-1.5 text-center">
                              <input 
                                type="number"
                                value={editingCostFixo}
                                onChange={e => setEditingCostFixo(parseFloat(e.target.value) || 0)}
                                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs text-slate-800 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 font-bold tabular-nums"
                                placeholder="0.00"
                              />
                            </td>
                            <td className={`p-2.5 text-right font-extrabold tabular-nums ${
                              (editingCostFixo - (profile?.remuneration_fixed || profile?.remuneration || 0)) > 0.01 ? 'text-emerald-600 dark:text-emerald-400' :
                              (editingCostFixo - (profile?.remuneration_fixed || profile?.remuneration || 0)) < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {(() => {
                                const diff = editingCostFixo - (profile?.remuneration_fixed || profile?.remuneration || 0);
                                return `${diff > 0.01 ? '+' : ''}${formatCurrency(diff)}`;
                              })()}
                            </td>
                          </tr>

                          {/* Bônus */}
                          <tr>
                            <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">Bônus</td>
                            <td className="p-2.5 text-right font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatCurrency(profile?.remuneration_bonus || 0)}
                            </td>
                            <td className="p-1.5 text-center">
                              <input 
                                type="number"
                                value={editingCostBonus}
                                onChange={e => setEditingCostBonus(parseFloat(e.target.value) || 0)}
                                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs text-slate-800 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 font-bold tabular-nums"
                                placeholder="0.00"
                              />
                            </td>
                            <td className={`p-2.5 text-right font-extrabold tabular-nums ${
                              (editingCostBonus - (profile?.remuneration_bonus || 0)) > 0.01 ? 'text-emerald-600 dark:text-emerald-400' :
                              (editingCostBonus - (profile?.remuneration_bonus || 0)) < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {(() => {
                                const diff = editingCostBonus - (profile?.remuneration_bonus || 0);
                                return `${diff > 0.01 ? '+' : ''}${formatCurrency(diff)}`;
                              })()}
                            </td>
                          </tr>

                          {/* Comissão */}
                          <tr>
                            <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">Comissão</td>
                            <td className="p-2.5 text-right font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatCurrency(profile?.remuneration_commission || 0)}
                            </td>
                            <td className="p-1.5 text-center">
                              <input 
                                type="number"
                                value={editingCostComissao}
                                onChange={e => setEditingCostComissao(parseFloat(e.target.value) || 0)}
                                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs text-slate-800 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 font-bold tabular-nums"
                                placeholder="0.00"
                              />
                            </td>
                            <td className={`p-2.5 text-right font-extrabold tabular-nums ${
                              (editingCostComissao - (profile?.remuneration_commission || 0)) > 0.01 ? 'text-emerald-600 dark:text-emerald-400' :
                              (editingCostComissao - (profile?.remuneration_commission || 0)) < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {(() => {
                                const diff = editingCostComissao - (profile?.remuneration_commission || 0);
                                return `${diff > 0.01 ? '+' : ''}${formatCurrency(diff)}`;
                              })()}
                            </td>
                          </tr>

                          {/* Incentivos */}
                          <tr>
                            <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">Incentivos</td>
                            <td className="p-2.5 text-right font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatCurrency(profile?.remuneration_incentives || 0)}
                            </td>
                            <td className="p-1.5 text-center">
                              <input 
                                type="number"
                                value={editingCostIncentivos}
                                onChange={e => setEditingCostIncentivos(parseFloat(e.target.value) || 0)}
                                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs text-slate-800 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 font-bold tabular-nums"
                                placeholder="0.00"
                              />
                            </td>
                            <td className={`p-2.5 text-right font-extrabold tabular-nums ${
                              (editingCostIncentivos - (profile?.remuneration_incentives || 0)) > 0.01 ? 'text-emerald-600 dark:text-emerald-400' :
                              (editingCostIncentivos - (profile?.remuneration_incentives || 0)) < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {(() => {
                                const diff = editingCostIncentivos - (profile?.remuneration_incentives || 0);
                                return `${diff > 0.01 ? '+' : ''}${formatCurrency(diff)}`;
                              })()}
                            </td>
                          </tr>

                          {/* Conectividade */}
                          <tr>
                            <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">Conectividade</td>
                            <td className="p-2.5 text-right font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatCurrency(profile?.remuneration_connectivity || 0)}
                            </td>
                            <td className="p-1.5 text-center">
                              <input 
                                type="number"
                                value={editingCostConectividade}
                                onChange={e => setEditingCostConectividade(parseFloat(e.target.value) || 0)}
                                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded px-2 py-1 text-xs text-slate-850 dark:text-slate-200 text-right outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 font-bold tabular-nums"
                                placeholder="0.00"
                              />
                            </td>
                            <td className={`p-2.5 text-right font-extrabold tabular-nums ${
                              (editingCostConectividade - (profile?.remuneration_connectivity || 0)) > 0.01 ? 'text-emerald-600 dark:text-emerald-400' :
                              (editingCostConectividade - (profile?.remuneration_connectivity || 0)) < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {(() => {
                                const diff = editingCostConectividade - (profile?.remuneration_connectivity || 0);
                                return `${diff > 0.01 ? '+' : ''}${formatCurrency(diff)}`;
                              })()}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Seção de Descontos e Ajustes */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Descontos e Ajustes do Mês</span>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Glosa Base</label>
                        <input 
                          type="number" 
                          value={editingCostGlosaBase} 
                          onChange={e => setEditingCostGlosaBase(parseFloat(e.target.value) || 0)} 
                          className="w-full bg-red-50/50 dark:bg-red-950/10 border border-red-200 dark:border-red-900/30 rounded-lg px-2.5 py-1.5 text-xs text-red-700 dark:text-red-400 outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all font-semibold tabular-nums text-right"
                          placeholder="0.00"
                        />
                      </div>

                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Glosa Bônus</label>
                        <input 
                          type="number" 
                          value={editingCostGlosaBonus} 
                          onChange={e => setEditingCostGlosaBonus(parseFloat(e.target.value) || 0)} 
                          className="w-full bg-red-50/50 dark:bg-red-950/10 border border-red-200 dark:border-red-900/30 rounded-lg px-2.5 py-1.5 text-xs text-red-700 dark:text-red-400 outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all font-semibold tabular-nums text-right"
                          placeholder="0.00"
                        />
                      </div>

                      <div>
                        <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Deduções</label>
                        <input 
                          type="number" 
                          value={editingCostDeducoes} 
                          onChange={e => setEditingCostDeducoes(parseFloat(e.target.value) || 0)} 
                          className="w-full bg-red-50/50 dark:bg-red-950/10 border border-red-200 dark:border-red-900/30 rounded-lg px-2.5 py-1.5 text-xs text-red-700 dark:text-red-400 outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all font-semibold tabular-nums text-right"
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
              {/* Resumo do Total Líquido */}
              {(() => {
                const verbasAdicionaisSoma = editingCostVerbasAdicionais.reduce((sum, v) => {
                  const num = typeof v.value === 'number' ? v.value : parseFloat(String(v.value));
                  return sum + (isNaN(num) ? 0 : num);
                }, 0);

                const totalBeneficiosCLT = (editingCostVR || 0) + (editingCostVT || 0) + (editingCostCesta || 0) + (editingCostConectividade || 0);

                const previstoTotal = (profile?.remuneration_fixed || profile?.remuneration || 0) + 
                                      (profile?.remuneration_bonus || 0) + 
                                      (profile?.remuneration_commission || 0) + 
                                      (profile?.remuneration_incentives || 0) + 
                                      (profile?.remuneration_connectivity || 0);
                
                const pagoTotal = editingCostType === 'CLT'
                  ? (((editingCostFixo || 0) + (editingCostHoraExtra || 0) + (editingCostAdicionalNot || 0) + (editingCostFerias || 0) + (editingCostDecimoTerceiro || 0) + (editingCostBonus || 0) + (editingCostComissao || 0) + (editingCostIncentivos || 0) + (editingCostRescisao || 0) + totalBeneficiosCLT + verbasAdicionaisSoma) - 
                    ((editingCostDescontos || 0) + (editingCostFaltas || 0) + (editingCostConsignado || 0) + (editingCostGlosaBase || 0) + (editingCostGlosaBonus || 0) + (editingCostDeducoes || 0)))
                  : (((editingCostFixo || 0) + (editingCostBonus || 0) + (editingCostComissao || 0) + (editingCostIncentivos || 0) + (editingCostConectividade || 0) + verbasAdicionaisSoma) - 
                    ((editingCostGlosaBase || 0) + (editingCostGlosaBonus || 0) + (editingCostDeducoes || 0)));
                
                const diffTotal = pagoTotal - previstoTotal;
                
                return (
                  <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2 shadow-inner">
                    <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Resumo do Total Líquido</span>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase block">Previsto (Contrato)</span>
                        <span className="text-xs font-black text-slate-700 dark:text-slate-350 tabular-nums">{formatCurrency(previstoTotal)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase block">Pago (Real)</span>
                        <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">{formatCurrency(pagoTotal)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase block">Diferença</span>
                        <span className={`text-xs font-black tabular-nums ${
                          diffTotal > 0.01 ? 'text-emerald-600 dark:text-emerald-400' :
                          diffTotal < -0.01 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                        }`}>
                          {diffTotal > 0.01 ? '+' : ''}{formatCurrency(diffTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="flex gap-3 pt-2">
                {editingCost?.id && (
                  <button
                    onClick={() => handleDeleteCost(editingCost.id)}
                    className="px-4 py-2 border border-red-200 text-red-600 hover:bg-red-50 rounded-xl text-xs font-bold transition-all flex items-center gap-1 shadow-sm active:scale-95"
                  >
                    <Trash2 size={13} /> Excluir Custo
                  </button>
                )}
                <button
                  onClick={() => setEditingCost(null)}
                  className="ml-auto px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-50 transition-all"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSaveCost}
                  className="px-4 py-2 bg-emerald-600 text-white hover:bg-emerald-700 rounded-xl text-xs font-bold transition-all shadow-sm"
                >
                  Salvar Alterações
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DIANNA IMPORT */}
      {isDiannaImportOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-amber-50/50 dark:bg-amber-950/20">
              <div>
                <h3 className="text-sm font-bold text-amber-900 dark:text-amber-500 flex items-center gap-2">
                  <Database size={16} /> Data Lake: Planilha Dianna
                </h3>
                <p className="text-[10px] text-amber-700/70 font-bold uppercase tracking-wider mt-0.5">
                  Resultados encontrados para "{profile.name || 'Desconhecido'}"
                </p>
              </div>
              <button 
                onClick={() => setIsDiannaImportOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors p-1"
              >
                <X size={20} />
              </button>
            </div>
            
            {/* Campo de Consulta em Tempo Real */}
            <div className="p-3 bg-white dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 focus-within:border-emerald-500 transition-colors">
                <Search size={16} className="text-slate-400 shrink-0" />
                <input
                  type="text"
                  placeholder="Refinar consulta por nome completo ou mês (ex: Guilherme Oliveira)..."
                  value={diannaSearchFilter}
                  onChange={e => setDiannaSearchFilter(e.target.value)}
                  className="bg-transparent text-xs text-slate-800 dark:text-slate-200 outline-none w-full font-medium"
                />
                {diannaSearchFilter && (
                  <button 
                    onClick={() => setDiannaSearchFilter('')}
                    className="text-[10px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 uppercase px-1"
                  >
                    Limpar
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 bg-slate-50/30 dark:bg-slate-900">
              {(() => {
                const filteredDiannaList = diannaResults.filter((row: any) => {
                  if (!diannaSearchFilter.trim()) return true;
                  const fWords = diannaSearchFilter.toLowerCase().trim().split(' ').filter((w: string) => w.length > 0);
                  const nNorm = (row.nome_bruto || '').toLowerCase();
                  const cNorm = (row.competencia || '').toLowerCase();
                  return fWords.every((w: string) => nNorm.includes(w) || cNorm.includes(w));
                });

                if (filteredDiannaList.length === 0) {
                  return (
                    <div className="text-center py-10">
                      <p className="text-sm text-slate-500 font-bold">Nenhum registro localizado.</p>
                      <p className="text-xs text-slate-400 mt-1">Tente ajustar o termo no campo de consulta acima.</p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {filteredDiannaList.map((item) => {
                      const originalIdx = diannaResults.indexOf(item);
                      const isSelected = selectedDiannaRows.includes(originalIdx);
                      return (
                        <div 
                          key={originalIdx}
                          onClick={() => {
                            if (isSelected) {
                              setSelectedDiannaRows(prev => prev.filter(i => i !== originalIdx));
                            } else {
                              setSelectedDiannaRows(prev => [...prev, originalIdx]);
                            }
                          }}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center gap-4 ${
                            isSelected 
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20' 
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-slate-300'
                          }`}
                        >
                        <div className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-300 bg-white'
                        }`}>
                          {isSelected && <CheckCircle2 size={14} />}
                        </div>
                        <div className="flex-1">
                          <div className="flex justify-between items-start">
                            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                              {new Date(item.competencia + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                            </p>
                            <p className="text-sm font-extrabold text-emerald-600 tabular-nums">
                              R$ {item.valor_total?.toFixed(2).replace('.', ',')}
                            </p>
                          </div>
                          <p className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">
                            Nome na Planilha: <span className="font-bold text-slate-700">{item.nome_bruto}</span>
                          </p>
                          <p className="text-[10px] text-slate-400 uppercase mt-0.5">
                            Aba Origem: {item.sheet}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
            </div>
            
            <div className="p-5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-950 flex justify-between items-center">
              <span className="text-xs font-bold text-slate-500">
                {selectedDiannaRows.length} selecionados
              </span>
              <div className="flex gap-3">
                <button
                  onClick={() => setIsDiannaImportOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-sm font-bold hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleImportDiannaSelected}
                  disabled={selectedDiannaRows.length === 0 || isImportingDianna}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-all shadow-sm shadow-emerald-600/20 flex items-center gap-2 disabled:opacity-50"
                >
                  {isImportingDianna ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  Importar Selecionados
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isSearchExistingOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[70vh]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/50 dark:bg-slate-950/20">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Buscar Contratado Cadastrado</h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">Vincular ficha existente</p>
              </div>
              <button 
                onClick={() => setIsSearchExistingOpen(false)}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
              <input 
                type="text"
                placeholder="Pesquisar por Representante, CPF, CNPJ ou escopo..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 text-sm text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                autoFocus
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-slate-50/30 dark:bg-slate-900/10 min-h-[200px]">
              {isSearchingExisting ? (
                <div className="h-full flex items-center justify-center py-10">
                  <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
                </div>
              ) : filteredEmployees.length === 0 ? (
                <p className="text-xs text-slate-400 italic text-center py-10">Nenhum contratado encontrado.</p>
              ) : (
                filteredEmployees.map(emp => (
                  <div 
                    key={emp.id}
                    onClick={() => {
                      if (confirm(`Deseja carregar a ficha de ${emp.name}?`)) {
                        handleLoadExistingEmployee(emp.id);
                      }
                    }}
                    className="p-3 bg-white dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-xl hover:border-emerald-500/30 hover:bg-slate-50/30 cursor-pointer flex items-center gap-3 transition-all group"
                  >
                    <img 
                      src={emp.photo_url || emp.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(emp.name)}&background=e2e8f0&color=475569&bold=true`}
                      alt={emp.name}
                      className="w-8 h-8 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate group-hover:text-emerald-600 transition-colors">{emp.name}</p>
                      <div className="flex gap-2 text-[10px] text-slate-400 font-medium mt-0.5">
                        <span className="bg-slate-100 dark:bg-slate-800 px-1 py-0.2 rounded text-[9px] uppercase font-bold text-slate-500">{emp.linkType}</span>
                        {emp.job_role && <span className="truncate">{emp.job_role}</span>}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ──── MODAL DE MESCLAGEM SELETIVA DE DADOS ──── */}
      {pendingMerge && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[28px] border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-blue-600 to-indigo-700 rounded-t-[28px]">
              <div>
                <h3 className="text-base font-black text-white tracking-tight flex items-center gap-2">
                  <AlertCircle size={18} className="text-blue-200" />
                  Contratado Já Cadastrado — Revisar Mesclagem
                </h3>
                <p className="text-[11px] text-blue-200 font-medium mt-0.5">
                  Escolha quais dados devem ser atualizados na ficha. Os empréstimos nunca serão afetados.
                </p>
              </div>
              <button
                onClick={() => { setPendingMerge(null); setSelectedMergeFields({}); }}
                className="p-2 hover:bg-white/20 rounded-xl text-white/70 hover:text-white transition-all"
              >
                <X size={18} />
              </button>
            </div>

            {/* Warning Banner for older contracts */}
            {(() => {
              const existing = pendingMerge.existingProfile;
              const contractDate = pendingMerge.contractDate;
              const activeDate = existing.last_raise_date || existing.department_start_date || existing.start_date;
              const isIncomingOlder = !!(contractDate && activeDate && contractDate < activeDate);

              if (!isIncomingOlder) return null;

              return (
                <div className="mx-6 mt-4 p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-xl flex items-start gap-2.5 shadow-sm animate-in fade-in zoom-in-95 duration-200">
                  <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                      Contrato Histórico / Antigo Detectado
                    </p>
                    <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium mt-0.5">
                      Este documento possui data de assinatura/início ({new Date(contractDate + "T12:00:00").toLocaleDateString('pt-BR')}) anterior à última atualização cadastral do contratado no banco ({new Date(activeDate + "T12:00:00").toLocaleDateString('pt-BR')}).
                      Por padrão, os dados mais recentes do banco foram mantidos para evitar o retrocesso de escopos ou honorários atuais. O histórico e o documento serão anexados normalmente no tempo de serviços do contratado.
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Legenda */}
            <div className="flex items-center gap-6 px-6 py-3 bg-blue-50 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/40 text-[10px] font-bold uppercase tracking-wider shrink-0">
              <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <span className="w-3 h-3 rounded-full bg-slate-300 inline-block"></span>
                Campo
              </span>
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-3 h-3 rounded-full bg-emerald-400 inline-block"></span>
                Banco de Dados (Atual)
              </span>
              <span className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
                <span className="w-3 h-3 rounded-full bg-blue-500 inline-block"></span>
                Contrato PDF (Novo)
              </span>
            </div>

            {/* Tabela de diferenças */}
            <div className="flex-1 overflow-y-auto">
              {(() => {
                const diffFields = MERGE_FIELDS.filter(field => {
                  return selectedMergeFields[field.key] !== undefined;
                });

                if (diffFields.length === 0) {
                  return (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                      <CheckCircle2 size={40} className="text-emerald-400 mb-3" />
                      <p className="text-sm font-bold">Nenhuma divergência encontrada!</p>
                      <p className="text-xs mt-1">Todos os campos do PDF coincidem com o banco de dados.</p>
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {diffFields.map(field => {
                      const existingVal = pendingMerge.existingProfile[field.key as keyof Employee];
                      const incomingVal = pendingMerge.incomingData[field.key as keyof Employee];
                      const selection = selectedMergeFields[field.key];

                      const displayVal = (val: any) => {
                        if (val === undefined || val === null || val === '') return <span className="italic text-slate-300">—</span>;
                        if ((field as any).isCurrency) return formatCurrency(Number(val));
                        if ((field as any).isDate && typeof val === 'string' && val.includes('-')) {
                          const [y, m, d] = val.split('-');
                          return d ? `${d}/${m}/${y}` : val;
                        }
                        return String(val);
                      };

                      return (
                        <div key={field.key} className="grid grid-cols-[1fr_1fr_1fr] items-center gap-0 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                          {/* Field label */}
                          <div className="px-6 py-3.5 border-r border-slate-100 dark:border-slate-800">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">{field.label}</span>
                          </div>

                          {/* Existing value */}
                          <div
                            onClick={() => setSelectedMergeFields(prev => ({ ...prev, [field.key]: 'existing' }))}
                            className={`px-5 py-3.5 border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-all ${selection === 'existing' ? 'bg-emerald-50 dark:bg-emerald-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}
                          >
                            <div className="flex items-center gap-2.5">
                              <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${selection === 'existing' ? 'border-emerald-500 bg-emerald-500' : 'border-slate-300 dark:border-slate-600'}`}>
                                {selection === 'existing' && <div className="w-1.5 h-1.5 rounded-full bg-white"></div>}
                              </div>
                              <span className={`text-xs font-semibold break-all ${selection === 'existing' ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}`}>
                                {displayVal(existingVal)}
                              </span>
                            </div>
                          </div>

                          {/* Incoming value */}
                          <div
                            onClick={() => setSelectedMergeFields(prev => ({ ...prev, [field.key]: 'incoming' }))}
                            className={`px-5 py-3.5 cursor-pointer transition-all ${selection === 'incoming' ? 'bg-blue-50 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}
                          >
                            <div className="flex items-center gap-2.5">
                              <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${selection === 'incoming' ? 'border-blue-500 bg-blue-500' : 'border-slate-300 dark:border-slate-600'}`}>
                                {selection === 'incoming' && <div className="w-1.5 h-1.5 rounded-full bg-white"></div>}
                              </div>
                              <span className={`text-xs font-semibold break-all ${selection === 'incoming' ? 'text-blue-700 dark:text-blue-300' : 'text-slate-600 dark:text-slate-300'}`}>
                                {displayVal(incomingVal)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Rodapé */}
            <div className="p-5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2 text-[10px] text-slate-500 font-medium">
                <Coins size={13} className="text-amber-500 shrink-0" />
                <span>Os dados de empréstimos vinculados a este contratado não serão afetados.</span>
              </div>
              <div className="flex gap-2.5 shrink-0">
                <button
                  onClick={() => { setPendingMerge(null); setSelectedMergeFields({}); }}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => {
                    const allExisting = Object.fromEntries(
                      Object.keys(selectedMergeFields).map(k => [k, 'existing' as const])
                    );
                    setSelectedMergeFields(allExisting);
                  }}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                >
                  ← Manter Tudo Atual
                </button>
                <button
                  onClick={() => {
                    const allIncoming = Object.fromEntries(
                      Object.keys(selectedMergeFields).map(k => [k, 'incoming' as const])
                    );
                    setSelectedMergeFields(allIncoming);
                  }}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-all"
                >
                  Aceitar Tudo do PDF →
                </button>
                <button
                  onClick={handleConfirmMerge}
                  className="px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-sm transition-all flex items-center gap-1.5"
                >
                  <CheckCircle2 size={14} />
                  Aplicar Mesclagem
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edição de Vínculo Contratual (Trajetória) */}
      {editingBond && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[80] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg p-6 animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white mb-4 shrink-0">
              {editingBond.id ? 'Editar Regime Contratual' : 'Novo Regime Contratual'}
            </h4>
            
            <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-slate-800 dark:text-slate-200">
              {/* Regime e Empresa Contratante */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Regime de Contrato</label>
                  <select
                    value={editingBond.regime || 'CLT'}
                    onChange={e => setEditingBond(prev => ({ ...prev, regime: e.target.value as any }))}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 transition-colors"
                  >
                    <option value="CLT">CLT</option>
                    <option value="PJ">PJ</option>
                    <option value="MEI">MEI</option>
                    <option value="Estagiário">Estagiário</option>
                  </select>
                </div>
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Empresa Contratante</label>
                  <input
                    type="text"
                    value={editingBond.contracting_company || ''}
                    onChange={e => setEditingBond(prev => ({ ...prev, contracting_company: e.target.value }))}
                    placeholder="Ex: Mar Brasil Serviços"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Se for PJ ou MEI, exibe campos adicionais */}
              {(editingBond.regime === 'PJ' || editingBond.regime === 'MEI') && (
                <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200/60 dark:border-slate-800 rounded-2xl space-y-3">
                  <h5 className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Dados PJ/MEI</h5>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">CNPJ PJ/MEI</label>
                      <input
                        type="text"
                        value={editingBond.pj_cnpj || ''}
                        onChange={e => setEditingBond(prev => ({ ...prev, pj_cnpj: e.target.value }))}
                        placeholder="00.000.000/0000-00"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-2.5 outline-none focus:border-emerald-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Razão Social</label>
                      <input
                        type="text"
                        value={editingBond.pj_razao_social || ''}
                        onChange={e => setEditingBond(prev => ({ ...prev, pj_razao_social: e.target.value }))}
                        placeholder="Razão Social Ltda"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-2.5 outline-none focus:border-emerald-500 transition-colors"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Nome Fantasia</label>
                      <input
                        type="text"
                        value={editingBond.pj_nome_fantasia || ''}
                        onChange={e => setEditingBond(prev => ({ ...prev, pj_nome_fantasia: e.target.value }))}
                        placeholder="Nome Fantasia"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-2.5 outline-none focus:border-emerald-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Endereço Comercial</label>
                      <input
                        type="text"
                        value={editingBond.pj_endereco_completo || ''}
                        onChange={e => setEditingBond(prev => ({ ...prev, pj_endereco_completo: e.target.value }))}
                        placeholder="Rua, Número, Bairro, CEP"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-2.5 outline-none focus:border-emerald-500 transition-colors"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Datas de Vigência */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Início Contrato</label>
                  <input
                    type="date"
                    value={editingBond.start_date || ''}
                    onChange={e => setEditingBond(prev => ({ ...prev, start_date: e.target.value }))}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-2 outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Vencimento (Opcional)</label>
                  <input
                    type="date"
                    value={editingBond.expiration_date || ''}
                    onChange={e => setEditingBond(prev => ({ ...prev, expiration_date: e.target.value || undefined }))}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-2 outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Rescisão (Opcional)</label>
                  <input
                    type="date"
                    value={editingBond.end_date || ''}
                    onChange={e => setEditingBond(prev => ({ ...prev, end_date: e.target.value || undefined }))}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-2 outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Valores Financeiros */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200/60 dark:border-slate-800 rounded-2xl space-y-3">
                <h5 className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Detalhamento Financeiro (Mensal)</h5>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Valor Contrato</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingBond.remuneration_base ?? 0}
                      onChange={e => setEditingBond(prev => ({ ...prev, remuneration_base: parseFloat(e.target.value) || 0 }))}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-2.5 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Bônus Variável</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingBond.remuneration_bonus ?? 0}
                      onChange={e => setEditingBond(prev => ({ ...prev, remuneration_bonus: parseFloat(e.target.value) || 0 }))}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-2.5 outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Incentivos Fixos</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingBond.remuneration_incentives ?? 0}
                      onChange={e => setEditingBond(prev => ({ ...prev, remuneration_incentives: parseFloat(e.target.value) || 0 }))}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-1.5 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Ajudas de Custo</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingBond.remuneration_allowances ?? 0}
                      onChange={e => setEditingBond(prev => ({ ...prev, remuneration_allowances: parseFloat(e.target.value) || 0 }))}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-1.5 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Comissões</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingBond.remuneration_commissions ?? 0}
                      onChange={e => setEditingBond(prev => ({ ...prev, remuneration_commissions: parseFloat(e.target.value) || 0 }))}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs py-1.5 px-1.5 outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              </div>

              {/* Motivo e Status */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Motivo do Gatilho</label>
                  <input
                    type="text"
                    value={editingBond.trigger_reason || ''}
                    onChange={e => setEditingBond(prev => ({ ...prev, trigger_reason: e.target.value }))}
                    placeholder="Ex: Início de Contrato, Alteração de Escopo"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Status</label>
                  <select
                    value={editingBond.status || 'Ativo'}
                    onChange={e => setEditingBond(prev => ({ ...prev, status: e.target.value as any }))}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 transition-colors"
                  >
                    <option value="Ativo">Ativo</option>
                    <option value="Vencido">Vencido</option>
                    <option value="Encerrado">Encerrado</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 mt-6 shrink-0 border-t border-slate-100 dark:border-slate-800 pt-4 bg-white dark:bg-slate-900 rounded-b-[24px]">
              <button
                type="button"
                onClick={() => setEditingBond(null)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-850 hover:text-slate-600 transition-all uppercase"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingBond}
                onClick={() => handleSaveBond(editingBond)}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-all uppercase flex items-center gap-1.5"
              >
                {isSavingBond && <Loader2 size={12} className="animate-spin" />}
                Salvar Vínculo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edição de Evento de Histórico (Timeline & Marcos no Gráfico) */}
      {editingHistoryItem && (() => {
        const currentEvType = editingHistoryItem.event_type === 'Cargo'
          ? (isPJ ? 'Escopo' : 'Função')
          : editingHistoryItem.event_type || (isPJ ? 'Honorários' : 'Remuneração');
        const evLower = currentEvType.toLowerCase();
        const isCamadaEv = evLower === 'camada';
        const isNivelEv = evLower === 'nível' || evLower === 'nivel';
        const isGrauEv = evLower === 'grau';
        const isSalaryEv = evLower.includes('remunera') || evLower.includes('honor') || evLower.includes('aditivo');

        const renderDeParaControl = (
          label: string,
          val: string | undefined,
          onChangeVal: (v: string) => void
        ) => {
          if (isCamadaEv) {
            return (
              <div>
                <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">{label}</label>
                <select
                  value={val || ''}
                  onChange={e => onChangeVal(e.target.value)}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 text-slate-800 dark:text-slate-200"
                >
                  <option value="">Selecione...</option>
                  <option value="Estratégico">Estratégico</option>
                  <option value="Tático">Tático</option>
                  <option value="Operacional">Operacional</option>
                </select>
              </div>
            );
          }
          if (isNivelEv) {
            return (
              <div>
                <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">{label}</label>
                <select
                  value={val || ''}
                  onChange={e => onChangeVal(e.target.value)}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 text-slate-800 dark:text-slate-200"
                >
                  <option value="">Selecione...</option>
                  <option value="I">I</option>
                  <option value="II">II</option>
                  <option value="III">III</option>
                </select>
              </div>
            );
          }
          if (isGrauEv) {
            return (
              <div>
                <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">{label}</label>
                <select
                  value={val || ''}
                  onChange={e => onChangeVal(e.target.value)}
                  className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 text-slate-800 dark:text-slate-200"
                >
                  <option value="">Selecione...</option>
                  <option value="Iniciante">Iniciante</option>
                  <option value="Intermediário">Intermediário</option>
                  <option value="Avançado">Avançado</option>
                </select>
              </div>
            );
          }
          return (
            <div>
              <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">{label}</label>
              <input
                type="text"
                value={val || ''}
                onChange={e => onChangeVal(e.target.value)}
                placeholder={isSalaryEv ? 'Ex: 4500,00' : 'Descrição anterior / nova'}
                className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 text-slate-800 dark:text-slate-200"
              />
            </div>
          );
        };

        return (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[80] flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5 sm:p-6 animate-in fade-in zoom-in-95 duration-200 flex flex-col">
              <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white mb-4 shrink-0">
                {editingHistoryItem.id ? 'Editar Evento do Histórico' : 'Registrar Evolução / Alteração'}
              </h4>
              
              <div className="space-y-4">
                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Tipo de Alteração</label>
                  <select
                    value={currentEvType}
                    onChange={e =>
                      setEditingHistoryItem(prev => ({
                        ...prev,
                        event_type: e.target.value,
                        previous_value: '',
                        new_value: '',
                      }))
                    }
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 transition-colors text-slate-800 dark:text-slate-200"
                  >
                    <option value={isPJ ? 'Honorários' : 'Remuneração'}>
                      {isPJ ? 'Honorários (Reajuste / Aditivo)' : 'Remuneração (Reajuste Salarial)'}
                    </option>
                    <option value={isPJ ? 'Escopo' : 'Função'}>
                      {isPJ ? 'Escopo (Objeto Contratual)' : 'Função / Cargo'}
                    </option>
                    <option value="Camada">Camada (Estratégico / Tático / Operacional)</option>
                    <option value="Nível">Nível (I / II / III)</option>
                    <option value="Grau">Grau (Iniciante / Intermediário / Avançado)</option>
                    <option value="Setor">Setor / Departamento</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>

                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Data da Alteração (Competência no Gráfico)</label>
                  <input
                    type="date"
                    value={editingHistoryItem.change_date || ''}
                    onChange={e => setEditingHistoryItem(prev => ({ ...prev, change_date: e.target.value }))}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3 outline-none focus:border-emerald-500 transition-colors text-slate-800 dark:text-slate-200"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {renderDeParaControl(
                    isSalaryEv ? 'Valor Anterior (De R$)' : 'Valor Anterior (De)',
                    editingHistoryItem.previous_value,
                    (v) => setEditingHistoryItem(prev => ({ ...prev, previous_value: v }))
                  )}
                  {renderDeParaControl(
                    isSalaryEv ? 'Novo Valor (Para R$)' : 'Novo Valor (Para)',
                    editingHistoryItem.new_value,
                    (v) => setEditingHistoryItem(prev => ({ ...prev, new_value: v }))
                  )}
                </div>

                <div>
                  <label className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase block mb-1">Observações / Descrição</label>
                  <textarea
                    value={editingHistoryItem.observations || ''}
                    onChange={e => setEditingHistoryItem(prev => ({ ...prev, observations: e.target.value }))}
                    placeholder="Ex: Reajuste anual aprovado pela diretoria ou promoção para camada Tático"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs py-2 px-3.5 outline-none focus:border-emerald-500 transition-colors text-slate-800 dark:text-slate-200 h-20 resize-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 mt-6 shrink-0 border-t border-slate-100 dark:border-slate-800 pt-4 bg-white dark:bg-slate-900 rounded-b-[24px]">
                <button
                  type="button"
                  onClick={() => setEditingHistoryItem(null)}
                  className="min-h-[44px] px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-850 hover:text-slate-600 transition-all uppercase cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSavingHistoryItem}
                  onClick={() => handleSaveHistoryItem(editingHistoryItem)}
                  className="min-h-[44px] px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-all uppercase flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingHistoryItem && <Loader2 size={12} className="animate-spin" />}
                  Salvar Evento
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal de Detalhamento por Verbas */}
      {verbaDetailModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-5 bg-slate-900 text-white flex justify-between items-center">
              <h3 className="text-sm font-black uppercase tracking-wide flex items-center gap-2">
                <Coins size={18} className="text-emerald-400" />
                {verbaDetailModal.title}
              </h3>
              <button 
                onClick={() => setVerbaDetailModal(null)} 
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-[10px] text-slate-500 font-bold uppercase">Composição dos Valores Mês a Mês</p>
              
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-slate-50/50 dark:bg-slate-950/50">
                {verbaDetailModal.items.map((item, idx) => (
                  <div key={idx} className="p-3.5 flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300">{item.label}</span>
                    <div className="text-right">
                      <span className="font-black text-slate-900 dark:text-white block tabular-nums">
                        {formatCurrency(item.total)}
                      </span>
                      <span className="text-[10px] text-slate-400 font-medium block">
                        Média: {formatCurrency(item.average)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl p-4 flex justify-between items-center mt-4 shadow-sm">
                <div>
                  <span className="text-xs font-black uppercase text-emerald-800 dark:text-emerald-400 block">Total da Categoria</span>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-500 block">
                    Média Mensal: {formatCurrency(verbaDetailModal.average)}
                  </span>
                </div>
                <span className="text-base font-black text-emerald-900 dark:text-emerald-200 tabular-nums">
                  {formatCurrency(verbaDetailModal.total)}
                </span>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 text-right">
              <button 
                onClick={() => setVerbaDetailModal(null)} 
                className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold uppercase transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Exportação Customizada da Ficha */}
      <ProfileExportModal
        isOpen={isExportModalOpen}
        onClose={() => {
          setIsExportModalOpen(false);
          setExportOnlyCosts(false);
        }}
        initialOnlyCosts={exportOnlyCosts}
        profile={profile}
        history={history}
        bonds={bonds}
        costs={costs}
        loanSummary={loanSummary}
        loanInstallments={loanInstallments}
        previousProfile={previousEmployeeProfile}
        previousCosts={previousCosts}
        previousHistory={previousHistory}
        onOpenBatchAudit={onOpenBatchAudit}
      />

      {/* Modal de Limpeza de Custo Histórico */}
      <ClearCostHistoryModal
        isOpen={isClearHistoryModalOpen}
        onClose={() => setIsClearHistoryModalOpen(false)}
        employeeId={profile?.id}
        employeeName={profile?.name}
        availableCompetencias={costs?.map(c => c.competencia)}
        onSuccess={async () => {
          if (profile?.id) {
            const freshCosts = await PeopleHRService.getMonthlyCosts(profile.id);
            setCosts(freshCosts || []);
            onDataChanged?.(profile.id);
          }
        }}
      />

    {/* Modal de Termo Aditivo PJ e ZapSign com SLA */}
      {isPjAdditiveModalOpen && (
        <PjContractAdditiveModal
          key={`pj-additive-${profile.id || "new"}-${isPjAdditiveStandalone ? "standalone" : "auto"}-${pjAdditiveChangeData.newRemuneration}-${pjAdditiveChangeData.newRole}`}
          isOpen={isPjAdditiveModalOpen}
          isStandalone={isPjAdditiveStandalone}
          onClose={() => {
            setIsPjAdditiveModalOpen(false);
            setIsPjAdditiveStandalone(false);
          }}
          employee={profile}
        previousRemuneration={pjAdditiveChangeData.previousRemuneration}
        newRemuneration={pjAdditiveChangeData.newRemuneration}
        previousRole={pjAdditiveChangeData.previousRole}
        newRole={pjAdditiveChangeData.newRole}
        onSaveWithoutAdditive={handleSaveWithoutAdditive}
        onConfirmAdditive={handleConfirmPjAdditive}
        />
      )}

    </AnimatePresence>
  );
}
