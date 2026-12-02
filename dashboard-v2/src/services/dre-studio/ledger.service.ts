import type {
  DreStudioConciliacaoFilter,
  DreStudioDimensionFilters,
  DreStudioDimensionKey,
  DreStudioDrillStep,
  DreStudioRegime,
  DreStudioValueMode,
  LancamentoUnificado,
  RawManualDreRow,
  RawOmieStudioRow,
} from '@/types/dre-studio';
import { classifyLancamento, normalizeCompare } from './classificacao';
import {
  getCompanyId,
  isAtOrAfterCompanyCutover,
  isBeforeCompanyCutover,
  isoToPeriodoLabel,
  normalizeCompanyName,
  periodoLabelToIsoStart,
} from './cutover.config';

export interface BuildUnifiedLedgerOptions {
  regime: DreStudioRegime;
  valueMode?: DreStudioValueMode;
  dateStart?: string;
  dateEnd?: string;
}

export interface FilterUnifiedLedgerOptions {
  dateStart?: string;
  dateEnd?: string;
  empresas?: string[];
  dimensionFilters?: DreStudioDimensionFilters;
  conciliadoFilter?: DreStudioConciliacaoFilter;
  drillPath?: DreStudioDrillStep[];
  search?: string;
}

const PAID_STATUSES = new Set([
  'RECEBIDO',
  'PAGO',
  'LIQUIDADO',
  'RECEBIDO PARCIAL',
  'PAGO PARCIAL',
]);

const CLOSED_OR_CANCELLED_STATUSES = new Set([
  'RECEBIDO',
  'PAGO',
  'LIQUIDADO',
  'CANCELADO',
]);

