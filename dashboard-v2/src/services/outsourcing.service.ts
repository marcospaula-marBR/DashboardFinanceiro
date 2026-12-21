import { supabase } from '@/lib/supabase';
import { PeopleHRService } from '@/services/people-hr.service';
import { Employee, isExplicitNonPjLink } from '@/types/loans';
import {
  CustomColumn,
  EmployeeType,
  OutsourcingAuditActor,
  OutsourcingAuditLogEntry,
  OutsourcingAuditMetrics,
  OutsourcingBlockedRowInfo,
  OutsourcingCompetenceConfig,
  OutsourcingPeopleMonthlyCostPayload,
  OutsourcingPeopleSyncPayloadResult,
  OutsourcingPeopleSyncResult,
  OutsourcingRow,
  OutsourcingSanitizeResult,
  OutsourcingSnapshot,
  RepassLine,
} from '@/types/outsourcing';
import {
  OutsourcingAuditService,
  areOutsourcingConfigsEquivalent,
  computeOutsourcingMetricsFromConfig,
} from '@/services/outsourcing-audit.service';

const GLOBAL_CONFIG_NAME = '__SYSTEM_GLOBAL_CONFIG__';

const FORBIDDEN_PJ_KEYWORDS = [
  'pj',
  'mei',
  'pj-mei',
  'pj_mei',
  'pj-simples',
  'pj_simples',
  'prestador',
  'cnpj',
  'ltda',
  'eireli',
  'slu',
  'simples nacional',
  'lucro presumido',
  'lucro real',
  'legal_entity',
  'accredited_company',
  'empresa contratada',
];

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Calcula o intervalo real (primeiro e último dia) de uma competência YYYY-MM,
 * respeitando meses de 28, 29, 30 e 31 dias em UTC sem erro de fuso horário.
 */
