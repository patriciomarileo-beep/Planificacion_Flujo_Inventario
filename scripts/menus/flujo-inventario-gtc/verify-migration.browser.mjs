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
const entry="import React from 'react';import{ReplenishmentIncomeSummary}from'./components/menus/flujo-inventario-gtc/compartido/replenishment-income-summary';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./components/menus/flujo-inventario-gtc/flujo-inventario-gtc';import{IntermediatePlanningSheet}from'./components/menus/flujo-inventario-gtc/compartido/intermediate-planning-sheet';import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';const root=createRoot(document.getElementById('app'));globalThis.renderIncomeOverview=(distribution,scope,anchor)=>root.render(React.createElement(ReplenishmentIncomeSummary,{distribution,scope,anchor}));root.render(location.search.includes('keds')?<PlanningDisplayProvider><IntermediatePlanningSheet scope={{brand:'KEDS',className:'CALZADO',year:2026,collection:'__GTC_ALL__',gender:JSON.stringify('MUJER'),type:'__GTC_ALL__'}} navigation={null} navigationAdvanced={null} cache={new Map()}/></PlanningDisplayProvider>:<FlujoInventarioGtc/>);";
const sourceProject=resolve(process.argv[4]);
const sourceEntry="import React from 'react';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./components/flujo-inventario-genero-tipo-coleccion/flujo-inventario-gtc';import{IntermediatePlanningSheet}from'./components/flujo-inventario-genero-tipo-coleccion/intermediate-planning-sheet';import{PlanningDisplayProvider}from'./components/flujo-inventario-genero-tipo-coleccion/planning-display';createRoot(document.getElementById('app')).render(location.search.includes('keds')?<PlanningDisplayProvider><IntermediatePlanningSheet scope={{brand:'KEDS',className:'CALZADO',year:2026,collection:'__GTC_ALL__',gender:JSON.stringify('MUJER'),type:'__GTC_ALL__'}} navigation={null} navigationAdvanced={null} cache={new Map()}/></PlanningDisplayProvider>:<FlujoInventarioGtc/>);";
const bundles={};for(const baseline of [true,false]){
const result=await build({stdin:{contents:baseline?sourceEntry:entry,loader:'jsx',resolveDir:baseline?sourceProject:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'isolated-fixture',setup(api){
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
 try{let body;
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
 await page.goto(origin+'/'+(baseline?'?baseline=1':''));await page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await page.getByRole('heading',{name:'Planificación financiera estimada — 2026',exact:true}).waitFor();await page.waitForTimeout(500);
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
const panel=p=>p.locator('[data-income-distribution]');
const details=p=>p.locator('[data-planning-details]');
const total=(p,key)=>panel(p).locator('[data-income-value="period-'+key+'"]').getAttribute('data-value');
const globalAmounts=async p=>Promise.all(['general','minimum','additional','assigned','residual'].map(key=>total(p,key)));
const compare=async()=>assert.deepEqual(await measure(after.page),await measure(before.page));
const selectBoth=async(name,value,change=false)=>{for(const w of [before,after]){await choose(w.page,name,value,change);await w.page.waitForTimeout(120);}};
const expected=['1635.37702463','3.836045696','9.882148526','13.718194222','1621.658830408'];
const captures=[];
async function capture(p,name){const path=join(output,name+'.png');await panel(p).screenshot({path});captures.push(path);}
try{
 assert.equal(await panel(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 reports.push('General planning unchanged, without an intermediate panel');
 await selectBoth('Género','MUJER');await compare();
 assert.equal(await details(after.page).evaluate(e=>e.open),false);assert.equal(await panel(after.page).isVisible(),false);
 await details(after.page).locator(':scope>summary').focus();await after.page.keyboard.press('Enter');await panel(after.page).waitFor();
 assert.equal(await panel(after.page).count(),1);assert.deepEqual(await globalAmounts(after.page),expected);
 assert.match(await panel(after.page).innerText(),/Referencia histórica 2025/);
 assert.match(await panel(after.page).innerText(),/Aprobación financiera pendiente/);assert.match(await panel(after.page).innerText(),/30 días/);
 assert.match(await panel(after.page).innerText(),/19\/25/);assert.equal(await panel(after.page).getByRole('combobox').count(),0);
 reports.push('One initially collapsed panel, keyboard expansion, exact global totals and structured provenance');
 const rawMonths=[['591.509217678','3.836045696','4.744943718','8.580989414','582.928228264'],['816.308074628','0','5.137204808','5.137204808','811.17086982'],['227.559732324','0','0','0','227.559732324']];
 for(let i=0;i<3;i++){
  const month=i+10,row=panel(after.page).locator('[data-income-month="'+month+'"]'),chart=panel(after.page).locator('[data-income-chart-month="'+month+'"]');
  const keys=['general','minimum','additional','assigned','residual'];
  const vals=await Promise.all(keys.map(k=>row.locator('[data-income-value="'+k+'"]').getAttribute('data-value')));assert.deepEqual(vals,rawMonths[i]);
  for(const key of ['general','minimum','additional','residual'])assert.equal(await chart.locator('[data-income-value="chart-'+key+'-'+month+'"]').getAttribute('data-value'),vals[keys.indexOf(key)]);
  const segments=await chart.locator('[data-income-category]').evaluateAll(es=>es.map(e=>({kind:e.dataset.incomeCategory,pct:Number(e.dataset.percent),width:e.getBoundingClientRect().width,bar:e.parentElement.clientWidth})));
  assert.equal(segments.length,3);
  for(const x of segments){assert.ok(Math.abs(x.width-x.bar*x.pct/100)<0.05,JSON.stringify(x));if(x.pct<1)assert.ok(x.width<x.bar*0.01+0.05);}
  assert.ok(Math.abs(Number(await row.locator('[data-income-percent]').getAttribute('data-value'))-Number(vals[3])/Number(vals[0])*100)<1e-12);
 }
 const meter=panel(after.page).getByRole('meter');assert.equal(await meter.count(),1);
 assert.ok(Math.abs(Number(await meter.getAttribute('aria-valuenow'))-13.718194222/1635.377024630*100)<1e-12);
 await capture(after.page,'ingresos-mujer-escritorio');
 reports.push('Chart/table share unrounded amounts; small segments retain real widths and readable labels');
 const original=await after.page.evaluate(()=>structuredClone(globalThis.__incomeProbe));
 const requests=after.calls.length;
 await selectBoth('Tipo','BOTIN');await compare();assert.deepEqual(await globalAmounts(after.page),expected);
 await panel(after.page).locator('[data-income-local]>summary').click();assert.equal(await panel(after.page).locator('[data-income-value="local-11"]').getAttribute('data-value'),'0');
 await capture(after.page,'ingresos-botin-escritorio');
 await selectBoth('Tipo','BOTA',true);await compare();assert.deepEqual(await globalAmounts(after.page),expected);
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'MUJER',exact:true}).click();await w.page.waitForTimeout(120);}
 await selectBoth('Género','HOMBRE',true);await compare();assert.deepEqual(await globalAmounts(after.page),expected);
 assert.equal(after.calls.length,requests);
 reports.push('MUJER/BOTIN/BOTA/HOMBRE preserve global totals and every financial cell without new endpoint calls');
 const toggle=after.page.getByRole('checkbox',{name:'Mostrar tooltips',exact:true});assert.equal(await toggle.isChecked(),false);
 await toggle.check();await table(after.page).locator('td[data-cell-details]').first().hover();await after.page.locator('[data-planning-cell-tooltip]').waitFor();
 await after.page.keyboard.press('Escape');await toggle.uncheck();
 await details(after.page).locator(':scope>summary').click();assert.equal(await details(after.page).evaluate(e=>e.open),false);await details(after.page).locator(':scope>summary').click();
 const hint=panel(after.page).getByLabel('Ayuda: Ingreso previsto',{exact:true});await hint.focus();assert.equal(await hint.getByRole('tooltip').isVisible(),true);await after.page.keyboard.press('Tab');
 reports.push('Existing disclosure, voluntary cell tooltips and keyboard panel help preserved');
 const mobile=await setup(false,true);
 try{
  await choose(mobile.page,'Género','MUJER');assert.equal(await details(mobile.page).evaluate(e=>e.open),false);
  await details(mobile.page).locator(':scope>summary').tap();await panel(mobile.page).waitFor();assert.deepEqual(await globalAmounts(mobile.page),expected);
  const b=await panel(mobile.page).evaluate(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth}));
  assert.ok(b.left>=0&&b.right<=b.viewport+1&&!b.overflow,JSON.stringify(b));
  const scroll=panel(mobile.page).getByRole('region',{name:'Conciliación mensual de ingresos'});assert.ok(await scroll.evaluate(e=>e.scrollWidth>e.clientWidth));
  await scroll.focus();await mobile.page.keyboard.press('ArrowRight');await capture(mobile.page,'ingresos-mujer-movil');
  await choose(mobile.page,'Tipo','BOTA');assert.deepEqual(await globalAmounts(mobile.page),expected);await capture(mobile.page,'ingresos-bota-movil');assert.deepEqual(mobile.errors,[]);
 }finally{await mobile.ctx.close();}
 reports.push('Mobile layout fits viewport, retains numbers and uses a locally scrollable table');
 async function display(change){const v=structuredClone(original);change(v);await after.page.evaluate(x=>globalThis.renderIncomeOverview(x.distribution,x.scope,x.anchor),v);await after.page.waitForTimeout(80);}
 await display(v=>{const r=v.distribution.months[0].rows.find(r=>r.gender==='MUJER'&&r.type==='BOTA');Object.assign(r,{state:'infeasible',closing:null,candidateClosing:'-1',shortfall:'1'});v.distribution.months[0].shortfall='1';});
 assert.deepEqual(await globalAmounts(after.page),expected);assert.equal(await panel(after.page).locator('[data-income-month="10"]').getAttribute('data-state'),'infeasible');
 await panel(after.page).locator('[data-income-local]>summary').click();assert.ok(Number(await panel(after.page).locator('[data-income-value="local-10"]').getAttribute('data-value'))>0);
 reports.push('Infeasible grants remain in accounting and local known attribution');
 await display(v=>{v.distribution.months[1].budget=null;});
 assert.equal(await panel(after.page).locator('[data-income-period-state]').getAttribute('data-income-period-state'),'partial');
 assert.equal(await panel(after.page).locator('[data-income-month="11"] [data-income-value="general"]').getAttribute('data-value'),null);
 assert.equal(await panel(after.page).locator('[data-income-chart-month="11"] [data-income-category]').count(),0);
 assert.match(await panel(after.page).innerText(),/Subtotal parcial.*2\/3/);
 await display(v=>{v.distribution.months.forEach(m=>{m.budget=null;});});
 assert.equal(await panel(after.page).locator('[data-income-period-state]').getAttribute('data-income-period-state'),'pending');assert.equal(await total(after.page,'general'),null);
 reports.push('Missing anchors produce labeled partial or unavailable totals without fake zeroes or bars');
 await display(v=>{for(const m of v.distribution.months){Object.assign(m,{budget:'0',assigned:'0',residual:'0',minimumAssigned:'0',additionalAssigned:'0'});for(const r of m.rows)if(r.receipts!==null)Object.assign(r,{receipts:'0',minimumAssigned:'0',additionalAssigned:'0'});}});
 assert.equal(await total(after.page,'general'),'0');assert.equal(await panel(after.page).getByRole('meter').count(),0);assert.match(await panel(after.page).innerText(),/Porcentaje no aplicable/);
 await display(v=>{v.distribution.brand='KEDS';v.scope.brand='KEDS';v.anchor=null;});
 assert.match(await panel(after.page).innerText(),/KEDS \/ CALZADO \/ 2026/);assert.deepEqual(await globalAmounts(after.page),expected);assert.match(await panel(after.page).innerText(),/sin clasificación verificada/);
 reports.push('Zero budgets and another context work dynamically without invented ratios or approval');
 for(const w of [before,after]){
  if(w===after){await w.page.reload();await w.page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await w.page.waitForTimeout(500);}
  else await bar(w.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();
  await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(400);
 }
 assert.equal(await panel(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 for(const w of [before,after])await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 assert.equal(await panel(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 reports.push('2027 and Collection remain unchanged');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 const report={passed:reports.length,reports,captures,source:'Verified 24-Nov-2026 captures; GET replay only, no BigQuery requests',financialRegression:'All monthly and period cells compared before/after in general, MUJER, BOTIN, BOTA, HOMBRE, 2027 and Collection'};
 writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
