import { hybridLocalStartup, hybridLocalNormalReads } from '@/lib/compartido/hybrid-local-mode';

const ALLOWED_PATHS = new Set([
  '/api/flujo-inventario-gtc/hybrid-sources',
  '/api/flujo-inventario-gtc/tbx',
  '/api/inventory-history/options', '/api/inventory-history', '/api/inventory-budget',
  '/api/inventory-accounting-margin', '/api/inventory-brand-plan', '/api/flujo-inventario-sales', '/api/flujo-inventario-version',
  '/api/flujo-inventario-gtc/options', '/api/flujo-inventario-gtc/history', '/api/flujo-inventario-gtc/receipts', '/api/flujo-inventario-gtc/stock-composition',
]);

// Preserve logical cache keys; isolate V2 wire contracts from the original menu.
export const V2_READ_ENDPOINTS: Readonly<Record<string, string>> = {
  '/api/inventory-accounting-margin': '/api/flujo-inventario-gtc/accounting-margin',
  '/api/inventory-history/options': '/api/flujo-inventario-gtc/financial-history/options',
  '/api/inventory-history': '/api/flujo-inventario-gtc/financial-history',
  '/api/inventory-budget': '/api/flujo-inventario-gtc/budget',
  '/api/inventory-brand-plan': '/api/flujo-inventario-gtc/brand-plan',
  '/api/flujo-inventario-sales': '/api/flujo-inventario-gtc/sales',
  '/api/flujo-inventario-version': '/api/flujo-inventario-gtc/version',
};

/** Routing hint only; the server independently authorizes the user, context and finite budget. */
export function planningModelFetcher(fetcher:typeof fetch,model:string):typeof fetch {
  if(model!=='hybrid')return fetcher;
  return (input,init)=>{
    const headers=new Headers(typeof Request!=='undefined'&&input instanceof Request?input.headers:undefined);
    new Headers(init?.headers).forEach((v,k)=>headers.set(k,v));headers.set('x-planning-model','hybrid');
    return fetcher(input,{...init,headers});
  };
}

export function planningFinancialAccessDenied(model:string,status:number,code:unknown):boolean {
  return status===401||status===403&&!(model==='hybrid'&&['hybrid-context','hybrid-budget'].includes(String(code)));
}

/** V2 can read existing sources, but cannot submit a persistence request. */
export function createReadOnlyFetcher(fetcher: typeof fetch): typeof fetch {
  return async (input, init) => {
    const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' || init?.body != null || request?.body != null) {
      throw new Error('V2 solo admite GET. El guardado en BigQuery está deshabilitado.');
    }
    const address = request?.url ?? String(input);
    const base = typeof location === 'undefined' ? 'http://localhost' : location.origin;
    const url = new URL(address, base);
    if (url.origin !== base || (!ALLOWED_PATHS.has(url.pathname) && !Object.values(V2_READ_ENDPOINTS).includes(url.pathname))) {
      throw new Error('V2 solo permite leer los endpoints de inventario autorizados.');
    }
    const mapped = V2_READ_ENDPOINTS[url.pathname];
    if (hybridLocalStartup()&&!hybridLocalNormalReads()) {
      const resource = mapped ?? url.pathname;
      url.pathname = '/api/flujo-inventario-gtc/local-cache';
      url.searchParams.set('resource', resource);
      const target = request ? new Request(url, request) : url.pathname + url.search;
      return fetcher(target, { ...init, method: 'GET' });
    }
    if (!mapped) return fetcher(input, { ...init, method: 'GET' });
    url.pathname = mapped;
    const target = request ? new Request(url, request) : url.pathname + url.search;
    return fetcher(target, { ...init, method: 'GET' });
  };
}

// Resolve fetch at request time: no separate credentials, write client or mutable cache.
export const readOnlyFetch: typeof fetch = (input, init) =>
  createReadOnlyFetcher(globalThis.fetch)(input, init);
