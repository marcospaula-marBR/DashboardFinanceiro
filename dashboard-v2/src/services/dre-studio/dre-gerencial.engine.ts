import type {
  DreFclBreakdown,
  DreGerencialLinha,
  DreGerencialResult,
  LancamentoUnificado,
} from '@/types/dre-studio';
import { comparePeriodoLabels, normalizeCompanyName } from './cutover.config';

export interface CalculateDreGerencialOptions {
  selectedEmpresas?: string[];
  excludeSharedExpenses?: boolean;
  periodos?: string[];
}

export const SHARED_EXPENSE_BUCKETS = new Set([
  'Credenciado Administrativo',
  'Adiantamentos - Parcelados',
  'Credenciado TI',
  'Despesas Administrativas',
  'Despesas de Vendas e Marketing',
  'Despesas Financeiras',
  'Outros Tributos',
  'Despesas Eventuais',
  'Despesas Variáveis',
]);

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function calculateDreGerencial(
  rows: LancamentoUnificado[],
  options: CalculateDreGerencialOptions = {}
): DreGerencialResult {
  const selectedNorms = Array.from(
    new Set((options.selectedEmpresas || []).map((e) => normalizeCompanyName(e)).filter(Boolean))
  );
  const isConsolidado = selectedNorms.length === 0 || selectedNorms.length > 1;
  const excludeSharedExpenses = Boolean(options.excludeSharedExpenses);

  const periodSet = new Set<string>(options.periodos || []);
  for (const r of rows || []) {
    if (r.periodo) periodSet.add(r.periodo);
  }
  const periodos = Array.from(periodSet).sort(comparePeriodoLabels);

  const bucketTotals: Record<string, number> = {};
  const bucketMonthly: Record<string, Record<string, number>> = {};

  const addBucket = (bucket: string, periodo: string, val: number) => {
    bucketTotals[bucket] = round2((bucketTotals[bucket] || 0) + val);
    if (!bucketMonthly[bucket]) bucketMonthly[bucket] = {};
    bucketMonthly[bucket][periodo] = round2((bucketMonthly[bucket][periodo] || 0) + val);
  };

  for (const r of rows || []) {
    if (r.classe === 'EXCLUIDO') continue;
    const bucket = r.dreBucket;
    if (excludeSharedExpenses && SHARED_EXPENSE_BUCKETS.has(bucket)) {
      continue;
    }
    addBucket(bucket, r.periodo, r.valor);
  }

  const getT = (bucket: string) => round2(bucketTotals[bucket] || 0);
  const getM = (bucket: string, p: string) => round2(bucketMonthly[bucket]?.[p] || 0);

  const mapMonthly = (fn: (p: string) => number): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const p of periodos) {
      out[p] = round2(fn(p));
    }
    return out;
  };

  const sumBucketMonthly = (buckets: string[]): Record<string, number> =>
    mapMonthly((p) => buckets.reduce((acc, b) => acc + getM(b, p), 0));

  // Fórmulas exatas de src/services/dre.service.ts (linhas 1243-1310)
  const receitaBruta = getT('Receita Bruta de Vendas');
  const receitasIndiretas = getT('Receitas Indiretas');
  const totalEntradas = round2(receitaBruta + receitasIndiretas);

  const impostos = getT('Impostos');
  const provisaoIrpj = getT('Provisão IRPJ e CSSL Trimestral');
  const totalImpostos = round2(impostos + provisaoIrpj);

  const credOp = getT('Credenciado Operacional');
  const tercMo = getT('Terceirização de Mão de Obra');
  const clts = getT('CLTs');
  const csp = getT('Custo dos Serviços Prestados');
  const deducoesRec = getT('Deduções de Receita');
  const preventivaB2g = getT('Preventiva - B2G');
  const corretivaB2g = getT('Corretiva - B2G');
  const outrosCustos = getT('Outros Custos');
  const totalCustos = round2(
    credOp + tercMo + clts + csp + deducoesRec + preventivaB2g + corretivaB2g + outrosCustos
  );

  const credAdm = excludeSharedExpenses ? 0 : getT('Credenciado Administrativo');
  const adiantParcelados = excludeSharedExpenses ? 0 : getT('Adiantamentos - Parcelados');
  const credTi = excludeSharedExpenses ? 0 : getT('Credenciado TI');
  const despAdm = excludeSharedExpenses ? 0 : getT('Despesas Administrativas');
  const despVendas = excludeSharedExpenses ? 0 : getT('Despesas de Vendas e Marketing');
  const despFin = excludeSharedExpenses ? 0 : getT('Despesas Financeiras');
  const outrosTrib = excludeSharedExpenses ? 0 : getT('Outros Tributos');
  const despEventuais = excludeSharedExpenses ? 0 : getT('Despesas Eventuais');
  const despVariaveis = excludeSharedExpenses ? 0 : getT('Despesas Variáveis');
  const totalDespesas = excludeSharedExpenses
    ? 0
    : round2(credAdm + adiantParcelados + credTi + despAdm + despVendas + despFin + outrosTrib + despEventuais + despVariaveis);

  const lucroAntesFcl = round2(totalEntradas - totalImpostos - totalCustos - totalDespesas);

  const outrasReceitas = getT('Outras Receitas');
  const recFinanceiras = getT('Receitas Financeiras');
  const honorarios = getT('Honorários');
  const jurosDevolucoes = getT('Juros e Devoluções');
  const recupDespVar = getT('Recuperação de Despesas Variáveis');
  const intermediacaoReceitas = getT('Intermediação de Negócios - Receitas');
  const mutuoEntradas = getT('Mútuo - Entradas');
  const outrasEntradasOperacionais = round2(
    outrasReceitas + recFinanceiras + honorarios + jurosDevolucoes + recupDespVar
  );
  const totalOutrasEntradas = round2(
    outrasEntradasOperacionais + intermediacaoReceitas + mutuoEntradas
  );

  const consorcios = getT('Consórcios a contemplar');
  const servicosInv = getT('Serviços');
  const ativos = getT('Ativos');
  const aplicacoes = getT('Aplicações Financeiras');
  const totalInvestimentos = round2(consorcios + servicosInv + ativos + aplicacoes);

  const fcl = round2(lucroAntesFcl + totalOutrasEntradas - totalInvestimentos);

  const dividendosTotal = getT('Distribuição de Dividendos');
  const dividendosConsiderados = isConsolidado ? dividendosTotal : 0;
  const intermediacaoSaidas = getT('Intermediação de Negócios');
  const mutuoSaidas = getT('Mútuo - Saídas');
  const totalRetiradas = round2(dividendosConsiderados + intermediacaoSaidas + mutuoSaidas);
  const fclAposRetiradas = round2(fcl - totalRetiradas);

  const margemLucro = totalEntradas !== 0 ? round2((lucroAntesFcl / totalEntradas) * 100) : 0;
  const margemFcl = totalEntradas !== 0 ? round2((fcl / totalEntradas) * 100) : 0;

  const mensalEntradas = sumBucketMonthly(['Receita Bruta de Vendas', 'Receitas Indiretas']);
  const mensalImpostos = sumBucketMonthly(['Impostos', 'Provisão IRPJ e CSSL Trimestral']);
  const mensalCustos = sumBucketMonthly([
    'Credenciado Operacional',
    'Terceirização de Mão de Obra',
    'CLTs',
    'Custo dos Serviços Prestados',
    'Deduções de Receita',
    'Preventiva - B2G',
    'Corretiva - B2G',
    'Outros Custos',
  ]);
  const mensalDespesas = excludeSharedExpenses
    ? mapMonthly(() => 0)
    : sumBucketMonthly([
        'Credenciado Administrativo',
        'Adiantamentos - Parcelados',
        'Credenciado TI',
        'Despesas Administrativas',
        'Despesas de Vendas e Marketing',
        'Despesas Financeiras',
        'Outros Tributos',
        'Despesas Eventuais',
        'Despesas Variáveis',
      ]);
  const mensalLucro = mapMonthly(
    (p) => (mensalEntradas[p] || 0) - (mensalImpostos[p] || 0) - (mensalCustos[p] || 0) - (mensalDespesas[p] || 0)
  );
  const mensalOutrasEntradas = sumBucketMonthly([
    'Outras Receitas',
    'Receitas Financeiras',
    'Honorários',
    'Juros e Devoluções',
    'Recuperação de Despesas Variáveis',
    'Intermediação de Negócios - Receitas',
    'Mútuo - Entradas',
  ]);
  const mensalInvestimentos = sumBucketMonthly([
    'Consórcios a contemplar',
    'Serviços',
    'Ativos',
    'Aplicações Financeiras',
  ]);
  const mensalFcl = mapMonthly(
    (p) => (mensalLucro[p] || 0) + (mensalOutrasEntradas[p] || 0) - (mensalInvestimentos[p] || 0)
  );
  const mensalRetiradas = mapMonthly(
    (p) =>
      (isConsolidado ? getM('Distribuição de Dividendos', p) : 0) +
      getM('Intermediação de Negócios', p) +
      getM('Mútuo - Saídas', p)
  );
  const mensalFclAposRetiradas = mapMonthly((p) => (mensalFcl[p] || 0) - (mensalRetiradas[p] || 0));
  const mensalMargemLucro = mapMonthly((p) =>
    mensalEntradas[p] ? ((mensalLucro[p] || 0) / mensalEntradas[p]) * 100 : 0
  );
  const mensalMargemFcl = mapMonthly((p) =>
    mensalEntradas[p] ? ((mensalFcl[p] || 0) / mensalEntradas[p]) * 100 : 0
  );

  const mkLinha = (
    titulo: string,
    secao: DreGerencialLinha['secao'],
    tipo: DreGerencialLinha['tipo'],
    total: number,
    mensalMap: Record<string, number>,
    sinalDisplay: 1 | -1 | 0,
    drillBucket?: string,
    nota?: string
  ): DreGerencialLinha => ({
    key: titulo,
    titulo,
    secao,
    tipo,
    total: round2(total),
    mensal: mensalMap,
    sinalDisplay,
    drillBucket,
    nota,
  });

  const linhas: DreGerencialLinha[] = [
    mkLinha('Receita Bruta de Vendas', 'ENTRADAS_OPERACIONAIS', 'linha', receitaBruta, sumBucketMonthly(['Receita Bruta de Vendas']), 1, 'Receita Bruta de Vendas'),
    mkLinha('Receitas Indiretas', 'ENTRADAS_OPERACIONAIS', 'linha', receitasIndiretas, sumBucketMonthly(['Receitas Indiretas']), 1, 'Receitas Indiretas'),
    mkLinha('Total Entradas Operacionais', 'ENTRADAS_OPERACIONAIS', 'subtotal', totalEntradas, mensalEntradas, 1),

    mkLinha('Impostos', 'IMPOSTOS', 'linha', impostos, sumBucketMonthly(['Impostos']), -1, 'Impostos'),
    mkLinha('Provisão IRPJ e CSSL Trimestral', 'IMPOSTOS', 'linha', provisaoIrpj, sumBucketMonthly(['Provisão IRPJ e CSSL Trimestral']), -1, 'Provisão IRPJ e CSSL Trimestral'),
    mkLinha('Total de Impostos', 'IMPOSTOS', 'subtotal', totalImpostos, mensalImpostos, -1),

    mkLinha('Credenciado Operacional', 'CUSTOS_OPERACIONAIS', 'linha', credOp, sumBucketMonthly(['Credenciado Operacional']), -1, 'Credenciado Operacional'),
    mkLinha('Terceirização de Mão de Obra', 'CUSTOS_OPERACIONAIS', 'linha', tercMo, sumBucketMonthly(['Terceirização de Mão de Obra']), -1, 'Terceirização de Mão de Obra'),
    mkLinha('CLTs', 'CUSTOS_OPERACIONAIS', 'linha', clts, sumBucketMonthly(['CLTs']), -1, 'CLTs'),
    mkLinha('Custo dos Serviços Prestados', 'CUSTOS_OPERACIONAIS', 'linha', csp, sumBucketMonthly(['Custo dos Serviços Prestados']), -1, 'Custo dos Serviços Prestados'),
    mkLinha('Deduções de Receita', 'CUSTOS_OPERACIONAIS', 'linha', deducoesRec, sumBucketMonthly(['Deduções de Receita']), -1, 'Deduções de Receita'),
    mkLinha('Preventiva - B2G', 'CUSTOS_OPERACIONAIS', 'linha', preventivaB2g, sumBucketMonthly(['Preventiva - B2G']), -1, 'Preventiva - B2G'),
    mkLinha('Corretiva - B2G', 'CUSTOS_OPERACIONAIS', 'linha', corretivaB2g, sumBucketMonthly(['Corretiva - B2G']), -1, 'Corretiva - B2G'),
    mkLinha('Outros Custos', 'CUSTOS_OPERACIONAIS', 'linha', outrosCustos, sumBucketMonthly(['Outros Custos']), -1, 'Outros Custos'),
    mkLinha('Total Custos Operacionais', 'CUSTOS_OPERACIONAIS', 'subtotal', totalCustos, mensalCustos, -1),

    mkLinha('Credenciado Administrativo', 'DESPESAS_RATEADAS', 'linha', credAdm, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Credenciado Administrativo']), -1, 'Credenciado Administrativo'),
    mkLinha('Adiantamentos - Parcelados', 'DESPESAS_RATEADAS', 'linha', adiantParcelados, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Adiantamentos - Parcelados']), -1, 'Adiantamentos - Parcelados'),
    mkLinha('Credenciado TI', 'DESPESAS_RATEADAS', 'linha', credTi, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Credenciado TI']), -1, 'Credenciado TI'),
    mkLinha('Despesas Administrativas', 'DESPESAS_RATEADAS', 'linha', despAdm, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Despesas Administrativas']), -1, 'Despesas Administrativas'),
    mkLinha('Despesas de Vendas e Marketing', 'DESPESAS_RATEADAS', 'linha', despVendas, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Despesas de Vendas e Marketing']), -1, 'Despesas de Vendas e Marketing'),
    mkLinha('Despesas Financeiras', 'DESPESAS_RATEADAS', 'linha', despFin, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Despesas Financeiras']), -1, 'Despesas Financeiras'),
    mkLinha('Outros Tributos', 'DESPESAS_RATEADAS', 'linha', outrosTrib, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Outros Tributos']), -1, 'Outros Tributos'),
    mkLinha('Despesas Eventuais', 'DESPESAS_RATEADAS', 'linha', despEventuais, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Despesas Eventuais']), -1, 'Despesas Eventuais'),
    mkLinha('Despesas Variáveis', 'DESPESAS_RATEADAS', 'linha', despVariaveis, excludeSharedExpenses ? mapMonthly(() => 0) : sumBucketMonthly(['Despesas Variáveis']), -1, 'Despesas Variáveis'),
    mkLinha('Total Despesas Rateadas', 'DESPESAS_RATEADAS', 'subtotal', totalDespesas, mensalDespesas, -1),

    mkLinha('Lucro antes do FCL', 'RESULTADO', 'subtotal', lucroAntesFcl, mensalLucro, 0),

    mkLinha('Outras Receitas', 'OUTRAS_ENTRADAS', 'linha', outrasReceitas, sumBucketMonthly(['Outras Receitas']), 1, 'Outras Receitas'),
    mkLinha('Receitas Financeiras', 'OUTRAS_ENTRADAS', 'linha', recFinanceiras, sumBucketMonthly(['Receitas Financeiras']), 1, 'Receitas Financeiras'),
    mkLinha('Honorários', 'OUTRAS_ENTRADAS', 'linha', honorarios, sumBucketMonthly(['Honorários']), 1, 'Honorários'),
    mkLinha('Juros e Devoluções', 'OUTRAS_ENTRADAS', 'linha', jurosDevolucoes, sumBucketMonthly(['Juros e Devoluções']), 1, 'Juros e Devoluções'),
    mkLinha('Recuperação de Despesas Variáveis', 'OUTRAS_ENTRADAS', 'linha', recupDespVar, sumBucketMonthly(['Recuperação de Despesas Variáveis']), 1, 'Recuperação de Despesas Variáveis'),
    mkLinha('Intermediação de Negócios - Receitas', 'OUTRAS_ENTRADAS', 'linha', intermediacaoReceitas, sumBucketMonthly(['Intermediação de Negócios - Receitas']), 1, 'Intermediação de Negócios - Receitas', 'Não operacional (entra somente no FCL)'),
    mkLinha('Mútuo - Entradas', 'OUTRAS_ENTRADAS', 'linha', mutuoEntradas, sumBucketMonthly(['Mútuo - Entradas']), 1, 'Mútuo - Entradas', 'Não operacional (entra somente no FCL)'),
    mkLinha('Outras Entradas', 'OUTRAS_ENTRADAS', 'subtotal', totalOutrasEntradas, mensalOutrasEntradas, 1),

    mkLinha('Consórcios a contemplar', 'INVESTIMENTOS', 'linha', consorcios, sumBucketMonthly(['Consórcios a contemplar']), -1, 'Consórcios a contemplar'),
    mkLinha('Serviços', 'INVESTIMENTOS', 'linha', servicosInv, sumBucketMonthly(['Serviços']), -1, 'Serviços'),
    mkLinha('Ativos', 'INVESTIMENTOS', 'linha', ativos, sumBucketMonthly(['Ativos']), -1, 'Ativos'),
    mkLinha('Aplicações Financeiras', 'INVESTIMENTOS', 'linha', aplicacoes, sumBucketMonthly(['Aplicações Financeiras']), -1, 'Aplicações Financeiras'),
    mkLinha('Total Investimentos', 'INVESTIMENTOS', 'subtotal', totalInvestimentos, mensalInvestimentos, -1),

    mkLinha('Fluxo de Caixa Livre FCL', 'FCL', 'subtotal', fcl, mensalFcl, 0),
    mkLinha('Margem s/ Receita', 'FCL', 'indicador', margemLucro, mensalMargemLucro, 0),
    mkLinha('FCL s/ Receita', 'FCL', 'indicador', margemFcl, mensalMargemFcl, 0),

    mkLinha(
      'Distribuição de Dividendos',
      'ABAIXO_LINHA_RETIRADAS',
      'linha',
      dividendosTotal,
      sumBucketMonthly(['Distribuição de Dividendos']),
      -1,
      'Distribuição de Dividendos',
      isConsolidado
        ? 'Abaixo da linha • Abatido no FCL após Retiradas (Consolidado)'
        : 'Abaixo da linha • Visível no consolidado; não abatido na visão individual'
    ),
    mkLinha('Intermediação de Negócios', 'ABAIXO_LINHA_RETIRADAS', 'linha', intermediacaoSaidas, sumBucketMonthly(['Intermediação de Negócios']), -1, 'Intermediação de Negócios', 'Abaixo da linha • Abatido no FCL após Retiradas'),
    mkLinha('Mútuo - Saídas', 'ABAIXO_LINHA_RETIRADAS', 'linha', mutuoSaidas, sumBucketMonthly(['Mútuo - Saídas']), -1, 'Mútuo - Saídas', 'Abaixo da linha • Abatido no FCL após Retiradas'),
    mkLinha('Total Retiradas dos Sócios', 'ABAIXO_LINHA_RETIRADAS', 'subtotal', totalRetiradas, mensalRetiradas, -1),
    mkLinha('FCL após Retiradas dos Sócios', 'ABAIXO_LINHA_RETIRADAS', 'subtotal', fclAposRetiradas, mensalFclAposRetiradas, 0),
  ];

  const totais: Record<string, number> = {};
  const mensal: Record<string, Record<string, number>> = {};
  for (const l of linhas) {
    totais[l.key] = l.total;
    mensal[l.key] = l.mensal;
  }

  const fclBreakdown: DreFclBreakdown = {
    lucroAntesFcl,
    outrasEntradasOperacionais,
    intermediacaoReceitas,
    mutuoEntradas,
    totalOutrasEntradas,
    totalInvestimentos,
    fcl,
    dividendosTotal,
    dividendosConsiderados,
    intermediacaoSaidas,
    mutuoSaidas,
    totalRetiradas,
    fclAposRetiradas,
  };

  return {
    linhas,
    totais,
    mensal,
    periodos,
    isConsolidado,
    excludeSharedExpenses,
    fclBreakdown,
  };
}
