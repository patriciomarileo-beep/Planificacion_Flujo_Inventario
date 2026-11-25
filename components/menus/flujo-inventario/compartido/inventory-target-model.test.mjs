import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectionContext, simulateInventory } from './projection-model.ts';
import { calculateInventoryDays, calculateInventoryTarget, createReceiptPlan, monthKey, previewReceipts, proportionalDistribution,
  receiptPlanReducer, scenarioSignature, semesterMonths, validateDistribution } from './inventory-target-model.ts';

const context = buildProjectionContext(Array.from({ length: 12 }, (_, index) => ({
  year: 2026, month: index + 1, opening: 200, closing: 200, receipts: 60, sales: 100,
  cost: 60, margin: 40, adjustments: 0, source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1,
})));
const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const simulate = (overrides = {}) => simulateInventory(context, { ...inputs, ...overrides });
const get = (result, year, month) => result.months.find((row) => row.year === year && row.month === month);
const draftFor = (rows, days = 125, semester = 1) => ({
  year: 2027, semester, targetDays: days, requested: calculateInventoryTarget(rows, 2027, semester, days).additional,
  signature: scenarioSignature(rows), entries: Object.fromEntries(semesterMonths(2027, semester).map((row) =>
    [monthKey(row.year, row.month), { selected: false, amount: '' }])),
});
const applyAction = (state, rows, draft, scenarioInputs = inputs) => {
  const values = previewReceipts(state.values, rows, draft);
  const after = values ? simulateInventory(context, { ...scenarioInputs, receipts: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)])) }) : null;
  return { type: 'apply', draft, rows, expectedValues: JSON.stringify(state.values), afterSignature: after ? scenarioSignature(after.months) : '' };
};

test('June target uses July-December costs divided by 180 and never mutates the scenario', () => {
  const result = simulate();
  const original = JSON.stringify(result);
  const target = calculateInventoryTarget(result.months, 2027, 1, 125);
  assert.deepEqual(target.reference.map((row) => [row.year, row.month]), [[2027, 7], [2027, 8], [2027, 9], [2027, 10], [2027, 11], [2027, 12]]);
  assert.equal(target.totalCost, 360);
  assert.equal(target.dailyCost, 2);
  assert.equal(target.currentDays, 100);
  assert.equal(target.targetStock, 250);
  assert.equal(target.additional, 50);
  assert.deepEqual(target.errors, []);
  assert.equal(JSON.stringify(result), original);
});

test('December reference crosses into January-June 2028', () => {
  const result = simulate({ monthlySales: { '2028-1': 200 } });
  const target = calculateInventoryTarget(result.months, 2027, 2, 110);
  assert.deepEqual(target.reference.map((row) => [row.year, row.month]), [[2028, 1], [2028, 2], [2028, 3], [2028, 4], [2028, 5], [2028, 6]]);
  assert.equal(target.totalCost, 420);
  assert.equal(target.dailyCost, 420 / 180);
});

test('monthly days use only the six months after each closing, including year boundaries', () => {
  const result = simulate({ monthlySales: { '2027-2': 200, '2027-7': 300, '2027-8': 400, '2028-1': 200 } });
  const january = calculateInventoryDays(result.months, 2027, 1);
  assert.deepEqual(january.reference.map((row) => [row.year, row.month]), [[2027, 2], [2027, 3], [2027, 4], [2027, 5], [2027, 6], [2027, 7]]);
  assert.equal(january.totalCost, 540);
  assert.equal(january.currentDays, 200 / 3);
  for (const [month, semester] of [[6, 1], [12, 2]]) {
    const monthly = calculateInventoryDays(result.months, 2027, month);
    const target = calculateInventoryTarget(result.months, 2027, semester, 110);
    assert.equal(monthly.currentDays, target.currentDays);
    assert.deepEqual(monthly.reference, target.reference);
    assert.equal(monthly.dailyCost, target.dailyCost);
  }
});

