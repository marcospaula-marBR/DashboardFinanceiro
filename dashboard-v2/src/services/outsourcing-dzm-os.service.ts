import type {
  OutsourcingDzmOsInput,
  RepassLine,
} from '@/types/outsourcing';
import {
  formatIsoDateToOmieBr,
  getCompetenceLastDayIso,
  type MinimalOmieAccount,
  type MinimalOmieProject,
} from '@/services/outsourcing-omie-payable.service';

export const DZM_OMIE_COMPANY = 'D.Z.M LTDA';
export const DZM_MARBRASIL_CLIENT_ID = 11340982748;
export const DZM_MARBRASIL_CLIENT_NAME = 'MAR BRASIL';
export const DZM_DEFAULT_SERVICE_ID = 11379401825;
export const DZM_DEFAULT_SERVICE_NAME = 'Terceirização DZM x MBR';
export const DZM_DEFAULT_LC116_CODE = '17.02';
export const DZM_DEFAULT_MUNICIPAL_SERVICE_CODE = '170201';
export const DZM_DEFAULT_REVENUE_CATEGORY_CODE = '1.01.99';
export const DZM_DEFAULT_REVENUE_CATEGORY_NAME = 'Terceirização de Mão de Obra - Receita';
export const DZM_DEFAULT_ACCOUNT_ID = 11336184940; // Caixinha
export const DZM_DEFAULT_PROJECT_ID = 11354705374; // DZM - Terceirização
export const DZM_DEFAULT_PROJECT_NAME = 'DZM - Terceirização';
export const DZM_DEFAULT_DEPARTMENT_CODE = '11354703187'; // DZM - Terceirização
export const DZM_DEFAULT_DEPARTMENT_NAME = 'DZM - Terceirização';

