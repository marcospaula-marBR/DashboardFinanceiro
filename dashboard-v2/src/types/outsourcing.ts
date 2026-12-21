export interface CustomColumn {
  id: string;
  label: string;
}

export type OutsourcingEmployeeType = 'CLT';
export type EmployeeType = 'CLT' | 'Estagio' | 'Outro';

export interface OutsourcingRow {
  id: string;
  employeeId?: string;
  name: string;
  location: string;
  employeeType: EmployeeType;
  isManual: boolean;
  valorBruto: number;
  valorDesconto: number;
  valorLiquido: number;
  valorBonus: number;
  valorComissao: number;
  valorAjudaCusto: number;
  valorVR: number;
  valorVT: number;
  valorSeguro: number;
  valorFGTS: number;
  valorGPS: number;
  valorDecTerceiro: number;
  valorFerias: number;
  valorOutros: number;
  valorEmprestimo: number;
  customValues: Record<string, number>;
}

export interface RepassLine {
  id: string;
  date: string;
  bank: string;
  amount: number;
  notes: string;
}

export type OutsourcingAuditAction =
  | 'SAVE'
  | 'IMPORT_PDF'
  | 'IMPORT_XLSX'
  | 'IMPORT_REPASSES_AI'
  | 'IMPORT_OMIE_ADVANCES'
  | 'OMIE_CONTA_PAGAR'
  | 'OMIE_DZM_OS'
  | 'OMIE_DZM_NFSE'
  | 'OVERWRITE_DETECTED'
  | 'RESTORE_SNAPSHOT'
  | 'RESET'
  | 'SYNC_PEOPLE';

export type OmieAdvanceMatchMode = 'lte_target' | 'closest_abs';

export interface OmieAdvanceCandidate {
  nCodTitulo: number;
  date: string;
  dataVencimento: string;
  dataRegistroAtual: string;
  amount: number;
  nCodCC: number | null;
  accountDescription: string;
  bank: string;
  obs: string;
  status: string;
  usedInCompetencia: string | null;
  inDateWindow: boolean;
}

export interface OmieAdvanceOptimizationResult {
  selectedIds: number[];
  selectedSum: number;
  targetAmount: number;
  remainingAfterSelection: number;
  coveragePct: number;
  isExactMatch: boolean;
  mode: OmieAdvanceMatchMode;
  explanation: string;
}

export interface OmieAdvanceReclassifyItemResult {
  codigoLancamentoOmie: number;
  status: 'updated_both' | 'updated_category_only' | 'simulated' | 'failed';
  message: string;
}

export interface OmieAdvanceReclassifySummary {
  simulated: boolean;
  total: number;
  updatedBoth: number;
  updatedCategoryOnly: number;
  failed: number;
  targetCategoryCode: string;
  targetDataEntradaBr: string;
  results: OmieAdvanceReclassifyItemResult[];
}

export interface OutsourcingOmiePayableInput {
  competencia: string;
  valorDocumento: number;
  codigoClienteFornecedor: number;
  codigoCategoria: string;
  dataVencimento: string;
  dataEmissao: string;
  dataEntrada?: string;
  idContaCorrente?: number | null;
  codigoProjeto?: number | null;
  codigoDepartamento?: string | null;
  numeroDocumento?: string;
  observacao?: string;
  clientRequestId?: string;
}

export interface OutsourcingOmiePayablePayload {
  codigo_lancamento_integracao: string;
  codigo_cliente_fornecedor: number;
  data_vencimento: string;
  data_previsao: string;
  data_emissao: string;
  data_entrada: string;
  valor_documento: number;
  codigo_categoria: string;
  numero_documento?: string;
  observacao?: string;
  id_conta_corrente?: number;
  codigo_projeto?: number;
  distribuicao?: Array<{
    cCodDep: string;
    nPerDep: number;
  }>;
}

export interface OutsourcingOmiePayableReceipt {
  simulated: boolean;
  codigoLancamentoOmie: number | null;
  codigoLancamentoIntegracao: string;
  valorDocumento: number;
  dataVencimento: string;
  numeroDocumento: string;
  empresa: string;
  categoriaCodigo: string;
  categoriaDescricao: string;
  fornecedorCodigo: number;
  fornecedorNome: string;
  contaCorrenteId: number | null;
  contaCorrenteDescricao: string | null;
  projetoCodigo: number | null;
  projetoNome: string | null;
  createdAt: string;
}

export interface OutsourcingDzmOsInput {
  competencia: string;
  valorTotal: number;
  dataCompetencia?: string;
  dataPrevisao: string;
  dataVencimento: string;
  codigoCliente?: number;
  codigoCategoria?: string;
  idContaCorrente?: number;
  codigoProjeto?: number;
  codigoDepartamento?: string;
  codigoServico?: number;
  codigoServicoMunicipal?: string;
  codigoServicoLC116?: string;
  etapa?: '10' | '50';
  descricaoServico: string;
  dadosAdicionaisNf?: string;
  clientRequestId?: string;
}

export interface OutsourcingDzmOsReceipt {
  simulated: boolean;
  codigoOsOmie: number | null;
  numeroOsOmie: string | null;
  codigoIntegracaoOs: string;
  etapa: string;
  valorTotal: number;
  dataCompetencia: string;
  dataPrevisao: string;
  dataVencimento: string;
  empresaEmissora: string;
  clienteNome: string;
  categoriaCodigo: string;
  contaCorrenteId: number;
  contaCorrenteDescricao: string;
  projetoCodigo: number;
  projetoNome: string;
  departamentoCodigo: string;
  departamentoNome: string;
  servicoCodigo: number;
  servicoMunicipal: string;
  createdAt: string;
}

