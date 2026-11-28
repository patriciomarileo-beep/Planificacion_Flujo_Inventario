import { pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4]||!process.argv[6]||!process.argv[7]||!process.argv[8])throw Error('Usage: node cell-tooltip-control.browser.mjs <reader.json> <replay.json> <before-folder> <output-folder> <monthly-commercial.fixture.json> <joint-capture.json> <history-capture.json>');
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const data=JSON.parse(readFileSync(process.argv[2],'utf8')),actual=JSON.parse(readFileSync(process.argv[3],'utf8'));
assert.equal(data.source,'bigquery');assert.equal(data.kind,'reconstruction-2026');assert.deepEqual(data.errors,{});
const project=process.cwd(),auxiliary=createRequire(process.env.GTC_BROWSER_TOOLCHAIN_PACKAGE || resolve(project,'package.json'));
const {build}=auxiliary('esbuild'),{chromium}=auxiliary('playwright');
const legacy=readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/commercial-distribution.real.browser.mjs'),'utf8');
const fixtureCode=legacy.slice(legacy.indexOf('const versions='),legacy.indexOf('const browser=await chromium.launch'));
const getLegacy=new Function('actual',fixtureCode+'\nreturn {responseFor,controlledResponseFor};')(actual);
const combos=new Map();for(const r of data.commercial){const k=JSON.stringify([r.collection,r.gender,r.type]);if(!combos.has(k))combos.set(k,{brand:data.brand,className:data.className,collection:r.collection,gender:r.gender,type:r.type,years:[]});combos.get(k).years.push(r.year);}
const entry="import React from 'react';import{createRoot}from'react-dom/client';import{DashboardShell}from'./components/compartido/dashboard-shell';createRoot(document.getElementById('app')).render(<DashboardShell email='migration@example.test' role={location.search.includes('analyst')?'ANALISTA COMERCIAL':'PLANIFICADOR FINANCIERO'} permissionScope='fixture-scope'/>);";
const sourceProject=resolve(process.argv[4]);
const sourceEntry="import React from 'react';import{createRoot}from'react-dom/client';import{DashboardShell}from'./components/compartido/dashboard-shell';createRoot(document.getElementById('app')).render(<DashboardShell email='migration@example.test' role={location.search.includes('analyst')?'ANALISTA COMERCIAL':'PLANIFICADOR FINANCIERO'} permissionScope='fixture-scope'/>);";
const bundles={};for(const baseline of [true,false]){
const result=await build({stdin:{contents:baseline?sourceEntry:entry,loader:'jsx',resolveDir:baseline?sourceProject:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'isolated-fixture',setup(api){api.onResolve({filter:/^next\/image$/},()=>({path:'image',namespace:'test-next'}));api.onLoad({filter:/.*/,namespace:'test-next'},()=>({contents:'import React from "react";export default function Image({loading,sizes,...props}){return React.createElement("img",props)}',loader:'jsx',resolveDir:project}));
api.onLoad({filter:/replenishment-income-summary\.tsx$/},args=>({contents:readFileSync(args.path,'utf8').replace('const heading = useId(), chartHeading = useId();','globalThis.__incomeProbe={distribution,scope,anchor}; const heading = useId(), chartHeading = useId();'),loader:'tsx',resolveDir:dirname(args.path)}));api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
}}]});bundles[baseline?'baseline':'after']=result.outputFiles[0].text;}
const css=['app/(compartido)/globals.css','components/menus/flujo-inventario-gtc/compartido/flujo-inventario-gtc.module.css'].map(p=>readFileSync(resolve(project,p),'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url==='/compartido/images/forus-logo.jpg'){res.setHeader('Content-Type','image/jpeg');res.end(readFileSync(resolve(project,'public/compartido/images/forus-logo.jpg')));return;}if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">Control de tooltips · Regresión visual · Capturas verificadas 24-11-2026, no consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const all='__GTC_ALL__';
const joint=JSON.parse(readFileSync(process.argv[7],'utf8')).snapshot;
if(!joint.commercialReference)joint.commercialReference=JSON.parse(readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/commercial-monthly-gt.fixture.json'),'utf8')).commercialReference;
joint.commercialReference.rows.push(...JSON.parse(readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/base-planning-reference.fixture.json'),'utf8')).rows);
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
 await ctx.route('**/api/**',async route=>{const request=route.request(),u=new URL(request.url()); const reverse={"/api/flujo-inventario-gtc/financial-history/options": "/api/inventory-history/options", "/api/flujo-inventario-gtc/financial-history": "/api/inventory-history", "/api/flujo-inventario-gtc/budget": "/api/inventory-budget", "/api/flujo-inventario-gtc/brand-plan": "/api/inventory-brand-plan", "/api/flujo-inventario-gtc/sales": "/api/flujo-inventario-sales", "/api/flujo-inventario-gtc/version": "/api/flujo-inventario-version", "/api/flujo-inventario-gtc/annual-plan": "/api/inventory-annual-plan"};u.pathname=reverse[u.pathname]??u.pathname;calls.push({url:request.url(),method:request.method()});if(request.method()!=='GET')return route.fulfill({status:405,body:'Writes forbidden'});
 try{let body;if(u.pathname==='/api/auth/access')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({scope:'fixture-scope'})});if(['/api/inventory-receipts','/api/inventory-accounting-margin','/api/inventory-collection-purchases'].includes(u.pathname))return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Fuente no incluida en la captura local de migración'})});
 if(u.pathname==='/api/flujo-inventario-sales'&&u.searchParams.get('anio')==='2026'){body=structuredClone(u.searchParams.get('detalle')==='negocio'?monthly.detail:monthly.totals);if(!u.searchParams.has('politica'))delete body.selectionPolicy;if(mode==='badDetail'&&u.searchParams.get('detalle')==='negocio')body.scenarios.find(s=>s.scenario==='2026E').businessDetails[0].months[9].sales+=1;}
 else if(u.searchParams.get('detalle')==='inventario-observado-2026')body=structuredClone(joint);
 else if(u.searchParams.get('detalle')==='reconstruccion-2026')body=data;
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&!u.searchParams.has('detalle')){if(u.searchParams.get('tipo')===JSON.stringify('BOTIN'))await new Promise(r=>setTimeout(r,180));body=historyFixtureFor(u);}
 else if(u.pathname==='/api/flujo-inventario-gtc/options')body={source:'bigquery',brand:data.brand,years:[2024,2025,2026],fetchedAt:data.fetchedAt,expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,combinations:[...combos.values()]};
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'&&u.searchParams.get('anio')==='2024')body=getLegacy.controlledResponseFor(u.href);
 else body=getLegacy.responseFor(u.href);
 if(u.pathname==='/api/inventory-annual-plan'&&u.searchParams.get('anio')==='2026'&&mode!=='saved')body.plan=null;
 if(mode==='newReal'&&body?.kind==='observed-inventory-planning-2026'){for(const field of ['commercial','commercialBusinesses']){const r=body[field].find(r=>r.gender==='MUJER'&&r.type==='BOTIN');body[field].push({...r,month:10,sales:12345678,cost:7654321});}}
 if(mode==='newReal'&&body?.scenarios){const e=body.scenarios.find(s=>s.scenario==='2026E');if(e){e.months.forEach(m=>{if(m.month>=10){m.sales=12345678;m.realCost=-7654321;}});}}
 if(mode==='badVersion'&&body?.kind==='observed-inventory-planning-2026')body.sources.commercialBusiness.version='2026-11-12T18:09:58.575Z';
 if(mode==='badReference'&&body?.commercialReference)body.commercialReference.version='incompatible-revision';
 if(u.pathname==='/api/inventory-history'&&historyCapture[u.searchParams.get('anio')])body=structuredClone(historyCapture[u.searchParams.get('anio')]);
 if(body&&typeof body==='object'){if(body.versions?.history)body.versions.history=historyVersion;if(body.cacheVersion){const v=JSON.parse(body.cacheVersion);if(v.history)v.history=historyVersion;body.cacheVersion=JSON.stringify(v);}if(body.versions?.toolbox)body.versions.toolbox=toolboxVersion;if(body.cacheVersion){const v=JSON.parse(body.cacheVersion);if(v.toolbox)v.toolbox=toolboxVersion;body.cacheVersion=JSON.stringify(v);}}
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 }catch(e){errors.push(String(e));await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:String(e)})});}});
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text());});
 await page.goto(origin+'/'+(baseline?'?baseline=1':'')); await page.locator('[data-inventory-module="flujo-inventario"]').waitFor();await page.waitForTimeout(400);
 return{ctx,page,calls,errors};
}

