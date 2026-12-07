const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

function loadTsModule(relPath) {
  const filePath = path.resolve(__dirname, relPath);
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require,
    console,
    String,
    Boolean,
  };
  vm.runInNewContext(transpiled.outputText, sandbox, { filename: filePath });
  return mod.exports;
}

const { normalizeVersionString, isNewerVersionAvailable } = loadTsModule('../src/lib/version-check.ts');

console.log('=== TESTES UNITÁRIOS: DETECÇÃO DE NOVA VERSÃO ===');

console.log('1. Validando normalizeVersionString...');
assert.strictEqual(normalizeVersionString('v.02.64.19'), '02.64.19');
assert.strictEqual(normalizeVersionString('  V.02.64.19  '), '02.64.19');
assert.strictEqual(normalizeVersionString('v02.64.19'), '02.64.19');
assert.strictEqual(normalizeVersionString('02.64.19'), '02.64.19');
assert.strictEqual(normalizeVersionString(''), '');
assert.strictEqual(normalizeVersionString(null), '');
assert.strictEqual(normalizeVersionString(undefined), '');
console.log('   OK!');

console.log('2. Validando isNewerVersionAvailable...');
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', 'v.02.64.19'), false);
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', ' V02.64.19 '), false);
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', 'v.02.64.20'), true);
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', 'v.02.65.00'), true);
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', ''), false);
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', null), false);
assert.strictEqual(isNewerVersionAvailable('v.02.64.19', undefined), false);
assert.strictEqual(isNewerVersionAvailable('', 'v.02.64.20'), false);
console.log('   OK!');

console.log('3. Verificando rota /api/version e componente VersionBadge...');
const routeSrc = fs.readFileSync(path.resolve(__dirname, '../src/app/api/version/route.ts'), 'utf8');
assert.ok(routeSrc.includes("dynamic = 'force-dynamic'"), 'Rota /api/version deve ser force-dynamic');
assert.ok(routeSrc.includes('APP_VERSION'), 'Rota /api/version deve retornar APP_VERSION');
assert.ok(routeSrc.includes('no-store'), 'Rota /api/version deve desativar cache HTTP');

const badgeSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/layout/VersionBadge.tsx'), 'utf8');
assert.ok(badgeSrc.includes('animate-ping'), 'VersionBadge deve possuir sinalizador visual piscante');
assert.ok(badgeSrc.includes('/api/version'), 'VersionBadge deve consultar /api/version');
assert.ok(!/purple|violet/i.test(badgeSrc), 'VersionBadge deve respeitar Purple Ban');
console.log('   OK!');

console.log('\n✅ TODOS OS 3 BLOCOS DE DETECÇÃO DE NOVA VERSÃO PASSARAM COM SUCESSO!');
