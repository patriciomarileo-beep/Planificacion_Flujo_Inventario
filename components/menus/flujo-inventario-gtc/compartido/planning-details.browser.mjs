import { pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4]||!process.argv[6]||!process.argv[7]||!process.argv[8])throw Error('Usage: node planning-details.browser.mjs <reader.json> <replay.json> <before-folder> <output-folder> <monthly-commercial.fixture.json> <joint-capture.json> <history-capture.json>');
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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">Detalles plegables · Regresión de presentación · Capturas verificadas 24-11-2026, no consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const all='__GTC_ALL__';
const joint=JSON.parse(readFileSync(process.argv[7],'utf8')).snapshot;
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
 if(mode==='newReal'&&body?.kind==='observed-inventory-planning-2026'){for(const field of ['commercial','commercialBusinesses']){const r=body[field].find(r=>r.gender==='MUJER'&&r.type==='BOTIN');body[field].push({...r,month:10,sales:12345678,cost:7654321});}}
 if(mode==='newReal'&&body?.scenarios){const e=body.scenarios.find(s=>s.scenario==='2026E');if(e){e.months.forEach(m=>{if(m.month>=10){m.sales=12345678;m.realCost=-7654321;}});}}
 if(mode==='badVersion'&&body?.kind==='observed-inventory-planning-2026')body.sources.commercialBusiness.version='2026-11-12T18:09:58.575Z';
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
const measure=page=>table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>({value:c.dataset.planningValue,title:c.title,text:c.textContent}))})));


const before=await setup(true),after=await setup(false);
const details=p=>p.locator('[data-planning-details]');
const income=p=>p.locator('[data-income-distribution]');
const target=p=>p.locator('[data-future-targets]');
const summary=p=>details(p).locator(':scope>summary');
const selectBoth=async(label,value,change=false)=>{for(const w of [before,after]){await choose(w.page,label,value,change);await w.page.waitForTimeout(200);}};
const readPanels=async p=>({income:await income(p).textContent(),target:await target(p).textContent(),
 values:await p.locator('[data-income-value],[data-target-value]').evaluateAll(es=>es.map(e=>({kind:e.dataset.incomeValue??e.dataset.targetValue,value:e.dataset.value,state:e.dataset.state}))) });
