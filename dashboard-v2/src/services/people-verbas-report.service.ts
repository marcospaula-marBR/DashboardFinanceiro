import { calculateRowFinancials, RowFinancials } from '@/services/people-hr.service';
import { normalizeSearchText } from '@/lib/text-search';
import { isExplicitNonPjLink, normalizeCompanyName } from '@/types/loans';
import type { Employee, MonthlyCost } from '@/types/loans';

export type VerbaColumnGroup = 'folha' | 'beneficios' | 'blocos_contabeis';

export type VerbaColumnKey =
  | 'proventos'
  | 'fixo'
  | 'heNoturno'
  | 'decimoFerias'
  | 'adiantamento'
  | 'vt'
  | 'vr'
  | 'vaCesta'
  | 'bonus'
  | 'valorNivel'
  | 'ajudaCustoExtra'
  | 'beneficiosTotal'
  | 'bloco1TerceirosFgts'
  | 'inss'
  | 'irrf'
  | 'consignado'
  | 'pensao'
  | 'fgts'
  | 'bloco2Abatimentos'
  | 'descVt'
  | 'faltas'
  | 'descBenefFolha'
  | 'descAfastamentos'
  | 'descEstouroAnterior'
  | 'circulacaoPagoMes'
  | 'circulacaoMesAnterior'
  | 'custoEmpresa'
  | 'liquidoFolha';

export interface VerbaColumnDefinition {
  key: VerbaColumnKey;
  label: string;
  shortLabel: string;
  group: VerbaColumnGroup;
  groupLabel: string;
  isDiscount?: boolean;
}

export interface VerbaReportPreset {
  id: string;
  label: string;
  description: string;
  verbas: VerbaColumnKey[];
  suggestedLayout: 'matrix' | 'analytical';
}

