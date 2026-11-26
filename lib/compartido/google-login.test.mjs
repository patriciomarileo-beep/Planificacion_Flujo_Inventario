import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { createGoogleFlow } = await import('./auth.ts');
const { googleAuthorizationUrl, googleLoginConfig, verifiedGoogleIdentity, exchangeGoogleCode } = await import('./google-login.ts');
process.env.FORUS_SESSION_SECRET = 'unit-test-session-secret-with-at-least-32-characters';
process.env.APP_URL = 'http://localhost:3000';
process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/';
process.env.GOOGLE_CLIENT_ID = 'test-app.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'unit-test-only';
process.env.ALLOWED_EMAIL_DOMAIN = 'forus.cl';
const claims = nonce => ({ sub: 'google-sub', email: 'User@forus.cl', email_verified: true, hd: 'forus.cl', nonce, aud: process.env.GOOGLE_CLIENT_ID });

test('Google authorization requests minimal identity scopes, company hint, state, nonce and S256 PKCE', () => {
  const { flow } = createGoogleFlow();
  const url = new URL(googleAuthorizationUrl(flow));
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost:3000/');
  assert.equal(url.searchParams.get('state'), flow.state); assert.equal(url.searchParams.get('nonce'), flow.nonce);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), createHash('sha256').update(flow.verifier).digest('base64url'));
  assert.equal(url.searchParams.get('scope'), 'openid email');
  assert.equal(url.searchParams.get('access_type'), 'online');
  assert.equal(url.searchParams.get('prompt'), 'select_account');
  assert.ok(!url.toString().includes(process.env.GOOGLE_CLIENT_SECRET));
  assert.ok(!url.toString().includes(flow.verifier));
});

test('silent SSO reuses an existing Google session without requesting an account picker or credentials', () => {
  const { flow, cookie } = createGoogleFlow(undefined, 'silent');
  const url = new URL(googleAuthorizationUrl(flow));
  assert.equal(url.searchParams.get('prompt'), 'none');
  assert.equal(url.searchParams.get('scope'), 'openid email');
  assert.equal(url.searchParams.get('state'), flow.state);
  assert.equal(url.searchParams.get('nonce'), flow.nonce);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(cookie); assert.ok(!url.toString().includes(process.env.GOOGLE_CLIENT_SECRET));
});

test('a Google-verified token still requires matching nonce, verified corporate email and Workspace domain', () => {
  assert.deepEqual(verifiedGoogleIdentity(claims('nonce'), 'nonce', process.env.GOOGLE_CLIENT_ID), { sub: 'google-sub', email: 'user@forus.cl' });
  for (const override of [{ nonce: 'replay' }, { email_verified: false }, { hd: undefined }, { hd: 'evil.com' }, { email: 'user@gmail.com' }, { email: 'user@forus.cl.evil.com' }, { azp: 'another-client' }, { sub: '' }]) {
    assert.throws(() => verifiedGoogleIdentity({ ...claims('nonce'), ...override }, 'nonce', process.env.GOOGLE_CLIENT_ID));
  }
});

test('code exchange passes the private verifier and validates the ID token audience before trusting claims', async () => {
  const { flow } = createGoogleFlow(); const calls = [];
  const transport = {
    async getToken(options) { calls.push(options); return { tokens: { id_token: 'provider-signed-id-token' } }; },
    async verifyIdToken(options) { calls.push(options); return { getPayload: () => claims(flow.nonce) }; },
  };
  assert.equal((await exchangeGoogleCode('authorization-code', flow, transport)).email, 'user@forus.cl');
  assert.equal(calls[0].codeVerifier, flow.verifier); assert.equal(calls[0].redirect_uri, 'http://localhost:3000/');
  assert.equal(calls[1].audience, process.env.GOOGLE_CLIENT_ID);
  transport.verifyIdToken = async () => { throw new Error('Invalid signature or audience'); };
  await assert.rejects(exchangeGoogleCode('code', flow, transport), /google_failed/);
  transport.getToken = async () => ({ tokens: {} });
  await assert.rejects(exchangeGoogleCode('code', flow, transport), /google_failed/);
});

test('redirects cannot be moved to another host or an unhandled callback path', () => {
  process.env.GOOGLE_REDIRECT_URI = 'https://evil.example/callback'; assert.throws(googleLoginConfig);
  process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/unhandled'; assert.throws(googleLoginConfig);
  process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/';
});
