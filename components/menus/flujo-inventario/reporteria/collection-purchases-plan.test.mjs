import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { collectionPurchasesFromMonthlyPlan: reconcile } = await import('./collection-purchases-plan.ts');
const { buildCollectionPurchaseSummary, collectionPurchaseMonths } = await import('./dashboard-collection-summary-model.ts');
const { simulateInventory, buildProjectionContext } = await import('../compartido/projection-model.ts');
const { validateAnnualPlanMonths } = await import('../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan.ts');
const { createInventoryReceiptsReader } = await import('../../../../app/api/(flujo-inventario)/(compartido)/inventory-receipts/reader.ts');
const group = (className, value) => ({ className, months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value })) });
const source = (className = 'CALZADO') => ({ source: 'bigquery', brand: 'KEDS', className, year: 2027, collections: [
  { collection: 'INVIERNO 2027', classes: [group('CALZADO', 40), ...(className === '__TOTAL_BRAND__' ? [group('VESTUARIO', 20)] : [])] },
  { collection: 'VERANO2027', classes: [group('CALZADO', 60), ...(className === '__TOTAL_BRAND__' ? [group('VESTUARIO', 30)] : [])] },
  { collection: 'VERANO 2026', classes: [group('CALZADO', 10)] },
] });
const month = (month, receipts, receiptsOrigin = 'Supuesto manual', year = 2027) => ({ year, month, receipts, receiptsOrigin });
const scope = (options = {}) => ({ brand: 'KEDS', className: 'CALZADO', year: 2027, months: [], plans: [], ...options });
const value = (result, collection, className, month) => result.collections.find(row => row.collection === collection)?.classes
  .find(row => row.className === className)?.months.find(row => row.month === month)?.value;
const totalFor = (result, className, month) => result.collections.reduce((sum, collection) => sum + (value(result, collection.collection, className, month) ?? 0), 0);

test('manual receipts replace the entire class/month in its semester without duplicating other collection arrivals', () => {
  const original = source(), before = structuredClone(original);
  const result = reconcile(original, scope({ months: [month(6, 123.456789123), month(7, 250.987654321)] }));
  assert.equal(value(result, 'INVIERNO 2027', 'CALZADO', 6), 123.456789123);
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 7), 250.987654321);
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 6), 0);
  assert.equal(value(result, 'INVIERNO 2027', 'CALZADO', 7), 0);
  assert.equal(value(result, 'VERANO 2026', 'CALZADO', 7), 0);
  assert.equal(totalFor(result, 'CALZADO', 6), 123.456789123);
  assert.equal(totalFor(result, 'CALZADO', 7), 250.987654321);
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 8), 60);
  assert.deepEqual(original, before);
  assert.equal(reconcile(original, scope()), original, 'Reset restores the original cached purchases');
});

test('all classes use saved individual receipts while excluding unrelated scopes and aggregate drafts', () => {
  const plans = [
    { brand: 'KEDS', className: 'CALZADO', year: 2027, months: [month(7, 180, 'Plan guardado en BigQuery · Supuesto manual')] },
    { brand: 'KEDS', className: 'VESTUARIO', year: 2027, months: [month(7, 35), month(8, 999, 'COMPRA de BigQuery')] },
    { brand: 'OTRA', className: 'CALZADO', year: 2027, months: [month(7, 9999)] },
    { brand: 'KEDS', className: 'CALZADO', year: 2028, months: [month(7, 9999, 'Supuesto manual', 2028)] },
  ];
  const result = reconcile(source('__TOTAL_BRAND__'), scope({ className: '__TOTAL_BRAND__', plans, months: [month(7, 9999)] }));
  const summer = result.collections.find(row => row.collection === 'VERANO2027');
  const summary = buildCollectionPurchaseSummary(summer, [7]);
  assert.equal(summary.rows.find(row => row.label === 'CALZADO').total, 180);
  assert.equal(summary.rows.find(row => row.label === 'VESTUARIO').total, 35);
  assert.equal(summary.total.total, 215);
  assert.equal(totalFor(result, 'CALZADO', 7), 180);
  assert.equal(totalFor(result, 'VESTUARIO', 7), 35);
  assert.equal(value(result, 'VERANO2027', 'VESTUARIO', 8), 30);
});

