import type {
  DreGerencialLinha,
  DreGerencialResult,
  DreStudioCalcItem,
  DreStudioCalcSummary,
  DreStudioDimensionKey,
  DreStudioPivotRow,
} from '@/types/dre-studio';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function getDreLineCalcType(
  linha: Pick<DreGerencialLinha, 'sinalDisplay'>
): 'entrada' | 'saida' {
  return linha.sinalDisplay < 0 ? 'saida' : 'entrada';
}

export function getPivotRowCalcPayload(row: DreStudioPivotRow): DreStudioCalcItem {
  let type: 'entrada' | 'saida';
  let value: number;
  if (row.entradas > 0 && row.saidas === 0) {
    type = 'entrada';
    value = round2(row.entradas);
  } else if (row.saidas > 0 && row.entradas === 0) {
    type = 'saida';
    value = round2(row.saidas);
  } else {
    type = row.liquido >= 0 ? 'entrada' : 'saida';
    value = round2(Math.abs(row.liquido));
  }

  return {
    id: `pivot-${row.dimension}-${row.key}`,
    title: row.label,
    value,
    type,
    source: 'pivot',
    syncKey: row.key,
    pivotDimension: row.dimension,
  };
}

export function computeExpressCalculator(items: DreStudioCalcItem[]): DreStudioCalcSummary {
  if (!items || items.length === 0) {
    return {
      count: 0,
      runningTotal: 0,
      totalSumAbs: 0,
      hasEntrada: false,
      hasSaida: false,
      isMixed: false,
      finalDisplayTotal: 0,
    };
  }

  let runningTotal = 0;
  let totalSumAbs = 0;
  let hasEntrada = false;
  let hasSaida = false;

  for (const item of items) {
    const val = Number.isFinite(item.value) ? item.value : 0;
    totalSumAbs += Math.abs(val);
    if (item.type === 'entrada') {
      runningTotal += val;
      hasEntrada = true;
    } else {
      runningTotal -= val;
      hasSaida = true;
    }
  }

  runningTotal = round2(runningTotal);
  totalSumAbs = round2(totalSumAbs);
  const isMixed = hasEntrada && hasSaida;

  let finalDisplayTotal = 0;
  if (isMixed) {
    finalDisplayTotal = runningTotal;
  } else if (hasSaida && !hasEntrada) {
    finalDisplayTotal = totalSumAbs;
  } else {
    finalDisplayTotal = runningTotal;
  }

  return {
    count: items.length,
    runningTotal,
    totalSumAbs,
    hasEntrada,
    hasSaida,
    isMixed,
    finalDisplayTotal: round2(finalDisplayTotal),
  };
}

function resolveCardLiveValue(id: string, dre: DreGerencialResult): number | null {
  switch (id) {
    case 'card-receita':
      return round2(dre.totais['Total Entradas Operacionais'] || 0);
    case 'card-saidas':
      return round2(
        (dre.totais['Total de Impostos'] || 0) +
          (dre.totais['Total Custos Operacionais'] || 0) +
          (dre.totais['Total Despesas Rateadas'] || 0)
      );
    case 'card-lucro':
      return round2(dre.totais['Lucro antes do FCL'] || 0);
    case 'card-fcl':
      return round2(dre.totais['Fluxo de Caixa Livre FCL'] || 0);
    case 'card-fcl-pos':
      return round2(dre.totais['FCL após Retiradas dos Sócios'] || 0);
    default:
      return null;
  }
}

export function syncCalcItemsWithLiveData(
  items: DreStudioCalcItem[],
  dre: DreGerencialResult | null,
  pivotRows?: DreStudioPivotRow[],
  activePivotDim?: DreStudioDimensionKey
): DreStudioCalcItem[] {
  if (!items || items.length === 0) return items;

  const pivotByKey = new Map<string, DreStudioPivotRow>();
  if (pivotRows && activePivotDim) {
    for (const r of pivotRows) {
      pivotByKey.set(r.key, r);
    }
  }

  return items.map((item) => {
    if (item.source === 'card' && dre) {
      const live = resolveCardLiveValue(item.id, dre);
      if (live !== null) {
        return { ...item, value: live };
      }
      return item;
    }

    if (item.source === 'dre' && dre && item.syncKey) {
      if (Object.prototype.hasOwnProperty.call(dre.totais, item.syncKey)) {
        return { ...item, value: round2(dre.totais[item.syncKey] ?? 0) };
      }
      return item;
    }

    if (item.source === 'pivot' && item.syncKey && activePivotDim && item.pivotDimension === activePivotDim) {
      const matched = pivotByKey.get(item.syncKey);
      if (matched) {
        const refreshed = getPivotRowCalcPayload(matched);
        return { ...item, value: refreshed.value, type: refreshed.type };
      }
      return { ...item, value: 0 };
    }

    return item;
  });
}
