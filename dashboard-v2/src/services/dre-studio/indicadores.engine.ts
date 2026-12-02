import type {
  DreGerencialResult,
  DreStudioConciliacaoConta,
  DreStudioConciliacaoResumo,
  DreStudioIndicador,
  LancamentoUnificado,
} from '@/types/dre-studio';
import { isDespesaRecorrente } from './classificacao';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function diffDaysIso(fromIso?: string, toIso?: string): number | null {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

export function calculateConciliacaoResumo(rows: LancamentoUnificado[]): DreStudioConciliacaoResumo {
  let totalElegiveis = 0;
  let conciliadosQtd = 0;
  let pendentesQtd = 0;
  let semExtratoQtd = 0;
  let historicoQtd = 0;

  let valorElegivel = 0;
  let valorConciliado = 0;
  let valorPendente = 0;

  const byConta = new Map<
    string,
    {
      contaCorrente: string;
      empresa: string;
      totalPagos: number;
      conciliadosQtd: number;
      pendentesQtd: number;
      valorPago: number;
      valorConciliado: number;
      valorPendente: number;
    }
  >();

  for (const r of rows || []) {
    if (r.classe === 'EXCLUIDO') continue;
    if (r.tipoRegistro === 'RETENCAO_NF') continue;
    if (r.historicoConsolidado) {
      historicoQtd += 1;
      continue;
    }
    const status = String(r.status || '').toUpperCase();
    const isPaid =
      status === 'RECEBIDO' ||
      status === 'PAGO' ||
      status === 'LIQUIDADO' ||
      status === 'RECEBIDO PARCIAL' ||
      status === 'PAGO PARCIAL' ||
      Boolean(r.dataPagamento);

    if (!isPaid) continue;

    const val = Math.abs(Number(r.valorPago || r.valor || 0));
    totalElegiveis += 1;
    valorElegivel += val;

    const contaKey = `${r.empresa}::${r.contaCorrente || 'Sem Conta Corrente'}`;
    let entry = byConta.get(contaKey);
    if (!entry) {
      entry = {
        contaCorrente: r.contaCorrente || 'Sem Conta Corrente',
        empresa: r.empresa,
        totalPagos: 0,
        conciliadosQtd: 0,
        pendentesQtd: 0,
        valorPago: 0,
        valorConciliado: 0,
        valorPendente: 0,
      };
      byConta.set(contaKey, entry);
    }

    entry.totalPagos += 1;
    entry.valorPago += val;

    if (r.conciliado === true) {
      conciliadosQtd += 1;
      valorConciliado += val;
      entry.conciliadosQtd += 1;
      entry.valorConciliado += val;
    } else {
      pendentesQtd += 1;
      valorPendente += val;
      if (r.situacaoExtrato === 'Sem extrato') semExtratoQtd += 1;
      entry.pendentesQtd += 1;
      entry.valorPendente += val;
    }
  }

  const porContaCorrente: DreStudioConciliacaoConta[] = Array.from(byConta.values())
    .map((c) => ({
      ...c,
      valorPago: round2(c.valorPago),
      valorConciliado: round2(c.valorConciliado),
      valorPendente: round2(c.valorPendente),
      pctConciliadoValor: c.valorPago > 0 ? round2((c.valorConciliado / c.valorPago) * 100) : 0,
    }))
    .sort((a, b) => b.valorPendente - a.valorPendente || b.valorPago - a.valorPago);

  return {
    totalElegiveis,
    conciliadosQtd,
    pendentesQtd,
    semExtratoQtd,
    historicoQtd,
    valorElegivel: round2(valorElegivel),
    valorConciliado: round2(valorConciliado),
    valorPendente: round2(valorPendente),
    pctQtd: totalElegiveis > 0 ? round2((conciliadosQtd / totalElegiveis) * 100) : 0,
    pctValor: valorElegivel > 0 ? round2((valorConciliado / valorElegivel) * 100) : 0,
    porContaCorrente,
  };
}

export interface OpenReceivablesStats {
  totalAberto: number;
  totalAtrasado: number;
  qtdAberto: number;
  qtdAtrasado: number;
}

export function calculateIndicadores(
  rows: LancamentoUnificado[],
  dre: DreGerencialResult,
  openReceivables?: OpenReceivablesStats,
  referenceDateIso?: string
): DreStudioIndicador[] {
  const refIso = (referenceDateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const conc = calculateConciliacaoResumo(rows);

  const receitaOp = dre.totais['Total Entradas Operacionais'] || 0;
  const custosOp = dre.totais['Total Custos Operacionais'] || 0;
  const lucro = dre.totais['Lucro antes do FCL'] || 0;
  const fcl = dre.totais['Fluxo de Caixa Livre FCL'] || 0;
  const retiradas = dre.totais['Total Retiradas dos Sócios'] || 0;
  const despesasRateadas = dre.totais['Total Despesas Rateadas'] || 0;

  const margemReceita = receitaOp !== 0 ? round2((lucro / receitaOp) * 100) : null;
  const fclReceita = receitaOp !== 0 ? round2((fcl / receitaOp) * 100) : null;
  const margemBruta = receitaOp !== 0 ? round2(((receitaOp - custosOp) / receitaOp) * 100) : null;
  const pesoRetiradas = fcl > 0 ? round2((retiradas / fcl) * 100) : null;

  // Prazo médio de recebimento / pagamento e concentrações sobre lançamentos Omie detalhados
  let pmrSumWeighted = 0;
  let pmrWeight = 0;
  let pmpSumWeighted = 0;
  let pmpWeight = 0;

  const clientesReceber = new Map<string, number>();
  let totalReceberOmie = 0;
  const fornPagar = new Map<string, number>();
  let totalPagarOmie = 0;

  let localOpenTotal = 0;
  let localOverdueTotal = 0;
  let despesaRecorrenteTotal = 0;

  for (const r of rows || []) {
    if (r.classe === 'EXCLUIDO') continue;

    if (r.sinal < 0 && r.classe === 'OPERACIONAL' && isDespesaRecorrente(r.categoria, r.contaDre)) {
      despesaRecorrenteTotal += Math.abs(r.valor);
    }

    if (r.historicoConsolidado) continue;

    const statusUpper = String(r.status || '').toUpperCase();
    const isOpen =
      statusUpper !== 'RECEBIDO' &&
      statusUpper !== 'PAGO' &&
      statusUpper !== 'LIQUIDADO' &&
      statusUpper !== 'CANCELADO';

    if (r.tipoRegistro === 'RECEBER') {
      const val = Math.abs(r.valor);
      if (r.classe === 'OPERACIONAL') {
        totalReceberOmie += val;
        const cli = r.fornecedor || 'Sem Fornecedor';
        clientesReceber.set(cli, (clientesReceber.get(cli) || 0) + val);
      }

      if (r.dataRegistro && r.dataPagamento) {
        const d = diffDaysIso(r.dataRegistro, r.dataPagamento);
        if (d !== null && Math.abs(d) <= 730) {
          const w = Math.abs(r.valorPago || r.valor);
          pmrSumWeighted += d * w;
          pmrWeight += w;
        }
      }

      if (isOpen) {
        localOpenTotal += val;
        if (r.dataVencimento && r.dataVencimento < refIso) {
          localOverdueTotal += val;
        }
      }
    } else if (r.tipoRegistro === 'PAGAR' || (r.tipoRegistro === 'MOVIMENTO_CC' && r.sinal < 0)) {
      const val = Math.abs(r.valor);
      if (r.classe === 'OPERACIONAL' || r.classe === 'INVESTIMENTO') {
        totalPagarOmie += val;
        const forn = r.fornecedor || 'Sem Fornecedor';
        fornPagar.set(forn, (fornPagar.get(forn) || 0) + val);
      }

      if (r.dataVencimento && r.dataPagamento) {
        const d = diffDaysIso(r.dataVencimento, r.dataPagamento);
        if (d !== null && Math.abs(d) <= 730) {
          const w = Math.abs(r.valorPago || r.valor);
          pmpSumWeighted += d * w;
          pmpWeight += w;
        }
      }
    }
  }

  const pmr = pmrWeight > 0 ? round2(pmrSumWeighted / pmrWeight) : null;
  const pmp = pmpWeight > 0 ? round2(pmpSumWeighted / pmpWeight) : null;

  const openTotal = openReceivables ? openReceivables.totalAberto : localOpenTotal;
  const overdueTotal = openReceivables ? openReceivables.totalAtrasado : localOverdueTotal;
  const inadimplencia = openTotal > 0 ? round2((overdueTotal / openTotal) * 100) : null;

  const top5Clientes = Array.from(clientesReceber.values())
    .sort((a, b) => b - a)
    .slice(0, 5)
    .reduce((acc, v) => acc + v, 0);
  const concClientes = totalReceberOmie > 0 ? round2((top5Clientes / totalReceberOmie) * 100) : null;

  const top10Forn = Array.from(fornPagar.values())
    .sort((a, b) => b - a)
    .slice(0, 10)
    .reduce((acc, v) => acc + v, 0);
  const concForn = totalPagarOmie > 0 ? round2((top10Forn / totalPagarOmie) * 100) : null;

  // Variação MoM do último período para o penúltimo período
  const periodos = dre.periodos || [];
  let momPct: number | null = null;
  let momAbs: number | null = null;
  let momDetalhe = 'Requer ao menos 2 meses selecionados';
  if (periodos.length >= 2) {
    const pAtual = periodos[periodos.length - 1];
    const pAnt = periodos[periodos.length - 2];
    const mRec = dre.mensal['Total Entradas Operacionais'] || {};
    const vAtual = mRec[pAtual] || 0;
    const vAnt = mRec[pAnt] || 0;
    momAbs = round2(vAtual - vAnt);
    momPct = vAnt !== 0 ? round2(((vAtual - vAnt) / vAnt) * 100) : null;
    momDetalhe = `${pAtual} vs ${pAnt}`;
  }

  const saidasOpTotais = custosOp + despesasRateadas;
  const pctRecorrente = saidasOpTotais > 0 ? round2((despesaRecorrenteTotal / saidasOpTotais) * 100) : 0;

  return [
    {
      id: 'margem_receita',
      label: 'Margem s/ Receita',
      valor: margemReceita,
      unidade: 'percent',
      formula: 'Lucro antes do FCL ÷ Entradas Operacionais',
      origem: 'Motor Gerencial DRE Studio',
      detalhe: receitaOp === 0 ? 'Sem entradas operacionais no período' : undefined,
    },
    {
      id: 'fcl_receita',
      label: 'FCL s/ Receita',
      valor: fclReceita,
      unidade: 'percent',
      formula: 'Fluxo de Caixa Livre (FCL) ÷ Entradas Operacionais',
      origem: 'Motor Gerencial DRE Studio',
    },
    {
      id: 'margem_bruta',
      label: 'Margem Bruta Operacional',
      valor: margemBruta,
      unidade: 'percent',
      formula: '(Entradas Operacionais − Custos Operacionais) ÷ Entradas Operacionais',
      origem: 'Motor Gerencial DRE Studio',
    },
    {
      id: 'peso_retiradas',
      label: 'Peso das Retiradas s/ FCL',
      valor: pesoRetiradas,
      unidade: 'percent',
      formula: 'Total Retiradas dos Sócios ÷ FCL (quando FCL > 0)',
      origem: 'Motor Gerencial DRE Studio',
      detalhe: dre.isConsolidado
        ? 'Consolidado: inclui Dividendos + Intermediação + Mútuo-Saídas'
        : 'Visão individual: Intermediação + Mútuo-Saídas (Dividendos apenas no Consolidado)',
    },
    {
      id: 'conciliado_valor',
      label: 'Conciliação Bancária (Valor)',
      valor: conc.totalElegiveis > 0 ? conc.pctValor : null,
      unidade: 'percent',
      formula: 'Valor pago conciliado no extrato ÷ Total pago no período (Omie)',
      origem: 'ListarExtrato Omie (real)',
      detalhe: `${conc.conciliadosQtd} de ${conc.totalElegiveis} pagos conciliados`,
    },
    {
      id: 'conciliado_qtd',
      label: 'Conciliação Bancária (Qtd)',
      valor: conc.totalElegiveis > 0 ? conc.pctQtd : null,
      unidade: 'percent',
      formula: 'Títulos pagos conciliados ÷ Total de títulos pagos (Omie)',
      origem: 'ListarExtrato Omie (real)',
      detalhe: `${conc.pendentesQtd} pendente(s) de conciliação`,
    },
    {
      id: 'variacao_mom_receita',
      label: 'Variação MoM da Receita',
      valor: momPct,
      unidade: 'percent',
      formula: '(Receita Último Mês − Mês Anterior) ÷ Mês Anterior',
      origem: 'Série Mensal DRE Studio',
      variacaoAbs: momAbs,
      variacaoPct: momPct,
      detalhe: momDetalhe,
    },
    {
      id: 'prazo_medio_recebimento',
      label: 'Prazo Médio de Recebimento',
      valor: pmr,
      unidade: 'days',
      formula: 'Média ponderada por valor de (Data Pagamento − Data Registro) nos títulos RECEBER',
      origem: 'Omie Contas a Receber + Movimentos',
    },
    {
      id: 'prazo_medio_pagamento',
      label: 'Pontualidade Média de Pagamento',
      valor: pmp,
      unidade: 'days',
      formula: 'Média ponderada por valor de (Data Pagamento − Data Vencimento) nos títulos PAGAR',
      origem: 'Omie Contas a Pagar + Movimentos',
      detalhe: pmp !== null ? (pmp <= 0 ? 'Em dia / antecipado' : 'Dias após vencimento') : undefined,
    },
    {
      id: 'inadimplencia',
      label: 'Inadimplência a Receber',
      valor: inadimplencia,
      unidade: 'percent',
      formula: 'Títulos RECEBER em aberto vencidos ÷ Total a receber em aberto',
      origem: 'Omie Contas a Receber (Em Aberto)',
      variacaoAbs: openTotal > 0 ? round2(overdueTotal) : null,
    },
    {
      id: 'concentracao_clientes',
      label: 'Concentração Top 5 Clientes',
      valor: concClientes,
      unidade: 'percent',
      formula: 'Soma dos 5 maiores clientes (Omie RECEBER) ÷ Total Receber Operacional Omie',
      origem: 'Omie Detalhado (pós-corte)',
    },
    {
      id: 'concentracao_fornecedores',
      label: 'Concentração Top 10 Fornecedores',
      valor: concForn,
      unidade: 'percent',
      formula: 'Soma dos 10 maiores fornecedores (Omie PAGAR) ÷ Total Saídas Omie',
      origem: 'Omie Detalhado (pós-corte)',
    },
    {
      id: 'despesa_recorrente',
      label: 'Despesa Recorrente (Estimativa)',
      valor: round2(despesaRecorrenteTotal),
      unidade: 'currency',
      formula: 'Soma das categorias operacionais identificadas como recorrentes (folha, credenciados, aluguel, software, utilidades)',
      origem: 'Classificação por palavra-chave (estimativa)',
      estimativa: true,
      variacaoPct: pctRecorrente,
      detalhe: `${pctRecorrente.toFixed(1)}% dos custos e despesas operacionais`,
    },
  ];
}
