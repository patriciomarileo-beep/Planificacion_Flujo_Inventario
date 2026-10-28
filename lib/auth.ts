import crypto from 'crypto';

export const SESSION_COOKIE_NAME = 'plan_flujo_session';

interface SessionPayload {
  email: string;
  exp: number;
}

function getAllowedDomains(): string[] {
  return (process.env.ALLOWED_EMAIL_DOMAIN || 'forus.cl')
    .split(',')
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
}

function getSessionSecret(): string {
  return process.env.FORUS_SESSION_SECRET || process.env.AUTH_SECRET || 'dev-plan-flujo-financiero-secret';
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAllowedCompanyEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return getAllowedDomains().some((domain) => normalized.endsWith(`@${domain}`));
}

export function createSessionToken(email: string): string {
  const payload: SessionPayload = {
    email: normalizeEmail(email),
    exp: Date.now() + 8 * 60 * 60 * 1000,
  };
  const encoded = encode(payload);
  return `${encoded}.${sign(encoded)}`;
}

export function readSessionEmail(token: string | undefined): string | null {
  if (!token) return null;

  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;

  const expectedSignature = sign(payload);
  const provided = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);

  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded.email || decoded.exp < Date.now()) return null;
    if (!isAllowedCompanyEmail(decoded.email)) return null;
    return decoded.email;
  } catch {
    return null;
  }
}
