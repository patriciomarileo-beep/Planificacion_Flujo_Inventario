import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { forbiddenCalls } from './fixtures/hybrid-normal-sources.mjs';
import { simulatedSdk } from '../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/live-reader.fixtures.mjs';
import { createTbxReader } from '../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/reader.ts';
import { createTbxReaderServices } from '../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/service.ts';
import { withHybridFinancialRequest } from '../lib/compartido/hybrid-financial-load.ts';

function environment(t) {
  const keys = ['HYBRID_FINANCIAL_BUDGET_POLICY', 'INVENTORY_VALIDATION_HYBRID_BUDGET_FILE',
    'INVENTORY_VALIDATION_BUDGET_FILE', 'INVENTORY_VALIDATION_TBX_BUDGET_FILE',
    'V2_HYBRID_INVENTORY_DATA_READS_ENABLED', 'V2_TBX_DATA_READS_ENABLED'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  process.env.V2_HYBRID_INVENTORY_DATA_READS_ENABLED = 'true';
  t.after(() => {
    for (const key of keys) if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    assert.equal(forbiddenCalls(), 0);
  });
}
const context = { brand: 'SYNTHETIC ALFA', className: 'CALZADO', year: 2026 };

test('normal Hybrid reads need no pilot fund and retain parameters and individual caps for any compatible context', async t => {
  environment(t);
  const sdk = simulatedSdk(), service = createTbxReaderServices((_client, location, options) => createTbxReader(sdk, location, options));
  for (const selected of [context, { ...context, brand: 'SYNTHETIC BETA', className: 'VESTUARIO' }, { ...context, brand: 'SYNTHETIC GAMMA', className: 'ACCESORIOS' }]) {
    const value = await service.readInventory(selected, 'synthetic-corporate-scope');
    assert.deepEqual(value.context, selected);
    assert.deepEqual(Object.keys(value.tables), ['stock', 'receipts']);
  }
  assert.equal(sdk.calls.filter(call => call.kind === 'data').length, 6);
  for (const call of sdk.calls.filter(call => call.request)) {
    assert.equal(call.request.maximumBytesBilled, call.id === 'stock' ? '1000000000' : '100000000');
    assert.equal(call.request.params.anio, 2026);
    if (call.id === 'stock') assert.equal(call.request.params.anio_anterior, 2025);
  }
});

test('Hybrid preflight and data jobs use the authorized individual limits and accept the complete 1.1 GB package', async t => {
  environment(t);
  const sdk = simulatedSdk({ rows: { stock: [], receipts: [], commercial: [] } }), submit = sdk.createQueryJob;
  sdk.createQueryJob = async request => {
    const result = await submit(request);
    if (request.dryRun) result[0].metadata.statistics.totalBytesProcessed = request.query.includes('TB_TOTAL_STOCK_TBX') ? '1000000000' : '100000000';
    return result;
  };
  const reader = createTbxReader(sdk, 'us-east4', { allowDataReads: () => true });
  const result = await reader.readInventory(context, 'synthetic-corporate-scope');
  assert.equal(result.stats.reduce((sum, stat) => sum + stat.estimatedBytes, 0), 1100000000);
  assert.equal(sdk.calls.filter(call => call.kind === 'data').length, 2);
  for (const call of sdk.calls.filter(call => call.request))
    assert.equal(call.request.maximumBytesBilled, call.id === 'stock' ? '1000000000' : '100000000');
});

test('Hybrid rejects either individual excess before data reads and the full TBX model retains its original caps', async t => {
  environment(t);
  for (const [inventory, stock, receipts] of [[true, 1000000001, 100], [true, 100, 100000001], [false, 389021697, 100], [false, 100, 10485761]]) {
    const sdk = simulatedSdk({ rows: { stock: [], receipts: [], commercial: [] } }), submit = sdk.createQueryJob;
    sdk.createQueryJob = async request => {
      const result = await submit(request);
      if (request.dryRun) result[0].metadata.statistics.totalBytesProcessed = String(request.query.includes('TB_TOTAL_STOCK_TBX') ? stock : receipts);
      return result;
    };
    const reader = createTbxReader(sdk, 'us-east4', { allowDataReads: () => true });
    await assert.rejects(inventory ? reader.readInventory(context, 'synthetic-corporate-scope') : reader.read(context, 'synthetic-corporate-scope'), error => error.status === 413);
    assert.equal(sdk.calls.filter(call => call.kind === 'data').length, 0);
    for (const call of sdk.calls.filter(call => call.request))
      assert.equal(call.request.maximumBytesBilled, call.id === 'stock' ? inventory ? '1000000000' : '389021696' : inventory ? '100000000' : '10485760');
  }
});

test('the Hybrid enable flag and the separate TBX approval remain enforced', async t => {
  environment(t);
  const sdk = simulatedSdk(), service = createTbxReaderServices((_client, location, options) => createTbxReader(sdk, location, options));
  process.env.V2_HYBRID_INVENTORY_DATA_READS_ENABLED = 'false';
  await assert.rejects(service.readInventory(context, 'synthetic-corporate-scope'), error => error.status === 403);
  process.env.V2_TBX_DATA_READS_ENABLED = 'true';
  await assert.rejects(service.read(context, 'synthetic-corporate-scope'), error => error.status === 403);
  assert.equal(sdk.calls.length, 0);
});

test('a configured shared validation guard is retained just as in Patricio instead of bypassed', async t => {
  environment(t);
  const directory = mkdtempSync(join(tmpdir(), 'hybrid-standard-guard-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'synthetic-ledger.json');
  writeFileSync(file, JSON.stringify({ runId: 'synthetic-shared-guard', estimatedLimit: 100, billedLimit: 100,
    closed: false, halted: null, tickets: [], rules: [], allowedTables: [], estimates: {}, versions: {}, epoch: 0, audit: [] }));
  process.env.INVENTORY_VALIDATION_BUDGET_FILE = file;
  const services = createTbxReaderServices((client, _location, options) => ({ client, options, peekOriginals: () => [] }));
  const reader = services.get('hybrid');
  assert.equal(reader.options.allowDataReads(), true);
  await assert.rejects(reader.client.createQueryJob({ query: 'SELECT 1', maximumBytesBilled: '1' }),
    error => error.name === 'InventoryValidationBudgetError');
});

test('an explicitly activated pilot keeps using its existing scoped budget path', async t => {
  environment(t);
  const services = createTbxReaderServices((client, _location, options) => ({ client, options, peekOriginals: () => [] }));
  const standard = services.get('hybrid');
  const request = new Request('http://unit.invalid/api/flujo-inventario-gtc/hybrid-sources?marca=SYNTHETIC%20ALFA&clase=CALZADO&anio=2026',
    { headers: { 'x-planning-model': 'hybrid' } });
  const response = await withHybridFinancialRequest(request, async () => {
    const pilot = services.get('hybrid');
    assert.notEqual(pilot, standard);
    assert.equal(pilot.options.allowDataReads(), true);
    return Response.json({ synthetic: true });
  }, { policy: () => ({ id: 'synthetic-opt-in-only', directory: tmpdir(), pool: { estimatedBytes: 100, billedBytes: 100, queryBytes: 100 } }),
    authorize: async () => ({ user: { email: 'synthetic@forus.cl' }, status: 200 }) });
  assert.equal(response.status, 200);
  assert.equal(services.get('hybrid'), standard);
});
