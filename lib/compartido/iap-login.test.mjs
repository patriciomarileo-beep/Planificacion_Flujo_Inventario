import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { registerHooks } from 'node:module';
import { OAuth2Client } from 'google-auth-library';

const state = globalThis.__iapAccessTest = { assertion: null, users: {}, reads: [], unavailable: false };
globalThis.__inventoryProjectAccessReaderV1 = async email => {
  state.reads.push(email);
  if (state.unavailable) throw new Error('Private database error');
  return state.users[email] ?? null;
};
const stub = source => ({ url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true });
const iapUrl = new URL('./iap-login.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/headers') return stub(`export async function headers() { return {get(name) { return name === 'x-goog-iap-jwt-assertion' ? globalThis.__iapAccessTest.assertion : 'accounts.google.com:forged@forus.cl'; }}; }`);
    if (specifier === './inventory-bigquery' && context.parentURL?.endsWith('/auth-service.ts')) return stub('export const inventoryBigQuery = {};');
    if (specifier === './iap-login' && context.parentURL?.endsWith('/auth-service.ts')) return stub(`export {IapIdentityError} from ${JSON.stringify(iapUrl)}; export const verifyIapIdentity = (...args) => globalThis.__iapAccessTest.verify(...args);`);
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
      try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
    }
    return next(specifier, context);
  },
});
const { createIapIdentityVerifier, iapExpectedAudience } = await import('./iap-login.ts');
const { getSessionAccess } = await import('./auth-service.ts');
const { createSessionToken } = await import('./auth.ts');
const env = { APP_URL: 'https://plan-flujo-financiero-276495805166.us-east4.run.app', K_SERVICE: 'plan-flujo-financiero' };
const audience = '/projects/276495805166/locations/us-east4/services/plan-flujo-financiero';
const now = () => Math.floor(Date.now() / 1000);
const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const publicKey = pair => pair.publicKey.export({ type: 'spki', format: 'pem' });
const claims = (overrides = {}) => ({ iss: 'https://cloud.google.com/iap', aud: audience, sub: 'accounts.google.com:123',
  email: 'active@forus.cl', hd: 'forus.cl', iat: now(), exp: now() + 600, ...overrides });
