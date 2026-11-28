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
const { generalReceiptAnchor: anchor } = await import('./intermediate-receipt-anchor.ts');
const { distributeIntermediateReceipts: distribute, selectedIntermediateReceipts: selected, receiptOutflowPreparation: prepare } = await import('./intermediate-receipt-distribution.ts');
const { connectIntermediateReceiptRows: connect, jointProjectedReceipts: cached } = await import('./intermediate-receipt-presentation.ts');
const { inventoryUnits: q } = await import('./inventory-distribution-money.ts');
const { intermediatePlanningRows } = await import('./intermediate-planning-rows.ts');
const { observedPlanningHistory: history } = await import('./observed-inventory-planning.ts');
const fixture = JSON.parse(readFileSync(new URL('./observed-inventory-financial-days.fixture.json', import.meta.url), 'utf8'));
const all = '__GTC_ALL__', scope = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026, gender: JSON.stringify('MUJER'), type: all, collection: all };
function data() {
    const s = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026, revision: 'joint-v1', sources: { financial: { version: '2026-11-20T12:17:25.686Z' } }, study: { input: { months: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(month => ({ month })), composition: { groups: ['A', 'B', 'C'].map(type => ({ id: JSON.stringify(['MUJER', type]), gender: 'MUJER', type })) } }, reconstruction: { status: 'feasible', rows: ['A', 'B', 'C'].map(type => ({ month: 9, groupId: JSON.stringify(['MUJER', type]), closing: '10' })) } } };
    const a = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026, ready: true, source: 'effective-v2-general-plan', unit: 'MMCLP', id: 'plan-v1', historyVersion: 'financial-v1', sourceModifiedAt: '2026-11-20T12:17:25.686Z',
        months: [10, 11, 12].map(month => ({ month, value: 1000, kind: 'general-reference', origin: 'Patrón BigQuery 2024', reason: '' })) };
    const b = { kind: 'independent-gt-receipts', brand: 'EXAMPLE', className: 'CALZADO', year: 2026, observationRevision: s.revision, anchorHistoryVersion: a.historyVersion,
        sourceTable: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_REPORTE_ACUMULATIVO', sourceRevision: '2026-11-24T12:00:00Z', unit: 'MMCLP',
        frames: [2024, 2025].flatMap(year => [10, 11, 12].map(month => ({ year, month, parentTotal: '100', parentCoverage: 'complete', quality: 'eligible', zeroCertified: false, reference: 'Synthetic independent GT-receipt proof for unit testing only',
            rows: s.study.input.composition.groups.map((g, i) => ({ groupId: g.id, value: String([20, 30, 50][i]), records: 1, coverage: 'observed' })) }))) };
    return { s, a, b };
}
const oct = d => d.months[0], total = r => r.rows.reduce((n, g) => n + (g.value === null ? 0n : q(g.value, 9)), 0n);
test('the adapter distributes independent receipt weights jointly and conserves every monetary quantum', () => {
    const { s, a, b } = data(), d = distribute(s, a, b);
    for (const m of d.months) {
        assert.equal(m.referenceYear, 2025);
        assert.equal(m.status, 'provisional');
        assert.deepEqual(m.rows.map(g => g.value), ['200', '300', '500']);
        assert.equal(total(m) + q(m.unassigned, 9), q(m.total, 9));
    }
    assert.equal(selected(d, scope, 10).value, 1000);
    assert.equal(selected(d, { ...scope, type: JSON.stringify('B') }, 10).value, 300);
});
test('incomplete GT evidence uses the full controlled receipt denominator and leaves a monetary residual', () => {
    const { s, a, b } = data();
    b.frames.forEach(f => f.rows = f.rows.slice(0, 2));
    const r = oct(distribute(s, a, b));
    assert.equal(r.status, 'partial');
    assert.equal(r.assigned, '500');
    assert.equal(r.unassigned, '500');
    assert.equal(r.rows[2].value, null);
    assert.deepEqual(r.rows.map(g => g.share), [0.2, 0.3, null]);
    assert.equal(total(r) + q(r.unassigned, 9), q(r.total, 9));
    assert.equal(selected(distribute(s, a, b), scope, 10).partial, true);
});
test('missing GT receipt evidence keeps the whole plan unassigned even when commercial shares and stock exist', () => {
    const { s, a } = data(), r = oct(distribute(s, a));
    assert.equal(r.total, '1000');
    assert.equal(r.assigned, '0');
    assert.equal(r.unassigned, '1000');
    assert.ok(r.rows.every(g => g.value === null));
    assert.match(r.reason, /No se reutilizan pesos de venta\/costo/);
});
test('2024 monthly receipt backup is eligible when 2025 is unavailable; another calendar month is never copied', () => {
    const { s, a, b } = data();
    b.frames = b.frames.filter(f => f.year !== 2025 || f.month !== 10);
    assert.equal(oct(distribute(s, a, b)).referenceYear, 2024);
    b.frames = b.frames.filter(f => f.month !== 10);
    const r = oct(distribute(s, a, b));
    assert.equal(r.referenceYear, null);
    assert.equal(r.unassigned, '1000');
});
test('incompatible contexts, revisions, units and sources never assign the parent budget', () => {
    for (const mutate of [b => b.observationRevision = 'other', b => b.anchorHistoryVersion = 'other', b => b.className = 'OTHER', b => b.sourceTable = 'COMMERCIAL_SALES', b => b.unit = 'CLP']) {
        const { s, a, b } = data();
        mutate(b);
        const r = oct(distribute(s, a, b));
        assert.equal(r.status, 'pending');
        assert.equal(r.unassigned, '1000');
        assert.match(r.reason, /incompatible/);
    }
});
test('missing and invalid parent plans are not inferred from sales, costs, adjustments or financial closure', () => {
    for (const mutate of [a => a.months[0].value = null, a => a.months[0].value = NaN, a => a.months[0].value = -1, a => a.ready = false, a => a.brand = 'OTHER']) {
        const { s, a, b } = data();
        mutate(a);
        assert.equal(oct(distribute(s, a, b)).total, null);
    }
});
test('explicit zero reference with complete certification differs from an absent row and a net zero', () => {
    const { s, a, b } = data();
    a.months.forEach(m => m.value = 0);
    b.frames.forEach(f => { f.parentTotal = '0'; f.zeroCertified = true; f.rows.forEach(r => { r.value = '0'; r.records = 0; r.coverage = 'certified-zero'; }); });
    const r = oct(distribute(s, a, b));
    assert.equal(r.status, 'provisional');
    assert.ok(r.rows.every(g => g.value === '0'));
    assert.match(r.reason, /no datos GT observados/);
    b.frames.forEach(f => f.zeroCertified = false);
    assert.equal(oct(distribute(s, a, b)).status, 'pending');
});
test('an ordinary zero aggregate does not create GT zeros without independent receipt evidence', () => {
    const { s, a } = data();
    a.months[0].value = 0;
    const r = oct(distribute(s, a));
    assert.equal(r.total, '0');
    assert.equal(r.unassigned, '0');
    assert.ok(r.rows.every(g => g.value === null));
});
test('duplicate groups, negative reference amounts and over-assigned denominators are rejected', () => {
    for (const mutate of [f => f.rows.push(f.rows[0]), f => f.rows[0].value = '-1', f => f.parentTotal = '1', f => f.parentCoverage = 'unknown', f => f.quality = 'rejected']) {
        const { s, a, b } = data();
        b.frames.forEach(mutate);
        assert.equal(oct(distribute(s, a, b)).status, 'pending');
    }
});
test('apportionment remains exact at the last monetary unit and deterministic', () => {
    const { s, a, b } = data();
    a.months[0].value = 0.000000001;
    const r = oct(distribute(s, a, b));
    assert.equal(total(r), 1n);
    assert.equal(r.unassigned, '0');
    assert.deepEqual(distribute(s, a, b), distribute(s, a, b));
});
test('a month already reconstructed from observed inputs is untouched', () => {
    const { s, a, b } = data();
    s.study.input.months.push({ month: 10 });
    assert.equal(oct(distribute(s, a, b)).status, 'observed');
});
test('changing unrelated commercial costs never changes receipt participation', () => {
    const { s, a, b } = data(), before = distribute(s, a, b);
    s.commercial = [{ month: 10, cost: 99999, sales: 99999 }];
    assert.deepEqual(distribute(s, a, b), before);
});
function aggregate() {
    return { brand: 'EXAMPLE', className: 'CALZADO', year: 2026, receiptHistoryVersion: 'financial-v1', receiptSourceModifiedAt: '2026-11-20T12:17:25.686Z', receiptScenarioId: 'local-v1', receiptsReady: true, ready: false, error: 'unrelated commercial detail absent',
        receiptReferences: Object.fromEntries([10, 11, 12].map(month => [month, { year: 2024, month, value: 100 }])),
        rows: [10, 11, 12].map(month => ({ year: 2026, month, receipts: 100, receiptsOrigin: 'Patrón BigQuery 2024' })) };
}
test('the anchor reuses actual general-sheet values without requiring a saved plan or business breakdown', () => {
    const a = anchor(aggregate(), true);
    assert.ok(a.ready);
    assert.deepEqual(a.months.map(m => m.value), [100, 100, 100]);
    assert.equal(a.months[0].kind, 'general-reference');
});
test('local receipt edits and restore change only the published scenario; they are never distributed twice', () => {
    const g = aggregate(), base = anchor(g, true);
    g.rows[0].receipts = 10;
    g.rows[0].receiptsOrigin = 'Supuesto manual';
    const edited = anchor(g, true, { '2026-10': '10' });
    assert.equal(edited.months[0].value, 10);
    assert.equal(edited.months[0].kind, 'manual');
    assert.notEqual(edited.id, base.id);
    const { s } = data();
    assert.equal(oct(distribute(s, edited)).unassigned, '10');
    assert.deepEqual(anchor(aggregate(), true), base);
});
test('saved general scenarios are rejected even with identity/provenance; absence-based zeros remain unknown', () => {
    const g = aggregate();
    g.rows[0].receiptsOrigin = 'Plan guardado en BigQuery · Supuesto';
    assert.equal(anchor(g, true).months[0].value, null);
    assert.equal(anchor(g, true, {}, { id: 'verified-plan', updatedAt: '2026-11-24T12:00:00Z' }).months[0].kind, 'pending');
    assert.equal(anchor(g, true, {}, { id: 'verified-plan', updatedAt: '2026-11-24T12:00:00Z' }).months[0].reference, undefined);
    g.rows[0].receipts = 0;
    g.rows[0].receiptsOrigin = 'Sin datos de ingresos: 0';
    assert.equal(anchor(g, true).months[0].value, null);
    g.rows[0].receipts = Infinity;
    assert.equal(anchor(g, true).months[0].value, null);
    assert.equal(anchor({ ...g, year: 2027 }, true), null);
});
test('an unavailable history revision and duplicate monthly anchor rows remain pending', () => {
    const g = aggregate();
    assert.equal(anchor(g, false).ready, false);
    g.receiptHistoryVersion = '';
    assert.ok(anchor(g, true).months.every(m => m.value === null));
    g.receiptHistoryVersion = 'financial-v1';
    g.rows.push(g.rows[0]);
    assert.equal(anchor(g, true).months[0].value, null);
});
test('H4.1 preparation carries only a valid preceding observed closure and never invents adjustments or later openings', () => {
    const { s, a, b } = data(), d = distribute(s, a, b), p = prepare(s, d, null);
    assert.ok(p.filter(r => r.period.month === 10).every(r => r.opening === '10'));
    assert.ok(p.filter(r => r.period.month > 10).every(r => r.opening === null));
    assert.ok(p.every(r => r.adjustments === null && r.readyForH41 === false && r.groupId.startsWith('[')));
});
test('receipt presentation preserves every observed cell, commercial estimate and future stock/DF cell', () => {
    const s = fixture.snapshot, sc = { ...scope, brand: s.brand }, f = { active: true, snapshot: s, loading: false, error: null };
    const rows = intermediatePlanningRows(sc, history(s, sc), 'ready', null, f), a = { ...data().a, brand: s.brand };
    const d = distribute(s, a), next = connect(rows, sc, d);
    for (let i = 0; i < rows.length; i++) {
        assert.deepEqual(next[i].cells.slice(0, 9), rows[i].cells.slice(0, 9));
        assert.deepEqual(next[i].periodCells[1], rows[i].periodCells[1]);
        if (rows[i].id !== 'receipts')
            assert.deepEqual(next[i], rows[i]);
    }
    assert.match(next.find(r => r.id === 'receipts').cells[9].provenance, /no asignado 1000/);
    assert.deepEqual(connect(rows, { ...sc, year: 2027 }, d), rows);
    assert.deepEqual(connect(rows, { ...sc, collection: JSON.stringify('INVIERNO-2026') }, d), rows);
});
test('the verified 25-group package cannot produce BOTIN/BOTA receipts from their positive forecast or different stocks', () => {
    const s = fixture.snapshot, a = { ...data().a, brand: s.brand }, d = distribute(s, a);
    assert.equal(d.months[0].rows.length, 25);
    for (const month of [10, 11, 12])
        for (const type of ['BOTIN', 'BOTA'])
            assert.equal(selected(d, { ...scope, brand: s.brand, type: JSON.stringify(type) }, month).value, null);
    assert.equal(selected(d, { ...scope, brand: s.brand }, 10).partial, true);
    assert.ok(d.months.every(r => r.unassigned === '1000' && r.rows.every(g => g.value === null)));
});
test('source snapshots and anchors remain immutable and joint cache is isolated by scenario', () => {
    const { s, a, b } = data(), old = JSON.stringify([s, a, b]);
    const d = cached(s, a, b);
    assert.equal(cached(s, a, b), d);
    assert.equal(JSON.stringify([s, a, b]), old);
    const next = { ...a, id: 'edited', months: a.months.map(m => ({ ...m, value: 10 })) };
    assert.notEqual(cached(s, next, b), d);
});
test('matching metadata versions are required even when the general scenario and GT proof individually exist', () => {
    const { s, a, b } = data();
    a.sourceModifiedAt = '2026-11-19T12:00:00Z';
    const r = oct(distribute(s, a, b));
    assert.equal(r.unassigned, '1000');
    assert.match(r.reason, /misma revisión financiera/);
    const g = aggregate();
    delete g.receiptSourceModifiedAt;
    assert.ok(anchor(g, true).months.every(m => m.value === null));
});
test('captured current history produces no October anchor and uses the unchanged general 2025 receipt pattern for November/December', async () => {
    const { buildProjectionContext, simulateInventory } = await import('./projection-model.ts');
    const capture = JSON.parse(readFileSync(new URL('./intermediate-receipt-history.fixture.json', import.meta.url), 'utf8'));
    const rows = Object.values(capture.histories).flatMap(v => v.rows.map(r => ({ ...r, margin: 0, source: 'bigquery' }))), context = buildProjectionContext(rows);
    const result = simulateInventory(context, { growth: 0, margin: null, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} });
    const { scenarioYearMonths } = await import('./scenario-year.ts');
    const aggregate = { ...aggregateForCapture(), rows: scenarioYearMonths(result.months, rows, 2026), receiptReferences: context.receiptReferences };
    function aggregateForCapture() { const g = { ...data().a, receiptSourceModifiedAt: fixture.snapshot.sources.financial.version }; return { ...g, receiptHistoryVersion: JSON.parse(capture.histories['2026'].cacheVersion).history, receiptScenarioId: 'captured-general', receiptsReady: true, brand: fixture.snapshot.brand }; }
    const a = anchor(aggregate, true);
    assert.equal(a.months[0].value, null);
    assert.match(a.months[0].origin, /Sin datos/);
    assert.equal(a.months[1].reference.year, 2025);
    assert.equal(a.months[2].reference.year, 2025);
    assert.equal(a.months[1].value, context.receiptReferences[11].value);
    assert.equal(a.months[2].value, context.receiptReferences[12].value);
    const d = distribute(fixture.snapshot, a);
    assert.equal(d.months[0].total, null);
    for (const m of d.months.slice(1)) {
        assert.equal(m.assigned, '0');
        assert.equal(m.unassigned, m.total);
        assert.ok(m.rows.every(g => g.value === null));
    }
    assert.equal(capture.testOnly, true);
});
