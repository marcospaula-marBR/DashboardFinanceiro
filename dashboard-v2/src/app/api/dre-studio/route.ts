import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import {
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
  getSuggestedNextDimensions,
  normalizeCompanyName,
} from '@/services/dre-studio';
import type {
  DreStudioConciliacaoFilter,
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
const OMIE_TTL_MS = 90 * 1000;
const SNAPSHOT_TTL_MS = 30 * 60 * 1000;
const MAX_OMIE_CACHE_KEYS = 10;

let manualCache: CacheEntry<RawManualDreRow[]> | null = null;
const omieSliceCache = new Map<string, CacheEntry<RawOmieStudioRow[]>>();
let snapshotCache: CacheEntry<{
  id: number | null;
  createdAt: string | null;
  rawData: RawDreSnapshotRow[];
}> | null = null;

function clearCaches() {
  manualCache = null;
  omieSliceCache.clear();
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

function buildOmieQueryForSlice(regime: DreStudioRegime, dateStart: string, dateEnd: string, withCount: boolean) {
  let q = supabase
    .from('dre_studio_lancamentos')
    .select(LIGHT_OMIE_COLUMNS, withCount ? { count: 'exact' } : undefined);

  if (regime === 'caixa') {
    q = q
      .in('status', ['RECEBIDO', 'PAGO', 'LIQUIDADO', 'RECEBIDO PARCIAL', 'PAGO PARCIAL'])
      .gte('data_pagamento', dateStart)
      .lte('data_pagamento', dateEnd)
      .order('data_pagamento', { ascending: false })
      .order('id', { ascending: true });
  } else if (regime === 'previsao') {
    q = q
      .not('status', 'in', '("RECEBIDO","PAGO","LIQUIDADO","CANCELADO")')
      .or(
        `and(data_previsao.gte.${dateStart},data_previsao.lte.${dateEnd}),and(data_previsao.is.null,data_vencimento.gte.${dateStart},data_vencimento.lte.${dateEnd})`
      )
      .order('data_vencimento', { ascending: true })
      .order('id', { ascending: true });
  } else {
    q = q
      .gte('data_registro', dateStart)
      .lte('data_registro', dateEnd)
      .order('data_registro', { ascending: false })
      .order('id', { ascending: true });
  }

  return q;
}

async function fetchOmieSlice(
  regime: DreStudioRegime,
  dateStart: string,
  dateEnd: string,
  forceRefresh: boolean
): Promise<{ rows: RawOmieStudioRow[]; cached: boolean }> {
  const key = `${regime}|${dateStart}|${dateEnd}`;
  const now = Date.now();
  const hit = omieSliceCache.get(key);
  if (!forceRefresh && hit && hit.expiresAt > now) {
    return { rows: hit.data, cached: true };
  }

  const pageSize = 1000;
  const firstRes = await buildOmieQueryForSlice(regime, dateStart, dateEnd, true).range(0, pageSize - 1);
  if (firstRes.error) {
    throw new Error(`Erro ao ler dre_studio_lancamentos: ${firstRes.error.message}`);
  }

  const rows: RawOmieStudioRow[] = [...((firstRes.data || []) as unknown as RawOmieStudioRow[])];
  const totalCount = firstRes.count ?? rows.length;
  const totalPages = Math.min(60, Math.ceil(totalCount / pageSize));

  if (totalPages > 1) {
    const pageIndexes = Array.from({ length: totalPages - 1 }, (_, i) => i + 1);
    for (let i = 0; i < pageIndexes.length; i += 5) {
      const chunk = pageIndexes.slice(i, i + 5);
      const responses = await Promise.all(
        chunk.map((p) => {
          const from = p * pageSize;
          const to = from + pageSize - 1;
          return buildOmieQueryForSlice(regime, dateStart, dateEnd, false).range(from, to);
        })
      );
      for (const r of responses) {
        if (r.error) {
          throw new Error(`Erro paginando dre_studio_lancamentos: ${r.error.message}`);
        }
        rows.push(...((r.data || []) as unknown as RawOmieStudioRow[]));
      }
    }
  }

  if (omieSliceCache.size >= MAX_OMIE_CACHE_KEYS) {
    const oldestKey = omieSliceCache.keys().next().value;
    if (oldestKey) omieSliceCache.delete(oldestKey);
  }
  omieSliceCache.set(key, { expiresAt: now + OMIE_TTL_MS, data: rows });
  return { rows, cached: false };
}

async function enrichLedgerPageWithDetails(items: LancamentoUnificado[]): Promise<LancamentoUnificado[]> {
  const omieUuids = items
    .filter((it) => it.origem === 'OMIE' && it.id.startsWith('omie:'))
    .map((it) => it.id.slice(5));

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
    const rawId = item.id.slice(5);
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
      observacao: det.observacao || item.observacao,
      impostosRetidos: det.impostos_retidos || item.impostosRetidos,
      rateios: det.rateios || item.rateios,
      autorInclusao: typeof rawMeta?.uInc === 'string' ? rawMeta.uInc : item.autorInclusao,
      baixasQtd: typeof rawMeta?.baixas_qtd === 'number' ? rawMeta.baixas_qtd : item.baixasQtd,
    };
  });
}

