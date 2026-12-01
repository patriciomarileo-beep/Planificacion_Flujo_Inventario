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
const {capturedIntermediateContext}=await import('./intermediate-planning-adapter.fixtures.mjs');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {intermediateSummary}=await import('./planning-financial-summary-source.ts');
const {PlanningFinancialSummary}=await import('./planning-financial-summary.tsx');
const {PlanningDisplayProvider}=await import('./planning-display.tsx');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const scope=(type=f.all,gender='MUJER')=>({...f.context,collection:f.all,gender:JSON.stringify(gender),type:type===f.all?type:JSON.stringify(type)});
const summary=(ctx,patch={})=>intermediateSummary({scope:ctx,adapter,loading:false,error:null,...patch});
const render=s=>renderToStaticMarkup(React.createElement(PlanningDisplayProvider,null,React.createElement(PlanningFinancialSummary,{summary:s})));

test('real summary component renders four original indicators with context, units and MUJER quality metadata',()=>{
 const s=summary(scope()),before=JSON.stringify(s),html=render(s);
 assert.equal((html.match(/data-summary-indicator=/g)||[]).length,4);assert.match(html,/7\.138/);assert.match(html,/54,7/);assert.match(html,/2\.396/);assert.match(html,/868/);
 assert.equal((html.match(/data-summary-partial="true"/g)||[]).length,4);assert.match(html,/MM CLP/);assert.match(html,/Margen comercial anual/);assert.match(html,/CATERPILLAR \/ CALZADO \/ MUJER/);
 assert.match(html,/<details[^>]*data-summary-provenance/);assert.doesNotMatch(html,/<details[^>]* open/);assert.equal(JSON.stringify(s),before);
});
test('real component keeps BOTA valid zero, unknown Type annuals pending, and HOMBRE universe warnings accessible without tooltips',()=>{
 const bota=render(summary(scope('BOTA')));assert.match(bota,/data-summary-indicator="closing" data-summary-value="0"/);
 for(const type of['GUILLERMINA','SLIP ON']){const html=render(summary(scope(type)));assert.equal((html.match(/>Pendiente</g)||[]).length,4);assert.doesNotMatch(html,/data-summary-value=/);}
 assert.match(render(summary(scope(f.all,'HOMBRE'))),/universo comercial varía/);
});
test('loading, reader failures, incompatible context and expired revisions render explicit states without retained amounts',()=>{
 const expired=createIntermediatePlanningAdapter({...f.input,now:()=>Date.parse(f.s.expiresAt)+1});
 for(const [s,state,label]of[[summary(scope(),{loading:true}),'loading','Cargando'],[summary(scope(),{error:'Lectura no disponible'}),'error','Error'],[summary({...scope(),className:'OTHER'}),'incompatible','Datos incompatibles'],[summary(scope(),{adapter:expired}),'expired','Revisión vencida']]){
  const html=render(s);assert.match(html,new RegExp('data-summary-state="'+state+'"'));assert.match(html,new RegExp(label));assert.doesNotMatch(html,/data-summary-value=/);assert.doesNotMatch(html,/7\.138/);
 }
});