test('edits from the sheet engine survive serialization, validation and reload, with a new draft taking priority', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, opening: 100, closing: 100, receipts: 60,
    sales: 100, cost: 60, adjustments: 0, margin: 40, source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 }));
  const context = buildProjectionContext(history);
  const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: { '2027-7': 123.4567 }, adjustments: {} };
  const edited = simulateInventory(context, inputs).months.filter(row => row.year === 2027);
  const stored = validateAnnualPlanMonths(JSON.parse(JSON.stringify(edited.map(row => ({ ...row,
    previousYearSales: 100, variation: 0, inventoryDays: null, coverageDays: null, gmroi: null })))), 2027);
  const plan = { brand: 'KEDS', className: 'CALZADO', year: 2027, months: stored };
  const reloaded = simulateInventory(context, { ...inputs, receipts: {}, savedMonths: stored }).months.filter(row => row.year === 2027);
  for (const result of [reconcile(source(), scope({ months: edited })), reconcile(source(), scope({ plans: [plan], months: reloaded }))]) {
    assert.equal(value(result, 'VERANO2027', 'CALZADO', 7), 123.4567);
  }
  const next = reconcile(source(), scope({ plans: [plan], months: [month(7, 321.123456789)] }));
  assert.equal(value(next, 'VERANO2027', 'CALZADO', 7), 321.123456789);
});

test('zero edits replace purchases and pending edits block the collection total instead of falling back', () => {
  for (const receipt of [0, null, NaN, -1]) {
    const result = reconcile(source(), scope({ months: [month(7, receipt)] }));
    const summer = result.collections.find(row => row.collection === 'VERANO2027');
    const summary = buildCollectionPurchaseSummary(summer, collectionPurchaseMonths(summer.collection));
    assert.equal(summary.total.values[0], receipt === 0 ? 0 : null);
    assert.equal(summary.total.total, receipt === 0 ? 300 : null);
    assert.equal(value(result, 'INVIERNO 2027', 'CALZADO', 7), 0);
  }
});

test('a missing seasonal collection or class can display its saved plan even when the purchase table is empty', () => {
  const empty = { ...source(), collections: [] };
  const result = reconcile(empty, scope({ months: [month(1, 120), month(12, 350)] }));
  assert.deepEqual(result.collections.map(row => row.collection), ['INVIERNO 2027', 'VERANO 2027']);
  assert.equal(value(result, 'INVIERNO 2027', 'CALZADO', 1), 120);
  assert.equal(value(result, 'VERANO 2027', 'CALZADO', 12), 350);
  assert.equal(empty.collections.length, 0);
});

test('current automatic sheet values take priority, while mismatched filters never leak another class plan', () => {
  const original = source();
  assert.equal(value(reconcile(original, scope({ months: [month(7, 999, 'CTO_ACUM_INGRESO'), month(7, 999, 'Supuesto manual', 2028)] })), 'VERANO2027', 'CALZADO', 7), 999);
  assert.equal(reconcile(original, scope({ plans: [{ brand: 'KEDS', className: 'VESTUARIO', year: 2027, months: [month(7, 999)] }] })), original);
  for (const other of [null, { ...original, brand: 'OTRA' }, { ...original, className: 'VESTUARIO' }, { ...original, year: 2028 }]) {
    assert.equal(reconcile(other, scope({ months: [month(7, 999)] })), null);
  }
});

test('all months of later years use the actual class calendars, including automatic stored receipts', () => {
  for(const year of [2027,2028,2029,2030,2032]) {
    const rows=Array.from({length:12},(_,i)=>month(i+1,(i+1)*10.123456,'Plan guardado en BigQuery · COMPRA',year));
    const raw={...source(),year,collections:[]};
    const result=reconcile(raw,scope({year,months:rows}));
    for(const row of rows)assert.equal(value(result,`${row.month<=6?'INVIERNO':'VERANO'} ${year}`,'CALZADO',row.month),row.receipts);
    const totalSource={...raw,className:'__TOTAL_BRAND__'};
    const total=reconcile(totalSource,scope({year,className:'__TOTAL_BRAND__',classMonths:[{className:'CALZADO',months:rows},{className:'VESTUARIO',months:rows.map(row=>({...row,receipts:row.receipts*2}))}]}));
    const summer=total.collections.find(row=>row.collection===`VERANO ${year}`);
    assert.ok(Math.abs(buildCollectionPurchaseSummary(summer,[12]).total.total-rows[11].receipts*3)<1e-9);
  }
});

