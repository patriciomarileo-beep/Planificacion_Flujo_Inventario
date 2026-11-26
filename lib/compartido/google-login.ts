import { createHash } from 'node:crypto';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import type { TokenPayload } from 'google-auth-library';
import { secureEqual } from './auth';
import type { GoogleFlow } from './auth';
import { companyDomains, isAllowedCompanyEmail, normalizeEmail } from './company-policy';

export class GoogleLoginError extends Error {
  public code: 'configuration' | 'google_failed' | 'invalid_account';
  constructor(code: GoogleLoginError['code']) { super(code); this.code = code; }
}
export function applicationOrigin() {
  const raw = process.env.APP_URL || (process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : '');
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/'
    || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) throw new GoogleLoginError('configuration');
  return url.origin;
}
export function googleLoginConfig() {
  const origin = applicationOrigin();
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim(), clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || origin + '/api/auth/google/callback';
  const redirect = new URL(redirectUri);
  if (!clientId?.endsWith('.apps.googleusercontent.com') || !clientSecret || redirect.origin !== origin
    || !['/', '/api/auth/google/callback'].includes(redirect.pathname) || redirect.search || redirect.hash || redirect.username || redirect.password) throw new GoogleLoginError('configuration');
  return { origin, clientId, clientSecret, redirectUri };
}
function client(config: ReturnType<typeof googleLoginConfig>) {
  return new OAuth2Client({ clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.redirectUri });
}
export function googleAuthorizationUrl(flow: GoogleFlow) {
  const config = googleLoginConfig();
  const url = new URL(client(config).generateAuthUrl({ scope: ['openid', 'email'], access_type: 'online', prompt: flow.mode === 'silent' ? 'none' : 'select_account',
    state: flow.state, hd: companyDomains()[0], code_challenge_method: CodeChallengeMethod.S256,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url') }));
  url.searchParams.set('nonce', flow.nonce);
  return url.toString();
}
export function verifiedGoogleIdentity(payload: TokenPayload | undefined, nonce: string, clientId: string) {
  if (!payload || !payload.sub || !payload.email || payload.email_verified !== true || !payload.nonce || !secureEqual(payload.nonce, nonce)
    || !isAllowedCompanyEmail(payload.email) || !payload.hd || !companyDomains().includes(payload.hd)
    || payload.hd !== normalizeEmail(payload.email).split('@')[1]
    || (payload.azp !== undefined && payload.azp !== clientId)) throw new GoogleLoginError('invalid_account');
  return { sub: payload.sub, email: normalizeEmail(payload.email) };
}
export async function exchangeGoogleCode(code: string, flow: GoogleFlow, transport?: Pick<OAuth2Client, 'getToken' | 'verifyIdToken'>) {
  const config = googleLoginConfig(), oauth = transport ?? client(config);
  try {
    const { tokens } = await oauth.getToken({ code, codeVerifier: flow.verifier, redirect_uri: config.redirectUri });
    if (!tokens.id_token) throw new GoogleLoginError('google_failed');
    // Google's library verifies signature, audience, issuer and expiry before claims are trusted.
    const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: config.clientId });
    return verifiedGoogleIdentity(ticket.getPayload(), flow.nonce, config.clientId);
  } catch (error) {
    if (error instanceof GoogleLoginError) throw error;
    throw new GoogleLoginError('google_failed');
  }
}
