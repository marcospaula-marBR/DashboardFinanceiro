import { NextResponse } from 'next/server';
import axios from 'axios';
import { supabase } from '@/lib/supabase';
import { ClaraConfigService } from '@/services/clara/clara-config.service';
import type {
  OmieAdvanceCandidate,
  OmieAdvanceReclassifyItemResult,
  OmieAdvanceReclassifySummary,
  OutsourcingCompetenceConfig,
  RepassLine,
} from '@/types/outsourcing';
import {
  OUTSOURCING_OMIE_COMPANY,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
  OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
  findDefaultOutsourcingProject,
  findTargetOmieCategory,
  formatIsoDateToOmieBr,
} from '@/services/outsourcing-omie-payable.service';
import {
  OMIE_ADVANCE_CATEGORY_CODE,
  OMIE_ADVANCE_CATEGORY_NAME,
  OMIE_TARGET_OUTSOURCING_CATEGORY_CODE,
  OMIE_TARGET_OUTSOURCING_CATEGORY_NAME,
  buildDefaultAdvanceDateWindow,
  buildOmieReclassifyPayload,
  buildUsedOmieLookup,
  mapOmieAccountToRepassBank,
  parseOmieBrDateToIso,
} from '@/services/outsourcing-omie-advances.service';

export const dynamic = 'force-dynamic';

const MAX_MOVEMENT_PAGES = 10;
const MAX_RECLASSIFY_BATCH = 50;

interface OmieMovimentoItem {
  detalhes?: {
    nCodTitulo?: number;
    cStatus?: string;
    dDtPagamento?: string;
    dDtVenc?: string;
    dDtRegistro?: string;
    dDtEmissao?: string;
    nValorTitulo?: number;
    nCodCC?: number;
    cObs?: string;
    cNatureza?: string;
    cGrupo?: string;
  };
  resumo?: {
    nValPago?: number;
  };
}

async function fetchAllOmieAdvanceMovements(
  appKey: string,
  appSecret: string
): Promise<OmieMovimentoItem[]> {
  const collected: OmieMovimentoItem[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_MOVEMENT_PAGES) {
    const res = await axios.post(
      'https://app.omie.com.br/api/v1/financas/mf/',
      {
        call: 'ListarMovimentos',
        app_key: appKey,
        app_secret: appSecret,
        param: [
          {
            nPagina: page,
            nRegPorPagina: 50,
            cCodCateg: OMIE_ADVANCE_CATEGORY_CODE,
          },
        ],
      },
      { timeout: 20000 }
    );

    const items = (res.data?.movimentos || []) as OmieMovimentoItem[];
    collected.push(...items);
    totalPages = Number(res.data?.nTotPaginas || 1);
    if (items.length === 0) break;
    page += 1;
  }

  return collected;
}

