import type {
  OutsourcingOmiePayableInput,
  OutsourcingOmiePayablePayload,
  OutsourcingOmiePayableReceipt,
  RepassLine,
} from '@/types/outsourcing';
import { normalizeBankName } from '@/services/outsourcing-repass-ai.service';

export const OUTSOURCING_OMIE_COMPANY = 'Mar Brasil';
export const OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME = 'Terceirização de Mão de Obra';
export const OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ = '46394311000183';
export const OUTSOURCING_OMIE_DEFAULT_SUPPLIER_NAME = 'D.Z.M';
export const OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID = 7654276943;
export const OUTSOURCING_OMIE_DEFAULT_PROJECT_ID = 7666486754;
export const OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME = 'Climatização B2G';

export interface MinimalOmieProject {
  codigo: number;
  descricao: string;
}

export interface MinimalOmieCategory {
  codigo: string;
  descricao: string;
}

export interface MinimalOmieSupplier {
  codigo_cliente_omie: number;
  nome_fantasia: string;
  razao_social: string;
  cnpj_cpf?: string;
}

export interface MinimalOmieAccount {
  nCodCC: number;
  descricao: string;
  tipo: string;
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function formatMoneyBr(value: number): string {
  return (Number(value) || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Converte data YYYY-MM-DD (ou DD/MM/YYYY) para o formato estrito do Omie (DD/MM/YYYY)
 * sem usar `new Date('YYYY-MM-DD')`, evitando deslocamento de -1 dia por fuso horário.
 */
export function formatIsoDateToOmieBr(rawDate: string): string {
  const trimmed = String(rawDate || '').trim();
  if (!trimmed) {
    throw new Error('Data obrigatória não informada.');
  }

  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]);
    const year = Number(brMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      throw new Error(`Data inválida: "${trimmed}".`);
    }
    return trimmed;
  }

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      throw new Error(`Data inválida: "${trimmed}".`);
    }
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }

  throw new Error(`Formato de data inválido: "${trimmed}". Use AAAA-MM-DD ou DD/MM/AAAA.`);
}

/**
 * Retorna o último dia real de uma competência YYYY-MM (ex.: 2024-02 -> 2024-02-29).
 */
export function getCompetenceLastDayIso(competencia: string): string {
  const match = String(competencia || '').trim().match(/^(\d{4})-(\d{2})/);
  if (!match) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Competência inválida: "${competencia}".`);
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

function mixHash32(input: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Gera um codigo_lancamento_integracao determinístico de exatamente 20 caracteres
 * (prefixo 'TC' + 18 hexadecimais maiúsculos), compatível com browser e Node.js.
 */
export function generateOutsourcingOmieIntegrationId(params: {
  competencia: string;
  valorDocumento: number;
  clientRequestId?: string;
}): string {
  const cleanComp = String(params.competencia || '').slice(0, 7);
  const formattedVal = (Number(params.valorDocumento) || 0).toFixed(2);
  const reqPart = String(params.clientRequestId || '').trim();
  const base = `TERC|${cleanComp}|${formattedVal}|${reqPart}`;

  const hex =
    mixHash32(base, 0x811c9dc5) +
    mixHash32(`${base}#2`, 0x9e3779b9) +
    mixHash32(`${base}#3`, 0x27d4eb2f);

  return `TC${hex.slice(0, 18)}`;
}

/**
 * Localiza a categoria alvo (padrão: "Terceirização de Mão de Obra") nas categorias de despesa do Omie.
 */
export function findTargetOmieCategory<T extends MinimalOmieCategory>(
  categories: T[],
  targetName: string = OUTSOURCING_OMIE_DEFAULT_CATEGORY_NAME
): T | null {
  if (!Array.isArray(categories) || categories.length === 0) return null;
  const targetNorm = normalizeText(targetName);

  const exact = categories.find(c => normalizeText(c.descricao) === targetNorm);
  if (exact) return exact;

  const bothTerms = categories.find(c => {
    const desc = normalizeText(c.descricao);
    return desc.includes('terceirizacao') && desc.includes('mao de obra');
  });
  if (bothTerms) return bothTerms;

  const partial = categories.find(c => normalizeText(c.descricao).includes('terceiriza'));
  return partial || null;
}

/**
 * Localiza o fornecedor padrão D.Z.M LTDA (CNPJ 46.394.311/0001-83) na base do Omie Mar Brasil.
 */
