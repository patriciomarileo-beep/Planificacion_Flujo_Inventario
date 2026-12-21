// SYNTHETIC UI FIXTURE ONLY: the reference totals test display and navigation, not BigQuery contents.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),stage=process.env.HYBRID_TREE_TEST_STAGE??root;
const require=createRequire(root+'/../forus-intelligence-dashboard/package.json');
const {build}=require('esbuild'),{chromium}=require('playwright');
const target='components/menus/flujo-inventario-gtc/flujo-inventario-gtc.tsx',base='components/menus/flujo-inventario-gtc/compartido/';
const changed=[base+'planning-financial-tree.ts',base+'planning-financial-tree-drawer.tsx'];
let networkCalls=0;globalThis.fetch=()=>{networkCalls++;throw Error('Network forbidden');};
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&c.parentURL){const u=new URL(s,c.parentURL);if(!path.extname(u.pathname)){const original=u.href.replace(pathToFileURL(stage+'/').href,pathToFileURL(root+'/').href);return {url:original+'.ts',shortCircuit:true};}}return n(s,c);}});
const {buildFinancialTree,filterFinancialTree}=await import(pathToFileURL(stage+'/'+base+'planning-financial-tree.ts'));
function fixture(){
 const context={brand:'ROCKFORD',className:'CALZADO',year:2026},id='11111111-1111-4111-8111-111111111111';
 const women=['ALPARGATA','BALLERINA','BOTA','BOTIN','MOCASIN','SANDALIA','SLIP ON','SUECO','ZAPATILLA C/CANA','ZAPATILLA','ZAPATO'];
 const men=women.filter(t=>t!=='BALLERINA'),leaves=[...women.map(type=>({gender:'MUJER',type})),...men.map(type=>({gender:'HOMBRE',type}))];
 const manifest={context,appliedVersion:1,scenarioVersion:1};
 const row=(month,sales,gender,type)=>({ANIO:2026,MES:month,MARCA:'ROCKFORD',CLASE:'CALZADO',GENERO:gender,TIPO:type,VENTA_NETA:sales,
  SALIDAS_COSTO:10,STOCK_INICIAL:100,INGRESOS_PREVISTOS:10,AJUSTES_PREVISTOS:0,STOCK_FINAL:100,ID_GUARDADO:id,
  ACTUALIZADO_POR:'synthetic@forus.cl',ACTUALIZADO_EN:'2026-12-17T12:54:38.000Z',DETALLE_JSON:JSON.stringify({hybrid:{manifest,evidence:{flow:{partial:false,availability:'available'},commercial:{partial:false}}}})});
 const tables={general:Array.from({length:12},(_,i)=>row(i+1,i===0?6113:i===11?300:0)),gender:['MUJER','HOMBRE'].flatMap(g=>Array.from({length:12},(_,i)=>row(i+1,i===0?(g==='MUJER'?3167:2946):i===11&&g==='MUJER'?300:0,g))),
  type:leaves.flatMap(l=>Array.from({length:12},(_,i)=>row(i+1,l.gender==='MUJER'&&l.type==='BOTIN'?(i===0?897:i===11?300:0):i===0?200:0,l.gender,l.type)))};
 const scope={kind:'type',gender:'MUJER',type:'BOTIN'},leafId=JSON.stringify(['MUJER','BOTIN']);
 const scenario={version:1,operations:[{active:true,command:{id:'synthetic-edit',action:{kind:'set-sales',month:12,scope,value:'300'}},affected:[{month:12,id:leafId}]}],
  commerce:{months:Array.from({length:12},(_,i)=>({month:i+1,general:{sales:i===0?6113:i===11?300:0,cost:10,marginPercent:50},
    genders:['MUJER','HOMBRE'].map(g=>({gender:g,sales:i===0?(g==='MUJER'?3167:2946):i===11&&g==='MUJER'?300:0,cost:10,marginPercent:50})),
    groups:leaves.map(l=>({...l,id:JSON.stringify([l.gender,l.type]),sales:l.gender==='MUJER'&&l.type==='BOTIN'?(i===0?897:i===11?300:0):i===0?200:0,cost:10,marginPercent:50}))}))},inventory:{scopes:[],changedFinancialGT:[{id:leafId,month:12,fields:['closing']}]} };
 const originalCommerce=structuredClone(scenario.commerce);originalCommerce.months[11].general.sales=11;originalCommerce.months[11].genders.find(p=>p.gender==='MUJER').sales=11;originalCommerce.months[11].groups.find(p=>p.id===leafId).sales=11;
 const session={original:{identity:context,commerce:originalCommerce},applied:{version:1,publicationId:null,publicationDomain:'financial-memory',commercial:scenario,financial:{scenario}},draft:null};
 return {session,viewInput:{catalog:{source:'bigquery',brand:'ROCKFORD',fetchedAt:'2026-12-17T12:00:00Z',combinations:leaves.map(l=>({...context,...l,collection:null,years:[2026]}))}},
  saved:{authorized:true,ready:true,editable:false,packet:{plan:{tables},recovery:{metadata:{id,updatedBy:'synthetic@forus.cl',updatedAt:'2026-12-17T12:54:38.000Z'}}}}};
}

