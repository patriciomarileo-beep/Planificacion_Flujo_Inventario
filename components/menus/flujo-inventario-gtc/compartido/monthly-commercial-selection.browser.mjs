import { pathToFileURL } from 'node:url';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4])throw Error('Usage: node monthly-commercial-selection.browser.mjs <current-reader.json> <legacy-replay.json> <before-change-source-folder> <capture-folder> <monthly-commercial.fixture.json>');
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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">H4.3A.1 · Validación con lectura Toolbox del 24-11-2026 · Presencia e integridad técnica, no cierre financiero certificado</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const tests=[];const all='__GTC_ALL__';
const joint=JSON.parse(readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/observed-inventory-study.fixture.json'),'utf8')).h42d;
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
 await ctx.addInitScript(at=>{const D=Date;window.Date=class extends D{constructor(...a){super(...(a.length?a:[at]));}static now(){return new D(at).valueOf();}};},data.fetchedAt);
 await ctx.route('**/api/**',async route=>{const request=route.request(),u=new URL(request.url());calls.push({url:request.url(),method:request.method()});if(request.method()!=='GET')return route.fulfill({status:405,body:'Writes forbidden'});
 try{let body;
 if(u.pathname==='/api/flujo-inventario-sales'&&u.searchParams.get('anio')==='2026'){body=structuredClone(u.searchParams.get('detalle')==='negocio'?monthly.detail:monthly.totals);if(baseline||!u.searchParams.has('politica'))delete body.selectionPolicy;if(mode==='badDetail'&&u.searchParams.get('detalle')==='negocio')body.scenarios.find(s=>s.scenario==='2026E').businessDetails[0].months[9].sales+=1;}
 else if(u.searchParams.get('detalle')==='inventario-observado-2026')body=structuredClone(joint);
 else if(u.searchParams.get('detalle')==='reconstruccion-2026')body=data;
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&!u.searchParams.has('detalle')){if(u.searchParams.get('tipo')===JSON.stringify('BOTIN'))await new Promise(r=>setTimeout(r,180));body=historyFixtureFor(u);}
 else if(u.pathname==='/api/flujo-inventario-gtc/options')body={source:'bigquery',brand:data.brand,years:[2024,2025,2026],fetchedAt:data.fetchedAt,expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,combinations:[...combos.values()]};
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'&&u.searchParams.get('anio')==='2024')body=getLegacy.controlledResponseFor(request.url());
 else body=getLegacy.responseFor(request.url());
 if(u.pathname==='/api/inventory-annual-plan'&&u.searchParams.get('anio')==='2026'&&mode!=='saved')body.plan=null;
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
const tableValue=async(page,label,month)=>{const cell=cells(page,label).nth(month-1);return await cell.evaluate(td=>({text:td.textContent,input:td.querySelector('input')?.value,title:td.getAttribute('title'),aria:td.getAttribute('aria-label')}));};
const values=async(page,label)=>cells(page,label).evaluateAll(es=>es.map(td=>td.querySelector('input')?.value??td.textContent.match(/^[?\d.,]+/)?.[0]??td.textContent));
try{
 await after.page.waitForTimeout(1200);await before.page.waitForTimeout(400);
 const sale=await tableValue(after.page,'Venta neta proyectada',10),old=await tableValue(before.page,'Venta neta proyectada',10),cost=await tableValue(after.page,'Salidas a costo',10),margin=await tableValue(after.page,'Margen estimado',10),variation=await tableValue(after.page,'Variación vs.',10);

 assert.match(old.text,/Pendiente/);assert.doesNotMatch(sale.text,/Pendiente/);assert.match(sale.text,/1[.]810/);assert.match(margin.text,/55[,.]8/);assert.doesNotMatch(variation.text,/Pendiente/);
 for(const label of ['Stock inicial','Ingresos previstos','Ajustes previstos','Salidas a costo','Stock final','Días Financieros'])assert.deepEqual(await values(after.page,label),await values(before.page,label),'Unexpected financial change: '+label);
 reports.push('October recovers REAL sales and margin; variation retains its reference availability rule; stock, receipts, adjustments, costs and financial days retain numeric values');
 await shot(after.page,'h43a1-general-2026');
 for(const button of await table(after.page).getByRole('button',{name:/Desplegar detalle/}).all())await button.click();await after.page.waitForTimeout(600);
 const text=await table(after.page).innerText();for(const name of ['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE'])assert.ok(text.includes(name));assert.ok(after.calls.some(c=>new URL(c.url).searchParams.get('detalle')==='negocio'&&new URL(c.url).searchParams.get('politica')==='real-forecast-2026'));
 const alerts=await after.page.getByRole('alert').allTextContents();assert.deepEqual(alerts,[]);reports.push('All three business disclosures use the same opt-in policy and display the four reconciled source businesses');
 await shot(after.page,'h43a1-business-2026');await after.page.setViewportSize({width:390,height:844});await shot(after.page,'h43a1-general-mobile');await after.page.setViewportSize({width:1500,height:1050});
 const bota=await setup(false,false,'badDetail');await table(bota.page).getByRole('button',{name:/Desplegar detalle de Venta/}).click();await bota.page.waitForTimeout(500);assert.match((await bota.page.getByRole('alert').allTextContents()).join(' '),/no concilia/);assert.match((await tableValue(bota.page,'Venta neta proyectada',10)).text,/1[.]810/);await bota.ctx.close();reports.push('Inconsistent business detail is unavailable with a reason, while the selected parent remains intact');
 for(const w of [before,after]){await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(650);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('2027 table, numeric results and provenance remain identical to baseline after switching years');

 for(const w of [before,after]){await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await w.page.waitForTimeout(350);await choose(w.page,'Género','MUJER');await w.page.locator('[data-inventory-provisional="true"]').waitFor();}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 for(const w of [before,after]){await choose(w.page,'Tipo','BOTIN');await w.page.waitForTimeout(400);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 reports.push('Intermediate MUJER and MUJER/BOTIN retain exact table values and provenance with the unchanged joint-inventory fixture');
 for(const w of [before,after]){await choose(w.page,'Colección','INVIERNO-2026');await w.page.waitForTimeout(650);}
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));
 const receipts=cells(after.page,'Ingresos previstos').nth(9).locator('input');await receipts.fill('10');await receipts.blur();await after.page.waitForTimeout(100);const edited=await snapshot(after.page);
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();await after.page.waitForTimeout(100);
 await bar(after.page).getByRole('button',{name:'INVIERNO-2026',exact:true}).click();await after.page.waitForTimeout(200);
 assert.deepEqual(await snapshot(after.page),edited);
 reports.push('Collection reconstruction retains exact baseline values and provenance; returning through MUJER preserves the edited receipt session');

 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}
 const report={passed:reports.length,reports,october:{sale,old,cost,margin,variation},screenshots:output,source:'Captured live Toolbox response for totals and business; unchanged bootstrap/history endpoints mocked. No browser BigQuery queries.'};writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
