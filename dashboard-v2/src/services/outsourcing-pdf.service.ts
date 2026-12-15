import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CustomColumn,
  EmployeeType,
  OutsourcingRow,
  RepassLine,
} from '@/types/outsourcing';

export interface OutsourcingPdfFilterOptions {
  selectedLocations?: string[];
  selectedEmployeeTypes?: EmployeeType[];
  searchQuery?: string;
  onlyWithPositiveTotal?: boolean;
  selectedRowIds?: string[] | null;
}

export interface OutsourcingPdfReportOptions {
  competencia: string;
  reportTitle?: string;
  notes?: string;
  includeKpiCards?: boolean;
  includeLocationSummary?: boolean;
  includeTaxesAndFees?: boolean;
  includeRepasses?: boolean;
  includeSignatures?: boolean;
  isTestMode?: boolean;
}

export interface OutsourcingPdfDataset {
  allRows: OutsourcingRow[];
  customColumns: CustomColumn[];
  repassLines: RepassLine[];
  taxInputMode: 'rate' | 'amount';
  taxRate: number;
  taxFixedAmount: number;
  adminFeeMode: 'rate' | 'amount';
  adminFeeRate: number;
  adminFeeFixedAmount: number;
}

export interface OutsourcingPdfColumnDef {
  key: string;
  label: string;
  shortLabel: string;
  isCustom: boolean;
  getValue: (row: OutsourcingRow) => number;
}

export interface OutsourcingLocationSummaryItem {
  location: string;
  count: number;
  valorLiquido: number;
  totalBeneficios: number;
  totalEncargos: number;
  subtotal: number;
  sharePct: number;
}

export interface OutsourcingPdfPreparedData {
  competenciaLabel: string;
  reportTitle: string;
  notes: string;
  filteredRows: OutsourcingRow[];
  allRowsCount: number;
  isPartialScope: boolean;
  scopeShareOfFullSubtotal: number;
  fullSubtotal: number;
  subtotal: number;
  calculatedTax: number;
  calculatedAdminFee: number;
  taxIsProportionalFixed: boolean;
  adminFeeIsProportionalFixed: boolean;
  totalApuradoBruto: number;
  totalRepassado: number;
  saldoRemanescente: number;
  activeColumns: OutsourcingPdfColumnDef[];
  columnTotals: Record<string, number>;
  locationSummaries: OutsourcingLocationSummaryItem[];
  repassLines: RepassLine[];
  scopeSummaryText: string;
  options: Required<Omit<OutsourcingPdfReportOptions, 'reportTitle' | 'notes'>> & {
    reportTitle: string;
    notes: string;
  };
}

const STANDARD_COLUMN_DEFS: OutsourcingPdfColumnDef[] = [
  { key: 'valorBruto', label: 'Valor Bruto', shortLabel: 'Bruto', isCustom: false, getValue: r => safeNum(r.valorBruto) },
  { key: 'valorDesconto', label: 'Descontos', shortLabel: 'Desc.', isCustom: false, getValue: r => safeNum(r.valorDesconto) },
  { key: 'valorLiquido', label: 'Valor Líquido', shortLabel: 'Líquido', isCustom: false, getValue: r => resolveRowLiquido(r) },
  { key: 'valorBonus', label: 'Bônus', shortLabel: 'Bônus', isCustom: false, getValue: r => safeNum(r.valorBonus) },
  { key: 'valorComissao', label: 'Comissão', shortLabel: 'Comis.', isCustom: false, getValue: r => safeNum(r.valorComissao) },
  { key: 'valorAjudaCusto', label: 'Ajuda de Custo', shortLabel: 'Aj. Custo', isCustom: false, getValue: r => safeNum(r.valorAjudaCusto) },
  { key: 'valorVR', label: 'VA / VR', shortLabel: 'VA/VR', isCustom: false, getValue: r => safeNum(r.valorVR) },
  { key: 'valorVT', label: 'VT', shortLabel: 'VT', isCustom: false, getValue: r => safeNum(r.valorVT) },
  { key: 'valorSeguro', label: 'Seguro', shortLabel: 'Seguro', isCustom: false, getValue: r => safeNum(r.valorSeguro) },
  { key: 'valorFGTS', label: 'FGTS', shortLabel: 'FGTS', isCustom: false, getValue: r => safeNum(r.valorFGTS) },
  { key: 'valorGPS', label: 'GPS / INSS', shortLabel: 'GPS', isCustom: false, getValue: r => safeNum(r.valorGPS) },
  { key: 'valorDecTerceiro', label: '13º Salário', shortLabel: '13º', isCustom: false, getValue: r => safeNum(r.valorDecTerceiro) },
  { key: 'valorFerias', label: 'Férias', shortLabel: 'Férias', isCustom: false, getValue: r => safeNum(r.valorFerias) },
  { key: 'valorEmprestimo', label: 'Empréstimo', shortLabel: 'Emprést.', isCustom: false, getValue: r => safeNum(r.valorEmprestimo) },
  { key: 'valorOutros', label: 'Outros', shortLabel: 'Outros', isCustom: false, getValue: r => safeNum(r.valorOutros) },
];

const EMPLOYEE_TYPE_LABELS: Record<EmployeeType, string> = {
  CLT: 'CLT',
  Estagio: 'Estágio (Legado)',
  Outro: 'Outro',
};

function isForbiddenPjType(employeeType: unknown): boolean {
  const norm = normalizeText(String(employeeType ?? ''));
  if (!norm) return false;
  return (
    norm === 'pj' ||
    norm === 'mei' ||
    /(^|[^a-z0-9])pj([^a-z0-9]|$)/.test(norm) ||
    /(^|[^a-z0-9])mei([^a-z0-9]|$)/.test(norm) ||
    norm.includes('prestador')
  );
}

function safeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function round2(val: number): number {
  return Math.round((safeNum(val) + Number.EPSILON) * 100) / 100;
}

function resolveRowLiquido(r: OutsourcingRow): number {
  if (r.valorLiquido !== undefined && r.valorLiquido !== null && Number.isFinite(Number(r.valorLiquido))) {
    return safeNum(r.valorLiquido);
  }
  return safeNum(r.valorBruto) - safeNum(r.valorDesconto);
}

const normalizeText = (str?: string): string =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(safeNum(val));

const formatPctPtBr = (val: number): string =>
  `${safeNum(val).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const formatCompetenciaPtBr = (comp?: string): string => {
  const clean = String(comp || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})/);
  if (match) return `${match[2]}/${match[1]}`;
  return clean || '-';
};

const formatDatePtBr = (dateStr?: string): string => {
  if (!dateStr) return '-';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return clean;
};

const escapeHtml = (str?: string): string =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const wrapPdfLinesSafe = (doc: jsPDF, text: string, maxWidthMm: number): string[] => {
  const docWithSplit = doc as unknown as { splitTextToSize?: (t: string, w: number) => string[] };
  if (typeof docWithSplit.splitTextToSize === 'function') {
    const wrapped = docWithSplit.splitTextToSize(text, maxWidthMm);
    if (Array.isArray(wrapped) && wrapped.length > 0) return wrapped;
  }
  return [text];
};

/**
 * Calcula o custo total de uma linha de terceirização (Líquido + benefícios + encargos + colunas customizadas).
 */
export function computeOutsourcingPdfRowTotal(row: OutsourcingRow): number {
  if (!row) return 0;
  const customSum = Object.values(row.customValues || {}).reduce((acc, v) => acc + safeNum(v), 0);
  const liq = resolveRowLiquido(row);
  return round2(
    liq +
      safeNum(row.valorAjudaCusto) +
      safeNum(row.valorBonus) +
      safeNum(row.valorComissao) +
      safeNum(row.valorVR) +
      safeNum(row.valorVT) +
      safeNum(row.valorSeguro) +
      safeNum(row.valorFGTS) +
      safeNum(row.valorGPS) +
      safeNum(row.valorDecTerceiro) +
      safeNum(row.valorFerias) +
      safeNum(row.valorOutros) +
      safeNum(row.valorEmprestimo) +
      customSum
  );
}

/**
 * Filtra as linhas de terceirização aplicando critérios combinados e seleção individual opcional.
 */
export function filterOutsourcingRowsForReport(
  rows: OutsourcingRow[],
  filters?: OutsourcingPdfFilterOptions
): OutsourcingRow[] {
  const safeRows = Array.isArray(rows) ? rows : [];
  const selectedLocationsNorm = (filters?.selectedLocations || []).map(l => normalizeText(l)).filter(Boolean);
  const selectedTypes = filters?.selectedEmployeeTypes || [];
  const searchTokens = normalizeText(filters?.searchQuery)
    .split(',')
    .map(t => t.trim())
    .filter(Boolean);
  const onlyPositive = Boolean(filters?.onlyWithPositiveTotal);
  const hasExplicitSelection = Array.isArray(filters?.selectedRowIds);
  const selectedIdSet = hasExplicitSelection ? new Set(filters!.selectedRowIds!) : null;

  return safeRows
    .filter(row => {
      if (!row) return false;
      if (isForbiddenPjType(row.employeeType)) return false;
      if (selectedIdSet && !selectedIdSet.has(row.id)) return false;

      if (selectedLocationsNorm.length > 0) {
        const locNorm = normalizeText(row.location || 'Não especificado');
        if (!selectedLocationsNorm.includes(locNorm)) return false;
      }

      if (selectedTypes.length > 0) {
        if (!selectedTypes.includes(row.employeeType)) return false;
      }

      if (onlyPositive && computeOutsourcingPdfRowTotal(row) <= 0.005) {
        return false;
      }

      if (searchTokens.length > 0) {
        const haystack = normalizeText(`${row.name || ''} ${row.location || ''} ${EMPLOYEE_TYPE_LABELS[row.employeeType] || ''}`);
        if (!searchTokens.some(tok => haystack.includes(tok))) return false;
      }

      return true;
    })
    .sort((a, b) => {
      const locA = (a.location || 'Não especificado').trim();
      const locB = (b.location || 'Não especificado').trim();
      const locDiff = locA.localeCompare(locB, 'pt-BR', { sensitivity: 'base' });
      if (locDiff !== 0) return locDiff;
      return (a.name || '').trim().localeCompare((b.name || '').trim(), 'pt-BR', { sensitivity: 'base' });
    });
}

/**
 * Identifica dinamicamente as colunas financeiras com pelo menos um valor diferente de zero no recorte.
 */
export function detectActiveOutsourcingColumns(
  rows: OutsourcingRow[],
  customColumns: CustomColumn[] = []
): OutsourcingPdfColumnDef[] {
  const customDefs: OutsourcingPdfColumnDef[] = (Array.isArray(customColumns) ? customColumns : []).map(col => ({
    key: `custom:${col.id}`,
    label: col.label || 'Extra',
    shortLabel: col.label || 'Extra',
    isCustom: true,
    getValue: row => safeNum(row.customValues?.[col.id]),
  }));

  const allDefs = [...STANDARD_COLUMN_DEFS, ...customDefs];
  return allDefs.filter(def => rows.some(row => Math.abs(def.getValue(row)) >= 0.005));
}

/**
 * Prepara todos os totalizadores, recálculos proporcionais e resumos para renderização em PDF e HTML.
 */
export function prepareOutsourcingPdfData(
  dataset: OutsourcingPdfDataset,
  filters?: OutsourcingPdfFilterOptions,
  options?: Partial<OutsourcingPdfReportOptions>
): OutsourcingPdfPreparedData {
  const allRows = (Array.isArray(dataset?.allRows) ? dataset.allRows : []).filter(
    row => row && !isForbiddenPjType(row.employeeType)
  );
  const customColumns = Array.isArray(dataset?.customColumns) ? dataset.customColumns : [];
  const repassLines = Array.isArray(dataset?.repassLines) ? dataset.repassLines : [];
  const filteredRows = filterOutsourcingRowsForReport(allRows, filters);

  const fullSubtotal = round2(allRows.reduce((acc, r) => acc + computeOutsourcingPdfRowTotal(r), 0));
  const subtotal = round2(filteredRows.reduce((acc, r) => acc + computeOutsourcingPdfRowTotal(r), 0));

  const hasCriteriaFilter =
    Boolean(filters?.selectedLocations && filters.selectedLocations.length > 0) ||
    Boolean(filters?.selectedEmployeeTypes && filters.selectedEmployeeTypes.length > 0) ||
    Boolean(filters?.searchQuery && filters.searchQuery.trim().length > 0) ||
    Boolean(filters?.onlyWithPositiveTotal) ||
    (Array.isArray(filters?.selectedRowIds) && filters.selectedRowIds.length < allRows.length);

  const isPartialScope = filteredRows.length < allRows.length || hasCriteriaFilter;
  const scopeShareOfFullSubtotal = fullSubtotal > 0.005
    ? Math.max(0, Math.min(1, subtotal / fullSubtotal))
    : (allRows.length > 0 ? filteredRows.length / allRows.length : 1);

  const includeKpiCards = options?.includeKpiCards !== false;
  const includeLocationSummary = options?.includeLocationSummary !== false;
  const includeTaxesAndFees = options?.includeTaxesAndFees !== false;
  const includeRepasses = options?.includeRepasses !== undefined ? Boolean(options.includeRepasses) : !isPartialScope;
  const includeSignatures = options?.includeSignatures !== false;

  const taxInputMode = dataset?.taxInputMode || 'rate';
  const taxRate = safeNum(dataset?.taxRate);
  const taxFixedAmount = safeNum(dataset?.taxFixedAmount);
  const adminFeeMode = dataset?.adminFeeMode || 'rate';
  const adminFeeRate = safeNum(dataset?.adminFeeRate);
  const adminFeeFixedAmount = safeNum(dataset?.adminFeeFixedAmount);

  const calculatedTax = !includeTaxesAndFees
    ? 0
    : taxInputMode === 'rate'
      ? round2(subtotal * (taxRate / 100))
      : round2(isPartialScope ? taxFixedAmount * scopeShareOfFullSubtotal : taxFixedAmount);

  const calculatedAdminFee = !includeTaxesAndFees
    ? 0
    : adminFeeMode === 'rate'
      ? round2(subtotal * (adminFeeRate / 100))
      : round2(isPartialScope ? adminFeeFixedAmount * scopeShareOfFullSubtotal : adminFeeFixedAmount);

  const taxIsProportionalFixed = includeTaxesAndFees && isPartialScope && taxInputMode === 'amount' && taxFixedAmount > 0;
  const adminFeeIsProportionalFixed = includeTaxesAndFees && isPartialScope && adminFeeMode === 'amount' && adminFeeFixedAmount > 0;

  const totalApuradoBruto = round2(subtotal + calculatedTax + calculatedAdminFee);
  const totalRepassado = includeRepasses
    ? round2(repassLines.reduce((acc, l) => acc + safeNum(l.amount), 0))
    : 0;
  const saldoRemanescente = includeRepasses ? round2(totalApuradoBruto - totalRepassado) : 0;

  const activeColumns = detectActiveOutsourcingColumns(filteredRows, customColumns);
  const columnTotals: Record<string, number> = {};
  activeColumns.forEach(col => {
    columnTotals[col.key] = round2(filteredRows.reduce((acc, row) => acc + col.getValue(row), 0));
  });

  const locMap = new Map<string, Omit<OutsourcingLocationSummaryItem, 'sharePct'>>();
  filteredRows.forEach(row => {
    const loc = (row.location || 'Não especificado').trim() || 'Não especificado';
    const cur = locMap.get(loc) || {
      location: loc,
      count: 0,
      valorLiquido: 0,
      totalBeneficios: 0,
      totalEncargos: 0,
      subtotal: 0,
    };
    cur.count += 1;
    cur.valorLiquido = round2(cur.valorLiquido + resolveRowLiquido(row));
    cur.totalBeneficios = round2(
      cur.totalBeneficios +
        safeNum(row.valorVR) +
        safeNum(row.valorVT) +
        safeNum(row.valorSeguro) +
        safeNum(row.valorAjudaCusto)
    );
    cur.totalEncargos = round2(
      cur.totalEncargos +
        safeNum(row.valorFGTS) +
        safeNum(row.valorGPS) +
        safeNum(row.valorDecTerceiro) +
        safeNum(row.valorFerias)
    );
    cur.subtotal = round2(cur.subtotal + computeOutsourcingPdfRowTotal(row));
    locMap.set(loc, cur);
  });

  const locationSummaries: OutsourcingLocationSummaryItem[] = Array.from(locMap.values())
    .map(item => ({
      ...item,
      sharePct: subtotal > 0.005 ? Number(((item.subtotal / subtotal) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => (b.subtotal - a.subtotal) || a.location.localeCompare(b.location, 'pt-BR', { sensitivity: 'base' }));

  const competencia = options?.competencia || '';
  const competenciaLabel = formatCompetenciaPtBr(competencia);
  const reportTitle = (options?.reportTitle || '').trim() || `Relatório Executivo de Terceirização — ${competenciaLabel}`;
  const notes = (options?.notes || '').trim();

  const scopeParts: string[] = [
    isPartialScope
      ? `Recorte parcial: ${filteredRows.length} de ${allRows.length} colaborador(es) (${formatPctPtBr(scopeShareOfFullSubtotal * 100)} do subtotal)`
      : `Base integral: ${filteredRows.length} colaborador(es)`,
    `Localidades: ${filters?.selectedLocations && filters.selectedLocations.length > 0 ? filters.selectedLocations.join(', ') : 'Todas'}`,
    `Vínculos: ${filters?.selectedEmployeeTypes && filters.selectedEmployeeTypes.length > 0 ? filters.selectedEmployeeTypes.map(t => EMPLOYEE_TYPE_LABELS[t] || t).join(', ') : 'Todos'}`,
  ];
  if (filters?.onlyWithPositiveTotal) scopeParts.push('Somente valores > R$ 0,00');
  if (filters?.searchQuery?.trim()) scopeParts.push(`Busca: "${filters.searchQuery.trim()}"`);
  if (activeColumns.length === 0 && filteredRows.length > 0) {
    scopeParts.push('Todas as colunas financeiras zeradas no recorte');
  }

  return {
    competenciaLabel,
    reportTitle,
    notes,
    filteredRows,
    allRowsCount: allRows.length,
    isPartialScope,
    scopeShareOfFullSubtotal,
    fullSubtotal,
    subtotal,
    calculatedTax,
    calculatedAdminFee,
    taxIsProportionalFixed,
    adminFeeIsProportionalFixed,
    totalApuradoBruto,
    totalRepassado,
    saldoRemanescente,
    activeColumns,
    columnTotals,
    locationSummaries,
    repassLines,
    scopeSummaryText: scopeParts.join('  •  '),
    options: {
      competencia,
      reportTitle,
      notes,
      includeKpiCards,
      includeLocationSummary,
      includeTaxesAndFees,
      includeRepasses,
      includeSignatures,
      isTestMode: Boolean(options?.isTestMode),
    },
  };
}

export class OutsourcingPdfService {
  /**
   * Exporta o relatório configurável de Terceirização em arquivo PDF vetorial (A4 paisagem).
   */
  static exportPdf(
    dataset: OutsourcingPdfDataset,
    filters?: OutsourcingPdfFilterOptions,
    options?: Partial<OutsourcingPdfReportOptions>
  ): OutsourcingPdfPreparedData {
    const prepared = prepareOutsourcingPdfData(dataset, filters, options);
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });
    const docWithLast = doc as jsPDF & { lastAutoTable?: { finalY?: number } };

    // Cabeçalho executivo
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    const mainTitle = prepared.options.isTestMode
      ? 'RELATÓRIO EXECUTIVO DE TERCEIRIZAÇÃO [MODO TESTE]'
      : 'RELATÓRIO EXECUTIVO DE TERCEIRIZAÇÃO';
    doc.text(mainTitle, 14, 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `COMPETÊNCIA ${prepared.competenciaLabel}  •  EMISSÃO ${new Date().toLocaleDateString('pt-BR')} ÀS ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
      14,
      19.5
    );

    // Box de Título, Recorte e Notas (altura dinâmica)
    doc.setFontSize(8);
    const titleLines = wrapPdfLinesSafe(doc, prepared.reportTitle, 260);
    const scopeLines = wrapPdfLinesSafe(doc, prepared.scopeSummaryText, 260);
    const noteLines = prepared.notes ? wrapPdfLinesSafe(doc, `Observações: ${prepared.notes}`, 260) : [];

    const lineH = 3.8;
    const gap = 1.4;
    const metaBoxY = 22.5;
    const metaBoxH =
      4 +
      titleLines.length * lineH +
      gap +
      scopeLines.length * lineH +
      (noteLines.length > 0 ? gap + noteLines.length * lineH : 0) +
      3.5;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, metaBoxY, 269, metaBoxH, 2, 2, 'FD');

    let curY = metaBoxY + 5.2;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(titleLines, 18, curY);
    curY += titleLines.length * lineH + gap;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(scopeLines, 18, curY);
    curY += scopeLines.length * lineH;

    if (noteLines.length > 0) {
      curY += gap;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(146, 64, 14);
      doc.text(noteLines, 18, curY);
    }

    let nextY = metaBoxY + metaBoxH + 4;

    // Cards KPI
    if (prepared.options.includeKpiCards) {
      const taxSub = !prepared.options.includeTaxesAndFees
        ? 'Omitido do relatório'
        : dataset.taxInputMode === 'rate'
          ? `Alíquota ${dataset.taxRate}% s/ subtotal`
          : prepared.taxIsProportionalFixed
            ? `Fixo proporcional (${formatPctPtBr(prepared.scopeShareOfFullSubtotal * 100)})`
            : 'Valor fixo integral';

      const feeSub = !prepared.options.includeTaxesAndFees
        ? 'Omitido do relatório'
        : dataset.adminFeeMode === 'rate'
          ? `Taxa ${dataset.adminFeeRate}% s/ subtotal`
          : prepared.adminFeeIsProportionalFixed
            ? `Fixo proporcional (${formatPctPtBr(prepared.scopeShareOfFullSubtotal * 100)})`
            : 'Valor fixo integral';

      const cards = [
        {
          label: 'SUBTOTAL VERBAS',
          value: formatCurrency(prepared.subtotal),
          sub: `${prepared.filteredRows.length} colaborador(es) no recorte`,
          accent: [29, 78, 216] as [number, number, number],
        },
        {
          label: 'ISS / IMPOSTOS',
          value: formatCurrency(prepared.calculatedTax),
          sub: taxSub,
          accent: [180, 83, 9] as [number, number, number],
        },
        {
          label: 'TAXA ADMINISTRATIVA',
          value: formatCurrency(prepared.calculatedAdminFee),
          sub: feeSub,
          accent: [15, 118, 110] as [number, number, number],
        },
        {
          label: prepared.isPartialScope ? 'TOTAL APURADO DO RECORTE' : 'TOTAL APURADO BRUTO',
          value: formatCurrency(prepared.totalApuradoBruto),
          sub: prepared.options.includeRepasses
            ? `Repassado: ${formatCurrency(prepared.totalRepassado)} · Saldo: ${formatCurrency(prepared.saldoRemanescente)}`
            : 'Repasses não incluídos nesta visão',
          accent: [4, 120, 87] as [number, number, number],
        },
      ];

      const cardW = 64.25;
      const cardGap = 4;
      const cardH = 16;

      cards.forEach((card, idx) => {
        const x = 14 + idx * (cardW + cardGap);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(x, nextY, cardW, cardH, 2, 2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(card.label, x + 3, nextY + 4.5);

        doc.setFontSize(10.5);
        doc.setTextColor(card.accent[0], card.accent[1], card.accent[2]);
        doc.text(card.value, x + 3, nextY + 10);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(71, 85, 105);
        const subWrapped = wrapPdfLinesSafe(doc, card.sub, cardW - 6);
        doc.text(subWrapped[0] || '', x + 3, nextY + 14);
      });

      nextY += cardH + 5;
    }

    // Tabela 1: Resumo por Localidade
    if (prepared.options.includeLocationSummary && prepared.locationSummaries.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text('RESUMO EXECUTIVO POR LOCALIDADE / CONTRATO', 14, nextY + 1);

      const totBenef = prepared.locationSummaries.reduce((acc, l) => acc + l.totalBeneficios, 0);
      const totEnc = prepared.locationSummaries.reduce((acc, l) => acc + l.totalEncargos, 0);
      const totLiq = prepared.locationSummaries.reduce((acc, l) => acc + l.valorLiquido, 0);

      autoTable(doc, {
        startY: nextY + 3,
        head: [['Localidade', 'Colab.', 'Líquido (R$)', 'Benefícios (R$)', 'Encargos & Prov. (R$)', 'Subtotal (R$)', 'Partic. (%)']],
        body: prepared.locationSummaries.map(loc => [
          loc.location,
          String(loc.count),
          formatCurrency(loc.valorLiquido),
          formatCurrency(loc.totalBeneficios),
          formatCurrency(loc.totalEncargos),
          formatCurrency(loc.subtotal),
          formatPctPtBr(loc.sharePct),
        ]),
        foot: [[
          'TOTAL POR LOCALIDADE',
          String(prepared.filteredRows.length),
          formatCurrency(totLiq),
          formatCurrency(totBenef),
          formatCurrency(totEnc),
          formatCurrency(prepared.subtotal),
          prepared.subtotal > 0 ? '100,0%' : '0,0%',
        ]],
        theme: 'grid',
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.2 },
        bodyStyles: { fontSize: 7 },
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 7.2 },
        columnStyles: {
          1: { halign: 'center' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
        },
      });

      nextY = (docWithLast.lastAutoTable?.finalY ?? nextY + 25) + 5;
    }

    // Tabela 2: Relação Detalhada por Colaborador (ocultando colunas zeradas no recorte)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('RELAÇÃO DETALHADA POR COLABORADOR (COLUNAS ZERADAS OCULTADAS AUTOMATICAMENTE)', 14, nextY + 1);

    const colHeaders = [
      'Colaborador',
      'Localidade',
      'Vínculo',
      ...prepared.activeColumns.map(c => c.shortLabel),
      'Custo Total',
    ];
    const totalCols = colHeaders.length;
    const dynamicFontSize = totalCols >= 14 ? 5.8 : totalCols >= 11 ? 6.4 : 7.0;

    const detailBody = prepared.filteredRows.length > 0
      ? prepared.filteredRows.map(row => [
          row.name || '-',
          row.location || 'Não especificado',
          EMPLOYEE_TYPE_LABELS[row.employeeType] || row.employeeType,
          ...prepared.activeColumns.map(c => formatCurrency(c.getValue(row))),
          formatCurrency(computeOutsourcingPdfRowTotal(row)),
        ])
      : [['Nenhum colaborador selecionado no recorte.', '—', '—', ...prepared.activeColumns.map(() => '—'), formatCurrency(0)]];

    const detailFoot = [[
      `TOTAL DO RECORTE (${prepared.filteredRows.length} colab.)`,
      '',
      '',
      ...prepared.activeColumns.map(c => formatCurrency(prepared.columnTotals[c.key] || 0)),
      formatCurrency(prepared.subtotal),
    ]];

    const detailColStyles: Record<number, { halign?: 'left' | 'center' | 'right' }> = {
      2: { halign: 'center' },
    };
    for (let i = 3; i < colHeaders.length; i++) {
      detailColStyles[i] = { halign: 'right' };
    }

    autoTable(doc, {
      startY: nextY + 3,
      head: [colHeaders],
      body: detailBody,
      foot: detailFoot,
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: dynamicFontSize },
      bodyStyles: { fontSize: dynamicFontSize },
      footStyles: { fillColor: [236, 253, 245], textColor: [4, 120, 87], fontStyle: 'bold', fontSize: dynamicFontSize },
      columnStyles: detailColStyles,
    });

    nextY = (docWithLast.lastAutoTable?.finalY ?? nextY + 30) + 5;

    // Tabela 3: Repasses & Liquidação (opcional)
    if (prepared.options.includeRepasses) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 118, 110);
      const repassTitle = prepared.isPartialScope
        ? 'REPASSES & LIQUIDAÇÃO (VALORES GLOBAIS DA COMPETÊNCIA — RECORTE PARCIAL ATIVO)'
        : 'REPASSES & LIQUIDAÇÃO DA COMPETÊNCIA';
      doc.text(repassTitle, 14, nextY + 1);

      const repassBody = prepared.repassLines.length > 0
        ? prepared.repassLines.map(l => [
            formatDatePtBr(l.date),
            l.bank || '-',
            l.notes || '—',
            formatCurrency(safeNum(l.amount)),
          ])
        : [['—', 'Nenhum repasse registrado', '—', formatCurrency(0)]];

      autoTable(doc, {
        startY: nextY + 3,
        head: [['Data', 'Banco / Conta', 'Observações', 'Valor Repassado (R$)']],
        body: repassBody,
        foot: [[
          `TOTAL REPASSADO: ${formatCurrency(prepared.totalRepassado)}`,
          `APURADO: ${formatCurrency(prepared.totalApuradoBruto)}`,
          'SALDO REMANESCENTE',
          formatCurrency(prepared.saldoRemanescente),
        ]],
        theme: 'grid',
        headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.2 },
        bodyStyles: { fontSize: 7 },
        footStyles: { fillColor: [240, 253, 250], textColor: [15, 118, 110], fontStyle: 'bold', fontSize: 7.2 },
        columnStyles: { 3: { halign: 'right' } },
      });

      nextY = (docWithLast.lastAutoTable?.finalY ?? nextY + 25) + 5;
    }

    // Assinaturas
    if (prepared.options.includeSignatures) {
      const pageHeight = doc.internal.pageSize.getHeight();
      let sigY = nextY + 12;
      if (sigY + 22 > pageHeight) {
        doc.addPage();
        sigY = 30;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);

      const sigWidth = 70;
      [
        { x: 20, title: 'GESTÃO DE PESSOAS / TERCEIRIZAÇÃO', sub: 'Conferência de Folha & Benefícios' },
        { x: 113, title: 'CONTROLADORIA FINANCEIRA', sub: 'Validação Fiscal & Encargos' },
        { x: 206, title: 'DIRETORIA EXECUTIVA', sub: 'Aprovação & Autorização de Repasse' },
      ].forEach(sig => {
        doc.line(sig.x, sigY, sig.x + sigWidth, sigY);
        doc.text(sig.title, sig.x + sigWidth / 2, sigY + 4, { align: 'center' });
        doc.text(sig.sub, sig.x + sigWidth / 2, sigY + 8, { align: 'center' });
      });
    }

    // Numeração de páginas
    const docWithPages = doc as jsPDF & { getNumberOfPages?: () => number; setPage?: (n: number) => void };
    if (typeof docWithPages.getNumberOfPages === 'function' && typeof docWithPages.setPage === 'function') {
      const totalPages = docWithPages.getNumberOfPages();
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      for (let p = 1; p <= totalPages; p++) {
        docWithPages.setPage(p);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(148, 163, 184);
        doc.text(`Página ${p} de ${totalPages}  •  Gestão de Terceirização Mar Brasil`, pageW - 14, pageH - 6, { align: 'right' });
      }
    }

    const safeComp = (prepared.options.competencia || new Date().toISOString().slice(0, 7)).replace(/[^0-9-]/g, '');
    doc.save(`Relatorio_Terceirizacao_${safeComp || 'competencia'}${prepared.isPartialScope ? '_Recorte' : ''}.pdf`);
    return prepared;
  }

  /**
   * Constrói HTML completo formatado em A4 paisagem para visualização e impressão do relatório de terceirização.
   */
  static buildPrintableHtml(
    dataset: OutsourcingPdfDataset,
    filters?: OutsourcingPdfFilterOptions,
    options?: Partial<OutsourcingPdfReportOptions>
  ): string {
    const prepared = prepareOutsourcingPdfData(dataset, filters, options);
    const totalBenef = prepared.locationSummaries.reduce((acc, l) => acc + l.totalBeneficios, 0);
    const totalEnc = prepared.locationSummaries.reduce((acc, l) => acc + l.totalEncargos, 0);
    const totalLiq = prepared.locationSummaries.reduce((acc, l) => acc + l.valorLiquido, 0);

    const taxNote = !prepared.options.includeTaxesAndFees
      ? 'Omitido do relatório'
      : dataset.taxInputMode === 'rate'
        ? `Alíquota ${dataset.taxRate}% sobre o subtotal`
        : prepared.taxIsProportionalFixed
          ? `Valor fixo proporcional (${formatPctPtBr(prepared.scopeShareOfFullSubtotal * 100)} do subtotal global)`
          : 'Valor fixo integral';

    const feeNote = !prepared.options.includeTaxesAndFees
      ? 'Omitido do relatório'
      : dataset.adminFeeMode === 'rate'
        ? `Taxa ${dataset.adminFeeRate}% sobre o subtotal`
        : prepared.adminFeeIsProportionalFixed
          ? `Valor fixo proporcional (${formatPctPtBr(prepared.scopeShareOfFullSubtotal * 100)} do subtotal global)`
          : 'Valor fixo integral';

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(prepared.reportTitle)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; padding: 12px; font-size: 11px; }
    .no-print { margin-bottom: 12px; padding: 10px 14px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .title { font-size: 17px; font-weight: 900; margin: 0; text-transform: uppercase; color: #0f172a; }
    .subtitle { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-top: 2px; }
    .meta-box { margin: 12px 0; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
    .kpi-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #ffffff; }
    .kpi-label { font-size: 9px; font-weight: 800; color: #64748b; text-transform: uppercase; }
    .kpi-val { font-size: 14px; font-weight: 900; margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .kpi-sub { font-size: 9px; color: #475569; margin-top: 2px; }
    .sec-title { font-size: 10px; font-weight: 900; color: #0f172a; text-transform: uppercase; margin: 14px 0 6px; letter-spacing: 0.04em; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 9.5px; }
    th { background: #0f172a; color: #ffffff; padding: 6px 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; border: 1px solid #0f172a; }
    td { padding: 5px 6px; border: 1px solid #e2e8f0; }
    tr:nth-child(even) td { background: #f8fafc; }
    .num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 700; white-space: nowrap; }
    .sigs { margin-top: 34px; display: flex; justify-content: space-around; gap: 20px; page-break-inside: avoid; }
    .sig-box { border-top: 1px solid #cbd5e1; width: 220px; padding-top: 6px; text-align: center; font-size: 9px; color: #475569; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print">
    <span style="font-weight: 800; color: #92400e;">Relatório Executivo de Terceirização — Competência ${escapeHtml(prepared.competenciaLabel)}</span>
    <div>
      <button onclick="window.print()" style="padding: 6px 14px; background: #059669; color: white; border: none; border-radius: 6px; font-weight: 800; cursor: pointer;">Imprimir / Salvar PDF</button>
      <button onclick="window.close()" style="padding: 6px 14px; background: #e2e8f0; color: #334155; border: none; border-radius: 6px; font-weight: 700; cursor: pointer; margin-left: 6px;">Fechar</button>
    </div>
  </div>

  <h1 class="title">Relatório Executivo de Terceirização${prepared.options.isTestMode ? ' [MODO TESTE]' : ''}</h1>
  <div class="subtitle">Competência ${escapeHtml(prepared.competenciaLabel)} • Emitido em ${escapeHtml(new Date().toLocaleDateString('pt-BR'))}</div>

  <div class="meta-box">
    <div style="font-weight: 900; font-size: 12px; color: #0f172a; word-break: break-word;">${escapeHtml(prepared.reportTitle)}</div>
    <div style="font-size: 10px; color: #334155; margin-top: 4px; word-break: break-word;">${escapeHtml(prepared.scopeSummaryText)}</div>
    ${prepared.notes ? `<div style="font-size: 10px; font-weight: 700; color: #92400e; margin-top: 4px; white-space: pre-wrap;">Observações: ${escapeHtml(prepared.notes)}</div>` : ''}
  </div>

  ${prepared.options.includeKpiCards ? `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Subtotal Verbas</div>
        <div class="kpi-val" style="color: #1d4ed8;">${formatCurrency(prepared.subtotal)}</div>
        <div class="kpi-sub">${prepared.filteredRows.length} colaborador(es) no recorte</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ISS / Impostos</div>
        <div class="kpi-val" style="color: #b45309;">${formatCurrency(prepared.calculatedTax)}</div>
        <div class="kpi-sub">${escapeHtml(taxNote)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Taxa Administrativa</div>
        <div class="kpi-val" style="color: #0f766e;">${formatCurrency(prepared.calculatedAdminFee)}</div>
        <div class="kpi-sub">${escapeHtml(feeNote)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${prepared.isPartialScope ? 'Total Apurado do Recorte' : 'Total Apurado Bruto'}</div>
        <div class="kpi-val" style="color: #047857;">${formatCurrency(prepared.totalApuradoBruto)}</div>
        <div class="kpi-sub">${prepared.options.includeRepasses ? `Repassado: ${formatCurrency(prepared.totalRepassado)} • Saldo: ${formatCurrency(prepared.saldoRemanescente)}` : 'Repasses não incluídos nesta visão'}</div>
      </div>
    </div>
  ` : ''}

  ${prepared.options.includeLocationSummary && prepared.locationSummaries.length > 0 ? `
    <div class="sec-title">Resumo Executivo por Localidade / Contrato</div>
    <table>
      <thead>
        <tr>
          <th>Localidade</th>
          <th style="text-align: center;">Colab.</th>
          <th style="text-align: right;">Líquido (R$)</th>
          <th style="text-align: right;">Benefícios (R$)</th>
          <th style="text-align: right;">Encargos &amp; Prov. (R$)</th>
          <th style="text-align: right;">Subtotal (R$)</th>
          <th style="text-align: right;">Partic. (%)</th>
        </tr>
      </thead>
      <tbody>
        ${prepared.locationSummaries.map(loc => `
          <tr>
            <td><strong>${escapeHtml(loc.location)}</strong></td>
            <td style="text-align: center;">${loc.count}</td>
            <td class="num">${formatCurrency(loc.valorLiquido)}</td>
            <td class="num">${formatCurrency(loc.totalBeneficios)}</td>
            <td class="num">${formatCurrency(loc.totalEncargos)}</td>
            <td class="num">${formatCurrency(loc.subtotal)}</td>
            <td class="num">${formatPctPtBr(loc.sharePct)}</td>
          </tr>
        `).join('')}
      </tbody>
      <tfoot>
        <tr style="background: #f1f5f9; font-weight: 900;">
          <td>TOTAL POR LOCALIDADE</td>
          <td style="text-align: center;">${prepared.filteredRows.length}</td>
          <td class="num">${formatCurrency(totalLiq)}</td>
          <td class="num">${formatCurrency(totalBenef)}</td>
          <td class="num">${formatCurrency(totalEnc)}</td>
          <td class="num">${formatCurrency(prepared.subtotal)}</td>
          <td class="num">${prepared.subtotal > 0 ? '100,0%' : '0,0%'}</td>
        </tr>
      </tfoot>
    </table>
  ` : ''}

  <div class="sec-title">Relação Detalhada por Colaborador</div>
  <table>
    <thead>
      <tr>
        <th>Colaborador</th>
        <th>Localidade</th>
        <th style="text-align: center;">Vínculo</th>
        ${prepared.activeColumns.map(col => `<th style="text-align: right;">${escapeHtml(col.shortLabel)}</th>`).join('')}
        <th style="text-align: right;">Custo Total</th>
      </tr>
    </thead>
    <tbody>
      ${prepared.filteredRows.length > 0 ? prepared.filteredRows.map(row => `
        <tr>
          <td><strong>${escapeHtml(row.name || '-')}</strong></td>
          <td>${escapeHtml(row.location || 'Não especificado')}</td>
          <td style="text-align: center;">${escapeHtml(EMPLOYEE_TYPE_LABELS[row.employeeType] || row.employeeType)}</td>
          ${prepared.activeColumns.map(col => `<td class="num">${formatCurrency(col.getValue(row))}</td>`).join('')}
          <td class="num" style="color: #047857;">${formatCurrency(computeOutsourcingPdfRowTotal(row))}</td>
        </tr>
      `).join('') : `
        <tr>
          <td colspan="${4 + prepared.activeColumns.length}" style="text-align: center; color: #64748b; padding: 14px;">Nenhum colaborador selecionado no recorte.</td>
        </tr>
      `}
    </tbody>
    <tfoot>
      <tr style="background: #ecfdf5; font-weight: 900; color: #047857;">
        <td colspan="3">TOTAL DO RECORTE (${prepared.filteredRows.length} colaborador(es))</td>
        ${prepared.activeColumns.map(col => `<td class="num">${formatCurrency(prepared.columnTotals[col.key] || 0)}</td>`).join('')}
        <td class="num">${formatCurrency(prepared.subtotal)}</td>
      </tr>
    </tfoot>
  </table>

  ${prepared.options.includeRepasses ? `
    <div class="sec-title" style="color: #0f766e;">
      ${prepared.isPartialScope ? 'Repasses &amp; Liquidação (Valores Globais da Competência — Recorte Parcial Ativo)' : 'Repasses &amp; Liquidação da Competência'}
    </div>
    <table>
      <thead>
        <tr>
          <th style="background: #0f766e; border-color: #0f766e;">Data</th>
          <th style="background: #0f766e; border-color: #0f766e;">Banco / Conta</th>
          <th style="background: #0f766e; border-color: #0f766e;">Observações</th>
          <th style="background: #0f766e; border-color: #0f766e; text-align: right;">Valor Repassado (R$)</th>
        </tr>
      </thead>
      <tbody>
        ${prepared.repassLines.length > 0 ? prepared.repassLines.map(l => `
          <tr>
            <td>${escapeHtml(formatDatePtBr(l.date))}</td>
            <td>${escapeHtml(l.bank || '-')}</td>
            <td>${escapeHtml(l.notes || '—')}</td>
            <td class="num">${formatCurrency(safeNum(l.amount))}</td>
          </tr>
        `).join('') : `
          <tr><td colspan="4" style="text-align: center; color: #64748b;">Nenhum repasse registrado na competência.</td></tr>
        `}
      </tbody>
      <tfoot>
        <tr style="background: #f0fdfa; font-weight: 900; color: #0f766e;">
          <td>TOTAL REPASSADO: ${formatCurrency(prepared.totalRepassado)}</td>
          <td>APURADO: ${formatCurrency(prepared.totalApuradoBruto)}</td>
          <td>SALDO REMANESCENTE</td>
          <td class="num">${formatCurrency(prepared.saldoRemanescente)}</td>
        </tr>
      </tfoot>
    </table>
  ` : ''}

  ${prepared.options.includeSignatures ? `
    <div class="sigs">
      <div class="sig-box"><strong>GESTÃO DE PESSOAS / TERCEIRIZAÇÃO</strong><div>Conferência de Folha &amp; Benefícios</div></div>
      <div class="sig-box"><strong>CONTROLADORIA FINANCEIRA</strong><div>Validação Fiscal &amp; Encargos</div></div>
      <div class="sig-box"><strong>DIRETORIA EXECUTIVA</strong><div>Aprovação &amp; Autorização de Repasse</div></div>
    </div>
  ` : ''}

  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;
  }

  /**
   * Abre janela de impressão formatada com o relatório configurado da Terceirização.
   */
  static openPrintableReport(
    dataset: OutsourcingPdfDataset,
    filters?: OutsourcingPdfFilterOptions,
    options?: Partial<OutsourcingPdfReportOptions>
  ): void {
    if (typeof window === 'undefined') return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor, permita popups neste site para visualizar e imprimir o relatório.');
      return;
    }
    const html = this.buildPrintableHtml(dataset, filters, options);
    printWindow.document.write(html);
    printWindow.document.close();
  }
}
