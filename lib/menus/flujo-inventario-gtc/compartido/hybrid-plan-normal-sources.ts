import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { accessScope, canAccessBrand } from '../../../compartido/company-policy';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { GTC_ALL } from './gtc-catalog';
import { previousMonthBoundary } from './flujo-inventario-sales';
import { planningRuntimeValidity, planningRuntimeValidityCurrent } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import { validateHybridInventorySources } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import { saveAssert } from './hybrid-plan-save-transport';
import type { CompanyUser } from '../../../compartido/company-policy';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridTrustedSources } from './hybrid-plan-server-originals';
import type { ObservedPlanningSnapshot } from '../../../../components/menus/flujo-inventario-gtc/compartido/observed-inventory-planning';
import type { GtcCatalog } from './gtc-catalog';

const BASE = '/api/flujo-inventario-gtc/';
type Resource = 'version' | 'history' | 'hybrid-sources' | 'options' | 'sales' | 'accounting-margin' | 'budget' | 'financial-history';
type Body = Record<string, unknown>;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

/** Dispatch in process to the NORMAL GET handlers: same auth, readers, caches and budgets; no HTTP self-fetch. */
async function normalGet(resource: Resource, request: NextRequest): Promise<Response> {
  switch (resource) {
    case 'version': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/version/route')).GET(request);
    case 'history': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/route')).GET(request);
    case 'hybrid-sources': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/route')).GET(request);
    case 'options': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/options/route')).GET(request);
    case 'sales': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/sales/route')).GET(request);
    case 'accounting-margin': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/accounting-margin/route')).GET(request);
    case 'budget': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/budget/route')).GET(request);
    case 'financial-history': return (await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/financial-history/route')).GET(request);
  }
}

/** Server-only composition, not a new reader. Nothing from a browser checkpoint selects a source. */
export function createHybridNormalSourceFactory(options: {
  get?: typeof normalGet;
  authorize?: (request: NextRequest) => Promise<{ user: CompanyUser | null; status: number }>;
  now?: () => number;
} = {}) {
  const get = options.get ?? normalGet, now = options.now ?? Date.now;
  const authorize = options.authorize ?? (async (request: NextRequest) => {
    const { authorizeGtcRequest } = await import('./access');
    const access = await authorizeGtcRequest(request);
    return { user: access.user as CompanyUser | null, status: access.status };
  });
  return (requested: AnnualPlanFilters, incoming?: Request): HybridTrustedSources => {
    const context = parseAnnualPlanFilters(requested);
    saveAssert(context.year === 2026, 400, 'trusted-year', 'El contrato financiero vigente admite 2026 y presupuesto 2027.');
    saveAssert(incoming, 403, 'trusted-request', 'Se requiere la solicitud corporativa autenticada del servidor.');
    const origin = new URL(incoming.url).origin, credentials = new Headers();
    credentials.set('x-planning-model','hybrid');
    // Forward authentication only, never the checkpoint, transport hashes, browser revisions or write headers.
    for (const name of ['cookie', 'x-goog-iap-jwt-assertion']) {
      const value = incoming.headers.get(name); if (value) credentials.set(name, value);
    }
    const authenticated = () => new NextRequest(new URL(BASE + 'version', origin), { headers: credentials });
    const params = (extra: Record<string, string> = {}) => new URLSearchParams({ marca: context.brand, clase: context.className, anio: String(context.year), ...extra });
    let baseline: string | undefined, permission: string | undefined, versions: Record<string, string> | undefined;
    const bodies = new Map<string, Body>(), pending = new Map<string, Promise<Body>>();

    async function checkUser(user: CompanyUser) {
      const access = await authorize(authenticated());
      saveAssert(access.user && accessScope(access.user) === accessScope(user) && canAccessBrand(access.user, context.brand),
        access.status === 401 ? 401 : 403, 'trusted-permissions', 'La sesión o autorización corporativa de los originales cambió.');
      const scope = sha(accessScope(access.user));
      saveAssert(!permission || permission === scope, 403, 'trusted-permissions', 'Los originales pertenecen a otros permisos.');
      permission = scope;
    }

    function resourceParams(resource: Resource, supplied: URLSearchParams) {
      const p = new URLSearchParams(supplied);
      const allowed = ['marca', 'clase', 'anio', ...(resource === 'sales' ? ['politica', 'detalle'] : resource === 'accounting-margin' ? ['metrica'] : [])];
      saveAssert([...p.keys()].every(k => allowed.includes(k) && p.getAll(k).length === 1)
        && p.get('marca') === context.brand && p.get('clase') === context.className,
      400, 'trusted-context', 'Lectura fuera del contexto de originales del servidor.');
      const year = Number(p.get('anio'));
      const validYears = resource === 'sales' || resource === 'financial-history' ? [context.year - 2, context.year - 1, context.year]
        : resource === 'budget' ? [context.year + 1] : [context.year];
      saveAssert(validYears.includes(year), 400, 'trusted-year', 'Período fuera del contrato financiero vigente.');
      if (resource === 'history') {
        p.set('detalle', 'inventario-observado-2026');
        for (const dimension of ['coleccion', 'genero', 'tipo']) p.set(dimension, GTC_ALL);
      }
      if (resource === 'hybrid-sources') p.set('modelo', 'hybrid');
      p.sort(); return p;
    }

    async function load(resource: Resource, p: URLSearchParams, refresh = false): Promise<Body> {
      const key = resource + '?' + p;
      if (!refresh && bodies.has(key)) return structuredClone(bodies.get(key)!);
      if (pending.has(key)) return structuredClone(await pending.get(key)!);
      const task = (async () => {
        const url = new URL(BASE + resource, origin); url.search = p.toString();
        const response = await get(resource, new NextRequest(url, { headers: credentials }));
        let body: Body;
        try { body = await response.json() as Body; }
        catch { saveAssert(false, 502, 'trusted-response', 'Respuesta de originales no verificable.'); }
        saveAssert(body! && typeof body === 'object' && !Array.isArray(body), 502, 'trusted-response', 'Contrato de originales no verificable.');
        saveAssert(response.ok, response.status, 'trusted-read', typeof body!.error === 'string' ? body!.error : 'No se pudieron leer los originales financieros.');
        if (['sales', 'accounting-margin', 'budget', 'financial-history'].includes(resource)) {
          let stamp: Record<string, string> = {};
          try { stamp = JSON.parse(String(body!.cacheVersion)); } catch { /* Rejected below, never treated as missing. */ }
          const source = resource === 'financial-history' ? 'history' : 'toolbox';
          saveAssert(body!.source === 'bigquery' && versions && stamp[source] === versions[source],
            409, 'trusted-revisions', 'Las respuestas no comparten las revisiones vigentes de sus fuentes.');
          saveAssert(resource === 'financial-history' ? Array.isArray(body!.rows) && body!.rows.every(row => row && typeof row === 'object' && (row as Body).year === Number(p.get('anio')))
            : body!.brand === context.brand && body!.className === context.className && body!.year === Number(p.get('anio')),
          409, 'trusted-context', 'La respuesta original pertenece a otro contexto o período.');
        }
        bodies.set(key, body!); return body!;
      })();
      pending.set(key, task);
      try { return structuredClone(await task); } finally { pending.delete(key); }
    }

    return {
      get datasetIdentity() { saveAssert(baseline, 409, 'trusted-unverified', 'Los originales todavía no fueron verificados.'); return baseline; },
      async verify(user) {
        await checkUser(user);
        const start = (await load('version', new URLSearchParams(), true)).versions as Record<string, string>;
        saveAssert(start && ['history', 'toolbox'].every(k => typeof start[k] === 'string' && start[k]), 409, 'trusted-revisions', 'Revisiones originales no verificables.');
        saveAssert(!versions || ['history', 'toolbox'].every(k => start[k] === versions![k]), 409, 'trusted-revisions', 'Las fuentes cambiaron durante la preparación.');
        versions = start;
        // Respect the complementary reader's own gate before preparing the remaining financial inputs.
        const supplement = await load('hybrid-sources', resourceParams('hybrid-sources', params()), true);
        const [snapshot, catalog] = await Promise.all((['history', 'options'] as const).map(resource =>
          load(resource, resourceParams(resource, params()), true)));
        const s = snapshot as unknown as ObservedPlanningSnapshot, c = catalog as unknown as GtcCatalog;
        saveAssert(s.source === 'bigquery' && s.brand === context.brand && s.className === context.className && s.year === context.year
          && c.source === 'bigquery' && c.brand === context.brand && planningRuntimeValidityCurrent(planningRuntimeValidity(s, c), now()),
        409, 'trusted-validity', 'Contexto o vigencia de los originales incompatibles.');
        validateHybridInventorySources(supplement, context, { model: 'hybrid', permissionScope: permission! }, now());
        const end = (await load('version', new URLSearchParams(), true)).versions as Record<string, string>;
        saveAssert(end && ['history', 'toolbox'].every(k => end[k] === start[k]), 409, 'trusted-revisions', 'Las fuentes cambiaron durante la verificación.');
        const identity = sha(JSON.stringify(['hybrid-normal-sources-v1', context, permission, start, s.revision, supplement.sourceKey, c.sourceModifiedAt,
          previousMonthBoundary(new Date(now()))]));
        saveAssert(!baseline || baseline === identity, 409, 'trusted-revisions', 'Los originales cambiaron durante la preparación.');
        baseline = identity;
        await checkUser(user);
      },
      async read(resource, supplied, user) {
        saveAssert(baseline && permission === sha(accessScope(user)), 403, 'trusted-unverified', 'Faltan originales y permisos verificados.');
        const name = resource.startsWith(BASE) ? resource.slice(BASE.length) : '';
        saveAssert(['history', 'hybrid-sources', 'options', 'sales', 'accounting-margin', 'budget', 'financial-history'].includes(name),
          400, 'trusted-resource', 'Recurso fuera del contrato financiero.');
        // The resolver requests complete observed history. Its extra parameters are fixed here, never forwarded.
        const p = new URLSearchParams(supplied);
        if (name === 'history') for (const k of ['detalle', 'coleccion', 'genero', 'tipo']) p.delete(k);
        return load(name as Resource, resourceParams(name as Resource, p));
      },
    };
  };
}

export const hybridNormalSourceService = createHybridNormalSourceFactory();
