import { OAuth2Client } from 'google-auth-library';
import { companyDomains, isAllowedCompanyEmail, normalizeEmail } from './company-policy';

const IAP_ISSUER = 'https://cloud.google.com/iap';
export class IapIdentityError extends Error {
  public status: 401 | 503;
  constructor(status: 401 | 503) {
    super(status === 401 ? 'Identidad IAP no válida.' : 'No se pudo verificar la identidad IAP.');
    this.status = status;
  }
}

export function iapExpectedAudience(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env.IAP_EXPECTED_AUDIENCE?.trim();
  if (explicit) {
    if (!/^\/projects\/\d+\/(?:locations\/[a-z0-9-]+\/services\/[a-z][a-z0-9-]*|global\/backendServices\/\d+|apps\/[a-z][a-z0-9-]*)$/.test(explicit)) throw new IapIdentityError(503);
    return explicit;
  }
  // Native Cloud Run URLs contain the project number and region. Only trusted
  // server configuration is used here, never Host, Referer or forwarded headers.
  const service = env.K_SERVICE;
  if (!service || !/^[a-z][a-z0-9-]{0,62}$/.test(service) || !env.APP_URL) return null;
  try {
    const url = new URL(env.APP_URL), prefix = service + '-';
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.port || url.username || url.password
      || !url.hostname.startsWith(prefix)) return null;
    const match = /^(\d+)\.([a-z]+-[a-z]+\d+)\.run\.app$/.exec(url.hostname.slice(prefix.length));
    return match ? `/projects/${match[1]}/locations/${match[2]}/services/${service}` : null;
  } catch { return null; }
}

type Transport = Pick<OAuth2Client, 'getIapPublicKeys' | 'verifySignedJwtWithCertsAsync'>;
export function createIapIdentityVerifier(client: Transport = new OAuth2Client(), now = Date.now) {
  let saved: { keys: Record<string, string>; expires: number } | null = null;
  let pending: Promise<Record<string, string>> | null = null;
  let lastForcedRefresh = Number.NEGATIVE_INFINITY;
  async function keys(refresh = false) {
    if (!refresh && saved && saved.expires > now()) return saved.keys;
    if (refresh && saved && now() - lastForcedRefresh < 30000) return saved.keys;
    if (pending) return pending;
    if (refresh) lastForcedRefresh = now();
    pending = (async () => {
      try {
        const { pubkeys, res } = await client.getIapPublicKeys();
        if (!pubkeys || !Object.keys(pubkeys).length) throw new Error();
        const cacheControl = res?.headers.get('cache-control') ?? '';
        const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl);
        const seconds = maxAge ? Math.min(Number(maxAge[1]), 3600) : 300;
        saved = { keys: pubkeys, expires: now() + seconds * 1000 };
        return pubkeys;
      } catch { saved = null; throw new IapIdentityError(503); }
    })();
    try { return await pending; } finally { pending = null; }
  }
  return async (assertion: string, env: NodeJS.ProcessEnv = process.env) => {
    const audience = iapExpectedAudience(env);
    if (!audience) throw new IapIdentityError(503);
    let kid: string;
    try {
      if (!assertion || assertion.length > 16384) throw new Error();
      const parts = assertion.split('.');
      if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) throw new Error();
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (header.alg !== 'ES256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 255) throw new Error();
      kid = header.kid;
    } catch { throw new IapIdentityError(401); }
    let certificates = await keys();
    if (!Object.hasOwn(certificates, kid)) certificates = await keys(true);
    try {
      const ticket = await client.verifySignedJwtWithCertsAsync(assertion, certificates, audience, [IAP_ISSUER]);
      const payload = ticket.getPayload(), seconds = Math.floor(now() / 1000);
      if (!payload || payload.iss !== IAP_ISSUER || payload.aud !== audience || typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255
        || !payload.email || !isAllowedCompanyEmail(payload.email) || 'gcip' in payload
        || (payload.hd !== undefined && !companyDomains().includes(payload.hd))
        || !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) || payload.iat! > seconds + 30
        || payload.exp! <= seconds || payload.exp! <= payload.iat! || payload.exp! - payload.iat! > 660) throw new Error();
      return { sub: payload.sub, email: normalizeEmail(payload.email) };
    } catch { throw new IapIdentityError(401); }
  };
}
export const verifyIapIdentity = createIapIdentityVerifier();
