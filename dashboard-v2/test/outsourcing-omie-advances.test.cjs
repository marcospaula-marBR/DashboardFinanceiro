const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

console.log('=== TESTES UNITÁRIOS: ANTECIPAÇÕES DZM (OMIE MAR BRASIL) ===\n');

const plain = (v) => JSON.parse(JSON.stringify(v));

function transpileTsFile(relPath) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  return ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
}

function loadAdvancesModules() {
  const makeGlobals = (reqFn) => ({
    require: reqFn,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Set,
    Map,
    RegExp,
    Error,
    Infinity,
  });

  const repassAiCode = transpileTsFile('src/services/outsourcing-repass-ai.service.ts');
  const repassAiMod = { exports: {} };
  vm.runInNewContext(repassAiCode, {
    module: repassAiMod,
    exports: repassAiMod.exports,
    ...makeGlobals((req) => (req === '@/types/outsourcing' ? {} : require(req))),
  });

  const payableCode = transpileTsFile('src/services/outsourcing-omie-payable.service.ts');
  const payableMod = { exports: {} };
  vm.runInNewContext(payableCode, {
    module: payableMod,
    exports: payableMod.exports,
    ...makeGlobals((req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-repass-ai.service') return repassAiMod.exports;
      return require(req);
    }),
  });

  const advCode = transpileTsFile('src/services/outsourcing-omie-advances.service.ts');
  const advMod = { exports: {} };
  vm.runInNewContext(advCode, {
    module: advMod,
    exports: advMod.exports,
    ...makeGlobals((req) => {
      if (req === '@/types/outsourcing') return {};
      if (req === '@/services/outsourcing-repass-ai.service') return repassAiMod.exports;
      if (req === '@/services/outsourcing-omie-payable.service') return payableMod.exports;
      return require(req);
    }),
  });

  return advMod.exports;
}

const svc = loadAdvancesModules();
const {
  parseOmieBrDateToIso,
  buildDefaultAdvanceDateWindow,
  mapOmieAccountToRepassBank,
  extractOmieTitleIdFromNotes,
  buildUsedOmieLookup,
  findOptimalAdvanceCombination,
  buildRepassLineFromOmieAdvance,
  buildOmieReclassifyPayload,
  classifyRepassLineOmieOrigin,
  formatOmieLiveStatusBadge,
} = svc;

function makeAdv(id, date, amount, overrides = {}) {
  return {
    nCodTitulo: id,
    date,
    dataVencimento: date,
    dataRegistroAtual: date,
    amount,
    nCodCC: 7654276943,
    accountDescription: 'Omie.CASH',
    bank: 'Omie.Cash',
    obs: '',
    status: 'PAGO',
    usedInCompetencia: null,
    inDateWindow: true,
    ...overrides,
  };
}

// 1. Caso padrão: encaixe exato ao centavo (subset sum)
console.log('1. Validando combinação exata ao centavo (R$ 0,00 de diferença)...');
const exactList = [
  makeAdv(1001, '2026-12-08', 135.0),
  makeAdv(1002, '2026-12-09', 2830.0),
  makeAdv(1003, '2026-12-10', 4100.0),
  makeAdv(1004, '2026-12-11', 15540.0),
  makeAdv(1005, '2026-12-14', 14750.0),
];
const exactRes = findOptimalAdvanceCombination({
  candidates: exactList,
  targetAmount: 19775.0, // 2830 + 15540 + 1405? Não: 135 + 4100 + 15540 = 19775!
  mode: 'lte_target',
  competencia: '2026-11',
});
assert.strictEqual(exactRes.isExactMatch, true);
assert.strictEqual(exactRes.selectedSum, 19775.0);
assert.strictEqual(exactRes.remainingAfterSelection, 0);
assert.deepStrictEqual(plain(exactRes.selectedIds), [1001, 1003, 1004]);

