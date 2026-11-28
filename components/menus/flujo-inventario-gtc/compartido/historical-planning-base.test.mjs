import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({ resolve(s, c, next) {
  try { return next(s, c); } catch (error) {
    const url = new URL(s + '.ts', c.parentURL);
    if (existsSync(url)) return { url: url.href, shortCircuit: true };
    throw error;
  }
} });
const { commercialSeasonMonths, suggestHistoryReference, historicalSuggestion, defaultHistoricalMonths, historicalOriginText } = await import('./historical-planning-base.ts');
const { detailedPlansReducer: reduce, detailedPlanKey, simulateDetailedPlan } = await import('./detailed-planning-model.ts');
const { GTC_ALL, gtcValue } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const scope = { brand: 'CATERPILLAR', className: 'CALZADO', collection: gtcValue('INVIERNO-2027'), gender: gtcValue('HOMBRE'), type: gtcValue('BOTIN'), year: 2027 };
const combination = (collection, gender = 'HOMBRE', type = 'BOTIN', years = [2026]) => ({ brand: scope.brand, className: scope.className, collection, gender, type, years });
const empty = month => ({ year: 2026, month, present: false, records: 0, sales: null, cost: null, units: null, margin: null, marginStatus: 'missing', warnings: [] });
function history() {
  return { source: 'bigquery', table: 'test.history', filters: { ...scope, collection: gtcValue('INVIERNO-2026'), year: 2026 },
    sourceModifiedAt: '2026-11-11T18:09:58.575Z', snapshotTime: '2026-11-13T12:00:00.000Z',
    rows: Array.from({ length: 12 }, (_, i) => i < 9 ? { ...empty(i + 1), present: true, records: 2,
      sales: i === 2 ? 972.109428 : 100, cost: i === 2 ? 360.7617582209789 : 40, units: 12,
      margin: i === 2 ? 62.88877076696977 : 60, marginStatus: 'available', warnings: i === 8 ? ['Registros repetidos'] : [] } : empty(i + 1)),
    warnings: ['Transaccional, sin conciliación con Toolbox'] };
}
const adopt = (state, data = history(), options = {}) => reduce(state, { type: 'adopt-history', scope, data,
  months: defaultHistoricalMonths(scope, data), acknowledgeWarnings: false, replaceExisting: false, application: 'application-1', ...options });
const draft = state => state[detailedPlanKey(scope)];
const edit = (state, field, value, month = 3) => reduce(state, { type: 'edit', scope, month, field, value });

test('previous-season suggestions require a real collection/gender/type combination and actual movement year', () => {
  const rows = [combination('INVIERNO-2027'), combination('INVIERNO-2026', 'MUJER'), combination('INVIERNO-2026', 'HOMBRE', 'ZAPATO')];
  assert.equal(suggestHistoryReference(scope, rows).collection, scope.collection);
  rows.push(combination('INVIERNO-2026'));
  assert.deepEqual(suggestHistoryReference(scope, rows), { collection: gtcValue('INVIERNO-2026'), gender: scope.gender, type: scope.type, year: 2026 });
  assert.equal(suggestHistoryReference(scope, [combination('INVIERNO-2026', 'HOMBRE', 'BOTIN', [2024])]).year, 2024);
  assert.equal(suggestHistoryReference(scope, []).year, null);
});

test('winter, school and calendar-aware summer defaults do not invent cross-year movements', () => {
  assert.deepEqual(commercialSeasonMonths(scope), [3, 4, 5, 6, 7, 8]);
  for (const [name, months] of [['COLEGIO-2027', [1, 2, 3]], ['VERANO-2027', [9, 10, 11, 12]], ['VERANO-2026', [1, 2]], ['INVIERNO-2026', []]])
    assert.deepEqual(commercialSeasonMonths({ ...scope, collection: gtcValue(name) }), months);
  assert.deepEqual(commercialSeasonMonths({ ...scope, collection: GTC_ALL }), []);
  for (const family of ['VERANO', 'COLEGIO']) {
    const selected = { ...scope, collection: gtcValue(family + '-2027') };
    assert.equal(suggestHistoryReference(selected, [combination(family + '-2026')]).collection, gtcValue(family + '-2026'));
  }
});

test('suggestions are read-only until adoption and preserve full March reference precision', () => {
  const data = history(), snapshot = JSON.stringify(data);
  assert.equal(historicalSuggestion(scope, data, 3).sales, 972.109428);
  assert.equal(historicalSuggestion(scope, data, 3).margin, 62.88877076696977);
  assert.equal(simulateDetailedPlan({}, scope).rows[2].sales, null);
  assert.equal(JSON.stringify(data), snapshot);
});