export function getCompetenceDateRange(competencia: string): {
  cleanComp: string;
  startDate: string;
  endDate: string;
} {
  const raw = String(competencia ?? '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})/);
  let year: number;
  let month: number;

  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
  } else {
    const now = new Date();
    year = now.getUTCFullYear();
    month = now.getUTCMonth() + 1;
  }

  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    const now = new Date();
    year = now.getUTCFullYear();
    month = now.getUTCMonth() + 1;
  }

  const cleanComp = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    cleanComp,
    startDate: `${cleanComp}-01`,
    endDate: `${cleanComp}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Calcula o saldo remanescente arredondado em centavos e zera resíduos de
 * ponto flutuante (IEEE 754), evitando `-0` e falsos saldos de `R$ 0,00`.
 */
export function computeOutsourcingRemainingBalance(
  totalApurado: number,
  totalRepassado: number
): number {
  const safeApurado = Number.isFinite(totalApurado) ? totalApurado : 0;
  const safeRepassado = Number.isFinite(totalRepassado) ? totalRepassado : 0;
  const diff = Math.round((safeApurado - safeRepassado) * 100) / 100;
  return Math.abs(diff) < 0.005 ? 0 : diff;
}

/**
 * Retorna true quando qualquer texto de vínculo, regime ou entidade indica PJ/MEI.
 * Regra de negócio inviolável: Terceirização é exclusivamente CLT e nunca aceita PJ/MEI.
 */
export function isForbiddenPjValue(raw: unknown): boolean {
  const norm = normalizeText(raw);
  if (!norm) return false;
  if (norm === 'pj' || norm === 'mei') return true;
  return FORBIDDEN_PJ_KEYWORDS.some((kw) => {
    if (kw === 'pj' || kw === 'mei') {
      return new RegExp(`(^|[^a-z0-9])${kw}([^a-z0-9]|$)`).test(norm);
    }
    return norm.includes(kw);
  });
}

/**
 * Determina se um registro de colaborador pertence ao universo PJ/MEI e deve ser bloqueado na Terceirização.
 */
export function isForbiddenPjEmployee(emp: Partial<Employee> & Record<string, unknown>): boolean {
  if (!emp) return false;
  const rawLink = String(
    emp.linkType ||
      emp.employment_type ||
      (emp.metadata as Record<string, unknown> | undefined)?.tipo_vinculo ||
      ''
  ).trim();

  if (isForbiddenPjValue(rawLink)) return true;
  if (isExplicitNonPjLink(rawLink)) return false;

  if (isForbiddenPjValue(emp.pj_type)) return true;
  if (isForbiddenPjValue(emp.tax_regime)) return true;
  if (isForbiddenPjValue(emp.relationshipNature)) return true;
  if (isForbiddenPjValue(emp.entityType)) return true;

  const digitsDoc = String(emp.document_id || '').replace(/\D/g, '');
  if (digitsDoc.length === 14) return true;

  return false;
}

/**
 * Normaliza o tipo de vínculo de uma linha da Terceirização.
 * Retorna null quando o vínculo for PJ/MEI (bloqueado).
 */
export function normalizeOutsourcingRowType(
  raw: unknown,
  allowLegacyEstagio = false
): EmployeeType | null {
  if (isForbiddenPjValue(raw)) return null;
  const norm = normalizeText(raw);
  if (allowLegacyEstagio && norm.includes('estag')) {
    return 'Estagio';
  }
  if (norm === 'outro' && allowLegacyEstagio) {
    return 'Outro';
  }
  return 'CLT';
}

function toSafeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Filtra e higieniza linhas da Terceirização garantindo bloqueio total de PJ/MEI
 * e preservação opcional de registros históricos legados (Estágio) em competências antigas.
 */
export function sanitizeOutsourcingRows(
  rows: Array<Partial<OutsourcingRow> & { employeeType?: string }>,
  options?: { allowLegacyEstagio?: boolean }
): OutsourcingSanitizeResult {
  const allowLegacyEstagio = options?.allowLegacyEstagio ?? false;
  const validRows: OutsourcingRow[] = [];
  const blockedPjRows: OutsourcingBlockedRowInfo[] = [];

  for (let i = 0; i < (rows || []).length; i++) {
    const raw = rows[i];
    if (!raw) continue;
    const rowName = String(raw.name || `Linha ${i + 1}`).trim() || `Linha ${i + 1}`;
    const normalizedType = normalizeOutsourcingRowType(raw.employeeType, allowLegacyEstagio);

    if (!normalizedType) {
      blockedPjRows.push({
        name: rowName,
        reason: `Vínculo "${String(raw.employeeType || 'PJ/MEI')}" bloqueado pela regra Exclusivo CLT.`,
      });
      continue;
    }

    const valorBruto = toSafeNum(raw.valorBruto);
    const valorDesconto = toSafeNum(raw.valorDesconto);
    const hasExplicitLiq =
      raw.valorLiquido !== undefined &&
      raw.valorLiquido !== null &&
      Number.isFinite(Number(raw.valorLiquido));
    const valorLiquido = hasExplicitLiq ? toSafeNum(raw.valorLiquido) : valorBruto - valorDesconto;

    const cleanCustomValues: Record<string, number> = {};
    if (raw.customValues && typeof raw.customValues === 'object') {
      for (const [k, v] of Object.entries(raw.customValues)) {
        cleanCustomValues[k] = toSafeNum(v);
      }
    }

    validRows.push({
      id: String(raw.id || `row-${Date.now()}-${i}`),
      employeeId: raw.employeeId ? String(raw.employeeId) : undefined,
      name: rowName,
      location: String(raw.location || 'Matriz').trim() || 'Matriz',
      employeeType: normalizedType,
      isManual: Boolean(raw.isManual),
      valorBruto,
      valorDesconto,
      valorLiquido,
      valorBonus: toSafeNum(raw.valorBonus),
      valorComissao: toSafeNum(raw.valorComissao),
      valorAjudaCusto: toSafeNum(raw.valorAjudaCusto),
      valorVR: toSafeNum(raw.valorVR),
      valorVT: toSafeNum(raw.valorVT),
      valorSeguro: toSafeNum(raw.valorSeguro),
      valorFGTS: toSafeNum(raw.valorFGTS),
      valorGPS: toSafeNum(raw.valorGPS),
      valorDecTerceiro: toSafeNum(raw.valorDecTerceiro),
      valorFerias: toSafeNum(raw.valorFerias),
      valorOutros: toSafeNum(raw.valorOutros),
      valorEmprestimo: toSafeNum(raw.valorEmprestimo),
      customValues: cleanCustomValues,
    });
  }

  return { validRows, blockedPjRows };
}

/**
 * Monta os payloads para sincronização explícita com people_monthly_costs.
 * Bloqueia qualquer registro PJ/MEI e sempre grava vinculo_tipo: 'CLT'.
 */
export function buildPeopleMonthlyCostSyncPayloads(params: {
  rows: Array<Partial<OutsourcingRow> & { employeeType?: string }>;
  employees: Array<Partial<Employee> & Record<string, unknown>>;
  competencia: string;
}): OutsourcingPeopleSyncPayloadResult {
  const cleanComp = String(params.competencia || '').slice(0, 7);
  const dbComp = `${cleanComp}-01`;
  const employees = Array.isArray(params.employees) ? params.employees : [];

  const empById = new Map<string, Partial<Employee> & Record<string, unknown>>();
  const empByName = new Map<string, Partial<Employee> & Record<string, unknown>>();
  for (const emp of employees) {
    if (emp.id) empById.set(String(emp.id), emp);
    const normEmpName = normalizeText(emp.name || (emp as Record<string, unknown>).full_name);
    if (normEmpName && !empByName.has(normEmpName)) {
      empByName.set(normEmpName, emp);
    }
  }

  const payloads: OutsourcingPeopleMonthlyCostPayload[] = [];
  const unlinkedManualNames: string[] = [];
  const blockedPjNames: string[] = [];

  for (const row of params.rows || []) {
    if (!row) continue;
    const rowName = String(row.name || '').trim() || 'Sem nome';

    if (isForbiddenPjValue(row.employeeType)) {
      blockedPjNames.push(rowName);
      continue;
    }

    const matchedEmp =
      (row.employeeId ? empById.get(String(row.employeeId)) : undefined) ||
      empByName.get(normalizeText(rowName));

    if (!matchedEmp?.id) {
      unlinkedManualNames.push(rowName);
      continue;
    }

    if (isForbiddenPjEmployee(matchedEmp)) {
      blockedPjNames.push(rowName);
      continue;
    }

    const bruto = toSafeNum(row.valorBruto);
    const desconto = toSafeNum(row.valorDesconto);
    const hasExplicitLiq =
      row.valorLiquido !== undefined &&
      row.valorLiquido !== null &&
      Number.isFinite(Number(row.valorLiquido));
    const liquido = hasExplicitLiq ? toSafeNum(row.valorLiquido) : bruto - desconto;

    const cleanCustomValues: Record<string, number> = {};
    if (row.customValues && typeof row.customValues === 'object') {
      for (const [k, v] of Object.entries(row.customValues)) {
        cleanCustomValues[k] = toSafeNum(v);
      }
    }

    payloads.push({
      employee_id: String(matchedEmp.id),
      competencia: dbComp,
      valor_fixo: bruto,
      valor_bonus: toSafeNum(row.valorBonus),
      valor_comissao: toSafeNum(row.valorComissao),
      valor_ajuda_custo: toSafeNum(row.valorAjudaCusto),
      valor_incentivos: toSafeNum(row.valorOutros),
      valor_liquido: liquido,
      verbas_adicionais: {
        valor_bruto: bruto,
        valor_desconto: desconto,
        valor_liquido: liquido,
        valor_vr: toSafeNum(row.valorVR),
        valor_vt: toSafeNum(row.valorVT),
        valor_seguro: toSafeNum(row.valorSeguro),
        valor_fgts: toSafeNum(row.valorFGTS),
        valor_gps: toSafeNum(row.valorGPS),
        valor_dec_terceiro: toSafeNum(row.valorDecTerceiro),
        valor_ferias: toSafeNum(row.valorFerias),
        custom_values: cleanCustomValues,
      },
      vinculo_tipo: 'CLT',
    });
  }

  return { payloads, unlinkedManualNames, blockedPjNames };
}

function fmtMoney(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function buildDefaultRepassLine(): RepassLine {
  return {
    id: `rep-${Date.now()}`,
    date: new Date().toISOString().split('T')[0],
    bank: 'Omie.Cash',
    amount: 0,
    notes: '',
  };
}

export interface LoadedOutsourcingCompetence {
  competencia: string;
  config: OutsourcingCompetenceConfig | null;
  rows: OutsourcingRow[];
  blockedPjRows: OutsourcingBlockedRowInfo[];
  eligibleEmployees: Employee[];
  auditLogs: OutsourcingAuditLogEntry[];
  competenceSnapshots: OutsourcingSnapshot[];
  savedCompetences: string[];
  actor: OutsourcingAuditActor;
  source: 'cloud_relational' | 'cloud_global' | 'local_storage' | 'generated_from_employees';
}

interface RelationalItemRow {
  id: string;
  external_row_id?: string | null;
  employee_id?: string | null;
  name?: string | null;
  location?: string | null;
  employee_type?: string | null;
  is_manual?: boolean | null;
  valor_bruto?: number | string | null;
  valor_desconto?: number | string | null;
  valor_liquido?: number | string | null;
  valor_bonus?: number | string | null;
  valor_comissao?: number | string | null;
  valor_ajuda_custo?: number | string | null;
  valor_vr?: number | string | null;
  valor_vt?: number | string | null;
  valor_seguro?: number | string | null;
  valor_fgts?: number | string | null;
  valor_gps?: number | string | null;
  valor_dec_terceiro?: number | string | null;
  valor_ferias?: number | string | null;
  valor_outros?: number | string | null;
  valor_emprestimo?: number | string | null;
  custom_values?: Record<string, number> | null;
}

interface RelationalRepassRow {
  id: string;
  external_repass_id?: string | null;
  date?: string | null;
  bank?: string | null;
  amount?: number | string | null;
  notes?: string | null;
}

interface MonthlyCostRecord {
  employee_id: string;
  employee_type?: string | null;
  valor_fixo?: number | string | null;
  valor_desconto?: number | string | null;
  valor_bonus?: number | string | null;
  valor_comissao?: number | string | null;
  valor_ajuda_custo?: number | string | null;
  valor_vr?: number | string | null;
  valor_vt?: number | string | null;
  valor_seguro?: number | string | null;
  valor_fgts?: number | string | null;
  valor_gps?: number | string | null;
  valor_dec_terceiro?: number | string | null;
  valor_ferias?: number | string | null;
  valor_incentivos?: number | string | null;
  verbas_adicionais?: Record<string, unknown> | null;
}

interface LoanPaymentRecord {
  employee_id: string;
  amount?: number | string | null;
}

export class OutsourcingService {
  private static async fetchGlobalRecord(): Promise<{ id: string; metadata: Record<string, unknown> } | null> {
    const { data, error } = await supabase
      .from('employees')
      .select('id, metadata')
      .eq('full_name', GLOBAL_CONFIG_NAME)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: data.id,
      metadata: (data.metadata as Record<string, unknown>) || {},
    };
  }

  /**
   * Lista todas as competências YYYY-MM com apuração salva na nuvem, em ordem decrescente.
   */
  static async listSavedCompetences(isTestMode = false): Promise<string[]> {
    const compSet = new Set<string>();

    try {
      const { data: relComps, error: relErr } = await supabase
        .from('outsourcing_competences')
        .select('competencia, is_test')
        .eq('is_test', isTestMode)
        .order('competencia', { ascending: false });

      if (!relErr && Array.isArray(relComps)) {
        for (const row of relComps) {
          if (typeof row.competencia === 'string' && /^\d{4}-\d{2}/.test(row.competencia)) {
            compSet.add(row.competencia.slice(0, 7));
          }
        }
      }
    } catch {
      // Tabela relacional ainda não migrada no Supabase — segue normalmente para o fallback
    }

    try {
      const globalRec = await this.fetchGlobalRecord();
      const cfgs = globalRec?.metadata?.outsourcing_configs as Record<string, OutsourcingCompetenceConfig> | undefined;
      if (cfgs && typeof cfgs === 'object') {
        for (const [key, cfg] of Object.entries(cfgs)) {
          if (/^\d{4}-\d{2}/.test(key) && Boolean(cfg?.is_test) === Boolean(isTestMode)) {
            compSet.add(key.slice(0, 7));
          }
        }
      }
    } catch {
      // Fallback silencioso
    }

    return Array.from(compSet).sort((a, b) => b.localeCompare(a));
  }

  /**
   * Tenta carregar a apuração a partir das tabelas relacionais dedicadas (quando existirem no Supabase).
   */
  private static async tryLoadFromRelationalTables(
    cleanComp: string,
    isTestMode: boolean
  ): Promise<OutsourcingCompetenceConfig | null> {
    try {
      const { data: compRow, error: compErr } = await supabase
        .from('outsourcing_competences')
        .select('*')
        .eq('competencia', cleanComp)
        .eq('is_test', isTestMode)
        .maybeSingle();

      if (compErr || !compRow) return null;

      const [{ data: itemsData }, { data: repassData }] = await Promise.all([
        supabase
          .from('outsourcing_items')
          .select('*')
          .eq('competence_id', compRow.id)
          .order('sort_order', { ascending: true }),
        supabase
          .from('outsourcing_repasses')
          .select('*')
          .eq('competence_id', compRow.id)
          .order('date', { ascending: true }),
      ]);

      const rows: OutsourcingRow[] = ((itemsData || []) as RelationalItemRow[]).map((item) => ({
        id: String(item.external_row_id || item.id),
        employeeId: item.employee_id || undefined,
        name: String(item.name || ''),
        location: String(item.location || 'Matriz'),
        employeeType: (item.employee_type || 'CLT') as EmployeeType,
        isManual: Boolean(item.is_manual),
        valorBruto: Number(item.valor_bruto) || 0,
        valorDesconto: Number(item.valor_desconto) || 0,
        valorLiquido: Number(item.valor_liquido) || 0,
        valorBonus: Number(item.valor_bonus) || 0,
        valorComissao: Number(item.valor_comissao) || 0,
        valorAjudaCusto: Number(item.valor_ajuda_custo) || 0,
        valorVR: Number(item.valor_vr) || 0,
        valorVT: Number(item.valor_vt) || 0,
        valorSeguro: Number(item.valor_seguro) || 0,
        valorFGTS: Number(item.valor_fgts) || 0,
        valorGPS: Number(item.valor_gps) || 0,
        valorDecTerceiro: Number(item.valor_dec_terceiro) || 0,
        valorFerias: Number(item.valor_ferias) || 0,
        valorOutros: Number(item.valor_outros) || 0,
        valorEmprestimo: Number(item.valor_emprestimo) || 0,
        customValues: item.custom_values || {},
      }));

      if (rows.length === 0) return null;

      const repassLines: RepassLine[] = ((repassData || []) as RelationalRepassRow[]).map((rep) => ({
        id: String(rep.external_repass_id || rep.id),
        date: String(rep.date || '').slice(0, 10),
        bank: String(rep.bank || 'Omie.Cash'),
        amount: Number(rep.amount) || 0,
        notes: String(rep.notes || ''),
      }));

      return {
        taxInputMode: compRow.tax_input_mode === 'amount' ? 'amount' : 'rate',
        taxRate: Number(compRow.tax_rate) || 5.0,
        taxFixedAmount: Number(compRow.tax_fixed_amount) || 0,
        adminFeeMode: compRow.admin_fee_mode === 'amount' ? 'amount' : 'rate',
        adminFeeRate: Number(compRow.admin_fee_rate) || 10.0,
        adminFeeFixedAmount: Number(compRow.admin_fee_fixed_amount) || 0,
        repassLines,
        customColumns: Array.isArray(compRow.custom_columns) ? compRow.custom_columns : [],
        rows,
        saved_at: compRow.saved_at || compRow.updated_at || undefined,
        last_people_sync_at: compRow.last_people_sync_at || null,
        is_test: Boolean(compRow.is_test),
      };
    } catch {
      return null;
    }
  }

  /**
   * Espelha opcionalmente a competência salva nas tabelas relacionais dedicadas (quando criadas no Supabase).
   */
  private static async tryMirrorToRelationalTables(params: {
    cleanComp: string;
    isTestMode: boolean;
    config: OutsourcingCompetenceConfig;
  }): Promise<void> {
    try {
      const { cleanComp, isTestMode, config } = params;
      const { data: compRow, error: upsertErr } = await supabase
        .from('outsourcing_competences')
        .upsert(
          {
            competencia: cleanComp,
            is_test: isTestMode,
            tax_input_mode: config.taxInputMode,
            tax_rate: config.taxRate,
            tax_fixed_amount: config.taxFixedAmount,
            admin_fee_mode: config.adminFeeMode,
            admin_fee_rate: config.adminFeeRate,
            admin_fee_fixed_amount: config.adminFeeFixedAmount,
            custom_columns: config.customColumns || [],
            saved_at: config.saved_at || new Date().toISOString(),
            last_people_sync_at: config.last_people_sync_at || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'competencia,is_test' }
        )
        .select('id')
        .maybeSingle();

      if (upsertErr || !compRow?.id) return;

      await supabase.from('outsourcing_items').delete().eq('competence_id', compRow.id);
      if (config.rows.length > 0) {
        const itemsPayload = config.rows.map((r, index) => ({
          competence_id: compRow.id,
          external_row_id: r.id,
          employee_id: r.employeeId || null,
          name: r.name,
          location: r.location,
          employee_type: r.employeeType,
          is_manual: Boolean(r.isManual),
          sort_order: index,
          valor_bruto: r.valorBruto,
          valor_desconto: r.valorDesconto,
          valor_liquido: r.valorLiquido,
          valor_bonus: r.valorBonus,
          valor_comissao: r.valorComissao,
          valor_ajuda_custo: r.valorAjudaCusto,
          valor_vr: r.valorVR,
          valor_vt: r.valorVT,
          valor_seguro: r.valorSeguro,
          valor_fgts: r.valorFGTS,
          valor_gps: r.valorGPS,
          valor_dec_terceiro: r.valorDecTerceiro,
          valor_ferias: r.valorFerias,
          valor_outros: r.valorOutros,
          valor_emprestimo: r.valorEmprestimo,
          custom_values: r.customValues || {},
        }));
        await supabase.from('outsourcing_items').insert(itemsPayload);
      }

      await supabase.from('outsourcing_repasses').delete().eq('competence_id', compRow.id);
      if (config.repassLines.length > 0) {
        const repassPayload = config.repassLines.map((rep) => ({
          competence_id: compRow.id,
          external_repass_id: rep.id,
          competencia: cleanComp,
          date: rep.date || new Date().toISOString().slice(0, 10),
          bank: rep.bank || 'Omie.Cash',
          amount: Number(rep.amount) || 0,
          notes: rep.notes || '',
          is_test: isTestMode,
        }));
        await supabase.from('outsourcing_repasses').insert(repassPayload);
      }
    } catch {
      // Tabelas relacionais ainda não aplicadas no banco — persistência principal continua 100% íntegra
    }
  }

  /**
   * Lê apenas a configuração salva de uma competência (usado ao trocar de mês durante importação).
   */
  static async fetchCompetenceConfigOnly(
    competencia: string,
    isTestMode = false
  ): Promise<OutsourcingCompetenceConfig | null> {
    const cleanComp = competencia.slice(0, 7);
    const relCfg = await this.tryLoadFromRelationalTables(cleanComp, isTestMode);
    if (relCfg) {
      const sanitized = sanitizeOutsourcingRows(relCfg.rows, { allowLegacyEstagio: true });
      return { ...relCfg, rows: sanitized.validRows };
    }

    const globalRec = await this.fetchGlobalRecord();
    const cfgs = globalRec?.metadata?.outsourcing_configs as Record<string, OutsourcingCompetenceConfig> | undefined;
    const found = cfgs?.[cleanComp] || cfgs?.[competencia] || cfgs?.[`${cleanComp}-01`] || null;
    if (!found) return null;
    const sanitized = sanitizeOutsourcingRows(found.rows || [], { allowLegacyEstagio: true });
    return { ...found, rows: sanitized.validRows };
  }

  /**
   * Carrega todos os dados necessários para a competência: colaboradores elegíveis (somente não-PJ),
   * custos de referência, empréstimos, configuração salva, snapshots e auditoria.
   */
  static async loadCompetenceData(
    competencia: string,
    isTestMode = false
  ): Promise<LoadedOutsourcingCompetence> {
    const { cleanComp, startDate, endDate } = getCompetenceDateRange(competencia);

    const [actor, allEmps, costsRes, loansRes, relCfg, globalRec, auditLogs, competenceSnapshots] =
      await Promise.all([
        OutsourcingAuditService.resolveCurrentActor(),
        PeopleHRService.getEmployeesForPeople({ mostrarInativos: true, isTestMode }),
        supabase
          .from(isTestMode ? 'people_monthly_costs_test' : 'people_monthly_costs')
          .select('*')
          .gte('competencia', startDate)
          .lte('competencia', endDate),
        supabase
          .from(isTestMode ? 'loan_payments_test' : 'loan_payments')
          .select('*')
          .or(`month_cycle.eq.${cleanComp},month_cycle.eq.${startDate},month_cycle.eq.${competencia}`),
        this.tryLoadFromRelationalTables(cleanComp, isTestMode),
        this.fetchGlobalRecord(),
        OutsourcingAuditService.fetchAuditLogs(200),
        OutsourcingAuditService.fetchCompetenceSnapshots(cleanComp, 10),
      ]);

    // Exclui qualquer colaborador PJ/MEI do escopo da Terceirização
    const eligibleEmployees = (allEmps || []).filter(
      (e) => !isForbiddenPjEmployee(e as Partial<Employee> & Record<string, unknown>)
    );

    const outsourced = eligibleEmployees.filter(
      (e) =>
        e.is_outsourced === true ||
        (e as unknown as Record<string, unknown>).is_outsourced === 'true' ||
        e.metadata?.is_outsourced === true
    );

    const costsMap = new Map<string, MonthlyCostRecord>();
    ((costsRes.data || []) as MonthlyCostRecord[]).forEach((r) => costsMap.set(r.employee_id, r));

    const loansMap = new Map<string, number>();
    ((loansRes.data || []) as LoanPaymentRecord[]).forEach((lp) => {
      const cur = loansMap.get(lp.employee_id) || 0;
      loansMap.set(lp.employee_id, cur + (parseFloat(String(lp.amount)) || 0));
    });

    const savedConfigsMap =
      (globalRec?.metadata?.outsourcing_configs as Record<string, OutsourcingCompetenceConfig> | undefined) || {};
    const savedCompetences = Object.entries(savedConfigsMap)
      .filter(([key, cfg]) => /^\d{4}-\d{2}/.test(key) && Boolean(cfg?.is_test) === Boolean(isTestMode))
      .map(([key]) => key.slice(0, 7))
      .sort((a, b) => b.localeCompare(a));

    const cloudGlobalCfg =
      savedConfigsMap[cleanComp] || savedConfigsMap[competencia] || savedConfigsMap[startDate] || null;

    const chosenCloudCfg = relCfg || cloudGlobalCfg;
    if (chosenCloudCfg && Array.isArray(chosenCloudCfg.rows) && chosenCloudCfg.rows.length > 0) {
      const sanitized = sanitizeOutsourcingRows(chosenCloudCfg.rows, { allowLegacyEstagio: true });
      return {
        competencia: cleanComp,
        config: {
          ...chosenCloudCfg,
          last_people_sync_at:
            chosenCloudCfg.last_people_sync_at || cloudGlobalCfg?.last_people_sync_at || null,
          rows: sanitized.validRows,
        },
        rows: sanitized.validRows,
        blockedPjRows: sanitized.blockedPjRows,
        eligibleEmployees,
        auditLogs,
        competenceSnapshots,
        savedCompetences,
        actor,
        source: relCfg ? 'cloud_relational' : 'cloud_global',
      };
    }

    // Fallback localStorage (sempre aplicando filtro CLT-only)
    if (typeof window !== 'undefined') {
      const savedRowsJson = localStorage.getItem(`outsourcing_rows_${competencia}${isTestMode ? '_test' : ''}`);
      if (savedRowsJson) {
        try {
          const parsedRows = JSON.parse(savedRowsJson);
          if (Array.isArray(parsedRows) && parsedRows.length > 0) {
            const sanitized = sanitizeOutsourcingRows(parsedRows, { allowLegacyEstagio: true });
            return {
              competencia: cleanComp,
              config: cloudGlobalCfg,
              rows: sanitized.validRows,
              blockedPjRows: sanitized.blockedPjRows,
              eligibleEmployees,
              auditLogs,
              competenceSnapshots,
              savedCompetences,
              actor,
              source: 'local_storage',
            };
          }
        } catch {
          // Ignora cache corrompido
        }
      }
    }

    // Montagem inicial a partir dos terceirizados CLT cadastrados
    const generatedRaw = outsourced.map((emp) => {
      const c = costsMap.get(emp.id);
      const va = c?.verbas_adicionais || {};
      const rawType = c?.employee_type || emp.employment_type || emp.metadata?.tipo_vinculo || 'CLT';
      const empType = normalizeOutsourcingRowType(rawType, true) || 'CLT';
      const valorBruto = parseFloat(String(c?.valor_fixo ?? emp.remuneration_fixed ?? emp.remuneration ?? 0)) || 0;
      const valorDesconto = parseFloat(String(c?.valor_desconto ?? va?.valor_desconto ?? 0)) || 0;

      return {
        id: emp.id,
        employeeId: emp.id,
        name: emp.name,
        location: emp.service_location || emp.city || emp.neighborhood || emp.department || 'Matriz',
        employeeType: empType,
        isManual: false,
        valorBruto,
        valorDesconto,
        valorLiquido: valorBruto - valorDesconto,
        valorBonus: parseFloat(String(c?.valor_bonus ?? emp.remuneration_bonus ?? 0)) || 0,
        valorComissao: parseFloat(String(c?.valor_comissao ?? emp.remuneration_commission ?? 0)) || 0,
        valorAjudaCusto: parseFloat(String(c?.valor_ajuda_custo ?? 0)) || 0,
        valorVR: parseFloat(String(c?.valor_vr ?? va?.valor_vr ?? 0)) || 0,
        valorVT: parseFloat(String(c?.valor_vt ?? va?.valor_vt ?? 0)) || 0,
        valorSeguro: parseFloat(String(c?.valor_seguro ?? va?.valor_seguro ?? 0)) || 0,
        valorFGTS: parseFloat(String(c?.valor_fgts ?? va?.valor_fgts ?? 0)) || 0,
        valorGPS: parseFloat(String(c?.valor_gps ?? va?.valor_gps ?? 0)) || 0,
        valorDecTerceiro: parseFloat(String(c?.valor_dec_terceiro ?? va?.valor_dec_terceiro ?? 0)) || 0,
        valorFerias: parseFloat(String(c?.valor_ferias ?? va?.valor_ferias ?? 0)) || 0,
        valorOutros: parseFloat(String(c?.valor_incentivos ?? 0)) || 0,
        valorEmprestimo: loansMap.get(emp.id) || 0,
        customValues: {},
      };
    });

    const sanitized = sanitizeOutsourcingRows(generatedRaw, { allowLegacyEstagio: true });
    return {
      competencia: cleanComp,
      config: cloudGlobalCfg || {
        taxInputMode: 'rate',
        taxRate: 5.0,
        taxFixedAmount: 0,
        adminFeeMode: 'rate',
        adminFeeRate: 10.0,
        adminFeeFixedAmount: 0,
        repassLines: [buildDefaultRepassLine()],
        customColumns: [],
        rows: sanitized.validRows,
      },
      rows: sanitized.validRows,
      blockedPjRows: sanitized.blockedPjRows,
      eligibleEmployees,
      auditLogs,
      competenceSnapshots,
      savedCompetences,
      actor,
      source: 'generated_from_employees',
    };
  }

  /**
   * Salva a apuração da competência (snapshot automático + nuvem + auditoria),
   * SEM sobrescrever people_monthly_costs silenciosamente.
   */
  static async saveCompetenceSettlement(params: {
    competencia: string;
    isTestMode: boolean;
    taxInputMode: 'rate' | 'amount';
    taxRate: number;
    taxFixedAmount: number;
    adminFeeMode: 'rate' | 'amount';
    adminFeeRate: number;
    adminFeeFixedAmount: number;
    repassLines: RepassLine[];
    customColumns: CustomColumn[];
    rows: OutsourcingRow[];
    lastPeopleSyncAt?: string | null;
  }): Promise<{
    savedAt: string;
    sanitizedRows: OutsourcingRow[];
    blockedPjRows: OutsourcingBlockedRowInfo[];
    auditLogs: OutsourcingAuditLogEntry[];
    competenceSnapshots: OutsourcingSnapshot[];
    actor: OutsourcingAuditActor;
  }> {
    const cleanComp = params.competencia.slice(0, 7);
    const nowIso = new Date().toISOString();

    const { validRows, blockedPjRows } = sanitizeOutsourcingRows(params.rows, {
      allowLegacyEstagio: true,
    });

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          `outsourcing_rows_${params.competencia}${params.isTestMode ? '_test' : ''}`,
          JSON.stringify(validRows)
        );
        localStorage.setItem(
          `outsourcing_cols_${params.competencia}${params.isTestMode ? '_test' : ''}`,
          JSON.stringify(params.customColumns)
        );
        localStorage.setItem(
          `outsourcing_repasses_${params.competencia}${params.isTestMode ? '_test' : ''}`,
          JSON.stringify(params.repassLines)
        );
        localStorage.setItem(
          `outsourcing_config_${params.competencia}${params.isTestMode ? '_test' : ''}`,
          JSON.stringify({
            taxInputMode: params.taxInputMode,
            taxRate: params.taxRate,
            taxFixedAmount: params.taxFixedAmount,
            adminFeeMode: params.adminFeeMode,
            adminFeeRate: params.adminFeeRate,
            adminFeeFixedAmount: params.adminFeeFixedAmount,
            saved_at: nowIso,
          })
        );
      } catch {
        // Ignora limite de localStorage
      }
    }

    const newConfigPayload: OutsourcingCompetenceConfig = {
      taxInputMode: params.taxInputMode,
      taxRate: params.taxRate,
      taxFixedAmount: params.taxFixedAmount,
      adminFeeMode: params.adminFeeMode,
      adminFeeRate: params.adminFeeRate,
      adminFeeFixedAmount: params.adminFeeFixedAmount,
      repassLines: params.repassLines,
      customColumns: params.customColumns,
      rows: validRows,
      saved_at: nowIso,
      last_people_sync_at: params.lastPeopleSyncAt ?? null,
      is_test: params.isTestMode,
    };

    const afterMetrics = computeOutsourcingMetricsFromConfig(newConfigPayload);
    const actor = await OutsourcingAuditService.resolveCurrentActor();
    const globalRec = await this.fetchGlobalRecord();
    const meta = globalRec?.metadata || {};
    const outsConfigs: Record<string, OutsourcingCompetenceConfig> = {
      ...((meta.outsourcing_configs as Record<string, OutsourcingCompetenceConfig> | undefined) || {}),
    };
    const outsSnapshots: Record<string, OutsourcingSnapshot[]> = {
      ...((meta.outsourcing_snapshots as Record<string, OutsourcingSnapshot[]> | undefined) || {}),
    };
    const currentLogs: OutsourcingAuditLogEntry[] = Array.isArray(meta.outsourcing_audit_logs)
      ? [...(meta.outsourcing_audit_logs as OutsourcingAuditLogEntry[])]
      : [];

    const prevConfig = outsConfigs[cleanComp];
    if (prevConfig?.last_people_sync_at && !newConfigPayload.last_people_sync_at) {
      newConfigPayload.last_people_sync_at = prevConfig.last_people_sync_at;
    }

    let compSnaps: OutsourcingSnapshot[] = Array.isArray(outsSnapshots[cleanComp])
      ? [...outsSnapshots[cleanComp]]
      : [];

    let beforeMetrics: OutsourcingAuditMetrics | null = null;
    let createdSnapshot: OutsourcingSnapshot | null = null;

    if (prevConfig) {
      beforeMetrics = computeOutsourcingMetricsFromConfig(prevConfig);
      const latestSnap = compSnaps[0];
      if (!latestSnap || !areOutsourcingConfigsEquivalent(prevConfig, latestSnap.data)) {
        const prevDateLabel = prevConfig.saved_at
          ? new Date(prevConfig.saved_at).toLocaleString('pt-BR')
          : 'versão anterior';
        createdSnapshot = {
          id: `snap-${cleanComp}-${Date.now()}`,
          competencia: cleanComp,
          created_at: prevConfig.saved_at || nowIso,
          label: `Pré-salvamento (${prevDateLabel})`,
          reason: `Snapshot automático preservado antes da gravação de ${new Date(nowIso).toLocaleString('pt-BR')}`,
          metrics: beforeMetrics,
          data: prevConfig,
          actor,
        };
        compSnaps = [createdSnapshot, ...compSnaps].slice(0, 10);
      }
    }

    const deltaInfo = beforeMetrics
      ? `Anterior: ${beforeMetrics.rowsCount} colab., Apurado ${fmtMoney(beforeMetrics.totalApuradoBruto)}, VA ${fmtMoney(beforeMetrics.valorVR)}, VT ${fmtMoney(beforeMetrics.valorVT)}, Repasses ${fmtMoney(beforeMetrics.totalRepassado)} → Novo: ${afterMetrics.rowsCount} colab., Apurado ${fmtMoney(afterMetrics.totalApuradoBruto)}, VA ${fmtMoney(afterMetrics.valorVR)}, VT ${fmtMoney(afterMetrics.valorVT)}, Repasses ${fmtMoney(afterMetrics.totalRepassado)}.`
      : `Primeira apuração salva para ${cleanComp}: ${afterMetrics.rowsCount} contratados CLT, Apurado ${fmtMoney(afterMetrics.totalApuradoBruto)}, Repasses ${fmtMoney(afterMetrics.totalRepassado)}.`;

    const saveLogEntry: OutsourcingAuditLogEntry = {
      id: `audit-save-${Date.now()}`,
      timestamp: nowIso,
      competencia: cleanComp,
      action: 'SAVE',
      summary: `Apuração de ${cleanComp} salva (${afterMetrics.rowsCount} contratados · Apurado ${fmtMoney(afterMetrics.totalApuradoBruto)} · Repasses ${fmtMoney(afterMetrics.totalRepassado)}).`,
      details: deltaInfo,
      metrics: afterMetrics,
      oldMetrics: beforeMetrics,
      actor,
    };

    const updatedLogs = [saveLogEntry, ...currentLogs].slice(0, 200);
    outsConfigs[cleanComp] = newConfigPayload;
    outsSnapshots[cleanComp] = compSnaps;

    const updatedMeta = {
      ...meta,
      outsourcing_configs: outsConfigs,
      outsourcing_snapshots: outsSnapshots,
      outsourcing_audit_logs: updatedLogs,
      updated_at: nowIso,
    };

    if (globalRec?.id) {
      const { error: updErr } = await supabase
        .from('employees')
        .update({ metadata: updatedMeta })
        .eq('id', globalRec.id);
      if (updErr) throw new Error(updErr.message);
    } else {
      const { error: insErr } = await supabase.from('employees').insert([
        {
          full_name: GLOBAL_CONFIG_NAME,
          company: 'MarBR',
          employment_type: 'CLT',
          active: false,
          status: 'Inativo',
          metadata: updatedMeta,
        },
      ]);
      if (insErr) throw new Error(insErr.message);
    }

    await this.tryMirrorToRelationalTables({
      cleanComp,
      isTestMode: params.isTestMode,
      config: newConfigPayload,
    });

    if (createdSnapshot) {
      await OutsourcingAuditService.recordCompetenceSnapshot(createdSnapshot, actor);
    }

    const [{ logs: relationalLogs }, relationalSnaps] = await Promise.all([
      OutsourcingAuditService.recordAuditLog(saveLogEntry, {
        oldMetrics: beforeMetrics,
        skipGlobalMetaWrite: true,
        actorOverride: actor,
      }),
      OutsourcingAuditService.fetchCompetenceSnapshots(cleanComp, 10),
    ]);

    return {
      savedAt: nowIso,
      sanitizedRows: validRows,
      blockedPjRows,
      auditLogs: relationalLogs,
      competenceSnapshots: relationalSnaps,
      actor,
    };
  }

  /**
   * Sincroniza explicitamente os custos CLT da competência para a tabela people_monthly_costs do People.
   * Nunca é chamado automaticamente no Save — exige clique explícito do usuário.
   */
  static async syncToPeopleMonthlyCosts(params: {
    competencia: string;
    isTestMode: boolean;
    rows: OutsourcingRow[];
    employees: Employee[];
    configSnapshot: Omit<OutsourcingCompetenceConfig, 'rows'>;
  }): Promise<OutsourcingPeopleSyncResult & { auditLogs: OutsourcingAuditLogEntry[] }> {
    const { cleanComp, startDate, endDate } = getCompetenceDateRange(params.competencia);
    const costsTable = params.isTestMode ? 'people_monthly_costs_test' : 'people_monthly_costs';
    const nowIso = new Date().toISOString();

    const { payloads, unlinkedManualNames, blockedPjNames } = buildPeopleMonthlyCostSyncPayloads({
      rows: params.rows,
      employees: params.employees as Array<Partial<Employee> & Record<string, unknown>>,
      competencia: cleanComp,
    });

    let updatedCount = 0;
    let insertedCount = 0;

    for (const payload of payloads) {
      const { data: existingCost, error: findErr } = await supabase
        .from(costsTable)
        .select('id')
        .eq('employee_id', payload.employee_id)
        .gte('competencia', startDate)
        .lte('competencia', endDate)
        .maybeSingle();

      if (findErr) {
        throw new Error(`Falha ao consultar ${costsTable}: ${findErr.message}`);
      }

      if (existingCost?.id) {
        const { error: updErr } = await supabase
          .from(costsTable)
          .update(payload)
          .eq('id', existingCost.id);
        if (updErr) {
          throw new Error(`Falha ao atualizar custo no People: ${updErr.message}`);
        }
        updatedCount++;
      } else {
        const { error: insErr } = await supabase.from(costsTable).insert([payload]);
        if (insErr) {
          throw new Error(`Falha ao inserir custo no People: ${insErr.message}`);
        }
        insertedCount++;
      }
    }

    // Registra timestamp da última sincronização na competência salva sem perder chaves irmãs
    try {
      const globalRec = await this.fetchGlobalRecord();
      if (globalRec?.id) {
        const meta = globalRec.metadata || {};
        const outsConfigs: Record<string, OutsourcingCompetenceConfig> = {
          ...((meta.outsourcing_configs as Record<string, OutsourcingCompetenceConfig> | undefined) || {}),
        };
        if (outsConfigs[cleanComp]) {
          outsConfigs[cleanComp] = {
            ...outsConfigs[cleanComp],
            last_people_sync_at: nowIso,
          };
          await supabase
            .from('employees')
            .update({
              metadata: {
                ...meta,
                outsourcing_configs: outsConfigs,
                updated_at: nowIso,
              },
            })
            .eq('id', globalRec.id);
        }
      }
      await supabase
        .from('outsourcing_competences')
        .update({ last_people_sync_at: nowIso, updated_at: nowIso })
        .eq('competencia', cleanComp)
        .eq('is_test', params.isTestMode);
    } catch {
      // Silencioso se competência ainda não tinha sido salva ou tabela relacional ausente
    }

    const metrics = computeOutsourcingMetricsFromConfig({
      ...params.configSnapshot,
      rows: params.rows,
    });

    const syncLog: OutsourcingAuditLogEntry = {
      id: `audit-sync-${Date.now()}`,
      timestamp: nowIso,
      competencia: cleanComp,
      action: 'SYNC_PEOPLE',
      summary: `Sincronização explícita com People (${costsTable}) em ${cleanComp}: ${payloads.length} CLT(s) gravado(s) (${updatedCount} atualizado(s), ${insertedCount} novo(s)).`,
      details: [
        unlinkedManualNames.length > 0
          ? `Linhas manuais sem vínculo no People ignoradas (${unlinkedManualNames.length}): ${unlinkedManualNames.join(', ')}.`
          : null,
        blockedPjNames.length > 0
          ? `Registros PJ/MEI bloqueados (${blockedPjNames.length}): ${blockedPjNames.join(', ')}.`
          : null,
      ]
        .filter(Boolean)
        .join(' ') || undefined,
      metrics,
    };

    const { logs: auditLogs } = await OutsourcingAuditService.recordAuditLog(syncLog);

    return {
      syncedCount: payloads.length,
      updatedCount,
      insertedCount,
      unlinkedManualNames,
      blockedPjNames,
      syncedAt: nowIso,
      auditLogs,
    };
  }
}