test('saved tree preserves all 24 scopes, annual values, pending versus zero and evidence-only change badges',()=>{
 const entry=fixture(),before=JSON.stringify(entry),tree=buildFinancialTree(entry),woman=tree.root.children.find(n=>n.name==='MUJER'),botin=woman.children.find(n=>n.name==='BOTIN');
 assert.deepEqual([tree.directSheets,tree.propagatedSheets],[1,2]);
 const projected=filterFinancialTree(tree.root,true);assert.equal(projected.children.length,1);assert.equal(projected.children[0].name,'MUJER');assert.equal(projected.children[0].children.length,1);assert.equal(projected.children[0].children[0].name,'BOTIN');assert.equal(filterFinancialTree(tree.root,false),tree.root);
 assert.deepEqual(botin.edit,{label:'Venta',month:12,previous:11,value:300,unit:'money'});
 assert.deepEqual([tree.sheets,tree.genders,tree.types],[24,2,21]);assert.equal(Object.values(entry.saved.packet.plan.tables).flat().length,288);
 assert.deepEqual([tree.root.sales,woman.sales,botin.sales],[6413,3467,1197]);assert.equal(entry.saved.packet.plan.tables.type.find(r=>r.GENERO==='MUJER'&&r.TIPO==='BOTIN'&&r.MES===12).VENTA_NETA,300);
 assert.equal(botin.direct,true);assert.equal(botin.propagated,false);assert.equal(woman.propagated,true);assert.equal(tree.root.propagated,true);assert.equal(tree.root.children.find(n=>n.name==='HOMBRE').unchanged,true);assert.equal(JSON.stringify(entry),before);
 const second=fixture();second.session.applied.commercial.operations.push({active:true,command:{id:'synthetic-general-edit',action:{kind:'set-sales',month:12,scope:{kind:'general'},value:'600'}},affected:[{month:12,id:JSON.stringify(['MUJER','BOTIN'])}]});
 const both=buildFinancialTree(second).root.children.find(n=>n.name==='MUJER').children.find(n=>n.name==='BOTIN');assert.equal(both.direct,true);assert.equal(both.propagated,true);
 const retained=fixture();retained.session.original.commerce=structuredClone(retained.session.applied.commercial.commerce);
 const noParentChange=buildFinancialTree(retained);assert.equal(noParentChange.root.propagated,false);assert.equal(noParentChange.root.children.find(n=>n.name==='MUJER').propagated,false);
 const pending=fixture();for(const r of pending.saved.packet.plan.tables.type.filter(r=>r.GENERO==='MUJER'&&r.TIPO==='BOTIN'))for(const f of ['VENTA_NETA','SALIDAS_COSTO','STOCK_INICIAL','INGRESOS_PREVISTOS','AJUSTES_PREVISTOS','STOCK_FINAL'])r[f]=null;
 const absent=buildFinancialTree(pending).root.children.find(n=>n.name==='MUJER').children.find(n=>n.name==='BOTIN');assert.equal(absent.sales,null);assert.equal(absent.state,'pending');
 const zero=fixture();for(const r of zero.saved.packet.plan.tables.type.filter(r=>r.GENERO==='MUJER'&&r.TIPO==='BOTIN'))r.VENTA_NETA=0;
 assert.equal(buildFinancialTree(zero).root.children.find(n=>n.name==='MUJER').children.find(n=>n.name==='BOTIN').sales,0);
 const edited=fixture();edited.session.applied.version=2;edited.session.applied.commercial.version=2;assert.equal(buildFinancialTree(edited).root.sales,6413);assert.equal(buildFinancialTree(edited).root.unchanged,false);
 const unchanged=fixture();unchanged.session.applied.commercial.operations=[];unchanged.session.applied.commercial.inventory.changedFinancialGT=[];const empty=buildFinancialTree(unchanged);assert.equal(filterFinancialTree(empty.root,true),null);assert.equal(filterFinancialTree(empty.root,false).children.length,2);
 const duplicate=fixture();duplicate.session.applied.commercial.operations.push({...duplicate.session.applied.commercial.operations[0],command:{...duplicate.session.applied.commercial.operations[0].command,id:'second-on-the-same-sheet'}});const sameSheet=buildFinancialTree(duplicate);assert.equal(sameSheet.directSheets,1);assert.equal(sameSheet.root.children.find(n=>n.name==='MUJER').children.find(n=>n.name==='BOTIN').edit,undefined);
 assert.throws(()=>buildFinancialTree({...entry,saved:{...entry.saved,authorized:false}}));assert.equal(networkCalls,0);
});

