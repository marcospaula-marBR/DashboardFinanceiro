import { NextResponse } from 'next/server';
import axios from 'axios';
import { ClaraConfigService } from '@/services/clara/clara-config.service';
import type { DzmNfseCrAdjustmentResult, DzmNfseReceipt } from '@/types/outsourcing';
import {
  DZM_MARBRASIL_CLIENT_ID,
  DZM_OMIE_COMPANY,
} from '@/services/outsourcing-dzm-os.service';
import {
  formatIsoDateToOmieBr,
  getCompetenceLastDayIso,
} from '@/services/outsourcing-omie-payable.service';
import {
  buildAlterarContaReceberDataRegistroPayloads,
  buildDzmFaturarOsPayload,
  buildDzmValidarOsPayload,
  extractDzmOsSummary,
  findContasReceberForOs,
  parseDzmStatusOsNfseInfo,
} from '@/services/outsourcing-dzm-nfse.service';

export const dynamic = 'force-dynamic';

const OMIE_OS_URL = 'https://app.omie.com.br/api/v1/servicos/os/';
const OMIE_OSP_URL = 'https://app.omie.com.br/api/v1/servicos/osp/';
const OMIE_CR_URL = 'https://app.omie.com.br/api/v1/financas/contareceber/';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function extractOmieError(err: unknown, fallback: string): string {
  const obj = err as {
    response?: { data?: { faultstring?: string; cDescStatus?: string } };
    message?: string;
  };
  return (
    obj?.response?.data?.faultstring ||
    obj?.response?.data?.cDescStatus ||
    obj?.message ||
    fallback
  );
}

async function omiePost(
  url: string,
  call: string,
  appKey: string,
  appSecret: string,
  param: Record<string, unknown>,
  timeout = 20000
): Promise<Record<string, unknown>> {
  const res = await axios.post(
    url,
    { call, app_key: appKey, app_secret: appSecret, param: [param] },
    { timeout }
  );
  return (res.data || {}) as Record<string, unknown>;
}

