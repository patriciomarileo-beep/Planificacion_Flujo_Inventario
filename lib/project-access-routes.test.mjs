import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

globalThis.__accessTest = { user: { email: 'test@forus.cl', personId: '123', role: 'ANALISTA COMERCIAL', allowedBrands: ['KEDS'] }, calls: [], keys: [], saves: 0 };
const state = globalThis.__accessTest;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/server') return next('next/server.js', context);
    if (specifier.startsWith('@/')) return next(pathToFileURL(path.join(process.cwd(), specifier.slice(2) + '.ts')).href, context);
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
      try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    const stub = source => ({ format: 'module', shortCircuit: true, source });
    if (url.endsWith('/lib/auth-service.ts')) return stub(`export async function getSessionAccess() { const user=globalThis.__accessTest.user; return {user, status:user?200:403,error:user?null:'Acceso denegado'}; } export async function readCompanyAccess() {}`);
    if (url.endsWith('/lib/inventory-source-cache.ts')) return stub(`export const createInventoryResponseCache=()=>async(key,loader)=>{globalThis.__accessTest.keys.push(key);return loader('v1');}; export const createVersionedReader=factory=>()=>factory();`);
    if (url.endsWith('/lib/inventory-source-service.ts')) return stub('export async function readInventoryVersions() { return {}; }');
    if (url.endsWith('/lib/inventory-bigquery.ts')) return stub(`export const inventoryLocation='us-east4'; export const inventoryBigQuery={
      async query(options){globalThis.__accessTest.calls.push(options);return [[]];},
      async createQueryJob(options){globalThis.__accessTest.calls.push(options);return [{metadata:{statistics:{totalBytesProcessed:'10'}}}];},
      dataset(){return {table(){return {async getMetadata(){return [{lastModifiedTime:'1',etag:'1'}];}};}};}
    };`);
    if (url.endsWith('/lib/bigquery.ts')) return stub(`export async function getFlujoInventario(email,filters,scope){globalThis.__accessTest.calls.push({scope});return {};}
      export async function getProjectionPlanner(){return {};}
      export async function updateExecutiveTc(){globalThis.__accessTest.saves++;}
      export const updateExecutiveOtbPct=updateExecutiveTc; export const saveProjectionRows=updateExecutiveTc;`);
    return next(url, context);
  },
});
const { NextRequest } = await import('next/server.js');
const request = (url, body, origin = 'http://localhost:3000') => new NextRequest('http://localhost:3000' + url,
  body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(body) });
const routes = {};
for (const name of ['inventory-budget', 'inventory-brand-plan', 'inventory-accounting-margin', 'inventory-collection-purchases', 'inventory-receipts', 'flujo-inventario-sales', 'inventory-annual-plan', 'inventory-history', 'inventory-history/options', 'admin/users', 'flujo', 'proyecciones']) {
  routes[name] = await import('../app/api/' + name + '/route.ts');
}

test('every individual-brand endpoint rejects unauthorized brands before querying or reading cached data', async () => {
  for (const name of ['inventory-budget', 'inventory-brand-plan', 'inventory-accounting-margin', 'inventory-collection-purchases', 'inventory-receipts', 'flujo-inventario-sales', 'inventory-annual-plan', 'inventory-history', 'flujo', 'proyecciones']) {
    state.calls = []; state.keys = [];
    const response = await routes[name].GET(request('/api/' + name + '?marca=ROCKFORD&clase=CALZADO&anio=2027'));
    assert.equal(response.status, 403, name);
    assert.equal(state.calls.length, 0, name); assert.equal(state.keys.length, 0, name);
  }
});
test('brand authorization also covers all existing save endpoints', async () => {
  const payloads = {
    flujo: { filters: { marca: 'ROCKFORD' }, collection: 'INVIERNO', year: 2027, tc: 900 },
    proyecciones: { filters: { marca: 'ROCKFORD' }, rows: [] },
    'inventory-annual-plan': { brand: 'ROCKFORD', className: 'CALZADO', year: 2027, expectedId: null },
  };
  for (const [name, body] of Object.entries(payloads)) {
    assert.equal((await routes[name].POST(request('/api/' + name, body))).status, 403, name);
  }
  assert.equal(state.saves, 0);
});
test('analysts cannot read or write the administrator directory; unverified accounts cannot enter', async () => {
  assert.equal((await routes['admin/users'].GET(request('/api/admin/users'))).status, 403);
  assert.equal((await routes['admin/users'].POST(request('/api/admin/users', {}))).status, 403);
  const saved = state.user; state.user = null;
  assert.equal((await routes['admin/users'].GET(request('/api/admin/users'))).status, 403);
  state.user = { ...saved, role: 'ADMINISTRADOR', allowedBrands: null };
  assert.equal((await routes['admin/users'].POST(request('/api/admin/users', {}, 'https://other.example'))).status, 403);
  state.user = saved;
});
test('all-brand history and filter catalog use the assigned scope and distinct cache keys', async () => {
  state.calls = []; state.keys = [];
  let response = await routes['inventory-history/options'].GET(request('/api/inventory-history/options'));
  assert.equal(response.status, 200);
  assert.ok(state.calls.every(call => call.params.allowedBrands?.join() === 'KEDS'));
  assert.ok(state.calls.every(call => /IN UNNEST\(@allowedBrands\)/.test(call.query)));
  const catalogKey = state.keys[0];
  state.calls = [];
  response = await routes['inventory-history'].GET(request('/api/inventory-history?marca=__ALL_BRANDS__&clase=__ALL_CLASSES__&anio=2024'));
  assert.equal(response.status, 200);
  assert.ok(state.calls.every(call => call.params.allowedBrands?.join() === 'KEDS'));
  state.user.allowedBrands = ['ROCKFORD']; state.calls = []; state.keys = [];
  await routes['inventory-history/options'].GET(request('/api/inventory-history/options'));
  assert.notEqual(state.keys[0], catalogKey);
  state.user.allowedBrands = []; state.calls = [];
  response = await routes['inventory-history/options'].GET(request('/api/inventory-history/options'));
  assert.equal(response.status, 200); assert.ok(state.calls.every(call => call.query.includes('AND FALSE')));
  assert.equal((await routes['inventory-history'].GET(request('/api/inventory-history?marca=__ALL_BRANDS__&clase=__ALL_CLASSES__&anio=2024'))).status, 403);
  state.user.allowedBrands = ['KEDS'];
});
test('legacy all-brands dashboard receives the current server-side brand scope', async () => {
  state.calls = [];
  assert.equal((await routes.flujo.GET(request('/api/flujo'))).status, 200);
  assert.deepEqual(state.calls, [{ scope: ['KEDS'] }]);
});
