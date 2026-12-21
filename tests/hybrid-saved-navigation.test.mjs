// SYNTHETIC NAVIGATION ONLY. Financial views are inert; no saved amounts or live sources are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const root=process.cwd(),require=createRequire(root+'/../forus-intelligence-dashboard/package.json');
const {build}=require('esbuild'),{chromium}=require('playwright');
const target='components/menus/flujo-inventario-gtc/flujo-inventario-gtc.tsx';
const snippets={
 'planning-scenario-runtime-provider.tsx':`export const usePlanningScenarioRuntime=()=>window.__test.runtime;export const PlanningScenarioStatus=()=>null;`,
 'planning-data-cache-context.ts':`export const usePlanningDataCache=()=>window.__test.cache;`,
 'use-planning-cache.ts':`export const usePlanningCacheUpdates=()=>null;export const usePlanningRevision=()=>'stable';`,
 'use-planning-tbx.ts':`export const usePlanningTbx=()=>({bundle:null,loading:false,error:null,retry(){}});`,
 'use-planning-hybrid-inventory.ts':`export const usePlanningHybridInventory=()=>({value:null,loading:false,error:null});`,
 'use-gtc-catalog.ts':`export const useGtcCatalog=(active,brand)=>{window.__test.catalogCalls.push({active,brand});return window.__test.live;};`,
 'planning-preload.ts':`export const preloadInventoryEntry=()=>{};export const preloadPlanningData=()=>{};`,
 'brand-plan.tsx':`export const BrandPlanningPanel=()=>null;`,
 'segment-reconstruction-2026-panel.tsx':`export const SegmentReconstruction2026=({children})=>children;`,
 'planning-display.tsx':`export const PlanningDisplayProvider=({children})=>children;export const PlanningDecimalsControl=()=>null;export const usePlanningDisplay=()=>({});`,
 'flujo-inventario-gtc-detalle-financiero.tsx':`export const DetalleFinancieroFlujoInventario=()=>null;`,
 'flujo-inventario-gtc-historico.tsx':`export const HistoricoFlujoInventario=()=>null;`,
 'flujo-inventario-gtc-proyecciones.tsx':`export const ProyeccionesFlujoInventario=p=>p.showPlanningSheet?<section data-test-sheet="general" data-save-id={window.__test.id}>{window.__test.mode==='saved'?null:p.navigation}{p.navigationAdvanced}</section>:null;`,
 'intermediate-planning-sheet.tsx':`export const IntermediatePlanningSheet=p=><section data-test-sheet={p.scope.type==='__GTC_ALL__'?'gender':'type'} data-test-gender={p.scope.gender} data-test-type={p.scope.type} data-save-id={window.__test.id}>{window.__test.mode==='saved'?null:p.navigation}{p.navigationAdvanced}</section>;`,
};
async function bundle(){
 return (await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./${target}';window.__mount=()=>createRoot(document.getElementById('app')).render(<FlujoInventarioGtc/>);`,resolveDir:root,loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'navigation-only',setup(api){
  api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
  api.onLoad({filter:/\.[cm]?[jt]sx?$/},args=>{const normalized=args.path.replaceAll('\\','/'),name=path.basename(args.path);if(snippets[name])return{contents:snippets[name],loader:normalized.endsWith('.tsx')?'tsx':'ts'};if(normalized.endsWith('/'+target)&&process.env.HYBRID_NAVIGATION_TEST_SOURCE)return{contents:readFileSync(process.env.HYBRID_NAVIGATION_TEST_SOURCE,'utf8'),loader:'tsx',resolveDir:path.dirname(args.path)};});
 } }]})).outputFiles[0].text;
}

