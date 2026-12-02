const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadDreStudioModules() {
  const baseDir = path.resolve(__dirname, '../src/services/dre-studio');
  const formattersPath = path.resolve(__dirname, '../src/components/dre-studio/formatters.ts');
  const typesPath = path.resolve(__dirname, '../src/types/dre-studio.ts');

  const filesOrder = [
    { key: '@/types/dre-studio', file: typesPath },
    { key: './cutover.config', file: path.join(baseDir, 'cutover.config.ts') },
    { key: './classificacao', file: path.join(baseDir, 'classificacao.ts') },
    { key: './ledger.service', file: path.join(baseDir, 'ledger.service.ts') },
    { key: './dre-gerencial.engine', file: path.join(baseDir, 'dre-gerencial.engine.ts') },
    { key: './indicadores.engine', file: path.join(baseDir, 'indicadores.engine.ts') },
    { key: './pivot.engine', file: path.join(baseDir, 'pivot.engine.ts') },
    { key: './parity.engine', file: path.join(baseDir, 'parity.engine.ts') },
    { key: './calculator.engine', file: path.join(baseDir, 'calculator.engine.ts') },
    { key: './index', file: path.join(baseDir, 'index.ts') },
    { key: './formatters', file: formattersPath },
  ];

  const cache = {};
  for (const item of filesOrder) {
    const source = fs.readFileSync(item.file, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    });
    const mod = { exports: {} };
    const customRequire = (reqPath) => {
      if (cache[reqPath]) return cache[reqPath];
      throw new Error(`Unexpected require in dre-studio test: ${reqPath}`);
    };
    vm.runInNewContext(transpiled.outputText, {
      module: mod,
      exports: mod.exports,
      require: customRequire,
      Date,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Set,
      Map,
      RegExp,
      Error,
      Promise,
    });
    cache[item.key] = mod.exports;
  }

  return { ...cache['./index'], ...cache['./formatters'] };
}

const ds = loadDreStudioModules();

