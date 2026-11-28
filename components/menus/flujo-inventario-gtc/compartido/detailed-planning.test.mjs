import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
const { detailedPlanKey, detailedPlansReducer: reduce, simulateDetailedPlan: simulate } = await import('./detailed-planning-model.ts');
const { simulateInventory, buildProjectionContext } = await import('./projection-model.ts');
const { calculatePlanningFinancialDays } = await import('./planning-financial-days.ts');
const { calculateAnnual, calculateSemester } = await import('./semester-totals.ts');
const { GTC_ALL, gtcValue } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const scope = { brand: 'CATERPILLAR', className: 'CALZADO', collection: gtcValue('INVIERNO-2027'), gender: gtcValue('HOMBRE'), type: gtcValue('BOTIN'), year: 2027 };
const opening = (state, value, selection = scope) => reduce(state, { type: 'opening', scope: selection, value: String(value) });
const edit = (state, field, value, month = 1, selection = scope) => reduce(state, { type: 'edit', scope: selection, month, field, value: String(value) });
function completeMonth(state, month = 1, selection = scope) {
  for (const [field, value] of Object.entries({ sales: 60, margin: 50, receipts: 40, adjustments: 0 })) state = edit(state, field, value, month, selection);
  return state;
}

test('a new detailed selection has twelve editable, pending months with no invented zeros', () => {
  const plan = simulate({}, scope);
  assert.equal(plan.rows.length, 12);
  assert.deepEqual(plan.rows.map(row => row.month), Array.from({ length: 12 }, (_, i) => i + 1));
  for (const row of plan.rows) for (const field of ['opening', 'sales', 'margin', 'receipts', 'adjustments', 'cost', 'closing']) assert.equal(row[field], null, field);
  assert.equal(plan.completed.length, 0);
});

test('100 + 40 + 0 - (60 * (1 - .5)) = 110, carried to February', () => {
  const state = completeMonth(opening({}, 100));
  const plan = simulate(state, scope);
  assert.equal(plan.rows[0].cost, 30);
  assert.equal(plan.rows[0].closing, 110);
  assert.equal(plan.rows[1].opening, 110);
  assert.equal(plan.rows[1].closing, null);
  assert.ok(plan.rows[1].missing.includes('ingresos previstos'));
  assert.ok(plan.rows[1].missing.includes('ajustes'));
});

test('explicit zero is valid; clearing any required value restores pending results', () => {
  let state = opening({}, 0);
  for (const field of ['sales', 'margin', 'receipts', 'adjustments']) state = edit(state, field, 0);
  assert.equal(simulate(state, scope).rows[0].closing, 0);
  for (const field of ['sales', 'margin', 'receipts', 'adjustments']) {
    const pending = simulate(edit(state, field, ''), scope).rows[0];
    assert.equal(pending.closing, null, field);
  }
  assert.equal(simulate(opening(state, ''), scope).rows[0].closing, null);
});

test('sale, margin, receipt and adjustment edits propagate without overwriting later drafts', () => {
  let state = completeMonth(completeMonth(opening({}, 100)), 2);
  const snapshot = JSON.stringify(state[detailedPlanKey(scope)].months[2]);
  state = edit(state, 'sales', 100);
  assert.equal(simulate(state, scope).rows[0].cost, 50);
  assert.equal(simulate(state, scope).rows[1].closing, 100);
  state = edit(state, 'margin', 60);
  assert.equal(simulate(state, scope).rows[0].cost, 40);
  state = edit(state, 'receipts', 70);
  assert.equal(simulate(state, scope).rows[0].cost, 40);
  state = edit(state, 'adjustments', -5);
  assert.equal(simulate(state, scope).rows[0].closing, 125);
  assert.equal(JSON.stringify(state[detailedPlanKey(scope)].months[2]), snapshot);
});

test('local amounts preserve precision and explicit adjustments reconcile the unrounded closing', () => {
  let state = opening({}, 100.123456);
  for (const [field, raw] of Object.entries({ sales: 60.123456, margin: 50.123456, receipts: 40.987654, adjustments: .000001 })) state = edit(state, field, raw);
  const plan = simulate(state, scope), row = plan.rows[0];
  assert.equal(row.sales, 60.123456);
  assert.equal(row.adjustments, .000001);
  assert.equal(row.cost, row.sales * (1 - row.margin / 100));
  assert.equal(row.closing, row.opening + row.receipts + row.adjustments - row.cost);
  assert.equal(plan.rows[1].opening, row.closing);
});

test('negative stock is preserved and carried forward; invalid inputs never yield nonfinite results', () => {
  const state = completeMonth(opening({}, 0));
  const negative = simulate(edit(state, 'receipts', 0), scope);
  assert.equal(negative.rows[0].closing, -30);
  assert.equal(negative.rows[1].opening, -30);
  for (const [field, raw] of [['sales', 'Infinity'], ['margin', '101'], ['receipts', '-1'], ['adjustments', 'NaN']]) {
    const plan = simulate(edit(state, field, raw), scope);
    assert.equal(plan.rows[0].closing, null);
    for (const row of plan.rows) for (const value of [row.closing, row.cost, row.adjustments]) assert.ok(value === null || Number.isFinite(value));
  }
});