async function browserBundle(){
 const controls=root+'/'+base+'planning-hybrid-plan-controls.tsx';
 const snippets={
  'planning-scenario-runtime-provider.tsx':`import {PlanningHybridPlanControls} from ${JSON.stringify(controls)};export const usePlanningScenarioRuntime=()=>window.__test.runtime;export const PlanningScenarioStatus=p=><PlanningHybridPlanControls actions={p.hybridActions} onRecovered={p.onHybridRecovered}/>;`,
  'planning-data-cache-context.ts':`export const usePlanningDataCache=()=>window.__test.cache;`,
  'use-planning-cache.ts':`export const usePlanningCacheUpdates=()=>null;export const usePlanningRevision=()=>'stable';`,
  'use-planning-tbx.ts':`export const usePlanningTbx=()=>({bundle:null,loading:false,error:null,retry(){}});`,
  'use-planning-hybrid-inventory.ts':`export const usePlanningHybridInventory=()=>({value:null,loading:false,error:null});`,
  'use-gtc-catalog.ts':`export const useGtcCatalog=()=>({catalog:window.__test.entry.viewInput.catalog,loading:false,error:null,retry(){}});`,
  'planning-preload.ts':`export const preloadInventoryEntry=()=>{};export const preloadPlanningData=()=>{};`,
  'brand-plan.tsx':`export const BrandPlanningPanel=()=>null;`,
  'segment-reconstruction-2026-panel.tsx':`export const SegmentReconstruction2026=({children})=>children;`,
  'flujo-inventario-gtc-detalle-financiero.tsx':`export const DetalleFinancieroFlujoInventario=()=>null;`,
  'flujo-inventario-gtc-historico.tsx':`export const HistoricoFlujoInventario=()=>null;`,
  'flujo-inventario-gtc-proyecciones.tsx':`export const ProyeccionesFlujoInventario=p=>p.showPlanningSheet?<section data-test-sheet="general">Synthetic sheet{p.navigation}</section>:null;`,
  'intermediate-planning-sheet.tsx':`export const IntermediatePlanningSheet=p=><section data-test-sheet={p.scope.type==='__GTC_ALL__'?'gender':'type'} data-test-gender={p.scope.gender} data-test-type={p.scope.type}>Synthetic sheet{p.navigation}</section>;`,
 };
 return (await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./${target}';import{PlanningFinancialTreeDrawer}from'./${base}planning-financial-tree-drawer';import{PlanningDisplayProvider}from'./${base}planning-display';const view=createRoot(document.getElementById('app'));window.__refresh=window.__mount=()=>view.render(<FlujoInventarioGtc/>);window.__empty=tree=>view.render(<PlanningDisplayProvider><PlanningFinancialTreeDrawer open tree={tree} error={null} onClose={()=>{}} onSelect={()=>{}}/></PlanningDisplayProvider>);`,resolveDir:root,loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'isolated-tree-ui',setup(api){
  api.onResolve({filter:/^\./},args=>{for(const ext of ['', '.ts','.tsx']){const candidate=path.resolve(args.resolveDir,args.path+ext),rel=path.relative(root,candidate).replaceAll('\\','/');if(changed.includes(rel)||rel===base+'planning-financial-tree.module.css')return{path:candidate};}});
  api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
  api.onLoad({filter:/\.[cm]?[jt]sx?$/},args=>{const name=path.basename(args.path),normal=args.path.replaceAll('\\','/');if(snippets[name])return{contents:snippets[name],loader:normal.endsWith('.tsx')?'tsx':'ts'};const rel=path.relative(root,args.path).replaceAll('\\','/');if(changed.includes(rel))return{contents:readFileSync(stage+'/'+rel,'utf8'),loader:rel.endsWith('.tsx')?'tsx':'ts',resolveDir:path.dirname(args.path)};});
 } }]})).outputFiles[0].text;
}

