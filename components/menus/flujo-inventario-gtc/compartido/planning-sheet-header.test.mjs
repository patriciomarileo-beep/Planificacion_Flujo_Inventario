import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({
 resolve(s,c,next){if(s.endsWith('.module.css'))return{url:'data:text/javascript,export default new Proxy({},{get:(_,k)=>String(k)})',shortCircuit:true};try{return next(s,c)}catch(e){for(const ext of['.ts','.tsx']){const url=new URL(s+ext,c.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true}}throw e}},
 load(url,c,next){if(!url.endsWith('.tsx'))return next(url,c);return{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText}},
});
const {PlanningSheetHeader,PlanningSheetNavigation}=await import('./planning-sheet-header.tsx');
const {MonthlyPlanningGrid}=await import('./monthly-planning-grid.tsx');
const {PlanningDisplayProvider}=await import('./planning-display.tsx');
const {capturedIntermediateContext}=await import('./intermediate-planning-adapter.fixtures.mjs');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const render=element=>renderToStaticMarkup(React.createElement(PlanningDisplayProvider,null,element));
test('one existing disclosure starts closed and essential warnings are outside it',()=>{
 const html=render(React.createElement(PlanningSheetHeader,{id:'heading',year:2026,summary:'Simulación provisional · Solo lectura',information:React.createElement('p',null,'Original methodology'),alerts:React.createElement('p',{role:'status'},'Original incompatible revision'),actions:React.createElement('button',null,'Original control')}));
 assert.match(html,/Planificación financiera — 2026/);assert.match(html,/Información del escenario/);assert.doesNotMatch(html,/<details[^>]*\bopen/);
 assert.ok(html.indexOf('Original incompatible revision')>html.indexOf('</details>'));assert.ok(html.indexOf('Original methodology')<html.indexOf('</details>'));
});
test('the existing navigation and action are rendered once without replacing selection controls',()=>{
 const html=render(React.createElement(PlanningSheetNavigation,null,React.createElement('nav',{'aria-label':'Niveles de planificación'},'Original breadcrumb'),React.createElement('button',null,'Analizar tipos')));
 assert.equal((html.match(/Original breadcrumb/g)||[]).length,1);assert.equal((html.match(/Analizar tipos/g)||[]).length,1);
});
const comparisons={availableYears:[],selectedYears:[],onYearsChange(){},toolbox:{enabled:false,visible:false,onChange(){}},toolboxMargin:{enabled:false,visible:false,onChange(){}}};
const props=rows=>({mode:'class',compact:true,appearance:'patricio-2026',year:2026,rows,months:Array.from({length:12},(_,i)=>({month:i+1})),comparisons,onRestoreMonth(){},regionLabel:'Original financial sheet',context:React.createElement('p',null,'Original methodology'),beforeTable:React.createElement('p',null,'Original coverage'),status:React.createElement('p',null,'Original source revisions')});
test('all original Type rows and their full cell metadata render identically after moving the heading',()=>{
 const originalFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error('No new HTTP')};
 try{for(const type of adapter.types(JSON.stringify('MUJER'))){
  const p=props(type.rows),before=JSON.stringify(type.rows);
  const legacy=render(React.createElement(MonthlyPlanningGrid,p)),common=render(React.createElement(MonthlyPlanningGrid,{...p,scenarioHeader:{summary:'Provisional · Solo lectura',reconstructed:true}}));
  assert.equal(common.match(/<tbody>[\s\S]*?<\/tbody>/)[0],legacy.match(/<tbody>[\s\S]*?<\/tbody>/)[0]);assert.equal(JSON.stringify(type.rows),before);
  assert.equal((common.match(/<summary>Información del escenario<\/summary>/g)||[]).length,1);
  for(const text of['Original methodology','Original coverage','Original source revisions'])assert.equal(common.split(text).length-1,1);
 }}finally{globalThis.fetch=originalFetch;}
});
test('2027 ignores the opt-in header and retains its existing presentation',()=>{
 const p={...props([]),year:2027,heading:'Existing 2027 heading'};
 const original=render(React.createElement(MonthlyPlanningGrid,p)),requested=render(React.createElement(MonthlyPlanningGrid,{...p,scenarioHeader:{summary:'Must not leak'}}));
 assert.equal(requested,original);assert.doesNotMatch(requested,/Must not leak/);
});
test('the general legend does not describe GT reconstruction while the intermediate legend preserves it',()=>{
 const p=props([]),general=render(React.createElement(MonthlyPlanningGrid,{...p,scenarioHeader:{summary:'Edición local'}}));
 assert.doesNotMatch(general,/inventario GT reconstruido/);assert.match(general,/Mixto: comercial REAL y flujo proyectado/);
 const gt=render(React.createElement(MonthlyPlanningGrid,{...p,scenarioHeader:{summary:'Solo lectura',reconstructed:true}}));assert.match(gt,/Histórico GT: inventario reconstruido/);
});
