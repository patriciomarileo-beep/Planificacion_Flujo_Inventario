import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({ resolve(s, c, n) { try {
        return n(s, c);
    }
    catch (e) {
        if (s.startsWith('.') && c.parentURL) {
            const u = new URL(s + '.ts', c.parentURL);
            if (existsSync(u))
                return { url: u.href, shortCircuit: true };
        }
        throw e;
    } } });
const { selectV2CommercialMonths: select, v2CommercialValues: values, v2CommercialBusinessValues: business } = await import('./flujo-inventario-sales-v2.ts');
const { toolboxScenarioSales: legacySales, toolboxScenarioCosts: legacyCosts } = await import('./flujo-inventario-sales.ts');
const { scenarioYearMonths } = await import('../../../../components/menus/flujo-inventario-gtc/compartido/scenario-year.ts');
const { variationFromSales } = await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-model.ts');
const expected = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026 }, revision = JSON.stringify({ toolbox: 'verified-version' });
const point = (month, real, sales = 100, cost = 40) => ({ month, records: real ? 3 : 2, realRecords: real ? 2 : 0, salesRecords: 2, nullRecords: 0, nullCostRecords: 0, sales, totalSales: 999999, cost: real ? -999999 : -cost, realCost: real ? -cost : null, origins: real ? ['REAL', 'TY_ESTIMADO'] : ['FORECAST'] });
const fixture = () => ({ ...expected, source: 'bigquery', table: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL', cacheVersion: revision, selectionPolicy: 'real-forecast-2026', scenarios: [{ scenario: '2026E', executionDate: '2026-11-24', months: [point(9, true), point(10, true)], businessDetails: [] }, { scenario: '2026FR', executionDate: '2026-11-24', months: [point(10, false, 80, 30), point(11, false, 80, 30), point(12, false, 80, 30)], businessDetails: [] }, { scenario: '2026_E', executionDate: '2026-11-24', months: [point(10, false, 99999, 88888)], businessDetails: [] }] });
const m = (s, month = 10) => select(s, expected).find(m => m.month === month);
test('REAL wins as one sale/cost/margin decision even when FR and budget exist', () => { const s = fixture(), r = m(s); assert.equal(r.sales, 100); assert.equal(r.cost, 40); assert.equal(r.margin, 60); assert.equal(r.scenario, '2026E'); assert.equal(r.origin, 'REAL'); assert.equal(r.coverage, 'technical-presence-only'); assert.match(r.provenance, /no certifica cierre financiero/); assert.equal(s.scenarios[0].months[1].cost, -999999); });
test('FR is selected when REAL is absent; an absent pair stays pending instead of zero', () => { assert.equal(m(fixture(), 11).scenario, '2026FR'); const s = fixture(); s.scenarios = s.scenarios.filter(x => x.scenario === '2026_E'); const r = m(s); assert.equal(r.sales, null); assert.equal(r.cost, null); assert.equal(r.margin, null); assert.match(r.provenance, /pendiente/); });
test('incomplete REAL falls back to a complete FORECAST pair without borrowing its real cost', () => { for (const mutate of [p => p.sales = null, p => p.realCost = null, p => p.nullRecords = 1, p => p.salesRecords = 1]) {
    const s = fixture();
    mutate(s.scenarios[0].months[1]);
    const r = m(s);
    assert.equal(r.sales, 80);
    assert.equal(r.cost, 30);
    assert.equal(r.margin, 62.5);
    assert.equal(r.scenario, '2026FR');
} });
test('an incomplete, unclassified or non-FORECAST FR is rejected', () => { for (const mutate of [p => p.cost = null, p => p.sales = NaN, p => p.nullCostRecords = 1, p => p.origins = ['TY_ESTIMADO'], p => delete p.origins]) {
    const s = fixture();
    mutate(s.scenarios[1].months.find(m => m.month === 11));
    const r = m(s, 11);
    assert.equal(r.sales, null);
    assert.equal(r.cost, null);
} });
test('known zero REAL remains zero, does not fall back, and margin is explicitly noncalculable', () => { const s = fixture(); Object.assign(s.scenarios[0].months[1], { sales: 0, realCost: 0 }); const r = m(s); assert.equal(r.sales, 0); assert.equal(r.cost, 0); assert.equal(r.margin, null); assert.equal(r.scenario, '2026E'); assert.match(r.reason, /Margen no calculable/); });
test('mixed execution cuts, duplicate scenarios and unverified source revisions stay unavailable', () => { for (const mutate of [s => s.scenarios[1].executionDate = '2026-11-23', s => s.scenarios.push(structuredClone(s.scenarios[0])), s => s.cacheVersion = null, s => s.cacheVersion = 'invalid', s => s.table = 'OTHER', s => s.brand = 'OTHER', s => delete s.selectionPolicy]) {
    const s = fixture();
    mutate(s);
    assert.equal(m(s).status, 'pending');
} });
test('duplicate month cannot produce a mixed pair', () => { const s = fixture(); s.scenarios[0].months.push(structuredClone(s.scenarios[0].months[1])); assert.equal(m(s).scenario, '2026FR'); s.scenarios[1].months.push(structuredClone(s.scenarios[1].months[0])); assert.equal(m(s).status, 'pending'); });
test('November and December move from forecast to REAL without calendar-dependent month exceptions', () => { const s = fixture(); for (const month of [11, 12]) {
    assert.equal(m(s, month).origin, 'FORECAST');
    s.scenarios[0].months.push(point(month, true, 150 + month, 70));
    s.scenarios[1].months = s.scenarios[1].months.filter(p => p.month !== month);
    const r = m(s, month);
    assert.equal(r.origin, 'REAL');
    assert.equal(r.sales, 150 + month);
    assert.equal(r.cost, 70);
} });
test('output maps share provenance and the existing sheet recalculates margin and variation while retaining balances', () => { const s = fixture(), v = values(s, expected), key = '2026-10'; assert.equal(v.sales[key].origin, v.costs[key].origin); const observed = { year: 2026, month: 10, source: 'bigquery', quality: 'observed', opening: 4706, closing: 5230, cost: 40, receipts: 10 }; const r = scenarioYearMonths([], [observed], 2026, v.sales, v.costs, v.margins)[9]; assert.equal(r.sales, 100); assert.equal(r.cost, 40); assert.equal(r.margin, 60); assert.equal(variationFromSales(50, r.sales), 100); assert.equal(r.opening, 4706); assert.equal(r.closing, 5230); });
function detailFixture() { const source = fixture(), detail = structuredClone(source); detail.scenarios[0].businessDetails = ['A', 'B'].map((name, i) => ({ name, months: [9, 10].map(month => ({ ...point(month, true, i ? 40 : 60, i ? 15 : 25), records: i ? 1 : 2, realRecords: 1, salesRecords: 1 })) })); detail.scenarios[1].businessDetails = ['A', 'B'].map((name, i) => ({ name, months: [10, 11, 12].map(month => ({ ...point(month, false, i ? 30 : 50, i ? 10 : 20), records: 1, salesRecords: 1 })) })); return { source, detail }; }
test('business totals use the exact parent origin and conserve both measures', () => { const { source, detail } = detailFixture(), b = business(source, detail); for (const month of [9, 10, 11, 12]) {
    const key = '2026-' + month, r = m(source, month);
    assert.equal(b.states[key].available, true);
    assert.equal(b.sales.reduce((n, g) => n + g.months[key].value, 0), r.sales);
    assert.equal(b.costs.reduce((n, g) => n + g.months[key].value, 0), r.cost);
    assert.ok(b.sales.every(g => g.months[key].origin.includes(r.scenario)));
} });
test('missing or inconsistent business detail never falls back to another scenario or divides a total', () => { for (const mutate of [d => d.cacheVersion = 'other', d => d.scenarios[0].executionDate = '2026-11-23', d => d.scenarios[0].businessDetails[0].months[1].sales = 999, d => d.scenarios[0].businessDetails[0].months[1].realCost = null]) {
    const { source, detail } = detailFixture();
    mutate(detail);
    const b = business(source, detail);
    assert.equal(b.states['2026-10'].available, false);
    assert.ok(b.sales.every(g => g.months['2026-10'].value === null));
    assert.equal(m(source).sales, 100);
} });
test('null business names are retained and a missing child is zero only after exhaustive counts and totals reconcile', () => { const { source, detail } = detailFixture(); detail.scenarios[0].businessDetails[0].name = null; const b = business(source, detail); assert.ok(b.sales.some(g => g.businessDetail === null)); assert.equal(b.states['2026-10'].available, true); detail.scenarios[0].businessDetails[0].months[1].realRecords = 0; assert.equal(business(source, detail).states['2026-10'].available, false); });
test('legacy V1/2027 selection functions are untouched by using the explicit V2 selector', () => { const s = fixture(), boundary = { year: 2026, month: 10 }; assert.equal(legacySales(s, '2026_E', 2026, boundary)['2026-10'].value, 80); assert.equal(legacyCosts(s, '2026_E', 2026, boundary)['2026-10'].value, 40); const before = JSON.stringify(s); select(s, expected); business(s, null); assert.equal(JSON.stringify(s), before); assert.equal(legacySales(s, '2026_E', 2026, boundary)['2026-10'].value, 80); const next = { ...s, year: 2027, scenarios: [{ ...s.scenarios[1], scenario: '2027_E' }] }; assert.equal(legacySales(next, '2027_E', 2027, boundary)['2027-11'].value, 80); assert.equal(select(next, { ...expected, year: 2027 })[10].status, 'pending'); });
const captured = JSON.parse(readFileSync(new URL('./monthly-commercial.fixture.json', import.meta.url), 'utf8'));
test('captured 24-Nov-2026 source selects the compatible REAL/FORECAST pairs and reconciles all business months', () => {
    const chosen = select(captured.totals, captured.totals), b = business(captured.totals, captured.detail);
    const expected = [[9, 1213.100646, 479.937625, '2026E'], [10, 1810.453866, 799.399445, '2026E'], [11, 1526.753554395757, 624.175120242614, '2026FR'], [12, 2026.3876577512472, 840.587134296311, '2026FR']];
    for (const [month, sales, cost, scenario] of expected) {
        const r = chosen[month - 1];
        assert.equal(r.sales, sales);
        assert.equal(r.cost, cost);
        assert.equal(r.scenario, scenario);
        assert.equal(r.executionDate, '2026-11-24');
        assert.equal(r.margin, (sales - cost) / sales * 100);
    }
    assert.ok(chosen.every(r => r.status === 'available' && r.coverage === 'technical-presence-only'));
    assert.ok(Object.values(b.states).every(s => s.available));
    assert.equal(captured.testOnly, true);
});
test('captured source retains every existing monthly cost and REAL-sale values; no silent balance changes', () => {
    const v = values(captured.totals, captured.totals), oldCosts = legacyCosts(captured.totals, '2026_E', 2026, { year: 2026, month: 10 });
    for (let month = 1; month <= 12; month++) {
        const key = '2026-' + month;
        assert.equal(v.costs[key].value, oldCosts[key].value);
    }
    const oldSales = legacySales(captured.totals, '2026_E', 2026, { year: 2026, month: 10 });
    for (let month = 1; month <= 9; month++)
        assert.equal(v.sales['2026-' + month].value, oldSales['2026-' + month].value);
    assert.equal(oldSales['2026-10'].value, null);
    assert.equal(v.sales['2026-10'].value, 1810.453866);
});
