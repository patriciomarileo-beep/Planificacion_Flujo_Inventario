import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isAllowedCompanyEmail, isCompanyRole, normalizeEmail } from './company-policy';
import type { CompanyRole } from './company-policy';
import { experimentalReturnPath } from './experimental-return';
export { isAllowedCompanyEmail, normalizeEmail } from './company-policy';

export const SESSION_COOKIE_NAME = 'plan_flujo_session';
export const GOOGLE_FLOW_COOKIE_NAME = 'plan_flujo_google_flow';
export const SESSION_SECONDS = 8 * 60 * 60;
export const GOOGLE_FLOW_SECONDS = 10 * 60;
export interface GoogleSession {
  v: 2; provider: 'google'; sub: string; email: string; role: CompanyRole; iat: number; exp: number;
}
export interface GoogleFlow { state: string; nonce: string; verifier: string; iat: number; exp: number; mode?: 'interactive' | 'silent'; returnTo?:string }
function sessionSecret() {
  const secret = process.env.FORUS_SESSION_SECRET || process.env.AUTH_SECRET || '';
  if (secret.length < 32 || /change-me|dev-plan-flujo-financiero-secret/i.test(secret)) throw new Error('Configura FORUS_SESSION_SECRET con al menos 32 caracteres aleatorios.');
  return secret;
}
export function secureEqual(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function sign(purpose: string, payload: string) {
  return createHmac('sha256', sessionSecret()).update(purpose + ':' + payload).digest('base64url');
}
function encode(purpose: string, value: object) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return payload + '.' + sign(purpose, payload);
}
function decode(purpose: string, token: string | undefined): Record<string, unknown> | null {
  if (!token || token.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const [payload, signature] = token.split('.');
    if (!secureEqual(signature, sign(purpose, payload))) return null;
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
function validPeriod(value: Record<string, unknown>, seconds: number, now: number) {
  return typeof value.iat === 'number' && Number.isInteger(value.iat) && value.iat > 0 && value.iat <= now + 30
    && typeof value.exp === 'number' && Number.isInteger(value.exp) && value.exp > now
    && value.exp > value.iat && value.exp - value.iat <= seconds;
}
export function createSessionToken(identity: { sub: string; email: string; role: CompanyRole }, now = Math.floor(Date.now() / 1000)) {
  if (!identity.sub || identity.sub.length > 255 || !isAllowedCompanyEmail(identity.email) || !isCompanyRole(identity.role)) throw new Error('Identidad de Google o rol no autorizado.');
  return encode('google-session-v2', { v: 2, provider: 'google', sub: identity.sub, email: normalizeEmail(identity.email), role: identity.role, iat: now, exp: now + SESSION_SECONDS });
}
export function readSession(token: string | undefined, now = Math.floor(Date.now() / 1000)): GoogleSession | null {
  const value = decode('google-session-v2', token);
  if (!value || value.v !== 2 || value.provider !== 'google' || typeof value.sub !== 'string' || !value.sub || value.sub.length > 255
    || typeof value.email !== 'string' || !isAllowedCompanyEmail(value.email) || !isCompanyRole(value.role) || !validPeriod(value, SESSION_SECONDS, now)) return null;
  return value as unknown as GoogleSession;
}
export const readSessionEmail = (token: string | undefined) => readSession(token)?.email ?? null;
export function createGoogleFlow(now = Math.floor(Date.now() / 1000), mode: 'interactive' | 'silent' = 'interactive', returnTo?:string) {
  const flow: GoogleFlow = { state: randomBytes(32).toString('base64url'), nonce: randomBytes(32).toString('base64url'),
    verifier: randomBytes(32).toString('base64url'), iat: now, exp: now + GOOGLE_FLOW_SECONDS, mode,
    ...(experimentalReturnPath(returnTo)?{returnTo:experimentalReturnPath(returnTo)}:{}) };
  return { flow, cookie: encode('google-login-flow', flow) };
}
export function readGoogleFlow(token: string | undefined, state: string | null, now = Math.floor(Date.now() / 1000)): GoogleFlow | null {
  const value = decode('google-login-flow', token);
  if (!value || !state || typeof value.state !== 'string' || !secureEqual(value.state, state) || !validPeriod(value, GOOGLE_FLOW_SECONDS, now)
    || (value.mode !== undefined && value.mode !== 'interactive' && value.mode !== 'silent')
    || (value.returnTo !== undefined && !experimentalReturnPath(value.returnTo))
    || ![value.state, value.nonce, value.verifier].every(item => typeof item === 'string' && /^[A-Za-z0-9_-]{43}$/.test(item))) return null;
  return value as unknown as GoogleFlow;
}
