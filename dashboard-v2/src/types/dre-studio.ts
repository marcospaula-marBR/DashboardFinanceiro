export type DreStudioRegime = 'competencia' | 'caixa' | 'previsao';

export type DreStudioValueMode = 'bruto' | 'liquido';

export type DreStudioClasse =
  | 'OPERACIONAL'
  | 'OUTRAS_ENTRADAS'
  | 'INVESTIMENTO'
  | 'NAO_OPERACIONAL_FCL'
  | 'EXCLUIDO';

export type DreStudioFclRole =
  | 'INTERMEDIACAO_RECEITA'
  | 'MUTUO_ENTRADA'
  | 'DIVIDENDOS'
  | 'INTERMEDIACAO_SAIDA'
  | 'MUTUO_SAIDA';

export type DreStudioOrigem = 'BASE_FIXA' | 'OMIE';

export type DreStudioDimensionKey =
  | 'empresa'
  | 'contaDre'
  | 'categoria'
  | 'projeto'
  | 'departamento'
  | 'fornecedor'
  | 'contaCorrente'
  | 'conciliacao'
  | 'periodo';

export type DreStudioChartType =
  | 'waterfall'
  | 'line'
  | 'bar'
  | 'treemap'
  | 'donut'
  | 'heatmap';

export type DreStudioConciliacaoFilter = 'all' | 'conciliado' | 'pendente';

export interface DreStudioDrillStep {
  dim: DreStudioDimensionKey;
  value: string;
}

export type DreStudioDimensionFilters = Partial<Record<DreStudioDimensionKey, string[]>>;

export interface DreStudioDimensionOption {
  value: string;
  count: number;
  total: number;
}

export interface DreStudioImpostosRetidos {
  ir: number;
  iss: number;
  pis: number;
  cofins: number;
  csll: number;
  inss: number;
  total: number;
}

export interface DreStudioRateio {
  departamento: string;
  valor: number;
  valor_bruto: number;
  percentual: number;
}

export interface RawManualDreRow {
  id: string;
  empresa: string;
  departamento?: string | null;
  conta_dre?: string | null;
  projeto?: string | null;
  categoria?: string | null;
  periodo: string;
  valor: number | string | null;
  fonte?: string | null;
}

export interface RawOmieStudioRow {
  id: string;
  empresa_id: string;
  empresa_nome: string;
  omie_id: number;
  tipo_registro: string;
  departamento_nome?: string | null;
  status?: string | null;
  valor_documento?: number | string | null;
  valor_pago?: number | string | null;
  valor_alocado?: number | string | null;
  valor_alocado_bruto?: number | string | null;
  sinal?: number | null;
  data_emissao?: string | null;
  data_registro?: string | null;
  data_vencimento?: string | null;
  data_previsao?: string | null;
  data_pagamento?: string | null;
  conciliado?: boolean | null;
  data_conciliacao?: string | null;
  situacao_extrato?: string | null;
  categoria_codigo?: string | null;
  categoria_nome?: string | null;
  codigo_dre?: string | null;
  conta_dre?: string | null;
  sinal_dre?: string | null;
  nao_exibir_dre?: boolean | null;
  projeto_nome?: string | null;
  cliente_fornecedor?: string | null;
  cnpj_cpf?: string | null;
  conta_corrente_nome?: string | null;
  numero_documento?: string | null;
  numero_parcela?: string | null;
  chave_nfe?: string | null;
  contrato_omie?: string | null;
  observacao?: string | null;
  impostos_retidos?: DreStudioImpostosRetidos | null;
  rateios?: DreStudioRateio[] | null;
  raw_meta?: Record<string, unknown> | null;
}

export interface LancamentoUnificado {
  id: string;
  origem: DreStudioOrigem;
  historicoConsolidado: boolean;
  empresa: string;
  empresaId: string;
  omieId?: number;
  tipoRegistro?: string;
  dataEfetiva: string;
  dataRegistro?: string;
  dataPagamento?: string;
  dataVencimento?: string;
  dataPrevisao?: string;
  dataEmissao?: string;
  periodo: string;
  contaDre: string;
  contaDreOriginal: string;
  categoria: string;
  categoriaOriginal: string;
  categoriaCodigo?: string;
  dreBucket: string;
  classe: DreStudioClasse;
  fclRole?: DreStudioFclRole;
  projeto: string;
  departamento: string;
  fornecedor: string;
  cnpjCpf?: string;
  contaCorrente: string;
  status: string;
  conciliado: boolean | null;
  dataConciliacao?: string;
  situacaoExtrato: string;
  valor: number;
  valorBruto: number;
  valorPago: number;
  valorDocumento: number;
  sinal: 1 | -1;
  numeroDocumento?: string;
  numeroParcela?: string;
  contratoOmie?: string;
  chaveNfe?: string;
  observacao?: string;
  impostosRetidos?: DreStudioImpostosRetidos;
  rateios?: DreStudioRateio[];
  autorInclusao?: string;
  baixasQtd?: number;
}