export function findDefaultDzmSupplier<T extends MinimalOmieSupplier>(
  suppliers: T[]
): T | null {
  if (!Array.isArray(suppliers) || suppliers.length === 0) return null;

  const byCnpj = suppliers.find(
    s => String(s.cnpj_cpf || '').replace(/\D/g, '') === OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ
  );
  if (byCnpj) return byCnpj;

  const byName = suppliers.find(s => {
    const razao = normalizeText(s.razao_social).replace(/[^a-z0-9]/g, '');
    const fantasia = normalizeText(s.nome_fantasia).replace(/[^a-z0-9]/g, '');
    return razao.includes('dzm') || fantasia.includes('dzm');
  });
  return byName || null;
}

/**
 * Localiza a conta corrente padrão "Omie.CASH" (7654276943) da Mar Brasil.
 */
export function findDefaultOutsourcingAccount<T extends MinimalOmieAccount>(
  accounts: T[]
): T | null {
  if (!Array.isArray(accounts) || accounts.length === 0) return null;

  const byId = accounts.find(a => Number(a.nCodCC) === OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID);
  if (byId) return byId;

  const byName = accounts.find(a => {
    const desc = normalizeText(a.descricao);
    return (desc.includes('omie.cash') || desc.includes('omie cash')) && !desc.includes('cartao');
  });
  return byName || null;
}

/**
 * Localiza o projeto padrão "Climatização B2G" (7666486754) da Mar Brasil.
 */
export function findDefaultOutsourcingProject<T extends MinimalOmieProject>(
  projects: T[]
): T | null {
  if (!Array.isArray(projects) || projects.length === 0) return null;

  const byId = projects.find(p => Number(p.codigo) === OUTSOURCING_OMIE_DEFAULT_PROJECT_ID);
  if (byId) return byId;

  const byName = projects.find(p => {
    const desc = normalizeText(p.descricao);
    return desc.includes('climatizacao') && desc.includes('b2g');
  });
  return byName || null;
}

/** Gera número de documento curto (≤ 20 chars) no padrão TERC-MM-YYYY. */
export function buildDefaultOutsourcingOmieDocNumber(competencia: string): string {
  const match = String(competencia || '').trim().match(/^(\d{4})-(\d{2})/);
  if (!match) return 'TERC-SALDO';
  return `TERC-${match[2]}-${match[1]}`.slice(0, 20);
}

/** Gera observação executiva padrão rastreável (≤ 500 chars) para o Contas a Pagar do Omie. */
export function buildDefaultOutsourcingOmieObservation(params: {
  competencia: string;
  totalApuradoBruto: number;
  totalRepassado: number;
  saldoRemanescente: number;
  rowsCount: number;
}): string {
  const match = String(params.competencia || '').trim().match(/^(\d{4})-(\d{2})/);
  const compLabel = match ? `${match[2]}/${match[1]}` : String(params.competencia || '').trim();
  const text = [
    `Saldo remanescente da Terceirização CLT — Competência ${compLabel}`,
    `Colaboradores: ${Math.max(0, Math.round(Number(params.rowsCount) || 0))}`,
    `Apurado: ${formatMoneyBr(params.totalApuradoBruto)}`,
    `Repassado: ${formatMoneyBr(params.totalRepassado)}`,
    `Saldo a pagar: ${formatMoneyBr(params.saldoRemanescente)}`,
  ].join(' | ');

  return text.length > 500 ? `${text.slice(0, 497)}...` : text;
}

/**
 * Valida os dados e constrói o payload oficial para `IncluirContaPagar` do Omie.
 */
