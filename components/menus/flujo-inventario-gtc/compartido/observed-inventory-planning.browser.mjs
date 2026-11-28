import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4])throw Error('Usage: node observed-inventory-planning.browser.mjs <current-reader.json> <legacy-replay.json> <before-change-source-folder> [capture-folder]');
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const data=JSON.parse(readFileSync(process.argv[2],'utf8')),actual=JSON.parse(readFileSync(process.argv[3],'utf8'));
assert.equal(data.source,'bigquery');assert.equal(data.kind,'reconstruction-2026');assert.deepEqual(data.errors,{});
const project=process.cwd(),auxiliary=createRequire(resolve(project,'../forus-intelligence-dashboard/package.json'));
const {build}=auxiliary('esbuild'),{chromium}=auxiliary('playwright');
const legacy=readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/commercial-distribution.real.browser.mjs'),'utf8');
const fixtureCode=legacy.slice(legacy.indexOf('const versions='),legacy.indexOf('const browser=await chromium.launch'));
const getLegacy=new Function('actual',fixtureCode+'\nreturn {responseFor,controlledResponseFor};')(actual);
const combos=new Map();for(const r of data.commercial){const k=JSON.stringify([r.collection,r.gender,r.type]);if(!combos.has(k))combos.set(k,{brand:data.brand,className:data.className,collection:r.collection,gender:r.gender,type:r.type,years:[]});combos.get(k).years.push(r.year);}
const entry="import React from 'react';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./components/menus/flujo-inventario-gtc/flujo-inventario-gtc';import{IntermediatePlanningSheet}from'./components/menus/flujo-inventario-gtc/compartido/intermediate-planning-sheet';import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';createRoot(document.getElementById('app')).render(location.search.includes('keds')?<PlanningDisplayProvider><IntermediatePlanningSheet scope={{brand:'KEDS',className:'CALZADO',year:2026,collection:'__GTC_ALL__',gender:JSON.stringify('MUJER'),type:'__GTC_ALL__'}} navigation={null} navigationAdvanced={null} cache={new Map()}/></PlanningDisplayProvider>:<FlujoInventarioGtc/>);";
const bundles={};for(const baseline of [true,false]){
const result=await build({stdin:{contents:entry,loader:'jsx',resolveDir:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'isolated-fixture',setup(api){
api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
if(baseline)api.onLoad({filter:/\.[cm]?[jt]sx?$/},args=>{if(!args.path.startsWith(project))return;const rel=args.path.slice(project.length+1).replaceAll('\\','/');const saved=process.argv[4]&&join(process.argv[4],rel);if(saved&&existsSync(saved))return{contents:readFileSync(saved,'utf8'),loader:rel.endsWith('.tsx')?'tsx':'ts',resolveDir:dirname(args.path)};if(!process.argv[4]&&/(flujo-inventario-gtc|monthly-planning-grid)\.tsx$/.test(rel))return{contents:execFileSync('git',['show','HEAD:'+rel],{cwd:project,encoding:'utf8'}),loader:'tsx',resolveDir:dirname(args.path)};});
}}]});bundles[baseline?'baseline':'after']=result.outputFiles[0].text;}
const css=['app/(compartido)/globals.css','components/menus/flujo-inventario-gtc/compartido/flujo-inventario-gtc.module.css'].map(p=>readFileSync(resolve(project,p),'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px;margin:0;background:#f3f4f6">Prueba de integración · Extracción verificada del 20-11-2026 · No es una consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const tests=[];const all='__GTC_ALL__';
const joint=JSON.parse(readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/observed-inventory-study.fixture.json'),'utf8')).h42d;

const {parseGtcHistoryFilters,buildGtcHistoryMonths,gtcHistoryTotals}=await import('./gtc-history-model.ts');
function historyFixtureFor(u){
 const filters=parseGtcHistoryFilters(u.searchParams);assert.ok(filters);
 const match=(value,encoded)=>encoded===all||JSON.stringify(value)===encoded;
 const found=data.commercial.filter(r=>filters.brand===data.brand&&filters.className===data.className&&r.year===filters.year
  &&match(r.collection,filters.collection)&&match(r.gender,filters.gender)&&match(r.type,filters.type));
 const raw=[];for(let month=1;month<=12;month++){const rs=found.filter(r=>r.month===month);if(!rs.length)continue;
 raw.push({year:filters.year,month,records:rs.reduce((n,r)=>n+r.records,0),sales:rs.reduce((n,r)=>n+(r.sales??0),0)*1e6,
 cost:rs.reduce((n,r)=>n+(r.cost??0),0)*1e6,units:rs.reduce((n,r)=>n+(r.units??0),0),
 invalidSales:rs.reduce((n,r)=>n+r.invalidSales,0),invalidCost:rs.reduce((n,r)=>n+r.invalidCost,0),invalidUnits:rs.reduce((n,r)=>n+r.invalidUnits,0)});}
 const rows=buildGtcHistoryMonths(filters,raw);
 return{source:'bigquery',table:data.sources.commercial.table,filters,rows,totals:gtcHistoryTotals(rows),
 monthsWithRecords:rows.filter(r=>r.present).map(r=>r.month),monthsWithoutRecords:rows.filter(r=>!r.present).map(r=>r.month),
 sourceModifiedAt:data.sources.commercial.version,snapshotTime:data.fetchedAt,fetchedAt:data.fetchedAt,expiresAt:'2099-01-01T00:00:00Z',
 estimatedBytes:0,billedBytes:0,warnings:['Frozen historical commercial fixture; no live query']};
}
async function setup(baseline,touch=false,mode="ok"){
 const ctx=await browser.newContext({viewport:{width:touch?390:1500,height:1050},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,locale:'es-CL',timezoneId:'America/Santiago'}),calls=[],errors=[];
 await ctx.addInitScript(at=>{const D=Date;window.Date=class extends D{constructor(...a){super(...(a.length?a:[at]));}static now(){return new D(at).valueOf();}};},data.fetchedAt);
 await ctx.route('**/api/**',async route=>{const request=route.request(),u=new URL(request.url());calls.push({url:request.url(),method:request.method()});if(request.method()!=='GET')return route.fulfill({status:405,body:'Writes forbidden'});
 try{let body;
 if(u.searchParams.get('detalle')==='inventario-observado-2026'){if(mode==='budget')return route.fulfill({status:413,contentType:'application/json',body:JSON.stringify({error:'Lectura conjunta supera el límite de 100 MB. No se usó un fixture ni un corte antiguo.'})});body=structuredClone(joint);if(mode==='foreign')body.brand='OTHER';}
 else if(u.searchParams.get('detalle')==='reconstruccion-2026')body=data;
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&!u.searchParams.has('detalle')){if(u.searchParams.get('tipo')===JSON.stringify('BOTIN'))await new Promise(r=>setTimeout(r,180));body=historyFixtureFor(u);}
 else if(u.pathname==='/api/flujo-inventario-gtc/options')body={source:'bigquery',brand:data.brand,years:[2024,2025,2026],fetchedAt:data.fetchedAt,expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,combinations:[...combos.values()]};
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'&&u.searchParams.get('anio')==='2024')body=getLegacy.controlledResponseFor(request.url());
 else body=getLegacy.responseFor(request.url());
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 }catch(e){errors.push(String(e));await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:String(e)})});}});
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text());});
 await page.goto(origin+'/'+(baseline?'?baseline=1':''));await page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await page.getByRole('heading',{name:'Planificación financiera estimada — 2026',exact:true}).waitFor();await page.waitForTimeout(500);
 return{ctx,page,calls,errors};
}

