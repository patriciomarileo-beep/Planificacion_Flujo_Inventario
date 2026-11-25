import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolveTypeScriptImport } from './resolve-typescript-import.mjs';

const context = { parentURL: 'file:///project/scripts/create-table.mjs' };

test('resolves extensionless relative imports, including dotted directories', () => {
  for (const specifier of ['./plan', '../shared/plan', './folder.v2/plan']) {
    const calls = [];
    const result = resolveTypeScriptImport(specifier, context, (candidate, receivedContext) => {
      calls.push(candidate);
      assert.equal(receivedContext, context);
      return { url: candidate };
    });
    assert.deepEqual(calls, [specifier + '.ts']);
    assert.deepEqual(result, { url: specifier + '.ts' });
  }
});

test('keeps explicit extensions, package imports and dependency internals unchanged', () => {
  for (const [specifier, parentURL] of [
    ['./plan.ts', context.parentURL],
    ['./plan.MJS', context.parentURL],
    ['./schema.json', context.parentURL],
    ['./asset.123', context.parentURL],
    ['node:path', context.parentURL],
    ['@google-cloud/bigquery', context.parentURL],
    ['./internal', 'file:///project/node_modules/dependency/index.js'],
  ]) {
    const calls = [];
    resolveTypeScriptImport(specifier, { parentURL }, candidate => {
      calls.push(candidate);
      return { url: candidate };
    });
    assert.deepEqual(calls, [specifier]);
  }
});

test('falls back to normal resolution when the TypeScript candidate does not exist', () => {
  const calls = [];
  const result = resolveTypeScriptImport('./folder', context, candidate => {
    calls.push(candidate);
    if (candidate.endsWith('.ts')) throw new Error('Missing TypeScript file');
    return { url: candidate };
  });
  assert.deepEqual(calls, ['./folder.ts', './folder']);
  assert.deepEqual(result, { url: './folder' });
});

test('propagates the error from normal resolution', () => {
  const expected = new Error('Module not found');
  assert.throws(() => resolveTypeScriptImport('./missing', context, () => {
    throw expected;
  }), error => error === expected);
});

test('handles long rejected-extension input without a regular expression', () => {
  const specifier = './plan.' + 'a'.repeat(100_000) + '!';
  const calls = [];
  resolveTypeScriptImport(specifier, context, candidate => {
    calls.push(candidate);
    return { url: candidate };
  });
  assert.deepEqual(calls, [specifier]);
});

test('loads the actual annual-plan modules and their transitive TypeScript imports offline', async () => {
  const hooks = registerHooks({ resolve: resolveTypeScriptImport });
  try {
    const { ANNUAL_PLAN_TABLE } = await import('../../lib/menus/flujo-inventario/compartido/inventory-annual-plan.ts');
    const { ANNUAL_PLAN_SCHEMA } = await import('../../lib/menus/flujo-inventario/compartido/inventory-annual-plan-store.ts');
    assert.equal(ANNUAL_PLAN_TABLE.split('.').length, 3);
    assert.ok(ANNUAL_PLAN_SCHEMA.some(field => field.name === 'ANIO' && field.mode === 'REQUIRED'));
  } finally {
    hooks.deregister();
  }
});