export const VERBA_CATALOG: VerbaColumnDefinition[] = [
  // Folha / Proventos
  { key: 'proventos', label: 'Proventos da Folha (Holerite)', shortLabel: 'Proventos', group: 'folha', groupLabel: 'Folha / Proventos' },
  { key: 'fixo', label: 'Salário Base / Fixo', shortLabel: 'Salário Fixo', group: 'folha', groupLabel: 'Folha / Proventos' },
  { key: 'heNoturno', label: 'Horas Extras & Adic. Noturno', shortLabel: 'HE & Noturno', group: 'folha', groupLabel: 'Folha / Proventos' },
  { key: 'decimoFerias', label: '13º Salário, Férias & Rescisão', shortLabel: '13º/Férias/Resc.', group: 'folha', groupLabel: 'Folha / Proventos' },
  { key: 'adiantamento', label: 'Adiantamento Salarial', shortLabel: 'Adiantamento', group: 'folha', groupLabel: 'Folha / Proventos' },
  // Benefícios & Variáveis
  { key: 'vt', label: 'Vale Transporte (VT)', shortLabel: 'VT', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  { key: 'vr', label: 'Vale Refeição (VR)', shortLabel: 'VR', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  { key: 'vaCesta', label: 'Vale Alimentação / Cesta / Flash', shortLabel: 'VA / Cesta / Flash', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  { key: 'bonus', label: 'Bonificação / Variável', shortLabel: 'Bonificação', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  { key: 'valorNivel', label: 'Valor Nível (RH)', shortLabel: 'Valor Nível', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  { key: 'ajudaCustoExtra', label: 'Ajuda de Custo Extra', shortLabel: 'Ajuda Custo Extra', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  { key: 'beneficiosTotal', label: 'Total Benefícios + Variáveis', shortLabel: 'Total Benef.', group: 'beneficios', groupLabel: 'Benefícios & Variáveis' },
  // Blocos Contábeis CLT
  { key: 'bloco1TerceirosFgts', label: 'Bloco 1: Retidos Terceiros + FGTS', shortLabel: 'Bloco 1 (Terc.+FGTS)', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'inss', label: 'INSS Retido (Repasse)', shortLabel: 'INSS', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'irrf', label: 'IRRF Retido (Repasse)', shortLabel: 'IRRF', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'consignado', label: 'Consignado / Empréstimo Retido', shortLabel: 'Consignado', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'pensao', label: 'Pensão / Outros Repasses', shortLabel: 'Pensão', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'fgts', label: 'FGTS (Encargo 8%)', shortLabel: 'FGTS', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'bloco2Abatimentos', label: 'Bloco 2: Abatimentos Reais de Custo', shortLabel: 'Bloco 2 (Abatimentos)', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'descVt', label: 'Desconto VT (6% Folha)', shortLabel: 'Desc. VT 6%', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'faltas', label: 'Faltas / Atrasos Descontados', shortLabel: 'Faltas', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'descBenefFolha', label: 'Desconto VR/VA em Folha', shortLabel: 'Desc. VR/VA Folha', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'descAfastamentos', label: 'Afastamentos / Aviso Descontado (988)', shortLabel: 'Afastam. (988)', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'descEstouroAnterior', label: 'Estouro Mês Anterior (991)', shortLabel: 'Estouro Ant. (991)', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'circulacaoPagoMes', label: 'Bloco 3A: Circulação Pago no Mês (Resc./Fér.)', shortLabel: 'Bloco 3A (Pago Mês)', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'circulacaoMesAnterior', label: 'Bloco 3B: Circulação Já Pago Antes (Abat.)', shortLabel: 'Bloco 3B (Pago Antes)', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT', isDiscount: true },
  { key: 'custoEmpresa', label: 'Custo Empresa CLT (c/ Repasses + FGTS)', shortLabel: 'Custo Empresa', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
  { key: 'liquidoFolha', label: 'Líquido Folha (s/ Repasses/FGTS)', shortLabel: 'Líquido Folha', group: 'blocos_contabeis', groupLabel: 'Blocos Contábeis CLT' },
];

export const VERBA_REPORT_PRESETS: VerbaReportPreset[] = [
  {
    id: 'vt',
    label: 'Vale Transporte (VT)',
    description: 'Espelho mensal de VT por colaborador para conferência com planilhas/boletos.',
    verbas: ['vt'],
    suggestedLayout: 'matrix',
  },
  {
    id: 'va_cesta',
    label: 'VA / Cesta / Flash',
    description: 'Matriz mensal de Vale Alimentação, Cesta Básica e Flash Flexível.',
    verbas: ['vaCesta'],
    suggestedLayout: 'matrix',
  },
  {
    id: 'vr',
    label: 'Vale Refeição (VR)',
    description: 'Conferência de VR mensal por colaborador e competência.',
    verbas: ['vr'],
    suggestedLayout: 'matrix',
  },
  {
    id: 'nivel_bonus',
    label: 'Valor Nível & Bonificação',
    description: 'Separação exata entre Valor Nível (RH) e Bonificação para auditoria de metas.',
    verbas: ['valorNivel', 'bonus', 'ajudaCustoExtra'],
    suggestedLayout: 'analytical',
  },
  {
    id: 'pacote_beneficios',
    label: 'Pacote Completo de Benefícios',
    description: 'VT, VR, VA/Cesta, Bonificação, Valor Nível e Ajuda de Custo em colunas.',
    verbas: ['vt', 'vr', 'vaCesta', 'valorNivel', 'bonus', 'ajudaCustoExtra', 'beneficiosTotal'],
    suggestedLayout: 'analytical',
  },
  {
    id: 'folha_blocos',
    label: 'Folha × Blocos Contábeis CLT',
    description: 'Proventos da folha, Bloco 1 (Terceiros+FGTS), Bloco 2 (Abatimentos), Bloco 3 e Custo Empresa.',
    verbas: ['proventos', 'bloco1TerceirosFgts', 'bloco2Abatimentos', 'circulacaoPagoMes', 'circulacaoMesAnterior', 'custoEmpresa', 'liquidoFolha'],
    suggestedLayout: 'analytical',
  },
  {
    id: 'excecoes_folha',
    label: 'Exceções de Folha (Rescisão / Férias / Afast.)',
    description: 'Auditoria de Bloco 3 (3A Pago no Mês & 3B Já Pago Antes), Afastamentos (988) e Estouro Mês Anterior (991).',
    verbas: ['proventos', 'circulacaoPagoMes', 'circulacaoMesAnterior', 'descAfastamentos', 'descEstouroAnterior', 'custoEmpresa'],
    suggestedLayout: 'analytical',
  },
];

export interface VerbasReportParams {
  employees: Array<Partial<Employee> & { id: string; name: string }>;
  monthlyCosts: Partial<MonthlyCost>[];
  selectedVerbas: VerbaColumnKey[];
  layout: 'matrix' | 'analytical';
  empresaFilter?: string;
  vinculoFilter?: 'CLT' | 'ESTAGIO' | 'PJ' | 'ALL';
  competenciasFilter?: string[];
  periodStart?: string;
  periodEnd?: string;
  searchQuery?: string;
  hideZeroRows?: boolean;
}

export interface VerbasMatrixRow {
  employeeId: string;
  name: string;
  company: string;
  cpf: string;
  role: string;
  status: string;
  valuesByComp: Record<string, number>;
  rowTotal: number;
  monthsWithValue: number;
}

export interface VerbasAnalyticalRow {
  costId: string;
  employeeId: string;
  name: string;
  company: string;
  cpf: string;
  competencia: string;
  values: Record<VerbaColumnKey, number>;
  rowSumSelected: number;
}

export interface VerbasReportData {
  layout: 'matrix' | 'analytical';
  selectedVerbas: VerbaColumnKey[];
  verbaDefs: VerbaColumnDefinition[];
  competencias: string[];
  appliedFiltersSummary: string;
  matrixRows: VerbasMatrixRow[];
  matrixTotalsByComp: Record<string, number>;
  matrixGrandTotal: number;
  analyticalRows: VerbasAnalyticalRow[];
  analyticalTotalsByVerba: Record<string, number>;
  analyticalSubtotalsByComp: Record<string, Record<string, number>>;
  uniqueEmployeesCount: number;
  totalRecordsCount: number;
}

const VERBA_DEF_MAP = new Map<VerbaColumnKey, VerbaColumnDefinition>(
  VERBA_CATALOG.map((d) => [d.key, d])
);

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function escapeHtml(text?: string | number | null): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBrMoney(value: number): string {
  return (value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatCsvNumber(value: number): string {
  return round2(value || 0).toFixed(2).replace('.', ',');
}

export function formatCompetenciaShort(comp: string): string {
  const parts = String(comp || '').split('-');
  if (parts.length >= 2) {
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const idx = parseInt(parts[1], 10) - 1;
    const label = months[idx] || parts[1];
    return `${label}/${parts[0].slice(2)}`;
  }
  return comp || '-';
}

/**
 * Extracts a deterministic value for any HR/accounting verba from a monthly cost row.
 */
export function extractVerbaValue(
  cost: Partial<MonthlyCost>,
  isCLT: boolean,
  key: VerbaColumnKey,
  precomputedFin?: RowFinancials
): number {
  const fin = precomputedFin || calculateRowFinancials(cost, isCLT);
  const adicionais = (cost.verbas_adicionais as Record<string, unknown> | undefined) || {};
  const hasExplicitValorNivel = adicionais.valor_nivel !== undefined && adicionais.valor_nivel !== null;
  const valorNivelVal = round2(Number(adicionais.valor_nivel || 0));

  switch (key) {
    case 'proventos':
      return round2(fin.proventosFolha);
    case 'fixo':
      return round2(fin.fixo);
    case 'heNoturno':
      return round2(fin.heNoturno);
    case 'decimoFerias':
      return round2(fin.decimoFerias);
    case 'adiantamento':
      return round2(fin.adiantamento);
    case 'vt':
      return round2(fin.vt);
    case 'vr':
      return round2(fin.vr);
    case 'vaCesta':
      return round2(fin.cesta);
    case 'bonus':
      return round2(fin.bonus);
    case 'valorNivel':
      return valorNivelVal;
    case 'ajudaCustoExtra': {
      if (adicionais.ajuda_custo_extra !== undefined && adicionais.ajuda_custo_extra !== null) {
        return round2(Number(adicionais.ajuda_custo_extra || 0));
      }
      if (hasExplicitValorNivel) {
        return Math.max(0, round2(fin.ajudaCusto - valorNivelVal));
      }
      return round2(fin.ajudaCusto);
    }
    case 'beneficiosTotal':
      return round2(fin.beneficios);
    case 'bloco1TerceirosFgts':
      return round2(fin.retidosTerceirosComFgts);
    case 'inss':
      return round2(fin.inss);
    case 'irrf':
      return round2(fin.irrf);
    case 'consignado':
      return round2(fin.consig);
    case 'pensao':
      return round2(fin.pensao);
    case 'fgts':
      return round2(fin.fgts);
    case 'bloco2Abatimentos':
      return round2(fin.descontosAbatimentoCusto);
    case 'descVt':
      return round2(fin.descVt);
    case 'faltas':
      return round2(fin.faltas);
    case 'descBenefFolha':
      return round2(fin.descBeneficiosFolha);
    case 'descAfastamentos':
      return round2(fin.descAfastamentos);
    case 'descEstouroAnterior':
      return round2(fin.descEstouroAnterior);
    case 'circulacaoPagoMes':
      return round2(fin.circulacaoPagoMes);
    case 'circulacaoMesAnterior':
      return round2(fin.circulacaoMesAnterior);
    case 'custoEmpresa':
      return round2(fin.custoEmpresaTotal);
    case 'liquidoFolha':
      return round2(fin.realTotal);
    default:
      return 0;
  }
}

function resolveEmployeeRegime(
  cost: Partial<MonthlyCost>,
  emp?: Partial<Employee>
): 'CLT' | 'ESTAGIO' | 'PJ' {
  const link = String(emp?.linkType || cost.vinculo_tipo || '').toUpperCase();
  if (link.includes('ESTAG')) return 'ESTAGIO';
  if (cost.vinculo_tipo === 'CLT' || isExplicitNonPjLink(emp?.linkType)) return 'CLT';
  return 'PJ';
}

/**
 * Builds configurable Matrix or Analytical HR/payroll report datasets from system data.
 */
export function buildVerbasReportData(params: VerbasReportParams): VerbasReportData {
  const selectedVerbas: VerbaColumnKey[] =
    params.selectedVerbas && params.selectedVerbas.length > 0 ? params.selectedVerbas : ['vt'];
  const verbaDefs = selectedVerbas
    .map((k) => VERBA_DEF_MAP.get(k))
    .filter((d): d is VerbaColumnDefinition => Boolean(d));

  const empMap = new Map<string, Partial<Employee> & { id: string; name: string }>();
  for (const emp of params.employees || []) {
    empMap.set(emp.id, emp);
  }

  const empresaFilterNorm =
    params.empresaFilter && params.empresaFilter !== 'ALL' && params.empresaFilter !== 'all'
      ? normalizeCompanyName(params.empresaFilter)
      : '';
  const vinculoFilter = params.vinculoFilter || 'CLT';
  const compSet =
    params.competenciasFilter && params.competenciasFilter.length > 0
      ? new Set(params.competenciasFilter.map((c) => String(c).slice(0, 7)))
      : null;
  const periodStartYm = params.periodStart ? String(params.periodStart).slice(0, 7) : '';
  const periodEndYm = params.periodEnd ? String(params.periodEnd).slice(0, 7) : '';
  const searchNorm = normalizeSearchText(params.searchQuery);
  const hideZeroRows = params.hideZeroRows !== false;

  const filteredAnalytical: VerbasAnalyticalRow[] = [];
  const compUsedSet = new Set<string>();

  for (let i = 0; i < (params.monthlyCosts || []).length; i++) {
    const cost = params.monthlyCosts[i];
    const empId = String(cost.employee_id || '');
    const emp = empMap.get(empId);
    const regime = resolveEmployeeRegime(cost, emp);

    if (vinculoFilter !== 'ALL' && regime !== vinculoFilter) continue;

    const company = normalizeCompanyName(emp?.company || (cost as Record<string, unknown>).empresa as string || '');
    if (empresaFilterNorm && company !== empresaFilterNorm) continue;

    const comp = String(cost.competencia || '').trim();
    const compYm = comp.slice(0, 7);
    if (!compYm) continue;
    if (compSet && !compSet.has(compYm)) continue;
    if (periodStartYm && compYm < periodStartYm) continue;
    if (periodEndYm && compYm > periodEndYm) continue;

    const name = String(emp?.name || (cost as Record<string, unknown>).nome_colaborador || 'Colaborador').trim();
    if (searchNorm) {
      const hay = normalizeSearchText(`${name} ${emp?.document_id || ''} ${emp?.job_role || emp?.department || ''} ${company}`);
      if (!hay.includes(searchNorm)) continue;
    }

    const isCLT = regime === 'CLT' || regime === 'ESTAGIO';
    const fin = calculateRowFinancials(cost, isCLT);
    const values = {} as Record<VerbaColumnKey, number>;
    let rowSumSelected = 0;

    for (const key of selectedVerbas) {
      const v = extractVerbaValue(cost, isCLT, key, fin);
      values[key] = v;
      const def = VERBA_DEF_MAP.get(key);
      if (selectedVerbas.length === 1) {
        rowSumSelected = v;
      } else {
        rowSumSelected = round2(rowSumSelected + (def?.isDiscount ? -v : v));
      }
    }

    const hasAnyNonZero = selectedVerbas.some((k) => Math.abs(values[k] || 0) > 0.0001);
    if (hideZeroRows && !hasAnyNonZero) continue;

    const canonicalComp = comp.length >= 10 ? comp.slice(0, 10) : `${compYm}-01`;
    compUsedSet.add(canonicalComp);

    filteredAnalytical.push({
      costId: String(cost.id || `${empId}-${canonicalComp}-${i}`),
      employeeId: empId || name,
      name,
      company: company || '-',
      cpf: String(emp?.document_id || '-'),
      competencia: canonicalComp,
      values,
      rowSumSelected,
    });
  }

  filteredAnalytical.sort((a, b) => {
    const cmp = b.competencia.localeCompare(a.competencia);
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  const competencias = Array.from(compUsedSet).sort((a, b) => a.localeCompare(b));

  // Build Matrix Rows (Employee x Competencias)
  const matrixMap = new Map<string, VerbasMatrixRow>();
  const matrixTotalsByComp: Record<string, number> = {};
  for (const c of competencias) matrixTotalsByComp[c] = 0;

  for (const row of filteredAnalytical) {
    let mRow = matrixMap.get(row.employeeId);
    if (!mRow) {
      const emp = empMap.get(row.employeeId);
      mRow = {
        employeeId: row.employeeId,
        name: row.name,
        company: row.company,
        cpf: row.cpf,
        role: String(emp?.job_role || emp?.department || '-'),
        status: String(emp?.status || 'Ativo'),
        valuesByComp: {},
        rowTotal: 0,
        monthsWithValue: 0,
      };
      matrixMap.set(row.employeeId, mRow);
    }

    const cellVal = round2((mRow.valuesByComp[row.competencia] || 0) + row.rowSumSelected);
    mRow.valuesByComp[row.competencia] = cellVal;
    mRow.rowTotal = round2(mRow.rowTotal + row.rowSumSelected);
    matrixTotalsByComp[row.competencia] = round2((matrixTotalsByComp[row.competencia] || 0) + row.rowSumSelected);
  }

  const matrixRows = Array.from(matrixMap.values())
    .map((r) => ({
      ...r,
      monthsWithValue: competencias.filter((c) => Math.abs(r.valuesByComp[c] || 0) > 0.0001).length,
    }))
    .filter((r) => !hideZeroRows || r.monthsWithValue > 0 || Math.abs(r.rowTotal) > 0.0001)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const matrixGrandTotal = round2(
    Object.values(matrixTotalsByComp).reduce((sum, val) => sum + val, 0)
  );

  // Analytical Totals & Subtotals
  const analyticalTotalsByVerba: Record<string, number> = {};
  const analyticalSubtotalsByComp: Record<string, Record<string, number>> = {};

  for (const k of selectedVerbas) analyticalTotalsByVerba[k] = 0;

  for (const row of filteredAnalytical) {
    if (!analyticalSubtotalsByComp[row.competencia]) {
      analyticalSubtotalsByComp[row.competencia] = {};
      for (const k of selectedVerbas) analyticalSubtotalsByComp[row.competencia][k] = 0;
    }
    for (const k of selectedVerbas) {
      const val = row.values[k] || 0;
      analyticalTotalsByVerba[k] = round2((analyticalTotalsByVerba[k] || 0) + val);
      analyticalSubtotalsByComp[row.competencia][k] = round2(
        (analyticalSubtotalsByComp[row.competencia][k] || 0) + val
      );
    }
  }

  const filterParts = [
    `Vínculo: ${vinculoFilter === 'ALL' ? 'Todos' : vinculoFilter}`,
    `Empresa: ${empresaFilterNorm || 'Todas'}`,
    competencias.length > 0
      ? `Competências: ${competencias.map(formatCompetenciaShort).join(', ')}`
      : 'Competências: Nenhuma',
    hideZeroRows ? 'Ocultando zerados' : 'Incluindo zerados',
  ];

  return {
    layout: params.layout,
    selectedVerbas,
    verbaDefs,
    competencias,
    appliedFiltersSummary: filterParts.join(' · '),
    matrixRows,
    matrixTotalsByComp,
    matrixGrandTotal,
    analyticalRows: filteredAnalytical,
    analyticalTotalsByVerba,
    analyticalSubtotalsByComp,
    uniqueEmployeesCount: matrixRows.length,
    totalRecordsCount: filteredAnalytical.length,
  };
}

/**
 * Renders printable HTML (Save as PDF ready) without violet/purple colors and with strict XSS escaping.
 */
export function generateVerbasReportHtml(
  report: VerbasReportData,
  meta?: { title?: string; generatedBy?: string }
): string {
  const title = meta?.title || `Relatório por Verbas — ${report.verbaDefs.map((v) => v.shortLabel).join(' + ')}`;
  const generatedAt = new Date().toLocaleString('pt-BR');

  const tableHtml =
    report.layout === 'matrix'
      ? `
      <table>
        <thead>
          <tr>
            <th>Colaborador</th>
            <th>Empresa</th>
            <th>CPF</th>
            ${report.competencias.map((c) => `<th class="num">${escapeHtml(formatCompetenciaShort(c))}</th>`).join('')}
            <th class="num total-col">Total</th>
          </tr>
        </thead>
        <tbody>
          ${
            report.matrixRows.length === 0
              ? `<tr><td colspan="${4 + report.competencias.length}" class="empty">Nenhum registro encontrado para os filtros selecionados.</td></tr>`
              : report.matrixRows
                  .map(
                    (row) => `
                <tr>
                  <td><strong>${escapeHtml(row.name)}</strong><div class="sub">${escapeHtml(row.role)}</div></td>
                  <td>${escapeHtml(row.company)}</td>
                  <td class="mono">${escapeHtml(row.cpf)}</td>
                  ${report.competencias
                    .map((c) => {
                      const val = row.valuesByComp[c] || 0;
                      return `<td class="num">${val !== 0 ? escapeHtml(formatBrMoney(val)) : '<span class="muted">—</span>'}</td>`;
                    })
                    .join('')}
                  <td class="num total-col"><strong>${escapeHtml(formatBrMoney(row.rowTotal))}</strong></td>
                </tr>`
                  )
                  .join('')
          }
        </tbody>
        ${
          report.matrixRows.length > 0
            ? `<tfoot>
                <tr>
                  <td colspan="3"><strong>TOTAL GERAL (${report.matrixRows.length} colaborador(es))</strong></td>
                  ${report.competencias
                    .map((c) => `<td class="num"><strong>${escapeHtml(formatBrMoney(report.matrixTotalsByComp[c] || 0))}</strong></td>`)
                    .join('')}
                  <td class="num total-col"><strong>${escapeHtml(formatBrMoney(report.matrixGrandTotal))}</strong></td>
                </tr>
              </tfoot>`
            : ''
        }
      </table>`
      : `
      <table>
        <thead>
          <tr>
            <th>Competência</th>
            <th>Colaborador</th>
            <th>Empresa</th>
            ${report.verbaDefs.map((v) => `<th class="num">${escapeHtml(v.shortLabel)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${
            report.analyticalRows.length === 0
              ? `<tr><td colspan="${3 + report.verbaDefs.length}" class="empty">Nenhum lançamento encontrado para os filtros selecionados.</td></tr>`
              : report.analyticalRows
                  .map(
                    (row) => `
                <tr>
                  <td class="mono">${escapeHtml(formatCompetenciaShort(row.competencia))}</td>
                  <td><strong>${escapeHtml(row.name)}</strong><div class="sub">${escapeHtml(row.cpf)}</div></td>
                  <td>${escapeHtml(row.company)}</td>
                  ${report.verbaDefs
                    .map((v) => {
                      const val = row.values[v.key] || 0;
                      return `<td class="num ${v.isDiscount ? 'neg' : ''}">${val !== 0 ? (v.isDiscount ? '-' : '') + escapeHtml(formatBrMoney(val)) : '<span class="muted">—</span>'}</td>`;
                    })
                    .join('')}
                </tr>`
                  )
                  .join('')
          }
        </tbody>
        ${
          report.analyticalRows.length > 0
            ? `<tfoot>
                <tr>
                  <td colspan="3"><strong>TOTAL GERAL (${report.analyticalRows.length} lançamento(s))</strong></td>
                  ${report.verbaDefs
                    .map((v) => {
                      const tot = report.analyticalTotalsByVerba[v.key] || 0;
                      return `<td class="num ${v.isDiscount ? 'neg' : ''}"><strong>${v.isDiscount && tot > 0 ? '-' : ''}${escapeHtml(formatBrMoney(tot))}</strong></td>`;
                    })
                    .join('')}
                </tr>
              </tfoot>`
            : ''
        }
      </table>`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, Segoe UI, Arial, sans-serif; margin: 24px; color: #0f172a; background: #ffffff; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #059669; padding-bottom: 12px; margin-bottom: 14px; }
    .brand { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #047857; }
    h1 { font-size: 18px; margin: 4px 0 4px 0; color: #0f172a; }
    .filters { font-size: 10px; color: #475569; }
    .kpis { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px; background: #f8fafc; min-width: 140px; }
    .kpi .k-label { font-size: 9px; font-weight: 800; text-transform: uppercase; color: #64748b; }
    .kpi .k-val { font-size: 15px; font-weight: 900; color: #0f172a; margin-top: 2px; }
    .kpi.accent { border-color: #10b981; background: #ecfdf5; }
    .kpi.accent .k-val { color: #047857; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; vertical-align: middle; }
    thead th { background: #0f172a; color: #f8fafc; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tfoot td { background: #ecfdf5; border-top: 2px solid #059669; color: #064e3b; font-size: 11px; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .neg { color: #be123c; }
    .mono { font-family: Consolas, monospace; font-size: 10px; white-space: nowrap; }
    .sub { font-size: 9px; color: #64748b; }
    .muted { color: #94a3b8; }
    .empty { text-align: center; padding: 24px; color: #64748b; font-style: italic; }
    .total-col { background: #f0fdf4; }
    .actions { display: flex; gap: 8px; margin-bottom: 12px; }
    .btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #059669; background: #059669; color: #fff; font-weight: 700; cursor: pointer; font-size: 11px; }
    @media print { .actions { display: none; } body { margin: 10px; } }
  </style>
</head>
<body>
  <div class="actions">
    <button class="btn" onclick="window.print()">Imprimir / Salvar PDF</button>
  </div>
  <div class="header">
    <div>
      <div class="brand">People &amp; Folha CLT · Relatório Configurável por Verbas</div>
      <h1>${escapeHtml(title)}</h1>
      <div class="filters">${escapeHtml(report.appliedFiltersSummary)}</div>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">
      <div>Emitido em: <strong>${escapeHtml(generatedAt)}</strong></div>
      ${meta?.generatedBy ? `<div>Responsável: ${escapeHtml(meta.generatedBy)}</div>` : ''}
      <div>Modo: <strong>${report.layout === 'matrix' ? 'Matriz (Colaborador × Mês)' : 'Analítico por Lançamento'}</strong></div>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="k-label">Colaboradores</div><div class="k-val">${report.uniqueEmployeesCount}</div></div>
    <div class="kpi"><div class="k-label">Lançamentos</div><div class="k-val">${report.totalRecordsCount}</div></div>
    <div class="kpi"><div class="k-label">Verbas Selecionadas</div><div class="k-val">${report.verbaDefs.length}</div></div>
    ${
      report.layout === 'matrix'
        ? `<div class="kpi accent"><div class="k-label">Total Consolidado</div><div class="k-val">${escapeHtml(formatBrMoney(report.matrixGrandTotal))}</div></div>`
        : ''
    }
  </div>
  ${tableHtml}
</body>
</html>`;
}

/**
 * Generates an Excel-friendly CSV (UTF-8 BOM, semicolon delimiter, pt-BR decimals).
 */
export function generateVerbasReportCsv(report: VerbasReportData): string {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  if (report.layout === 'matrix') {
    const header = [
      'Colaborador',
      'Empresa',
      'CPF',
      'Cargo',
      ...report.competencias.map(formatCompetenciaShort),
      'Total',
    ];
    const lines = [header.map(esc).join(';')];
    for (const row of report.matrixRows) {
      lines.push(
        [
          row.name,
          row.company,
          row.cpf,
          row.role,
          ...report.competencias.map((c) => formatCsvNumber(row.valuesByComp[c] || 0)),
          formatCsvNumber(row.rowTotal),
        ]
          .map(esc)
          .join(';')
      );
    }
    if (report.matrixRows.length > 0) {
      lines.push(
        [
          'TOTAL GERAL',
          '',
          '',
          '',
          ...report.competencias.map((c) => formatCsvNumber(report.matrixTotalsByComp[c] || 0)),
          formatCsvNumber(report.matrixGrandTotal),
        ]
          .map(esc)
          .join(';')
      );
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  const header = [
    'Competência',
    'Colaborador',
    'Empresa',
    'CPF',
    ...report.verbaDefs.map((v) => v.label),
  ];
  const lines = [header.map(esc).join(';')];
  for (const row of report.analyticalRows) {
    lines.push(
      [
        formatCompetenciaShort(row.competencia),
        row.name,
        row.company,
        row.cpf,
        ...report.verbaDefs.map((v) => formatCsvNumber(row.values[v.key] || 0)),
      ]
        .map(esc)
        .join(';')
    );
  }
  if (report.analyticalRows.length > 0) {
    lines.push(
      [
        'TOTAL GERAL',
        '',
        '',
        '',
        ...report.verbaDefs.map((v) => formatCsvNumber(report.analyticalTotalsByVerba[v.key] || 0)),
      ]
        .map(esc)
        .join(';')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}
