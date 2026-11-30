import type {
  DreGerencialResult,
  DreStudioDimensionFilters,
  DreStudioDimensionKey,
  DreStudioDimensionOption,
  DreStudioHeatmapRow,
  DreStudioPivotRow,
  DreStudioSerieMensalPoint,
  DreStudioWaterfallPoint,
  LancamentoUnificado,
} from '@/types/dre-studio';
import { comparePeriodoLabels, normalizeCompanyName } from './cutover.config';
import { getDimensionValue } from './ledger.service';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

const ALL_DIMENSIONS: DreStudioDimensionKey[] = [
  'empresa',
  'contaDre',
  'categoria',
  'projeto',
  'departamento',
  'fornecedor',
  'contaCorrente',
  'conciliacao',
  'periodo',
];

const NEXT_SUGGESTIONS: Record<DreStudioDimensionKey, DreStudioDimensionKey[]> = {
  empresa: ['contaDre', 'projeto', 'conciliacao', 'fornecedor'],
  contaDre: ['categoria', 'departamento', 'fornecedor', 'periodo'],
  categoria: ['fornecedor', 'departamento', 'conciliacao', 'periodo'],
  projeto: ['contaDre', 'categoria', 'fornecedor', 'departamento'],
  departamento: ['contaDre', 'categoria', 'fornecedor'],
  fornecedor: ['categoria', 'conciliacao', 'periodo', 'contaCorrente'],
  contaCorrente: ['conciliacao', 'categoria', 'fornecedor', 'periodo'],
  conciliacao: ['contaCorrente', 'fornecedor', 'categoria'],
  periodo: ['contaDre', 'empresa', 'categoria', 'conciliacao'],
};

export function getSuggestedNextDimensions(activeDims: DreStudioDimensionKey[]): DreStudioDimensionKey[] {
  const used = new Set(activeDims);
  const last = activeDims[activeDims.length - 1];
  if (!last) {
    return ['empresa', 'contaDre', 'projeto', 'conciliacao'];
  }
  const base = NEXT_SUGGESTIONS[last] || ALL_DIMENSIONS;
  const filtered = base.filter((d) => !used.has(d));
  if (filtered.length > 0) return filtered;
  return ALL_DIMENSIONS.filter((d) => !used.has(d)).slice(0, 4);
}

export function buildPivotGroups(
  rows: LancamentoUnificado[],
  dimension: DreStudioDimensionKey
): DreStudioPivotRow[] {
  const map = new Map<
    string,
    {
      entradas: number;
      saidas: number;
      liquido: number;
      qtd: number;
      conciliadosQtd: number;
      pendentesQtd: number;
      historicoQtd: number;
      valorConciliado: number;
      valorPendente: number;
      totalVolume: number;
    }
  >();

  let grandVolume = 0;

  for (const r of rows || []) {
    if (r.classe === 'EXCLUIDO') continue;
    const key = getDimensionValue(r, dimension) || 'Não informado';
    let item = map.get(key);
    if (!item) {
      item = {
        entradas: 0,
        saidas: 0,
        liquido: 0,
        qtd: 0,
        conciliadosQtd: 0,
        pendentesQtd: 0,
        historicoQtd: 0,
        valorConciliado: 0,
        valorPendente: 0,
        totalVolume: 0,
      };
      map.set(key, item);
    }

    const signed = r.sinal * r.valor;
    const mag = Math.abs(r.valor);
    item.qtd += 1;
    item.liquido += signed;
    item.totalVolume += mag;
    grandVolume += mag;

    if (r.sinal > 0) {
      item.entradas += r.valor;
    } else {
      item.saidas += r.valor;
    }

    if (r.historicoConsolidado) {
      item.historicoQtd += 1;
    } else if (r.conciliado === true) {
      item.conciliadosQtd += 1;
      item.valorConciliado += Math.abs(r.valorPago || r.valor);
    } else {
      item.pendentesQtd += 1;
      item.valorPendente += Math.abs(r.valorPago || r.valor);
    }
  }

  const out: DreStudioPivotRow[] = Array.from(map.entries()).map(([key, v]) => {
    const omieValor = v.valorConciliado + v.valorPendente;
    return {
      dimension,
      key,
      label: key,
      entradas: round2(v.entradas),
      saidas: round2(v.saidas),
      liquido: round2(v.liquido),
      qtd: v.qtd,
      conciliadosQtd: v.conciliadosQtd,
      pendentesQtd: v.pendentesQtd,
      historicoQtd: v.historicoQtd,
      valorConciliado: round2(v.valorConciliado),
      valorPendente: round2(v.valorPendente),
      pctConciliado: omieValor > 0 ? round2((v.valorConciliado / omieValor) * 100) : null,
      participacaoPct: grandVolume > 0 ? round2((v.totalVolume / grandVolume) * 100) : 0,
      hasHistoricalOnly: v.historicoQtd === v.qtd && v.qtd > 0,
    };
  });

  if (dimension === 'periodo') {
    out.sort((a, b) => comparePeriodoLabels(a.key, b.key));
  } else {
    out.sort((a, b) => Math.max(b.entradas, b.saidas) - Math.max(a.entradas, a.saidas));
  }

  return out;
}

