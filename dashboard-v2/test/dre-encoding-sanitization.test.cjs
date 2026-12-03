const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

/**
 * Carrega e compila dinamicamente src/services/dre.service.ts em memória para
 * validar o código TypeScript real de produção nos testes unitários.
 */
function loadDreServiceModule() {
  const filePath = path.resolve(__dirname, '../src/services/dre.service.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: filePath,
  });

  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = Module._nodeModulePaths(path.dirname(filePath));
  mod._compile(transpiled.outputText, filePath);
  return mod.exports;
}

const dreMod = loadDreServiceModule();
const {
  fixMojibake,
  normalizeEmpresa,
  normalizeDepartamento,
  normalizeProjeto,
  normalizeContaDre,
  normalizeCategoria,
  sanitizeDreRow,
  sanitizeDreFilters,
  DEFAULT_DRE_ESTRUTURA,
  isCmcDreItem,
  buildDreComposicaoData,
  DreService,
} = dreMod;

function loadTsModule(relPath, mocks = {}) {
  const filePath = path.resolve(__dirname, relPath);
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: filePath,
  });

  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = Module._nodeModulePaths(path.dirname(filePath));
  const origRequire = mod.require.bind(mod);
  mod.require = (req) => {
    if (Object.prototype.hasOwnProperty.call(mocks, req)) {
      return mocks[req];
    }
    return origRequire(req);
  };
  mod._compile(transpiled.outputText, filePath);
  return mod.exports;
}

const dateUtilsMod = loadTsModule('../src/lib/date-utils.ts');
const { DreSimulatorEngine } = loadTsModule('../src/services/dre-simulator.engine.ts', {
  '@/lib/date-utils': dateUtilsMod,
  './dre.service': dreMod,
});

const seedHelpers = require('../scripts/seed_clean_snapshot.cjs');

console.log('=== TESTES UNITÁRIOS: SANITIZAÇÃO DE ENCODING & FILTROS DRE ===\n');

// 1. Variantes com Unicode Replacement Character (\uFFFD)
console.log('1. Testando reparo de caracteres \\uFFFD...');
assert.strictEqual(fixMojibake('Alimentação/Refeiç\uFFFD\uFFFDo'), 'Alimentação/Refeição');
assert.strictEqual(fixMojibake('Alimenta\uFFFD\uFFFDão/Refeição'), 'Alimentação/Refeição');
assert.strictEqual(fixMojibake('Alimentação/Refeiç\uFFFDo'), 'Alimentação/Refeição');
assert.strictEqual(fixMojibake('Vale Alimenta\uFFFD\uFFFDão/Refeição'), 'Vale Alimentação/Refeição');
assert.strictEqual(
  fixMojibake('Alimentação/Refeiç\uFFFD\uFFFDo - Com Clientes/Prospects'),
  'Alimentação/Refeição - Com Clientes/Prospects'
);
assert.strictEqual(
  fixMojibake('Licen\uFFFD\uFFFDa de aplicativos e/ou aluguel de softwares - Administrativo'),
  'Licença de aplicativos e/ou aluguel de softwares - Administrativo'
);
assert.strictEqual(
  fixMojibake('Capina El\uFFFD\uFFFDtrica / Mam / Crestani / Zasso'),
  'Capina Elétrica / Mam / Crestani / Zasso'
);
assert.strictEqual(fixMojibake('S\uFFFD\uFFFDo Paulo Crsn Psp 6018/2025'), 'São Paulo Crsn Psp 6018/2025');
console.log('   ✅ Variantes com \\uFFFD reparadas corretamente.');

// 2. Variantes truncadas sem acento (CSVs históricos e snapshots legados)
console.log('\n2. Testando reparo de palavras truncadas sem acento...');
assert.strictEqual(fixMojibake('Custo dos Servios Prestados'), 'Custo dos Serviços Prestados');
assert.strictEqual(fixMojibake('Proviso - IRPJ e CSSL Trimestral'), 'Provisão - IRPJ e CSSL Trimestral');
assert.strictEqual(fixMojibake('Recuperao de Despesas Variveis'), 'Recuperação de Despesas Variáveis');
assert.strictEqual(fixMojibake('Locao Oftalmolgico 14/2021 033/2021'), 'Locação Oftalmológico 14/2021 033/2021');
assert.strictEqual(fixMojibake('Jurdico'), 'Jurídico');
assert.strictEqual(fixMojibake('Juros e devolues'), 'Juros e devoluções');
assert.strictEqual(fixMojibake('Terceirizao de Mo de Obra'), 'Terceirização de Mão de Obra');
assert.strictEqual(fixMojibake('Servios'), 'Serviços');
assert.strictEqual(normalizeDepartamento('DZM - Imveis Guilhermina'), 'Dzm - Imóveis Guilhermina');
assert.strictEqual(normalizeDepartamento('DZM - Terceirizao'), 'Dzm - Terceirização');
assert.strictEqual(normalizeDepartamento('DZM - Ribeirpolis - Galpo 0643'), 'Dzm - Ribeirópolis - Galpão 0643');
assert.strictEqual(normalizeDepartamento('DZM - Terceirizao', false), 'DZM - Terceirização');
console.log('   ✅ Truncamentos históricos reparados em ambos modos de capitalização.');

