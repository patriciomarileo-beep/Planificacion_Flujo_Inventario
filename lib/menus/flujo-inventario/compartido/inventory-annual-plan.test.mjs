import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { parseAnnualPlanFilters, validateAnnualPlanMonths, AnnualPlanValidationError } = await import('./inventory-annual-plan.ts');
const { createAnnualPlanStore, ANNUAL_PLAN_NUMBERS, AnnualPlanConflictError } = await import('./inventory-annual-plan-store.ts');

const filters = { year: 2027, brand: 'KEDS', className: 'CALZADO' };
const months = () => Array.from({ length: 12 }, (_, index) => ({ year: 2027, month: index + 1, phase: 'projection', readOnly: false,
  opening: 100, sales: 100, margin: 40, receipts: 60, adjustments: 0, cost: 60, closing: 100,
  previousYearSales: 80, variation: 25, inventoryDays: 50, coverageDays: null, gmroi: null, salesOrigin: 'PPTO (provisorio)', receiptsOrigin: 'Histórico', missing: [] }));
const databaseRows = (rows = months()) => rows.map(row => ({
  ANIO: row.year, MES: row.month, MARCA: filters.brand, CLASE: filters.className,
  ...Object.fromEntries(Object.entries(ANNUAL_PLAN_NUMBERS).map(([key, col]) => [col, row[key]])),
  DETALLE_JSON: JSON.stringify({ phase: row.phase, readOnly: row.readOnly, salesOrigin: row.salesOrigin, receiptsOrigin: row.receiptsOrigin,
    businessDetails: row.businessDetails, receiptCollectionDetails: row.receiptCollectionDetails, royaltyOverride: row.royaltyOverride, missing: row.missing }),
  ID_GUARDADO: 'revision-1', ACTUALIZADO_EN: { value: '2026-11-10T12:00:00.000Z' }, ACTUALIZADO_POR: 'planner@forus.cl',
}));

test('filters require one calendar year, brand and class; SQL-like text stays a parameter', () => {
  assert.deepEqual(parseAnnualPlanFilters({ year: '2027', brand: ' keds ', className: 'calzado' }), filters);
  for (const year of [null, '2027 OR 1=1', 2027.5, 1999, 2101]) assert.throws(() => parseAnnualPlanFilters({ ...filters, year }), AnnualPlanValidationError);
  for (const brand of ['', '__ALL_BRANDS__', 'a\nb']) assert.throws(() => parseAnnualPlanFilters({ ...filters, brand }), AnnualPlanValidationError);
  assert.equal(parseAnnualPlanFilters({ ...filters, brand: "x' OR TRUE" }).brand, "X' OR TRUE");
});

test('snapshot preserves pending values, true zeros, negative stock and source precision', () => {
  const rows = months(); rows[0] = { ...rows[0], sales: null, margin: null, cost: null, closing: null, inventoryDays: null, missing: ['venta base'] };
  rows[1] = { ...rows[1], sales: 0, receipts: 0, adjustments: -30, closing: -20, inventoryDays: -10 };
  rows[2].sales = 100.123456789;
  rows[3].margin = -25;
  const result = validateAnnualPlanMonths(rows.reverse(), 2027);
  assert.equal(result[0].sales, null); assert.equal(result[1].sales, 0); assert.equal(result[1].closing, -20);
  assert.equal(result[2].sales, 100.123456789); assert.equal(result[11].month, 12);
  assert.equal(result[3].margin, -25);
});

