import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

globalThis.__collectionRoute = { user:null, calls:[] };
const data = code => 'data:text/javascript,' + encodeURIComponent(code);
const stubs = {
  'next/server': `export class NextRequest {} export class NextResponse { static json(body,options){return Response.json(body,options)} }`,
  '@/lib/compartido/auth': `export const SESSION_COOKIE_NAME='session';`,
  '@/lib/compartido/auth-service': `export const getSessionAccess=async()=>({user:globalThis.__collectionRoute.user,status:401,error:'Sin sesión'});`,
  '@/lib/compartido/inventory-bigquery': `export const inventoryBigQuery={},inventoryLocation='us-east4';`,
  '@/lib/menus/flujo-inventario/compartido/inventory-source-cache': `export const createInventoryResponseCache=()=>async(key,load)=>load(null);`,
  '@/lib/menus/flujo-inventario/compartido/inventory-source-service': `export const readInventoryVersions=()=>{};`,
  '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache': `export const createInventoryDiskStore=()=>({});`,
  './reader': `export const createCollectionPurchasesReader=()=>async()=>({source:'bigquery'});
    export const createBatchCollectionPurchasesReader=()=>async input=>{globalThis.__collectionRoute.calls.push(input);return {source:'bigquery',...input,responses:[]}};`,
};
const root = new URL('../../../../../', import.meta.url);
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('/inventory-collection-purchases/route.ts') && stubs[specifier]) return {url:data(stubs[specifier]),shortCircuit:true};
  if (specifier.startsWith('@/')) return next(new URL(specifier.slice(2) + '.ts', root).href, context);
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) { try{return next(specifier+'.ts',context)}catch{} }
  return next(specifier,context);
} });
const {GET} = await import('./route.ts');
const request = search => ({cookies:{get:()=>({value:'token'})},nextUrl:new URL('http://localhost/api/inventory-collection-purchases?'+search)});

test('batch requests enforce the assigned brands before issuing a query', async () => {
  const state=globalThis.__collectionRoute; state.calls=[];state.user={allowedBrands:['A'],role:'ANALISTA COMERCIAL'};
  assert.equal((await GET(request('clase=CALZADO&anio=2027&marcas=A&marcas=B'))).status,403);
  assert.equal(state.calls.length,0);
  const result=await GET(request('clase=CALZADO&anio=2027&marcas=A&marcas=A'));
  assert.equal(result.status,200);assert.deepEqual(state.calls[0],{brands:['A'],className:'CALZADO',year:2027});
  assert.equal((await GET(request('clase=CALZADO&anio=2027&marcas='))).status,400);
  state.user=null;
  assert.equal((await GET(request('clase=CALZADO&anio=2027&marcas=A'))).status,401);
});
