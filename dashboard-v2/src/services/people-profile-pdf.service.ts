import type { Employee, MonthlyCost } from '@/types/loans';
import { calculateRowFinancials } from '@/services/people-hr.service';
import {
  buildZipArchiveBytes,
  deduplicateZipFilename,
  triggerZipBrowserDownload,
  type ZipEntryInput,
} from '@/lib/zip-builder';
import {
  buildCompetenciaMilestoneMap,
  formatHistoryEventDisplayType,
  hydrateHistoryRowFromDb,
  MILESTONE_VISUALS,
  type CompetenciaMilestoneSummary,
} from './people-history-milestones.service';

export interface ProfilePdfHistoryItem {
  id?: string;
  employee_id?: string;
  event_type: string;
  change_date: string;
  old_salary?: number | null;
  new_salary?: number | null;
  old_role?: string | null;
  new_role?: string | null;
  previous_value?: string;
  new_value?: string;
  observations?: string;
  created_at?: string;
}

export interface ProfilePdfLoanSummary {
  totalTaken: number;
  totalReceived: number;
  balance: number;
}

export interface ProfilePdfLoanInstallment {
  id: string;
  contract_id: string;
  employee_id?: string;
  due_date: string;
  paid_date?: string | null;
  month_cycle?: string | null;
  amount: number;
  status: string;
  postponed_to?: string | null;
  contract_notes?: string | null;
  contract_request_date?: string | null;
  contract_amount?: number | null;
  contract_installments?: number | null;
}

export interface SummarizedLoanInstallmentItem extends ProfilePdfLoanInstallment {
  installmentNumber: number;
  contractTotalInstallments: number;
  installmentLabel: string;
  isOverdue: boolean;
  statusLabel: string;
}

export interface LoanInstallmentsStatementSummary {
  totalCount: number;
  paidCount: number;
  paidAmount: number;
  pendingCount: number;
  pendingAmount: number;
  overdueCount: number;
  overdueAmount: number;
  postponedCount: number;
  postponedAmount: number;
  nextDueDate: string | null;
  nextDueAmount: number;
  items: SummarizedLoanInstallmentItem[];
}

export interface ProfilePdfCostTotals {
  fixed: number;
  bonus: number;
  comissao: number;
  horaExtra: number;
  adicionalNot: number;
  vr: number;
  vt: number;
  cesta: number;
  ajudaCusto: number;
  beneficios: number;
  incentivos: number;
  adiantamento: number;
  decimo: number;
  ferias: number;
  rescisao: number;
  descontos: number;
  fgts: number;
  inss: number;
  irrf: number;
  liquido: number;
  realCost: number;
  employeeReceivedTotal?: number;
  companyDisbursementTotal?: number;
}

export interface ProfilePdfLegalRepresentative {
  name: string;
  cpf: string | null;
  rg: string | null;
  gender: string | null;
  personalEmail: string | null;
  personalPhone: string | null;
  residentialZipCode: string | null;
  residentialAddress: string | null;
  personalCityUf: string | null;
}

export interface ProfilePdfCnpjAddress {
  zipCode: string | null;
  fullAddress: string | null;
  cityUf: string | null;
}

export interface ProfilePdfIdentity {
  isPJ: boolean;
  headerTitle: string;
  corporateName: string | null;
  cnpj: string | null;
  regimeLabel: string;
  documentSubtitle: string;
  showPhoto: boolean;
  photoUrl: string | null;
  legalRepresentative: ProfilePdfLegalRepresentative;
  cnpjAddress: ProfilePdfCnpjAddress;
}

export type ProfileCostBasis = 'company_disbursement' | 'employee_received' | 'both';

export interface ProfileAuditPdfParams {
  profile: Partial<Employee>;
  sortedCosts: MonthlyCost[];
  costTotals: ProfilePdfCostTotals | null;
  includeCostsChart: boolean;
  history?: ProfilePdfHistoryItem[];
  costBasis?: ProfileCostBasis;
  companyLogoUrl?: string | null;
  generatedAt?: Date;
}

export interface ProfileFullPdfOptions {
  includePersonal: boolean;
  includeContractual: boolean;
  includeAddressContact: boolean;
  includeBanking: boolean;
  includeRemuneration: boolean;
  includeTrajectory: boolean;
  includeCostsHistory: boolean;
  includeCostsChart: boolean;
  includeLoans?: boolean;
  includeLoanInstallments?: boolean;
  costBasis?: ProfileCostBasis;
}

export interface ProfileFullPdfParams {
  profile: Partial<Employee>;
  history: ProfilePdfHistoryItem[];
  sortedCosts: MonthlyCost[];
  costTotals: ProfilePdfCostTotals | null;
  loanSummary: ProfilePdfLoanSummary | null;
  loanInstallments?: ProfilePdfLoanInstallment[];
  previousProfile?: Partial<Employee> | null;
  isUnifiedExport: boolean;
  previousTenureLabel?: string | null;
  currentTenureLabel?: string | null;
  combinedTenureLabel?: string | null;
  remBrutoLabel: string;
  options: ProfileFullPdfOptions;
  companyLogoUrl?: string | null;
  generatedAt?: Date;
}

export interface BatchProfilePdfOptions {
  includePersonal: boolean;
  includeContractual: boolean;
  includeAddressContact: boolean;
  includeBanking: boolean;
  includeRemuneration: boolean;
  includeCostsHistory: boolean;
  includeTrajectory?: boolean;
  includeCostsChart?: boolean;
  includeLoans?: boolean;
  includeLoanInstallments?: boolean;
  costBasis?: ProfileCostBasis;
}

export interface BatchProfilesFullPdfParams {
  employees: Partial<Employee>[];
  allMonthlyCosts: MonthlyCost[];
  options: BatchProfilePdfOptions;
  getCompanyLogoUrl: (company?: string) => string;
  historyByEmployeeId?: Record<string, ProfilePdfHistoryItem[]>;
  loanSummaryByEmployeeId?: Record<string, ProfilePdfLoanSummary>;
  loanInstallmentsByEmployeeId?: Record<string, ProfilePdfLoanInstallment[]>;
  allEmployees?: Partial<Employee>[];
  generatedAt?: Date;
}

export interface ProfileVectorJsPdfDoc {
  setFont(font: string, style?: string): void;
  setFontSize(size: number): void;
  setTextColor(r: number, g: number, b: number): void;
  setFillColor(r: number, g: number, b: number): void;
  setDrawColor(r: number, g: number, b: number): void;
  setLineWidth(width: number): void;
  roundedRect(x: number, y: number, w: number, h: number, rx: number, ry: number, style?: string): void;
  line(x1: number, y1: number, x2: number, y2: number): void;
  text(text: string | string[], x: number, y: number, options?: Record<string, unknown>): void;
  addPage(): void;
  getNumberOfPages?: () => number;
  setPage?: (page: number) => void;
  save?: (filename: string) => void;
  output?: (type: 'arraybuffer') => ArrayBuffer;
  internal: { pageSize: { getWidth(): number; getHeight(): number } };
  lastAutoTable?: { finalY: number };
}

export type ProfileVectorAutoTableFn = (
  doc: ProfileVectorJsPdfDoc,
  options: Record<string, unknown>
) => void;

export interface BatchAuditSummaryItem {
  employee: Partial<Employee>;
  identity: ProfilePdfIdentity;
  costsCount: number;
  previstoMensal: number;
  mediaReal: number;
  totalReal: number;
  diff: number;
  mediaReceived?: number;
  totalReceived?: number;
}

export interface BatchAuditPdfParams {
  employees: Partial<Employee>[];
  allMonthlyCosts: MonthlyCost[];
  selectedYear: string;
  scopeLabel?: string;
  costBasis?: ProfileCostBasis;
  generatedAt?: Date;
}

export interface BatchAuditCsvParams {
  employees: Partial<Employee>[];
  allMonthlyCosts: MonthlyCost[];
  selectedYear: string;
  scopeLabel?: string;
  costBasis?: ProfileCostBasis;
  generatedAt?: Date;
}

const PJ_LINK_KEYWORDS = [
  'PJ',
  'MEI',
  'SIMPLES',
  'PRESUMIDO',
  'LUCRO REAL',
  'LTDA',
  'EIRELI',
  'SLU',
  'TERCEIR',
  'CREDENCIAD',
  'PRESTADOR',
];

const EXTERNAL_ENTITY_TYPES = [
  'legal_entity',
  'partner',
  'supplier',
  'external_consultancy',
  'accredited_provider',
];

export function escapeHtml(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatCurrencyBrl(value: number): string {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safe === 0 ? 0 : safe);
}

export function formatDateBr(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const raw = String(dateStr).trim();
  if (!raw) return '-';
  const datePart = raw.slice(0, 10);
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  try {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleDateString('pt-BR');
  } catch {
    return raw;
  }
}

export function formatCostOrigem(origem?: string): string {
  if (!origem) return 'Lançamento Base';
  const o = origem.toLowerCase();
  if (o.includes('dianna_batch_clt')) return 'Folha Mensal Dianna (CLT)';
  if (o.includes('dianna_import')) return 'Planilha Dianna (Importação)';
  if (o.includes('manual')) return 'Lançamento Manual';
  if (o.includes('holerite_pdf') || o.includes('pdf')) return 'Holerite PDF (OCR)';
  if (o.includes('csv')) return 'Planilha CSV';
  return origem;
}

