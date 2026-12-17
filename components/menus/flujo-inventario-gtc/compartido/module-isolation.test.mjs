import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    throw error;
  }
} });
const v1 = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/projection-model.ts');
const v2 = await import('./projection-model.ts');
const totals1 = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/semester-totals.ts');
const totals2 = await import('./semester-totals.ts');
const cache1 = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/planning-data-cache.ts');
const cache2 = await import('./planning-data-cache.ts');

test('unchanged financial helpers and base presentation remain identical to V1', () => {
  // The opt-in local contract is protected by aggregate behavioral equivalence below.
  for (const file of ['planning-model.ts', 'brand-plan-model.ts',
    'inventory-target-model.ts', 'historical-days.ts', 'projected-financial-days.ts',
    'planning-financial-days.ts', 'semester-totals.ts', 'planning-number-format.ts']) {
    const normalizeImports = s => s.replace(/(['"])(?:\.\.?\/|@\/)[^'"\n]+\1/g, '"IMPORT"');
    const original = readFileSync(new URL('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(normalizeImports(readFileSync(new URL('./' + file, import.meta.url), 'utf8')), normalizeImports(original), file);
  }
  assert.ok(readFileSync(new URL('./flujo-inventario-gtc.module.css', import.meta.url), 'utf8').startsWith(
    readFileSync(new URL('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/flujo-inventario.module.css', import.meta.url), 'utf8').replaceAll('\r\n', '\n')));
});

test('V1 and V2 produce identical scenarios, carry-forward and totals through 2029', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({ year: 2025, month: i + 1, opening: 100,
    sales: 100 + i, margin: 40, cost: (100 + i) * .6, receipts: 70, adjustments: 0,
    closing: 100, source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 }));
  const inputs = { growth: 5, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
  const initial = v1.simulateInventory(v1.buildProjectionContext(history), inputs);
  assert.deepEqual(v2.simulateInventory(v2.buildProjectionContext(history), inputs), initial);
  const edited = { ...inputs, monthlySales: { '2027-3': 154.123456 }, monthlyMargins: { '2027-4': 52.654321 }, receipts: { '2027-3': 200.123456 } };
  const result = v2.simulateInventory(v2.buildProjectionContext(history), edited);
  assert.deepEqual(result, v1.simulateInventory(v1.buildProjectionContext(history), edited));
  assert.equal(initial.months.find(row => row.year === 2027 && row.month === 3).sales,
    v1.simulateInventory(v1.buildProjectionContext(history), inputs).months.find(row => row.year === 2027 && row.month === 3).sales);
  assert.ok(result.months.some(row => row.year === 2029 && row.month === 12));
  const values = result.months.filter(row => row.year === 2027).map(row => ({ month: row.month, value: row.sales }));
  for (const period of [1, 2]) assert.deepEqual(totals2.calculateSemester({ rule: 'sum', values }, period), totals1.calculateSemester({ rule: 'sum', values }, period));
  assert.deepEqual(totals2.calculateAnnual({ rule: 'sum', values }), totals1.calculateAnnual({ rule: 'sum', values }));
});

test('aggregate saved plans, business overrides and pending inputs preserve V1 behavior', () => {
  const history = Array.from({ length: 12 }, (_, index) => ({ year: 2026, month: index + 1,
    opening: 100, closing: 100, sales: 60, cost: 30, receipts: 30, adjustments: 0,
    quality: 'observed', source: 'bigquery', salesEvidence: 1, receiptsEvidence: 1 }));
  const context = v1.buildProjectionContext(history);
  const base = { growth: 0, margin: 50, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
  const savedMonths = v1.simulateInventory(context, base).months.filter(row => row.year === 2027);
  for (const overrides of [
    { savedMonths },
    { savedMonths, monthlySales: { '2027-1': 70.123456 }, monthlyMargins: { '2027-2': 40 } },
    { savedMonths, monthlyCosts: { '2027-1': 35.123456 }, receipts: { '2027-2': 0 } },
    { businessTotals: { '2027-1': { sales: 75.123456, cost: 33.987654, margin: 54.758 } } },
    { receipts: { '2027-1': NaN }, adjustments: { '2027-2': -5 } },
  ]) {
    assert.deepEqual(v2.simulateInventory(context, { ...base, ...overrides }),
      v1.simulateInventory(context, { ...base, ...overrides }));
  }
});

test('V2 owns a separate cache and returns detached read snapshots', async () => {
  assert.notEqual(cache1.planningDataCache, cache2.planningDataCache);
  const read = cache2.createPlanningDataCache(async () => Response.json({ source: 'bigquery', cacheVersion: JSON.stringify({ history: 'one' }), rows: [{ sales: 123.456 }] }));
  const first = await read.read('/api/inventory-history?anio=2026');
  first.rows[0].sales = 0;
  assert.equal((await read.read('/api/inventory-history?anio=2026')).rows[0].sales, 123.456);
  assert.equal(cache1.planningDataCache.revision('history'), '0');
});

test('navigation retains two independent trees and V2 contains no persistence action', () => {
  const shell = readFileSync(new URL('../../../compartido/dashboard-shell.tsx', import.meta.url), 'utf8');
  assert.ok(shell.indexOf("label: 'Flujo Inventario'") < shell.indexOf("label: 'Flujo Inventario (Género, Tipo, Colección)'"));
  assert.match(shell, /original={<FlujoInventario readOnly={readOnly} \/>} second={!readOnly && <FlujoInventarioGtc allowAllBrands={role !== 'ANALISTA COMERCIAL'} \/>}/);
  const wrapper = readFileSync(new URL('./inventory-module-views.tsx', import.meta.url), 'utf8');
  assert.match(wrapper, /Activity mode={active === 'v1'/);
  assert.match(wrapper, /Activity mode={active === 'gtc'/);
  assert.match(wrapper, /visited\.v1/); assert.match(wrapper, /visited\.gtc/);
  const sheet = readFileSync(new URL('../planificacion/flujo-inventario-gtc-planificacion.tsx', import.meta.url), 'utf8');
  const hook = readFileSync(new URL('./use-annual-inventory-plan.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(sheet, /onSave|saveSheet|Guardar cambios en BigQuery/);
  assert.doesNotMatch(hook, /async function save|method:\s*['"]POST/);
  assert.doesNotMatch(hook, /readOnlyFetch|fetch\(/);
  assert.match(readFileSync(new URL('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/flujo-inventario-planificacion.tsx', import.meta.url), 'utf8'), /Guardar cambios en BigQuery/);
});
