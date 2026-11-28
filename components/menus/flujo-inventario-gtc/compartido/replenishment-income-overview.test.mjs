import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({ resolve(s, c, next) { try { return next(s, c); } catch (e) {
  if (s.startsWith('.') && c.parentURL) { const url = new URL(s + '.ts', c.parentURL); if (existsSync(url)) return { url: url.href, shortCircuit: true }; } throw e;
} } });
const { replenishmentIncomeOverview: overview } = await import('./intermediate-replenishment-presentation.ts');
const { distributeBaseCommercial, baseReceiptAnchor } = await import('./intermediate-base-planning.ts');
const { simulateJointReplenishment } = await import('./intermediate-replenishment.ts');
const { generalReceiptAnchor } = await import('./intermediate-receipt-anchor.ts');
const { buildProjectionContext, simulateInventory } = await import('./projection-model.ts');
const { scenarioYearMonths } = await import('./scenario-year.ts');
const { inventoryUnits: q } = await import('./inventory-distribution-money.ts');
const json = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const all = '__GTC_ALL__';
function fixture() {
  const s = json('./observed-inventory-financial-days.fixture.json').snapshot;
  const ref = json('./commercial-monthly-gt.fixture.json').commercialReference;
  s.commercialReference = { ...ref, rows: [...ref.rows, ...json('./base-planning-reference.fixture.json').rows] };
  const c = distributeBaseCommercial(s, json('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals, { recoverCoverage: true });
  const h = json('./intermediate-receipt-history.fixture.json').histories;
  const history = Object.values(h).flatMap(x => x.rows.map(r => ({ ...r, margin: 0, source: 'bigquery' })));
  const ctx = buildProjectionContext(history);
  const sim = simulateInventory(ctx, { period: { startYear: 2026, endYear: 2026 }, growth: 0, margin: null, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} });
  const raw = generalReceiptAnchor({ brand: s.brand, className: s.className, year: 2026, ready: true, receiptsReady: true,
    receiptScenarioId: 'capture', receiptHistoryVersion: JSON.parse(h['2026'].cacheVersion).history,
    receiptSourceModifiedAt: s.sources.financial.version, receiptReferences: ctx.receiptReferences, rows: scenarioYearMonths(sim.months, history, 2026) }, true, {}, undefined, history);
  const a = baseReceiptAnchor(s, raw, { historicalHypothesis: true });
  const d = simulateJointReplenishment(s, c, a, { scenario: 'base-september', allocationPolicy: 'future-coverage', now: Date.parse(s.checkedAt) });
  return { s, c, a, d, scope: { brand: s.brand, className: s.className, year: 2026, gender: JSON.stringify('MUJER'), type: all, collection: all } };
}
const view = f => overview(f.d, f.scope, f.a);
const sum = (rows, key) => rows.reduce((n, r) => n + q(r[key], 9), 0n);

test('current 30-day period totals retain the exact confirmed financial amounts', () => {
  const f = fixture(), v = view(f);
  assert.deepEqual([v.totals.general, v.totals.minimumAssigned, v.totals.additionalAssigned, v.totals.assigned, v.totals.residual],
    ['1635.37702463', '3.836045696', '9.882148526', '13.718194222', '1621.658830408']);
  assert.equal(v.coverageDays, f.d.coverageDays); assert.equal(v.totals.state, 'complete');
  assert.equal(v.completeCostGroups, 19); assert.equal(v.totalGroups, 25);
});
test('minimum plus additional and assigned plus residual reconcile per month and period without rounding', () => {
  const f = fixture(), v = view(f);
  for (const m of [...v.months, v.totals]) {
    assert.equal(q(m.minimumAssigned, 9) + q(m.additionalAssigned, 9), q(m.assigned, 9));
    assert.equal(q(m.assigned, 9) + q(m.residual, 9), q(m.general, 9));
  }
  for (const key of ['general', 'assigned', 'residual', 'minimumAssigned', 'additionalAssigned']) assert.equal(q(v.totals[key], 9), sum(v.months, key));
});
test('monthly amounts remain identical to the existing joint result', () => {
  const f = fixture(), v = view(f);
  for (const m of v.months) {
    const raw = f.d.months.find(r => r.month === m.month);
    for (const [field, source] of [['general', 'budget'], ['assigned', 'assigned'], ['residual', 'residual'], ['minimumAssigned', 'minimumAssigned'], ['additionalAssigned', 'additionalAssigned']]) assert.equal(m[field], raw[source]);
  }
});
test('period ratio is calculated from original amounts, not rounded money or monthly percentage averages', () => {
  const v = view(fixture()), expected = 13.718194222 / 1635.377024630 * 100;
  assert.ok(Math.abs(v.totals.assignedPercent - expected) < 1e-12);
  assert.notEqual(v.totals.assignedPercent, 13.72 / 1635.38 * 100);
  assert.notEqual(v.totals.assignedPercent, v.months.reduce((n, m) => n + m.assignedPercent, 0) / 3);
  assert.ok(v.totals.assignedPercent < 1);
});
test('monthly chart proportions use the same exact accounting amounts as the monthly table', () => {
  const v = view(fixture());
  for (const m of v.months) {
    assert.equal(m.minimumPercent, Number(m.minimumAssigned) / Number(m.general) * 100);
    assert.equal(m.additionalPercent, Number(m.additionalAssigned) / Number(m.general) * 100);
    assert.ok(Math.abs(m.minimumPercent + m.additionalPercent + m.residualPercent - 100) < 1e-12);
  }
});
test('missing monthly anchor produces a labeled subtotal and never supplies a zero or a complete-period ratio', () => {
  const f = fixture(); f.d.months[1].budget = null; const v = view(f);
  assert.equal(v.months[1].general, null); assert.equal(v.months[1].assignedPercent, null);
  assert.equal(v.totals.state, 'partial'); assert.deepEqual(v.totals.includedMonths, [10, 12]); assert.deepEqual(v.totals.missingMonths, [11]);
  assert.equal(q(v.totals.general, 9), q(f.d.months[0].budget, 9) + q(f.d.months[2].budget, 9));
});
test('all unknown months leave every period amount and ratio unavailable', () => {
  const f = fixture(); f.d.months.forEach(m => { m.budget = null; }); const v = view(f);
  assert.equal(v.totals.state, 'pending');
  for (const key of ['general', 'minimumAssigned', 'additionalAssigned', 'assigned', 'residual', 'assignedPercent', 'residualPercent']) assert.equal(v.totals[key], null);
});
test('valid zero budgets stay numeric with no invented percentages', () => {
  const f = fixture();
  for (const m of f.d.months) {
    Object.assign(m, { budget: '0', assigned: '0', residual: '0', minimumAssigned: '0', additionalAssigned: '0' });
    for (const r of m.rows) if (r.receipts !== null) Object.assign(r, { receipts: '0', minimumAssigned: '0', additionalAssigned: '0' });
  }
  const v = view(f); assert.equal(v.totals.general, '0'); assert.equal(v.totals.assigned, '0'); assert.equal(v.totals.residual, '0');
  assert.equal(v.totals.assignedPercent, null); assert.ok(v.months.every(m => m.assignedPercent === null));
});
test('numeric grants to an infeasible Type remain included in global and selected-Gender accounting', () => {
  const f = fixture(), r = f.d.months[0].rows.find(r => r.gender === 'MUJER' && r.type === 'BOTA');
  Object.assign(r, { state: 'infeasible', closing: null, candidateClosing: '-1', shortfall: '1' });
  const v = view(f); assert.equal(v.months[0].reconciled, true); assert.equal(v.months[0].state, 'infeasible');
  assert.equal(v.months[0].assigned, f.d.months[0].assigned);
  const selected = f.d.months[0].rows.filter(r => r.gender === 'MUJER' && r.receipts !== null);
  assert.equal(q(v.months[0].localAssigned, 9), sum(selected, 'receipts'));
  assert.ok(q(v.months[0].localAssigned, 9) >= q(r.receipts, 9));
});
test('incomplete Types stay unknown while known zero attribution is distinguishable', () => {
  const f = fixture();
  const slip = overview(f.d, { ...f.scope, type: JSON.stringify('SLIP ON') }, f.a);
  const botin = overview(f.d, { ...f.scope, type: JSON.stringify('BOTIN') }, f.a);
  assert.ok(slip.months.every(m => m.localAssigned === null && m.localPartial));
  assert.ok(botin.months.every(m => m.localAssigned === '0' && !m.localPartial));
  assert.ok(slip.months.every(m => m.general !== null));
});
test('global figures and residual stay identical across Gender and Type navigation', () => {
  const f = fixture(), base = view(f);
  for (const [gender, type] of [['MUJER', 'BOTIN'], ['MUJER', 'BOTA'], ['HOMBRE', null], ['UNISEX', 'ZAPATO']]) {
    const v = overview(f.d, { ...f.scope, gender: JSON.stringify(gender), type: type ? JSON.stringify(type) : all }, f.a);
    assert.deepEqual(v.totals, base.totals);
    assert.deepEqual(v.months.map(m => [m.general, m.assigned, m.residual]), base.months.map(m => [m.general, m.assigned, m.residual]));
  }
});
test('structured anchor identifies the historical reference, without certifying financial approval', () => {
  const f = fixture(), v = view(f); assert.match(v.sourceLabel, /Referencia histórica 2025/);
  assert.ok(v.months.every(m => m.sourceKind === 'general-reference' && m.referenceYear === 2025));
  assert.equal(v.approval, 'not-validated');
});
test('approval words and historical years in free text never establish approval or structured provenance', () => {
  const f = fixture(); f.d.months.forEach(m => { m.origin = 'APROBADO OFICIAL recepción confirmada referencia histórica 2025'; });
  const v = overview(f.d, f.scope);
  assert.equal(v.approval, 'not-validated'); assert.ok(v.months.every(m => m.sourceKind === 'unverified' && m.referenceYear === null));
  assert.doesNotMatch(v.sourceLabel, /Referencia histórica 2025/);
});
test('a mismatched anchor or amount cannot supply a verified provenance classification', () => {
  const f = fixture(), a = structuredClone(f.a); a.id = 'foreign';
  assert.ok(overview(f.d, f.scope, a).months.every(m => m.sourceKind === 'unverified'));
  a.id = f.a.id; a.months[0].value += 1;
  assert.equal(overview(f.d, f.scope, a).months[0].sourceKind, 'unverified');
});
test('ledger disagreement and split disagreement suppress misleading chart ratios', () => {
  for (const change of [f => { f.d.months[0].rows.find(r => r.receipts !== null).receipts = '999'; },
    f => { f.d.months[0].additionalAssigned = '999'; }]) {
    const f = fixture(); change(f); const v = view(f);
    assert.equal(v.months[0].reconciled, false); assert.equal(v.months[0].assignedPercent, null); assert.equal(v.totals.state, 'partial');
  }
});
test('duplicate or absent monthly frames are not counted twice or filled with zero', () => {
  for (const change of [f => f.d.months.push(structuredClone(f.d.months[0])), f => f.d.months.splice(0, 1)]) {
    const f = fixture(); change(f); const v = view(f);
    assert.equal(v.months[0].general, null); assert.equal(v.totals.state, 'partial'); assert.deepEqual(v.totals.includedMonths, [11, 12]);
  }
});
test('compatible alternate parent contexts use their own identity and original model amounts', () => {
  const f = fixture(); f.d.brand = 'KEDS'; f.d.className = 'ACCESORIOS';
  const v = overview(f.d, { ...f.scope, brand: 'KEDS', className: 'ACCESORIOS' });
  assert.equal(v.brand, 'KEDS'); assert.equal(v.className, 'ACCESORIOS'); assert.equal(v.totals.general, '1635.37702463');
  assert.equal(overview(f.d, f.scope), null);
});
test('display preparation accepts deeply frozen inputs and never changes stocks, DF inputs, budgets or source metadata', () => {
  const f = fixture(), before = JSON.stringify(f);
  const freeze = x => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };
  freeze(f); view(f); overview(f.d, { ...f.scope, type: JSON.stringify('BOTIN') }, f.a);
  assert.equal(JSON.stringify(f), before);
});
test('duplicate zero-attribution group identities still make the display ledger incompatible', () => {
  const f = fixture(), m = f.d.months[0], r = m.rows.find(r => r.receipts === '0');
  m.rows.push(structuredClone(r)); const v = view(f);
  assert.equal(v.months[0].reconciled, false); assert.equal(v.months[0].assignedPercent, null);
});
test('a genuinely underfunded motor result retains numeric grants to failed groups in the overview', () => {
  const f = fixture(); f.a.months.find(m => m.month === 10).value = 1;
  f.d = simulateJointReplenishment(f.s, f.c, f.a, { scenario: 'base-september', allocationPolicy: 'future-coverage', now: Date.parse(f.s.checkedAt) });
  const v = view(f), m = v.months[0], raw = f.d.months[0];
  assert.equal(m.general, '1'); assert.equal(m.assigned, '1'); assert.equal(m.residual, '0');
  assert.equal(m.reconciled, true); assert.equal(m.state, 'infeasible'); assert.ok(raw.rows.some(r => r.state === 'infeasible' && Number(r.receipts) > 0));
  assert.equal(q(m.assigned, 9), sum(raw.rows.filter(r => r.receipts !== null), 'receipts'));
  assert.equal(q(m.localAssigned, 9), sum(raw.rows.filter(r => r.gender === 'MUJER' && r.receipts !== null), 'receipts'));
});