export function getCostOrigemBadgeStyle(origem?: string): { bg: string; color: string; border: string } {
  if (!origem) return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
  const o = origem.toLowerCase();
  if (o.includes('dianna_batch_clt')) return { bg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' };
  if (o.includes('dianna_import')) return { bg: '#f0f9ff', color: '#0369a1', border: '#bae6fd' };
  if (o.includes('manual')) return { bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
  if (o.includes('holerite_pdf') || o.includes('pdf')) return { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' };
  if (o.includes('csv')) return { bg: '#f8fafc', color: '#334155', border: '#cbd5e1' };
  return { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
}

export function cleanContractorCorporateName(corporateName?: string | null): string | null {
  const trimmed = String(corporateName || '').trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (
    upper.includes('D.Z.M') ||
    upper === 'DZM' ||
    upper.includes('MAR BRASIL') ||
    upper === 'MARBR' ||
    upper === 'G2'
  ) {
    return null;
  }
  return trimmed;
}

export function formatAddressParts(parts: {
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  fallbackFull?: string;
}): string | null {
  const street = String(parts.street || '').trim();
  const number = String(parts.number || '').trim();
  const complement = String(parts.complement || '').trim();
  const neighborhood = String(parts.neighborhood || '').trim();
  const city = String(parts.city || '').trim();
  const state = String(parts.state || '').trim();

  const segments: string[] = [];
  if (street) {
    segments.push(number ? `${street}, ${number}` : street);
  }
  if (complement) segments.push(complement);
  if (neighborhood) segments.push(neighborhood);
  if (city) {
    segments.push(state ? `${city}/${state}` : city);
  } else if (state) {
    segments.push(state);
  }

  if (segments.length > 0) {
    return segments.join(' - ');
  }

  const fallback = String(parts.fallbackFull || '').trim();
  return fallback || null;
}

export function isPjContractProfile(profile: Partial<Employee> | null | undefined): boolean {
  if (!profile) return false;
  const link = (profile.linkType || profile.employment_type || '').trim().toUpperCase();

  // Explicit non-PJ first so legacy contaminated corporate_name never misclassifies CLT/Estágio
  if (link.includes('ESTAG') || link.includes('ESTÁG')) {
    return false;
  }
  if (link === 'CLT' || link.startsWith('CLT ') || link.startsWith('CLT-')) {
    return false;
  }

  if (PJ_LINK_KEYWORDS.some((kw) => link.includes(kw))) {
    return true;
  }

  const taxRegime = (profile.tax_regime || '').trim().toUpperCase();
  if (
    taxRegime &&
    taxRegime !== 'CLT' &&
    taxRegime !== 'NÃO IDENTIFICADO' &&
    taxRegime !== 'NAO IDENTIFICADO'
  ) {
    return true;
  }

  const relNature = (profile.relationshipNature || '').trim().toUpperCase();
  if (relNature.includes('PJ') || relNature.includes('MEI') || relNature === 'ACCREDITED_COMPANY') {
    return true;
  }

  const entityType = (profile.entityType || '').trim().toLowerCase();
  if (EXTERNAL_ENTITY_TYPES.includes(entityType)) {
    return true;
  }

  const hasPjDoc = Boolean((profile.pj_type || '').trim());
  const hasContractorCorp = Boolean(cleanContractorCorporateName(profile.corporate_name));
  if (hasPjDoc || hasContractorCorp || profile.is_outsourced === true) {
    return true;
  }

  return false;
}

function buildPjRegimeLabel(profile: Partial<Employee>): string {
  const tax = (profile.tax_regime || '').trim();
  const link = (profile.linkType || profile.employment_type || '').trim();
  const taxUpper = tax.toUpperCase();
  const linkUpper = link.toUpperCase();

  if (tax && taxUpper !== 'NÃO IDENTIFICADO' && taxUpper !== 'NAO IDENTIFICADO') {
    if (taxUpper.startsWith('PJ')) return tax;
    return `PJ • ${tax}`;
  }
  if (linkUpper === 'MEI') {
    return 'PJ • MEI';
  }
  if (link) {
    return linkUpper.includes('PJ') ? link : `PJ • ${link}`;
  }
  return 'PJ';
}

export function resolveProfilePdfIdentity(profile: Partial<Employee> | null | undefined): ProfilePdfIdentity {
  const safeProfile = profile || {};
  const isPJ = isPjContractProfile(safeProfile);
  const meta = (safeProfile.metadata as Record<string, unknown> | undefined) || {};
  const rawPhoto = (safeProfile.avatar || safeProfile.photo_url || meta.photo_url || null) as string | null;

  const corporateName = cleanContractorCorporateName(safeProfile.corporate_name);
  const rawPjType = (safeProfile.pj_type || '').trim();
  const docDigits = (safeProfile.document_id || '').replace(/\D/g, '');
  const cnpj = rawPjType || (docDigits.length === 14 ? (safeProfile.document_id || '').trim() : null);

  const personalName = (safeProfile.responsible_name || safeProfile.name || '-').trim() || '-';
  const respCpfRaw = (safeProfile.responsible_cpf || '').trim();
  const personalCpf = respCpfRaw || (docDigits.length === 11 ? (safeProfile.document_id || '').trim() : null);
  const personalRg = (safeProfile.responsible_rg || safeProfile.document_rg || '').trim() || null;

  const personalCity = (safeProfile.city || '').trim();
  const personalState = (safeProfile.state || '').trim();
  const personalCityUf = personalCity ? `${personalCity}${personalState ? '/' + personalState : ''}` : null;

  const cnpjCity = (safeProfile.cnpj_city || '').trim();
  const cnpjState = (safeProfile.cnpj_state || '').trim();
  const cnpjCityUf = cnpjCity ? `${cnpjCity}${cnpjState ? '/' + cnpjState : ''}` : null;

  const headerTitle = isPJ
    ? corporateName || (cnpj ? `CNPJ ${cnpj}` : 'Empresa Contratada (Razão Social não informada)')
    : (safeProfile.name || 'Contratado').trim() || 'Contratado';

  const regimeLabel = isPJ
    ? buildPjRegimeLabel(safeProfile)
    : (safeProfile.linkType || safeProfile.employment_type || 'CLT').trim() || 'CLT';

  return {
    isPJ,
    headerTitle,
    corporateName,
    cnpj,
    regimeLabel,
    documentSubtitle: isPJ ? 'Ficha do Prestador de Serviços (PJ)' : 'Ficha Cadastral Executiva',
    showPhoto: !isPJ && Boolean(rawPhoto),
    photoUrl: !isPJ ? rawPhoto : null,
    legalRepresentative: {
      name: personalName,
      cpf: personalCpf,
      rg: personalRg,
      gender: (safeProfile.gender || '').trim() || null,
      personalEmail: (safeProfile.email || '').trim() || null,
      personalPhone: (safeProfile.phone || '').trim() || null,
      residentialZipCode: (safeProfile.zip_code || '').trim() || null,
      residentialAddress: formatAddressParts({
        street: safeProfile.street,
        number: safeProfile.number,
        complement: safeProfile.complement,
        neighborhood: safeProfile.neighborhood,
        city: safeProfile.city,
        state: safeProfile.state,
        fallbackFull: safeProfile.endereco_completo,
      }),
      personalCityUf,
    },
    cnpjAddress: {
      zipCode: (safeProfile.cnpj_zip_code || '').trim() || null,
      fullAddress: formatAddressParts({
        street: safeProfile.cnpj_street,
        number: safeProfile.cnpj_number,
        complement: safeProfile.cnpj_complement,
        neighborhood: safeProfile.cnpj_neighborhood,
        city: safeProfile.cnpj_city,
        state: safeProfile.cnpj_state,
      }),
      cityUf: cnpjCityUf,
    },
  };
}

export function isZeroedMonthlyCostRow(cost: Partial<MonthlyCost>): boolean {
  const linkStr = String(cost.vinculo_tipo || '').toUpperCase();
  const isCLT = linkStr !== 'MEI' && linkStr !== 'PJ';
  const fin = calculateRowFinancials(cost, isCLT);
  const fields = [
    cost.valor_fixo,
    cost.valor_holerite,
    cost.valor_bonus,
    cost.valor_comissao,
    cost.valor_incentivos,
    cost.valor_hora_extra,
    cost.valor_adicional_not,
    cost.valor_vr,
    cost.valor_vt,
    cost.valor_cesta,
    cost.valor_ajuda_custo,
    cost.valor_fgts,
    cost.valor_decimo_terceiro,
    cost.valor_ferias,
    cost.valor_rescisao,
    cost.valor_adiantamento,
    cost.valor_descontos,
    cost.valor_liquido,
    cost.inss_empregado,
    cost.irrf_empregado,
    cost.valor_consignado,
    cost.valor_pensao_alimenticia,
    cost.valor_glosa_base,
    cost.valor_glosa_bonus,
    cost.valor_deducoes,
    fin.custoEmpresaTotal,
    fin.realTotal,
  ];
  return fields.every((v) => Math.abs(Number(v || 0)) < 0.01);
}

/**
 * Remove competências inteiramente zeradas (ex.: registros pré-admissão vazios vindos de planilhas mensais)
 * e ordena cronologicamente pela competência.
 */
export function filterRelevantProfileCosts(
  costs: MonthlyCost[],
  _profile?: Partial<Employee> | null,
  _previousProfile?: Partial<Employee> | null,
  _isUnified = true
): MonthlyCost[] {
  return (costs || [])
    .filter((c) => !isZeroedMonthlyCostRow(c))
    .sort((a, b) => String(a.competencia || '').localeCompare(String(b.competencia || '')));
}

/**
 * Resolve o valor mensal conforme o critério escolhido pelo usuário:
 * - 'company_disbursement': Total de desembolso da empresa (todos os custos, incluindo repasses e FGTS)
 * - 'employee_received': Somente o valor líquido recebido pelo colaborador + adiantamento + benefícios
 */
export function resolveProfileCostAmount(
  cost: Partial<MonthlyCost>,
  costBasis: ProfileCostBasis = 'company_disbursement',
  isPjProfile = false
): number {
  const linkStr = String(cost.vinculo_tipo || '').toUpperCase();
  const isCLT = !isPjProfile && linkStr !== 'MEI' && linkStr !== 'PJ';
  if (!isCLT) {
    const finPj = calculateRowFinancials(cost, false);
    const pjAmount = finPj.realTotal > 0 ? finPj.realTotal : Number(cost.valor_liquido || 0);
    return roundAuditCurrency(pjAmount);
  }

  const fin = calculateRowFinancials(cost, true);
  const hasStructuredPayroll =
    Number(cost.valor_holerite || 0) > 0 ||
    Number(cost.valor_descontos || 0) > 0 ||
    fin.retidosTerceiros > 0 ||
    fin.descontosAbatimentoCusto > 0 ||
    fin.circulacaoPagoMes > 0;

  if (hasStructuredPayroll) {
    return roundAuditCurrency(
      costBasis === 'employee_received' ? fin.realTotal : fin.custoEmpresaTotal
    );
  }

  const legacyReceived = roundAuditCurrency(
    Number(cost.valor_liquido || 0) + Number(cost.valor_adiantamento || 0)
  );
  if (costBasis === 'employee_received') {
    return legacyReceived;
  }
  return roundAuditCurrency(legacyReceived + fin.fgts);
}

export function computeProfileCostTotals(
  costs: MonthlyCost[],
  costBasis: ProfileCostBasis = 'company_disbursement',
  isPjProfile = false
): ProfilePdfCostTotals | null {
  if (!costs || costs.length === 0) return null;
  return costs.reduce<ProfilePdfCostTotals>(
    (acc, c) => {
      const fixed = Number(c.valor_fixo || 0);
      const bonus = Number(c.valor_bonus || 0);
      const comissao = Number(c.valor_comissao || 0);
      const horaExtra = Number(c.valor_hora_extra || 0);
      const adicionalNot = Number(c.valor_adicional_not || 0);
      const vr = Number(c.valor_vr || 0);
      const vt = Number(c.valor_vt || 0);
      const cesta = Number(c.valor_cesta || 0);
      const ajudaCusto = Number(c.valor_ajuda_custo || 0);
      const incentivos = Number(c.valor_incentivos || 0);
      const adiantamento = Number(c.valor_adiantamento || 0);
      const decimo = Number(c.valor_decimo_terceiro || 0);
      const ferias = Number(c.valor_ferias || 0);
      const rescisao = Number(c.valor_rescisao || 0);
      const descontos = Number(c.valor_descontos || 0);
      const fgts = Number(c.valor_fgts || 0);
      const inss = Number(c.inss_empregado || 0);
      const irrf = Number(c.irrf_empregado || 0);
      const liquido = Number(c.valor_liquido || 0);
      const receivedCost = resolveProfileCostAmount(c, 'employee_received', isPjProfile);
      const disbursementCost = resolveProfileCostAmount(c, 'company_disbursement', isPjProfile);
      const realCost = costBasis === 'employee_received' ? receivedCost : disbursementCost;

      acc.fixed = roundAuditCurrency(acc.fixed + fixed);
      acc.bonus = roundAuditCurrency(acc.bonus + bonus);
      acc.comissao = roundAuditCurrency(acc.comissao + comissao);
      acc.horaExtra = roundAuditCurrency(acc.horaExtra + horaExtra);
      acc.adicionalNot = roundAuditCurrency(acc.adicionalNot + adicionalNot);
      acc.vr = roundAuditCurrency(acc.vr + vr);
      acc.vt = roundAuditCurrency(acc.vt + vt);
      acc.cesta = roundAuditCurrency(acc.cesta + cesta);
      acc.ajudaCusto = roundAuditCurrency(acc.ajudaCusto + ajudaCusto);
      acc.beneficios = roundAuditCurrency(acc.beneficios + vr + vt + cesta + ajudaCusto);
      acc.incentivos = roundAuditCurrency(acc.incentivos + incentivos);
      acc.adiantamento = roundAuditCurrency(acc.adiantamento + adiantamento);
      acc.decimo = roundAuditCurrency(acc.decimo + decimo);
      acc.ferias = roundAuditCurrency(acc.ferias + ferias);
      acc.rescisao = roundAuditCurrency(acc.rescisao + rescisao);
      acc.descontos = roundAuditCurrency(acc.descontos + descontos);
      acc.fgts = roundAuditCurrency(acc.fgts + fgts);
      acc.inss = roundAuditCurrency(acc.inss + inss);
      acc.irrf = roundAuditCurrency(acc.irrf + irrf);
      acc.liquido = roundAuditCurrency(acc.liquido + liquido);
      acc.realCost = roundAuditCurrency(acc.realCost + realCost);
      acc.employeeReceivedTotal = roundAuditCurrency((acc.employeeReceivedTotal || 0) + receivedCost);
      acc.companyDisbursementTotal = roundAuditCurrency((acc.companyDisbursementTotal || 0) + disbursementCost);
      return acc;
    },
    {
      fixed: 0,
      bonus: 0,
      comissao: 0,
      horaExtra: 0,
      adicionalNot: 0,
      vr: 0,
      vt: 0,
      cesta: 0,
      ajudaCusto: 0,
      beneficios: 0,
      incentivos: 0,
      adiantamento: 0,
      decimo: 0,
      ferias: 0,
      rescisao: 0,
      descontos: 0,
      fgts: 0,
      inss: 0,
      irrf: 0,
      liquido: 0,
      realCost: 0,
      employeeReceivedTotal: 0,
      companyDisbursementTotal: 0,
    }
  );
}

function getCostBasisLabels(costBasis: ProfileCostBasis, isPJ: boolean) {
  if (isPJ) {
    return {
      columnLabel: 'Valor Real',
      secondaryColumnLabel: '',
      criterionBadge: 'Critério: Valor Contratual Faturado',
      totalLabel: 'TOTAL ACUMULADO',
      avgLabel: 'Média por Competência',
      showFgtsColumn: false,
      showDualColumns: false,
    };
  }
  if (costBasis === 'both') {
    return {
      columnLabel: 'Desembolso Empresa',
      secondaryColumnLabel: 'Recebido Colab.',
      criterionBadge: 'Critério: Recebido pelo Colaborador + Total de Desembolso da Empresa',
      totalLabel: 'TOTAL DESEMBOLSO EMPRESA',
      avgLabel: 'Média / Comp. (Desembolso)',
      showFgtsColumn: true,
      showDualColumns: true,
    };
  }
  if (costBasis === 'employee_received') {
    return {
      columnLabel: 'Recebido Colab.',
      secondaryColumnLabel: '',
      criterionBadge: 'Critério: Somente Recebido pelo Colaborador (Líquido + Adiant. + Benefícios)',
      totalLabel: 'TOTAL RECEBIDO COLABORADOR',
      avgLabel: 'Média / Comp. (Recebido)',
      showFgtsColumn: false,
      showDualColumns: false,
    };
  }
  return {
    columnLabel: 'Desembolso Empresa',
    secondaryColumnLabel: '',
    criterionBadge: 'Critério: Total de Desembolso da Empresa (Todos os Custos)',
    totalLabel: 'TOTAL DESEMBOLSO EMPRESA',
    avgLabel: 'Média / Comp. (Desembolso)',
    showFgtsColumn: true,
    showDualColumns: false,
  };
}

function buildEvolutionSvgChart(
  sortedCosts: MonthlyCost[],
  config: { minWidth: number; barMaxH: number; baseY: number; svgH: number; topY: number; xOffset: number },
  milestoneMap: Record<string, CompetenciaMilestoneSummary> = {},
  costBasis: ProfileCostBasis = 'company_disbursement',
  isPJ = false
): string {
  if (!sortedCosts || sortedCosts.length === 0) return '';
  const maxCost = Math.max(
    ...sortedCosts.map((c) => resolveProfileCostAmount(c, costBasis, isPJ)),
    1
  );
  const count = sortedCosts.length;
  const svgW = Math.max(config.minWidth, count * 24);
  const chartW = svgW - 50;
  const slotWidth = chartW / count;
  const { barMaxH, baseY, svgH, topY, xOffset } = config;
  const stepY = Math.round((baseY - topY) / 3);
  const monthsShort = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

  return `
    <svg width="100%" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="display: block; overflow: visible; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
      <line x1="${xOffset - 5}" y1="${topY}" x2="${svgW}" y2="${topY}" stroke="#f1f5f9" stroke-width="1" />
      <line x1="${xOffset - 5}" y1="${topY + stepY}" x2="${svgW}" y2="${topY + stepY}" stroke="#f1f5f9" stroke-width="1" />
      <line x1="${xOffset - 5}" y1="${topY + stepY * 2}" x2="${svgW}" y2="${topY + stepY * 2}" stroke="#f1f5f9" stroke-width="1" />
      <line x1="${xOffset - 5}" y1="${baseY}" x2="${svgW}" y2="${baseY}" stroke="#cbd5e1" stroke-width="1.5" />
      ${sortedCosts
        .map((c, idx) => {
          const barWidth = Math.max(4, Math.min(slotWidth * 0.65, 24));
          const xCenter = xOffset + idx * slotWidth + slotWidth / 2;
          const xBar = xCenter - barWidth / 2;
          const realCost = resolveProfileCostAmount(c, costBasis, isPJ);
          const hasCost = realCost >= 0.01;
          const barH = hasCost ? Math.max(6, Math.round((realCost / maxCost) * barMaxH)) : 2;
          const yBar = baseY - barH;
          const yValLabel = yBar - 5;
          const compYM = String(c.competencia || '').slice(0, 7);
          const milestone = milestoneMap[compYM];
          const fill = milestone ? milestone.barColor : MILESTONE_VISUALS.padrao.fill;
          const stroke = milestone ? milestone.barStroke : MILESTONE_VISUALS.padrao.stroke;
          const labelColor = milestone ? milestone.barStroke : '#047857';

          const compParts = String(c.competencia || '').split('-');
          const mLabel = `${monthsShort[parseInt(compParts[1] || '1', 10) - 1] || 'Mês'}/${(compParts[0] || '').slice(2)}`;
          const valLabel = realCost >= 1000 ? `R$ ${(realCost / 1000).toFixed(1)}k` : `R$ ${realCost.toFixed(0)}`;
          const fontSize = Math.min(8.5, Math.max(6, slotWidth * 0.45));
          let elements = '';
          if (milestone) {
            elements += `<line x1="${xCenter}" y1="18" x2="${xCenter}" y2="${hasCost ? yBar : baseY - 2}" stroke="${milestone.barColor}" stroke-width="1" stroke-dasharray="2,2" opacity="0.6" />`;
            elements += `<circle cx="${xCenter}" cy="11" r="7.5" fill="${milestone.barColor}" stroke="${milestone.barStroke}" stroke-width="1" style="-webkit-print-color-adjust: exact; print-color-adjust: exact;" />`;
            elements += `<text x="${xCenter}" y="13.5" text-anchor="middle" font-size="6.5" font-weight="900" fill="#ffffff" font-family="sans-serif">${escapeHtml(milestone.shortCode)}</text>`;
          }
          if (hasCost) {
            elements += `<text x="${xCenter}" y="${yValLabel}" text-anchor="start" font-size="${fontSize}" font-weight="800" fill="${labelColor}" font-family="sans-serif" transform="rotate(-90 ${xCenter} ${yValLabel})">${escapeHtml(valLabel)}</text>`;
            elements += `<rect x="${xBar}" y="${yBar}" width="${barWidth}" height="${barH}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="${milestone ? '1' : '0.5'}" style="-webkit-print-color-adjust: exact; print-color-adjust: exact;" />`;
          } else {
            elements += `<rect x="${xBar}" y="${baseY - 2}" width="${barWidth}" height="2" fill="${milestone ? milestone.barColor : '#e2e8f0'}" style="-webkit-print-color-adjust: exact; print-color-adjust: exact;" />`;
          }
          elements += `<text x="${xCenter}" y="${baseY + 8}" text-anchor="end" font-size="${fontSize}" font-weight="${hasCost || milestone ? '700' : '500'}" fill="${milestone ? milestone.barStroke : hasCost ? '#334155' : '#94a3b8'}" font-family="sans-serif" transform="rotate(-90 ${xCenter} ${baseY + 8})">${escapeHtml(mLabel)}</text>`;
          return elements;
        })
        .join('')}
    </svg>
  `;
}

function buildChartMilestoneLegendAndNotesHtml(
  sortedCosts: MonthlyCost[],
  milestoneMap: Record<string, CompetenciaMilestoneSummary>
): string {
  const activeMilestones = sortedCosts
    .map((c) => milestoneMap[String(c.competencia || '').slice(0, 7)])
    .filter((m, idx, arr): m is CompetenciaMilestoneSummary => Boolean(m) && arr.findIndex((x) => x?.competenciaYM === m.competenciaYM) === idx);

  const legendItems = [
    { fill: MILESTONE_VISUALS.padrao.fill, stroke: MILESTONE_VISUALS.padrao.stroke, code: '', label: MILESTONE_VISUALS.padrao.label },
    { fill: MILESTONE_VISUALS.remuneracao.fill, stroke: MILESTONE_VISUALS.remuneracao.stroke, code: MILESTONE_VISUALS.remuneracao.shortCode, label: MILESTONE_VISUALS.remuneracao.label },
    { fill: MILESTONE_VISUALS.funcao.fill, stroke: MILESTONE_VISUALS.funcao.stroke, code: MILESTONE_VISUALS.funcao.shortCode, label: MILESTONE_VISUALS.funcao.label },
    { fill: MILESTONE_VISUALS.estrutura.fill, stroke: MILESTONE_VISUALS.estrutura.stroke, code: MILESTONE_VISUALS.estrutura.shortCode, label: MILESTONE_VISUALS.estrutura.label },
    { fill: MILESTONE_VISUALS.multiplo.fill, stroke: MILESTONE_VISUALS.multiplo.stroke, code: MILESTONE_VISUALS.multiplo.shortCode, label: MILESTONE_VISUALS.multiplo.label },
  ];

  const legendHtml = `
    <div style="margin-top: 8px; padding-top: 7px; border-top: 1px dashed #e2e8f0; display: flex; flex-wrap: wrap; gap: 10px; font-size: 8.5px; font-weight: 700; color: #475569; font-family: sans-serif;">
      ${legendItems
        .map(
          (item) => `
        <span style="display: inline-flex; align-items: center; gap: 4px;">
          <span style="display: inline-flex; align-items: center; justify-content: center; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 9999px; background: ${item.fill}; border: 1px solid ${item.stroke}; color: #ffffff; font-size: 7px; font-weight: 900;">${escapeHtml(item.code)}</span>
          <span>${escapeHtml(item.label)}</span>
        </span>
      `
        )
        .join('')}
    </div>
  `;

  if (activeMilestones.length === 0) {
    return legendHtml;
  }

  const notesHtml = `
    <div style="margin-top: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px;">
      <div style="font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-bottom: 5px; letter-spacing: 0.4px;">
        Marcos de Evolução Sinalizados no Gráfico (${activeMilestones.length} Competência(s))
      </div>
      <div style="display: flex; flex-direction: column; gap: 4px; font-size: 9px; color: #334155;">
        ${activeMilestones
          .map((m) =>
            m.events
              .map(
                (ev) => `
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <span style="display: inline-block; padding: 1px 6px; border-radius: 9999px; background: ${m.badgeBg}; color: ${m.badgeText}; border: 1px solid ${m.badgeBorder}; font-size: 8px; font-weight: 800; text-transform: uppercase;">
                  ${escapeHtml(m.shortCode)} ${escapeHtml(m.competenciaYM)} • ${escapeHtml(ev.displayType)}
                </span>
                <span style="font-weight: 700; color: #0f172a;">${escapeHtml(ev.summaryText)}</span>
                ${ev.observations && ev.observations !== ev.summaryText ? `<span style="color: #64748b;">(${escapeHtml(ev.observations)})</span>` : ''}
              </div>
            `
              )
              .join('')
          )
          .join('')}
      </div>
    </div>
  `;

  return legendHtml + notesHtml;
}

function renderCompetenciaMilestoneBadgesHtml(milestone?: CompetenciaMilestoneSummary): string {
  if (!milestone) return '';
  return `
    <div style="margin-top: 3px; display: flex; flex-wrap: wrap; gap: 3px;">
      ${milestone.events
        .map(
          (ev) => `
        <span style="display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 7.5px; font-weight: 800; text-transform: uppercase; background: ${milestone.badgeBg}; color: ${milestone.badgeText}; border: 1px solid ${milestone.badgeBorder};">
          ${escapeHtml(milestone.shortCode)} ${escapeHtml(ev.displayType)}
        </span>
      `
        )
        .join('')}
    </div>
  `;
}

function extractProfileLoanValues(p: Partial<Employee> | null | undefined): ProfilePdfLoanSummary {
  if (!p) return { totalTaken: 0, totalReceived: 0, balance: 0 };
  const rawTaken = Number(p.totalTaken ?? (p as Record<string, unknown>).loan_amount ?? 0);
  const rawReceived = Number(p.totalReceived ?? 0);
  const rawBalance = Number(p.balance ?? 0);
  return {
    totalTaken: Number.isFinite(rawTaken) ? rawTaken : 0,
    totalReceived: Number.isFinite(rawReceived) ? rawReceived : 0,
    balance: Number.isFinite(rawBalance) ? rawBalance : 0,
  };
}

/**
 * Resolve o resumo financeiro de Empréstimos Corporativos combinando resumo explícito,
 * campos do perfil atual e vínculo anterior unificado (ex.: transição CLT -> PJ).
 */
export function resolveEffectiveLoanSummary(
  profile: Partial<Employee> | null | undefined,
  explicitLoanSummary?: ProfilePdfLoanSummary | null,
  previousProfile?: Partial<Employee> | null,
  isUnified = true
): ProfilePdfLoanSummary | null {
  if (explicitLoanSummary) {
    const t = Number(explicitLoanSummary.totalTaken || 0);
    const r = Number(explicitLoanSummary.totalReceived || 0);
    const b = Number(explicitLoanSummary.balance || 0);
    if (t > 0 || r > 0 || b > 0) {
      return {
        totalTaken: Number.isFinite(t) ? t : 0,
        totalReceived: Number.isFinite(r) ? r : 0,
        balance: Number.isFinite(b) ? b : 0,
      };
    }
  }

  const own = extractProfileLoanValues(profile);
  const shouldIncludePrev = Boolean(isUnified && previousProfile && previousProfile.id !== profile?.id);
  const prev = shouldIncludePrev ? extractProfileLoanValues(previousProfile) : { totalTaken: 0, totalReceived: 0, balance: 0 };

  const totalTaken = own.totalTaken + prev.totalTaken;
  const totalReceived = own.totalReceived + prev.totalReceived;
  const balance = own.balance + prev.balance;

  if (totalTaken > 0 || totalReceived > 0 || balance > 0) {
    return { totalTaken, totalReceived, balance };
  }
  return null;
}

function buildLoanSummaryCardHtml(loan: ProfilePdfLoanSummary | null): string {
  if (!loan || (loan.totalTaken <= 0 && loan.totalReceived <= 0 && loan.balance <= 0)) {
    return '';
  }
  const statusBadge =
    loan.balance > 0
      ? '<span style="background: rgba(244,63,94,0.18); color: #fda4af; border: 1px solid rgba(244,63,94,0.35); padding: 2px 8px; border-radius: 999px; font-size: 9px; font-weight: 800; text-transform: uppercase;">Em Aberto</span>'
      : '<span style="background: rgba(16,185,129,0.18); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.35); padding: 2px 8px; border-radius: 999px; font-size: 9px; font-weight: 800; text-transform: uppercase;">Quitado</span>';

  return `
    <div style="margin-top: 14px; margin-bottom: 16px; background: #0f172a; border: 1px solid #1e293b; padding: 14px; border-radius: 8px; color: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #fbbf24; font-family: sans-serif; letter-spacing: 0.5px;">
          Resumo do Empréstimo Corporativo (Posição Financeira)
        </div>
        ${statusBadge}
      </div>
      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;">
        <div style="background: #1e293b; padding: 10px 12px; border-radius: 6px; border-left: 4px solid #f59e0b;">
          <span style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase; display: block; font-family: sans-serif;">Total Tomado</span>
          <span style="font-size: 13px; font-weight: 800; color: #fef08a; display: block; margin-top: 3px; font-family: sans-serif;">${formatCurrencyBrl(loan.totalTaken)}</span>
        </div>
        <div style="background: #1e293b; padding: 10px 12px; border-radius: 6px; border-left: 4px solid #10b981;">
          <span style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase; display: block; font-family: sans-serif;">Total Pago</span>
          <span style="font-size: 13px; font-weight: 800; color: #6ee7b7; display: block; margin-top: 3px; font-family: sans-serif;">${formatCurrencyBrl(loan.totalReceived)}</span>
        </div>
        <div style="background: #1e293b; padding: 10px 12px; border-radius: 6px; border-left: 4px solid #f43f5e;">
          <span style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase; display: block; font-family: sans-serif;">Saldo Devedor</span>
          <span style="font-size: 13px; font-weight: 800; color: #fda4af; display: block; margin-top: 3px; font-family: sans-serif;">${formatCurrencyBrl(loan.balance)}</span>
        </div>
      </div>
    </div>
  `;
}

/**
 * Resume e ordena cronologicamente parcelas de empréstimo por contrato para exibição executiva.
 */
export function summarizeLoanInstallments(
  installments: ProfilePdfLoanInstallment[] | null | undefined,
  referenceDate?: Date
): LoanInstallmentsStatementSummary {
  const safeList = Array.isArray(installments) ? installments : [];
  const dedupedMap = new Map<string, ProfilePdfLoanInstallment>();
  for (const item of safeList) {
    if (!item) continue;
    const key = item.id || `${item.contract_id || ''}|${item.due_date || ''}|${item.amount || 0}`;
    if (!dedupedMap.has(key)) {
      dedupedMap.set(key, item);
    }
  }

  const sorted = Array.from(dedupedMap.values()).sort((a, b) => {
    const cmpDate = String(a.due_date || '').localeCompare(String(b.due_date || ''));
    if (cmpDate !== 0) return cmpDate;
    const cmpContract = String(a.contract_id || '').localeCompare(String(b.contract_id || ''));
    if (cmpContract !== 0) return cmpContract;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  const groupedByContract = new Map<string, ProfilePdfLoanInstallment[]>();
  for (const item of sorted) {
    const cKey = item.contract_id || '__default__';
    const arr = groupedByContract.get(cKey) || [];
    arr.push(item);
    groupedByContract.set(cKey, arr);
  }

  const contractCounters = new Map<string, number>();
  const ref = referenceDate || new Date();
  const todayIso = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}-${String(ref.getDate()).padStart(2, '0')}`;

  let paidCount = 0;
  let paidAmount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let overdueCount = 0;
  let overdueAmount = 0;
  let postponedCount = 0;
  let postponedAmount = 0;
  let nextDueDate: string | null = null;
  let nextDueAmount = 0;

  const items: SummarizedLoanInstallmentItem[] = sorted.map((item) => {
    const cKey = item.contract_id || '__default__';
    const nextNum = (contractCounters.get(cKey) || 0) + 1;
    contractCounters.set(cKey, nextNum);

    const groupLen = groupedByContract.get(cKey)?.length || 1;
    const declaredTotal = Number(item.contract_installments || 0);
    const totalInContract = declaredTotal >= groupLen ? declaredTotal : groupLen;
    const installmentLabel = `${nextNum}/${totalInContract}`;

    const rawAmount = Number(item.amount || 0);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;
    const st = String(item.status || 'PENDENTE').trim().toUpperCase();
    const dueIso = String(item.due_date || '').slice(0, 10);
    const isOverdue = st === 'PENDENTE' && Boolean(dueIso) && dueIso < todayIso;

    let statusLabel = 'Pendente';
    if (st === 'PAGO') {
      statusLabel = 'Pago';
      paidCount += 1;
      paidAmount += amount;
    } else if (st === 'POSTERGADO') {
      statusLabel = 'Postergado';
      postponedCount += 1;
      postponedAmount += amount;
    } else {
      pendingCount += 1;
      pendingAmount += amount;
      if (isOverdue) {
        statusLabel = 'Em Atraso';
        overdueCount += 1;
        overdueAmount += amount;
      }
      if (!nextDueDate && dueIso) {
        nextDueDate = dueIso;
        nextDueAmount = amount;
      }
    }

    return {
      ...item,
      amount,
      installmentNumber: nextNum,
      contractTotalInstallments: totalInContract,
      installmentLabel,
      isOverdue,
      statusLabel,
    };
  });

  return {
    totalCount: items.length,
    paidCount,
    paidAmount,
    pendingCount,
    pendingAmount,
    overdueCount,
    overdueAmount,
    postponedCount,
    postponedAmount,
    nextDueDate,
    nextDueAmount,
    items,
  };
}