function approxEqual(actual, expected, tol = 0.01, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ? `${msg}: ` : ''}expected ${expected}, got ${actual}`
  );
}

console.log('Running dre-studio-engine unit tests...');

// 1. Caso padrão (DRE Gerencial completo: Receita -> Lucro -> FCL -> FCL pós-Retiradas)
{
  const omieRows = [
    {
      id: '1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 1001,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 100000,
      valor_alocado: 92000,
      valor_pago: 92000,
      valor_documento: 100000,
      sinal: 1,
      data_registro: '2026-07-10',
      data_pagamento: '2026-07-20',
      data_vencimento: '2026-07-18',
      categoria_codigo: '1.01.02',
      categoria_nome: 'Clientes - Serviços B2G',
      codigo_dre: '1.01.01',
      conta_dre: 'Receita Bruta de Vendas',
      sinal_dre: '+',
      nao_exibir_dre: false,
      conciliado: true,
      situacao_extrato: 'Conciliado',
      cliente_fornecedor: 'Prefeitura A',
      conta_corrente_nome: 'Bradesco',
    },
    {
      id: '2',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 1002,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 8000,
      valor_alocado: 8000,
      valor_pago: 8000,
      valor_documento: 8000,
      sinal: -1,
      data_registro: '2026-07-11',
      data_pagamento: '2026-07-20',
      data_vencimento: '2026-07-22',
      categoria_codigo: '2.06.01',
      categoria_nome: 'Impostos',
      codigo_dre: '1.01.02',
      conta_dre: 'Impostos',
      sinal_dre: '-',
      nao_exibir_dre: false,
      conciliado: true,
      situacao_extrato: 'Conciliado',
      cliente_fornecedor: 'Receita Federal',
      conta_corrente_nome: 'Bradesco',
    },
    {
      id: '3',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 1003,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 32000,
      valor_alocado: 32000,
      valor_pago: 32000,
      valor_documento: 32000,
      sinal: -1,
      data_registro: '2026-07-12',
      data_pagamento: '2026-07-22',
      data_vencimento: '2026-07-22',
      categoria_codigo: '2.01.01',
      categoria_nome: 'Credenciado Operacional',
      codigo_dre: '1.21.02',
      conta_dre: 'Custo dos Serviços Prestados',
      sinal_dre: '-',
      nao_exibir_dre: false,
      conciliado: true,
      situacao_extrato: 'Conciliado',
      cliente_fornecedor: 'Credenciado X',
      conta_corrente_nome: 'Bradesco',
    },
    {
      id: '4',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 1004,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 10000,
      valor_alocado: 10000,
      valor_pago: 10000,
      valor_documento: 10000,
      sinal: -1,
      data_registro: '2026-07-15',
      data_pagamento: '2026-07-25',
      data_vencimento: '2026-07-20',
      categoria_codigo: '2.04.01',
      categoria_nome: 'Despesas Administrativas',
      codigo_dre: '2.11.02',
      conta_dre: 'Despesas Administrativas',
      sinal_dre: '-',
      nao_exibir_dre: false,
      conciliado: false,
      situacao_extrato: 'Não conciliado',
      cliente_fornecedor: 'Escritório Y',
      conta_corrente_nome: 'Bradesco',
    },
    {
      id: '5',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 1005,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 5000,
      valor_alocado: 5000,
      valor_pago: 5000,
      valor_documento: 5000,
      sinal: 1,
      data_registro: '2026-07-16',
      data_pagamento: '2026-07-16',
      categoria_codigo: '1.04.99',
      categoria_nome: 'Mútuo - Entradas',
      codigo_dre: '1.11.01',
      conta_dre: 'Outras Receitas',
      sinal_dre: '+',
      nao_exibir_dre: false,
      conciliado: true,
      situacao_extrato: 'Conciliado',
      cliente_fornecedor: 'DZM',
      conta_corrente_nome: 'Bradesco',
    },
    {
      id: '6',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 1006,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 4000,
      valor_alocado: 4000,
      valor_pago: 4000,
      valor_documento: 4000,
      sinal: -1,
      data_registro: '2026-07-18',
      data_pagamento: '2026-07-18',
      categoria_codigo: '2.10.94',
      categoria_nome: 'Consórcios - contemplados',
      codigo_dre: '3.01.01',
      conta_dre: 'Ativos',
      sinal_dre: '-',
      nao_exibir_dre: false,
      conciliado: true,
      situacao_extrato: 'Conciliado',
      cliente_fornecedor: 'Banco Z',
      conta_corrente_nome: 'Bradesco',
    },
  ];

  const ledger = ds.buildUnifiedLedger([], omieRows, { regime: 'competencia', valueMode: 'bruto' });
  const dre = ds.calculateDreGerencial(ledger, { selectedEmpresas: [] });
  approxEqual(dre.totais['Total Entradas Operacionais'], 100000);
  approxEqual(dre.totais['Total de Impostos'], 8000);
  approxEqual(dre.totais['Total Custos Operacionais'], 32000);
  approxEqual(dre.totais['Total Despesas Rateadas'], 10000);
  approxEqual(dre.totais['Lucro antes do FCL'], 50000);
  approxEqual(dre.totais['Outras Entradas'], 5000);
  approxEqual(dre.totais['Total Investimentos'], 4000);
  approxEqual(dre.totais['Fluxo de Caixa Livre FCL'], 51000);
  approxEqual(dre.totais['FCL após Retiradas dos Sócios'], 51000);
  approxEqual(dre.totais['Margem s/ Receita'], 50);
  approxEqual(dre.totais['FCL s/ Receita'], 51);
  console.log('1. Caso padrão (DRE Gerencial completo + FCL): OK');
}

// 2. Caso vazio
{
  const ledger = ds.buildUnifiedLedger([], [], { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger);
  const ind = ds.calculateIndicadores(ledger, dre);
  const conc = ds.calculateConciliacaoResumo(ledger);
  assert.strictEqual(ledger.length, 0);
  assert.strictEqual(dre.totais['Total Entradas Operacionais'], 0);
  assert.strictEqual(dre.totais['Fluxo de Caixa Livre FCL'], 0);
  assert.strictEqual(conc.totalElegiveis, 0);
  assert.strictEqual(conc.pctValor, 0);
  assert.ok(ind.every((item) => item.valor === null || Number.isFinite(item.valor)));
  console.log('2. Caso vazio sem NaN: OK');
}

// 3. Caso com valores zerados (sem divisão por zero)
{
  const manualZero = [
    { id: 'z1', empresa: 'Mar Brasil', conta_dre: 'Receita Bruta de Vendas', categoria: 'Receita Bruta de Vendas', periodo: 'Jan/25', valor: 0 },
    { id: 'z2', empresa: 'Mar Brasil', conta_dre: 'Despesas Administrativas', categoria: 'Despesas Administrativas', periodo: 'Jan/25', valor: 0 },
  ];
  const ledger = ds.buildUnifiedLedger(manualZero, [], { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger);
  const ind = ds.calculateIndicadores(ledger, dre);
  assert.strictEqual(dre.totais['Margem s/ Receita'], 0);
  assert.strictEqual(dre.totais['FCL s/ Receita'], 0);
  assert.strictEqual(ind.find((i) => i.id === 'margem_receita').valor, null);
  console.log('3. Caso com valores zerados: OK');
}

// 4. Caso com valores negativos / estornos / prejuízo
{
  const omieNeg = [
    {
      id: 'n1',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 2001,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 20000,
      valor_alocado: 20000,
      valor_pago: 20000,
      valor_documento: 20000,
      sinal: 1,
      data_registro: '2026-07-05',
      data_pagamento: '2026-07-10',
      categoria_codigo: '1.01.02',
      categoria_nome: 'Clientes - Serviços',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'n2',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 2002,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 35000,
      valor_alocado: 35000,
      valor_pago: 35000,
      valor_documento: 35000,
      sinal: -1,
      data_registro: '2026-07-10',
      data_pagamento: '2026-07-12',
      categoria_codigo: '2.04.01',
      categoria_nome: 'Despesas Administrativas',
      conta_dre: 'Despesas Administrativas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], omieNeg, { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger);
  approxEqual(dre.totais['Lucro antes do FCL'], -15000);
  approxEqual(dre.totais['Margem s/ Receita'], -75);
  console.log('4. Valores negativos e margem negativa: OK');
}

// 5 & 6. Percentuais, MoM e ordenação cronológica multi-período (Dez/25 -> Jan/26 -> Fev/26)
{
  const omieMulti = [
    {
      id: 'm1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 3001,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 50000,
      valor_alocado: 50000,
      sinal: 1,
      data_registro: '2025-12-10',
      categoria_nome: 'Clientes - Serviços B2G',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'm2',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 3002,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 80000,
      valor_alocado: 80000,
      sinal: 1,
      data_registro: '2026-01-10',
      categoria_nome: 'Clientes - Serviços B2G',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'm3',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 3003,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 100000,
      valor_alocado: 100000,
      sinal: 1,
      data_registro: '2026-02-10',
      categoria_nome: 'Clientes - Serviços B2G',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], omieMulti, { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger);
  assert.strictEqual(JSON.stringify(dre.periodos), JSON.stringify(['Dez/25', 'Jan/26', 'Fev/26']));
  const ind = ds.calculateIndicadores(ledger, dre);
  const mom = ind.find((i) => i.id === 'variacao_mom_receita');
  approxEqual(mom.variacaoAbs, 20000, 0.01, 'MoM abs');
  approxEqual(mom.variacaoPct, 25, 0.01, 'MoM pct');
  console.log('5 & 6. Múltiplos períodos, ordem cronológica e variação MoM: OK');
}

// 7. Regra FCL: Dividendos só no Consolidado; Mútuo-Saídas e Intermediação nunca entram no Lucro antes do FCL
{
  const rowsFcl = [
    {
      id: 'f1',
      empresa_id: '8w7t3s0f',
      empresa_nome: 'DZM',
      omie_id: 4001,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 100000,
      valor_alocado: 100000,
      sinal: 1,
      data_registro: '2026-07-05',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'f2',
      empresa_id: '8w7t3s0f',
      empresa_nome: 'DZM',
      omie_id: 4002,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 40000,
      valor_alocado: 40000,
      sinal: -1,
      data_registro: '2026-07-10',
      categoria_codigo: '2.03.93',
      categoria_nome: 'Distribuição de Dividendos',
      conta_dre: null, // Caso real da DZM 2.03.93 com conta_dre null no Omie
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'f3',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 4003,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 12000,
      valor_alocado: 12000,
      sinal: -1,
      data_registro: '2026-07-12',
      categoria_codigo: '2.08.98',
      categoria_nome: 'Intermediação de Negócios',
      conta_dre: 'Despesas Variáveis',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'f4',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 4004,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 8000,
      valor_alocado: 8000,
      sinal: -1,
      data_registro: '2026-07-15',
      categoria_codigo: '2.10.93',
      categoria_nome: 'Mútuo - Saídas',
      conta_dre: 'Despesas Variáveis',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], rowsFcl, { regime: 'competencia' });

  // Visão Consolidada: Dividendos (40k) + Intermediação (12k) + Mútuo-Saídas (8k) = 60k retiradas
  const dreCons = ds.calculateDreGerencial(ledger, { selectedEmpresas: [] });
  approxEqual(dreCons.totais['Total Despesas Rateadas'], 0, 0.01, 'Intermediação/Mútuo fora de Despesas Rateadas');
  approxEqual(dreCons.totais['Lucro antes do FCL'], 100000);
  approxEqual(dreCons.totais['Fluxo de Caixa Livre FCL'], 100000);
  approxEqual(dreCons.totais['Total Retiradas dos Sócios'], 60000);
  approxEqual(dreCons.totais['FCL após Retiradas dos Sócios'], 40000);

  // Visão Individual (DZM): Dividendos NÃO abatem no FCL pós-retiradas individual
  const dzmOnly = ds.filterUnifiedLedger(ledger, { empresas: ['DZM'] });
  const dreDzm = ds.calculateDreGerencial(dzmOnly, { selectedEmpresas: ['DZM'] });
  approxEqual(dreDzm.totais['Distribuição de Dividendos'], 40000);
  approxEqual(dreDzm.totais['Total Retiradas dos Sócios'], 0);
  approxEqual(dreDzm.totais['FCL após Retiradas dos Sócios'], 100000);
  console.log('7. Card FCL (Dividendos consolidado vs individual + Mútuos/Intermediação): OK');
}

// 8. Inclusão vs Exclusão de Despesas Rateadas
{
  const rowsRateio = [
    {
      id: 'r1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 5001,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 50000,
      valor_alocado: 50000,
      sinal: 1,
      data_registro: '2026-08-01',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'r2',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 5002,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 15000,
      valor_alocado: 15000,
      sinal: -1,
      data_registro: '2026-08-05',
      categoria_nome: 'Credenciado Administrativo',
      conta_dre: 'Despesas Administrativas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], rowsRateio, { regime: 'competencia' });
  const comRateio = ds.calculateDreGerencial(ledger, { excludeSharedExpenses: false });
  const semRateio = ds.calculateDreGerencial(ledger, { excludeSharedExpenses: true });
  approxEqual(comRateio.totais['Total Despesas Rateadas'], 15000);
  approxEqual(comRateio.totais['Lucro antes do FCL'], 35000);
  approxEqual(semRateio.totais['Total Despesas Rateadas'], 0);
  approxEqual(semRateio.totais['Lucro antes do FCL'], 50000);
  console.log('8. Inclusão/Exclusão de Despesas Rateadas: OK');
}

// 9. Virada de data de corte sem soma dupla (Mai/25 -> Jun/25 MarBR; Jun/26 -> Jul/26 Conectius; Ybox 100% manual)
{
  const manualCut = [
    { id: 'c1', empresa: 'Mar Brasil', conta_dre: 'Receita Bruta de Vendas', categoria: 'Receita Bruta de Vendas', periodo: 'Mai/25', valor: 10000 },
    // Se houvesse manual pós-corte para Mar Brasil, DEVE ser ignorado para não somar duas vezes com Omie!
    { id: 'c2', empresa: 'Mar Brasil', conta_dre: 'Receita Bruta de Vendas', categoria: 'Receita Bruta de Vendas', periodo: 'Jun/25', valor: 99999 },
    { id: 'c3', empresa: 'Conectius', conta_dre: 'Receita Bruta de Vendas', categoria: 'Receita Bruta de Vendas', periodo: 'Jun/26', valor: 20000 },
    { id: 'c4', empresa: 'Ybox', conta_dre: 'Receita Bruta de Vendas', categoria: 'Receita Bruta de Vendas', periodo: 'Ago/26', valor: 5000 },
  ];
  const omieCut = [
    // Omie pré-corte da Conectius (Jun/26) deve ser descartado em competência
    {
      id: 'oc1',
      empresa_id: 'conectius',
      empresa_nome: 'Conectius',
      omie_id: 6001,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 88888,
      valor_alocado: 88888,
      sinal: 1,
      data_registro: '2026-06-30',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'oc2',
      empresa_id: 'conectius',
      empresa_nome: 'Conectius',
      omie_id: 6002,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 16000,
      valor_alocado: 16000,
      sinal: 1,
      data_registro: '2026-07-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'om1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 6003,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 30000,
      valor_alocado: 30000,
      sinal: 1,
      data_registro: '2025-06-05',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger(manualCut, omieCut, { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger);
  // Esperado: 10k (MarBR Mai/25 manual) + 30k (MarBR Jun/25 Omie) + 20k (Conectius Jun/26 manual) + 16k (Conectius Jul/26 Omie) + 5k (Ybox Ago/26 manual) = 81k
  approxEqual(dre.totais['Receita Bruta de Vendas'], 81000, 0.01, 'Corte exato sem soma dupla');
  assert.strictEqual(ledger.find((r) => r.periodo === 'Mai/25').historicoConsolidado, true);
  assert.strictEqual(ledger.find((r) => r.periodo === 'Jul/26').historicoConsolidado, false);
  console.log('9. Virada de datas de corte sem soma dupla + Histórico consolidado: OK');
}

// 10. Exceção DZM 647 / ALUMAX (operacional em CSP / Divisão de Lucro)
{
  const dzm647 = [
    {
      id: 'd647',
      empresa_id: '8w7t3s0f',
      empresa_nome: 'DZM',
      omie_id: 7001,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 25000,
      valor_alocado: 25000,
      sinal: -1,
      data_registro: '2026-08-15',
      departamento_nome: 'DZM - Locação 647',
      projeto_nome: 'Locação 647',
      cliente_fornecedor: 'ALUMAX',
      categoria_codigo: '2.03.93',
      categoria_nome: 'Distribuição de Dividendos',
      conta_dre: null,
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], dzm647, { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger, { selectedEmpresas: [] });
  approxEqual(dre.totais['Custo dos Serviços Prestados'], 25000, 0.01, 'DZM 647 entra em CSP');
  approxEqual(dre.totais['Total Custos Operacionais'], 25000);
  approxEqual(dre.totais['Distribuição de Dividendos'], 0, 0.01, 'DZM 647 não vai para Dividendos');
  console.log('10. Exceção DZM Locação 647 / ALUMAX em CSP: OK');
}

// 11. Exclusão rigorosa de CMC + isolamento por empresa + conciliação real
{
  const mixed = [
    {
      id: 'cmc-manual',
      empresa: 'Mar Brasil',
      conta_dre: 'Custo Médio (CMC) das Vendas',
      categoria: 'Custo Médio (CMC) das Vendas',
      periodo: 'Jan/25',
      valor: 56652.12,
    },
  ];
  const omieIsolated = [
    {
      id: 'cmc-omie',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 8001,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 55000,
      valor_alocado: 55000,
      sinal: -1,
      data_registro: '2026-09-10',
      categoria_nome: 'Custo Médio (CMC) das Vendas',
      conta_dre: 'Custo dos Serviços Prestados',
      nao_exibir_dre: false,
      conciliado: true,
    },
    // Código 2.04.99 na Mar Brasil: Recarga de cartão sem conta_dre -> EXCLUIDO
    {
      id: 'iso-mar',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 8002,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 1500,
      valor_alocado: 1500,
      sinal: -1,
      data_registro: '2026-09-11',
      categoria_codigo: '2.04.99',
      categoria_nome: 'Recarga de cartão corporativo',
      conta_dre: null,
      nao_exibir_dre: false,
      conciliado: true,
    },
    // Mesmo código 2.04.99 na Conectius: Equipamento eletrônico (Ativos) -> MANTIDO
    {
      id: 'iso-con',
      empresa_id: 'conectius',
      empresa_nome: 'Conectius',
      omie_id: 8003,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 3000,
      valor_alocado: 3000,
      valor_pago: 3000,
      sinal: -1,
      data_registro: '2026-09-12',
      data_pagamento: '2026-09-12',
      categoria_codigo: '2.04.99',
      categoria_nome: 'Equipamento eletrônico',
      conta_dre: 'Ativos',
      nao_exibir_dre: false,
      conciliado: false,
      situacao_extrato: 'Não conciliado',
    },
  ];
  const ledger = ds.buildUnifiedLedger(mixed, omieIsolated, { regime: 'competencia' });
  assert.strictEqual(ledger.length, 1);
  assert.strictEqual(ledger[0].empresa, 'Conectius');
  const dre = ds.calculateDreGerencial(ledger);
  approxEqual(dre.totais['Ativos'], 3000);
  approxEqual(dre.totais['Total Custos Operacionais'], 0);
  const conc = ds.calculateConciliacaoResumo(ledger);
  assert.strictEqual(conc.totalElegiveis, 1);
  assert.strictEqual(conc.conciliadosQtd, 0);
  assert.strictEqual(conc.pendentesQtd, 1);
  assert.strictEqual(conc.pctValor, 0);
  console.log('11. CMC ignorado (base fixa e Omie) + isolamento 2.04.99 + conciliação real: OK');
}

// 12. Entradas inválidas / malformadas
{
  const invalidManual = [
    { id: 'bad1', empresa: '', periodo: 'invalido', valor: 'abc' },
    { id: 'bad2', empresa: 'Mar Brasil', periodo: '99/25', valor: Number.NaN },
  ];
  const invalidOmie = [
    {
      id: 'bad3',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 9001,
      tipo_registro: 'PAGAR',
      status: 'CANCELADO',
      valor_alocado_bruto: 500,
      data_registro: '2026-08-01',
      conta_dre: 'Despesas Administrativas',
    },
    {
      id: 'bad4',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 9002,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: Number.NaN,
      valor_alocado: Number.NaN,
      data_registro: 'not-a-date',
      conta_dre: 'Despesas Administrativas',
    },
  ];
  const ledger = ds.buildUnifiedLedger(invalidManual, invalidOmie, { regime: 'competencia' });
  assert.strictEqual(ledger.length, 0);
  const pivot = ds.buildPivotGroups(ledger, 'empresa');
  assert.strictEqual(pivot.length, 0);
  console.log('12. Tolerância a entradas inválidas e cancelados: OK');
}

// 13. Filtros multi-seleção (dimensionFilters) + opções facetadas (buildFacetedDimensionOptions)
{
  const rowsMulti = [
    {
      id: 'df1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 9501,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 10000,
      valor_alocado: 10000,
      sinal: 1,
      data_registro: '2026-07-10',
      categoria_nome: 'Clientes - Serviços B2G',
      conta_dre: 'Receita Bruta de Vendas',
      projeto_nome: 'Projeto Mar A',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'df2',
      empresa_id: '8w7t3s0f',
      empresa_nome: 'DZM',
      omie_id: 9502,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 5000,
      valor_alocado: 5000,
      sinal: 1,
      data_registro: '2026-07-12',
      categoria_nome: 'Locação de Imóvel - Receita',
      conta_dre: 'Receita Bruta de Vendas',
      projeto_nome: 'Projeto DZM B',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'df3',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 9503,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 2000,
      valor_alocado: 2000,
      sinal: -1,
      data_registro: '2026-07-15',
      categoria_nome: 'Despesas Administrativas',
      conta_dre: 'Despesas Administrativas',
      projeto_nome: 'Projeto G2 C',
      nao_exibir_dre: false,
      conciliado: false,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], rowsMulti, { regime: 'competencia' });
  const dimFilters = {
    empresa: ['Mar Brasil', 'DZM'],
    categoria: ['Clientes - Serviços B2G', 'Locação de Imóvel - Receita'],
  };
  const filtered = ds.filterUnifiedLedger(ledger, { dimensionFilters: dimFilters });
  assert.strictEqual(filtered.length, 2);
  const dre = ds.calculateDreGerencial(filtered, { selectedEmpresas: ['Mar Brasil', 'DZM'] });
  approxEqual(dre.totais['Total Entradas Operacionais'], 15000);

  // Opções facetadas: filtrar empresa = ['DZM'] restringe projeto a ['Projeto DZM B'],
  // mas mantém Mar Brasil / G2 visíveis nas opções da própria dimensão empresa
  const facets = ds.buildFacetedDimensionOptions(ledger, { empresa: ['DZM'] });
  assert.strictEqual(facets.empresa.length, 3);
  assert.strictEqual(facets.projeto.length, 1);
  assert.strictEqual(facets.projeto[0].value, 'Projeto DZM B');
  console.log('13. Filtros multi-seleção por dimensão + facetas dinâmicas: OK');
}

// 14. Desambiguação de rótulos no eixo X (ex: Galpão Ribeirópolis - 643 vs 647)
{
  const realCase = [
    'Galpão Ribeirópolis - 643',
    'Galpão Ribeirópolis - 647',
    'Administrativo',
  ];
  const mapReal = ds.buildUniqueAxisLabels(realCase, 22);
  const label643 = mapReal.get('Galpão Ribeirópolis - 643');
  const label647 = mapReal.get('Galpão Ribeirópolis - 647');
  const labelAdm = mapReal.get('Administrativo');

  assert.ok(label643 && label643.includes('643') && label643.length <= 22, `Expected 643 preserved: ${label643}`);
  assert.ok(label647 && label647.includes('647') && label647.length <= 22, `Expected 647 preserved: ${label647}`);
  assert.notStrictEqual(label643, label647);
  assert.strictEqual(labelAdm, 'Administrativo');

  // Divergência no meio de strings longas
  const midDiffA = 'Contrato Prefeitura Municipal Alpha Lote 12';
  const midDiffB = 'Contrato Prefeitura Municipal Beta  Lote 12';
  const mapMid = ds.buildUniqueAxisLabels([midDiffA, midDiffB], 22);
  const outA = mapMid.get(midDiffA);
  const outB = mapMid.get(midDiffB);
  assert.ok(outA && outB && outA !== outB);
  assert.ok(outA.length <= 22 && outB.length <= 22);

  // Caso vazio e rótulos curtos
  const mapEmpty = ds.buildUniqueAxisLabels([]);
  assert.strictEqual(mapEmpty.size, 0);
  const mapShort = ds.buildUniqueAxisLabels(['TI', 'DZM']);
  assert.strictEqual(mapShort.get('TI'), 'TI');
  assert.strictEqual(mapShort.get('DZM'), 'DZM');

  console.log('14. Rótulos únicos no eixo X sem colisão no Tooltip: OK');
}

// 15. Auto-abertura inteligente do Canvas ao selecionar filtros na Biblioteca
{
  assert.strictEqual(ds.getDefaultCanvasDimensionForFilter('contaCorrente', 1), 'categoria');
  assert.strictEqual(ds.getDefaultCanvasDimensionForFilter('contaCorrente', 2), 'contaCorrente');
  assert.strictEqual(ds.getDefaultCanvasDimensionForFilter('empresa', 1), 'contaDre');
  assert.strictEqual(ds.getDefaultCanvasDimensionForFilter('empresa', 3), 'empresa');
  assert.strictEqual(ds.getDefaultCanvasDimensionForFilter('conciliacao', 1), 'contaCorrente');

  assert.strictEqual(ds.shouldPreferBarChartForFilter('contaCorrente'), true);
  assert.strictEqual(ds.shouldPreferBarChartForFilter('projeto'), true);
  assert.strictEqual(ds.shouldPreferBarChartForFilter('empresa'), false);
  assert.strictEqual(ds.shouldPreferBarChartForFilter('contaDre'), false);
  console.log('15. Dimensão e gráfico iniciais ao selecionar filtros no Canvas vazio: OK');
}

// 16. Calculadora Express (entradas, saídas, misto, negativo, vazio e sincronização ao vivo)
{
  // Caso vazio e zerado
  const emptySum = ds.computeExpressCalculator([]);
  assert.strictEqual(emptySum.count, 0);
  assert.strictEqual(emptySum.finalDisplayTotal, 0);

  const zeroSum = ds.computeExpressCalculator([
    { id: 'z1', title: 'Zero', value: 0, type: 'entrada', source: 'dre' },
  ]);
  assert.strictEqual(zeroSum.finalDisplayTotal, 0);

  // Somente saídas acumula valor positivo (total desembolsado)
  const onlySaidas = ds.computeExpressCalculator([
    { id: 'dre-Impostos', title: 'Impostos', value: 1500.5, type: 'saida', source: 'dre' },
    { id: 'dre-CLTs', title: 'CLTs', value: 4200.25, type: 'saida', source: 'dre' },
  ]);
  assert.strictEqual(onlySaidas.isMixed, false);
  approxEqual(onlySaidas.finalDisplayTotal, 5700.75);

  // Somente entradas (incluindo subtotal negativo)
  const negEntrada = ds.computeExpressCalculator([
    { id: 'card-lucro', title: 'Lucro antes do FCL', value: -3200, type: 'entrada', source: 'card' },
  ]);
  approxEqual(negEntrada.finalDisplayTotal, -3200);

  // Misto (Entradas - Saídas) + Soma Absoluta
  const mixed = ds.computeExpressCalculator([
    { id: 'card-receita', title: 'Receita Operacional', value: 10000, type: 'entrada', source: 'card' },
    { id: 'dre-CLTs', title: 'CLTs', value: 3500, type: 'saida', source: 'dre' },
  ]);
  assert.strictEqual(mixed.isMixed, true);
  approxEqual(mixed.totalSumAbs, 13500);
  approxEqual(mixed.runningTotal, 6500);
  approxEqual(mixed.finalDisplayTotal, 6500);

  // getDreLineCalcType
  assert.strictEqual(ds.getDreLineCalcType({ sinalDisplay: 1 }), 'entrada');
  assert.strictEqual(ds.getDreLineCalcType({ sinalDisplay: 0 }), 'entrada');
  assert.strictEqual(ds.getDreLineCalcType({ sinalDisplay: -1 }), 'saida');

  // syncCalcItemsWithLiveData atualiza cards, linhas DRE e linhas Pivot ao vivo
  const fakeDre = {
    linhas: [],
    totais: {
      'Total Entradas Operacionais': 25000,
      'Total de Impostos': 2000,
      'Total Custos Operacionais': 5000,
      'Total Despesas Rateadas': 3000,
      'Lucro antes do FCL': 15000,
      'Fluxo de Caixa Livre FCL': 16000,
      'FCL após Retiradas dos Sócios': 14000,
      CLTs: 4500,
    },
    mensal: {},
    periodos: [],
    isConsolidado: true,
    excludeSharedExpenses: false,
    fclBreakdown: {
      lucroAntesFcl: 15000,
      outrasEntradasOperacionais: 1000,
      intermediacaoReceitas: 0,
      mutuoEntradas: 0,
      totalOutrasEntradas: 1000,
      totalInvestimentos: 0,
      fcl: 16000,
      dividendosTotal: 2000,
      dividendosConsiderados: 2000,
      intermediacaoSaidas: 0,
      mutuoSaidas: 0,
      totalRetiradas: 2000,
      fclAposRetiradas: 14000,
    },
  };
  const fakePivot = [
    {
      dimension: 'projeto',
      key: 'Galpão Ribeirópolis - 643',
      label: 'Galpão Ribeirópolis - 643',
      entradas: 0,
      saidas: 8542.28,
      liquido: -8542.28,
      qtd: 10,
      conciliadosQtd: 10,
      pendentesQtd: 0,
      historicoQtd: 0,
      valorConciliado: 8542.28,
      valorPendente: 0,
      pctConciliado: 100,
      participacaoPct: 50,
      hasHistoricalOnly: false,
    },
  ];
  const initialSelection = [
    { id: 'card-saidas', title: 'Saídas Operacionais', value: 1, type: 'saida', source: 'card' },
    { id: 'dre-CLTs', title: 'CLTs', value: 2, type: 'saida', source: 'dre', syncKey: 'CLTs' },
    {
      id: 'pivot-projeto-Galpão Ribeirópolis - 643',
      title: 'Galpão Ribeirópolis - 643',
      value: 3,
      type: 'saida',
      source: 'pivot',
      syncKey: 'Galpão Ribeirópolis - 643',
      pivotDimension: 'projeto',
    },
  ];
  const synced = ds.syncCalcItemsWithLiveData(initialSelection, fakeDre, fakePivot, 'projeto');
  approxEqual(synced[0].value, 10000);
  approxEqual(synced[1].value, 4500);
  approxEqual(synced[2].value, 8542.28);

  console.log('16. Calculadora Express (motor puro + sincronização ao vivo): OK');
}

// 17. Impostos retidos na emissão da NF (modo Bruto x Caixa) + Média do período DRE
{
  const rowsRetencao = [
    {
      id: 'ret-1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 7900861203,
      tipo_registro: 'RECEBER',
      departamento_nome: 'Depto A (60%)',
      status: 'RECEBIDO',
      valor_documento: 100000,
      valor_pago: 90000,
      valor_alocado_bruto: 60000,
      valor_alocado: 54000,
      sinal: 1,
      data_registro: '2026-08-10',
      data_pagamento: '2026-08-20',
      categoria_nome: 'Clientes - Serviços B2G',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
      impostos_retidos: { ir: 4800, iss: 3000, pis: 0, cofins: 0, csll: 0, inss: 2200, total: 10000 },
    },
    {
      id: 'ret-2',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 7900861203,
      tipo_registro: 'RECEBER',
      departamento_nome: 'Depto B (40%)',
      status: 'RECEBIDO',
      valor_documento: 100000,
      valor_pago: 90000,
      valor_alocado_bruto: 40000,
      valor_alocado: 36000,
      sinal: 1,
      data_registro: '2026-08-10',
      data_pagamento: '2026-08-20',
      categoria_nome: 'Clientes - Serviços B2G',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
      impostos_retidos: { ir: 4800, iss: 3000, pis: 0, cofins: 0, csll: 0, inss: 2200, total: 10000 },
    },
  ];

  // Em Competência + Bruto: receita = 100.000 e Impostos retidos = 10.000 (rateado 6.000 + 4.000) -> Lucro = 90.000
  const ledgerBruto = ds.buildUnifiedLedger([], rowsRetencao, {
    regime: 'competencia',
    valueMode: 'bruto',
  });
  const retRows = ledgerBruto.filter((r) => r.tipoRegistro === 'RETENCAO_NF');
  assert.strictEqual(retRows.length, 2);
  approxEqual(retRows[0].valor, 6000);
  approxEqual(retRows[1].valor, 4000);
  assert.ok(retRows[0].observacao && retRows[0].observacao.includes('IR'));

  const dreBruto = ds.calculateDreGerencial(ledgerBruto, { selectedEmpresas: ['Mar Brasil'] });
  approxEqual(dreBruto.totais['Total Entradas Operacionais'], 100000);
  approxEqual(dreBruto.totais['Total de Impostos'], 10000);
  approxEqual(dreBruto.totais['Lucro antes do FCL'], 90000);
  approxEqual(dreBruto.totais['Fluxo de Caixa Livre FCL'], 90000);

  // Conciliação real ignora RETENCAO_NF para não inflar totalElegiveis/valorElegivel
  const concResumo = ds.calculateConciliacaoResumo(ledgerBruto);
  assert.strictEqual(concResumo.totalElegiveis, 2);
  approxEqual(concResumo.valorElegivel, 90000);

  // Em Caixa + Líquido: valor recebido já é líquido (90.000), logo NÃO gera RETENCAO_NF duplicado
  const ledgerCaixa = ds.buildUnifiedLedger([], rowsRetencao, {
    regime: 'caixa',
    valueMode: 'liquido',
  });
  assert.strictEqual(ledgerCaixa.filter((r) => r.tipoRegistro === 'RETENCAO_NF').length, 0);
  const dreCaixa = ds.calculateDreGerencial(ledgerCaixa, { selectedEmpresas: ['Mar Brasil'] });
  approxEqual(dreCaixa.totais['Total Entradas Operacionais'], 90000);
  approxEqual(dreCaixa.totais['Total de Impostos'], 0);
  approxEqual(dreCaixa.totais['Lucro antes do FCL'], 90000);

  // Helper computeDreLineAverage (monetário, indicador percentual e vazio)
  approxEqual(
    ds.computeDreLineAverage(
      { tipo: 'linha', total: 30000, mensal: { 'Jan/26': 10000, 'Fev/26': 20000 } },
      ['Jan/26', 'Fev/26']
    ),
    15000
  );
  approxEqual(
    ds.computeDreLineAverage(
      { tipo: 'indicador', total: 25, mensal: { 'Jan/26': 20, 'Fev/26': 30 } },
      ['Jan/26', 'Fev/26']
    ),
    25
  );
  assert.strictEqual(
    ds.computeDreLineAverage({ tipo: 'subtotal', total: 5000, mensal: {} }, []),
    0
  );

  console.log('17. Impostos retidos na emissão da NF + média do período DRE: OK');
}

console.log('ALL DRE STUDIO ENGINE TESTS PASSED (17/17)!');
