import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionDraftKey, collectionMonthTotal, effectiveCollectionResponse } from './receipt-collection-editing.ts';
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
