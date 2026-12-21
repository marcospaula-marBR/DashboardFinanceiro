import { NextResponse } from 'next/server';
import axios from 'axios';
import { ClaraConfigService } from '@/services/clara/clara-config.service';
import type { OmieSupplierOption } from '@/types/clara.types';
import type { OutsourcingOmiePayableReceipt } from '@/types/outsourcing';
import {
  OUTSOURCING_OMIE_COMPANY,
  OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
  OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ,
  buildOutsourcingOmieContaPagarPayload,
  findDefaultDzmSupplier,
  findDefaultOutsourcingAccount,
  findDefaultOutsourcingProject,
  findTargetOmieCategory,
} from '@/services/outsourcing-omie-payable.service';

export const dynamic = 'force-dynamic';

function decodeHtml(str: string): string {
  return (str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function formatCnpjForOmieFilter(digits: string): string {
  if (digits.length !== 14) return digits;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

async function fetchOmieSuppliersDirectFallback(query: string): Promise<OmieSupplierOption[]> {
  const { appKey, appSecret } = ClaraConfigService.getOmieCredentials(OUTSOURCING_OMIE_COMPANY);
  if (!appKey || !appSecret) return [];

  const clean = query.trim();
  const digits = clean.replace(/\D/g, '');
  const filtro: Record<string, string> = {};

  if (digits.length === 14) {
    filtro.cnpj_cpf = formatCnpjForOmieFilter(digits);
  } else if (digits.length === 11) {
    filtro.cnpj_cpf = digits;
  } else {
    filtro.nome_fantasia = clean;
  }

  try {
    const res = await axios.post(
      'https://app.omie.com.br/api/v1/geral/clientes/',
      {
        call: 'ListarClientes',
        app_key: appKey,
        app_secret: appSecret,
        param: [
          {
            pagina: 1,
            registros_por_pagina: 30,
            apenas_importado_api: 'N',
            clientesFiltro: filtro,
          },
        ],
      },
      { timeout: 15000 }
    );

    const list = (res.data?.clientes_cadastro || []) as Array<Record<string, unknown>>;
    return list
      .map(c => {
        const cod = Number(c.codigo_cliente_omie);
        if (!cod) return null;
        const razao = decodeHtml(String(c.razao_social || c.nome_fantasia || ''));
        const fantasia = decodeHtml(String(c.nome_fantasia || c.razao_social || ''));
        return {
          codigo_cliente_omie: cod,
          razao_social: razao,
          nome_fantasia: fantasia,
          cnpj_cpf: typeof c.cnpj_cpf === 'string' && c.cnpj_cpf.trim() ? c.cnpj_cpf.trim() : undefined,
        } as OmieSupplierOption;
      })
      .filter((item): item is OmieSupplierOption => item !== null);
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const supplierQuery = (searchParams.get('supplierQuery') || '').trim();

    if (supplierQuery) {
      let suppliers = await ClaraConfigService.searchOmieSuppliers(
        supplierQuery,
        OUTSOURCING_OMIE_COMPANY
      );
      if (suppliers.length === 0) {
        suppliers = await fetchOmieSuppliersDirectFallback(supplierQuery);
      }
      return NextResponse.json(
        { success: true, company: OUTSOURCING_OMIE_COMPANY, suppliers },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const results = await Promise.allSettled([
      ClaraConfigService.getOmieCategories(OUTSOURCING_OMIE_COMPANY),
      ClaraConfigService.getOmieAccounts(false, OUTSOURCING_OMIE_COMPANY),
      ClaraConfigService.getOmieDepartments(OUTSOURCING_OMIE_COMPANY),
      ClaraConfigService.getOmieProjects(OUTSOURCING_OMIE_COMPANY),
      ClaraConfigService.searchOmieSuppliers(
        OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ,
        OUTSOURCING_OMIE_COMPANY
      ),
      ClaraConfigService.searchOmieSuppliers('DZM', OUTSOURCING_OMIE_COMPANY),
      ClaraConfigService.getOmieSuppliers(OUTSOURCING_OMIE_COMPANY),
    ]);

    const categories = results[0].status === 'fulfilled' ? results[0].value : [];
    const rawAccounts = results[1].status === 'fulfilled' ? results[1].value : [];
    const departments = results[2].status === 'fulfilled' ? results[2].value : [];
    const rawProjects = results[3].status === 'fulfilled' ? results[3].value : [];
    const dzmByCnpj = results[4].status === 'fulfilled' ? results[4].value : [];
    const dzmByName = results[5].status === 'fulfilled' ? results[5].value : [];
    const allSuppliers = results[6].status === 'fulfilled' ? results[6].value : [];

    // Normaliza e garante Climatização B2G na lista de projetos
    const projects = rawProjects
      .map(p => ({ codigo: Number(p.codigo), descricao: String(p.descricao || '').trim() }))
      .filter(p => Number.isInteger(p.codigo) && p.codigo > 0 && p.descricao);
    if (!projects.some(p => p.codigo === OUTSOURCING_OMIE_DEFAULT_PROJECT_ID)) {
      projects.unshift({
        codigo: OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
        descricao: OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
      });
    }
    projects.sort((a, b) => {
      if (a.codigo === OUTSOURCING_OMIE_DEFAULT_PROJECT_ID) return -1;
      if (b.codigo === OUTSOURCING_OMIE_DEFAULT_PROJECT_ID) return 1;
      return a.descricao.localeCompare(b.descricao, 'pt-BR');
    });

    // Ordena contas colocando "Omie.CASH" (7654276943) primeiro, depois CC/AD/CX
    const accounts = [...rawAccounts].sort((a, b) => {
      if (Number(a.nCodCC) === OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID) return -1;
      if (Number(b.nCodCC) === OUTSOURCING_OMIE_DEFAULT_ACCOUNT_ID) return 1;
      const rank = (tipo: string) => (tipo === 'CC' ? 0 : tipo === 'AD' ? 1 : tipo === 'CX' ? 2 : 3);
      const diff = rank(a.tipo) - rank(b.tipo);
      return diff !== 0 ? diff : a.descricao.localeCompare(b.descricao, 'pt-BR');
    });

    // Consolida fornecedores únicos garantindo D.Z.M no topo
    const supplierMap = new Map<number, OmieSupplierOption>();
    for (const s of [...dzmByCnpj, ...dzmByName]) {
      supplierMap.set(s.codigo_cliente_omie, s);
    }

    let defaultSupplier = findDefaultDzmSupplier(Array.from(supplierMap.values()));
    if (!defaultSupplier) {
      defaultSupplier = findDefaultDzmSupplier(allSuppliers);
    }
    if (!defaultSupplier) {
      const directDzm = await fetchOmieSuppliersDirectFallback(OUTSOURCING_OMIE_DEFAULT_SUPPLIER_CNPJ);
      for (const s of directDzm) {
        supplierMap.set(s.codigo_cliente_omie, s);
      }
      defaultSupplier = findDefaultDzmSupplier(directDzm);
    }
    if (defaultSupplier) {
      supplierMap.set(defaultSupplier.codigo_cliente_omie, defaultSupplier);
    }

    // Inclui amostra dos primeiros 150 fornecedores (sem perder o DZM no topo)
    for (const s of allSuppliers) {
      if (supplierMap.size >= 150) break;
      if (!supplierMap.has(s.codigo_cliente_omie)) {
        supplierMap.set(s.codigo_cliente_omie, s);
      }
    }

    const defaultCategory = findTargetOmieCategory(categories);
    const defaultAccount = findDefaultOutsourcingAccount(accounts);
    const defaultProject = findDefaultOutsourcingProject(projects);

    return NextResponse.json(
      {
        success: true,
        company: OUTSOURCING_OMIE_COMPANY,
        defaults: {
          category: defaultCategory,
          supplier: defaultSupplier,
          account: defaultAccount,
          project: defaultProject,
        },
        categories,
        accounts,
        projects,
        departments,
        suppliers: Array.from(supplierMap.values()),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch {
    console.error('[omie-payable] Erro ao consultar recursos Omie Mar Brasil.');
    return NextResponse.json(
      { success: false, error: 'Falha ao carregar recursos do Omie (Mar Brasil).' },
      { status: 500 }
    );
  }
}

interface PostBody {
  competencia?: string;
  valorDocumento?: number | string;
  codigoClienteFornecedor?: number | string;
  fornecedorNome?: string;
  codigoCategoria?: string;
  categoriaDescricao?: string;
  dataVencimento?: string;
  dataEmissao?: string;
  dataEntrada?: string;
  idContaCorrente?: number | string | null;
  contaCorrenteDescricao?: string | null;
  codigoProjeto?: number | string | null;
  projetoNome?: string | null;
  codigoDepartamento?: string | null;
  numeroDocumento?: string;
  observacao?: string;
  clientRequestId?: string;
  isTestMode?: boolean;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PostBody;

    let payload;
    try {
      payload = buildOutsourcingOmieContaPagarPayload({
        competencia: String(body.competencia || ''),
        valorDocumento: Number(body.valorDocumento),
        codigoClienteFornecedor: Number(body.codigoClienteFornecedor),
        codigoCategoria: String(body.codigoCategoria || ''),
        dataVencimento: String(body.dataVencimento || ''),
        dataEmissao: String(body.dataEmissao || ''),
        dataEntrada: body.dataEntrada ? String(body.dataEntrada) : undefined,
        idContaCorrente:
          body.idContaCorrente !== null && body.idContaCorrente !== undefined && String(body.idContaCorrente).trim() !== ''
            ? Number(body.idContaCorrente)
            : null,
        codigoProjeto:
          body.codigoProjeto !== null && body.codigoProjeto !== undefined && String(body.codigoProjeto).trim() !== ''
            ? Number(body.codigoProjeto)
            : OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
        codigoDepartamento: body.codigoDepartamento ? String(body.codigoDepartamento) : null,
        numeroDocumento: body.numeroDocumento ? String(body.numeroDocumento) : undefined,
        observacao: body.observacao ? String(body.observacao) : undefined,
        clientRequestId: body.clientRequestId ? String(body.clientRequestId) : undefined,
      });
    } catch (validationErr: unknown) {
      return NextResponse.json(
        {
          success: false,
          error:
            validationErr instanceof Error
              ? validationErr.message
              : 'Dados inválidos para gerar o lançamento no Omie.',
        },
        { status: 400 }
      );
    }

    const baseReceipt: Omit<OutsourcingOmiePayableReceipt, 'simulated' | 'codigoLancamentoOmie'> = {
      codigoLancamentoIntegracao: payload.codigo_lancamento_integracao,
      valorDocumento: payload.valor_documento,
      dataVencimento: payload.data_vencimento,
      numeroDocumento: payload.numero_documento || '',
      empresa: OUTSOURCING_OMIE_COMPANY,
      categoriaCodigo: payload.codigo_categoria,
      categoriaDescricao: String(body.categoriaDescricao || payload.codigo_categoria),
      fornecedorCodigo: payload.codigo_cliente_fornecedor,
      fornecedorNome: String(body.fornecedorNome || `Fornecedor #${payload.codigo_cliente_fornecedor}`),
      contaCorrenteId: payload.id_conta_corrente ?? null,
      contaCorrenteDescricao: body.contaCorrenteDescricao ? String(body.contaCorrenteDescricao) : null,
      projetoCodigo: payload.codigo_projeto ?? null,
      projetoNome: body.projetoNome ? String(body.projetoNome) : (payload.codigo_projeto === OUTSOURCING_OMIE_DEFAULT_PROJECT_ID ? OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME : null),
      createdAt: new Date().toISOString(),
    };

    if (Boolean(body.isTestMode)) {
      return NextResponse.json({
        success: true,
        receipt: {
          simulated: true,
          codigoLancamentoOmie: null,
          ...baseReceipt,
        } satisfies OutsourcingOmiePayableReceipt,
      });
    }

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials(OUTSOURCING_OMIE_COMPANY);
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (Mar Brasil) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    let omieRes;
    try {
      omieRes = await axios.post(
        'https://app.omie.com.br/api/v1/financas/contapagar/',
        {
          call: 'IncluirContaPagar',
          app_key: appKey,
          app_secret: appSecret,
          param: [payload],
        },
        { timeout: 20000 }
      );
    } catch (axiosErr: unknown) {
      const errObj = axiosErr as { response?: { data?: { faultstring?: string; descricao_status?: string } }; message?: string };
      const omieMsg =
        errObj.response?.data?.faultstring ||
        errObj.response?.data?.descricao_status ||
        errObj.message ||
        'Erro de comunicação com o Omie.';
      return NextResponse.json(
        { success: false, error: `Omie recusou o lançamento: ${omieMsg}` },
        { status: 502 }
      );
    }

    const codigoLancamentoOmie = Number(omieRes.data?.codigo_lancamento_omie);
    if (!codigoLancamentoOmie) {
      const errMsg =
        omieRes.data?.faultstring ||
        omieRes.data?.descricao_status ||
        'O Omie não retornou o número do lançamento criado.';
      return NextResponse.json(
        { success: false, error: `Omie não confirmou o lançamento: ${errMsg}` },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      receipt: {
        simulated: false,
        codigoLancamentoOmie,
        ...baseReceipt,
      } satisfies OutsourcingOmiePayableReceipt,
    });
  } catch {
    console.error('[omie-payable] Erro interno ao enviar Contas a Pagar.');
    return NextResponse.json(
      { success: false, error: 'Erro interno ao gerar o lançamento no Omie.' },
      { status: 500 }
    );
  }
}