function buildLoanInstallmentsStatementHtml(
  installments: ProfilePdfLoanInstallment[] | null | undefined,
  referenceDate?: Date
): string {
  const summary = summarizeLoanInstallments(installments, referenceDate);
  if (summary.items.length === 0) return '';

  const rowsHtml = summary.items
    .map((item) => {
      const badgeStyle =
        item.statusLabel === 'Pago'
          ? 'background: #dcfce7; color: #166534; border: 1px solid #86efac;'
          : item.statusLabel === 'Em Atraso'
            ? 'background: #ffe4e6; color: #be123c; border: 1px solid #fda4af;'
            : item.statusLabel === 'Postergado'
              ? 'background: #fef3c7; color: #92400e; border: 1px solid #fde68a;'
              : 'background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;';

      const paidCol =
        item.statusLabel === 'Pago'
          ? formatDateBr(item.paid_date || item.due_date)
          : item.statusLabel === 'Postergado' && item.postponed_to
            ? `Adi. ${formatDateBr(item.postponed_to)}`
            : '-';

      return `
        <tr>
          <td><strong>${escapeHtml(item.installmentLabel)}</strong></td>
          <td>${escapeHtml(formatDateBr(item.due_date))}</td>
          <td>${escapeHtml(paidCol)}</td>
          <td style="text-align: right; font-weight: 700;">${formatCurrencyBrl(item.amount)}</td>
          <td style="text-align: center;">
            <span style="display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 9px; font-weight: 800; text-transform: uppercase; ${badgeStyle}">
              ${escapeHtml(item.statusLabel)}
            </span>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <div style="margin-top: 10px; margin-bottom: 16px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; background: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px;">
        <div style="font-size: 10.5px; font-weight: 800; text-transform: uppercase; color: #0f172a; letter-spacing: 0.4px;">
          Extrato Resumido de Parcelas (${summary.totalCount} Parcela${summary.totalCount === 1 ? '' : 's'})
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px; font-size: 9.5px; font-weight: 700;">
          <span style="background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; padding: 2px 8px; border-radius: 999px;">Pagas: ${summary.paidCount} (${formatCurrencyBrl(summary.paidAmount)})</span>
          <span style="background: #fffbeb; color: #92400e; border: 1px solid #fde68a; padding: 2px 8px; border-radius: 999px;">Pendentes: ${summary.pendingCount} (${formatCurrencyBrl(summary.pendingAmount)})</span>
          ${summary.overdueCount > 0 ? `<span style="background: #ffe4e6; color: #be123c; border: 1px solid #fda4af; padding: 2px 8px; border-radius: 999px;">Em Atraso: ${summary.overdueCount}</span>` : ''}
          ${summary.nextDueDate ? `<span style="background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; padding: 2px 8px; border-radius: 999px;">Próx. Venc.: ${escapeHtml(formatDateBr(summary.nextDueDate))}</span>` : ''}
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Parcela</th>
            <th>Vencimento</th>
            <th>Data Pgto / Obs.</th>
            <th style="text-align: right;">Valor Parcela</th>
            <th style="text-align: center;">Situação</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

export function buildSingleProfileAuditPdfHtml(params: ProfileAuditPdfParams): string {
  const {
    profile,
    sortedCosts: rawSortedCosts,
    includeCostsChart,
    history = [],
    costBasis = 'both',
    companyLogoUrl,
    generatedAt,
  } = params;
  const identity = resolveProfilePdfIdentity(profile);
  const sortedCosts = filterRelevantProfileCosts(rawSortedCosts, profile);
  const costTotals = computeProfileCostTotals(sortedCosts, costBasis, identity.isPJ);
  const basisLabels = getCostBasisLabels(costBasis, identity.isPJ);
  const milestoneMap = buildCompetenciaMilestoneMap(history, identity.isPJ);
  const now = generatedAt || new Date();
  const prevContrato = Number(profile.remuneration_fixed || profile.remuneration || 0);
  const totalPrevisto = prevContrato * sortedCosts.length;
  const totalReal = costTotals ? costTotals.realCost : 0;
  const diffTotal = totalReal - totalPrevisto;
  const avgMonthlyCost = costTotals && sortedCosts.length > 0 ? costTotals.realCost / sortedCosts.length : 0;

  const headerLeftHtml = identity.isPJ
    ? `
      <div>
        <span style="background: #f0fdfa; color: #134e4a; border: 1px solid #99f6e4; padding: 2px 7px; border-radius: 6px; font-size: 9px; font-weight: 800; text-transform: uppercase; display: inline-block; margin-bottom: 3px;">
          Auditoria de Faturamento &amp; Custos por Competência (PJ)
        </span>
        <h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">${escapeHtml(identity.headerTitle)}</h1>
        <p style="margin: 2px 0 0 0; color: #475569; font-size: 10.5px; font-weight: 600;">
          CNPJ: <strong>${escapeHtml(identity.cnpj || '-')}</strong> &nbsp;|&nbsp; Regime: <strong>${escapeHtml(identity.regimeLabel)}</strong>
        </p>
        <p style="margin: 2px 0 0 0; color: #64748b; font-size: 10.5px; font-weight: 600;">
          Escopo: <strong>${escapeHtml(profile.job_role || 'Não especificado')}</strong> &nbsp;|&nbsp; Empresa Contratante: <strong>${escapeHtml(profile.company || 'MarBR')}</strong>
        </p>
      </div>
    `
    : `
      <div style="display: flex; align-items: center; gap: 14px;">
        ${identity.showPhoto && identity.photoUrl ? `<img src="${escapeHtml(identity.photoUrl)}" style="width: 58px; height: 58px; border-radius: 50%; object-fit: cover; border: 2px solid #f59e0b;" />` : ''}
        <div>
          <span style="background: #fef3c7; color: #92400e; border: 1px solid #fde68a; padding: 2px 7px; border-radius: 6px; font-size: 9px; font-weight: 800; text-transform: uppercase; display: inline-block; margin-bottom: 3px;">
            Auditoria de Faturamento &amp; Custos por Competência
          </span>
          <h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">${escapeHtml(identity.headerTitle)}</h1>
          <p style="margin: 2px 0 0 0; color: #64748b; font-size: 11px; font-weight: 600;">
            Escopo: <strong>${escapeHtml(profile.job_role || 'Não especificado')}</strong> &nbsp;|&nbsp; Regime: <strong>${escapeHtml(identity.regimeLabel)}</strong> &nbsp;|&nbsp; Empresa: <strong>${escapeHtml(profile.company || 'MarBR')}</strong>
          </p>
        </div>
      </div>
    `;

  const pjLegalRepCardHtml = identity.isPJ
    ? `
      <div style="margin-bottom: 14px; background: #f8fafc; border: 1px solid #cbd5e1; border-left: 4px solid #0f766e; padding: 10px 12px; border-radius: 8px;">
        <div style="font-size: 9.5px; font-weight: 800; text-transform: uppercase; color: #134e4a; margin-bottom: 6px; letter-spacing: 0.4px;">
          Responsável Legal pelo CNPJ
        </div>
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
          <div>
            <span style="font-size: 8.5px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Nome do Responsável Legal</span>
            <span style="font-size: 11.5px; font-weight: 700; color: #0f172a;">${escapeHtml(identity.legalRepresentative.name)}</span>
          </div>
          <div>
            <span style="font-size: 8.5px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">CPF do Responsável Legal</span>
            <span style="font-size: 11.5px; font-weight: 700; color: #0f172a;">${escapeHtml(identity.legalRepresentative.cpf || '-')}</span>
          </div>
          ${identity.legalRepresentative.rg ? `
            <div>
              <span style="font-size: 8.5px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">RG do Responsável Legal</span>
              <span style="font-size: 11.5px; font-weight: 700; color: #0f172a;">${escapeHtml(identity.legalRepresentative.rg)}</span>
            </div>
          ` : ''}
        </div>
      </div>
    `
    : '';

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Relatório de Auditoria — ${escapeHtml(identity.headerTitle)}</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 25px; line-height: 1.5; font-size: 11.5px; }
        .header { border-bottom: 2px solid ${identity.isPJ ? '#0f766e' : '#f59e0b'}; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
        .badge-source { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; text-transform: uppercase; border: 1px solid transparent; }
        .badge-status { display: inline-block; padding: 2px 6px; border-radius: 9999px; font-size: 9px; font-weight: 800; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 11px; }
        th { background: #f8fafc; color: #475569; font-weight: 700; text-transform: uppercase; font-size: 9px; text-align: left; padding: 7px 5px; border-bottom: 2px solid #e2e8f0; }
        td { padding: 7px 5px; border-bottom: 1px solid #f1f5f9; color: #334155; }
        @media print { body { margin: 12px; } }
      </style>
    </head>
    <body>
      <div class="header">
        ${headerLeftHtml}
        <div style="text-align: right; display: flex; flex-direction: column; align-items: flex-end; justify-content: center; gap: 4px;">
          ${companyLogoUrl ? `<img src="${escapeHtml(companyLogoUrl)}" style="max-height: 42px; max-width: 150px; object-fit: contain;" />` : ''}
          <p style="font-size: 9.5px; color: #94a3b8; margin: 0;">Emitido em ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR')}</p>
        </div>
      </div>

      ${pjLegalRepCardHtml}

      <!-- Cards de Resumo Executivo da Auditoria -->
      <div style="margin-bottom: 16px; background: #fffdf5; border: 1.5px solid #fde68a; padding: 12px; border-radius: 8px;">
        <div style="font-size: 10.5px; font-weight: 800; text-transform: uppercase; color: #92400e; margin-bottom: 8px; border-bottom: 1px solid #fef3c7; padding-bottom: 4px; display: flex; justify-content: space-between;">
          <span>Painel de Conciliação e Auditoria Financeira • ${escapeHtml(basisLabels.criterionBadge)}</span>
          <span>${sortedCosts.length} Competência(s) Auditada(s)</span>
        </div>
        <div style="display: grid; grid-template-columns: repeat(${basisLabels.showDualColumns ? 5 : 4}, 1fr); gap: 8px;">
          <div style="background: #ffffff; padding: 8px 10px; border-radius: 6px; border-left: 3px solid #f59e0b;">
            <span style="font-size: 9px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Previsto Mensal (Contrato)</span>
            <span style="font-size: 13px; font-weight: 800; color: #0f172a; display: block; margin-top: 2px;">${formatCurrencyBrl(prevContrato)}</span>
          </div>
          <div style="background: #ffffff; padding: 8px 10px; border-radius: 6px; border-left: 3px solid #10b981;">
            <span style="font-size: 9px; font-weight: 700; color: #047857; text-transform: uppercase; display: block;">${escapeHtml(basisLabels.avgLabel)}</span>
            <span style="font-size: 13px; font-weight: 800; color: #047857; display: block; margin-top: 2px;">${formatCurrencyBrl(avgMonthlyCost)}</span>
          </div>
          ${basisLabels.showDualColumns && costTotals ? `
            <div style="background: #ecfdf5; padding: 8px 10px; border-radius: 6px; border-left: 3px solid #059669;">
              <span style="font-size: 9px; font-weight: 700; color: #065f46; text-transform: uppercase; display: block;">Total Recebido Colaborador</span>
              <span style="font-size: 13px; font-weight: 800; color: #047857; display: block; margin-top: 2px;">${formatCurrencyBrl(costTotals.employeeReceivedTotal || 0)}</span>
            </div>
          ` : ''}
          <div style="background: ${basisLabels.showDualColumns ? '#fef3c7' : '#ffffff'}; padding: 8px 10px; border-radius: 6px; border-left: 3px solid #b45309;">
            <span style="font-size: 9px; font-weight: 700; color: #92400e; text-transform: uppercase; display: block;">${escapeHtml(basisLabels.totalLabel)}</span>
            <span style="font-size: 13px; font-weight: 800; color: #b45309; display: block; margin-top: 2px;">${formatCurrencyBrl(totalReal)}</span>
          </div>
          <div style="background: ${Math.abs(diffTotal) < 0.01 ? '#ecfdf5' : diffTotal > 0 ? '#fff1f2' : '#f0f9ff'}; padding: 8px 10px; border-radius: 6px; border-left: 3px solid ${Math.abs(diffTotal) < 0.01 ? '#10b981' : diffTotal > 0 ? '#f43f5e' : '#0284c7'};">
            <span style="font-size: 9px; font-weight: 700; color: ${Math.abs(diffTotal) < 0.01 ? '#047857' : diffTotal > 0 ? '#be123c' : '#0369a1'}; text-transform: uppercase; display: block;">Divergência Acumulada</span>
            <span style="font-size: 13px; font-weight: 800; color: ${Math.abs(diffTotal) < 0.01 ? '#047857' : diffTotal > 0 ? '#be123c' : '#0369a1'}; display: block; margin-top: 2px;">
              ${diffTotal > 0 ? '+' : ''}${formatCurrencyBrl(diffTotal)}
            </span>
          </div>
        </div>
      </div>

      ${includeCostsChart && sortedCosts.length > 0 ? `
        <div style="margin-top: 10px; margin-bottom: 14px; background: #ffffff; border: 1px solid #cbd5e1; padding: 10px; border-radius: 8px; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
          <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-bottom: 8px; font-family: sans-serif;">
            Evolução do Custo Histórico por Competência (Com Sinalização de Alterações Contratuais / Evolução)
          </div>
          ${buildEvolutionSvgChart(sortedCosts, { minWidth: 540, barMaxH: 85, baseY: 145, svgH: 220, topY: 26, xOffset: 35 }, milestoneMap, costBasis, identity.isPJ)}
          ${buildChartMilestoneLegendAndNotesHtml(sortedCosts, milestoneMap)}
        </div>
      ` : ''}

      <table>
        <thead>
          <tr>
            <th>Competência</th>
            <th>Regime</th>
            <th>Fonte / Origem</th>
            <th>Previsto</th>
            <th>Fixo Real</th>
            <th>Bônus/Comissão</th>
            <th>${identity.isPJ ? 'Conectiv./Reemb.' : basisLabels.showFgtsColumn ? 'Benef./Encargos' : 'Benefícios'}</th>
            <th>${identity.isPJ ? 'Glosas/Deduções' : 'Descontos'}</th>
            ${basisLabels.showDualColumns ? '<th style="text-align: right;">Recebido Colab.</th>' : ''}
            ${!basisLabels.showDualColumns ? `<th style="text-align: right;">${escapeHtml(basisLabels.columnLabel)}</th>` : ''}
            <th style="text-align: right;">Diferença</th>
            <th style="text-align: center;">Status</th>
            <th>Observação</th>
            ${basisLabels.showDualColumns ? `<th style="text-align: right;">${escapeHtml(basisLabels.columnLabel)}</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${sortedCosts
            .map((c) => {
              const cReal = resolveProfileCostAmount(c, costBasis, identity.isPJ);
              const cReceived = basisLabels.showDualColumns ? resolveProfileCostAmount(c, 'employee_received', false) : 0;
              const diff = cReal - prevContrato;
              const isMatch = Math.abs(diff) < 0.01;
              const badgeOrigem = getCostOrigemBadgeStyle(c.origem);
              const benEnc = identity.isPJ
                ? c.valor_ajuda_custo || 0
                : (c.valor_vr || 0) + (c.valor_vt || 0) + (c.valor_cesta || 0) + (c.valor_ajuda_custo || 0) + (basisLabels.showFgtsColumn ? (c.valor_fgts || 0) : 0);
              const varTotal = (c.valor_bonus || 0) + (c.valor_comissao || 0);
              const compYM = String(c.competencia || '').slice(0, 7);
              const rowMilestone = milestoneMap[compYM];
              return `
                <tr>
                  <td>
                    <strong>${escapeHtml(compYM)}</strong>
                    ${renderCompetenciaMilestoneBadgesHtml(rowMilestone)}
                  </td>
                  <td>${escapeHtml(c.vinculo_tipo)}</td>
                  <td>
                    <span class="badge-source" style="background: ${badgeOrigem.bg}; color: ${badgeOrigem.color}; border-color: ${badgeOrigem.border};">
                      ${escapeHtml(formatCostOrigem(c.origem))}
                    </span>
                  </td>
                  <td>${formatCurrencyBrl(prevContrato)}</td>
                  <td>${formatCurrencyBrl(c.valor_fixo || 0)}</td>
                  <td>${formatCurrencyBrl(varTotal)}</td>
                  <td>${formatCurrencyBrl(benEnc)}</td>
                  <td>${formatCurrencyBrl(c.valor_descontos || 0)}</td>
                  ${basisLabels.showDualColumns ? `<td style="text-align: right; font-weight: 700; color: #047857;">${formatCurrencyBrl(cReceived)}</td>` : ''}
                  ${!basisLabels.showDualColumns ? `<td style="text-align: right; font-weight: 700; color: #b45309;">${formatCurrencyBrl(cReal)}</td>` : ''}
                  <td style="text-align: right; font-weight: 700; color: ${isMatch ? '#047857' : diff > 0 ? '#b91c1c' : '#0369a1'};">
                    ${diff > 0 ? '+' : ''}${formatCurrencyBrl(diff)}
                  </td>
                  <td style="text-align: center;">
                    <span class="badge-status" style="background: ${isMatch ? '#ecfdf5' : diff > 0 ? '#fff1f2' : '#f0f9ff'}; color: ${isMatch ? '#047857' : diff > 0 ? '#be123c' : '#0369a1'}; border: 1px solid ${isMatch ? '#a7f3d0' : diff > 0 ? '#fecdd3' : '#bae6fd'};">
                      ${isMatch ? 'Conciliado' : diff > 0 ? 'Acima (+)' : 'Abaixo (-)'}
                    </span>
                  </td>
                  <td style="font-size: 10px; color: #64748b;">${escapeHtml(c.observacao || '-')}</td>
                  ${basisLabels.showDualColumns ? `<td style="text-align: right; font-weight: 800; color: #b45309;">${formatCurrencyBrl(cReal)}</td>` : ''}
                </tr>
              `;
            })
            .join('')}
        </tbody>
        ${costTotals ? `
          <tfoot>
            <tr style="background: #fffbeb; font-weight: 800; color: #92400e; border-top: 2px solid #fde68a;">
              <td colspan="3">TOTAL ACUMULADO (${sortedCosts.length} COMPETÊNCIAS)</td>
              <td>${formatCurrencyBrl(totalPrevisto)}</td>
              <td>${formatCurrencyBrl(costTotals.fixed)}</td>
              <td>${formatCurrencyBrl(costTotals.bonus + costTotals.comissao)}</td>
              <td>${formatCurrencyBrl(identity.isPJ ? costTotals.ajudaCusto : costTotals.beneficios + (basisLabels.showFgtsColumn ? costTotals.fgts : 0))}</td>
              <td>${formatCurrencyBrl(costTotals.descontos)}</td>
              ${basisLabels.showDualColumns ? `<td style="text-align: right; font-size: 12px; color: #047857;">${formatCurrencyBrl(costTotals.employeeReceivedTotal || 0)}</td>` : ''}
              ${!basisLabels.showDualColumns ? `<td style="text-align: right; font-size: 12px; color: #b45309;">${formatCurrencyBrl(costTotals.realCost)}</td>` : ''}
              <td style="text-align: right; font-size: 12px; color: ${Math.abs(diffTotal) < 0.01 ? '#047857' : diffTotal > 0 ? '#be123c' : '#0369a1'};">
                ${diffTotal > 0 ? '+' : ''}${formatCurrencyBrl(diffTotal)}
              </td>
              <td style="text-align: center;">${Math.abs(diffTotal) < 0.01 ? '100% OK' : 'Divergente'}</td>
              <td>-</td>
              ${basisLabels.showDualColumns ? `<td style="text-align: right; font-size: 12px; color: #b45309;">${formatCurrencyBrl(costTotals.realCost)}</td>` : ''}
            </tr>
          </tfoot>
        ` : ''}
      </table>
      <script>
        window.onload = function() { window.print(); };
      </script>
    </body>
    </html>
  `;
}

export interface SingleProfileAuditCsvParams {
  profile: Partial<Employee>;
  sortedCosts: MonthlyCost[];
  costBasis?: ProfileCostBasis;
  generatedAt?: Date;
}

export function buildSingleProfileAuditCsv(params: SingleProfileAuditCsvParams): string {
  const { profile, sortedCosts: rawSortedCosts, costBasis = 'both', generatedAt } = params;
  const now = generatedAt || new Date();
  const identity = resolveProfilePdfIdentity(profile);
  const sanitize = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const fmtDec = (val: number) => Number(val || 0).toFixed(2).replace('.', ',');
  const prevContrato = Number(profile.remuneration_fixed || profile.remuneration || 0);
  const filteredCosts = [...filterRelevantProfileCosts(rawSortedCosts || [], profile)].sort((a, b) =>
    String(a.competencia || '').localeCompare(String(b.competencia || ''))
  );
  const effectiveBasis: ProfileCostBasis = costBasis || 'both';
  const costTotals = computeProfileCostTotals(filteredCosts, effectiveBasis, identity.isPJ);
  const basisLabels = getCostBasisLabels(effectiveBasis, identity.isPJ);
  const isDualCsv = !identity.isPJ && effectiveBasis === 'both';
  const showFgts = !identity.isPJ && (effectiveBasis === 'company_disbursement' || isDualCsv);

  let csv = '';
  csv += `"RELATÓRIO DE AUDITORIA DE FATURAMENTO E CUSTOS POR COMPETÊNCIA"\n`;
  if (identity.isPJ) {
    csv += `"Contratada (Razão Social): ${String(identity.headerTitle || '').replace(/"/g, '""')}"\n`;
    csv += `"CNPJ: ${String(identity.cnpj || '-').replace(/"/g, '""')}"\n`;
    csv += `"Responsável Legal pelo CNPJ: ${String(identity.legalRepresentative.name || '-').replace(/"/g, '""')}"\n`;
    csv += `"CPF do Responsável Legal: ${String(identity.legalRepresentative.cpf || '-').replace(/"/g, '""')}"\n`;
  } else {
    csv += `"Contratado: ${String(identity.headerTitle || '').replace(/"/g, '""')}"\n`;
    csv += `"CPF / CNPJ: ${String(profile.document_id || profile.pj_type || '-').replace(/"/g, '""')}"\n`;
  }
  csv += `"Empresa Contratante: ${String(profile.company || 'MarBR').replace(/"/g, '""')}"\n`;
  csv += `"Regime Contratual: ${String(identity.regimeLabel || '-').replace(/"/g, '""')}"\n`;
  csv += `"Escopo / Função: ${String(profile.job_role || '-').replace(/"/g, '""')}"\n`;
  csv += `"Valor Contratual Previsto: R$ ${fmtDec(prevContrato)}"\n`;
  csv += `"Critério: ${String(basisLabels.criterionBadge || '').replace(/"/g, '""')}"\n`;
  csv += `"Data de Emissão: ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR')}"\n\n`;

  csv += isDualCsv
    ? `Competência;Regime;Fonte / Origem da Informação;Valor Previsto Contrato;Valor Fixo Real;Bônus;Comissão;Horas Extras;Benefícios;FGTS;13º & Férias;Glosas / Descontos;Recebido Colab.;Diferença (Real - Previsto);Status Auditoria;Observações;Desembolso Empresa\n`
    : `Competência;Regime;Fonte / Origem da Informação;Valor Previsto Contrato;Valor Fixo Real;Bônus;Comissão;Horas Extras;Benefícios${showFgts ? ';FGTS' : ''};13º & Férias;Glosas / Descontos;${basisLabels.columnLabel};Diferença (Real - Previsto);Status Auditoria;Observações\n`;

  filteredCosts.forEach((c) => {
    const cReal = resolveProfileCostAmount(c, effectiveBasis, identity.isPJ);
    const cReceived = isDualCsv ? resolveProfileCostAmount(c, 'employee_received', false) : 0;
    const diff = cReal - prevContrato;
    const statusAuditoria =
      Math.abs(diff) < 0.01 ? 'Conciliado' : diff > 0 ? 'Acima do Previsto (+)' : 'Abaixo do Previsto (-)';
    const origemLabel = formatCostOrigem(c.origem);
    const ben =
      Number(c.valor_vr || 0) +
      Number(c.valor_vt || 0) +
      Number(c.valor_cesta || 0) +
      Number(c.valor_ajuda_custo || 0);
    const decFer = Number(c.valor_decimo_terceiro || 0) + Number(c.valor_ferias || 0);

    if (isDualCsv) {
      csv += `${sanitize(String(c.competencia || '').slice(0, 7))};${sanitize(c.vinculo_tipo)};${sanitize(origemLabel)};${fmtDec(prevContrato)};${fmtDec(c.valor_fixo || 0)};${fmtDec(c.valor_bonus || 0)};${fmtDec(c.valor_comissao || 0)};${fmtDec(c.valor_hora_extra || 0)};${fmtDec(ben)};${fmtDec(c.valor_fgts || 0)};${fmtDec(decFer)};${fmtDec(c.valor_descontos || 0)};${fmtDec(cReceived)};${fmtDec(diff)};${sanitize(statusAuditoria)};${sanitize(c.observacao || '')};${fmtDec(cReal)}\n`;
    } else {
      csv += `${sanitize(String(c.competencia || '').slice(0, 7))};${sanitize(c.vinculo_tipo)};${sanitize(origemLabel)};${fmtDec(prevContrato)};${fmtDec(c.valor_fixo || 0)};${fmtDec(c.valor_bonus || 0)};${fmtDec(c.valor_comissao || 0)};${fmtDec(c.valor_hora_extra || 0)};${fmtDec(ben)}${showFgts ? ';' + fmtDec(c.valor_fgts || 0) : ''};${fmtDec(decFer)};${fmtDec(c.valor_descontos || 0)};${fmtDec(cReal)};${fmtDec(diff)};${sanitize(statusAuditoria)};${sanitize(c.observacao || '')}\n`;
    }
  });

  if (costTotals) {
    const totalPrevisto = prevContrato * filteredCosts.length;
    const diffTotal = costTotals.realCost - totalPrevisto;
    const statusTotal =
      Math.abs(diffTotal) < 0.01 ? 'Conciliado' : diffTotal > 0 ? 'Acima do Previsto (+)' : 'Abaixo do Previsto (-)';

    if (isDualCsv) {
      csv += `TOTAL ACUMULADO (${filteredCosts.length} COMPETÊNCIAS);-;TOTAL;${fmtDec(totalPrevisto)};${fmtDec(costTotals.fixed)};${fmtDec(costTotals.bonus)};${fmtDec(costTotals.comissao)};${fmtDec(costTotals.horaExtra)};${fmtDec(costTotals.beneficios)};${fmtDec(costTotals.fgts)};${fmtDec(costTotals.decimo + costTotals.ferias)};${fmtDec(costTotals.descontos)};${fmtDec(costTotals.employeeReceivedTotal ?? costTotals.realCost)};${fmtDec(diffTotal)};${sanitize(statusTotal)};-;${fmtDec(costTotals.realCost)}\n`;
    } else {
      csv += `TOTAL ACUMULADO (${filteredCosts.length} COMPETÊNCIAS);-;TOTAL;${fmtDec(totalPrevisto)};${fmtDec(costTotals.fixed)};${fmtDec(costTotals.bonus)};${fmtDec(costTotals.comissao)};${fmtDec(costTotals.horaExtra)};${fmtDec(costTotals.beneficios)}${showFgts ? ';' + fmtDec(costTotals.fgts) : ''};${fmtDec(costTotals.decimo + costTotals.ferias)};${fmtDec(costTotals.descontos)};${fmtDec(costTotals.realCost)};${fmtDec(diffTotal)};${sanitize(statusTotal)};-\n`;
    }
  }

  return csv;
}