interface ParsedRequestParams {
  mode: 'summary' | 'ledger' | 'parity';
  regime: DreStudioRegime;
  valueMode: DreStudioValueMode;
  dateStart: string;
  dateEnd: string;
  empresas: string[];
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
  const empresas = Array.from(
    new Set(rawEmpresas.map((e) => normalizeCompanyName(String(e))).filter(Boolean))
  );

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

  const dimension = sanitizeDim(obj.dimension, activeDimensions[activeDimensions.length - 1] || 'empresa');
  const page = Math.max(1, Number(obj.page || 1) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(obj.pageSize || 50) || 50));

  return {
    mode: obj.mode === 'ledger' ? 'ledger' : obj.mode === 'parity' ? 'parity' : 'summary',
    regime,
    valueMode,
    dateStart,
    dateEnd,
    empresas,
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

async function executeDreStudio(params: ParsedRequestParams) {
  if (params.refresh) {
    clearCaches();
  }

  const [manualRes, omieRes] = await Promise.all([
    params.regime === 'previsao'
      ? Promise.resolve({ rows: [] as RawManualDreRow[], cached: true })
      : fetchManualBase(params.refresh),
    fetchOmieSlice(params.regime, params.dateStart, params.dateEnd, params.refresh),
  ]);

  const allRows = buildUnifiedLedger(manualRes.rows, omieRes.rows, {
    regime: params.regime,
    valueMode: params.valueMode,
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
  });

  const filtered = filterUnifiedLedger(allRows, {
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    empresas: params.empresas,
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

  if (params.mode === 'parity') {
    const snap = await fetchLatestDreSnapshot(params.refresh);
    const concResumo = calculateConciliacaoResumo(filtered);
    return compareDreStudioWithSnapshot(filtered, snap.rawData, {
      selectedEmpresas: params.empresas,
      excludeSharedExpenses: params.excludeSharedExpenses,
      snapshotId: snap.id,
      snapshotCreatedAt: snap.createdAt,
      conciliacaoPctValor: concResumo.pctValor,
      regime: params.regime,
      cached: manualRes.cached && omieRes.cached && snap.cached,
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

    const activeDimsParam = searchParams.get('activeDimensions');
    const activeDimensions = activeDimsParam ? activeDimsParam.split(',') : [];

    const parsed = parseParamsFromObject({
      mode: searchParams.get('mode'),
      regime: searchParams.get('regime'),
      valueMode: searchParams.get('valueMode'),
      dateStart: searchParams.get('dateStart'),
      dateEnd: searchParams.get('dateEnd'),
      empresas: searchParams.get('empresas'),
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
