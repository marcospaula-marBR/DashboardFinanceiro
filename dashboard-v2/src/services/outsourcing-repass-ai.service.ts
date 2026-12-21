import type {
  AiRepassWarningCode,
  AnalyzedAiRepassItem,
  RawAiRepassCandidate,
  RepassLine,
} from '@/types/outsourcing';

export type { AiRepassWarningCode, AnalyzedAiRepassItem, RawAiRepassCandidate };

export const OUTSOURCING_BANK_OPTIONS = [
  'Itaú',
  'Bradesco',
  'Banco do Brasil',
  'Santander',
  'Inter',
  'BTG Pactual',
  'Caixa Econômica',
  'Omie.Cash',
  'Pix / Caixinha',
  'Outro',
] as const;

export type OutsourcingBankOption = (typeof OUTSOURCING_BANK_OPTIONS)[number];

const BANK_MATCH_RULES: Array<{ canonical: OutsourcingBankOption; patterns: RegExp[] }> = [
  { canonical: 'Omie.Cash', patterns: [/\bomie[\s._-]*cash\b/i, /\bomie\b/i] },
  { canonical: 'BTG Pactual', patterns: [/\bbtg\b/i, /\bpactual\b/i] },
  { canonical: 'Banco do Brasil', patterns: [/\bbanco\s+do\s+brasil\b/i, /\bb\.?\s*brasil\b/i, /\bbb\b/i] },
  { canonical: 'Caixa Econômica', patterns: [/\bcaixa\s+econ/i, /\bcaixa\b/i, /\bcef\b/i] },
  { canonical: 'Itaú', patterns: [/\bitau\b/i, /\bunibanco\b/i] },
  { canonical: 'Bradesco', patterns: [/\bbradesco\b/i] },
  { canonical: 'Santander', patterns: [/\bsantander\b/i] },
  { canonical: 'Inter', patterns: [/\bbanco\s+inter\b/i, /\binter\b/i] },
  { canonical: 'Pix / Caixinha', patterns: [/\bpix\b/i, /\bcaixinha\b/i, /\bdinheiro\b/i, /\bespecie\b/i] },
  { canonical: 'Outro', patterns: [/^outros?$/i] },
];

function stripAccents(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Converte um valor monetário livre (número ou string BR/US, incluindo saídas negativas
 * ou entre parênteses) em número positivo arredondado em 2 casas decimais.
 */
export function normalizeRepassAmount(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return 0;
    return Number(Math.abs(raw).toFixed(2));
  }

  let s = String(raw).trim();
  if (!s) return 0;

  // Remove símbolo de moeda, parênteses de valor negativo e espaços
  s = s.replace(/R\$\s*/gi, '').replace(/[()]/g, '').replace(/\s+/g, '');
  if (!s || s === '-' || s === '+') return 0;

  // Mantém apenas dígitos, ponto, vírgula e sinal
  s = s.replace(/[^\d.,+-]/g, '');
  if (!s) return 0;

  // Trata sinal no início ou fim (ex.: "1.500,00-" ou "-1.500,00")
  s = s.replace(/[+-]/g, '');
  if (!s) return 0;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // Formato BR: 1.234,56
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato US: 1,234.56
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Formato BR simples: 1234,56 ou separador de milhar improvável 1,234
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      s = `${parts[0]}.${parts[1]}`;
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1) {
      s = parts.join('');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = s.split('.');
    // Múltiplos pontos são sempre separadores de milhar (ex.: 1.234.567)
    if (parts.length > 2) {
      s = parts.join('');
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1) {
      // Ex.: 15.000 -> 15000 (milhar sem centavos)
      s = parts.join('');
    }
  }

  const parsed = Number.parseFloat(s);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Number(Math.abs(parsed).toFixed(2));
}

/**
 * Normaliza datas em formatos comuns (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY e DD/MM).
 * Importante: NUNCA gera alerta nem rejeição para datas fora do mês da competência.
 */
