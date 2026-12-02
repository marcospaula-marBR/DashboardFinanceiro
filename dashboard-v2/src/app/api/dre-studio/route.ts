import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import {
  buildFacetedDimensionOptions,
  buildHeatmapMatrix,
  buildPivotGroups,
  buildSeriesMensal,
  buildUnifiedLedger,
  buildWaterfallSeries,
  calculateConciliacaoResumo,
  calculateDreGerencial,
  calculateIndicadores,
  compareDreStudioWithSnapshot,
  comparePeriodoLabels,
  COMPANY_CONFIGS,
  filterUnifiedLedger,
  getCompanyCutoverIso,
  getSuggestedNextDimensions,
  normalizeCompanyName,
} from '@/services/dre-studio';
import type {
  DreStudioConciliacaoFilter,
  DreStudioDimensionFilters,
  DreStudioDimensionKey,
  DreStudioDrillStep,
  DreStudioLedgerResponse,
  DreStudioRegime,
  DreStudioSummaryResponse,
  DreStudioValueMode,
  LancamentoUnificado,
  RawDreSnapshotRow,
  RawManualDreRow,
  RawOmieStudioRow,
} from '@/types/dre-studio';

export const dynamic = 'force-dynamic';

const OMIE_COMPANY_NAMES = ['Mar Brasil', 'DZM', 'G2', 'Conectius'] as const;

const LIGHT_OMIE_COLUMNS = [
  'id',
  'empresa_id',
  'empresa_nome',
  'omie_id',
  'tipo_registro',
  'departamento_nome',
  'status',
  'valor_documento',
  'valor_pago',
  'valor_alocado',
  'valor_alocado_bruto',
  'sinal',
  'data_registro',
  'data_vencimento',
  'data_previsao',
  'data_pagamento',
  'conciliado',
  'data_conciliacao',
  'situacao_extrato',
  'categoria_codigo',
  'categoria_nome',
  'codigo_dre',
  'conta_dre',
  'sinal_dre',
  'nao_exibir_dre',
  'projeto_nome',
  'cliente_fornecedor',
  'conta_corrente_nome',
  'impostos_retidos',
].join(',');

const HEAVY_OMIE_COLUMNS = [
  'id',
  'data_emissao',
  'cnpj_cpf',
  'numero_documento',
  'numero_parcela',
  'contrato_omie',
  'chave_nfe',
  'observacao',
  'impostos_retidos',
  'rateios',
  'raw_meta',
].join(',');

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const MANUAL_TTL_MS = 5 * 60 * 1000;
const OMIE_TTL_MS = 5 * 60 * 1000;
const SNAPSHOT_TTL_MS = 30 * 60 * 1000;
const MAX_OMIE_CACHE_KEYS = 40;

let manualCache: CacheEntry<RawManualDreRow[]> | null = null;
const omieCompanyCache = new Map<string, CacheEntry<RawOmieStudioRow[]>>();
const inFlightCompanyFetches = new Map<string, Promise<RawOmieStudioRow[]>>();
let snapshotCache: CacheEntry<{
  id: number | null;
  createdAt: string | null;
  rawData: RawDreSnapshotRow[];
}> | null = null;

function clearCaches() {
  manualCache = null;
  omieCompanyCache.clear();
  snapshotCache = null;
}