export interface DreGerencialLinha {
  key: string;
  titulo: string;
  secao:
    | 'ENTRADAS_OPERACIONAIS'
    | 'IMPOSTOS'
    | 'CUSTOS_OPERACIONAIS'
    | 'DESPESAS_RATEADAS'
    | 'RESULTADO'
    | 'OUTRAS_ENTRADAS'
    | 'INVESTIMENTOS'
    | 'FCL'
    | 'ABAIXO_LINHA_RETIRADAS';
  tipo: 'linha' | 'subtotal' | 'indicador';
  total: number;
  mensal: Record<string, number>;
  sinalDisplay: 1 | -1 | 0;
  drillBucket?: string;
  nota?: string;
}

export interface DreFclBreakdown {
  lucroAntesFcl: number;
  outrasEntradasOperacionais: number;
  intermediacaoReceitas: number;
  mutuoEntradas: number;
  totalOutrasEntradas: number;
  totalInvestimentos: number;
  fcl: number;
  dividendosTotal: number;
  dividendosConsiderados: number;
  intermediacaoSaidas: number;
  mutuoSaidas: number;
  totalRetiradas: number;
  fclAposRetiradas: number;
}

export interface DreGerencialResult {
  linhas: DreGerencialLinha[];
  totais: Record<string, number>;
  mensal: Record<string, Record<string, number>>;
  periodos: string[];
  isConsolidado: boolean;
  excludeSharedExpenses: boolean;
  fclBreakdown: DreFclBreakdown;
}

export interface DreStudioIndicador {
  id: string;
  label: string;
  valor: number | null;
  unidade: 'currency' | 'percent' | 'days' | 'number';
  formula: string;
  origem: string;
  variacaoAbs?: number | null;
  variacaoPct?: number | null;
  estimativa?: boolean;
  detalhe?: string;
}

export interface DreStudioPivotRow {
  dimension: DreStudioDimensionKey;
  key: string;
  label: string;
  entradas: number;
  saidas: number;
  liquido: number;
  qtd: number;
  conciliadosQtd: number;
  pendentesQtd: number;
  historicoQtd: number;
  valorConciliado: number;
  valorPendente: number;
  pctConciliado: number | null;
  participacaoPct: number;
  hasHistoricalOnly: boolean;
}

export interface DreStudioConciliacaoConta {
  contaCorrente: string;
  empresa: string;
  totalPagos: number;
  conciliadosQtd: number;
  pendentesQtd: number;
  valorPago: number;
  valorConciliado: number;
  valorPendente: number;
  pctConciliadoValor: number;
}

export interface DreStudioConciliacaoResumo {
  totalElegiveis: number;
  conciliadosQtd: number;
  pendentesQtd: number;
  semExtratoQtd: number;
  historicoQtd: number;
  valorElegivel: number;
  valorConciliado: number;
  valorPendente: number;
  pctQtd: number;
  pctValor: number;
  porContaCorrente: DreStudioConciliacaoConta[];
}

export interface DreStudioSerieMensalPoint {
  periodo: string;
  receitaOp: number;
  custosOp: number;
  despesasRateadas: number;
  impostos: number;
  lucroAntesFcl: number;
  outrasEntradas: number;
  investimentos: number;
  fcl: number;
  retiradas: number;
  fclAposRetiradas: number;
}

export interface DreStudioWaterfallPoint {
  step: string;
  base: number;
  valor: number;
  valorReal: number;
  tipo: 'positivo' | 'negativo' | 'subtotal' | 'neutro';
}

export interface DreStudioHeatmapRow {
  categoria: string;
  total: number;
  valores: Record<string, number>;
}

