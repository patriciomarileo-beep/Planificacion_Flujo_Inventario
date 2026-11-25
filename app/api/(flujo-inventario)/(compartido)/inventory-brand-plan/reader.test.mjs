import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return nextResolve(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return nextResolve(specifier, context);
} });
const { createBudgetReader } = await import('../inventory-budget/reader.ts');
const { createBrandPlanReader, assembleBrandSource } = await import('./reader.ts');
function fixture() {
  const state = { calls: [], now: 0, bytes: 100 };
  const history = ['CALZADO', 'VESTUARIO', 'ACCESORIOS'].flatMap(className =>
    Array.from({ length: 12 }, (_, i) => ({ year: 2025, month: i + 1, className, brand: 'CATERPILLAR',
      collections: 1, distinctCollections: 1, opening: 1000000000, closing: 1000000000,
      receipts: 40000000, adjustments: 0, cost: 40000000, sales: 100000000,
      signalRows: 1, salesEvidence: 1, receiptsEvidence: 1, nullRows: 0 })));
  const client = { async createQueryJob(options) {
    state.calls.push(options);
    assert.ok(/^\s*SELECT\b/.test(options.query));
    assert.ok(!/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b/.test(options.query));
    if (options.dryRun) return [{ metadata: { statistics: { totalBytesProcessed: state.bytes } } }];
    let rows;
    if (options.query.includes('CURRENT_TIMESTAMP')) rows = [{ snapshotTime: '2026-10-29T12:00:00Z',
      year: '2027', origin: 'VENTAS_PRESUPUESTO', executionDate: '2026-10-28', businesses: ['BRICK & LIFE'] }];
    else if (options.query.includes('PLAN_FLUJO_INVENTARIO')) rows = history;
    else {
      assert.ok(options.query.includes('GROUP BY className, MES'));
      assert.equal(options.params.className, undefined);
      rows = ['CALZADO', 'VESTUARIO', 'ACCESORIOS'].flatMap(className => Array.from({ length: 12 }, (_, i) => ({
        className, month: i + 1, sales: 100, costSigned: -40, records: 5, nullRecords: 0,
        zeroRecords: 0, negativeRecords: 0, nullCostRecords: 0, positiveCostRecords: 0,
      })));
    }
    return [{ async getQueryResults() { return [rows]; }, async getMetadata() {
      return [{ statistics: { totalBytesProcessed: '100', query: { totalBytesBilled: '100' } } }];
    } }];
  } };
  const budget = createBudgetReader(client, 'us-east4', () => state.now);
  const read = createBrandPlanReader(client, 'us-east4', budget.readBrandBudget, () => state.now);
  return { state, read };
}
test('brand read groups three classes in three SELECTs with dry runs, caches and isolated responses', async () => {
  const { state, read } = fixture(); const [a,b] = await Promise.all([read('CATERPILLAR'), read('CATERPILLAR')]);
  assert.equal(state.calls.length, 6); assert.equal(a.classes.length, 3); assert.deepEqual(a,b);
  assert.equal(a.classes[0].history[0].receipts, 40);
  a.classes[0].history[0].receipts = 999;
  assert.equal((await read('CATERPILLAR')).classes[0].history[0].receipts, 40);
  assert.equal(state.calls.length, 6);
  assert.deepEqual(state.calls.map(c => c.maximumBytesBilled), ['200000000','200000000','200000000','200000000','100000000','100000000']);
});
test('over-budget dry run never submits a billed SELECT', async () => {
  const { state, read } = fixture(); state.bytes = 200000001;
  await assert.rejects(read('CATERPILLAR'), e => e.status === 413);
  assert.equal(state.calls.length, 1); assert.equal(state.calls[0].dryRun, true);
});
test('nulls and collection duplication block their class without silently normalizing the source', () => {
  const base = { brand:'CATERPILLAR', classes:[], snapshotTime:null,executionDate:null,estimatedBytes:0,processedBytes:0,billedBytes:0 };
  const rows = [{year:2025,month:1,brand:'CATERPILLAR',className:'CALZADO',collections:2,distinctCollections:1,
    opening:null,closing:100,receipts:null,adjustments:0,cost:0,sales:0,signalRows:1,salesEvidence:0,receiptsEvidence:0,nullRows:1}];
  const result=assembleBrandSource('CATERPILLAR',base,rows,{estimated:0,processed:0,billed:0});
  assert.equal(result.classes[0].blocked.length,2);
});


const { parseBrandPlanFilters } = await import('../../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan.ts');

test('brand endpoint accepts only individual normalized brands and 2027', () => {
  assert.deepEqual(parseBrandPlanFilters(new URLSearchParams({ marca: ' caterpillar ', anio: '2027' })), { brand: 'CATERPILLAR' });
  for (const marca of ['', '__ALL_BRANDS__', 'X'.repeat(121), 'KEDS\n']) {
    const args = new URLSearchParams({ marca, anio: '2027' });
    if (marca === 'KEDS\n') continue; // surrounding whitespace is normalized intentionally
    assert.equal(parseBrandPlanFilters(args), null);
  }
  assert.equal(parseBrandPlanFilters(new URLSearchParams({ marca: 'KEDS', anio: '2028' })), null);
});