async function fetchLatestDreSnapshot(forceRefresh: boolean): Promise<{
  id: number | null;
  createdAt: string | null;
  rawData: RawDreSnapshotRow[];
  cached: boolean;
}> {
  const now = Date.now();
  if (!forceRefresh && snapshotCache && snapshotCache.expiresAt > now) {
    return { ...snapshotCache.data, cached: true };
  }

  const { data, error } = await supabase
    .from('dre_snapshots')
    .select('id, created_at, raw_data')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Erro ao ler dre_snapshots: ${error.message}`);
  }

  const resolved = {
    id: data?.id ? Number(data.id) : null,
    createdAt: data?.created_at ? String(data.created_at) : null,
    rawData: Array.isArray(data?.raw_data) ? (data.raw_data as RawDreSnapshotRow[]) : [],
  };

  snapshotCache = { expiresAt: now + SNAPSHOT_TTL_MS, data: resolved };
  return { ...resolved, cached: false };
}

function defaultDateRange(): { start: string; end: string } {
  const now = new Date();
  const year = now.getFullYear();
  return {
    start: `${year}-01-01`,
    end: `${year}-12-31`,
  };
}

function sanitizeIsoDate(raw: unknown, fallback: string): string {
  const s = String(raw || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fallback;
}

function sanitizeRegime(raw: unknown): DreStudioRegime {
  if (raw === 'caixa' || raw === 'previsao') return raw;
  return 'competencia';
}

function sanitizeValueMode(raw: unknown, regime: DreStudioRegime): DreStudioValueMode {
  if (raw === 'bruto' || raw === 'liquido') return raw;
  return regime === 'caixa' ? 'liquido' : 'bruto';
}

const VALID_DIMS = new Set<DreStudioDimensionKey>([
  'empresa',
  'contaDre',
  'categoria',
  'projeto',
  'departamento',
  'fornecedor',
  'contaCorrente',
  'conciliacao',
  'periodo',
]);

function sanitizeDim(raw: unknown, fallback: DreStudioDimensionKey = 'empresa'): DreStudioDimensionKey {
  if (typeof raw === 'string' && VALID_DIMS.has(raw as DreStudioDimensionKey)) {
    return raw as DreStudioDimensionKey;
  }
  return fallback;
}

function sanitizeConcFilter(raw: unknown): DreStudioConciliacaoFilter {
  if (raw === 'conciliado' || raw === 'pendente') return raw;
  return 'all';
}

function sanitizeDimensionFilters(raw: unknown): DreStudioDimensionFilters {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: DreStudioDimensionFilters = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_DIMS.has(k as DreStudioDimensionKey)) continue;
    if (!Array.isArray(v)) continue;
    const cleaned = Array.from(
      new Set(
        v
          .map((item) =>
            k === 'empresa' ? normalizeCompanyName(String(item || '')) : String(item || '').trim()
          )
          .filter(Boolean)
      )
    );
    if (cleaned.length > 0) {
      out[k as DreStudioDimensionKey] = cleaned;
    }
  }
  return out;
}

async function fetchManualBase(forceRefresh: boolean): Promise<{ rows: RawManualDreRow[]; cached: boolean }> {
  const now = Date.now();
  if (!forceRefresh && manualCache && manualCache.expiresAt > now) {
    return { rows: manualCache.data, cached: true };
  }

  const pageSize = 1000;
  const rows: RawManualDreRow[] = [];
  for (let page = 0; page < 10; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await supabase
      .from('dre_lancamentos')
      .select('id, empresa, departamento, conta_dre, projeto, categoria, periodo, valor, fonte')
      .eq('fonte', 'manual')
      .range(from, to);

    if (error) {
      throw new Error(`Erro ao ler dre_lancamentos: ${error.message}`);
    }
    const batch = (data || []) as RawManualDreRow[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }

  manualCache = { expiresAt: now + MANUAL_TTL_MS, data: rows };
  return { rows, cached: false };
}

function buildDateWindows(
  startIso: string,
  endIso: string,
  monthsPerWindow: number
): Array<{ start: string; end: string }> {
  if (startIso > endIso) return [];
  const startParts = startIso.split('-').map(Number);
  const endParts = endIso.split('-').map(Number);
  if (startParts.length !== 3 || endParts.length !== 3) return [];

  const windows: Array<{ start: string; end: string }> = [];
  let curYear = startParts[0];
  let curMonth = startParts[1] - 1; // 0-indexed
  let first = true;

  while (true) {
    const winStartDate = first
      ? startIso
      : `${String(curYear)}-${String(curMonth + 1).padStart(2, '0')}-01`;
    first = false;
    if (winStartDate > endIso) break;

    const endMonthIdxTotal = curYear * 12 + curMonth + monthsPerWindow - 1;
    const winEndYear = Math.floor(endMonthIdxTotal / 12);
    const winEndMonth = endMonthIdxTotal % 12;
    const lastDay = new Date(Date.UTC(winEndYear, winEndMonth + 1, 0)).getUTCDate();
    const rawEnd = `${String(winEndYear)}-${String(winEndMonth + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const winEndDate = rawEnd < endIso ? rawEnd : endIso;

    windows.push({ start: winStartDate, end: winEndDate });

    const nextIdxTotal = endMonthIdxTotal + 1;
    curYear = Math.floor(nextIdxTotal / 12);
    curMonth = nextIdxTotal % 12;
  }

  return windows;
}

function buildIndexedCompanyWindowQuery(
  empresaNome: string,
  regime: DreStudioRegime,
  winStart: string,
  winEnd: string
) {
  let q = supabase
    .from('dre_studio_lancamentos')
    .select(LIGHT_OMIE_COLUMNS)
    .eq('empresa_nome', empresaNome);

  if (regime === 'caixa') {
    q = q
      .in('status', ['RECEBIDO', 'PAGO', 'LIQUIDADO', 'RECEBIDO PARCIAL', 'PAGO PARCIAL'])
      .gte('data_pagamento', winStart)
      .lte('data_pagamento', winEnd)
      .order('data_pagamento', { ascending: true })
      .order('id', { ascending: true });
  } else if (regime === 'previsao') {
    q = q
      .not('status', 'in', '("RECEBIDO","PAGO","LIQUIDADO","CANCELADO")')
      .gte('data_vencimento', winStart)
      .lte('data_vencimento', winEnd)
      .order('data_vencimento', { ascending: true })
      .order('id', { ascending: true });
  } else {
    q = q
      .gte('data_registro', winStart)
      .lte('data_registro', winEnd)
      .order('data_registro', { ascending: true })
      .order('id', { ascending: true });
  }

  return q;
}

async function fetchCompanyWindowRows(
  empresaNome: string,
  regime: DreStudioRegime,
  winStart: string,
  winEnd: string
): Promise<RawOmieStudioRow[]> {
  const pageSize = 1000;
  const rows: RawOmieStudioRow[] = [];
  for (let page = 0; page < 15; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await buildIndexedCompanyWindowQuery(
      empresaNome,
      regime,
      winStart,
      winEnd
    ).range(from, to);

    if (error) {
      throw new Error(`Erro consultando ${empresaNome} (${winStart}..${winEnd}): ${error.message}`);
    }
    const batch = (data || []) as unknown as RawOmieStudioRow[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

async function fetchOmieForCompany(
  empresaNome: string,
  regime: DreStudioRegime,
  dateStart: string,
  dateEnd: string,
  forceRefresh: boolean
): Promise<{ rows: RawOmieStudioRow[]; cached: boolean }> {
  const cutover = getCompanyCutoverIso(empresaNome);
  let clampedStart = dateStart;
  if (regime === 'competencia' && cutover && clampedStart < cutover) {
    clampedStart = cutover;
  }
  if (clampedStart > dateEnd) {
    return { rows: [], cached: true };
  }

  const cacheKey = `${regime}|${empresaNome}|${clampedStart}|${dateEnd}`;
  const now = Date.now();
  const hit = omieCompanyCache.get(cacheKey);
  if (!forceRefresh && hit && hit.expiresAt > now) {
    return { rows: hit.data, cached: true };
  }

  if (!forceRefresh) {
    const inFlight = inFlightCompanyFetches.get(cacheKey);
    if (inFlight) {
      const rows = await inFlight;
      return { rows, cached: false };
    }
  }

  const runFetch = async (): Promise<RawOmieStudioRow[]> => {
    // Mar Brasil tem ~2.500 linhas/mês: janelas mensais mantêm index scan em ~3 ms sem OFFSET alto
    const monthsPerWindow = empresaNome === 'Mar Brasil' ? 1 : 3;
    const windows = buildDateWindows(clampedStart, dateEnd, monthsPerWindow);
    const dedup = new Map<string, RawOmieStudioRow>();

    for (let i = 0; i < windows.length; i += 6) {
      const chunk = windows.slice(i, i + 6);
      const batchResults = await Promise.all(
        chunk.map((w) => fetchCompanyWindowRows(empresaNome, regime, w.start, w.end))
      );
      for (const rows of batchResults) {
        for (const r of rows) {
          dedup.set(String(r.id), r);
        }
      }
    }

    const result = Array.from(dedup.values());
    if (omieCompanyCache.size >= MAX_OMIE_CACHE_KEYS) {
      const oldestKey = omieCompanyCache.keys().next().value;
      if (oldestKey) omieCompanyCache.delete(oldestKey);
    }
    omieCompanyCache.set(cacheKey, { expiresAt: Date.now() + OMIE_TTL_MS, data: result });
    return result;
  };

  const promise = runFetch().finally(() => {
    inFlightCompanyFetches.delete(cacheKey);
  });
  inFlightCompanyFetches.set(cacheKey, promise);

  const rows = await promise;
  return { rows, cached: false };
}

async function fetchOmieSliceByCompanies(
  regime: DreStudioRegime,
  dateStart: string,
  dateEnd: string,
  selectedEmpresas: string[],
  forceRefresh: boolean
): Promise<{ rows: RawOmieStudioRow[]; cached: boolean }> {
  const omieSet = new Set<string>(OMIE_COMPANY_NAMES);
  const targetCompanies =
    selectedEmpresas.length > 0
      ? OMIE_COMPANY_NAMES.filter((c) => selectedEmpresas.includes(c))
      : [...omieSet];

  if (targetCompanies.length === 0) {
    return { rows: [], cached: true };
  }

  const results = await Promise.all(
    targetCompanies.map((emp) => fetchOmieForCompany(emp, regime, dateStart, dateEnd, forceRefresh))
  );

  const allRows: RawOmieStudioRow[] = [];
  let allCached = true;
  for (const res of results) {
    allRows.push(...res.rows);
    if (!res.cached) allCached = false;
  }

  return { rows: allRows, cached: allCached };
}

async function enrichLedgerPageWithDetails(items: LancamentoUnificado[]): Promise<LancamentoUnificado[]> {
  const omieUuids = Array.from(
    new Set(
      items
        .filter((it) => it.origem === 'OMIE' && it.id.startsWith('omie:'))
        .map((it) => it.id.slice(5).replace(/:retencao$/, ''))
    )
  );

  if (omieUuids.length === 0) return items;

  const { data, error } = await supabase
    .from('dre_studio_lancamentos')
    .select(HEAVY_OMIE_COLUMNS)
    .in('id', omieUuids);

  if (error || !data) {
    return items;
  }

  const byId = new Map<string, Partial<RawOmieStudioRow>>();
  for (const d of data as unknown as RawOmieStudioRow[]) {
    byId.set(String(d.id), d);
  }

  return items.map((item) => {
    if (item.origem !== 'OMIE') return item;
    const rawId = item.id.slice(5).replace(/:retencao$/, '');
    const det = byId.get(rawId);
    if (!det) return item;
    const rawMeta =
      det.raw_meta && typeof det.raw_meta === 'object'
        ? (det.raw_meta as Record<string, unknown>)
        : undefined;
    return {
      ...item,
      dataEmissao: det.data_emissao ? String(det.data_emissao).slice(0, 10) : item.dataEmissao,
      cnpjCpf: det.cnpj_cpf || item.cnpjCpf,
      numeroDocumento: det.numero_documento || item.numeroDocumento,
      numeroParcela: det.numero_parcela || item.numeroParcela,
      contratoOmie: det.contrato_omie || item.contratoOmie,
      chaveNfe: det.chave_nfe || item.chaveNfe,
      observacao:
        item.tipoRegistro === 'RETENCAO_NF' ? item.observacao : det.observacao || item.observacao,
      impostosRetidos: det.impostos_retidos || item.impostosRetidos,
      rateios: det.rateios || item.rateios,
      autorInclusao: typeof rawMeta?.uInc === 'string' ? rawMeta.uInc : item.autorInclusao,
      baixasQtd: typeof rawMeta?.baixas_qtd === 'number' ? rawMeta.baixas_qtd : item.baixasQtd,
    };
  });
}

interface ParsedRequestParams {
  mode: 'summary' | 'ledger' | 'parity';
  includeParity: boolean;
  regime: DreStudioRegime;
  valueMode: DreStudioValueMode;
  dateStart: string;
  dateEnd: string;
  empresas: string[];
  dimensionFilters: DreStudioDimensionFilters;
  excludeSharedExpenses: boolean;
  conciliadoFilter: DreStudioConciliacaoFilter;
  dimension: DreStudioDimensionKey;
  activeDimensions: DreStudioDimensionKey[];
  drillPath: DreStudioDrillStep[];
  search: string;
  page: number;
  pageSize: number;
  refresh: boolean;
}

function parseParamsFromObject(obj: Record<string, unknown>): ParsedRequestParams {
  const def = defaultDateRange();
  const regime = sanitizeRegime(obj.regime);
  const valueMode = sanitizeValueMode(obj.valueMode, regime);
  let dateStart = sanitizeIsoDate(obj.dateStart, def.start);
  let dateEnd = sanitizeIsoDate(obj.dateEnd, def.end);
  if (dateStart > dateEnd) {
    [dateStart, dateEnd] = [dateEnd, dateStart];
  }

  const rawEmpresas = Array.isArray(obj.empresas)
    ? obj.empresas
    : typeof obj.empresas === 'string' && obj.empresas.trim()
      ? obj.empresas.split(',')
      : [];
  const empresasParam = Array.from(
    new Set(rawEmpresas.map((e) => normalizeCompanyName(String(e))).filter(Boolean))
  );

  const dimensionFilters = sanitizeDimensionFilters(obj.dimensionFilters);
  if (dimensionFilters.empresa && dimensionFilters.empresa.length > 0 && empresasParam.length === 0) {
    empresasParam.push(...dimensionFilters.empresa);
  }
  const empresas = Array.from(new Set(empresasParam));
  if (empresas.length > 0) {
    dimensionFilters.empresa = empresas;
  }

  const rawDrill = Array.isArray(obj.drillPath) ? obj.drillPath : [];
  const drillPath: DreStudioDrillStep[] = rawDrill
    .filter((s): s is { dim: unknown; value: unknown } => Boolean(s && typeof s === 'object'))
    .map((s) => ({
      dim: sanitizeDim(s.dim),
      value: String(s.value ?? ''),
    }))
    .filter((s) => s.value.length > 0);

  const rawActiveDims = Array.isArray(obj.activeDimensions) ? obj.activeDimensions : [];
  const activeDimensions: DreStudioDimensionKey[] = rawActiveDims
    .map((d) => sanitizeDim(d))
    .filter((d, idx, arr) => arr.indexOf(d) === idx);

  const dimension = sanitizeDim(
    obj.dimension,
    activeDimensions[activeDimensions.length - 1] || 'empresa'
  );
  const page = Math.max(1, Number(obj.page || 1) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(obj.pageSize || 50) || 50));

  return {
    mode: obj.mode === 'ledger' ? 'ledger' : obj.mode === 'parity' ? 'parity' : 'summary',
    includeParity: obj.includeParity !== false,
    regime,
    valueMode,
    dateStart,
    dateEnd,
    empresas,
    dimensionFilters,
    excludeSharedExpenses: Boolean(obj.excludeSharedExpenses),
    conciliadoFilter: sanitizeConcFilter(obj.conciliadoFilter),
    dimension,
    activeDimensions,
    drillPath,
    search: String(obj.search || '').trim(),
    page,
    pageSize,
    refresh: Boolean(obj.refresh),
  };
}

const SLICE_DIM_LABELS: Partial<Record<DreStudioDimensionKey, string>> = {
  contaDre: 'Conta DRE',
  categoria: 'Categoria',
  projeto: 'Projeto',
  departamento: 'Departamento',
  fornecedor: 'Fornecedor / Cliente',
  contaCorrente: 'Conta Bancária',
  conciliacao: 'Conciliação',
  periodo: 'Período',
};

function buildCanvasSliceFilterLabels(params: ParsedRequestParams): string[] {
  const labels: string[] = [];
  const coveredDims = new Set<string>();

  for (const [dimKey, vals] of Object.entries(params.dimensionFilters || {})) {
    if (dimKey === 'empresa' || !Array.isArray(vals) || vals.length === 0) continue;
    const dimLabel = SLICE_DIM_LABELS[dimKey as DreStudioDimensionKey] || dimKey;
    const text = vals.length <= 2 ? vals.join(', ') : `${vals.length} selecionados`;
    labels.push(`${dimLabel}: ${text}`);
    coveredDims.add(dimKey);
  }

  for (const step of params.drillPath || []) {
    if (step.dim === 'empresa' || coveredDims.has(step.dim)) continue;
    const dimLabel = SLICE_DIM_LABELS[step.dim] || step.dim;
    labels.push(`${dimLabel}: ${step.value}`);
    coveredDims.add(step.dim);
  }

  if (params.conciliadoFilter !== 'all') {
    labels.push(
      `Conciliação: ${params.conciliadoFilter === 'conciliado' ? 'Somente Conciliados' : 'Pendentes'}`
    );
  }

  if (params.search) {
    labels.push(`Busca: "${params.search}"`);
  }

  return labels;
}

async function executeDreStudio(params: ParsedRequestParams) {
  if (params.refresh) {
    clearCaches();
  }

  // Para gerar opções facetadas de TODAS as empresas quando há apenas filtro de empresa,
  // no summary carregamos a base completa do período (cacheada por empresa!); em ledger isolamos empresas.
  const fetchCompaniesScope =
    params.mode === 'ledger' ? params.empresas : [];

  const [manualRes, omieRes] = await Promise.all([
    params.regime === 'previsao'
      ? Promise.resolve({ rows: [] as RawManualDreRow[], cached: true })
      : fetchManualBase(params.refresh),
    fetchOmieSliceByCompanies(
      params.regime,
      params.dateStart,
      params.dateEnd,
      fetchCompaniesScope,
      params.refresh
    ),
  ]);

  const allRows = buildUnifiedLedger(manualRes.rows, omieRes.rows, {
    regime: params.regime,
    valueMode: params.valueMode,
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
  });

  const baseRowsForFacets = filterUnifiedLedger(allRows, {
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    conciliadoFilter: params.conciliadoFilter,
    search: params.search,
  });

  const filtered = filterUnifiedLedger(allRows, {
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    empresas: params.empresas,
    dimensionFilters: params.dimensionFilters,
    conciliadoFilter: params.conciliadoFilter,
    drillPath: params.drillPath,
    search: params.search,
  });

  if (params.mode === 'ledger') {
    const sorted = [...filtered].sort((a, b) => {
      const cmpDate = b.dataEfetiva.localeCompare(a.dataEfetiva);
      if (cmpDate !== 0) return cmpDate;
      return b.valor - a.valor;
    });
    const totalCount = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const safePage = Math.min(params.page, totalPages);
    const startIdx = (safePage - 1) * params.pageSize;
    const pageSlice = sorted.slice(startIdx, startIdx + params.pageSize);
    const enrichedItems = await enrichLedgerPageWithDetails(pageSlice);

    const ledgerResponse: DreStudioLedgerResponse = {
      page: safePage,
      pageSize: params.pageSize,
      totalCount,
      totalPages,
      hasHistoricalConsolidated: sorted.some((r) => r.historicoConsolidado),
      items: enrichedItems,
    };
    return ledgerResponse;
  }

  const parityComparableRows = filterUnifiedLedger(allRows, {
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    empresas: params.empresas,
  });
  const canvasFilterLabels = buildCanvasSliceFilterLabels(params);

  if (params.mode === 'parity') {
    const snap = await fetchLatestDreSnapshot(params.refresh);
    const concResumo = calculateConciliacaoResumo(parityComparableRows);
    return compareDreStudioWithSnapshot(parityComparableRows, snap.rawData, {
      selectedEmpresas: params.empresas,
      excludeSharedExpenses: params.excludeSharedExpenses,
      snapshotId: snap.id,
      snapshotCreatedAt: snap.createdAt,
      conciliacaoPctValor: concResumo.pctValor,
      regime: params.regime,
      cached: manualRes.cached && omieRes.cached && snap.cached,
      canvasFilterLabels,
    });
  }

  const dre = calculateDreGerencial(filtered, {
    selectedEmpresas: params.empresas,
    excludeSharedExpenses: params.excludeSharedExpenses,
  });
  const indicadores = calculateIndicadores(filtered, dre);
  const conciliacao = calculateConciliacaoResumo(filtered);
  const pivotRows = buildPivotGroups(filtered, params.dimension);
  const suggestedNext = getSuggestedNextDimensions(
    params.activeDimensions.length > 0 ? params.activeDimensions : [params.dimension]
  );
  const waterfall = buildWaterfallSeries(dre);
  const seriesMensal = buildSeriesMensal(dre);
  const heatmap = buildHeatmapMatrix(filtered, dre.periodos, 10);
  const dimensionOptions = buildFacetedDimensionOptions(
    baseRowsForFacets,
    params.dimensionFilters
  );

  let parity = undefined;
  if (params.includeParity) {
    try {
      const snap = await fetchLatestDreSnapshot(params.refresh);
      const parityConcPct =
        canvasFilterLabels.length > 0
          ? calculateConciliacaoResumo(parityComparableRows).pctValor
          : conciliacao.pctValor;
      parity = compareDreStudioWithSnapshot(parityComparableRows, snap.rawData, {
        selectedEmpresas: params.empresas,
        excludeSharedExpenses: params.excludeSharedExpenses,
        snapshotId: snap.id,
        snapshotCreatedAt: snap.createdAt,
        conciliacaoPctValor: parityConcPct,
        regime: params.regime,
        cached: manualRes.cached && omieRes.cached && snap.cached,
        canvasFilterLabels,
      });
    } catch {
      // Falha não bloqueante da validação paralela
      parity = undefined;
    }
  }

  const summaryResponse: DreStudioSummaryResponse = {
    meta: {
      regime: params.regime,
      valueMode: params.valueMode,
      dateStart: params.dateStart,
      dateEnd: params.dateEnd,
      totalRegistros: filtered.length,
      hasHistoricalConsolidated: filtered.some((r) => r.historicoConsolidado),
      availableEmpresas: COMPANY_CONFIGS.map((c) => c.nome),
      periodos: [...dre.periodos].sort(comparePeriodoLabels),
      cached: manualRes.cached && omieRes.cached,
      generatedAt: new Date().toISOString(),
    },
    dre,
    indicadores,
    conciliacao,
    pivot: {
      dimension: params.dimension,
      rows: pivotRows,
      suggestedNext,
    },
    charts: {
      waterfall,
      seriesMensal,
      heatmap,
    },
    dimensionOptions,
    parity,
  };

  return summaryResponse;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    let drillPath: unknown = [];
    const drillParam = searchParams.get('drillPath');
    if (drillParam) {
      try {
        drillPath = JSON.parse(drillParam);
      } catch {
        drillPath = [];
      }
    }

    let dimensionFilters: unknown = {};
    const dimFiltersParam = searchParams.get('dimensionFilters');
    if (dimFiltersParam) {
      try {
        dimensionFilters = JSON.parse(dimFiltersParam);
      } catch {
        dimensionFilters = {};
      }
    }

    const activeDimsParam = searchParams.get('activeDimensions');
    const activeDimensions = activeDimsParam ? activeDimsParam.split(',') : [];

    const parsed = parseParamsFromObject({
      mode: searchParams.get('mode'),
      includeParity: searchParams.get('includeParity') !== 'false',
      regime: searchParams.get('regime'),
      valueMode: searchParams.get('valueMode'),
      dateStart: searchParams.get('dateStart'),
      dateEnd: searchParams.get('dateEnd'),
      empresas: searchParams.get('empresas'),
      dimensionFilters,
      excludeSharedExpenses: searchParams.get('excludeSharedExpenses') === 'true',
      conciliadoFilter: searchParams.get('conciliadoFilter'),
      dimension: searchParams.get('dimension'),
      activeDimensions,
      drillPath,
      search: searchParams.get('search'),
      page: searchParams.get('page'),
      pageSize: searchParams.get('pageSize'),
      refresh: searchParams.get('refresh') === 'true',
    });

    const result = await executeDreStudio(parsed);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[/api/dre-studio GET] Erro:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro interno no DRE Studio.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseParamsFromObject(body);
    const result = await executeDreStudio(parsed);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[/api/dre-studio POST] Erro:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro interno no DRE Studio.' },
      { status: 500 }
    );
  }
}
