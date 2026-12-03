const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadDreStudioModules() {
  const baseDir = path.resolve(__dirname, '../src/services/dre-studio');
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
      throw new Error(`Unexpected require in dre-studio parity test: ${reqPath}`);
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

  return cache['./index'];
}

const ds = loadDreStudioModules();

function approxEqual(actual, expected, tol = 0.01, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ? `${msg}: ` : ''}expected ${expected}, got ${actual}`
  );
}

console.log('Running dre-studio-parity unit tests...');

// 1. Paridade exata (<= R$ 1,00 -> CONFERIDO)
{
  const studioOmie = [
    {
      id: 'p1',
      empresa_id: 'conectius',
      empresa_nome: 'Conectius',
      omie_id: 1,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 16022.65,
      valor_alocado: 16022.65,
      sinal: 1,
      data_registro: '2026-07-10',
      categoria_nome: 'Clientes - Serviços',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'p2',
      empresa_id: 'conectius',
      empresa_nome: 'Conectius',
      omie_id: 2,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 9154.03,
      valor_alocado: 9154.03,
      sinal: -1,
      data_registro: '2026-07-15',
      categoria_nome: 'Despesas Administrativas',
      conta_dre: 'Despesas Administrativas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia', valueMode: 'bruto' });
  const snap = [
    {
      Empresa: 'Conectius',
      ContaDRE: 'Receita Bruta de Vendas',
      Categoria: 'Clientes - Serviços',
      'Jul/26': 16022.65,
    },
    {
      Empresa: 'Conectius',
      ContaDRE: 'Despesas Administrativas',
      Categoria: 'Despesas Administrativas',
      'Jul/26': '9154,03',
    },
  ];

  const res = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['Conectius'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: '2026-10-21T20:01:34Z',
    conciliacaoPctValor: 100,
    regime: 'competencia',
  });

  assert.strictEqual(res.status, 'CONFERIDO');
  assert.strictEqual(res.snapshotId, 35);
  assert.strictEqual(JSON.stringify(res.periodosComuns), JSON.stringify(['Jul/26']));
  assert.ok(res.linhas.every((l) => l.dentroTolerancia));
  approxEqual(res.resumoDivergencia.receitaAbs, 0);
  approxEqual(res.resumoDivergencia.lucroAbs, 0);
  console.log('1. Paridade exata CONFERIDO (0,00 diff): OK');
}

// 2. CMC no snapshot ignorado e contabilizado em cmcIgnoradoSnapshot
{
  const studioOmie = [
    {
      id: 'c1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 10,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 50000,
      valor_alocado: 50000,
      sinal: 1,
      data_registro: '2026-09-05',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snap = [
    { Empresa: 'MarBR', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Set/26': 50000 },
    { Empresa: 'MarBR', ContaDRE: 'Custo Médio (CMC) das Vendas', Categoria: 'Custo Médio (CMC) das Vendas', 'Set/26': 55000 },
  ];
  const res = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: [],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  assert.strictEqual(res.status, 'CONFERIDO');
  approxEqual(res.cmcIgnoradoSnapshot, 55000);
  const custosLine = res.linhas.find((l) => l.key === 'Total Custos Operacionais');
  approxEqual(custosLine.legacyVal, 0);
  console.log('2. CMC ignorado no snapshot CSV: OK');
}

// 3. Dividendos consistente entre consolidado vs individual nos dois lados
{
  const studioOmie = [
    {
      id: 'd1',
      empresa_id: '8w7t3s0f',
      empresa_nome: 'DZM',
      omie_id: 21,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 80000,
      valor_alocado: 80000,
      sinal: 1,
      data_registro: '2026-09-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'd2',
      empresa_id: '8w7t3s0f',
      empresa_nome: 'DZM',
      omie_id: 22,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 40000,
      valor_alocado: 40000,
      sinal: -1,
      data_registro: '2026-09-12',
      categoria_codigo: '2.03.93',
      categoria_nome: 'Distribuição de Dividendos',
      conta_dre: null,
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snap = [
    { Empresa: 'DZM', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Set/26': 80000 },
    { Empresa: 'DZM', ContaDRE: 'Distribuição Lucro', Categoria: 'Distribuição de Dividendos', 'Set/26': 40000 },
  ];

  const consRes = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: [],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  const indivRes = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['DZM'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });

  approxEqual(consRes.linhas.find((l) => l.key === 'FCL após Retiradas dos Sócios').studioVal, 40000);
  approxEqual(consRes.linhas.find((l) => l.key === 'FCL após Retiradas dos Sócios').legacyVal, 40000);
  approxEqual(indivRes.linhas.find((l) => l.key === 'FCL após Retiradas dos Sócios').studioVal, 80000);
  approxEqual(indivRes.linhas.find((l) => l.key === 'FCL após Retiradas dos Sócios').legacyVal, 80000);
  assert.strictEqual(consRes.status, 'CONFERIDO');
  assert.strictEqual(indivRes.status, 'CONFERIDO');
  console.log('3. Regra de Dividendos (Consolidado vs Individual) consistente na paridade: OK');
}

// 4. Toggle excludeSharedExpenses consistente em ambos os lados
{
  const studioOmie = [
    {
      id: 'e1',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 31,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 30000,
      valor_alocado: 30000,
      sinal: 1,
      data_registro: '2026-08-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'e2',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 32,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 7000,
      valor_alocado: 7000,
      sinal: -1,
      data_registro: '2026-08-12',
      categoria_nome: 'Despesas Administrativas',
      conta_dre: 'Despesas Administrativas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snap = [
    { Empresa: 'G2', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Ago/26': 30000 },
    { Empresa: 'G2', ContaDRE: 'Despesas Administrativas', Categoria: 'Despesas Administrativas', 'Ago/26': 7000 },
  ];
  const resSemRateio = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['G2'],
    excludeSharedExpenses: true,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  approxEqual(resSemRateio.linhas.find((l) => l.key === 'Total Despesas Rateadas').studioVal, 0);
  approxEqual(resSemRateio.linhas.find((l) => l.key === 'Total Despesas Rateadas').legacyVal, 0);
  approxEqual(resSemRateio.linhas.find((l) => l.key === 'Lucro antes do FCL').studioVal, 30000);
  assert.strictEqual(resSemRateio.status, 'CONFERIDO');
  console.log('4. Toggle excludeSharedExpenses consistente na paridade: OK');
}

// 5. Interseção parcial de meses (Set/26 comum + Out/26 somente Studio)
{
  const studioOmie = [
    {
      id: 'm1',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 41,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 40000,
      valor_alocado: 40000,
      sinal: 1,
      data_registro: '2026-09-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'm2',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 42,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 45000,
      valor_alocado: 45000,
      sinal: 1,
      data_registro: '2026-10-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snap = [
    { Empresa: 'G2', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Set/26': 40000 },
  ];
  const res = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['G2'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  assert.strictEqual(JSON.stringify(res.periodosComuns), JSON.stringify(['Set/26']));
  assert.strictEqual(JSON.stringify(res.periodosSomenteStudio), JSON.stringify(['Out/26']));
  assert.strictEqual(res.status, 'CONFERIDO');
  console.log('5. Interseção parcial + meses exclusivos pós-CSV: OK');
}

// 6. Períodos disjuntos e regime Previsão -> SEM_INTERSECAO
{
  const studioOmie = [
    {
      id: 's1',
      empresa_id: 'g2',
      empresa_nome: 'G2',
      omie_id: 51,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 20000,
      valor_alocado: 20000,
      sinal: 1,
      data_registro: '2026-11-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snap = [
    { Empresa: 'G2', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Set/26': 40000 },
  ];
  const resDisjoint = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['G2'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  assert.strictEqual(resDisjoint.status, 'SEM_INTERSECAO');

  const resPrevisao = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: [],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'previsao',
  });
  assert.strictEqual(resPrevisao.status, 'SEM_INTERSECAO');
  console.log('6. Sem interseção e regime Previsão -> SEM_INTERSECAO: OK');
}

// 7. Detecção de DIVERGENCIA e tolerância a snapshot vazio
{
  const studioOmie = [
    {
      id: 'x1',
      empresa_id: 'conectius',
      empresa_nome: 'Conectius',
      omie_id: 61,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 20000,
      valor_alocado: 20000,
      sinal: 1,
      data_registro: '2026-07-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snapDiv = [
    { Empresa: 'Conectius', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Jul/26': 16000 },
  ];
  const resDiv = ds.compareDreStudioWithSnapshot(ledger, snapDiv, {
    selectedEmpresas: ['Conectius'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  assert.strictEqual(resDiv.status, 'DIVERGENCIA');
  approxEqual(resDiv.resumoDivergencia.receitaAbs, 4000);
  approxEqual(resDiv.resumoDivergencia.receitaPct, 25);

  const resEmptySnap = ds.compareDreStudioWithSnapshot(ledger, [], {
    selectedEmpresas: [],
    excludeSharedExpenses: false,
    snapshotId: null,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  assert.strictEqual(resEmptySnap.status, 'SEM_INTERSECAO');
  console.log('7. Detecção de DIVERGENCIA + snapshot vazio: OK');
}

// 8. Propagação de contexto de recorte ativo no Canvas sem gerar falsa divergência
{
  const studioOmie = [
    {
      id: 'ctx1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 71,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 50000,
      valor_alocado: 50000,
      sinal: 1,
      data_registro: '2026-07-10',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      conta_corrente_nome: 'Banco Inter',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'ctx2',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 72,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 12000,
      valor_alocado: 12000,
      sinal: -1,
      data_registro: '2026-07-12',
      categoria_nome: 'Despesas Administrativas',
      conta_dre: 'Despesas Administrativas',
      conta_corrente_nome: 'Flash - Prestadores',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const snap = [
    { Empresa: 'Mar Brasil', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Jul/26': 50000 },
    { Empresa: 'Mar Brasil', ContaDRE: 'Despesas Administrativas', Categoria: 'Despesas Administrativas', 'Jul/26': 12000 },
  ];

  const resWithSliceContext = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['Mar Brasil'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: '2026-10-01T12:00:00Z',
    regime: 'competencia',
    canvasFilterLabels: ['Conta Bancária: Flash - Prestadores'],
  });

  assert.strictEqual(resWithSliceContext.status, 'CONFERIDO');
  assert.strictEqual(resWithSliceContext.canvasHasExtraFilters, true);
  assert.strictEqual(
    JSON.stringify(resWithSliceContext.canvasFilterLabels),
    JSON.stringify(['Conta Bancária: Flash - Prestadores'])
  );

  const resWithoutSlice = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['Mar Brasil'],
    excludeSharedExpenses: false,
    snapshotId: 35,
    snapshotCreatedAt: '2026-10-01T12:00:00Z',
    regime: 'competencia',
  });
  assert.strictEqual(resWithoutSlice.canvasHasExtraFilters, false);
  assert.strictEqual(JSON.stringify(resWithoutSlice.canvasFilterLabels), JSON.stringify([]));
  console.log('8. Contexto de recorte ativo no Canvas + paridade na base comparável: OK');
}

// 9. "Adiantamentos - Parcelados" em Despesas Rateadas (fora de CLTs/Pessoal) com paridade exata
{
  const clsRes = ds.classifyLancamento({
    origem: 'OMIE',
    empresa: 'MarBR',
    categoria: 'Adiantamentos - Parcelados',
    contaDre: 'Despesas com Pessoal',
    valor: 7350,
  });
  assert.strictEqual(clsRes.dreBucket, 'Adiantamentos - Parcelados');
  assert.strictEqual(clsRes.classe, 'OPERACIONAL');

  const studioOmie = [
    {
      id: 'ap1',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 901,
      tipo_registro: 'RECEBER',
      status: 'RECEBIDO',
      valor_alocado_bruto: 100000,
      valor_alocado: 100000,
      sinal: 1,
      data_registro: '2026-10-05',
      categoria_nome: 'Receita Bruta de Vendas',
      conta_dre: 'Receita Bruta de Vendas',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'ap2',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 902,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 7350,
      valor_alocado: 7350,
      sinal: -1,
      data_registro: '2026-10-10',
      categoria_codigo: '2.03.79',
      categoria_nome: 'Adiantamentos - Parcelados',
      conta_dre: 'Despesas com Pessoal',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'ap3',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 903,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 1769.34,
      valor_alocado: 1769.34,
      sinal: -1,
      data_registro: '2026-10-12',
      categoria_codigo: '2.03.02',
      categoria_nome: 'Adiantamento Salarial',
      conta_dre: 'Despesas com Pessoal',
      nao_exibir_dre: false,
      conciliado: true,
    },
    {
      id: 'ap4',
      empresa_id: '8w7sxfya',
      empresa_nome: 'Mar Brasil',
      omie_id: 904,
      tipo_registro: 'PAGAR',
      status: 'PAGO',
      valor_alocado_bruto: 14025.02,
      valor_alocado: 14025.02,
      sinal: -1,
      data_registro: '2026-10-15',
      categoria_codigo: '2.03.87',
      categoria_nome: 'Adiantamento - Credenciado Administrativo',
      conta_dre: 'Despesas com Pessoal',
      nao_exibir_dre: false,
      conciliado: true,
    },
  ];
  const ledger = ds.buildUnifiedLedger([], studioOmie, { regime: 'competencia' });
  const dre = ds.calculateDreGerencial(ledger, { selectedEmpresas: ['MarBR'], excludeSharedExpenses: false });
  const linhaAdiantParc = dre.linhas.find((l) => l.key === 'Adiantamentos - Parcelados');
  assert.ok(linhaAdiantParc, 'Linha Adiantamentos - Parcelados deve existir na DRE Gerencial');
  assert.strictEqual(linhaAdiantParc.secao, 'DESPESAS_RATEADAS');
  approxEqual(dre.totais['Adiantamentos - Parcelados'], 7350);
  approxEqual(dre.totais['Credenciado Administrativo'], 14025.02);
  approxEqual(dre.totais['CLTs'], 1769.34);
  approxEqual(dre.totais['Total Despesas Rateadas'], 21375.02);

  const dreNoShared = ds.calculateDreGerencial(ledger, { selectedEmpresas: ['MarBR'], excludeSharedExpenses: true });
  approxEqual(dreNoShared.totais['Adiantamentos - Parcelados'], 0);
  approxEqual(dreNoShared.totais['Total Despesas Rateadas'], 0);
  approxEqual(dreNoShared.totais['CLTs'], 1769.34);

  const snap = [
    { Empresa: 'MarBR', ContaDRE: 'Receita Bruta de Vendas', Categoria: 'Receita Bruta de Vendas', 'Out/26': 100000 },
    { Empresa: 'MarBR', ContaDRE: 'Despesas com Pessoal', Categoria: 'Adiantamentos - Parcelados', 'Out/26': 7350 },
    { Empresa: 'MarBR', ContaDRE: 'Despesas com Pessoal', Categoria: 'Adiantamento Salarial', 'Out/26': 1769.34 },
    { Empresa: 'MarBR', ContaDRE: 'Despesas com Pessoal', Categoria: 'Adiantamento - Credenciado Administrativo', 'Out/26': 14025.02 },
  ];
  const parityRes = ds.compareDreStudioWithSnapshot(ledger, snap, {
    selectedEmpresas: ['MarBR'],
    excludeSharedExpenses: false,
    snapshotId: 36,
    snapshotCreatedAt: null,
    regime: 'competencia',
  });
  assert.strictEqual(parityRes.status, 'CONFERIDO');
  approxEqual(parityRes.resumoDivergencia.lucroAbs, 0);
  console.log('9. Adiantamentos - Parcelados em Despesas Rateadas (fora de CLTs) + paridade CONFERIDO: OK');
}

console.log('ALL DRE STUDIO PARITY TESTS PASSED (9/9)!');