test('royalty overrides survive plan storage and reject invalid values', async () => {
  const original = months(); original[1].royaltyOverride = -8.123456; original[2].royaltyOverride = 0;
  let write;
  const store = createAnnualPlanStore({ async query(options) { write = options; return [[]]; } });
  await store.save(filters, original, { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  assert.equal(JSON.parse(JSON.parse(write.params.rowsJson)[1].detail).royaltyOverride, -8.123456);
  const restored = await createAnnualPlanStore({ async query() { return [databaseRows(original)]; } }).read(filters);
  assert.equal(restored.months[1].royaltyOverride, -8.123456);
  assert.equal(restored.months[2].royaltyOverride, 0);
  original[1].royaltyOverride = Infinity;
  assert.throws(() => validateAnnualPlanMonths(original, 2027), AnnualPlanValidationError);
});

test('visible royalty percentages are written to ROYALTY and read back with zero, negative and pending values', async () => {
  const original = months(); original[0].royalty = -10.2622275129; original[1].royalty = 0; original[2].royalty = null;
  let write;
  const store = createAnnualPlanStore({ async query(options) { write = options; return [[]]; } });
  const saved = await store.save(filters, original, { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  assert.equal(ANNUAL_PLAN_NUMBERS.royalty, 'ROYALTY');
  assert.match(write.query, /ROYALTY/);
  const encoded = JSON.parse(write.params.rowsJson);
  assert.equal(encoded[0].royalty, original[0].royalty);
  assert.equal(encoded[1].royalty, 0);
  assert.equal(encoded[2].royalty, null);
  assert.equal(saved.months[0].royalty, original[0].royalty);
  const restored = await createAnnualPlanStore({ async query() { return [databaseRows(original)]; } }).read(filters);
  assert.equal(restored.months[0].royalty, original[0].royalty);
  assert.equal(restored.months[1].royalty, 0);
  assert.equal(restored.months[2].royalty, null);
  original[0].royalty = Infinity;
  assert.throws(() => validateAnnualPlanMonths(original, 2027), AnnualPlanValidationError);
});

test('duplicate, missing, foreign-year and non-finite months cannot reach BigQuery', async () => {
  let writes = 0;
  const store = createAnnualPlanStore({ async query() { writes++; return [[]]; } });
  const invalid = [months().slice(1), [...months().slice(0, 11), months()[0]], months().map(row => ({ ...row, year: 2028 })),
    months().map(row => ({ ...row, sales: Number.NaN })), months().map(row => ({ ...row, receipts: -1 })), months().map(row => ({ ...row, margin: Infinity }))];
  for (const rows of invalid) await assert.rejects(store.save(filters, rows, { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null), AnnualPlanValidationError);
  assert.equal(writes, 0);
});

test('absence alone uses fallback, while permission, credential and corruption errors remain errors', async () => {
  assert.equal(await createAnnualPlanStore({ async query() { return [[]]; } }).read(filters), null);
  assert.equal(await createAnnualPlanStore({ async query() { throw Object.assign(new Error('not found'), { code: 404 }); } }).read(filters), null);
  for (const code of [400, 401, 403, 500]) await assert.rejects(createAnnualPlanStore({ async query() { throw Object.assign(new Error('unavailable'), { code }); } }).read(filters));
  const broken = [databaseRows().slice(1), [...databaseRows().slice(0, 11), databaseRows()[0]], databaseRows().map((row, i) => ({ ...row, ID_GUARDADO: i ? 'different' : row.ID_GUARDADO }))];
  for (const rows of broken) await assert.rejects(createAnnualPlanStore({ async query() { return [rows]; } }).read(filters));
});

test('reader restores the monthly sheet and its audit data for the exact scope', async () => {
  let options;
  const original = months(); original[3].closing = null; original[3].inventoryDays = null;
  const plan = await createAnnualPlanStore({ async query(value) { options = value; return [databaseRows(original)]; } }).read(filters);
  assert.deepEqual(plan.months, validateAnnualPlanMonths(original, 2027));
  assert.deepEqual(options.params, filters); assert.match(options.query, /ANIO = @year AND MARCA = @brand AND CLASE = @className/);
  assert.equal(options.useQueryCache, false);
  assert.equal(plan.updatedBy, 'planner@forus.cl'); assert.equal(plan.id, 'revision-1');
});

test('save is a scoped atomic replacement with a revision check and server-owned audit identity', async () => {
  const calls = [];
  const store = createAnnualPlanStore({ async query(options) { calls.push(options); return [[]]; } });
  const first = await store.save(filters, months(), { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  const second = await store.save(filters, months(), { email: 'other@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, first.id);
  assert.notEqual(first.id, second.id); assert.equal(calls.length, 2);
  assert.match(calls[0].query, /BEGIN TRANSACTION;[\s\S]*ASSERT[\s\S]*DELETE FROM[\s\S]*INSERT INTO[\s\S]*COMMIT TRANSACTION;/);
  assert.equal(calls[0].params.expectedId, ''); assert.equal(calls[1].params.expectedId, first.id);
  assert.equal(calls[1].params.updatedBy, 'other@forus.cl'); assert.equal(JSON.parse(calls[1].params.rowsJson).length, 12);
  assert.equal(calls[1].params.year, 2027); assert.equal(calls[1].params.brand, 'KEDS'); assert.equal(calls[1].params.className, 'CALZADO');
  assert.ok(!calls[1].query.includes('other@forus.cl'));
});

test('stale or concurrently edited plans report a conflict; failed writes never return success', async () => {
  const store = createAnnualPlanStore({ async query() { throw new Error('ANNUAL_PLAN_CONFLICT'); } });
  await assert.rejects(store.save(filters, months(), { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, 'old'), AnnualPlanConflictError);
  await assert.rejects(createAnnualPlanStore({ async query() { throw new Error('permission denied'); } }).save(filters, months(), { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null), /permission denied/);
});

test('edited businesses survive annual-plan save/read with names, precision and pending drafts intact', async () => {
  const original = months();
  original[2] = { ...original[2], sales: null, cost: null, margin: null, closing: null };
  original[2].businessDetails = [
    { name: 'ONLINE', sales: 123.456789, cost: 74.0740734, margin: 40, drafts: { sales: '123.456789' } },
    { name: null, sales: null, cost: null, margin: 30, drafts: { sales: '' } },
  ];
  let write;
  const store = createAnnualPlanStore({ async query(options) { write = options; return [[]]; } });
  const result = await store.save(filters, original, { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  const encoded = JSON.parse(JSON.parse(write.params.rowsJson)[2].detail);
  assert.deepEqual(encoded.businessDetails, original[2].businessDetails);
  assert.deepEqual(result.months[2].businessDetails, original[2].businessDetails);
  const restored = await createAnnualPlanStore({ async query() { return [databaseRows(original)]; } }).read(filters);
  assert.deepEqual(restored.months[2].businessDetails, original[2].businessDetails);
  original[2].businessDetails[0].drafts.sales = '-1';
  await assert.rejects(store.save(filters, original, { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null), AnnualPlanValidationError);
});

test('receipt collection details are validated and survive save and read independently of the total', async () => {
  const original = months();
  original[11].receiptCollectionDetails = [{ collection: 'INVIERNO 2027', value: 809.547992, sources: ['REPORTE_ACUMULATIVO_E'] },
    { collection: null, value: 0, sources: ['CTO_ACUM_INGRESO'] }];
  let write;
  const result = await createAnnualPlanStore({ async query(options) { write = options; return [[]]; } }).save(filters, original,
    { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  assert.deepEqual(JSON.parse(JSON.parse(write.params.rowsJson)[11].detail).receiptCollectionDetails, original[11].receiptCollectionDetails);
  assert.equal(result.months[11].receipts, 60);
  const restored = await createAnnualPlanStore({ async query() { return [databaseRows(original)]; } }).read(filters);
  assert.deepEqual(restored.months[11].receiptCollectionDetails, original[11].receiptCollectionDetails);
  for (const invalid of [[{ collection: 'X', value: Infinity, sources: [] }], [{ collection: 'X', value: 1, sources: [] }, { collection: 'X', value: 2, sources: [] }], [{ collection: 'X', value: 1, sources: [42] }]]) {
    original[11].receiptCollectionDetails = invalid;
    assert.throws(() => validateAnnualPlanMonths(original, 2027), AnnualPlanValidationError);
  }
});

test('manual collection amounts must sum to the saved monthly receipts', () => {
  const data = months();
  data[11].receiptCollectionDetails = [{ collection: 'A', value: 10.25, sources: ['MANUAL'] }, { collection: 'B', value: 20.5, sources: ['REPORTE_ACUMULATIVO_E'] }];
  assert.throws(() => validateAnnualPlanMonths(data, 2027), /suma de las colecciones/);
  data[11].receipts = 30.75;
  assert.equal(validateAnnualPlanMonths(data, 2027)[11].receipts, 30.75);
});

test('inconsistent totals cannot be saved alongside an edited business distribution', async () => {
  const original = months();
  original[0].businessDetails = [{ name: 'ONLINE', sales: 150, cost: 90, margin: 40 }];
  const store = createAnnualPlanStore({ async query() { assert.fail('Invalid totals must not reach BigQuery'); } });
  await assert.rejects(store.save(filters, original, { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null), /no coincide/);
});

test('brand reads retrieve all classes and years once, preserving separate snapshots and stored references', async () => {
  const footwear = databaseRows(), clothes = databaseRows(months().map(row => ({ ...row, sales: 250, previousYearSales: 200 })))
    .map(row => ({ ...row, CLASE: 'VESTUARIO', ID_GUARDADO: 'revision-2' }));
  const prior = databaseRows(months().map(row => ({ ...row, year: 2026, sales: 80 })))
    .map(row => ({ ...row, ID_GUARDADO: 'revision-2026' }));
  const calls = [];
  const store = createAnnualPlanStore({ async query(options) { calls.push(options); return [[...footwear, ...clothes, ...prior]]; } });
  const plans = await store.readBrand({ brand: 'KEDS', years: [2026, 2027] });
  assert.equal(calls.length, 1); assert.deepEqual(calls[0].params, { brand: 'KEDS', years: [2026, 2027] });
  assert.match(calls[0].query, /MARCA = @brand AND ANIO IN UNNEST\(@years\)/);
  assert.equal(calls[0].useQueryCache, false);
  assert.equal(plans.length, 3);
  assert.equal(plans.find(plan => plan.className === 'VESTUARIO').months[0].previousYearSales, 200);
  assert.equal(plans.find(plan => plan.year === 2026).months[0].sales, 80);
});

test('brand reads reject a corrupt class, foreign scopes and permission errors instead of showing a partial total', async () => {
  for (const rows of [databaseRows().slice(1), databaseRows().map(row => ({ ...row, MARCA: 'OTRA' })),
    databaseRows().map(row => ({ ...row, ANIO: 2029 })), databaseRows().map(row => ({ ...row, CLASE: '__TOTAL_BRAND__' }))]) {
    await assert.rejects(createAnnualPlanStore({ async query() { return [rows]; } }).readBrand({ brand: 'KEDS', years: [2027] }));
  }
  assert.deepEqual(await createAnnualPlanStore({ async query() { return [[]]; } }).readBrand({ brand: 'KEDS', years: [2027] }), []);
  assert.deepEqual(await createAnnualPlanStore({ async query() { throw Object.assign(new Error('absent'), { code: 404 }); } }).readBrand({ brand: 'KEDS', years: [2027] }), []);
  await assert.rejects(createAnnualPlanStore({ async query() { throw Object.assign(new Error('denied'), { code: 403 }); } }).readBrand({ brand: 'KEDS', years: [2027] }), /denied/);
});