export function buildSingleProfileFullPdfHtml(params: ProfileFullPdfParams): string {
  const {
    profile,
    history,
    sortedCosts: rawSortedCosts,
    loanSummary,
    loanInstallments = [],
    previousProfile,
    isUnifiedExport,
    previousTenureLabel,
    currentTenureLabel,
    combinedTenureLabel,
    remBrutoLabel,
    options,
    companyLogoUrl,
    generatedAt,
  } = params;

  const identity = resolveProfilePdfIdentity(profile);
  const isPJ = identity.isPJ;
  const costBasis: ProfileCostBasis = options.costBasis || 'both';
  const sortedCosts = filterRelevantProfileCosts(rawSortedCosts, profile, previousProfile, isUnifiedExport);
  const costTotals = computeProfileCostTotals(sortedCosts, costBasis, isPJ);
  const basisLabels = getCostBasisLabels(costBasis, isPJ);
  const milestoneMap = buildCompetenciaMilestoneMap(history, isPJ);
  const now = generatedAt || new Date();

  const headerLeftHtml = isPJ
    ? `
      <div>
        <h1 style="font-size: 22px; margin: 0; color: #0f172a; font-weight: 800;">${escapeHtml(identity.headerTitle)}</h1>
        <p style="margin: 3px 0 0 0; color: #0f766e; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
          Ficha do Prestador de Serviços (PJ) • ${escapeHtml(profile.job_role || 'Escopo Especializado')}
        </p>
        ${isUnifiedExport && previousProfile ? `<div style="margin-top: 4px;"><span style="background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; padding: 2px 8px; border-radius: 9999px; font-size: 9px; font-weight: 800; text-transform: uppercase;">✦ Histórico Unificado (${escapeHtml(previousProfile.linkType || 'CLT')} + ${escapeHtml(identity.regimeLabel)})</span></div>` : ''}
        <p style="margin: 3px 0 0 0; color: #334155; font-size: 11px; font-weight: 600;">
          CNPJ: <strong>${escapeHtml(identity.cnpj || '-')}</strong> &nbsp;|&nbsp; Regime: <strong>${escapeHtml(identity.regimeLabel)}</strong> &nbsp;|&nbsp; Empresa Contratante: <strong style="color: #b45309;">${escapeHtml(profile.company || 'MarBR')}</strong>
        </p>
      </div>
    `
    : `
      <div style="display: flex; align-items: center; gap: 15px;">
        ${identity.showPhoto && identity.photoUrl ? `<img src="${escapeHtml(identity.photoUrl)}" style="width: 64px; height: 64px; border-radius: 50%; object-fit: cover; border: 2.5px solid #f59e0b; box-shadow: 0 2px 6px rgba(0,0,0,0.15);" />` : ''}
        <div>
          <h1 style="font-size: 22px; margin: 0; color: #0f172a; font-weight: 800;">${escapeHtml(identity.headerTitle)}</h1>
          <p style="margin: 3px 0 0 0; color: #64748b; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
            Ficha Cadastral Executiva • ${escapeHtml(profile.job_role || 'Função não informada')}
          </p>
          ${isUnifiedExport && previousProfile ? `<div style="margin-top: 4px;"><span style="background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; padding: 2px 8px; border-radius: 9999px; font-size: 9px; font-weight: 800; text-transform: uppercase;">✦ Histórico Unificado (${escapeHtml(previousProfile.linkType || 'CLT')} + ${escapeHtml(identity.regimeLabel)})</span></div>` : ''}
          <p style="margin: 2px 0 0 0; color: #334155; font-size: 11px; font-weight: 600;">
            Empresa Contratante: <strong style="color: #b45309;">${escapeHtml(profile.company || 'MarBR')}</strong> &nbsp;|&nbsp; Regime: <strong>${escapeHtml(identity.regimeLabel)}</strong>
          </p>
        </div>
      </div>
    `;

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>${isPJ ? 'Ficha do Prestador (PJ)' : 'Ficha Cadastral'} — ${escapeHtml(identity.headerTitle)}</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 30px; line-height: 1.5; font-size: 13px; }
        .header { border-bottom: 2px solid ${isPJ ? '#0f766e' : '#f59e0b'}; padding-bottom: 15px; margin-bottom: 25px; display: flex; justify-content: space-between; align-items: flex-end; }
        .header h1 { font-size: 22px; margin: 0; color: #0f172a; font-weight: 800; }
        .header p { margin: 4px 0 0 0; color: #64748b; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
        .section { margin-bottom: 25px; page-break-inside: avoid; }
        .section-title { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: ${isPJ ? '#134e4a' : '#b45309'}; background: ${isPJ ? '#f0fdfa' : '#fffbeb'}; padding: 6px 10px; border-left: 4px solid ${isPJ ? '#0f766e' : '#f59e0b'}; border-radius: 4px; margin-bottom: 12px; }
        .sub-block { margin-top: 12px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-left: 3px solid #0f766e; border-radius: 6px; }
        .sub-block-title { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #134e4a; margin-bottom: 8px; }
        .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px 24px; }
        .field { display: flex; flex-direction: column; }
        .field-label { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px; }
        .field-value { font-size: 13px; font-weight: 600; color: #1e293b; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
        th { background: #f8fafc; color: #475569; font-weight: 700; text-transform: uppercase; font-size: 10px; text-align: left; padding: 8px; border-bottom: 2px solid #e2e8f0; }
        td { padding: 8px; border-bottom: 1px solid #f1f5f9; color: #334155; }
        @media print { body { margin: 15px; } }
      </style>
    </head>
    <body>
      <div class="header">
        ${headerLeftHtml}
        <div style="text-align: right; display: flex; flex-direction: column; align-items: flex-end; justify-content: center; gap: 6px;">
          ${companyLogoUrl ? `<img src="${escapeHtml(companyLogoUrl)}" style="max-height: 48px; max-width: 170px; object-fit: contain;" />` : ''}
          <p style="font-size: 10px; color: #94a3b8; margin: 0;">Emitido em ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR')}</p>
        </div>
      </div>
  `;

  if (options.includePersonal) {
    if (isPJ) {
      html += `
        <div class="section">
          <div class="section-title">1. Identificação da Pessoa Jurídica (Contratada)</div>
          <div class="grid">
            <div class="field"><span class="field-label">Razão Social</span><span class="field-value">${escapeHtml(identity.corporateName || '-')}</span></div>
            <div class="field"><span class="field-label">CNPJ</span><span class="field-value">${escapeHtml(identity.cnpj || '-')}</span></div>
            <div class="field"><span class="field-label">Regime Tributário / Contratual</span><span class="field-value">${escapeHtml(identity.regimeLabel)}</span></div>
            <div class="field"><span class="field-label">Nível / Camada</span><span class="field-value">${escapeHtml(profile.camada || profile.nivel || '-')}</span></div>
            <div class="field"><span class="field-label">Grau</span><span class="field-value">${escapeHtml(profile.grau || '-')}</span></div>
          </div>

          <div class="sub-block">
            <div class="sub-block-title">Responsável Legal pelo CNPJ (Dados Pessoais)</div>
            <div class="grid">
              <div class="field"><span class="field-label">Nome do Responsável Legal</span><span class="field-value">${escapeHtml(identity.legalRepresentative.name)}</span></div>
              <div class="field"><span class="field-label">CPF do Responsável Legal</span><span class="field-value">${escapeHtml(identity.legalRepresentative.cpf || '-')}</span></div>
              <div class="field"><span class="field-label">RG do Responsável Legal</span><span class="field-value">${escapeHtml(identity.legalRepresentative.rg || '-')}</span></div>
              ${identity.legalRepresentative.gender ? `<div class="field"><span class="field-label">Gênero</span><span class="field-value">${escapeHtml(identity.legalRepresentative.gender)}</span></div>` : ''}
            </div>
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="section">
          <div class="section-title">1. Identificação e Dados Pessoais</div>
          <div class="grid">
            <div class="field"><span class="field-label">Nome Completo</span><span class="field-value">${escapeHtml(profile.name || '-')}</span></div>
            <div class="field"><span class="field-label">CPF</span><span class="field-value">${escapeHtml(profile.document_id || '-')}</span></div>
            <div class="field"><span class="field-label">RG</span><span class="field-value">${escapeHtml(profile.document_rg || '-')}</span></div>
            <div class="field"><span class="field-label">Gênero</span><span class="field-value">${escapeHtml(profile.gender || '-')}</span></div>
            <div class="field"><span class="field-label">Nível</span><span class="field-value">${escapeHtml(profile.nivel || '-')}</span></div>
            <div class="field"><span class="field-label">Grau</span><span class="field-value">${escapeHtml(profile.grau || '-')}</span></div>
          </div>
        </div>
      `;
    }
  }

  if (options.includeContractual) {
    html += `
      <div class="section">
        <div class="section-title">${isPJ ? '2. Dados do Contrato e Prestação de Serviços' : '2. Dados Contratuais e Empresa'}</div>
        <div class="grid">
          <div class="field"><span class="field-label">Empresa Contratante</span><span class="field-value">${escapeHtml(profile.company || '-')}</span></div>
          <div class="field"><span class="field-label">Regime Contratual</span><span class="field-value">${escapeHtml(identity.regimeLabel)}</span></div>
          <div class="field"><span class="field-label">${isPJ ? 'Escopo / Objeto do Serviço' : 'Escopo do Contrato'}</span><span class="field-value">${escapeHtml(profile.job_role || '-')}</span></div>
          <div class="field"><span class="field-label">${isPJ ? 'Área Atendida / Unidade' : 'Setor / Departamento'}</span><span class="field-value">${escapeHtml(profile.department || '-')}</span></div>
          <div class="field"><span class="field-label">${isPJ ? 'Início da Vigência / Prestação' : 'Início Contrato'}</span><span class="field-value">${escapeHtml(formatDateBr(profile.start_date))}</span></div>
          <div class="field"><span class="field-label">${isPJ ? 'Vencimento / Término da Vigência' : 'Vencimento do Contrato'}</span><span class="field-value">${escapeHtml(formatDateBr(profile.contract_expiry_date))}</span></div>
          ${profile.resignation_date ? `<div class="field"><span class="field-label">${isPJ ? 'Data do Distrato / Rescisão' : 'Data de Encerramento / Rescisão'}</span><span class="field-value">${escapeHtml(formatDateBr(profile.resignation_date))}</span></div>` : ''}
          <div class="field"><span class="field-label">Status do Cadastro</span><span class="field-value">${escapeHtml(profile.status || 'Ativo')}</span></div>
        </div>
        ${isUnifiedExport && previousProfile ? `
          <div style="margin-top: 14px; padding: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
            <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-bottom: 8px;">
              Quadro de Vínculos Contratuais e Tempo de Casa Consolidado
            </div>
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; font-size: 11px;">
              <div style="background: #ffffff; padding: 10px; border-radius: 6px; border: 1px solid #cbd5e1;">
                <strong style="color: #64748b; font-size: 10px; text-transform: uppercase; display: block;">
                  1º Vínculo (Anterior - ${escapeHtml(previousProfile.linkType || 'CLT')})
                </strong>
                <div style="font-weight: 700; margin-top: 2px;">${escapeHtml(previousProfile.job_role || 'Vínculo Anterior')} • ${escapeHtml(previousProfile.company || 'MarBR')}</div>
                <div style="color: #475569; margin-top: 2px;">Vigência: ${escapeHtml(formatDateBr(previousProfile.start_date))} a ${escapeHtml(formatDateBr(previousProfile.resignation_date || 'Rescisão'))}</div>
                <div style="font-weight: 700; color: #334155; margin-top: 2px;">Tempo no Vínculo: ${escapeHtml(previousTenureLabel || '-')}</div>
              </div>
              <div style="background: #ffffff; padding: 10px; border-radius: 6px; border: 1px solid #a7f3d0;">
                <strong style="color: #047857; font-size: 10px; text-transform: uppercase; display: block;">
                  2º Vínculo (Vigente - ${escapeHtml(identity.regimeLabel)})
                </strong>
                <div style="font-weight: 700; margin-top: 2px;">${escapeHtml(profile.job_role || 'Prestação de Serviços')} • ${escapeHtml(profile.company || 'MarBR')}</div>
                <div style="color: #475569; margin-top: 2px;">Início: ${escapeHtml(formatDateBr(profile.start_date))}</div>
                <div style="font-weight: 700; color: #047857; margin-top: 2px;">Tempo no Vínculo: ${escapeHtml(currentTenureLabel || '-')}</div>
              </div>
            </div>
            <div style="margin-top: 10px; padding: 8px 12px; background: #ecfdf5; border-radius: 6px; border-left: 3px solid #10b981; display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size: 11px; font-weight: 800; color: #065f46; text-transform: uppercase;">TEMPO TOTAL DE CASA ACUMULADO (AMBOS OS REGIMES):</span>
              <span style="font-size: 12px; font-weight: 800; color: #047857;">${escapeHtml(combinedTenureLabel || '-')}</span>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  if (options.includeAddressContact) {
    if (isPJ) {
      const hasRepPersonalContact = Boolean(
        identity.legalRepresentative.personalEmail ||
          identity.legalRepresentative.personalPhone ||
          identity.legalRepresentative.residentialZipCode ||
          identity.legalRepresentative.residentialAddress
      );

      html += `
        <div class="section">
          <div class="section-title">3. Endereço do CNPJ e Contatos Comerciais</div>
          <div class="grid">
            <div class="field"><span class="field-label">E-mail Corporativo / Comercial</span><span class="field-value">${escapeHtml(profile.email_professional || '-')}</span></div>
            <div class="field"><span class="field-label">Telefone Comercial</span><span class="field-value">${escapeHtml(profile.phone_professional || '-')}</span></div>
            <div class="field"><span class="field-label">CEP do CNPJ</span><span class="field-value">${escapeHtml(identity.cnpjAddress.zipCode || '-')}</span></div>
            <div class="field"><span class="field-label">Endereço Comercial do CNPJ</span><span class="field-value">${escapeHtml(identity.cnpjAddress.fullAddress || '-')}</span></div>
          </div>
          ${hasRepPersonalContact ? `
            <div class="sub-block">
              <div class="sub-block-title">Contatos e Endereço do Responsável Legal pelo CNPJ</div>
              <div class="grid">
                <div class="field"><span class="field-label">E-mail Pessoal (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.personalEmail || '-')}</span></div>
                <div class="field"><span class="field-label">Telefone Pessoal (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.personalPhone || '-')}</span></div>
                <div class="field"><span class="field-label">CEP Residencial (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.residentialZipCode || '-')}</span></div>
                <div class="field"><span class="field-label">Endereço Residencial (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.residentialAddress || '-')}</span></div>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    } else {
      const fullAddr = formatAddressParts({
        street: profile.street,
        number: profile.number,
        complement: profile.complement,
        neighborhood: profile.neighborhood,
        city: profile.city,
        state: profile.state,
        fallbackFull: profile.endereco_completo,
      });

      html += `
        <div class="section">
          <div class="section-title">3. Endereço e Contatos</div>
          <div class="grid">
            <div class="field"><span class="field-label">E-mail Pessoal</span><span class="field-value">${escapeHtml(profile.email || '-')}</span></div>
            <div class="field"><span class="field-label">E-mail Profissional</span><span class="field-value">${escapeHtml(profile.email_professional || '-')}</span></div>
            <div class="field"><span class="field-label">Telefone Pessoal</span><span class="field-value">${escapeHtml(profile.phone || '-')}</span></div>
            <div class="field"><span class="field-label">Telefone Profissional</span><span class="field-value">${escapeHtml(profile.phone_professional || '-')}</span></div>
            <div class="field"><span class="field-label">CEP Residencial</span><span class="field-value">${escapeHtml(profile.zip_code || '-')}</span></div>
            <div class="field"><span class="field-label">Endereço Completo</span><span class="field-value">${escapeHtml(fullAddr || '-')}</span></div>
          </div>
        </div>
      `;
    }
  }

  if (options.includeBanking) {
    html += `
      <div class="section">
        <div class="section-title">4. Dados Bancários e Pagamento</div>
        <div class="grid">
          <div class="field"><span class="field-label">Chave PIX</span><span class="field-value">${escapeHtml(profile.pix_key || '-')}</span></div>
          <div class="field"><span class="field-label">Plano de Comissão</span><span class="field-value">${escapeHtml(profile.commission_plan || 'Padrão')}</span></div>
        </div>
      </div>
    `;
  }

  if (options.includeRemuneration) {
    const fixed = profile.remuneration_fixed || 0;
    const bonus = profile.remuneration_bonus || 0;
    const conn = profile.remuneration_connectivity || 0;
    const inc = profile.remuneration_incentives || 0;
    const comm = profile.remuneration_commission || 0;
    const totalCost = fixed + bonus + conn + inc + comm;

    html += `
      <div class="section">
        <div class="section-title">${isPJ ? '5. Honorários Contratuais e Ficha Executiva' : '5. Remuneração e Ficha Executiva'}</div>
        <table>
          <thead>
            <tr><th>Item</th><th style="text-align: right;">Valor Mensal (R$)</th></tr>
          </thead>
          <tbody>
            <tr><td>${escapeHtml(remBrutoLabel)}</td><td style="text-align: right; font-weight: 600;">${formatCurrencyBrl(fixed)}</td></tr>
            <tr><td>Bônus</td><td style="text-align: right; font-weight: 600;">${formatCurrencyBrl(bonus)}</td></tr>
            <tr><td>Comissão</td><td style="text-align: right; font-weight: 600;">${formatCurrencyBrl(comm)}</td></tr>
            <tr><td>Conectividade</td><td style="text-align: right; font-weight: 600;">${formatCurrencyBrl(conn)}</td></tr>
            <tr><td>Incentivos</td><td style="text-align: right; font-weight: 600;">${formatCurrencyBrl(inc)}</td></tr>
            <tr style="background: #fffbeb; font-weight: 800; color: #92400e;"><td>CUSTO TOTAL</td><td style="text-align: right; color: #b45309; font-size: 14px;">${formatCurrencyBrl(totalCost)}</td></tr>
          </tbody>
        </table>
      </div>
    `;
  }

  if (options.includeTrajectory && history.length > 0) {
    html += `
      <div class="section">
        <div class="section-title">6. Tempo de Serviços e Histórico de Alterações</div>
        <table>
          <thead>
            <tr><th>Data</th><th>Evento</th><th>Anterior (De)</th><th>Novo Valor (Para)</th><th>Observações</th></tr>
          </thead>
          <tbody>
            ${history
              .map((rawH) => {
                const h = hydrateHistoryRowFromDb(rawH);
                const evType = formatHistoryEventDisplayType(h.event_type, isPJ);
                const ym = String(h.change_date || '').slice(0, 7);
                const mSummary = milestoneMap[ym];
                const badgeStyle = mSummary
                  ? `background: ${mSummary.badgeBg}; color: ${mSummary.badgeText}; border: 1px solid ${mSummary.badgeBorder};`
                  : `background: ${MILESTONE_VISUALS.outro.bg}; color: ${MILESTONE_VISUALS.outro.text}; border: 1px solid ${MILESTONE_VISUALS.outro.border};`;
                const obs = (h.observations || '')
                  .replace(/\bCargo\b/g, isPJ ? 'Escopo' : 'Cargo')
                  .replace(/\bcargo\b/g, isPJ ? 'escopo' : 'cargo')
                  .replace(/\bRemuneração\b/g, isPJ ? 'Honorários' : 'Remuneração')
                  .replace(/\bremuneração\b/g, isPJ ? 'honorários' : 'remuneração');
                return `
                  <tr>
                    <td>${escapeHtml(formatDateBr(h.change_date))}</td>
                    <td>
                      <span style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 800; text-transform: uppercase; ${badgeStyle}">
                        ${escapeHtml(evType)}
                      </span>
                    </td>
                    <td>${escapeHtml(h.previous_value || '-')}</td>
                    <td><strong>${escapeHtml(h.new_value || '-')}</strong></td>
                    <td>${escapeHtml(obs || '-')}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  const effectiveLoan =
    options.includeLoans !== false
      ? resolveEffectiveLoanSummary(profile, loanSummary, previousProfile, isUnifiedExport)
      : null;

  const effectiveInstallmentsHtml =
    options.includeLoans !== false && options.includeLoanInstallments === true
      ? buildLoanInstallmentsStatementHtml(loanInstallments, now)
      : '';

  if (options.includeCostsHistory && sortedCosts.length > 0) {
    const avgMonthlyCost = costTotals && sortedCosts.length > 0 ? costTotals.realCost / sortedCosts.length : 0;

    html += `
      <div class="section">
        <div class="section-title">7. Histórico de Custos por Competência, Gráfico e Totalizadores</div>
        ${costTotals ? `
          <div style="margin-bottom: 18px; background: #fffdf5; border: 1.5px solid #fef3c7; padding: 14px; border-radius: 8px;">
            <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #92400e; margin-bottom: 10px; border-bottom: 1px solid #fde68a; padding-bottom: 4px; display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
              <span>Totalizadores Acumulados por Competência</span>
              <span style="font-size: 9.5px; color: #0f766e;">${escapeHtml(basisLabels.criterionBadge)}</span>
            </div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;">
              <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                <span class="field-label">${isPJ ? 'Total Valor Contrato' : 'Total Valor Contrato (Fixo)'}</span>
                <span class="field-value">${formatCurrencyBrl(costTotals.fixed)}</span>
              </div>
              <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                <span class="field-label">Total Bônus</span>
                <span class="field-value">${formatCurrencyBrl(costTotals.bonus)}</span>
              </div>
              <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                <span class="field-label">Total Comissões</span>
                <span class="field-value">${formatCurrencyBrl(costTotals.comissao)}</span>
              </div>
              ${!isPJ ? `
                <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                  <span class="field-label">Total Horas Extras</span>
                  <span class="field-value">${formatCurrencyBrl(costTotals.horaExtra)}</span>
                </div>
                <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                  <span class="field-label">Total Benefícios (VR/VT/Cesta)</span>
                  <span class="field-value">${formatCurrencyBrl(costTotals.beneficios)}</span>
                </div>
              ${basisLabels.showFgtsColumn ? `
                <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                  <span class="field-label">Total FGTS Empresa</span>
                  <span class="field-value">${formatCurrencyBrl(costTotals.fgts)}</span>
                </div>
              ` : ''}
                <div style="background: #ffffff; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #f59e0b; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                  <span class="field-label">Total 13º &amp; Férias</span>
                  <span class="field-value">${formatCurrencyBrl(costTotals.decimo + costTotals.ferias)}</span>
                </div>
              ` : ''}
              <div style="background: #ecfdf5; padding: 8px 12px; border-radius: 6px; border-left: 3px solid #10b981; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                <span class="field-label" style="color: #047857;">${escapeHtml(basisLabels.avgLabel)}</span>
                <span class="field-value" style="color: #047857; font-weight: 800;">${formatCurrencyBrl(avgMonthlyCost)}</span>
              </div>
              ${basisLabels.showDualColumns ? `
                <div style="background: #f0fdf4; padding: 8px 12px; border-radius: 6px; border-left: 4px solid #059669; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                  <span class="field-label" style="color: #065f46; font-weight: 800;">TOTAL RECEBIDO COLABORADOR</span>
                  <span class="field-value" style="color: #047857; font-size: 14px; font-weight: 800;">${formatCurrencyBrl(costTotals.employeeReceivedTotal || 0)}</span>
                </div>
              ` : ''}
              <div style="background: #fef3c7; padding: 8px 12px; border-radius: 6px; border-left: 4px solid #b45309; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                <span class="field-label" style="color: #92400e; font-weight: 800;">${escapeHtml(basisLabels.totalLabel)}</span>
                <span class="field-value" style="color: #b45309; font-size: 14px; font-weight: 800;">${formatCurrencyBrl(costTotals.realCost)}</span>
              </div>
            </div>
          </div>
          ${buildLoanSummaryCardHtml(effectiveLoan)}
          ${effectiveInstallmentsHtml}
        ` : `${buildLoanSummaryCardHtml(effectiveLoan)}${effectiveInstallmentsHtml}`}

        ${options.includeCostsChart && sortedCosts.length > 0 ? `
          <div style="margin-top: 15px; margin-bottom: 16px; background: #ffffff; border: 1px solid #cbd5e1; padding: 14px; border-radius: 8px; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
            <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-bottom: 12px; font-family: sans-serif;">
              Gráfico de Evolução do Custo Histórico por Competência (${escapeHtml(basisLabels.columnLabel)})
            </div>
            ${buildEvolutionSvgChart(sortedCosts, { minWidth: 560, barMaxH: 95, baseY: 160, svgH: 240, topY: 28, xOffset: 40 }, milestoneMap, costBasis, isPJ)}
            ${buildChartMilestoneLegendAndNotesHtml(sortedCosts, milestoneMap)}
          </div>
        ` : ''}

        <table>
          <thead>
            <tr>
              <th>Competência</th>
              <th>Regime</th>
              <th>Fonte / Origem</th>
              <th>Valor Contrato</th>
              <th>Bônus</th>
              <th>Comissão</th>
              ${basisLabels.showFgtsColumn ? '<th>FGTS</th>' : ''}
              ${basisLabels.showDualColumns ? `<th style="text-align: right;">${escapeHtml(basisLabels.secondaryColumnLabel)}</th>` : ''}
              <th style="text-align: right;">${escapeHtml(basisLabels.columnLabel)}</th>
            </tr>
          </thead>
          <tbody>
            ${sortedCosts
              .map((c) => {
                const cReal = resolveProfileCostAmount(c, costBasis, isPJ);
                const cReceived = basisLabels.showDualColumns ? resolveProfileCostAmount(c, 'employee_received', false) : 0;
                const badgeOrigem = getCostOrigemBadgeStyle(c.origem);
                const compYM = String(c.competencia || '').slice(0, 7);
                const rowMilestone = milestoneMap[compYM];
                return `
                  <tr>
                    <td>
                      <strong>${escapeHtml(compYM)}</strong>
                      ${renderCompetenciaMilestoneBadgesHtml(rowMilestone)}
                    </td>
                    <td>${escapeHtml(c.vinculo_tipo)}</td>
                    <td>
                      <span style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; text-transform: uppercase; background: ${badgeOrigem.bg}; color: ${badgeOrigem.color}; border: 1px solid ${badgeOrigem.border};">
                        ${escapeHtml(formatCostOrigem(c.origem))}
                      </span>
                    </td>
                    <td>${formatCurrencyBrl(c.valor_fixo || 0)}</td>
                    <td>${formatCurrencyBrl(c.valor_bonus || 0)}</td>
                    <td>${formatCurrencyBrl(c.valor_comissao || 0)}</td>
                    ${basisLabels.showFgtsColumn ? `<td>${formatCurrencyBrl(c.valor_fgts || 0)}</td>` : ''}
                    ${basisLabels.showDualColumns ? `<td style="text-align: right; font-weight: 700; color: #047857;">${formatCurrencyBrl(cReceived)}</td>` : ''}
                    <td style="text-align: right; font-weight: 700; color: #b45309;">${formatCurrencyBrl(cReal)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
          ${costTotals ? `
            <tfoot>
              <tr style="background: #fffbeb; font-weight: 800; color: #92400e; border-top: 2px solid #fde68a;">
                <td colspan="3">TOTAL ACUMULADO (${sortedCosts.length} COMPETÊNCIAS)</td>
                <td>${formatCurrencyBrl(costTotals.fixed)}</td>
                <td>${formatCurrencyBrl(costTotals.bonus)}</td>
                <td>${formatCurrencyBrl(costTotals.comissao)}</td>
                ${basisLabels.showFgtsColumn ? `<td>${formatCurrencyBrl(costTotals.fgts)}</td>` : ''}
                ${basisLabels.showDualColumns ? `<td style="text-align: right; font-size: 13px; color: #047857;">${formatCurrencyBrl(costTotals.employeeReceivedTotal || 0)}</td>` : ''}
                <td style="text-align: right; font-size: 13px; color: #b45309;">${formatCurrencyBrl(costTotals.realCost)}</td>
              </tr>
            </tfoot>
          ` : ''}
        </table>
      </div>
    `;
  } else if (effectiveLoan || effectiveInstallmentsHtml) {
    html += `
      <div class="section">
        <div class="section-title">Empréstimos Corporativos (Posição Financeira)</div>
        ${buildLoanSummaryCardHtml(effectiveLoan)}
        ${effectiveInstallmentsHtml}
      </div>
    `;
  }

  html += `
      <script>
        window.onload = function() {
          window.print();
        };
      </script>
    </body>
    </html>
  `;

  return html;
}

export function buildBatchProfilesFullPdfHtml(params: BatchProfilesFullPdfParams): string {
  const {
    employees,
    allMonthlyCosts,
    options,
    getCompanyLogoUrl,
    historyByEmployeeId = {},
    loanSummaryByEmployeeId = {},
    loanInstallmentsByEmployeeId = {},
    allEmployees = [],
    generatedAt,
  } = params;
  const now = generatedAt || new Date();

  const mergeEmployeeInstallments = (profile: Partial<Employee>, previousProfile: Partial<Employee> | null) => {
    const currentList = profile.id ? loanInstallmentsByEmployeeId[profile.id] || [] : [];
    const prevList =
      profile.is_unified_history !== false && previousProfile?.id && previousProfile.id !== profile.id
        ? loanInstallmentsByEmployeeId[previousProfile.id] || []
        : [];
    return [...currentList, ...prevList];
  };

  const employeeLookup = new Map<string, Partial<Employee>>();
  for (const emp of [...allEmployees, ...employees]) {
    if (emp?.id) employeeLookup.set(emp.id, emp);
  }

  let batchHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Fichas de Contratados em Lote (${employees.length} Registros)</title>
      <style>
        @page { size: A4 portrait; margin: 15mm; }
        body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1e293b; background: #fff; margin: 0; padding: 0; font-size: 11px; }
        .page-break { page-break-after: always; }
        .header { border-bottom: 2px solid #f59e0b; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; }
        .header.header-pj { border-bottom-color: #0f766e; }
        .section { margin-bottom: 18px; }
        .section-title { font-size: 12px; font-weight: 800; text-transform: uppercase; color: #0f172a; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 10px; }
        .sub-block { margin-top: 10px; padding: 8px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-left: 3px solid #0f766e; border-radius: 6px; }
        .sub-block-title { font-size: 10px; font-weight: 800; text-transform: uppercase; color: #134e4a; margin-bottom: 6px; }
        .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; }
        .field { background: #f8fafc; padding: 6px 10px; border-radius: 6px; border: 1px solid #e2e8f0; }
        .field-label { font-size: 9px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block; }
        .field-value { font-size: 11px; font-weight: 700; color: #0f172a; margin-top: 2px; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 10px; }
        th { background: #f1f5f9; color: #475569; font-weight: 800; text-transform: uppercase; padding: 6px; border: 1px solid #cbd5e1; text-align: left; }
        td { padding: 6px; border: 1px solid #e2e8f0; text-align: left; }
        .badge-source { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 8.5px; font-weight: 700; text-transform: uppercase; }
      </style>
    </head>
    <body>
  `;

  employees.forEach((profile, index) => {
    const identity = resolveProfilePdfIdentity(profile);
    const isPJ = identity.isPJ;
    const companyLogoUrl = getCompanyLogoUrl(profile.company);
    const empHistory = (profile.id ? historyByEmployeeId[profile.id] : undefined) || [];
    const previousProfile = profile.linked_previous_employee_id
      ? employeeLookup.get(profile.linked_previous_employee_id) || null
      : null;

    const empCostIds = new Set<string>();
    if (profile.id) empCostIds.add(profile.id);
    if (profile.is_unified_history !== false && previousProfile?.id) {
      empCostIds.add(previousProfile.id);
    }

    const costBasis: ProfileCostBasis = options.costBasis || 'company_disbursement';
    const basisLabels = getCostBasisLabels(costBasis, isPJ);

    const empCosts = filterRelevantProfileCosts(
      allMonthlyCosts.filter((c) => empCostIds.has(c.employee_id)),
      profile,
      previousProfile,
      profile.is_unified_history !== false
    );
    const milestoneMap = buildCompetenciaMilestoneMap(empHistory, isPJ);

    const costTotals = computeProfileCostTotals(empCosts, costBasis, isPJ);

    batchHtml += `
      <div class="header${isPJ ? ' header-pj' : ''}">
        ${isPJ ? `
          <div>
            <h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">${escapeHtml(identity.headerTitle)}</h1>
            <p style="margin: 2px 0 0 0; color: #0f766e; font-size: 10px; font-weight: 700; text-transform: uppercase;">
              Ficha do Prestador de Serviços (PJ) • Escopo: ${escapeHtml(profile.job_role || 'Não informado')}
            </p>
            <p style="margin: 2px 0 0 0; color: #334155; font-size: 10px; font-weight: 600;">
              CNPJ: <strong>${escapeHtml(identity.cnpj || '-')}</strong> &nbsp;|&nbsp; Regime: <strong>${escapeHtml(identity.regimeLabel)}</strong> &nbsp;|&nbsp; Contratante: <strong style="color: #b45309;">${escapeHtml(profile.company || 'MarBR')}</strong>
            </p>
          </div>
        ` : `
          <div style="display: flex; align-items: center; gap: 12px;">
            ${identity.showPhoto && identity.photoUrl ? `<img src="${escapeHtml(identity.photoUrl)}" style="width: 56px; height: 56px; border-radius: 50%; object-fit: cover; border: 2px solid #f59e0b;" />` : ''}
            <div>
              <h1 style="font-size: 20px; margin: 0; color: #0f172a; font-weight: 800;">${escapeHtml(identity.headerTitle)}</h1>
              <p style="margin: 2px 0 0 0; color: #64748b; font-size: 10px; font-weight: 700; text-transform: uppercase;">
                Ficha Cadastral Executiva • Cargo: ${escapeHtml(profile.job_role || 'Não informado')}
              </p>
              <p style="margin: 2px 0 0 0; color: #334155; font-size: 10px; font-weight: 600;">
                Empresa: <strong style="color: #b45309;">${escapeHtml(profile.company || 'MarBR')}</strong> &nbsp;|&nbsp; Regime: <strong>${escapeHtml(identity.regimeLabel)}</strong>
              </p>
            </div>
          </div>
        `}
        <div style="text-align: right; display: flex; flex-direction: column; align-items: flex-end;">
          ${companyLogoUrl ? `<img src="${escapeHtml(companyLogoUrl)}" style="max-height: 42px; max-width: 150px; object-fit: contain;" />` : ''}
          <p style="font-size: 9px; color: #94a3b8; margin: 4px 0 0 0;">Lote ${index + 1} de ${employees.length}</p>
        </div>
      </div>
    `;

    if (options.includePersonal) {
      if (isPJ) {
        batchHtml += `
          <div class="section">
            <div class="section-title">1. Identificação da Pessoa Jurídica (CNPJ)</div>
            <div class="grid-3">
              <div class="field"><span class="field-label">Razão Social</span><span class="field-value">${escapeHtml(identity.corporateName || '-')}</span></div>
              <div class="field"><span class="field-label">CNPJ</span><span class="field-value">${escapeHtml(identity.cnpj || '-')}</span></div>
              <div class="field"><span class="field-label">Regime Tributário / Contratual</span><span class="field-value">${escapeHtml(identity.regimeLabel)}</span></div>
            </div>
            <div class="sub-block">
              <div class="sub-block-title">Responsável Legal pelo CNPJ (Dados Pessoais)</div>
              <div class="grid-3">
                <div class="field" style="background: #ffffff;"><span class="field-label">Nome do Responsável Legal</span><span class="field-value">${escapeHtml(identity.legalRepresentative.name)}</span></div>
                <div class="field" style="background: #ffffff;"><span class="field-label">CPF do Responsável Legal</span><span class="field-value">${escapeHtml(identity.legalRepresentative.cpf || '-')}</span></div>
                <div class="field" style="background: #ffffff;"><span class="field-label">RG do Responsável Legal</span><span class="field-value">${escapeHtml(identity.legalRepresentative.rg || '-')}</span></div>
              </div>
            </div>
          </div>
        `;
      } else {
        batchHtml += `
          <div class="section">
            <div class="section-title">1. Informações Pessoais &amp; Documentos</div>
            <div class="grid-3">
              <div class="field"><span class="field-label">Nome Completo</span><span class="field-value">${escapeHtml(profile.name || '-')}</span></div>
              <div class="field"><span class="field-label">CPF</span><span class="field-value">${escapeHtml(profile.document_id || '-')}</span></div>
              <div class="field"><span class="field-label">RG</span><span class="field-value">${escapeHtml(profile.document_rg || '-')}</span></div>
            </div>
          </div>
        `;
      }
    }

    if (options.includeContractual) {
      batchHtml += `
        <div class="section">
          <div class="section-title">${isPJ ? '2. Dados Contratuais &amp; Prestação de Serviços' : '2. Dados Contratuais &amp; Regime'}</div>
          <div class="grid-3">
            <div class="field"><span class="field-label">Empresa Contratante</span><span class="field-value">${escapeHtml(profile.company || '-')}</span></div>
            <div class="field"><span class="field-label">Regime Contratual</span><span class="field-value">${escapeHtml(identity.regimeLabel)}</span></div>
            <div class="field"><span class="field-label">${isPJ ? 'Área Atendida / Unidade' : 'Setor / Departamento'}</span><span class="field-value">${escapeHtml(profile.department || '-')}</span></div>
            <div class="field"><span class="field-label">${isPJ ? 'Escopo / Objeto do Serviço' : 'Cargo / Função'}</span><span class="field-value">${escapeHtml(profile.job_role || '-')}</span></div>
            <div class="field"><span class="field-label">Local de Prestação</span><span class="field-value">${escapeHtml(profile.service_location || '-')}</span></div>
            <div class="field"><span class="field-label">Status</span><span class="field-value">${escapeHtml(profile.status || '-')}</span></div>
            <div class="field"><span class="field-label">${isPJ ? 'Início do Contrato' : 'Admissão'}</span><span class="field-value">${escapeHtml(formatDateBr(profile.start_date))}</span></div>
            <div class="field"><span class="field-label">${isPJ ? 'Vencimento / Término' : 'Encerramento / Término'}</span><span class="field-value">${escapeHtml(formatDateBr(profile.contract_expiry_date || profile.resignation_date))}</span></div>
          </div>
          ${profile.is_unified_history !== false && previousProfile ? `
            <div class="sub-block" style="border-left-color: #2563eb; margin-top: 10px;">
              <div class="sub-block-title" style="color: #1e40af;">Vínculo Contratual Anterior Unificado</div>
              <div class="grid-3">
                <div class="field" style="background: #ffffff;"><span class="field-label">Regime / Empresa</span><span class="field-value">${escapeHtml(previousProfile.linkType || 'CLT')} • ${escapeHtml(previousProfile.company || '-')}</span></div>
                <div class="field" style="background: #ffffff;"><span class="field-label">Cargo / Escopo Anterior</span><span class="field-value">${escapeHtml(previousProfile.job_role || '-')}</span></div>
                <div class="field" style="background: #ffffff;"><span class="field-label">Vigência Anterior</span><span class="field-value">${escapeHtml(formatDateBr(previousProfile.start_date))} até ${escapeHtml(formatDateBr(previousProfile.resignation_date))}</span></div>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }

    if (options.includeAddressContact) {
      if (isPJ) {
        const hasRepPersonalContact = Boolean(
          identity.legalRepresentative.personalEmail ||
            identity.legalRepresentative.personalPhone ||
            identity.legalRepresentative.personalCityUf
        );

        batchHtml += `
          <div class="section">
            <div class="section-title">3. Endereço do CNPJ &amp; Contatos Comerciais</div>
            <div class="grid-3">
              <div class="field"><span class="field-label">E-mail Corporativo</span><span class="field-value">${escapeHtml(profile.email_professional || '-')}</span></div>
              <div class="field"><span class="field-label">Telefone Comercial</span><span class="field-value">${escapeHtml(profile.phone_professional || '-')}</span></div>
              <div class="field"><span class="field-label">Cidade/UF do CNPJ</span><span class="field-value">${escapeHtml(identity.cnpjAddress.cityUf || '-')}</span></div>
            </div>
            ${hasRepPersonalContact ? `
              <div class="sub-block">
                <div class="sub-block-title">Contato do Responsável Legal pelo CNPJ</div>
                <div class="grid-3">
                  <div class="field" style="background: #ffffff;"><span class="field-label">E-mail Pessoal (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.personalEmail || '-')}</span></div>
                  <div class="field" style="background: #ffffff;"><span class="field-label">Telefone Pessoal (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.personalPhone || '-')}</span></div>
                  <div class="field" style="background: #ffffff;"><span class="field-label">Cidade/UF (Responsável Legal)</span><span class="field-value">${escapeHtml(identity.legalRepresentative.personalCityUf || '-')}</span></div>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      } else {
        batchHtml += `
          <div class="section">
            <div class="section-title">3. Endereço &amp; Contatos</div>
            <div class="grid-3">
              <div class="field"><span class="field-label">E-mail Profissional</span><span class="field-value">${escapeHtml(profile.email_professional || profile.email || '-')}</span></div>
              <div class="field"><span class="field-label">Telefone</span><span class="field-value">${escapeHtml(profile.phone_professional || profile.phone || '-')}</span></div>
              <div class="field"><span class="field-label">Cidade/UF</span><span class="field-value">${escapeHtml(identity.legalRepresentative.personalCityUf || '-')}</span></div>
            </div>
          </div>
        `;
      }
    }

    if (options.includeBanking) {
      batchHtml += `
        <div class="section">
          <div class="section-title">4. Dados Bancários &amp; Chave PIX</div>
          <div class="grid-2">
            <div class="field"><span class="field-label">Chave PIX</span><span class="field-value">${escapeHtml(profile.pix_key || '-')}</span></div>
          </div>
        </div>
      `;
    }

    if (options.includeRemuneration) {
      const remFixo = Number(profile.remuneration_fixed || profile.remuneration || 0);
      const remBonus = Number(profile.remuneration_bonus || 0);
      const remComissao = Number(profile.remuneration_commission || 0);
      const remConn = Number(profile.remuneration_connectivity || 0);
      const remInc = Number(profile.remuneration_incentives || 0);
      const remTotal = remFixo + remBonus + remComissao + remConn + remInc;

      batchHtml += `
        <div class="section">
          <div class="section-title">${isPJ ? '5. Honorários Contratuais' : '5. Remuneração Base Contratual'}</div>
          <div class="grid-3">
            <div class="field"><span class="field-label">${isPJ ? 'Valor Contrato (Honorários)' : 'Valor Base'}</span><span class="field-value">${formatCurrencyBrl(remFixo)}</span></div>
            <div class="field"><span class="field-label">Bônus / Variável</span><span class="field-value">${formatCurrencyBrl(remBonus)}</span></div>
            <div class="field"><span class="field-label">Comissão</span><span class="field-value">${formatCurrencyBrl(remComissao)}</span></div>
            <div class="field"><span class="field-label">Conectividade</span><span class="field-value">${formatCurrencyBrl(remConn)}</span></div>
            <div class="field"><span class="field-label">Incentivos</span><span class="field-value">${formatCurrencyBrl(remInc)}</span></div>
            <div class="field" style="background: #ecfdf5; border-color: #a7f3d0;"><span class="field-label" style="color: #047857;">Total Mensal Estimado</span><span class="field-value" style="color: #047857;">${formatCurrencyBrl(remTotal)}</span></div>
          </div>
        </div>
      `;
    }

    if (options.includeTrajectory && empHistory.length > 0) {
      batchHtml += `
        <div class="section">
          <div class="section-title">6. Trajetória &amp; Histórico de Alterações</div>
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Tipo de Evento</th>
                <th>Anterior</th>
                <th>Novo</th>
                <th>Observações</th>
              </tr>
            </thead>
            <tbody>
              ${empHistory
                .map((h) => {
                  const evType = formatHistoryEventDisplayType(h.event_type, isPJ);
                  const obs = (h.observations || '')
                    .replace(/\bCargo\b/g, isPJ ? 'Escopo' : 'Cargo')
                    .replace(/\bcargo\b/g, isPJ ? 'escopo' : 'cargo')
                    .replace(/\bRemuneração\b/g, isPJ ? 'Honorários' : 'Remuneração')
                    .replace(/\bremuneração\b/g, isPJ ? 'honorários' : 'remuneração');
                  return `
                    <tr>
                      <td>${escapeHtml(formatDateBr(h.change_date))}</td>
                      <td><strong>${escapeHtml(evType)}</strong></td>
                      <td>${escapeHtml(h.previous_value || '-')}</td>
                      <td><strong>${escapeHtml(h.new_value || '-')}</strong></td>
                      <td>${escapeHtml(obs || '-')}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    const effectiveLoan =
      options.includeLoans !== false
        ? resolveEffectiveLoanSummary(
            profile,
            profile.id ? loanSummaryByEmployeeId[profile.id] : null,
            previousProfile,
            profile.is_unified_history !== false
          )
        : null;

    const batchInstallmentsHtml =
      options.includeLoans !== false && options.includeLoanInstallments === true
        ? buildLoanInstallmentsStatementHtml(mergeEmployeeInstallments(profile, previousProfile), now)
        : '';

    if (options.includeCostsHistory && costTotals) {
      const sortedCosts = empCosts;
      batchHtml += `
        <div class="section">
          <div class="section-title">${options.includeTrajectory ? '7.' : '6.'} Histórico de Custos por Competência e Totalizadores <span style="font-size:9px;font-weight:700;color:#0f766e;text-transform:none;">(${escapeHtml(basisLabels.criterionBadge)})</span></div>
          <div style="margin-bottom: 12px; background: #fffdf5; border: 1.5px solid #fef3c7; padding: 10px; border-radius: 8px;">
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
              <div class="field" style="border-left: 3px solid #f59e0b;"><span class="field-label">Total Valor Contrato</span><span class="field-value">${formatCurrencyBrl(costTotals.fixed)}</span></div>
              <div class="field" style="border-left: 3px solid #f59e0b;"><span class="field-label">Total Bônus</span><span class="field-value">${formatCurrencyBrl(costTotals.bonus)}</span></div>
              <div class="field" style="border-left: 3px solid #f59e0b;"><span class="field-label">Total Comissões</span><span class="field-value">${formatCurrencyBrl(costTotals.comissao)}</span></div>
              ${basisLabels.showFgtsColumn ? `<div class="field" style="border-left: 3px solid #f59e0b;"><span class="field-label">Total FGTS</span><span class="field-value">${formatCurrencyBrl(costTotals.fgts)}</span></div>` : ''}
              <div class="field" style="border-left: 3px solid #10b981;"><span class="field-label" style="color: #047857;">${escapeHtml(basisLabels.avgLabel)}</span><span class="field-value" style="color: #047857;">${formatCurrencyBrl(costTotals.realCost / (empCosts.length || 1))}</span></div>
              ${basisLabels.showDualColumns ? `<div class="field" style="border-left: 4px solid #059669; background: #ecfdf5;"><span class="field-label" style="color: #065f46; font-weight:800;">TOTAL RECEBIDO COLABORADOR</span><span class="field-value" style="color: #047857;">${formatCurrencyBrl(costTotals.employeeReceivedTotal || 0)}</span></div>` : ''}
              <div class="field" style="border-left: 4px solid #b45309; background: #fef3c7;"><span class="field-label" style="color: #92400e; font-weight:800;">${escapeHtml(basisLabels.totalLabel)}</span><span class="field-value" style="color: #b45309;">${formatCurrencyBrl(costTotals.realCost)}</span></div>
            </div>
          </div>
          ${buildLoanSummaryCardHtml(effectiveLoan)}
          ${batchInstallmentsHtml}
          ${options.includeCostsChart && sortedCosts.length > 0 ? `
            <div style="margin-top: 10px; margin-bottom: 12px; background: #ffffff; border: 1px solid #cbd5e1; padding: 10px; border-radius: 8px; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
              <div style="font-size: 9.5px; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-bottom: 8px;">
                Gráfico de Evolução do Custo Histórico por Competência (${escapeHtml(basisLabels.columnLabel)})
              </div>
              ${buildEvolutionSvgChart(sortedCosts, { minWidth: 520, barMaxH: 78, baseY: 138, svgH: 205, topY: 24, xOffset: 36 }, milestoneMap, costBasis, isPJ)}
              ${buildChartMilestoneLegendAndNotesHtml(sortedCosts, milestoneMap)}
            </div>
          ` : ''}
          <table>
            <thead>
              <tr>
                <th>Competência</th>
                <th>Regime</th>
                <th>Fonte / Origem</th>
                <th>Valor Contrato</th>
                <th>Bônus</th>
                <th>Comissão</th>
                ${basisLabels.showFgtsColumn ? '<th>FGTS</th>' : ''}
                ${basisLabels.showDualColumns ? `<th style="text-align: right;">${escapeHtml(basisLabels.secondaryColumnLabel)}</th>` : ''}
                <th style="text-align: right;">${escapeHtml(basisLabels.columnLabel)}</th>
              </tr>
            </thead>
            <tbody>
              ${sortedCosts
                .map((c) => {
                  const cReal = resolveProfileCostAmount(c, costBasis, isPJ);
                  const cReceived = basisLabels.showDualColumns ? resolveProfileCostAmount(c, 'employee_received', false) : 0;
                  const badgeOrigem = getCostOrigemBadgeStyle(c.origem);
                  const compYM = String(c.competencia || '').slice(0, 7);
                  const rowMilestone = milestoneMap[compYM];
                  return `
                    <tr>
                      <td>
                        <strong>${escapeHtml(compYM)}</strong>
                        ${renderCompetenciaMilestoneBadgesHtml(rowMilestone)}
                      </td>
                      <td>${escapeHtml(c.vinculo_tipo)}</td>
                      <td>
                        <span class="badge-source" style="background: ${badgeOrigem.bg}; color: ${badgeOrigem.color}; border: 1px solid ${badgeOrigem.border};">
                          ${escapeHtml(formatCostOrigem(c.origem))}
                        </span>
                      </td>
                      <td>${formatCurrencyBrl(c.valor_fixo || 0)}</td>
                      <td>${formatCurrencyBrl(c.valor_bonus || 0)}</td>
                      <td>${formatCurrencyBrl(c.valor_comissao || 0)}</td>
                      ${basisLabels.showFgtsColumn ? `<td>${formatCurrencyBrl(c.valor_fgts || 0)}</td>` : ''}
                      ${basisLabels.showDualColumns ? `<td style="text-align: right; font-weight: 700; color: #047857;">${formatCurrencyBrl(cReceived)}</td>` : ''}
                      <td style="text-align: right; font-weight: 700; color: #b45309;">${formatCurrencyBrl(cReal)}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr style="background: #fffbeb; font-weight: 800; color: #92400e;">
                <td colspan="3">TOTAL (${sortedCosts.length})</td>
                <td>${formatCurrencyBrl(costTotals.fixed)}</td>
                <td>${formatCurrencyBrl(costTotals.bonus)}</td>
                <td>${formatCurrencyBrl(costTotals.comissao)}</td>
                ${basisLabels.showFgtsColumn ? `<td>${formatCurrencyBrl(costTotals.fgts)}</td>` : ''}
                ${basisLabels.showDualColumns ? `<td style="text-align: right; color: #047857;">${formatCurrencyBrl(costTotals.employeeReceivedTotal || 0)}</td>` : ''}
                <td style="text-align: right; color: #b45309;">${formatCurrencyBrl(costTotals.realCost)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    } else if (effectiveLoan || batchInstallmentsHtml) {
      batchHtml += `
        <div class="section">
          <div class="section-title">Empréstimos Corporativos (Posição Financeira)</div>
          ${buildLoanSummaryCardHtml(effectiveLoan)}
          ${batchInstallmentsHtml}
        </div>
      `;
    }

    if (index < employees.length - 1) {
      batchHtml += `<div class="page-break"></div>`;
    }
  });

  batchHtml += `
      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 600);
        }
      </script>
    </body>
    </html>
  `;

  return batchHtml;
}

function roundAuditCurrency(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export interface ComputedBatchAuditSummaries {
  allItems: BatchAuditSummaryItem[];
  internalItems: BatchAuditSummaryItem[];
  pjItems: BatchAuditSummaryItem[];
  totalPrevistoGeral: number;
  totalRealGeral: number;
  totalReceivedGeral?: number;
  totalDiffGeral: number;
  totalCompetenciasCount: number;
}

export function computeBatchAuditSummaries(
  employees: Partial<Employee>[],
  allMonthlyCosts: MonthlyCost[],
  selectedYear: string,
  costBasis: ProfileCostBasis = 'company_disbursement'
): ComputedBatchAuditSummaries {
  const allItems: BatchAuditSummaryItem[] = [];
  const internalItems: BatchAuditSummaryItem[] = [];
  const pjItems: BatchAuditSummaryItem[] = [];

  let totalPrevistoGeral = 0;
  let totalRealGeral = 0;
  let totalReceivedGeral = 0;
  let totalCompetenciasCount = 0;

  for (const emp of employees || []) {
    const identity = resolveProfilePdfIdentity(emp);
    const empCosts = filterRelevantProfileCosts(
      (allMonthlyCosts || []).filter((c) => {
        if (c.employee_id !== emp.id) return false;
        if (selectedYear && selectedYear !== 'all') {
          return String(c.competencia || '').startsWith(selectedYear);
        }
        return true;
      }),
      emp,
      null,
      true
    );

    const previstoMensal = roundAuditCurrency(Number(emp.remuneration_fixed || emp.remuneration || 0));
    const totalRealRaw = empCosts.reduce(
      (acc, c) => acc + resolveProfileCostAmount(c, costBasis, identity.isPJ),
      0
    );
    const totalReceivedRaw = empCosts.reduce(
      (acc, c) => acc + resolveProfileCostAmount(c, 'employee_received', identity.isPJ),
      0
    );
    const totalReal = roundAuditCurrency(totalRealRaw);
    const totalReceived = roundAuditCurrency(totalReceivedRaw);
    const mediaReal = empCosts.length > 0 ? roundAuditCurrency(totalReal / empCosts.length) : 0;
    const mediaReceived = empCosts.length > 0 ? roundAuditCurrency(totalReceived / empCosts.length) : 0;
    const previstoAccum = roundAuditCurrency(previstoMensal * empCosts.length);
    const diff = roundAuditCurrency(totalReal - previstoAccum);

    totalPrevistoGeral += previstoAccum;
    totalRealGeral += totalReal;
    totalReceivedGeral += totalReceived;
    totalCompetenciasCount += empCosts.length;

    const item: BatchAuditSummaryItem = {
      employee: emp,
      identity,
      costsCount: empCosts.length,
      previstoMensal,
      mediaReal,
      totalReal,
      diff,
      mediaReceived,
      totalReceived,
    };

    allItems.push(item);
    if (identity.isPJ) {
      pjItems.push(item);
    } else {
      internalItems.push(item);
    }
  }

  return {
    allItems,
    internalItems,
    pjItems,
    totalPrevistoGeral: roundAuditCurrency(totalPrevistoGeral),
    totalRealGeral: roundAuditCurrency(totalRealGeral),
    totalReceivedGeral: roundAuditCurrency(totalReceivedGeral),
    totalDiffGeral: roundAuditCurrency(totalRealGeral - totalPrevistoGeral),
    totalCompetenciasCount,
  };
}

function buildAuditInternalTableHtml(
  items: BatchAuditSummaryItem[],
  costBasis: ProfileCostBasis = 'company_disbursement'
): string {
  const isDual = costBasis === 'both';
  const sumReal = roundAuditCurrency(items.reduce((s, x) => s + x.totalReal, 0));
  const sumReceived = roundAuditCurrency(items.reduce((s, x) => s + (x.totalReceived ?? x.totalReal), 0));
  const sumDiff = roundAuditCurrency(items.reduce((s, x) => s + x.diff, 0));
  const sumMonths = items.reduce((s, x) => s + x.costsCount, 0);

  return `
    <table>
      <thead>
        <tr>
          <th>Colaborador</th>
          <th>CPF</th>
          <th>Empresa</th>
          <th>Regime</th>
          <th>Cargo</th>
          <th style="text-align: right;">Previsto / Mês</th>
          <th style="text-align: center;">Meses</th>
          <th style="text-align: right;">Média Real</th>
          ${isDual ? '<th style="text-align: right;">Recebido Colab.</th>' : '<th style="text-align: right;">Total Real</th>'}
          <th style="text-align: right;">Diferença</th>
          ${isDual ? '<th style="text-align: right;">Desembolso Empresa</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${items
          .map((item) => {
            const emp = item.employee;
            const cpf = (emp.document_id || '-').trim() || '-';
            return `
              <tr>
                <td><strong>${escapeHtml(item.identity.headerTitle)}</strong></td>
                <td style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 8.5px;">${escapeHtml(cpf)}</td>
                <td>${escapeHtml(emp.company || 'MarBR')}</td>
                <td>${escapeHtml(item.identity.regimeLabel)}</td>
                <td>${escapeHtml(emp.job_role || '-')}</td>
                <td class="amount">${formatCurrencyBrl(item.previstoMensal)}</td>
                <td style="text-align: center;">${item.costsCount}</td>
                <td class="amount">${formatCurrencyBrl(item.mediaReal)}</td>
                <td class="amount" style="color: #047857;">${formatCurrencyBrl(isDual ? (item.totalReceived ?? item.totalReal) : item.totalReal)}</td>
                <td class="amount" style="color: ${item.diff > 0 ? '#b45309' : item.diff < 0 ? '#047857' : '#64748b'};">
                  ${item.diff > 0 ? '+' : ''}${formatCurrencyBrl(item.diff)}
                </td>
                ${isDual ? `<td class="amount" style="color: #b45309;">${formatCurrencyBrl(item.totalReal)}</td>` : ''}
              </tr>
            `;
          })
          .join('')}
      </tbody>
      <tfoot>
        <tr class="total-row">
          <td colspan="6" style="text-align: right;">TOTAL CLT / ESTÁGIO (${items.length}):</td>
          <td style="text-align: center;">${sumMonths}</td>
          <td class="amount">-</td>
          <td class="amount" style="color: #047857;">${formatCurrencyBrl(isDual ? sumReceived : sumReal)}</td>
          <td class="amount" style="color: ${sumDiff > 0 ? '#b45309' : sumDiff < 0 ? '#047857' : '#334155'};">
            ${sumDiff > 0 ? '+' : ''}${formatCurrencyBrl(sumDiff)}
          </td>
          ${isDual ? `<td class="amount" style="color: #b45309;">${formatCurrencyBrl(sumReal)}</td>` : ''}
        </tr>
      </tfoot>
    </table>
  `;
}

function buildAuditPjTableHtml(items: BatchAuditSummaryItem[]): string {
  const sumReal = roundAuditCurrency(items.reduce((s, x) => s + x.totalReal, 0));
  const sumDiff = roundAuditCurrency(items.reduce((s, x) => s + x.diff, 0));
  const sumMonths = items.reduce((s, x) => s + x.costsCount, 0);

  return `
    <table>
      <thead>
        <tr>
          <th>Contratada (Razão Social)</th>
          <th>CNPJ</th>
          <th>Responsável Legal pelo CNPJ</th>
          <th>Contratante</th>
          <th>Regime</th>
          <th>Escopo</th>
          <th style="text-align: right;">Previsto / Mês</th>
          <th style="text-align: center;">Meses</th>
          <th style="text-align: right;">Média Real</th>
          <th style="text-align: right;">Total Real</th>
          <th style="text-align: right;">Diferença</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map((item) => {
            const emp = item.employee;
            const rep = item.identity.legalRepresentative;
            return `
              <tr>
                <td><strong>${escapeHtml(item.identity.headerTitle)}</strong></td>
                <td style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 8.5px;">${escapeHtml(item.identity.cnpj || '-')}</td>
                <td>
                  <div style="font-weight: 700; color: #0f172a;">${escapeHtml(rep.name)}</div>
                  ${rep.cpf ? `<div style="font-size: 8px; color: #475569; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">CPF: ${escapeHtml(rep.cpf)}</div>` : ''}
                </td>
                <td>${escapeHtml(emp.company || 'MarBR')}</td>
                <td>${escapeHtml(item.identity.regimeLabel)}</td>
                <td>${escapeHtml(emp.job_role || '-')}</td>
                <td class="amount">${formatCurrencyBrl(item.previstoMensal)}</td>
                <td style="text-align: center;">${item.costsCount}</td>
                <td class="amount">${formatCurrencyBrl(item.mediaReal)}</td>
                <td class="amount" style="color: #0f766e;">${formatCurrencyBrl(item.totalReal)}</td>
                <td class="amount" style="color: ${item.diff > 0 ? '#b45309' : item.diff < 0 ? '#0f766e' : '#64748b'};">
                  ${item.diff > 0 ? '+' : ''}${formatCurrencyBrl(item.diff)}
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
      <tfoot>
        <tr class="total-row">
          <td colspan="7" style="text-align: right;">TOTAL CONTRATADAS PJ / MEI (${items.length}):</td>
          <td style="text-align: center;">${sumMonths}</td>
          <td class="amount">-</td>
          <td class="amount" style="color: #0f766e;">${formatCurrencyBrl(sumReal)}</td>
          <td class="amount" style="color: ${sumDiff > 0 ? '#b45309' : sumDiff < 0 ? '#0f766e' : '#334155'};">
            ${sumDiff > 0 ? '+' : ''}${formatCurrencyBrl(sumDiff)}
          </td>
        </tr>
      </tfoot>
    </table>
  `;
}

export function buildBatchAuditPdfHtml(params: BatchAuditPdfParams): string {
  const { employees, allMonthlyCosts, selectedYear, scopeLabel, costBasis = 'company_disbursement', generatedAt } = params;
  const now = generatedAt || new Date();
  const summary = computeBatchAuditSummaries(employees, allMonthlyCosts, selectedYear, costBasis);

  const isOnlyPj = summary.pjItems.length > 0 && summary.internalItems.length === 0;
  const isOnlyInternal = summary.internalItems.length > 0 && summary.pjItems.length === 0;
  const isMixed = summary.internalItems.length > 0 && summary.pjItems.length > 0;

  const basisLabel = isOnlyPj
    ? 'Valor Contratual Faturado'
    : costBasis === 'both'
      ? 'Recebido pelo Colaborador + Total de Desembolso da Empresa'
      : costBasis === 'employee_received'
        ? 'Somente Recebido pelo Colaborador'
        : 'Total de Desembolso da Empresa';

  const docTitle = isOnlyPj
    ? 'Auditoria Consolidada de Contratos & Honorários (PJ / MEI)'
    : isOnlyInternal
      ? 'Auditoria Consolidada de Folha & Custos (CLT / Estágio)'
      : 'Auditoria Consolidada por Natureza Jurídica (CLT • Estágio • PJ/MEI)';

  const rightBrand = isOnlyPj ? 'GOVERNANÇA DE CONTRATOS B2B' : 'MAR BRASIL • DZM • G2';
  const periodLabel = selectedYear === 'all' ? 'Todas as Competências' : `Competências de ${selectedYear}`;
  const countUnit = isOnlyPj ? 'Contratadas PJ/MEI' : isOnlyInternal ? 'Colaboradores CLT/Estágio' : 'Registros Auditados';
  const scopeMeta = `${periodLabel} • ${summary.allItems.length} ${countUnit} • ${summary.totalCompetenciasCount} Lançamentos Auditados • Critério: ${basisLabel}${scopeLabel ? ` • ${scopeLabel}` : ''}`;

  let tablesHtml = '';
  if (summary.allItems.length === 0) {
    tablesHtml = '<div class="empty-box">Nenhum registro selecionado para auditoria consolidada.</div>';
  } else if (isOnlyPj) {
    tablesHtml = buildAuditPjTableHtml(summary.pjItems);
  } else if (isOnlyInternal) {
    tablesHtml = buildAuditInternalTableHtml(summary.internalItems, costBasis);
  } else if (isMixed) {
    tablesHtml = `
      <div class="section-banner banner-clt">
        <span>SEÇÃO 1 • QUADRO INTERNO (CLT &amp; ESTÁGIO)</span>
        <span>${summary.internalItems.length} Colaboradores</span>
      </div>
      ${buildAuditInternalTableHtml(summary.internalItems, costBasis)}

      <div class="pj-booklet-break">
        <div class="header" style="border-bottom-color: #0f766e;">
          <div>
            <h1 class="title" style="color: #134e4a;">Auditoria Consolidada • Contratos PJ / MEI (B2B)</h1>
            <div class="meta">${escapeHtml(periodLabel)} • ${summary.pjItems.length} Empresas Contratadas PJ/MEI</div>
          </div>
          <div style="text-align: right;">
            <span style="font-size: 11px; font-weight: 900; color: #0f766e;">GOVERNANÇA DE CONTRATOS B2B</span>
          </div>
        </div>
        <div class="section-banner banner-pj">
          <span>SEÇÃO 2 • EMPRESAS CONTRATADAS (PJ / MEI)</span>
          <span>${summary.pjItems.length} Contratadas</span>
        </div>
        ${buildAuditPjTableHtml(summary.pjItems)}
      </div>
    `;
  }

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)} (${summary.allItems.length})</title>
  <style>
    @page { size: A4 landscape; margin: 12mm 10mm 12mm 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 0; font-size: 10px; }
    .header { border-bottom: 2px solid ${isOnlyPj ? '#0f766e' : '#f59e0b'}; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .title { font-size: 16px; font-weight: 900; color: #0f172a; text-transform: uppercase; margin: 0; }
    .meta { font-size: 9px; color: #64748b; font-weight: 700; text-transform: uppercase; margin-top: 3px; }
    .kpis { display: flex; gap: 8px; margin-bottom: 12px; }
    .kpi-card { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 10px; }
    .kpi-label { font-size: 8px; font-weight: 700; color: #64748b; text-transform: uppercase; }
    .kpi-value { font-size: 12px; font-weight: 900; color: #0f172a; margin-top: 2px; }
    .section-banner { display: flex; justify-content: space-between; align-items: center; padding: 5px 9px; border-radius: 6px; font-size: 8.5px; font-weight: 900; text-transform: uppercase; margin: 8px 0 6px 0; }
    .banner-clt { background: #eff6ff; color: #1e3a8a; border: 1px solid #bfdbfe; border-left: 4px solid #2563eb; }
    .banner-pj { background: #f0fdfa; color: #134e4a; border: 1px solid #99f6e4; border-left: 4px solid #0f766e; }
    .pj-booklet-break { page-break-before: always; break-before: page; }
    .empty-box { border: 1px dashed #cbd5e1; border-radius: 8px; padding: 20px; text-align: center; color: #64748b; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9px; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { background: #0f172a; color: white; font-weight: 800; text-transform: uppercase; padding: 5px 6px; border: 1px solid #0f172a; text-align: left; }
    td { padding: 4.5px 6px; border: 1px solid #e2e8f0; }
    tr:nth-child(even) td { background: #f8fafc; }
    .total-row td { background: #e2e8f0 !important; font-weight: 900; border-top: 2px solid #0f766e; }
    .amount { text-align: right; font-weight: 800; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; white-space: nowrap; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">${escapeHtml(docTitle)}</h1>
      <div class="meta">${escapeHtml(scopeMeta)}</div>
      <div class="meta" style="color: #94a3b8;">Emissão: ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR')}</div>
    </div>
    <div style="text-align: right;">
      <span style="font-size: 11px; font-weight: 900; color: ${isOnlyPj ? '#0f766e' : '#0f172a'};">${escapeHtml(rightBrand)}</span>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi-card">
      <div class="kpi-label">${isOnlyPj ? 'Total Real Desembolsado (PJ)' : 'Total Desembolso Empresa'}</div>
      <div class="kpi-value" style="color: ${isOnlyPj ? '#0f766e' : '#b45309'};">${formatCurrencyBrl(summary.totalRealGeral)}</div>
    </div>
    ${!isOnlyPj && costBasis === 'both' ? `
      <div class="kpi-card">
        <div class="kpi-label">Total Recebido (Colaboradores)</div>
        <div class="kpi-value" style="color: #047857;">${formatCurrencyBrl(summary.totalReceivedGeral || 0)}</div>
      </div>
    ` : ''}
    <div class="kpi-card">
      <div class="kpi-label">Total Previsto Acumulado</div>
      <div class="kpi-value">${formatCurrencyBrl(summary.totalPrevistoGeral)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Variação Geral (Real - Previsto)</div>
      <div class="kpi-value" style="color: ${summary.totalDiffGeral >= 0 ? '#b45309' : '#047857'};">
        ${summary.totalDiffGeral > 0 ? '+' : ''}${formatCurrencyBrl(summary.totalDiffGeral)}
      </div>
    </div>
  </div>

  ${tablesHtml}

  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 400);
    };
  </script>
</body>
</html>`;
}

export function buildBatchAuditCsv(params: BatchAuditCsvParams): string {
  const { employees, allMonthlyCosts, selectedYear, scopeLabel, costBasis = 'company_disbursement', generatedAt } = params;
  const now = generatedAt || new Date();
  const sanitize = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  let filteredCount = 0;
  let hasAnyClt = false;
  for (const emp of employees || []) {
    if (!resolveProfilePdfIdentity(emp).isPJ) hasAnyClt = true;
    const relevant = filterRelevantProfileCosts(
      (allMonthlyCosts || []).filter((c) => {
        if (c.employee_id !== emp.id) return false;
        if (selectedYear && selectedYear !== 'all' && !String(c.competencia || '').startsWith(selectedYear)) return false;
        return true;
      })
    );
    filteredCount += relevant.length;
  }

  const isDualCsv = hasAnyClt && costBasis === 'both';
  const csvBasisLabel = !hasAnyClt
    ? 'Valor Contratual Faturado'
    : isDualCsv
      ? 'Recebido pelo Colaborador + Total de Desembolso da Empresa'
      : costBasis === 'employee_received'
        ? 'Somente Recebido pelo Colaborador'
        : 'Total de Desembolso da Empresa';

  let csv = '';
  csv += `"RELATÓRIO CONSOLIDADO DE AUDITORIA DE FATURAMENTO E CUSTOS"\n`;
  csv += `"Data de Emissão: ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR')}"\n`;
  csv += `"Escopo: ${(employees || []).length} registros selecionados | ${filteredCount} competências analisadas | Critério: ${csvBasisLabel}${scopeLabel ? ` | ${scopeLabel}` : ''}"\n`;
  csv += `"Filtro de Ano: ${selectedYear === 'all' ? 'Todas as Competências' : `Ano ${selectedYear}`}"\n\n`;

  const realColHeader = !hasAnyClt
    ? 'Valor Real Faturado'
    : isDualCsv
      ? 'Recebido pelo Colaborador'
      : costBasis === 'employee_received'
        ? 'Recebido pelo Colaborador'
        : 'Desembolso Empresa';

  csv += `Natureza;Contratada / Colaborador;Tipo Doc;CPF / CNPJ;Responsável Legal pelo CNPJ;CPF Resp. Legal;Empresa;Regime;Cargo / Escopo;Competência;Fonte / Origem da Informação;Valor Previsto Contratual;Valor Fixo Real;Bônus;Comissão;Horas Extras;Benefícios;FGTS;13º & Férias;Glosas / Descontos;${realColHeader};Diferença (Real - Previsto);Status Auditoria;Observações${isDualCsv ? ';Total Desembolso Empresa' : ''}\n`;

  let totalGeralPrevisto = 0;
  let totalGeralFixo = 0;
  let totalGeralBonus = 0;
  let totalGeralComissao = 0;
  let totalGeralExtras = 0;
  let totalGeralBeneficios = 0;
  let totalGeralFgts = 0;
  let totalGeralDecFer = 0;
  let totalGeralDescontos = 0;
  let totalGeralReal = 0;
  let totalGeralDisbursement = 0;

  for (const emp of employees || []) {
    const identity = resolveProfilePdfIdentity(emp);
    const empCosts = filterRelevantProfileCosts(
      (allMonthlyCosts || []).filter((c) => {
        if (c.employee_id !== emp.id) return false;
        if (selectedYear && selectedYear !== 'all') {
          return String(c.competencia || '').startsWith(selectedYear);
        }
        return true;
      }),
      emp,
      null,
      true
    );

    const previsto = Number(emp.remuneration_fixed || emp.remuneration || 0);
    const naturezaLabel = identity.isPJ ? 'PJ / MEI' : 'CLT / Estágio';
    const docType = identity.isPJ ? 'CNPJ' : 'CPF';
    const docVal = identity.isPJ ? identity.cnpj || '-' : (emp.document_id || '-').trim() || '-';
    const respNome = identity.isPJ ? identity.legalRepresentative.name : '-';
    const respCpf = identity.isPJ ? identity.legalRepresentative.cpf || '-' : '-';

    for (const cost of empCosts) {
      const disbursementCost = resolveProfileCostAmount(cost, 'company_disbursement', identity.isPJ);
      const receivedCost = resolveProfileCostAmount(cost, 'employee_received', identity.isPJ);
      const realCost = isDualCsv ? receivedCost : resolveProfileCostAmount(cost, costBasis, identity.isPJ);
      const diff = (isDualCsv ? disbursementCost : realCost) - previsto;
      const statusAuditoria =
        Math.abs(diff) < 0.01 ? 'CONCILIADO' : diff > 0 ? 'ACIMA DO PREVISTO' : 'ABAIXO DO PREVISTO';
      const totalBen =
        Number(cost.valor_vr || 0) +
        Number(cost.valor_vt || 0) +
        Number(cost.valor_cesta || 0) +
        Number(cost.valor_ajuda_custo || 0);
      const totalDecFer = Number(cost.valor_decimo_terceiro || 0) + Number(cost.valor_ferias || 0);

      totalGeralPrevisto += previsto;
      totalGeralFixo += Number(cost.valor_fixo || 0);
      totalGeralBonus += Number(cost.valor_bonus || 0);
      totalGeralComissao += Number(cost.valor_comissao || 0);
      totalGeralExtras += Number(cost.valor_hora_extra || 0);
      totalGeralBeneficios += totalBen;
      totalGeralFgts += Number(cost.valor_fgts || 0);
      totalGeralDecFer += totalDecFer;
      totalGeralDescontos += Number(cost.valor_descontos || 0);
      totalGeralReal += realCost;
      totalGeralDisbursement += disbursementCost;

      csv += `${sanitize(naturezaLabel)};${sanitize(identity.headerTitle)};${sanitize(docType)};${sanitize(docVal)};${sanitize(respNome)};${sanitize(respCpf)};${sanitize(emp.company)};${sanitize(identity.regimeLabel)};${sanitize(emp.job_role)};${sanitize(String(cost.competencia || '').slice(0, 7))};${sanitize(formatCostOrigem(cost.origem))};${previsto.toFixed(2)};${Number(cost.valor_fixo || 0).toFixed(2)};${Number(cost.valor_bonus || 0).toFixed(2)};${Number(cost.valor_comissao || 0).toFixed(2)};${Number(cost.valor_hora_extra || 0).toFixed(2)};${totalBen.toFixed(2)};${Number(cost.valor_fgts || 0).toFixed(2)};${totalDecFer.toFixed(2)};${Number(cost.valor_descontos || 0).toFixed(2)};${realCost.toFixed(2)};${diff.toFixed(2)};${statusAuditoria};${sanitize(cost.observacao || '')}${isDualCsv ? `;${disbursementCost.toFixed(2)}` : ''}\n`;
    }
  }

  const totalDiffValue = (isDualCsv ? totalGeralDisbursement : totalGeralReal) - totalGeralPrevisto;
  csv += `\n"TOTAL GERAL CONSOLIDADO";"";"";"";"";"";"";"";"";"";"";${totalGeralPrevisto.toFixed(2)};${totalGeralFixo.toFixed(2)};${totalGeralBonus.toFixed(2)};${totalGeralComissao.toFixed(2)};${totalGeralExtras.toFixed(2)};${totalGeralBeneficios.toFixed(2)};${totalGeralFgts.toFixed(2)};${totalGeralDecFer.toFixed(2)};${totalGeralDescontos.toFixed(2)};${totalGeralReal.toFixed(2)};${totalDiffValue.toFixed(2)};"";""${isDualCsv ? `;${totalGeralDisbursement.toFixed(2)}` : ''}\n`;

  return csv;
}

/**
 * Gera nome seguro de arquivo PDF respeitando a blindagem jurídica PJ (Razão Social/CNPJ).
 */
export function buildSafeProfilePdfFilename(
  profile: Partial<Employee>,
  prefix = 'Ficha'
): string {
  const identity = resolveProfilePdfIdentity(profile);
  const rawTitle = identity.headerTitle || 'Colaborador';
  const slug = rawTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return `${prefix}_${slug || 'Registro'}.pdf`;
}

/**
 * Renderiza 1 ou múltiplas fichas cadastrais completas em PDF vetorial (A4 retrato, 1 ficha por página inicial).
 */
export function renderProfilesVectorPdf(
  doc: ProfileVectorJsPdfDoc,
  autoTableFn: ProfileVectorAutoTableFn,
  params: BatchProfilesFullPdfParams
): void {
  const {
    employees = [],
    allMonthlyCosts = [],
    options,
    historyByEmployeeId = {},
    loanSummaryByEmployeeId = {},
    loanInstallmentsByEmployeeId = {},
    allEmployees = [],
    generatedAt,
  } = params;
  const now = generatedAt || new Date();

  const employeeLookup = new Map<string, Partial<Employee>>();
  for (const emp of [...allEmployees, ...employees]) {
    if (emp?.id) employeeLookup.set(emp.id, emp);
  }

  if (employees.length === 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Nenhum registro selecionado para emissão de fichas.', 14, 24);
    return;
  }

  const pageWidth = doc.internal?.pageSize?.getWidth ? doc.internal.pageSize.getWidth() : 210;

  employees.forEach((profile, index) => {
    if (index > 0) {
      doc.addPage();
    }

    const identity = resolveProfilePdfIdentity(profile);
    const isPJ = identity.isPJ;
    const empHistory = (profile.id ? historyByEmployeeId[profile.id] : undefined) || [];
    const previousProfile = profile.linked_previous_employee_id
      ? employeeLookup.get(profile.linked_previous_employee_id) || null
      : null;

    const empCostIds = new Set<string>();
    if (profile.id) empCostIds.add(profile.id);
    if (profile.is_unified_history !== false && previousProfile?.id) {
      empCostIds.add(previousProfile.id);
    }

    const sortedCosts = filterRelevantProfileCosts(
      allMonthlyCosts.filter((c) => empCostIds.has(c.employee_id)),
      profile,
      previousProfile,
      profile.is_unified_history !== false
    );
    const costBasis: ProfileCostBasis = options.costBasis || 'company_disbursement';
    const basisLabels = getCostBasisLabels(costBasis, isPJ);

    const accent: [number, number, number] = isPJ ? [15, 118, 110] : [217, 119, 6];

    // Cabeçalho da ficha
    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.roundedRect(14, 12, pageWidth - 28, 18, 2, 2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(255, 255, 255);
    doc.text(identity.headerTitle, 18, 19.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const subHeader = isPJ
      ? `Ficha PJ • CNPJ: ${identity.cnpj || '-'} • Regime: ${identity.regimeLabel} • Contratante: ${profile.company || 'MarBR'}`
      : `Ficha Cadastral • ${profile.job_role || 'Colaborador'} • Empresa: ${profile.company || 'MarBR'} • ${identity.regimeLabel}`;
    doc.text(subHeader, 18, 25.5);

    doc.setFontSize(7.5);
    doc.text(
      `Ficha ${index + 1} de ${employees.length} • Emissão ${now.toLocaleDateString('pt-BR')}`,
      pageWidth - 18,
      19.5,
      { align: 'right' }
    );

    let curY = 34;

    const pushSectionTable = (title: string, bodyRows: string[][], headRow?: string[]) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(title, 14, curY);

      autoTableFn(doc, {
        startY: curY + 2,
        head: headRow ? [headRow] : undefined,
        body: bodyRows,
        theme: 'grid',
        headStyles: {
          fillColor: isPJ ? [19, 78, 74] : [30, 41, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5,
        },
        bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59] },
        margin: { left: 14, right: 14 },
      });
      curY = (doc.lastAutoTable?.finalY ?? curY + 20) + 5;
    };

    if (options.includePersonal) {
      if (isPJ) {
        pushSectionTable('1. IDENTIFICAÇÃO DA PESSOA JURÍDICA (CNPJ)', [
          ['Razão Social', identity.corporateName || '-', 'CNPJ', identity.cnpj || '-'],
          ['Regime', identity.regimeLabel, 'Nível / Grau', `${profile.nivel || '-'} / ${profile.grau || '-'}`],
        ]);
        pushSectionTable('RESPONSÁVEL LEGAL PELO CNPJ (DADOS PESSOAIS)', [
          [
            'Nome',
            identity.legalRepresentative.name,
            'CPF / RG',
            `${identity.legalRepresentative.cpf || '-'} / ${identity.legalRepresentative.rg || '-'}`,
          ],
        ]);
      } else {
        pushSectionTable('1. DADOS PESSOAIS & DOCUMENTOS', [
          ['Nome Completo', profile.name || '-', 'CPF', profile.document_id || '-'],
          ['RG', profile.document_rg || '-', 'Gênero', profile.gender || '-'],
          ['Nível / Camada', profile.camada || profile.nivel || '-', 'Grau', String(profile.grau || '-')],
        ]);
      }
    }

    if (options.includeContractual) {
      const contractualRows = [
        ['Empresa Contratante', profile.company || '-', 'Regime', identity.regimeLabel],
        [
          isPJ ? 'Área Atendida' : 'Setor / Depto',
          profile.department || '-',
          isPJ ? 'Escopo do Serviço' : 'Cargo / Função',
          profile.job_role || '-',
        ],
        ['Local de Prestação', profile.service_location || '-', 'Status', profile.status || '-'],
        [
          isPJ ? 'Início do Contrato' : 'Admissão',
          formatDateBr(profile.start_date),
          isPJ ? 'Vencimento / Término' : 'Encerramento',
          formatDateBr(profile.contract_expiry_date || profile.resignation_date),
        ],
      ];
      if (profile.is_unified_history !== false && previousProfile) {
        contractualRows.push([
          'Vínculo Anterior',
          `${previousProfile.linkType || 'CLT'} • ${previousProfile.company || '-'}`,
          'Vigência Anterior',
          `${formatDateBr(previousProfile.start_date)} até ${formatDateBr(previousProfile.resignation_date)}`,
        ]);
      }
      pushSectionTable(
        isPJ ? '2. DADOS CONTRATUAIS & PRESTAÇÃO DE SERVIÇOS' : '2. DADOS CONTRATUAIS & REGIME',
        contractualRows
      );
    }

    if (options.includeAddressContact) {
      if (isPJ) {
        const contactRows = [
          ['E-mail Corporativo', profile.email_professional || '-', 'Telefone Comercial', profile.phone_professional || '-'],
          ['Endereço do CNPJ', identity.cnpjAddress.fullAddress || '-', 'Cidade/UF (CNPJ)', identity.cnpjAddress.cityUf || '-'],
        ];
        if (
          identity.legalRepresentative.personalEmail ||
          identity.legalRepresentative.personalPhone ||
          identity.legalRepresentative.personalCityUf
        ) {
          contactRows.push([
            'E-mail Pessoal (Resp. Legal)',
            identity.legalRepresentative.personalEmail || '-',
            'Tel. / Cidade Resp. Legal',
            `${identity.legalRepresentative.personalPhone || '-'} • ${identity.legalRepresentative.personalCityUf || '-'}`,
          ]);
        }
        pushSectionTable('3. ENDEREÇO DO CNPJ & CONTATOS', contactRows);
      } else {
        pushSectionTable('3. ENDEREÇO & CONTATOS', [
          ['E-mail Profissional', profile.email_professional || profile.email || '-', 'Telefone', profile.phone_professional || profile.phone || '-'],
          ['Endereço', identity.legalRepresentative.residentialAddress || '-', 'Cidade/UF', identity.legalRepresentative.personalCityUf || '-'],
        ]);
      }
    }

    if (options.includeBanking) {
      pushSectionTable('4. DADOS BANCÁRIOS & PAGAMENTO', [
        ['Chave PIX', profile.pix_key || '-', 'Plano de Comissão', profile.commission_plan || '-'],
      ]);
    }

    if (options.includeRemuneration) {
      const remFixo = Number(profile.remuneration_fixed || profile.remuneration || 0);
      const remBonus = Number(profile.remuneration_bonus || 0);
      const remComissao = Number(profile.remuneration_commission || 0);
      const remConn = Number(profile.remuneration_connectivity || 0);
      const remInc = Number(profile.remuneration_incentives || 0);
      const remTotal = remFixo + remBonus + remComissao + remConn + remInc;

      pushSectionTable(
        isPJ ? '5. HONORÁRIOS CONTRATUAIS' : '5. REMUNERAÇÃO BASE CONTRATUAL',
        [
          [isPJ ? 'Honorários Base' : 'Salário Base', formatCurrencyBrl(remFixo), 'Bônus', formatCurrencyBrl(remBonus)],
          ['Comissão', formatCurrencyBrl(remComissao), 'Conectividade', formatCurrencyBrl(remConn)],
          ['Incentivos', formatCurrencyBrl(remInc), 'Total Mensal Estimado', formatCurrencyBrl(remTotal)],
        ]
      );
    }

    if (options.includeTrajectory && empHistory.length > 0) {
      const trajRows = empHistory.map((h) => [
        formatDateBr(h.change_date),
        formatHistoryEventDisplayType(h.event_type, isPJ),
        h.previous_value || '-',
        h.new_value || '-',
        h.observations || '-',
      ]);
      pushSectionTable(
        '6. TRAJETÓRIA & HISTÓRICO DE ALTERAÇÕES',
        trajRows,
        ['Data', 'Evento', 'Anterior', 'Novo', 'Observações']
      );
    }

    if (options.includeCostsHistory && sortedCosts.length > 0) {
      let sumFixed = 0;
      let sumBonus = 0;
      let sumCom = 0;
      let sumFgts = 0;
      let sumReceived = 0;
      let sumReal = 0;

      const costRows = sortedCosts.map((c) => {
        const cReal = resolveProfileCostAmount(c, costBasis, isPJ);
        const cReceived = basisLabels.showDualColumns
          ? resolveProfileCostAmount(c, 'employee_received', false)
          : 0;
        sumFixed += Number(c.valor_fixo || 0);
        sumBonus += Number(c.valor_bonus || 0);
        sumCom += Number(c.valor_comissao || 0);
        sumFgts += Number(c.valor_fgts || 0);
        sumReceived += cReceived;
        sumReal += cReal;

        const baseCols = [
          String(c.competencia || '').slice(0, 7),
          String(c.vinculo_tipo || '-'),
          formatCostOrigem(c.origem),
          formatCurrencyBrl(c.valor_fixo || 0),
          formatCurrencyBrl(c.valor_bonus || 0),
          formatCurrencyBrl(c.valor_comissao || 0),
        ];
        if (basisLabels.showFgtsColumn) baseCols.push(formatCurrencyBrl(c.valor_fgts || 0));
        if (basisLabels.showDualColumns) baseCols.push(formatCurrencyBrl(cReceived));
        baseCols.push(formatCurrencyBrl(cReal));
        return baseCols;
      });

      const totalRow = [
        `TOTAL (${sortedCosts.length})`,
        '-',
        '-',
        formatCurrencyBrl(sumFixed),
        formatCurrencyBrl(sumBonus),
        formatCurrencyBrl(sumCom),
      ];
      if (basisLabels.showFgtsColumn) totalRow.push(formatCurrencyBrl(sumFgts));
      if (basisLabels.showDualColumns) totalRow.push(formatCurrencyBrl(sumReceived));
      totalRow.push(formatCurrencyBrl(sumReal));
      costRows.push(totalRow);

      const costHead = ['Comp.', 'Regime', 'Origem', 'Fixo', 'Bônus', 'Comissão'];
      if (basisLabels.showFgtsColumn) costHead.push('FGTS');
      if (basisLabels.showDualColumns) costHead.push(basisLabels.secondaryColumnLabel);
      costHead.push(basisLabels.columnLabel);

      pushSectionTable(
        `${options.includeTrajectory ? '7.' : '6.'} HISTÓRICO DE CUSTOS POR COMPETÊNCIA (${
          basisLabels.showDualColumns
            ? 'RECEBIDO COLAB. + DESEMBOLSO EMPRESA'
            : basisLabels.columnLabel.toUpperCase()
        })`,
        costRows,
        costHead
      );
    }

    const effectiveVectorLoan =
      options.includeLoans !== false
        ? resolveEffectiveLoanSummary(
            profile,
            profile.id ? loanSummaryByEmployeeId[profile.id] : null,
            previousProfile,
            profile.is_unified_history !== false
          )
        : null;

    if (effectiveVectorLoan) {
      pushSectionTable(
        'EMPRÉSTIMO CORPORATIVO — POSIÇÃO FINANCEIRA',
        [
          [
            formatCurrencyBrl(effectiveVectorLoan.totalTaken),
            formatCurrencyBrl(effectiveVectorLoan.totalReceived),
            formatCurrencyBrl(effectiveVectorLoan.balance),
            effectiveVectorLoan.balance > 0 ? 'Em Aberto' : 'Quitado',
          ],
        ],
        ['Total Tomado', 'Total Pago', 'Saldo Devedor', 'Situação']
      );
    }

    if (options.includeLoans !== false && options.includeLoanInstallments === true) {
      const currentInstallments = profile.id ? loanInstallmentsByEmployeeId[profile.id] || [] : [];
      const prevInstallments =
        profile.is_unified_history !== false && previousProfile?.id && previousProfile.id !== profile.id
          ? loanInstallmentsByEmployeeId[previousProfile.id] || []
          : [];
      const instSummary = summarizeLoanInstallments([...currentInstallments, ...prevInstallments], now);

      if (instSummary.items.length > 0) {
        const instRows = instSummary.items.map((item) => [
          item.installmentLabel,
          formatDateBr(item.due_date),
          item.statusLabel === 'Pago'
            ? formatDateBr(item.paid_date || item.due_date)
            : item.statusLabel === 'Postergado' && item.postponed_to
              ? `Adi. ${formatDateBr(item.postponed_to)}`
              : '-',
          formatCurrencyBrl(item.amount),
          item.statusLabel,
        ]);
        instRows.push([
          `TOTAL (${instSummary.totalCount})`,
          `Pagas: ${instSummary.paidCount}`,
          formatCurrencyBrl(instSummary.paidAmount),
          formatCurrencyBrl(instSummary.pendingAmount + instSummary.postponedAmount),
          `Pend.: ${instSummary.pendingCount + instSummary.postponedCount}`,
        ]);
        pushSectionTable(
          'EXTRATO RESUMIDO DE PARCELAS DO EMPRÉSTIMO',
          instRows,
          ['Parcela', 'Vencimento', 'Data Pgto', 'Valor', 'Situação']
        );
      }
    }
  });

  if (typeof doc.getNumberOfPages === 'function' && typeof doc.setPage === 'function') {
    const totalPages = doc.getNumberOfPages();
    const pW = doc.internal?.pageSize?.getWidth ? doc.internal.pageSize.getWidth() : 210;
    const pH = doc.internal?.pageSize?.getHeight ? doc.internal.pageSize.getHeight() : 297;
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.text(`Página ${p} de ${totalPages} • People Cockpit Mar Brasil`, pW - 14, pH - 6, { align: 'right' });
    }
  }
}

export interface VectorPdfDeps {
  jsPdfCtor?: new (opts: { orientation: 'portrait' | 'landscape'; unit: 'mm'; format: 'a4' }) => ProfileVectorJsPdfDoc;
  autoTableFn?: ProfileVectorAutoTableFn;
  downloadZipFn?: (zipBytes: Uint8Array, zipFilename: string) => void;
}

async function resolveVectorPdfDeps(deps?: VectorPdfDeps): Promise<{
  JsPdfCtor: NonNullable<VectorPdfDeps['jsPdfCtor']>;
  autoTableFn: ProfileVectorAutoTableFn;
}> {
  if (deps?.jsPdfCtor && deps?.autoTableFn) {
    return { JsPdfCtor: deps.jsPdfCtor, autoTableFn: deps.autoTableFn };
  }
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  return {
    JsPdfCtor: jsPDF as unknown as NonNullable<VectorPdfDeps['jsPdfCtor']>,
    autoTableFn: autoTable as unknown as ProfileVectorAutoTableFn,
  };
}

/**
 * Baixa 1 arquivo PDF consolidado (1 ficha por página inicial) com todas as fichas selecionadas.
 */
export async function exportBatchProfilesConsolidatedPdf(
  params: BatchProfilesFullPdfParams,
  deps?: VectorPdfDeps
): Promise<void> {
  const { JsPdfCtor, autoTableFn } = await resolveVectorPdfDeps(deps);
  const doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  renderProfilesVectorPdf(doc, autoTableFn, params);
  const dateSuffix = (params.generatedAt || new Date()).toISOString().slice(0, 10);
  doc.save?.(`Fichas_Cadastrais_Lote_${params.employees.length}_${dateSuffix}.pdf`);
}

/**
 * Baixa arquivos PDF individuais (1 arquivo .pdf por colaborador selecionado).
 */
export async function exportBatchProfilesIndividualPdfs(
  params: BatchProfilesFullPdfParams,
  onProgress?: (progress: { current: number; total: number; label: string }) => void,
  deps?: VectorPdfDeps
): Promise<void> {
  const { JsPdfCtor, autoTableFn } = await resolveVectorPdfDeps(deps);
  const list = params.employees || [];
  const total = list.length;

  for (let i = 0; i < total; i++) {
    const emp = list[i];
    const identity = resolveProfilePdfIdentity(emp);
    onProgress?.({ current: i + 1, total, label: identity.headerTitle });

    const doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    renderProfilesVectorPdf(doc, autoTableFn, {
      ...params,
      employees: [emp],
    });
    doc.save?.(buildSafeProfilePdfFilename(emp, 'Ficha'));

    if (i < total - 1 && typeof window !== 'undefined') {
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
  }
}

/**
 * Gera um arquivo `.zip` em memória contendo 1 PDF vetorial individual por colaborador selecionado,
 * preservando blindagem jurídica PJ/MEI e unicidade dos nomes de arquivo dentro do pacote.
 */
export async function buildBatchProfilesZipArchive(
  params: BatchProfilesFullPdfParams,
  onProgress?: (progress: { current: number; total: number; label: string }) => void,
  deps?: VectorPdfDeps
): Promise<{ filename: string; bytes: Uint8Array; entryFilenames: string[] }> {
  const { JsPdfCtor, autoTableFn } = await resolveVectorPdfDeps(deps);
  const list = params.employees || [];
  const total = list.length;
  const now = params.generatedAt || new Date();
  const usedNames = new Set<string>();
  const entries: ZipEntryInput[] = [];
  const entryFilenames: string[] = [];

  for (let i = 0; i < total; i++) {
    const emp = list[i];
    const identity = resolveProfilePdfIdentity(emp);
    onProgress?.({ current: i + 1, total, label: identity.headerTitle });

    const doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    renderProfilesVectorPdf(doc, autoTableFn, {
      ...params,
      employees: [emp],
      generatedAt: now,
    });

    if (typeof doc.output !== 'function') {
      throw new Error('Gerador PDF não suporta extração binária (output arraybuffer).');
    }
    const pdfBuffer = doc.output('arraybuffer');
    const pdfBytes = new Uint8Array(pdfBuffer);
    const uniqueFilename = deduplicateZipFilename(buildSafeProfilePdfFilename(emp, 'Ficha'), usedNames);

    entries.push({
      filename: uniqueFilename,
      data: pdfBytes,
      modifiedAt: now,
    });
    entryFilenames.push(uniqueFilename);

    if (i < total - 1 && (i + 1) % 3 === 0 && typeof window !== 'undefined') {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const bytes = buildZipArchiveBytes(entries);
  const dateSuffix = now.toISOString().slice(0, 10);
  const filename = `Fichas_Cadastrais_Lote_${total}_${dateSuffix}.zip`;

  return { filename, bytes, entryFilenames };
}

/**
 * Empacota e dispara o download único de um arquivo `.zip` contendo todas as fichas PDF individuais selecionadas.
 */
export async function exportBatchProfilesZip(
  params: BatchProfilesFullPdfParams,
  onProgress?: (progress: { current: number; total: number; label: string }) => void,
  deps?: VectorPdfDeps
): Promise<{ filename: string; count: number }> {
  const archive = await buildBatchProfilesZipArchive(params, onProgress, deps);
  const downloadFn = deps?.downloadZipFn || triggerZipBrowserDownload;
  downloadFn(archive.bytes, archive.filename);
  return { filename: archive.filename, count: archive.entryFilenames.length };
}
