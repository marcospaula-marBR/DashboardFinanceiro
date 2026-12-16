import {
  cleanEmployeeNameSpacing,
  CltAuditCategory,
  CltBatchWarning,
  CltExtractedEntry,
  CltParsedFileResult,
  CltPayrollPayload,
} from '@/services/people-clt-batch-parser.service';
import {
  HR_CATEGORY_LABELS,
  matchCltEmployee,
  PendingDivergenceItem,
} from '@/services/people-clt-reconciliation.service';
import { calculateRowFinancials } from '@/services/people-hr.service';
import { normalizeSearchText } from '@/lib/text-search';
import { isExplicitNonPjLink, normalizeCompanyName } from '@/types/loans';
import type { Employee, MonthlyCost } from '@/types/loans';

export type RobotAuditItemStatus =
  | 'MATCHED'
  | 'ACKNOWLEDGED'
  | 'DIVERGENT'
  | 'ONLY_IN_FILE'
  | 'ONLY_IN_SYSTEM'
  | 'UNMATCHED';

export interface RobotAcknowledgedDecision {
  decision: 'KEEP_CURRENT' | 'PENDING_DIVERGENCE';
  note?: string;
}

export interface RobotAuditSubDiff {
  field: string;
  label: string;
  fileValue: number;
  systemValue: number;
  diffAmount: number;
}

export interface RobotAuditScopeKey {
  company: string; // normalized company or 'ALL'
  competencia: string; // YYYY-MM-01
  category: CltAuditCategory;
  categoryLabel: string;
}

export interface RobotAuditItem {
  id: string;
  status: RobotAuditItemStatus;
  competencia: string;
  company: string;
  category: CltAuditCategory;
  categoryLabel: string;
  employeeId: string | null;
  employeeName: string;
  cpf: string;
  matchMethod: 'CPF' | 'EXACT_NAME' | 'FUZZY_NAME' | 'SYSTEM_DB' | 'UNMATCHED';
  matchScore: number;
  isInactiveEmployee?: boolean;
  fileValue: number;
  systemValue: number;
  diffAmount: number; // fileValue - systemValue
  diffPct: number | null;
  sourceFiles: string[];
  sourceDetails: string;
  hasMultipleFileSources?: boolean;
  acknowledgedNote?: string;
  note?: string;
  subFieldDiffs?: RobotAuditSubDiff[];
  subDiffsAbsTotal?: number;
  entries: CltExtractedEntry[];
}

export interface RobotAuditCategorySummary {
  category: CltAuditCategory;
  categoryLabel: string;
  totalItems: number;
  matchedCount: number;
  acknowledgedCount: number;
  divergentCount: number;
  onlyInFileCount: number;
  onlyInSystemCount: number;
  unmatchedCount: number;
  totalFileAmount: number;
  totalSystemAmount: number;
  netDiffAmount: number;
}

export interface RobotAuditCompetenciaSummary {
  competencia: string;
  totalItems: number;
  matchedCount: number;
  issuesCount: number;
  totalFileAmount: number;
  totalSystemAmount: number;
  netDiffAmount: number;
}

export interface RobotAuditSummaryStats {
  totalItems: number;
  matchedCount: number;
  acknowledgedCount: number;
  divergentCount: number;
  onlyInFileCount: number;
  onlyInSystemCount: number;
  unmatchedCount: number;
  issuesCount: number;
  adherencePct: number;
  totalFileAmount: number;
  totalSystemAmount: number;
  netDiffAmount: number;
  absDiffAmount: number;
}

export interface RobotAuditReport {
  summary: RobotAuditSummaryStats;
  auditedScopes: RobotAuditScopeKey[];
  byCategory: RobotAuditCategorySummary[];
  byCompetencia: RobotAuditCompetenciaSummary[];
  items: RobotAuditItem[];
  warnings: CltBatchWarning[];
}

export interface TabularParseOptions {
  fileName: string;
  fileHash: string;
  sheetName?: string;
  defaultCategory?: CltAuditCategory | 'AUTO';
  defaultCompetencia?: string;
  defaultCompany?: string;
}

const MONTHS_NAME_MAP: Record<string, string> = {
  JAN: '01', JANEIRO: '01',
  FEV: '02', FEVEREIRO: '02', FEB: '02',
  MAR: '03', MARCO: '03',
  ABR: '04', ABRIL: '04', APR: '04',
  MAI: '05', MAIO: '05', MAY: '05',
  JUN: '06', JUNHO: '06',
  JUL: '07', JULHO: '07',
  AGO: '08', AGOSTO: '08', AUG: '08',
  SET: '09', SETEMBRO: '09', SEP: '09',
  OUT: '10', OUTUBRO: '10', OCT: '10',
  NOV: '11', NOVEMBRO: '11',
  DEZ: '12', DEZEMBRO: '12', DEC: '12',
};

const STATUS_SEVERITY_ORDER: Record<RobotAuditItemStatus, number> = {
  DIVERGENT: 0,
  ONLY_IN_SYSTEM: 1,
  ONLY_IN_FILE: 2,
  UNMATCHED: 3,
  ACKNOWLEDGED: 4,
  MATCHED: 5,
};

