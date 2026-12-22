import test from 'node:test';
import assert from 'node:assert/strict';
import { forbiddenCalls } from './fixtures/hybrid-normal-sources.mjs';
import { createHybridPlanClient, hybridPlanActivity, hybridAppliedSaved } from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts';
import { createHybridSaveHandler } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator.ts';
import { hybridRealConfiguration } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts';
import { createHybridPlanStorageBackend } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-storage-backend.ts';
import { HYBRID_SAVE_TRANSACTION_SQL } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-transaction.ts';
import { HYBRID_BROWSER_PROTOCOL } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser.ts';

// Controller/transport fixtures only: no financial values, actual Worker, server or BigQuery I/O.
const context = { brand: 'ROCKFORD', className: 'CALZADO', year: 2026 };
const oldId = '96915c95-a95d-4179-ba36-057601191894', otherId = '12345678-1234-1234-1234-123456789abc';
const counts = { general: 12, gender: 24, type: 252 };
const months = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, phase: 'projection', missing: [],
  salesOrigin: 'Synthetic controller fixture', receiptsOrigin: 'Synthetic controller fixture',
  ...Object.fromEntries(['opening', 'sales', 'margin', 'receipts', 'adjustments', 'cost', 'closing', 'previousYearSales', 'variation', 'inventoryDays', 'coverageDays', 'gmroi'].map(k => [k, null])) }));
const metadata = { id: oldId, updatedAt: '2026-12-16T18:50:36.000Z', updatedBy: 'previous-synthetic@forus.cl', identity: { model: 'hybrid', permissionScope: 'synthetic' } };
const heads = () => Object.fromEntries(Object.entries(counts).map(([level, count]) => [level, { id: oldId, updatedAt: metadata.updatedAt, count, contentHash: 'a'.repeat(64) }]));
const general = (id = oldId, updatedBy = metadata.updatedBy) => ({ ...context, id, updatedBy, updatedAt: metadata.updatedAt, months });
async function controller({ failure = false, wait } = {}) {
  const clock = Date.now(), expiry = new Date(clock + 3600000).toISOString(), applied = { version: 1, publicationId: 'synthetic-applied-1', publicationDomain: 'financial-memory' };
  const scopes = [{ kind: 'general' }, ...['A', 'B'].map(gender => ({ kind: 'gender', gender })),
    ...Array.from({ length: 21 }, (_, i) => ({ kind: 'type', gender: i < 10 ? 'A' : 'B', type: 'SYNTHETIC-' + i }))];
  const entry = { binding: { identity: { model: 'hybrid', permissionScope: 'synthetic' } },
    validity: { snapshotCheckedAt: new Date(clock - 1000).toISOString(), snapshotExpiresAt: expiry, catalogExpiresAt: expiry },
    session: { key: 'synthetic-session', hybridRoyalty: { syntheticArchiveAuthority: true }, draft: null, applied,
      original: { identity: context, commerce: { originals: { generalReference: {} } }, indicators: { source: {} },
        inventory: { source: { snapshot: { sources: {} } }, originals: { scopes: scopes.map(scope => ({ scope })) } } } } };
  const calls = []; let pending = false, archives = 0;
  const bytes = new Uint8Array([1, 2, 3]);
  const editor = { snapshot: () => ({ pending }), async archive(version) { archives++; return { version, digest: 'synthetic-digest', bytes }; } };
  const registry = { contextKey: () => 'pilot', existingEditor: () => editor, editor: () => editor };
  const client = createHybridPlanClient(registry, async (url, init = {}) => {
    if (url.includes('intent=originals')) return Response.json({ token: crypto.randomUUID(),
      fingerprint: init.headers['X-Hybrid-Original-Fingerprint'], capturedAt: metadata.updatedAt, registeredAt: metadata.updatedAt });
    calls.push({ url, init });
    if (init.method !== 'POST') return Response.json({ exists: true, metadata, expected: heads(), counts, plan: general(), simulated: true });
    await wait?.();
    if (failure) return Response.json({ error: 'Synthetic concurrent replacement conflict' }, { status: 409 });
    const id = init.headers['Idempotency-Key'];
    return Response.json({ id, counts, plan: general(id, 'current-synthetic@forus.cl'), simulated: true });
  });
  await client.registerOriginal(entry);
  assert(client.originalState(entry).descriptor, client.originalState(entry).error);
  return { client, entry, applied, calls, bytes, setPending: value => { pending = value; }, archives: () => archives };
}
test.afterEach(() => assert.equal(forbiddenCalls(), 0));