async function check(){
 await details(after.page).waitFor();
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 assert.deepEqual(await measure(after.page),await measure(before.page));
 assert.deepEqual(await readPanels(after.page),await readPanels(before.page));
 assert.equal(await details(after.page).count(),1);assert.equal(await income(after.page).count(),1);assert.equal(await target(after.page).count(),1);
 assert.ok(await details(after.page).evaluate(e=>{const table=e.parentElement.querySelector('table.planTable');return !!(table.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING);}));
 for(const text of ['Comparar con históricos','Notas de interpretación']){
  const s=after.page.locator('summary').filter({hasText:text}).first();assert.ok(await s.evaluate((el)=>!!(el.compareDocumentPosition(document.querySelector('[data-planning-details]'))&Node.DOCUMENT_POSITION_FOLLOWING)));
 }
}
try{
 assert.equal(await details(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General Marca/Clase unchanged, no disclosure added');
 await selectBoth('Género','MUJER');await check();assert.equal(await details(after.page).evaluate(e=>e.open),false);
 assert.equal(await income(after.page).isVisible(),false);assert.equal(await target(after.page).isVisible(),false);assert.equal(await table(after.page).isVisible(),true);
 await shot(after.page,'mujer-cerrado');reports.push('MUJER: monthly grid and existing notes/comparisons precede one initially closed disclosure; panels remain mounted');
 const financial=await snapshot(after.page),calls=after.calls.length;
 await summary(after.page).focus();await summary(after.page).press('Enter');assert.equal(await details(after.page).evaluate(e=>e.open),true);
 assert.equal(await income(after.page).isVisible(),true);assert.equal(await target(after.page).isVisible(),true);
 const ax=await after.page.context().newCDPSession(after.page);
 const doc=await ax.send('DOM.getDocument');const dom=await ax.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'[data-planning-details]>summary'});
 const accessibility=await ax.send('Accessibility.getPartialAXTree',{nodeId:dom.nodeId});
 assert.ok(accessibility.nodes.some(n=>n.properties?.some(p=>p.name==='expanded'&&p.value.value===true)));await ax.detach();assert.equal(await summary(after.page).evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
 await shot(after.page,'mujer-detalles-abiertos');reports.push('Keyboard Enter opens native accessible disclosure, expanded state and visible focus confirmed; both panels visible');
 const hint=income(after.page).locator('[aria-describedby][tabindex="0"]').first();await hint.focus();assert.equal(await hint.getByRole('tooltip').isVisible(),true);
 reports.push('Existing panel tooltip remains available by keyboard');
 await summary(after.page).focus();await summary(after.page).press('Space');assert.equal(await details(after.page).evaluate(e=>e.open),false);
 assert.deepEqual(await snapshot(after.page),financial);assert.equal(after.calls.length,calls);await check();reports.push('Keyboard Space closes without resetting shared data, recalculating finance or sending queries');
 for(const text of ['Comparar con históricos','Notas de interpretación']){const s=after.page.locator('summary').filter({hasText:text}).first();await s.click();assert.equal(await s.evaluate(e=>e.parentElement.open),true);await s.click();}
 reports.push('Historical comparison and interpretation notes still open and close independently');
 await selectBoth('Tipo','BOTIN');await check();assert.equal(await details(after.page).evaluate(e=>e.open),false);
 await shot(after.page,'botin-cerrado');await summary(after.page).click();await check();await shot(after.page,'botin-detalles-abiertos');
 reports.push('BOTIN: all monthly, H1/H2/annual cells, provenance, targets and global residual exactly match pre-change results');
 await selectBoth('Tipo','BOTA',true);await check();await shot(after.page,'bota-detalles-abiertos');
 reports.push('BOTA: type context updates correctly, one copy of each panel, unchanged stock/receipts/DF and residual');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'MUJER',exact:true}).click();await w.page.waitForTimeout(200);}await check();const cached=after.calls.length;
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'BOTA',exact:true}).click();await w.page.waitForTimeout(200);}await check();assert.equal(after.calls.length,cached);
 reports.push('Gender-Type-Gender-Type navigation updates scope and reuses cached requests without duplicated allocation');
 const mobile=await setup(false,true);try{
  await choose(mobile.page,'Género','MUJER');await choose(mobile.page,'Tipo','BOTIN');await details(mobile.page).waitFor();
  assert.equal(await details(mobile.page).evaluate(e=>e.open),false);assert.equal(await income(mobile.page).isVisible(),false);
  await shot(mobile.page,'movil-cerrado');await summary(mobile.page).click();assert.equal(await target(mobile.page).isVisible(),true);
  const boxes=await income(mobile.page).locator('[data-income-month]').evaluateAll(es=>es.map(e=>({y:e.getBoundingClientRect().y,right:e.getBoundingClientRect().right})));
  assert.ok(boxes.every(b=>b.right<=391)&&boxes[1].y>boxes[0].y);assert.ok(await details(mobile.page).evaluate(e=>e.getBoundingClientRect().right<=391));
  await shot(mobile.page,'movil-detalles-abiertos');assert.deepEqual(mobile.errors,[]);assert.ok(mobile.calls.every(c=>c.method==='GET'));
 }finally{await mobile.ctx.close();}reports.push('Mobile 390px: initially closed, touch opens panels, cards stack and target table stays contained');
 assert.equal(await after.page.getByRole('combobox',{name:'Escenario de reposición',exact:true}).count(),0);assert.equal(await after.page.getByRole('combobox',{name:'Cobertura de reposición',exact:true}).count(),0);reports.push('No O1/O2 or coverage selectors reintroduced');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(400);}
 assert.equal(await details(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('2027 unchanged, disclosure limited to intermediate 2026');
 for(const w of [before,after])await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');assert.equal(await details(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('Collection financial reconstruction unchanged');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}reports.push('No runtime errors or write requests; captured responses only, zero live BigQuery queries');
 const report={passed:reports.length,reports,source:'Captured 24-Nov-2026 responses; not current BigQuery reading',screenshots:output};writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
