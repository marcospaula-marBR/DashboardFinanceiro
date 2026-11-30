import type { DreStudioChartType, DreStudioDimensionKey } from '@/types/dre-studio';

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
