import type { Employee, MonthlyCost } from '@/types/loans';

export type CltGapType =
  | 'MISSING_VT'
  | 'MISSING_VA_VR'
  | 'BENEFIT_WITHOUT_PAYROLL'
  | 'MISSING_PAYROLL_IN_MONTH';

export interface CltCoverageMonthCell {
  competencia: string;
  hasFolha: boolean;
  folhaAmount: number;
  hasVt: boolean;
  vtAmount: number;
  hasVr: boolean;
  vrAmount: number;
  hasVa: boolean;
  vaAmount: number;
  hasValorNivel: boolean;
  valorNivelAmount: number;
  hasBonus: boolean;
  bonusAmount: number;
  gaps: CltGapType[];
}

export interface CltEmployeeCoverageRow {
  employeeId: string;
  employeeName: string;
  empresa: string;
  status: string;
  linkType: string;
  months: Record<string, CltCoverageMonthCell>;
  totalGaps: number;
  missingVtCount: number;
  missingVaVrCount: number;
  benefitWithoutPayrollCount: number;
  missingPayrollCount: number;
  usuallyReceivesVt: boolean;
  usuallyReceivesVaVr: boolean;
}

export interface CltCoverageMatrixSummary {
  totalEmployees: number;
  employeesWithGaps: number;
  totalGaps: number;
  missingVtCount: number;
  missingVaVrCount: number;
  benefitWithoutPayrollCount: number;
  missingPayrollCount: number;
}

export interface CltCoverageMatrixResult {
  competencias: string[];
  rows: CltEmployeeCoverageRow[];
  summary: CltCoverageMatrixSummary;
}

export const CLT_GAP_LABELS: Record<CltGapType, string> = {
  MISSING_VT: 'Sem VT lançado',
  MISSING_VA_VR: 'Sem VA/VR lançado',
  BENEFIT_WITHOUT_PAYROLL: 'Benefício sem Folha',
  MISSING_PAYROLL_IN_MONTH: 'Mês em aberto sem lançamento',
};

