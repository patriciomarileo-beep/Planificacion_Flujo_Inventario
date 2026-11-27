import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { inventoryCatalogQuery, inventoryCatalogResponse } = await import('./reader.ts');

test('only the brand list changes to Toolbox; class, year and movements remain historical', () => {
  const { query, params } = inventoryCatalogQuery(null);
  const [brands, history] = query.split('), history AS (');
  assert.match(brands, /TB_CONSOLIDADA_TOOLBOX_CL/);
  assert.doesNotMatch(brands, /TB_PLAN_FLUJO_INVENTARIO|CLASE|ANIO/);
  assert.match(history, /TB_PLAN_FLUJO_INVENTARIO/);
  assert.match(history, /UPPER\(TRIM\(CLASE\)\) AS className, ANIO AS year/);
  assert.match(history, /CTO_ACUM_INGRESO != 0 OR COSTO != 0/);
  assert.match(query, /FROM brands LEFT JOIN history ON history.brand = brands.brand/);
  assert.deepEqual(params, { blank: '' });
});

test('authorized brands are parameterized before joining history; an empty assignment returns no brands', () => {
  const scope = ["KEDS' OR TRUE --"];
  const { query, params } = inventoryCatalogQuery(scope);
  assert.match(query, /UPPER\(TRIM\(MARCA\)\) IN UNNEST\(@allowedBrands\)/);
  assert.match(query, /UPPER\(TRIM\(MARCA\)\) IN \(SELECT brand FROM brands\)/);
  assert.equal(query.includes(scope[0]), false);
  assert.deepEqual(params.allowedBrands, scope);
  assert.match(inventoryCatalogQuery([]).query, /AND FALSE/);
  assert.equal(inventoryCatalogQuery([]).params.allowedBrands, undefined);
});

test('Toolbox-only brands remain selectable without creating historical classes or years', () => {
  const rows = [
    { brand: 'CATERPILLAR', className: 'CALZADO', year: 2025, rowCount: 12, monthsWithMovements: 10 },
    { brand: 'CATERPILLAR', className: 'CALZADO', year: 2026, rowCount: 12, monthsWithMovements: 6 },
    { brand: 'NEW BRAND', className: null, year: null, rowCount: 0, monthsWithMovements: 0 },
  ];
  const before = structuredClone(rows), result = inventoryCatalogResponse(rows);
  assert.deepEqual(result.brands, ['CATERPILLAR', 'NEW BRAND']);
  assert.deepEqual(result.combinations, rows.slice(0, 2));
  assert.equal(result.combinations.some(row => row.brand === 'NEW BRAND'), false);
  assert.deepEqual(inventoryCatalogResponse([]), { source: 'bigquery', brands: [], combinations: [] });
  assert.deepEqual(rows, before);
});
