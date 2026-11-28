import test from 'node:test';
import assert from 'node:assert/strict';
import { GTC_ALL, emptyGtcSelection, gtcValue, gtcLabel, gtcOptions, reconcileGtcSelection, isGtcDetailed, parseGtcBrand, isGtcCatalog } from './gtc-catalog.ts';

const row = (collection, gender, type) => ({ brand: 'TEST', className: 'CLASS', collection, gender, type, years: [2024, 2026] });
const rows = [row('A', 'X', 'ONE'), row('A', 'X', 'TWO'), row('B', 'X', 'ONE'), row('B', 'Y', 'THREE'), row(null, null, null), row('NO CLASIFICADO', 'X', 'ONE')];
test('options are actual unique combinations scoped to compatible parents', () => {
  const selection = { collection: gtcValue('A'), gender: gtcValue('X'), type: GTC_ALL };
  assert.deepEqual(gtcOptions([...rows, rows[0]], 'gender', selection), [gtcValue('X')]);
  assert.deepEqual(gtcOptions(rows, 'type', selection), [gtcValue('ONE'), gtcValue('TWO')]);
  assert.ok(!gtcOptions(rows, 'type', selection).includes(gtcValue('THREE')));
});
test('valid descendants survive parent changes while only invalid selections reset', () => {
  const compatible = { collection: gtcValue('B'), gender: gtcValue('X'), type: gtcValue('ONE') };
  assert.deepEqual(reconcileGtcSelection(rows, compatible), compatible);
  assert.deepEqual(reconcileGtcSelection(rows, { ...compatible, type: gtcValue('TWO') }), { ...compatible, type: GTC_ALL });
  assert.deepEqual(reconcileGtcSelection(rows, { collection: gtcValue('A'), gender: gtcValue('Y'), type: gtcValue('THREE') }),
    { collection: gtcValue('A'), gender: GTC_ALL, type: GTC_ALL });
  assert.deepEqual(reconcileGtcSelection([], compatible), emptyGtcSelection());
});
test('Todos, database NULL, NO CLASIFICADO and even reserved-looking real strings are distinct', () => {
  assert.equal(new Set([GTC_ALL, gtcValue(null), gtcValue('NO CLASIFICADO'), gtcValue(GTC_ALL)]).size, 4);
  assert.match(gtcLabel(gtcValue(null)), /nulo/);
  assert.equal(gtcLabel(gtcValue('NO CLASIFICADO')), 'NO CLASIFICADO');
  assert.equal(isGtcDetailed(emptyGtcSelection()), false);
  assert.equal(isGtcDetailed({ ...emptyGtcSelection(), gender: gtcValue(null) }), true);
});
test('catalog scope changes preserve a valid type after an invalid collection resets', () => {
  assert.deepEqual(reconcileGtcSelection([row('NEW', 'X', 'ONE')],
    { collection: gtcValue('OLD'), gender: gtcValue('X'), type: gtcValue('ONE') }),
    { collection: GTC_ALL, gender: gtcValue('X'), type: gtcValue('ONE') });
});
test('brand validation rejects missing, aggregate, oversized and control-character inputs', () => {
  assert.equal(parseGtcBrand(new URLSearchParams({ marca: ' caterpillar ' })), 'CATERPILLAR');
  for (const marca of ['', '__TOTAL__', 'x'.repeat(121), 'A\nB']) assert.equal(parseGtcBrand(new URLSearchParams({ marca })), null);
});
test('catalog payload validation rejects a late foreign brand and malformed dimensions', () => {
  const body = { source: 'bigquery', brand: 'TEST', combinations: rows, years: [2024, 2026], expiresAt: new Date(Date.now() + 60000).toISOString() };
  assert.equal(isGtcCatalog(body, 'TEST'), true);
  assert.equal(isGtcCatalog(body, 'OTHER'), false);
  assert.equal(isGtcCatalog({ ...body, combinations: [{ ...rows[0], gender: 3 }] }, 'TEST'), false);
});
