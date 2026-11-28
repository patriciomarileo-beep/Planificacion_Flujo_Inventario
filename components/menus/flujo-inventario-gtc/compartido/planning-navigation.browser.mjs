import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3]||!process.argv[4])throw Error('Usage: node planning-navigation.browser.mjs <current-reader.json> <legacy-replay.json> <before-change-source-folder> [capture-folder]');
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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const tests=[];const all='__GTC_ALL__';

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
async function setup(baseline,touch=false){
 const ctx=await browser.newContext({viewport:{width:touch?390:1500,height:1050},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,locale:'es-CL',timezoneId:'America/Santiago'}),calls=[],errors=[];
 await ctx.addInitScript(at=>{const D=Date;window.Date=class extends D{constructor(...a){super(...(a.length?a:[at]));}static now(){return new D(at).valueOf();}};},data.fetchedAt);
 await ctx.route('**/api/**',async route=>{const request=route.request(),u=new URL(request.url());calls.push({url:request.url(),method:request.method()});if(request.method()!=='GET')return route.fulfill({status:405,body:'Writes forbidden'});
 try{let body;
 if(u.searchParams.get('detalle')==='reconstruccion-2026')body=data;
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
const table=page=>page.locator('[data-gtc-aggregate] table.planTable:visible').first();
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
try{
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General 2026: full numeric/provenance parity');
 assert.equal(await after.page.locator('.gtcPlanningFilters select:visible').count(),2); // Class and year; brand is an existing combobox button.
 await after.page.waitForTimeout(350);
 const generalSnapshot=await snapshot(after.page);
 const readCount=after.calls.length;
 await bar(after.page).getByRole('button',{name:'Género',exact:true}).click();
 await after.page.getByRole('dialog').getByRole('combobox').selectOption(JSON.stringify('HOMBRE'));
 await after.page.getByRole('button',{name:'Cancelar',exact:true}).click();
 assert.equal(await bar(after.page).getAttribute('data-navigation-level'),'general');
 assert.equal(after.calls.length,readCount);reports.push('Draft/Cancel and opening picker do not read sources');
 await bar(after.page).getByRole('button',{name:'Género',exact:true}).focus();
 await bar(after.page).getByRole('button',{name:'Género',exact:true}).press('Enter');
 await after.page.getByRole('dialog').getByRole('combobox').press('Escape');
 assert.equal(await after.page.getByRole('dialog').count(),0);
 assert.equal(await bar(after.page).getByRole('button',{name:'Género',exact:true}).evaluate(e=>e===document.activeElement),true);
 reports.push('Keyboard open/Escape restores focus');
 await choose(after.page,'Género','MUJER');
 assert.equal(await after.page.locator('table.planTable:visible').count(),1);
 assert.equal(await after.page.locator('table.planTable').count(),1,'No duplicate hidden financial grid');

 await after.page.locator('[data-planning-intermediate] td[data-availability="observed"]').first().waitFor();
 assert.equal(await after.page.locator('[data-planning-intermediate] tbody>tr').filter({has:after.page.locator('th')}).count(),13);
 assert.match(await after.page.locator('[data-planning-intermediate]').innerText(),/Vista por Género/);
 assert.equal(await after.page.locator('[data-planning-intermediate] td[data-availability="not-connected"] input').count(),0);
 const genderRows=await after.page.locator('[data-planning-intermediate] tbody>tr').evaluateAll(rs=>rs.map(r=>({text:r.querySelector('th')?.textContent,values:[...r.querySelectorAll('td[data-planning-value]')].map(c=>+c.dataset.planningValue)})));
 const expectedGender=data.commercial.filter(r=>r.year===2026&&r.month===1&&r.gender==='MUJER').reduce((n,r)=>n+r.sales,0);
 assert.ok(Math.abs(genderRows.find(r=>r.text.startsWith('Venta neta observada')).values[0]-expectedGender)<1e-6);
 reports.push('Gender grid: eleven concepts, exact observed sales, unavailable financial values');
 await shot(after.page,'intermediate-gender-desktop');

 await choose(after.page,'Tipo','BOTIN');
 assert.equal(await after.page.locator('table.planTable:visible').count(),1);
 assert.equal(await after.page.locator('table.planTable').count(),1,'No duplicate hidden financial grid');

 assert.match(await after.page.locator('[data-planning-intermediate]').innerText(),/Vista por Género \/ Tipo/);
 assert.equal(await after.page.locator('[data-planning-intermediate] td[data-availability="loading"]').count()>0,true);
 await after.page.locator('[data-planning-intermediate] td[data-availability="observed"]').first().waitFor();
 const typeValue=await after.page.locator('[data-planning-intermediate] tbody>tr').filter({has:after.page.locator('th',{hasText:'Venta neta observada'})}).locator('td[data-planning-value]').first().getAttribute('data-planning-value');
 const expectedType=data.commercial.filter(r=>r.year===2026&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN').reduce((n,r)=>n+r.sales,0);
 assert.ok(Math.abs(+typeValue-expectedType)<1e-6);
 assert.equal(await after.page.locator('[data-planning-intermediate] table input').count(),0);
 await after.page.setViewportSize({width:390,height:844});await shot(after.page,'intermediate-type-mobile');
 assert.ok(await bar(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
 await after.page.setViewportSize({width:1500,height:1050});
 reports.push('Type grid: correct scope, loading without stale figures, read-only and mobile');

 await choose(after.page,'Colección','INVIERNO-2026');
 await table(after.page).waitFor();await after.page.waitForTimeout(550);
 await oldSelect(before.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('BOTIN route: full table, states and provenance equal baseline');
 assert.equal(await table(after.page).locator('button',{hasText:'Por negocio'}).count(),3);
 assert.equal((await snapshot(after.page)).filter(r=>!r.label.includes('PLAN COMERCIAL')&&!r.label.includes('FLUJO DE INVENTARIO')).length,11);
 assert.equal(await bar(after.page).evaluate(e=>e.previousElementSibling?.classList.contains('sectionHeading')&&e.nextElementSibling?.classList.contains('planLegend')),true);
 await shot(after.page,'navigation-2026-desktop');
 const stable=await snapshot(after.page);
 const receipt=cells(after.page,'Ingresos previstos').nth(9).locator('input');
 await receipt.fill('10');await receipt.blur();await after.page.waitForTimeout(100);
 assert.equal(await receipt.inputValue(),'10');
 const edited=await snapshot(after.page);
 await bar(after.page).getByRole('button',{name:'MUJER',exact:true}).click();
 assert.equal(await bar(after.page).getAttribute('data-navigation-level'),'gender');
 assert.equal(await after.page.locator('table.planTable:visible').count(),1);
 assert.equal(await after.page.locator('table.planTable').count(),1,'No duplicate hidden financial grid');

 const confirmedRoute=['MUJER','BOTIN','INVIERNO-2026'];
 for(const label of confirmedRoute)assert.equal(await bar(after.page).getByRole('button',{name:label,exact:true}).isVisible(),true);
 assert.equal(await bar(after.page).locator('[data-navigation-position="future"]').count(),2);
 let parentScope=JSON.parse(await after.page.locator('[data-planning-intermediate]').getAttribute('data-commercial-scope'));
 assert.equal(parentScope.gender,JSON.stringify('MUJER'));assert.equal(parentScope.type,all);assert.equal(parentScope.collection,all);
 await shot(after.page,'retained-route-gender-desktop');
 await after.page.setViewportSize({width:390,height:844});await shot(after.page,'retained-route-gender-mobile');
 assert.ok(await bar(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
 await after.page.setViewportSize({width:1500,height:1050});
 await bar(after.page).getByRole('button',{name:'INVIERNO-2026',exact:true}).click();await after.page.waitForTimeout(200);
 assert.equal(await after.page.getByRole('dialog').count(),0);
 assert.deepEqual(await snapshot(after.page),edited);reports.push('MUJER retains full route, masks descendants and returns directly to edited Collection');
 await bar(after.page).getByRole('button',{name:'BOTIN',exact:true}).click();await after.page.waitForTimeout(100);
 parentScope=JSON.parse(await after.page.locator('[data-planning-intermediate]').getAttribute('data-commercial-scope'));
 assert.equal(parentScope.gender,JSON.stringify('MUJER'));assert.equal(parentScope.type,JSON.stringify('BOTIN'));assert.equal(parentScope.collection,all);
 assert.equal(await bar(after.page).getByRole('button',{name:'INVIERNO-2026',exact:true}).isVisible(),true);
 assert.equal(await bar(after.page).locator('[data-navigation-position="future"]').count(),1);
 await bar(after.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await after.page.waitForTimeout(100);
 assert.deepEqual(await snapshot(after.page),generalSnapshot);
 for(const label of confirmedRoute)assert.equal(await bar(after.page).getByRole('button',{name:label,exact:true}).isVisible(),true);
 assert.equal(await bar(after.page).locator('[data-navigation-position="future"]').count(),3);
 const routeText=await bar(after.page).innerText();
 await bar(after.page).getByRole('button',{name:'Cambiar Género',exact:true}).click();
 await after.page.getByRole('dialog').getByRole('combobox').selectOption(JSON.stringify('HOMBRE'));
 await after.page.getByRole('dialog').getByRole('button',{name:'Cancelar'}).click();
 assert.equal(await bar(after.page).innerText(),routeText);assert.equal(await bar(after.page).getAttribute('data-navigation-level'),'general');
 await bar(after.page).getByRole('button',{name:'INVIERNO-2026',exact:true}).click();await after.page.waitForTimeout(200);
 assert.deepEqual(await snapshot(after.page),edited);reports.push('General and Type preserve the route; direct forward navigation and Cancel preserve sessions');

 await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
 await after.page.waitForTimeout(100);assert.deepEqual(await snapshot(after.page),stable);reports.push('Restore recovers original financial scenario');
 await choose(after.page,'Tipo','BOTA',true);
 await choose(after.page,'Colección','INVIERNO-2026');await after.page.waitForTimeout(200);
 await oldSelect(before.page,2026,'INVIERNO-2026','MUJER','BOTA');
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('BOTA retains valid zeros and legitimate pending values, without inherited edits');
 for(const w of[before,after]){
  await advanced(w.page);
  const details=w.page.getByText('Supuestos del escenario estimado',{exact:true});if(!await details.evaluate(e=>e.parentElement.open))await details.click();
  await w.page.getByLabel('Escenario de estimación 2026',{exact:true}).selectOption('retrospective-2026');
 }
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('Experimental BOTA scenario equals baseline');
 await after.page.setViewportSize({width:390,height:844});await shot(after.page,'navigation-2026-mobile');
 assert.ok(await bar(after.page).evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));reports.push('Mobile navigation fits viewport');
 await after.page.setViewportSize({width:1500,height:1050});
 await choose(after.page,'Género','HOMBRE',true);
 await bar(after.page).getByRole('button',{name:await bar(after.page).getByRole('button',{name:'Tipo',exact:true}).count()?'Tipo':'Cambiar Tipo',exact:true}).click();
 let changedScope=JSON.parse(await after.page.locator('[data-planning-intermediate]').getAttribute('data-commercial-scope'));
 assert.equal(changedScope.gender,JSON.stringify('HOMBRE'));assert.equal(changedScope.type,all);assert.equal(changedScope.collection,all);
 const opts=await after.page.getByRole('dialog').getByRole('combobox').locator('option').evaluateAll(es=>es.map(e=>e.value));
 const available=[...combos.values()].filter(r=>r.gender==='HOMBRE').map(r=>JSON.stringify(r.type));
 assert.ok(opts.every(x=>available.includes(x)));
 await after.page.getByRole('dialog').getByRole('button',{name:'Cancelar'}).click();reports.push('Changed gender filters child catalogue options');
 await bar(after.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();
 await after.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');
 await after.page.waitForTimeout(450);
 assert.equal(await bar(after.page).getAttribute('data-navigation-level'),'general');
 await advanced(after.page);
 // Reuse the existing Collection-only planning path through compatible filters.
 await after.page.getByLabel('Colección',{exact:true}).selectOption(JSON.stringify('INVIERNO-2027'));
 await after.page.waitForTimeout(650);
 assert.equal(await after.page.locator('[data-segment-reconstruction]:visible').count(),0);
 assert.equal(await after.page.locator('[data-gtc-collection-plan]:visible').count(),1);

 await legacyOption(before.page,'Colecci\u00f3n',all);
 await legacyOption(before.page,'G\u00e9nero',all);
 await legacyOption(before.page,'Tipo',all);
 await before.page.getByRole('combobox',{name:/A\u00f1o planificado/}).selectOption('2027');
 await legacyOption(before.page,'Colecci\u00f3n',JSON.stringify('INVIERNO-2027'));
 await before.page.waitForTimeout(650);
 assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('2027 Collection table and provenance equal baseline');

 await bar(after.page).getByRole('button',{name:'INVIERNO-2027',exact:true}).click();
 assert.equal(await after.page.locator('[data-gtc-collection-plan]:visible').count(),1);reports.push('Active compatibility breadcrumb preserves Collection-only planning');
 await shot(after.page,'navigation-2027-desktop');reports.push('2027 Collection planning remains available without activating 2026 reconstruction');
 await after.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await after.page.waitForTimeout(200);
 assert.equal(await bar(after.page).getAttribute('data-navigation-level'),'general'); // HOMBRE route was explicitly returned to General.
 await choose(after.page,'Género','MUJER');await choose(after.page,'Tipo','BOTA');await choose(after.page,'Colección','INVIERNO-2026');await after.page.waitForTimeout(200);
 await advanced(after.page);
 assert.equal(await after.page.getByLabel('Escenario de estimación 2026',{exact:true}).inputValue(),'retrospective-2026');
 reports.push('Scenario session remains isolated across years and branches');

 const keds=await after.ctx.newPage();await keds.goto(origin+'/?keds=1');
 await keds.locator('[data-planning-intermediate] td[data-availability="no-records"]').first().waitFor();
 assert.equal(await keds.locator('table.planTable:visible').count(),1);
 assert.equal(await keds.locator('td[data-planning-value]').count(),0);
 assert.ok(await keds.locator('td[data-availability="not-connected"]').count()>0);
 assert.match(await keds.locator('[data-planning-intermediate]').innerText(),/KEDS/);
 await shot(keds,'intermediate-keds-no-records');await keds.close();
 reports.push('KEDS empty-response fixture: one grid, no borrowed figures, no-records distinct from unconnected');
 assert.equal(after.calls.some(r=>r.method!=='GET'),false);
 assert.deepEqual(after.errors,[]);assert.deepEqual(before.errors,[]);
 console.log(JSON.stringify({passed:reports.length,checks:reports,errors:after.errors,fixture:data.fetchedAt,allApiReadsMocked:true,images:['retained-route-gender-desktop.png','retained-route-gender-mobile.png','intermediate-gender-desktop.png','intermediate-type-mobile.png','intermediate-keds-no-records.png','navigation-2026-desktop.png','navigation-2026-mobile.png','navigation-2027-desktop.png']},null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
