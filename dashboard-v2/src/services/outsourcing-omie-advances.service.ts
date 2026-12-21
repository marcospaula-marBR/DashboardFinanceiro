import type {
  OmieAdvanceCandidate,
  OmieAdvanceMatchMode,
  OmieAdvanceOptimizationResult,
  RepassLine,
} from '@/types/outsourcing';
import { normalizeBankName } from '@/services/outsourcing-repass-ai.service';
import { formatIsoDateToOmieBr } from '@/services/outsourcing-omie-payable.service';

export const OMIE_ADVANCE_CATEGORY_CODE = '2.01.84';
export const OMIE_ADVANCE_CATEGORY_NAME = 'Antecipações - DZM';
export const OMIE_TARGET_OUTSOURCING_CATEGORY_CODE = '2.01.97';
export const OMIE_TARGET_OUTSOURCING_CATEGORY_NAME = 'Terceirização de Mão de Obra';

const MARBRASIL_ACCOUNT_TO_BANK: Record<number, string> = {
  7654276943: 'Omie.Cash',
  7662742215: 'Itaú',
  7845157479: 'Itaú',
  7845165094: 'Itaú',
  7662736722: 'Bradesco',
  7845159602: 'Bradesco',
  7845166213: 'Bradesco',
  7662738731: 'Banco do Brasil',
  7845161677: 'Banco do Brasil',
  7654276902: 'Pix / Caixinha',
};

const KNOWN_ACCOUNT_LABELS: Record<number, string> = {
  7654276943: 'Omie.CASH',
  7662742215: 'Itaú Unibanco',
  7662736722: 'Bradesco',
  7662738731: 'Banco do Brasil',
  7662747917: 'Sicredi',
  7662737142: 'PagBank',
  7654276902: 'Caixinha',
  7854729147: 'Terceirização DZM',
  7854722119: 'Créditos - DZM',
};

function getTodayIsoLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addDaysIsoUtc(isoDate: string, days: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function diffDaysUtc(isoA: string, isoB: string): number {
  const a = isoA.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const b = isoB.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!a || !b) return 9999;
  const tA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const tB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round(Math.abs(tA - tB) / 86400000);
}

