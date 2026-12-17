import test from 'node:test';
import assert from 'node:assert/strict';
import { captureContext as context, captureUser as user, preservedRockfordCache, hasCapture, sha } from './fixtures/rockford-preserved-cache.mjs';
const { accessScope } = await import('../lib/compartido/company-policy.ts');
const { createHybridTrustedOriginalResolver } = await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts');
const { hybridRecoveryOriginalsMatch } = await import('../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity.ts');
const { planningSessionOriginalIntact } = await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session.ts');

test('preserved ROCKFORD sources build all server originals with no real financial I/O', { skip: !hasCapture }, async () => {
  const f = await preservedRockfordCache(), scope = sha(accessScope(user));
  const original = createHybridTrustedOriginalResolver({ sources: () => f.source, now: () => f.clock.value });
  const value = await original(context, scope, user);
  const inventory = value.session.applied.commercial.inventory;
  assert.equal(inventory.scopes.length, 24);
  assert.equal(inventory.scopes.reduce((n, p) => n + p.months.length, 0), 288);
  assert(planningSessionOriginalIntact(value.session));
  assert.equal(value.session.hybridRoyalty.source.months.length, 12);
  assert.strictEqual(await original(context, scope, user), value);
  f.clock.value += 5000;
  const independentlyPrepared = await createHybridTrustedOriginalResolver({ sources: () => f.source, now: () => f.clock.value })(context, scope, user);
  assert.notEqual(independentlyPrepared.session.original.inventory.source.now, value.session.original.inventory.source.now);
  assert.deepEqual(independentlyPrepared.session.sources, value.session.sources);
  assert(hybridRecoveryOriginalsMatch(independentlyPrepared.session.original, value.session.original));
  const originalGraph = value.session.original;
  const changed = { ...originalGraph, inventory: { ...originalGraph.inventory, source: { ...originalGraph.inventory.source,
    history: originalGraph.inventory.source.history.map((r,i) => i === 0 ? { ...r, receipts: r.receipts + .001 } : r) } } };
  assert.equal(hybridRecoveryOriginalsMatch(originalGraph, changed), false);
  assert.equal(hybridRecoveryOriginalsMatch(originalGraph, { ...originalGraph, identity: { ...originalGraph.identity, revisions: { ...originalGraph.identity.revisions, toolbox: 'changed-revision' } } }), false);
  assert.equal(f.forbidden, 0);
  assert.equal(f.source.counters.financialQueries, 0);
  await assert.rejects(original(context, scope, { ...user, allowedBrands: [] }), e => e.status === 403);
  await assert.rejects(original(context, 'browser-forged-scope', user), e => e.status === 403);
  f.tables.get(f.manifest.sources.find(s => s.table.endsWith('TB_CONSOLIDADA_TOOLBOX_CL')).table).etag = 'changed-financial-source';
  await assert.rejects(original(context, scope, user));
});
