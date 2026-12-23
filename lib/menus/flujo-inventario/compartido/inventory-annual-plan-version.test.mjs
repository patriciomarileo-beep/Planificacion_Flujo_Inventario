import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolveTypeScriptImport } from '../../../../scripts/compartido/resolve-typescript-import.mjs';
registerHooks({ resolve: resolveTypeScriptImport });
const { AnnualPlanValidationError } = await import('./inventory-annual-plan.ts');
const { parseAnnualVersionFilters, validateVersionDescription, validateVersionMonths, confirmedAnnualVersion, ANNUAL_PLAN_VERSION_TABLE } = await import('./inventory-annual-plan-version.ts');
const { createAnnualPlanVersionStore, ANNUAL_PLAN_VERSION_SCHEMA, ANNUAL_VERSION_NUMBERS } = await import('./inventory-annual-plan-version-store.ts');
const filters = { year: 2027, brand: 'KEDS', className: 'CALZADO' };
const months = () => Array.from({ length: 12 }, (_, index) => ({ year: 2027, month: index + 1, phase: 'projection', readOnly: false,
  opening: 100, sales: 100.123456789, margin: 40, receipts: 0, adjustments: -30, cost: 60, closing: -20,
  previousYearSales: 80, variation: 25, inventoryDays: -10, coverageDays: null, gmroi: null,
  accountingMarginAmount: -5, accountingMarginPct: -5 / 100.123456789 * 100,
  salesOrigin: 'Manual', receiptsOrigin: 'Toolbox', missing: [] }));

