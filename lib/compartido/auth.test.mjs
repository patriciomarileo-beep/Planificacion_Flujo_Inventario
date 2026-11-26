import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { createSessionToken, readSession, createGoogleFlow, readGoogleFlow } = await import('./auth.ts');
process.env.FORUS_SESSION_SECRET = 'unit-test-session-secret-with-at-least-32-characters';
process.env.ALLOWED_EMAIL_DOMAIN = 'forus.cl';
const identity = { sub: 'google-sub-123', email: 'User@forus.cl', role: 'ADMINISTRADOR' };
const now = 1800000000;

test('new sessions bind verified Google subject, company email, permitted role and eight-hour expiry', () => {
  const token = createSessionToken(identity, now);
  const session = readSession(token, now);
  assert.equal(session.provider, 'google'); assert.equal(session.email, 'user@forus.cl'); assert.equal(session.sub, identity.sub);
  assert.equal(readSession(token, now + 8 * 3600), null);
  assert.equal(readSession(token, now - 60), null);
  const altered = token.split('.');
  const body = JSON.parse(Buffer.from(altered[0], 'base64url')); body.email = 'another@forus.cl';
  altered[0] = Buffer.from(JSON.stringify(body)).toString('base64url');
  assert.equal(readSession(altered.join('.'), now), null);
  assert.equal(readSession(token + '.extra', now), null);
});

test('legacy email-only sessions and unapproved identities cannot authenticate', () => {
  const legacy = Buffer.from(JSON.stringify({ email: identity.email, exp: Date.now() + 3600000 })).toString('base64url');
  const signed = legacy + '.' + createHmac('sha256', process.env.FORUS_SESSION_SECRET).update(legacy).digest('base64url');
  assert.equal(readSession(signed, now), null);
  for (const override of [{ email: 'user@gmail.com' }, { email: 'user@forus.cl.evil.com' }, { role: 'ANALISTA FINANCIERO' }, { sub: '' }]) {
    assert.throws(() => createSessionToken({ ...identity, ...override }, now));
  }
  const secret = process.env.FORUS_SESSION_SECRET;
  process.env.FORUS_SESSION_SECRET = 'change-me-with-a-long-random-value';
  assert.throws(() => createSessionToken(identity, now));
  process.env.FORUS_SESSION_SECRET = secret;
});

test('OAuth flow is signed, browser-bound, time-limited and cannot be used as an application session', () => {
  const { flow, cookie } = createGoogleFlow(now);
  assert.deepEqual(readGoogleFlow(cookie, flow.state, now), flow);
  assert.equal(readGoogleFlow(cookie, 'wrong-state', now), null);
  assert.equal(readGoogleFlow(cookie, flow.state, now + 600), null);
  assert.equal(readGoogleFlow(undefined, flow.state, now), null);
  assert.equal(readSession(cookie, now), null);
  assert.notEqual(createGoogleFlow(now).flow.verifier, flow.verifier);
});

test('silent mode is bound to the signed browser flow and existing interactive flows remain valid', () => {
  const { flow, cookie } = createGoogleFlow(now, 'silent');
  assert.equal(readGoogleFlow(cookie, flow.state, now).mode, 'silent');
  const parts = cookie.split('.'), body = JSON.parse(Buffer.from(parts[0], 'base64url'));
  body.mode = 'interactive';
  parts[0] = Buffer.from(JSON.stringify(body)).toString('base64url');
  assert.equal(readGoogleFlow(parts.join('.'), flow.state, now), null);
  const signed = value => { const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return payload + '.' + createHmac('sha256', process.env.FORUS_SESSION_SECRET).update('google-login-flow:' + payload).digest('base64url'); };
  assert.equal(readGoogleFlow(signed({ ...flow, mode: 'unrecognized' }), flow.state, now), null);
  delete body.mode;
  assert.deepEqual(readGoogleFlow(signed(body), flow.state, now), body);
});