export function buildWaterfallSeries(dre: DreGerencialResult): DreStudioWaterfallPoint[] {
  const t = dre.totais;
  const fclB = dre.fclBreakdown;

  const receitas = t['Total Entradas Operacionais'] || 0;
  const impostos = -(t['Total de Impostos'] || 0);
  const custos = -(t['Total Custos Operacionais'] || 0);
  const despesas = -(t['Total Despesas Rateadas'] || 0);
  const lucro = fclB.lucroAntesFcl;
  const outrasEntradas = fclB.totalOutrasEntradas;
  const investimentos = -fclB.totalInvestimentos;
  const fcl = fclB.fcl;
  const retiradas = -fclB.totalRetiradas;
  const fclPos = fclB.fclAposRetiradas;

  const points: DreStudioWaterfallPoint[] = [];

  const pushSubtotal = (step: string, val: number) => {
    points.push({
      step,
      base: val >= 0 ? 0 : val,
      valor: Math.abs(round2(val)),
      valorReal: round2(val),
      tipo: 'subtotal',
    });
  };

  let running = 0;
  const pushDelta = (step: string, delta: number) => {
    const next = round2(running + delta);
    points.push({
      step,
      base: round2(Math.min(running, next)),
      valor: Math.abs(round2(delta)),
      valorReal: round2(delta),
      tipo: delta >= 0 ? 'positivo' : 'negativo',
    });
    running = next;
  };

  pushSubtotal('Receita Op.', receitas);
  running = receitas;
  pushDelta('Impostos', impostos);
  pushDelta('Custos Op.', custos);
  pushDelta('Desp. Rateadas', despesas);
  pushSubtotal('Lucro antes FCL', lucro);
  running = lucro;
  pushDelta('Outras Entradas', outrasEntradas);
  pushDelta('Investimentos', investimentos);
  pushSubtotal('FCL', fcl);
  running = fcl;
  pushDelta('Retiradas Sócios', retiradas);
  pushSubtotal('FCL Pós-Ret.', fclPos);

  return points;
}

export function buildSeriesMensal(dre: DreGerencialResult): DreStudioSerieMensalPoint[] {
  return dre.periodos.map((periodo) => ({
    periodo,
    receitaOp: round2(dre.mensal['Total Entradas Operacionais']?.[periodo] || 0),
    impostos: round2(dre.mensal['Total de Impostos']?.[periodo] || 0),
    custosOp: round2(dre.mensal['Total Custos Operacionais']?.[periodo] || 0),
    despesasRateadas: round2(dre.mensal['Total Despesas Rateadas']?.[periodo] || 0),
    lucroAntesFcl: round2(dre.mensal['Lucro antes do FCL']?.[periodo] || 0),
    outrasEntradas: round2(dre.mensal['Outras Entradas']?.[periodo] || 0),
    investimentos: round2(dre.mensal['Total Investimentos']?.[periodo] || 0),
    fcl: round2(dre.mensal['Fluxo de Caixa Livre FCL']?.[periodo] || 0),
    retiradas: round2(dre.mensal['Total Retiradas dos Sócios']?.[periodo] || 0),
    fclAposRetiradas: round2(dre.mensal['FCL após Retiradas dos Sócios']?.[periodo] || 0),
  }));
}