// 2. Modo lte_target: nunca ultrapassa o saldo mesmo se houver mais próximo acima
console.log('2. Validando modo lte_target (nunca ultrapassa o saldo)...');
const lteList = [
  makeAdv(2001, '2026-12-01', 900.0),
  makeAdv(2002, '2026-12-02', 1020.0), // apenas +20 acima, mas proibido em lte_target
];
const lteRes = findOptimalAdvanceCombination({
  candidates: lteList,
  targetAmount: 1000.0,
  mode: 'lte_target',
  competencia: '2026-11',
});
assert.deepStrictEqual(plain(lteRes.selectedIds), [2001]);
assert.strictEqual(lteRes.selectedSum, 900.0);
assert.strictEqual(lteRes.remainingAfterSelection, 100.0);

// 3. Modo closest_abs: escolhe menor diferença absoluta (pode ficar ligeiramente acima)
console.log('3. Validando modo closest_abs (menor diferença ±)...');
const absRes = findOptimalAdvanceCombination({
  candidates: lteList,
  targetAmount: 1000.0,
  mode: 'closest_abs',
  competencia: '2026-11',
});
assert.deepStrictEqual(plain(absRes.selectedIds), [2002]);
assert.strictEqual(absRes.selectedSum, 1020.0);
assert.strictEqual(absRes.remainingAfterSelection, -20.0);

// 4. Exclusão de títulos já utilizados (por [Omie #ID] e por data|valor)
console.log('4. Validando bloqueio de títulos já utilizados...');
const lookup = buildUsedOmieLookup([
  {
    competencia: '2026-10',
    repassLines: [
      { id: 'r1', date: '2026-10-20', bank: 'Omie.Cash', amount: 5000, notes: '[Omie #999001] Antecipação DZM' },
      { id: 'r2', date: '2026-10-25', bank: 'Itaú', amount: 3200, notes: 'Repasse manual' },
    ],
  },
]);
assert.strictEqual(extractOmieTitleIdFromNotes('[Omie #999001] Antecipação DZM'), 999001);
assert.strictEqual(lookup.usedByTitleId.get(999001), '2026-10');
assert.strictEqual(lookup.usedByDateAmount.get('2026-10-25|3200.00'), '2026-10');

const usedRes = findOptimalAdvanceCombination({
  candidates: [
    makeAdv(3001, '2026-12-01', 1000, { usedInCompetencia: '2026-10' }),
    makeAdv(3002, '2026-12-02', 600),
  ],
  targetAmount: 1000,
  mode: 'lte_target',
  competencia: '2026-11',
});
assert.deepStrictEqual(plain(usedRes.selectedIds), [3002]);

// 5. Filtro inDateWindow e janela padrão
console.log('5. Validando janela de datas padrão e ignorando fora da janela...');
const win = buildDefaultAdvanceDateWindow('2026-11', '2026-12-21');
assert.strictEqual(win.startDate, '2026-11-01');
assert.strictEqual(win.endDate, '2027-01-14'); // 2026-11-30 + 45 dias
const winToday = buildDefaultAdvanceDateWindow('2026-05', '2026-12-21');
assert.strictEqual(winToday.endDate, '2026-12-21');

const outsideWinRes = findOptimalAdvanceCombination({
  candidates: [
    makeAdv(4001, '2026-08-01', 1000, { inDateWindow: false }),
    makeAdv(4002, '2026-11-15', 700, { inDateWindow: true }),
  ],
  targetAmount: 1000,
  mode: 'lte_target',
  competencia: '2026-11',
});
assert.deepStrictEqual(plain(outsideWinRes.selectedIds), [4002]);

// 6. Desempate cronológico determinístico
console.log('6. Validando desempate por proximidade da competência...');
const tieRes = findOptimalAdvanceCombination({
  candidates: [
    makeAdv(5001, '2027-01-10', 5000), // mais distante de 2026-11-30
    makeAdv(5002, '2026-12-02', 5000), // apenas 2 dias de 2026-11-30
  ],
  targetAmount: 5000,
  mode: 'lte_target',
  competencia: '2026-11',
});
assert.deepStrictEqual(plain(tieRes.selectedIds), [5002]);