export interface DreStudioSummaryResponse {
  meta: {
    regime: DreStudioRegime;
    valueMode: DreStudioValueMode;
    dateStart: string;
    dateEnd: string;
    totalRegistros: number;
    hasHistoricalConsolidated: boolean;
    availableEmpresas: string[];
    periodos: string[];
    cached: boolean;
    generatedAt: string;
  };
  dre: DreGerencialResult;
  indicadores: DreStudioIndicador[];
  conciliacao: DreStudioConciliacaoResumo;
  pivot: {
    dimension: DreStudioDimensionKey;
    rows: DreStudioPivotRow[];
    suggestedNext: DreStudioDimensionKey[];
  };
  charts: {
    waterfall: DreStudioWaterfallPoint[];
    seriesMensal: DreStudioSerieMensalPoint[];
    heatmap: {
      periodos: string[];
      rows: DreStudioHeatmapRow[];
    };
  };
  dimensionOptions: Record<DreStudioDimensionKey, DreStudioDimensionOption[]>;
  parity?: DreStudioParityResponse;
}

export interface DreStudioLedgerResponse {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasHistoricalConsolidated: boolean;
  items: LancamentoUnificado[];
}

export interface DreStudioSavedView {
  id: string;
  nome: string;
  createdAt: string;
  regime: DreStudioRegime;
  valueMode: DreStudioValueMode;
  dateStart: string;
  dateEnd: string;
  empresas: string[];
  excludeSharedExpenses: boolean;
  activeDimensions: DreStudioDimensionKey[];
  drillPath: DreStudioDrillStep[];
  dimensionFilters?: DreStudioDimensionFilters;
  conciliadoFilter: DreStudioConciliacaoFilter;
  chartType: DreStudioChartType;
  activeTab: 'canvas' | 'dre' | 'conciliacao' | 'indicadores' | 'lancamentos' | 'validacao';
}

export type DreStudioParityStatus =
  | 'CONFERIDO'
  | 'CONFERIDO_COM_RESSALVAS'
  | 'DIVERGENCIA'
  | 'SEM_INTERSECAO';

export type RawDreSnapshotRow = Record<string, string | number | null | undefined>;

export interface DreStudioParityLine {
  key: string;
  titulo: string;
  studioVal: number;
  legacyVal: number;
  diffAbs: number;
  diffPct: number | null;
  dentroTolerancia: boolean;
  destaque?: boolean;
}

export interface DreStudioParityCompanyRow {
  empresa: string;
  receitaStudio: number;
  receitaLegacy: number;
  diffReceitaAbs: number;
  lucroStudio: number;
  lucroLegacy: number;
  diffLucroAbs: number;
  fclStudio: number;
  fclLegacy: number;
  diffFclAbs: number;
  fclPosStudio: number;
  fclPosLegacy: number;
  diffFclPosAbs: number;
  status: DreStudioParityStatus;
}

export interface DreStudioParityMonthRow {
  periodo: string;
  receitaStudio: number;
  receitaLegacy: number;
  diffReceitaAbs: number;
  lucroStudio: number;
  lucroLegacy: number;
  diffLucroAbs: number;
  fclStudio: number;
  fclLegacy: number;
  diffFclAbs: number;
}

export interface DreStudioReadinessItem {
  id: string;
  label: string;
  ok: boolean;
  detalhe: string;
}

export interface DreStudioParityResponse {
  status: DreStudioParityStatus;
  snapshotId: number | null;
  snapshotCreatedAt: string | null;
  periodosComuns: string[];
  periodosSomenteStudio: string[];
  cmcIgnoradoSnapshot: number;
  toleranciaReais: number;
  resumoDivergencia: {
    receitaAbs: number;
    receitaPct: number | null;
    lucroAbs: number;
    fclAbs: number;
    fclPosAbs: number;
  };
  linhas: DreStudioParityLine[];
  porEmpresa: DreStudioParityCompanyRow[];
  porMes: DreStudioParityMonthRow[];
  observacoes: string[];
  checklistProntidao: DreStudioReadinessItem[];
  canvasHasExtraFilters?: boolean;
  canvasFilterLabels?: string[];
  cached: boolean;
  generatedAt: string;
}

export interface DreStudioCalcItem {
  id: string;
  title: string;
  value: number;
  type: 'entrada' | 'saida';
  source: 'card' | 'dre' | 'pivot';
  syncKey?: string;
  pivotDimension?: DreStudioDimensionKey;
}

export interface DreStudioCalcSummary {
  count: number;
  runningTotal: number;
  totalSumAbs: number;
  hasEntrada: boolean;
  hasSaida: boolean;
  isMixed: boolean;
  finalDisplayTotal: number;
}
