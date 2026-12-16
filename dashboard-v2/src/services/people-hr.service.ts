import { supabase } from '@/lib/supabase';
import { Employee, EmploymentContract, ContractAllocation, EmployeeEvent, MonthlyCost, AuditIssue, normalizeCompanyName, formatPjRole, resolveIsPjEmployment } from '@/types/loans';
import { LoansService } from './loans.service';

interface RawEmployeeDb {
  id: string;
  full_name: string;
  company?: string;
  employment_type?: string;
  remuneration?: number;
  loan_amount?: number;
  status?: string;
  pj_type?: string;
  corporate_name?: string;
  document_id?: string;
  document_rg?: string;
  phone?: string;
  email?: string;
  phone_professional?: string;
  email_professional?: string;
  pix_key?: string;
  zip_code?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  department?: string;
  job_role?: string;
  metadata?: any;
  start_date?: string;
  resignation_date?: string;
  status_start_date?: string;
  status_end_date?: string;
  linkedin_url?: string;
  instagram_url?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;
  photo_url?: string;
  remuneration_fixed?: number;
  remuneration_bonus?: number;
  remuneration_commission?: number;
  contract_expiry_date?: string;
  links_aditivos?: string;
  is_outsourced?: boolean;
  service_location?: string;
  tax_regime?: string;
  cnpj_zip_code?: string;
  cnpj_street?: string;
  cnpj_number?: string;
  cnpj_complement?: string;
  cnpj_neighborhood?: string;
  cnpj_city?: string;
  cnpj_state?: string;
  executive_summary?: string;
  executive_link?: string;
  commission_plan?: string;
  remuneration_connectivity?: number;
  remuneration_incentives?: number;
  nivel?: string;
  responsible_name?: string;
  responsible_cpf?: string;
  responsible_rg?: string;
}

export interface RowFinancials {
  fixo: number;
  he: number;
  noturno: number;
  heNoturno: number;
  decimo: number;
  ferias: number;
  rescisao: number;
  decimoFerias: number;
  outrosProv: number;
  proventosFolha: number;
  inss: number;
  irrf: number;
  descVt: number;
  descAdt: number;
  faltas: number;
  consig: number;
  pensao: number;
  descontosFolha: number;
  liquidoFolha: number;
  adiantamento: number;
  vt: number;
  vr: number;
  cesta: number;
  bonus: number;
  ajudaCusto: number;
  beneficios: number;
  extraFolha: number;
  glosaBase?: number;
  glosaBonus?: number;
  deducoes?: number;
  deducoesTotal?: number;
  // Blocos Contábeis CLT (Com/Sem Repasses a Terceiros + FGTS vs Abatimentos Reais vs Circulação/Exceções)
  fgts: number;
  retidosTerceiros: number;
  retidosTerceirosComFgts: number;
  descBeneficiosFolha: number;
  descAfastamentos: number;
  descEstouroAnterior: number;
  outrosAbatimentosCusto: number;
  outrosRetidosTerceiros: number;
  circulacaoPagoMes: number;
  circulacaoMesAnterior: number;
  descontosAbatimentoCusto: number;
  custoEmpresaTotal: number;
  realTotal: number;
}

export function resolveCltCostTotal(
  fin: RowFinancials,
  includeThirdPartyAndFgts: boolean
): number {
  return includeThirdPartyAndFgts ? fin.custoEmpresaTotal : fin.realTotal;
}

