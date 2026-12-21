// Focused regression: real editor Worker transport, synthetic finances, no network or BigQuery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
const root = workerData?.root ?? process.cwd();
const load = relative => import(pathToFileURL(root + '/' + relative));

if (!isMainThread) {
  await load('tests/fixtures/hybrid-normal-sources.mjs'); // Blocks network/BigQuery and resolves TS imports.
  globalThis.self = { postMessage: (value, options) => parentPort.postMessage(value, options?.transfer) };
  await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor.worker.ts');
  parentPort.on('message', data => globalThis.self.onmessage({ data }));
} else {
  test('trusted registration and its actual error survive edit/Apply Worker copies; a different session cannot inherit either', { timeout: 90000 }, async () => {
    const { contexts, syntheticCompleteNormalSources, forbiddenCalls, sha } = await load('tests/fixtures/hybrid-normal-sources.mjs');
    const { accessScope } = await load('lib/compartido/company-policy.ts');
    const { createHybridNormalSourceFactory } = await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts');
    const { createHybridTrustedOriginalResolver, createHybridSessionOriginalRegistry } = await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts');
    const { createHybridPlanClient } = await load('components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts');
    const { createPlanningRuntimeEditor } = await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor.ts');
    const context = { brand: 'ROCKFORD', className: 'CALZADO', year: 2026 };
    contexts.push(context);
    const f = await syntheticCompleteNormalSources(context), scope = sha(accessScope(f.user));
    const origin = 'http://unit.invalid', url = origin + '/api/flujo-inventario-gtc/hybrid-plan?' + new URLSearchParams({ brand: context.brand, className: context.className, year: '2026' });
    const sources = createHybridNormalSourceFactory({ get: f.get, authorize: f.authorize, now: () => f.clock.value });
    const resolve = createHybridTrustedOriginalResolver({ sources, now: () => f.clock.value });
    const baseline = await resolve(context, scope, f.user, new Request(url));
    let preparations = 0, registrations = 0, posts = 0, rejectedRegistrations = 0, copies = 0, editor;
    const pins = createHybridSessionOriginalRegistry({ original: async () => { preparations++; return baseline; }, now: () => f.clock.value });
    const entry = { binding: { identity: { model: 'hybrid', permissionScope: scope } }, session: baseline.session };
    const registry = { contextKey: () => 'pilot', existingEditor: () => editor, editor: () => editor };
    const client = createHybridPlanClient(registry, async (address, init = {}) => {
      if (init.method === 'POST') { posts++; throw Error('No POST permitted'); }
      assert.equal(new URL(address, origin).searchParams.get('intent'), 'originals'); registrations++;
      const token = await pins.register(context, scope, f.user, init.headers['X-Hybrid-Original-Fingerprint'], new Request(new URL(address, origin)));
      return Response.json(token);
    });
    const cause = 'Synthetic registration rejected: incompatible financial revision';
    const rejected = createHybridPlanClient(registry, async () => { rejectedRegistrations++; return Response.json({ error: cause, code: 'session-original-mismatch' }, { status: 409 }); });
    await client.registerOriginal(entry);
    await rejected.registerOriginal(entry);
    const initial = entry.session.original, key = entry.session.key, descriptor = client.originalState(entry).descriptor;
    assert(descriptor); assert.equal(rejected.originalState(entry).error, cause);
    const worker = new Worker(new URL(import.meta.url), { workerData: { root }, execArgv: ['--experimental-strip-types'] });
    const adapter = { onmessage: null, onerror: null, postMessage: value => worker.postMessage(value), terminate: () => { void worker.terminate(); } };
    worker.on('message', data => { if (data.result) copies++; adapter.onmessage?.({ data }); });
    worker.on('error', error => adapter.onerror?.({ message: error.message }));
    editor = createPlanningRuntimeEditor(entry, baseline.policies, () => {}, () => adapter);
    try {
      const cell = { key: 'worker-sale', scope: { kind: 'type', gender: 'MUJER', type: 'BOTIN' }, field: 'sales', month: 12 };
      const point = initial.commerce.months[11].groups.find(g => g.gender === 'MUJER' && g.type === 'BOTIN');
      for (let version = 1; version <= 2; version++) {
        editor.text(cell, String(point.sales + version), String(point.sales + version - 1));
        assert.equal(await editor.commit(cell), true, editor.snapshot().error ?? 'commit rejected');
        assert.equal(await editor.apply(), true, editor.snapshot().error ?? 'apply rejected');
        assert.notEqual(entry.session.original, initial, 'the actual Worker must return copied originals');
        assert.equal(entry.session.key, key); assert.equal(entry.session.applied.version, version);
        assert.equal(entry.session.draft, null); assert.equal(editor.snapshot().pending, false);
        assert.equal(client.originalState(entry).descriptor, descriptor);
        assert.equal(client.originalState(entry).busy, false);
        assert.equal(rejected.originalState(entry).error, cause);
        await client.registerOriginal(entry); // Existing provider may run again: no request is necessary.
      }
      assert.equal(copies, 4); assert.equal(registrations, 1); assert.equal(preparations, 1); assert.equal(rejectedRegistrations, 1); assert.equal(posts, 0);
      const held = await pins.resolve(context, scope, f.user, new Request(url, { headers: { 'X-Hybrid-Original-Session': descriptor.token } }));
      assert.equal(held, baseline); // No fresh financial source preparation was requested.
      const different = { ...entry, session: { ...entry.session, key: key + ':different-financial-session' } };
      assert.equal(client.originalState(different).descriptor, undefined);
      assert.equal(rejected.originalState(different).error, null);
      assert.equal(client.originalState(entry).descriptor, descriptor);
      assert.equal(forbiddenCalls(), 0);
    } finally { editor.dispose(); await worker.terminate(); }
  });
}