test('default adoption moves only valid clean in-season sales/margin and uses the original cost engine', () => {
  const state = adopt({}), plan = simulateDetailedPlan(state, scope), row = plan.rows[2];
  assert.deepEqual(Object.keys(draft(state).months), ['3', '4', '5', '6', '7', '8']);
  assert.equal(row.sales, 972.109428);
  assert.equal(row.margin, 62.88877076696977);
  assert.equal(row.cost, row.sales * (1 - row.margin / 100));
  assert.equal(row.opening, null); assert.equal(row.closing, null);
  assert.equal(row.receipts, null); assert.equal(row.adjustments, null);
  assert.equal(plan.rows[8].sales, null); assert.equal(plan.rows[9].sales, null);
  assert.match(historicalOriginText(draft(state).historyOrigins[3].sales), /Movimiento 3\/2026/);
  assert.match(historicalOriginText(draft(state).historyOrigins[3].sales), /No es presupuesto aprobado/);
});

test('missing, zero sales, zero margin, negative or out-of-range values stay distinct', () => {
  const data = history();
  assert.equal(historicalSuggestion(scope, data, 10).present, false);
  data.rows[2] = { ...data.rows[2], sales: 0, margin: null, marginStatus: 'not-calculable' };
  assert.equal(historicalSuggestion(scope, data, 3).sales, 0);
  assert.equal(historicalSuggestion(scope, data, 3).valid, false);
  data.rows[2] = { ...data.rows[2], sales: 100, margin: 0, marginStatus: 'available' };
  assert.equal(historicalSuggestion(scope, data, 3).valid, true);
  for (const invalid of [{ sales: -1 }, { sales: Infinity }, { margin: -1 }, { margin: 101 }, { margin: NaN }, { marginStatus: 'pending' }, { records: 0 }, { present: false }]) {
    const changed = history(); changed.rows[2] = { ...changed.rows[2], ...invalid };
    assert.equal(historicalSuggestion(scope, changed, 3).valid, false, JSON.stringify(invalid));
    assert.ok(!defaultHistoricalMonths(scope, changed).includes(3));
  }
});

test('September 2026 cannot be adopted without both month selection and explicit acknowledgment', () => {
  const data = history(); data.rows[8].warnings = [];
  assert.deepEqual(adopt({}, data, { months: [9] }), {});
  const state = adopt({}, data, { months: [9], acknowledgeWarnings: true });
  assert.equal(draft(state).months[9].sales, '100');
  assert.match(draft(state).historyOrigins[9].sales.warnings.join(), /Septiembre 2026/);
  assert.equal(draft(adopt({}, data, { acknowledgeWarnings: true })).months[9], undefined);
});

test('manual values including explicit zero and deliberately cleared fields survive unless replacement is explicit', () => {
  const state = edit(edit({}, 'sales', '0'), 'margin', '');
  const adopted = adopt(state);
  assert.equal(draft(adopted).months[3].sales, '0'); assert.equal(draft(adopted).months[3].margin, '');
  const replaced = adopt(adopted, history(), { replaceExisting: true });
  assert.equal(draft(replaced).months[3].sales, '972.109428');
  assert.equal(draft(state).months[3].sales, '0');
  const undone = reduce(replaced, { type: 'undo-history', scope });
  assert.equal(draft(undone).months[3].sales, '0'); assert.equal(draft(undone).months[3].margin, '');
});

test('undo restores the previous scenario while retaining later manual sales, opening and receipts', () => {
  let state = adopt({});
  state = edit(state, 'sales', '777');
  state = edit(state, 'receipts', '40');
  state = reduce(state, { type: 'opening', scope, value: '100' });
  const restored = reduce(state, { type: 'undo-history', scope });
  assert.equal(draft(restored).months[3].sales, '777');
  assert.equal(draft(restored).months[3].receipts, '40');
  assert.equal(draft(restored).months[3].margin, undefined);
  assert.equal(draft(restored).months[4], undefined);
  assert.equal(draft(restored).opening, '100');
  assert.equal(draft(restored).lastHistoryApplication, undefined);
});

test('manual edits clear historical provenance even when text is unchanged; reset never resurrects fields on undo', () => {
  let state = adopt({});
  state = edit(state, 'sales', draft(state).months[3].sales);
  assert.equal(draft(state).historyOrigins[3].sales, undefined);
  state = reduce(state, { type: 'reset-month', scope, month: 4 });
  const restored = reduce(state, { type: 'undo-history', scope });
  assert.equal(draft(restored).months[3].sales, '972.109428');
  assert.equal(draft(restored).months[4], undefined);
});

test('foreign references, malformed month numbers and independent scopes cannot contaminate another plan', () => {
  const wrong = history(); wrong.filters.brand = 'ROCKFORD';
  assert.deepEqual(adopt({}, wrong), {});
  const state = adopt({}, history(), { months: [0, 13, NaN, 3, 3] });
  assert.equal(draft(state).lastHistoryApplication.patches.length, 2);
  assert.equal(simulateDetailedPlan(state, { ...scope, gender: gtcValue('MUJER') }).rows[2].sales, null);
  assert.equal(simulateDetailedPlan(state, { ...scope, collection: GTC_ALL }).rows[2].sales, null);
});