function round2(n: unknown): number {
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function cleanCpf(cpf?: string | null): string {
  return String(cpf || '').replace(/\D/g, '');
}

function normalizeNameKey(raw?: string | null): string {
  return normalizeSearchText(cleanEmployeeNameSpacing(String(raw || '')));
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

function formatCompShort(comp: string): string {
  const p = String(comp || '').split('-');
  return p.length >= 2 ? `${p[1]}/${p[0]}` : comp || '-';
}

/**
 * Parses numeric, BR ("R$ 1.234,56" / "320,00"), and US ("1234.56") currency cells.
 */
export function parseFlexibleMoney(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? round2(val) : 0;
  }
  const raw = String(val ?? '').trim();
  if (!raw || raw === '-' || raw === '—' || raw === '–' || /^n\/?a$/i.test(raw)) return 0;

  let cleaned = raw.replace(/R\$/gi, '').replace(/\s+/g, '');
  const isNeg = cleaned.startsWith('-') || (cleaned.startsWith('(') && cleaned.endsWith(')'));
  cleaned = cleaned.replace(/[()-]/g, '');

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let numStr = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      // 1.234,56 -> 1234.56
      numStr = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // 1,234.56 -> 1234.56
      numStr = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const decimals = cleaned.length - lastComma - 1;
    numStr = decimals <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (lastDot > -1) {
    const decimals = cleaned.length - lastDot - 1;
    if (decimals === 3 && cleaned.length >= 5) {
      numStr = cleaned.replace(/\./g, '');
    }
  }

  const parsed = parseFloat(numStr);
  if (!Number.isFinite(parsed)) return 0;
  return round2(isNeg ? -parsed : parsed);
}

/**
 * Parses month/year column headers or cells ("mai/26", "05/2026", "2026-05-01", Excel serial) into YYYY-MM-01.
 */
export function parseFlexibleCompetencia(val: unknown): string {
  if (typeof val === 'number' && val > 30000 && val < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      if (y >= 2020 && y <= 2040) return `${y}-${m}-01`;
    }
  }

  const raw = normalizeSearchText(String(val ?? ''));
  if (!raw) return '';

  // YYYY-MM-DD or YYYY-MM
  const isoMatch = raw.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])(?:[-/]\d{1,2})?\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-01`;
  }

  // MM/YYYY or MM-YYYY
  const brNumMatch = raw.match(/\b(0?[1-9]|1[0-2])[-/](20\d{2})\b/);
  if (brNumMatch) {
    return `${brNumMatch[2]}-${brNumMatch[1].padStart(2, '0')}-01`;
  }

  // MAI/26, MAIO/2026, AGO-26
  const monthTokens = Object.keys(MONTHS_NAME_MAP).join('|');
  const namedMatch = raw.match(new RegExp(`\\b(${monthTokens})\\s*[-/\\\\ ]\\s*(\\d{2,4})\\b`, 'i'));
  if (namedMatch) {
    const mm = MONTHS_NAME_MAP[namedMatch[1].toUpperCase()];
    const rawYear = namedMatch[2];
    const yyyy = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    if (mm && yyyy.length === 4) return `${yyyy}-${mm}-01`;
  }

  return '';
}

function inferCategoryFromLabel(text?: string | null): CltAuditCategory | null {
  const norm = normalizeSearchText(text);
  if (!norm) return null;

  if (/\bvalor\s*nivel\b|\bnivel\b/.test(norm) && !/bonif/.test(norm)) return 'VALOR_NIVEL';
  if (/bonif|bonus|comiss/.test(norm)) return 'BONIFICACAO';
  if (/vale\s*transp|\bvt\b|transporte/.test(norm)) return 'VT';
  if (/vale\s*refei|\bvr\b/.test(norm)) return 'VR';
  if (/vale\s*aliment|\bva\b|cesta|flash|alimenta/.test(norm)) return 'VA_CESTA';
  if (/ajuda\s*de\s*custo|ajuda\s*custo|premiac|remedio/.test(norm)) return 'AJUDA_CUSTO';
  if (/folha|holerite|provento|salario\s*bruto/.test(norm)) return 'FOLHA';
  return null;
}

function inferCompanyFromText(text?: string | null): string {
  const norm = normalizeSearchText(text);
  if (!norm) return '';
  if (/mar\s*brasil|marbr|mar\s*br\b/.test(norm)) return 'MarBR';
  if (/\bdzm\b|gfrance|real\s*contabil/.test(norm)) return 'DZM';
  if (/\bg2\b/.test(norm)) return 'G2';
  return '';
}

/**
 * Parses generic CSV / XLSX rows (either Collaborator × Months matrix or multi-verba tabular)
 * into CltParsedFileResult compatible with both Robot Auditor and Reconciliation.
 */
export function parseTabularRowsToAuditEntries(
  rows: unknown[][],
  opts: TabularParseOptions
): CltParsedFileResult {
  const warnings: CltBatchWarning[] = [];
  const entries: CltExtractedEntry[] = [];
  const competenciasSet = new Set<string>();

  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      fileName: opts.fileName,
      fileHash: opts.fileHash,
      numPages: 1,
      detectedLayouts: ['PLANILHA_TABULAR'],
      competencias: [],
      entries: [],
      ignoredItems: [],
      warnings,
      pageChecks: [],
    };
  }

  const contextScanLimit = Math.min(rows.length, 15);
  let headerRowIdx = -1;
  let nameColIdx = -1;
  let cpfColIdx = -1;
  let compColIdx = -1;
  let companyColIdx = -1;

  for (let r = 0; r < contextScanLimit; r++) {
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const cell = normalizeSearchText(String(row[c] ?? ''));
      if (!cell) continue;
      if (
        cell === 'colaborador' ||
        cell === 'nome' ||
        cell === 'nome completo' ||
        cell === 'funcionario' ||
        cell === 'empregado' ||
        cell.startsWith('colaborador') ||
        cell.startsWith('nome do colaborador')
      ) {
        headerRowIdx = r;
        nameColIdx = c;
        break;
      }
    }
    if (headerRowIdx >= 0) break;
  }

  if (headerRowIdx < 0 || nameColIdx < 0) {
    warnings.push({
      id: `warn-tab-no-header-${opts.fileName}`,
      type: 'UNPARSED_PAGE',
      severity: 'warning',
      fileName: opts.fileName,
      pageNumber: 1,
      competencia: opts.defaultCompetencia || '',
      empresa: opts.defaultCompany || '',
      message: `Cabeçalho "Colaborador / Nome" não localizado na planilha "${opts.sheetName || opts.fileName}".`,
    });
    return {
      fileName: opts.fileName,
      fileHash: opts.fileHash,
      numPages: 1,
      detectedLayouts: ['PLANILHA_TABULAR'],
      competencias: [],
      entries: [],
      ignoredItems: [],
      warnings,
      pageChecks: [],
    };
  }

  const preambleText = rows
    .slice(0, headerRowIdx)
    .map((r) => (r || []).map((x) => String(x ?? '')).join(' '))
    .join(' ');
  const inferredCompFromTitle =
    parseFlexibleCompetencia(preambleText) ||
    parseFlexibleCompetencia(opts.sheetName) ||
    parseFlexibleCompetencia(opts.fileName) ||
    opts.defaultCompetencia ||
    '';
  const inferredCompanyFromTitle =
    inferCompanyFromText(preambleText) ||
    inferCompanyFromText(opts.sheetName) ||
    inferCompanyFromText(opts.fileName) ||
    (opts.defaultCompany ? normalizeCompanyName(opts.defaultCompany) : '');
  const fallbackCategory: CltAuditCategory =
    (opts.defaultCategory && opts.defaultCategory !== 'AUTO' ? opts.defaultCategory : null) ||
    inferCategoryFromLabel(preambleText) ||
    inferCategoryFromLabel(opts.sheetName) ||
    inferCategoryFromLabel(opts.fileName) ||
    'VA_CESTA';

  const headerRow = rows[headerRowIdx] || [];
  const monthColumns: Array<{ colIdx: number; competencia: string }> = [];
  const verbaColumns: Array<{ colIdx: number; category: CltAuditCategory }> = [];
  let genericValueColIdx = -1;

  for (let c = 0; c < headerRow.length; c++) {
    if (c === nameColIdx) continue;
    const rawHeader = String(headerRow[c] ?? '').trim();
    const normHeader = normalizeSearchText(rawHeader);
    if (!normHeader) continue;

    if (cpfColIdx < 0 && /\bcpf\b|documento/.test(normHeader)) {
      cpfColIdx = c;
      continue;
    }
    if (compColIdx < 0 && /\bcompetencia\b|\bmes\b|referencia|periodo/.test(normHeader)) {
      compColIdx = c;
      continue;
    }
    if (companyColIdx < 0 && /\bempresa\b|unidade|tomador|filial/.test(normHeader)) {
      companyColIdx = c;
      continue;
    }

    const colComp = parseFlexibleCompetencia(rawHeader);
    if (colComp) {
      monthColumns.push({ colIdx: c, competencia: colComp });
      continue;
    }

    const colCat = inferCategoryFromLabel(rawHeader);
    if (colCat) {
      verbaColumns.push({ colIdx: c, category: colCat });
      continue;
    }

    if (genericValueColIdx < 0 && /^valor$|^total$|^total geral$|^valor liquido$|^valor a pagar$/.test(normHeader)) {
      genericValueColIdx = c;
    }
  }

  const isMatrixMode = monthColumns.length > 0;
  let seq = 0;

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawName = cleanEmployeeNameSpacing(String(row[nameColIdx] ?? '').trim());
    if (!rawName) continue;

    const normName = normalizeSearchText(rawName);
    if (
      normName === 'colaborador' ||
      normName === 'nome' ||
      normName.startsWith('total') ||
      normName.startsWith('subtotal') ||
      normName === 'resumo'
    ) {
      continue;
    }

    // Remove leading numeric index if pasted from PDF/Excel ("1 Flavio Silva")
    const cleanedName = rawName.replace(/^\d{1,3}\s+/, '').trim();
    if (!cleanedName || cleanedName.length < 2) continue;

    const cpf = cpfColIdx >= 0 ? String(row[cpfColIdx] ?? '').trim() : '';
    const rowCompany =
      companyColIdx >= 0 && String(row[companyColIdx] ?? '').trim()
        ? normalizeCompanyName(String(row[companyColIdx]))
        : inferredCompanyFromTitle;

    if (isMatrixMode) {
      for (const mCol of monthColumns) {
        const amount = parseFlexibleMoney(row[mCol.colIdx]);
        if (amount <= 0) continue;
        seq += 1;
        competenciasSet.add(mCol.competencia);
        entries.push({
          id: `tab-${opts.fileHash.slice(0, 8)}-${seq}`,
          fileName: opts.fileName,
          pageNumber: 1,
          layoutType: 'PLANILHA_TABULAR',
          subSource: opts.sheetName ? `Planilha (${opts.sheetName})` : 'Planilha CSV/Excel',
          empresa: rowCompany,
          competencia: mCol.competencia,
          category: opts.defaultCategory && opts.defaultCategory !== 'AUTO' ? opts.defaultCategory : fallbackCategory,
          employeeName: cleanedName,
          cpf,
          amount,
        });
      }
    } else {
      const rowComp =
        (compColIdx >= 0 ? parseFlexibleCompetencia(row[compColIdx]) : '') || inferredCompFromTitle;
      if (!rowComp) continue;

      if (verbaColumns.length > 0) {
        for (const vCol of verbaColumns) {
          const amount = parseFlexibleMoney(row[vCol.colIdx]);
          if (amount <= 0) continue;
          seq += 1;
          competenciasSet.add(rowComp);
          entries.push({
            id: `tab-${opts.fileHash.slice(0, 8)}-${seq}`,
            fileName: opts.fileName,
            pageNumber: 1,
            layoutType: 'PLANILHA_TABULAR',
            subSource: opts.sheetName ? `Planilha (${opts.sheetName})` : 'Planilha CSV/Excel',
            empresa: rowCompany,
            competencia: rowComp,
            category: vCol.category,
            employeeName: cleanedName,
            cpf,
            amount,
          });
        }
      } else if (genericValueColIdx >= 0) {
        const amount = parseFlexibleMoney(row[genericValueColIdx]);
        if (amount > 0) {
          seq += 1;
          competenciasSet.add(rowComp);
          entries.push({
            id: `tab-${opts.fileHash.slice(0, 8)}-${seq}`,
            fileName: opts.fileName,
            pageNumber: 1,
            layoutType: 'PLANILHA_TABULAR',
            subSource: opts.sheetName ? `Planilha (${opts.sheetName})` : 'Planilha CSV/Excel',
            empresa: rowCompany,
            competencia: rowComp,
            category: fallbackCategory,
            employeeName: cleanedName,
            cpf,
            amount,
          });
        }
      }
    }
  }

  return {
    fileName: opts.fileName,
    fileHash: opts.fileHash,
    numPages: 1,
    detectedLayouts: ['PLANILHA_TABULAR'],
    competencias: Array.from(competenciasSet).sort(),
    entries,
    ignoredItems: [],
    warnings,
    pageChecks: [],
  };
}

/**
 * Reads the official system amount stored in MonthlyCost for a given CltAuditCategory.
 */
export function getSystemValueForAuditCategory(
  cost: Partial<MonthlyCost> | undefined,
  category: CltAuditCategory
): number {
  if (!cost) return 0;
  const adicionais = (cost.verbas_adicionais as Record<string, unknown> | undefined) || {};
  const hasValorNivel = adicionais.valor_nivel !== undefined && adicionais.valor_nivel !== null;
  const valorNivel = round2(Number(adicionais.valor_nivel || 0));

  switch (category) {
    case 'FOLHA':
      return round2(cost.valor_holerite || cost.valor_fixo || 0);
    case 'VT':
      return round2(cost.valor_vt || 0);
    case 'VR':
      return round2(cost.valor_vr || 0);
    case 'VA_CESTA':
      return round2(cost.valor_cesta || 0);
    case 'BONIFICACAO':
      return round2(cost.valor_bonus || 0);
    case 'VALOR_NIVEL':
      return valorNivel;
    case 'AJUDA_CUSTO':
      if (adicionais.ajuda_custo_extra !== undefined && adicionais.ajuda_custo_extra !== null) {
        return round2(Number(adicionais.ajuda_custo_extra || 0));
      }
      if (hasValorNivel) {
        return Math.max(0, round2((cost.valor_ajuda_custo || 0) - valorNivel));
      }
      return round2(cost.valor_ajuda_custo || 0);
    default:
      return 0;
  }
}

function buildPayrollSubDiffs(
  payload: CltPayrollPayload,
  cost: Partial<MonthlyCost>,
  tolerance: number
): RobotAuditSubDiff[] {
  const fin = calculateRowFinancials(cost, true);
  const checks: Array<{ field: string; label: string; fileVal: number; sysVal: number }> = [
    { field: 'valor_holerite', label: 'Proventos (Holerite)', fileVal: round2(payload.valor_holerite), sysVal: round2(fin.proventosFolha) },
    { field: 'inss_empregado', label: 'INSS Retido', fileVal: round2(payload.inss_empregado), sysVal: round2(fin.inss) },
    { field: 'irrf_empregado', label: 'IRRF Retido', fileVal: round2(payload.irrf_empregado), sysVal: round2(fin.irrf) },
    { field: 'desconto_vt_6', label: 'Desconto VT (6%)', fileVal: round2(payload.desconto_vt_6), sysVal: round2(fin.descVt) },
    { field: 'valor_faltas', label: 'Faltas Descontadas', fileVal: round2(payload.valor_faltas), sysVal: round2(fin.faltas) },
    { field: 'valor_consignado', label: 'Consignado / Empréstimo', fileVal: round2(payload.valor_consignado), sysVal: round2(fin.consig) },
    { field: 'valor_pensao_alimenticia', label: 'Pensão / Outros Repasses', fileVal: round2(payload.valor_pensao_alimenticia), sysVal: round2(fin.pensao) },
    { field: 'desconto_beneficios_folha', label: 'Desc. VR/VA em Folha', fileVal: round2(payload.desconto_beneficios_folha), sysVal: round2(fin.descBeneficiosFolha) },
    { field: 'desconto_afastamentos', label: 'Afastamentos / Aviso (988)', fileVal: round2(payload.desconto_afastamentos || 0), sysVal: round2(fin.descAfastamentos) },
    { field: 'desconto_estouro_anterior', label: 'Estouro Mês Anterior (991)', fileVal: round2(payload.desconto_estouro_anterior || 0), sysVal: round2(fin.descEstouroAnterior) },
    { field: 'circulacao_pago_mes', label: 'Circulação Pago Mês (Resc./Fér.)', fileVal: round2(payload.circulacao_pago_mes || 0), sysVal: round2(fin.circulacaoPagoMes) },
    { field: 'valor_fgts', label: 'FGTS (8%)', fileVal: round2(payload.valor_fgts), sysVal: round2(fin.fgts) },
  ];

  const diffs: RobotAuditSubDiff[] = [];
  for (const ch of checks) {
    const d = round2(ch.fileVal - ch.sysVal);
    if (Math.abs(d) > tolerance) {
      diffs.push({
        field: ch.field,
        label: ch.label,
        fileValue: ch.fileVal,
        systemValue: ch.sysVal,
        diffAmount: d,
      });
    }
  }
  return diffs;
}

function isCltOrEstagioEmployee(emp?: Partial<Employee>): boolean {
  if (!emp) return true;
  if (isExplicitNonPjLink(emp.linkType)) return true;
  const link = String(emp.linkType || '').toUpperCase();
  return !link.includes('PJ') && !link.includes('MEI');
}

function isEmployeeInactiveStatus(status?: string | null): boolean {
  const s = normalizeSearchText(status);
  return s === 'inativo' || s === 'desligado' || s === 'demitido';
}

/**
 * Strictly read-only bidirectional auditor comparing uploaded reports (File) against system MonthlyCost records.
 * Performs File -> System verification AND reverse System -> File gap detection within audited scopes.
 */
export function runBidirectionalCltAudit(params: {
  entries: CltExtractedEntry[];
  warnings?: CltBatchWarning[];
  employees: Employee[];
  existingCosts: MonthlyCost[];
  tolerance?: number;
  acknowledgedKeys?: Record<string, RobotAcknowledgedDecision>;
}): RobotAuditReport {
  const tolerance = params.tolerance ?? 0.01;
  const cltEmployees = (params.employees || []).filter((e) => isCltOrEstagioEmployee(e));
  const empById = new Map<string, Employee>(cltEmployees.map((e) => [e.id, e]));

  // Map existing CLT costs by (employeeId + competenciaYM)
  const costMap = new Map<string, MonthlyCost>();
  const cltCosts: MonthlyCost[] = [];
  for (const cost of params.existingCosts || []) {
    const emp = empById.get(cost.employee_id);
    if (cost.vinculo_tipo !== 'CLT' && !isCltOrEstagioEmployee(emp)) continue;
    if (cost.vinculo_tipo && String(cost.vinculo_tipo) !== 'CLT' && String(cost.vinculo_tipo) !== 'Estagiário') continue;
    const compYm = String(cost.competencia || '').slice(0, 7);
    if (!compYm) continue;
    cltCosts.push(cost);
    costMap.set(`${cost.employee_id}::${compYm}`, cost);
  }

  // Track audited scopes: company (normalized or ALL) + competencia (YYYY-MM-01) + category
  const scopesMap = new Map<string, RobotAuditScopeKey>();

  interface GroupedFileEntry {
    groupKey: string;
    employee: Employee | null;
    matchMethod: 'CPF' | 'EXACT_NAME' | 'FUZZY_NAME' | 'UNMATCHED';
    matchScore: number;
    competencia: string;
    company: string;
    category: CltAuditCategory;
    entries: CltExtractedEntry[];
  }

  const grouped = new Map<string, GroupedFileEntry>();

  for (const entry of params.entries || []) {
    const compRaw = String(entry.competencia || '').trim();
    const compYm = compRaw.slice(0, 7);
    if (!compYm) continue;
    const canonicalComp = `${compYm}-01`;

    const match = matchCltEmployee(entry.employeeName, entry.cpf, cltEmployees);
    const resolvedEmp = match.employee;
    const resolvedCompanyRaw = entry.empresa || resolvedEmp?.company || '';
    const resolvedCompany = resolvedCompanyRaw ? normalizeCompanyName(resolvedCompanyRaw) : 'ALL';

    const scopeKey = `${resolvedCompany}::${canonicalComp}::${entry.category}`;
    if (!scopesMap.has(scopeKey)) {
      scopesMap.set(scopeKey, {
        company: resolvedCompany,
        competencia: canonicalComp,
        category: entry.category,
        categoryLabel: HR_CATEGORY_LABELS[entry.category] || entry.category,
      });
    }

    const identityKey = resolvedEmp
      ? resolvedEmp.id
      : `UNMATCHED:${normalizeNameKey(entry.employeeName) || entry.id}`;
    const gKey = `${identityKey}::${canonicalComp}::${entry.category}`;

    let group = grouped.get(gKey);
    if (!group) {
      group = {
        groupKey: gKey,
        employee: resolvedEmp,
        matchMethod: match.method,
        matchScore: match.score,
        competencia: canonicalComp,
        company: resolvedCompany === 'ALL' ? '-' : resolvedCompany,
        category: entry.category,
        entries: [],
      };
      grouped.set(gKey, group);
    }
    group.entries.push(entry);
  }

  const items: RobotAuditItem[] = [];
  const seenSystemKeys = new Set<string>();

  // Step 3: File -> System comparison
  for (const g of grouped.values()) {
    const compYm = g.competencia.slice(0, 7);
    const systemCost = g.employee ? costMap.get(`${g.employee.id}::${compYm}`) : undefined;
    if (g.employee) {
      seenSystemKeys.add(`${g.employee.id}::${compYm}::${g.category}`);
    }

    // Aggregate multiple entries for the same (employee, comp, category)
    let fileValue = 0;
    let hasMultipleFileSources = false;
    let note: string | undefined;

    if (g.entries.length === 1) {
      fileValue = round2(g.entries[0].amount);
    } else {
      const hasAdditive = g.entries.some((e) => e.isAdditive);
      const distinctSubSources = Array.from(new Set(g.entries.map((e) => e.subSource)));
      if (hasAdditive) {
        fileValue = round2(g.entries.reduce((s, e) => s + e.amount, 0));
      } else if (distinctSubSources.length > 1) {
        const distinctValues = Array.from(new Set(g.entries.map((e) => round2(e.amount))));
        hasMultipleFileSources = distinctValues.length > 1;
        // Take latest/highest and flag in note when conflicting sources exist
        fileValue = round2(g.entries[g.entries.length - 1].amount);
        if (hasMultipleFileSources) {
          note = `Múltiplas fontes com valores distintos no arquivo: ${g.entries
            .map((e) => `${e.subSource} (${formatBrMoney(e.amount)})`)
            .join(' × ')}`;
        }
      } else {
        fileValue = round2(g.entries.reduce((s, e) => s + e.amount, 0));
      }
    }

    const systemValue = getSystemValueForAuditCategory(systemCost, g.category);
    const diffAmount = round2(fileValue - systemValue);
    const diffPct =
      systemValue > 0 ? round2((diffAmount / systemValue) * 100) : null;

    let subFieldDiffs: RobotAuditSubDiff[] | undefined;
    let subDiffsAbsTotal = 0;
    const latestPayrollEntry = [...g.entries].reverse().find((e) => Boolean(e.payrollPayload));
    if (g.category === 'FOLHA' && latestPayrollEntry?.payrollPayload && systemCost) {
      const diffs = buildPayrollSubDiffs(latestPayrollEntry.payrollPayload, systemCost, tolerance);
      if (diffs.length > 0) {
        subFieldDiffs = diffs;
        subDiffsAbsTotal = round2(diffs.reduce((s, d) => s + Math.abs(d.diffAmount), 0));
      }
    }

    let status: RobotAuditItemStatus;
    let acknowledgedNote: string | undefined;
    if (!g.employee) {
      status = 'UNMATCHED';
    } else if (systemValue <= tolerance && fileValue > tolerance) {
      status = 'ONLY_IN_FILE';
    } else if (Math.abs(diffAmount) <= tolerance && (!subFieldDiffs || subFieldDiffs.length === 0) && !hasMultipleFileSources) {
      status = 'MATCHED';
    } else {
      status = 'DIVERGENT';
      if (!note && Math.abs(diffAmount) <= tolerance && subFieldDiffs && subFieldDiffs.length > 0) {
        note = `Proventos conferem, mas há ${subFieldDiffs.length} divergência(s) em descontos/FGTS.`;
      }
    }

    if (g.employee && (status === 'DIVERGENT' || status === 'ONLY_IN_FILE')) {
      const ackKey = `${g.employee.id}::${compYm}::${g.category}`;
      const ack = params.acknowledgedKeys?.[ackKey];
      if (ack?.decision === 'KEEP_CURRENT') {
        status = 'ACKNOWLEDGED';
        acknowledgedNote = ack.note?.trim() || undefined;
        const ackSummary = acknowledgedNote
          ? `Valor atual do sistema mantido por decisão do auditor e enviado para Divergências Pendentes (${acknowledgedNote}).`
          : 'Valor atual do sistema mantido por decisão do auditor e enviado para Divergências Pendentes.';
        note = note ? `${ackSummary} · ${note}` : ackSummary;
      }
    }

    const sourceFiles = Array.from(new Set(g.entries.map((e) => e.fileName)));
    const sourceDetails = g.entries
      .map((e) => `${e.fileName}${e.pageNumber ? ` p.${e.pageNumber}` : ''} (${formatBrMoney(e.amount)})`)
      .join(' | ');

    items.push({
      id: `audit-${g.groupKey}`,
      status,
      competencia: g.competencia,
      company: g.company,
      category: g.category,
      categoryLabel: HR_CATEGORY_LABELS[g.category] || g.category,
      employeeId: g.employee?.id || null,
      employeeName: g.employee?.name || g.entries[0].employeeName,
      cpf: g.employee?.document_id || g.entries[0].cpf || '',
      matchMethod: g.matchMethod,
      matchScore: g.matchScore,
      isInactiveEmployee: g.employee ? isEmployeeInactiveStatus(g.employee.status) : false,
      fileValue,
      systemValue,
      diffAmount,
      diffPct,
      sourceFiles,
      sourceDetails,
      hasMultipleFileSources,
      acknowledgedNote,
      note,
      subFieldDiffs,
      subDiffsAbsTotal: subDiffsAbsTotal > 0 ? subDiffsAbsTotal : undefined,
      entries: g.entries,
    });
  }

  // Step 4: Reverse pass (System -> File) inside audited scopes
  const auditedScopes = Array.from(scopesMap.values());
  for (const cost of cltCosts) {
    const compYm = String(cost.competencia || '').slice(0, 7);
    if (!compYm) continue;
    const canonicalComp = `${compYm}-01`;
    const emp = empById.get(cost.employee_id);
    const empCompany = normalizeCompanyName(emp?.company || (cost as unknown as Record<string, unknown>).empresa as string || '');

    for (const scope of auditedScopes) {
      if (scope.competencia !== canonicalComp) continue;
      if (scope.company !== 'ALL' && empCompany && scope.company !== empCompany) continue;

      const sysKey = `${cost.employee_id}::${compYm}::${scope.category}`;
      if (seenSystemKeys.has(sysKey)) continue;

      const systemValue = getSystemValueForAuditCategory(cost, scope.category);
      if (systemValue <= tolerance) continue;

      seenSystemKeys.add(sysKey);
      const isInactive = isEmployeeInactiveStatus(emp?.status);
      items.push({
        id: `audit-sys-${sysKey}`,
        status: 'ONLY_IN_SYSTEM',
        competencia: canonicalComp,
        company: empCompany || (scope.company === 'ALL' ? '-' : scope.company),
        category: scope.category,
        categoryLabel: scope.categoryLabel,
        employeeId: cost.employee_id,
        employeeName: emp?.name || (cost as unknown as Record<string, unknown>).nome_colaborador as string || 'Colaborador',
        cpf: emp?.document_id || '',
        matchMethod: 'SYSTEM_DB',
        matchScore: 1,
        isInactiveEmployee: isInactive,
        fileValue: 0,
        systemValue,
        diffAmount: round2(-systemValue),
        diffPct: -100,
        sourceFiles: [],
        sourceDetails: `Lançado no sistema (${formatBrMoney(systemValue)}), ausente nos arquivos enviados para ${formatCompShort(canonicalComp)}.`,
        note: isInactive
          ? 'Colaborador marcado como Inativo/Desligado no sistema — verificar possível pagamento indevido.'
          : 'Lançamento existente no sistema não localizado no relatório enviado.',
        entries: [],
      });
    }
  }

  // Deterministic ordering
  items.sort((a, b) => {
    const sevDiff = STATUS_SEVERITY_ORDER[a.status] - STATUS_SEVERITY_ORDER[b.status];
    if (sevDiff !== 0) return sevDiff;
    const compCmp = b.competencia.localeCompare(a.competencia);
    if (compCmp !== 0) return compCmp;
    return a.employeeName.localeCompare(b.employeeName, 'pt-BR');
  });

  // Summary metrics
  let matchedCount = 0;
  let acknowledgedCount = 0;
  let divergentCount = 0;
  let onlyInFileCount = 0;
  let onlyInSystemCount = 0;
  let unmatchedCount = 0;
  let totalFileAmount = 0;
  let totalSystemAmount = 0;
  let absDiffAmount = 0;

  const catSummaryMap = new Map<CltAuditCategory, RobotAuditCategorySummary>();
  const compSummaryMap = new Map<string, RobotAuditCompetenciaSummary>();

  for (const item of items) {
    if (item.status === 'MATCHED') matchedCount += 1;
    else if (item.status === 'ACKNOWLEDGED') acknowledgedCount += 1;
    else if (item.status === 'DIVERGENT') divergentCount += 1;
    else if (item.status === 'ONLY_IN_FILE') onlyInFileCount += 1;
    else if (item.status === 'ONLY_IN_SYSTEM') onlyInSystemCount += 1;
    else if (item.status === 'UNMATCHED') unmatchedCount += 1;

    totalFileAmount = round2(totalFileAmount + item.fileValue);
    totalSystemAmount = round2(totalSystemAmount + item.systemValue);
    absDiffAmount = round2(absDiffAmount + Math.abs(item.diffAmount));

    let catSum = catSummaryMap.get(item.category);
    if (!catSum) {
      catSum = {
        category: item.category,
        categoryLabel: item.categoryLabel,
        totalItems: 0,
        matchedCount: 0,
        acknowledgedCount: 0,
        divergentCount: 0,
        onlyInFileCount: 0,
        onlyInSystemCount: 0,
        unmatchedCount: 0,
        totalFileAmount: 0,
        totalSystemAmount: 0,
        netDiffAmount: 0,
      };
      catSummaryMap.set(item.category, catSum);
    }
    catSum.totalItems += 1;
    if (item.status === 'MATCHED') catSum.matchedCount += 1;
    if (item.status === 'ACKNOWLEDGED') catSum.acknowledgedCount += 1;
    if (item.status === 'DIVERGENT') catSum.divergentCount += 1;
    if (item.status === 'ONLY_IN_FILE') catSum.onlyInFileCount += 1;
    if (item.status === 'ONLY_IN_SYSTEM') catSum.onlyInSystemCount += 1;
    if (item.status === 'UNMATCHED') catSum.unmatchedCount += 1;
    catSum.totalFileAmount = round2(catSum.totalFileAmount + item.fileValue);
    catSum.totalSystemAmount = round2(catSum.totalSystemAmount + item.systemValue);
    catSum.netDiffAmount = round2(catSum.totalFileAmount - catSum.totalSystemAmount);

    let compSum = compSummaryMap.get(item.competencia);
    if (!compSum) {
      compSum = {
        competencia: item.competencia,
        totalItems: 0,
        matchedCount: 0,
        issuesCount: 0,
        totalFileAmount: 0,
        totalSystemAmount: 0,
        netDiffAmount: 0,
      };
      compSummaryMap.set(item.competencia, compSum);
    }
    compSum.totalItems += 1;
    if (item.status === 'MATCHED' || item.status === 'ACKNOWLEDGED') compSum.matchedCount += 1;
    else compSum.issuesCount += 1;
    compSum.totalFileAmount = round2(compSum.totalFileAmount + item.fileValue);
    compSum.totalSystemAmount = round2(compSum.totalSystemAmount + item.systemValue);
    compSum.netDiffAmount = round2(compSum.totalFileAmount - compSum.totalSystemAmount);
  }

  const totalItems = items.length;
  const issuesCount = divergentCount + onlyInFileCount + onlyInSystemCount + unmatchedCount;
  const adherencePct = totalItems > 0 ? round2(((matchedCount + acknowledgedCount) / totalItems) * 100) : 100;

  return {
    summary: {
      totalItems,
      matchedCount,
      acknowledgedCount,
      divergentCount,
      onlyInFileCount,
      onlyInSystemCount,
      unmatchedCount,
      issuesCount,
      adherencePct,
      totalFileAmount,
      totalSystemAmount,
      netDiffAmount: round2(totalFileAmount - totalSystemAmount),
      absDiffAmount,
    },
    auditedScopes,
    byCategory: Array.from(catSummaryMap.values()),
    byCompetencia: Array.from(compSummaryMap.values()).sort((a, b) =>
      b.competencia.localeCompare(a.competencia)
    ),
    items,
    warnings: params.warnings || [],
  };
}

/**
 * Converts all non-matched items from a Robot Audit report into PendingDivergenceItem records
 * compatible with saveCltImportDivergences.
 */
export function buildPendingDivergencesFromAuditReport(
  report: RobotAuditReport
): PendingDivergenceItem[] {
  const statusReasonMap: Record<Exclude<RobotAuditItemStatus, 'MATCHED' | 'ACKNOWLEDGED'>, string> = {
    DIVERGENT: 'Divergência entre relatório externo e sistema (Robô Auditor)',
    ONLY_IN_FILE: 'Lançamento presente no arquivo, ausente no sistema',
    ONLY_IN_SYSTEM: 'Lançamento ativo no sistema, ausente no relatório enviado',
    UNMATCHED: 'Colaborador não identificado no cadastro CLT do sistema',
  };

  return (report.items || [])
    .filter(
      (it): it is RobotAuditItem & { status: Exclude<RobotAuditItemStatus, 'MATCHED' | 'ACKNOWLEDGED'> } =>
        it.status !== 'MATCHED' && it.status !== 'ACKNOWLEDGED'
    )
    .map((it) => ({
      id: `robot-div-${it.id}`,
      competencia: it.competencia,
      empresa: it.company,
      employeeId: it.employeeId,
      employeeName: it.employeeName,
      cpf: it.cpf,
      category: it.category,
      categoryLabel: it.categoryLabel,
      currentValue: it.systemValue,
      reportedValue: it.fileValue,
      deltaAbs: it.diffAmount,
      deltaPct: it.diffPct,
      decisionTaken: it.status === 'UNMATCHED' ? 'UNMATCHED' : 'PENDING_DIVERGENCE',
      reason: statusReasonMap[it.status],
      sourceSummary: it.sourceDetails || 'Robô Auditor Bidirecional',
      auditorNote: it.note,
      status: 'PENDENTE',
    }));
}

const STATUS_BADGE_LABELS: Record<RobotAuditItemStatus, string> = {
  MATCHED: 'Conferido',
  ACKNOWLEDGED: 'Mantido (Tratativa)',
  DIVERGENT: 'Divergente',
  ONLY_IN_FILE: 'Só no Arquivo',
  ONLY_IN_SYSTEM: 'Só no Sistema',
  UNMATCHED: 'Não Identificado',
};

/**
 * Generates printable HTML/PDF Audit Verdict (zero violet/purple colors, XSS escaped).
 */
export function generateRobotAuditReportHtml(
  report: RobotAuditReport,
  meta?: { title?: string; fileNames?: string[]; onlyIssues?: boolean }
): string {
  const onlyIssues = Boolean(meta?.onlyIssues);
  const rows = onlyIssues
    ? report.items.filter((i) => i.status !== 'MATCHED' && i.status !== 'ACKNOWLEDGED')
    : report.items;
  const title = meta?.title || 'Laudo de Auditoria Bidirecional CLT (Arquivo × Sistema)';
  const generatedAt = new Date().toLocaleString('pt-BR');
  const filesLabel =
    meta?.fileNames && meta.fileNames.length > 0 ? meta.fileNames.join(', ') : 'Lote enviado';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, Segoe UI, Arial, sans-serif; margin: 22px; color: #0f172a; background: #fff; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #0284c7; padding-bottom: 10px; margin-bottom: 14px; }
    .tag { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #0369a1; }
    h1 { font-size: 18px; margin: 4px 0; }
    .sub { font-size: 10px; color: #475569; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .kpi .lbl { font-size: 9px; font-weight: 800; text-transform: uppercase; color: #64748b; }
    .kpi .val { font-size: 16px; font-weight: 900; margin-top: 2px; }
    .kpi.ok { border-color: #10b981; background: #ecfdf5; color: #065f46; }
    .kpi.warn { border-color: #f59e0b; background: #fffbeb; color: #92400e; }
    .kpi.err { border-color: #f43f5e; background: #fff1f2; color: #9f1239; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; vertical-align: top; }
    thead th { background: #0f172a; color: #f8fafc; font-size: 9px; text-transform: uppercase; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 800; text-transform: uppercase; }
    .b-MATCHED { background: #dcfce7; color: #166534; }
    .b-ACKNOWLEDGED { background: #ccfbf1; color: #0f766e; }
    .b-DIVERGENT { background: #fef3c7; color: #92400e; }
    .b-ONLY_IN_FILE { background: #e0f2fe; color: #075985; }
    .b-ONLY_IN_SYSTEM { background: #ffe4e6; color: #9f1239; }
    .b-UNMATCHED { background: #e2e8f0; color: #334155; }
    .subdiffs { margin-top: 4px; padding: 4px 6px; background: #fffbeb; border-left: 2px solid #f59e0b; font-size: 9px; color: #78350f; }
    .actions { margin-bottom: 12px; }
    .btn { padding: 8px 14px; border-radius: 8px; border: 0; background: #059669; color: #fff; font-weight: 700; cursor: pointer; font-size: 11px; }
    @media print { .actions { display: none; } body { margin: 10px; } }
  </style>
</head>
<body>
  <div class="actions"><button class="btn" onclick="window.print()">Imprimir / Salvar PDF</button></div>
  <div class="header">
    <div>
      <div class="tag">Robô Auditor Bidirecional · Modo Somente-Leitura</div>
      <h1>${escapeHtml(title)}</h1>
      <div class="sub">Arquivos analisados: ${escapeHtml(filesLabel)}</div>
    </div>
    <div class="sub" style="text-align:right;">
      <div>Emitido em: <strong>${escapeHtml(generatedAt)}</strong></div>
      <div>Escopos verificados: <strong>${report.auditedScopes.length}</strong></div>
    </div>
  </div>
  <div class="kpis">
    <div class="kpi ok"><div class="lbl">Aderência</div><div class="val">${report.summary.adherencePct.toFixed(1)}%</div></div>
    <div class="kpi"><div class="lbl">Total Auditado</div><div class="val">${report.summary.totalItems}</div></div>
    <div class="kpi warn"><div class="lbl">Divergentes</div><div class="val">${report.summary.divergentCount}</div></div>
    <div class="kpi err"><div class="lbl">Só no Sistema</div><div class="val">${report.summary.onlyInSystemCount}</div></div>
    <div class="kpi"><div class="lbl">Só no Arquivo</div><div class="val">${report.summary.onlyInFileCount}</div></div>
    <div class="kpi"><div class="lbl">Δ Líquido (Arq - Sis)</div><div class="val">${escapeHtml(formatBrMoney(report.summary.netDiffAmount))}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Status</th>
        <th>Comp.</th>
        <th>Empresa</th>
        <th>Colaborador</th>
        <th>Verba</th>
        <th class="num">Arquivo</th>
        <th class="num">Sistema</th>
        <th class="num">Diferença (Δ)</th>
        <th>Observação / Origem</th>
      </tr>
    </thead>
    <tbody>
      ${
        rows.length === 0
          ? `<tr><td colspan="9" style="text-align:center;padding:20px;color:#64748b;">Nenhum apontamento encontrado neste filtro.</td></tr>`
          : rows
              .map(
                (it) => `
          <tr>
            <td><span class="badge b-${it.status}">${escapeHtml(STATUS_BADGE_LABELS[it.status])}</span></td>
            <td>${escapeHtml(formatCompShort(it.competencia))}</td>
            <td>${escapeHtml(it.company)}</td>
            <td><strong>${escapeHtml(it.employeeName)}</strong>${it.isInactiveEmployee ? ' <span class="badge b-ONLY_IN_SYSTEM">Inativo</span>' : ''}<div class="sub">${escapeHtml(it.cpf)}</div></td>
            <td>${escapeHtml(it.categoryLabel)}</td>
            <td class="num">${escapeHtml(formatBrMoney(it.fileValue))}</td>
            <td class="num">${escapeHtml(formatBrMoney(it.systemValue))}</td>
            <td class="num">${
              Math.abs(it.diffAmount) <= 0.01 && (it.subDiffsAbsTotal || 0) > 0.01
                ? `<strong style="color:#b45309">Sub-rubricas: Δ ${escapeHtml(formatBrMoney(it.subDiffsAbsTotal || 0))}</strong><div class="sub">Proventos OK</div>`
                : `<strong>${escapeHtml(formatBrMoney(it.diffAmount))}</strong>${it.diffPct !== null ? `<div class="sub">${it.diffPct > 0 ? '+' : ''}${it.diffPct.toFixed(1)}%</div>` : ''}`
            }</td>
            <td>
              <div>${escapeHtml(it.note || it.sourceDetails || '-')}</div>
              ${
                it.subFieldDiffs && it.subFieldDiffs.length > 0
                  ? `<div class="subdiffs">${it.subFieldDiffs
                      .map(
                        (sd) =>
                          `${escapeHtml(sd.label)}: Arq ${escapeHtml(formatBrMoney(sd.fileValue))} × Sis ${escapeHtml(formatBrMoney(sd.systemValue))}`
                      )
                      .join(' · ')}</div>`
                  : ''
              }
            </td>
          </tr>`
              )
              .join('')
      }
    </tbody>
  </table>
</body>
</html>`;
}

