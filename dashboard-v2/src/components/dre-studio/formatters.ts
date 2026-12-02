import type {
  DreGerencialLinha,
  DreStudioChartType,
  DreStudioDimensionKey,
} from '@/types/dre-studio';

export function computeDreLineAverage(
  linha: Pick<DreGerencialLinha, 'tipo' | 'total' | 'mensal'>,
  periodos: string[]
): number {
  if (!periodos || periodos.length === 0) return 0;
  if (linha.tipo === 'indicador') {
    const sum = periodos.reduce((acc, p) => acc + (linha.mensal?.[p] ?? 0), 0);
    return sum / periodos.length;
  }
  return (linha.total || 0) / periodos.length;
}

export function formatBrl(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (compact) {
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    if (abs >= 1_000_000) {
      return `${sign}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}M`;
    }
    if (abs >= 1_000) {
      return `${sign}R$ ${(abs / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k`;
    }
  }
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatPercent(value: number | null | undefined, showPlus = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = showPlus && value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export function formatIsoDateBr(iso?: string | null): string {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!match) return s;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function computeDaysDiff(fromIso?: string | null, toIso?: string | null): number | null {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

function simpleTruncateAxisLabel(label: string, maxLen: number): string {
  if (label.length <= maxLen) return label;
  return `${label.slice(0, Math.max(1, maxLen - 2)).trimEnd()}…`;
}

function longestCommonPrefixLength(items: string[]): number {
  if (items.length === 0) return 0;
  let prefixLen = items[0].length;
  for (let i = 1; i < items.length; i++) {
    const cur = items[i];
    let j = 0;
    const limit = Math.min(prefixLen, cur.length);
    while (j < limit && items[0][j] === cur[j]) j++;
    prefixLen = j;
    if (prefixLen === 0) break;
  }
  return prefixLen;
}

function extractTailWithSeparator(label: string, lcp: number, maxLen: number): string {
  const maxTail = Math.max(4, maxLen - 8);
  const rawSep = Math.max(
    label.lastIndexOf(' - ', lcp),
    label.lastIndexOf(' ', Math.max(0, lcp - 1)),
    label.lastIndexOf('/', Math.max(0, lcp - 1)),
    label.lastIndexOf('-', Math.max(0, lcp - 1))
  );
  if (rawSep > 4 && label.length - rawSep <= maxTail) {
    return label.slice(rawSep);
  }
  const tail = label.slice(lcp);
  return tail.length <= maxTail ? tail : tail.slice(-maxTail);
}

function disambiguateAxisLabel(label: string, lcp: number, maxLen: number): string {
  if (label.length <= maxLen) return label;

  if (label.length - lcp <= Math.max(4, maxLen - 10)) {
    const tail = extractTailWithSeparator(label, lcp, maxLen);
    const sep = tail.startsWith(' ') || tail.startsWith('-') || tail.startsWith('/') ? '' : ' ';
    const prefixBudget = Math.max(3, maxLen - tail.length - sep.length - 1);
    const prefix = label.slice(0, prefixBudget).trimEnd();
    return `${prefix}…${sep}${tail}`.slice(0, maxLen);
  }

  const headBudget = Math.max(4, Math.floor((maxLen - 4) / 3));
  const head = `${label.slice(0, headBudget).trimEnd()}…`;
  const midStart = Math.max(headBudget, lcp - 1);
  const remaining = Math.max(3, maxLen - head.length);
  const endsAtStringEnd = midStart + remaining >= label.length;
  if (endsAtStringEnd) {
    return `${head}${label.slice(midStart)}`.slice(0, maxLen);
  }
  const midSlice = label.slice(midStart, midStart + Math.max(2, remaining - 1)).trimEnd();
  return `${head}${midSlice}…`.slice(0, maxLen);
}

/**
 * Generates compact X-axis labels while guaranteeing uniqueness when distinct
 * items share the same leading prefix (e.g. "Galpão Ribeirópolis - 643" vs "647").
 */
export function buildUniqueAxisLabels(labels: string[], maxLen = 22): Map<string, string> {
  const uniqueLabels = Array.from(new Set(labels));
  const result = new Map<string, string>();
  if (uniqueLabels.length === 0) return result;

  const collisionGroups = new Map<string, string[]>();
  for (const label of uniqueLabels) {
    const base = simpleTruncateAxisLabel(label, maxLen);
    const group = collisionGroups.get(base);
    if (group) group.push(label);
    else collisionGroups.set(base, [label]);
  }

  const candidateMap = new Map<string, string>();
  for (const [base, group] of collisionGroups.entries()) {
    if (group.length === 1) {
      candidateMap.set(group[0], base);
      continue;
    }
    const lcp = longestCommonPrefixLength(group);
    for (const label of group) {
      candidateMap.set(label, disambiguateAxisLabel(label, lcp, maxLen));
    }
  }

  const usedValues = new Set<string>();
  for (const label of uniqueLabels) {
    let candidate = candidateMap.get(label) || simpleTruncateAxisLabel(label, maxLen);
    if (usedValues.has(candidate)) {
      let counter = 2;
      while (true) {
        const suffix = ` (${counter})`;
        const trimmedBase = candidate.slice(0, Math.max(1, maxLen - suffix.length)).trimEnd();
        const attempt = `${trimmedBase}${suffix}`;
        if (!usedValues.has(attempt)) {
          candidate = attempt;
          break;
        }
        counter += 1;
      }
    }
    usedValues.add(candidate);
    result.set(label, candidate);
  }

  return result;
}

export interface DimensionMeta {
  key: DreStudioDimensionKey;
  label: string;
  shortDesc: string;
}

export const DIMENSION_CATALOG: DimensionMeta[] = [
  { key: 'empresa', label: 'Empresa', shortDesc: 'Mar Brasil, DZM, G2, Conectius, Ybox' },
  { key: 'contaDre', label: 'Conta DRE', shortDesc: 'Grupos gerenciais oficiais' },
  { key: 'categoria', label: 'Categoria', shortDesc: 'Plano próprio de cada empresa no Omie' },
  { key: 'projeto', label: 'Projeto / Contrato', shortDesc: 'Contratos públicos e privados' },
  { key: 'departamento', label: 'Departamento', shortDesc: 'Centros de custo e rateios' },
  { key: 'fornecedor', label: 'Fornecedor / Cliente', shortDesc: 'Beneficiários e pagadores Omie' },
  { key: 'contaCorrente', label: 'Conta Bancária', shortDesc: 'Contas e cartões Omie' },
  { key: 'conciliacao', label: 'Conciliação Bancária', shortDesc: 'Status real no extrato Omie' },
  { key: 'periodo', label: 'Mês / Período', shortDesc: 'Evolução mensal cronológica' },
];

export const DIMENSION_LABELS: Record<DreStudioDimensionKey, string> = {
  empresa: 'Empresa',
  contaDre: 'Conta DRE',
  categoria: 'Categoria',
  projeto: 'Projeto',
  departamento: 'Departamento',
  fornecedor: 'Fornecedor / Cliente',
  contaCorrente: 'Conta Bancária',
  conciliacao: 'Conciliação',
  periodo: 'Período',
};

export interface ChartMeta {
  type: DreStudioChartType;
  label: string;
  subtitle: string;
}

export const CHART_CATALOG: ChartMeta[] = [
  { type: 'waterfall', label: 'Cascata (Waterfall)', subtitle: 'Ponte Receita → FCL Pós-Retiradas' },
  { type: 'bar', label: 'Barras Comparativas', subtitle: 'Entradas × Saídas por dimensão' },
  { type: 'line', label: 'Linha Temporal', subtitle: 'Evolução mensal de Receita, Lucro e FCL' },
  { type: 'treemap', label: 'Treemap', subtitle: 'Peso proporcional dos grupos' },
  { type: 'donut', label: 'Rosca (Top 5)', subtitle: 'Concentração percentual com valores' },
  { type: 'heatmap', label: 'Heatmap Mês × Categoria', subtitle: 'Sazonalidade das 10 maiores saídas' },
];

export interface ReadyTemplateMeta {
  id: string;
  titulo: string;
  subtitulo: string;
  tag: string;
  activeTab: 'canvas' | 'dre' | 'conciliacao' | 'indicadores' | 'lancamentos';
  dimensions: DreStudioDimensionKey[];
  chartType: DreStudioChartType;
  conciliadoFilter?: 'all' | 'conciliado' | 'pendente';
}

export const READY_TEMPLATES: ReadyTemplateMeta[] = [
  {
    id: 'dre-completo',
    titulo: 'DRE Gerencial Completo',
    subtitulo: 'Estrutura oficial com Lucro antes do FCL e faixa Retiradas dos Sócios',
    tag: 'Visão Diretoria',
    activeTab: 'dre',
    dimensions: ['contaDre'],
    chartType: 'waterfall',
  },
  {
    id: 'onde-foi-dinheiro',
    titulo: 'Onde foi o dinheiro?',
    subtitulo: 'Cascata da Receita Operacional até o FCL após Retiradas dos Sócios',
    tag: 'Waterfall + Categorias',
    activeTab: 'canvas',
    dimensions: ['contaDre', 'categoria'],
    chartType: 'waterfall',
  },
  {
    id: 'conciliacao-omie',
    titulo: 'Conciliação Bancária Real',
    subtitulo: 'Pendências reais do extrato Omie por conta corrente e lançamentos',
    tag: 'Extrato Omie',
    activeTab: 'conciliacao',
    dimensions: ['contaCorrente', 'conciliacao'],
    chartType: 'bar',
    conciliadoFilter: 'pendente',
  },
  {
    id: 'comparar-empresas',
    titulo: 'Comparar Empresas',
    subtitulo: 'Entradas, saídas, líquido e aderência por empresa do grupo',
    tag: 'Consolidado',
    activeTab: 'canvas',
    dimensions: ['empresa', 'contaDre'],
    chartType: 'bar',
  },
  {
    id: 'raio-x-fornecedores',
    titulo: 'Raio-X de Fornecedores',
    subtitulo: 'Concentração de gastos, recorrência e detalhamento de notas',
    tag: 'Granularidade',
    activeTab: 'canvas',
    dimensions: ['fornecedor', 'categoria'],
    chartType: 'treemap',
  },
];

const SINGLE_FILTER_DEFAULT_AXIS: Record<DreStudioDimensionKey, DreStudioDimensionKey> = {
  empresa: 'contaDre',
  periodo: 'contaDre',
  contaDre: 'categoria',
  categoria: 'fornecedor',
  contaCorrente: 'categoria',
  projeto: 'categoria',
  departamento: 'categoria',
  fornecedor: 'categoria',
  conciliacao: 'contaCorrente',
};

export function getDefaultCanvasDimensionForFilter(
  dim: DreStudioDimensionKey,
  selectedCount: number
): DreStudioDimensionKey {
  if (selectedCount > 1) return dim;
  return SINGLE_FILTER_DEFAULT_AXIS[dim] || 'categoria';
}

export function shouldPreferBarChartForFilter(dim: DreStudioDimensionKey): boolean {
  return (
    dim === 'contaCorrente' ||
    dim === 'projeto' ||
    dim === 'departamento' ||
    dim === 'fornecedor' ||
    dim === 'categoria' ||
    dim === 'conciliacao'
  );
}
