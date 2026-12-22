import test from 'node:test';
import assert from 'node:assert/strict';
import { captureContext as context, captureUser as user, hasCapture, preservedRockfordCache, sha } from './fixtures/rockford-preserved-cache.mjs';
import { simulatedBigQuerySdk } from './fixtures/hybrid-bigquery-sdk-simulator.mjs';
const load = name => import('../lib/menus/flujo-inventario-gtc/compartido/' + name + '.ts');
const { hybridRealConfiguration, createHybridRealPlanService } = await load('hybrid-plan-real-service');
const { createHybridBigQueryStorageClient } = await load('hybrid-plan-bigquery');
const { createHybridTrustedOriginalResolver } = await load('hybrid-plan-server-originals');
const { HYBRID_SAVE_TRANSACTION_SQL } = await load('hybrid-plan-save-transaction');
const { prepareHybridSaveTransaction } = await load('hybrid-plan-save-transaction');
const { createHybridPlanStorageBackend } = await load('hybrid-plan-storage-backend');
const { encodeHybridBrowserCheckpoint, browserArchiveHash, HYBRID_BROWSER_MEDIA, HYBRID_BROWSER_PROTOCOL, decodeHybridBrowserRecovery } = await load('hybrid-plan-browser');
const { accessScope } = await import('../lib/compartido/company-policy.ts');
const { financialGraphEqual } = await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
const { hybridInventoryOriginalContent, hybridIndicatorOriginalContent } = await import('../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-original-content.ts');
const config = { projectId: 'forus-analitica-test-datalake', maximumBytesBilled: '33554432', readMaximumBytesBilled: '33554432', contexts: [context] };
const url = 'http://localhost/api/flujo-inventario-gtc/hybrid-plan?' + new URLSearchParams(context);

test('the Current/non-Hybrid identity inputs are returned byte-for-byte unchanged', () => {
  const inventory = { snapshot: { sources: {} }, now: 1234, financialCutoff: 9 };
  const indicator = { now: 1234, financialCutoff: 9 };
  assert.strictEqual(hybridInventoryOriginalContent(inventory), inventory);
  assert.strictEqual(hybridIndicatorOriginalContent(indicator, false), indicator);
});

test('real configuration is blocked by default and requires explicit context and both byte limits', () => {
  assert.equal(hybridRealConfiguration({}), null);
  assert.equal(hybridRealConfiguration({ HYBRID_REAL_PERSISTENCE_ENABLED: 'true' }), null);
  const env = { HYBRID_REAL_PERSISTENCE_ENABLED: 'true', HYBRID_REAL_PERSISTENCE_PROJECT_ID: config.projectId,
    HYBRID_REAL_PERSISTENCE_MAXIMUM_BYTES_BILLED: config.maximumBytesBilled, HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED: config.readMaximumBytesBilled,
    HYBRID_REAL_PERSISTENCE_CONTEXTS: JSON.stringify([context]) };
  assert.deepEqual(hybridRealConfiguration(env).contexts.map(c => [c.brand, c.className, c.year]), [['ROCKFORD', 'CALZADO', 2026]]);
  assert.equal(hybridRealConfiguration({ ...env, HYBRID_REAL_PERSISTENCE_CONTEXTS: '[]' }), null);
  assert.equal(hybridRealConfiguration({ ...env, HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED: '0' }), null);
});

test('disabled real adapter and endpoints perform no authentication, original resolution or SDK calls', async () => {
  let calls = 0;
  const sdk = { createJob() { calls++; }, createQueryJob() { calls++; }, job() { calls++; } };
  const gate = { mode: 'bigquery', realEnabled: () => false };
  const client = createHybridBigQueryStorageClient({ gate, projectId: config.projectId, client: sdk });
  await assert.rejects(client.createQueryJob({}), e => e.status === 423);
  assert.throws(() => client.job('anything', {}), e => e.status === 423);
  const endpoints = createHybridRealPlanService({ config, enabled: () => false, origin: 'http://localhost', client,
    authorize: async () => { calls++; throw Error(); }, original: async () => { calls++; throw Error(); } });
  assert.equal((await endpoints.GET(new Request(url))).status, 423);
  assert.equal((await endpoints.POST(new Request(url, { method: 'POST' }))).status, 423);
  assert.equal(calls, 0);
});

