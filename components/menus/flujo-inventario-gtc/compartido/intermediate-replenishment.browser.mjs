import { pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4]||!process.argv[6]||!process.argv[7]||!process.argv[8])throw Error('Usage: node intermediate-receipts.browser.mjs <reader.json> <replay.json> <before-folder> <output-folder> <monthly-commercial.fixture.json> <joint-capture.json> <history-capture.json>');
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const data=JSON.parse(readFileSync(process.argv[2],'utf8')),actual=JSON.parse(readFileSync(process.argv[3],'utf8'));
assert.equal(data.source,'bigquery');assert.equal(data.kind,'reconstruction-2026');assert.deepEqual(data.errors,{});
const project=process.cwd(),auxiliary=createRequire(process.env.GTC_BROWSER_TOOLCHAIN_PACKAGE || resolve(project, 'package.json'));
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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">H4.3B.2C - Capturas 24-11-2026 - Simulacion local O1/O2, no consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const tests=[];const all='__GTC_ALL__';
const joint=JSON.parse(readFileSync(process.argv[7],'utf8')).snapshot;
const historyCapture=JSON.parse(readFileSync(process.argv[8],'utf8'));const historyVersion=JSON.parse(historyCapture['2026'].cacheVersion).history;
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
 if(u.pathname==='/api/inventory-history'&&historyCapture[u.searchParams.get('anio')])body=structuredClone(historyCapture[u.searchParams.get('anio')]);
 if(body&&typeof body==='object'){if(body.versions?.history)body.versions.history=historyVersion;if(body.cacheVersion){const v=JSON.parse(body.cacheVersion);if(v.history)v.history=historyVersion;body.cacheVersion=JSON.stringify(v);}if(body.versions?.toolbox)body.versions.toolbox=toolboxVersion;if(body.cacheVersion){const v=JSON.parse(body.cacheVersion);if(v.toolbox)v.toolbox=toolboxVersion;body.cacheVersion=JSON.stringify(v);}}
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