export function buildHeatmapMatrix(
  rows: LancamentoUnificado[],
  periodos: string[],
  topN = 10
): { periodos: string[]; rows: DreStudioHeatmapRow[] } {
  const catMap = new Map<string, { total: number; valores: Record<string, number> }>();

  for (const r of rows || []) {
    if (r.classe === 'EXCLUIDO') continue;
    if (r.sinal >= 0) continue; // Matriz focada em saídas / custos por categoria
    const cat = r.categoria || r.dreBucket || 'Sem categoria';
    let entry = catMap.get(cat);
    if (!entry) {
      entry = { total: 0, valores: {} };
      catMap.set(cat, entry);
    }
    const mag = Math.abs(r.valor);
    entry.total = round2(entry.total + mag);
    entry.valores[r.periodo] = round2((entry.valores[r.periodo] || 0) + mag);
  }

  const orderedPeriodos = [...periodos].sort(comparePeriodoLabels);
  const matrixRows: DreStudioHeatmapRow[] = Array.from(catMap.entries())
    .map(([categoria, data]) => ({
      categoria,
      total: data.total,
      valores: data.valores,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, topN);

  return {
    periodos: orderedPeriodos,
    rows: matrixRows,
  };
}

export function buildFacetedDimensionOptions(
  baseRows: LancamentoUnificado[],
  dimensionFilters: DreStudioDimensionFilters = {}
): Record<DreStudioDimensionKey, DreStudioDimensionOption[]> {
  const activeFilterSets = new Map<DreStudioDimensionKey, Set<string>>();
  for (const [dim, vals] of Object.entries(dimensionFilters)) {
    if (!Array.isArray(vals) || vals.length === 0) continue;
    const normVals =
      dim === 'empresa'
        ? vals.map((v) => normalizeCompanyName(v)).filter(Boolean)
        : vals.map((v) => String(v));
    if (normVals.length > 0) {
      activeFilterSets.set(dim as DreStudioDimensionKey, new Set(normVals));
    }
  }

  const out = {} as Record<DreStudioDimensionKey, DreStudioDimensionOption[]>;

  for (const targetDim of ALL_DIMENSIONS) {
    const agg = new Map<string, { count: number; total: number }>();

    for (const r of baseRows || []) {
      if (r.classe === 'EXCLUIDO') continue;

      let passesOtherFilters = true;
      for (const [filterDim, allowedSet] of activeFilterSets.entries()) {
        if (filterDim === targetDim) continue;
        if (!allowedSet.has(getDimensionValue(r, filterDim))) {
          passesOtherFilters = false;
          break;
        }
      }
      if (!passesOtherFilters) continue;

      const val = getDimensionValue(r, targetDim) || 'Não informado';
      const cur = agg.get(val) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total = round2(cur.total + Math.abs(r.valor));
      agg.set(val, cur);
    }

    const list: DreStudioDimensionOption[] = Array.from(agg.entries()).map(([value, st]) => ({
      value,
      count: st.count,
      total: st.total,
    }));

    if (targetDim === 'periodo') {
      list.sort((a, b) => comparePeriodoLabels(a.value, b.value));
    } else {
      list.sort((a, b) => b.total - a.total || a.value.localeCompare(b.value, 'pt-BR'));
    }

    out[targetDim] = targetDim === 'fornecedor' ? list.slice(0, 150) : list;
  }

  return out;
}