// 3. Mojibake UTF-8 / Latin-1 / Windows-1252 e proteção contra falsos positivos
console.log('\n3. Testando decodificação mojibake e preservação de palavras válidas...');
assert.strictEqual(fixMojibake('ALUMAX SERVI\u00C3\u0087OS E TRANSPORTE LTDA'), 'ALUMAX SERVIÇOS E TRANSPORTE LTDA');
assert.strictEqual(fixMojibake('ATACAD\u00C3\u0083O'), 'ATACADÃO');
assert.strictEqual(fixMojibake('OXIG\u00C3\u008ANIO LITORAL'), 'OXIGÊNIO LITORAL');
assert.strictEqual(fixMojibake('KOPENHAGEM FOZ DO IGUA\u00C3\u0087U'), 'KOPENHAGEM FOZ DO IGUAÇU');
assert.strictEqual(fixMojibake('Distribuidora de \u00C3\u00A1gua atacado e varejo'), 'Distribuidora de água atacado e varejo');
assert.strictEqual(fixMojibake('J\u00C3\u00BAlio Vieira'), 'Júlio Vieira');
assert.strictEqual(fixMojibake('Verde Mundo Caf\u00C3\u00A9 com Flores'), 'Verde Mundo Café com Flores');
assert.strictEqual(fixMojibake('MINIMERCADO PRIMO\u00C2\u00B4S'), 'MINIMERCADO PRIMO´S');

// Sem alteração indevida em strings limpas
assert.strictEqual(fixMojibake('ATACADÃO'), 'ATACADÃO');
assert.strictEqual(fixMojibake('PÃO DE AÇÚCAR'), 'PÃO DE AÇÚCAR');
assert.strictEqual(fixMojibake('SÃO PAULO'), 'SÃO PAULO');
assert.strictEqual(fixMojibake('Serviços'), 'Serviços');
assert.strictEqual(fixMojibake('Licenciado Operacional'), 'Licenciado Operacional');
assert.strictEqual(fixMojibake(''), '');
assert.strictEqual(fixMojibake(null), '');
assert.strictEqual(fixMojibake(undefined), '');
console.log('   ✅ Mojibake decodificado sem alterar strings acentuadas legítimas.');

// 4. Detecção de corrupção em CSV (hasEncodingCorruption) e parseCSV ISO-8859-1 -> UTF-8 fallback
console.log('\n4. Testando hasEncodingCorruption e fallback ISO-8859-1 em parseCSV...');
assert.strictEqual(
  DreService.hasEncodingCorruption({
    meta: { fields: ['Empresa', 'Departamento', 'Categoria', 'Data', 'Valor'] },
    data: [{ Empresa: 'MarBR', Departamento: 'Rede Alpha', Categoria: 'Alimentação/Refeiç\uFFFD\uFFFDo' }],
  }),
  true,
  'Deve detectar \\uFFFD nas linhas mesmo com cabeçalhos 100% ASCII'
);
assert.strictEqual(
  DreService.hasEncodingCorruption({
    meta: { fields: ['RAZÃO SOCIAL', 'EMPRESA', 'SÃO PAULO'] },
    data: [{ EMPRESA: 'MarBR', 'RAZÃO SOCIAL': 'ATACADÃO', 'SÃO PAULO': 'Alimentação/Refeição' }],
  }),
  false,
  'Não deve gerar falso positivo para Ã maiúsculo válido em UTF-8'
);

// Simula leitura de CSV ISO-8859-1 no Node (onde FileReader não existe por padrão)
async function runParseCsvTests() {
  const isoBytes = Buffer.from(
    'Empresa;Departamento;Categoria;Jan/26\nMarBR;DZM - Terceirização;Alimentação/Refeição;123,45\n',
    'latin1'
  );
  const utfBytes = Buffer.from(
    'Empresa;Departamento;Categoria;Jan/26\nMarBR;DZM - Terceirização;Alimentação/Refeição;123,45\n',
    'utf8'
  );

  // Polyfill mínimo de FileReader para que PapaParse leia File em Node
  const origFileReader = global.FileReader;
  global.FileReader = class MockFileReader {
    readAsText(blob, encoding = 'UTF-8') {
      blob.arrayBuffer().then((ab) => {
        const buf = Buffer.from(ab);
        const enc = String(encoding).toLowerCase().includes('iso') ? 'windows-1252' : 'utf-8';
        this.result = new TextDecoder(enc).decode(buf);
        if (this.onload) this.onload({ target: { result: this.result } });
      });
    }
  };

  try {
    const isoFile = new File([isoBytes], 'iso.csv', { type: 'text/csv' });
    const parsedIso = await DreService.parseCSV(isoFile);
    assert.strictEqual(parsedIso.length, 1);
    assert.strictEqual(parsedIso[0].Departamento, 'DZM - Terceirização');
    assert.strictEqual(parsedIso[0].Categoria, 'Alimentação/Refeição');

    const utfFile = new File([utfBytes], 'utf.csv', { type: 'text/csv' });
    const parsedUtf = await DreService.parseCSV(utfFile);
    assert.strictEqual(parsedUtf.length, 1);
    assert.strictEqual(parsedUtf[0].Categoria, 'Alimentação/Refeição');
    console.log('   ✅ parseCSV realizou fallback ISO-8859-1 e leitura UTF-8 com 100% de precisão.');
  } finally {
    global.FileReader = origFileReader;
  }
}

// 5. sanitizeDreRow, sanitizeDreFilters, mergeWithHistoricalRows e DreService.calculate
console.log('\n5. Testando sanitizeDreRow, sanitizeDreFilters, mergeWithHistoricalRows e calculate...');
const rowCorrupted = sanitizeDreRow({
  Empresa: 'MAR BRASIL',
  Departamento: 'Capina El\uFFFD\uFFFDtrica / MAM / Crestani / Zasso',
  ContaDRE: '02. Despesas Administrativas',
  Projeto: 'S\uFFFD\uFFFDo Paulo Crsn Psp 6018/2025',
  Categoria: 'Alimenta\uFFFD\uFFFDão/Refeição',
  Fornecedor: 'ATACAD\u00C3\u0083O',
  ContaCorrente: 'Ita\u00C3\u00BA Unibanco',
  'Jan/26': 150.5,
});
assert.strictEqual(rowCorrupted.Empresa, 'MarBR');
assert.strictEqual(rowCorrupted.Departamento, 'Capina Elétrica / Mam / Crestani / Zasso');
assert.strictEqual(rowCorrupted.ContaDRE, 'Despesas Administrativas');
assert.strictEqual(rowCorrupted.Projeto, 'São Paulo Crsn Psp 6018/2025');
assert.strictEqual(rowCorrupted.Categoria, 'Alimentação/Refeição');
assert.strictEqual(rowCorrupted.Fornecedor, 'ATACADÃO');
assert.strictEqual(rowCorrupted.ContaCorrente, 'Itaú Unibanco');