test('months without the full future window stay pending even when closing stock is known', () => {
  const rows = simulate().months;
  assert.equal(calculateInventoryDays(rows, 2029, 6).currentDays, 100);
  for (const month of [7, 12]) {
    const indicator = calculateInventoryDays(rows, 2029, month);
    assert.equal(indicator.closing, 200);
    assert.equal(indicator.totalCost, null);
    assert.equal(indicator.currentDays, null);
    assert.ok(indicator.errors.some((error) => error.includes('2030')));
  }
  for (const cost of [null, 0, -1, Number.NaN]) {
    const changed = rows.map((row) => row.year === 2027 && row.month >= 2 && row.month <= 7 ? { ...row, cost } : row);
    assert.equal(calculateInventoryDays(changed, 2027, 1).currentDays, null);
  }
});

test('missing, negative or zero future costs and invalid target days block suggestions', () => {
  const missing = simulate({ monthlyMargins: { '2027-9': Number.NaN } });
  assert.equal(calculateInventoryTarget(missing.months, 2027, 1, 110).additional, null);
  const zero = simulate({ monthlyMargins: Object.fromEntries([7, 8, 9, 10, 11, 12].map((month) => [`2027-${month}`, 100])) });
  assert.equal(calculateInventoryTarget(zero.months, 2027, 1, 110).dailyCost, null);
  assert.equal(calculateInventoryTarget(zero.months, 2027, 1, 110).additional, null);
  const negative = simulate().months.map((row) => row.year === 2027 && row.month === 7 ? { ...row, cost: -1 } : row);
  assert.equal(calculateInventoryTarget(negative, 2027, 1, 110).additional, null);
  for (const days of [null, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(calculateInventoryTarget(simulate().months, 2027, 1, days).targetStock, null);
  }
});

test('excess never creates negative receipts and a negative closing remains an explicit deficit', () => {
  const excess = calculateInventoryTarget(simulate().months, 2027, 1, 50);
  assert.equal(excess.additional, 0);
  assert.equal(excess.excess, 100);
  const negative = simulate({ receipts: Object.fromEntries([1, 2, 3, 4, 5, 6].map((month) => [`2027-${month}`, 0])) });
  const deficit = calculateInventoryTarget(negative.months, 2027, 1, 125);
  assert.equal(deficit.closing, -160);
  assert.equal(deficit.additional, 410);
});

test('manual distribution requires exact funding and rejects bridge or wrong-semester months', () => {
  const rows = simulate().months;
  const draft = draftFor(rows);
  draft.entries['2027-3'] = { selected: true, amount: '20' };
  assert.equal(validateDistribution(rows, draft).remaining, 30);
  assert.equal(validateDistribution(rows, draft).valid, false);
  draft.entries['2027-6'] = { selected: true, amount: '30' };
  assert.equal(validateDistribution(rows, draft).valid, true);
  for (const key of ['2026-12', '2027-7']) {
    const wrong = { ...draft, entries: { [key]: { selected: true, amount: '50' } } };
    assert.equal(validateDistribution(rows, wrong).valid, false);
  }
  draft.entries['2027-3'].amount = '-1';
  assert.equal(validateDistribution(rows, draft).valid, false);
});

test('optional proportional distribution follows existing receipts and reconciles cents', () => {
  const rows = simulate({ receipts: { '2027-1': 20, '2027-2': 40 } }).months;
  const draft = draftFor(rows, 95);
  draft.entries['2027-1'].selected = true;
  draft.entries['2027-2'].selected = true;
  const distributed = proportionalDistribution(rows, draft);
  assert.equal(distributed['2027-1'].amount, '16.67');
  assert.equal(distributed['2027-2'].amount, '33.33');
  assert.equal(validateDistribution(rows, { ...draft, entries: distributed }).valid, true);
  const zeros = rows.map((row) => ({ ...row, receipts: 0 }));
  assert.equal(proportionalDistribution(zeros, draft), null);
});

test('apply is additional, prevents duplicate application and undo restores exact previous overrides', () => {
  const before = { ...createReceiptPlan(), values: { '2027-1': '70.1234', '2027-4': '15', '2028-2': '80' } };
  const scenarioInputs = { ...inputs, receipts: Object.fromEntries(Object.entries(before.values).map(([key, value]) => [key, Number(value)])),
    monthlySales: { '2027-3': 110 }, monthlyMargins: { '2027-3': 50 }, adjustments: { '2027-3': 2 } };
  const original = simulateInventory(context, scenarioInputs);
  const draft = draftFor(original.months);
  draft.entries['2027-1'] = { selected: true, amount: '20' };
  draft.entries['2027-6'] = { selected: true, amount: (draft.requested - 20).toFixed(2) };
  const action = applyAction(before, original.months, draft, scenarioInputs);
  const applied = receiptPlanReducer(before, action);
  assert.ok(applied.application);
  assert.equal(Number(applied.values['2027-1']), 90.1234);
  assert.equal(applied.values['2027-4'], '15');
  const after = simulateInventory(context, { ...scenarioInputs, receipts: Object.fromEntries(Object.entries(applied.values).map(([key, value]) => [key, Number(value)])) });
  for (let index = 0; index < after.months.length; index += 1) {
    for (const field of ['sales', 'margin', 'cost', 'adjustments']) assert.equal(after.months[index][field], original.months[index][field]);
    if (index > 0) assert.equal(after.months[index].opening, after.months[index - 1].closing);
  }
  assert.ok(Math.abs(get(after, 2027, 6).closing - 250) < 0.02);
  assert.equal(calculateInventoryDays(after.months, 2027, 6).currentDays, calculateInventoryTarget(after.months, 2027, 1, 125).currentDays);
  assert.notEqual(calculateInventoryDays(after.months, 2027, 6).currentDays, calculateInventoryDays(original.months, 2027, 6).currentDays);
  assert.ok(Math.abs((get(after, 2029, 12).closing - get(original, 2029, 12).closing) - draft.requested) < 0.02);
  assert.deepEqual(receiptPlanReducer(applied, action).values, applied.values);
  const later = receiptPlanReducer(applied, { type: 'edit', key: '2028-3', value: '123' });
  const undone = receiptPlanReducer(later, { type: 'undo' });
  assert.deepEqual(undone.values, { ...before.values, '2028-3': '123' });
  assert.equal(undone.application, null);
  assert.equal(before.values['2027-1'], '70.1234');
});

test('undo preserves a later manual edit to an applied month and reports it', () => {
  const rows = simulate().months;
  const draft = draftFor(rows);
  draft.entries['2027-1'] = { selected: true, amount: '20' };
  draft.entries['2027-6'] = { selected: true, amount: '30' };
  const applied = receiptPlanReducer(createReceiptPlan(), applyAction(createReceiptPlan(), rows, draft));
  const edited = receiptPlanReducer(applied, { type: 'edit', key: '2027-1', value: '777' });
  const undone = receiptPlanReducer(edited, { type: 'undo' });
  assert.equal(undone.values['2027-1'], '777');
  assert.equal(undone.values['2027-6'], undefined);
  assert.ok(undone.notice.includes('2027-1'));
});

test('stale scenarios or changed receipts cannot apply an old suggestion', () => {
  const rows = simulate().months;
  const draft = draftFor(rows);
  draft.entries['2027-1'] = { selected: true, amount: '50' };
  const action = applyAction(createReceiptPlan(), rows, draft);
  const changedRows = simulate({ monthlyMargins: { '2027-8': 20 } }).months;
  assert.equal(receiptPlanReducer(createReceiptPlan(), { ...action, rows: changedRows }).application, null);
  const edited = receiptPlanReducer(createReceiptPlan(), { type: 'edit', key: '2027-2', value: '80' });
  assert.equal(receiptPlanReducer(edited, action).application, null);
});
