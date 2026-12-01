import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';

registerHooks({ resolve(specifier, context, next) {
    try { return next(specifier, context); }
    catch (error) {
        if (specifier.startsWith('.') && context.parentURL) {
            const url = new URL(specifier + '.ts', context.parentURL);
            if (existsSync(url)) return { url: url.href, shortCircuit: true };
        }
        throw error;
    }
} });
const { v2CommercialBusinessValues: business, v2CommercialValues: values } = await import('./flujo-inventario-sales-v2.ts');
const captured = JSON.parse(readFileSync(new URL('./monthly-commercial-2026-11-30.fixture.json', import.meta.url), 'utf8'));
const key = '2026-11';
const scenario = response => response.scenarios.find(row => row.scenario === '2026FR');
const month = response => scenario(response).months.find(row => row.month === 11);
function pair() {
    const point = (sales, cost, records) => ({ month: 11, sales, totalSales: sales, cost: -cost, realCost: null,
        records, salesRecords: records, realRecords: 0, nullRecords: 0, nullCostRecords: 0, origins: ['FORECAST'] });
    const source = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026, source: 'bigquery',
        table: captured.totals.table, cacheVersion: JSON.stringify({ toolbox: 'verified-cut' }), selectionPolicy: 'real-forecast-2026',
        scenarios: [{ scenario: '2026FR', executionDate: '2026-11-30', months: [point(1, 0.5, 2)], businessDetails: [] }] };
    const detail = structuredClone(source);
    scenario(detail).businessDetails = [{ name: 'A', months: [point(0.75, 0.375, 1)] }, { name: 'B', months: [point(0.25, 0.125, 1)] }];
    return { source, detail };
}
function rejected(source, detail) {
    const result = business(source, detail);
    assert.equal(result.states[key].available, false);
    assert.ok(result.sales.every(row => row.months[key].value === null));
    assert.ok(result.costs.every(row => row.months[key].value === null));
    return result;
}

test('original 30-Nov reader bodies recover all twelve business months without rounding or mutation', () => {
    const before = structuredClone(captured), parentBefore = values(captured.totals, captured.totals);
    const result = business(captured.totals, captured.detail);
    assert.equal(captured.testOnly, true);
    assert.notEqual(month(captured.totals).sales, month(captured.detail).sales, 'Original independent aggregations retain their numeric difference');
    assert.deepEqual(result.sales.map(row => row.businessDetail), ['BRICK & LIFE', 'ECOMMERCE', 'MARKETPLACE', 'WHOLESALE']);
    for (const parent of parentBefore.months) {
        const k = `2026-${parent.month}`, raw = captured.detail.scenarios.find(row => row.scenario === parent.scenario);
        assert.equal(result.states[k].available, true, k);
        for (const row of raw.businessDetails) {
            const original = row.months.find(point => point.month === parent.month);
            assert.equal(result.sales.find(item => item.businessDetail === row.name).months[k].value, original.sales);
            assert.equal(result.costs.find(item => item.businessDetail === row.name).months[k].value, -(parent.origin === 'REAL' ? original.realCost : original.cost));
        }
        const tolerance = Math.max(1, Math.abs(parent.sales), Math.abs(parent.cost)) * Number.EPSILON * (raw.businessDetails.length + 2) * 8;
        assert.ok(Math.abs(result.sales.reduce((sum, row) => sum + row.months[k].value, 0) - parent.sales) <= tolerance);
        assert.ok(Math.abs(result.costs.reduce((sum, row) => sum + row.months[k].value, 0) - parent.cost) <= tolerance);
    }
    assert.deepEqual(values(captured.totals, captured.totals), parentBefore);
    assert.deepEqual(captured, before);
});

test('exact monetary equality remains valid', () => {
    const { source, detail } = pair();
    assert.equal(business(source, detail).states[key].available, true);
});

