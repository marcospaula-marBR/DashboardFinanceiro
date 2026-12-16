import {
  extractCompetenciaFromText,
  isAdiantamentoSalarialRubrica,
  normalizeDetectedCompany,
  parseBrCurrency,
  ParsedRubrica,
  round2,
} from '@/services/people-ingestion-parser.service';

export type CltAuditCategory =
  | 'FOLHA'
  | 'VT'
  | 'VR'
  | 'VA_CESTA'
  | 'VALOR_NIVEL'
  | 'BONIFICACAO'
  | 'AJUDA_CUSTO';

export type CltLayoutType =
  | 'DOMINIO_EXTRATO'
  | 'VA_MATRIZ_MENSAL'
  | 'BONIFICACAO_NIVEIS'
  | 'VT_VR_VA_MARBRASIL'
  | 'VT_FLASH_DZM'
  | 'PLANILHA_TABULAR'
  | 'UNKNOWN';

export type CltBatchWarningType =
  | 'COMPETENCE_MISMATCH_IN_PAGE'
  | 'DUPLICATE_PAGE'
  | 'CROSS_FILE_CONFLICT'
  | 'TOTAL_MISMATCH'
  | 'PRO_LABORE_IGNORED'
  | 'UNPARSED_PAGE';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
}

export interface PdfGroupedRow {
  y: number;
  items: PdfTextItem[];
  text: string;
}

export interface PdfPageLayout {
  pageNumber: number;
  items: PdfTextItem[];
  rows: PdfGroupedRow[];
  text: string;
}

export interface CltBatchWarning {
  id: string;
  type: CltBatchWarningType;
  severity: 'error' | 'warning' | 'info';
  fileName: string;
  pageNumber: number;
  competencia: string;
  empresa: string;
  employeeName?: string;
  message: string;
  details?: string;
}

export type PayrollExceptionBlock =
  | 'BLOCO_1_TERCEIROS'
  | 'BLOCO_2_ABATIMENTO_CUSTO'
  | 'BLOCO_3_CIRCULACAO_PAGO_MES'
  | 'BLOCO_3_CIRCULACAO_MES_ANTERIOR'
  | 'UNCLASSIFIED';

export interface CltPayrollExceptionRubrica {
  codigo: string;
  descricao: string;
  valor: number;
  block: PayrollExceptionBlock;
  source: 'deterministic' | 'learned_rule' | 'ai_suggested' | 'manual';
  mirrorProvento?: { codigo: string; descricao: string; valor: number } | null;
  confidence?: 'alta' | 'media' | 'baixa';
  explanation?: string;
}

export interface CltPayrollPayload {
  valor_fixo: number;
  valor_holerite: number;
  valor_hora_extra: number;
  valor_adicional_not: number;
  salario_familia: number;
  valor_ferias: number;
  valor_decimo_terceiro: number;
  valor_rescisao: number;
  valor_outros_recebidos: number;
  valor_descontos: number;
  inss_empregado: number;
  irrf_empregado: number;
  desconto_vt_6: number;
  desconto_beneficios_folha: number;
  desconto_afastamentos?: number;
  desconto_estouro_anterior?: number;
  outros_abatimentos_custo?: number;
  outros_retidos_terceiros?: number;
  circulacao_pago_mes?: number;
  circulacao_ja_pago_anterior?: number;
  unclassified_descontos_total?: number;
  exception_rubricas?: CltPayrollExceptionRubrica[];
  valor_adiantamento: number;
  valor_faltas: number;
  dias_faltas: number;
  valor_consignado: number;
  valor_pensao_alimenticia: number;
  valor_fgts: number;
  valor_folha_liquido: number;
  retidos_terceiros_total: number;
  retidos_terceiros_com_fgts: number;
  descontos_abatimento_custo: number;
  rubricas_proventos: ParsedRubrica[];
  rubricas_descontos: ParsedRubrica[];
}

export interface CltExtractedEntry {
  id: string;
  fileName: string;
  pageNumber: number;
  layoutType: CltLayoutType;
  subSource: string;
  empresa: string;
  competencia: string; // YYYY-MM-01
  category: CltAuditCategory;
  employeeName: string;
  cpf: string;
  matricula?: string;
  cargo?: string;
  situation?: string;
  admissionDate?: string;
  amount: number;
  isAdditive?: boolean;
  nivelLabel?: string;
  payrollPayload?: CltPayrollPayload;
  observacao?: string;
}

export interface CltIgnoredItem {
  employeeName: string;
  cpf: string;
  competencia: string;
  empresa: string;
  pageNumber: number;
  fileName: string;
  reason: string;
}

export interface CltPageCheck {
  pageNumber: number;
  layout: CltLayoutType;
  competencia: string;
  expectedTotal?: number;
  extractedTotal: number;
  consistent: boolean;
}

export interface CltParsedFileResult {
  fileName: string;
  fileHash: string;
  numPages: number;
  detectedLayouts: CltLayoutType[];
  competencias: string[];
  entries: CltExtractedEntry[];
  ignoredItems: CltIgnoredItem[];
  warnings: CltBatchWarning[];
  pageChecks: CltPageCheck[];
}

const MONTHS_PT: Record<string, string> = {
  JAN: '01',
  JANEIRO: '01',
  FEV: '02',
  FEVEREIRO: '02',
  MAR: '03',
  MARCO: '03',
  ABR: '04',
  ABRIL: '04',
  MAI: '05',
  MAIO: '05',
  JUN: '06',
  JUNHO: '06',
  JUL: '07',
  JULHO: '07',
  AGO: '08',
  AGOSTO: '08',
  SET: '09',
  SETEMBRO: '09',
  OUT: '10',
  OUTUBRO: '10',
  NOV: '11',
  NOVEMBRO: '11',
  DEZ: '12',
  DEZEMBRO: '12',
};

function normalizeNoAccentUpper(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

export function cleanEmployeeNameSpacing(raw: string): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[-\s]+$/g, '')
    .trim();
}

export function buildPdfPageLayout(pageNumber: number, rawItems: PdfTextItem[], yTolerance = 2.5): PdfPageLayout {
  const cleanItems = (rawItems || [])
    .map((it) => ({
      str: String(it.str || ''),
      x: Math.round((Number(it.x) || 0) * 10) / 10,
      y: Math.round((Number(it.y) || 0) * 10) / 10,
    }))
    .filter((it) => it.str.trim().length > 0);

  const sorted = [...cleanItems].sort((a, b) =>
    Math.abs(b.y - a.y) > yTolerance ? b.y - a.y : a.x - b.x
  );

  const rows: PdfGroupedRow[] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - it.y) <= yTolerance) {
      last.items.push(it);
    } else {
      rows.push({ y: it.y, items: [it], text: '' });
    }
  }

  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    row.text = row.items.map((i) => i.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
  }

  return {
    pageNumber,
    items: cleanItems,
    rows,
    text: rows.map((r) => r.text).join('\n'),
  };
}