/**
 * Exports Robot Audit items to Excel-friendly UTF-8 CSV.
 */
export function generateRobotAuditReportCsv(
  report: RobotAuditReport,
  opts?: { onlyIssues?: boolean }
): string {
  const rows = opts?.onlyIssues
    ? report.items.filter((i) => i.status !== 'MATCHED' && i.status !== 'ACKNOWLEDGED')
    : report.items;
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const fmtNum = (n: number) => round2(n).toFixed(2).replace('.', ',');

  const header = [
    'Status',
    'Competência',
    'Empresa',
    'Colaborador',
    'CPF',
    'Inativo no Sistema',
    'Verba',
    'Valor Arquivo',
    'Valor Sistema',
    'Diferença (R$)',
    'Diferença (%)',
    'Observação / Sub-diferenças',
  ];

  const lines = [header.map(esc).join(';')];
  for (const it of rows) {
    const subTxt =
      it.subFieldDiffs && it.subFieldDiffs.length > 0
        ? it.subFieldDiffs
            .map((sd) => `${sd.label}: Arq ${sd.fileValue.toFixed(2)} vs Sis ${sd.systemValue.toFixed(2)}`)
            .join(' | ')
        : '';
    lines.push(
      [
        STATUS_BADGE_LABELS[it.status],
        formatCompShort(it.competencia),
        it.company,
        it.employeeName,
        it.cpf,
        it.isInactiveEmployee ? 'Sim' : 'Não',
        it.categoryLabel,
        fmtNum(it.fileValue),
        fmtNum(it.systemValue),
        fmtNum(it.diffAmount),
        it.diffPct !== null ? `${it.diffPct.toFixed(2).replace('.', ',')}%` : '',
        [it.note, subTxt, it.sourceDetails].filter(Boolean).join(' — '),
      ]
        .map(esc)
        .join(';')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}

export const ROBOT_AUDIT_SESSION_STORAGE_KEY = 'clt_robot_audit_session_v1';

export interface RobotAuditPersistedSession {
  fileNames: string[];
  parsedFiles: CltParsedFileResult[];
  acknowledgedMap: Record<string, RobotAcknowledgedDecision>;
  savedAt: string;
}

/**
 * Serializa a sessão atual do Robô Auditor para armazenamento em sessionStorage sem perda dos arquivos parseados.
 */
export function serializeRobotAuditSession(session: RobotAuditPersistedSession): string | null {
  if (!session || !Array.isArray(session.parsedFiles) || session.parsedFiles.length === 0) {
    return null;
  }
  try {
    return JSON.stringify({
      fileNames: Array.isArray(session.fileNames) ? session.fileNames : [],
      parsedFiles: session.parsedFiles,
      acknowledgedMap: session.acknowledgedMap || {},
      savedAt: session.savedAt || new Date().toISOString(),
    });
  } catch {
    return null;
  }
}

/**
 * Restaura com segurança uma sessão salva do Robô Auditor, ignorando JSON corrompido ou payload inválido.
 */
export function deserializeRobotAuditSession(
  raw: string | null | undefined
): RobotAuditPersistedSession | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RobotAuditPersistedSession> | null;
    if (!parsed || !Array.isArray(parsed.parsedFiles) || parsed.parsedFiles.length === 0) {
      return null;
    }
    return {
      fileNames: Array.isArray(parsed.fileNames)
        ? parsed.fileNames.filter((n): n is string => typeof n === 'string')
        : parsed.parsedFiles.map((f) => f.fileName).filter(Boolean),
      parsedFiles: parsed.parsedFiles,
      acknowledgedMap:
        parsed.acknowledgedMap && typeof parsed.acknowledgedMap === 'object'
          ? parsed.acknowledgedMap
          : {},
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export interface SubDiffExecutiveExplanation {
  isSubDiffOnly: boolean;
  badgeLabel: string;
  headline: string;
  actionHint: string;
}

/**
 * Gera explicação executiva objetiva quando o valor principal (ex.: Proventos da Folha) já confere no banco
 * e a divergência está nas sub-rubricas de descontos/encargos.
 */
export function buildSubDiffExecutiveExplanation(item: {
  fileValue: number;
  systemValue: number;
  diffAmount: number;
  subFieldDiffs?: RobotAuditSubDiff[];
  subDiffsAbsTotal?: number;
}): SubDiffExecutiveExplanation {
  const subCount = item.subFieldDiffs?.length || 0;
  if (Math.abs(item.diffAmount) <= 0.01 && subCount > 0) {
    return {
      isSubDiffOnly: true,
      badgeLabel: 'Sub-rubricas divergentes',
      headline: `Os Proventos já conferem no banco (${formatBrMoney(item.systemValue)}), mas ${subCount} rubrica(s) de descontos/FGTS estão zeradas ou diferentes no Banco Atual.`,
      actionHint:
        'Ao clicar em "Aplicar Arquivo no Banco Agora" (ou "Usar Novo"), os Proventos permanecem iguais e o sistema grava as sub-rubricas do PDF no banco.',
    };
  }

  return {
    isSubDiffOnly: false,
    badgeLabel: Math.abs(item.diffAmount) <= 0.01 ? 'Conferido' : 'Diferença no valor principal',
    headline: `Valor no Arquivo: ${formatBrMoney(item.fileValue)} · Valor Atual no Sistema: ${formatBrMoney(item.systemValue)} (${item.diffAmount >= 0 ? '+' : ''}${formatBrMoney(item.diffAmount)}).`,
    actionHint:
      'Escolha "Aplicar Arquivo no Banco Agora" para gravar o novo valor ou "Manter Atual" para preservar o banco e registrar pendência.',
  };
}

/**
 * Retorna true apenas para apontamentos de Folha Mensal onde os Proventos já conferem no banco
 * e apenas sub-rubricas de descontos/FGTS divergem, sem múltiplas fontes nem exceções não classificadas.
 */
export function isRobotSubRubricaOnlyItem(item: RobotAuditItem, tolerance = 0.01): boolean {
  if (item.status !== 'DIVERGENT') return false;
  if (item.category !== 'FOLHA') return false;
  if (!item.employeeId) return false;
  if (Math.abs(item.diffAmount) > tolerance) return false;
  if (!item.subFieldDiffs || item.subFieldDiffs.length === 0) return false;
  if (item.hasMultipleFileSources) return false;
  const payrollEntry = [...item.entries].reverse().find((e) => Boolean(e.payrollPayload));
  if (!payrollEntry?.payrollPayload) return false;
  const hasUnclassified = (payrollEntry.payrollPayload.exception_rubricas || []).some(
    (ex) => ex.block === 'UNCLASSIFIED'
  );
  if (hasUnclassified) return false;
  return true;
}

/**
 * Seleciona em lote todos os apontamentos elegíveis à atualização automática de sub-rubricas no banco.
 */
export function selectRobotSubRubricaOnlyItems(
  items: RobotAuditItem[],
  tolerance = 0.01
): RobotAuditItem[] {
  return items.filter((it) => isRobotSubRubricaOnlyItem(it, tolerance));
}
