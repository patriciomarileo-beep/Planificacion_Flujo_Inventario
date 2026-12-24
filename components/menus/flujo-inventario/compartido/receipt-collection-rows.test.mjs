import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n) { if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}return n(s,c); } });
const { receiptCollectionRows } = await import('./receipt-collection-rows.ts');

test('collection rows sum selected brands for the chosen year and retain missing months', () => {
  const response = (name, months) => ({ collections: [{ collection: name, months }] });
  const rows = receiptCollectionRows([
    response('WINTER', [{ year: 2027, month: 1, value: 10.125, sources: ['CTO_ACUM_INGRESO'] }, { year: 2026, month: 1, value: 900 }]),
    response('WINTER', [{ year: 2027, month: 1, value: 20, sources: ['REPORTE_ACUMULATIVO_E'] }, { year: 2027, month: 2, value: 0 }]),
    response('OLD', [{ year: 2026, month: 1, value: 999 }]),
    response(null, [{ year: 2027, month: 1, value: -5 }]),
  ], 2027, [1, 2, 3]);
  assert.equal(rows.length, 2);
  const winter = rows.find(row => row.label === 'WINTER');
  assert.deepEqual(winter.cells.map(cell => cell.value), [30.125, 0, null]);
  assert.equal(winter.cells[2].showEmptyLabel, true);
  assert.match(winter.cells[0].provenance, /CTO_ACUM_INGRESO.*REPORTE_ACUMULATIVO_E/);
  assert.equal(rows.find(row => row.label === 'Sin colección').cells[0].value, -5);
});

test('combines known season and year variants across brands and months', () => {
  const rows = receiptCollectionRows([
    { collections: [{ collection: 'VERANO2026', months: [{ year: 2026, month: 1, value: 10 }] }] },
    { collections: [{ collection: 'VERANO 2026', months: [{ year: 2026, month: 1, value: 20 }, { year: 2026, month: 2, value: 4 }] }] },
  ], 2026, [1, 2]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'VERANO 2026');
  assert.deepEqual(rows[0].cells.map(cell => cell.value), [30, 4]);
});

test('hides collections with only zero or missing monthly values after consolidating brands', () => {
  const response = (collection, months) => ({ collections: [{ collection, months }] });
  const rows = receiptCollectionRows([
    response('ZERO', [{ year: 2027, month: 1, value: 0 }, { year: 2027, month: 2, value: null }]),
    response('CANCELLED', [{ year: 2027, month: 1, value: 10 }]),
    response('CANCELLED', [{ year: 2027, month: 1, value: -10 }]),
    response('MOVEMENT', [{ year: 2027, month: 1, value: 0 }, { year: 2027, month: 2, value: -1 }]),
  ], 2027, [1, 2]);
  assert.deepEqual(rows.map(row => row.label), ['MOVEMENT']);
  assert.deepEqual(rows[0].cells.map(cell => cell.value), [0, -1]);
});