function round2(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function normalizeComp(comp: string | undefined | null): string {
  const s = String(comp || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return `${s.slice(0, 7)}-01`;
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
  return '';
}

function formatCompPtBr(comp: string): string {
  const p = String(comp || '').split('-');
  if (p.length >= 2) return `${p[1]}/${p[0]}`;
  return comp;
}

function isCltOrEstagioEmployee(emp: Employee): boolean {
  const link = String(emp.linkType || '').toUpperCase();
  if (link === 'PJ' || link === 'MEI') return false;
  return true;
}

function wasAdmittedBeforeOrIn(startDate: string | undefined, comp: string): boolean {
  if (!startDate) return true;
  const startMonth = normalizeComp(startDate);
  if (!startMonth) return true;
  return startMonth <= comp;
}

/**
 * Constrói a matriz de auditoria Mês × Colaborador CLT identificando lacunas entre
 * Folha Mensal, Vale Transporte (VT), Vale Refeição (VR) e Vale Alimentação/Flash (VA).
 */
export function buildCltBenefitsCoverageMatrix(params: {
  employees: Employee[];
  monthlyCosts: MonthlyCost[];
  competencias?: string[];
  empresaFilter?: string;
  gapFilter?: 'ALL' | 'WITH_GAPS' | CltGapType;
  search?: string;
}): CltCoverageMatrixResult {
  const {
    employees,
    monthlyCosts,
    competencias: explicitComps,
    empresaFilter = 'ALL',
    gapFilter = 'ALL',
    search = '',
  } = params;

  const cltEmployees = employees.filter(isCltOrEstagioEmployee);
  const cltIds = new Set(cltEmployees.map((e) => e.id));

  // Mapeia custos por employee_id -> competencia (somente colaboradores CLT/Estágio)
  const costByEmpComp = new Map<string, MonthlyCost>();
  const detectedComps = new Set<string>();
  const companiesWithPayrollInComp = new Map<string, Set<string>>();

  for (const c of monthlyCosts) {
    if (!c.employee_id || !cltIds.has(c.employee_id)) continue;
    const comp = normalizeComp(c.competencia);
    if (!comp) continue;
    detectedComps.add(comp);
    costByEmpComp.set(`${c.employee_id}__${comp}`, c);

    const emp = cltEmployees.find((e) => e.id === c.employee_id);
    const hasFolha = round2(c.valor_holerite || c.valor_fixo || 0) > 0;
    if (hasFolha && emp?.company) {
      const set = companiesWithPayrollInComp.get(comp) || new Set<string>();
      set.add(emp.company);
      companiesWithPayrollInComp.set(comp, set);
    }
  }

  const competencias = (
    explicitComps && explicitComps.length > 0
      ? explicitComps.map(normalizeComp).filter(Boolean)
      : Array.from(detectedComps)
  )
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .sort()
    .reverse();

  const searchQ = search.trim().toLowerCase();
  const rows: CltEmployeeCoverageRow[] = [];

  for (const emp of cltEmployees) {
    if (empresaFilter !== 'ALL' && emp.company !== empresaFilter) continue;
    if (searchQ) {
      const hay = `${emp.name} ${emp.document_id || ''} ${emp.company || ''}`.toLowerCase();
      if (!hay.includes(searchQ)) continue;
    }

    // Perfil histórico do colaborador (para não apontar falta de VT em quem nunca usa VT)
    let vtMonths = 0;
    let vaVrMonths = 0;
    for (const c of monthlyCosts) {
      if (c.employee_id !== emp.id) continue;
      if (round2(c.valor_vt || 0) > 0) vtMonths += 1;
      if (round2(c.valor_vr || 0) > 0 || round2(c.valor_cesta || 0) > 0) vaVrMonths += 1;
    }
    const usuallyReceivesVt = vtMonths >= 1;
    const usuallyReceivesVaVr = vaVrMonths >= 1;

    const months: Record<string, CltCoverageMonthCell> = {};
    let totalGaps = 0;
    let missingVtCount = 0;
    let missingVaVrCount = 0;
    let benefitWithoutPayrollCount = 0;
    let missingPayrollCount = 0;

    for (const comp of competencias) {
      const cost = costByEmpComp.get(`${emp.id}__${comp}`);
      const adicionais = (cost?.verbas_adicionais as Record<string, unknown> | undefined) || {};

      const folhaAmount = round2(cost ? cost.valor_holerite || cost.valor_fixo || 0 : 0);
      const vtAmount = round2(cost?.valor_vt || 0);
      const vrAmount = round2(cost?.valor_vr || 0);
      const vaAmount = round2(cost?.valor_cesta || 0);
      const valorNivelAmount = round2(
        adicionais.valor_nivel !== undefined ? adicionais.valor_nivel : cost?.valor_ajuda_custo || 0
      );
      const bonusAmount = round2(cost?.valor_bonus || 0);

      const hasFolha = folhaAmount > 0;
      const hasVt = vtAmount > 0;
      const hasVr = vrAmount > 0;
      const hasVa = vaAmount > 0;
      const hasValorNivel = valorNivelAmount > 0;
      const hasBonus = bonusAmount > 0;
      const hasAnyBenefit = hasVt || hasVr || hasVa || hasValorNivel || hasBonus;

      const gaps: CltGapType[] = [];

      if (hasFolha && usuallyReceivesVt && !hasVt) {
        gaps.push('MISSING_VT');
        missingVtCount += 1;
      }
      if (hasFolha && usuallyReceivesVaVr && !hasVr && !hasVa) {
        gaps.push('MISSING_VA_VR');
        missingVaVrCount += 1;
      }
      if (!hasFolha && hasAnyBenefit) {
        gaps.push('BENEFIT_WITHOUT_PAYROLL');
        benefitWithoutPayrollCount += 1;
      }

      const companyHasPayroll = companiesWithPayrollInComp.get(comp)?.has(emp.company || '') || false;
      if (
        !cost &&
        emp.status === 'Ativo' &&
        companyHasPayroll &&
        wasAdmittedBeforeOrIn(emp.start_date, comp)
      ) {
        gaps.push('MISSING_PAYROLL_IN_MONTH');
        missingPayrollCount += 1;
      }

      totalGaps += gaps.length;

      months[comp] = {
        competencia: comp,
        hasFolha,
        folhaAmount,
        hasVt,
        vtAmount,
        hasVr,
        vrAmount,
        hasVa,
        vaAmount,
        hasValorNivel,
        valorNivelAmount,
        hasBonus,
        bonusAmount,
        gaps,
      };
    }

    // Filtra de acordo com gapFilter
    if (gapFilter === 'WITH_GAPS' && totalGaps === 0) continue;
    if (
      gapFilter !== 'ALL' &&
      gapFilter !== 'WITH_GAPS' &&
      !Object.values(months).some((m) => m.gaps.includes(gapFilter))
    ) {
      continue;
    }

    // Ignora colaboradores inativos que não têm nenhum registro nem lacuna na janela analisada
    const hasAnyDataOrGap =
      totalGaps > 0 ||
      Object.values(months).some(
        (m) => m.hasFolha || m.hasVt || m.hasVr || m.hasVa || m.hasValorNivel || m.hasBonus
      );
    if (!hasAnyDataOrGap) continue;

    rows.push({
      employeeId: emp.id,
      employeeName: emp.name,
      empresa: emp.company || '-',
      status: emp.status || 'Ativo',
      linkType: emp.linkType || 'CLT',
      months,
      totalGaps,
      missingVtCount,
      missingVaVrCount,
      benefitWithoutPayrollCount,
      missingPayrollCount,
      usuallyReceivesVt,
      usuallyReceivesVaVr,
    });
  }

  rows.sort((a, b) => {
    if (b.totalGaps !== a.totalGaps) return b.totalGaps - a.totalGaps;
    return a.employeeName.localeCompare(b.employeeName, 'pt-BR');
  });

  const summary: CltCoverageMatrixSummary = {
    totalEmployees: rows.length,
    employeesWithGaps: rows.filter((r) => r.totalGaps > 0).length,
    totalGaps: rows.reduce((s, r) => s + r.totalGaps, 0),
    missingVtCount: rows.reduce((s, r) => s + r.missingVtCount, 0),
    missingVaVrCount: rows.reduce((s, r) => s + r.missingVaVrCount, 0),
    benefitWithoutPayrollCount: rows.reduce((s, r) => s + r.benefitWithoutPayrollCount, 0),
    missingPayrollCount: rows.reduce((s, r) => s + r.missingPayrollCount, 0),
  };

  return { competencias, rows, summary };
}

/**
 * Exporta todas as lacunas detectadas na matriz em CSV compatível com Excel Brasil (UTF-8 BOM).
 */
export function generateCoverageGapsCsv(matrix: CltCoverageMatrixResult): string {
  const headers = [
    'Colaborador',
    'Empresa',
    'Status',
    'Competencia',
    'Tipo_Lacuna',
    'Folha',
    'VT',
    'VR',
    'VA_Cesta',
    'Valor_Nivel',
    'Bonificacao',
  ];

  const esc = (v: unknown) => `"${String(v ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
  const br = (v: number) => Number(v || 0).toFixed(2).replace('.', ',');

  const lines: string[] = [headers.map(esc).join(';')];

  for (const row of matrix.rows) {
    for (const comp of matrix.competencias) {
      const cell = row.months[comp];
      if (!cell || cell.gaps.length === 0) continue;

      for (const gap of cell.gaps) {
        lines.push(
          [
            row.employeeName,
            row.empresa,
            row.status,
            formatCompPtBr(comp),
            CLT_GAP_LABELS[gap],
            br(cell.folhaAmount),
            br(cell.vtAmount),
            br(cell.vrAmount),
            br(cell.vaAmount),
            br(cell.valorNivelAmount),
            br(cell.bonusAmount),
          ]
            .map(esc)
            .join(';')
        );
      }
    }
  }

  return '\uFEFF' + lines.join('\r\n');
}
