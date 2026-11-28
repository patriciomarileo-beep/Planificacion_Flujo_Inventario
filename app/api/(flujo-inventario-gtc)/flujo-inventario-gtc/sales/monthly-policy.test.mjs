import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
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
const { createToolboxSalesReader: reader, SALES_QUERY, SALES_DETAILS_QUERY, V2_SALES_QUERY, V2_SALES_DETAILS_QUERY } = await import('./reader.ts');
const filters = { brand: 'EXAMPLE', className: 'CALZADO', year: 2026 };
function mock() { const calls = [], state = { bytes: 280000000 }; const client = { async createQueryJob(o) { calls.push(o); assert.doesNotMatch(o.query, /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b/); const details = o.query === SALES_DETAILS_QUERY || o.query === V2_SALES_DETAILS_QUERY; assert.equal(o.maximumBytesBilled, String(details ? 350000000 : 300000000)); if (o.dryRun)
        return [{ metadata: { statistics: { totalBytesProcessed: String(state.bytes) } } }]; return [{ async getQueryResults() { return [[{ scenario: '2026E', month: 10, isTotal: 1, executionDate: '2026-11-24', records: 3, salesRecords: 1, realRecords: 1, nullRecords: 0, nullCostRecords: 0, nullRealCostRecords: 0, nullTotalSalesRecords: 0, sales: 100, totalSales: 999, cost: -500, realCost: -40, origins: ['REAL', 'TY_ESTIMADO'] }]]; } }]; } }; return { calls, state, read: reader(client, 'us-east4') }; }
test('origin metadata is opt-in while original query strings and unrequested responses stay unchanged', async () => { const h = mock(), old = await h.read(filters), fresh = await h.read(filters, { originEvidence: true }); assert.equal(h.calls[0].query, SALES_QUERY); assert.equal(h.calls[2].query, V2_SALES_QUERY); assert.equal(old.selectionPolicy, undefined); assert.equal(old.scenarios[0].months[9].origins, undefined); assert.equal(fresh.selectionPolicy, 'real-forecast-2026'); assert.deepEqual(fresh.scenarios[0].months[9].origins, ['REAL', 'TY_ESTIMADO']); for (const k of ['sales', 'realCost', 'records', 'salesRecords', 'realRecords'])
    assert.equal(fresh.scenarios[0].months[9][k], old.scenarios[0].months[9][k]); assert.match(V2_SALES_QUERY, /ARRAY_AGG\(DISTINCT ORIGEN_DATO IGNORE NULLS\)/); assert.equal(V2_SALES_QUERY.replace('ARRAY_AGG(DISTINCT ORIGEN_DATO IGNORE NULLS) AS origins,\n    ', ''), SALES_QUERY); assert.equal(V2_SALES_DETAILS_QUERY.replace('ARRAY_AGG(DISTINCT ORIGEN_DATO IGNORE NULLS) AS origins,\n    ', ''), SALES_DETAILS_QUERY); });
test('opt-in business origin evidence retains the existing 350 MB bound', async () => { const h = mock(); h.state.bytes = 327046333; await h.read(filters, { originEvidence: true, includeBusinessDetails: true }); assert.equal(h.calls[0].query, V2_SALES_DETAILS_QUERY); assert.equal(h.calls[1].maximumBytesBilled, '350000000'); });
test('over-budget and unknown dry runs never execute data jobs', async () => { for (const bytes of [350000001, NaN]) {
    const h = mock();
    h.state.bytes = bytes;
    await assert.rejects(h.read(filters, { originEvidence: true, includeBusinessDetails: true }), e => e.status === 413);
    assert.equal(h.calls.length, 1);
} });
test('origin policy cannot be activated for 2027; ordinary 2027 remains on the legacy reader', async () => { const h = mock(); await assert.rejects(h.read({ ...filters, year: 2027 }, { originEvidence: true }), e => e.status === 400); assert.equal(h.calls.length, 0); await h.read({ ...filters, year: 2027 }); assert.equal(h.calls[0].query, SALES_QUERY); });