export function normalizeRepassDate(
  raw: unknown,
  options?: { competencia?: string; fallbackDate?: string }
): { date: string; wasMissing: boolean } {
  const fallback =
    options?.fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fallbackDate)
      ? options.fallbackDate
      : getTodayIso();

  const compMatch = String(options?.competencia || '').trim().match(/^(\d{4})-(\d{2})/);
  const defaultYear = compMatch ? Number(compMatch[1]) : Number(fallback.slice(0, 4));

  if (raw === null || raw === undefined) {
    return { date: fallback, wasMissing: true };
  }

  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { date: fallback, wasMissing: true };
  }

  // ISO: YYYY-MM-DD (ou timestamp ISO YYYY-MM-DDT...)
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (isValidCalendarDate(year, month, day)) {
      return { date: formatIsoDate(year, month, day), wasMissing: false };
    }
  }

  // BR completo: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY ou DD/MM/YY
  const brFullMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (brFullMatch) {
    const day = Number(brFullMatch[1]);
    const month = Number(brFullMatch[2]);
    const rawYear = Number(brFullMatch[3]);
    const year = brFullMatch[3].length === 2 ? 2000 + rawYear : rawYear;
    if (isValidCalendarDate(year, month, day)) {
      return { date: formatIsoDate(year, month, day), wasMissing: false };
    }
  }

  // BR curto: DD/MM ou DD-MM
  const brShortMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (brShortMatch) {
    const day = Number(brShortMatch[1]);
    const month = Number(brShortMatch[2]);
    if (isValidCalendarDate(defaultYear, month, day)) {
      return { date: formatIsoDate(defaultYear, month, day), wasMissing: false };
    }
  }

  return { date: fallback, wasMissing: true };
}

function matchBankCanonical(text: string): OutsourcingBankOption | null {
  const norm = stripAccents(text).toLowerCase();
  if (!norm) return null;

  for (const rule of BANK_MATCH_RULES) {
    if (rule.patterns.some((re) => re.test(norm))) {
      return rule.canonical;
    }
  }
  return null;
}

/**
 * Mapeia o nome livre de banco/conta para a lista oficial OUTSOURCING_BANK_OPTIONS.
 */
export function normalizeBankName(
  rawBank: unknown,
  notes?: string
): { bank: string; warning?: 'bank_missing' | 'bank_mapped_other'; originalBank?: string } {
  const trimmedBank = typeof rawBank === 'string' ? rawBank.trim() : '';

  if (trimmedBank) {
    const matched = matchBankCanonical(trimmedBank);
    if (matched) {
      return { bank: matched };
    }
    return {
      bank: 'Outro',
      warning: 'bank_mapped_other',
      originalBank: trimmedBank,
    };
  }

  // Banco vazio: tenta inferir pelas observações (sem marcar bank_mapped_other)
  if (notes && notes.trim()) {
    const inferred = matchBankCanonical(notes);
    if (inferred && inferred !== 'Outro') {
      return { bank: inferred };
    }
  }

  return { bank: 'Omie.Cash', warning: 'bank_missing' };
}

/** Assinatura determinística para detecção de possíveis repasses duplicados (data + valor). */
export function buildRepassDuplicateKey(date: string, amount: number): string {
  return `${String(date || '').trim()}|${Number(amount || 0).toFixed(2)}`;
}

function normalizeConfidence(raw: unknown): 'high' | 'medium' | 'low' {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  return 'medium';
}

/**
 * Higieniza e analisa os candidatos retornados pela IA contra os repasses já cadastrados.
 * Não alerta nem descarta itens com data fora do mês da competência.
 */
export function sanitizeAndAnalyzeAiRepasses(
  rawItems: RawAiRepassCandidate[],
  existingRepassLines: RepassLine[],
  options?: { competencia?: string; fallbackDate?: string }
): AnalyzedAiRepassItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

  const existingKeys = new Set<string>();
  for (const line of existingRepassLines || []) {
    const amt = Number(line?.amount) || 0;
    const dt = String(line?.date || '').trim();
    if (amt > 0 && /^\d{4}-\d{2}-\d{2}$/.test(dt)) {
      existingKeys.add(buildRepassDuplicateKey(dt, amt));
    }
  }

  const seenBatchKeys = new Set<string>();
  const analyzed: AnalyzedAiRepassItem[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const candidate = rawItems[i];
    if (!candidate || typeof candidate !== 'object') continue;

    const amount = normalizeRepassAmount(candidate.amount);
    const { date, wasMissing: dateWasMissing } = normalizeRepassDate(candidate.date, options);
    const rawNotes = typeof candidate.notes === 'string' ? candidate.notes.trim() : '';
    const bankResult = normalizeBankName(candidate.bank, rawNotes);

    let notes = rawNotes;
    if (bankResult.warning === 'bank_mapped_other' && bankResult.originalBank) {
      const normNotes = stripAccents(notes).toLowerCase();
      const normOrig = stripAccents(bankResult.originalBank).toLowerCase();
      if (!normNotes.includes(normOrig)) {
        notes = notes
          ? `${notes} (Banco: ${bankResult.originalBank})`
          : `Banco: ${bankResult.originalBank}`;
      }
    }

    const warnings: AiRepassWarningCode[] = [];
    if (amount <= 0) warnings.push('amount_zero_or_invalid');
    if (dateWasMissing) warnings.push('date_missing');
    if (bankResult.warning) warnings.push(bankResult.warning);

    const key = buildRepassDuplicateKey(date, amount);
    const isDuplicateOfExisting = amount > 0 && !dateWasMissing && existingKeys.has(key);
    const isDuplicateInBatch = amount > 0 && !dateWasMissing && seenBatchKeys.has(key);

    if (isDuplicateOfExisting) warnings.push('possible_duplicate_existing');
    if (isDuplicateInBatch) warnings.push('possible_duplicate_batch');
    if (amount > 0 && !dateWasMissing) seenBatchKeys.add(key);

    const selected = amount > 0 && !isDuplicateOfExisting;

    analyzed.push({
      tempId: `ai-rep-${i + 1}-${date}-${amount.toFixed(2)}`,
      date,
      bank: bankResult.bank,
      amount,
      notes,
      selected,
      confidence: normalizeConfidence(candidate.confidence),
      warnings,
      isDuplicateOfExisting,
      isDuplicateInBatch,
      originalBank: bankResult.originalBank,
      sourceLabel: typeof candidate.sourceLabel === 'string' ? candidate.sourceLabel.trim() || undefined : undefined,
    });
  }

  return analyzed;
}

