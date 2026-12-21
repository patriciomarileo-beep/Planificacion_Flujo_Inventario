// SYNTHETIC NAVIGATION ONLY. No Next server or actual BigQuery/network access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
const root=process.cwd();
const require=createRequire(path.resolve(root,existsSync(path.resolve(root,'../forus-intelligence-dashboard/package.json'))?'../forus-intelligence-dashboard/package.json':'../../package.json'));
const {build}=require('esbuild'),{chromium}=require('playwright');
const target='components/menus/flujo-inventario-gtc/flujo-inventario-gtc.tsx';
const snippets={
 'planning-scenario-runtime-provider.tsx':`import{useState,useEffect}from'react';export const usePlanningScenarioRuntime=()=>{const[,refresh]=useState(0);useEffect(()=>{window.__test.refresh=()=>refresh(n=>n+1);},[]);return window.__test.runtime;};export const PlanningScenarioStatus=()=>null;`,
 'planning-data-cache-context.ts':`export const usePlanningDataCache=()=>window.__test.cache;`,
 'use-planning-cache.ts':`export const usePlanningCacheUpdates=()=>null;export const usePlanningRevision=()=>'stable';`,
 'use-planning-tbx.ts':`export const usePlanningTbx=()=>({bundle:null,loading:false,error:null,retry(){}});`,
 'use-planning-hybrid-inventory.ts':`export const usePlanningHybridInventory=(active,context)=>{window.__test.sourceCalls.push({active,context});return{};};`,
 'use-gtc-catalog.ts':`export const useGtcCatalog=active=>{window.__test.catalogCalls.push(active);return window.__test.live;};`,
 'planning-preload.ts':`export const preloadInventoryEntry=()=>{};export const preloadPlanningData=(brand)=>window.__test.preloads.push(brand);`,
 'brand-plan.tsx':`export const BrandPlanningPanel=()=>null;`,
 'segment-reconstruction-2026-panel.tsx':`export const SegmentReconstruction2026=({children})=>children;`,
 'flujo-inventario-gtc-detalle-financiero.tsx':`export const DetalleFinancieroFlujoInventario=()=>null;`,
 'flujo-inventario-gtc-historico.tsx':`export const HistoricoFlujoInventario=()=>null;`,
 'flujo-inventario-gtc-proyecciones.tsx':`export const ProyeccionesFlujoInventario=()=>null;`,
 'intermediate-planning-sheet.tsx':`export const IntermediatePlanningSheet=p=><div data-test-saved-sheet data-gender={p.scope.gender} data-type={p.scope.type} data-id={window.__test.entry.saved.packet.recovery.metadata.id}>Usual intermediate sheet</div>;`,
 'planning-hybrid-saved-entry.ts':`export const hybridSavedGeneralSheetProps=()=>({});export const hybridSavedRuntimeEntry=()=>{throw Error('Unexpected recovery rebuild');};export const hybridSavedGeneralRows=(_entry,rows)=>rows;`,
 'flujo-inventario-gtc-planificacion.tsx':`export const PlanificacionFlujoInventario=()=>null;`,
};
async function bundle(){return(await build({stdin:{contents:`import React from'react';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./${target}';window.__mount=()=>createRoot(document.getElementById('app')).render(<FlujoInventarioGtc/>);`,resolveDir:root,loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'isolated-directory',setup(api){
 api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
 api.onLoad({filter:/\.[cm]?[jt]sx?$/},args=>{const name=path.basename(args.path);if(snippets[name])return{contents:snippets[name],loader:args.path.endsWith('.tsx')?'tsx':'ts'};});
}}]})).outputFiles[0].text;}
function fixture(){
 const context={brand:'MARCA BETA',className:'VESTUARIO',year:2026},id='11111111-1111-4111-8111-111111111111';
 const women=['ALPARGATA','BALLERINA','BOTA','BOTIN','MOCASIN','SANDALIA','SLIP ON','SUECO','ZAPATILLA C/CANA','ZAPATILLA','ZAPATO'];
 const men=women.filter(t=>t!=='BALLERINA'),leaves=[...women.map(type=>({gender:'MUJER',type})),...men.map(type=>({gender:'HOMBRE',type}))];
 const manifest={context,appliedVersion:1,scenarioVersion:1};
 const row=(month,sales,gender,type)=>({ANIO:2026,MES:month,MARCA:'MARCA BETA',CLASE:'VESTUARIO',GENERO:gender,TIPO:type,VENTA_NETA:sales,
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
 return {session,viewInput:{catalog:{source:'bigquery',brand:'MARCA BETA',fetchedAt:'2026-12-17T12:00:00Z',combinations:leaves.map(l=>({...context,...l,collection:null,years:[2026]}))}},
  saved:{authorized:true,ready:true,editable:false,packet:{plan:{tables},recovery:{metadata:{id,updatedBy:'synthetic@forus.cl',updatedAt:'2026-12-17T12:54:38.000Z'}}}}};
}

test('global drawer filters and expands locally; failed recovery keeps the previous plan, selected recovery opens the existing tree and node navigation', {timeout:60000},async()=>{
  const script=await bundle(),browser=await chromium.launch({headless:true,channel:'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:1500,height:1100}}),network=[],errors=[];page.setDefaultTimeout(6000);
    await page.route('**/*',route=>{network.push(route.request().url());return route.abort();});page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<!doctype html><html><body><div id="app"></div></body></html>');
    await page.evaluate(entry=>{
      const origin={brand:'MARCA ALFA',className:'CALZADO',year:2026},context=entry.session.original.identity,key=c=>JSON.stringify([c.brand,c.className,c.year]);
      entry.binding={context:key(context),identity:{model:'hybrid',permissionScope:'synthetic-directory'},source:'saved-synthetic'};
      const current={session:{original:{identity:origin},applied:{version:1},draft:null}},saved=new Map(),selected=new Set(),requests=[];
      const item={...context,id:entry.saved.packet.recovery.metadata.id,author:'another-synthetic@forus.cl',savedAt:'2026-12-17T12:00:00Z',sheets:24,genders:2,types:21,state:'candidate',reasons:[]};
      const state={entry,current,item,requests,saved,selected,sourceCalls:[],preloads:[],catalogCalls:[],recoveries:0,readCalls:0,fail:true,pending:false};
      state.scrolls=[];Element.prototype.scrollIntoView=function(options){state.scrolls.push({id:this.id,options,treeOpen:!!document.querySelector('dialog[open][aria-labelledby] h2')?.textContent?.includes('Árbol Financiero')});};
      const registry={contextKey:key,pendingEditor:()=>state.pending?{}:null,saved:c=>saved.get(c)??null,savedSelected:c=>selected.has(c),
        read:()=>{state.readCalls++;return {rows:[]};},selectSaved:(c,v)=>{if(v)selected.add(c);else selected.delete(c);}};
      const runtime={selectedModel:'hybrid',enabled:true,editing:false,tbxEnabled:false,identity:{model:'hybrid',permissionScope:'synthetic-directory'},observedCache:{},hybridInventorySources:null,
        registry,active:{context:key(origin),entry:current},activateRecovered:e=>{runtime.active={context:key(context),entry:e};state.refresh?.();},setModel:()=>false,
        planClient:{state:()=>({error:'Synthetic recovery error',savedApplied:null}),contextKey:key,async recoverContext(target,id){state.recoveries++;if(state.fail)return null;if(target.brand!==context.brand||id!==item.id)throw Error('wrong selected plan');saved.set(key(target),entry);selected.add(key(target));return entry;}}};
      const options=[{...origin,rowCount:12,monthsWithMovements:12}],cache={identity:runtime.identity,fetch:async url=>{requests.push(url);if(url!=='/api/inventory-history/options')throw Error('Unexpected financial request');return Response.json({source:'bigquery',combinations:options});}};
      window.__test=Object.assign(state,{runtime,cache,live:{catalog:{source:'bigquery',brand:origin.brand,combinations:[{...origin,collection:null,gender:'MUJER',type:'BOTIN',years:[2026]}]},loading:false,error:null,retry(){}}});
      window.fetch=async url=>{requests.push(url);if(url!=='/api/flujo-inventario-gtc/hybrid-plans')throw Error('Unexpected network request');return Response.json({source:'bigquery',checkedAt:'2026-12-17T12:00:00Z',items:[item,{...item,brand:'MARCA GAMMA',className:'ACCESORIOS',year:2025,id:'other',state:'general-only',sheets:1,genders:0,types:0}]});};
      window.confirm=()=>true;
    },fixture());
    await page.addScriptTag({content:script});await page.evaluate(()=>window.__mount());
    await page.getByRole('button',{name:'Planificaciones guardadas',exact:true}).click();
    const drawer=page.getByRole('dialog',{name:'Planificaciones guardadas',exact:true});await drawer.getByRole('button',{name:'Ver árbol',exact:true}).waitFor();
    const initial=await page.evaluate(()=>window.__test.requests.length);
    await drawer.getByRole('searchbox').fill('beta vestuario');assert.equal(await drawer.locator('article').count(),1);
    await drawer.getByRole('combobox',{name:'Año planificado',exact:true}).selectOption('2025');assert.equal(await drawer.getByRole('button',{name:'Ver árbol',exact:true}).count(),0);
    await drawer.getByRole('combobox',{name:'Año planificado',exact:true}).selectOption('2026');
    await drawer.getByRole('button',{name:/MARCA BETA/}).click();assert.equal(await drawer.locator('article').count(),0);
    await drawer.getByRole('button',{name:/MARCA BETA/}).click();assert.equal(await page.evaluate(()=>window.__test.requests.length),initial);
    await page.evaluate(()=>{window.confirm=()=>false;});await drawer.getByRole('button',{name:'Ver árbol',exact:true}).click();assert.equal(await page.evaluate(()=>window.__test.recoveries),0);
    await page.evaluate(()=>{window.confirm=()=>true;});await drawer.getByRole('button',{name:'Ver árbol',exact:true}).click();await drawer.getByRole('alert').waitFor();
    assert.equal(await page.evaluate(()=>window.__test.runtime.active.entry===window.__test.current),true);
    await page.evaluate(()=>{window.__test.fail=false;});await drawer.getByRole('button',{name:'Ver árbol',exact:true}).click();
    const tree=page.getByRole('dialog',{name:'Árbol Financiero',exact:true});await tree.waitFor();
    await tree.getByRole('button',{name:'Abrir hoja de MUJER / BOTIN',exact:true}).click();
    const marker=page.locator('[data-test-saved-sheet]');await marker.waitFor();
    assert.equal(await marker.getAttribute('data-gender'),'"MUJER"');assert.equal(await marker.getAttribute('data-type'),'"BOTIN"');
    await page.waitForFunction(()=>window.__test.scrolls.length===1);
    assert.deepEqual(await page.evaluate(()=>window.__test.scrolls),[{id:'gtc-inventory-panel-planning',options:{block:'start'},treeOpen:false}]);
    assert.equal(await page.locator('[data-test-saved-sheet]').getAttribute('data-id'),fixture().saved.packet.recovery.metadata.id);
    const state=await page.evaluate(()=>({reads:window.__test.readCalls,recoveries:window.__test.recoveries,preloads:window.__test.preloads,live:window.__test.sourceCalls.filter(c=>c.active&&c.context.brand==='MARCA BETA')}));
    assert.equal(state.recoveries,2);assert.equal(state.reads,1);assert.equal(state.preloads.includes('MARCA BETA'),false);assert.deepEqual(state.live,[]);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  }finally{await browser.close();}
});

test('both recovered routes use the usual sheet: annual cards, business disclosure, details and display controls without live reads', {timeout:30000},async()=>{
  const mocks={
    'planning-scenario-runtime-provider.tsx':"export const usePlanningScenarioRuntime=()=>window.__runtime;",
    'planning-data-cache-context.ts':"export const usePlanningDataCache=()=>({isCurrent:()=>false});",
    'use-observed-inventory-planning.ts':"export const useObservedInventoryPlanning=scope=>{if(scope.year)window.__live.push('inventory');return {active:false,snapshot:null,loading:false,error:null};};",
    'use-gtc-history.ts':"export const useGtcHistory=(scope,active)=>{if(active)window.__live.push('history');return {data:null,loading:false,error:null};};",
    'use-intermediate-commercial.ts':"export const useIntermediateCommercial=scope=>{if(scope.year)window.__live.push('commercial');return {source:null,distribution:null,loading:false,error:null};};",
    'use-intermediate-businesses.ts':"export const useIntermediateBusinesses=(scope,s,c,active)=>{if(active)window.__live.push('business');return {matrix:null,loading:false,error:null};};",
    'use-inventory-budget.ts':"export const useInventoryBudget=active=>{if(active)window.__live.push('budget');return {budget:null,loading:false,error:null};};",
    'observed-inventory-planning.ts':"export const observedPlanningHistory=()=>null;",
    'intermediate-base-planning.ts':"export const baseReceiptAnchor=()=>null;",
    'intermediate-receipt-presentation.ts':"export const jointProjectedReceipts=()=>null;",
    'intermediate-inventory-target.ts':"export const intermediateInventoryTargets=()=>null;",
    'intermediate-commercial-distribution.ts':"export const selectedCommercialCoverage=()=>null;",
    'planning-month-provenance.ts':"export const intermediateMonthProvenance=()=>new Map();export const generalMonthProvenance=()=>new Map();",
    'planning-financial-summary-source.ts':"export const intermediateSummary=()=>window.__summary;export const generalSummary=()=>window.__summary;",
    'use-sales-business-details.ts':"export const useSalesBusinessDetails=active=>{if(active)window.__live.push('general-business');return {rows:[],costs:[],loading:false,error:null};};",
    'general-historical-ratios.ts':"export const generalHistoricalRatios=()=>null;",
    'general-accounting-margin-row.ts':"export const generalAccountingMarginRow=()=>null;",
  };
  const script=(await build({stdin:{contents:
    "import React from'react';import{createRoot}from'react-dom/client';import{IntermediatePlanningSheet}from'./components/menus/flujo-inventario-gtc/compartido/intermediate-planning-sheet';import{PlanificacionFlujoInventario}from'./components/menus/flujo-inventario-gtc/planificacion/flujo-inventario-gtc-planificacion';import{hybridSavedGeneralSheetProps}from'./components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-entry';import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';import{planningRuntimeEntryReadable,planningRuntimeEntryCurrent,planningRuntimeContextKey,readOnlyPlanningRows}from'./components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime';window.__props=hybridSavedGeneralSheetProps;window.__readonly=readOnlyPlanningRows;window.__readable=planningRuntimeEntryReadable;window.__current=planningRuntimeEntryCurrent;window.__key=planningRuntimeContextKey;window.__mount=()=>createRoot(document.getElementById('app')).render(<PlanningDisplayProvider>{window.__generalProps?<PlanificacionFlujoInventario {...window.__generalProps}/>:<IntermediatePlanningSheet scope={window.__scope} cache={{}}/>}</PlanningDisplayProvider>);",
    resolveDir:root,loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'saved-usual-presentation',setup(api){
    api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
    api.onResolve({filter:/^original-module:/},args=>({path:args.path.slice(16),namespace:'original-module'}));
    api.onLoad({filter:/.*/,namespace:'original-module'},args=>({contents:readFileSync(args.path,'utf8'),loader:args.path.endsWith('.tsx')?'tsx':'ts',resolveDir:path.dirname(args.path)}));
    api.onLoad({filter:/\.[jt]sx?$/},args=>mocks[path.basename(args.path)]?{contents:'export * from '+JSON.stringify('original-module:'+args.path)+';'+mocks[path.basename(args.path)],loader:'ts',resolveDir:path.dirname(args.path)}:undefined);
  }}]})).outputFiles[0].text;
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  try{
    const outputs=[];
    for(const liveAuthorized of [false,true]){
      const page=await browser.newPage({viewport:{width:1600,height:1100}}),network=[],errors=[];page.setDefaultTimeout(5000);
      await page.route('**/*',route=>{network.push(route.request().url());return route.abort();});page.on('pageerror',e=>errors.push(e.message));
      await page.setContent('<!doctype html><html><body><div id="app"></div></body></html>');
      await page.evaluate(liveAuthorized=>{
        // Synthetic presentation fixture only. All financial calculations and live readers are stubbed.
        const scope={brand:'ROCKFORD',className:'CALZADO',year:2026,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'};
        const technical='SYNTHETIC_TECHNICAL_PROVENANCE '+JSON.stringify({revision:'synthetic',id:'synthetic-internal-id',explanation:'technical '.repeat(40)});
        const rows=[['sales','Venta neta','money'],['cost','Salidas a costo','money'],['margin','Margen comercial','margin'],['closing','Stock final','money'],['variation','Variación vs. referencia','percent'],['coverage-days','Días Cobertura','days'],['gmroi','GMROI comercial','ratio']].map(([id,label,unit])=>{
          const cells=Array.from({length:12},(_,i)=>({kind:'value',unit,value:id==='sales'?(i===0?897:i===11?300:0):id==='closing'?(i===11?141:160):id==='coverage-days'&&i===0?null:2.18,provenance:technical,warning:technical,tooltipExplanation:technical}));
          return {id,label,unit:'MM CLP',kind:'calculated',cells,semester:{rule:id==='sales'?'sum':'closing',values:cells.map((c,i)=>({month:i+1,value:c.value}))},
            ...(['sales','cost','margin'].includes(id)?{breakdown:[{id:id+'-retail',label:'RETAIL',cells,semester:{rule:'sum',values:cells.map((c,i)=>({month:i+1,value:c.value}))},business:{originalName:'RETAIL'}}]}:{})};
        });
        const identity={model:'hybrid',permissionScope:'synthetic-presentation'};
        const entry={key:'saved-synthetic',binding:{identity},session:{original:{identity:{brand:scope.brand,className:scope.className,year:scope.year},version:0,inventory:{},indicators:{}},applied:{version:1,financial:null}},
          saved:{authorized:true,ready:true,editable:false,packet:{recovery:{metadata:{id:'synthetic-save-id'}}}},
          viewInput:{finance:{active:true,loading:false,error:null,snapshot:{revision:'synthetic',sources:{},study:{reconstruction:{status:'pending',controls:[]},input:{composition:{groups:[]}},coverage:{sourceAuditedZeros:0},technical:{months:[]}}}},commercial:{distribution:{months:[]},loading:false,error:null},business:{matrix:null,loading:false,error:null},replenishment:null,coverageHorizon:null},adapter:{types:()=>[]}};
        window.__scope=scope;window.__rows=rows;window.__before=JSON.stringify(rows);window.__live=[];
        window.__summary={context:scope,period:{year:2026},level:'type',state:'ready',indicators:[['sales','Venta anual',1197],['closing','Stock final',141]].map(([id,title,value])=>({id,title,value,state:'available',unit:'MM CLP',warnings:[],provenance:['Synthetic captured value'],revision:'synthetic'}))};
        window.__runtime={enabled:true,editing:false,identity,hybridInventorySources:{authorized:()=>liveAuthorized},registry:{read:()=>({rows}),existingEditor:()=>{throw Error('Read-only sheet attempted editing');}},active:{entry}};
      },liveAuthorized);
      await page.addScriptTag({content:script});
      await page.evaluate(()=>{window.__runtime.active.context=window.__key(window.__scope,window.__runtime.identity);window.__mount();});
      const toggle=page.getByRole('checkbox',{name:'Mostrar tooltips',exact:true});await toggle.waitFor();
      assert.equal(await toggle.isChecked(),false);assert.equal(await page.locator('[data-financial-summary]').count(),1);
      assert.equal(await page.locator('[data-summary-indicator="sales"]').getAttribute('data-summary-value'),'1197');
      const disclosure=page.getByRole('button',{name:'Por negocio',exact:true}).first();
      assert.equal(await disclosure.getAttribute('aria-expanded'),'false');await disclosure.click();assert.equal(await disclosure.getAttribute('aria-expanded'),'true');
      assert.equal(await page.locator('table tbody').getByText('RETAIL',{exact:true}).count(),1);await disclosure.click();assert.equal(await page.locator('table tbody').getByText('RETAIL',{exact:true}).count(),0);
      const sales=page.locator('tr[data-financial-concept="sales"] td'),closing=page.locator('tr[data-financial-concept="closing"] td');
      assert.equal((await sales.nth(12).innerText()).trim(),'300');assert.equal((await sales.last().innerText()).trim(),'1.197');assert.equal((await closing.nth(12).innerText()).trim(),'141');
      for(const id of ['variation','coverage-days','gmroi'])assert.doesNotMatch(await page.locator('tr[data-financial-concept="'+id+'"]').innerText(),/SYNTHETIC_TECHNICAL|synthetic-internal-id/);
      const cell=page.locator('tr[data-financial-concept="coverage-days"] td').first();assert.match(await cell.innerText(),/Pendiente/);
      await toggle.check();await cell.focus();await page.getByRole('tooltip').waitFor();assert.match(await page.getByRole('tooltip').innerText(),/synthetic-internal-id/);await toggle.uncheck();
      await page.getByRole('button',{name:'2 decimales',exact:true}).click();assert.equal((await sales.last().innerText()).trim(),'1.197,00');
      assert.equal(await page.locator('[data-planning-details]').count(),1);assert.equal(await page.getByText('Opciones avanzadas de planificación',{exact:true}).count(),1);
      assert.equal(await page.locator('input:not([type="checkbox"]),[contenteditable="true"],[data-scenario-editor]').count(),0);
      assert.equal(await page.evaluate(()=>JSON.stringify(window.__rows)===window.__before),true);
      assert.deepEqual(await page.evaluate(()=>window.__live),[]);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
      const access=await page.evaluate(()=>{const r=window.__runtime,e=r.active.entry;return {view:window.__readable(e,r.identity,false),edit:window.__current(e),other:window.__readable(e,{...r.identity,permissionScope:'other'},true),revoked:window.__readable({...e,saved:{...e.saved,authorized:false}},r.identity,true)};});
      assert.deepEqual(access,{view:true,edit:false,other:false,revoked:false});
      outputs.push(await page.locator('[data-planning-intermediate]').innerText());await page.close();
    }
    assert.equal(outputs[0],outputs[1]);
    const general=await browser.newPage({viewport:{width:1600,height:1100}}),generalErrors=[],generalNetwork=[];
    general.on('pageerror',e=>generalErrors.push(e.message));await general.route('**/*',route=>{generalNetwork.push(route.request().url());return route.abort();});
    await general.setContent('<div id="app"></div>');
    await general.evaluate(()=>{
      const context={brand:'MARCA SINTETICA',className:'CALZADO',year:2026,revisions:{toolbox:'saved'}},identity={model:'hybrid',permissionScope:'synthetic-general'};
      const months=Array.from({length:12},(_,i)=>({year:2026,month:i+1,sales:i===0?6113:i===11?300:0,cost:10,margin:50,receipts:null,adjustments:null,opening:100,closing:141,
        readOnly:false,phase:'projection',salesOrigin:'Captured synthetic value',receiptsOrigin:'Unknown captured receipts',missing:[]}));
      const lines=[{id:'retail',label:'RETAIL',originalName:'RETAIL',mapped:false,months:months.map(p=>({month:p.month,value:{sales:p.sales,cost:p.cost,margin:p.margin,partial:false}}))}];
      const scopes=[{id:'general',lines}],state={identity:{key:'synthetic'},version:1,inventory:{general:months},businessDistribution:{scopes,originals:{scopes},originalMatrix:{months:[]},checks:[]}};
      const entry={key:'saved-synthetic',binding:{identity},session:{original:{identity:context,originals:{totals:null},inventory:{source:{history:[],generalContext:{salesReferences:{},receiptReferences:{}}}},indicators:{source:{accounting:null}}},applied:{version:1,financial:{scenario:state},commercial:state}},
        saved:{authorized:true,ready:true,editable:false,packet:{recovery:{general:{months},metadata:{id:'synthetic'}}}},general:null};
      window.__live=[];window.__generalEntry=entry;window.__before=JSON.stringify(months);
      window.__summary={context:{...context,collection:'__GTC_ALL__',gender:'__GTC_ALL__',type:'__GTC_ALL__'},period:{year:2026},level:'general',state:'ready',indicators:[{id:'sales',title:'Venta anual',value:6413,state:'available',unit:'MM CLP',warnings:[],provenance:[],revision:'saved'}]};
      window.__runtime={enabled:true,editing:false,selectedModel:'hybrid',identity,hybridInventorySources:{authorized:()=>false},active:{entry},registry:{rememberGeneral(e,rows,summary){return e.general={rows:window.__readonly(rows),summary};}}};
    });
    await general.addScriptTag({content:script});
    await general.evaluate(()=>{const e=window.__generalEntry;window.__runtime.active.context=window.__key(e.session.original.identity,window.__runtime.identity);window.__generalProps=window.__props(e);window.__mount();});
    const expand=general.getByRole('button',{name:'Desplegar detalle de Venta neta proyectada por NEGOCIO_DETALLE',exact:true});
    await expand.waitFor();assert.equal(await expand.getAttribute('aria-expanded'),'false');await expand.click();assert.equal(await expand.getAttribute('aria-expanded'),'true');
    assert.equal(await general.locator('[data-business-detail="RETAIL"]').count(),1);await expand.click();assert.equal(await general.locator('[data-business-detail="RETAIL"]').count(),0);
    assert.equal(await general.locator('[data-summary-indicator="sales"]').getAttribute('data-summary-value'),'6413');
    assert.equal((await general.locator('tr[data-financial-concept="sales"] td').last().innerText()).trim(),'6.413');
    assert.match(await general.locator('tr[data-financial-concept="receipts"]').innerText(),/Pendiente/);
    assert.equal(await general.locator('input:not([type="checkbox"]),[contenteditable="true"],[data-scenario-editor]').count(),0);
    assert.equal(await general.evaluate(()=>JSON.stringify(window.__generalEntry.saved.packet.recovery.general.months)===window.__before),true);
    assert.deepEqual(await general.evaluate(()=>window.__live),[]);assert.deepEqual(generalErrors,[]);assert.deepEqual(generalNetwork,[]);await general.close();
  }finally{await browser.close();}
});

test('context recovery reuses the actual controller, checks the selected ID, preserves previous state on failure and never needs a live entry', {timeout:30000},async()=>{
  const script=(await build({stdin:{contents:`import{createHybridPlanClient}from'./components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client';window.makeController=createHybridPlanClient;`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'browser',plugins:[{name:'codec-boundary-only',setup(api){
    api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default {};',loader:'js'}));
    api.onLoad({filter:/hybrid-plan-browser\.ts$/},()=>({contents:`export const HYBRID_BROWSER_MEDIA='synthetic',HYBRID_BROWSER_PROTOCOL='checkpoint-gzip-v1';export const decodeHybridBrowserRecovery=async()=>window.__packet;`,loader:'js'}));
    api.onLoad({filter:/annual-plan-confirmation\.ts$/},()=>({contents:'export const confirmedAnnualPlan=value=>value;',loader:'js'}));
  }}]})).outputFiles[0].text;
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  try{
    const page=await browser.newPage();await page.route('**/*',route=>route.abort());await page.addScriptTag({content:script});
    const result=await page.evaluate(async()=>{
      const target={brand:'MARCA SINTETICA',className:'ACCESORIOS',year:2026},id='11111111-1111-4111-8111-111111111111';
      let held=null,installed=0,selected=null,failed=true;const requests=[];
      const previous={session:{applied:{version:3},original:{identity:{brand:'OTRA MARCA'}}}},before=JSON.stringify(previous);
      window.__packet={checkpoint:{original:{identity:target},applied:{version:1}},packet:{recovery:{metadata:{id},general:{id,...target}},plan:{tables:{general:[{DETALLE_JSON:JSON.stringify({hybrid:{manifest:{archive:{sha256:'a',compressedSha256:'b'}}}})}]}}}};
      const registry={contextKey:c=>JSON.stringify([c.brand,c.className,c.year]),saved:()=>held,pendingEditor:()=>null,
        async installSaved(checkpoint,packet,accept){if(!accept())throw Error('guard');installed++;return held={session:checkpoint,saved:{packet}};},selectSaved:(key,value)=>{selected=value?key:null;}};
      const client=window.makeController(registry,async(url,init)=>{requests.push({url,init});return failed?Response.json({error:'synthetic error'},{status:409}):Response.json({});});
      const rejected=await client.recoverContext(target,id);failed=false;
      const mismatch=await client.recoverContext(target,'22222222-2222-4222-8222-222222222222');
      const success=await client.recoverContext(target,id,()=>JSON.stringify(previous)===before);
      return {rejected,mismatch,success:!!success,installed,selected,requests,previousIntact:JSON.stringify(previous)===before};
    });
    assert.equal(result.rejected,null);assert.equal(result.mismatch,null);assert.equal(result.success,true);assert.equal(result.installed,1);assert.equal(result.previousIntact,true);
    assert.equal(result.requests.length,3);for(const r of result.requests){const url=new URL(r.url,'https://local.test');assert.equal(url.searchParams.get('intent'),'browse');assert.equal(url.searchParams.get('brand'),'MARCA SINTETICA');assert.notEqual(r.init.method,'POST');}
  }finally{await browser.close();}
});
