import type { BigQuery } from '@google-cloud/bigquery';
import { isAllowedCompanyEmail, normalizeEmail, resolveCompanyUser } from './company-policy';
import type { CompanyAccessRow, CompanyUser } from './company-policy';

export const COMPANY_USERS_TABLE = 'forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA';
export const COMPANY_ACCESS_QUERY = `
  SELECT DISTINCT CAST(id_persona AS STRING) AS personId, activo AS active, UPPER(TRIM(rol)) AS role
  FROM \`${COMPANY_USERS_TABLE}\`
  WHERE LOWER(TRIM(mail)) = @email
  LIMIT 101
`;
export class CompanyAccessUnavailable extends Error {
  constructor() { super('No se pudo validar el acceso corporativo. Intenta nuevamente o contacta al administrador.'); }
}
export function createCompanyAccessReader(client: Pick<BigQuery, 'dataset' | 'query'>, now = Date.now) {
  let metadata: { version: string; expires: number } | null = null;
  let metadataRequest: Promise<string> | null = null;
  const cache = new Map<string, { version: string; user: CompanyUser | null }>();
  const requests = new Map<string, Promise<CompanyUser | null>>();
  async function version(fresh = false): Promise<string> {
    if (!fresh && metadata && metadata.expires > now()) return metadata.version;
    if (metadataRequest) return metadataRequest;
    metadataRequest = (async () => {
      try {
        const [projectId, dataset, table] = COMPANY_USERS_TABLE.split('.');
        const [value] = await client.dataset(dataset, { projectId }).table(table).getMetadata();
        if (!value.lastModifiedTime) throw new CompanyAccessUnavailable();
        const revision = JSON.stringify([value.lastModifiedTime, value.etag, value.numRows, value.streamingBuffer]);
        metadata = { version: revision, expires: now() + 5000 };
        return revision;
      } catch { metadata = null; throw new CompanyAccessUnavailable(); }
    })();
    try { return await metadataRequest; } finally { metadataRequest = null; }
  }
  return async (rawEmail: string, force = false): Promise<CompanyUser | null> => {
    if (!isAllowedCompanyEmail(rawEmail)) return null;
    const email = normalizeEmail(rawEmail), selected = await version(force);
    const saved = cache.get(email);
    if (!force && saved?.version === selected) return structuredClone(saved.user);
    const key = JSON.stringify([email, selected]);
    if (requests.has(key)) return structuredClone(await requests.get(key)!);
    const request = (async () => {
      let current = selected;
      for (let attempt = 0; attempt < 2; attempt++) {
        let rows: CompanyAccessRow[];
        try {
          [rows] = await client.query({ query: COMPANY_ACCESS_QUERY, params: { email }, location: 'us-east4',
            maximumBytesBilled: '20000000', useQueryCache: false }) as unknown as [CompanyAccessRow[]];
        } catch { throw new CompanyAccessUnavailable(); }
        const after = await version(true);
        if (after !== current) { current = after; continue; }
        const user = resolveCompanyUser(email, rows);
        if (cache.size >= 500) cache.delete(cache.keys().next().value!);
        cache.set(email, { version: current, user });
        return user;
      }
      throw new CompanyAccessUnavailable();
    })();
    requests.set(key, request);
    try { return structuredClone(await request); } finally { requests.delete(key); }
  };
}
