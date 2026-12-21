import { NextResponse } from 'next/server';
import axios from 'axios';
import { ClaraConfigService } from '@/services/clara/clara-config.service';
import type { OutsourcingDzmOsReceipt } from '@/types/outsourcing';
import {
  DZM_DEFAULT_ACCOUNT_ID,
  DZM_DEFAULT_DEPARTMENT_CODE,
  DZM_DEFAULT_DEPARTMENT_NAME,
  DZM_DEFAULT_LC116_CODE,
  DZM_DEFAULT_MUNICIPAL_SERVICE_CODE,
  DZM_DEFAULT_PROJECT_ID,
  DZM_DEFAULT_PROJECT_NAME,
  DZM_DEFAULT_REVENUE_CATEGORY_CODE,
  DZM_DEFAULT_REVENUE_CATEGORY_NAME,
  DZM_DEFAULT_SERVICE_ID,
  DZM_DEFAULT_SERVICE_NAME,
  DZM_MARBRASIL_CLIENT_ID,
  DZM_MARBRASIL_CLIENT_NAME,
  DZM_OMIE_COMPANY,
  buildDzmIncluirOsPayload,
  findDefaultDzmCaixinhaAccount,
  findDefaultDzmDepartment,
  findDefaultDzmProject,
} from '@/services/outsourcing-dzm-os.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const settled = await Promise.allSettled([
      ClaraConfigService.getOmieAccounts(false, 'DZM'),
      ClaraConfigService.getOmieProjects('DZM'),
      ClaraConfigService.getOmieDepartments('DZM'),
    ]);
    const rawAccounts = settled[0].status === 'fulfilled' ? settled[0].value : [];
    const rawProjects = settled[1].status === 'fulfilled' ? settled[1].value : [];
    const rawDepartments = settled[2].status === 'fulfilled' ? settled[2].value : [];

    const fallbackAccount = {
      nCodCC: DZM_DEFAULT_ACCOUNT_ID,
      descricao: 'Caixinha',
      tipo: 'CX',
    };

    const accounts = rawAccounts.length > 0 ? [...rawAccounts] : [fallbackAccount];
    if (!accounts.some(a => Number(a.nCodCC) === DZM_DEFAULT_ACCOUNT_ID)) {
      accounts.unshift(fallbackAccount);
    }

    accounts.sort((a, b) => {
      if (Number(a.nCodCC) === DZM_DEFAULT_ACCOUNT_ID) return -1;
      if (Number(b.nCodCC) === DZM_DEFAULT_ACCOUNT_ID) return 1;
      return a.descricao.localeCompare(b.descricao, 'pt-BR');
    });

    const defaultAccount = findDefaultDzmCaixinhaAccount(accounts) || fallbackAccount;

    const fallbackProject = {
      codigo: DZM_DEFAULT_PROJECT_ID,
      descricao: DZM_DEFAULT_PROJECT_NAME,
    };

    const projects = rawProjects
      .map(p => ({ codigo: Number(p.codigo), descricao: String(p.descricao || '').trim() }))
      .filter(p => Number.isInteger(p.codigo) && p.codigo > 0 && p.descricao);
    if (!projects.some(p => p.codigo === DZM_DEFAULT_PROJECT_ID)) {
      projects.unshift(fallbackProject);
    }

    projects.sort((a, b) => {
      if (a.codigo === DZM_DEFAULT_PROJECT_ID) return -1;
      if (b.codigo === DZM_DEFAULT_PROJECT_ID) return 1;
      return a.descricao.localeCompare(b.descricao, 'pt-BR');
    });

    const defaultProject = findDefaultDzmProject(projects) || fallbackProject;

    const fallbackDepartment = {
      codigo: DZM_DEFAULT_DEPARTMENT_CODE,
      descricao: DZM_DEFAULT_DEPARTMENT_NAME,
    };

    const departments = rawDepartments
      .map(d => ({ codigo: String(d.codigo || '').trim(), descricao: String(d.descricao || '').trim() }))
      .filter(d => d.codigo && d.descricao);
    if (!departments.some(d => d.codigo === DZM_DEFAULT_DEPARTMENT_CODE)) {
      departments.unshift(fallbackDepartment);
    }

    departments.sort((a, b) => {
      if (a.codigo === DZM_DEFAULT_DEPARTMENT_CODE) return -1;
      if (b.codigo === DZM_DEFAULT_DEPARTMENT_CODE) return 1;
      return a.descricao.localeCompare(b.descricao, 'pt-BR');
    });

    const defaultDepartment = findDefaultDzmDepartment(departments) || fallbackDepartment;

    return NextResponse.json(
      {
        success: true,
        company: DZM_OMIE_COMPANY,
        defaults: {
          account: defaultAccount,
          project: defaultProject,
          department: defaultDepartment,
          clientId: DZM_MARBRASIL_CLIENT_ID,
          clientName: DZM_MARBRASIL_CLIENT_NAME,
          serviceId: DZM_DEFAULT_SERVICE_ID,
          serviceName: DZM_DEFAULT_SERVICE_NAME,
          serviceLc116: DZM_DEFAULT_LC116_CODE,
          serviceMunicipal: DZM_DEFAULT_MUNICIPAL_SERVICE_CODE,
          categoryCode: DZM_DEFAULT_REVENUE_CATEGORY_CODE,
          categoryName: DZM_DEFAULT_REVENUE_CATEGORY_NAME,
        },
        accounts,
        projects,
        departments,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch {
    console.error('[dzm-os] Erro ao consultar contas/projetos Omie DZM.');
    return NextResponse.json(
      { success: false, error: 'Falha ao carregar contas e projetos da DZM no Omie.' },
      { status: 500 }
    );
  }
}

interface PostBody {
  competencia?: string;
  valorTotal?: number | string;
  dataCompetencia?: string;
  dataPrevisao?: string;
  dataVencimento?: string;
  idContaCorrente?: number | string;
  contaCorrenteDescricao?: string;
  codigoProjeto?: number | string;
  projetoNome?: string;
  codigoDepartamento?: string;
  departamentoNome?: string;
  codigoServicoMunicipal?: string;
  etapa?: '10' | '50';
  descricaoServico?: string;
  dadosAdicionaisNf?: string;
  clientRequestId?: string;
  isTestMode?: boolean;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PostBody;

    let payload: Record<string, unknown>;
    try {
      payload = buildDzmIncluirOsPayload({
        competencia: String(body.competencia || ''),
        valorTotal: Number(body.valorTotal),
        dataCompetencia: body.dataCompetencia ? String(body.dataCompetencia) : undefined,
        dataPrevisao: String(body.dataPrevisao || ''),
        dataVencimento: String(body.dataVencimento || ''),
        idContaCorrente: body.idContaCorrente ? Number(body.idContaCorrente) : DZM_DEFAULT_ACCOUNT_ID,
        codigoProjeto: body.codigoProjeto ? Number(body.codigoProjeto) : DZM_DEFAULT_PROJECT_ID,
        codigoDepartamento: body.codigoDepartamento
          ? String(body.codigoDepartamento)
          : DZM_DEFAULT_DEPARTMENT_CODE,
        codigoServicoMunicipal: body.codigoServicoMunicipal
          ? String(body.codigoServicoMunicipal)
          : DZM_DEFAULT_MUNICIPAL_SERVICE_CODE,
        etapa: body.etapa === '10' ? '10' : '50',
        descricaoServico: String(body.descricaoServico || ''),
        dadosAdicionaisNf: body.dadosAdicionaisNf ? String(body.dadosAdicionaisNf) : '',
        clientRequestId: body.clientRequestId ? String(body.clientRequestId) : undefined,
      });
    } catch (validationErr: unknown) {
      return NextResponse.json(
        {
          success: false,
          error:
            validationErr instanceof Error
              ? validationErr.message
              : 'Dados inválidos para gerar a OS na DZM.',
        },
        { status: 400 }
      );
    }

    const cabecalho = payload.Cabecalho as Record<string, unknown>;
    const infoAdic = payload.InformacoesAdicionais as Record<string, unknown>;
    const departamentos = (payload.Departamentos || []) as Array<Record<string, unknown>>;
    const servicos = payload.ServicosPrestados as Array<Record<string, unknown>>;
    const parcelas = payload.Parcelas as Array<Record<string, unknown>>;

    const baseReceipt: Omit<OutsourcingDzmOsReceipt, 'simulated' | 'codigoOsOmie' | 'numeroOsOmie'> = {
      codigoIntegracaoOs: String(cabecalho.cCodIntOS || ''),
      etapa: String(cabecalho.cEtapa || '50'),
      valorTotal: Number(servicos[0]?.nValUnit) || 0,
      dataCompetencia: String(infoAdic.dDataRps || ''),
      dataPrevisao: String(cabecalho.dDtPrevisao || ''),
      dataVencimento: String(parcelas[0]?.dDtVenc || ''),
      empresaEmissora: DZM_OMIE_COMPANY,
      clienteNome: DZM_MARBRASIL_CLIENT_NAME,
      categoriaCodigo: String(infoAdic.cCodCateg || DZM_DEFAULT_REVENUE_CATEGORY_CODE),
      contaCorrenteId: Number(infoAdic.nCodCC) || DZM_DEFAULT_ACCOUNT_ID,
      contaCorrenteDescricao: String(body.contaCorrenteDescricao || 'Caixinha'),
      projetoCodigo: Number(infoAdic.nCodProj) || DZM_DEFAULT_PROJECT_ID,
      projetoNome: String(body.projetoNome || DZM_DEFAULT_PROJECT_NAME),
      departamentoCodigo: String(departamentos[0]?.cCodDepto || DZM_DEFAULT_DEPARTMENT_CODE),
      departamentoNome: String(body.departamentoNome || DZM_DEFAULT_DEPARTMENT_NAME),
      servicoCodigo: Number(servicos[0]?.nCodServico) || DZM_DEFAULT_SERVICE_ID,
      servicoMunicipal: String(servicos[0]?.cCodServMun || DZM_DEFAULT_MUNICIPAL_SERVICE_CODE),
      createdAt: new Date().toISOString(),
    };

    // SOMENTE geração da OS (IncluirOS) — nunca dispara faturamento/baixa nesta etapa.
    if (Boolean(body.isTestMode)) {
      return NextResponse.json({
        success: true,
        receipt: {
          simulated: true,
          codigoOsOmie: null,
          numeroOsOmie: null,
          ...baseReceipt,
        } satisfies OutsourcingDzmOsReceipt,
      });
    }

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials('DZM');
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (DZM) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    let omieRes;
    try {
      omieRes = await axios.post(
        'https://app.omie.com.br/api/v1/servicos/os/',
        {
          call: 'IncluirOS',
          app_key: appKey,
          app_secret: appSecret,
          param: [payload],
        },
        { timeout: 20000 }
      );
    } catch (axiosErr: unknown) {
      const errObj = axiosErr as {
        response?: { data?: { faultstring?: string; cDescStatus?: string } };
        message?: string;
      };
      const omieMsg =
        errObj.response?.data?.faultstring ||
        errObj.response?.data?.cDescStatus ||
        errObj.message ||
        'Erro de comunicação com o Omie DZM.';
      return NextResponse.json(
        { success: false, error: `Omie DZM recusou a OS: ${omieMsg}` },
        { status: 502 }
      );
    }

    const codigoOsOmie = Number(omieRes.data?.nCodOS);
    const numeroOsOmie = omieRes.data?.cNumOS ? String(omieRes.data.cNumOS) : null;
    if (!codigoOsOmie) {
      const errMsg =
        omieRes.data?.faultstring ||
        omieRes.data?.cDescStatus ||
        'O Omie DZM não retornou o código da OS criada.';
      return NextResponse.json(
        { success: false, error: `Omie DZM não confirmou a OS: ${errMsg}` },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      receipt: {
        simulated: false,
        codigoOsOmie,
        numeroOsOmie,
        ...baseReceipt,
      } satisfies OutsourcingDzmOsReceipt,
    });
  } catch {
    console.error('[dzm-os] Erro interno ao gerar OS na DZM.');
    return NextResponse.json(
      { success: false, error: 'Erro interno ao gerar Ordem de Serviço na DZM.' },
      { status: 500 }
    );
  }
}
