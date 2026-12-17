import { CURRENT_PLANNING_MODEL, planningModelIdentity, assertCurrentPlanningReader, usesCurrentPlanningSources } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
import { readOnlyFetch, planningModelFetcher, planningFinancialAccessDenied } from './read-only-request';

type Source = 'history' | 'toolbox';
type Versions = Partial<Record<Source, string>>;
interface CachedBody { source?: string; cacheVersion?: string | null; error?: string; [key: string]: unknown }
interface Entry { value?: CachedBody; pending?: Promise<CachedBody>; used: number }
interface OriginalResponse { ok:boolean; status:number; body:CachedBody }
export const PLANNING_REVALIDATE_MS = 30_000;

export function planningSources(url: string): Source[] {
  return url.startsWith('/api/inventory-history/options') ? ['history', 'toolbox']
    : url.startsWith('/api/inventory-brand-plan') ? ['history', 'toolbox']
    : url.startsWith('/api/inventory-history') ? ['history'] : ['toolbox'];
}

/** Only unmodified, revisioned HTTP originals may be shared; effective caches never share state. */
export function createPlanningOriginalResponses(fetcher:typeof fetch=readOnlyFetch,permissionScope='browser-session') {
  const scope=planningModelIdentity({model:'current',permissionScope}).permissionScope;
  const originals=new Map<string,CachedBody>(),pending=new Map<string,Promise<OriginalResponse>>();
  const paths=new Set(['/api/inventory-history/options','/api/inventory-history','/api/inventory-brand-plan',
    '/api/flujo-inventario-sales','/api/inventory-budget','/api/inventory-accounting-margin']);
  const versionKey=(url:string,versions:Versions)=>{
    const sources=planningSources(url);
    return sources.every(source=>typeof versions[source]==='string'&&versions[source]!.length>0)
      ?JSON.stringify(['h4.2c-toolbox',url,sources.map(source=>versions[source])]):null;
  };
  return {async read(url:string,identity:PlanningModelIdentity,versions:Versions,force=false):Promise<OriginalResponse> {
    assertCurrentPlanningReader(identity);
    if(identity.permissionScope!==scope)throw Error('La respuesta original pertenece a otro contexto de permisos.');
    const parsed=new URL(url,'http://local');
    if(!paths.has(parsed.pathname))throw Error('El lector no pertenece al contrato original compartible.');
    parsed.searchParams.delete('actualizar');parsed.searchParams.sort();
    const key=parsed.pathname+parsed.search,known=versionKey(key,versions);
    const saved=!force&&known?originals.get(known):undefined;
    if(saved&&(saved.expiresAt===undefined||typeof saved.expiresAt==='string'&&Date.parse(saved.expiresAt)>Date.now()))
      return {ok:true,status:200,body:structuredClone(saved)};
    const requestUrl=key+(force?(parsed.search?'&':'?')+'actualizar=1':'');
    let request=pending.get(requestUrl);
    if(!request){
      request=(async()=>{
        const response=await planningModelFetcher(fetcher,identity.model)(requestUrl,{cache:'no-store'}),body=await response.json() as CachedBody;
        if(response.ok&&body.source==='bigquery'&&typeof body.cacheVersion==='string'){
          try {
            const originalKey=versionKey(key,JSON.parse(body.cacheVersion) as Versions);
            if(originalKey){
              originals.set(originalKey,structuredClone(body));
              if(originals.size>250)originals.delete(originals.keys().next().value!);
            }
          }catch{/* A malformed revision is handled by the effective cache, never reused here. */}
        }
        return {ok:response.ok,status:response.status,body};
      })().finally(()=>pending.delete(requestUrl));
      pending.set(requestUrl,request);
    }
    return structuredClone(await request);
  }};
}
type OriginalResponses=ReturnType<typeof createPlanningOriginalResponses>;