for (const field of ['sales', 'cost']) {
    // Two businesses: existing same() uses max(1, |a|, |b|) * EPSILON * (2 + 2) * 8.
    for (const sign of [-1, 1]) {
        for (const [ulps, accepted] of [[31, true], [32, true], [33, false]]) {
            test(`${field}: ${sign * ulps} EPSILON at the existing tolerance boundary is ${accepted ? 'accepted' : 'rejected'}`, () => {
                const { source, detail } = pair();
                month(detail)[field] += sign * ulps * Number.EPSILON;
                assert.equal(business(source, detail).states[key].available, accepted);
            });
        }
    }
    test(`${field}: a one-peso financial mismatch remains rejected in original MM CLP units`, () => {
        const original = structuredClone(captured);
        month(original.detail)[field] += 0.000001;
        rejected(original.totals, original.detail);
    });
    test(`${field}: a material child mismatch is rejected even when detail totals match`, () => {
        const { source, detail } = pair();
        scenario(detail).businessDetails[0].months[0][field] += 0.01;
        assert.match(rejected(source, detail).states[key].reason, /no concilia/);
    });
}

const incompatible = {
    brand: detail => { detail.brand = 'OTHER'; },
    className: detail => { detail.className = 'OTHER'; },
    year: detail => { detail.year = 2027; },
    table: detail => { detail.table = 'OTHER'; },
    policy: detail => { delete detail.selectionPolicy; },
    revision: detail => { detail.cacheVersion = JSON.stringify({ toolbox: 'other-cut' }); },
    execution: detail => { scenario(detail).executionDate = '2026-11-29'; },
    scenario: detail => { scenario(detail).scenario = '2026_E'; },
    origin: detail => { month(detail).origins = ['TY_ESTIMADO']; },
    records: detail => { month(detail).records += 1; },
    childRecords: detail => { scenario(detail).businessDetails[0].months[0].records += 1; scenario(detail).businessDetails[0].months[0].salesRecords += 1; },
    duplicateScenario: detail => { detail.scenarios.push(structuredClone(scenario(detail))); },
    duplicateMonth: detail => { scenario(detail).months.push(structuredClone(month(detail))); },
    duplicateBusiness: detail => { scenario(detail).businessDetails.push(structuredClone(scenario(detail).businessDetails[0])); },
    duplicateBusinessMonth: detail => { scenario(detail).businessDetails[0].months.push(structuredClone(scenario(detail).businessDetails[0].months[0])); },
    absentMonth: detail => { scenario(detail).months = []; },
    absentBusinessMonth: detail => { scenario(detail).businessDetails[0].months = []; },
    absentBusinesses: detail => { scenario(detail).businessDetails = []; },
};
for (const [name, mutate] of Object.entries(incompatible)) {
    test(`incompatible ${name} remains rejected`, () => {
        const { source, detail } = pair();
        mutate(detail);
        rejected(source, detail);
    });
}
for (const field of ['sales', 'cost']) {
    for (const invalid of [null, undefined, NaN, Infinity, -Infinity]) {
        test(`invalid ${field}=${String(invalid)} stays unavailable`, () => {
            const { source, detail } = pair();
            month(detail)[field] = invalid;
            rejected(source, detail);
            const next = pair();
            scenario(next.detail).businessDetails[0].months[0][field] = invalid;
            rejected(next.source, next.detail);
        });
    }
}
test('null is not accepted as a certified zero', () => {
    const { source, detail } = pair();
    month(source).sales = 0;
    month(detail).sales = null;
    scenario(detail).businessDetails.forEach(row => { row.months[0].sales = 0; });
    rejected(source, detail);
    month(detail).sales = 0;
    const result = business(source, detail);
    assert.equal(result.states[key].available, true);
    assert.ok(result.sales.every(row => row.months[key].value === 0));
});
test('backed signed sales and cost movements retain their original signs and precision', () => {
    const { source, detail } = pair();
    month(source).sales = month(detail).sales = -1;
    month(source).cost = month(detail).cost = 0.5;
    for (const row of scenario(detail).businessDetails) {
        row.months[0].sales *= -1;
        row.months[0].cost *= -1;
    }
    // Independent aggregation differs by one ULP, while signed child rows stay untouched.
    month(detail).sales -= Number.EPSILON;
    const before = structuredClone({ source, detail }), result = business(source, detail);
    assert.equal(result.states[key].available, true);
    assert.deepEqual(result.sales.map(row => row.months[key].value), [-0.75, -0.25]);
    assert.deepEqual(result.costs.map(row => row.months[key].value), [-0.375, -0.125]);
    assert.deepEqual({ source, detail }, before);
});