test('version filters preserve the exact selected year and allow TODAS without broadening brand access', () => {
  assert.deepEqual(parseAnnualVersionFilters({ year: '2027', brand: ' keds ', className: 'calzado' }), filters);
  assert.equal(parseAnnualVersionFilters({ ...filters, className: '__TOTAL_BRAND__' }).className, '__TOTAL_BRAND__');
  for (const invalid of [{ ...filters, year: 2027.5 }, { ...filters, className: '__OTHER__' }, { ...filters, brand: '__ALL_BRANDS__' }]) {
    assert.throws(() => parseAnnualVersionFilters(invalid), AnnualPlanValidationError);
  }
  assert.equal(ANNUAL_PLAN_VERSION_TABLE, 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_VERSION');
  for (const name of ['ID_VERSION', 'CREADO_EN', 'CREADO_POR', 'DESCRIPCION', 'MARGEN_CONTABLE_PCT', 'ROYALTY']) {
    assert.ok(ANNUAL_PLAN_VERSION_SCHEMA.some(field => field.name === name));
  }
});

test('version royalty is stored in its column and old JSON values remain readable', async () => {
  const original = months(); original[0].royalty = -10.2622275; original[1].royalty = 0; original[2].royalty = null;
  original[11].receiptCollectionDetails = [{ collection: 'INVIERNO 2027', value: 809.547992, sources: ['REPORTE_ACUMULATIVO_E'] }];
  let write;
  const store = createAnnualPlanVersionStore({ async query(options) { write = options; return [[]]; } });
  const saved = await store.save(filters, original, 'Royalty', { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' });
  assert.equal(ANNUAL_VERSION_NUMBERS.royalty, 'ROYALTY');
  assert.match(write.query, /ROYALTY/);
  const encoded = JSON.parse(write.params.rowsJson);
  assert.deepEqual(JSON.parse(encoded[11].detail).receiptCollectionDetails, original[11].receiptCollectionDetails);
  assert.equal(encoded[0].royalty, -10.2622275);
  assert.equal(encoded[1].royalty, 0);
  assert.equal(encoded[2].royalty, null);
  const rows = original.map(point => ({ ANIO: point.year, MES: point.month, MARCA: filters.brand, CLASE: filters.className,
    ID_VERSION: saved.id, CREADO_EN: saved.createdAt, CREADO_POR: saved.createdBy, DESCRIPCION: saved.description,
    DETALLE_JSON: JSON.stringify({ phase: point.phase, readOnly: point.readOnly, salesOrigin: point.salesOrigin,
      receiptsOrigin: point.receiptsOrigin, receiptCollectionDetails: point.receiptCollectionDetails, missing: point.missing, ...(point.month === 4 ? { royalty: -3.5 } : {}) }),
    ...Object.fromEntries(Object.entries(ANNUAL_VERSION_NUMBERS).map(([key, column]) => [column, point[key] ?? null])),
  }));
  const restored = await createAnnualPlanVersionStore({ async query() { return [rows]; } }).read(filters, saved.id);
  assert.equal(restored.months[0].royalty, -10.2622275);
  assert.equal(restored.months[1].royalty, 0);
  assert.equal(restored.months[2].royalty, null);
  assert.equal(restored.months[3].royalty, -3.5);
  assert.deepEqual(restored.months[11].receiptCollectionDetails, original[11].receiptCollectionDetails);
});

test('descriptions require meaningful bounded text and preserve multiline user descriptions', () => {
  assert.equal(validateVersionDescription('  Compras\nDiciembre  '), 'Compras\nDiciembre');
  for (const value of [null, {}, '', '   ', 'x'.repeat(2001), 'x\u0000']) assert.throws(() => validateVersionDescription(value), AnnualPlanValidationError);
});

test('versions require twelve unique months with matching year and finite accounting amounts', async () => {
  let queries = 0;
  const store = createAnnualPlanVersionStore({ async query() { queries++; return [[]]; } });
  for (const raw of [months().slice(1), [...months().slice(1), months()[1]], months().map(point => ({ ...point, year: 2028 })),
    months().map(point => ({ ...point, accountingMarginPct: Infinity }))]) {
    await assert.rejects(store.save(filters, raw, 'Revisión', { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }), AnnualPlanValidationError);
  }
  await assert.rejects(store.save(filters, months(), '', { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }), AnnualPlanValidationError);
  assert.equal(queries, 0);
  assert.equal(validateVersionMonths(months().reverse(), 2027)[0].month, 1);
});

test('each save appends twelve rows atomically with a distinct server UUID and preserves previous versions and precision', async () => {
  const calls = [];
  const store = createAnnualPlanVersionStore({ async query(options) { calls.push(options); return [[]]; } });
  const original = months(); original[0].sales = null; original[0].accountingMarginPct = null;
  const first = await store.save(filters, original, 'Inicial', { email: 'first@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' });
  const second = await store.save(filters, months(), "Revisión ' diciembre", { email: 'second@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' });
  assert.notEqual(first.id, second.id);
  for (const call of calls) {
    assert.match(call.query, /INSERT INTO[\s\S]*FROM UNNEST/);
    assert.doesNotMatch(call.query, /DELETE|UPDATE|MERGE/);
    assert.equal(JSON.parse(call.params.rowsJson).length, 12);
  }
  assert.equal(calls[0].params.createdBy, 'first@forus.cl');
  assert.equal(calls[1].params.createdBy, 'second@forus.cl');
  assert.ok(!calls[1].query.includes(second.description));
  assert.equal(JSON.parse(calls[0].params.rowsJson)[0].sales, null);
  assert.equal(second.months[1].sales, 100.123456789);
  assert.equal(second.months[1].receipts, 0);
  assert.equal(second.months[1].closing, -20);
  assert.deepEqual(confirmedAnnualVersion(second, filters), second);
  assert.throws(() => confirmedAnnualVersion(second, { ...filters, year: 2028 }));
});

test('lists are scoped by year, brand and class and reject incomplete versions instead of presenting valid history', async () => {
  const metadata = { ID_VERSION: 'f8319b85-283e-4329-8da1-f60cb9d3d30c', CREADO_EN: { value: '2026-12-01T12:00:00Z' },
    CREADO_POR: 'planner@forus.cl', DESCRIPCION: 'Base', MESES: 12, MESES_DISTINTOS: 12, MES_MIN: 1, MES_MAX: 12, METADATOS_DISTINTOS: 1 };
  let query;
  const versions = await createAnnualPlanVersionStore({ async query(options) { query = options; return [[metadata]]; } }).list(filters);
  assert.deepEqual(query.params, filters); assert.equal(query.useQueryCache, false);
  assert.match(query.query, /ANIO = @year AND MARCA = @brand AND CLASE = @className/);
  assert.equal(versions[0].createdBy, 'planner@forus.cl');
  for (const change of [{ MESES: 11 }, { MESES_DISTINTOS: 11 }, { METADATOS_DISTINTOS: 2 }]) {
    await assert.rejects(createAnnualPlanVersionStore({ async query() { return [[{ ...metadata, ...change }]]; } }).list(filters));
  }
});

test('write or read failures never confirm success or fabricate an empty version history', async () => {
  const store = createAnnualPlanVersionStore({ async query() { throw new Error('permission denied'); } });
  await assert.rejects(store.save(filters, months(), 'Base', { email: 'planner@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }), /permission denied/);
  await assert.rejects(store.list(filters), /permission denied/);
});

test('selected version reads restore the exact twelve saved records, author and description within the filter scope', async () => {
  const id = 'f8319b85-283e-4329-8da1-f60cb9d3d30c';
  const original = months(); original[0].sales = null; original[0].coverageDays = 123.456789;
  const rows = original.map(point => ({ ANIO: point.year, MES: point.month, MARCA: 'KEDS', CLASE: 'CALZADO',
    ID_VERSION: id, CREADO_EN: { value: '2026-12-01T12:00:00Z' }, CREADO_POR: 'planner@forus.cl', DESCRIPCION: 'Revisión de compras',
    DETALLE_JSON: JSON.stringify({ phase: point.phase, readOnly: point.readOnly, salesOrigin: point.salesOrigin, receiptsOrigin: point.receiptsOrigin, missing: point.missing }),
    ...Object.fromEntries(Object.entries(ANNUAL_VERSION_NUMBERS).map(([key, column]) => [column, point[key]])),
  }));
  let query;
  const store = createAnnualPlanVersionStore({ async query(options) { query = options; return [rows]; } });
  const restored = await store.read(filters, id);
  assert.deepEqual(query.params, { ...filters, id });
  assert.match(query.query, /ANIO = @year AND MARCA = @brand AND CLASE = @className AND ID_VERSION = @id/);
  assert.equal(query.useQueryCache, false);
  assert.equal(restored.id, id); assert.equal(restored.createdBy, 'planner@forus.cl');
  assert.equal(restored.description, 'Revisión de compras');
  assert.deepEqual(restored.months, validateVersionMonths(original, 2027));
  for (const broken of [rows.slice(1), [...rows.slice(1), rows[1]], rows.map(point => ({ ...point, MARCA: 'OTRA' })),
    rows.map((point, index) => index ? point : { ...point, CREADO_POR: 'other@forus.cl' }), rows.map(point => ({ ...point, DETALLE_JSON: '{broken' }))]) {
    await assert.rejects(createAnnualPlanVersionStore({ async query() { return [broken]; } }).read(filters, id));
  }
  assert.equal(await createAnnualPlanVersionStore({ async query() { return [[]]; } }).read(filters, id), null);
  await assert.rejects(store.read(filters, "' OR TRUE"), AnnualPlanValidationError);
});