/**
 * Mescla os repasses importados na lista atual da competência.
 * Em modo 'append', remove automaticamente o único placeholder vazio (R$ 0,00 sem notas).
 */
export function mergeImportedRepasses(params: {
  existing: RepassLine[];
  imported: Array<Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'>>;
  mode: 'append' | 'replace';
}): {
  merged: RepassLine[];
  addedCount: number;
  replacedCount: number;
  removedEmptyPlaceholder: boolean;
} {
  const existing = Array.isArray(params.existing) ? params.existing : [];
  const imported = Array.isArray(params.imported) ? params.imported : [];
  const baseTs = Date.now();

  const newLines: RepassLine[] = imported.map((item, idx) => ({
    id: `rep-ai-${baseTs}-${idx}`,
    date: item.date,
    bank: item.bank,
    amount: Number(Number(item.amount || 0).toFixed(2)),
    notes: String(item.notes || '').trim(),
  }));

  if (params.mode === 'replace') {
    return {
      merged: newLines,
      addedCount: newLines.length,
      replacedCount: existing.length,
      removedEmptyPlaceholder: false,
    };
  }

  const isSingleEmptyPlaceholder =
    existing.length === 1 &&
    (Number(existing[0]?.amount) || 0) === 0 &&
    !String(existing[0]?.notes || '').trim();

  if (isSingleEmptyPlaceholder && newLines.length > 0) {
    return {
      merged: newLines,
      addedCount: newLines.length,
      replacedCount: 0,
      removedEmptyPlaceholder: true,
    };
  }

  return {
    merged: [...existing, ...newLines],
    addedCount: newLines.length,
    replacedCount: 0,
    removedEmptyPlaceholder: false,
  };
}

/** Calcula o impacto financeiro projetado no Saldo Remanescente antes de aplicar os repasses. */
export function computeRepassPreviewImpact(params: {
  totalApuradoBruto: number;
  existingRepassLines: RepassLine[];
  selectedItems: Array<{ amount: number }>;
  mode: 'append' | 'replace';
}): {
  currentTotalRepassado: number;
  importedTotal: number;
  projectedTotalRepassado: number;
  currentSaldo: number;
  projectedSaldo: number;
} {
  const totalApurado = Number(params.totalApuradoBruto) || 0;
  const currentTotalRepassado = (params.existingRepassLines || []).reduce(
    (acc, line) => acc + (Number(line?.amount) || 0),
    0
  );
  const importedTotal = (params.selectedItems || []).reduce(
    (acc, item) => acc + (Number(item?.amount) || 0),
    0
  );
  const projectedTotalRepassado =
    params.mode === 'replace' ? importedTotal : currentTotalRepassado + importedTotal;

  return {
    currentTotalRepassado: Number(currentTotalRepassado.toFixed(2)),
    importedTotal: Number(importedTotal.toFixed(2)),
    projectedTotalRepassado: Number(projectedTotalRepassado.toFixed(2)),
    currentSaldo: Number((totalApurado - currentTotalRepassado).toFixed(2)),
    projectedSaldo: Number((totalApurado - projectedTotalRepassado).toFixed(2)),
  };
}

export function formatAiWarningLabel(code: AiRepassWarningCode): string {
  switch (code) {
    case 'possible_duplicate_existing':
      return 'Possível duplicidade (já lançado)';
    case 'possible_duplicate_batch':
      return 'Repetido na lista';
    case 'bank_missing':
      return 'Banco não informado (revisar)';
    case 'bank_mapped_other':
      return 'Banco mapeado p/ Outro';
    case 'date_missing':
      return 'Data ausente (revisar)';
    case 'amount_zero_or_invalid':
      return 'Valor zerado ou inválido';
  }
}
