import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    throw error;
  }
} });
const { prepareCollectionPlanningSource: prepare } = await import('./planning-source-adapter.ts');
const { buildAllocationPoints } = await import('./gtc-allocation-model.ts');
const { gtcHistoryKey } = await import('./gtc-history-model.ts');
const { GTC_ALL } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const { simulateInventory } = await import('./projection-model.ts');
const name = 'ECOMMERCE', other = 'MARKETPLACE';
const amount = (value, status = 'manual') => ({ value, status, origin: 'Supuesto explícito de prueba' });
function fixture() {
  const scope = { brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    collection: '"INVIERNO-2027"', gender: GTC_ALL, type: GTC_ALL };
  const filters = { ...scope, year: 2026, collection: '"INVIERNO-2026"' };
  const aggregate = { brand: scope.brand, className: scope.className, year: scope.year, ready: true, error: null,
    origin: 'Referencia financiera de prueba', sourceVersion: 'toolbox-v1', scenario: '2027_E', hasLocalEdits: false,
    rows: Array.from({ length: 12 }, (_, i) => ({ year: 2027, month: i + 1, sales: 200, cost: 80, opening: 4972.26, receipts: 999, closing: 888 })),
    businesses: Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['2027-' + (i + 1), [
      { name, sales: 120, margin: 50, cost: 60 }, { name: other, sales: 80, margin: 75, cost: 20 },
    ]])) };
  const history = { source: 'bigquery', kind: 'participaciones', table: 'fixture.commercial', filters,
    sourceModifiedAt: '2026-11-11T00:00:00.000Z', snapshotTime: '2026-11-13T00:00:00.000Z',
    fetchedAt: '2026-11-13T00:00:00.000Z', expiresAt: '2026-11-13T00:05:00.000Z', estimatedBytes: 1, billedBytes: 1, points: [] };
  const input = { scope, aggregate, participations: history,
    mappings: [{ financialBusiness: name, historicalBusiness: name, evidence: 'Correspondencia verificada de prueba' },
      { financialBusiness: other, historicalBusiness: other, evidence: 'Correspondencia verificada de prueba' }],
    quality: { targetKey: gtcHistoryKey(scope), referenceKey: gtcHistoryKey(filters), sourceVersion: history.sourceModifiedAt,
      comparable: true, comparisonReason: 'Colección comparable validada de prueba', includesUnclassified: true } };
  setPoints(input);
  return input;
}
function setPoints(input, rows = [{ business: name, selected: true, sales: 25e6 },
  { business: name, selected: false, sales: 75e6 }, { business: other, selected: true, sales: 50e6 },
  { business: other, selected: false, sales: 50e6 }], month = 3) {
  input.participations.points = buildAllocationPoints(input.participations.filters,
    rows.map(row => ({ year: input.participations.filters.year, month, records: 1, invalidSales: 0, ...row })));
}
const prepared = input => prepare(input).months[2];
const proposal = input => prepared(input).businesses.find(row => row.name === name).proposal;
function adopt(input, month = 3, values = {}) {
  input.adopted = { scope: { ...input.scope }, opening: amount(100),
    months: { ['2027-' + month]: { receipts: amount(40), adjustments: amount(0),
      businesses: [{ name, sales: amount(60, 'adoptado'), margin: amount(50), ...values },
        { name: other, sales: amount(40), margin: amount(75) }] } } };
}

