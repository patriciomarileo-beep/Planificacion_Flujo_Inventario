import assert from 'node:assert/strict';
import test from 'node:test';

import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { consolidateHistory, classHistoryCalendars } = await import('./consolidation.ts');

function row(brand, month, values = {}) {
  return {
    brand, month, className: 'CALZADO', collections: 1, distinctCollections: 1,
    opening: 0, receipts: 0, adjustments: 0, cost: 0, closing: 0, sales: 0,
    signalRows: 1, salesEvidence: 0, receiptsEvidence: 0,
    ...values,
  };
}

test('class calendars reuse the consolidated query rows with exact monetary amounts and individual month quality',()=>{
 const source=[row('KEDS',12,{opening:100_000_000,closing:100_000_000,cost:60_000_000,receipts:60_000_000}),
  row('KEDS',12,{className:'VESTUARIO',opening:300_000_000,closing:300_000_000,cost:120_000_000,receipts:120_000_000})];
 const before=structuredClone(source),classes=classHistoryCalendars(source,2026);
 assert.equal(classes.length,2);
 assert.equal(classes.find(group=>group.className==='CALZADO').rows[0].closing,100);
 assert.equal(classes.find(group=>group.className==='VESTUARIO').rows[0].cost,120);
 assert.ok(classes.every(group=>group.rows[0].quality==='observed'));
 assert.deepEqual(source,before);
});

test('sums brands within each month without adding stock across months', () => {
  const result = consolidateHistory([
    row('A', 1, { opening: 100_000_000, receipts: 20_000_000, cost: 10_000_000, closing: 110_000_000 }),
    row('B', 1, { opening: 50_000_000, receipts: 5_000_000, cost: 5_000_000, closing: 50_000_000 }),
    row('A', 2, { opening: 110_000_000, cost: 10_000_000, closing: 100_000_000 }),
    row('B', 2, { opening: 50_000_000, receipts: 10_000_000, closing: 60_000_000 }),
  ], 2025, { allBrands: true, allClasses: false });

  assert.deepEqual(result.rows.map(({ opening, receipts, cost, closing, quality }) =>
    ({ opening, receipts, cost, closing, quality })), [
    { opening: 150, receipts: 25, cost: 15, closing: 160, quality: 'observed' },
    { opening: 160, receipts: 10, cost: 10, closing: 160, quality: 'observed' },
  ]);
  assert.deepEqual(result.consolidation.contributingBrands, ['A', 'B']);
  assert.equal(result.consolidation.partialMonths, 0);
});

test('flags an absent brand-month and a repeated collection key', () => {
  const result = consolidateHistory([
    row('A', 1, { opening: 100, closing: 100, collections: 2, distinctCollections: 1 }),
    row('B', 1, { opening: 50, closing: 50 }),
    row('A', 2, { opening: 100, closing: 100 }),
  ], 2025, { allBrands: true, allClasses: false });

  assert.equal(result.rows[0].quality, 'unverified');
  assert.equal(result.rows[1].quality, 'unverified');
  assert.equal(result.consolidation.partialMonths, 2);
  assert.equal(result.consolidation.duplicateSegmentMonths, 1);
  assert.equal(result.consolidation.missingSegmentMonths, 1);
  assert.ok(result.warnings.some((warning) => warning.includes('posible duplicacion')));
});

test('keeps visible amounts but marks a zero-signal brand as partial', () => {
  const result = consolidateHistory([
    row('A', 7, { opening: 100, closing: 100 }),
    row('B', 7, { signalRows: 0 }),
  ], 2026, { allBrands: true, allClasses: false });

  assert.equal(result.rows[0].closing, 0.0001);
  assert.equal(result.consolidation.partialMonths, 1);
  assert.equal(result.consolidation.noSignalSegmentMonths, 1);
  assert.deepEqual(result.consolidation.contributingBrands, ['A']);
});

test('sums distinct classes of the same brand by month and tracks their provenance', () => {
  const result = consolidateHistory([
    row('ROCKFORD', 1, { className: 'CALZADO', opening: 100_000_000, receipts: 20_000_000, closing: 120_000_000 }),
    row('ROCKFORD', 1, { className: 'VESTUARIO', opening: 50_000_000, cost: 10_000_000, closing: 40_000_000 }),
    row('ROCKFORD', 2, { className: 'CALZADO', opening: 120_000_000, cost: 5_000_000, closing: 115_000_000 }),
    row('ROCKFORD', 2, { className: 'VESTUARIO', opening: 40_000_000, receipts: 5_000_000, closing: 45_000_000 }),
  ], 2025, { allBrands: false, allClasses: true });

  assert.deepEqual(result.rows.map(({ opening, receipts, cost, closing }) => ({ opening, receipts, cost, closing })), [
    { opening: 150, receipts: 20, cost: 10, closing: 160 },
    { opening: 160, receipts: 5, cost: 5, closing: 160 },
  ]);
  assert.deepEqual(result.consolidation.classes, ['CALZADO', 'VESTUARIO']);
  assert.equal(result.consolidation.duplicateSegmentMonths, 0);
  assert.equal(result.consolidation.partialMonths, 0);
});

test('includes but warns about a class without stock balances', () => {
  const result = consolidateHistory([
    row('A', 1, { className: 'CALZADO', opening: 100, closing: 100 }),
    row('A', 1, { className: 'DESPACHOS', signalRows: 0 }),
  ], 2025, { allBrands: true, allClasses: true });

  assert.deepEqual(result.consolidation.classesWithoutStock, ['DESPACHOS']);
  assert.equal(result.consolidation.partialMonths, 1);
  assert.ok(result.warnings.some((warning) => warning.includes('DESPACHOS')));
  assert.ok(result.warnings.some((warning) => warning.includes('no representa necesariamente')));
});