function formatMoneyBr(value: number): string {
  return (Number(value) || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getCompetenceEndIso(competencia: string): string {
  const m = String(competencia || '').trim().match(/^(\d{4})-(\d{2})/);
  if (!m) return getTodayIsoLocal();
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * Converte data DD/MM/YYYY ou YYYY-MM-DD para ISO YYYY-MM-DD de forma timezone-safe.
 */
export function parseOmieBrDateToIso(rawDate: unknown): string | null {
  if (rawDate === null || rawDate === undefined) return null;
  const s = String(rawDate).trim();
  if (!s) return null;

  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const test = new Date(Date.UTC(y, m - 1, d));
    if (test.getUTCFullYear() === y && test.getUTCMonth() === m - 1 && test.getUTCDate() === d) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
    return null;
  }

  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const d = Number(brMatch[1]);
    const m = Number(brMatch[2]);
    const y = Number(brMatch[3]);
    const test = new Date(Date.UTC(y, m - 1, d));
    if (test.getUTCFullYear() === y && test.getUTCMonth() === m - 1 && test.getUTCDate() === d) {
      return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
    }
    return null;
  }

  return null;
}

/**
 * Janela padrão: 1º dia da competência até max(último dia da competência + 45 dias, hoje).
 */
export function buildDefaultAdvanceDateWindow(
  competencia: string,
  todayIso?: string
): { startDate: string; endDate: string } {
  const cleanComp = String(competencia || '').trim().slice(0, 7);
  const effectiveToday = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? todayIso : getTodayIsoLocal();

  if (!/^\d{4}-\d{2}$/.test(cleanComp)) {
    return {
      startDate: addDaysIsoUtc(effectiveToday, -45),
      endDate: effectiveToday,
    };
  }

  const startDate = `${cleanComp}-01`;
  const compPlus45 = addDaysIsoUtc(getCompetenceEndIso(cleanComp), 45);
  const endDate = compPlus45 >= effectiveToday ? compPlus45 : effectiveToday;

  return { startDate, endDate };
}

/**
 * Mapeia conta corrente do Omie (Mar Brasil) para uma opção válida de Banco em Repasses Efetuados.
 */
export function mapOmieAccountToRepassBank(
  nCodCC: number | null | undefined,
  accountDescription?: string
): { bank: string; originalAccountLabel?: string } {
  const idNum = nCodCC !== null && nCodCC !== undefined ? Number(nCodCC) : 0;
  if (idNum && MARBRASIL_ACCOUNT_TO_BANK[idNum]) {
    return { bank: MARBRASIL_ACCOUNT_TO_BANK[idNum] };
  }

  const fallbackDesc = (accountDescription || (idNum ? KNOWN_ACCOUNT_LABELS[idNum] : '') || '').trim();
  if (fallbackDesc) {
    const normalized = normalizeBankName(fallbackDesc);
    if (normalized.bank === 'Outro') {
      return { bank: 'Outro', originalAccountLabel: fallbackDesc };
    }
    return { bank: normalized.bank };
  }

  return { bank: 'Omie.Cash' };
}

/** Extrai o número do título Omie de observações no formato `[Omie #123456]` ou `Omie #123456`. */
export function extractOmieTitleIdFromNotes(notes: unknown): number | null {
  const s = String(notes ?? '');
  const m = s.match(/Omie\s*#\s*(\d{4,})/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Constrói índices para detectar títulos já lançados nesta ou em outras competências. */
export function buildUsedOmieLookup(
  repassesByCompetencia: Array<{ competencia: string; repassLines: RepassLine[] }>
): {
  usedByTitleId: Map<number, string>;
  usedByDateAmount: Map<string, string>;
} {
  const usedByTitleId = new Map<number, string>();
  const usedByDateAmount = new Map<string, string>();

  for (const group of repassesByCompetencia || []) {
    const cleanComp = String(group?.competencia || '').slice(0, 7);
    if (!cleanComp) continue;
    for (const line of group?.repassLines || []) {
      const amount = Number(line?.amount) || 0;
      const date = String(line?.date || '').trim();
      const titleId = extractOmieTitleIdFromNotes(line?.notes);
      if (titleId && !usedByTitleId.has(titleId)) {
        usedByTitleId.set(titleId, cleanComp);
      }
      if (amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
        const key = `${date}|${amount.toFixed(2)}`;
        if (!usedByDateAmount.has(key)) {
          usedByDateAmount.set(key, cleanComp);
        }
      }
    }
  }

  return { usedByTitleId, usedByDateAmount };
}

interface IndexedCandidate {
  id: number;
  cents: number;
  distDays: number;
  date: string;
}

interface SubsetState {
  sum: number;
  mask: number;
  dist: number;
  count: number;
}

function buildSubsets(items: IndexedCandidate[]): SubsetState[] {
  const result: SubsetState[] = [{ sum: 0, mask: 0, dist: 0, count: 0 }];
  for (let i = 0; i < items.length; i++) {
    const bit = 1 << i;
    const len = result.length;
    for (let j = 0; j < len; j++) {
      const prev = result[j];
      result.push({
        sum: prev.sum + items[i].cents,
        mask: prev.mask | bit,
        dist: prev.dist + items[i].distDays,
        count: prev.count + 1,
      });
    }
  }
  return result;
}

function isBetterCandidate(
  sum: number,
  dist: number,
  count: number,
  bestSum: number,
  bestDist: number,
  bestCount: number,
  target: number,
  mode: OmieAdvanceMatchMode
): boolean {
  if (mode === 'lte_target') {
    if (sum > target) return false;
    if (bestSum < 0 || bestSum > target) return true;
    if (sum !== bestSum) return sum > bestSum;
  } else {
    const diff = Math.abs(sum - target);
    const bestDiff = bestSum < 0 ? Infinity : Math.abs(bestSum - target);
    if (diff !== bestDiff) return diff < bestDiff;
    const curLte = sum <= target;
    const bestLte = bestSum <= target;
    if (curLte !== bestLte) return curLte;
  }

  if (dist !== bestDist) return dist < bestDist;
  return count < bestCount;
}

function runMeetInTheMiddle(
  pool: IndexedCandidate[],
  targetCents: number,
  mode: OmieAdvanceMatchMode
): { ids: number[]; sum: number; dist: number; count: number } {
  const mid = Math.floor(pool.length / 2);
  const leftItems = pool.slice(0, mid);
  const rightItems = pool.slice(mid);

  const leftSubsets = buildSubsets(leftItems);
  const rightSubsets = buildSubsets(rightItems);

  // Ordena direita por sum asc, dist asc, count asc
  rightSubsets.sort((a, b) => (a.sum - b.sum) || (a.dist - b.dist) || (a.count - b.count));

  let bestSum = -1;
  let bestDist = Infinity;
  let bestCount = Infinity;
  let bestLeftMask = 0;
  let bestRightMask = 0;

  const tryPair = (left: SubsetState, right: SubsetState) => {
    const sum = left.sum + right.sum;
    const dist = left.dist + right.dist;
    const count = left.count + right.count;
    if (isBetterCandidate(sum, dist, count, bestSum, bestDist, bestCount, targetCents, mode)) {
      bestSum = sum;
      bestDist = dist;
      bestCount = count;
      bestLeftMask = left.mask;
      bestRightMask = right.mask;
    }
  };

  for (let i = 0; i < leftSubsets.length; i++) {
    const left = leftSubsets[i];
    if (mode === 'lte_target' && left.sum > targetCents) continue;

    const needed = targetCents - left.sum;
    // Busca binária: menor índice com rightSubsets[idx].sum >= needed
    let lo = 0;
    let hi = rightSubsets.length;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (rightSubsets[m].sum < needed) lo = m + 1;
      else hi = m;
    }

    if (mode === 'lte_target') {
      if (lo < rightSubsets.length && rightSubsets[lo].sum === needed) {
        tryPair(left, rightSubsets[lo]);
      } else if (lo > 0) {
        // Pega o primeiro da mesma soma máxima (melhor dist/count)
        const targetRightSum = rightSubsets[lo - 1].sum;
        let k = lo - 1;
        while (k > 0 && rightSubsets[k - 1].sum === targetRightSum) k--;
        tryPair(left, rightSubsets[k]);
      }
    } else {
      if (lo < rightSubsets.length) {
        tryPair(left, rightSubsets[lo]);
      }
      if (lo > 0) {
        const targetRightSum = rightSubsets[lo - 1].sum;
        let k = lo - 1;
        while (k > 0 && rightSubsets[k - 1].sum === targetRightSum) k--;
        tryPair(left, rightSubsets[k]);
      }
    }
  }

  const ids: number[] = [];
  for (let i = 0; i < leftItems.length; i++) {
    if (bestLeftMask & (1 << i)) ids.push(leftItems[i].id);
  }
  for (let i = 0; i < rightItems.length; i++) {
    if (bestRightMask & (1 << i)) ids.push(rightItems[i].id);
  }

  return { ids, sum: bestSum < 0 ? 0 : bestSum, dist: bestDist, count: bestCount };
}

function runGreedyHeuristic(
  items: IndexedCandidate[],
  targetCents: number,
  mode: OmieAdvanceMatchMode
): { ids: number[]; sum: number; dist: number; count: number } {
  const orderings: IndexedCandidate[][] = [
    [...items].sort((a, b) => b.cents - a.cents || a.distDays - b.distDays),
    [...items].sort((a, b) => a.distDays - b.distDays || b.cents - a.cents),
    [...items].sort((a, b) => a.cents - b.cents || a.distDays - b.distDays),
  ];

  let best = { ids: [] as number[], sum: 0, dist: 0, count: 0 };

  for (const ordered of orderings) {
    let curSum = 0;
    let curDist = 0;
    let curCount = 0;
    const curIds: number[] = [];

    for (const item of ordered) {
      if (mode === 'lte_target') {
        if (curSum + item.cents <= targetCents) {
          curSum += item.cents;
          curDist += item.distDays;
          curCount += 1;
          curIds.push(item.id);
        }
      } else {
        const beforeDiff = Math.abs(curSum - targetCents);
        const afterDiff = Math.abs(curSum + item.cents - targetCents);
        if (afterDiff < beforeDiff || (afterDiff === beforeDiff && curSum + item.cents <= targetCents)) {
          curSum += item.cents;
          curDist += item.distDays;
          curCount += 1;
          curIds.push(item.id);
        }
      }
    }

    if (
      isBetterCandidate(
        curSum,
        curDist,
        curCount,
        best.count === 0 ? -1 : best.sum,
        best.dist,
        best.count,
        targetCents,
        mode
      )
    ) {
      best = { ids: curIds, sum: curSum, dist: curDist, count: curCount };
    }
  }

  return best;
}

/**
 * Encontra de forma 100% determinística (em centavos inteiros) a combinação de
 * Antecipações DZM pagas mais próxima do Saldo Remanescente.
 */
export function findOptimalAdvanceCombination(params: {
  candidates: OmieAdvanceCandidate[];
  targetAmount: number;
  mode: OmieAdvanceMatchMode;
  competencia: string;
}): OmieAdvanceOptimizationResult {
  const targetAmount = Number((Number(params.targetAmount) || 0).toFixed(2));
  const targetCents = Math.round(targetAmount * 100);
  const mode: OmieAdvanceMatchMode = params.mode === 'closest_abs' ? 'closest_abs' : 'lte_target';

  if (targetCents <= 0) {
    return {
      selectedIds: [],
      selectedSum: 0,
      targetAmount,
      remainingAfterSelection: targetAmount,
      coveragePct: 0,
      isExactMatch: false,
      mode,
      explanation: 'Não há saldo devedor pendente para conciliar.',
    };
  }

  const refDate = getCompetenceEndIso(params.competencia);
  const eligible: IndexedCandidate[] = (params.candidates || [])
    .filter(
      c =>
        !c.usedInCompetencia &&
        c.inDateWindow &&
        Number(c.amount) > 0 &&
        String(c.status || '').toUpperCase() === 'PAGO'
    )
    .map(c => ({
      id: c.nCodTitulo,
      cents: Math.round(Number(c.amount) * 100),
      distDays: diffDaysUtc(c.date, refDate),
      date: c.date,
    }));

  if (eligible.length === 0) {
    return {
      selectedIds: [],
      selectedSum: 0,
      targetAmount,
      remainingAfterSelection: targetAmount,
      coveragePct: 0,
      isExactMatch: false,
      mode,
      explanation: 'Nenhuma Antecipação DZM paga disponível na janela de datas selecionada.',
    };
  }

  const totalEligibleCents = eligible.reduce((acc, c) => acc + c.cents, 0);
  let bestIds: number[] = [];
  let bestSumCents = 0;

  if (totalEligibleCents <= targetCents) {
    bestIds = eligible.map(c => c.id);
    bestSumCents = totalEligibleCents;
  } else if (eligible.length <= 24) {
    const mitm = runMeetInTheMiddle(eligible, targetCents, mode);
    bestIds = mitm.ids;
    bestSumCents = mitm.sum;
  } else {
    const filteredForMitm = [...eligible]
      .sort((a, b) => {
        const aFit = mode === 'lte_target' ? (a.cents <= targetCents ? 0 : 1) : 0;
        const bFit = mode === 'lte_target' ? (b.cents <= targetCents ? 0 : 1) : 0;
        if (aFit !== bFit) return aFit - bFit;
        return a.distDays - b.distDays || b.cents - a.cents;
      })
      .slice(0, 24);
    const mitm = runMeetInTheMiddle(filteredForMitm, targetCents, mode);
    const greedy = runGreedyHeuristic(eligible, targetCents, mode);

    if (
      isBetterCandidate(
        greedy.sum,
        greedy.dist,
        greedy.count,
        mitm.count === 0 ? -1 : mitm.sum,
        mitm.dist,
        mitm.count,
        targetCents,
        mode
      )
    ) {
      bestIds = greedy.ids;
      bestSumCents = greedy.sum;
    } else {
      bestIds = mitm.ids;
      bestSumCents = mitm.sum;
    }
  }

  // Ordena IDs selecionados cronologicamente
  const byIdDate = new Map(eligible.map(e => [e.id, e.date]));
  bestIds.sort((a, b) => (byIdDate.get(a) || '').localeCompare(byIdDate.get(b) || '') || a - b);

  const selectedSum = Number((bestSumCents / 100).toFixed(2));
  const remainingAfterSelection = Number((targetAmount - selectedSum).toFixed(2));
  const coveragePct = targetAmount > 0 ? Number(((selectedSum / targetAmount) * 100).toFixed(1)) : 0;
  const isExactMatch = Math.abs(targetCents - bestSumCents) === 0;

  let explanation = '';
  if (bestIds.length === 0) {
    explanation =
      mode === 'lte_target'
        ? 'Nenhum lançamento individual coube abaixo do saldo remanescente. Experimente o modo "Mais próximo (±)".'
        : 'Nenhuma combinação selecionada.';
  } else if (isExactMatch) {
    explanation = `Combinação exata encontrada: ${bestIds.length} lançamento(s) somam exatamente ${formatMoneyBr(selectedSum)} (diferença R$ 0,00).`;
  } else if (remainingAfterSelection > 0) {
    explanation = `Melhor aproximação (${mode === 'lte_target' ? 'sem ultrapassar saldo' : 'menor diferença'}): ${bestIds.length} lançamento(s) cobrem ${coveragePct.toFixed(1)}% (${formatMoneyBr(selectedSum)}), restando ${formatMoneyBr(remainingAfterSelection)}.`;
  } else {
    explanation = `Melhor aproximação (±): ${bestIds.length} lançamento(s) somam ${formatMoneyBr(selectedSum)}, excedendo o saldo em ${formatMoneyBr(Math.abs(remainingAfterSelection))}.`;
  }

  return {
    selectedIds: bestIds,
    selectedSum,
    targetAmount,
    remainingAfterSelection,
    coveragePct,
    isExactMatch,
    mode,
    explanation,
  };
}

/** Converte um candidato de Antecipação DZM em linha pronta para Repasses Efetuados. */
export function buildRepassLineFromOmieAdvance(
  adv: OmieAdvanceCandidate
): Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'> {
  const parts = [`[Omie #${adv.nCodTitulo}] Antecipação DZM`];
  const obsClean = String(adv.obs || '').trim();
  if (obsClean) parts.push(obsClean);

  let notes = parts.join(' — ');
  if (adv.bank === 'Outro' && adv.accountDescription) {
    const lowerNotes = notes.toLowerCase();
    const lowerAcc = adv.accountDescription.toLowerCase();
    if (!lowerNotes.includes(lowerAcc)) {
      notes += ` (${adv.accountDescription})`;
    }
  }

  return {
    date: adv.date,
    bank: adv.bank,
    amount: Number(Number(adv.amount || 0).toFixed(2)),
    notes,
  };
}

/**
 * Monta payload para `AlterarContaPagar` reclassificando categoria e ajustando Data de Registro (`data_entrada`).
 */
export function buildOmieReclassifyPayload(params: {
  codigoLancamentoOmie: number;
  targetCategoryCode: string;
  targetDataEntradaIso: string;
  targetProjectCode?: number | null;
  includeCategoriesArray?: boolean;
  categoryOnly?: boolean;
  omitProject?: boolean;
}): Record<string, unknown> {
  const titleId = Number(params.codigoLancamentoOmie);
  if (!Number.isInteger(titleId) || titleId <= 0) {
    throw new Error('Código do lançamento Omie inválido.');
  }

  const categoryCode = String(params.targetCategoryCode || '').trim();
  if (!categoryCode) {
    throw new Error('Código da categoria de destino não informado.');
  }

  const payload: Record<string, unknown> = {
    codigo_lancamento_omie: titleId,
    codigo_categoria: categoryCode,
  };

  const projectId =
    params.targetProjectCode !== null && params.targetProjectCode !== undefined
      ? Number(params.targetProjectCode)
      : 0;
  if (!params.omitProject && Number.isInteger(projectId) && projectId > 0) {
    payload.codigo_projeto = projectId;
  }

  if (params.includeCategoriesArray) {
    payload.categorias = [
      {
        codigo_categoria: categoryCode,
        percentual: 100,
      },
    ];
  }

  if (!params.categoryOnly) {
    payload.data_entrada = formatIsoDateToOmieBr(params.targetDataEntradaIso);
  }

  return payload;
}

export type OmieRepassOriginKind = 'advance_paid' | 'payable_open' | 'simulated' | 'manual';

export interface OmieRepassOriginInfo {
  kind: OmieRepassOriginKind;
  omieTitleId: number | null;
  defaultLabel: string;
}

export interface OmieLiveStatusSnapshot {
  codigoLancamentoOmie: number;
  status: string;
  dataBaixa: string | null;
  dataVencimento: string | null;
  dataEntrada: string | null;
  categoriaCodigo: string | null;
  valorDocumento: number;
  valorPago: number;
  error?: string;
}

/**
 * Classifica visualmente a origem de uma linha de Repasses Efetuados
 * a partir da tag gravada nas observações.
 */
export function classifyRepassLineOmieOrigin(
  line: Pick<RepassLine, 'notes'>
): OmieRepassOriginInfo {
  const notes = String(line?.notes || '');
  if (!notes.trim()) {
    return { kind: 'manual', omieTitleId: null, defaultLabel: '' };
  }

  if (/\[Omie\s+SIMULADO\]/i.test(notes)) {
    return { kind: 'simulated', omieTitleId: null, defaultLabel: 'Omie Simulado' };
  }

  const omieTitleId = extractOmieTitleIdFromNotes(notes);
  if (!omieTitleId) {
    return { kind: 'manual', omieTitleId: null, defaultLabel: '' };
  }

  const normNotes = notes
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (normNotes.includes('saldo contas a pagar')) {
    return { kind: 'payable_open', omieTitleId, defaultLabel: 'Em Aberto (Omie)' };
  }

  if (normNotes.includes('antecipacao dzm')) {
    return { kind: 'advance_paid', omieTitleId, defaultLabel: 'Pago · Antecipação DZM' };
  }

  return { kind: 'payable_open', omieTitleId, defaultLabel: 'Vinculado ao Omie' };
}

/**
 * Converte o status ao vivo retornado por `ConsultarContaPagar` em rótulo e tom visual.
 */
export function formatOmieLiveStatusBadge(
  live: Pick<OmieLiveStatusSnapshot, 'status' | 'dataBaixa' | 'error'>
): { label: string; tone: 'emerald' | 'amber' | 'red' | 'blue' | 'slate' } {
  if (live.error) {
    return { label: 'Erro ao consultar Omie', tone: 'red' };
  }

  const st = String(live.status || '').trim().toUpperCase();
  if (st === 'PAGO' || st === 'LIQUIDADO') {
    return {
      label: live.dataBaixa ? `Pago em ${live.dataBaixa}` : 'Pago no Omie',
      tone: 'emerald',
    };
  }
  if (st === 'ATRASADO') {
    return { label: 'Atrasado no Omie', tone: 'red' };
  }
  if (st === 'CANCELADO') {
    return { label: 'Cancelado no Omie', tone: 'red' };
  }
  if (st === 'A VENCER' || st === 'VENCE HOJE' || st === 'ABERTO' || st === 'EMABERTO') {
    return { label: 'Em Aberto no Omie', tone: 'amber' };
  }
  if (st === 'PAGTO_PARCIAL') {
    return { label: 'Pago Parcial no Omie', tone: 'blue' };
  }
  return { label: st || 'Status Omie', tone: 'slate' };
}
