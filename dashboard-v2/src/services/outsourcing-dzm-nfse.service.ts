import type { DzmOpenOsSummary } from '@/types/outsourcing';
import {
  DZM_DEFAULT_DEPARTMENT_CODE,
  DZM_DEFAULT_PROJECT_ID,
  DZM_MARBRASIL_CLIENT_ID,
} from '@/services/outsourcing-dzm-os.service';
import {
  formatIsoDateToOmieBr,
  getCompetenceLastDayIso,
  parseOmieDateBrToIsoSafe,
} from '@/services/outsourcing-omie-payable.service';

export interface DzmStatusOsNfseInfo {
  faturada: boolean;
  cancelada: boolean;
  etapa: string;
  numeroNfse: string | null;
  numeroRps: string | null;
  statusRps: string | null;
  urlNfse: string | null;
  urlPdfNfse: string | null;
  mensagensPrefeitura: string[];
}

export interface DzmAlterarCrPayloads {
  dataRegistroBr: string;
  targetProjectId: number | null;
  targetDepartmentCode: string | null;
  minimalPayload: Record<string, unknown>;
  fullFallbackPayload: Record<string, unknown>;
  dateAndProjectOnlyPayload: Record<string, unknown>;
  dateOnlyPayload: Record<string, unknown>;
}

/**
 * Converte um registro bruto de `ListarOS` em resumo limpo,
 * filtrando apenas cliente MAR BRASIL (11340982748) e OSs não canceladas.
 */
export function extractDzmOsSummary(
  rawOs: Record<string, unknown>,
  activeCompetencia: string
): DzmOpenOsSummary | null {
  if (!rawOs || typeof rawOs !== 'object') return null;

  const cab = (rawOs.Cabecalho || {}) as Record<string, unknown>;
  const infoAdic = (rawOs.InformacoesAdicionais || {}) as Record<string, unknown>;
  const infoCad = (rawOs.InfoCadastro || {}) as Record<string, unknown>;
  const servicos = Array.isArray(rawOs.ServicosPrestados)
    ? (rawOs.ServicosPrestados as Array<Record<string, unknown>>)
    : [];
  const parcelas = Array.isArray(rawOs.Parcelas)
    ? (rawOs.Parcelas as Array<Record<string, unknown>>)
    : [];
  const departamentos = Array.isArray(rawOs.Departamentos)
    ? (rawOs.Departamentos as Array<Record<string, unknown>>)
    : [];

  const nCodCli = Number(cab.nCodCli);
  if (nCodCli !== DZM_MARBRASIL_CLIENT_ID) return null;

  const cancelada = String(infoCad.cCancelada || '').toUpperCase() === 'S';
  if (cancelada) return null;

  const codigoOsOmie = Number(cab.nCodOS);
  if (!Number.isInteger(codigoOsOmie) || codigoOsOmie <= 0) return null;

  const descricaoServico = String(servicos[0]?.cDescServ || '').trim();
  const compMatch = String(activeCompetencia || '').trim().match(/^(\d{4})-(\d{2})/);
  const compBrLabel = compMatch ? `${compMatch[2]}/${compMatch[1]}` : '';
  const matchesCompetencia = Boolean(
    compBrLabel && descricaoServico.toLowerCase().includes(`ciclo ${compBrLabel}`.toLowerCase())
  );

  return {
    codigoOsOmie,
    numeroOsOmie: String(cab.cNumOS || '').trim(),
    codigoIntegracaoOs: String(cab.cCodIntOS || '').trim(),
    etapa: String(cab.cEtapa || '').trim(),
    faturada: String(infoCad.cFaturada || '').toUpperCase() === 'S',
    cancelada: false,
    valorTotal: Number(cab.nValorTotal) || 0,
    dataPrevisao: String(cab.dDtPrevisao || '').trim(),
    dataVencimento: String(parcelas[0]?.dDtVenc || '').trim(),
    dataCompetenciaRps: String(infoAdic.dDataRps || '').trim(),
    contaCorrenteId: Number(infoAdic.nCodCC) > 0 ? Number(infoAdic.nCodCC) : null,
    projetoCodigo: Number(infoAdic.nCodProj) > 0 ? Number(infoAdic.nCodProj) : null,
    departamentoCodigo: String(departamentos[0]?.cCodDepto || '').trim() || null,
    categoriaCodigo: String(infoAdic.cCodCateg || '').trim(),
    descricaoServico,
    matchesCompetencia,
  };
}