const dirtyFilters = sanitizeDreFilters({
  empresas: ['MAR BRASIL', 'MarBR'],
  periodos: ['Jan/26'],
  departamentos: ['DZM - Terceirizao', 'Dzm - Terceirização'],
  contasDre: ['01. Custo dos Servios Prestados'],
  projetos: ['S\uFFFD\uFFFDo Paulo Crsn Psp 6018/2025'],
  categorias: ['Alimentação/Refeiç\uFFFD\uFFFDo', 'Alimenta\uFFFD\uFFFDão/Refeição'],
  fornecedores: ['ALUMAX SERVI\u00C3\u0087OS E TRANSPORTE LTDA'],
  contasCorrentes: ['Ita\u00C3\u00BA'],
  excludeSharedExpenses: false,
});
assert.deepStrictEqual(dirtyFilters.empresas, ['MarBR']);
assert.deepStrictEqual(dirtyFilters.departamentos, ['Dzm - Terceirização']);
assert.deepStrictEqual(dirtyFilters.contasDre, ['Custo dos Serviços Prestados']);
assert.deepStrictEqual(dirtyFilters.projetos, ['São Paulo Crsn Psp 6018/2025']);
assert.deepStrictEqual(dirtyFilters.categorias, ['Alimentação/Refeição']);
assert.deepStrictEqual(dirtyFilters.fornecedores, ['ALUMAX SERVIÇOS E TRANSPORTE LTDA']);
assert.deepStrictEqual(dirtyFilters.contasCorrentes, ['Itaú']);

const merged = DreService.mergeWithHistoricalRows(
  [
    {
      Empresa: 'MarBR',
      Departamento: 'Rede Alpha',
      ContaDRE: 'Despesas Administrativas',
      Projeto: 'Recursos Humanos',
      Categoria: 'Alimentação/Refeiç\uFFFD\uFFFDo',
      Fornecedor: 'NOBRE PAULISTA',
      ContaCorrente: 'Flash',
      'Jun/25': 10,
      'Jan/26': 5,
    },
    {
      Empresa: 'MarBR',
      Departamento: 'Capina El\uFFFD\uFFFDtrica / Mam / Crestani / Zasso',
      ContaDRE: 'Despesas Administrativas',
      Projeto: 'Ti',
      Categoria: 'Licen\uFFFD\uFFFDa de aplicativos e/ou aluguel de softwares - Administrativo',
      Fornecedor: 'MICROSOFT',
      ContaCorrente: 'Cartão',
      // Sem colunas de período (linha fantasma que será descartada)
    },
  ],
  [
    {
      Empresa: 'MarBR',
      Departamento: 'Rede Alpha',
      ContaDRE: 'Despesas Administrativas',
      Projeto: 'Recursos Humanos',
      Categoria: 'Alimentação/Refeição',
      Fornecedor: 'NOBRE PAULISTA',
      ContaCorrente: 'Flash',
      'Jan/26': 7,
    },
  ]
);
assert.strictEqual(merged.length, 1, 'Linha fantasma sem período deve ser descartada e chaves idênticas consolidadas');
assert.strictEqual(merged[0].Categoria, 'Alimentação/Refeição');
assert.strictEqual(merged[0]['Jun/25'], 10);
assert.strictEqual(merged[0]['Jan/26'], 7);

