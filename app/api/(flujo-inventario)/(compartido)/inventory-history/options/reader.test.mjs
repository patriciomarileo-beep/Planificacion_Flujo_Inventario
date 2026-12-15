import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { inventoryCatalogQuery, inventoryCatalogResponse, EXCLUDED_FILTER_BRANDS } = await import('./reader.ts');

test('brands use Toolbox from 2024 onward; class, year and movements remain historical', () => {
  const { query, params } = inventoryCatalogQuery(null);
  const [brands, history] = query.split('), history AS (');
  assert.match(brands, /TB_CONSOLIDADA_TOOLBOX_CL/);
  assert.doesNotMatch(brands, /TB_PLAN_FLUJO_INVENTARIO|CLASE|ANIO/);
  assert.match(brands, /SAFE_CAST\(ANO AS INT64\) >= @minBrandYear/);
  assert.doesNotMatch(brands, /\bBETWEEN\b|\bANO\b\s*(?:<=|<|=)/);
  assert.match(history, /TB_PLAN_FLUJO_INVENTARIO/);
  assert.match(history, /UPPER\(TRIM\(CLASE\)\) AS className, ANIO AS year/);
  assert.match(history, /CTO_ACUM_INGRESO != 0 OR COSTO != 0/);
  assert.match(history, /UPPER\(TRIM\(CLASE\)\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
  assert.match(query, /FROM brands INNER JOIN history ON history.brand = brands.brand/);
  assert.match(brands, /UPPER\(TRIM\(MARCA\)\) NOT IN UNNEST\(@excludedBrands\)/);
  assert.deepEqual(params, { blank: '', minBrandYear: 2024, excludedBrands: [...EXCLUDED_FILTER_BRANDS] });
});

test('the nine requested brands are excluded even from assigned-brand scopes', () => {
  const expected = ['BROOKS', 'CAPSLAB', 'CEBE', 'CHURCHS', 'JUST SMILE', 'PASQUALINI', 'SPERRY TOP SIDER', 'STANCE', 'WE LOVE SHOES'];
  assert.deepEqual([...EXCLUDED_FILTER_BRANDS], expected);
  for (const scope of [null, ['BROOKS', 'CATERPILLAR'], []]) {
    const { query, params } = inventoryCatalogQuery(scope);
    assert.match(query, /NOT IN UNNEST\(@excludedBrands\)/);
    assert.deepEqual(params.excludedBrands, expected);
  }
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

test('only brands with selectable historical classes and years are returned, even without movements', () => {
  const rows = [
    { brand: 'CATERPILLAR', className: 'CALZADO', year: 2025, rowCount: 12, monthsWithMovements: 10 },
    { brand: 'CATERPILLAR', className: 'CALZADO', year: 2026, rowCount: 12, monthsWithMovements: 6 },
    { brand: 'ROCKFORD', className: 'VESTUARIO', year: 2026, rowCount: 12, monthsWithMovements: 0 },
    { brand: 'NEW BRAND', className: null, year: null, rowCount: 0, monthsWithMovements: 0 },
    { brand: 'BLANK CLASS', className: '   ', year: 2026, rowCount: 12, monthsWithMovements: 0 },
    { brand: 'NO YEAR', className: 'CALZADO', year: null, rowCount: 0, monthsWithMovements: 0 },
    { brand: 'CATERPILLAR', className: ' servicios ', year: 2026, rowCount: 12, monthsWithMovements: 5 },
    { brand: 'SOLO SERVICIOS', className: 'SERVICIOS', year: 2026, rowCount: 12, monthsWithMovements: 5 },
    { brand: 'CATERPILLAR', className: ' uniformes ', year: 2026, rowCount: 12, monthsWithMovements: 5 },
    { brand: 'SOLO UNIFORMES', className: 'UNIFORMES', year: 2026, rowCount: 12, monthsWithMovements: 5 },
  ];
  const before = structuredClone(rows), result = inventoryCatalogResponse(rows);
  assert.deepEqual(result.brands, ['CATERPILLAR', 'ROCKFORD']);
  assert.deepEqual(result.combinations, rows.slice(0, 3));
  assert.ok(result.brands.every(brand => result.combinations.some(row => row.brand === brand && row.className.trim())));
  assert.deepEqual(inventoryCatalogResponse([]), { source: 'bigquery', brands: [], combinations: [] });
  assert.deepEqual(rows, before);
});