export interface DzmOpenOsSummary {
  codigoOsOmie: number;
  numeroOsOmie: string;
  codigoIntegracaoOs: string;
  etapa: string;
  faturada: boolean;
  cancelada: boolean;
  valorTotal: number;
  dataPrevisao: string;
  dataVencimento: string;
  dataCompetenciaRps: string;
  contaCorrenteId: number | null;
  projetoCodigo: number | null;
  departamentoCodigo: string | null;
  categoriaCodigo: string;
  descricaoServico: string;
  matchesCompetencia: boolean;
}

export interface DzmNfseCrAdjustmentResult {
  attempted: boolean;
  adjusted: boolean;
  pendingCr: boolean;
  codigoLancamentoOmie: number | null;
  numeroDocumento: string | null;
  dataRegistroAnterior: string | null;
  dataRegistroAplicada: string | null;
  projetoAplicado?: number | null;
  departamentoAplicado?: string | null;
  error?: string | null;
}

export interface DzmNfseReceipt {
  simulated: boolean;
  codigoOsOmie: number;
  numeroOsOmie: string | null;
  codigoIntegracaoOs: string;
  statusFaturamento: string;
  descricaoFaturamento: string;
  faturada: boolean;
  numeroNfse: string | null;
  numeroRps: string | null;
  statusRps: string | null;
  urlNfse: string | null;
  urlPdfNfse: string | null;
  mensagensPrefeitura: string[];
  crAdjustment: DzmNfseCrAdjustmentResult;
  createdAt: string;
}

export type AiRepassWarningCode =
  | 'possible_duplicate_existing'
  | 'possible_duplicate_batch'
  | 'bank_missing'
  | 'bank_mapped_other'
  | 'date_missing'
  | 'amount_zero_or_invalid';

export interface RawAiRepassCandidate {
  date?: string | null;
  bank?: string | null;
  amount?: number | string | null;
  notes?: string | null;
  confidence?: 'high' | 'medium' | 'low';
  sourceLabel?: string | null;
}

export interface AnalyzedAiRepassItem {
  tempId: string;
  date: string;
  bank: string;
  amount: number;
  notes: string;
  selected: boolean;
  confidence: 'high' | 'medium' | 'low';
  warnings: AiRepassWarningCode[];
  isDuplicateOfExisting: boolean;
  isDuplicateInBatch: boolean;
  originalBank?: string;
  sourceLabel?: string;
}

export interface OutsourcingAuditActor {
  userId: string | null;
  userName: string;
  userEmail: string | null;
  role: string;
  organizationId: string | null;
  source?: 'supabase_auth' | 'operator_override' | 'system_fallback';
}

export interface OutsourcingAuditMetrics {
  rowsCount: number;
  valorBruto: number;
  valorDesconto: number;
  valorLiquido: number;
  valorVR: number;
  valorVT: number;
  valorFGTS: number;
  valorGPS: number;
  subtotal: number;
  taxRate: number;
  calculatedTax: number;
  calculatedAdminFee: number;
  totalApuradoBruto: number;
  repassCount: number;
  totalRepassado: number;
}

export interface OutsourcingAuditLogEntry {
  id: string;
  timestamp: string;
  competencia: string;
  action: OutsourcingAuditAction;
  summary: string;
  details?: string;
  metrics?: OutsourcingAuditMetrics;
  oldMetrics?: OutsourcingAuditMetrics | null;
  actor?: OutsourcingAuditActor;
}

export interface OutsourcingCompetenceConfig {
  taxInputMode: 'rate' | 'amount';
  taxRate: number;
  taxFixedAmount: number;
  adminFeeMode: 'rate' | 'amount';
  adminFeeRate: number;
  adminFeeFixedAmount: number;
  repassLines: RepassLine[];
  customColumns: CustomColumn[];
  rows: OutsourcingRow[];
  saved_at?: string;
  last_people_sync_at?: string | null;
  is_test?: boolean;
}

export interface OutsourcingSnapshot {
  id: string;
  competencia: string;
  created_at: string;
  label: string;
  reason: string;
  metrics: OutsourcingAuditMetrics;
  data: OutsourcingCompetenceConfig;
  actor?: OutsourcingAuditActor;
}

export interface OutsourcingBlockedRowInfo {
  name: string;
  reason: string;
}

export interface OutsourcingSanitizeResult {
  validRows: OutsourcingRow[];
  blockedPjRows: OutsourcingBlockedRowInfo[];
}

export interface OutsourcingPeopleMonthlyCostPayload {
  employee_id: string;
  competencia: string;
  valor_fixo: number;
  valor_bonus: number;
  valor_comissao: number;
  valor_ajuda_custo: number;
  valor_incentivos: number;
  valor_liquido: number;
  verbas_adicionais: {
    valor_bruto: number;
    valor_desconto: number;
    valor_liquido: number;
    valor_vr: number;
    valor_vt: number;
    valor_seguro: number;
    valor_fgts: number;
    valor_gps: number;
    valor_dec_terceiro: number;
    valor_ferias: number;
    custom_values: Record<string, number>;
  };
  vinculo_tipo: 'CLT';
}

export interface OutsourcingPeopleSyncPayloadResult {
  payloads: OutsourcingPeopleMonthlyCostPayload[];
  unlinkedManualNames: string[];
  blockedPjNames: string[];
}

export interface OutsourcingPeopleSyncResult {
  syncedCount: number;
  updatedCount: number;
  insertedCount: number;
  unlinkedManualNames: string[];
  blockedPjNames: string[];
  syncedAt: string;
}