export function buildOutsourcingOmieContaPagarPayload(
  input: OutsourcingOmiePayableInput
): OutsourcingOmiePayablePayload {
  const rawValor = Number(input?.valorDocumento);
  if (!Number.isFinite(rawValor) || rawValor <= 0) {
    throw new Error('O valor do lançamento no Omie deve ser maior que zero.');
  }
  const valorDocumento = Number(rawValor.toFixed(2));

  const supplierCode = Number(input?.codigoClienteFornecedor);
  if (!Number.isInteger(supplierCode) || supplierCode <= 0) {
    throw new Error('Selecione um fornecedor válido do Omie antes de gerar o lançamento.');
  }

  const codigoCategoria = String(input?.codigoCategoria || '').trim();
  if (!codigoCategoria) {
    throw new Error('Selecione a categoria do Omie antes de gerar o lançamento.');
  }

  const dataVencimento = formatIsoDateToOmieBr(input.dataVencimento);
  const dataEmissao = formatIsoDateToOmieBr(input.dataEmissao);
  const dataEntrada = input.dataEntrada && input.dataEntrada.trim()
    ? formatIsoDateToOmieBr(input.dataEntrada)
    : dataEmissao;

  const codigoIntegracao = generateOutsourcingOmieIntegrationId({
    competencia: input.competencia,
    valorDocumento,
    clientRequestId: input.clientRequestId,
  });

  const payload: OutsourcingOmiePayablePayload = {
    codigo_lancamento_integracao: codigoIntegracao,
    codigo_cliente_fornecedor: supplierCode,
    data_vencimento: dataVencimento,
    data_previsao: dataVencimento,
    data_emissao: dataEmissao,
    data_entrada: dataEntrada,
    valor_documento: valorDocumento,
    codigo_categoria: codigoCategoria,
  };

  const numDoc = String(input.numeroDocumento || '').trim();
  if (numDoc) {
    payload.numero_documento = numDoc.slice(0, 20);
  }

  const obs = String(input.observacao || '').trim();
  if (obs) {
    payload.observacao = obs.length > 500 ? `${obs.slice(0, 497)}...` : obs;
  }

  const accountId =
    input.idContaCorrente !== null && input.idContaCorrente !== undefined
      ? Number(input.idContaCorrente)
      : 0;
  if (Number.isInteger(accountId) && accountId > 0) {
    payload.id_conta_corrente = accountId;
  }

  const projectId =
    input.codigoProjeto !== null && input.codigoProjeto !== undefined
      ? Number(input.codigoProjeto)
      : 0;
  if (Number.isInteger(projectId) && projectId > 0) {
    payload.codigo_projeto = projectId;
  }

  const dept = String(input.codigoDepartamento || '').trim();
  if (dept) {
    payload.distribuicao = [
      {
        cCodDep: dept,
        nPerDep: 100,
      },
    ];
  }

  return payload;
}

const KNOWN_PAYABLE_ACCOUNT_TO_BANK: Record<number, string> = {
  7654276943: 'Omie.Cash',
  7662742215: 'Itaú',
  7845157479: 'Itaú',
  7845165094: 'Itaú',
  7662736722: 'Bradesco',
  7845159602: 'Bradesco',
  7845166213: 'Bradesco',
  7662738731: 'Banco do Brasil',
  7845161677: 'Banco do Brasil',
  7654276902: 'Pix / Caixinha',
};

/** Converte data DD/MM/YYYY ou YYYY-MM-DD para ISO YYYY-MM-DD sem risco de fuso horário. */
export function parseOmieDateBrToIsoSafe(brOrIso: string): string {
  const s = String(brOrIso || '').trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;

  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Converte o recibo de criação de Contas a Pagar no Omie em uma linha pronta
 * para inserção automática em "Repasses Efetuados".
 */
export function buildRepassLineFromOmiePayableReceipt(
  receipt: OutsourcingOmiePayableReceipt
): Pick<RepassLine, 'date' | 'bank' | 'amount' | 'notes'> {
  const date = parseOmieDateBrToIsoSafe(receipt.dataVencimento);
  const amount = Number(Number(receipt.valorDocumento || 0).toFixed(2));

  const accountId = receipt.contaCorrenteId ? Number(receipt.contaCorrenteId) : 0;
  let bank = 'Omie.Cash';
  if (accountId && KNOWN_PAYABLE_ACCOUNT_TO_BANK[accountId]) {
    bank = KNOWN_PAYABLE_ACCOUNT_TO_BANK[accountId];
  } else if (receipt.contaCorrenteDescricao && receipt.contaCorrenteDescricao.trim()) {
    const normalized = normalizeBankName(receipt.contaCorrenteDescricao);
    bank = normalized.bank;
  }

  const tag = receipt.simulated
    ? '[Omie SIMULADO]'
    : `[Omie #${receipt.codigoLancamentoOmie}]`;

  let notes = `${tag} Saldo Contas a Pagar — ${receipt.fornecedorNome} (${receipt.categoriaDescricao})`;
  if (bank === 'Outro' && receipt.contaCorrenteDescricao) {
    const desc = receipt.contaCorrenteDescricao.trim();
    if (desc && !notes.toLowerCase().includes(desc.toLowerCase())) {
      notes += ` (${desc})`;
    }
  }

  return { date, bank, amount, notes };
}