const output=process.argv[5]??dirname(process.argv[2]);
const reports=[];
const bar=page=>page.getByRole('navigation',{name:'Niveles de planificación'});
const table=page=>page.locator('table.planTable:visible').first();
const cells=(page,label)=>table(page).locator('tbody > tr').filter({has:page.locator('th',{hasText:label})}).first().locator('td:not([data-semester]):not([data-annual])');
async function shot(page,name){await page.screenshot({path:join(output,name+'.png'),fullPage:true});}
async function choose(page,name,value,change=false){
 const pending=bar(page).getByRole('button',{name,exact:true});
 await bar(page).getByRole('button',{name:(change||!await pending.count()?'Cambiar ':'')+name,exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Seleccionar '+name});
 if(value!==undefined)await dialog.getByRole('combobox').selectOption(JSON.stringify(value));
 await dialog.getByRole('button',{name:'Aceptar',exact:true}).click();
 await page.waitForTimeout(100);
}
async function legacyOption(page,label,value){
 const select=page.getByLabel(label,{exact:true});
 await select.evaluate(el=>{for(let p=el.parentElement;p;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true;});
 await select.selectOption(value);
}
async function oldSelect(page,year,collection,gender,type){
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption(String(year));
 for(const [label,value]of [['Colección',all],['Género',all],['Tipo',all],['Colección',JSON.stringify(collection)],['Género',JSON.stringify(gender)],['Tipo',JSON.stringify(type)]]){
  await legacyOption(page,label,value);
 }
 await page.waitForTimeout(450);
}
async function snapshot(page){return table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelector('th')&&!r.classList.contains('planHistoryRow')).map(r=>({
 label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>({input:c.querySelector('input')?.value,disabled:c.querySelector('input')?.disabled,raw:c.dataset.planningValue,text:c.textContent,aria:c.getAttribute('aria-label')}))}))); }