test('valid collection reference prepares exact business sales and a separately labelled margin hypothesis', () => {
  const input = fixture(), result = prepare(input), business = result.months[2].businesses[0];
  assert.equal(business.proposal.sales.value, 30);
  assert.equal(business.proposal.sales.status, 'propuesto');
  assert.equal(business.proposal.share, .25);
  assert.equal(business.proposal.numerator, 25);
  assert.equal(business.proposal.denominator, 100);
  assert.equal(business.proposal.margin.value, 50);
  assert.match(business.proposal.margin.origin, /Hipótesis basada en margen agregado/);
  assert.equal(business.proposal.sales.reference.year, 2026);
  assert.equal(business.proposal.sales.year, 2027);
  assert.match(business.proposal.sales.origin, /no presupuesto aprobado/);
  assert.equal(business.sales.value, null);
  assert.equal(business.margin.value, null);
  assert.equal(business.cost.value, null);
  assert.equal(result.months.length, 12);
  assert.deepEqual(result.months[2].businesses.map(row => row.name), [name, other]);
});
test('no reference produces pending proposals with an explanation, never fictional zero sales', () => {
  const input = fixture(); input.participations = null;
  assert.equal(proposal(input).sales.value, null);
  assert.equal(proposal(input).sales.status, 'pendiente');
  assert.match(proposal(input).sales.warnings.join(' '), /Sin referencia/);
});
test('matching names alone do not replace verified business mappings', () => {
  const input = fixture(); input.mappings = [];
  assert.equal(proposal(input).sales.value, null);
  assert.match(proposal(input).sales.warnings.join(' '), /Correspondencia/);
  assert.equal(prepare(input).unassignedHistoricalBusinesses.length, 2);
});
test('BRICK & MORTAR is never implicitly converted to BRICK & LIFE', () => {
  const input = fixture();
  input.aggregate.businesses['2027-3'][0].name = 'BRICK & LIFE';
  input.aggregate.businesses = { '2027-3': input.aggregate.businesses['2027-3'] };
  input.mappings = input.mappings.filter(link => link.financialBusiness === other);
  setPoints(input, [{ business: 'BRICK & MORTAR', selected: true, sales: 50e6 }, { business: 'BRICK & MORTAR', selected: false, sales: 50e6 }]);
  const result = prepare(input), row = result.months[2].businesses.find(item => item.name === 'BRICK & LIFE');
  assert.equal(row.proposal.sales.value, null);
  assert.equal(result.unassignedHistoricalBusinesses[0].name, 'BRICK & MORTAR');
  assert.equal(result.unassignedHistoricalBusinesses[0].sales, 50);
});
test('negative participation retains its sign and stays pending instead of using ABS', () => {
  const input = fixture();
  setPoints(input, [{ business: name, selected: true, sales: -20e6 }, { business: name, selected: false, sales: 120e6 }]);
  const value = proposal(input);
  assert.equal(value.numerator, -20); assert.equal(value.share, -.2);
  assert.equal(value.sales.value, null); assert.match(value.sales.warnings.join(' '), /negativa/);
});
test('participation over 100% is neither clamped nor automatically trusted', () => {
  const input = fixture();
  setPoints(input, [{ business: name, selected: true, sales: 120e6 }, { business: name, selected: false, sales: -20e6 }]);
  assert.equal(proposal(input).share, 1.2); assert.equal(proposal(input).sales.value, null);
});
test('a documented net-returns excess can be proposed without rewriting source amounts', () => {
  const input = fixture();
  setPoints(input, [{ business: name, selected: true, sales: 120e6 }, { business: name, selected: false, sales: -20e6 }]);
  input.quality.netReturnsReviews = [{ month: 3, historicalBusiness: name, reason: 'Otras colecciones tienen devoluciones netas verificadas.' }];
  const result = proposal(input);
  assert.equal(result.share, 1.2); assert.equal(result.sales.value, 144);
  assert.equal(result.sales.status, 'propuesto');
  assert.match(result.sales.warnings.join(' '), /devoluciones netas/);
  assert.equal(input.participations.points.find(row => row.month === 3).share, null);
});
test('known repeated-record periods remain blocked even if warnings are omitted or an excess is reviewed', () => {
  const input = fixture();
  setPoints(input, [{ business: name, selected: true, sales: 120e6 }, { business: name, selected: false, sales: -20e6 }], 9);
  input.participations.points.forEach(row => { row.warnings = []; });
  input.quality.netReturnsReviews = [{ month: 9, historicalBusiness: name, reason: 'Devoluciones netas verificadas' }];
  const value = prepare(input).months[8].businesses[0].proposal.sales;
  assert.equal(value.value, null); assert.match(value.warnings.join(' '), /repetidos/);
});
test('arbitrary quality warnings cannot be dismissed by a net-returns review', () => {
  const input = fixture();
  setPoints(input, [{ business: name, selected: true, sales: 120e6 }, { business: name, selected: false, sales: -20e6 }]);
  input.participations.points.find(row => row.month === 3).warnings.push('Carga incompleta');
  input.quality.netReturnsReviews = [{ month: 3, historicalBusiness: name, reason: 'Devoluciones' }];
  assert.equal(proposal(input).sales.value, null);
});
test('a denominator containing unclassified collections is retained and its coverage must be attested', () => {
  const input = fixture(); input.quality.includesUnclassified = false;
  assert.equal(proposal(input).sales.value, null);
  input.quality.includesUnclassified = true;
  assert.equal(proposal(input).denominator, 100);
  assert.match(proposal(input).sales.origin, /no clasificadas/);
});
test('null businesses are real source categories and do not mean Todos', () => {
  const input = fixture(); setPoints(input, [{ business: null, selected: true, sales: 10e6 }, { business: null, selected: false, sales: 30e6 }]);
  assert.equal(prepare(input).unassignedHistoricalBusinesses[0].name, null);
  input.mappings[0].historicalBusiness = null;
  assert.equal(proposal(input).sales.value, 30);
  assert.equal(proposal(input).sourceBusinesses[0], null);
});
test('explicit zero participation differs from a selection with no records', () => {
  const input = fixture(); setPoints(input, [{ business: name, selected: true, sales: 0 }, { business: name, selected: false, sales: 100e6 }]);
  assert.equal(proposal(input).sales.value, 0); assert.equal(proposal(input).sales.status, 'propuesto');
  setPoints(input, [{ business: name, selected: false, sales: 100e6 }]);
  assert.equal(proposal(input).sales.value, null); assert.equal(proposal(input).share, null);
});
test('partial businesses never become a complete planned total and no financial totals are output', () => {
  const input = fixture(); adopt(input);
  input.adopted.months['2027-3'].businesses.pop();
  const result = prepare(input), month = result.months[2];
  assert.equal(month.salesComplete, false);
  assert.equal(month.businesses[1].sales.value, null);
  for (const field of ['sales', 'total', 'totals', 'closing', 'days', 'kpis']) assert.equal(field in month, false);
  assert.equal('totals' in result, false);
});
test('aggregate stock, receipts, costs and closing are never inherited', () => {
  const result = prepare(fixture());
  assert.equal(result.opening.value, null); assert.equal(result.opening.status, 'pendiente');
  for (const month of result.months) {
    assert.equal(month.receipts.value, null); assert.equal(month.adjustments.value, null);
    assert.ok(month.businesses.every(row => row.cost.value === null));
    assert.equal('closing' in month, false);
  }
});
test('explicit zero opening and receipts are preserved, including a deliberately cleared assumption', () => {
  const input = fixture(); adopt(input); input.adopted.opening = amount(0);
  input.adopted.months['2027-3'].receipts = amount(0);
  input.adopted.months['2027-3'].businesses[0].sales = amount(null);
  const result = prepare(input);
  assert.equal(result.opening.value, 0); assert.equal(result.opening.status, 'manual');
  assert.equal(result.months[2].receipts.value, 0);
  assert.equal(result.months[2].businesses[0].sales.value, null);
  assert.equal(result.months[2].businesses[0].sales.status, 'manual');
  assert.equal(result.months[3].receipts.value, null);
});
test('prior adopted values and manual cost keep full precision and are not overwritten by a new proposal', () => {
  const input = fixture(); adopt(input, 3, { sales: amount(71.123456789, 'adoptado'), cost: amount(19.987654321) });
  input.adopted.months['2027-3'].businesses[0].sales.reference = { year: 2025, month: 3, source: 'old.reference', version: 'old-version' };
  const row = prepared(input).businesses[0];
  assert.equal(row.sales.value, 71.123456789); assert.equal(row.sales.status, 'adoptado');
  assert.equal(row.sales.reference.version, 'old-version');
  assert.equal(row.cost.value, 19.987654321); assert.equal(row.cost.status, 'manual');
  assert.equal(row.proposal.sales.value, 30);
});
test('previous assumptions survive an unavailable aggregate reference', () => {
  const input = fixture(); adopt(input); input.aggregate = null;
  const result = prepare(input); assert.equal(result.opening.value, 100);
  assert.equal(result.months[2].businesses[0].sales.value, 60);
  assert.equal(result.months[2].businesses[0].proposal.sales.value, null);
});
test('different collection keys cannot consume each other assumptions or quality approvals', () => {
  const input = fixture(); adopt(input);
  const otherScope = { ...input.scope, collection: '"VERANO-2027"' };
  const result = prepare({ ...input, scope: otherScope });
  assert.notEqual(result.key, prepare(input).key);
  assert.equal(result.opening.value, null);
  assert.ok(result.months.every(month => month.businesses.every(row => row.sales.value === null)));
  assert.equal(result.months[2].businesses[0].proposal.sales.value, null);
});
test('source version, target and reference quality must match independently', () => {
  for (const field of ['targetKey', 'referenceKey', 'sourceVersion']) {
    const input = fixture(); input.quality[field] = 'other-version-or-selection';
    assert.equal(proposal(input).sales.value, null, field);
  }
  const input = fixture(); input.participations.filters.brand = 'OTRA MARCA';
  assert.equal(proposal(input).sales.value, null);
  assert.deepEqual(prepare(input).unassignedHistoricalBusinesses, []);
});
test('duplicate periods and overlapping mappings cannot multiply a business proposal', () => {
  const input = fixture(); input.participations.points.push({ ...input.participations.points.find(row => row.month === 3 && row.business === name) });
  assert.equal(proposal(input).sales.value, null);
  const mappings = fixture(); mappings.mappings.push({ financialBusiness: other, historicalBusiness: name, evidence: 'Duplicada' });
  assert.equal(proposal(mappings).sales.value, null);
  assert.ok(prepare(mappings).unassignedHistoricalBusinesses.some(row => row.name === name));
});
test('verified many-to-one mappings sum historical amounts before obtaining their participation', () => {
  const input = fixture();
  input.mappings = [{ financialBusiness: name, historicalBusiness: 'ORIGEN A', evidence: 'Verificada A' },
    { financialBusiness: name, historicalBusiness: 'ORIGEN B', evidence: 'Verificada B' }];
  setPoints(input, [{ business: 'ORIGEN A', selected: true, sales: 10e6 }, { business: 'ORIGEN A', selected: false, sales: 10e6 },
    { business: 'ORIGEN B', selected: true, sales: 20e6 }, { business: 'ORIGEN B', selected: false, sales: 60e6 }]);
  assert.equal(proposal(input).share, .3); assert.equal(proposal(input).sales.value, 36);
});
test('unreconciled base sales, non-finite history and zero denominators stay pending', () => {
  const input = fixture(); input.aggregate.rows[2].sales = 201;
  assert.equal(proposal(input).sales.value, null);
  const invalid = fixture(); invalid.participations.points.find(row => row.month === 3).selectedSales = Infinity;
  assert.equal(proposal(invalid).sales.value, null);
  const zero = fixture(); setPoints(zero, [{ business: name, selected: true, sales: 0 }]);
  assert.equal(proposal(zero).sales.value, null); assert.equal(proposal(zero).share, null);
});
test('invalid explicit values stay pending without leaking NaN or Infinity', () => {
  const input = fixture(); adopt(input); input.adopted.opening = amount(NaN);
  input.adopted.months['2027-3'].receipts = amount(Infinity);
  const result = prepare(input);
  assert.equal(result.opening.value, null); assert.equal(result.opening.status, 'pendiente');
  assert.equal(result.months[2].receipts.value, null);
});
test('null collection and a literal unclassified collection remain distinct from Todos', () => {
  const input = fixture();
  const unclassified = { ...input, scope: { ...input.scope, collection: 'null' } };
  const literal = { ...input, scope: { ...input.scope, collection: '"NO CLASIFICADO"' } };
  assert.notEqual(prepare(unclassified).key, prepare(literal).key);
  assert.throws(() => prepare({ ...input, scope: { ...input.scope, collection: GTC_ALL } }), /Hito 1A/);
  assert.throws(() => prepare({ ...input, scope: { ...input.scope, gender: '"HOMBRE"' } }), /Todos/);
});
test('all arguments may be deeply frozen and outputs own their provenance arrays', () => {
  const input = fixture(); adopt(input);
  input.adopted.opening.warnings = ['Advertencia manual'];
  const copy = structuredClone(input);
  const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
  const result = prepare(freeze(input)); assert.deepEqual(input, copy);
  result.opening.warnings.push('Salida modificada');
  result.months[2].businesses[0].proposal.sourceBusinesses.push('Salida');
  assert.deepEqual(input, copy);
  assert.deepEqual(prepare(input), prepare(copy));
});
test('ordinary V2 engine can consume explicit scalar assumptions without localPlan; cost is computed only there', () => {
  const input = fixture(); adopt(input, 1);
  input.adopted.months['2027-1'].businesses = [{ name, sales: amount(60), margin: amount(50) }];
  const result = prepare(input), month = result.months[0], row = month.businesses[0];
  assert.equal(row.cost.value, null);
  const engineInput = { growth: 0, margin: null, manualOpening: result.opening.value, salesBases: {},
    monthlySales: { '2027-1': row.sales.value }, monthlyMargins: { '2027-1': row.margin.value },
    receipts: { '2027-1': month.receipts.value }, adjustments: { '2027-1': month.adjustments.value } };
  const context = { base: null, baseWarnings: [], salesReferences: {}, receiptReferences: {}, suggestedMargin: null, marginMonths: 0 };
  const simulation = simulateInventory(context, engineInput);
  assert.equal(simulation.months[0].cost, 30); assert.equal(simulation.months[0].closing, 110);
  assert.equal(simulation.months[1].opening, 110); assert.equal('localPlan' in engineInput, false);
  const withCost = simulateInventory(context, { ...engineInput, monthlyCosts: { '2027-1': 20 } });
  assert.equal(withCost.months[0].cost, 20); assert.equal(withCost.months[0].closing, 120);
  assert.equal(result.months[1].receipts.value, null);
});
test('the adapter performs no I/O and does not calculate costs, stocks or indicators', () => {
  const original = globalThis.fetch;
  try { globalThis.fetch = () => assert.fail('Unexpected HTTP'); prepare(fixture()); } finally { globalThis.fetch = original; }
  const source = readFileSync(new URL('./planning-source-adapter.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /import\s.*(?:projection-model|react|bigquery|read-only-request)/i);
  assert.doesNotMatch(source, /simulateInventory\s*\(|editBusinessDetail\s*\(|editBusinessTotal\s*\(/);
});
