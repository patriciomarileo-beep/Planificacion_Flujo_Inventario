import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Resolve extensionless TypeScript imports only for this Node test process.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return nextResolve(specifier + '.ts', context); } catch { /* use normal resolution */ }
  }
  return nextResolve(specifier, context);
} });
const { BUDGET_CACHE_MS, createBudgetReader, MAX_BUDGET_BYTES } = await import('./reader.ts');

function fixture() {
  const state = { calls: [], bytes: 100, now: 0, origin: 'VENTAS_PRESUPUESTO', date: '2026-10-28', fail: false };
  const client = { async createQueryJob(options) {
    state.calls.push(options);
    assert.equal(options.maximumBytesBilled, String(MAX_BUDGET_BYTES));
    assert.ok(/^\s*SELECT\b/.test(options.query));
    assert.ok(!/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b/.test(options.query));
    assert.equal(options.params.scenario, '2027_E');
    assert.ok(!/MARGEN_CONTABILIDAD|ROYALTY/.test(options.query));
    if (options.dryRun) return [{ metadata: { statistics: { totalBytesProcessed: String(state.bytes) } } }];
    if (state.fail) throw new Error('Query failed');
    const rows = options.query.includes('CURRENT_TIMESTAMP') ? [{ snapshotTime: state.date + 'T12:00:00Z', year: '2027', origin: state.origin,
      executionDate: state.date, businesses: ['BRICK & LIFE', 'ECOMMERCE', 'MARKETPLACE', 'WHOLESALE'] }]
      : Array.from({ length: 12 }, (_, index) => ({ month: index + 1, sales: options.params.brand === 'KEDS' ? 0 : 100.123456,
        records: 49, nullRecords: 0, zeroRecords: options.params.brand === 'KEDS' ? 49 : 0, negativeRecords: 0,
        costSigned: options.params.brand === 'KEDS' ? 0 : -40, nullCostRecords: 0, positiveCostRecords: 0 }));
    return [{ async getQueryResults() { return [rows]; }, async getMetadata() { return [{ statistics: {
      totalBytesProcessed: '100', query: { totalBytesBilled: '100' },
    } }]; } }];
  } };
  return { state, read: createBudgetReader(client, 'us-east4', () => state.now) };
}

test('reader reuses the snapshot and results, deduplicates concurrent requests and isolates cached values', async () => {
  const { state, read } = fixture();
  const [first, second] = await Promise.all([read('CATERPILLAR', 'CALZADO'), read('CATERPILLAR', 'CALZADO')]);
  assert.equal(state.calls.length, 4); // guard + monthly, each with dry run
  assert.equal(first.rows.length, 12);
  assert.deepEqual(first, second);
  first.rows[0].sales = 999;
  assert.equal((await read('CATERPILLAR', 'CALZADO')).rows[0].sales, 100.123456);
  assert.equal(state.calls.length, 4);
  const zero = await read('KEDS', 'CALZADO');
  assert.equal(zero.allZero, true);
  assert.equal(zero.rows[0].commercialMarginPercent, null);
  assert.equal(second.rows[0].costCandidate, 40);
  assert.ok(second.rows[0].commercialMarginPercent > 60);
  assert.equal(state.calls.length, 6);
  const actualMonthly = state.calls.find(call => !call.dryRun && call.params.brand === 'KEDS');
  assert.equal(actualMonthly.params.executionDate, '2026-10-28');
  assert.equal(actualMonthly.params.snapshotTime, '2026-10-28T12:00:00Z');
  assert.ok(actualMonthly.query.includes('SUM(VENTA_COSTO)'));
});

test('cost guard rejects over-budget and unknown estimates without submitting a real query', async () => {
  for (const bytes of [MAX_BUDGET_BYTES + 1, Number.NaN]) {
    const { state, read } = fixture(); state.bytes = bytes;
    await assert.rejects(read('KEDS', 'CALZADO'), error => error.status === 413);
    assert.equal(state.calls.length, 1);
    assert.equal(state.calls[0].dryRun, true);
  }
});

test('all classes excludes services and keeps the brand, snapshot, scenario and monthly grouping', async () => {
  const {state,read}=fixture();
  const consolidated=await read('CATERPILLAR','__TOTAL_BRAND__');
  const totalQuery=state.calls.find(call=>!call.dryRun&&call.params.brand==='CATERPILLAR');
  assert.equal(consolidated.className,'__TOTAL_BRAND__');
  assert.equal(consolidated.rows.length,12);
  assert.ok(totalQuery.query.includes('UPPER(TRIM(MARCA)) = @brand'));
  assert.ok(totalQuery.query.includes("COALESCE(UPPER(TRIM(CLASE)), '') NOT IN ('SERVICIOS', 'UNIFORMES')"));
  assert.ok(totalQuery.query.includes('GROUP BY MES ORDER BY MES'));
  assert.ok(!totalQuery.query.includes('@className'));
  assert.equal(totalQuery.params.className,undefined);
  assert.equal(totalQuery.params.executionDate,'2026-10-28');
  await read('CATERPILLAR','CALZADO');
  const individualQuery=state.calls.find(call=>!call.dryRun&&call.params.className==='CALZADO');
  assert.ok(individualQuery.query.includes('UPPER(TRIM(CLASE)) = @className'));
  assert.ok(!individualQuery.query.includes("NOT IN ('SERVICIOS', 'UNIFORMES')"));
});

test('expired caches select the latest execution and monthly query failures remain retryable', async () => {
  const { state, read } = fixture();
  await read('KEDS', 'CALZADO');
  state.now += BUDGET_CACHE_MS + 1; state.date = '2026-10-29';
  assert.equal((await read('KEDS', 'CALZADO')).executionDate, '2026-10-29');
  assert.equal(state.calls.length, 8);
  state.fail = true;
  await assert.rejects(read('ROCKFORD', 'CALZADO'));
  state.fail = false;
  assert.equal((await read('ROCKFORD', 'CALZADO')).rows.length, 12);
});