export function parseNumericSafe(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const cleaned = v.trim().replace(',', '.');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function resolveEffectiveDate(
  row: RawOmieStudioRow,
  regime: DreStudioRegime
): string | null {
  const status = String(row.status || '').trim().toUpperCase();
  if (status === 'CANCELADO') return null;

  if (regime === 'caixa') {
    if (!PAID_STATUSES.has(status)) return null;
    const dt = String(row.data_pagamento || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : null;
  }

  if (regime === 'previsao') {
    if (CLOSED_OR_CANCELLED_STATUSES.has(status)) return null;
    const dt = String(row.data_previsao || row.data_vencimento || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : null;
  }

  const dt = String(row.data_registro || row.data_emissao || row.data_vencimento || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : null;
}

function extractRetainedTaxTotal(impostos?: RawOmieStudioRow['impostos_retidos'] | null): number {
  if (!impostos) return 0;
  const totalField = parseNumericSafe(impostos.total);
  if (totalField > 0) return Math.round(totalField * 100) / 100;
  const sum =
    parseNumericSafe(impostos.ir) +
    parseNumericSafe(impostos.iss) +
    parseNumericSafe(impostos.pis) +
    parseNumericSafe(impostos.cofins) +
    parseNumericSafe(impostos.csll) +
    parseNumericSafe(impostos.inss);
  return Math.round(sum * 100) / 100;
}

function formatRetainedTaxNote(impostos: NonNullable<RawOmieStudioRow['impostos_retidos']>): string {
  const parts: Array<[string, number]> = [
    ['IR', parseNumericSafe(impostos.ir)],
    ['ISS', parseNumericSafe(impostos.iss)],
    ['INSS', parseNumericSafe(impostos.inss)],
    ['PIS', parseNumericSafe(impostos.pis)],
    ['COFINS', parseNumericSafe(impostos.cofins)],
    ['CSLL', parseNumericSafe(impostos.csll)],
  ];
  const nonZero = parts
    .filter(([, val]) => val > 0)
    .map(
      ([label, val]) =>
        `${label} R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    );
  return nonZero.length > 0
    ? `Impostos retidos na emissão da NF: ${nonZero.join(' · ')}`
    : 'Impostos retidos na emissão da NF';
}

export function buildUnifiedLedger(
  manualRows: RawManualDreRow[],
  omieRows: RawOmieStudioRow[],
  options: BuildUnifiedLedgerOptions
): LancamentoUnificado[] {
  const regime = options.regime;
  const valueMode: DreStudioValueMode =
    options.valueMode ?? (regime === 'caixa' ? 'liquido' : 'bruto');

  const unified: LancamentoUnificado[] = [];

  // 1. Base fixa histórica (somente períodos estritamente antes do corte da empresa; Ybox 100% manual)
  if (regime !== 'previsao') {
    for (const m of manualRows || []) {
      const empresa = normalizeCompanyName(m.empresa);
      if (!empresa) continue;

      const dataIso = periodoLabelToIsoStart(m.periodo);
      if (!dataIso) continue;
      if (!isBeforeCompanyCutover(empresa, dataIso)) continue;

      const periodoLabel = isoToPeriodoLabel(dataIso) || String(m.periodo).trim();
      const rawVal = parseNumericSafe(m.valor);
      if (rawVal === 0) continue;

      const classification = classifyLancamento({
        origem: 'BASE_FIXA',
        empresa,
        categoria: m.categoria,
        contaDre: m.conta_dre,
        departamento: m.departamento,
        projeto: m.projeto,
        valor: rawVal,
      });

      if (classification.classe === 'EXCLUIDO') continue;

      const magnitude = rawVal < 0 ? -Math.abs(rawVal) : Math.abs(rawVal);

      unified.push({
        id: `manual:${String(m.id || `${empresa}:${periodoLabel}:${unified.length}`)}`,
        origem: 'BASE_FIXA',
        historicoConsolidado: true,
        empresa,
        empresaId: getCompanyId(empresa),
        dataEfetiva: dataIso,
        dataRegistro: dataIso,
        periodo: periodoLabel,
        contaDre: classification.contaDreCanonica,
        contaDreOriginal: String(m.conta_dre || '').trim(),
        categoria: classification.categoriaCanonica,
        categoriaOriginal: String(m.categoria || '').trim(),
        dreBucket: classification.dreBucket,
        classe: classification.classe,
        fclRole: classification.fclRole,
        projeto: String(m.projeto || '').trim() || 'Sem Projeto',
        departamento: String(m.departamento || '').trim() || 'Sem Departamento',
        fornecedor: 'Histórico consolidado',
        contaCorrente: 'Histórico consolidado',
        status: 'HISTÓRICO',
        conciliado: null,
        situacaoExtrato: 'Histórico consolidado',
        valor: Math.round(magnitude * 100) / 100,
        valorBruto: Math.round(magnitude * 100) / 100,
        valorPago: Math.round(magnitude * 100) / 100,
        valorDocumento: Math.round(magnitude * 100) / 100,
        sinal: classification.sinal,
      });
    }
  }

  // 2. Base Omie isolada (somente a partir da data de corte oficial da empresa)
  for (const r of omieRows || []) {
    const empresa = normalizeCompanyName(r.empresa_nome || r.empresa_id);
    if (!empresa) continue;

    const dataEfetiva = resolveEffectiveDate(r, regime);
    if (!dataEfetiva) continue;

    // Regra crítica de corte: em competência, data_registro define o corte; em caixa/previsão,
    // também exige ciclo pertencente ao período pós-corte (para não vazar baixas pré-corte).
    const cutoverCheckDate =
      regime === 'competencia'
        ? dataEfetiva
        : String(r.data_registro || dataEfetiva).slice(0, 10);
    if (!isAtOrAfterCompanyCutover(empresa, cutoverCheckDate) && !isAtOrAfterCompanyCutover(empresa, dataEfetiva)) {
      continue;
    }
    if (regime === 'competencia' && !isAtOrAfterCompanyCutover(empresa, dataEfetiva)) {
      continue;
    }

    const periodo = isoToPeriodoLabel(dataEfetiva);
    if (!periodo) continue;

    const classification = classifyLancamento({
      origem: 'OMIE',
      empresa,
      categoria: r.categoria_nome,
      categoriaCodigo: r.categoria_codigo,
      contaDre: r.conta_dre,
      sinalDre: r.sinal_dre,
      naoExibirDre: r.nao_exibir_dre,
      departamento: r.departamento_nome,
      projeto: r.projeto_nome,
      fornecedor: r.cliente_fornecedor,
      tipoRegistro: r.tipo_registro,
      sinalRaw: r.sinal ?? undefined,
    });

    if (classification.classe === 'EXCLUIDO') continue;

    const bruto = Math.abs(parseNumericSafe(r.valor_alocado_bruto));
    const liquido = Math.abs(parseNumericSafe(r.valor_alocado));
    const doc = Math.abs(parseNumericSafe(r.valor_documento));
    const statusUpper = String(r.status || '').trim().toUpperCase();

    let valorEfetivo = valueMode === 'liquido' ? liquido : bruto;
    if (regime === 'previsao') {
      valorEfetivo = statusUpper.includes('PARCIAL') ? Math.max(0, bruto - liquido) : bruto;
    }
    valorEfetivo = Math.round(valorEfetivo * 100) / 100;
    if (valorEfetivo === 0 && bruto === 0 && liquido === 0) continue;

    const rawMeta = (r.raw_meta && typeof r.raw_meta === 'object' ? r.raw_meta : undefined) as
      | Record<string, unknown>
      | undefined;

    const uInc = typeof rawMeta?.uInc === 'string' ? rawMeta.uInc : undefined;
    const baixasQtd = typeof rawMeta?.baixas_qtd === 'number' ? rawMeta.baixas_qtd : undefined;

    unified.push({
      id: `omie:${String(r.id)}`,
      origem: 'OMIE',
      historicoConsolidado: false,
      empresa,
      empresaId: String(r.empresa_id || getCompanyId(empresa)),
      omieId: typeof r.omie_id === 'number' ? r.omie_id : Number(r.omie_id) || undefined,
      tipoRegistro: String(r.tipo_registro || '').trim() || undefined,
      dataEfetiva,
      dataRegistro: r.data_registro ? String(r.data_registro).slice(0, 10) : undefined,
      dataPagamento: r.data_pagamento ? String(r.data_pagamento).slice(0, 10) : undefined,
      dataVencimento: r.data_vencimento ? String(r.data_vencimento).slice(0, 10) : undefined,
      dataPrevisao: r.data_previsao ? String(r.data_previsao).slice(0, 10) : undefined,
      dataEmissao: r.data_emissao ? String(r.data_emissao).slice(0, 10) : undefined,
      periodo,
      contaDre: classification.contaDreCanonica,
      contaDreOriginal: String(r.conta_dre || '').trim(),
      categoria: classification.categoriaCanonica,
      categoriaOriginal: String(r.categoria_nome || '').trim(),
      categoriaCodigo: r.categoria_codigo || undefined,
      dreBucket: classification.dreBucket,
      classe: classification.classe,
      fclRole: classification.fclRole,
      projeto: String(r.projeto_nome || '').trim() || 'Sem Projeto',
      departamento: String(r.departamento_nome || '').trim() || 'Sem Departamento',
      fornecedor: String(r.cliente_fornecedor || '').trim() || 'Sem Fornecedor',
      cnpjCpf: r.cnpj_cpf || undefined,
      contaCorrente: String(r.conta_corrente_nome || '').trim() || 'Sem Conta Corrente',
      status: statusUpper || 'A VENCER',
      conciliado: Boolean(r.conciliado),
      dataConciliacao: r.data_conciliacao ? String(r.data_conciliacao).slice(0, 10) : undefined,
      situacaoExtrato: String(r.situacao_extrato || '').trim() || 'Sem extrato',
      valor: valorEfetivo,
      valorBruto: Math.round(bruto * 100) / 100,
      valorPago: Math.round(liquido * 100) / 100,
      valorDocumento: Math.round(doc * 100) / 100,
      sinal: classification.sinal,
      numeroDocumento: r.numero_documento || undefined,
      numeroParcela: r.numero_parcela || undefined,
      contratoOmie: r.contrato_omie || undefined,
      chaveNfe: r.chave_nfe || undefined,
      observacao: r.observacao || undefined,
      impostosRetidos: r.impostos_retidos || undefined,
      rateios: r.rateios || undefined,
      autorInclusao: uInc,
      baixasQtd,
    });

    if (
      String(r.tipo_registro || '').trim().toUpperCase() === 'RECEBER' &&
      valueMode === 'bruto' &&
      classification.classe === 'OPERACIONAL' &&
      classification.sinal === 1 &&
      r.impostos_retidos
    ) {
      const retTotal = extractRetainedTaxTotal(r.impostos_retidos);
      if (retTotal > 0) {
        const share = doc > 0 ? Math.min(1, valorEfetivo / doc) : 1;
        const retValor = Math.round(retTotal * share * 100) / 100;
        if (retValor > 0) {
          unified.push({
            id: `omie:${String(r.id)}:retencao`,
            origem: 'OMIE',
            historicoConsolidado: false,
            empresa,
            empresaId: String(r.empresa_id || getCompanyId(empresa)),
            omieId: typeof r.omie_id === 'number' ? r.omie_id : Number(r.omie_id) || undefined,
            tipoRegistro: 'RETENCAO_NF',
            dataEfetiva,
            dataRegistro: r.data_registro ? String(r.data_registro).slice(0, 10) : undefined,
            dataPagamento: r.data_pagamento ? String(r.data_pagamento).slice(0, 10) : undefined,
            dataVencimento: r.data_vencimento ? String(r.data_vencimento).slice(0, 10) : undefined,
            dataPrevisao: r.data_previsao ? String(r.data_previsao).slice(0, 10) : undefined,
            dataEmissao: r.data_emissao ? String(r.data_emissao).slice(0, 10) : undefined,
            periodo,
            contaDre: 'Impostos',
            contaDreOriginal: 'Impostos',
            categoria: 'Impostos Retidos na NF',
            categoriaOriginal: String(r.categoria_nome || '').trim(),
            categoriaCodigo: r.categoria_codigo || undefined,
            dreBucket: 'Impostos',
            classe: 'OPERACIONAL',
            projeto: String(r.projeto_nome || '').trim() || 'Sem Projeto',
            departamento: String(r.departamento_nome || '').trim() || 'Sem Departamento',
            fornecedor: String(r.cliente_fornecedor || '').trim() || 'Sem Fornecedor',
            cnpjCpf: r.cnpj_cpf || undefined,
            contaCorrente: String(r.conta_corrente_nome || '').trim() || 'Sem Conta Corrente',
            status: statusUpper || 'A VENCER',
            conciliado: null,
            situacaoExtrato: 'Retido na NF',
            valor: retValor,
            valorBruto: retValor,
            valorPago: retValor,
            valorDocumento: retValor,
            sinal: -1,
            numeroDocumento: r.numero_documento || undefined,
            chaveNfe: r.chave_nfe || undefined,
            observacao: formatRetainedTaxNote(r.impostos_retidos),
            impostosRetidos: r.impostos_retidos,
            autorInclusao: uInc,
          });
        }
      }
    }
  }

  return unified;
}

export function getDimensionValue(row: LancamentoUnificado, dim: DreStudioDimensionKey): string {
  switch (dim) {
    case 'empresa':
      return row.empresa;
    case 'contaDre':
      return row.dreBucket || row.contaDre;
    case 'categoria':
      return row.categoria;
    case 'projeto':
      return row.projeto;
    case 'departamento':
      return row.departamento;
    case 'fornecedor':
      return row.fornecedor;
    case 'contaCorrente':
      return row.contaCorrente;
    case 'conciliacao':
      return row.historicoConsolidado ? 'Histórico consolidado' : row.situacaoExtrato || 'Sem extrato';
    case 'periodo':
      return row.periodo;
  }
}

export function filterUnifiedLedger(
  rows: LancamentoUnificado[],
  filters: FilterUnifiedLedgerOptions
): LancamentoUnificado[] {
  const empSet = new Set((filters.empresas || []).map((e) => normalizeCompanyName(e)).filter(Boolean));
  const searchNorm = normalizeCompare(filters.search);
  const drillSteps = filters.drillPath || [];
  const concFilter = filters.conciliadoFilter || 'all';

  const dimFilterEntries: Array<[DreStudioDimensionKey, Set<string>]> = [];
  if (filters.dimensionFilters) {
    for (const [dim, vals] of Object.entries(filters.dimensionFilters)) {
      if (!Array.isArray(vals) || vals.length === 0) continue;
      const normVals =
        dim === 'empresa'
          ? vals.map((v) => normalizeCompanyName(v)).filter(Boolean)
          : vals.map((v) => String(v));
      if (normVals.length > 0) {
        dimFilterEntries.push([dim as DreStudioDimensionKey, new Set(normVals)]);
      }
    }
  }

  return (rows || []).filter((row) => {
    if (filters.dateStart && row.dataEfetiva < filters.dateStart) return false;
    if (filters.dateEnd && row.dataEfetiva > filters.dateEnd) return false;
    if (empSet.size > 0 && !empSet.has(row.empresa)) return false;

    if (concFilter === 'conciliado' && row.conciliado !== true) return false;
    if (concFilter === 'pendente' && (row.conciliado === true || row.historicoConsolidado)) {
      return false;
    }

    for (const [dimKey, allowedSet] of dimFilterEntries) {
      const val = getDimensionValue(row, dimKey);
      if (!allowedSet.has(val)) return false;
    }

    for (const step of drillSteps) {
      const val = getDimensionValue(row, step.dim);
      if (val !== step.value) return false;
    }

    if (searchNorm) {
      const hay = normalizeCompare(
        `${row.empresa} ${row.dreBucket} ${row.contaDre} ${row.categoria} ${row.fornecedor} ${row.projeto} ${row.departamento} ${row.contaCorrente} ${row.numeroDocumento || ''} ${row.contratoOmie || ''} ${row.observacao || ''}`
      );
      if (!hay.includes(searchNorm)) return false;
    }

    return true;
  });
}