/**
 * Define a `data_registro` padrão (ISO `YYYY-MM-DD`) do Contas a Receber da NF:
 * reaproveita `dDataRps` da OS quando válida; senão usa o último dia da competência.
 */
export function resolveDefaultNfseDataRegistroIso(
  competencia: string,
  osDataCompetenciaRpsBr?: string | null
): string {
  const rawRps = String(osDataCompetenciaRpsBr || '').trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawRps)) {
    const converted = parseOmieDateBrToIsoSafe(rawRps);
    if (/^\d{4}-\d{2}-\d{2}$/.test(converted)) {
      return converted;
    }
  }
  return getCompetenceLastDayIso(competencia);
}

function buildOsChavePayload(input: {
  codigoOsOmie?: number;
  codigoIntegracaoOs?: string;
}): Record<string, unknown> {
  const nCodOS = Number(input?.codigoOsOmie);
  if (Number.isInteger(nCodOS) && nCodOS > 0) {
    return { nCodOS };
  }
  const cCodIntOS = String(input?.codigoIntegracaoOs || '').trim();
  if (cCodIntOS) {
    return { cCodIntOS };
  }
  throw new Error('Informe um código de OS (nCodOS ou cCodIntOS) válido.');
}

/** Monta payload oficial para `ValidarOS` (`/api/v1/servicos/osp/`). */
export function buildDzmValidarOsPayload(input: {
  codigoOsOmie?: number;
  codigoIntegracaoOs?: string;
}): Record<string, unknown> {
  return buildOsChavePayload(input);
}

/** Monta payload oficial para `FaturarOS` (`/api/v1/servicos/osp/`). */
export function buildDzmFaturarOsPayload(input: {
  codigoOsOmie?: number;
  codigoIntegracaoOs?: string;
}): Record<string, unknown> {
  return buildOsChavePayload(input);
}

/** Extrai metadados da NFS-e / RPS e mensagens da Prefeitura a partir de `StatusOS`. */
export function parseDzmStatusOsNfseInfo(
  rawStatus: Record<string, unknown>
): DzmStatusOsNfseInfo {
  const lista = Array.isArray(rawStatus?.ListaRpsNfse)
    ? (rawStatus.ListaRpsNfse as Array<Record<string, unknown>>)
    : [];
  const first = lista[0] || {};
  const rawMsgs = Array.isArray(first.mensagens)
    ? (first.mensagens as Array<Record<string, unknown>>)
    : [];

  const mensagensPrefeitura = rawMsgs
    .map(m => String(m?.cDescricao || '').trim())
    .filter(Boolean);

  const nNfse = String(first.nNfse || '').trim();
  const nRps = String(first.nRps || '').trim();
  const cStatusRps = String(first.cStatusRps || '').trim();
  const cUrlNfse = String(first.cUrlNfse || '').trim();
  const cUrlPdf = String(first.cUrlPdfDest || first.cUrlPdfDemo || '').trim();

  return {
    faturada: String(rawStatus?.cFaturada || '').toUpperCase() === 'S',
    cancelada: String(rawStatus?.cCancelada || '').toUpperCase() === 'S',
    etapa: String(rawStatus?.cEtapa || '').trim(),
    numeroNfse: nNfse || null,
    numeroRps: nRps || null,
    statusRps: cStatusRps || null,
    urlNfse: cUrlNfse || null,
    urlPdfNfse: cUrlPdf || null,
    mensagensPrefeitura,
  };
}

/**
 * Localiza o título de Contas a Receber gerado pelo faturamento da OS,
 * ignorando títulos cancelados. Prioriza vínculo direto `nCodOS`.
 */
export function findContasReceberForOs(
  list: Array<Record<string, unknown>>,
  codigoOsOmie: number,
  numeroOsOmie?: string | null
): Record<string, unknown> | null {
  if (!Array.isArray(list) || list.length === 0) return null;

  const active = list.filter(
    item => item && String(item.status_titulo || '').trim().toUpperCase() !== 'CANCELADO'
  );

  const byOsId = active.find(item => Number(item.nCodOS) === Number(codigoOsOmie));
  if (byOsId) return byOsId;

  const cleanNum = String(numeroOsOmie || '').trim();
  if (cleanNum) {
    const byOrderNum = active.find(
      item =>
        String(item.codigo_tipo_documento || '').trim().toUpperCase() === 'NFS' &&
        String(item.numero_pedido || '').trim() === cleanNum
    );
    if (byOrderNum) return byOrderNum;
  }

  return null;
}