const output=process.argv[5]??dirname(process.argv[2]);
const reports=[];
const bar=page=>page.getByRole('navigation',{name:'Niveles de planificación'});
const table=page=>page.locator('table.planTable:visible').first();
async function shot(page,name){await page.screenshot({path:join(output,name+'.png'),fullPage:!name.includes('tooltip')});}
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
const measure=page=>table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>({value:c.dataset.planningValue,title:c.title,text:c.textContent}))})));




const before=await setup(true),after=await setup(false);
try{
 const original=p=>p.locator('[data-inventory-instance="v1"]');
 assert.equal(await after.page.getByRole('button',{name:'Flujo Inventario (Género, Tipo, Colección)',exact:true}).count(),1);
 const getTables=async p=>p.locator('table:visible').allTextContents();
 assert.deepEqual(await getTables(after.page),await getTables(before.page));reports.push('Original Patricio menu renders the same tables before/after migration');
 await after.page.getByRole('button',{name:'Flujo Inventario (Género, Tipo, Colección)',exact:true}).click();
 await after.page.locator('[data-inventory-version="gtc"]').waitFor();
 await after.page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();await after.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await after.page.waitForTimeout(500);
 await choose(after.page,'Género','MUJER');await after.page.waitForTimeout(300);await choose(after.page,'Tipo','BOTIN');await after.page.waitForTimeout(300);
 const values=await table(after.page).innerText();const toggle=after.page.getByRole('checkbox',{name:'Mostrar tooltips',exact:true});assert.equal(await toggle.isChecked(),false);await toggle.check();
 await after.page.getByRole('button',{name:'Flujo Inventario',exact:true}).click();await original(after.page).waitFor();assert.deepEqual(await getTables(after.page),await getTables(before.page));
 await after.page.getByRole('button',{name:'Flujo Inventario (Género, Tipo, Colección)',exact:true}).click();await after.page.waitForTimeout(300);
 assert.equal(await toggle.isChecked(),true);assert.equal(await table(after.page).innerText(),values);reports.push('Both menu trees keep their own state; BOTIN context and tooltip preference survive switching');
 assert.ok(after.calls.some(c=>c.url.includes('/api/flujo-inventario-gtc/sales')));assert.ok(after.calls.some(c=>c.url.includes('/api/flujo-inventario-gtc/financial-history')));assert.ok(after.calls.some(c=>c.url.includes('/api/inventory-history')));reports.push('V2 uses private reads while Patricio keeps original URLs');
 await toggle.uncheck();assert.equal(await table(after.page).locator('thead th').first().evaluate(el=>getComputedStyle(el).color),await table(after.page).evaluate(el=>getComputedStyle(el).color));
 await after.page.screenshot({path:join(output,'migracion-menu-botin-escritorio.png'),fullPage:true});
 await after.page.setViewportSize({width:390,height:844});await after.page.screenshot({path:join(output,'migracion-menu-botin-movil.png'),fullPage:true});
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 writeFileSync(join(output,'shell-browser-report.json'),JSON.stringify({passed:reports.length,reports,source:'Local captured GET replay; extra Patricio-only sources explicitly unavailable'},null,2));console.log(JSON.stringify({reports},null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