async function advanced(page){
 for(const selector of ['[data-planning-advanced]','[data-general-planning-advanced]','[data-collection-planning-advanced]']){
  const d=page.locator(selector+':visible').first();if(await d.count()&&!await d.evaluate(e=>e.open))await d.locator(':scope>summary').click();
 }
}
const before=await setup(true),after=await setup(false);
const intermediate=page=>page.locator('[data-planning-intermediate]');
const value=async(page,label,month)=>Number(await intermediate(page).locator('tbody>tr').filter({has:page.locator('th',{hasText:label})}).first().locator('td:not([data-semester]):not([data-annual])').nth(month-1).getAttribute('data-planning-value'));
const jointCalls=worker=>worker.calls.filter(c=>new URL(c.url).searchParams.get('detalle')==='inventario-observado-2026').length;
const matches=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
try{
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General 2026 exact numeric/provenance parity with unchanged baseline');
 const general=await snapshot(after.page);
 await choose(after.page,'Género','MUJER');
 await after.page.locator('[data-inventory-provisional="true"]').waitFor();
 assert.equal(await after.page.locator('table.planTable').count(),1);
 assert.equal(await intermediate(after.page).locator('tbody>tr').filter({has:after.page.locator('th')}).count(),13);
 assert.match(await intermediate(after.page).innerText(),/Simulación provisional de inventario/);
 assert.equal(await intermediate(after.page).locator('table input').count(),0);
 assert.ok(Math.abs(await value(after.page,'Stock inicial',1)-1703.957196)<1e-6);
 matches(await value(after.page,'Stock final',9),1555.854708541);
 assert.equal(await intermediate(after.page).locator('button',{hasText:'Por negocio'}).count(),3);
 const observedExpected=data.commercial.filter(r=>r.year===2026&&r.month===1&&r.gender==='MUJER').reduce((n,r)=>n+r.sales,0);
 matches(await value(after.page,'Venta neta observada',1),observedExpected);
 await shot(after.page,'h42d-mujer-desktop');
 await choose(after.page,'Tipo','BOTIN');await after.page.locator('[data-inventory-provisional="true"]').waitFor();
 matches(await value(after.page,'Stock inicial',9),504.484008976);
 matches(await value(after.page,'Ingresos previstos',9),121.588642180);
 matches(await value(after.page,'Ajustes previstos',9),54.677214880);
 matches(await value(after.page,'Salidas a costo',9),63.639978332);
 matches(await value(after.page,'Stock final',9),617.109887704);
 assert.equal(await intermediate(after.page).locator('td[data-availability="provisional"]').count()>0,true);
 await shot(after.page,'h42d-botin-desktop');reports.push('MUJER and BOTIN use one shared full-parent solution, exact frozen regression values');
 const botin=await snapshot(after.page);
 await choose(after.page,'Tipo','BOTA',true);await after.page.waitForTimeout(150);
 matches(await value(after.page,'Stock inicial',9),2.412933715);
 matches(await value(after.page,'Ingresos previstos',9),3.043813082);
 matches(await value(after.page,'Ajustes previstos',9),1.368772765);
 matches(await value(after.page,'Salidas a costo',9),6.825519562);
 matches(await value(after.page,'Stock final',9),0);
 const values=await intermediate(after.page).locator('td[data-planning-value]').evaluateAll(es=>es.filter(e=>e.closest('tr').querySelector('th')?.textContent.startsWith('Stock')).map(e=>Number(e.dataset.planningValue)));
 assert.ok(values.every(v=>v>=0));
 await shot(after.page,'h42d-bota-desktop');
 await after.page.setViewportSize({width:390,height:844});await shot(after.page,'h42d-bota-mobile');
 assert.ok(await bar(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
 await after.page.setViewportSize({width:1500,height:1050});reports.push('BOTA nonnegative, read-only, desktop and mobile retain the same sheet');
 await choose(after.page,'Tipo','BOTIN',true);await after.page.waitForTimeout(100);assert.deepEqual(await snapshot(after.page),botin);
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();await after.page.waitForTimeout(100);
 const parentScope=JSON.parse(await intermediate(after.page).getAttribute('data-commercial-scope'));assert.equal(parentScope.type,all);assert.equal(parentScope.collection,all);
 assert.equal(await bar(after.page).getByRole('button',{name:'BOTIN',exact:true}).isVisible(),true);
 await bar(after.page).getByRole('button',{name:'BOTIN',exact:true}).click();await after.page.waitForTimeout(100);assert.deepEqual(await snapshot(after.page),botin);
 assert.equal(jointCalls(after),1,'Navigation reuses one parent request');
 assert.equal(after.calls.filter(c=>new URL(c.url).pathname==='/api/flujo-inventario-gtc/history'&&!new URL(c.url).searchParams.has('detalle')).length,0,'Commercial values use the same source package');
 reports.push('Back/forward preserves route; active scope has no collection filter; one read for MUJER/BOTIN/BOTA');
 await choose(after.page,'Colección','INVIERNO-2026');await after.page.waitForTimeout(600);
 await oldSelect(before.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('Collection 2026 numeric and provenance parity');
 const stable=await snapshot(after.page),receipt=cells(after.page,'Ingresos previstos').nth(9).locator('input');await receipt.fill('10');await receipt.blur();await after.page.waitForTimeout(100);const edited=await snapshot(after.page);
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();await after.page.waitForTimeout(100);
 await bar(after.page).getByRole('button',{name:'INVIERNO-2026',exact:true}).click();await after.page.waitForTimeout(150);
 assert.deepEqual(await snapshot(after.page),edited);
 await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();await after.page.waitForTimeout(100);assert.deepEqual(await snapshot(after.page),stable);
 reports.push('Existing collection edit survives intermediate navigation, restore unchanged');
 await bar(after.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await after.page.waitForTimeout(100);assert.deepEqual(await snapshot(after.page),general);
 for(const worker of [before,after]){await legacyOption(worker.page,'Colección',all);await legacyOption(worker.page,'Género',all);await legacyOption(worker.page,'Tipo',all);await worker.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await legacyOption(worker.page,'Colección',JSON.stringify('INVIERNO-2027'));await worker.page.waitForTimeout(650);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));assert.equal(await after.page.locator('[data-inventory-provisional]').count(),0);reports.push('2027 collection exact table/provenance parity, no joint 2026 model');
 // Failure paths must remain useful without presenting the frozen model as current.
 for(const mode of ['budget','foreign']){const w=await setup(false,false,mode);await choose(w.page,'Género','MUJER');await w.page.waitForTimeout(600);assert.equal(await w.page.locator('[data-inventory-provisional="true"]').count(),0);assert.equal(await intermediate(w.page).locator('td[data-availability="provisional"]').count(),0);assert.ok(await intermediate(w.page).locator('td[data-availability="observed"]').count()>0);assert.match(await intermediate(w.page).innerText(),mode==='budget'?/100 MB/:/contexto|selección|identidad|compatible/);assert.equal(await w.page.locator('table.planTable').count(),1);await w.ctx.close();}
 reports.push('Budget denial and foreign source context show availability honestly and keep observed commercial history');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 console.log(JSON.stringify({passed:reports.length,reports,screenshots:output,jointReads:jointCalls(after),source:'TEST ONLY: verified 20-11-2026 extraction; no live BigQuery queries'},null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
