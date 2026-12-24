import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n) { if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}return n(s,c); } });
const { collectionDraftKey, collectionMonthTotal, effectiveCollectionResponse } = await import('./receipt-collection-editing.ts');
import { receiptCollectionSnapshot } from './receipt-collection-snapshot.ts';

test('collection edits combine stored values, source amounts and new collections for the selected month', () => {
  const source = { brand: 'CATERPILLAR', className: 'CALZADO', source: 'bigquery', months: [], collections: [
    { collection: 'VERANO', months: [{ year: 2026, month: 12, value: 21.773733, sources: ['REPORTE_ACUMULATIVO_E'] }] },
    { collection: 'INVIERNO', months: [{ year: 2026, month: 12, value: 809.547992, sources: ['REPORTE_ACUMULATIVO_E'] }] },
  ] };
  const drafts = { [collectionDraftKey(2026, 12, 'INVIERNO')]: '900.125', [collectionDraftKey(2026, 12, 'OTRA')]: '0' };
  const result = effectiveCollectionResponse(source, 2026, [], drafts);
  assert.equal(collectionMonthTotal(result, 2026, 12), 921.898733);
  assert.deepEqual(receiptCollectionSnapshot(result, 2026, 12), [
    { collection: 'VERANO', value: 21.773733, sources: ['REPORTE_ACUMULATIVO_E'] },
    { collection: 'INVIERNO', value: 900.125, sources: ['MANUAL'] },
    { collection: 'OTRA', value: 0, sources: ['MANUAL'] },
  ]);
  const restored = effectiveCollectionResponse(source, 2026, [{ year: 2026, month: 12, receiptCollectionDetails: receiptCollectionSnapshot(result, 2026, 12) }], {});
  assert.equal(collectionMonthTotal(restored, 2026, 12), 921.898733);
  assert.deepEqual(receiptCollectionSnapshot(restored, 2026, 12), receiptCollectionSnapshot(result, 2026, 12));
});

test('season and year spelling variants preserve source, saved, and edited amounts', () => {
  const source = { brand: 'HUSH PUPPIES', className: 'CALZADO', source: 'bigquery', months: [], collections: [
    { collection: 'VERANO2026', months: [{ year: 2026, month: 12, value: 10, sources: ['CTO_ACUM_INGRESO'] }] },
    { collection: 'VERANO 2026', months: [{ year: 2026, month: 12, value: 20, sources: ['REPORTE_ACUMULATIVO_E'] }] },
    { collection: 'OTRA 2026', months: [{ year: 2026, month: 12, value: 7 }] },
    { collection: 'OTRA2026', months: [{ year: 2026, month: 12, value: 8 }] },
  ] };
  const result = effectiveCollectionResponse(source, 2026, [], {});
  assert.equal(result.collections.length, 3);
  assert.equal(result.collections.find(g => g.collection === 'VERANO 2026').months[11].value, 30);
  assert.equal(collectionMonthTotal(result, 2026, 12), 45);
  const saved = [{ year: 2026, month: 12, receiptCollectionDetails: [
    { collection: 'VERANO2026', value: 3, sources: ['CTO_ACUM_INGRESO'] },
    { collection: 'VERANO 2026', value: 4, sources: ['MANUAL'] },
  ] }];
  const restored = effectiveCollectionResponse(source, 2026, saved, {});
  assert.equal(restored.collections.find(g => g.collection === 'VERANO 2026').months[11].value, 7);
  assert.deepEqual(restored.collections.find(g => g.collection === 'VERANO 2026').months[11].sources, ['CTO_ACUM_INGRESO', 'MANUAL']);
  const edited = effectiveCollectionResponse(source, 2026, saved, { [collectionDraftKey(2026, 12, 'VERANO 2026')]: '12' });
  assert.equal(collectionMonthTotal(edited, 2026, 12), 12);
});