test('GUARDAR inspects only on click, cancel never writes, and confirmation sends the complete applied archive once', async () => {
  const c = await controller(); assert.equal(c.calls.length, 0);
  await c.client.save(c.entry);
  assert.equal(c.calls.length, 1); assert.equal(c.archives(), 0);
  assert.equal(c.client.state('pilot').replacement.id, oldId);
  assert.equal(c.client.state('pilot').plan.updatedBy, metadata.updatedBy);
  c.client.cancel('pilot'); assert.equal(c.calls.filter(c => c.init.method === 'POST').length, 0);
  await c.client.save(c.entry); await c.client.confirm('pilot');
  const posts = c.calls.filter(c => c.init.method === 'POST');
  assert.equal(posts.length, 1); assert.equal(c.archives(), 1); assert.equal(posts[0].init.body, c.bytes);
  assert.deepEqual(JSON.parse(atob(posts[0].init.headers['X-Hybrid-Expected'])), heads());
  assert.equal(c.entry.session.applied, c.applied);
  assert.equal(c.client.state('pilot').plan.updatedBy, 'current-synthetic@forus.cl');
  assert(hybridAppliedSaved(c.applied, c.client.state('pilot').savedApplied));
  assert.equal(hybridPlanActivity(c.client.state('pilot'), c.applied, false), 'Guardado exitoso.');
});

test('drafts and unapplied cell changes block inspection, serialization and POST without losing the applied state', async () => {
  for (const draft of [false, true]) {
    const c = await controller(); c.setPending(!draft); if (draft) c.entry.session.draft = { synthetic: true };
    await c.client.save(c.entry);
    assert.match(c.client.state('pilot').error, /Aplica o descarta/);
    assert.equal(c.calls.length, 0); assert.equal(c.archives(), 0); assert.equal(c.entry.session.applied, c.applied);
  }
});

test('failed replacement keeps the applied scenario and the previous save author/date', async () => {
  const c = await controller({ failure: true }), before = JSON.stringify(c.entry.session);
  await c.client.save(c.entry); await c.client.confirm('pilot');
  assert.match(c.client.state('pilot').error, /concurrent replacement/);
  assert.equal(JSON.stringify(c.entry.session), before);
  assert.equal(c.client.state('pilot').plan.id, oldId);
  assert.equal(c.client.state('pilot').plan.updatedAt, metadata.updatedAt);
  assert.equal(c.client.state('pilot').confirmation, null);
  assert.match(hybridPlanActivity(c.client.state('pilot'), c.applied, false), /Error de guardado/);
});

test('a newer applied scenario after inspection requires fresh confirmation and performs no POST', async () => {
  const c = await controller(); await c.client.save(c.entry);
  const newer = { ...c.applied, version: 2, publicationId: 'synthetic-applied-2' }; c.entry.session.applied = newer;
  await c.client.confirm('pilot');
  assert.match(c.client.state('pilot').error, /aplicado cambi/);
  assert.equal(c.calls.filter(c => c.init.method === 'POST').length, 0);
  assert.equal(c.entry.session.applied, newer);
});

test('saving, pending, unsaved and recovering statuses reflect the actual controller state', async () => {
  let release, entered; const blocked = new Promise(resolve => { release = resolve; }), posted = new Promise(resolve => { entered = resolve; });
  const c = await controller({ wait: () => { entered(); return blocked; } });
  assert.match(hybridPlanActivity(c.client.state('pilot'), c.applied, true), /pendientes de aplicar/);
  assert.match(hybridPlanActivity(c.client.state('pilot'), c.applied, false), /aplicados sin guardar/);
  await c.client.save(c.entry); const saving = c.client.confirm('pilot'); await posted;
  assert.match(hybridPlanActivity(c.client.state('pilot'), c.applied, false), /^Guardando/);
  await c.client.confirm('pilot'); // A second click cannot submit another request.
  assert.equal(c.calls.filter(c => c.init.method === 'POST').length, 1);
  release(); await saving;
  assert.match(hybridPlanActivity({ ...c.client.state('pilot'), busy: true, operation: 'recover' }, c.applied, false), /^Recuperando/);
});

