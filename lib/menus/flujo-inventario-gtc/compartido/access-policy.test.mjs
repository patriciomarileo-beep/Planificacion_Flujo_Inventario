import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({ resolve(s, c, next) {
  if (s.startsWith('@/')) s = new URL('../../../../' + s.slice(2), import.meta.url).href;
  try { return next(s, c); } catch (error) {
    const url = new URL(s + '.ts', c.parentURL);
    if (existsSync(url)) return { url: url.href, shortCircuit: true };
    throw error;
  }
} });
const { createGtcRequestAuthorizer } = await import('./access-policy.ts');
const request = brand => new Request('https://inventory.test/api/flujo-inventario-gtc/history' + (brand === undefined ? '' : '?marca=' + encodeURIComponent(brand)));
const authorized = scope => createGtcRequestAuthorizer(async () => ({user: { allowedBrands: scope }, status: 200, error: null}));
test('destination permissions permit assigned brands and deny unassigned/consolidated reads', async () => {
  const authorize = authorized(['CATERPILLAR']);
  assert.equal((await authorize(request('CATERPILLAR'))).status, 200);
  assert.equal((await authorize(request('caterpillar'))).status, 200);
  for (const brand of ['KEDS', '__ALL_BRANDS__', '']) {
    const access = await authorize(request(brand));
    assert.equal(access.status, 403); assert.equal(access.user, null);
  }
});
test('unrestricted target roles retain access; absent/malformed scopes fail closed', async () => {
  for (const brand of ['CATERPILLAR','KEDS','__ALL_BRANDS__']) assert.equal((await authorized(null)(request(brand))).status, 200);
  for (const scope of [undefined, {}, ['CATERPILLAR', 123]]) assert.equal((await authorized(scope)(request('CATERPILLAR'))).status, 403);
});
test('unauthenticated or revoked users never reach source reads', async () => {
  let reads = 0;
  for (const status of [401,403,503]) {
    const authorize = createGtcRequestAuthorizer(async () => ({ user: null, status, error: 'blocked' }));
    const access = await authorize(request('CATERPILLAR'));
    if (access.user) reads++;
    assert.equal(access.status, status);
  }
  assert.equal(reads, 0);
});
test('every private measure endpoint authenticates before reading and exposes only GET', () => {
  const base = '../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/';
  for (const route of ['history','options','receipts','stock-composition','financial-history','budget','brand-plan','sales','accounting-margin','annual-plan','version']) {
    const source = readFileSync(new URL(base + route + '/route.ts', import.meta.url), 'utf8');
    assert.match(source, /authorizeGtcRequest/);
    assert.match(source, /export async function GET/);
    assert.doesNotMatch(source, /export (?:async )?function (?:POST|PUT|PATCH|DELETE)/);
  }
  const catalog = readFileSync(new URL(base + 'financial-history/options/route.ts', import.meta.url), 'utf8');
  assert.match(catalog, /\(flujo-inventario\)\/\(compartido\)\/inventory-history\/options\/route/);
});
