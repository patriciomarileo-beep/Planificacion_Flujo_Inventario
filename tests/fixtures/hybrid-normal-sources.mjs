// SYNTHETIC ONLY. No captured financial replies, user plans, SQL or network access.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../../', import.meta.url);
registerHooks({ resolve(s, c, next) {
  if (s === 'next/server' || s === 'next/headers') return next(s + '.js', c);
  if (s.startsWith('@/')) return { url: new URL(s.slice(2) + '.ts', root).href, shortCircuit: true };
  try { return next(s, c); } catch (e) {
    if (s.startsWith('.') && c.parentURL && existsSync(new URL(s + '.ts', c.parentURL))) return { url: new URL(s + '.ts', c.parentURL).href, shortCircuit: true };
    throw e;
  }
} });
let forbidden = 0;
const deny = () => { forbidden++; throw Error('Network / BigQuery prohibited in synthetic original-source tests'); };
const { BigQuery } = await import('@google-cloud/bigquery');
for (const method of ['query', 'createQueryJob', 'createJob', 'request']) BigQuery.prototype[method] = deny;
globalThis.fetch = deny;
export const forbiddenCalls = () => forbidden;
export const sha = value => createHash('sha256').update(value).digest('hex');
export const contexts = [
  { brand: 'MARCA SINTETICA ALFA', className: 'CALZADO', year: 2026 },
  { brand: 'MARCA SINTETICA BETA', className: 'VESTUARIO', year: 2026 },
  { brand: 'MARCA SINTETICA GAMMA', className: 'ACCESORIOS', year: 2026 },
];
export function syntheticNormalSources(context = contexts[0]) {
  const clock = { value: Date.parse('2026-12-16T16:00:00Z') }, state = { revision: 'toolbox-synthetic-1', history: 'history-synthetic-1', status: 200, changed: false };
  const user = { email: 'synthetic@forus.cl', personId: 'synthetic-only', role: 'PLANIFICADOR FINANCIERO', allowedBrands: contexts.map(c => c.brand) };
  const calls = [], stamp = () => new Date(clock.value).toISOString(), expiry = () => new Date(clock.value + 300000).toISOString();
  const bundle = () => ({ contract: 'hybrid-inventory-bigquery-v1', model: 'hybrid', identity: { model: 'hybrid', permissionScope: sha(JSON.stringify([user.personId,user.email,user.role,user.allowedBrands])) },
    context, sourceKey: 'synthetic-inventory-content', retrievedAt: stamp(), checkedAt: stamp(), expiresAt: expiry(), verification: 'bigquery-verified', financialReplacement: false,
    tables: Object.fromEntries(['stock', 'receipts'].map(id => [id, { table: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_' + (id === 'stock' ? 'TB_TOTAL_STOCK_TBX' : 'TB_RECEPCION_TBX'),
      revision: id+'-synthetic-1', recordedRevision: id+'-synthetic-1', revisionState: 'unchanged-in-record', origin: 'tbx-reader-v1', originalUnit: 'unknown', rows: [],
      validity: { checkedAt: stamp(), expiresAt: expiry() }, capture: { jobId: 'synthetic-job', sqlHash: 'a'.repeat(64), resultHash: 'b'.repeat(64), capturedAt: stamp(), sourceCheckedAt: stamp(),
        parameters: { marca: context.brand, clase: context.className, anio: context.year, ...(id==='stock'?{anio_anterior:context.year-1}:{primer_anio:context.year}) } } }])) });
  const get = async (resource, request) => {
    calls.push({ resource, request });
    if (state.status !== 200) return Response.json({ error: 'synthetic authorized-reader rejection' }, { status: state.status });
    if (resource === 'version') return Response.json({ versions: { history: state.history, toolbox: state.revision } });
    if (resource === 'hybrid-sources') return Response.json(bundle());
    if (resource === 'history') return Response.json({ source: 'bigquery', ...context, revision: 'observed-synthetic-1', checkedAt: stamp(), expiresAt: expiry() });
    if (resource === 'options') return Response.json({ source: 'bigquery', brand: context.brand, sourceModifiedAt: 'catalog-synthetic-1', expiresAt: expiry(), combinations: [] });
    return Response.json({ source: 'bigquery', brand: context.brand, className: context.className, year: Number(request.nextUrl.searchParams.get('anio')),
      cacheVersion: JSON.stringify(resource === 'financial-history' ? { history: state.history } : { toolbox: state.changed ? 'old-toolbox' : state.revision }), rows: [] });
  };
  const authorize = async () => ({ user: state.denied ? null : user, status: state.denied ? 403 : 200 });
  return { user, calls, get, authorize, clock, state, context, bundle };
}

/** Reuse the established, entirely synthetic financial template; substitute only the fictional context. */
export async function syntheticCompleteNormalSources(context) {
  const { syntheticMerrellTextSource } = await import('../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-text.fixtures.mjs');
  const f = syntheticNormalSources(context), scope = sha(JSON.stringify([f.user.personId,f.user.email,f.user.role,f.user.allowedBrands]));
  const template = await syntheticMerrellTextSource({ model: 'hybrid', permissionScope: scope });
  const recontext = value => JSON.parse(JSON.stringify(value).replaceAll('MERRELL',context.brand).replaceAll('CALZADO',context.className));
  let snapshot = template.snapshot;
  while (snapshot.hybridStocks || snapshot.hybridReceipts) snapshot = snapshot.hybridStocks?.base ?? snapshot.hybridReceipts.base;
  const { renewObservedPlanningValidity } = await import('../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader.ts');
  f.clock.value = Date.now();
  snapshot = renewObservedPlanningValidity(recontext(snapshot), f.clock.value);
  const totals = recontext(template.totals), history = recontext(template.history), catalog = recontext(template.catalog);
  const budget = recontext(template.source.indicators.budget), accounting = recontext(template.source.indicators.accounting);
  catalog.expiresAt = new Date(f.clock.value + 300000).toISOString();
  const delegated = f.get;
  f.get = async (resource, request) => {
    if (resource === 'version' || resource === 'hybrid-sources') return delegated(resource,request);
    f.calls.push({ resource, request });
    const year = Number(request.nextUrl.searchParams.get('anio'));
    if (resource === 'history') return Response.json(snapshot);
    if (resource === 'options') return Response.json(catalog);
    const stamp = JSON.stringify(resource === 'financial-history' ? { history:f.state.history } : { toolbox:f.state.revision });
    if (resource === 'financial-history') return Response.json({source:'bigquery',cacheVersion:stamp,rows:history.filter(r=>r.year===year)});
    if (resource === 'sales') {
      const value = structuredClone(totals);value.year=year;value.cacheVersion=stamp;
      if(year!==2026) value.scenarios=value.scenarios.slice(0,1).map(s=>({...s,scenario:String(year)}));
      return Response.json(value);
    }
    if (resource === 'budget') return Response.json({...budget,cacheVersion:stamp});
    return Response.json({...accounting,cacheVersion:stamp,
      ...(request.nextUrl.searchParams.get('metrica')==='royalty'?{months:accounting.months.map(m=>({...m,value:-5}))}:{})});
  };
  return f;
}
