import { supabase } from '@/lib/supabase';
import type {
  CltPayrollExceptionRubrica,
  CltPayrollPayload,
  PayrollExceptionBlock,
} from '@/services/people-clt-batch-parser.service';
import { normalizeSearchText } from '@/lib/text-search';

const GLOBAL_CONFIG_NAME = '__SYSTEM_GLOBAL_CONFIG__';
const LOCAL_RULES_KEY = 'marbrasil_clt_rubrica_rules_v1';

export const PAYROLL_EXCEPTION_BLOCK_LABELS: Record<PayrollExceptionBlock, string> = {
  BLOCO_1_TERCEIROS: 'Bloco 1 · Repasse a Terceiros',
  BLOCO_2_ABATIMENTO_CUSTO: 'Bloco 2 · Abatimento Real de Custo',
  BLOCO_3_CIRCULACAO_PAGO_MES: 'Bloco 3A · Circulação (Pago no Mês)',
  BLOCO_3_CIRCULACAO_MES_ANTERIOR: 'Bloco 3B · Circulação (Já Pago Antes)',
  UNCLASSIFIED: 'Não Classificada (Revisar)',
};

export interface LearnedPayrollRubricaRule {
  ruleKey: string;
  codigo: string;
  descricao: string;
  block: Exclude<PayrollExceptionBlock, 'UNCLASSIFIED'>;
  updatedAt: string;
  note?: string;
}

function round2(n: unknown): number {
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Generates deterministic rule lookup keys by rubric code or normalized description.
 */
export function normalizePayrollRubricaRuleKey(codigo?: string | null, descricao?: string | null): string {
  const cleanCode = String(codigo || '').replace(/\D/g, '');
  const normDesc = normalizeSearchText(descricao).toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim();
  if (cleanCode) return `COD:${cleanCode}::${normDesc}`;
  return `DESC:${normDesc}`;
}

function findMatchingRule(
  rubrica: CltPayrollExceptionRubrica,
  rules: Record<string, LearnedPayrollRubricaRule>
): LearnedPayrollRubricaRule | undefined {
  const exactKey = normalizePayrollRubricaRuleKey(rubrica.codigo, rubrica.descricao);
  if (rules[exactKey]) return rules[exactKey];

  const cleanCode = String(rubrica.codigo || '').replace(/\D/g, '');
  if (cleanCode) {
    const byCode = Object.values(rules).find(
      (r) => String(r.codigo || '').replace(/\D/g, '') === cleanCode
    );
    if (byCode) return byCode;
  }

  const normDesc = normalizeSearchText(rubrica.descricao);
  if (normDesc) {
    return Object.values(rules).find(
      (r) => normalizeSearchText(r.descricao) === normDesc
    );
  }
  return undefined;
}

/**
 * Recomputes all 3 CLT accounting blocks inside a CltPayrollPayload after classifying/reclassifying exception rubrics.
 */
export function recomputePayrollPayloadFromExceptions(
  payload: CltPayrollPayload,
  updatedExceptions: CltPayrollExceptionRubrica[]
): CltPayrollPayload {
  let descAfastamentos = 0;
  let descEstouroAnterior = 0;
  let outrosAbatimentosCusto = 0;
  let outrosRetidosTerceiros = 0;
  let circulacaoPagoMes = 0;
  let circulacaoMesAnterior = 0;
  let unclassifiedTotal = 0;

  for (const ex of updatedExceptions) {
    const val = round2(ex.valor || 0);
    if (val <= 0) continue;

    if (ex.block === 'BLOCO_1_TERCEIROS') {
      outrosRetidosTerceiros = round2(outrosRetidosTerceiros + val);
    } else if (ex.block === 'BLOCO_2_ABATIMENTO_CUSTO') {
      const cod = String(ex.codigo || '').replace(/\D/g, '');
      const upper = normalizeSearchText(ex.descricao).toUpperCase();
      if (
        cod === '988' ||
        upper.includes('AFASTAD') ||
        upper.includes('LICENCA SEM') ||
        upper.includes('AVISO PREVIO DESCONT')
      ) {
        descAfastamentos = round2(descAfastamentos + val);
      } else if (
        cod === '991' ||
        upper.includes('ESTOURO') ||
        upper.includes('SALDO NEGATIVO') ||
        upper.includes('INSUFICIENCIA')
      ) {
        descEstouroAnterior = round2(descEstouroAnterior + val);
      } else {
        outrosAbatimentosCusto = round2(outrosAbatimentosCusto + val);
      }
    } else if (ex.block === 'BLOCO_3_CIRCULACAO_PAGO_MES') {
      circulacaoPagoMes = round2(circulacaoPagoMes + val);
    } else if (ex.block === 'BLOCO_3_CIRCULACAO_MES_ANTERIOR') {
      circulacaoMesAnterior = round2(circulacaoMesAnterior + val);
    } else {
      unclassifiedTotal = round2(unclassifiedTotal + val);
    }
  }

  const retidosTerceiros = round2(
    (payload.inss_empregado || 0) +
      (payload.irrf_empregado || 0) +
      (payload.valor_consignado || 0) +
      (payload.valor_pensao_alimenticia || 0) +
      outrosRetidosTerceiros
  );
  const retidosTerceirosComFgts = round2(retidosTerceiros + (payload.valor_fgts || 0));
  const descontosAbatimentoCusto = round2(
    (payload.desconto_vt_6 || 0) +
      (payload.valor_faltas || 0) +
      (payload.desconto_beneficios_folha || 0) +
      descAfastamentos +
      descEstouroAnterior +
      outrosAbatimentosCusto +
      circulacaoMesAnterior
  );

  return {
    ...payload,
    desconto_afastamentos: descAfastamentos,
    desconto_estouro_anterior: descEstouroAnterior,
    outros_abatimentos_custo: outrosAbatimentosCusto,
    outros_retidos_terceiros: outrosRetidosTerceiros,
    circulacao_pago_mes: circulacaoPagoMes,
    circulacao_ja_pago_anterior: circulacaoMesAnterior,
    unclassified_descontos_total: unclassifiedTotal,
    retidos_terceiros_total: retidosTerceiros,
    retidos_terceiros_com_fgts: retidosTerceirosComFgts,
    descontos_abatimento_custo: descontosAbatimentoCusto,
    exception_rubricas: updatedExceptions,
  };
}

/**
 * Applies previously memorized rubric rules to any UNCLASSIFIED exceptions on a parsed FOLHA payload.
 */
export function applyLearnedRulesToPayrollPayload(
  payload: CltPayrollPayload,
  rules: Record<string, LearnedPayrollRubricaRule>
): CltPayrollPayload {
  const list = payload.exception_rubricas || [];
  if (list.length === 0 || Object.keys(rules).length === 0) return payload;

  let changed = false;
  const updated = list.map((ex) => {
    if (ex.block !== 'UNCLASSIFIED') return ex;
    const rule = findMatchingRule(ex, rules);
    if (!rule) return ex;
    changed = true;
    return {
      ...ex,
      block: rule.block,
      source: 'learned_rule' as const,
      explanation: rule.note || `Classificado automaticamente pela regra memorizada (${PAYROLL_EXCEPTION_BLOCK_LABELS[rule.block]}).`,
    };
  });

  return changed ? recomputePayrollPayloadFromExceptions(payload, updated) : payload;
}

function loadLocalRules(): Record<string, LearnedPayrollRubricaRule> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_RULES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, LearnedPayrollRubricaRule>) : {};
  } catch {
    return {};
  }
}

