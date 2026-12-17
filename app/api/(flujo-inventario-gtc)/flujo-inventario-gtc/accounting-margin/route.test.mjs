import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const data = code => 'data:text/javascript,' + encodeURIComponent(code);
const state = { access: { user: { allowedBrands: null }, status: 200, error: null }, calls: [], reads: [], hit: false, failure: null };
globalThis.__royaltyRoute = state;
const mocks = {
  'next/server': data(`export class NextRequest extends Request{};export const NextResponse={json:(...args)=>Response.json(...args)};`),
  '@/lib/menus/flujo-inventario-gtc/compartido/access': data(`export const authorizeGtcRequest=async()=>globalThis.__royaltyRoute.access;`),
  '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales': data(`export function parseToolboxSalesFilters(p){const brand=p.get('marca'),className=p.get('clase'),year=Number(p.get('anio'));return brand&&className&&Number.isInteger(year)?{brand,className,year}:null;}`),
  '@/lib/compartido/inventory-bigquery': data(`export const inventoryBigQuery={};export const inventoryLocation='US';`),
  '@/lib/menus/flujo-inventario/compartido/inventory-source-cache': data(`export const createInventoryResponseCache=(read,sources,capacity,store)=>async(key,load,force)=>{const s=globalThis.__royaltyRoute;s.calls.push({key,force,store,sources});if(s.hit&&!force)return Response.json({fromCache:true});return load('saved-version');};`),
  '@/lib/menus/flujo-inventario/compartido/inventory-source-service': data(`export const readInventoryVersions=async()=>({toolbox:'saved-version'});`),
  '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache': data(`export const createInventoryDiskStore=name=>name;`),
  '../../../(flujo-inventario)/(planificacion)/inventory-accounting-margin/reader': data(`export class AccountingMarginReadError extends Error{constructor(message,status){super(message);this.status=status;}}export async function readAccountingMargin(client,location,filters,metric='accounting-margin'){const s=globalThis.__royaltyRoute;s.reads.push({location,filters,metric});if(s.failure)throw s.failure;return {metric,...filters};}`),
};
registerHooks({ resolve(s,c,next){if(c.parentURL?.endsWith('/accounting-margin/route.ts')&&mocks[s])return{url:mocks[s],shortCircuit:true};return next(s,c);}});
const { GET } = await import('./route.ts');
const { createReadOnlyFetcher } = await import('../../../../../components/menus/flujo-inventario-gtc/compartido/read-only-request.ts');
const request=(suffix='',brand='CATERPILLAR',year=2026)=>{const nextUrl=new URL('http://localhost/api/flujo-inventario-gtc/accounting-margin?'+new URLSearchParams({marca:brand,clase:'CALZADO',anio:String(year)})+suffix);return{url:nextUrl.href,nextUrl};};
function reset(){state.calls=[];state.reads=[];state.hit=false;state.failure=null;state.access={user:{allowedBrands:null},status:200,error:null};}

test('real V2 wire rewrite preserves the royalty metric and filters',async()=>{let target;const fetcher=createReadOnlyFetcher(async url=>{target=new URL(String(url),'http://localhost');return Response.json({});});await fetcher('/api/inventory-accounting-margin?marca=CATERPILLAR&clase=CALZADO&anio=2026&metrica=royalty');assert.equal(target.pathname,'/api/flujo-inventario-gtc/accounting-margin');assert.equal(target.searchParams.get('metrica'),'royalty');assert.equal(target.searchParams.get('marca'),'CATERPILLAR');});
test('V2 royalty reaches the exact existing Patricio reader with metric=royalty',async()=>{reset();const r=await GET(request('&metrica=royalty'));assert.equal(r.status,200);assert.equal((await r.json()).metric,'royalty');assert.equal(state.reads[0].metric,'royalty');assert.equal(state.reads[0].filters.year,2026);});
test('royalty shares Patricio source cache namespace and key without overwriting accounting',async()=>{reset();await GET(request('&metrica=royalty'));assert.equal(state.calls[0].store,'accounting-margin-real-fr-estimate-value-v4');assert.deepEqual(JSON.parse(state.calls[0].key),{brand:'CATERPILLAR',className:'CALZADO',year:2026,metric:'royalty'});await GET(request());assert.equal(state.calls[1].store,'gtc-historical-accounting-margin-v1');assert.notEqual(state.calls[0].key,state.calls[1].key);});
test('Actual default accounting endpoint preserves its old key and reader',async()=>{reset();await GET(request());assert.deepEqual(JSON.parse(state.calls[0].key),{brand:'CATERPILLAR',className:'CALZADO',year:2026});assert.equal(state.reads[0].metric,'accounting-margin');});
test('a compatible immutable cached royalty avoids another reader call',async()=>{reset();state.hit=true;const r=await GET(request('&metrica=royalty'));assert.equal(r.status,200);assert.equal((await r.json()).fromCache,true);assert.equal(state.reads.length,0);});
for(const status of [401,403])test('permission '+status+' blocks before cache or reader',async()=>{reset();state.access={user:null,status,error:'No autorizado'};const r=await GET(request('&metrica=royalty'));assert.equal(r.status,status);assert.equal(state.calls.length,0);assert.equal(state.reads.length,0);});
test('out of scope year remains rejected without a read',async()=>{reset();assert.equal((await GET(request('&metrica=royalty','CATERPILLAR',2025))).status,400);assert.equal(state.reads.length,0);});
test('real reader failures remain 502, never zero or an empty successful response',async()=>{reset();state.failure=new Error('offline failure');const r=await GET(request('&metrica=royalty'));assert.equal(r.status,502);const body=await r.json();assert.equal(typeof body.error,'string');assert.equal(body.months,undefined);});
test('refresh remains explicit and scoped to the selected metric',async()=>{reset();await GET(request('&metrica=royalty&actualizar=1'));assert.equal(state.calls[0].force,true);assert.equal(state.calls[0].store,'accounting-margin-real-fr-estimate-value-v4');assert.deepEqual(state.calls[0].sources,['toolbox']);});
test('responses remain private and not publicly cached',async()=>{reset();const r=await GET(request('&metrica=royalty'));assert.equal(r.headers.get('cache-control'),'private, no-store');});
