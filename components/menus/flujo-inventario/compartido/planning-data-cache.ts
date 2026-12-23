type Source = 'history' | 'toolbox' | 'purchases' | 'receiptReport' | 'annual';
type Versions = Partial<Record<Source, string>>;
interface CachedBody { source?: string; cacheVersion?: string | null; error?: string; [key: string]: unknown }
interface Entry { value?: CachedBody; pending?: Promise<CachedBody>; used: number }
export const PLANNING_REVALIDATE_MS = 30_000;
export class PlanningRequestError extends Error {
  public status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export function planningSources(url: string): Source[] {
  return url.startsWith('/api/inventory-history/options') ? ['history', 'toolbox']
    : url.startsWith('/api/inventory-collection-purchases') ? ['purchases']
    : url.startsWith('/api/inventory-receipts') ? ['history', 'purchases', 'receiptReport', 'annual']
    : url.startsWith('/api/inventory-brand-plan') ? ['history', 'toolbox']
    : url.startsWith('/api/inventory-history') ? ['history'] : ['toolbox'];
}

export function createPlanningDataCache(fetcher: typeof fetch = fetch, requestTimeoutMs = 60_000) {
  const entries = new Map<string, Entry>();
  const unverified = new Set<Source>();
  const listeners = new Set<() => void>();
  const revisions = { history: 0, toolbox: 0, purchases: 0, receiptReport: 0, annual: 0 };
  let versions: Versions = {}, error: string | null = null, denied = false;
  let versionRequest: Promise<void> | null = null;
  const notify = () => listeners.forEach(listener => listener());
  const invalidate = (sources: Source[]) => {
    sources.forEach(source => { revisions[source]++; });
    for (const [url, entry] of entries) if (planningSources(url).some(source => sources.includes(source))) entry.value = undefined;
    notify();
  };
  const merge = (next: Versions) => {
    const changed = (Object.keys(next) as Source[]).filter(source => versions[source] !== undefined && versions[source] !== next[source]);
    versions = { ...versions, ...next };
    return changed;
  };
  const signature = (url: string) => planningSources(url).map(source => revisions[source]).join('|');
  const authFailure = () => {
    if (denied) return;
    denied = true; entries.clear(); unverified.clear(); versions = {}; invalidate(['history', 'toolbox', 'purchases', 'receiptReport', 'annual']);
  };
  async function fetchBody(url: string, timeoutMs: number) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetcher(url, { cache: 'no-store', signal: controller.signal });
          return { response, body: await response.json() as CachedBody };
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new PlanningRequestError('La consulta tardó demasiado. Vuelve a intentarlo.', 408));
            controller.abort();
          }, timeoutMs);
        }),
      ]);
    } finally { clearTimeout(timer); }
  }
  async function read(url: string, force = false): Promise<CachedBody> {
    const parsed = new URL(url, 'http://local');
    force ||= parsed.searchParams.get('actualizar') === '1';
    parsed.searchParams.delete('actualizar'); parsed.searchParams.sort();
    const key = parsed.pathname + (parsed.search ? parsed.search : '');
    const entry = entries.get(key) ?? { used: Date.now() };
    entry.used = Date.now(); entries.set(key, entry);
    if (!force && entry.value) return structuredClone(entry.value);
    if (entry.pending) return structuredClone(await entry.pending);
    const requestUrl = key + (force ? (parsed.search ? '&' : '?') + 'actualizar=1' : '');
    const pending = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const generation = signature(key);
        const { response, body } = await fetchBody(requestUrl,
          key === '/api/inventory-history/options' ? Math.min(requestTimeoutMs, 20_000) : requestTimeoutMs);
        if (response.status === 401 || response.status === 403) authFailure();
        if (!response.ok) throw new PlanningRequestError(body.error || 'No se pudieron leer los datos de planificación.', response.status);
        if (generation !== signature(key)) continue; // A late response must not restore an invalidated version.
        if (body.source !== 'bigquery') throw new Error('Origen de datos de planificación inválido.');
        if (typeof body.cacheVersion === 'string') {
          const next = JSON.parse(body.cacheVersion) as Versions;
          const conflicts = () => (Object.keys(next) as Source[]).some(source => versions[source] !== undefined && versions[source] !== next[source]);
          if (conflicts()) {
            await poll(); // Only the fresh metadata endpoint can advance a known revision.
            if (error) throw new Error(error);
            if (conflicts() || generation !== signature(key)) continue;
          }
          versions = { ...next, ...versions };
          entry.value = structuredClone(body);
        } else planningSources(key).forEach(source => unverified.add(source));
        if (entries.size > 250) {
          const unused = [...entries].filter(([url, item]) => url !== key && !item.pending).sort((a, b) => a[1].used - b[1].used);
          if (unused.length) entries.delete(unused[0][0]);
        }
        return body;
      }
      throw new Error('Los datos cambiaron durante la carga. Vuelve a intentarlo.');
    })();
    entry.pending = pending;
    try { return structuredClone(await pending); } finally { entry.pending = undefined; }
  }
  const poll = (): Promise<void> => {
    if (versionRequest) return versionRequest;
    versionRequest = (async () => {
      try {
        const { response, body: value } = await fetchBody('/api/flujo-inventario-version', requestTimeoutMs);
        const body = value as { versions?: Versions; error?: string };
        if (response.status === 401 || response.status === 403) authFailure();
        if (!response.ok || !body.versions?.history || !body.versions?.toolbox) throw new Error(body.error || 'No se pudieron comprobar las actualizaciones de BigQuery.');
        const recovering = error !== null;
        denied = false; error = null;
        const changed = merge(body.versions);
        const refresh: Source[] = recovering ? ['history', 'toolbox', 'purchases', 'receiptReport', 'annual'] : [...new Set([...changed, ...unverified])];
        unverified.clear();
        if (refresh.length) invalidate(refresh);
        notify();
      } catch (reason) {
        error = reason instanceof Error ? reason.message : 'No se pudo comprobar la actualización automática.';
        notify();
      }
    })().finally(() => { versionRequest = null; });
    return versionRequest;
  };
  return { read, poll, accessDenied: () => denied, denyAccess: authFailure,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    isCurrent: (version: string | null | undefined, source: Source) => {
      if (!versions[source]) return true;
      try { return typeof version === 'string' && JSON.parse(version)[source] === versions[source]; } catch { return false; }
    },
    revision: (source: Source | 'all') => source === 'all' ? `${revisions.history}|${revisions.toolbox}|${revisions.purchases}|${revisions.receiptReport}|${revisions.annual}` : String(revisions[source]),
    versionError: () => error };
}

export const planningDataCache = createPlanningDataCache();
// These requests finish even if a filter unmounts, so another consumer can reuse the same in-flight read.
export async function planningFetch(url: string, force = false): Promise<Pick<Response, 'ok' | 'json'>> {
  const body = await planningDataCache.read(url, force);
  return { ok: true, json: async () => body };
}