test('existing selector opens the native drawer once; expand, collapse, reopen and navigate reuse the same stored plan', {timeout:60000},async()=>{
 const script=await browserBundle(),browser=await chromium.launch({headless:true,channel:'msedge'}),entry=fixture();
 try{
  const page=await browser.newPage({viewport:{width:1480,height:1000}}),network=[],errors=[];page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>{network.push(route.request().url());return route.abort();});
  await page.setContent('<!doctype html><html><body><div id="app"></div></body></html>');
  await page.evaluate(entry=>{
   const context=entry.session.original.identity,key=c=>JSON.stringify([c.brand,c.className,c.year]),scopeKey=key(context),listeners=new Set();
   const state={operation:null,busy:false,error:null,confirmation:null,plan:null,knownMissing:false,simulated:false,replacement:null,savedApplied:null};
   window.__test={entry,mode:'original',recovered:false,requests:[],reads:[],recoveries:0};
   const notify=()=>{listeners.forEach(fn=>fn());window.__refresh?.();};
   const registry={contextKey:key,savedSelected:c=>window.__test.mode==='saved'&&c===scopeKey,saved:c=>window.__test.recovered&&c===scopeKey?entry:null,pendingEditor:()=>null,existingEditor:()=>null,
    read:(stored,filters)=>{if(stored!==entry)throw Error('Wrong stored reference');window.__test.reads.push(filters);return {};},selectSaved:(c,value)=>{if(c!==scopeKey)throw Error('Wrong context');window.__test.mode=value?'saved':'original';notify();}};
   const client={subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},selectContext(){},state:()=>state,originalState:()=>({busy:false,error:null}),
    recover:async()=>{window.__test.recoveries++;state.operation='recover';state.busy=true;notify();await Promise.resolve();if(window.__test.failRecovery){state.error='Synthetic recovery rejected';state.busy=false;notify();return;}state.error=null;window.__test.recovered=true;window.__test.mode='saved';state.busy=false;notify();},
    original:()=>{window.__test.mode='original';notify();}};
   window.__test.cache={identity:{model:'hybrid',permissionScope:'synthetic-tree'},fetch:async url=>{window.__test.requests.push(url);if(url!=='/api/inventory-history/options')throw Error('Unexpected request');return Response.json({source:'bigquery',combinations:[{...context,rowCount:1,monthsWithMovements:12}]});}};
   window.__test.runtime={planClient:client,canPersist:false,selectedModel:'hybrid',enabled:true,editing:false,tbxEnabled:false,identity:window.__test.cache.identity,observedCache:{},hybridInventorySources:null,registry,active:{context:scopeKey,entry},setModel:()=>false};
  },entry);
  const css=['app/(compartido)/globals.css',base+'flujo-inventario-gtc.module.css'].map(p=>readFileSync(root+'/'+p,'utf8')).join('\n')+'\n'+readFileSync(stage+'/'+base+'planning-financial-tree.module.css','utf8');
  await page.addStyleTag({content:css});await page.addScriptTag({content:script});await page.evaluate(()=>window.__mount());
  const button=page.getByRole('button',{name:'\u00c1rbol Financiero',exact:true});await button.waitFor();assert.equal(await button.isDisabled(),true);
  const selector=page.locator('[data-hybrid-persistence] select');
  await page.evaluate(()=>{window.__test.failRecovery=true;});await selector.selectOption('saved');
  await page.waitForFunction(()=>!!window.__test.runtime.planClient.state().error);assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(await button.isDisabled(),true);
  await page.evaluate(()=>{window.__test.failRecovery=false;});await selector.selectOption('saved');
  const drawer=page.getByRole('dialog',{name:'\u00c1rbol Financiero',exact:true});await drawer.waitFor();assert.equal(await button.isEnabled(),true);
  assert.match(await drawer.textContent(),/24Hojas guardadas/);assert.match(await drawer.textContent(),/1Modificadas directamente/);assert.match(await drawer.textContent(),/2Afectadas por propagaci\u00f3n/);
  assert.match(await drawer.getByRole('button',{name:'Abrir hoja de ROCKFORD / CALZADO',exact:true}).textContent(),/6\.413/);
  assert.match(await drawer.getByRole('button',{name:'Abrir hoja de MUJER',exact:true}).textContent(),/3\.467/);
  const botin=()=>drawer.getByRole('button',{name:'Abrir hoja de MUJER / BOTIN',exact:true});assert.match(await botin().textContent(),/1\.197/);
  assert.equal(await drawer.locator('[data-tree-open]').count(),3);assert.equal(await drawer.getByRole('button',{name:'Abrir hoja de HOMBRE',exact:true}).count(),0);
  assert.equal(await drawer.getByRole('button',{name:'Con modificaciones',exact:true}).getAttribute('aria-pressed'),'true');
  assert.match(await drawer.textContent(),/Venta diciembre: 11 \u2192 300 MM\$/);
  const centers=await drawer.locator('[data-tree-open]').evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y,height:b.height};}));
  assert(centers.every(p=>Math.abs(p.x-centers[0].x)<1.5));assert(centers[0].y+centers[0].height<centers[1].y);assert(centers[1].y+centers[1].height<centers[2].y);
  const trunks=await drawer.locator('ol ol').evaluateAll(nodes=>nodes.map(node=>({border:getComputedStyle(node,'::before').borderLeftWidth,height:getComputedStyle(node,'::before').height})));assert(trunks.every(t=>t.border==='2px'&&t.height==='22px'));
  if(process.env.HYBRID_TREE_TEST_STAGE)await page.screenshot({path:process.env.HYBRID_TREE_TEST_STAGE+'/tree-modified.png'});
  await drawer.getByRole('button',{name:'Todas las hojas',exact:true}).click();assert.equal(await drawer.locator('[data-tree-open]').count(),3);assert.equal(await drawer.getByRole('button',{name:'Abrir hoja de HOMBRE',exact:true}).count(),1);
  const siblingLine=await drawer.locator('ol ol > li').first().evaluate(node=>getComputedStyle(node,'::before').borderTopWidth);assert.equal(siblingLine,'2px');
  if(process.env.HYBRID_TREE_TEST_STAGE)await page.screenshot({path:process.env.HYBRID_TREE_TEST_STAGE+'/tree-all.png'});
  await drawer.getByRole('button',{name:'Expandir HOMBRE',exact:true}).click();await drawer.getByRole('button',{name:'Expandir MUJER',exact:true}).click();assert.equal(await drawer.locator('[data-tree-open]').count(),24);
  const scrolling=await drawer.locator('ol[aria-label="Hojas financieras guardadas"]').evaluate(node=>({tree:node.scrollWidth,viewport:node.parentElement.clientWidth}));assert(scrolling.tree>scrolling.viewport);
  await drawer.getByRole('button',{name:'Con modificaciones',exact:true}).click();assert.equal(await drawer.locator('[data-tree-open]').count(),3);
  await drawer.getByRole('button',{name:'Contraer MUJER',exact:true}).click();assert.equal(await botin().count(),0);
  await drawer.getByRole('button',{name:'Expandir MUJER',exact:true}).click();
  await botin().click();await drawer.waitFor({state:'hidden'});await page.locator('[data-test-sheet="type"]:visible').waitFor();assert.equal(await selector.inputValue(),'saved');
  assert.equal(await page.locator('[data-test-sheet="type"]:visible').getAttribute('data-test-type'),JSON.stringify('BOTIN'));
  await page.evaluate(()=>window.__refresh());await page.waitForTimeout(60);assert.equal(await drawer.isVisible(),false);
  await button.click();await drawer.waitFor();await drawer.getByRole('button',{name:'Cerrar \u00c1rbol Financiero'}).click();await drawer.waitFor({state:'hidden'});
  await selector.selectOption('original');await button.click();await drawer.waitFor();await drawer.getByRole('button',{name:'Abrir hoja de MUJER',exact:true}).click();
  await drawer.waitFor({state:'hidden'});await page.locator('[data-test-sheet="gender"]:visible').waitFor();assert.equal(await selector.inputValue(),'saved');
  await page.setViewportSize({width:390,height:844});await button.click();await drawer.waitFor();const mobileBox=await drawer.boundingBox();assert(Math.round(mobileBox.width)<=390,JSON.stringify(mobileBox));await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});
  const result=await page.evaluate(()=>({requests:window.__test.requests,reads:window.__test.reads,recoveries:window.__test.recoveries,id:window.__test.entry.saved.packet.recovery.metadata.id}));
  assert.equal(result.recoveries,2);assert.equal(result.reads.length,2);assert.equal(result.id,entry.saved.packet.recovery.metadata.id);assert.deepEqual(result.requests,['/api/inventory-history/options']);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);assert.equal(networkCalls,0);
  const noChanges=fixture();noChanges.session.applied.commercial.operations=[];noChanges.session.applied.commercial.inventory.changedFinancialGT=[];
  await page.evaluate(tree=>window.__empty(tree),buildFinancialTree(noChanges));await drawer.waitFor();assert.match(await drawer.textContent(),/Sin modificaciones identificadas/);assert.equal(await drawer.locator('[data-tree-open]').count(),0);
  await drawer.getByRole('button',{name:'Ver todas las hojas',exact:true}).click();assert.equal(await drawer.locator('[data-tree-open]').count(),3);assert.deepEqual(network,[]);
 }finally{await browser.close();}
});
