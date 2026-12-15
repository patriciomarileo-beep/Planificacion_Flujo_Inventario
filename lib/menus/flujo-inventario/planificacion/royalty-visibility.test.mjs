import test from 'node:test';
import assert from 'node:assert/strict';
import { showRoyalty } from './royalty-visibility.ts';

test('royalty is available only for the requested brand and class combinations', () => {
  const allowed = [
    ['CATERPILLAR', 'CALZADO'], ['MERRELL', 'CALZADO'], ['HUSH PUPPIES', 'CALZADO'],
    ['HUSH PUPPIES KIDS', 'VESTUARIO'], ['UNDER ARMOUR', 'ACCESORIOS'],
  ];
  for (const [brand, className] of allowed) {
    assert.equal(showRoyalty(` ${brand.toLowerCase()} `, ` ${className.toLowerCase()} `), true);
    assert.equal(showRoyalty(brand, '__TOTAL_BRAND__'), false);
    assert.equal(showRoyalty(brand, className === 'CALZADO' ? 'VESTUARIO' : 'CALZADO'), false);
  }
  assert.equal(showRoyalty('ANON', 'ACCESORIOS'), false);
});