// 7. Casos vazios, saldo zerado e negativo
console.log('7. Validando casos vazios, saldo zerado e negativo...');
assert.strictEqual(
  findOptimalAdvanceCombination({ candidates: [], targetAmount: 5000, mode: 'lte_target', competencia: '2026-11' }).selectedIds.length,
  0
);
assert.strictEqual(
  findOptimalAdvanceCombination({ candidates: exactList, targetAmount: 0, mode: 'lte_target', competencia: '2026-11' }).selectedIds.length,
  0
);
assert.strictEqual(
  findOptimalAdvanceCombination({ candidates: exactList, targetAmount: -200, mode: 'lte_target', competencia: '2026-11' }).selectedIds.length,
  0
);

// 8. Mapeamento de contas Mar Brasil, parse de datas e buildRepassLineFromOmieAdvance
console.log('8. Validando mapeamento de contas Omie, datas e linha de repasse...');
assert.strictEqual(parseOmieBrDateToIso('08/12/2026'), '2026-12-08');
assert.strictEqual(parseOmieBrDateToIso('31/02/2026'), null);
assert.strictEqual(mapOmieAccountToRepassBank(7654276943).bank, 'Omie.Cash');
assert.strictEqual(mapOmieAccountToRepassBank(7662742215).bank, 'Itaú');
assert.strictEqual(mapOmieAccountToRepassBank(7662736722).bank, 'Bradesco');
assert.strictEqual(mapOmieAccountToRepassBank(99999999, 'Sicredi').bank, 'Outro');

const repLine = buildRepassLineFromOmieAdvance(
  makeAdv(123456, '2026-12-10', 4100, {
    bank: 'Outro',
    accountDescription: 'Sicredi',
    obs: 'Ref. folha',
  })
);
assert.strictEqual(repLine.date, '2026-12-10');
assert.strictEqual(repLine.amount, 4100);
assert.ok(repLine.notes.includes('[Omie #123456]'));
assert.ok(repLine.notes.includes('Sicredi'));

// 9. Payload de reclassificação AlterarContaPagar + lista grande (> 24 itens)
console.log('9. Validando payload de reclassificação (categoria + projeto + data) e lista grande (35 itens)...');
const reclassFull = buildOmieReclassifyPayload({
  codigoLancamentoOmie: 12365123746,
  targetCategoryCode: '2.01.97',
  targetProjectCode: 7666486754,
  targetDataEntradaIso: '2026-11-30',
});
assert.deepStrictEqual(plain(reclassFull), {
  codigo_lancamento_omie: 12365123746,
  codigo_categoria: '2.01.97',
  codigo_projeto: 7666486754,
  data_entrada: '30/11/2026',
});
const reclassRateio = buildOmieReclassifyPayload({
  codigoLancamentoOmie: 12365123746,
  targetCategoryCode: '2.01.97',
  targetProjectCode: 7666486754,
  targetDataEntradaIso: '2026-11-30',
  includeCategoriesArray: true,
});
assert.deepStrictEqual(plain(reclassRateio.categorias), [{ codigo_categoria: '2.01.97', percentual: 100 }]);
assert.strictEqual(reclassRateio.codigo_projeto, 7666486754);
const reclassCatOnly = buildOmieReclassifyPayload({
  codigoLancamentoOmie: 12365123746,
  targetCategoryCode: '2.01.97',
  targetProjectCode: 7666486754,
  targetDataEntradaIso: '2026-11-30',
  categoryOnly: true,
  omitProject: true,
});
assert.strictEqual('data_entrada' in reclassCatOnly, false);
assert.strictEqual('codigo_projeto' in reclassCatOnly, false);

