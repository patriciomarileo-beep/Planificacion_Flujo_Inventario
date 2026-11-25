import test from 'node:test';
import assert from 'node:assert/strict';
import { planningChartMonths, planningChartScale, planningChartSegments } from './planning-chart-model.ts';

const row = (year, month, values = {}) => ({ year, month, closing: 100, receipts: 20, cost: 15, ...values });

test('charts always use twelve calendar months of the selected year, including months before simulation starts', () => {
  const input = [row(2027, 1, { closing: 9999 }), row(2026, 12), row(2026, 1, { closing: 600 }), row(2026, 10)];
  const before = structuredClone(input);
  const selected = planningChartMonths(input, 2026);
  assert.deepEqual(selected.map(point => point.month), Array.from({ length: 12 }, (_, index) => index + 1));
  assert.ok(selected.every(point => point.year === 2026));
  assert.equal(selected[0].closing, 600);
  assert.equal(selected[9].cost, 15);
  assert.equal(selected[11].closing, 100);
  assert.equal(selected[1].closing, null);
  assert.equal(planningChartMonths(input, 2027)[0].closing, 9999);
  assert.deepEqual(input, before);
});

test('each indicator retains its own available values and does not require a complete simulation month', () => {
  const selected = planningChartMonths([row(2026, 1, { closing: null, receipts: 0, cost: 25.123456789 }),
    row(2026, 2, { closing: -50.4321, receipts: null, cost: -10 }), row(2026, 3, { closing: 0, receipts: 0, cost: 0 })], 2026);
  assert.deepEqual(selected[0], { year: 2026, month: 1, closing: null, receipts: 0, cost: 25.123456789 });
  assert.deepEqual(selected[1], { year: 2026, month: 2, closing: -50.4321, receipts: null, cost: -10 });
  assert.deepEqual(selected[2], { year: 2026, month: 3, closing: 0, receipts: 0, cost: 0 });
});

test('absent, invalid or ambiguous monthly data stay pending rather than becoming zero or a different year', () => {
  const selected = planningChartMonths([row(2026, 1), row(2026, 1), row(2026, 2, { closing: NaN, receipts: Infinity, cost: undefined }), row(2025, 3)], 2026);
  for (const point of selected) assert.deepEqual([point.closing, point.receipts, point.cost], [null, null, null]);
  assert.equal(planningChartMonths([], 2029).length, 12);
});

test('stock line segments stop at missing months and resume without bridging unavailable data', () => {
  const selected = planningChartMonths([row(2026, 1), row(2026, 2), row(2026, 4), row(2026, 6), row(2026, 7, { closing: 0 })], 2026);
  assert.deepEqual(planningChartSegments(selected).map(segment => segment.map(point => point.month)), [[1, 2], [4], [6, 7]]);
  assert.deepEqual(planningChartSegments(planningChartMonths([], 2026)), []);
});

test('scales include every signed value and a zero baseline, with readable and ordered tick intervals', () => {
  for (const values of [[4514.51, 4297.04, 6000], [-100, 50, 20], [-300, -100], [0, 0], [null, NaN, Infinity], [0.001, 0.004]]) {
    const scale = planningChartScale(values);
    assert.ok(Number.isFinite(scale.minimum) && Number.isFinite(scale.maximum));
    assert.ok(scale.maximum > scale.minimum);
    assert.ok(scale.minimum <= 0 && scale.maximum >= 0);
    assert.ok(scale.ticks.length >= 2 && scale.ticks.length <= 7);
    assert.ok(scale.ticks.every((tick, index) => Number.isFinite(tick) && (index === 0 || tick > scale.ticks[index - 1])));
    for (const value of values.filter(value => typeof value === 'number' && Number.isFinite(value))) {
      assert.ok(scale.minimum <= value && scale.maximum >= value);
    }
  }
});

test('chart values follow edited sheet values and a change of year does not retain the previous calendar', () => {
  const original = [row(2026, 10), row(2027, 10, { closing: 300, cost: 200 })];
  const edited = original.map(point => point.year === 2026 ? { ...point, closing: 85, cost: 30 } : point);
  assert.equal(planningChartMonths(edited, 2026)[9].cost, 30);
  assert.equal(planningChartMonths(edited, 2026)[9].closing, 85);
  assert.equal(planningChartMonths(edited, 2027)[9].cost, 200);
  assert.equal(planningChartMonths(edited, 2027)[9].closing, 300);
  assert.equal(planningChartMonths(original, 2026)[9].cost, 15);
});
