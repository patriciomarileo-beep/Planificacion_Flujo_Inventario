import test from 'node:test';
import assert from 'node:assert/strict';
import { allBrandsCalendars } from './all-brands-calendars.ts';

const row = (sales, cost, overrides = {}) => ({ year: 2027, month: 1, phase: 'projection', opening: 30, sales, cost,
  receipts: 10, adjustments: 0, closing: 40, margin: 0, salesOrigin: '', receiptsOrigin: '', missing: [], ...overrides });

test('sums brand amounts and recomputes the margin from consolidated sales and costs', () => {
  const [total] = allBrandsCalendars([{ brand: 'A', months: [row(100, 50)] }, { brand: 'B', months: [row(300, 240)] }], [2027]);
  assert.equal(total.sales, 400);
  assert.equal(total.cost, 290);
  assert.ok(Math.abs(total.margin - 27.5) < 1e-10);
  assert.equal(total.opening, 60);
  assert.equal(total.readOnly, true);
});

test('missing brand months and null values remain pending, while true zeros contribute zero', () => {
  const totals = allBrandsCalendars([{ brand: 'A', months: [row(0, 0)] }, { brand: 'B', months: [row(100, null)] }], [2027]);
  assert.equal(totals[0].sales, 100);
  assert.equal(totals[0].cost, null);
  assert.equal(totals[0].margin, null);
  assert.equal(totals[1].sales, null);
  assert.ok(totals[1].missing.length > 0);
  assert.equal(allBrandsCalendars([], [2027]).length, 0);
});

test('rejects duplicated brands or months to prevent double counting', () => {
  assert.throws(() => allBrandsCalendars([{ brand: 'A', months: [] }, { brand: 'A', months: [] }], [2027]), /duplicada/);
  assert.throws(() => allBrandsCalendars([{ brand: 'A', months: [row(1, 1), row(1, 1)] }], [2027]), /duplicado/);
});

test('zero fallback retains available amounts from other brands and records missing sources', () => {
  const [total] = allBrandsCalendars([{ brand:'ANON', months:[row(null, null)] },
    { brand:'7VEINTE', months:[row(300, 200)] }, { brand:'BLUE BANANA', months:[row(100, 50)] },
    { brand:'BURTON', months:[row(50, 40)] }], [2027], { missingAsZero:true });
  assert.equal(total.sales, 450);
  assert.equal(total.cost, 290);
  assert.ok(Math.abs(total.margin - (1 - 290 / 450) * 100) < 1e-10);
  assert.match(total.sourceLabel, /ANON: sales, cost/);
});
