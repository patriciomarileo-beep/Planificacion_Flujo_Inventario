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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">Control de tooltips · Regresión visual · Capturas verificadas 24-11-2026, no consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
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
const control=p=>p.getByRole('checkbox',{name:'Mostrar tooltips',exact:true});
const tip=p=>p.locator('[data-planning-cell-tooltip]');
const details=p=>p.locator('[data-planning-details]');
const income=p=>p.locator('[data-income-distribution]');
const target=p=>p.locator('[data-future-targets]');
const cells=p=>table(p).locator('td[data-cell-details]');
const rowCells=(p,label)=>table(p).locator('tbody>tr').filter({has:p.locator('th',{hasText:label})}).first().locator('td');
const values=p=>table(p).evaluate(t=>[...t.querySelectorAll('tbody>tr')].filter(r=>r.querySelector('th')).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>({value:c.dataset.planningValue,input:c.querySelector('input')?.value,semester:c.dataset.semester,annual:c.dataset.annual,availability:c.dataset.availability}))})));
const selectBoth=async(label,value,change=false)=>{for(const w of [before,after]){await choose(w.page,label,value,change);await w.page.waitForTimeout(200);}};
const memory=p=>p.evaluate(()=>({local:{...localStorage},session:{...sessionStorage}}));
async function compare(){assert.deepEqual(await values(after.page),await values(before.page));
 if(await details(after.page).count()){
  assert.equal(await income(after.page).textContent(),await income(before.page).textContent());assert.equal(await target(after.page).textContent(),await target(before.page).textContent());
  assert.equal(await after.page.locator('[data-commercial-coverage]').textContent(),await before.page.locator('[data-commercial-coverage]').textContent());
 }
}
async function noPopup(page){await page.waitForTimeout(220);assert.equal(await tip(page).count(),0);assert.equal(await table(page).locator('td[data-cell-details][title],td[data-cell-details] [title]').count(),0);}
async function shortTooltip(page){await tip(page).waitFor();const text=await tip(page).textContent();assert.ok(text.length<650,text);assert.doesNotMatch(text,/forus-analitica|minimum-needs|matched-retrospective|h4\.2|SHA|DEAD_BEEF|quantum/i);const box=await tip(page).boundingBox(),v=page.viewportSize();assert.ok(box&&box.x>=7&&box.y>=7&&box.x+box.width<=v.width-7&&box.y+box.height<=v.height-7);return text;}
try{
 assert.equal(await control(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General Marca/Clase 2026 has no new checkbox and remains unchanged');
 await selectBoth('Género','MUJER');await compare();assert.equal(await control(after.page).count(),1);assert.equal(await control(after.page).isChecked(),false);
 const toggle=control(after.page),legend=after.page.getByLabel('Estados de la hoja',{exact:true});assert.equal(await legend.getByRole('checkbox',{name:'Mostrar tooltips'}).count(),1);
 assert.ok(await toggle.evaluate(e=>!!(e.compareDocumentPosition(document.querySelector('table.planTable'))&Node.DOCUMENT_POSITION_FOLLOWING)));
 const labels=['Venta neta','Margen comercial','Stock inicial','Ingresos previstos','Ajustes previstos','Salidas a costo','Stock final','Días Financieros'];
 for(const label of labels)for(const idx of [0,9,10,11,12,13,14]){const cell=rowCells(after.page,label).nth(idx);await cell.hover();await cell.focus();await noPopup(after.page);}
 await shot(after.page,'mujer-tooltips-desactivados');reports.push('One checkbox above the grid starts off; hover and keyboard focus open neither custom nor native provenance tooltips across historical/future cells, H2 and annual');
 const stored=await memory(after.page);await after.page.keyboard.press('Tab');await toggle.focus();assert.equal(await toggle.evaluate(e=>getComputedStyle(e).outlineStyle),'solid');await toggle.press('Space');assert.equal(await toggle.isChecked(),true);
 const df=rowCells(after.page,'Días Financieros').nth(10);await df.focus();const text=await shortTooltip(after.page);assert.match(text,/6\/8/);assert.match(text,/GUILLERMINA y SLIP ON/);assert.match(text,/provisionales/);assert.equal(await df.getAttribute('aria-describedby'),await tip(after.page).getAttribute('id'));assert.equal(await df.getAttribute('data-planning-value'),'126.94207532539161');await shot(after.page,'mujer-tooltip-breve');
 await df.press('Escape');await noPopup(after.page);await df.press('Enter');await shortTooltip(after.page);await toggle.focus();await toggle.press('Space');assert.equal(await toggle.isChecked(),false);assert.equal(await tip(after.page).count(),0);
 assert.deepEqual(await memory(after.page),stored);reports.push('Accessible checkbox Space toggles the feature; short partial DF uses exact cohort metadata, Escape/Enter work, disabling closes immediately and storage is untouched');
 const notes=after.page.locator('details').filter({has:after.page.locator(':scope>summary',{hasText:'Notas de interpretación'})}).first();await notes.locator(':scope>summary').click();
 const raw=after.page.locator('[data-cell-provenance-details]');assert.equal(await raw.count(),1);await raw.locator(':scope>summary').focus();await raw.locator(':scope>summary').press('Enter');
 const original=await df.getAttribute('data-cell-provenance');assert.ok((await raw.textContent()).includes(original));const concept=raw.locator(':scope>details').filter({has:after.page.locator(':scope>summary',{hasText:'Días Financieros'})}).first();await concept.locator(':scope>summary').click();assert.equal(await concept.locator('p').first().isVisible(),true);
 const sources=await cells(after.page).evaluateAll(es=>es.map(e=>e.dataset.cellProvenance));const content=await raw.textContent();for(const s of sources)assert.ok(content.includes(s));await notes.locator(':scope>summary').click();reports.push('Complete unchanged per-cell provenance, warnings and technical revisions remain keyboard-accessible in existing interpretation notes even with tooltips off');
 await toggle.check();for(const label of labels){const cell=rowCells(after.page,label).nth(10);await cell.hover();await shortTooltip(after.page);await after.page.keyboard.press('Escape');}await compare();reports.push('All pertinent future concepts use short source-specific summaries while values and calculation metadata stay unchanged');
 for(const idx of [13,14]){await rowCells(after.page,'Días Financieros').nth(idx).hover();assert.match(await shortTooltip(after.page),/6\/8/);await after.page.keyboard.press('Escape');}
 const sale=rowCells(after.page,'Venta neta').nth(12);await sale.hover();assert.match(await shortTooltip(after.page),/7\/8/);await after.page.keyboard.press('Escape');reports.push('H2/annual retain partial DF; December commercial scope is correctly 7/8 rather than being mislabeled as the financial 6/8');
 await selectBoth('Tipo','BOTIN');await compare();assert.equal(await control(after.page).isChecked(),true);const receipt=rowCells(after.page,'Ingresos previstos').nth(10);assert.equal(await receipt.innerText(),'0');await receipt.hover();assert.match(await shortTooltip(after.page),/No representa una recepción confirmada/);await after.page.keyboard.press('Escape');reports.push('Preference remains on in BOTIN; simulated receipt zero stays numeric and is not described as a confirmed reception');
 await selectBoth('Tipo','BOTA',true);await compare();assert.equal(await control(after.page).isChecked(),true);await rowCells(after.page,'Stock final').nth(10).hover();await shortTooltip(after.page);await after.page.keyboard.press('Escape');await control(after.page).uncheck();await rowCells(after.page,'Stock final').nth(10).hover();await noPopup(after.page);reports.push('BOTA honors the same preference and disabling restores quiet numeric cells');
 await selectBoth('Tipo','GUILLERMINA',true);await compare();assert.equal(await control(after.page).isChecked(),false);const unknown=rowCells(after.page,'Venta neta').nth(10);assert.equal(await unknown.innerText(),'—');await unknown.hover();await noPopup(after.page);await control(after.page).check();await unknown.hover();assert.match(await shortTooltip(after.page),/Falta información compatible/);await after.page.keyboard.press('Escape');reports.push('Pending values remain pending; their explanations are opt-in and do not imply demand zero');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'MUJER',exact:true}).click();await w.page.waitForTimeout(150);}await compare();assert.equal(await control(after.page).isChecked(),true);
 const calls=after.calls.length;for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'GUILLERMINA',exact:true}).click();await w.page.waitForTimeout(150);}assert.equal(after.calls.length,calls);assert.equal(await control(after.page).isChecked(),true);reports.push('Gender-Type-Gender-Type keeps the in-memory checkbox preference, confirmed path and cached reads');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'MUJER',exact:true}).click();await w.page.waitForTimeout(120);}await control(after.page).uncheck();
 const business=after.page.getByRole('button',{name:/Ver Venta neta.*por negocio/}).first();await business.click();assert.equal(await business.getAttribute('aria-expanded'),'true');const bcell=table(after.page).locator('tr[data-business-detail] td[data-cell-details]').first();if(await bcell.count()){await bcell.hover();await noPopup(after.page);}await business.click();
 await details(after.page).locator(':scope>summary').click();const hint=income(after.page).locator('[aria-describedby][tabindex="0"]').first();await hint.focus();assert.equal(await hint.getByRole('tooltip').isVisible(),true);assert.equal(await target(after.page).isVisible(),true);await details(after.page).locator(':scope>summary').click();reports.push('Business disclosures, hierarchical menus and independent panel help remain functional while cell tooltips are off');
 const mobile=await setup(false,true);try{
  await choose(mobile.page,'Género','MUJER');await choose(mobile.page,'Tipo','BOTIN');const c=control(mobile.page),cell=rowCells(mobile.page,'Ingresos previstos').nth(10);assert.equal(await c.isChecked(),false);
  await cell.scrollIntoViewIfNeeded();await cell.tap();await noPopup(mobile.page);await c.tap();assert.equal(await c.isChecked(),true);await cell.scrollIntoViewIfNeeded();await cell.tap();await shortTooltip(mobile.page);await shot(mobile.page,'movil-tooltip-activado');
  await c.tap();assert.equal(await c.isChecked(),false);assert.equal(await tip(mobile.page).count(),0);await choose(mobile.page,'Tipo','BOTA',true);assert.equal(await c.isChecked(),false);await shot(mobile.page,'movil-control-desactivado');assert.deepEqual(mobile.errors,[]);
 }finally{await mobile.ctx.close();}reports.push('Mobile tap is quiet by default, enables a compact unclipped tooltip, closes on disable and preserves off state in BOTA');
 await after.page.reload();await after.page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();await after.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await after.page.waitForTimeout(500);await choose(after.page,'Género','MUJER');assert.equal(await control(after.page).isChecked(),false);await shot(after.page,'control-inicial-escritorio');reports.push('Full page reload resets the preference to off; no new persistence is introduced');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(400);}assert.equal(await control(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('2027 and general planning remain unchanged');
 for(const w of [before,after])await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');assert.equal(await control(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('Collection reconstruction remains unchanged');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}reports.push('No runtime errors, financial changes, writes or additional live BigQuery reads');
 const report={passed:reports.length,reports,source:'Compatible 24-Nov-2026 captures; no live reads',screenshots:output};writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