test('the server rejects mixed or partial expected IDs before archive decoding or storage lookup', async () => {
  let lookups = 0, originals = 0, submits = 0;
  const handler = createHybridSaveHandler({ mode: 'local-simulation', origin: 'http://localhost:3000',
    maximumBytesBilled: '536870912', projectId: 'forus-analitica-test-datalake', now: Date.now,
    authorize: async () => ({ user: { email: 'synthetic@forus.cl', role: 'PLANIFICADOR FINANCIERO', allowedBrands: ['ROCKFORD'] }, permissionScope: 'synthetic', status: 200 }),
    original: async () => { originals++; return { session: {} }; }, // Already registered, no sources or storage.
    backend: { kind: 'local-simulation', lookup: async () => { lookups++; return { pending: true, fingerprint: 'a'.repeat(64) }; },
      submit: async () => { submits++; throw Error('Forbidden'); }, snapshot: async () => { throw Error('Forbidden'); } } });
  const request = expected => new Request('http://localhost:3000/save?' + new URLSearchParams(context), { method: 'POST', body: 'invalid archive',
    headers: { origin: 'http://localhost:3000', 'x-hybrid-transport': HYBRID_BROWSER_PROTOCOL, 'idempotency-key': otherId,
      'x-hybrid-expected': btoa(JSON.stringify(expected)), 'content-type': 'text/plain' } });
  for (const expected of [{ ...heads(), gender:null }, { ...heads(), type: { ...heads().type, id: otherId } }]) {
    const response = await handler(request(expected)); assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'existing-plan-conflict');
  }
  assert.equal(lookups, 0); assert.equal(originals, 0);
  const acceptedHead = await handler(request(heads())); assert.equal(acceptedHead.status, 415);
  assert.equal(lookups, 1); assert.equal(originals, 1); assert.equal(submits, 0);
});

test('real writes require the approved context and limits but no configured save ID', () => {
  const env = { HYBRID_REAL_PERSISTENCE_PROJECT_ID: 'forus-analitica-test-datalake', HYBRID_REAL_PERSISTENCE_CONTEXTS: JSON.stringify([context]),
    HYBRID_REAL_PERSISTENCE_MAXIMUM_BYTES_BILLED: '536870912', HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED: '33554432' };
  assert.equal(hybridRealConfiguration(env), null);
  assert(hybridRealConfiguration({ ...env, HYBRID_REAL_PERSISTENCE_READS_ENABLED: 'true' }));
  const enabled = hybridRealConfiguration({ ...env, HYBRID_REAL_PERSISTENCE_ENABLED: 'true' });
  assert(enabled);assert.equal(enabled.expectedPreviousId, undefined);
  assert.deepEqual(hybridRealConfiguration({ ...env, HYBRID_REAL_PERSISTENCE_ENABLED: 'true', HYBRID_REAL_PERSISTENCE_EXPECTED_ID: otherId }),enabled);
  assert.equal(enabled.maximumBytesBilled, '536870912'); assert.equal(enabled.readMaximumBytesBilled, '33554432');
  assert.equal(hybridRealConfiguration({ ...env, HYBRID_REAL_PERSISTENCE_ENABLED: 'true',
    HYBRID_REAL_PERSISTENCE_CONTEXTS: JSON.stringify([{ ...context, className: 'VESTUARIO' }]) }), null);
});

test('the backend validates the write ceiling independently from the recovery ceiling', async () => {
  let submissions = 0;
  const backend = createHybridPlanStorageBackend({ mode: 'local-simulation', projectId: 'forus-analitica-test-datalake',
    maximumBytesBilled: '536870912', readMaximumBytesBilled: '33554432', client: { kind: 'local-simulation',
      createJob: async () => { submissions++; throw { code: 403 }; }, createQueryJob: async () => { throw Error('Forbidden'); }, job: () => { throw Error('Forbidden'); } } });
  const job = { jobReference: { projectId: 'forus-analitica-test-datalake', location: 'us-east4', jobId: 'hybrid_save_' + 'a'.repeat(64) },
    labels: { hybrid_digest: 'a'.repeat(32), hybrid_digest_tail: 'a'.repeat(32) }, configuration: { query: {
      query: HYBRID_SAVE_TRANSACTION_SQL, useLegacySql: false, parameterMode: 'NAMED', useQueryCache: false, maximumBytesBilled: '536870912',
      queryParameters: ['archive', 'author', 'brand', 'className', 'heads', 'manifest', 'rowCount', 'rows', 'saveId', 'savedAt', 'texts', 'year'].map(name => ({ name, parameterType: { type: 'STRING' }, parameterValue: { value: '' } })) } } };
  await assert.rejects(backend.submit(job, 'a'.repeat(64)), error => error.code === 'storage-permission'); assert.equal(submissions, 1);
  job.configuration.query.maximumBytesBilled = '33554432';
  await assert.rejects(backend.submit(job, 'a'.repeat(64)), error => error.code === 'storage-job'); assert.equal(submissions, 1);
});