function saveLocalRules(rules: Record<string, LearnedPayrollRubricaRule>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_RULES_KEY, JSON.stringify(rules));
  } catch {
    // non-fatal storage quota error
  }
}

export async function loadLearnedPayrollRubricaRules(): Promise<Record<string, LearnedPayrollRubricaRule>> {
  const local = loadLocalRules();
  try {
    const { data, error } = await supabase
      .from('employees')
      .select('metadata')
      .eq('full_name', GLOBAL_CONFIG_NAME)
      .maybeSingle();

    if (error || !data) return local;
    const meta = (data.metadata as Record<string, unknown> | null) || {};
    const remote = (meta.clt_payroll_rubrica_rules as Record<string, LearnedPayrollRubricaRule> | undefined) || {};
    const merged = { ...local, ...remote };
    saveLocalRules(merged);
    return merged;
  } catch {
    return local;
  }
}

export async function saveLearnedPayrollRubricaRule(
  rule: LearnedPayrollRubricaRule
): Promise<Record<string, LearnedPayrollRubricaRule>> {
  const currentLocal = loadLocalRules();
  const nextLocal = { ...currentLocal, [rule.ruleKey]: rule };
  saveLocalRules(nextLocal);

  try {
    const { data, error: fetchError } = await supabase
      .from('employees')
      .select('metadata')
      .eq('full_name', GLOBAL_CONFIG_NAME)
      .maybeSingle();

    if (fetchError || !data) return nextLocal;
    const existingMeta = (data.metadata as Record<string, unknown> | null) || {};
    const existingRules =
      (existingMeta.clt_payroll_rubrica_rules as Record<string, LearnedPayrollRubricaRule> | undefined) || {};
    const mergedRules = { ...existingRules, ...nextLocal, [rule.ruleKey]: rule };

    await supabase
      .from('employees')
      .update({
        metadata: {
          ...existingMeta,
          clt_payroll_rubrica_rules: mergedRules,
        },
      })
      .eq('full_name', GLOBAL_CONFIG_NAME);

    saveLocalRules(mergedRules);
    return mergedRules;
  } catch {
    return nextLocal;
  }
}