async function loadSavedRepassesByCompetencia(
  isTestMode: boolean
): Promise<Array<{ competencia: string; repassLines: RepassLine[] }>> {
  const grouped = new Map<string, RepassLine[]>();

  try {
    const { data: relRows, error } = await supabase
      .from('outsourcing_repasses')
      .select('external_repass_id, competencia, date, bank, amount, notes')
      .eq('is_test', isTestMode);

    if (!error && Array.isArray(relRows)) {
      for (const row of relRows) {
        const comp = String(row.competencia || '').slice(0, 7);
        if (!comp) continue;
        const arr = grouped.get(comp) || [];
        arr.push({
          id: String(row.external_repass_id || `${comp}-${arr.length}`),
          date: String(row.date || '').slice(0, 10),
          bank: String(row.bank || ''),
          amount: Number(row.amount) || 0,
          notes: String(row.notes || ''),
        });
        grouped.set(comp, arr);
      }
    }
  } catch {
    // Fallback para __SYSTEM_GLOBAL_CONFIG__
  }

  try {
    const { data: globalRec } = await supabase
      .from('employees')
      .select('metadata')
      .eq('full_name', '__SYSTEM_GLOBAL_CONFIG__')
      .maybeSingle();

    const cfgs = (globalRec?.metadata as Record<string, unknown> | undefined)?.outsourcing_configs as
      | Record<string, OutsourcingCompetenceConfig>
      | undefined;

    if (cfgs && typeof cfgs === 'object') {
      for (const [key, cfg] of Object.entries(cfgs)) {
        if (!/^\d{4}-\d{2}/.test(key)) continue;
        if (Boolean(cfg?.is_test) !== Boolean(isTestMode)) continue;
        const comp = key.slice(0, 7);
        if (!grouped.has(comp) && Array.isArray(cfg?.repassLines)) {
          grouped.set(comp, cfg.repassLines);
        }
      }
    }
  } catch {
    // Ignora falha de fallback
  }

  return Array.from(grouped.entries()).map(([competencia, repassLines]) => ({
    competencia,
    repassLines,
  }));
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawComp = (searchParams.get('competencia') || '').trim();
    const competencia = /^\d{4}-\d{2}/.test(rawComp)
      ? rawComp.slice(0, 7)
      : new Date().toISOString().slice(0, 7);
    const includeAllDates = searchParams.get('includeAllDates') === '1';
    const isTestMode = searchParams.get('isTestMode') === '1';

    const defaultWindow = buildDefaultAdvanceDateWindow(competencia);
    const rawStart = (searchParams.get('startDate') || '').trim();
    const rawEnd = (searchParams.get('endDate') || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : defaultWindow.startDate;
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : defaultWindow.endDate;

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials(OUTSOURCING_OMIE_COMPANY);
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (Mar Brasil) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    const [movements, accountsRes, categoriesRes, projectsRes, savedRepasses] = await Promise.all([
      fetchAllOmieAdvanceMovements(appKey, appSecret),
      ClaraConfigService.getOmieAccounts(false, OUTSOURCING_OMIE_COMPANY).catch(() => []),
      ClaraConfigService.getOmieCategories(OUTSOURCING_OMIE_COMPANY).catch(() => []),
      ClaraConfigService.getOmieProjects(OUTSOURCING_OMIE_COMPANY).catch(() => []),
      loadSavedRepassesByCompetencia(isTestMode),
    ]);

    const accountLabelMap = new Map<number, string>();
    for (const acc of accountsRes) {
      accountLabelMap.set(Number(acc.nCodCC), acc.descricao);
    }

    const foundTargetCat = findTargetOmieCategory(categoriesRes);
    const targetCategory = foundTargetCat || {
      codigo: OMIE_TARGET_OUTSOURCING_CATEGORY_CODE,
      descricao: OMIE_TARGET_OUTSOURCING_CATEGORY_NAME,
    };

    const normalizedProjects = projectsRes
      .map(p => ({ codigo: Number(p.codigo), descricao: String(p.descricao || '').trim() }))
      .filter(p => Number.isInteger(p.codigo) && p.codigo > 0 && p.descricao);
    const foundTargetProj = findDefaultOutsourcingProject(normalizedProjects);
    const targetProject = foundTargetProj || {
      codigo: OUTSOURCING_OMIE_DEFAULT_PROJECT_ID,
      descricao: OUTSOURCING_OMIE_DEFAULT_PROJECT_NAME,
    };

    const { usedByTitleId, usedByDateAmount } = buildUsedOmieLookup(savedRepasses);

    const seenTitleIds = new Set<number>();
    const advances: OmieAdvanceCandidate[] = [];

    for (const mov of movements) {
      const det = mov.detalhes;
      if (!det) continue;
      const nCodTitulo = Number(det.nCodTitulo);
      if (!nCodTitulo || seenTitleIds.has(nCodTitulo)) continue;

      const status = String(det.cStatus || '').toUpperCase().trim();
      if (status !== 'PAGO') continue;

      const amountRaw = Number(mov.resumo?.nValPago || det.nValorTitulo || 0);
      const amount = Number(Math.abs(amountRaw).toFixed(2));
      if (amount <= 0) continue;

      const date =
        parseOmieBrDateToIso(det.dDtPagamento) ||
        parseOmieBrDateToIso(det.dDtVenc) ||
        parseOmieBrDateToIso(det.dDtEmissao);
      if (!date) continue;

      const dataVencimento = parseOmieBrDateToIso(det.dDtVenc) || date;
      const dataRegistroAtual =
        parseOmieBrDateToIso(det.dDtRegistro) ||
        parseOmieBrDateToIso(det.dDtEmissao) ||
        date;

      const nCodCC = det.nCodCC ? Number(det.nCodCC) : null;
      const accountDescription = (nCodCC && accountLabelMap.get(nCodCC)) || '';
      const mappedBank = mapOmieAccountToRepassBank(nCodCC, accountDescription);

      const usedById = usedByTitleId.get(nCodTitulo) || null;
      const usedBySig = usedByDateAmount.get(`${date}|${amount.toFixed(2)}`) || null;
      const usedInCompetencia = usedById || usedBySig;

      const inDateWindow = includeAllDates || (date >= startDate && date <= endDate);

      seenTitleIds.add(nCodTitulo);
      advances.push({
        nCodTitulo,
        date,
        dataVencimento,
        dataRegistroAtual,
        amount,
        nCodCC,
        accountDescription: accountDescription || mappedBank.originalAccountLabel || mappedBank.bank,
        bank: mappedBank.bank,
        obs: String(det.cObs || '').trim(),
        status,
        usedInCompetencia,
        inDateWindow,
      });
    }

    advances.sort((a, b) => a.date.localeCompare(b.date) || a.nCodTitulo - b.nCodTitulo);

    return NextResponse.json(
      {
        success: true,
        company: OUTSOURCING_OMIE_COMPANY,
        competencia,
        dateWindow: { startDate, endDate },
        sourceCategory: {
          codigo: OMIE_ADVANCE_CATEGORY_CODE,
          descricao: OMIE_ADVANCE_CATEGORY_NAME,
        },
        targetCategory,
        targetProject,
        advances,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: unknown) {
    const errObj = err as { response?: { data?: { faultstring?: string } }; message?: string };
    const msg = errObj.response?.data?.faultstring || errObj.message || 'Erro ao consultar o Omie.';
    console.error('[omie-advances] Erro ao listar Antecipações DZM.');
    return NextResponse.json(
      { success: false, error: `Falha ao buscar Antecipações DZM no Omie: ${msg}` },
      { status: 502 }
    );
  }
}

interface PostBody {
  titulos?: Array<{ codigoLancamentoOmie: number }>;
  targetCategoryCode?: string;
  targetProjectCode?: number | string | null;
  targetDataEntradaIso?: string;
  competencia?: string;
  isTestMode?: boolean;
}

function extractOmieError(err: unknown): string {
  const errObj = err as {
    response?: { data?: { faultstring?: string; descricao_status?: string } };
    message?: string;
  };
  return (
    errObj.response?.data?.faultstring ||
    errObj.response?.data?.descricao_status ||
    errObj.message ||
    'Erro ao atualizar título no Omie.'
  );
}

async function callAlterarContaPagar(
  appKey: string,
  appSecret: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await axios.post(
      'https://app.omie.com.br/api/v1/financas/contapagar/',
      {
        call: 'AlterarContaPagar',
        app_key: appKey,
        app_secret: appSecret,
        param: [payload],
      },
      { timeout: 20000 }
    );
    if (res.data?.faultstring) {
      return { ok: false, error: String(res.data.faultstring) };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: extractOmieError(err) };
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PostBody;
    const rawTitulos = Array.isArray(body.titulos) ? body.titulos : [];
    const targetCategoryCode = String(
      body.targetCategoryCode || OMIE_TARGET_OUTSOURCING_CATEGORY_CODE
    ).trim();
    const parsedProj = Number(body.targetProjectCode);
    const targetProjectCode =
      Number.isInteger(parsedProj) && parsedProj > 0
        ? parsedProj
        : OUTSOURCING_OMIE_DEFAULT_PROJECT_ID;
    const targetDataEntradaIso = String(body.targetDataEntradaIso || '').trim();
    const isTestMode = Boolean(body.isTestMode);

    if (rawTitulos.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Nenhum título informado para reclassificação no Omie.' },
        { status: 400 }
      );
    }

    if (rawTitulos.length > MAX_RECLASSIFY_BATCH) {
      return NextResponse.json(
        { success: false, error: `Limite máximo de ${MAX_RECLASSIFY_BATCH} títulos por operação.` },
        { status: 400 }
      );
    }

    let targetDataEntradaBr: string;
    try {
      targetDataEntradaBr = formatIsoDateToOmieBr(targetDataEntradaIso);
    } catch (e: unknown) {
      return NextResponse.json(
        {
          success: false,
          error: e instanceof Error ? e.message : 'Data de registro inválida.',
        },
        { status: 400 }
      );
    }

    if (isTestMode) {
      const results: OmieAdvanceReclassifyItemResult[] = rawTitulos.map(t => ({
        codigoLancamentoOmie: Number(t.codigoLancamentoOmie),
        status: 'simulated',
        message: `Simulado (Modo Teste): categoria → ${targetCategoryCode}, projeto → ${targetProjectCode}, registro → ${targetDataEntradaBr}.`,
      }));
      const summary: OmieAdvanceReclassifySummary = {
        simulated: true,
        total: results.length,
        updatedBoth: 0,
        updatedCategoryOnly: 0,
        failed: 0,
        targetCategoryCode,
        targetDataEntradaBr,
        results,
      };
      return NextResponse.json({ success: true, summary });
    }

    const { appKey, appSecret } = ClaraConfigService.getOmieCredentials(OUTSOURCING_OMIE_COMPANY);
    if (!appKey || !appSecret) {
      return NextResponse.json(
        { success: false, error: 'Credenciais do Omie (Mar Brasil) não configuradas no servidor.' },
        { status: 503 }
      );
    }

    const results: OmieAdvanceReclassifyItemResult[] = [];
    let updatedBoth = 0;
    let updatedCategoryOnly = 0;
    let failed = 0;

    for (const item of rawTitulos) {
      const titleId = Number(item?.codigoLancamentoOmie);
      if (!Number.isInteger(titleId) || titleId <= 0) {
        failed += 1;
        results.push({
          codigoLancamentoOmie: titleId || 0,
          status: 'failed',
          message: 'Código do título inválido.',
        });
        continue;
      }

      // Tentativa 1: categoria + projeto + data_entrada
      const primaryPayload = buildOmieReclassifyPayload({
        codigoLancamentoOmie: titleId,
        targetCategoryCode,
        targetProjectCode,
        targetDataEntradaIso,
      });
      const attempt1 = await callAlterarContaPagar(appKey, appSecret, primaryPayload);
      if (attempt1.ok) {
        updatedBoth += 1;
        results.push({
          codigoLancamentoOmie: titleId,
          status: 'updated_both',
          message: `Atualizado: categoria → ${targetCategoryCode}, projeto → ${targetProjectCode} e registro → ${targetDataEntradaBr}.`,
        });
        continue;
      }

      let lastErr = attempt1.error || 'Falha desconhecida';

      // Tentativa 2: inclui array categorias 100% se o Omie exigir rateio explícito
      if (/categoria|rateio/i.test(lastErr)) {
        const rateioPayload = buildOmieReclassifyPayload({
          codigoLancamentoOmie: titleId,
          targetCategoryCode,
          targetProjectCode,
          targetDataEntradaIso,
          includeCategoriesArray: true,
        });
        const attempt2 = await callAlterarContaPagar(appKey, appSecret, rateioPayload);
        if (attempt2.ok) {
          updatedBoth += 1;
          results.push({
            codigoLancamentoOmie: titleId,
            status: 'updated_both',
            message: `Atualizado: categoria → ${targetCategoryCode}, projeto → ${targetProjectCode} e registro → ${targetDataEntradaBr}.`,
          });
          continue;
        }
        lastErr = attempt2.error || lastErr;
      }

      // Tentativa 3: fallback categoria + projeto (caso o Omie restrinja data_entrada em título pago)
      const catProjPayload = buildOmieReclassifyPayload({
        codigoLancamentoOmie: titleId,
        targetCategoryCode,
        targetProjectCode,
        targetDataEntradaIso,
        categoryOnly: true,
      });
      const attempt3 = await callAlterarContaPagar(appKey, appSecret, catProjPayload);
      if (attempt3.ok) {
        updatedCategoryOnly += 1;
        results.push({
          codigoLancamentoOmie: titleId,
          status: 'updated_category_only',
          message: `Categoria → ${targetCategoryCode} e projeto → ${targetProjectCode} atualizados; data de registro mantida pelo Omie (${lastErr}).`,
        });
        continue;
      }

      // Tentativa 4: último fallback somente categoria (caso projeto também seja bloqueado)
      const catOnlyPayload = buildOmieReclassifyPayload({
        codigoLancamentoOmie: titleId,
        targetCategoryCode,
        targetDataEntradaIso,
        categoryOnly: true,
        omitProject: true,
      });
      const attempt4 = await callAlterarContaPagar(appKey, appSecret, catOnlyPayload);
      if (attempt4.ok) {
        updatedCategoryOnly += 1;
        results.push({
          codigoLancamentoOmie: titleId,
          status: 'updated_category_only',
          message: `Categoria → ${targetCategoryCode} atualizada; projeto/data mantidos pelo Omie (${attempt3.error || lastErr}).`,
        });
        continue;
      }

      failed += 1;
      results.push({
        codigoLancamentoOmie: titleId,
        status: 'failed',
        message: lastErr,
      });
    }

    const summary: OmieAdvanceReclassifySummary = {
      simulated: false,
      total: results.length,
      updatedBoth,
      updatedCategoryOnly,
      failed,
      targetCategoryCode,
      targetDataEntradaBr,
      results,
    };

    return NextResponse.json({ success: true, summary });
  } catch {
    console.error('[omie-advances] Erro interno ao reclassificar títulos no Omie.');
    return NextResponse.json(
      { success: false, error: 'Erro interno ao atualizar os títulos no Omie.' },
      { status: 500 }
    );
  }
}
