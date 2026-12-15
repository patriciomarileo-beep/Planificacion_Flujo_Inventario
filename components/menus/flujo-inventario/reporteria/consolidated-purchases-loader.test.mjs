import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

globalThis.__purchaseLoader = { effects:[], requests:[] };
const data = code => 'data:text/javascript,' + encodeURIComponent(code);
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('/consolidated-purchases-loader.tsx')) {
    if (specifier === 'react') return {url:data('export const useEffect = effect => globalThis.__purchaseLoader.effects.push(effect);'),shortCircuit:true};
    if (specifier === '../compartido/use-planning-cache') return {url:data('export const usePlanningRevision = () => "0";'),shortCircuit:true};
    if (specifier === '../compartido/planning-data-cache') return {url:data('export const planningFetch = (...args) => globalThis.__purchaseLoader.fetch(...args);'),shortCircuit:true};
  }
  return next(specifier,context);
}, load(url, context, next) {
  if (url.endsWith('.tsx')) return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText};
  return next(url,context);
} });
const { ConsolidatedPurchasesLoader } = await import('./consolidated-purchases-loader.tsx');
const settle = () => new Promise(resolve => setImmediate(resolve));

test('loader issues one batch, rejects incompatible data and ignores late responses after unmount', async () => {
  const state=globalThis.__purchaseLoader;state.effects=[];state.requests=[];const updates=[];
  state.fetch=(url,force)=>new Promise(resolve=>state.requests.push({url,force,finish:body=>resolve({ok:true,json:async()=>body})}));
  const props={brands:['B','A'],className:'CALZADO',year:2027,attempt:0,onUpdate:value=>updates.push(value)};
  ConsolidatedPurchasesLoader(props);let cleanup=state.effects.shift()();
  assert.equal(state.requests.length,1);
  assert.deepEqual(new URL(state.requests[0].url,'http://local').searchParams.getAll('marcas'),['A','B']);
  assert.equal(updates[0].loading,true);
  state.requests[0].finish({source:'bigquery',className:'CALZADO',year:2027,responses:[]});await settle();
  assert.match(updates.at(-1).error,/incompatibles/);
  cleanup();ConsolidatedPurchasesLoader({...props,attempt:1});cleanup=state.effects.shift()();
  assert.equal(state.requests[1].force,true);
  const response=brand=>({source:'bigquery',brand,className:'CALZADO',year:2027,collections:[]});
  state.requests[1].finish({source:'bigquery',className:'CALZADO',year:2027,responses:[response('A'),response('B')]});await settle();
  assert.equal(updates.at(-1).responses.length,2);
  cleanup();ConsolidatedPurchasesLoader(props);cleanup=state.effects.shift()();const count=updates.length;cleanup();
  state.requests[2].finish({source:'bigquery',className:'CALZADO',year:2027,responses:[response('A'),response('B')]});await settle();
  assert.equal(updates.length,count);
});