export function calculateRowFinancials(cost: Partial<MonthlyCost>, isCLT: boolean): RowFinancials {
  if (isCLT) {
    const fixo = (cost.valor_fixo !== undefined && cost.valor_fixo !== null) 
      ? Number(cost.valor_fixo) 
      : (Number(cost.valor_holerite) || Number(cost.valor_liquido) || 0);
    const he = Number(cost.valor_hora_extra) || 0;
    const noturno = Number(cost.valor_adicional_not) || 0;
    const heNoturno = he + noturno;
    const decimo = Number(cost.valor_decimo_terceiro) || 0;
    const ferias = Number(cost.valor_ferias) || 0;
    const rescisao = Number(cost.valor_rescisao) || 0;
    const decimoFerias = decimo + ferias + rescisao;
    const outrosProv = Number(cost.outros_ajustes || (cost.verbas_adicionais as any)?.outros_ajustes) || 0;

    const proventosFolha = (Number(cost.valor_holerite) || 0) > 0 
      ? Number(cost.valor_holerite) 
      : (fixo + heNoturno + decimoFerias + outrosProv);

    const inss = Number(cost.inss_empregado || (cost as any).inss || (cost.verbas_adicionais as any)?.inss_empregado) || 0;
    const irrf = Number(cost.irrf_empregado || (cost as any).irrf || (cost.verbas_adicionais as any)?.irrf_empregado) || 0;
    const descVt = Number((cost as any).desconto_vt || (cost.verbas_adicionais as any)?.desconto_vt) || 0;
    const descAdt = Number((cost as any).desconto_adiantamento || (cost.verbas_adicionais as any)?.desconto_adiantamento) || 0;
    const faltas = Number(cost.valor_faltas || (cost.verbas_adicionais as any)?.valor_faltas) || 0;
    const consig = Number(cost.valor_consignado || (cost.verbas_adicionais as any)?.valor_consignado) || 0;
    const pensao = Number(cost.valor_pensao_alimenticia || (cost as any).pensao_alimenticia || (cost.verbas_adicionais as any)?.valor_pensao_alimenticia) || 0;

    const descontosCalculados = inss + irrf + descVt + descAdt + faltas + consig + pensao;
    const descontosFolha = (Number(cost.valor_descontos) || 0) > 0 
      ? Number(cost.valor_descontos) 
      : descontosCalculados;

    const liquidoFolha = Math.max(0, proventosFolha - descontosFolha);

    const adicionaisMap = (cost.verbas_adicionais as Record<string, unknown> | undefined) || {};
    const descAfastamentos = Number(adicionaisMap.desconto_afastamentos) || 0;
    const descEstouroAnterior = Number(adicionaisMap.desconto_estouro_anterior) || 0;
    const outrosAbatimentosCusto = Number(adicionaisMap.outros_abatimentos_custo) || 0;
    const outrosRetidosTerceiros = Number(adicionaisMap.outros_retidos_terceiros) || 0;
    const circulacaoPagoMes = Number(adicionaisMap.circulacao_pago_mes) || 0;
    const circulacaoMesAnterior = Number(adicionaisMap.circulacao_ja_pago_anterior) || 0;

    const adiantamento = Number(cost.valor_adiantamento) || 0;
    const vt = Number(cost.valor_vt) || 0;
    const vr = Number(cost.valor_vr) || 0;
    const cesta = Number(cost.valor_cesta) || 0;
    const bonus = Number(cost.valor_bonus) || 0;
    const ajudaCusto = Number(cost.valor_ajuda_custo) || 0;
    const beneficios = vt + vr + cesta + bonus + ajudaCusto;
    const extraFolha = adiantamento + circulacaoPagoMes + beneficios;

    const realTotal = Math.round((liquidoFolha + extraFolha) * 100) / 100;
    const fgts = Number(cost.valor_fgts || adicionaisMap.valor_fgts) || 0;
    const descBeneficiosFolha = Number((cost as any).desconto_beneficios_folha || adicionaisMap.desconto_beneficios_folha) || 0;
    const retidosTerceiros = Math.round((inss + irrf + consig + pensao + outrosRetidosTerceiros) * 100) / 100;
    const retidosTerceirosComFgts = Math.round((retidosTerceiros + fgts) * 100) / 100;
    const descontosAbatimentoCusto = Math.round((descVt + faltas + descBeneficiosFolha + descAfastamentos + descEstouroAnterior + outrosAbatimentosCusto + circulacaoMesAnterior) * 100) / 100;
    const custoEmpresaTotal = Math.round((Math.max(0, proventosFolha - descontosAbatimentoCusto) + fgts + beneficios) * 100) / 100;

    return {
      fixo,
      he,
      noturno,
      heNoturno,
      decimo,
      ferias,
      rescisao,
      decimoFerias,
      outrosProv,
      proventosFolha,
      inss,
      irrf,
      descVt,
      descAdt,
      faltas,
      consig,
      pensao,
      descontosFolha,
      liquidoFolha,
      adiantamento,
      vt,
      vr,
      cesta,
      bonus,
      ajudaCusto,
      beneficios,
      extraFolha,
      fgts,
      retidosTerceiros,
      retidosTerceirosComFgts,
      descBeneficiosFolha,
      descAfastamentos,
      descEstouroAnterior,
      outrosAbatimentosCusto,
      outrosRetidosTerceiros,
      circulacaoPagoMes,
      circulacaoMesAnterior,
      descontosAbatimentoCusto,
      custoEmpresaTotal,
      realTotal,
    };
  } else {
    const fixo = Number(cost.valor_fixo) || Number(cost.valor_liquido) || 0;
    const bonus = (Number(cost.valor_bonus) || 0) + (Number(cost.valor_comissao) || 0) + (Number(cost.valor_incentivos) || 0);
    const ajudaCusto = Number(cost.valor_ajuda_custo) || 0;
    const glosaBase = Number(cost.valor_glosa_base) || 0;
    const glosaBonus = Number(cost.valor_glosa_bonus) || 0;
    const deducoes = Number(cost.valor_deducoes) || 0;
    const deducoesTotal = glosaBase + glosaBonus + deducoes;

    const realTotal = Math.max(0, Math.round(((fixo + bonus + ajudaCusto) - deducoesTotal) * 100) / 100);

    return {
      fixo,
      he: 0,
      noturno: 0,
      heNoturno: 0,
      decimo: 0,
      ferias: 0,
      rescisao: 0,
      decimoFerias: 0,
      outrosProv: 0,
      proventosFolha: fixo + bonus + ajudaCusto,
      inss: 0,
      irrf: 0,
      descVt: 0,
      descAdt: 0,
      faltas: 0,
      consig: 0,
      pensao: 0,
      descontosFolha: deducoesTotal,
      liquidoFolha: realTotal,
      adiantamento: 0,
      vt: 0,
      vr: 0,
      cesta: 0,
      bonus,
      ajudaCusto,
      beneficios: bonus + ajudaCusto,
      extraFolha: 0,
      glosaBase,
      glosaBonus,
      deducoes,
      deducoesTotal,
      fgts: 0,
      retidosTerceiros: 0,
      retidosTerceirosComFgts: 0,
      descBeneficiosFolha: 0,
      descAfastamentos: 0,
      descEstouroAnterior: 0,
      outrosAbatimentosCusto: 0,
      outrosRetidosTerceiros: 0,
      circulacaoPagoMes: 0,
      circulacaoMesAnterior: 0,
      descontosAbatimentoCusto: 0,
      custoEmpresaTotal: realTotal,
      realTotal,
    };
  }
}

const _competenciaCache = new Map<string, { fetchedAt: number; data: MonthlyCost[] }>();
const COMPETENCIA_CACHE_TTL_MS = 60_000;

