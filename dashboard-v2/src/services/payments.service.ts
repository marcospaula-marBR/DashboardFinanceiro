import { supabase } from "@/lib/supabase";

export interface LoanPayment {
  id: string;
  contract_id: string;
  employee_id: string;
  month_cycle: string;
  due_date: string;
  paid_date?: string;
  amount: number;
  status: 'PENDENTE' | 'PAGO' | 'POSTERGADO';
  postponed_to?: string;
  created_at: string;
  updated_at: string;
}

export interface PaymentBatchRequest {
  payment_ids: string[];
  action: 'PAGO' | 'POSTERGADO';
  postponed_date?: string;
}

export interface EmployeeLoanInstallmentItem {
  id: string;
  contract_id: string;
  employee_id: string;
  due_date: string;
  paid_date?: string | null;
  month_cycle?: string | null;
  amount: number;
  status: 'PENDENTE' | 'PAGO' | 'POSTERGADO' | string;
  postponed_to?: string | null;
  contract_notes?: string | null;
  contract_request_date?: string | null;
  contract_amount?: number | null;
  contract_installments?: number | null;
}

function addMonths(dateStr: string, months: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1 + months, day, 12, 0, 0);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class PaymentsService {
  /**
   * Gera automaticamente as parcelas para um contrato via TypeScript cliente
   */
  static async generateInstallments(contractId: string, isTestMode?: boolean): Promise<void> {
    const table = isTestMode ? 'employee_loans_test' : 'employee_loans';
    const paymentsTable = isTestMode ? 'loan_payments_test' : 'loan_payments';
    
    // Busca os dados do contrato
    const { data: contract, error: fetchErr } = await supabase
      .from(table)
      .select('id, employee_id, amount, installments, start_cycle, first_payment_date')
      .eq('id', contractId)
      .single();
      
    if (fetchErr || !contract) {
      console.error('Erro ao buscar contrato para gerar parcelas:', fetchErr);
      throw new Error(`Falha ao buscar contrato: ${fetchErr?.message}`);
    }
    
    const amount = parseFloat(String(contract.amount)) || 0;
    const installments = parseInt(String(contract.installments)) || 0;
    if (amount <= 0 || installments <= 0) return;
    
    const installmentValue = amount / installments;
    
    // Determina a data do primeiro pagamento
    let firstPaymentDateStr: string;
    if (contract.first_payment_date) {
      firstPaymentDateStr = contract.first_payment_date;
    } else {
      // Fallback: ciclo + 1 mes, no dia 10
      const [y, m] = contract.start_cycle.split('-').map(Number);
      const firstPaymentDate = new Date(y, m, 10); // m ja vira mes seguinte porque o construtor Date e 0-indexed
      firstPaymentDateStr = firstPaymentDate.toISOString().split('T')[0];
    }
    
    const paymentsToInsert = [];
    for (let i = 0; i < installments; i++) {
      const due = addMonths(firstPaymentDateStr, i);
      const cycle = due.substring(0, 7); // YYYY-MM
      
      paymentsToInsert.push({
        contract_id: contractId,
        employee_id: contract.employee_id,
        month_cycle: cycle,
        due_date: due,
        amount: installmentValue,
        status: 'PENDENTE'
      });
    }
    
    const { error: insertErr } = await supabase
      .from(paymentsTable)
      .insert(paymentsToInsert);
      
    if (insertErr) {
      console.error('Erro ao inserir parcelas via TS:', insertErr);
      throw new Error(`Falha ao gerar parcelas no banco: ${insertErr.message}`);
    }
  }

  /**
   * Busca parcelas pendentes de um funcionário
   */
  static async getPendingPayments(employeeId: string, monthCycle?: string, isTestMode?: boolean): Promise<LoanPayment[]> {
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';
    const loansTable = isTestMode ? 'employee_loans_test' : 'employee_loans';

    const { data: userLoans } = await supabase
      .from(loansTable)
      .select('id')
      .eq('employee_id', employeeId);

    const loanIds = (userLoans || []).map(l => l.id);

    let query = supabase
      .from(table)
      .select('*')
      .eq('status', 'PENDENTE');

    if (loanIds.length > 0) {
      query = query.or(`employee_id.eq.${employeeId},contract_id.in.(${loanIds.join(',')})`);
    } else {
      query = query.eq('employee_id', employeeId);
    }

    if (monthCycle) {
      query = query.eq('month_cycle', monthCycle);
    }

    const { data, error } = await query.order('due_date', { ascending: true });

    if (error) {
      if (isTestMode && error.code === '42P01') return [];
      console.error('Erro ao buscar parcelas:', error);
      throw new Error('Falha ao carregar parcelas');
    }

    return data || [];
  }

  /**
   * Busca todas as parcelas de um contrato
   */
  static async getContractPayments(contractId: string, isTestMode?: boolean): Promise<LoanPayment[]> {
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('contract_id', contractId)
      .order('due_date', { ascending: true });

    if (error) {
      if (isTestMode && error.code === '42P01') return [];
      console.error('Erro ao buscar parcelas do contrato:', error);
      throw new Error('Falha ao carregar parcelas');
    }

    return data || [];
  }

  /**
   * Atualiza status de uma parcela.
   * Aceita 'PAGO', 'POSTERGADO' e 'PENDENTE' (estorno/reversão).
   */
  static async updatePaymentStatus(
    paymentId: string,
    status: 'PAGO' | 'POSTERGADO' | 'PENDENTE',
    isTestMode?: boolean,
    postponedDate?: string,
    paidDate?: string
  ): Promise<void> {
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';
    // Usamos Record explícito para suportar paid_date: null (estorno limpo)
    const updates: Record<string, string | null> = { status };

    if (status === 'PAGO') {
      updates.paid_date = paidDate || new Date().toISOString().split('T')[0];
    } else if (status === 'POSTERGADO' && postponedDate) {
      updates.postponed_to = postponedDate;
    } else if (status === 'PENDENTE') {
      updates.paid_date = null; // estorno: limpa a data de pagamento
    }

    const { error } = await supabase
      .from(table)
      .update(updates)
      .eq('id', paymentId);

    if (error) {
      console.error('Erro ao atualizar parcela:', error);
      throw new Error('Falha ao atualizar parcela');
    }
  }

  /**
   * Atualiza a data de vencimento (due_date e month_cycle) de uma parcela específica.
   */
  static async updateDueDate(
    paymentId: string,
    dueDate: string,
    isTestMode?: boolean
  ): Promise<void> {
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';
    const cycle = dueDate.substring(0, 7);

    const { error } = await supabase
      .from(table)
      .update({
        due_date: dueDate,
        month_cycle: cycle
      })
      .eq('id', paymentId);

    if (error) {
      console.error('Erro ao atualizar data de vencimento da parcela:', error);
      throw new Error(`Falha ao atualizar data de vencimento da parcela: ${error.message}`);
    }
  }

  /**
   * Processa múltiplas parcelas em lote
   */
  static async processBatch(request: PaymentBatchRequest, isTestMode?: boolean): Promise<void> {
    const { payment_ids, action, postponed_date } = request;
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';

    if (action === 'POSTERGADO' && !postponed_date) {
      throw new Error('Data de postergação é obrigatória');
    }

    const updates: Partial<LoanPayment> = { status: action };
    
    if (action === 'PAGO') {
      updates.paid_date = new Date().toISOString().split('T')[0];
    } else if (action === 'POSTERGADO' && postponed_date) {
      updates.postponed_to = postponed_date;
    }

    const { error } = await supabase
      .from(table)
      .update(updates)
      .in('id', payment_ids);

    if (error) {
      console.error('Erro no processamento em lote:', error);
      throw new Error('Falha ao processar parcelas');
    }
  }

  /**
   * Busca parcelas por mês (para processamento mensal)
   */
  static async getPaymentsByMonth(monthCycle: string, isTestMode?: boolean): Promise<LoanPayment[]> {
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';
    const empsTable = isTestMode ? 'employees_test' : 'employees';
    const loansTable = isTestMode ? 'employee_loans_test' : 'employee_loans';

    // Buscamos todas as parcelas e empréstimos para calcular saldo devedor atual de cada contrato
    const [paymentsRes, loansRes] = await Promise.all([
      supabase.from(table).select(`
        *,
        employee: ${empsTable}!employee_id (
          full_name
        )
      `),
      supabase.from(loansTable).select(`
        id,
        amount,
        amount_paid_extra,
        employee: ${empsTable}!employee_id (
          full_name
        )
      `)
    ]);

    if (paymentsRes.error) {
      console.error('Erro ao buscar parcelas do mês:', paymentsRes.error);
      throw new Error('Falha ao carregar parcelas do mês');
    }

    const allPayments = paymentsRes.data || [];
    const allLoans = loansRes.data || [];

    // Mapear empréstimos por id
    const loanMap = new Map<string, { amount: number; extra: number; paid: number; employeeName?: string }>();
    allLoans.forEach(l => {
      loanMap.set(l.id, {
        amount: parseFloat(String(l.amount)) || 0,
        extra: parseFloat(String(l.amount_paid_extra)) || 0,
        paid: 0,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        employeeName: (l as any).employee?.full_name
      });
    });

    // Somar parcelas já pagas no banco
    allPayments.forEach(p => {
      if (p.status === 'PAGO') {
        const l = loanMap.get(p.contract_id);
        if (l) {
          l.paid += parseFloat(String(p.amount)) || 0;
        }
      }
    });

    const isLoanLiquidated = (contractId: string) => {
      const l = loanMap.get(contractId);
      if (!l) return false;
      const debt = Math.max(0, l.amount - l.paid - l.extra);
      return debt <= 0;
    };

    // Filtrar fora parcelas PENDENTES de contratos liquidados
    const filteredPayments = allPayments.filter(p => {
      if (p.month_cycle !== monthCycle) return false;
      if (p.status === 'PENDENTE' && isLoanLiquidated(p.contract_id)) {
        return false;
      }
      return true;
    });

    // Tradução para o formato esperado pela UI do Modal:
    // Prioriza o nome do funcionário dono do contrato (employee_loans), com fallback para o da parcela
    return filteredPayments.map(item => {
      const loanInfo = loanMap.get(item.contract_id);
      const itemWithEmployee = item as LoanPayment & { employee?: { full_name?: string } };
      const employeeName = loanInfo?.employeeName || itemWithEmployee.employee?.full_name || 'Desconhecido';
      return {
        ...item,
        contracts: {
          employee_name: employeeName,
          operation_number: item.contract_id?.slice(0, 8) || '---'
        }
      };
    }) as LoanPayment[];
  }

  /**
   * Estatísticas de pagamentos do mês
   */
  static async getMonthStats(monthCycle: string, isTestMode?: boolean) {
    const table = isTestMode ? 'loan_payments_test' : 'loan_payments';
    const loansTable = isTestMode ? 'employee_loans_test' : 'employee_loans';

    const [paymentsRes, loansRes] = await Promise.all([
      supabase.from(table).select('status, amount, contract_id, month_cycle'),
      supabase.from(loansTable).select('id, amount, amount_paid_extra')
    ]);

    if (paymentsRes.error) {
      if (isTestMode && paymentsRes.error.code === '42P01') {
        return { total: 0, pending: 0, paid: 0, postponed: 0, pendingAmount: 0, paidAmount: 0, postponedAmount: 0 };
      }
      console.error('Erro ao buscar estatísticas:', paymentsRes.error);
      throw new Error('Falha ao carregar estatísticas');
    }

    const allPayments = paymentsRes.data || [];
    const allLoans = loansRes.data || [];

    const loanMap = new Map<string, { amount: number; extra: number; paid: number }>();
    allLoans.forEach(l => {
      loanMap.set(l.id, {
        amount: parseFloat(String(l.amount)) || 0,
        extra: parseFloat(String(l.amount_paid_extra)) || 0,
        paid: 0
      });
    });

    allPayments.forEach(p => {
      if (p.status === 'PAGO') {
        const l = loanMap.get(p.contract_id);
        if (l) {
          l.paid += parseFloat(String(p.amount)) || 0;
        }
      }
    });

    const isLoanLiquidated = (contractId: string) => {
      const l = loanMap.get(contractId);
      if (!l) return false;
      const debt = Math.max(0, l.amount - l.paid - l.extra);
      return debt <= 0;
    };

    const stats = {
      total: 0,
      pending: 0,
      paid: 0,
      postponed: 0,
      pendingAmount: 0,
      paidAmount: 0,
      postponedAmount: 0
    };

    allPayments.forEach(p => {
      if (p.month_cycle !== monthCycle) return;
      if (p.status === 'PENDENTE' && isLoanLiquidated(p.contract_id)) {
        return; // Ignora parcelas pendentes de contratos já liquidados
      }

      stats.total++;
      if (p.status === 'PENDENTE') {
        stats.pending++;
        stats.pendingAmount += Number(p.amount);
      } else if (p.status === 'PAGO') {
        stats.paid++;
        stats.paidAmount += Number(p.amount);
      } else if (p.status === 'POSTERGADO') {
        stats.postponed++;
        stats.postponedAmount += Number(p.amount);
      }
    });

    return stats;
  }

  /**
   * Busca e agrupa todas as parcelas de empréstimos (pagas, pendentes e postergadas) para um conjunto de colaboradores.
   */
  static async getInstallmentsByEmployeesBatch(
    employeeIds: string[],
    isTestMode?: boolean
  ): Promise<Record<string, EmployeeLoanInstallmentItem[]>> {
    const uniqueIds = Array.from(new Set((employeeIds || []).filter(Boolean)));
    if (uniqueIds.length === 0) return {};

    const loansTable = isTestMode ? 'employee_loans_test' : 'employee_loans';
    const paymentsTable = isTestMode ? 'loan_payments_test' : 'loan_payments';

    const { data: contractsData, error: contractsErr } = await supabase
      .from(loansTable)
      .select('id, employee_id, amount, installments, request_date, notes')
      .in('employee_id', uniqueIds);

    if (contractsErr) {
      if (isTestMode && contractsErr.code === '42P01') return {};
      console.error('Erro ao buscar contratos de empréstimo em lote:', contractsErr);
      throw new Error('Falha ao carregar contratos de empréstimo');
    }

    const contractMap = new Map<
      string,
      {
        id: string;
        employee_id: string;
        amount?: number | null;
        installments?: number | null;
        request_date?: string | null;
        notes?: string | null;
      }
    >();

    for (const c of contractsData || []) {
      if (c?.id) contractMap.set(c.id, c);
    }

    const contractIds = Array.from(contractMap.keys());
    const [byEmpRes, byContractRes] = await Promise.all([
      supabase.from(paymentsTable).select('*').in('employee_id', uniqueIds),
      contractIds.length > 0
        ? supabase.from(paymentsTable).select('*').in('contract_id', contractIds)
        : Promise.resolve({ data: [] as LoanPayment[], error: null }),
    ]);

    if (byEmpRes.error) {
      if (isTestMode && byEmpRes.error.code === '42P01') return {};
      console.error('Erro ao buscar parcelas por colaborador:', byEmpRes.error);
      throw new Error('Falha ao carregar parcelas de empréstimo');
    }
    if (byContractRes.error) {
      if (isTestMode && byContractRes.error.code === '42P01') return {};
      console.error('Erro ao buscar parcelas por contrato:', byContractRes.error);
      throw new Error('Falha ao carregar parcelas de empréstimo');
    }

    const mergedById = new Map<string, LoanPayment>();
    for (const row of [...(byEmpRes.data || []), ...(byContractRes.data || [])]) {
      if (row?.id && !mergedById.has(row.id)) {
        mergedById.set(row.id, row);
      }
    }

    const grouped: Record<string, EmployeeLoanInstallmentItem[]> = {};
    for (const payment of mergedById.values()) {
      const contract = contractMap.get(payment.contract_id);
      const ownerId = contract?.employee_id || payment.employee_id;
      if (!ownerId || !uniqueIds.includes(ownerId)) continue;

      if (!grouped[ownerId]) grouped[ownerId] = [];
      grouped[ownerId].push({
        id: payment.id,
        contract_id: payment.contract_id,
        employee_id: ownerId,
        due_date: payment.due_date,
        paid_date: payment.paid_date ?? null,
        month_cycle: payment.month_cycle ?? null,
        amount: Number(payment.amount || 0),
        status: payment.status,
        postponed_to: payment.postponed_to ?? null,
        contract_notes: contract?.notes ?? null,
        contract_request_date: contract?.request_date ?? null,
        contract_amount: contract?.amount != null ? Number(contract.amount) : null,
        contract_installments: contract?.installments != null ? Number(contract.installments) : null,
      });
    }

    for (const key of Object.keys(grouped)) {
      grouped[key].sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')));
    }

    return grouped;
  }
}