function parseMonthYearToken(rawText: string, fallbackYear = '2026'): string {
  const norm = normalizeNoAccentUpper(rawText);
  const full = extractCompetenciaFromText(norm);
  if (full) return full;

  const shortMatch = norm.match(/\b(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s*[/\-]\s*(\d{2,4})\b/);
  if (shortMatch) {
    const m = MONTHS_PT[shortMatch[1]];
    const y = shortMatch[2].length === 2 ? `20${shortMatch[2]}` : shortMatch[2];
    if (m) return `${y}-${m}-01`;
  }

  const monthOnly = norm.match(
    /(?:[-–]|DE)?\s*\b(JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\b(?!\s*(?:DE|[/\-])\s*\d)/
  );
  if (monthOnly && fallbackYear) {
    const m = MONTHS_PT[monthOnly[1]];
    if (m) return `${fallbackYear}-${m}-01`;
  }

  return '';
}

function makeWarning(
  partial: Omit<CltBatchWarning, 'id'>
): CltBatchWarning {
  return {
    id: `${partial.type}_${partial.fileName}_p${partial.pageNumber}_${partial.competencia || 'none'}_${partial.employeeName || ''}`,
    ...partial,
  };
}

function detectPageLayout(page: PdfPageLayout): CltLayoutType {
  const upper = normalizeNoAccentUpper(page.text);

  if (
    upper.includes('EXTRATO MENSAL') ||
    ((upper.includes('EMPR.:') || upper.includes('CONTR:')) && upper.includes('PROVENTOS:') && upper.includes('DESCONTOS:'))
  ) {
    return 'DOMINIO_EXTRATO';
  }

  if (
    upper.includes('NIVEL OFICIAIS') ||
    (upper.includes('VALOR NIVEL') && upper.includes('BONIFICACAO'))
  ) {
    return 'BONIFICACAO_NIVEIS';
  }

  if (
    upper.includes('VALE ALIMENTACAO') &&
    /\b(MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\/\d{2}\b/.test(upper)
  ) {
    return 'VA_MATRIZ_MENSAL';
  }

  if (
    upper.includes('MARBRASIL') ||
    upper.includes('MAR BRASIL') ||
    upper.includes('VALE REFEICAO / ALIMENTACAO') ||
    upper.includes('REFEICAO DIARIA') ||
    upper.includes('VALE ALIM. MENSAL')
  ) {
    return 'VT_VR_VA_MARBRASIL';
  }

  if (
    upper.includes('VALE TRANSPORTE') ||
    upper.includes('DIFERENCA DIAS') ||
    upper.includes('QUINTA -') ||
    upper.includes('FLASH FLEXIVEL') ||
    upper.includes('TOTAL SEG A SEXTA') ||
    upper.includes('TOTAL A PAGAR')
  ) {
    return 'VT_FLASH_DZM';
  }

  return 'UNKNOWN';
}

// ─── PARSER 1: VA MATRIZ MENSAL (VA_CONSOLIDADO_DZM.pdf) ───────────────────────

function parseVaMatrizPage(page: PdfPageLayout, fileName: string): {
  entries: CltExtractedEntry[];
  warnings: CltBatchWarning[];
  checks: CltPageCheck[];
} {
  const entries: CltExtractedEntry[] = [];
  const warnings: CltBatchWarning[] = [];
  const empresa = normalizeDetectedCompany(page.text) || 'DZM';

  const headerRow = page.rows.find((r) =>
    normalizeNoAccentUpper(r.text).includes('COLABORADOR') &&
    /\b(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\/\d{2}\b/i.test(r.text)
  );
  if (!headerRow) return { entries, warnings, checks: [] };

  const columns: Array<{ competencia: string; x: number }> = [];
  for (const item of headerRow.items) {
    const comp = parseMonthYearToken(item.str);
    if (comp) columns.push({ competencia: comp, x: item.x });
  }
  if (columns.length === 0) return { entries, warnings, checks: [] };

  const dataRows = page.rows.filter((r) => r.y < headerRow.y - 2);
  let extractedTotal = 0;

  for (const row of dataRows) {
    const firstColLimit = columns[0].x - 35;
    const nameTokens = row.items.filter((i) => i.x < firstColLimit && !/^[-—R$]+$/i.test(i.str.trim()));
    const employeeName = cleanEmployeeNameSpacing(nameTokens.map((i) => i.str).join(' '));
    if (!employeeName || employeeName.length < 3 || /^TOTAL/i.test(normalizeNoAccentUpper(employeeName))) {
      continue;
    }

    const cellsText = row.items
      .filter((i) => i.x >= firstColLimit)
      .map((i) => i.str)
      .join(' ');
    const cellTokens = [...cellsText.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})|(—|-)/g)].map((m) =>
      m[1] ? parseBrCurrency(m[1]) : 0
    );

    if (cellTokens.length === columns.length) {
      for (let cIdx = 0; cIdx < columns.length; cIdx++) {
        const amount = cellTokens[cIdx];
        if (amount <= 0) continue;
        const comp = columns[cIdx].competencia;
        extractedTotal = round2(extractedTotal + amount);
        entries.push({
          id: `${fileName}_p${page.pageNumber}_va_${comp}_${entries.length}`,
          fileName,
          pageNumber: page.pageNumber,
          layoutType: 'VA_MATRIZ_MENSAL',
          subSource: 'VA_MATRIZ',
          empresa,
          competencia: comp,
          category: 'VA_CESTA',
          employeeName,
          cpf: '',
          amount,
          observacao: `VA Consolidado Matriz (${fileName} p.${page.pageNumber})`,
        });
      }
      continue;
    }

    const numericTokens = row.items.filter((i) => i.x >= firstColLimit && /\d+,\d{2}/.test(i.str));
    for (const tok of numericTokens) {
      const mVal = tok.str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
      if (!mVal) continue;
      const amount = parseBrCurrency(mVal[1]);
      if (amount <= 0) continue;

      let nearest = columns[0];
      let bestDist = Math.abs(tok.x - columns[0].x);
      for (const col of columns) {
        const d = Math.abs(tok.x - col.x);
        if (d < bestDist) {
          bestDist = d;
          nearest = col;
        }
      }

      extractedTotal = round2(extractedTotal + amount);
      entries.push({
        id: `${fileName}_p${page.pageNumber}_va_${nearest.competencia}_${entries.length}`,
        fileName,
        pageNumber: page.pageNumber,
        layoutType: 'VA_MATRIZ_MENSAL',
        subSource: 'VA_MATRIZ',
        empresa,
        competencia: nearest.competencia,
        category: 'VA_CESTA',
        employeeName,
        cpf: '',
        amount,
        observacao: `VA Consolidado Matriz (${fileName} p.${page.pageNumber})`,
      });
    }
  }

  return {
    entries,
    warnings,
    checks: [
      {
        pageNumber: page.pageNumber,
        layout: 'VA_MATRIZ_MENSAL',
        competencia: columns[0]?.competencia || '',
        extractedTotal,
        consistent: entries.length > 0,
      },
    ],
  };
}

// ─── PARSER 2: BONIFICAÇÃO & VALOR NÍVEL (Bonificação_Consolidado_DZM.pdf) ───

function parseBonificacaoPage(page: PdfPageLayout, fileName: string): {
  entries: CltExtractedEntry[];
  warnings: CltBatchWarning[];
  checks: CltPageCheck[];
} {
  const entries: CltExtractedEntry[] = [];
  const warnings: CltBatchWarning[] = [];
  const empresa = normalizeDetectedCompany(page.text) || 'DZM';
  const competencia = parseMonthYearToken(page.text);

  const headerRow = page.rows.find((r) => {
    const u = normalizeNoAccentUpper(r.text);
    return u.includes('COLABORADOR') && u.includes('VALOR NIVEL') && u.includes('BONIFICACAO');
  });
  if (!headerRow || !competencia) return { entries, warnings, checks: [] };

  let sumNivel = 0;
  let sumBonif = 0;
  let expectedNivel: number | undefined;
  let expectedBonif: number | undefined;
  let expectedTotal: number | undefined;

  for (const row of page.rows) {
    if (row.y >= headerRow.y - 1) continue;
    const upper = normalizeNoAccentUpper(row.text);

    if (upper.startsWith('TOTAL GERAL')) {
      const nums = [...row.text.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map((m) => parseBrCurrency(m[1]));
      if (nums.length >= 3) {
        expectedNivel = nums[0];
        expectedBonif = nums[1];
        expectedTotal = nums[nums.length - 1];
      } else if (nums.length === 1) {
        expectedTotal = nums[0];
      }
      continue;
    }

    if (
      upper.includes('DZM -') ||
      upper.includes('NIVEL OFICIAIS') ||
      upper.includes('SEGUNDA A SEXTA')
    ) {
      continue;
    }

    const rowMatch = row.text.match(
      /^(\d+)\s+(.+?)\s+(N[íi]vel\s*\d+|Trainee)\s+(?:R\$\s*)?([\d.]+,\d{2}|[-—])\s+(?:R\$\s*)?([\d.]+,\d{2}|[-—])\s+(?:R\$\s*)?([\d.]+,\d{2})/i
    );
    if (!rowMatch) continue;

    const matricula = rowMatch[1].trim();
    const employeeName = cleanEmployeeNameSpacing(rowMatch[2]);
    const nivelLabel = rowMatch[3].replace(/\s+/g, ' ').trim();
    const valorNivel = rowMatch[4] === '-' || rowMatch[4] === '—' ? 0 : parseBrCurrency(rowMatch[4]);
    const valorBonif = rowMatch[5] === '-' || rowMatch[5] === '—' ? 0 : parseBrCurrency(rowMatch[5]);

    if (valorNivel > 0) {
      sumNivel = round2(sumNivel + valorNivel);
      entries.push({
        id: `${fileName}_p${page.pageNumber}_nivel_${entries.length}`,
        fileName,
        pageNumber: page.pageNumber,
        layoutType: 'BONIFICACAO_NIVEIS',
        subSource: 'BONIFICACAO_PDF',
        empresa,
        competencia,
        category: 'VALOR_NIVEL',
        employeeName,
        cpf: '',
        matricula,
        nivelLabel,
        amount: valorNivel,
        observacao: `Valor Nível (${nivelLabel}) — ${fileName} p.${page.pageNumber}`,
      });
    }

    if (valorBonif > 0) {
      sumBonif = round2(sumBonif + valorBonif);
      entries.push({
        id: `${fileName}_p${page.pageNumber}_bonif_${entries.length}`,
        fileName,
        pageNumber: page.pageNumber,
        layoutType: 'BONIFICACAO_NIVEIS',
        subSource: 'BONIFICACAO_PDF',
        empresa,
        competencia,
        category: 'BONIFICACAO',
        employeeName,
        cpf: '',
        matricula,
        nivelLabel,
        amount: valorBonif,
        observacao: `Bonificação (${nivelLabel}) — ${fileName} p.${page.pageNumber}`,
      });
    }
  }

  const extractedTotal = round2(sumNivel + sumBonif);
  const consistentTotal = expectedTotal === undefined || Math.abs(extractedTotal - expectedTotal) <= 0.1;
  const consistentNivel = expectedNivel === undefined || Math.abs(sumNivel - expectedNivel) <= 0.1;
  const consistentBonif = expectedBonif === undefined || Math.abs(sumBonif - expectedBonif) <= 0.1;
  const consistent = consistentTotal && consistentNivel && consistentBonif;

  if (!consistent) {
    warnings.push(
      makeWarning({
        type: 'TOTAL_MISMATCH',
        severity: 'error',
        fileName,
        pageNumber: page.pageNumber,
        competencia,
        empresa,
        message: `Divergência na soma da página ${page.pageNumber} (${competencia.slice(0, 7)}): extraído R$ ${extractedTotal.toFixed(2)} vs TOTAL GERAL R$ ${(expectedTotal ?? 0).toFixed(2)}.`,
      })
    );
  }

  return {
    entries,
    warnings,
    checks: [
      {
        pageNumber: page.pageNumber,
        layout: 'BONIFICACAO_NIVEIS',
        competencia,
        expectedTotal,
        extractedTotal,
        consistent,
      },
    ],
  };
}

// ─── PARSER 3: EXTRATO MENSAL DOMÍNIO (GFRANCE + REALCONTABIL) ────────────────

function parseDominioColumns(rows: PdfGroupedRow[]): {
  proventos: ParsedRubrica[];
  descontos: ParsedRubrica[];
} {
  const proventos: ParsedRubrica[] = [];
  const descontos: ParsedRubrica[] = [];

  for (const row of rows) {
    const leftText = row.items
      .filter((i) => i.x < 292)
      .map((i) => i.str.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const rightText = row.items
      .filter((i) => i.x >= 292)
      .map((i) => i.str.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    for (const seg of [leftText, rightText]) {
      if (!seg) continue;
      // Aceita formatos Domínio:
      // "1 HORAS NORMAIS 220,00 2.211,68 P"
      // "9180 SALDO DE SALARIO DIAS 25,00 1.843,07 P" (ou com ref antes/depois)
      // "998 I.N.S.S. 7,90 174,73 D"
      // "8797 DIAS BOLSA AUXILIO 1.000,00 P 30,00" (when items ordered)
      const pdMatch = seg.match(
        /^(\d{1,5})\s+([A-ZÀ-Ú0-9.%\/\-\s()]+?)\s+(?:[\d.,]+\s+)?([\d.]+,\d{2})\s*([PD])\b(?:\s+[\d.,]+)?/i
      );
      const pdAlt = !pdMatch
        ? seg.match(/^(\d{1,5})\s+([A-ZÀ-Ú0-9.%\/\-\s()]+?)\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s*([PD])/i)
        : null;
      const pdTail = !pdMatch && !pdAlt
        ? seg.match(/^(\d{1,5})\s+([A-ZÀ-Ú0-9.%\/\-\s()]+?)\s+([PD])\s+([\d.]+,\d{2})/i)
        : null;

      if (pdAlt) {
        const rub: ParsedRubrica = {
          codigo: pdAlt[1].trim(),
          descricao: pdAlt[2].trim(),
          valor: parseBrCurrency(pdAlt[4]),
        };
        if (pdAlt[5].toUpperCase() === 'P') proventos.push(rub);
        else descontos.push(rub);
      } else if (pdMatch) {
        const allNums = [...seg.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map((m) => m[1]);
        const valStr = pdMatch[3];
        const rub: ParsedRubrica = {
          codigo: pdMatch[1].trim(),
          descricao: pdMatch[2].replace(/\s+\d{1,3}(?:\.\d{3})*,\d{2}$/, '').trim(),
          valor: parseBrCurrency(allNums.length >= 2 && seg.indexOf(pdMatch[4]) > seg.indexOf(allNums[1]) ? allNums[1] : valStr),
        };
        if (pdMatch[4].toUpperCase() === 'P') proventos.push(rub);
        else descontos.push(rub);
      } else if (pdTail) {
        const rub: ParsedRubrica = {
          codigo: pdTail[1].trim(),
          descricao: pdTail[2].trim(),
          valor: parseBrCurrency(pdTail[4]),
        };
        if (pdTail[3].toUpperCase() === 'P') proventos.push(rub);
        else descontos.push(rub);
      }
    }
  }

  return { proventos, descontos };
}

function classifyDominioRubricas(
  proventos: ParsedRubrica[],
  descontos: ParsedRubrica[],
  valorHolerite: number,
  salarioContrato: number
): Omit<
  CltPayrollPayload,
  | 'valor_holerite'
  | 'valor_descontos'
  | 'valor_folha_liquido'
  | 'valor_fgts'
  | 'retidos_terceiros_com_fgts'
  | 'rubricas_proventos'
  | 'rubricas_descontos'
> {
  let valorFixo = 0;
  let valorHe = 0;
  let valorNoturno = 0;
  let salarioFamilia = 0;
  let valorFerias = 0;
  let valorDecimo = 0;
  let valorRescisao = 0;
  let valorOutros = 0;

  for (const r of proventos) {
    const cod = r.codigo.replace(/\D/g, '');
    const desc = normalizeNoAccentUpper(r.descricao);
    if (
      cod === '1' ||
      cod === '8781' ||
      cod === '848' ||
      cod === '8797' ||
      cod === '9179' ||
      cod === '9180' ||
      desc.includes('HORAS NORMAIS') ||
      desc.includes('DIAS NORMAIS') ||
      desc.includes('SALDO DE SALARIO') ||
      desc.includes('BOLSA AUXILIO')
    ) {
      valorFixo = round2(valorFixo + r.valor);
    } else if (
      ['150', '151', '200', '8125'].includes(cod) ||
      desc.includes('HORA EXTRA') ||
      desc.includes('HORAS EXTRAS') ||
      desc.includes('REFLEXO')
    ) {
      valorHe = round2(valorHe + r.valor);
    } else if (['26', '160'].includes(cod) || desc.includes('NOTURN')) {
      valorNoturno = round2(valorNoturno + r.valor);
    } else if (cod === '995' || desc.includes('SALARIO FAMILIA')) {
      salarioFamilia = round2(salarioFamilia + r.valor);
    } else if (desc.includes('13 SAL') || desc.includes('DECIMO') || cod === '8550') {
      valorDecimo = round2(valorDecimo + r.valor);
    } else if (desc.includes('FERIAS') || desc.includes('ABONO PECUNIARIO')) {
      valorFerias = round2(valorFerias + r.valor);
    } else if (desc.includes('RESCIS') || desc.includes('AVISO PREVIO')) {
      valorRescisao = round2(valorRescisao + r.valor);
    } else {
      // Inclui 205 PREMIOS e outros proventos dentro da folha sem duplicar bonus extra-folha
      valorOutros = round2(valorOutros + r.valor);
    }
  }

  if (valorFixo === 0 && valorHolerite > 0 && valorFerias === 0 && valorRescisao === 0 && valorDecimo === 0) {
    valorFixo = salarioContrato > 0 && salarioContrato <= valorHolerite ? salarioContrato : valorHolerite;
  }

  let inss = 0;
  let irrf = 0;
  let descVt6 = 0;
  let descBenefFolha = 0;
  let descAfastamentos = 0;
  let descEstouroAnterior = 0;
  let circulacaoPagoMes = 0;
  let unclassifiedDescontosTotal = 0;
  let adiant = 0;
  let faltas = 0;
  let consig = 0;
  let pensao = 0;
  const exceptionRubricas: CltPayrollExceptionRubrica[] = [];

  const findMirrorProvento = (val: number) => {
    const match = proventos.find((p) => Math.abs(p.valor - val) <= 0.01 && p.valor > 0);
    return match ? { codigo: match.codigo, descricao: match.descricao, valor: match.valor } : null;
  };

  for (const r of descontos) {
    const cod = r.codigo.replace(/\D/g, '');
    const desc = normalizeNoAccentUpper(r.descricao);
    const mirrorProvento = findMirrorProvento(r.valor);

    if (['998', '826', '989'].includes(cod) || desc.includes('I.N.S.S') || desc.includes('INSS')) {
      inss = round2(inss + r.valor);
    } else if (['999'].includes(cod) || desc.includes('I.R.R.F') || desc.includes('IRRF')) {
      irrf = round2(irrf + r.valor);
    } else if (['48', '217', '304'].includes(cod) || desc.includes('VALE TRANSPORTE')) {
      descVt6 = round2(descVt6 + r.valor);
    } else if (
      ['311', '9383'].includes(cod) ||
      desc.includes('VALE REFEI') ||
      desc.includes('VALE ALIMENTA')
    ) {
      descBenefFolha = round2(descBenefFolha + r.valor);
    } else if (isAdiantamentoSalarialRubrica(cod, r.descricao)) {
      adiant = round2(adiant + r.valor);
    } else if (['8792', '8794'].includes(cod) || desc.includes('FALTA')) {
      faltas = round2(faltas + r.valor);
    } else if (['900'].includes(cod) || desc.includes('PENSAO')) {
      pensao = round2(pensao + r.valor);
    } else if (
      ['201', '203', '204', '206', '208', '210', '214', '362', '373', '391', '405', '414', '9750'].includes(cod) ||
      desc.includes('CREDITO DO TRABALHADOR') ||
      desc.includes('CONSIGNAD')
    ) {
      consig = round2(consig + r.valor);
    } else if (
      cod === '988' ||
      desc.includes('HORAS AFASTAD') ||
      desc.includes('DIAS AFASTAD') ||
      desc.includes('AFASTAMENTO') ||
      desc.includes('LICENCA SEM VENC') ||
      desc.includes('AVISO PREVIO DESCONT')
    ) {
      descAfastamentos = round2(descAfastamentos + r.valor);
      exceptionRubricas.push({
        codigo: r.codigo,
        descricao: r.descricao,
        valor: r.valor,
        block: 'BLOCO_2_ABATIMENTO_CUSTO',
        source: 'deterministic',
        mirrorProvento,
        confidence: 'alta',
        explanation: mirrorProvento
          ? `Abate o custo pois espelha o provento ${mirrorProvento.codigo} (${mirrorProvento.descricao}) não desembolsado.`
          : 'Desconto de afastamento/aviso que reduz o custo efetivo da folha.',
      });
    } else if (
      cod === '991' ||
      desc.includes('ESTOURO') ||
      desc.includes('SALDO NEGATIVO') ||
      desc.includes('INSUFICIENCIA DE SALDO') ||
      desc.includes('ARREDONDAMENTO ANTERIOR')
    ) {
      descEstouroAnterior = round2(descEstouroAnterior + r.valor);
      exceptionRubricas.push({
        codigo: r.codigo,
        descricao: r.descricao,
        valor: r.valor,
        block: 'BLOCO_2_ABATIMENTO_CUSTO',
        source: 'deterministic',
        mirrorProvento,
        confidence: 'alta',
        explanation: 'Compensação de estouro/saldo negativo do mês anterior (abate o desembolso deste mês).',
      });
    } else if (
      cod === '51' ||
      desc.includes('LIQUIDO RESCIS') ||
      desc.includes('LIQUIDO DE RESCIS') ||
      desc.includes('LIQUIDO FERIAS') ||
      desc.includes('LIQUIDO DE FERIAS') ||
      desc.includes('FERIAS PAGAS') ||
      desc.includes('ADIANTAMENTO DE FERIAS') ||
      desc.includes('ADIANTAMENTO 13') ||
      desc.includes('1A PARCELA 13') ||
      desc.includes('PRIMEIRA PARCELA 13')
    ) {
      circulacaoPagoMes = round2(circulacaoPagoMes + r.valor);
      exceptionRubricas.push({
        codigo: r.codigo,
        descricao: r.descricao,
        valor: r.valor,
        block: 'BLOCO_3_CIRCULACAO_PAGO_MES',
        source: 'deterministic',
        mirrorProvento,
        confidence: 'alta',
        explanation: 'Líquido pago ao colaborador em recibo próprio (TRCT/Férias/13º) circulando em folha; compõe o valor pago no mês.',
      });
    } else if (r.valor > 0) {
      unclassifiedDescontosTotal = round2(unclassifiedDescontosTotal + r.valor);
      exceptionRubricas.push({
        codigo: r.codigo,
        descricao: r.descricao,
        valor: r.valor,
        block: 'UNCLASSIFIED',
        source: 'deterministic',
        mirrorProvento,
      });
    }
  }

  // Estorno de empréstimo em proventos (9755) reduz consignado se presente
  for (const r of proventos) {
    const cod = r.codigo.replace(/\D/g, '');
    if (cod === '9755' || normalizeNoAccentUpper(r.descricao).includes('ESTORNO CREDITO')) {
      consig = round2(Math.max(0, consig - r.valor));
    }
  }

  const retidosTerceirosTotal = round2(inss + irrf + consig + pensao);
  const descontosAbatimentoCusto = round2(
    descVt6 + faltas + descBenefFolha + descAfastamentos + descEstouroAnterior
  );

  return {
    valor_fixo: valorFixo,
    valor_hora_extra: valorHe,
    valor_adicional_not: valorNoturno,
    salario_familia: salarioFamilia,
    valor_ferias: valorFerias,
    valor_decimo_terceiro: valorDecimo,
    valor_rescisao: valorRescisao,
    valor_outros_recebidos: valorOutros,
    inss_empregado: inss,
    irrf_empregado: irrf,
    desconto_vt_6: descVt6,
    desconto_beneficios_folha: descBenefFolha,
    desconto_afastamentos: descAfastamentos,
    desconto_estouro_anterior: descEstouroAnterior,
    outros_abatimentos_custo: 0,
    outros_retidos_terceiros: 0,
    circulacao_pago_mes: circulacaoPagoMes,
    circulacao_ja_pago_anterior: 0,
    unclassified_descontos_total: unclassifiedDescontosTotal,
    exception_rubricas: exceptionRubricas,
    valor_adiantamento: adiant,
    valor_faltas: faltas,
    dias_faltas: 0,
    valor_consignado: consig,
    valor_pensao_alimenticia: pensao,
    retidos_terceiros_total: retidosTerceirosTotal,
    descontos_abatimento_custo: descontosAbatimentoCusto,
  };
}

function parseDominioPages(
  pages: PdfPageLayout[],
  fileName: string
): {
  entries: CltExtractedEntry[];
  ignoredItems: CltIgnoredItem[];
  warnings: CltBatchWarning[];
  checks: CltPageCheck[];
} {
  const entries: CltExtractedEntry[] = [];
  const ignoredItems: CltIgnoredItem[] = [];
  const warnings: CltBatchWarning[] = [];
  const checks: CltPageCheck[] = [];

  // Agrupa páginas consecutivas da mesma (empresa, competência)
  let currentComp = '';
  let currentEmpresa = '';

  const pageMeta = pages.map((p) => {
    const comp = extractCompetenciaFromText(p.text) || currentComp;
    if (comp) currentComp = comp;
    const emp = normalizeDetectedCompany(p.text.slice(0, 600)) || currentEmpresa;
    if (emp) currentEmpresa = emp;
    return { page: p, comp, emp };
  });

  // Processa blocos de colaborador dentro de cada página (mantendo ordem e página de origem)
  for (const { page, comp, emp } of pageMeta) {
    const rows = page.rows;
    const blockStartIndexes: number[] = [];

    for (let i = 0; i < rows.length; i++) {
      const t = rows[i].text;
      if (/\b(?:Empr\.?:|Contr\.?:)\s*\d+/i.test(t) || /^\d+\s+[A-ZÀ-Ú].*(?:Empr\.?:|Situa[çc][ãa]o:)/i.test(t)) {
        blockStartIndexes.push(i);
      }
    }

    if (blockStartIndexes.length === 0) continue;

    let pageProventosSum = 0;
    let pageAllValid = true;

    for (let b = 0; b < blockStartIndexes.length; b++) {
      const start = blockStartIndexes[b];
      const end = b + 1 < blockStartIndexes.length ? blockStartIndexes[b + 1] : rows.length;
      const blockRows = rows.slice(start, end);
      const blockText = blockRows.map((r) => r.text).join('\n');

      // Para antes de Resumo por Rubricas caso seja o último bloco
      const cutText = blockText.split(/Resumo por Rubricas/i)[0];
      const headerLine = blockRows[0].text;

      const isContr = /\bContr\.?:/i.test(headerLine) || /\bPRO[-\s]?LABORE\b/i.test(cutText);
      const nameMatch =
        headerLine.match(/(?:Empr\.?:|Contr\.?:)\s*(\d+)\s+([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]+?)(?=\s+(?:Situa[çc][ãa]o:|CPF:|Adm:))/i) ||
        headerLine.match(/^(\d+)\s+([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]+?)\s+Empr\.?:/i);

      const matricula = nameMatch ? nameMatch[1].trim() : '';
      const employeeName = cleanEmployeeNameSpacing(nameMatch ? nameMatch[2] : '');
      if (!employeeName || employeeName.length < 3) continue;

      const cpfMatch = cutText.match(/(\d{3}\.\d{3}\.\d{3}-\d{2})/);
      const cpf = cpfMatch ? cpfMatch[1] : '';

      if (isContr || /\b(?:Contribuinte|Diretor|S[óo]cio)\b/i.test(cutText)) {
        ignoredItems.push({
          employeeName,
          cpf,
          competencia: comp,
          empresa: emp,
          pageNumber: page.pageNumber,
          fileName,
          reason: 'Pró-Labore / Contribuinte Individual ignorado conforme política CLT',
        });
        warnings.push(
          makeWarning({
            type: 'PRO_LABORE_IGNORED',
            severity: 'info',
            fileName,
            pageNumber: page.pageNumber,
            competencia: comp,
            empresa: emp,
            employeeName,
            message: `${employeeName} ignorado automaticamente (Pró-Labore / Contribuinte).`,
          })
        );
        continue;
      }

      const sitMatch = cutText.match(/Situa[çc][ãa]o:?\s*([A-ZÀ-Úa-zà-ú\s/]+?)(?=\s+(?:CPF:|Adm:|V[íi]nculo:|\r|\n))/i);
      const situation = sitMatch ? sitMatch[1].trim() : 'Trabalhando';

      const admMatch = cutText.match(/Adm:?\s*(\d{2}\/\d{2}\/\d{4})/i);
      const admissionDate = admMatch
        ? `${admMatch[1].slice(6, 10)}-${admMatch[1].slice(3, 5)}-${admMatch[1].slice(0, 2)}`
        : '';

      const cargoMatch = cutText.match(/Cargo:?\s*(?:\d+\s*[-–]?\s*)?([A-ZÀ-Úa-zà-ú0-9\s/().-]+?)(?=\s+(?:C\.?B\.?O:|Filial:|Sal[áa]rio:|\r|\n))/i);
      const cargo = cargoMatch ? cargoMatch[1].trim() : '';

      const salMatch = cutText.match(/Sal[áa]rio:?\s*([\d.]+,\d{2})/i);
      const salarioContrato = salMatch ? parseBrCurrency(salMatch[1]) : 0;

      const provMatch = cutText.match(/Proventos:?\s*([\d.]+,\d{2})/i);
      const descMatch = cutText.match(/Descontos:?\s*([\d.]+,\d{2})/i);
      const liqMatch = cutText.match(/L[íi]quido:?\s*([\d.]+,\d{2})/i);
      const fgtsMatch = cutText.match(/Valor\s+FGTS:?\s*([\d.]+,\d{2})/i);

      const valorHolerite = provMatch ? parseBrCurrency(provMatch[1]) : 0;
      const valorDescontos = descMatch ? parseBrCurrency(descMatch[1]) : 0;
      const valorLiquido = liqMatch ? parseBrCurrency(liqMatch[1]) : round2(Math.max(0, valorHolerite - valorDescontos));
      const valorFgts = fgtsMatch ? parseBrCurrency(fgtsMatch[1]) : 0;

      const { proventos, descontos } = parseDominioColumns(blockRows);
      const classified = classifyDominioRubricas(proventos, descontos, valorHolerite, salarioContrato);

      const isEstagio = /\bEstagi[áa]rio\b/i.test(cutText) || proventos.some((p) => p.codigo === '848' || p.codigo === '8797');
      const isGfrance = proventos.some((p) => ['8781', '9180', '8797'].includes(p.codigo)) || descontos.some((d) => d.codigo === '217');

      const expectedLiq = round2(valorHolerite - valorDescontos);
      if (valorHolerite > 0 && Math.abs(expectedLiq - valorLiquido) > 0.1) {
        pageAllValid = false;
      }

      pageProventosSum = round2(pageProventosSum + valorHolerite);

      const payrollPayload: CltPayrollPayload = {
        ...classified,
        valor_holerite: valorHolerite,
        valor_descontos: valorDescontos,
        valor_folha_liquido: valorLiquido,
        valor_fgts: valorFgts,
        retidos_terceiros_com_fgts: round2(classified.retidos_terceiros_total + valorFgts),
        rubricas_proventos: proventos,
        rubricas_descontos: descontos,
      };

      entries.push({
        id: `${fileName}_p${page.pageNumber}_folha_${entries.length}`,
        fileName,
        pageNumber: page.pageNumber,
        layoutType: 'DOMINIO_EXTRATO',
        subSource: isGfrance ? 'DOMINIO_GFRANCE' : 'DOMINIO_REALCONTABIL',
        empresa: emp,
        competencia: comp,
        category: 'FOLHA',
        employeeName,
        cpf,
        matricula,
        cargo,
        situation,
        admissionDate,
        amount: valorHolerite,
        payrollPayload,
        observacao: `Folha Domínio${isEstagio ? ' (Estágio)' : ''} — ${fileName} p.${page.pageNumber}`,
      });
    }

    checks.push({
      pageNumber: page.pageNumber,
      layout: 'DOMINIO_EXTRATO',
      competencia: comp,
      extractedTotal: pageProventosSum,
      consistent: pageAllValid,
    });
  }

  return { entries, ignoredItems, warnings, checks };
}

// ─── PARSER 4: VT / VR / VA MAR BRASIL (VT_CONSOLIDADO_MAR_BRASIL.pdf) ─────────

function parseMarBrasilBenefitsPage(
  page: PdfPageLayout,
  fileName: string,
  documentFallbackComp: string,
  docCompany = 'MarBR'
): {
  entries: CltExtractedEntry[];
  warnings: CltBatchWarning[];
  checks: CltPageCheck[];
  detectedTopComp: string;
} {
  const entries: CltExtractedEntry[] = [];
  const warnings: CltBatchWarning[] = [];
  const checks: CltPageCheck[] = [];
  const empresa = normalizeDetectedCompany(page.text) || docCompany || 'MarBR';

  // Localiza títulos de seção com competência e cabeçalhos COLABORADOR:
  const sectionHeaders: Array<{ y: number; kind: 'VT' | 'VR_VA'; comp: string; rawTitle: string }> = [];
  for (const row of page.rows) {
    const u = normalizeNoAccentUpper(row.text);
    if (u.startsWith('VALE TRANSPORTE')) {
      sectionHeaders.push({
        y: row.y,
        kind: 'VT',
        comp: parseMonthYearToken(row.text),
        rawTitle: row.text,
      });
    } else if (u.startsWith('VALE REFEICAO')) {
      sectionHeaders.push({
        y: row.y,
        kind: 'VR_VA',
        comp: parseMonthYearToken(row.text),
        rawTitle: row.text,
      });
    }
  }

  const topComp = sectionHeaders.find((s) => s.comp)?.comp || documentFallbackComp || '';

  // Verifica se há competências diferentes na mesma página (ex.: p.2 VT Maio vs VR/VA Abril)
  const resolvedComps = sectionHeaders.map((s) => s.comp || topComp).filter(Boolean);
  const distinctComps = Array.from(new Set(resolvedComps));
  if (distinctComps.length > 1) {
    warnings.push(
      makeWarning({
        type: 'COMPETENCE_MISMATCH_IN_PAGE',
        severity: 'warning',
        fileName,
        pageNumber: page.pageNumber,
        competencia: distinctComps.join(', '),
        empresa,
        message: `Página ${page.pageNumber} de ${fileName} mistura competências distintas (${distinctComps.map((c) => c.slice(0, 7)).join(' e ')}) entre os blocos da página.`,
      })
    );
  }

  const tableHeaders = page.rows.filter((r) => normalizeNoAccentUpper(r.text).startsWith('COLABORADOR:'));
  for (let t = 0; t < tableHeaders.length; t++) {
    const hdr = tableHeaders[t];
    const nextHdrY = t + 1 < tableHeaders.length ? tableHeaders[t + 1].y : -Infinity;
    const hdrUpper = normalizeNoAccentUpper(hdr.text);
    const isVrVaTable = hdrUpper.includes('REFEICAO') || hdrUpper.includes('VALE ALIM');

    // Encontra a seção imediatamente acima deste cabeçalho COLABORADOR:
    const matchedSection = sectionHeaders
      .filter((s) => s.y >= hdr.y)
      .sort((a, b) => a.y - b.y)[0];
    const comp = matchedSection?.comp || topComp;

    // Descobre colunas X para VR e VA na tabela VR_VA
    const vrColItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('VALE REFEI'));
    const vaColItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('VALE ALIM'));
    const xVrMin = vrColItem ? vrColItem.x - 10 : 455;
    const xVaMin = vaColItem ? vaColItem.x - 10 : 532;

    const rowsInBlock = page.rows.filter((r) => r.y < hdr.y - 1 && r.y > nextHdrY);
    let blockSum = 0;
    let blockExpected: number | undefined;

    for (const row of rowsInBlock) {
      const u = normalizeNoAccentUpper(row.text);
      if (u.startsWith('TOTAL GERAL')) {
        if (!u.includes(':') && row.text.includes('TOTAL GERAL ')) {
          // linha final de total geral combinado da página (VT+VR+VA)
          continue;
        }
        const vals = [...row.text.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map((m) => parseBrCurrency(m[1]));
        if (vals.length > 0 && blockExpected === undefined) {
          blockExpected = round2(vals.reduce((s, v) => s + v, 0));
        }
        continue;
      }
      if (
        u.startsWith('VALE ') ||
        u.startsWith('SEGUNDA A') ||
        u.startsWith('BANCO:') ||
        u.startsWith('TIPO DE CONTA') ||
        u.startsWith('AGENCIA') ||
        u.startsWith('CONTA') ||
        u.startsWith('CHAVE PIX') ||
        u.startsWith('BENEFICI') ||
        u.startsWith('CPF ')
      ) {
        continue;
      }

      const empCol = hdr.items.find((i) => normalizeNoAccentUpper(i.str).startsWith('EMPRESA') || normalizeNoAccentUpper(i.str).startsWith('ITINER'));
      const colSpan = empCol ? empCol.x - hdr.items[0].x : 170;
      const xNameLimit = empCol ? (colSpan > 160 ? empCol.x - 36 : empCol.x - 18) : 210;
      const nameTokens = row.items.filter((i) => i.x < xNameLimit);
      const rawName = cleanEmployeeNameSpacing(nameTokens.map((i) => i.str).join(' ')).replace(/^\d+\s+/, '').trim();
      if (!rawName || rawName.length < 3) continue;

      if (!isVrVaTable) {
        // Tabela VT: pega o último valor da linha antes de eventual CPF
        const moneyTokens = row.items.filter(
          (i) => i.x >= xNameLimit && /\d+,\d{2}/.test(i.str) && !/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(i.str)
        );
        if (moneyTokens.length === 0) continue;
        const lastTok = moneyTokens[moneyTokens.length - 1];
        const mVal = lastTok.str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
        if (!mVal) continue;
        const valVt = parseBrCurrency(mVal[1]);
        if (valVt > 0 && comp) {
          blockSum = round2(blockSum + valVt);
          entries.push({
            id: `${fileName}_p${page.pageNumber}_vt_${entries.length}`,
            fileName,
            pageNumber: page.pageNumber,
            layoutType: 'VT_VR_VA_MARBRASIL',
            subSource: 'VT_PRINCIPAL',
            empresa,
            competencia: comp,
            category: 'VT',
            employeeName: rawName,
            cpf: (row.text.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/) || [''])[0],
            amount: valVt,
            observacao: `VT Mar Brasil — ${fileName} p.${page.pageNumber}`,
          });
        }
      } else {
        // Tabela VR / VA: separa estritamente pela coordenada X de cada coluna
        const moneyTokens = row.items.filter((i) => i.x >= xVrMin && /\d+,\d{2}/.test(i.str));
        let vrVal = 0;
        let vaVal = 0;

        for (const tok of moneyTokens) {
          const mVal = tok.str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
          if (!mVal) continue;
          const v = parseBrCurrency(mVal[1]);
          if (v <= 0) continue;
          if (tok.x >= xVaMin) vaVal = round2(vaVal + v);
          else vrVal = round2(vrVal + v);
        }

        if (vrVal > 0 && comp) {
          blockSum = round2(blockSum + vrVal);
          entries.push({
            id: `${fileName}_p${page.pageNumber}_vr_${entries.length}`,
            fileName,
            pageNumber: page.pageNumber,
            layoutType: 'VT_VR_VA_MARBRASIL',
            subSource: 'VR_MARBRASIL',
            empresa,
            competencia: comp,
            category: 'VR',
            employeeName: rawName,
            cpf: '',
            amount: vrVal,
            observacao: `Vale Refeição Mensal — ${fileName} p.${page.pageNumber}`,
          });
        }
        if (vaVal > 0 && comp) {
          blockSum = round2(blockSum + vaVal);
          entries.push({
            id: `${fileName}_p${page.pageNumber}_va_${entries.length}`,
            fileName,
            pageNumber: page.pageNumber,
            layoutType: 'VT_VR_VA_MARBRASIL',
            subSource: 'VA_MARBRASIL',
            empresa,
            competencia: comp,
            category: 'VA_CESTA',
            employeeName: rawName,
            cpf: '',
            amount: vaVal,
            observacao: `Vale Alimentação Mensal — ${fileName} p.${page.pageNumber}`,
          });
        }
      }
    }

    checks.push({
      pageNumber: page.pageNumber,
      layout: 'VT_VR_VA_MARBRASIL',
      competencia: comp,
      expectedTotal: blockExpected,
      extractedTotal: blockSum,
      consistent: blockExpected === undefined || Math.abs(blockSum - blockExpected) <= 0.1,
    });
  }

  return { entries, warnings, checks, detectedTopComp: topComp };
}

// ─── PARSER 5: VT + FLASH FLEXÍVEL DZM (VT_Consolidado_DZM.pdf) ──────────────

function parseDzmVtFlashPage(
  page: PdfPageLayout,
  fileName: string,
  docCompany = 'DZM'
): {
  entries: CltExtractedEntry[];
  warnings: CltBatchWarning[];
  checks: CltPageCheck[];
  isAdditivePage: boolean;
} {
  const entries: CltExtractedEntry[] = [];
  const warnings: CltBatchWarning[] = [];
  const checks: CltPageCheck[] = [];
  const empresa = normalizeDetectedCompany(page.text) || docCompany || 'DZM';
  const competencia = parseMonthYearToken(page.text);
  const pageUpper = normalizeNoAccentUpper(page.text);

  const isDiffPage =
    pageUpper.includes('DIFERENCA DIAS') ||
    pageUpper.includes('QUINTA -') ||
    pageUpper.includes('DIAS 24 E 25') ||
    pageUpper.includes('AJUDA DE CUSTO');

  const tableHeaders = page.rows.filter((r) => normalizeNoAccentUpper(r.text).startsWith('COLABORADOR:'));
  if (tableHeaders.length === 0 || !competencia) {
    return { entries, warnings, checks: [], isAdditivePage: isDiffPage };
  }

  // Quando há tabela de SÁBADO / TOTAL Á PAGAR, ela é a tabela consolidada (evita dupla contagem Seg-Sex + Sábado!)
  const hasSabadoTotalTable = tableHeaders.some((h) => normalizeNoAccentUpper(h.text).includes('TOTAL A PAGAR'));
  const hasAjudaCustoPage = pageUpper.includes('AJUDA DE CUSTO');

  // Caso especial p.23 (Wanderley Maio): tabela 1 tem VT (48,20) e tabela 2 tem apenas Ajuda de Custo (189,00) + soma (237,20)
  const targetHeaders = hasAjudaCustoPage
    ? tableHeaders
    : hasSabadoTotalTable
      ? tableHeaders.filter((h) => normalizeNoAccentUpper(h.text).includes('TOTAL A PAGAR'))
      : tableHeaders;

  // Mapa auxiliar Seg-Sex para páginas onde Excel esqueceu de preencher a célula TOTAL Á PAGAR (ex.: p.18 Felipe)
  const segSexByEmployee = new Map<string, number>();
  if (hasSabadoTotalTable && !hasAjudaCustoPage) {
    const segSexHeaders = tableHeaders.filter((h) => !normalizeNoAccentUpper(h.text).includes('TOTAL A PAGAR'));
    for (const segHdr of segSexHeaders) {
      const segIdx = tableHeaders.indexOf(segHdr);
      const nextY = segIdx + 1 < tableHeaders.length ? tableHeaders[segIdx + 1].y : -Infinity;
      const totalSegCol = segHdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('TOTAL SEG'));
      const xSegMin = totalSegCol ? totalSegCol.x - 15 : 500;
      const secondCol = segHdr.items.find((i) => i.x > segHdr.items[0].x + 20);
      const colSpan = secondCol ? secondCol.x - segHdr.items[0].x : 120;
      const xSegNameLimit = secondCol ? (colSpan > 160 ? secondCol.x - 36 : secondCol.x - 18) : 165;
      for (const row of page.rows) {
        if (row.y >= segHdr.y - 1 || row.y <= nextY) continue;
        if (normalizeNoAccentUpper(row.text).startsWith('TOTAL GERAL')) continue;
        const rName = cleanEmployeeNameSpacing(
          row.items.filter((i) => i.x < xSegNameLimit).map((i) => i.str).join(' ')
        ).replace(/^\d+\s+/, '').trim();
        const toks = row.items.filter((i) => i.x >= xSegMin && /\d+,\d{2}/.test(i.str));
        if (rName && toks.length > 0) {
          const m = toks[toks.length - 1].str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
          if (m) segSexByEmployee.set(normalizeNoAccentUpper(rName), parseBrCurrency(m[1]));
        }
      }
    }
  }

  for (let t = 0; t < targetHeaders.length; t++) {
    const hdr = targetHeaders[t];
    const hdrUpper = normalizeNoAccentUpper(hdr.text);
    const hdrIdxInAll = tableHeaders.indexOf(hdr);
    const nextHdrY = hdrIdxInAll + 1 < tableHeaders.length ? tableHeaders[hdrIdxInAll + 1].y : -Infinity;

    const flashItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('FLASH'));
    const totalPagarItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('TOTAL A PAGAR'));
    const totalSegItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('TOTAL SEG'));
    const totalSabItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('TOTAL SABADO'));
    const valorDiarioItem = hdr.items.find((i) => normalizeNoAccentUpper(i.str).includes('VALOR DIARIO'));

    const rowsInBlock = page.rows.filter((r) => r.y < hdr.y - 1 && r.y > nextHdrY);
    const totalGeralRow = rowsInBlock.find((r) => normalizeNoAccentUpper(r.text).startsWith('TOTAL GERAL'));

    let xFlashMin = flashItem && flashItem !== totalPagarItem && flashItem !== totalSegItem
      ? flashItem.x - 15
      : Infinity;
    let xVtMin = totalPagarItem
      ? totalPagarItem.x - 15
      : totalSegItem
        ? totalSegItem.x - 15
        : valorDiarioItem
          ? valorDiarioItem.x - 10
          : totalSabItem
            ? totalSabItem.x + 25
            : 480;

    // Se "TOTAL Á PAGAR   FLASH FLEXIVEL" veio concatenado no mesmo item, ancora xFlashMin nos tokens R$ do TOTAL GERAL
    if (hdrUpper.includes('FLASH') && totalGeralRow) {
      const rsItems = totalGeralRow.items.filter((i) => i.str.includes('R$'));
      if (rsItems.length >= 2) {
        const lastRs = rsItems[rsItems.length - 1];
        const prevRs = rsItems[rsItems.length - 2];
        if (lastRs.x >= xVtMin + 30) {
          xFlashMin = lastRs.x - 8;
          xVtMin = Math.min(xVtMin, prevRs.x - 5);
        }
      } else if (xFlashMin === Infinity) {
        xFlashMin = xVtMin + 48;
      }
    } else if (hdrUpper.includes('FLASH') && xFlashMin === Infinity) {
      xFlashMin = xVtMin + 48;
    }

    let extractedVt = 0;
    let extractedFlash = 0;
    let expectedVt: number | undefined;

    for (const row of rowsInBlock) {
      const u = normalizeNoAccentUpper(row.text);
      if (u.startsWith('TOTAL GERAL')) {
        const vtTok = row.items.filter((i) => i.x >= xVtMin && i.x < xFlashMin && /\d+,\d{2}/.test(i.str));
        if (vtTok.length > 0) {
          const m = vtTok[vtTok.length - 1].str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
          if (m) expectedVt = parseBrCurrency(m[1]);
        }
        break; // Tudo abaixo de TOTAL GERAL antes do próximo COLABORADOR é rodapé/dados bancários
      }
      if (
        u.startsWith('SABADO') ||
        u.startsWith('SEGUNDA') ||
        u.startsWith('VALE ') ||
        u.startsWith('BANCO') ||
        u.startsWith('TIPO DE CONTA') ||
        u.startsWith('AGENCIA') ||
        u.startsWith('CONTA') ||
        u.startsWith('CHAVE PIX') ||
        u.startsWith('DZM -')
      ) {
        continue;
      }

      // Nome começa no início da linha após índice opcional ("1 ") e antes do x da segunda coluna
      const secondCol = hdr.items.find((i) => i.x > hdr.items[0].x + 20);
      const colSpan = secondCol ? secondCol.x - hdr.items[0].x : 120;
      const xNameLimit = secondCol ? (colSpan > 160 ? secondCol.x - 36 : secondCol.x - 18) : 165;
      const nameTokens = row.items.filter((i) => i.x < xNameLimit);
      let rawName = cleanEmployeeNameSpacing(nameTokens.map((i) => i.str).join(' ')).replace(/^\d+\s+/, '').trim();

      // Para página Ajuda de Custo (p.23 tabela 2), o texto "Ajuda de Custo rémedio" fica em x=316.6
      if (hasAjudaCustoPage && hdrUpper.includes('TOTAL A PAGAR') && u.includes('AJUDA DE CUSTO')) {
        const ajudaTok = row.items.find((i) => i.x >= 520 && i.x < xVtMin && /\d+,\d{2}/.test(i.str));
        const mAjuda = ajudaTok?.str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
        const valAjuda = mAjuda ? parseBrCurrency(mAjuda[1]) : 0;
        const nameClean = cleanEmployeeNameSpacing(
          row.items.filter((i) => i.x < 300).map((i) => i.str).join(' ')
        ).replace(/^\d+\s+/, '').trim();
        if (nameClean && valAjuda > 0) {
          entries.push({
            id: `${fileName}_p${page.pageNumber}_ajuda_${entries.length}`,
            fileName,
            pageNumber: page.pageNumber,
            layoutType: 'VT_FLASH_DZM',
            subSource: 'VT_DIFERENCA',
            empresa,
            competencia,
            category: 'AJUDA_CUSTO',
            employeeName: nameClean,
            cpf: '',
            amount: valAjuda,
            isAdditive: true,
            observacao: `Ajuda de Custo (remédio) — ${fileName} p.${page.pageNumber}`,
          });
        }
        continue;
      }

      if (!rawName || rawName.length < 3) continue;

      const vtTokens = row.items.filter((i) => i.x >= xVtMin && i.x < xFlashMin && /\d+,\d{2}/.test(i.str));
      const flashTokens = row.items.filter((i) => i.x >= xFlashMin && /\d+,\d{2}/.test(i.str));

      let vtVal = 0;
      if (vtTokens.length > 0) {
        const m = vtTokens[vtTokens.length - 1].str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
        vtVal = m ? parseBrCurrency(m[1]) : 0;
      } else if (hasSabadoTotalTable && !hasAjudaCustoPage) {
        // Fallback: se TOTAL Á PAGAR veio em branco na linha, soma Seg-Sex + Total Sábado
        const segVal = segSexByEmployee.get(normalizeNoAccentUpper(rawName)) || 0;
        const sabStart = totalSabItem ? totalSabItem.x - 15 : xVtMin - 65;
        const sabToks = row.items.filter((i) => i.x >= sabStart && i.x < xVtMin && /\d+,\d{2}/.test(i.str));
        const mSab = sabToks.length > 0 ? sabToks[sabToks.length - 1].str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/) : null;
        const sabVal = mSab ? parseBrCurrency(mSab[1]) : 0;
        if (sabVal > 0) {
          vtVal = round2(segVal + sabVal);
        }
      }

      if (vtVal > 0) {
        extractedVt = round2(extractedVt + vtVal);
        entries.push({
          id: `${fileName}_p${page.pageNumber}_vt_${entries.length}`,
          fileName,
          pageNumber: page.pageNumber,
          layoutType: 'VT_FLASH_DZM',
          subSource: isDiffPage ? 'VT_DIFERENCA' : 'VT_PRINCIPAL',
          empresa,
          competencia,
          category: 'VT',
          employeeName: rawName,
          cpf: (row.text.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/) || [''])[0],
          amount: vtVal,
          isAdditive: isDiffPage,
          observacao: `${isDiffPage ? 'Complemento / Diferença VT' : 'Vale Transporte'} — ${fileName} p.${page.pageNumber}`,
        });
      }

      if (flashTokens.length > 0) {
        const m = flashTokens[flashTokens.length - 1].str.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
        const flashVal = m ? parseBrCurrency(m[1]) : 0;
        if (flashVal > 0) {
          extractedFlash = round2(extractedFlash + flashVal);
          entries.push({
            id: `${fileName}_p${page.pageNumber}_flash_${entries.length}`,
            fileName,
            pageNumber: page.pageNumber,
            layoutType: 'VT_FLASH_DZM',
            subSource: 'FLASH_FLEXIVEL',
            empresa,
            competencia,
            category: 'VA_CESTA',
            employeeName: rawName,
            cpf: (row.text.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/) || [''])[0],
            amount: flashVal,
            observacao: `Flash Flexível — ${fileName} p.${page.pageNumber}`,
          });
        }
      }
    }

    const totalSum = round2(extractedVt + extractedFlash);
    const consistent = expectedVt === undefined || Math.abs(extractedVt - expectedVt) <= 0.1;
    if (!consistent) {
      warnings.push(
        makeWarning({
          type: 'TOTAL_MISMATCH',
          severity: 'warning',
          fileName,
          pageNumber: page.pageNumber,
          competencia,
          empresa,
          message: `Soma VT da página ${page.pageNumber} (${extractedVt.toFixed(2)}) diverge do TOTAL GERAL (${expectedVt?.toFixed(2)}).`,
        })
      );
    }

    checks.push({
      pageNumber: page.pageNumber,
      layout: 'VT_FLASH_DZM',
      competencia,
      expectedTotal: expectedVt,
      extractedTotal: totalSum,
      consistent,
    });
  }

  return { entries, warnings, checks, isAdditivePage: isDiffPage };
}

