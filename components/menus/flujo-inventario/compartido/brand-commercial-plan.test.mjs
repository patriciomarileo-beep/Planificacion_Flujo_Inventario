import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { brandCommercialPlan } = await import('./brand-commercial-plan.ts');
const { variationFromSales, salesFromVariation } = await import('./planning-model.ts');
const { simulateInventory, buildProjectionContext } = await import('./projection-model.ts');
const boundary = { year: 2026, month: 10 };
const source = (year, amounts = { CALZADO: 110, VESTUARIO: 900 }) => {
  const scenarios = value => (year === 2026 ? ['2026_E', '2026E', '2026FR'] : [year === 2025 ? '2025' : `${year}_E`])
    .map(scenario => ({ scenario, executionDate: '2026-11-01', businessDetails: [], months: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1, sales: value, totalSales: value, cost: -value * .6, realCost: -value * .6,
      records: 1, salesRecords: 1, realRecords: 1, nullRecords: 0, nullCostRecords: 0,
    })) }));
  return { source: 'bigquery', brand: 'KEDS', className: '__TOTAL_BRAND__', year, table: 'Toolbox',
    scenarios: scenarios(Object.values(amounts).reduce((sum, value) => sum + value, 0)),
    classes: Object.entries(amounts).map(([className, value]) => ({ className, scenarios: scenarios(value) })) };
};
const saved = (className, sales, previousYearSales, year = 2027) => ({ year, brand: 'KEDS', className, id: 'stored',
  updatedAt: '2026-11-01', updatedBy: 'planner@forus.cl', months: Array.from({ length: 12 }, (_, i) => ({
    year, month: i + 1, phase: 'projection', sales, cost: sales * .6, margin: 40, previousYearSales,
    variation: 999, opening: 1000, closing: 1000, receipts: sales * .6, adjustments: 0,
    salesOrigin: 'Manual', receiptsOrigin: 'Manual', missing: [],
  })) });

test('TODAS combines saved class edits with untouched source classes using weighted monetary amounts', () => {
  const plan = saved('CALZADO', salesFromVariation(100, 120), 100);
  const original = structuredClone(plan);
  const result = brandCommercialPlan('KEDS', [plan], [source(2026, { CALZADO: 100, VESTUARIO: 900 }), source(2027)], boundary);
  assert.equal(result.sales['2027-1'].value, 1120);
  assert.equal(result.costs['2027-1'].value, 672);
  assert.equal(result.references['2027-1'].value, 1000);
  assert.equal(variationFromSales(result.references['2027-1'].value, result.sales['2027-1'].value), 12);
  assert.notEqual(12, (120 + 0) / 2);
  assert.equal(result.margins['2027-1'].value, 40);
  assert.deepEqual(plan, original);
  // Use the consolidated amounts in the same engine that supplies the visible monthly sheet.
  const context = buildProjectionContext([{ year: 2026, month: 12, closing: 1000, opening: 1000, sales: 1000,
    cost: 600, receipts: 600, adjustments: 0, quality: 'observed', source: 'bigquery' }]);
  const simulation = simulateInventory(context, { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {},
    sourcedSales: result.sales, sourcedCosts: result.costs, sourcedMargins: result.margins });
  assert.equal(simulation.months.find(row => row.year === 2027 && row.month === 1).sales, 1120);
  assert.equal(simulation.months.find(row => row.year === 2027 && row.month === 1).cost, 672);
});

test('all-class sales and references exclude services and uniforms from saved plans and source classes', () => {
  const result = brandCommercialPlan('KEDS', [saved('VESTUARIO', 200, 180), saved(' servicios ', 9000, 8000), saved(' uniformes ', 7000, 6000)],
    [source(2026, { VESTUARIO: 180, SERVICIOS: 8000, UNIFORMES: 6000 }), source(2027, { VESTUARIO: 200, SERVICIOS: 9000, UNIFORMES: 7000 })], boundary);
  assert.equal(result.sales['2027-1'].value, 200);
  assert.equal(result.costs['2027-1'].value, 120);
  assert.equal(result.references['2027-1'].value, 180);
});

test('all saved classes sum directly without Toolbox; stored references win over changed prior-year data', () => {
  const plans = [saved('CALZADO', 220, 100), saved('VESTUARIO', 810, 900), saved('CALZADO', 50, 40, 2026)];
  const result = brandCommercialPlan('KEDS', plans, [], boundary);
  assert.equal(result.sales['2027-1'].value, 1030);
  assert.equal(result.references['2027-1'].value, 1000);
  assert.equal(variationFromSales(result.references['2027-1'].value, result.sales['2027-1'].value), 3);
  assert.equal(result.costs['2027-1'].value, 618);
  assert.ok(!Object.values(result.sales).some(point => point.value === 999));
});

test('a saved prior-year class supplies the denominator for a current unsaved class', () => {
  const result = brandCommercialPlan('KEDS', [saved('CALZADO', 200, 100, 2026)],
    [source(2026, { CALZADO: 100, VESTUARIO: 900 }), source(2027)], boundary);
  assert.equal(result.references['2027-1'].value, 1100);
  assert.equal(result.sales['2027-1'].value, 1010);
});

test('missing saved sales or references remain pending; true zero and negative growth remain calculable', () => {
  const a = saved('CALZADO', 0, 100), b = saved('VESTUARIO', 0, 900);
  a.months[1].sales = null;
  a.months[2].previousYearSales = null;
  a.months[3].previousYearSales = 0; b.months[3].previousYearSales = 0;
  const result = brandCommercialPlan('KEDS', [a, b], [source(2027)], boundary);
  assert.equal(result.sales['2027-1'].value, 0);
  assert.equal(variationFromSales(result.references['2027-1'].value, result.sales['2027-1'].value), -100);
  assert.equal(result.sales['2027-2'].value, null);
  assert.equal(result.references['2027-3'].value, null);
  assert.equal(variationFromSales(result.references['2027-4'].value, result.sales['2027-4'].value), 0);
});

test('precision is retained, foreign brands are ignored and no saved plans leave the current source untouched', () => {
  const plans = [saved('CALZADO', 100.123456789, 80.987654321), saved('VESTUARIO', 0, 0)];
  const result = brandCommercialPlan('KEDS', plans, [], boundary);
  assert.equal(result.sales['2027-1'].value, 100.123456789);
  assert.equal(result.references['2027-1'].value, 80.987654321);
  assert.deepEqual(brandCommercialPlan('OTRA', plans, [source(2027)], boundary), { sales: {}, costs: {}, margins: {}, references: {} });
  assert.deepEqual(brandCommercialPlan('KEDS', [], [source(2027)], boundary), { sales: {}, costs: {}, margins: {}, references: {} });
  assert.throws(() => brandCommercialPlan('KEDS', [plans[0], plans[0]], [], boundary), /misma clase/);
});

test('a new stored class absent from Toolbox is included once, without losing source-only classes', () => {
  const result = brandCommercialPlan('KEDS', [saved('ACCESORIOS', 20, 10)],
    [source(2026, { CALZADO: 100, VESTUARIO: 900 }), source(2027)], boundary);
  assert.equal(result.sales['2027-1'].value, 1030);
  assert.equal(result.references['2027-1'].value, 1010);
});