async function tryAdjustCrDataRegistro(params: {
  appKey: string;
  appSecret: string;
  codigoOsOmie: number;
  numeroOsOmie: string | null;
  dataRegistroIso: string;
}): Promise<DzmNfseCrAdjustmentResult> {
  const targetBr = formatIsoDateToOmieBr(params.dataRegistroIso);
  try {
    const crListRes = await omiePost(
      OMIE_CR_URL,
      'ListarContasReceber',
      params.appKey,
      params.appSecret,
      {
        pagina: 1,
        registros_por_pagina: 100,
        filtrar_cliente: DZM_MARBRASIL_CLIENT_ID,
      }
    );
    const list = Array.isArray(crListRes.conta_receber_cadastro)
      ? (crListRes.conta_receber_cadastro as Array<Record<string, unknown>>)
      : [];

    const cr = findContasReceberForOs(list, params.codigoOsOmie, params.numeroOsOmie);
    if (!cr) {
      return {
        attempted: true,
        adjusted: false,
        pendingCr: true,
        codigoLancamentoOmie: null,
        numeroDocumento: null,
        dataRegistroAnterior: null,
        dataRegistroAplicada: null,
        error: null,
      };
    }

    const codigoLanc = Number(cr.codigo_lancamento_omie);
    const numeroDoc = String(cr.numero_documento || '').trim() || null;
    const prevDate = String(cr.data_registro || '').trim() || null;
    const existingProject = Number(cr.codigo_projeto) > 0 ? Number(cr.codigo_projeto) : null;
    const existingDist = Array.isArray(cr.distribuicao)
      ? (cr.distribuicao as Array<Record<string, unknown>>)
      : [];
    const existingDept =
      existingDist.map(d => String(d?.cCodDep || '').trim()).find(Boolean) || null;

    const {
      targetProjectId,
      targetDepartmentCode,
      minimalPayload,
      fullFallbackPayload,
      dateAndProjectOnlyPayload,
      dateOnlyPayload,
    } = buildAlterarContaReceberDataRegistroPayloads(cr, params.dataRegistroIso);

    if (prevDate === targetBr && !targetProjectId && !targetDepartmentCode) {
      return {
        attempted: true,
        adjusted: true,
        pendingCr: false,
        codigoLancamentoOmie: codigoLanc,
        numeroDocumento: numeroDoc,
        dataRegistroAnterior: prevDate,
        dataRegistroAplicada: targetBr,
        projetoAplicado: existingProject,
        departamentoAplicado: existingDept,
        error: null,
      };
    }

    // Somente altera data_registro + projeto/departamento quando ausentes — NUNCA chama LancarRecebimento nesta etapa.
    let appliedProject: number | null = existingProject;
    let appliedDept: string | null = existingDept;
    const attempts: Array<{
      payload: Record<string, unknown>;
      proj: number | null;
      dept: string | null;
    }> = [
      {
        payload: minimalPayload,
        proj: targetProjectId ?? existingProject,
        dept: targetDepartmentCode ?? existingDept,
      },
      {
        payload: fullFallbackPayload,
        proj: targetProjectId ?? existingProject,
        dept: targetDepartmentCode ?? existingDept,
      },
      {
        payload: dateAndProjectOnlyPayload,
        proj: targetProjectId ?? existingProject,
        dept: existingDept,
      },
      {
        payload: dateOnlyPayload,
        proj: existingProject,
        dept: existingDept,
      },
    ];

    let lastErr: unknown = null;
    let succeeded = false;
    for (const attempt of attempts) {
      try {
        await omiePost(OMIE_CR_URL, 'AlterarContaReceber', params.appKey, params.appSecret, attempt.payload);
        appliedProject = attempt.proj;
        appliedDept = attempt.dept;
        succeeded = true;
        break;
      } catch (err: unknown) {
        lastErr = err;
      }
    }

    if (!succeeded) {
      throw lastErr;
    }

    return {
      attempted: true,
      adjusted: true,
      pendingCr: false,
      codigoLancamentoOmie: codigoLanc,
      numeroDocumento: numeroDoc,
      dataRegistroAnterior: prevDate,
      dataRegistroAplicada: targetBr,
      projetoAplicado: appliedProject,
      departamentoAplicado: appliedDept,
      error: null,
    };
  } catch (err: unknown) {
    return {
      attempted: true,
      adjusted: false,
      pendingCr: false,
      codigoLancamentoOmie: null,
      numeroDocumento: null,
      dataRegistroAnterior: null,
      dataRegistroAplicada: null,
      error: extractOmieError(err, 'Falha ao ajustar data_registro no Contas a Receber.'),
    };
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const competencia = (searchParams.get('competencia') || '').trim().slice(0, 7);

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials('DZM');
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (DZM) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    const res = await omiePost(OMIE_OS_URL, 'ListarOS', appKey, appSecret, {
      pagina: 1,
      registros_por_pagina: 30,
      apenas_importado_api: 'N',
      ordenar_por: 'CODIGO',
      ordem_decrescente: 'S',
    });

    const rawList = Array.isArray(res.osCadastro)
      ? (res.osCadastro as Array<Record<string, unknown>>)
      : [];

    const mapped = rawList
      .map(item => extractDzmOsSummary(item, competencia))
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const openOrders = mapped.filter(o => !o.faturada);
    const invoicedOrders = mapped.filter(o => o.faturada).slice(0, 10);

    return NextResponse.json(
      {
        success: true,
        company: DZM_OMIE_COMPANY,
        defaultDataRegistro: getCompetenceLastDayIso(competencia),
        openOrders,
        invoicedOrders,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: unknown) {
    console.error('[dzm-os/invoice] Erro ao listar OSs da DZM.');
    return NextResponse.json(
      { success: false, error: extractOmieError(err, 'Falha ao consultar OSs da DZM no Omie.') },
      { status: 502 }
    );
  }
}

interface PostBody {
  action?: 'validate' | 'invoice' | 'sync_status_and_cr';
  codigoOsOmie?: number | string;
  codigoIntegracaoOs?: string;
  numeroOsOmie?: string;
  competencia?: string;
  dataRegistro?: string;
  isTestMode?: boolean;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PostBody;
    const action = body.action || 'invoice';
    const codigoOsOmie = Number(body.codigoOsOmie);
    const codigoIntegracaoOs = String(body.codigoIntegracaoOs || '').trim();
    const numeroOsOmie = body.numeroOsOmie ? String(body.numeroOsOmie).trim() : null;
    const competencia = String(body.competencia || '').trim().slice(0, 7);
    const dataRegistroIso = String(body.dataRegistro || '').trim() || getCompetenceLastDayIso(competencia);
    const isTestMode = Boolean(body.isTestMode);

    let osKeyPayload: Record<string, unknown>;
    try {
      osKeyPayload =
        action === 'validate'
          ? buildDzmValidarOsPayload({ codigoOsOmie, codigoIntegracaoOs })
          : buildDzmFaturarOsPayload({ codigoOsOmie, codigoIntegracaoOs });
    } catch (validationErr: unknown) {
      return NextResponse.json(
        {
          success: false,
          error: validationErr instanceof Error ? validationErr.message : 'OS inválida.',
        },
        { status: 400 }
      );
    }

    // Validação prévia sem faturar
    if (action === 'validate') {
      if (isTestMode) {
        return NextResponse.json({
          success: true,
          valid: true,
          simulated: true,
          statusCode: 'SIM',
          message: 'Validação simulada com sucesso (Modo Teste).',
        });
      }

      const { appKey, appSecret } = ClaraConfigService.getOmieCredentials('DZM');
      if (!appKey || !appSecret) {
        return NextResponse.json(
          { success: false, error: 'Credenciais do Omie (DZM) não configuradas no servidor.' },
          { status: 503 }
        );
      }

      try {
        const valRes = await omiePost(OMIE_OSP_URL, 'ValidarOS', appKey, appSecret, osKeyPayload);
        return NextResponse.json({
          success: true,
          valid: true,
          simulated: false,
          statusCode: String(valRes.cCodStatus || '0'),
          message: String(valRes.cDescStatus || 'OS validada com sucesso no Omie.'),
        });
      } catch (err: unknown) {
        return NextResponse.json(
          {
            success: false,
            valid: false,
            error: `Omie DZM reprovou a validação da OS: ${extractOmieError(err, 'Erro desconhecido.')}`,
          },
          { status: 422 }
        );
      }
    }

    // Valida formato de data_registro antes de qualquer escrita
    let dataRegistroBr: string;
    try {
      dataRegistroBr = formatIsoDateToOmieBr(dataRegistroIso);
    } catch (dateErr: unknown) {
      return NextResponse.json(
        {
          success: false,
          error: dateErr instanceof Error ? dateErr.message : 'Data de registro inválida.',
        },
        { status: 400 }
      );
    }

    // Modo Teste seguro — nunca fatura nem altera títulos reais
    if (isTestMode) {
      const receipt: DzmNfseReceipt = {
        simulated: true,
        codigoOsOmie: Number.isInteger(codigoOsOmie) && codigoOsOmie > 0 ? codigoOsOmie : 0,
        numeroOsOmie,
        codigoIntegracaoOs,
        statusFaturamento: 'SIM',
        descricaoFaturamento:
          action === 'sync_status_and_cr'
            ? 'Sincronização simulada (Modo Teste).'
            : 'Faturamento simulado (Modo Teste). Nenhuma NFS-e real foi emitida.',
        faturada: true,
        numeroNfse: 'SIMULADA',
        numeroRps: 'SIM',
        statusRps: 'SIM',
        urlNfse: null,
        urlPdfNfse: null,
        mensagensPrefeitura: ['Simulação concluída sem envio para a Prefeitura.'],
        crAdjustment: {
          attempted: true,
          adjusted: true,
          pendingCr: false,
          codigoLancamentoOmie: null,
          numeroDocumento: 'SIMULADO',
          dataRegistroAnterior: null,
          dataRegistroAplicada: dataRegistroBr,
          error: null,
        },
        createdAt: new Date().toISOString(),
      };
      return NextResponse.json({ success: true, receipt });
    }

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials('DZM');
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (DZM) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    // Sincronização manual de status da NF + ajuste de data_registro do CR
    if (action === 'sync_status_and_cr') {
      try {
        const statusRes = await omiePost(OMIE_OS_URL, 'StatusOS', appKey, appSecret, {
          ...osKeyPayload,
          lPdfDest: true,
          lMsg: true,
        });
        const nfse = parseDzmStatusOsNfseInfo(statusRes);
        const resolvedOsCode = Number(statusRes.nCodOS) || codigoOsOmie;
        const resolvedNumOs = String(statusRes.cNumOS || numeroOsOmie || '').trim() || null;

        const crAdjustment = await tryAdjustCrDataRegistro({
          appKey,
          appSecret,
          codigoOsOmie: resolvedOsCode,
          numeroOsOmie: resolvedNumOs,
          dataRegistroIso,
        });

        const receipt: DzmNfseReceipt = {
          simulated: false,
          codigoOsOmie: resolvedOsCode,
          numeroOsOmie: resolvedNumOs,
          codigoIntegracaoOs: String(statusRes.cCodIntOS || codigoIntegracaoOs || ''),
          statusFaturamento: nfse.faturada ? '0' : 'PENDENTE',
          descricaoFaturamento: nfse.faturada
            ? 'Status da NFS-e e Contas a Receber sincronizados.'
            : 'OS ainda não consta como faturada no Omie.',
          faturada: nfse.faturada,
          numeroNfse: nfse.numeroNfse,
          numeroRps: nfse.numeroRps,
          statusRps: nfse.statusRps,
          urlNfse: nfse.urlNfse,
          urlPdfNfse: nfse.urlPdfNfse,
          mensagensPrefeitura: nfse.mensagensPrefeitura,
          crAdjustment,
          createdAt: new Date().toISOString(),
        };
        return NextResponse.json({ success: true, receipt });
      } catch (err: unknown) {
        return NextResponse.json(
          {
            success: false,
            error: `Falha ao sincronizar status da OS/NF: ${extractOmieError(err, 'Erro desconhecido.')}`,
          },
          { status: 502 }
        );
      }
    }

    // Fluxo completo de faturamento: ConsultarOS -> ValidarOS -> FaturarOS -> polling StatusOS + CR -> AlterarContaReceber(data_registro)
    let resolvedOsCode = codigoOsOmie;
    let resolvedNumOs = numeroOsOmie;
    let resolvedCodIntOs = codigoIntegracaoOs;

    try {
      const consultRes = await omiePost(OMIE_OS_URL, 'ConsultarOS', appKey, appSecret, osKeyPayload);
      const cab = (consultRes.Cabecalho || {}) as Record<string, unknown>;
      const infoCad = (consultRes.InfoCadastro || {}) as Record<string, unknown>;

      resolvedOsCode = Number(cab.nCodOS) || resolvedOsCode;
      resolvedNumOs = String(cab.cNumOS || resolvedNumOs || '').trim() || null;
      resolvedCodIntOs = String(cab.cCodIntOS || resolvedCodIntOs || '');

      if (String(infoCad.cCancelada || '').toUpperCase() === 'S') {
        return NextResponse.json(
          { success: false, error: 'Esta OS está cancelada no Omie e não pode ser faturada.' },
          { status: 409 }
        );
      }
      if (String(infoCad.cFaturada || '').toUpperCase() === 'S') {
        return NextResponse.json(
          {
            success: false,
            error: 'Esta OS já está faturada no Omie. Use a aba "OSs já Faturadas" para consultar a NFS-e ou ajustar a data de registro.',
          },
          { status: 409 }
        );
      }
    } catch (err: unknown) {
      return NextResponse.json(
        {
          success: false,
          error: `Não foi possível consultar a OS antes de faturar: ${extractOmieError(err, 'Erro desconhecido.')}`,
        },
        { status: 502 }
      );
    }

    try {
      await omiePost(OMIE_OSP_URL, 'ValidarOS', appKey, appSecret, { nCodOS: resolvedOsCode });
    } catch (err: unknown) {
      return NextResponse.json(
        {
          success: false,
          error: `Validação prévia recusada pelo Omie (OS não foi faturada): ${extractOmieError(err, 'Erro desconhecido.')}`,
        },
        { status: 422 }
      );
    }

    let fatRes: Record<string, unknown>;
    try {
      fatRes = await omiePost(OMIE_OSP_URL, 'FaturarOS', appKey, appSecret, { nCodOS: resolvedOsCode });
    } catch (err: unknown) {
      return NextResponse.json(
        {
          success: false,
          error: `Omie DZM recusou o faturamento (FaturarOS): ${extractOmieError(err, 'Erro desconhecido.')}`,
        },
        { status: 502 }
      );
    }

    // Polling curto limitado (máx. 4 tentativas × 2,5s) para aguardar retorno da Prefeitura e criação do CR
    let nfseInfo = parseDzmStatusOsNfseInfo({});
    let crAdjustment: DzmNfseCrAdjustmentResult = {
      attempted: false,
      adjusted: false,
      pendingCr: true,
      codigoLancamentoOmie: null,
      numeroDocumento: null,
      dataRegistroAnterior: null,
      dataRegistroAplicada: null,
      error: null,
    };

    for (let attempt = 1; attempt <= 4; attempt++) {
      await sleep(2500);
      try {
        const statusRes = await omiePost(OMIE_OS_URL, 'StatusOS', appKey, appSecret, {
          nCodOS: resolvedOsCode,
          lPdfDest: true,
          lMsg: true,
        });
        nfseInfo = parseDzmStatusOsNfseInfo(statusRes);
      } catch {
        // Continua para tentar CR / próxima tentativa
      }

      if (!crAdjustment.adjusted && !crAdjustment.error) {
        crAdjustment = await tryAdjustCrDataRegistro({
          appKey,
          appSecret,
          codigoOsOmie: resolvedOsCode,
          numeroOsOmie: resolvedNumOs,
          dataRegistroIso,
        });
      }

      const crDone = crAdjustment.adjusted || Boolean(crAdjustment.error);
      if (crDone && (nfseInfo.numeroNfse || attempt >= 4)) {
        break;
      }
    }

    const receipt: DzmNfseReceipt = {
      simulated: false,
      codigoOsOmie: resolvedOsCode,
      numeroOsOmie: resolvedNumOs,
      codigoIntegracaoOs: resolvedCodIntOs,
      statusFaturamento: String(fatRes.cCodStatus || '0'),
      descricaoFaturamento: String(fatRes.cDescStatus || 'Solicitação de faturamento enviada ao Omie.'),
      faturada: true,
      numeroNfse: nfseInfo.numeroNfse,
      numeroRps: nfseInfo.numeroRps,
      statusRps: nfseInfo.statusRps,
      urlNfse: nfseInfo.urlNfse,
      urlPdfNfse: nfseInfo.urlPdfNfse,
      mensagensPrefeitura: nfseInfo.mensagensPrefeitura,
      crAdjustment,
      createdAt: new Date().toISOString(),
    };

    return NextResponse.json({ success: true, receipt });
  } catch {
    console.error('[dzm-os/invoice] Erro interno ao faturar OS na DZM.');
    return NextResponse.json(
      { success: false, error: 'Erro interno ao emitir NFS-e da OS na DZM.' },
      { status: 500 }
    );
  }
}