export const PeopleHRService = {
  invalidateCostsCache(competencia?: string): void {
    if (!competencia) {
      _competenciaCache.clear();
      return;
    }
    const prefix = this.normalizeCompetenciaDate(competencia);
    for (const key of _competenciaCache.keys()) {
      if (key.startsWith(prefix)) {
        _competenciaCache.delete(key);
      }
    }
  },
  async getEmploymentContracts(employeeId: string): Promise<EmploymentContract[]> {
    const { data, error } = await supabase
      .from('employment_contracts')
      .select('*')
      .eq('employee_id', employeeId)
      .order('start_date', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async insertEmploymentContract(contract: any): Promise<any> {
    const { data, error } = await supabase
      .from('employment_contracts')
      .insert([contract])
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async updateEmploymentContract(id: string, updates: any): Promise<void> {
    const { error } = await supabase
      .from('employment_contracts')
      .update(updates)
      .eq('id', id);
    if (error) throw error;
  },

  async deleteEmploymentContract(id: string): Promise<void> {
    const { error } = await supabase
      .from('employment_contracts')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  async getContractAllocations(contractId: string): Promise<ContractAllocation[]> {
    const { data, error } = await supabase
      .from('contract_allocations')
      .select('*')
      .eq('contract_id', contractId)
      .order('start_date', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async getEmployeeEvents(employeeId: string): Promise<EmployeeEvent[]> {
    const { data, error } = await supabase
      .from('employee_events')
      .select('*')
      .eq('employee_id', employeeId)
      .order('event_date', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async getMonthlyCosts(employeeId: string, limit = 120): Promise<MonthlyCost[]> {
    const { data, error } = await supabase
      .from('people_monthly_costs')
      .select('*')
      .eq('employee_id', employeeId)
      .order('competencia', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []).map(row => ({
      ...row,
      ...(row.verbas_adicionais || {})
    }));
  },

  async getAllMonthlyCosts(): Promise<MonthlyCost[]> {
    let allRows: any[] = [];
    let from = 0;
    const step = 1000;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await supabase
        .from('people_monthly_costs')
        .select('*')
        .order('competencia', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + step - 1);

      if (error) throw error;

      if (data && data.length > 0) {
        allRows = allRows.concat(data);
        from += step;
        if (data.length < step) {
          hasMore = false;
        }
      } else {
        hasMore = false;
      }
    }

    // Deduplicação defensiva por id em memória para garantir integridade e unicidade de chaves no React
    const seenIds = new Set<string>();
    const uniqueRows: any[] = [];
    for (const row of allRows) {
      if (row.id) {
        if (!seenIds.has(row.id)) {
          seenIds.add(row.id);
          uniqueRows.push(row);
        }
      } else {
        uniqueRows.push(row);
      }
    }

    return uniqueRows.map(row => ({
      ...row,
      ...(row.verbas_adicionais || {})
    }));
  },

  computeCostStats(costs: MonthlyCost[]) {
    if (!costs.length) return null;
    const values = costs.map(c => c.valor_liquido).filter(v => v > 0);
    if (!values.length) return null;
    
    const fixedTotal = costs.reduce((sum, c) => {
      const fixed = (c.valor_fixo !== undefined && c.valor_fixo !== null) 
        ? c.valor_fixo 
        : (c.valor_liquido - ((c.valor_bonus || 0) + (c.valor_comissao || 0)));
      return sum + fixed;
    }, 0);
    const bonusTotal = costs.reduce((sum, c) => sum + (c.valor_bonus || 0), 0);
    const commissionTotal = costs.reduce((sum, c) => sum + (c.valor_comissao || 0), 0);
    const incentivosTotal = costs.reduce((sum, c) => sum + (c.valor_incentivos || 0), 0);
    const conectividadeTotal = costs.reduce((sum, c) => sum + (c.valor_ajuda_custo || 0), 0);
    const glosaBaseTotal = costs.reduce((sum, c) => sum + (c.valor_glosa_base || 0), 0);
    const glosaBonusTotal = costs.reduce((sum, c) => sum + (c.valor_glosa_bonus || 0), 0);
    const deducoesTotal = costs.reduce((sum, c) => sum + (c.valor_deducoes || 0), 0);

    // Campos CLT
    const horaExtraTotal = costs.reduce((sum, c) => sum + (c.valor_hora_extra || 0), 0);
    const adicionalNotTotal = costs.reduce((sum, c) => sum + (c.valor_adicional_not || 0), 0);
    const adiantamentoTotal = costs.reduce((sum, c) => sum + (c.valor_adiantamento || 0), 0);
    const vrTotal = costs.reduce((sum, c) => sum + (c.valor_vr || 0), 0);
    const vtTotal = costs.reduce((sum, c) => sum + (c.valor_vt || 0), 0);
    const cestaTotal = costs.reduce((sum, c) => sum + (c.valor_cesta || 0), 0);
    const ajudaCustoTotal = costs.reduce((sum, c) => sum + (c.valor_ajuda_custo || 0), 0);
    const beneficiosTotal = costs.reduce((sum, c) => sum + (c.valor_vr || 0) + (c.valor_vt || 0) + (c.valor_cesta || 0) + (c.valor_ajuda_custo || 0), 0);
    const decimoTerceiroTotal = costs.reduce((sum, c) => sum + (c.valor_decimo_terceiro || 0), 0);
    const feriasTotal = costs.reduce((sum, c) => sum + (c.valor_ferias || 0), 0);
    const rescisaoTotal = costs.reduce((sum, c) => sum + (c.valor_rescisao || 0), 0);
    const descontosTotal = costs.reduce((sum, c) => sum + (c.valor_descontos || 0), 0);
    const faltasTotal = costs.reduce((sum, c) => sum + (c.valor_faltas || 0), 0);
    const diasFaltasTotal = costs.reduce((sum, c) => sum + (c.dias_faltas || 0), 0);
    const pensaoAlimenticiaTotal = costs.reduce((sum, c) => sum + (c.valor_pensao_alimenticia || 0), 0);
    const inssEmpregadoTotal = costs.reduce((sum, c) => sum + (c.inss_empregado || 0), 0);
    const irrfEmpregadoTotal = costs.reduce((sum, c) => sum + (c.irrf_empregado || 0), 0);
    const consignadoTotal = costs.reduce((sum, c) => sum + (c.valor_consignado || 0), 0);
    const bancoHorasTotal = costs.reduce((sum, c) => sum + (c.banco_horas || 0), 0);

    const count = costs.length;

    // Computar custo real total desembolsado com o funcionário via cálculo unificado
    const totalDesembolsado = costs.reduce((sum, c) => {
      const isCLT = c.vinculo_tipo === 'CLT';
      const f = calculateRowFinancials(c, isCLT);
      return sum + f.realTotal;
    }, 0);

    const calculatedHistory = costs.map(c => calculateRowFinancials(c, c.vinculo_tipo === 'CLT').realTotal);

    return {
      total: totalDesembolsado,
      average: count > 0 ? totalDesembolsado / count : 0,
      min: calculatedHistory.length > 0 ? Math.min(...calculatedHistory) : 0,
      max: calculatedHistory.length > 0 ? Math.max(...calculatedHistory) : 0,
      count,
      fixedTotal,
      bonusTotal,
      commissionTotal,
      incentivosTotal,
      conectividadeTotal,
      glosaBaseTotal,
      glosaBonusTotal,
      deducoesTotal,
      // CLT fields
      horaExtraTotal,
      adicionalNotTotal,
      adiantamentoTotal,
      vrTotal,
      vtTotal,
      cestaTotal,
      ajudaCustoTotal,
      beneficiosTotal,
      decimoTerceiroTotal,
      feriasTotal,
      rescisaoTotal,
      descontosTotal,
      faltasTotal,
      diasFaltasTotal,
      consignadoTotal,
      pensaoAlimenticiaTotal,
      inssEmpregadoTotal,
      irrfEmpregadoTotal,
      bancoHorasTotal,
      // averages:
      fixedAverage: fixedTotal / count,
      bonusAverage: bonusTotal / count,
      commissionAverage: commissionTotal / count,
      incentivosAverage: incentivosTotal / count,
      conectividadeAverage: conectividadeTotal / count,
      horaExtraAverage: horaExtraTotal / count,
      adicionalNotAverage: adicionalNotTotal / count,
      adiantamentoAverage: adiantamentoTotal / count,
      beneficiosAverage: beneficiosTotal / count,
      faltasAverage: faltasTotal / count,
      diasFaltasAverage: diasFaltasTotal / count,
      consignadoAverage: consignadoTotal / count,
      pensaoAlimenticiaAverage: pensaoAlimenticiaTotal / count,
      inssEmpregadoAverage: inssEmpregadoTotal / count,
      irrfEmpregadoAverage: irrfEmpregadoTotal / count,
      bancoHorasAverage: bancoHorasTotal / count,
      totalAverage: count > 0 ? totalDesembolsado / count : 0,
      history: calculatedHistory
    };
  },

  async getEmployeesForPeople(filters?: {
    empresa?: string;
    status?: string;
    vinculo?: string;
    setor?: string;
    search?: string;
    mostrarInativos?: boolean;
    isTestMode?: boolean;
  }): Promise<Employee[]> {
    const table = filters?.isTestMode ? 'employees_test' : 'employees';
    let query = supabase
      .from(table)
      .select('*')
      .neq('full_name', '__SYSTEM_GLOBAL_CONFIG__')
      .order('full_name', { ascending: true });

    if (!filters?.mostrarInativos) {
      query = query.neq('status', 'Inativo');
    }
    if (filters?.empresa) query = query.eq('company', filters.empresa);
    if (filters?.status) query = query.eq('status', filters.status);
    if (filters?.vinculo) query = query.eq('employment_type', filters.vinculo);
    if (filters?.setor) query = query.ilike('department', `%${filters.setor}%`);
    if (filters?.search) query = query.ilike('full_name', `%${filters.search}%`);

    const { data, error } = await query;
    if (error) throw error;

    const loansData = await LoansService.getEmployees({ showAll: true }, filters?.isTestMode);
    const loansMap = new Map(loansData.map(e => [e.id, e]));

    const validRows = (data || []).filter((emp: RawEmployeeDb) => 
      emp.full_name !== '__SYSTEM_GLOBAL_CONFIG__' && 
      !emp.full_name?.toUpperCase().includes('SYSTEM_GLOBAL')
    );

    return validRows.map((emp: RawEmployeeDb) => {
      const aditivos = emp.links_aditivos ? emp.links_aditivos.split('\n').filter(Boolean) : [];
      const l = loansMap.get(emp.id);
      
      const employee = {
        id: emp.id,
        name: emp.full_name,
        company: normalizeCompanyName(emp.company),
        linkType: (() => {
          const t = emp.employment_type || undefined;
          if (t && (t.toLowerCase().includes('estag') || t.toLowerCase().includes('estág'))) return 'Estagiário';
          return t;
        })(),
        remuneration: parseFloat(String(emp.remuneration)) || 0,
        totalTaken: l ? l.totalTaken : (parseFloat(String(emp.loan_amount)) || 0),
        totalReceived: l ? l.totalReceived : 0,
        balance: l ? l.balance : (parseFloat(String(emp.loan_amount)) || 0),
        monthInstallment: l ? l.monthInstallment : 0,
        contractsCount: l ? l.contractsCount : 0,
        status: emp.status || 'Ativo',
        pj_type: resolveIsPjEmployment(emp) ? (emp.pj_type || ((emp.document_id && emp.document_id.replace(/\D/g, '').length === 14) ? emp.document_id : undefined)) : undefined,
        corporate_name: emp.corporate_name,
        document_id: (() => {
          const isPj = resolveIsPjEmployment(emp);
          const cleanDoc = (emp.document_id || '').replace(/\D/g, '');
          const cleanResp = (emp.responsible_cpf || '').replace(/\D/g, '');
          if (isPj) {
            return cleanResp.length === 11 ? emp.responsible_cpf : (cleanDoc.length === 11 ? emp.document_id : emp.document_id);
          }
          return emp.document_id;
        })(),
        document_rg: emp.document_rg,
        phone: emp.phone,
        email: emp.email,
        phone_professional: emp.phone_professional,
        email_professional: emp.email_professional,
        pix_key: emp.pix_key,
        zip_code: emp.zip_code,
        street: emp.street,
        number: emp.number,
        complement: emp.complement,
        neighborhood: emp.neighborhood,
        city: emp.city,
        state: emp.state,
        department: emp.department,
        job_role: (() => {
          if (!emp.job_role) return emp.job_role;
          const isPj = resolveIsPjEmployment(emp);
          return isPj ? formatPjRole(emp.job_role) : emp.job_role;
        })(),
        start_date: emp.start_date,
        resignation_date: (() => {
          const isVacationStatus = String(emp.status || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') === 'ferias';
          return emp.resignation_date || (emp as any).resignation_date || (isVacationStatus ? undefined : emp.status_end_date);
        })(),
        status_start_date: emp.status_start_date,
        status_end_date: emp.status_end_date || emp.resignation_date || (emp as any).resignation_date,
        linkedin_url: emp.linkedin_url,
        instagram_url: emp.instagram_url,
        emergency_contact_name: emp.emergency_contact_name,
        emergency_contact_phone: emp.emergency_contact_phone,
        photo_url: emp.photo_url || (emp as any).avatar_url || (emp.metadata && (emp.metadata.photo_url || emp.metadata.avatar_url || emp.metadata.foto)) || undefined,
        avatar_url: emp.photo_url || (emp as any).avatar_url || (emp.metadata && (emp.metadata.photo_url || emp.metadata.avatar_url || emp.metadata.foto)) || undefined,
        avatar: emp.photo_url || (emp as any).avatar_url || undefined,
        responsible_cpf: emp.responsible_cpf || ((emp.document_id && emp.document_id.replace(/\D/g, '').length === 11) ? emp.document_id : undefined),
        responsible_rg: emp.responsible_rg,
        remuneration_fixed: (emp.remuneration_fixed !== undefined && emp.remuneration_fixed !== null && Number(emp.remuneration_fixed) > 0)
          ? parseFloat(String(emp.remuneration_fixed))
          : (parseFloat(String(emp.remuneration)) || 0),
        remuneration_bonus: emp.remuneration_bonus ? parseFloat(String(emp.remuneration_bonus)) : 0,
        remuneration_commission: emp.remuneration_commission ? parseFloat(String(emp.remuneration_commission)) : 0,
        remuneration_connectivity: emp.remuneration_connectivity ? parseFloat(String(emp.remuneration_connectivity)) : (emp.metadata?.remuneration_connectivity ? parseFloat(String(emp.metadata.remuneration_connectivity)) : 0),
        remuneration_incentives: emp.remuneration_incentives ? parseFloat(String(emp.remuneration_incentives)) : (emp.metadata?.remuneration_incentives ? parseFloat(String(emp.metadata.remuneration_incentives)) : 0),
        contract_expiry_date: emp.contract_expiry_date,
        aditivoCount: aditivos.length,
        is_outsourced: emp.is_outsourced,
        service_location: emp.service_location,
        tax_regime: emp.tax_regime,
        cnpj_zip_code: emp.cnpj_zip_code,
        cnpj_street: emp.cnpj_street,
        cnpj_number: emp.cnpj_number,
        cnpj_complement: emp.cnpj_complement,
        cnpj_neighborhood: emp.cnpj_neighborhood,
        cnpj_city: emp.cnpj_city,
        cnpj_state: emp.cnpj_state,
        executive_summary: emp.executive_summary,
        executive_link: emp.executive_link,
        commission_plan: emp.commission_plan,
        has_invoice_glosa: emp.metadata?.has_invoice_glosa || false,
        last_raise_date: emp.metadata?.last_raise_date || null,
        camada: emp.metadata?.camada || (emp as any).camada || emp.nivel || '',
        grau: emp.metadata?.grau || '',
        nivel: emp.metadata?.nivel_enquadramento || (emp as any).nivel_enquadramento || (['I', 'II', 'III'].includes(emp.metadata?.grau) ? emp.metadata?.grau : '') || emp.nivel || '',
        pbId: emp.metadata?.pbId || emp.metadata?.pb_id || '',
        entityType: emp.metadata?.entityType || emp.metadata?.entity_type || undefined,
        relationshipNature: emp.metadata?.relationshipNature || emp.metadata?.relationship_nature || 
          (emp.employment_type === 'PJ' || emp.employment_type === 'MEI' ? 'pj_specialized' : (emp.employment_type ? 'clt_internal' : undefined)),
        relationships: Array.isArray(emp.metadata?.relationships) ? emp.metadata.relationships : [],
        aiAgents: Array.isArray(emp.metadata?.aiAgents || emp.metadata?.ai_agents) ? (emp.metadata.aiAgents || emp.metadata.ai_agents) : [],
        permissions: Array.isArray(emp.metadata?.permissions) ? emp.metadata.permissions : [],
        temporaryDelegations: Array.isArray(emp.metadata?.temporaryDelegations || emp.metadata?.temporary_delegations) ? (emp.metadata.temporaryDelegations || emp.metadata.temporary_delegations) : [],
        linked_previous_employee_id: emp.metadata?.linked_previous_employee_id || emp.metadata?.linkedPreviousEmployeeId || undefined,
        is_unified_history: emp.metadata?.is_unified_history ?? emp.metadata?.isUnifiedHistory ?? true,
        bpr_monthly_scores: emp.metadata?.bpr_monthly_scores || (emp as any).bpr_monthly_scores || undefined,
        bpr_monthly_proofs: emp.metadata?.bpr_monthly_proofs || (emp as any).bpr_monthly_proofs || undefined,
        metadata: emp.metadata || {}
      };
      
      if (employee.status === 'Ativo' && employee.status_end_date) {
        const todayStr = new Date().toISOString().split('T')[0];
        if (employee.status_end_date <= todayStr) {
          employee.status = 'Inativo';
        }
      }
      
      return employee;
    }) as Employee[];
  },

  async insertEmployee(employeePayload: Partial<Employee>): Promise<Employee> {
    const payload: any = {
      full_name: employeePayload.name || employeePayload.corporate_name || "Colaborador",
      company: employeePayload.company || "MarBR",
      employment_type: employeePayload.linkType || "CLT",
      status: employeePayload.status || "Ativo",
      department: employeePayload.department || "Geral",
      job_role: employeePayload.job_role || "Colaborador",
      start_date: employeePayload.start_date || undefined,
      resignation_date: employeePayload.resignation_date || undefined,
      remuneration: employeePayload.remuneration_fixed || 0,
      remuneration_fixed: employeePayload.remuneration_fixed || 0,
      active: employeePayload.status !== "Inativo",
      created_at: new Date().toISOString(),
      metadata: {
        ...(employeePayload.linked_previous_employee_id ? { linked_previous_employee_id: employeePayload.linked_previous_employee_id } : {}),
        is_unified_history: employeePayload.is_unified_history !== false,
      }
    };

    const { data, error } = await supabase
      .from("employees")
      .insert([payload])
      .select()
      .single();

    if (error) throw error;
    return {
      ...data,
      name: data.full_name,
      linkType: data.employment_type
    } as Employee;
  },

  async updateEmployee(employeeId: string, employeePayload: Partial<Employee>): Promise<void> {
    const payload: any = {};
    if (employeePayload.name) payload.full_name = employeePayload.name;
    if (employeePayload.company) payload.company = employeePayload.company;
    if (employeePayload.linkType) payload.employment_type = employeePayload.linkType;
    if (employeePayload.status) {
      payload.status = employeePayload.status;
      payload.active = employeePayload.status !== "Inativo";
    }
    if (employeePayload.department) payload.department = employeePayload.department;
    if (employeePayload.job_role) payload.job_role = employeePayload.job_role;
    if (employeePayload.start_date) payload.start_date = employeePayload.start_date;
    if (employeePayload.resignation_date) payload.resignation_date = employeePayload.resignation_date;
    if (employeePayload.contract_expiry_date) payload.contract_expiry_date = employeePayload.contract_expiry_date;
    if (employeePayload.remuneration_fixed !== undefined) {
      payload.remuneration_fixed = employeePayload.remuneration_fixed;
    }
    if (employeePayload.remuneration_bonus !== undefined) {
      payload.remuneration_bonus = employeePayload.remuneration_bonus;
    }
    if (employeePayload.remuneration_commission !== undefined) {
      payload.remuneration_commission = employeePayload.remuneration_commission;
    }
    if (employeePayload.remuneration !== undefined) {
      payload.remuneration = employeePayload.remuneration;
    }
    if (employeePayload.camada || employeePayload.nivel) {
      payload.nivel = employeePayload.camada || employeePayload.nivel;
    }

    // Buscar metadata atual se for atualizar campos do metadata
    const { data: currentEmp } = await supabase.from("employees").select("metadata").eq("id", employeeId).single();
    const currentMeta = currentEmp?.metadata || {};
    payload.metadata = {
      ...currentMeta,
      ...(employeePayload.linked_previous_employee_id !== undefined ? { linked_previous_employee_id: employeePayload.linked_previous_employee_id } : {}),
      ...(employeePayload.is_unified_history !== undefined ? { is_unified_history: employeePayload.is_unified_history } : {}),
      ...(employeePayload.grau !== undefined ? { grau: employeePayload.grau } : {}),
      ...(employeePayload.camada !== undefined ? { camada: employeePayload.camada } : {}),
      ...(employeePayload.nivel !== undefined || employeePayload.nivel_enquadramento !== undefined ? { nivel_enquadramento: employeePayload.nivel_enquadramento || employeePayload.nivel } : {})
    };

    const { error } = await supabase
      .from("employees")
      .update(payload)
      .eq("id", employeeId);

    if (error) throw error;
  },

  async deleteEmployee(employeeId: string): Promise<void> {
    const { error } = await supabase
      .from('employees')
      .delete()
      .eq('id', employeeId);
    if (error) throw error;
  },

  computeTenure(contracts: EmploymentContract[], startDate?: string): string {
    const dates = contracts.map(c => new Date(c.start_date));
    if (startDate) dates.push(new Date(startDate));
    if (!dates.length) return '—';
    const earliest = new Date(Math.min(...dates.map(d => d.getTime())));
    const now = new Date();
    const months =
      (now.getFullYear() - earliest.getFullYear()) * 12 +
      (now.getMonth() - earliest.getMonth());
    const years = Math.floor(months / 12);
    const remainingMonths = months % 12;
    if (years === 0) return `${remainingMonths}m`;
    if (remainingMonths === 0) return `${years}a`;
    return `${years}a ${remainingMonths}m`;
  },

  auditEmployee(employeeId: string, contracts: EmploymentContract[], costs: MonthlyCost[], startDate?: string): AuditIssue[] {
    const issues: AuditIssue[] = [];
    
    if (costs.length > 0 && !startDate) {
      issues.push({
        id: `${employeeId}-missing-start`,
        employee_id: employeeId,
        type: 'missing_start_date',
        severity: 'error',
        message: 'Data de admissão original não informada.',
      });
      return issues;
    }

    if (!startDate) return issues;

    // Helper functions for date formatting
    const formatMonthCompetencia = (dateStr: string) => {
      const parts = dateStr.split('-');
      const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const monthIdx = parseInt(parts[1], 10) - 1;
      return `${months[monthIdx]}/${parts[0]}`;
    };

    const formatDateBR = (dateStr: string) => {
      const parts = dateStr.split('-');
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    };

    const startVal = new Date(startDate + 'T00:00:00').getTime();
    const startDateObj = new Date(startDate + 'T00:00:00');

    for (const cost of costs) {
      const costVal = new Date(cost.competencia + 'T00:00:00').getTime();
      const costDateObj = new Date(cost.competencia + 'T00:00:00');
      
      const isSameMonth = startDateObj.getFullYear() === costDateObj.getFullYear() && startDateObj.getMonth() === costDateObj.getMonth();
      
      // 1. Date before admission (only if not in the same month)
      if (costVal < startVal && !isSameMonth) {
        issues.push({
          id: cost.id,
          employee_id: employeeId,
          type: 'date_before_admission',
          severity: 'error',
          message: `Custo em ${formatMonthCompetencia(cost.competencia)} é anterior à data de admissão (${formatDateBR(startDate)}).`,
          details: {
            costId: cost.id,
            competencia: cost.competencia,
            admissionDate: startDate,
            vinculo: cost.vinculo_tipo
          }
        });
      }

      // 2. Regime mismatch: Check which EmploymentContract was active during cost.competencia
      const costDate = new Date(cost.competencia + 'T00:00:00');
      const activeContract = contracts.find(contract => {
        const contractStart = new Date(contract.start_date + 'T00:00:00');
        const contractEnd = contract.end_date ? new Date(contract.end_date + 'T00:00:00') : null;
        return contractStart <= costDate && (contractEnd === null || contractEnd >= costDate);
      });

      if (activeContract) {
        const costIsPJ = cost.vinculo_tipo === 'MEI';
        const contractIsPJ = activeContract.regime === 'MEI' || activeContract.regime === 'PJ';
        
        if (costIsPJ !== contractIsPJ) {
          issues.push({
            id: `${cost.id}-mismatch`,
            employee_id: employeeId,
            type: 'regime_mismatch',
            severity: 'warning',
            message: `Custo lançado como ${cost.vinculo_tipo} em ${formatMonthCompetencia(cost.competencia)}, mas o regime ativo no período era ${activeContract.regime}.`,
            details: {
              costId: cost.id,
              competencia: cost.competencia,
              vinculo: cost.vinculo_tipo,
              regimeAtivo: activeContract.regime
            }
          });
        }
      }
    }

    return issues;
  },

  async getAuditInconsistencies(): Promise<Record<string, AuditIssue[]>> {
    // 1. Fetch all employees
    const { data: emps, error: errEmps } = await supabase
      .from('employees')
      .select('id, start_date');
    if (errEmps) throw errEmps;

    // 2. Fetch all contracts
    const { data: contracts, error: errContracts } = await supabase
      .from('employment_contracts')
      .select('*');
    if (errContracts) throw errContracts;

    // 3. Fetch all monthly costs
    const { data: costs, error: errCosts } = await supabase
      .from('people_monthly_costs')
      .select('*');
    if (errCosts) throw errCosts;

    const result: Record<string, AuditIssue[]> = {};

    // Group contracts and costs by employee_id
    const contractsMap = (contracts || []).reduce((acc: Record<string, EmploymentContract[]>, c: EmploymentContract) => {
      if (!acc[c.employee_id]) acc[c.employee_id] = [];
      acc[c.employee_id].push(c);
      return acc;
    }, {});

    const costsMap = (costs || []).reduce((acc: Record<string, MonthlyCost[]>, c: MonthlyCost) => {
      if (!acc[c.employee_id]) acc[c.employee_id] = [];
      acc[c.employee_id].push(c);
      return acc;
    }, {});

    for (const emp of emps || []) {
      const empContracts = contractsMap[emp.id] || [];
      const empCosts = costsMap[emp.id] || [];
      const issues = this.auditEmployee(emp.id, empContracts, empCosts, emp.start_date || undefined);
      if (issues.length > 0) {
        result[emp.id] = issues;
      }
    }

    return result;
  },

  normalizeCompetenciaDate(comp?: string): string {
    if (!comp) return '';
    const clean = String(comp).trim().split('T')[0];
    const parts = clean.split('-');
    if (parts.length >= 2) {
      return `${parts[0]}-${parts[1].padStart(2, '0')}-01`;
    }
    return clean;
  },

  sanitizeMonthlyCostPayload(payload: Partial<MonthlyCost>): Record<string, any> {
    const knownColumns = new Set([
      'id', 'employee_id', 'competencia', 'vinculo_tipo',
      'valor_holerite', 'valor_adiantamento', 'valor_hora_extra', 'valor_adicional_not',
      'valor_vr', 'valor_vt', 'valor_ajuda_custo', 'valor_cesta',
      'valor_ferias', 'valor_rescisao', 'valor_decimo_terceiro', 'valor_descontos',
      'valor_liquido', 'origem', 'observacao', 'created_at',
      'valor_fixo', 'valor_bonus', 'valor_comissao', 'valor_incentivos',
      'valor_glosa_base', 'valor_glosa_bonus', 'valor_deducoes', 'valor_faltas',
      'valor_consignado', 'banco_horas', 'dias_faltas', 'verbas_adicionais'
    ]);

    const sanitized: Record<string, any> = {};
    const verbasAdicionaisObj: Record<string, any> = { ...(payload.verbas_adicionais || {}) };

    Object.entries(payload).forEach(([key, val]) => {
      if (val === undefined) return;
      if (knownColumns.has(key)) {
        sanitized[key] = val;
      } else {
        // Campos estendidos (valor_fgts, inss_empregado, irrf_empregado, salario_familia)
        verbasAdicionaisObj[key] = val;
      }
    });

    if (sanitized.competencia) {
      sanitized.competencia = this.normalizeCompetenciaDate(sanitized.competencia);
    }

    if (Object.keys(verbasAdicionaisObj).length > 0) {
      sanitized.verbas_adicionais = verbasAdicionaisObj;
    }

    return sanitized;
  },

  async insertMonthlyCost(payload: Partial<MonthlyCost>): Promise<MonthlyCost> {
    // Redireciona sempre para upsertMonthlyCost garantindo a trava de unicidade absoluta
    return this.upsertMonthlyCost(payload);
  },

  async upsertMonthlyCost(payload: Partial<MonthlyCost>): Promise<MonthlyCost> {
    const cleanPayload = this.sanitizeMonthlyCostPayload(payload);

    if (cleanPayload.employee_id && cleanPayload.competencia) {
      // Trava contra duplicações: busca TODOS os registros existentes para a competência
      const { data: existing, error: searchErr } = await supabase
        .from('people_monthly_costs')
        .select('*')
        .eq('employee_id', cleanPayload.employee_id)
        .eq('competencia', cleanPayload.competencia)
        .order('created_at', { ascending: true });

      if (searchErr) {
        console.warn('[PeopleHRService] Erro ao consultar lançamentos existentes:', searchErr);
      }

      if (existing && existing.length > 0) {
        const primaryRecord = existing[0];
        
        // Atualiza o registro titular
        const { data, error } = await supabase
          .from('people_monthly_costs')
          .update(cleanPayload)
          .eq('id', primaryRecord.id)
          .select()
          .single();
        if (error) throw error;

        // Se houver mais de 1 registro no banco, purga imediatamente os excedentes
        if (existing.length > 1) {
          const duplicateIds = existing.slice(1).map(r => r.id);
          console.warn(`[PeopleHRService] Trava ativa: eliminando ${duplicateIds.length} duplicatas para ${cleanPayload.employee_id} em ${cleanPayload.competencia}`);
          await supabase.from('people_monthly_costs').delete().in('id', duplicateIds);
        }

        this.invalidateCostsCache(cleanPayload.competencia);
        return {
          ...data,
          ...(data.verbas_adicionais || {}),
        } as MonthlyCost;
      }
    }

    // Se ainda não existe, insere o registro único
    const { data, error } = await supabase
      .from('people_monthly_costs')
      .insert([cleanPayload])
      .select()
      .single();
    if (error) throw error;
    this.invalidateCostsCache(cleanPayload.competencia);
    return {
      ...data,
      ...(data.verbas_adicionais || {}),
    } as MonthlyCost;
  },

  async saveMonthlyCostsBatch(batch: Partial<MonthlyCost>[]): Promise<void> {
    // 1. Desduplica o lote em memória (mantém apenas uma ocorrência por employee_id + competencia)
    const uniqueMap = new Map<string, Partial<MonthlyCost>>();
    for (const item of batch) {
      const clean = this.sanitizeMonthlyCostPayload(item);
      if (clean.employee_id && clean.competencia) {
        const key = `${clean.employee_id}__${clean.competencia}`;
        uniqueMap.set(key, { ...(uniqueMap.get(key) || {}), ...clean });
      }
    }

    const dedupedItems = Array.from(uniqueMap.values());
    if (dedupedItems.length === 0) return;

    // 2. Tenta RPC atômica PostgreSQL (1 única transação < 300ms — Fase 3)
    try {
      const { error: rpcError } = await supabase.rpc('upsert_people_monthly_costs_batch', {
        p_records: dedupedItems,
      });

      if (!rpcError) {
        this.invalidateCostsCache();
        return;
      }

      const code = String((rpcError as { code?: string })?.code || '');
      const msg = String(rpcError.message || '').toLowerCase();
      const isRpcMissing =
        code === 'PGRST202' ||
        code === '42883' ||
        msg.includes('could not find the function') ||
        msg.includes('does not exist');

      if (!isRpcMissing) {
        console.warn('[PeopleHRService] RPC batch retornou erro, acionando fallback seguro:', rpcError.message);
      }
    } catch {
      // Fallback silencioso para upsert sequencial quando a migração SQL da Fase 3 ainda não foi aplicada
    }

    // 3. Fallback determinístico sequencial com trava de unicidade
    for (const item of dedupedItems) {
      await this.upsertMonthlyCost(item);
    }
    this.invalidateCostsCache();
  },

  async updateMonthlyCost(costId: string, payload: Partial<MonthlyCost>): Promise<void> {
    const cleanPayload = this.sanitizeMonthlyCostPayload(payload);
    const { error } = await supabase
      .from('people_monthly_costs')
      .update(cleanPayload)
      .eq('id', costId);
    if (error) throw error;
    this.invalidateCostsCache(cleanPayload.competencia);
  },

  async deleteMonthlyCost(costId: string): Promise<void> {
    const { error } = await supabase
      .from('people_monthly_costs')
      .delete()
      .eq('id', costId);
    if (error) throw error;
    this.invalidateCostsCache();
  },

  async deleteMonthlyCostsByPeriod(employeeId?: string, startComp?: string, endComp?: string): Promise<number> {
    let query = supabase.from('people_monthly_costs').delete({ count: 'exact' });

    if (employeeId) {
      query = query.eq('employee_id', employeeId);
    }
    if (startComp) {
      query = query.gte('competencia', this.normalizeCompetenciaDate(startComp));
    }
    if (endComp) {
      query = query.lte('competencia', endComp);
    }

    const { data, count, error } = await query.select();
    if (error) throw error;
    this.invalidateCostsCache();
    return count !== null && count !== undefined ? count : (data ? data.length : 0);
  },

  async getMonthlyCostsByCompetencia(competencia: string, vinculoFilter?: 'ALL' | 'CLT' | 'MEI'): Promise<MonthlyCost[]> {
    const normalizedComp = this.normalizeCompetenciaDate(competencia);
    const cacheKey = `${normalizedComp}__${vinculoFilter || 'ALL'}`;
    const cached = _competenciaCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < COMPETENCIA_CACHE_TTL_MS) {
      return cached.data;
    }

    let query = supabase.from('people_monthly_costs').select('*').eq('competencia', normalizedComp);
    if (vinculoFilter && vinculoFilter !== 'ALL') {
      query = query.eq('vinculo_tipo', vinculoFilter);
    }
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data || []).map(row => ({
      ...row,
      ...(row.verbas_adicionais || {}),
    }));
    _competenciaCache.set(cacheKey, { fetchedAt: Date.now(), data: rows });
    return rows;
  },

  async replicateCompetenciaBatch(originCompetencia: string, targetCompetencia: string, vinculoFilter?: 'ALL' | 'CLT' | 'MEI'): Promise<{ count: number }> {
    const normOrigin = this.normalizeCompetenciaDate(originCompetencia);
    const normTarget = this.normalizeCompetenciaDate(targetCompetencia);

    const originCosts = await this.getMonthlyCostsByCompetencia(normOrigin, vinculoFilter);
    if (!originCosts || originCosts.length === 0) {
      return { count: 0 };
    }

    const newCosts = originCosts.map(item => {
      const { id, created_at, ...rest } = item;
      return {
        ...rest,
        competencia: normTarget,
        created_at: new Date().toISOString()
      };
    });

    await this.saveMonthlyCostsBatch(newCosts);
    return { count: newCosts.length };
  },

  /**
   * Varredura e higienização global de duplicidades em people_monthly_costs.
   */
  async deduplicateAllCosts(targetCompetencia?: string): Promise<{ cleanedCount: number }> {
    let query = supabase.from('people_monthly_costs').select('*');
    if (targetCompetencia) {
      query = query.eq('competencia', this.normalizeCompetenciaDate(targetCompetencia));
    }
    const { data: allRows, error } = await query;
    if (error || !allRows) return { cleanedCount: 0 };

    const groups: Record<string, any[]> = {};
    for (const r of allRows) {
      const key = `${r.employee_id}__${r.competencia}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    }

    const idsToDelete: string[] = [];
    for (const list of Object.values(groups)) {
      if (list.length > 1) {
        list.sort((a, b) => {
          const scoreA = (a.valor_holerite ? 50 : 0) + (a.valor_adiantamento ? 30 : 0) + (a.valor_liquido ? 10 : 0);
          const scoreB = (b.valor_holerite ? 50 : 0) + (b.valor_adiantamento ? 30 : 0) + (b.valor_liquido ? 10 : 0);
          if (scoreB !== scoreA) return scoreB - scoreA;
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        });
        const dupes = list.slice(1);
        dupes.forEach(d => idsToDelete.push(d.id));
      }
    }

    if (idsToDelete.length > 0) {
      for (let i = 0; i < idsToDelete.length; i += 50) {
        const chunk = idsToDelete.slice(i, i + 50);
        await supabase.from('people_monthly_costs').delete().in('id', chunk);
      }
    }

    return { cleanedCount: idsToDelete.length };
  }
};