export function createPlanningDataCache(fetcher: typeof fetch = readOnlyFetch,scope:PlanningModelIdentity=CURRENT_PLANNING_MODEL,originals?:OriginalResponses) {
  const identity=planningModelIdentity(scope);
  fetcher=planningModelFetcher(fetcher,identity.model);
  const entries = new Map<string, Entry>();
  const unverified = new Set<Source>();
  const listeners = new Set<() => void>();
  const revisions = { history: 0, toolbox: 0 };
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
    denied = true; entries.clear(); unverified.clear(); versions = {}; invalidate(['history', 'toolbox']);
  };
  async function read(url: string, force = false): Promise<CachedBody> {
    assertCurrentPlanningReader(identity);
    const parsed = new URL(url, 'http://local');
    if (['/api/inventory-annual-plan', '/api/flujo-inventario-gtc/annual-plan'].includes(parsed.pathname))
      throw new Error('Los planes guardados están excluidos de la planificación automática.');
    force ||= parsed.searchParams.get('actualizar') === '1';
    parsed.searchParams.delete('actualizar'); parsed.searchParams.sort();
    const key = parsed.pathname + (parsed.search ? parsed.search : '');
    const entry = entries.get(key) ?? { used: Date.now() };
    entry.used = Date.now(); entries.set(key, entry);
    if (!force && entry.value) return structuredClone(entry.value);
    if (entry.pending) return structuredClone(await entry.pending);
    const requestUrl = key + (force ? (parsed.search ? '&' : '?') + 'actualizar=1' : '');
    const pending = (async () => {
      // A new Hybrid cache verifies its own revisions before borrowing a prior model's originals.
      if(originals&&identity.model==='hybrid'&&planningSources(key).some(source=>!versions[source])){
        await poll();if(error)throw Error(error);
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const generation = signature(key);
        const original=originals?await originals.read(requestUrl,identity,versions,force):null;
        const response = original??await fetcher(requestUrl, { cache: 'no-store' });
        const body = original?original.body:await (response as Response).json() as CachedBody;
        if (planningFinancialAccessDenied(identity.model,response.status,body.code)) authFailure();
        if (!response.ok) throw new Error(body.error || 'No se pudieron leer los datos de planificación.');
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
    if(!usesCurrentPlanningSources(identity.model))return Promise.reject(Error('Modelo TBX: lectores históricos todavía no disponibles.'));
    if (versionRequest) return versionRequest;
    versionRequest = (async () => {
      try {
        const response = await fetcher('/api/flujo-inventario-version', { cache: 'no-store' });
        const body = await response.json();
        if (response.status === 401 || response.status === 403) authFailure();
        if (!response.ok || !body.versions?.history || !body.versions?.toolbox) throw new Error(body.error || 'No se pudieron comprobar las actualizaciones de BigQuery.');
        const recovering = error !== null;
        denied = false; error = null;
        const changed = merge(body.versions);
        const refresh: Source[] = recovering ? ['history', 'toolbox'] : [...new Set([...changed, ...unverified])];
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
  return { identity, read, poll,
    fetch:async(url:string,force=false):Promise<Pick<Response,'ok'|'json'>>=>{const body=await read(url,force);return {ok:true,json:async()=>body};},
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    isCurrent: (version: string | null | undefined, source: Source) => {
      if (!versions[source]) return true;
      try { return typeof version === 'string' && JSON.parse(version)[source] === versions[source]; } catch { return false; }
    },
    revision: (source: Source | 'all') => source === 'all' ? `${revisions.history}|${revisions.toolbox}` : String(revisions[source]),
    versionError: () => error };
}

export const planningDataCache = createPlanningDataCache();
// These requests finish even if a filter unmounts, so another consumer can reuse the same in-flight read.
export async function planningFetch(url: string, force = false): Promise<Pick<Response, 'ok' | 'json'>> {
  const body = await planningDataCache.read(url, force);
  return { ok: true, json: async () => body };
}