test('the first-save absence checks are inside the same transaction before all three mutations', () => {
  const sql = HYBRID_SAVE_TRANSACTION_SQL;
  assert(sql.indexOf('BEGIN TRANSACTION') < sql.indexOf('IF(e.expected_id IS NULL, COUNT(r.level)=0'));
  assert(sql.indexOf('HYBRID_SAVE_CONFLICT') < sql.indexOf('MERGE INTO'));
  assert.equal((sql.match(/ AS expected_id/g) ?? []).length, 3);
  assert.equal((sql.match(/MERGE INTO/g) ?? []).length, 3);
  assert.equal((sql.match(/WHEN NOT MATCHED BY TARGET THEN INSERT/g) ?? []).length, 3);
  assert(sql.includes('ROLLBACK TRANSACTION'));
  assert(!sql.includes('_VERSION'));
});

test('ROCKFORD real-executor path saves and recovers all levels through the SDK simulator', { skip: !hasCapture }, async () => {
  const f = await preservedRockfordCache(), permissionScope = sha(accessScope(user));
  const resolve = createHybridTrustedOriginalResolver({ sources: () => f.source, now: () => f.clock.value });
  const trusted = await resolve(context, permissionScope, user), simulation = simulatedBigQuerySdk();
  let enabled = true;
  const client = createHybridBigQueryStorageClient({ gate: { mode: 'bigquery', realEnabled: () => enabled }, projectId: config.projectId, client: simulation.sdk });
  const create = (authorize = async () => ({ user, status: 200 })) => createHybridRealPlanService({ config, enabled: () => enabled, origin: 'http://localhost', client,
    authorize, original: resolve, now: () => f.clock.value });
  const endpoints = create(), bytes = await encodeHybridBrowserCheckpoint(trusted.session), digest = await browserArchiveHash(bytes);
  const id = crypto.randomUUID(), expected = { general: null, gender: null, type: null };
  const post = (saveId = id, heads = expected) => new Request(url, { method: 'POST', headers: { Origin: 'http://localhost',
    'Content-Type': HYBRID_BROWSER_MEDIA, 'X-Hybrid-Transport': HYBRID_BROWSER_PROTOCOL, 'Idempotency-Key': saveId,
    'X-Hybrid-Content-SHA256': digest, 'X-Hybrid-Expected': btoa(JSON.stringify(heads)) }, body: bytes });
  const first = await endpoints.POST(post());
  const receipt = await first.json(); assert.equal(first.status, 200, JSON.stringify(receipt));
  assert.deepEqual(receipt.counts, { general: 12, gender: 24, type: 252 }); assert.equal(receipt.simulated, false);
  assert.equal(new Set(Object.values(simulation.local.state).flat().map(r => r.ID_GUARDADO)).size, 1);
  assert.equal(simulation.calls.filter(c => c.phase === 'submit').length, 1);
  assert.equal((await endpoints.POST(post())).status, 200);
  assert.equal(simulation.calls.filter(c => c.phase === 'submit').length, 1);
  const get = await endpoints.GET(new Request(url, { headers: { 'X-Hybrid-Transport': HYBRID_BROWSER_PROTOCOL } }));
  assert.equal(get.status, 200);
  const restored = await decodeHybridBrowserRecovery(get);
  assert(financialGraphEqual(restored.checkpoint, trusted.session));
  assert.equal(restored.packet.recovery.sourceState, 'same'); assert.equal(restored.packet.recovery.editable, true);
  const different = await endpoints.POST(post(crypto.randomUUID())); assert.equal(different.status, 409);
  assert.equal(Object.values(simulation.local.state).flat().length, 288);
  // Reuse the already validated compact plan; do not repeat financial reconstruction for transaction faults.
  const prepared = prepareHybridSaveTransaction(restored.packet.plan, expected, config);
  const fault = simulatedBigQuerySdk(); fault.local.fail('gender-insert');
  const faultClient = createHybridBigQueryStorageClient({ gate: { mode: 'bigquery', realEnabled: () => true }, projectId: config.projectId, client: fault.sdk });
  const faultBackend = createHybridPlanStorageBackend({ mode: 'bigquery', realEnabled: () => true, ...config, client: faultClient });
  await assert.rejects(faultBackend.submit(prepared.job, prepared.fingerprint), e => e.status === 503);
  assert.equal(Object.values(fault.local.state).flat().length, 0);
  const otherId = crypto.randomUUID(), secondPlan = { ...restored.packet.plan, tables: Object.fromEntries(Object.entries(restored.packet.plan.tables).map(([level, rows]) => [level, rows.map(row => {
    const detail = JSON.parse(row.DETALLE_JSON); detail.hybrid.manifest.save.id = otherId;
    return { ...row, ID_GUARDADO: otherId, DETALLE_JSON: JSON.stringify(detail) };
  })])) };
  const second = prepareHybridSaveTransaction(secondPlan, expected, config), concurrent = simulatedBigQuerySdk();
  const concurrentClient = createHybridBigQueryStorageClient({ gate: { mode: 'bigquery', realEnabled: () => true }, projectId: config.projectId, client: concurrent.sdk });
  const concurrentBackend = createHybridPlanStorageBackend({ mode: 'bigquery', realEnabled: () => true, ...config, client: concurrentClient });
  const attempts = await Promise.allSettled([concurrentBackend.submit(prepared.job, prepared.fingerprint), concurrentBackend.submit(second.job, second.fingerprint)]);
  assert.equal(attempts.filter(v => v.status === 'fulfilled').length, 1);
  assert.equal(attempts.find(v => v.status === 'rejected').reason.status, 409);
  assert.equal(Object.values(concurrent.local.state).flat().length, 288);
  assert.equal(new Set(Object.values(concurrent.local.state).flat().map(r => r.ID_GUARDADO)).size, 1);
  // A browser cannot substitute a financially different original, even with a newly computed transport hash.
  const forged = { ...trusted.session, original: { ...trusted.session.original, identity: { ...trusted.session.original.identity,
    revisions: { ...trusted.session.original.identity.revisions, toolbox: 'forged-financial-revision' } } } };
  const forgedBytes = await encodeHybridBrowserCheckpoint(forged), forgedDigest = await browserArchiveHash(forgedBytes), emptySdk = simulatedBigQuerySdk();
  const emptyClient = createHybridBigQueryStorageClient({ gate: { mode: 'bigquery', realEnabled: () => true }, projectId: config.projectId, client: emptySdk.sdk });
  const untrusted = createHybridRealPlanService({ config, enabled: () => true, origin: 'http://localhost', client: emptyClient, original: resolve,
    authorize: async () => ({ user, status: 200 }), now: () => f.clock.value });
  const forgedResponse = await untrusted.POST(new Request(url, { method: 'POST', headers: { Origin: 'http://localhost',
    'Content-Type': HYBRID_BROWSER_MEDIA, 'X-Hybrid-Transport': HYBRID_BROWSER_PROTOCOL, 'Idempotency-Key': crypto.randomUUID(),
    'X-Hybrid-Content-SHA256': forgedDigest, 'X-Hybrid-Expected': btoa(JSON.stringify(expected)) }, body: forgedBytes }));
  assert([400,409].includes(forgedResponse.status)); assert.equal(emptySdk.calls.filter(c => c.phase === 'submit').length, 0);
  // Neither a role change nor an explicit nonempty head can authorize replacement in first-save mode.
  const viewer = create(async () => ({ user: { ...user, role: 'LECTOR' }, status: 200 }));
  assert.equal((await viewer.POST(post())).status, 403);
  enabled = false;
  assert.equal((await endpoints.GET(new Request(url))).status, 423);
  assert.equal(f.forbidden, 0);
});