test('Caterpillar December 2026 automatic receipts arrive in VERANO 2026 even when BigQuery labels the purchase INVIERNO 2027', async () => {
  const filters = { brand: 'CATERPILLAR', className: 'CALZADO' };
  const raw = { source: 'bigquery', ...filters, year: 2026, collections: [
    { collection: 'INVIERNO 2027', classes: [{ className: 'CALZADO', months: [{ month: 12, value: 792.913776 }] }] },
    { collection: 'VERANO 2026', classes: [group('CALZADO', 0)] },
  ] };
  const rows = [{ year: 2026, month: 12, className: 'CALZADO', receipts: 0, receiptEvidence: 0,
    purchase: 792.913776, purchaseRecords: 1, invalidPurchases: 0 }];
  const calls = [];
  const read = createInventoryReceiptsReader({ async createQueryJob(options) {
    calls.push(options);
    return options.dryRun ? [{ metadata: { statistics: { totalBytesProcessed: '100' } } }]
      : [{ async getQueryResults() { return [rows]; } }];
  } }, 'us-east4');
  const receipts = await read(filters);
  const result = reconcile(raw, scope({ ...filters, year: 2026, sourcedReceipts: receipts }));
  assert.equal(value(result, 'VERANO 2026', 'CALZADO', 12), 792.913776);
  assert.equal(value(result, 'INVIERNO 2027', 'CALZADO', 12), 0);
  const summary = buildCollectionPurchaseSummary(result.collections.find(item => item.collection === 'VERANO 2026'), [7, 8, 9, 10, 11, 12]);
  assert.equal(summary.total.total, 792.913776);
  assert.equal(totalFor(result, 'CALZADO', 12), 792.913776);
  assert.equal(calls.length, 2, 'Breakdown reuses the existing dry run and data read');
  assert.equal(value(raw, 'INVIERNO 2027', 'CALZADO', 12), 792.913776);
});

test('automatic class amounts and saved overrides reconcile TODAS without assigning a brand total to each class', () => {
  const filters = { brand: 'CATERPILLAR', className: '__TOTAL_BRAND__', year: 2026 };
  const point = (value, origin = 'Respaldo COMPRA') => ({ year: 2026, month: 12, value, origin });
  const receipts = { source: 'bigquery', ...filters, months: [point(802.38313)], classes: [
    { className: 'CALZADO', months: [point(792.913776)] },
    { className: 'ACCESORIOS', months: [point(9.469354)] },
  ] };
  const raw = { source: 'bigquery', ...filters, collections: [
    { collection: 'INVIERNO 2027', classes: [group('CALZADO', 792.913776), group('ACCESORIOS', 9.469354)] },
  ] };
  const options = scope({ ...filters, sourcedReceipts: receipts });
  let result = reconcile(raw, options);
  let summer = result.collections.find(row => row.collection === 'VERANO 2026');
  assert.ok(Math.abs(buildCollectionPurchaseSummary(summer, [12]).total.total - 802.38313) < 1e-10);
  options.plans = [{ ...filters, className: 'CALZADO', months: [month(12, 900.123456, 'Plan guardado en BigQuery · Supuesto manual', 2026)] }];
  result = reconcile(raw, options);
  summer = result.collections.find(row => row.collection === 'VERANO 2026');
  assert.equal(value(result, 'VERANO 2026', 'CALZADO', 12), 900.123456);
  assert.equal(value(result, 'VERANO 2026', 'ACCESORIOS', 12), 9.469354);
  assert.ok(Math.abs(buildCollectionPurchaseSummary(summer, [12]).total.total - 909.59281) < 1e-10);
});

test('the current sheet has priority over automatic receipts, while zeros, credits and pending automatic amounts retain their meaning', () => {
  const filters = { brand: 'KEDS', className: 'CALZADO', year: 2027 };
  const sourcedReceipts = { source: 'bigquery', ...filters, months: [
    { year: 2027, month: 7, value: 100, origin: 'COMPRA' },
    { year: 2027, month: 8, value: -20, origin: 'CTO_ACUM_INGRESO' },
    { year: 2027, month: 9, value: null, origin: 'Compra pendiente' },
    { year: 2027, month: 10, value: 0, origin: 'CTO_ACUM_INGRESO' },
  ] };
  const result = reconcile(source(), scope({ sourcedReceipts, months: [month(7, 150.987654321, 'Supuesto manual')] }));
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 7), 150.987654321);
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 8), -20);
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 9), null);
  assert.equal(value(result, 'VERANO2027', 'CALZADO', 10), 0);
  const summary = buildCollectionPurchaseSummary(result.collections.find(row => row.collection === 'VERANO2027'), [7, 8, 9, 10, 11, 12]);
  assert.equal(summary.total.total, null);
  assert.equal(reconcile(source(), scope({ sourcedReceipts: { ...sourcedReceipts, brand: 'OTRA' } })).collections[1].classes[0].months[6].value, 60);
});
