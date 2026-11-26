import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({
  load(url,context,next){
    if(url.endsWith('.css'))return{format:'module',source:'export default new Proxy({}, {get:(_,key)=>key});',shortCircuit:true};
    if(url.endsWith('.tsx'))return{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText};
    return next(url,context);
  },
});
const {MonthlyPlanSaveStatus}=await import('./monthly-plan-save-status.tsx');
const saved={year:2026,brand:'CATERPILLAR',className:'CALZADO',id:'confirmed',updatedAt:'2026-11-26T16:30:00.000Z',updatedBy:'planner@forus.cl',months:Array.from({length:12},(_,i)=>({year:2026,month:i+1}))};
const render=props=>renderToStaticMarkup(createElement(MonthlyPlanSaveStatus,{year:2026,plan:saved,confirmation:saved,saving:false,dirty:false,error:null,...props}));

test('confirmed saves show a live success message with the scope, twelve months, owner and Chilean time',()=>{
 const html=render({});
 for(const text of ['Cambios guardados correctamente','CATERPILLAR','CALZADO','2026','12 meses guardados','La hoja ya muestra las modificaciones guardadas.','planner@forus.cl','13:30'])assert.ok(html.includes(text),text);
 assert.match(html,/role="status"/);assert.match(html,/aria-live="polite"/);assert.match(html,/datetime="2026-11-26T16:30:00.000Z"/i);
 assert.match(html,/<dialog[^>]+aria-labelledby="[^"]+"[^>]+aria-describedby="[^"]+"/);
 assert.match(html,/<form method="dialog">/);assert.match(html,/>Aceptar<\/button>/);
 assert.ok(!html.includes('Hay cambios sin guardar'));
});

test('pending and failed saves never display success; first edits remain visibly unsaved',()=>{
 const pending=render({saving:true});assert.ok(pending.includes('Guardando los cambios'));assert.ok(!pending.includes('Cambios guardados correctamente'));assert.ok(!pending.includes('<dialog'));
 const failed=render({error:'Otro usuario cambió este plan',dirty:true,onReload:()=>{}});assert.match(failed,/role="alert"/);
 assert.ok(failed.includes('Otro usuario cambió este plan'));assert.ok(failed.includes('Hay cambios sin guardar'));assert.ok(!failed.includes('Cambios guardados correctamente'));
 assert.ok(!failed.includes('<dialog'));
 assert.ok(failed.includes('Volver a consultar el plan guardado'));
 const first=render({plan:null,confirmation:null,dirty:true});assert.ok(first.includes('Sin plan guardado'));assert.ok(first.includes('Hay cambios sin guardar'));
});

test('edits made while saving are identified as pending rather than reported as fully saved',()=>{
 const html=render({dirty:true});assert.ok(html.includes('Cambios guardados correctamente'));
 assert.ok(html.includes('nuevas modificaciones posteriores al envío'));assert.ok(html.includes('Debes guardarlas'));
 assert.ok(!html.includes('La hoja ya muestra las modificaciones guardadas.'));
});
