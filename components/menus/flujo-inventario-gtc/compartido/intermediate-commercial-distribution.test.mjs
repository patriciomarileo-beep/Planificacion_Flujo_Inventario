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
const { distributeIntermediateCommercial: distribute, createIntermediateCommercialCache, selectedIntermediateCommercial: selected } = await import('./intermediate-commercial-distribution.ts');
const { connectIntermediateCommercialRows: connect } = await import('./intermediate-commercial-presentation.ts');
const { inventoryUnits: q } = await import('./inventory-distribution-money.ts');
const all = '__GTC_ALL__', table = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
const scope = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026, collection: all, gender: JSON.stringify('MUJER'), type: all };
const row = (year, month, type, sales, cost) => ({ year, month, type, gender: 'MUJER', collection: 'SEASON-' + year, sales, cost, units: 1, records: 1, invalidSales: 0, invalidCost: 0, invalidUnits: 0 });
function fixture() {
    const version = '2026-11-11T18:09:58.575Z';
    const snapshot = { brand: scope.brand, className: scope.className, year: 2026, revision: 'joint-a', fetchedAt: '2026-11-24T12:39:06Z',
        sources: { commercial: { table, version } }, study: { input: { months: Array.from({ length: 9 }, (_, i) => ({ month: i + 1 })), composition: { groups: [{ id: 'A', gender: 'MUJER', type: 'A' }, { id: 'B', gender: 'MUJER', type: 'B' }] } } },
        commercial: Array.from({ length: 9 }, (_, i) => row(2026, i + 1, 'A', 10, 5)),
        commercialReference: { table, version, scope: 'all-collections-all-gt', rows: [2024, 2025].flatMap(y => [10, 11, 12].flatMap(m => [row(y, m, 'A', 60, 10), row(y, m, 'B', 40, 90)])), auditedPeriods: [2024, 2025].flatMap(year => [10, 11, 12].map(month => ({ year, month, state: 'passed' }))) } };
    const p = (month, real) => ({ month, records: 1, salesRecords: 1, realRecords: real ? 1 : 0, nullRecords: 0, nullCostRecords: 0, sales: 100, totalSales: 100, cost: -40, realCost: real ? -40 : null, origins: [real ? 'REAL' : 'FORECAST'] });
    const toolbox = { brand: scope.brand, className: scope.className, year: 2026, source: 'bigquery', table: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL', selectionPolicy: 'real-forecast-2026', cacheVersion: JSON.stringify({ toolbox: 'verified' }), scenarios: [
            { scenario: '2026E', executionDate: '2026-11-24', months: [p(10, true)], businessDetails: [] },
            { scenario: '2026FR', executionDate: '2026-11-24', months: [p(11, false), p(12, false)], businessDetails: [] }
        ] };
    return { snapshot, toolbox };
}
const m = (d, month = 10) => d.months[month - 1];
const total = (rows, field) => rows.reduce((s, r) => s + (r[field] === null ? 0n : q(r[field], 9)), 0n);
test('REAL aggregate and FORECAST aggregate are distributed with separate joint sales/cost shares', () => {
    const { snapshot, toolbox } = fixture(), d = distribute(snapshot, toolbox), oct = m(d);
    assert.equal(oct.origin, 'REAL');
    assert.equal(m(d, 11).origin, 'FORECAST');
    assert.match(oct.provenance, /GT ESTIMADO/);
    assert.equal(oct.referenceYear, 2025);
    assert.equal(oct.status, 'available');
    assert.deepEqual(oct.allocations.map(r => [r.sales, r.cost]), [['60', '4'], ['40', '36']]);
    assert.notEqual(oct.allocations[0].salesShare, oct.allocations[0].costShare);
    assert.equal(selected(d, scope, 10).sales, 100);
    assert.equal(selected(d, { ...scope, type: JSON.stringify('A') }, 10).cost, 4);
});
test('fallback changes the WHOLE monthly composition when a preferred year omits a supported segment', () => {
    const { snapshot: s, toolbox: t } = fixture();
    s.commercialReference.rows.push(row(2024, 11, 'C', 100, 100));
    const d = distribute(s, t), nov = m(d, 11);
    assert.equal(nov.referenceYear, 2024);
    assert.equal(nov.allocations.find(g => g.type === 'C').sales, '50');
    assert.equal(nov.allocations.find(g => g.type === 'A').sales, '30');
    assert.match(nov.reason, /Respaldo conjunto 2024/);
    assert.equal(m(d, 10).referenceYear, 2025);
});
test('December preserves the existing quality exclusion of 2025 and uses an eligible complete 2024 frame', () => {
    const { snapshot: s, toolbox: t } = fixture();
    assert.equal(m(distribute(s, t), 12).referenceYear, 2024);
    s.commercialReference.rows = s.commercialReference.rows.filter(r => !(r.year === 2024 && r.month === 12));
    const r = m(distribute(s, t), 12);
    assert.equal(r.mode, 'unavailable');
    assert.equal(r.unassignedSales, '100');
    assert.match(r.reason, /validación de calidad/);
});
test('negative group histories are rejected jointly, never clipped or used to create negative forecasts', () => {
    const { snapshot: s, toolbox: t } = fixture();
    for (const r of s.commercialReference.rows)
        if (r.year === 2025 && r.month === 10 && r.type === 'B')
            r.sales = -1;
    assert.equal(m(distribute(s, t)).referenceYear, 2024);
    for (const r of s.commercialReference.rows)
        if (r.year === 2024 && r.month === 10 && r.type === 'B')
            r.cost = -1;
    assert.equal(m(distribute(s, t)).status, 'pending');
    assert.equal(m(distribute(s, t)).unassignedCost, '40');
});
test('missing historical groups remain null; gender subtotals explicitly expose incomplete coverage', () => {
    const { snapshot: s, toolbox: t } = fixture();
    s.study.input.composition.groups.push({ id: 'C', gender: 'MUJER', type: 'C' });
    const d = distribute(s, t), r = m(d);
    assert.equal(r.status, 'partial');
    assert.equal(r.allocations.find(g => g.type === 'C').sales, null);
    assert.equal(r.allocations.find(g => g.type === 'C').salesShare, null);
    assert.equal(selected(d, scope, 10).partial, true);
    assert.match(selected(d, scope, 10).description, /Subtotal parcial/);
    assert.equal(selected(d, { ...scope, type: JSON.stringify('C') }, 10).sales, null);
});
test('invalid revisions, extraction controls and missing monetary evidence stay unavailable', () => {
    for (const mutate of [s => s.commercialReference.version = 'other', s => delete s.commercialReference, s => s.commercialReference.auditedPeriods = [], s => s.commercialReference.rows.forEach(r => r.cost = null)]) {
        const { snapshot: s, toolbox: t } = fixture();
        mutate(s);
        const r = m(distribute(s, t));
        assert.equal(r.mode, 'unavailable');
        assert.equal(r.unassignedSales, '100');
    }
});
test('missing or incompatible aggregate pairs are not filled with zero or historical amounts', () => {
    for (const mutate of [t => t.scenarios = [], t => t.scenarios[0].months[0].sales = null, t => t.cacheVersion = null, t => t.brand = 'OTHER']) {
        const { snapshot: s, toolbox: t } = fixture();
        mutate(t);
        const r = m(distribute(s, t));
        assert.equal(r.mode, 'unavailable');
        assert.equal(r.allocations.every(g => g.sales === null), true);
    }
});
test('registered observed months and any later GT detail are never overwritten by an aggregate distribution', () => {
    const { snapshot: s, toolbox: t } = fixture();
    const d = distribute(s, t);
    assert.ok(d.months.slice(0, 9).every(r => r.mode === 'observed'));
    s.commercial.push(row(2026, 10, 'A', 1, 1));
    assert.equal(m(distribute(s, t)).mode, 'observed');
});
test('monthly policy is reused dynamically when November switches to REAL', () => {
    const { snapshot: s, toolbox: t } = fixture();
    const p = { ...t.scenarios[0].months[0], month: 11, sales: 160, realCost: -70 };
    t.scenarios[0].months.push(p);
    const r = m(distribute(s, t), 11);
    assert.equal(r.origin, 'REAL');
    assert.equal(r.sales, '160');
    assert.equal(r.cost, '70');
});
test('exact quantized totals survive fractional weights, deterministically and without double distribution', () => {
    const { snapshot: s, toolbox: t } = fixture();
    for (const r of s.commercialReference.rows) {
        r.sales = r.type === 'A' ? 1 : 2;
        r.cost = r.type === 'A' ? 2 : 1;
    }
    t.scenarios[0].months[0].sales = 0.000000001;
    t.scenarios[0].months[0].realCost = -0.000000001;
    const d = distribute(s, t), r = m(d);
    assert.equal(total(r.allocations, 'sales'), 1n);
    assert.equal(total(r.allocations, 'cost'), 1n);
    assert.equal(r.unassignedSales, '0');
    assert.equal(r.unassignedCost, '0');
    assert.ok(r.allocations.every(g => Number(g.sales) >= 0 && Number(g.cost) >= 0));
    assert.deepEqual(distribute(s, t), d);
});
test('unknown history is not treated as zero; explicit registered zero shares are retained', () => {
    const { snapshot: s, toolbox: t } = fixture();
    for (const r of s.commercialReference.rows)
        if (r.type === 'B') {
            r.sales = 0;
            r.cost = 0;
        }
    const r = m(distribute(s, t));
    assert.equal(r.allocations.find(g => g.type === 'B').sales, '0');
    assert.equal(r.status, 'available');
});
test('one distribution is cached per source tuple and projected into gender/type contexts', () => {
    const { snapshot: s, toolbox: t } = fixture(), cache = createIntermediateCommercialCache(), a = cache.read(s, t);
    assert.equal(cache.read(structuredClone(s), structuredClone(t)), a);
    assert.equal(selected(a, { ...scope, brand: 'OTHER' }, 10), null);
    const newer = structuredClone(t);
    newer.cacheVersion = JSON.stringify({ toolbox: 'new' });
    assert.notEqual(cache.read(s, newer), a);
    assert.equal(selected(a, { ...scope, collection: JSON.stringify('SEASON') }, 10), null);
});
function grid() {
    return ['sales', 'variation', 'margin', 'opening', 'receipts', 'adjustments', 'cost', 'closing', 'financial-days', 'coverage-days', 'gmroi'].map(id => ({ id, label: id, unit: 'original', kind: 'calculated',
        cells: Array.from({ length: 12 }, (_, i) => ({ kind: 'value', context: 'segment', value: i < 9 ? 10 : null, unit: id === 'margin' ? 'margin' : 'money', provenance: 'original-' + id + '-' + i, availability: i < 9 ? 'observed' : 'not-connected' })),
        periodCells: { 1: { kind: 'value', value: 999, provenance: 'original H1' } } }));
}
test('presentation changes only future commercial cells, preserves inventory/DF and every observed month exactly', () => {
    const { snapshot: s, toolbox: t } = fixture(), before = grid(), saved = structuredClone(before), after = connect(before, scope, { distribution: distribute(s, t), loading: false, error: null });
    for (let i = 0; i < before.length; i++) {
        assert.deepEqual(after[i].cells.slice(0, 9), before[i].cells.slice(0, 9));
        assert.deepEqual(after[i].periodCells[1], before[i].periodCells[1]);
        if (!['sales', 'margin', 'cost'].includes(before[i].id))
            assert.deepEqual(after[i], before[i]);
    }
    assert.deepEqual(before, saved);
    assert.equal(after.find(r => r.id === 'sales').cells[9].value, 100);
    assert.equal(after.find(r => r.id === 'margin').cells[9].value, 60);
    assert.equal(after.find(r => r.id === 'cost').periodCells.year.value, 210);
    assert.deepEqual(connect(before, { ...scope, year: 2027 }, { distribution: distribute(s, t), loading: false, error: null }), before);
});
test('partial subtotals and their semester/year cells never claim complete commercial coverage', () => {
    const { snapshot: s, toolbox: t } = fixture();
    s.study.input.composition.groups.push({ id: 'C', gender: 'MUJER', type: 'C' });
    const rows = connect(grid(), scope, { distribution: distribute(s, t), loading: false, error: null }), r = rows.find(r => r.id === 'sales');
    assert.equal(r.cells[9].availability, 'partial');
    assert.equal(r.periodCells.year.availability, 'partial');
    assert.match(r.cells[9].provenance, /no es cero|No es cero/);
});
const captured = JSON.parse(readFileSync(new URL('./commercial-monthly-gt.fixture.json', import.meta.url), 'utf8'));
const parent = JSON.parse(readFileSync(new URL('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json', import.meta.url), 'utf8')).totals;
function capturedSnapshot() {
    return { brand: captured.brand, className: captured.className, year: 2026, revision: 'captured-compatible-source', fetchedAt: captured.capturedAt,
        sources: { commercial: { table, version: captured.commercialReference.version } }, commercial: captured.observedMonths.map(month => row(2026, month, 'BOTIN', 1, 1)),
        commercialReference: captured.commercialReference, study: { input: { composition: { groups: captured.groups }, months: captured.observedMonths.map(month => ({ month })) } } };
}
test('verified capture distributes October-December, preserves parent quanta and supports BOTIN/BOTA without Collection', () => {
    const s = capturedSnapshot(), d = distribute(s, parent), base = { ...scope, brand: s.brand, className: s.className }, before = JSON.stringify(s);
    for (const month of [10, 11, 12]) {
        const r = m(d, month);
        assert.equal(r.mode, 'estimated');
        assert.equal(r.referenceYear, 2024);
        assert.equal(r.status, 'partial');
        assert.equal(total(r.allocations, 'sales') + q(r.unassignedSales, 9), q(r.sales, 9));
        assert.equal(total(r.allocations, 'cost') + q(r.unassignedCost, 9), q(r.cost, 9));
        for (const type of ['BOTIN', 'BOTA']) {
            const p = selected(d, { ...base, type: JSON.stringify(type) }, month);
            assert.ok(p.sales > 0);
            assert.ok(p.cost > 0);
            assert.equal(p.partial, false);
        }
        const genders = [...new Set(r.allocations.map(g => g.gender))];
        assert.equal(genders.reduce((n, g) => n + total(r.allocations.filter(r => r.gender === g), 'sales'), 0n), q(r.sales, 9));
    }
    assert.equal(JSON.stringify(s), before);
    assert.equal(captured.testOnly, true);
});
test('all eight MUJER types remain in the captured universe; unreferenced types are not silently zero', () => {
    const s = capturedSnapshot(), d = distribute(s, parent), r = m(d);
    const women = r.allocations.filter(g => g.gender === 'MUJER');
    assert.equal(women.length, 8);
    assert.equal(women.find(g => g.type === 'GUILLERMINA').sales, null);
    assert.equal(women.find(g => g.type === 'SLIP ON').cost, null);
    assert.equal(r.allocations.find(g => g.gender === 'UNISEX' && g.type === 'ZAPATO').sales, null);
});
test('full captured presentation retains observed sales, costs, margins, inventory and YTD days for every gender/type', async () => {
    const { intermediatePlanningRows: rows } = await import('./intermediate-planning-rows.ts');
    const { observedPlanningHistory: history } = await import('./observed-inventory-planning.ts');
    const f = JSON.parse(readFileSync(new URL('./observed-inventory-financial-days.fixture.json', import.meta.url), 'utf8')).snapshot;
    f.commercialReference = captured.commercialReference;
    const distribution = distribute(f, parent);
    const contexts = [{ ...scope, brand: f.brand }, ...f.study.input.composition.groups.map(g => ({ ...scope, brand: f.brand, gender: JSON.stringify(g.gender), type: JSON.stringify(g.type) }))];
    for (const sc of contexts) {
        const h = history(f, sc), finance = { active: true, snapshot: f, error: null, loading: false };
        const old = rows(sc, h, 'ready', null, finance), next = rows(sc, h, 'ready', null, finance, { distribution, loading: false, error: null });
        for (let i = 0; i < old.length; i++) {
            assert.deepEqual(next[i].cells.slice(0, 9), old[i].cells.slice(0, 9));
            assert.deepEqual(next[i].periodCells[1], old[i].periodCells[1]);
            if (!['sales', 'cost', 'margin'].includes(old[i].id))
                assert.deepEqual(next[i], old[i]);
        }
        for (const id of ['opening', 'receipts', 'adjustments', 'closing', 'financial-days'])
            assert.ok(next.find(r => r.id === id).cells.slice(9).every(c => c.value === null));
    }
});
test('a cached valid pair is never reused for a foreign Toolbox context or historical reference version', () => {
    const { snapshot: s, toolbox: t } = fixture(), cache = createIntermediateCommercialCache();
    cache.read(s, t);
    const foreign = { ...t, brand: 'OTHER' };
    assert.equal(m(cache.read(s, foreign)).mode, 'unavailable');
    const missing = structuredClone(s);
    missing.commercialReference.version = 'other';
    assert.equal(m(cache.read(missing, t)).mode, 'unavailable');
});