const jwt = (payload = claims(), pair = key, kid = 'fixture-key', alg = 'ES256') => {
  const header = Buffer.from(JSON.stringify({ alg, kid })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = header + '.' + body;
  return input + '.' + sign('sha256', Buffer.from(input), { key: pair.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
};
function verifierFixture() {
  const fixture = { keyReads: 0, fail: false, keys: { 'fixture-key': publicKey(key) } };
  const client = new OAuth2Client();
  client.getIapPublicKeys = async () => {
    fixture.keyReads++;
    if (fixture.fail) throw new Error('Private key service error');
    return { pubkeys: fixture.keys, res: { headers: new Headers({ 'cache-control': 'public, max-age=3600' }) } };
  };
  return { fixture, verify: createIapIdentityVerifier(client) };
}
process.env.ALLOWED_EMAIL_DOMAIN = 'forus.cl';
process.env.FORUS_SESSION_SECRET = 'test-iap-session-secret-with-at-least-32-characters';
test.beforeEach(() => {
  state.assertion = null; state.reads = []; state.unavailable = false;
  state.users = { 'active@forus.cl': { email: 'active@forus.cl', role: 'ANALISTA COMERCIAL', allowedBrands: ['KEDS'], personId: '123' } };
  process.env.APP_URL = env.APP_URL; process.env.K_SERVICE = env.K_SERVICE;
  delete process.env.IAP_EXPECTED_AUDIENCE;
  state.verify = verifierFixture().verify;
});

test('IAP audience comes from trusted Cloud Run settings or an explicit audience, never the token or request host', () => {
  assert.equal(iapExpectedAudience(env), audience);
  assert.equal(iapExpectedAudience({ ...env, APP_URL: 'https://custom.forus.cl' }), null);
  assert.equal(iapExpectedAudience({ ...env, K_SERVICE: 'different-service' }), null);
  assert.equal(iapExpectedAudience({ APP_URL: 'http://localhost:3000' }), null);
  const explicit = '/projects/276495805166/global/backendServices/12345';
  assert.equal(iapExpectedAudience({ IAP_EXPECTED_AUDIENCE: explicit }), explicit);
  assert.throws(() => iapExpectedAudience({ IAP_EXPECTED_AUDIENCE: 'https://attacker.example' }));
  assert.equal(iapExpectedAudience({ ...env, APP_URL: env.APP_URL + '.attacker.example' }), null);
});

test('real IAP ES256 signatures authorize only the intended service and corporate identity', async () => {
  const { verify } = verifierFixture();
  assert.deepEqual(await verify(jwt(), env), { sub: 'accounts.google.com:123', email: 'active@forus.cl' });
  for (const override of [{ aud: audience + '-other' }, { iss: 'https://accounts.google.com' }, { email: 'attacker@gmail.com' },
    { hd: 'other.example' }, { sub: '' }, { sub: 123 }, { exp: now() - 1 }, { iat: now() + 120 },
    { exp: now() + 3600 }, { gcip: { email: 'active@forus.cl' } }]) {
    await assert.rejects(verify(jwt(claims(override)), env), error => error.status === 401);
  }
  await assert.rejects(verify(jwt(claims(), other), env), error => error.status === 401);
  await assert.rejects(verify(jwt(claims(), key, 'fixture-key', 'none'), env), error => error.status === 401);
  await assert.rejects(verify('forged', env), error => error.status === 401);
});

test('IAP key reads are shared and cached, rotate for a new key, and fail closed when unavailable', async () => {
  const { fixture, verify } = verifierFixture();
  await Promise.all(Array.from({ length: 8 }, () => verify(jwt(), env)));
  assert.equal(fixture.keyReads, 1);
  fixture.keys = { rotated: publicKey(other) };
  await verify(jwt(claims(), other, 'rotated'), env);
  assert.equal(fixture.keyReads, 2);
  for (const kid of ['unknown-one', 'unknown-two']) await assert.rejects(verify(jwt(claims(), other, kid), env), error => error.status === 401);
  assert.equal(fixture.keyReads, 2, 'Unrecognized key IDs cannot force repeated external key reads');
  const next = verifierFixture(); next.fixture.fail = true;
  await assert.rejects(next.verify(jwt(), env), error => error.status === 503 && !error.message.includes('Private'));
});

test('IAP access needs no application cookie and uses current database roles and brand assignments', async () => {
  state.assertion = jwt();
  const access = await getSessionAccess(undefined);
  assert.equal(access.status, 200); assert.equal(access.user.email, 'active@forus.cl');
  assert.equal(access.user.role, 'ANALISTA COMERCIAL'); assert.deepEqual(access.user.allowedBrands, ['KEDS']);
  assert.deepEqual(state.reads, ['active@forus.cl']);
  const oldCookie = createSessionToken({ email: 'old@forus.cl', sub: 'old-sub', role: 'ADMINISTRADOR' });
  const current = await getSessionAccess(oldCookie);
  assert.equal(current.user.email, 'active@forus.cl'); assert.equal(current.user.role, 'ANALISTA COMERCIAL');
  state.users['active@forus.cl'] = null;
  assert.equal((await getSessionAccess(oldCookie)).status, 403);
  state.unavailable = true;
  assert.equal((await getSessionAccess(oldCookie)).status, 503);
});

test('forged IAP assertions and unsigned identity headers never fall back to an existing cookie', async () => {
  const cookie = createSessionToken({ email: 'old@forus.cl', sub: 'old-sub', role: 'ADMINISTRADOR' });
  state.assertion = jwt(claims(), other);
  assert.equal((await getSessionAccess(cookie)).status, 403); assert.deepEqual(state.reads, []);
  state.assertion = null;
  assert.equal((await getSessionAccess(undefined)).status, 401);
  state.users['old@forus.cl'] = { email: 'old@forus.cl', role: 'ADMINISTRADOR', allowedBrands: null, personId: '456' };
  assert.equal((await getSessionAccess(cookie)).user.email, 'old@forus.cl');
  process.env.IAP_EXPECTED_AUDIENCE = audience;
  assert.equal((await getSessionAccess(cookie)).status, 403);
});
