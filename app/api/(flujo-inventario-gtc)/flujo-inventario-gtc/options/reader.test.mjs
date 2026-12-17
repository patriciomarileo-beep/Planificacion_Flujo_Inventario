import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) { try { return next(specifier + '.ts', context); } catch {} }
  return next(specifier, context);
} });
const { createGtcCatalogReader, GtcReadError, GTC_MAX_BYTES, GTC_CACHE_MS, GTC_QUERY } = await import('./reader.ts');
const { createGtcOptionsGet } = await import('./handler.ts');
const fields = ['MARCA','CLASE','COLECCION_ACTUAL','GENERO','TIPO'].map(name => ({ name, type: 'STRING' })).concat({ name: 'ANO', type: 'INTEGER' });
function fixture() {
  const state = { now: Date.parse('2026-11-11T18:30:00Z'), modified: '1794420598575', fields, bytes: 146324562, calls: [], metadata: 0, fail: false };
  const client = {
    dataset() { return { table() { return { async getMetadata() { state.metadata++; return [{ schema: { fields: state.fields }, lastModifiedTime: state.modified }]; } }; } }; },
    async createQueryJob(options) {
      state.calls.push(options);
      assert.equal(options.maximumBytesBilled, String(GTC_MAX_BYTES));
      assert.ok(/^\s*SELECT\b/.test(options.query));
      assert.doesNotMatch(options.query, /TEMP_COLECCION|VENTA_NETA|COSTO|INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE/);
      assert.equal(options.params.brand, 'TEST');
      assert.equal(options.params.year, undefined);
      if (options.dryRun) return [{ metadata: { statistics: { totalBytesProcessed: String(state.bytes) } } }];
      if (state.fail) throw new Error('Controlled read timeout');
      return [{
        async getQueryResults() { return [[{ className: 'CLASS', collection: 'A', gender: 'X', type: 'ONE', years: [2024, 2026] }]]; },
        async getMetadata() { return [{ statistics: { creationTime: String(state.now), totalBytesProcessed: String(state.bytes), query: { totalBytesBilled: '146800640' } } }]; },
      }];
    },
  };
  return { state, client, read: createGtcCatalogReader(client, 'us-east4', () => state.now) };
}
test('reader verifies schema, dry-runs one brand catalog and returns actual tuples with years', async () => {
  const { state, read } = fixture();
  const body = await read('TEST');
  assert.equal(body.combinations.length, 1); assert.equal(body.combinations[0].collection, 'A');
  assert.deepEqual(body.years, [2024, 2026]); assert.equal(body.estimatedBytes, 146324562);
  assert.equal(body.billedBytes, 146800640);
  assert.equal(state.calls.length, 2); assert.equal(state.calls[0].dryRun, true); assert.equal(state.calls[1].dryRun, undefined);
  assert.ok(GTC_QUERY.includes('ARRAY_AGG(DISTINCT ANO'));
  assert.doesNotMatch(GTC_QUERY, /\bANO\s*=/);
});
test('concurrent calls coalesce and callers cannot mutate cached results', async () => {
  const { state, read } = fixture();
  const [first, second] = await Promise.all([read('TEST'), read('TEST')]);
  assert.equal(state.calls.length, 2);
  first.combinations[0].type = 'MUTATED';
  assert.equal(second.combinations[0].type, 'ONE');
  assert.equal((await read('TEST')).combinations[0].type, 'ONE');
  assert.equal(state.calls.length, 2);
});
test('metadata changes invalidate the brand cache; unchanged metadata does not repeat SELECTs', async () => {
  const { state, read } = fixture(); await read('TEST');
  state.now += 61_000; await read('TEST'); assert.equal(state.calls.length, 2);
  state.modified = String(Number(state.modified) + 1000); state.now += 61_000;
  await read('TEST'); assert.equal(state.calls.length, 4);
  state.now += GTC_CACHE_MS + 1; await read('TEST'); assert.equal(state.calls.length, 6);
});
test('over-budget or unknown estimates never execute a data query', async () => {
  for (const bytes of [GTC_MAX_BYTES + 1, NaN]) {
    const { state, read } = fixture(); state.bytes = bytes;
    await assert.rejects(read('TEST'), error => error.status === 413 && /No se ejecutó/.test(error.message));
    assert.equal(state.calls.length, 1); assert.equal(state.calls[0].dryRun, true);
  }
});
test('missing schema blocks all SELECTs and query errors remain retryable', async () => {
  const f = fixture(); f.state.fields = fields.filter(field => field.name !== 'GENERO');
  await assert.rejects(f.read('TEST'), /esquema/); assert.equal(f.state.calls.length, 0);
  const r = fixture(); r.state.fail = true;
  await assert.rejects(r.read('TEST'), /timeout/);
  r.state.fail = false; assert.equal((await r.read('TEST')).combinations.length, 1);
});
test('GET authenticates before reads, returns private responses and validates brand parameters', async () => {
  let reads = 0;
  const reader = async () => { reads++; return { source: 'bigquery' }; };
  const request = new Request('http://localhost/api/flujo-inventario-gtc/options?marca=TEST&anio=2027');
  for (const status of [401, 403, 503]) {
    const get = createGtcOptionsGet(async () => ({ user: null, status, error: 'Denied' }), reader);
    assert.equal((await get(request)).status, status);
  }
  assert.equal(reads, 0);
  const get = createGtcOptionsGet(async () => ({ user: { email: 'test@example.test' }, status: 200, error: null }), reader);
  const valid = await get(request); assert.equal(valid.status, 200); assert.equal(reads, 1);
  assert.equal(valid.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await get(new Request('http://localhost/api/flujo-inventario-gtc/options'))).status, 400);
  assert.equal(reads, 1);
});
test('GET propagates explicit cost failures and has no write handler', async () => {
  const get = createGtcOptionsGet(async () => ({ user: {}, status: 200, error: null }), async () => { throw new GtcReadError('Read blocked', 413); });
  const result = await get(new Request('http://localhost/api/flujo-inventario-gtc/options?marca=TEST'));
  assert.equal(result.status, 413);
  const source = readFileSync(new URL('./route.ts', import.meta.url), 'utf8');
  assert.match(source, /authorizeGtcRequest/); assert.match(source, /export async function GET/);
  assert.doesNotMatch(source, /export.*(POST|PUT|PATCH|DELETE)/);
});


test('Hybrid renews unchanged classification metadata after TTL without a financial query',async()=>{
 const f=fixture(),read=createGtcCatalogReader(f.client,'us-east4',()=>f.state.now,()=>true);
 const first=await read('TEST');f.state.now+=GTC_CACHE_MS+1;
 const renewed=await read('TEST');assert.equal(f.state.calls.length,2);
 assert.equal(renewed.fetchedAt,first.fetchedAt);assert.notEqual(renewed.expiresAt,first.expiresAt);
});