const bigList = Array.from({ length: 35 }, (_, idx) =>
  makeAdv(8000 + idx, `2026-12-${String((idx % 28) + 1).padStart(2, '0')}`, (idx + 1) * 350)
);
const bigRes = findOptimalAdvanceCombination({
  candidates: bigList,
  targetAmount: 25550,
  mode: 'lte_target',
  competencia: '2026-11',
});
assert.ok(bigRes.selectedSum <= 25550 && bigRes.selectedSum > 24000);
assert.ok(bigRes.selectedIds.length > 0);

// 10. Purple Ban em OutsourcingOmieAdvancesModal.tsx
console.log('10. Validando Purple Ban em OutsourcingOmieAdvancesModal.tsx...');
const modalSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingOmieAdvancesModal.tsx'),
  'utf8'
);
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(modalSrc), 'Purple Ban violado em OutsourcingOmieAdvancesModal.tsx!');

// 11. Classificação visual de origem Omie e badges de status ao vivo
console.log('11. Validando classifyRepassLineOmieOrigin, formatOmieLiveStatusBadge e botão Atualizar Status Omie...');
assert.deepStrictEqual(
  plain(classifyRepassLineOmieOrigin({ notes: '[Omie #12365123746] Antecipação DZM' })),
  { kind: 'advance_paid', omieTitleId: 12365123746, defaultLabel: 'Pago · Antecipação DZM' }
);
assert.deepStrictEqual(
  plain(classifyRepassLineOmieOrigin({ notes: '[Omie #12369999999] Saldo Contas a Pagar — D.Z.M LTDA' })),
  { kind: 'payable_open', omieTitleId: 12369999999, defaultLabel: 'Em Aberto (Omie)' }
);
assert.deepStrictEqual(
  plain(classifyRepassLineOmieOrigin({ notes: '[Omie SIMULADO] Saldo Contas a Pagar — D.Z.M LTDA' })),
  { kind: 'simulated', omieTitleId: null, defaultLabel: 'Omie Simulado' }
);
assert.deepStrictEqual(
  plain(classifyRepassLineOmieOrigin({ notes: 'Transferência manual Itaú' })),
  { kind: 'manual', omieTitleId: null, defaultLabel: '' }
);

assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: 'PAGO', dataBaixa: '18/12/2026' })),
  { label: 'Pago em 18/12/2026', tone: 'emerald' }
);
assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: 'PAGO', dataBaixa: null })),
  { label: 'Pago no Omie', tone: 'emerald' }
);
assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: 'A VENCER', dataBaixa: null })),
  { label: 'Em Aberto no Omie', tone: 'amber' }
);
assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: 'ATRASADO', dataBaixa: null })),
  { label: 'Atrasado no Omie', tone: 'red' }
);
assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: 'CANCELADO', dataBaixa: null })),
  { label: 'Cancelado no Omie', tone: 'red' }
);
assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: 'PAGTO_PARCIAL', dataBaixa: null })),
  { label: 'Pago Parcial no Omie', tone: 'blue' }
);
assert.deepStrictEqual(
  plain(formatOmieLiveStatusBadge({ status: '', dataBaixa: null, error: 'Timeout' })),
  { label: 'Erro ao consultar Omie', tone: 'red' }
);

const workspaceSrc = fs.readFileSync(
  path.resolve(__dirname, '..', 'src/components/terceirizacao/OutsourcingWorkspace.tsx'),
  'utf8'
);
assert.ok(workspaceSrc.includes('Atualizar Status Omie'), 'Botão Atualizar Status Omie ausente em OutsourcingWorkspace.tsx!');
assert.ok(!/\b(purple|violet|indigo)-\d{2,3}\b/i.test(workspaceSrc), 'Purple Ban violado em OutsourcingWorkspace.tsx!');

console.log('\n✅ TODOS OS 11 CENÁRIOS DE ANTECIPAÇÕES DZM (OMIE) PASSARAM COM SUCESSO!');