test('selection keys isolate every dimension, null, Todos, literal category values and years', () => {
  const state = completeMonth(opening({}, 100));
  for (const change of [{ brand: 'ROCKFORD' }, { className: 'VESTUARIO' }, { collection: GTC_ALL },
    { gender: gtcValue('MUJER') }, { gender: gtcValue(null) }, { gender: GTC_ALL }, { gender: gtcValue(GTC_ALL) }, { type: GTC_ALL }]) {
    const other = { ...scope, ...change };
    assert.notEqual(detailedPlanKey(scope), detailedPlanKey(other));
    assert.equal(simulate(state, other).rows[0].opening, null);
  }
  const female = { ...scope, gender: gtcValue('MUJER') };
  const both = completeMonth(opening(state, 500, female), 1, female);
  assert.equal(simulate(both, scope).rows[0].closing, 110);
  assert.equal(simulate(both, female).rows[0].closing, 510);
  assert.equal(simulate(both, { ...scope, gender: GTC_ALL }).rows[0].closing, null);
});

test('contiguous detailed years carry December into January and use their own monthly edits', () => {
  let state = opening({}, 100);
  for (let month = 1; month <= 12; month++) state = completeMonth(state, month);
  const next = { ...scope, year: 2028 };
  state = completeMonth(state, 1, next);
  let result = simulate(state, next);
  assert.equal(result.inheritedOpening, true);
  assert.equal(result.rows[0].opening, 220);
  assert.equal(result.rows[0].closing, 230);
  state = edit(state, 'receipts', 50, 12);
  assert.equal(simulate(state, next).rows[0].opening, 230);
  state = edit(state, 'receipts', '', 12);
  assert.equal(simulate(state, next).rows[0].opening, null);
  const gap = { ...scope, year: 2029 };
  assert.equal(simulate(completeMonth(opening({}, 75, gap), 1, gap), gap).rows[0].opening, 75);
});

test('manual January opening remains editable when a previous-year draft is incomplete', () => {
  const previous = { ...scope, year: 2026 };
  let state = edit({}, 'sales', 60, 1, previous);
  assert.equal(simulate(state, scope).inheritedOpening, true);
  assert.equal(simulate(state, scope).opening, null);
  state = completeMonth(opening(state, 100));
  assert.equal(simulate(state, scope).inheritedOpening, false);
  assert.equal(simulate(state, scope).rows[0].closing, 110);
  assert.equal(simulate(state, scope).rows[1].opening, 110);
  state = opening(state, '');
  assert.equal(simulate(state, scope).opening, null);
  assert.equal(simulate(state, scope).inheritedOpening, false);
  state = opening(state, 0);
  assert.equal(simulate(state, scope).opening, 0);
  state = reduce(state, { type: 'previous-opening', scope });
  assert.equal(simulate(state, scope).inheritedOpening, true);
  assert.equal(simulate(state, scope).opening, null);
});

test('H1/H2/annual totals and financial days reuse the existing period and financial functions', () => {
  let state = opening({}, 100);
  for (let month = 1; month <= 12; month++) state = completeMonth(state, month);
  const { rows } = simulate(state, scope);
  const series = field => rows.map(row => ({ month: row.month, value: row[field] }));
  assert.equal(calculateSemester({ rule: 'sum', values: series('sales') }, 1).value, 360);
  assert.equal(calculateAnnual({ rule: 'sum', values: series('sales') }).value, 720);
  assert.equal(calculateAnnual({ rule: 'margin', sales: series('sales'), cost: series('cost') }).value, 50);
  assert.equal(calculateSemester({ rule: 'closing', values: series('closing') }, 1).value, 160);
  assert.equal(calculateAnnual({ rule: 'closing', values: series('closing') }).value, 220);
  assert.equal(calculatePlanningFinancialDays(rows, 2027, 6).value, 160);
  assert.equal(calculatePlanningFinancialDays(rows, 2027, 12).value, 220);
  const zero = rows.map(row => ({ ...row, cost: 0 }));
  assert.equal(calculatePlanningFinancialDays(zero, 2027, 1).status, 'not-calculable');
});

test('the local engine rejects aggregate sources, saved plans, general assumptions and cost overrides', () => {
  const inputs = { localPlan: { startYear: 2027, endYear: 2027 }, growth: 100, margin: 50, manualOpening: null,
    salesBases: { 1: 1000 }, receipts: {}, adjustments: {}, monthlyCosts: { '2027-1': 999 },
    savedMonths: [{ year: 2027, month: 1, opening: 999, closing: 999 }],
    sourcedSales: { '2027-1': { value: 500, origin: 'aggregate' } }, yearSalesBase: { year: 2027, values: { 1: 500 } } };
  const context = buildProjectionContext([{ year: 2026, month: 12, quality: 'observed', closing: 999, opening: 999, receipts: 999 }]);
  const first = simulateInventory(context, inputs).months[0];
  for (const field of ['opening', 'sales', 'margin', 'cost', 'receipts', 'adjustments', 'closing']) assert.equal(first[field], null);
});

test('resetting a month clears its assumptions without changing opening or another selection', () => {
  const state = completeMonth(opening({}, 100));
  const reset = reduce(state, { type: 'reset-month', scope, month: 1 });
  assert.equal(reset[detailedPlanKey(scope)].opening, '100');
  assert.equal(simulate(reset, scope).rows[0].opening, 100);
  assert.equal(simulate(reset, scope).rows[0].closing, null);
  assert.equal(state[detailedPlanKey(scope)].months[1].sales, '60');
});

test('detailed adapter has no network, persistence, stock-source or aggregate-plan dependencies', () => {
  for (const name of ['detailed-planning-model.ts', 'detailed-planning-workspace.tsx']) {
    const code = readFileSync(new URL('./' + name, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /\bfetch\s*\(|readOnlyFetch|planningFetch|useAnnualInventoryPlan|\/api\/|localStorage|sessionStorage|indexedDB/);
  }
});