const intermediate=page=>page.locator('[data-planning-intermediate]');
const monthlyCell=(page,label,month)=>table(page).locator('tbody>tr').filter({has:page.locator('th',{hasText:label})}).first().locator('td:not([data-semester]):not([data-annual])').nth(month-1);
const numeric=(page,label,month)=>monthlyCell(page,label,month).getAttribute('data-planning-value');
const measure=page=>table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>({value:c.dataset.planningValue,title:c.title,text:c.textContent}))})));
const before=await setup(true),after=await setup(false);
const sim=page=>page.getByRole('combobox',{name:'Escenario de reposición',exact:true});
const close=(actual,expected)=>assert.ok(actual!==null&&Math.abs(Number(actual)-expected)<1e-8,`${actual} != ${expected}`);
const controls=page=>page.locator('[data-replenishment-control]');
const historyOnly=measurements=>measurements.map(r=>({...r,cells:r.cells.slice(0,10)})); // Jan-Jun, H1, Jul-Sep
try{
 await after.page.waitForTimeout(500);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General 2026 remains numerically and textually identical');
 for(const w of [before,after]){await choose(w.page,'Género','MUJER');await w.page.locator('[data-inventory-provisional="true"]').waitFor();}
 await after.page.waitForFunction(()=>document.querySelector('[data-replenishment-scenario="O2"]'));
 await after.page.waitForTimeout(250);assert.equal(await sim(after.page).inputValue(),'O2');
 assert.deepEqual(historyOnly(await measure(after.page)),historyOnly(await measure(before.page)));
 assert.match(await after.page.locator('[data-planning-intermediate]').innerText(),/SUBTOTAL PARCIAL/);
 for(const month of [10,11,12]){assert.ok(Number(await numeric(after.page,'Stock final',month))>0);assert.equal(await numeric(after.page,'Días Financieros',month),null);}
 assert.equal(await controls(after.page).count(),3);assert.match(await controls(after.page).nth(1).textContent(),/813\.134387984/);
 await shot(after.page,'h43b2c-mujer-o2-desktop');reports.push('MUJER shows provisional financial subtotals, residuals and no DF across incompatible cohorts');
 for(const w of [before,after]){await choose(w.page,'Tipo','BOTIN');await w.page.waitForTimeout(250);}
 assert.deepEqual(historyOnly(await measure(after.page)),historyOnly(await measure(before.page)));
 for(const [month,value] of [[10,564.061468948],[11,540.176772656],[12,506.551434736]]){
  close(await numeric(after.page,'Stock final',month),value);assert.equal(await numeric(after.page,'Ingresos previstos',month),'0');assert.ok(Number(await numeric(after.page,'Días Financieros',month))>0);
 }
 await shot(after.page,'h43b2c-botin-o2-desktop');reports.push('BOTIN reproduces three expected future balances and computes provisional YTD financial days');
 const calls=after.calls.length;
 await sim(after.page).selectOption('O1');await after.page.waitForTimeout(100);close(await numeric(after.page,'Stock final',12),506.551434736);
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();await bar(after.page).getByRole('button',{name:'BOTIN',exact:true}).click();await after.page.waitForTimeout(150);
 assert.equal(await sim(after.page).inputValue(),'O1');assert.equal(after.calls.length,calls);reports.push('O1/O2 and navigation reuse the joint cache without additional endpoint reads');
 await after.page.setViewportSize({width:390,height:844});await shot(after.page,'h43b2c-botin-mobile');
 assert.ok(await bar(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
 assert.ok(await sim(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));await after.page.setViewportSize({width:1500,height:1050});
 await choose(after.page,'Tipo','BOTA',true);await after.page.waitForTimeout(150);
 assert.equal(await numeric(after.page,'Stock final',10),null);assert.match(await monthlyCell(after.page,'Stock final',10).textContent(),/NO VIABLE/);
 assert.match(await monthlyCell(after.page,'Stock final',11).textContent(),/NO VIABLE/);assert.equal(await numeric(after.page,'Ingresos previstos',11),null);
 await shot(after.page,'h43b2c-bota-o1-desktop');reports.push('BOTA O1 exposes a deficit and blocks November/December without a false zero or late repair');
 await sim(after.page).selectOption('O2');await after.page.waitForTimeout(150);
 for(const [m,c] of [[10,0.987906494],[11,0.885038643],[12,0.393464875]]){close(await numeric(after.page,'Ingresos previstos',m),c);assert.equal(await numeric(after.page,'Stock final',m),'0');assert.equal(await numeric(after.page,'Días Financieros',m),'0');}
 await shot(after.page,'h43b2c-bota-o2-desktop');reports.push('BOTA O2 receives only hypothetical minimum receipts and returns valid zero closings/DF');
 await after.page.getByRole('combobox',{name:'Cobertura de reposición'}).selectOption('30');await after.page.waitForTimeout(100);assert.ok(Number(await numeric(after.page,'Stock final',11))>0);assert.equal(await numeric(after.page,'Stock final',12),'0');
 assert.match(await monthlyCell(after.page,'Stock final',12).getAttribute('title'),/no se prolonga a 2027/);await after.page.getByRole('combobox',{name:'Cobertura de reposición'}).selectOption('0');reports.push('Optional 30-day coverage uses only the next known month and never extrapolates December');
 await choose(after.page,'Tipo','SLIP ON',true);await after.page.waitForTimeout(100);
 for(const m of [10,11,12])assert.equal(await numeric(after.page,'Stock final',m),null);
 assert.ok(Number(await numeric(after.page,'Salidas a costo',12))>0);reports.push('Incomplete SLIP ON retains its known December cost without inventing earlier inventory');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await w.page.waitForTimeout(150);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 let receipt=monthlyCell(after.page,'Ingresos previstos',11);await receipt.locator('input').fill('1');await receipt.locator('input').blur();await after.page.waitForTimeout(100);
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();await after.page.waitForTimeout(200);
 assert.match(await controls(after.page).nth(1).textContent(),/Ingresos del escenario 1 MM/);assert.match(await after.page.locator('[data-planning-intermediate]').innerText(),/NO VIABLE/);
 await bar(after.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await table(after.page).getByRole('button',{name:/Restaurar mes.*NOV.*2026/i}).click();await after.page.waitForTimeout(100);
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General edit/restore feeds the current anchor, reveals a shortage and preserves the original plan');
 for(const w of [before,after]){await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(500);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));assert.equal(await sim(after.page).count(),0);reports.push('2027 remains unchanged and does not expose the new simulation');
 for(const w of [before,after])await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));assert.equal(await sim(after.page).count(),0);reports.push('Collection values, provenance and existing edit sessions are unchanged');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 const report={passed:reports.length,reports,source:'Replay of compatible captured 24-Nov sources; no live BigQuery queries',screenshots:output};writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
