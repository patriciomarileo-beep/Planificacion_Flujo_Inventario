import test from 'node:test';
import assert from 'node:assert/strict';
import { consolidateCollectionPurchases } from './consolidated-collection-purchases.ts';

test('collection purchases add brands by collection, class and month and retain pending amounts', () => {
  const response = (brand, classes) => ({ source:'bigquery', brand, className:'__TOTAL_BRAND__', year:2027,
    collections:[{ collection:'INVIERNO 2027', classes }] });
  const group = (className, values) => ({ className, months: values.map((value, index) => ({ month:index+1, value })) });
  const first = response('A', [group('CALZADO',[10,null]), group('VESTUARIO',[4,8])]);
  const second = response('B', [group('CALZADO',[20,5]), group('ACCESORIOS',[7])]);
  const before = structuredClone([first, second]);
  const result = consolidateCollectionPurchases([first, second], '__TOTAL_BRAND__', 2027);
  assert.equal(result.brand, 'MARCAS SELECCIONADAS');
  const classes = result.collections[0].classes;
  assert.equal(classes.find(item => item.className === 'CALZADO').months[0].value, 30);
  assert.equal(classes.find(item => item.className === 'CALZADO').months[1].value, null);
  assert.equal(classes.find(item => item.className === 'VESTUARIO').months[0].value, 4);
  assert.equal(classes.find(item => item.className === 'ACCESORIOS').months[0].value, 7);
  assert.deepEqual([first, second], before);
});
