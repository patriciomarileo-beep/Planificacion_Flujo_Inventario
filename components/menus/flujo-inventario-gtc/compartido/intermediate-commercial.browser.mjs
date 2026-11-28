import { pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4]||!process.argv[6]||!process.argv[7])throw Error('Usage: node intermediate-commercial.browser.mjs <reader.json> <replay.json> <before-folder> <output-folder> <monthly-commercial.fixture.json> <joint-capture.json>');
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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">H4.3A.2 · Capturas verificadas del 24-11-2026 · Distribución comercial estimada · No es una consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const tests=[];const all='__GTC_ALL__';
const joint=JSON.parse(readFileSync(process.argv[7],'utf8')).snapshot;
const monthly=JSON.parse(readFileSync(process.argv[6],'utf8'));const toolboxVersion=JSON.parse(monthly.totals.cacheVersion).toolbox;

const {parseGtcHistoryFilters,buildGtcHistoryMonths,gtcHistoryTotals}=await import(pathToFileURL(resolve(project,'components/menus/flujo-inventario-gtc/compartido/gtc-history-model.ts')).href);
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
 await ctx.addInitScript(at=>{const D=Date;window.Date=class extends D{constructor(...a){super(...(a.length?a:[at]));}static now(){return new D(at).valueOf();}};},joint.checkedAt);
 await ctx.route('**/api/**',async route=>{const request=route.request(),u=new URL(request.url());calls.push({url:request.url(),method:request.method()});if(request.method()!=='GET')return route.fulfill({status:405,body:'Writes forbidden'});
 try{let body;
 if(u.pathname==='/api/flujo-inventario-sales'&&u.searchParams.get('anio')==='2026'){body=structuredClone(u.searchParams.get('detalle')==='negocio'?monthly.detail:monthly.totals);if(!u.searchParams.has('politica'))delete body.selectionPolicy;if(mode==='badDetail'&&u.searchParams.get('detalle')==='negocio')body.scenarios.find(s=>s.scenario==='2026E').businessDetails[0].months[9].sales+=1;}
 else if(u.searchParams.get('detalle')==='inventario-observado-2026')body=structuredClone(joint);
 else if(u.searchParams.get('detalle')==='reconstruccion-2026')body=data;
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&!u.searchParams.has('detalle')){if(u.searchParams.get('tipo')===JSON.stringify('BOTIN'))await new Promise(r=>setTimeout(r,180));body=historyFixtureFor(u);}
 else if(u.pathname==='/api/flujo-inventario-gtc/options')body={source:'bigquery',brand:data.brand,years:[2024,2025,2026],fetchedAt:data.fetchedAt,expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,combinations:[...combos.values()]};
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'&&u.searchParams.get('anio')==='2024')body=getLegacy.controlledResponseFor(request.url());
 else body=getLegacy.responseFor(request.url());
 if(u.pathname==='/api/inventory-annual-plan'&&u.searchParams.get('anio')==='2026'&&mode!=='saved')body.plan=null;
 if(mode==='badReference'&&body?.commercialReference)body.commercialReference.version='incompatible-revision';
 if(body&&typeof body==='object'){if(body.versions?.toolbox)body.versions.toolbox=toolboxVersion;if(body.cacheVersion){const v=JSON.parse(body.cacheVersion);if(v.toolbox)v.toolbox=toolboxVersion;body.cacheVersion=JSON.stringify(v);}}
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
const {distributeIntermediateCommercial:distribute,selectedIntermediateCommercial:selected}=await import(pathToFileURL(resolve(project,'components/menus/flujo-inventario-gtc/compartido/intermediate-commercial-distribution.ts')).href);
const expected=distribute(joint,monthly.totals);
const intermediate=page=>page.locator('[data-planning-intermediate]');
const monthlyCell=(page,label,month)=>intermediate(page).locator('tbody>tr').filter({has:page.locator('th',{hasText:label})}).first().locator('td:not([data-semester]):not([data-annual])').nth(month-1);
const value=async(page,label,month)=>{const v=await monthlyCell(page,label,month).getAttribute('data-planning-value');return v===null?null:Number(v);};
const measures=page=>table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>({value:c.dataset.planningValue,title:c.title,text:c.textContent}))})));
const monthMeasures=page=>table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelectorAll('td').length===15).map(r=>[...r.querySelectorAll('td:not([data-semester]):not([data-annual])')].slice(0,9).map(c=>({value:c.dataset.planningValue,title:c.title,text:c.textContent}))));
const count=w=>w.calls.filter(c=>new URL(c.url).pathname==='/api/flujo-inventario-sales'&&new URL(c.url).searchParams.get('anio')==='2026'&&!new URL(c.url).searchParams.has('detalle')).length;
const jointCount=w=>w.calls.filter(c=>new URL(c.url).searchParams.get('detalle')==='inventario-observado-2026').length;
const scope=(type=all)=>({brand:joint.brand,className:joint.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type});
try{
 await after.page.waitForTimeout(700);await before.page.waitForTimeout(300);
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General 2026: exact numeric and provenance parity');
 for(const w of [before,after]){await choose(w.page,'Género','MUJER');await w.page.locator('[data-inventory-provisional="true"]').waitFor();}
 await monthlyCell(after.page,'Venta neta',10).locator('[data-testid]').count();
 await after.page.waitForFunction(()=>document.querySelector('[data-planning-intermediate] td[data-availability="partial"][data-planning-value]'));
 await after.page.waitForTimeout(300);
 assert.deepEqual(await monthMeasures(after.page),await monthMeasures(before.page));
 const beforeWoman=await measures(before.page),afterWoman=await measures(after.page);
 const financeLabels=['Stock inicial','Ingresos previstos','Ajustes previstos','Stock final','Días Financieros','Días Cobertura','GMROI'];
 for(const label of financeLabels)assert.deepEqual(afterWoman.find(r=>r.label.startsWith(label)),beforeWoman.find(r=>r.label.startsWith(label)));
 for(const month of [10,11,12]){
  const e=selected(expected,scope(),month);assert.equal(await value(after.page,'Venta neta',month),e.sales);assert.equal(await value(after.page,'Salidas a costo',month),e.cost);
  assert.equal(await monthlyCell(after.page,'Venta neta',month).getAttribute('data-availability'),'partial');
  for(const label of ['Stock inicial','Ingresos previstos','Ajustes previstos','Stock final','Días Financieros'])assert.equal(await value(after.page,label,month),null);
 }
 assert.match(await monthlyCell(after.page,'Venta neta',10).getAttribute('title'),/REAL agregado.*GT ESTIMADO/);
 assert.match(await monthlyCell(after.page,'Venta neta',11).getAttribute('title'),/FORECAST agregado/);
 await shot(after.page,'h43a2-mujer-desktop');reports.push('MUJER: partial estimated commercial amounts; January-September and ALL inventory/DF cells unchanged');
 const callCount=count(after),parentCalls=jointCount(after);
 for(const w of [before,after]){await choose(w.page,'Tipo','BOTIN');await w.page.waitForTimeout(350);}
 assert.deepEqual(await monthMeasures(after.page),await monthMeasures(before.page));
 for(const month of [10,11,12]){
  const e=selected(expected,scope(JSON.stringify('BOTIN')),month);assert.equal(await value(after.page,'Venta neta',month),e.sales);assert.equal(await value(after.page,'Salidas a costo',month),e.cost);
  assert.equal(await monthlyCell(after.page,'Venta neta',month).getAttribute('data-availability'),'provisional');
 }
 const stable=await measures(after.page);await shot(after.page,'h43a2-botin-desktop');
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();await after.page.waitForTimeout(150);
 await bar(after.page).getByRole('button',{name:'BOTIN',exact:true}).click();await after.page.waitForTimeout(150);
 assert.deepEqual(await measures(after.page),stable);assert.equal(count(after),callCount);assert.equal(jointCount(after),parentCalls);
 reports.push('BOTIN: correct joint allocations, retained route/context and no extra source requests while navigating');
 await after.page.setViewportSize({width:390,height:844});await shot(after.page,'h43a2-botin-mobile');
 assert.ok(await bar(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));await after.page.setViewportSize({width:1500,height:1050});
 await choose(after.page,'Tipo','BOTA',true);await after.page.waitForTimeout(200);
 for(const month of [10,11,12]){const e=selected(expected,scope(JSON.stringify('BOTA')),month);assert.equal(await value(after.page,'Venta neta',month),e.sales);assert.equal(await value(after.page,'Salidas a costo',month),e.cost);assert.equal(await value(after.page,'Stock final',month),null);}
 for(const v of await intermediate(after.page).locator('td[data-planning-value]').evaluateAll(es=>es.filter(e=>e.closest('tr').querySelector('th')?.textContent.startsWith('Stock')).map(e=>Number(e.dataset.planningValue))))assert.ok(v>=0);
 await shot(after.page,'h43a2-bota-desktop');reports.push('BOTA: projected sales/cost without fabricated future stock; observed modeled stock stays nonnegative');
 for(const b of await table(after.page).getByRole('button',{name:/por negocio/i}).all())await b.click();
 const business=table(after.page).locator('tr.planHistoryRow').filter({has:after.page.locator('th')});
 assert.ok(await business.count()>0);for(const tr of await business.all())for(const td of (await tr.locator('td:not([data-semester]):not([data-annual])').all()).slice(9))assert.equal(await td.getAttribute('data-planning-value'),null);
 reports.push('Business disclosures keep historical detail only; no projected business split is invented');
 for(const w of [before,after]){await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(600);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('2027 general table and provenance unchanged');
 for(const w of [before,after]){await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('Collection reconstruction: exact existing table/provenance parity');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 const report={passed:reports.length,reports,source:'Verified 24-Nov-2026 commercial and inventory captures. No browser BigQuery queries.',screenshots:output};
 writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
