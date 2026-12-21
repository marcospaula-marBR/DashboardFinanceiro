import { NextResponse } from 'next/server';
import axios from 'axios';
import { ClaraConfigService } from '@/services/clara/clara-config.service';
import { OUTSOURCING_OMIE_COMPANY } from '@/services/outsourcing-omie-payable.service';
import type { OmieLiveStatusSnapshot } from '@/services/outsourcing-omie-advances.service';

export const dynamic = 'force-dynamic';

const MAX_STATUS_IDS = 30;
const BATCH_SIZE = 4;

interface PostBody {
  titleIds?: Array<number | string>;
}

async function fetchSinglePayableStatus(
  appKey: string,
  appSecret: string,
  titleId: number
): Promise<OmieLiveStatusSnapshot> {
  try {
    const res = await axios.post(
      'https://app.omie.com.br/api/v1/financas/contapagar/',
      {
        call: 'ConsultarContaPagar',
        app_key: appKey,
        app_secret: appSecret,
        param: [{ codigo_lancamento_omie: titleId }],
      },
      { timeout: 15000 }
    );

    const data = res.data as Record<string, unknown> | undefined;
    if (!data || data.faultstring) {
      return {
        codigoLancamentoOmie: titleId,
        status: '',
        dataBaixa: null,
        dataVencimento: null,
        dataEntrada: null,
        categoriaCodigo: null,
        valorDocumento: 0,
        valorPago: 0,
        error: String(data?.faultstring || 'Título não encontrado no Omie.'),
      };
    }

    const pagamento = data.pagamento as Record<string, unknown> | null | undefined;
    const rawBaixa =
      (typeof data.data_baixa === 'string' && data.data_baixa.trim()) ||
      (pagamento && typeof pagamento.data_pagamento === 'string' && pagamento.data_pagamento.trim()) ||
      null;

    return {
      codigoLancamentoOmie: titleId,
      status: String(data.status_titulo || '').trim().toUpperCase(),
      dataBaixa: rawBaixa,
      dataVencimento: typeof data.data_vencimento === 'string' && data.data_vencimento.trim() ? data.data_vencimento.trim() : null,
      dataEntrada: typeof data.data_entrada === 'string' && data.data_entrada.trim() ? data.data_entrada.trim() : null,
      categoriaCodigo: typeof data.codigo_categoria === 'string' && data.codigo_categoria.trim() ? data.codigo_categoria.trim() : null,
      valorDocumento: Number(data.valor_documento) || 0,
      valorPago: Number(data.valor_pag) || 0,
    };
  } catch (err: unknown) {
    const errObj = err as { response?: { data?: { faultstring?: string } }; message?: string };
    return {
      codigoLancamentoOmie: titleId,
      status: '',
      dataBaixa: null,
      dataVencimento: null,
      dataEntrada: null,
      categoriaCodigo: null,
      valorDocumento: 0,
      valorPago: 0,
      error: errObj.response?.data?.faultstring || errObj.message || 'Falha ao consultar o Omie.',
    };
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PostBody;
    const rawIds = Array.isArray(body?.titleIds) ? body.titleIds : [];

    const uniqueIds = Array.from(
      new Set(
        rawIds
          .map(v => Number(v))
          .filter(n => Number.isInteger(n) && n > 0)
      )
    );

    if (uniqueIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Nenhum código de título Omie válido informado.' },
        { status: 400 }
      );
    }

    if (uniqueIds.length > MAX_STATUS_IDS) {
      return NextResponse.json(
        { success: false, error: `Limite máximo de ${MAX_STATUS_IDS} títulos por consulta.` },
        { status: 400 }
      );
    }

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials(OUTSOURCING_OMIE_COMPANY);
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (Mar Brasil) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    const statuses: Record<number, OmieLiveStatusSnapshot> = {};

    for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
      const batch = uniqueIds.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(id => fetchSinglePayableStatus(appKey, appSecret, id))
      );
      for (const snap of batchResults) {
        statuses[snap.codigoLancamentoOmie] = snap;
      }
    }

    return NextResponse.json(
      { success: true, statuses },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch {
    console.error('[omie-status] Erro interno ao consultar status no Omie.');
    return NextResponse.json(
      { success: false, error: 'Erro interno ao consultar status dos títulos no Omie.' },
      { status: 500 }
    );
  }
}