test('recovered read-only navigation visits all 24 synthetic sheets from the same in-memory save without live catalog reads', {timeout:60000}, async()=>{
 const script=await bundle(),browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  for(const mode of ['saved','original']){
   const page=await browser.newPage(),network=[];page.setDefaultTimeout(5000);
   await page.route('**/*',route=>{network.push(route.request().url());return route.abort();});
   await page.setContent('<!doctype html><html><body><div id="app"></div></body></html>');
   await page.evaluate(mode=>{
    const context={brand:'ROCKFORD',className:'CALZADO',year:2026},id='11111111-1111-4111-8111-111111111111',key=c=>JSON.stringify([c.brand,c.className,c.year]);
    const branches=[...Array.from({length:11},(_,i)=>({gender:'MUJER',type:i===0?'BOTIN':'TIPO M '+i})),...Array.from({length:10},(_,i)=>({gender:'HOMBRE',type:'TIPO H '+i}))];
    const types=branches.flatMap(p=>Array.from({length:12},(_,i)=>({MES:i+1,GENERO:p.gender,TIPO:p.type,ID_GUARDADO:id})));
    const catalog={source:'bigquery',brand:'ROCKFORD',fetchedAt:'2026-12-17T12:00:00Z',combinations:branches.map(p=>({...context,...p,collection:null,years:[2026]}))};
    const saved={session:{original:{identity:context}},viewInput:{catalog},saved:{authorized:true,editable:false,packet:{plan:{tables:{type:types}}}}};
    const identity={model:'hybrid',permissionScope:'synthetic-navigation-only'},requests=[],catalogCalls=[];
    const cache={identity,fetch:async(url)=>{requests.push(url);if(url!=='/api/inventory-history/options')throw Error('Unexpected source request: '+url);return Response.json({source:'bigquery',combinations:[{...context,rowCount:1,monthsWithMovements:12}]});}};
    const live={catalog:mode==='saved'?null:catalog,loading:false,error:mode==='saved'?'Synthetic live catalog unavailable':null,retry(){}};
    const runtime={selectedModel:'hybrid',enabled:true,editing:false,tbxEnabled:false,identity,observedCache:{},hybridInventorySources:null,active:{context:key(context),entry:saved},
      registry:{contextKey:key,savedSelected:c=>mode==='saved'&&c===key(context),saved:c=>c===key(context)?saved:null,pendingEditor:()=>null},setModel:()=>false};
    window.__test={id,mode,branches,requests,catalogCalls,cache,live,runtime};
   },mode);
   await page.addScriptTag({content:script});await page.evaluate(()=>window.__mount());
   const bar=page.getByRole('navigation',{name:'Niveles de planificaci\u00f3n'});
   await bar.getByRole('button',{name:'G\u00e9nero',exact:true}).waitFor();
   assert.equal(await bar.count(),1);
   if(mode==='original'){
    assert.equal(await bar.getByRole('button',{name:'G\u00e9nero',exact:true}).isEnabled(),true);
    assert.equal((await page.evaluate(()=>window.__test.catalogCalls)).some(c=>c.active&&c.brand==='ROCKFORD'),true);
   }else{
    const visited=new Set(['general']),branches=await page.evaluate(()=>window.__test.branches);
    for(const {gender,type} of branches){
     await bar.getByRole('button',{name:'ROCKFORD / CALZADO',exact:true}).click();
     const pickGender=bar.getByRole('button',{name:'Cambiar G\u00e9nero',exact:true});
     await (await pickGender.count()?pickGender:bar.getByRole('button',{name:'G\u00e9nero',exact:true})).click();
     await page.getByRole('combobox',{name:'Seleccionar G\u00e9nero',exact:true}).selectOption(JSON.stringify(gender));
     await page.getByRole('button',{name:'Aceptar',exact:true}).click();
     await page.locator('[data-test-sheet="gender"]:visible').waitFor();visited.add('gender:'+gender);
     const pickType=bar.getByRole('button',{name:'Cambiar Tipo',exact:true});
     await (await pickType.count()?pickType:bar.getByRole('button',{name:'Tipo',exact:true})).click();
     await page.getByRole('combobox',{name:'Seleccionar Tipo',exact:true}).selectOption(JSON.stringify(type));
     await page.getByRole('button',{name:'Aceptar',exact:true}).click();
     const sheet=page.locator('[data-test-sheet="type"]:visible');await sheet.waitFor();
     assert.equal(await sheet.getAttribute('data-test-gender'),JSON.stringify(gender));assert.equal(await sheet.getAttribute('data-test-type'),JSON.stringify(type));
     assert.equal(await sheet.getAttribute('data-save-id'),await page.evaluate(()=>window.__test.id));visited.add('type:'+gender+'/'+type);
    }
    await bar.getByRole('button',{name:'MUJER',exact:true}).count();
    await bar.getByRole('button',{name:'ROCKFORD / CALZADO',exact:true}).click();await page.locator('[data-test-sheet="general"]:visible').waitFor();
    assert.equal(visited.size,24);
    const captured=await page.evaluate(()=>({requests:window.__test.requests,activeCatalog:window.__test.catalogCalls.filter(c=>c.active&&c.brand==='ROCKFORD'),rows:window.__test.runtime.active.entry.saved.packet.plan.tables.type.length}));
    assert.equal(captured.rows,252);assert.deepEqual(captured.activeCatalog,[]);assert.deepEqual(captured.requests,['/api/inventory-history/options']);
   }
   assert.deepEqual(network,[]);await page.close();
  }
 }finally{await browser.close();}
});
