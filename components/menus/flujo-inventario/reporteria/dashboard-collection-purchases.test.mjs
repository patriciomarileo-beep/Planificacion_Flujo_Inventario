import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({ resolve(specifier, context, next) {
  if ((specifier.startsWith('.') || specifier.startsWith('file:')) && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    for (const ext of ['.ts', '.tsx']) { try { return next(specifier + ext, context); } catch {} }
  }
  if (specifier.startsWith('@/')) return next(new URL('../../../../' + specifier.slice(2) + '.ts', import.meta.url).href, context);
  return next(specifier, context);
}, load(url, context, next) {
  if (url.endsWith('.css')) return { format:'module', source:'export default {};', shortCircuit:true };
  if (url.endsWith('.tsx')) return { format:'module', shortCircuit:true, source:ts.transpileModule(readFileSync(new URL(url),'utf8'),
    { compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX} }).outputText };
  return next(url,context);
} });
const { DashboardCollectionPurchases } = await import('./dashboard-collection-purchases.tsx');
const { PlanningDisplayProvider } = await import('../compartido/planning-display.tsx');
const collection = name => ({collection:name,classes:[{className:'CALZADO',months:Array.from({length:12},(_,i)=>({month:i+1,value:10}))}]});
const render = (year, collections) => renderToStaticMarkup(createElement(PlanningDisplayProvider, null,
  createElement(DashboardCollectionPurchases,{year,state:{loading:false,error:null,retry(){},response:{source:'bigquery',brand:'A',className:'CALZADO',year,collections}}})));

test('the collection selector and table show only the filtered year for individual and consolidated responses',()=>{
  const html=render(2027,[collection('INVIERNO 2026'),collection('VERANO2027'),collection('INVIERNO 2027'),collection('VERANO 2028')]);
  assert.match(html,/VERANO2027/);assert.match(html,/INVIERNO 2027/);
  assert.doesNotMatch(html,/INVIERNO 2026|VERANO 2028/);
  assert.match(render(2027,[collection('INVIERNO 2026')]),/Sin compras por colección para los filtros seleccionados/);
});