/**
 * Monta payloads em cascata resiliente para atualizar `data_registro` e garantir
 * `codigo_projeto` / `distribuicao` (departamento `DZM - Terceirização`) quando ausentes
 * no Contas a Receber via `AlterarContaReceber`.
 * Nunca envia `baixar_documento` nem `recebimento`.
 */
export function buildAlterarContaReceberDataRegistroPayloads(
  crRecord: Record<string, unknown>,
  dataRegistroIso: string,
  options?: {
    defaultProjectId?: number;
    defaultDepartmentCode?: string;
  }
): DzmAlterarCrPayloads {
  const codigoLancamento = Number(crRecord?.codigo_lancamento_omie);
  if (!Number.isInteger(codigoLancamento) || codigoLancamento <= 0) {
    throw new Error('Título de Contas a Receber sem codigo_lancamento_omie válido.');
  }

  const dataRegistroBr = formatIsoDateToOmieBr(dataRegistroIso);
  const valorDocumento = Number(crRecord.valor_documento) || 0;

  const existingProject = Number(crRecord.codigo_projeto);
  const hasProject = Number.isInteger(existingProject) && existingProject > 0;
  const fallbackProject = options?.defaultProjectId ?? DZM_DEFAULT_PROJECT_ID;
  const targetProjectId = hasProject ? null : fallbackProject;

  const existingDist = Array.isArray(crRecord.distribuicao)
    ? (crRecord.distribuicao as Array<Record<string, unknown>>)
    : [];
  const hasDepartment = existingDist.some(d => String(d?.cCodDep || '').trim().length > 0);
  const fallbackDept = options?.defaultDepartmentCode ?? DZM_DEFAULT_DEPARTMENT_CODE;
  const targetDepartmentCode = hasDepartment ? null : fallbackDept;

  const minimalPayload: Record<string, unknown> = {
    codigo_lancamento_omie: codigoLancamento,
    data_registro: dataRegistroBr,
  };
  if (targetProjectId) {
    minimalPayload.codigo_projeto = targetProjectId;
  }
  if (targetDepartmentCode) {
    minimalPayload.distribuicao = [
      {
        cCodDep: targetDepartmentCode,
        nPerDep: 100,
        nValDep: valorDocumento,
      },
    ];
  }

  const fullFallbackPayload: Record<string, unknown> = {
    codigo_lancamento_omie: codigoLancamento,
    codigo_cliente_fornecedor: Number(crRecord.codigo_cliente_fornecedor) || DZM_MARBRASIL_CLIENT_ID,
    data_vencimento: String(crRecord.data_vencimento || ''),
    valor_documento: valorDocumento,
    data_previsao: String(crRecord.data_previsao || crRecord.data_vencimento || ''),
    id_conta_corrente: Number(crRecord.id_conta_corrente) || 0,
    codigo_categoria: String(crRecord.codigo_categoria || ''),
    data_registro: dataRegistroBr,
    codigo_projeto: targetProjectId ?? existingProject,
  };
  if (targetDepartmentCode) {
    fullFallbackPayload.distribuicao = [
      {
        cCodDep: targetDepartmentCode,
        nPerDep: 100,
        nValDep: valorDocumento,
      },
    ];
  }

  const dateAndProjectOnlyPayload: Record<string, unknown> = {
    codigo_lancamento_omie: codigoLancamento,
    data_registro: dataRegistroBr,
    codigo_projeto: targetProjectId ?? (hasProject ? existingProject : fallbackProject),
  };

  const dateOnlyPayload: Record<string, unknown> = {
    codigo_lancamento_omie: codigoLancamento,
    data_registro: dataRegistroBr,
  };

  return {
    dataRegistroBr,
    targetProjectId,
    targetDepartmentCode,
    minimalPayload,
    fullFallbackPayload,
    dateAndProjectOnlyPayload,
    dateOnlyPayload,
  };
}