export interface MinimalOmieDepartment {
  codigo: string;
  descricao: string;
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatBrCurrencyNumber(value: number): string {
  const num = Number(value) || 0;
  return num.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function addDaysToIso(isoDate: string, days: number): string {
  const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function formatIsoToBrShort(isoDate: string): string {
  const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

/**
 * Monta a descrição da OS no padrão exato já usado pela DZM (OS #59):
 * "Prestação de Serviços referente ao ciclo MM/YYYY|Prestação de Serviços Diversos - Data: DD/MM/YYYY R$ X.XXX,XX|..."
 */
export function buildDzmOsServiceDescription(
  competencia: string,
  repassLines: Array<Pick<RepassLine, 'date' | 'amount'>>
): string {
  const compMatch = String(competencia || '').trim().match(/^(\d{4})-(\d{2})/);
  const compLabel = compMatch ? `${compMatch[2]}/${compMatch[1]}` : String(competencia || '').trim();
  const header = `Prestação de Serviços referente ao ciclo ${compLabel}`;

  const sortedValid = [...(repassLines || [])]
    .filter(line => (Number(line?.amount) || 0) > 0 && /^\d{4}-\d{2}-\d{2}/.test(String(line?.date || '')))
    .sort((a, b) => String(a.date).slice(0, 10).localeCompare(String(b.date).slice(0, 10)));

  if (sortedValid.length === 0) {
    return header;
  }

  const lines = sortedValid.map(line => {
    const dtBr = formatIsoToBrShort(String(line.date).slice(0, 10));
    const amtFmt = formatBrCurrencyNumber(Number(line.amount) || 0);
    return `Prestação de Serviços Diversos - Data: ${dtBr} ${amtFmt}`;
  });

  return [header, ...lines].join('|');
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

/** Gera cCodIntOS determinístico de exatamente 20 caracteres (prefixo 'OS' + 18 hex). */
export function generateDzmOsIntegrationId(params: {
  competencia: string;
  valorTotal: number;
  clientRequestId?: string;
}): string {
  const cleanComp = String(params.competencia || '').slice(0, 7);
  const valStr = (Number(params.valorTotal) || 0).toFixed(2);
  const reqStr = String(params.clientRequestId || '').trim();
  const base = `DZM-OS|${cleanComp}|${valStr}|${reqStr}`;
  const hex =
    mixHash32(base, 0x811c9dc5) +
    mixHash32(`${base}#2`, 0x9e3779b9) +
    mixHash32(`${base}#3`, 0x27d4eb2f);
  return `OS${hex.slice(0, 18)}`;
}

/** Localiza a conta padrão "Caixinha" (11336184940) da DZM. */
export function findDefaultDzmCaixinhaAccount<T extends MinimalOmieAccount>(
  accounts: T[]
): T | null {
  if (!Array.isArray(accounts) || accounts.length === 0) return null;

  const byId = accounts.find(a => Number(a.nCodCC) === DZM_DEFAULT_ACCOUNT_ID);
  if (byId) return byId;

  const byName = accounts.find(a => normalizeText(a.descricao).includes('caixinha'));
  return byName || null;
}

/** Localiza o projeto padrão "DZM - Terceirização" (11354705374) da DZM. */
export function findDefaultDzmProject<T extends MinimalOmieProject>(
  projects: T[]
): T | null {
  if (!Array.isArray(projects) || projects.length === 0) return null;

  const byId = projects.find(p => Number(p.codigo) === DZM_DEFAULT_PROJECT_ID);
  if (byId) return byId;

  const byName = projects.find(p => {
    const name = normalizeText(p.descricao);
    return name.includes('dzm') && name.includes('terceiriza') && !name.includes('ybox');
  });
  return byName || null;
}

/** Localiza o departamento padrão "DZM - Terceirização" (11354703187) da DZM. */
export function findDefaultDzmDepartment<T extends MinimalOmieDepartment>(
  departments: T[]
): T | null {
  if (!Array.isArray(departments) || departments.length === 0) return null;

  const byCode = departments.find(d => String(d.codigo || '').trim() === DZM_DEFAULT_DEPARTMENT_CODE);
  if (byCode) return byCode;

  const byName = departments.find(d => {
    const name = normalizeText(d.descricao);
    return name.includes('dzm') && name.includes('terceiriza') && !name.includes('ybox');
  });
  return byName || null;
}

/**
 * Monta payload oficial para `IncluirOS` no Omie da DZM (somente criação da OS — sem faturar).
 */
export function buildDzmIncluirOsPayload(
  input: OutsourcingDzmOsInput
): Record<string, unknown> {
  const rawVal = Number(input?.valorTotal);
  if (!Number.isFinite(rawVal) || rawVal <= 0) {
    throw new Error('O valor total da Ordem de Serviço deve ser maior que zero.');
  }
  const valorTotal = Number(rawVal.toFixed(2));

  const desc = String(input?.descricaoServico || '').trim();
  if (!desc) {
    throw new Error('A descrição do serviço (cDescServ) é obrigatória.');
  }

  const rawCompIso = input.dataCompetencia?.trim() || getCompetenceLastDayIso(input.competencia);
  const dDataRps = formatIsoDateToOmieBr(rawCompIso);
  const dDtPrevisao = formatIsoDateToOmieBr(input.dataPrevisao);
  const dDtVenc = formatIsoDateToOmieBr(input.dataVencimento);

  const codigoIntegracao = generateDzmOsIntegrationId({
    competencia: input.competencia,
    valorTotal,
    clientRequestId: input.clientRequestId,
  });

  const etapa = input.etapa === '10' ? '10' : '50';
  const nCodCli = Number(input.codigoCliente) > 0 ? Number(input.codigoCliente) : DZM_MARBRASIL_CLIENT_ID;
  const cCodCateg = String(input.codigoCategoria || DZM_DEFAULT_REVENUE_CATEGORY_CODE).trim();
  const nCodCC = Number(input.idContaCorrente) > 0 ? Number(input.idContaCorrente) : DZM_DEFAULT_ACCOUNT_ID;
  const nCodProj = Number(input.codigoProjeto) > 0 ? Number(input.codigoProjeto) : DZM_DEFAULT_PROJECT_ID;
  const cCodDepto = String(input.codigoDepartamento || DZM_DEFAULT_DEPARTMENT_CODE).trim() || DZM_DEFAULT_DEPARTMENT_CODE;
  const nCodServico = Number(input.codigoServico) > 0 ? Number(input.codigoServico) : DZM_DEFAULT_SERVICE_ID;
  const cCodServLC116 = String(input.codigoServicoLC116 || DZM_DEFAULT_LC116_CODE).trim();
  const cCodServMun = String(input.codigoServicoMunicipal || DZM_DEFAULT_MUNICIPAL_SERVICE_CODE).trim();

  return {
    Cabecalho: {
      cCodIntOS: codigoIntegracao,
      nCodCli,
      cEtapa: etapa,
      dDtPrevisao,
      cCodParc: '000',
      nQtdeParc: 1,
    },
    InformacoesAdicionais: {
      cCodCateg,
      nCodCC,
      nCodProj,
      dDataRps,
      cDadosAdicNF: String(input.dadosAdicionaisNf || '').trim(),
    },
    Departamentos: [
      {
        cCodDepto,
        nPerc: 100,
        nValor: valorTotal,
        nValorFixo: 'N',
      },
    ],
    ServicosPrestados: [
      {
        nCodServico,
        cCodServLC116,
        cCodServMun,
        nQtde: 1,
        nValUnit: valorTotal,
        cDescServ: desc,
        cTribServ: '01',
        cRetemISS: 'N',
        impostos: {
          cRetemCOFINS: 'N',
          cRetemCSLL: 'N',
          cRetemINSS: 'N',
          cRetemIRRF: 'N',
          cRetemPIS: 'N',
        },
      },
    ],
    Parcelas: [
      {
        nParcela: 1,
        dDtVenc,
        nValor: valorTotal,
        nPercentual: 100,
      },
    ],
  };
}
