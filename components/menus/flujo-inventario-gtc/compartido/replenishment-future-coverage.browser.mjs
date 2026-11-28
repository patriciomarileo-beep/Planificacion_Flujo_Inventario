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
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','text/javascript');res.end(bundles[req.url.includes('baseline')?'baseline':'after']);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><p style="font:12px system-ui;padding:8px">H4.3B.2G.2 · Reposición con cobertura futura · Capturas verificadas 24-11-2026, no consulta actual</p><div id="app"></div><script src="/bundle-'+(req.url?.includes('baseline')?'baseline':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'});
const tests=[];const all='__GTC_ALL__';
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
const cells=(page,label)=>table(page).locator('tbody > tr').filter({has:page.locator('th',{hasText:label})}).first().locator('td:not([data-semester]):not([data-annual])');
async function shot(page,name){await page.screenshot({path:join(output,name+'.png'),fullPage:true});await page.locator('[data-future-targets]').screenshot({path:join(output,name+'-panel.png')});}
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


const expected=JSON.parse(readFileSync(join(output,'results.json'),'utf8'));
const before=await setup(true),after=await setup(false);
const income=p=>p.locator('[data-income-distribution]');
const target=p=>p.locator('[data-future-targets]');
const card=(p,m)=>income(p).locator('[data-income-month="'+m+'"]');
const amount=(p,m,f)=>card(p,m).locator('[data-income-value="'+f+'"]').getAttribute('data-value');
const globals=async p=>Promise.all([10,11,12].map(async m=>[await amount(p,m,'general'),await amount(p,m,'minimum'),await amount(p,m,'additional'),await amount(p,m,'assigned'),await amount(p,m,'residual')]));
const targetRows=async p=>target(p).locator('[data-target-close]').evaluateAll(es=>es.map(e=>({month:Number(e.dataset.targetClose),stock:e.querySelector('[data-target-value="stock"]').dataset.value??null,coverage:e.querySelector('[data-target-value="coverage"]').dataset.value??null,coverageState:e.querySelector('[data-target-value="coverage"]').dataset.state,otb:e.querySelector('[data-target-value="otb"]').dataset.value??null,need:e.querySelector('[data-target-value="additional"]').dataset.value??null})));
const selectBoth=async(label,value,change=false)=>{for(const w of [before,after]){await choose(w.page,label,value,change);await w.page.waitForTimeout(170);}};
const historic=async p=>(await snapshot(p)).map(r=>({label:r.label,cells:r.cells.filter((_,i)=>i<10&&i!==6)}));
const sameHistorical=async()=>assert.deepEqual(await historic(after.page),await historic(before.page));
const check=async(gender,type)=>{
 const e=expected.views.find(x=>x.scope.gender===JSON.stringify(gender)&&x.scope.type===(type?JSON.stringify(type):all));assert.ok(e);
 await income(after.page).waitFor();await target(after.page).waitFor();
 assert.deepEqual(await globals(after.page),expected.plan.months.map(m=>[m.budget,m.minimumAssigned,m.additionalAssigned,m.assigned,m.residual]));
 for(const [id,label]of [['opening','Stock inicial'],['receipts','Ingresos previstos'],['adjustments','Ajustes previstos'],['closing','Stock final'],['financial-days','Días Financieros']])for(const m of [10,11,12]){const cell=e.rows.find(r=>r.id===id).cells[m-1];assert.equal(await numeric(after.page,label,m),cell.value===null?null:String(cell.value));}
 const rs=await targetRows(after.page);for(const row of e.targets.rows){const r=rs.find(r=>r.month===row.close.month);assert.equal(r.stock,row.stock===null?null:String(Number(row.stock)));assert.equal(r.coverage,row.coverage.days===null?null:String(row.coverage.days));assert.equal(r.coverageState,row.coverage.state);assert.equal(r.otb,row.target.otb===null?null:String(row.target.otb.value));assert.equal(r.need,row.target.additional===null?null:String(row.target.additional.value));}
 for(const label of ['Venta neta','Salidas a costo','Margen comercial'])for(const m of [10,11,12])assert.equal(await numeric(after.page,label,m),await numeric(before.page,label,m));
 await sameHistorical();return e;
};
try{
 assert.equal(await income(after.page).count(),0);assert.equal(await target(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('General Marca/Clase 2026 remains identical with no intermediate panels');
 await selectBoth('Género','MUJER');await check('MUJER');assert.match(await income(after.page).innerText(),/Ingreso mínimo/);assert.match(await income(after.page).innerText(),/Adicional por cobertura/);assert.match(await target(after.page).locator('[data-target-cohort]').innerText(),/SUBTOTAL PARCIAL 6\/8/);assert.match(await income(after.page).innerText(),/19 de 25/);for(const m of [10,11,12])assert.equal(await numeric(after.page,'Días Financieros',m),null);await shot(after.page,'h43b2g2-mujer-desktop');reports.push('MUJER uses six of eight Types, split minimum/additional/residual reconciles, DF remains pending, historical and commercial figures unchanged');
 await selectBoth('Tipo','BOTIN');await check('MUJER','BOTIN');for(const m of [10,11,12]){assert.equal(await numeric(after.page,'Ingresos previstos',m),'0');assert.equal(await numeric(after.page,'Stock final',m),await numeric(before.page,'Stock final',m));}const botinTargets=await targetRows(after.page);await shot(after.page,'h43b2g2-botin-desktop');reports.push('BOTIN receives no unjustified receipts and retains its stock and DF; future coverage uses its own costs');
 await selectBoth('Tipo','BOTA',true);await check('MUJER','BOTA');assert.equal(await numeric(after.page,'Ingresos previstos',12),'0');assert.ok(Number(await numeric(after.page,'Stock final',10))>0);assert.ok(Number(await numeric(after.page,'Stock final',11))>0);assert.equal(await numeric(after.page,'Stock final',12),'0');assert.ok(Number(await numeric(after.page,'Días Financieros',10))>0);await shot(after.page,'h43b2g2-bota-desktop');reports.push('BOTA advances November consumption to October, recalculates next minimum to zero, updates stock/DF/OTB without duplicating December receipt');
 await selectBoth('Tipo','SANDALIA',true);await check('MUJER','SANDALIA');await shot(after.page,'h43b2g2-sandalia-desktop');reports.push('SANDALIA additional receipts cover its own next-month consumption and update target panel');
 await selectBoth('Tipo','ZAPATILLA',true);await check('MUJER','ZAPATILLA');for(const m of [10,11,12])assert.equal(await numeric(after.page,'Ingresos previstos',m),'0');reports.push('ZAPATILLA consumes its own stock with no unnecessary receipt assignment');
 const global=await globals(after.page);for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'MUJER',exact:true}).click();await w.page.waitForTimeout(150);}await check('MUJER');const calls=after.calls.length;for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'ZAPATILLA',exact:true}).click();await w.page.waitForTimeout(150);}await check('MUJER','ZAPATILLA');assert.equal(after.calls.length,calls);assert.deepEqual(await globals(after.page),global);reports.push('Gender-Type-Gender navigation reuses one joint cached plan and retains parent residual without repeated queries or double assignment');
 await selectBoth('Género','UNISEX',true);await selectBoth('Tipo','ZAPATO');await check('UNISEX','ZAPATO');await target(after.page).getByText('Procedencia de la evaluación',{exact:true}).click();assert.match(await target(after.page).innerText(),/Confianza baja/);await target(after.page).getByText('Procedencia de la evaluación',{exact:true}).click();assert.match(await monthlyCell(after.page,'Ingresos previstos',10).getAttribute('title'),/Confianza comercial baja/);await shot(after.page,'h43b2g2-unisex-zapato-desktop');reports.push('UNISEX/ZAPATO remains low confidence, with separately traceable minimum and coverage receipts');
 await selectBoth('Género','MUJER',true);await selectBoth('Tipo','GUILLERMINA');await check('MUJER','GUILLERMINA');for(const m of [10,11,12]){assert.equal(await numeric(after.page,'Stock final',m),null);assert.equal(await numeric(after.page,'Ingresos previstos',m),null);}reports.push('Incomplete group remains pending with no fabricated demand, receipt or coverage');
 await selectBoth('Tipo','BOTA',true);await check('MUJER','BOTA');await after.page.setViewportSize({width:390,height:844});const boxes=await income(after.page).locator('[data-income-month]').evaluateAll(es=>es.map(e=>({y:e.getBoundingClientRect().y,right:e.getBoundingClientRect().right})));assert.ok(boxes.every(b=>b.right<=391)&&boxes[1].y>boxes[0].y);await target(after.page).scrollIntoViewIfNeeded();const box=await target(after.page).evaluate(e=>e.getBoundingClientRect().right);assert.ok(box<=391);await shot(after.page,'h43b2g2-mobile');await after.page.setViewportSize({width:1500,height:1050});reports.push('Mobile shows stacked monthly receipt split and a contained scrollable target table');
 assert.equal(await after.page.getByRole('combobox',{name:'Escenario de reposición',exact:true}).count(),0);assert.equal(await after.page.getByRole('combobox',{name:'Cobertura de reposición',exact:true}).count(),0);reports.push('One automatic proposal; no O1/O2 or coverage selector added');
 const changed=await setup(false,false,'newReal');try{await choose(changed.page,'Género','MUJER');await choose(changed.page,'Tipo','BOTIN');await target(changed.page).waitFor();assert.deepEqual(await targetRows(changed.page),botinTargets);assert.deepEqual(await globals(changed.page),global);assert.deepEqual(changed.errors,[]);}finally{await changed.ctx.close();}reports.push('New actual October cannot alter prospective October or shift the September financial cut');
 const bad=await setup(false,false,'badVersion');try{await choose(bad.page,'Género','MUJER');await target(bad.page).waitFor();assert.equal(await income(bad.page).count(),0);assert.equal(await target(bad.page).locator('[data-target-close]').count(),0);for(const m of [10,11,12])assert.equal(await numeric(bad.page,'Stock final',m),null);assert.deepEqual(bad.errors,[]);}finally{await bad.ctx.close();}reports.push('Incompatible source versions block the proposal and do not reuse previous numeric inventory');
 for(const w of [before,after]){await bar(w.page).getByRole('button',{name:'CATERPILLAR / CALZADO',exact:true}).click();await w.page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await w.page.waitForTimeout(400);}assert.equal(await income(after.page).count(),0);assert.equal(await target(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('2027 stays unchanged');
 for(const w of [before,after])await oldSelect(w.page,2026,'INVIERNO-2026','MUJER','BOTIN');assert.equal(await income(after.page).count(),0);assert.equal(await target(after.page).count(),0);assert.deepEqual(await snapshot(after.page),await snapshot(before.page));reports.push('Collection stays unchanged');
 for(const w of [before,after]){assert.deepEqual(w.errors,[]);assert.ok(w.calls.every(c=>c.method==='GET'));}reports.push('No write requests, runtime errors, persisted scenarios or extra live BigQuery reads');
 const report={passed:reports.length,reports,source:'Verified 24-Nov captures; not new BigQuery readings.',screenshots:output};writeFileSync(join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await before.ctx.close();await after.ctx.close();await browser.close();await new Promise(r=>server.close(r));}