/**
 * Orquestrador determinístico por documento PDF (multi-página e multi-competência).
 * Detecta duplicidades entre páginas (ex.: Deuzelina Jul/26 p.16 vs p.20) antes de consolidar.
 */
export function parseCltPdfPages(
  pages: PdfPageLayout[],
  fileName: string,
  fileHash = ''
): CltParsedFileResult {
  const layoutsSet = new Set<CltLayoutType>();
  const compsSet = new Set<string>();
  const rawEntries: CltExtractedEntry[] = [];
  const ignoredItems: CltIgnoredItem[] = [];
  const warnings: CltBatchWarning[] = [];
  const pageChecks: CltPageCheck[] = [];

  const docDefaultCompany =
    normalizeDetectedCompany(fileName) ||
    normalizeDetectedCompany(pages.map((p) => p.text.slice(0, 400)).join(' ')) ||
    '';

  const pageLayouts = pages.map((p) => {
    let layout = detectPageLayout(p);
    if (docDefaultCompany === 'MarBR' && layout === 'VT_FLASH_DZM') {
      layout = 'VT_VR_VA_MARBRASIL';
    }
    return { page: p, layout };
  });

  // Páginas Domínio são processadas em sequência contínua para preservar empresa/competência em multipáginas
  const dominioPages = pageLayouts.filter((pl) => pl.layout === 'DOMINIO_EXTRATO').map((pl) => pl.page);
  if (dominioPages.length > 0) {
    layoutsSet.add('DOMINIO_EXTRATO');
    const domRes = parseDominioPages(dominioPages, fileName);
    rawEntries.push(...domRes.entries);
    ignoredItems.push(...domRes.ignoredItems);
    warnings.push(...domRes.warnings);
    pageChecks.push(...domRes.checks);
  }

  let marBrFallbackComp = '';
  for (const { page, layout } of pageLayouts) {
    if (layout === 'DOMINIO_EXTRATO') continue;
    layoutsSet.add(layout);

    if (layout === 'VA_MATRIZ_MENSAL') {
      const res = parseVaMatrizPage(page, fileName);
      rawEntries.push(...res.entries);
      warnings.push(...res.warnings);
      pageChecks.push(...res.checks);
    } else if (layout === 'BONIFICACAO_NIVEIS') {
      const res = parseBonificacaoPage(page, fileName);
      rawEntries.push(...res.entries);
      warnings.push(...res.warnings);
      pageChecks.push(...res.checks);
    } else if (layout === 'VT_VR_VA_MARBRASIL') {
      const res = parseMarBrasilBenefitsPage(page, fileName, marBrFallbackComp, docDefaultCompany || 'MarBR');
      if (res.detectedTopComp) marBrFallbackComp = res.detectedTopComp;
      rawEntries.push(...res.entries);
      warnings.push(...res.warnings);
      pageChecks.push(...res.checks);
    } else if (layout === 'VT_FLASH_DZM') {
      const res = parseDzmVtFlashPage(page, fileName, docDefaultCompany || 'DZM');
      rawEntries.push(...res.entries);
      warnings.push(...res.warnings);
      pageChecks.push(...res.checks);
    } else if (page.text.trim().length > 40) {
      warnings.push(
        makeWarning({
          type: 'UNPARSED_PAGE',
          severity: 'warning',
          fileName,
          pageNumber: page.pageNumber,
          competencia: extractCompetenciaFromText(page.text),
          empresa: normalizeDetectedCompany(page.text),
          message: `Página ${page.pageNumber} de ${fileName} não corresponde a nenhum layout CLT conhecido.`,
        })
      );
    }
  }

  // Deduplicação intra-arquivo para páginas principais repetidas (ex.: Deuzelina Jul/26 p.16 e p.20)
  const seenNonAdditive = new Map<string, CltExtractedEntry>();
  const dedupedEntries: CltExtractedEntry[] = [];

  for (const entry of rawEntries) {
    if (entry.competencia) compsSet.add(entry.competencia);

    if (entry.isAdditive) {
      dedupedEntries.push(entry);
      continue;
    }

    const normEmp = normalizeNoAccentUpper(entry.employeeName);
    const dedupKey = `${entry.empresa}__${entry.competencia}__${entry.category}__${entry.subSource}__${normEmp}`;
    const existing = seenNonAdditive.get(dedupKey);

    if (existing && existing.pageNumber !== entry.pageNumber && Math.abs(existing.amount - entry.amount) <= 0.01) {
      warnings.push(
        makeWarning({
          type: 'DUPLICATE_PAGE',
          severity: 'warning',
          fileName,
          pageNumber: entry.pageNumber,
          competencia: entry.competencia,
          empresa: entry.empresa,
          employeeName: entry.employeeName,
          message: `Possível página duplicada detectada para ${entry.employeeName} em ${entry.competencia.slice(0, 7)} (${entry.category}: R$ ${entry.amount.toFixed(2)} nas págs. ${existing.pageNumber} e ${entry.pageNumber}). Mantida apenas 1 ocorrência para evitar soma dupla.`,
        })
      );
      continue;
    }

    if (!existing) {
      seenNonAdditive.set(dedupKey, entry);
      dedupedEntries.push(entry);
    } else {
      // Páginas distintas na mesma competência e valores distintos (ex.: VT diferente por contrato) -> mantém para auditoria
      dedupedEntries.push(entry);
    }
  }

  return {
    fileName,
    fileHash,
    numPages: pages.length,
    detectedLayouts: Array.from(layoutsSet),
    competencias: Array.from(compsSet).sort(),
    entries: dedupedEntries,
    ignoredItems,
    warnings,
    pageChecks,
  };
}