// Cálculo DRE com filtro de categoria, zero e valores negativos
const sampleEstrutura = [
  { titulo: 'Receita Bruta de Vendas', tipo: 'linha', categorias: ['Receita Bruta de Vendas'] },
  { titulo: 'Despesas Administrativas', tipo: 'linha', categorias: ['Despesas Administrativas'] },
];
const sampleRows = [
  {
    Empresa: 'MarBR',
    Departamento: 'Rede Alpha',
    ContaDRE: 'Despesas Administrativas',
    Projeto: 'Recursos Humanos',
    Categoria: 'Alimentação/Refeiç\uFFFD\uFFFDo',
    Fornecedor: 'A',
    ContaCorrente: 'B',
    'Jan/26': 100.5,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'Rede Alpha',
    ContaDRE: 'Despesas Administrativas',
    Projeto: 'Recursos Humanos',
    Categoria: 'Alimenta\uFFFD\uFFFDão/Refeição',
    Fornecedor: 'C',
    ContaCorrente: 'B',
    'Jan/26': 0,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'Rede Alpha',
    ContaDRE: 'Despesas Administrativas',
    Projeto: 'Recursos Humanos',
    Categoria: 'Alimentação/Refeição',
    Fornecedor: 'D',
    ContaCorrente: 'B',
    'Jan/26': -10.5,
  },
];
const sampleMeta = DreService.generateCombinedMetadata(sampleRows);
assert.deepStrictEqual(sampleMeta.categorias, ['Alimentação/Refeição']);
const calcResult = DreService.calculate(sampleRows, sampleMeta, sampleEstrutura, {
  empresas: ['MarBR'],
  periodos: ['Jan/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: ['Alimentação/Refeição'],
  excludeSharedExpenses: false,
});
assert.strictEqual(calcResult.totais['Despesas Administrativas'], 90);
console.log('   ✅ Sanitização de linhas/filtros, merge histórico e calculate com valores positivos/zero/negativos validados.');

// 6. Seed helper (decodeCsvBufferSmart) e integridade dos CSVs históricos em public/
console.log('\n6. Testando decodeCsvBufferSmart e integridade dos CSVs em public/...');
assert.strictEqual(
  seedHelpers.decodeCsvBufferSmart(Buffer.from('DZM - Terceirização', 'utf8')),
  'DZM - Terceirização'
);
assert.strictEqual(
  seedHelpers.decodeCsvBufferSmart(Buffer.from('DZM - Terceirização', 'latin1')),
  'DZM - Terceirização'
);

const publicDir = path.resolve(__dirname, '../public');
let checkedCsvCount = 0;
for (const csvName of ['base_manual_dre.csv', 'dados-ABR26-consolidado.csv', 'dados-foraOmie.csv']) {
  const csvPath = path.join(publicDir, csvName);
  if (!fs.existsSync(csvPath)) {
    console.log(`   ℹ️  ${csvName} ausente (ignorado por .gitignore); validação em disco ignorada neste ambiente.`);
    continue;
  }
  const buf = fs.readFileSync(csvPath);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  assert.ok(!text.includes('\uFFFD'), `${csvName} não deve conter \\uFFFD`);
  assert.ok(
    !/Eltrica|Imveis|Terceirizao|So Paulo|Servios|Proviso|Recuperao|Variveis|Locao|Climatizao|Ribeirpolis|Galpo|Oftalmolgico|Jurdico|devolues|Mo de Obra/.test(text),
    `${csvName} não deve conter palavras truncadas legadas`
  );
  checkedCsvCount++;
}
console.log(`   ✅ CSVs históricos em public/ validados (${checkedCsvCount}/3 presentes em disco em UTF-8 válido).`);

// 7. Exclusão determinística de CMC (Custo Médio das Vendas) na DRE e no Simulador
console.log('\n7. Testando exclusão determinística de CMC (Custo Médio das Vendas)...');

assert.strictEqual(isCmcDreItem('Custo Médio (CMC) das Vendas', 'Custo Médio (CMC) das Vendas'), true);
assert.strictEqual(isCmcDreItem('Custo Medio das Vendas', null), true);
assert.strictEqual(isCmcDreItem('CMC', 'Custo dos Serviços Prestados'), true);
assert.strictEqual(isCmcDreItem('Custo M\u00C3\u00A9dio (CMC) das Vendas', null), true);
assert.strictEqual(isCmcDreItem(null, ''), false);
assert.strictEqual(isCmcDreItem('Custo dos Serviços Prestados', 'Custo dos Serviços Prestados'), false);
assert.strictEqual(isCmcDreItem('Divisão de Lucro', 'Custo dos Serviços Prestados'), false);

const cspEstrutura = DEFAULT_DRE_ESTRUTURA.find((item) => item.titulo === 'Custo dos Serviços Prestados');
assert.ok(cspEstrutura, 'Linha Custo dos Serviços Prestados deve existir em DEFAULT_DRE_ESTRUTURA');
assert.ok(
  !cspEstrutura.categorias.includes('Custo Médio (CMC) das Vendas'),
  'DEFAULT_DRE_ESTRUTURA não deve incluir Custo Médio (CMC) das Vendas em Custo dos Serviços Prestados'
);
assert.deepStrictEqual(cspEstrutura.categorias, ['Custo dos Serviços Prestados', 'Divisão de Lucro']);

const cmcScenarioRows = [
  {
    Empresa: 'MarBR',
    Departamento: 'São Paulo',
    ContaDRE: 'Receita Bruta de Vendas',
    Projeto: 'Contrato A',
    Categoria: 'Receita Bruta de Vendas',
    Fornecedor: 'CLIENTE A',
    ContaCorrente: 'Itaú',
    'Ago/26': 100000,
    'Set/26': 120000,
    'Out/26': 110000,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'São Paulo',
    ContaDRE: 'Custo dos Serviços Prestados',
    Projeto: 'Contrato A',
    Categoria: 'Equipamentos Operacionais',
    Fornecedor: 'FORNECEDOR 1',
    ContaCorrente: 'Itaú',
    'Ago/26': 11953.77,
    'Set/26': 13001.81,
    'Out/26': 0,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'N/d',
    ContaDRE: 'Custo Médio (CMC) das Vendas',
    Projeto: 'Capina Elétrica',
    Categoria: 'Custo Médio (CMC) das Vendas',
    Fornecedor: 'FAUSTO TRATORES',
    ContaCorrente: 'Sem Conta Corrente',
    'Ago/26': 0,
    'Set/26': 55000,
    'Out/26': 0,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'São Paulo',
    ContaDRE: 'Custo dos Serviços Prestados',
    Projeto: 'Contrato A',
    Categoria: 'Custo Médio (CMC) das Vendas',
    Fornecedor: 'SP CM',
    ContaCorrente: 'Itaú',
    'Ago/26': 0,
    'Set/26': 1652.12,
    'Out/26': -500,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'Adm',
    ContaDRE: 'Despesas Administrativas',
    Projeto: 'Geral',
    Categoria: 'Despesas Administrativas',
    Fornecedor: 'FORNECEDOR ADM',
    ContaCorrente: 'Itaú',
    'Ago/26': 1000,
    'Set/26': 2000,
    'Out/26': 1500,
  },
  {
    Empresa: 'DZM',
    Departamento: 'Dzm - Locação 647',
    ContaDRE: 'Custo dos Serviços Prestados',
    Projeto: 'Locação 647',
    Categoria: 'Divisão de Lucro',
    Fornecedor: 'ALUMAX SERVIÇOS E TRANSPORTE LTDA',
    ContaCorrente: 'Itaú',
    'Ago/26': 0,
    'Set/26': 15712.11,
    'Out/26': 0,
  },
];

const cmcMeta = DreService.generateCombinedMetadata(cmcScenarioRows);
const approxEq = (actual, expected, msg) => {
  assert.ok(Math.abs(actual - expected) < 0.01, `${msg}: esperado ${expected}, obtido ${actual}`);
};

const marbrRes = DreService.calculate(cmcScenarioRows, cmcMeta, DEFAULT_DRE_ESTRUTURA, {
  empresas: ['MarBR'],
  periodos: ['Ago/26', 'Set/26', 'Out/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: false,
});

approxEq(marbrRes.mensal['Custo dos Serviços Prestados']['Ago/26'], 11953.77, 'MarBR Ago/26 CSP');
approxEq(marbrRes.mensal['Custo dos Serviços Prestados']['Set/26'], 13001.81, 'MarBR Set/26 CSP sem CMC (R$ 55.000 e R$ 1.652,12 excluídos)');
approxEq(marbrRes.mensal['Custo dos Serviços Prestados']['Out/26'], 0, 'MarBR Out/26 CSP zerado e sem CMC negativo');
approxEq(marbrRes.totais['Custo dos Serviços Prestados'], 24955.58, 'MarBR Total CSP');
approxEq(marbrRes.totais['Total Custos Operacionais'], 24955.58, 'MarBR Total Custos Operacionais');
approxEq(marbrRes.kpis.resultado, 330000 - 24955.58 - 4500, 'MarBR Lucro antes do FCL');
approxEq(marbrRes.kpis.fcl, 330000 - 24955.58 - 4500, 'MarBR FCL');
assert.ok(
  (marbrRes.sourceRows['Custo dos Serviços Prestados']['Set/26'] || []).every((r) => !isCmcDreItem(r.Categoria, r.ContaDRE)),
  'sourceRows de Set/26 não deve conter nenhum lançamento CMC'
);

const marbrNoSharedRes = DreService.calculate(cmcScenarioRows, cmcMeta, DEFAULT_DRE_ESTRUTURA, {
  empresas: ['MarBR'],
  periodos: ['Set/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: true,
});
approxEq(marbrNoSharedRes.totais['Custo dos Serviços Prestados'], 13001.81, 'MarBR Set/26 sem rateio mantém CSP sem CMC');
approxEq(marbrNoSharedRes.totais['Total Despesas Rateadas'], 0, 'MarBR Set/26 sem rateio zera despesas rateadas');

const consolidadoRes = DreService.calculate(cmcScenarioRows, cmcMeta, DEFAULT_DRE_ESTRUTURA, {
  empresas: [],
  periodos: ['Set/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: false,
});
approxEq(
  consolidadoRes.mensal['Custo dos Serviços Prestados']['Set/26'],
  13001.81 + 15712.11,
  'Consolidado Set/26 preserva Divisão de Lucro DZM 647 e exclui CMC'
);

const simBaseRes = DreSimulatorEngine.runSimulation(
  cmcScenarioRows,
  cmcMeta,
  DEFAULT_DRE_ESTRUTURA,
  {
    empresas: ['MarBR'],
    periodos: ['Ago/26', 'Set/26', 'Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_base_cmc',
    name: 'Baseline sem CMC',
    basePeriod: ['Ago/26', 'Set/26', 'Out/26'],
    projectionStartDate: '2026-08',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: true,
    assumptions: [],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(simBaseRes.mensal['Custo dos Serviços Prestados']['Set/26'], 13001.81, 'Simulador baseline Set/26 exclui CMC');

const simCutRes = DreSimulatorEngine.runSimulation(
  cmcScenarioRows,
  cmcMeta,
  DEFAULT_DRE_ESTRUTURA,
  {
    empresas: ['MarBR'],
    periodos: ['Ago/26', 'Set/26', 'Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_cut_cmc',
    name: 'Corte 10% Custos sem CMC',
    basePeriod: ['Ago/26', 'Set/26', 'Out/26'],
    projectionStartDate: '2026-08',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: true,
    assumptions: [
      {
        id: 'cut_10',
        type: 'costs_cut',
        targetType: 'account_group',
        targetIds: ['custos_operacionais'],
        amountType: 'percentage',
        value: 10,
        startDate: '2026-08',
        endDate: '2026-10',
        recurrence: 'monthly',
        enabled: true,
      },
    ],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(simCutRes.mensal['Custo dos Serviços Prestados']['Set/26'], 13001.81 * 0.9, 'Simulador corte 10% em Set/26 aplica sobre CSP sem CMC');

console.log('   ✅ Exclusão de CMC validada em isCmcDreItem, DEFAULT_DRE_ESTRUTURA, DreService.calculate e DreSimulatorEngine.runSimulation.');

// 8. Categoria "Adiantamentos - Parcelados" em Despesas Rateadas (separada de Credenciado Admin e fora de Pessoal/CLTs)
console.log('\n8. Testando nova linha "Adiantamentos - Parcelados" em Despesas Rateadas...');

const idxCredAdm = DEFAULT_DRE_ESTRUTURA.findIndex((item) => item.titulo === 'Credenciado Administrativo');
const idxAdiantParc = DEFAULT_DRE_ESTRUTURA.findIndex((item) => item.titulo === 'Adiantamentos - Parcelados');
const idxTotDespRateadas = DEFAULT_DRE_ESTRUTURA.findIndex((item) => item.titulo === 'Total Despesas Rateadas');
const credAdmEst = DEFAULT_DRE_ESTRUTURA[idxCredAdm];
const adiantParcEst = DEFAULT_DRE_ESTRUTURA[idxAdiantParc];
const cltsEst = DEFAULT_DRE_ESTRUTURA.find((item) => item.titulo === 'CLTs');
const pessoalCardEst = DEFAULT_DRE_ESTRUTURA.find((item) => item.titulo === 'Pessoal');

assert.ok(idxAdiantParc > idxCredAdm && idxAdiantParc < idxTotDespRateadas, 'Adiantamentos - Parcelados deve ficar dentro de Despesas Rateadas após Credenciado Administrativo');
assert.deepStrictEqual(adiantParcEst.categorias, ['Adiantamentos - Parcelados']);
assert.ok(!credAdmEst.categorias.includes('Adiantamentos - Parcelados'), 'Credenciado Administrativo não deve incluir Adiantamentos - Parcelados');
assert.ok(!cltsEst.categorias.includes('Adiantamentos - Parcelados'), 'CLTs não deve incluir Adiantamentos - Parcelados');
assert.ok(!pessoalCardEst.categorias.includes('Adiantamentos - Parcelados'), 'Card Pessoal não deve incluir Adiantamentos - Parcelados');

const adiantParcRows = [
  {
    Empresa: 'MarBR',
    Departamento: 'Financeiro',
    ContaDRE: 'Receita Bruta de Vendas',
    Projeto: 'Geral',
    Categoria: 'Receita Bruta de Vendas',
    Fornecedor: 'CLIENTE X',
    ContaCorrente: 'Itaú',
    'Set/26': 100000,
    'Out/26': 120000,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'Santos',
    ContaDRE: 'Despesas com Pessoal',
    Projeto: 'Financeiro',
    Categoria: 'Adiantamentos - Parcelados',
    Fornecedor: 'SOLUCIONE',
    ContaCorrente: 'Omie.CASH',
    'Set/26': 0,
    'Out/26': 7350,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'Adm',
    ContaDRE: 'Despesas com Pessoal',
    Projeto: 'RH',
    Categoria: 'Adiantamento Salarial',
    Fornecedor: 'COLABORADOR A',
    ContaCorrente: 'Itaú',
    'Set/26': 1614.63,
    'Out/26': 1769.34,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'Adm',
    ContaDRE: 'Despesas com Pessoal',
    Projeto: 'Adm',
    Categoria: 'Adiantamento - Credenciado Administrativo',
    Fornecedor: 'CRED ADM 1',
    ContaCorrente: 'Itaú',
    'Set/26': 11489.38,
    'Out/26': 14025.02,
  },
  {
    Empresa: 'MarBR',
    Departamento: 'TI',
    ContaDRE: 'Despesas com Pessoal',
    Projeto: 'TI',
    Categoria: 'Adiantamento - Credenciado TI',
    Fornecedor: 'CRED TI 1',
    ContaCorrente: 'Itaú',
    'Set/26': 0,
    'Out/26': -200,
  },
];

const adiantMeta = DreService.generateCombinedMetadata(adiantParcRows);
const adiantRes = DreService.calculate(adiantParcRows, adiantMeta, DEFAULT_DRE_ESTRUTURA, {
  empresas: ['MarBR'],
  periodos: ['Set/26', 'Out/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: false,
});

approxEq(adiantRes.mensal['Adiantamentos - Parcelados']['Set/26'], 0, 'Set/26 Adiantamentos - Parcelados zerado');
approxEq(adiantRes.mensal['Adiantamentos - Parcelados']['Out/26'], 7350, 'Out/26 Adiantamentos - Parcelados separado');
approxEq(adiantRes.mensal['Credenciado Administrativo']['Out/26'], 14025.02, 'Out/26 Credenciado Administrativo separado');
approxEq(adiantRes.mensal['Credenciado TI']['Out/26'], -200, 'Out/26 Credenciado TI com valor negativo');
approxEq(adiantRes.mensal['CLTs']['Out/26'], 1769.34, 'Out/26 CLTs (Despesas com Pessoal) não soma Adiantamentos - Parcelados');
approxEq(adiantRes.mensal['Pessoal']['Out/26'], 1769.34 + 14025.02 - 200, 'Out/26 Card Pessoal não soma Adiantamentos - Parcelados');
approxEq(adiantRes.mensal['Total Despesas Rateadas']['Out/26'], 14025.02 + 7350 - 200, 'Out/26 Total Despesas Rateadas inclui Adiantamentos - Parcelados');
approxEq(adiantRes.totais['Total Despesas Rateadas'], 11489.38 + 14025.02 + 7350 - 200, 'Total Despesas Rateadas multi-período');
assert.strictEqual(
  (adiantRes.sourceRows['Total Despesas Rateadas']['Out/26'] || []).some((r) => r.Categoria === 'Adiantamentos - Parcelados'),
  true,
  'sourceRows de Total Despesas Rateadas deve incluir Adiantamentos - Parcelados'
);

const adiantNoShared = DreService.calculate(adiantParcRows, adiantMeta, DEFAULT_DRE_ESTRUTURA, {
  empresas: ['MarBR'],
  periodos: ['Out/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: true,
});
approxEq(adiantNoShared.totais['Adiantamentos - Parcelados'], 0, 'Toggle excludeSharedExpenses zera Adiantamentos - Parcelados');
approxEq(adiantNoShared.totais['Total Despesas Rateadas'], 0, 'Toggle excludeSharedExpenses zera Total Despesas Rateadas');
approxEq(adiantNoShared.totais['CLTs'], 1769.34, 'Toggle excludeSharedExpenses preserva CLTs sem Adiantamentos - Parcelados');

const simAdiantBase = DreSimulatorEngine.runSimulation(
  adiantParcRows,
  adiantMeta,
  DEFAULT_DRE_ESTRUTURA,
  {
    empresas: ['MarBR'],
    periodos: ['Set/26', 'Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_adiant_base',
    name: 'Baseline Adiantamentos Parcelados',
    basePeriod: ['Set/26', 'Out/26'],
    projectionStartDate: '2026-09',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: true,
    assumptions: [],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(simAdiantBase.mensal['Adiantamentos - Parcelados']['Out/26'], 7350, 'Simulador Out/26 Adiantamentos - Parcelados');
approxEq(simAdiantBase.mensal['CLTs']['Out/26'], 1769.34, 'Simulador Out/26 CLTs sem Adiantamentos - Parcelados');
approxEq(simAdiantBase.mensal['Total Despesas Rateadas']['Out/26'], 14025.02 + 7350 - 200, 'Simulador Out/26 Total Despesas Rateadas');

const simAdiantCut = DreSimulatorEngine.runSimulation(
  adiantParcRows,
  adiantMeta,
  DEFAULT_DRE_ESTRUTURA,
  {
    empresas: ['MarBR'],
    periodos: ['Set/26', 'Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_adiant_cut',
    name: 'Corte 10% Despesas Rateadas',
    basePeriod: ['Set/26', 'Out/26'],
    projectionStartDate: '2026-09',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: true,
    assumptions: [
      {
        id: 'cut_rateadas_10',
        type: 'expense_reduction',
        targetType: 'account_group',
        targetIds: ['despesas_rateadas'],
        amountType: 'percentage',
        value: 10,
        startDate: '2026-09',
        endDate: '2026-10',
        recurrence: 'monthly',
        enabled: true,
      },
    ],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(simAdiantCut.mensal['Adiantamentos - Parcelados']['Out/26'], 7350 * 0.9, 'Simulador corte 10% em despesas_rateadas atinge Adiantamentos - Parcelados');

const simAdiantNoAlloc = DreSimulatorEngine.runSimulation(
  adiantParcRows,
  adiantMeta,
  DEFAULT_DRE_ESTRUTURA,
  {
    empresas: ['MarBR'],
    periodos: ['Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_adiant_no_alloc',
    name: 'Sem Despesas Rateadas',
    basePeriod: ['Out/26'],
    projectionStartDate: '2026-10',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: false,
    assumptions: [],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(simAdiantNoAlloc.totais['Adiantamentos - Parcelados'], 0, 'Simulador sem rateadas zera Adiantamentos - Parcelados');
approxEq(simAdiantNoAlloc.totais['Total Despesas Rateadas'], 0, 'Simulador sem rateadas zera Total Despesas Rateadas');

console.log('   ✅ Adiantamentos - Parcelados validado em Despesas Rateadas e fora de CLTs/Pessoal na DRE e no Simulador.');

// 9. Composição dos gráficos da DRE (buildDreComposicaoData com Adiantamentos - Parcelados)
console.log('\n9. Testando composição dos gráficos da DRE (buildDreComposicaoData)...');

const comp8 = buildDreComposicaoData({
  'Credenciado Operacional': 45000,
  'Credenciado Administrativo': 30000,
  'Credenciado TI': 15000,
  'Terceirização de Mão de Obra': 60000,
  'CLTs': 18000,
  'Despesas Administrativas': 25000,
  'Despesas Variáveis': 12000,
  'Preventiva - B2G': 9000,
  'Corretiva - B2G': 8500,
  'Adiantamentos - Parcelados': 7350,
});
assert.strictEqual(comp8.length, 8, 'Todas as 8 categorias ativas devem aparecer sem truncamento de .slice(0, 6)');
assert.deepStrictEqual(
  comp8.map((c) => c.name),
  [
    'Credenciados',
    'Terceirização',
    'Desp. Admin.',
    'Pessoal (CLTs)',
    'Desp. Variáveis',
    'Preventiva',
    'Corretiva',
    'Adiantamentos - Parcelados',
  ]
);
const credSlice = comp8.find((c) => c.name === 'Credenciados');
const adiantSlice = comp8.find((c) => c.name === 'Adiantamentos - Parcelados');
const cltSlice = comp8.find((c) => c.name === 'Pessoal (CLTs)');
assert.strictEqual(credSlice.value, 90000);
assert.strictEqual(adiantSlice.value, 7350);
assert.strictEqual(cltSlice.value, 18000);

assert.deepStrictEqual(buildDreComposicaoData({}), [], 'Caso vazio retorna array vazio');
assert.deepStrictEqual(
  buildDreComposicaoData({
    'Adiantamentos - Parcelados': 0,
    'Despesas Administrativas': -500,
    'CLTs': NaN,
    'Corretiva - B2G': 1200,
  }),
  [{ name: 'Corretiva', value: 1200 }],
  'Valores zerados, negativos e NaN devem ser filtrados'
);

const compNoShared = buildDreComposicaoData(adiantNoShared.totais);
assert.strictEqual(
  compNoShared.some((c) => c.name === 'Adiantamentos - Parcelados'),
  false,
  'Com excludeSharedExpenses=true, Adiantamentos - Parcelados (0) não deve aparecer no gráfico'
);

console.log('   ✅ buildDreComposicaoData validado para todas as 8 categorias, vazio, zeros, negativos, NaN e exclusão de rateadas.');

// 10. Blindagem contra estrutura legada sem linha "Adiantamentos - Parcelados" e remoção do fetch dre-padrao.json em /dre
console.log('\n10. Testando blindagem de Adiantamentos - Parcelados sob estrutura legada e remoção do fetch dre-padrao.json...');

const drePageSource = fs.readFileSync(path.resolve(__dirname, '../src/app/dre/page.tsx'), 'utf8');
assert.strictEqual(
  drePageSource.includes("fetch('/templates/dre-padrao.json')"),
  false,
  'src/app/dre/page.tsx não deve sobrescrever DEFAULT_DRE_ESTRUTURA com /templates/dre-padrao.json'
);
assert.strictEqual(
  fs.existsSync(path.resolve(__dirname, '../public/templates/dre-padrao.json')),
  false,
  'Arquivo legado public/templates/dre-padrao.json não deve existir em disco'
);

const legacyEstruturaSemAdiantParc = DEFAULT_DRE_ESTRUTURA.filter(
  (item) => item.titulo !== 'Adiantamentos - Parcelados'
);

const legacyCalcRes = DreService.calculate(adiantParcRows, adiantMeta, legacyEstruturaSemAdiantParc, {
  empresas: ['MarBR'],
  periodos: ['Set/26', 'Out/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: false,
});

approxEq(legacyCalcRes.totais['Adiantamentos - Parcelados'], 7350, 'Fallback preenche totais["Adiantamentos - Parcelados"] mesmo sem linha na estrutura');
approxEq(legacyCalcRes.mensal['Adiantamentos - Parcelados']['Out/26'], 7350, 'Fallback preenche mensal["Adiantamentos - Parcelados"]["Out/26"]');
approxEq(legacyCalcRes.kpis.totalDespesas, 11489.38 + 14025.02 + 7350 - 200, 'kpis.totalDespesas reflete Adiantamentos - Parcelados sob estrutura legada');
approxEq(legacyCalcRes.kpis.totalSaidas, legacyCalcRes.kpis.totalCustos + legacyCalcRes.kpis.totalDespesas, 'kpis.totalSaidas reflete Adiantamentos - Parcelados sob estrutura legada');
approxEq(legacyCalcRes.kpis.resultado, 220000 - legacyCalcRes.kpis.totalCustos - legacyCalcRes.kpis.totalDespesas, 'kpis.resultado reflete Adiantamentos - Parcelados sob estrutura legada');
approxEq(legacyCalcRes.kpis.fcl, legacyCalcRes.kpis.resultado, 'kpis.fcl reflete Adiantamentos - Parcelados sob estrutura legada');
assert.strictEqual(
  (legacyCalcRes.sourceRows['Total Despesas Rateadas']['Out/26'] || []).some((r) => r.Categoria === 'Adiantamentos - Parcelados'),
  true,
  'sourceRows de Total Despesas Rateadas inclui Adiantamentos - Parcelados sob estrutura legada'
);

const legacyCalcNoShared = DreService.calculate(adiantParcRows, adiantMeta, legacyEstruturaSemAdiantParc, {
  empresas: ['MarBR'],
  periodos: ['Out/26'],
  departamentos: [],
  contasDre: [],
  projetos: [],
  categorias: [],
  excludeSharedExpenses: true,
});
approxEq(legacyCalcNoShared.totais['Adiantamentos - Parcelados'], 0, 'excludeSharedExpenses=true mantém Adiantamentos - Parcelados zerado sob estrutura legada');
approxEq(legacyCalcNoShared.kpis.totalDespesas, 0, 'excludeSharedExpenses=true mantém kpis.totalDespesas zerado sob estrutura legada');

const legacySimRes = DreSimulatorEngine.runSimulation(
  adiantParcRows,
  adiantMeta,
  legacyEstruturaSemAdiantParc,
  {
    empresas: ['MarBR'],
    periodos: ['Set/26', 'Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_legacy_adiant',
    name: 'Simulador sob estrutura legada',
    basePeriod: ['Set/26', 'Out/26'],
    projectionStartDate: '2026-09',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: true,
    assumptions: [],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(legacySimRes.totais['Adiantamentos - Parcelados'], 7350, 'Simulador fallback preenche totais["Adiantamentos - Parcelados"]');
approxEq(legacySimRes.kpis.totalDespesas, 11489.38 + 14025.02 + 7350 - 200, 'Simulador kpis.totalDespesas reflete Adiantamentos - Parcelados');
approxEq(legacySimRes.kpis.resultado, 220000 - legacySimRes.kpis.totalCustos - legacySimRes.kpis.totalDespesas, 'Simulador kpis.resultado reflete Adiantamentos - Parcelados');

const legacySimNoAlloc = DreSimulatorEngine.runSimulation(
  adiantParcRows,
  adiantMeta,
  legacyEstruturaSemAdiantParc,
  {
    empresas: ['MarBR'],
    periodos: ['Out/26'],
    departamentos: [],
    contasDre: [],
    projetos: [],
    categorias: [],
    excludeSharedExpenses: false,
  },
  {
    id: 'sim_legacy_no_alloc',
    name: 'Simulador sem rateio sob estrutura legada',
    basePeriod: ['Out/26'],
    projectionStartDate: '2026-10',
    projectionEndDate: '2026-10',
    mode: 'historical_what_if',
    includeAllocatedExpenses: false,
    assumptions: [],
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  }
);
approxEq(legacySimNoAlloc.totais['Adiantamentos - Parcelados'], 0, 'Simulador includeAllocatedExpenses=false zera Adiantamentos - Parcelados sob estrutura legada');
approxEq(legacySimNoAlloc.kpis.totalDespesas, 0, 'Simulador includeAllocatedExpenses=false zera kpis.totalDespesas sob estrutura legada');

console.log('   ✅ Blindagem sob estrutura legada e remoção do fetch dre-padrao.json validadas.');

runParseCsvTests()
  .then(() => {
    console.log('\n🎉 TODOS OS TESTES DE SANITIZAÇÃO DE ENCODING PASSARAM COM SUCESSO!');
  })
  .catch((err) => {
    console.error('\n❌ FALHA NO TESTE:', err);
    process.exit(1);
  });
