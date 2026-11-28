import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
if(!process.argv[2]||!process.argv[3])throw Error('Usage: node segment-reconstruction-2026.browser.mjs <current-reader.json> <legacy-replay.json>');
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const data=JSON.parse(readFileSync(process.argv[2],'utf8')),actual=JSON.parse(readFileSync(process.argv[3],'utf8'));
assert.equal(data.source,'bigquery');assert.equal(data.kind,'reconstruction-2026');assert.deepEqual(data.errors,{});
const project=process.cwd(),auxiliary=createRequire(resolve(project,'../forus-intelligence-dashboard/package.json'));
const {build}=auxiliary('esbuild'),{chromium}=auxiliary('playwright');
const legacy=readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/commercial-distribution.real.browser.mjs'),'utf8');
const fixtureCode=legacy.slice(legacy.indexOf('const versions='),legacy.indexOf('const browser=await chromium.launch'));
const getLegacy=new Function('actual',fixtureCode+'\nreturn {responseFor,controlledResponseFor};')(actual);
const combos=new Map();for(const r of data.commercial){const k=JSON.stringify([r.collection,r.gender,r.type]);if(!combos.has(k))combos.set(k,{brand:data.brand,className:data.className,collection:r.collection,gender:r.gender,type:r.type,years:[]});combos.get(k).years.push(r.year);}
const entry="import React from 'react';import{createRoot}from'react-dom/client';import{FlujoInventarioGtc}from'./components/menus/flujo-inventario-gtc/flujo-inventario-gtc';createRoot(document.getElementById('app')).render(<FlujoInventarioGtc/>);";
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
async function setup(baseline,touch=false){
 const ctx=await browser.newContext({viewport:{width:touch?390:1500,height:1050},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,locale:'es-CL',timezoneId:'America/Santiago'}),calls=[],errors=[];
 await ctx.addInitScript(at=>{const D=Date;window.Date=class extends D{constructor(...a){super(...(a.length?a:[at]));}static now(){return new D(at).valueOf();}};},data.fetchedAt);
 await ctx.route('**/api/**',async route=>{const request=route.request(),u=new URL(request.url());calls.push({url:request.url(),method:request.method()});if(request.method()!=='GET')return route.fulfill({status:405,body:'Writes forbidden'});
 try{let body;
 if(u.searchParams.get('detalle')==='reconstruccion-2026')body=data;
 else if(u.pathname==='/api/flujo-inventario-gtc/options')body={source:'bigquery',brand:data.brand,years:[2024,2025,2026],fetchedAt:data.fetchedAt,expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,combinations:[...combos.values()]};
 else if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'&&u.searchParams.get('anio')==='2024')body=getLegacy.controlledResponseFor(request.url());
 else body=getLegacy.responseFor(request.url());
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 }catch(e){errors.push(String(e));await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:String(e)})});}});
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text());});
 await page.goto(origin+'/'+(baseline?'?baseline=1':''));await page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await page.getByRole('heading',{name:baseline?'Hoja mensual 2026':'Planificación financiera estimada — 2026',exact:true}).waitFor();await page.waitForTimeout(500);
 return{ctx,page,calls,errors};
}
async function select(page,year,collection=all,gender=all,type=all,openControls=true){
 // Reset lower filters before selecting a compatible tuple.
 await page.getByLabel('Colección',{exact:true}).selectOption(all);
 await page.getByLabel('Género',{exact:true}).selectOption(all);
 await page.getByLabel('Tipo',{exact:true}).selectOption(all);
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption(String(year));
 if(collection!==all)await page.getByLabel('Colección',{exact:true}).selectOption(JSON.stringify(collection));
 if(gender!==all)await page.getByLabel('Género',{exact:true}).selectOption(JSON.stringify(gender));
 if(type!==all)await page.getByLabel('Tipo',{exact:true}).selectOption(JSON.stringify(type));
 await page.waitForTimeout(650);
 // Older functional checks explicitly reveal the relocated controls they exercise.
 if(openControls)await revealPlanningControls(page);
}
async function revealPlanningControls(page){
 for(const detail of await page.locator('[data-planning-advanced], [data-collection-planning-advanced], [data-general-planning-advanced], [data-planning-comparisons]').all()){
   const summary=detail.locator(':scope > summary');
   if(await summary.isVisible()&&!await detail.evaluate(el=>el.open))await summary.click();
 }
}

async function snap(page,omitProvenance=false){return page.locator('[data-gtc-aggregate]').evaluate((el,omit)=>{
 const tables=[...el.querySelectorAll('table.planTable')],main=el.querySelector('section[data-planning-mode] table.planTable');
 const read=table=>[...table.querySelectorAll('tbody tr')].filter(r=>r.querySelector('th')).map(r=>({label:r.querySelector('th')?.textContent,
   values:[...r.querySelectorAll('td')].map(c=>({text:(()=>{const clone=c.cloneNode(true);if(omit)clone.querySelectorAll('.srOnly').forEach(n=>n.remove());return clone.textContent;})(),
     value:c.querySelector('input')?.value,disabled:c.querySelector('input')?.disabled}))}));
 return{hidden:el.hidden,rows:main?read(main):[],references:tables.filter(t=>t!==main).flatMap(read).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))};
},omitProvenance);}

async function tableShape(page) {
 return page.locator('[data-gtc-aggregate] table.planTable:visible').evaluate(table=>{
 const style=el=>{const s=getComputedStyle(el);return Object.fromEntries(['fontSize','fontFamily','lineHeight','paddingTop','paddingBottom','paddingLeft','paddingRight','backgroundColor','borderRightWidth','borderBottomWidth','fontWeight','textAlign','tableLayout'].map(k=>[k,s[k]]));};
 const primary=[...table.querySelectorAll('tbody > tr')].filter(r=>r.querySelector('th')&&!r.classList.contains('planHistoryRow')&&!r.classList.contains('planGroup'));
 return {headers:[...table.querySelectorAll('thead th')].map(th=>({text:th.querySelector('.planMonthHeading span')?.textContent??th.textContent,style:style(th),width:th.getBoundingClientRect().width})),
 rows:primary.map(r=>({label:[...r.querySelector('th').childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join('').trim(),unit:r.querySelector('th small')?.textContent.trim(),class:r.className,style:style(r.querySelector('th')),columns:r.querySelectorAll('td').length,height:r.getBoundingClientRect().height})),
 groups:[...table.querySelectorAll('tr.planGroup')].map(r=>r.textContent),
 table:style(table),width:table.getBoundingClientRect().width,scroll:getComputedStyle(table.parentElement).overflowX};
 });
}
const visibleTable=page=>page.locator('[data-gtc-aggregate] table.planTable:visible');
const rowCells=(page,label)=>visibleTable(page).locator('tbody > tr').filter({has:page.locator('th').filter({hasText:new RegExp('^'+label)})}).locator('td:not([data-semester]):not([data-annual])');

async function valueOf(cell){
 const raw=await cell.getAttribute('data-planning-value');if(raw!==null)return Number(raw);
 const input=cell.locator('input');return await input.count()?((await input.inputValue()).trim()===''?null:Number(await input.inputValue())):null;
}
const mainCells=(page,label)=>rowCells(page,label);
const near=(actual,expected,message)=>expected===null?assert.equal(actual,null,message):assert.ok(actual!==null&&Math.abs(actual-expected)<=.000001,message+': '+actual+' / '+expected);
const {reconstruct2026Segment,DEFAULT_RECONSTRUCTION_OPTIONS,COMPLETE_RECONSTRUCTION_OPTIONS}=await import('./segment-reconstruction-2026.ts');
const withoutVariation=async page=>{const state=await snap(page,true);return {...state,rows:state.rows.filter(r=>!r.label.startsWith('Variaci'))};};
const scopeFor=gender=>({brand:data.brand,className:data.className,year:2026,collection:JSON.stringify('INVIERNO-2026'),gender:JSON.stringify(gender),type:JSON.stringify('BOTIN')});
const images=[],report=[];
try{
 // H15.30: identical financial states, simpler default view, and no reads on disclosure.
 const uxBefore=await setup(true),uxAfter=await setup(false);
 const compareUx=async label=>{
   // Compare the same editing/focus state, including all formatted values and provenance.
   for(const w of[uxBefore,uxAfter]){
     await w.page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});
     await w.page.waitForTimeout(25);
   }
   assert.deepEqual(await snap(uxAfter.page),await snap(uxBefore.page),label);
 };
 const capturesUx=async label=>{
   for(const[variant,workspace]of[['before',uxBefore],['after',uxAfter]]){
     for(const[viewport,width]of[['desktop',1500],['mobile',390]]){
       await workspace.page.setViewportSize({width,height:1050});
       const heading=workspace.page.getByRole('heading',{name:new RegExp(variant==='before'?'Hoja mensual':'Planificación financiera estimada')}).last();
       await heading.scrollIntoViewIfNeeded();
       const path=join(dirname(process.argv[2]),'h1530-'+label+'-'+variant+'-'+viewport+'.png');
       await workspace.page.screenshot({path,animations:'disabled'});images.push(path);
     }
     await workspace.page.setViewportSize({width:1500,height:1050});
   }
 };
 for(const type of['BOTIN','BOTA','ZAPATILLA C/CANA']){
   for(const w of[uxBefore,uxAfter])await select(w.page,2026,'INVIERNO-2026','MUJER',type,false);
   const advanced=uxAfter.page.locator('[data-planning-advanced]');
   assert.equal(await advanced.evaluate(e=>e.open),false);
   assert.equal(await visibleTable(uxAfter.page).count(),1);
   assert.equal((await tableShape(uxAfter.page)).rows.length,11);
   assert.equal(await uxAfter.page.getByLabel('Escenario de estimación 2026',{exact:true}).inputValue(),'base');
   assert.equal(await uxAfter.page.getByLabel('Escenario de estimación 2026',{exact:true}).isVisible(),false);
   assert.equal(await uxAfter.page.getByRole('button',{name:'Revalidar fuentes',exact:true}).isVisible(),false);
   await compareUx('UX base '+type);
   if(type==='BOTIN')await capturesUx('2026-botin');
   const baseline=await snap(uxAfter.page),reads=uxAfter.calls.length;
   const summary=advanced.locator(':scope > summary');await summary.focus();await summary.press('Enter');
   assert.equal(await advanced.evaluate(e=>e.open),true);await uxAfter.page.waitForTimeout(300);
   assert.equal(uxAfter.calls.length,reads,'Opening advanced settings does not read sources');
   await summary.press('Enter');assert.equal(await advanced.evaluate(e=>e.open),false);
   assert.deepEqual(await snap(uxAfter.page),baseline,'Native collapse preserves calculation and provenance');
 }
 // Experimental selection remains visible in the compact summary, even with advanced closed.
 for(const w of[uxBefore,uxAfter]){
   await select(w.page,2026,'INVIERNO-2026','MUJER','BOTA',false);
   await revealPlanningControls(w.page);
   const summary=w.page.getByText('Supuestos del escenario estimado',{exact:true});
   if(!await summary.evaluate(e=>e.parentElement.open))await summary.click();
   await w.page.getByLabel('Escenario de estimación 2026',{exact:true}).selectOption('retrospective-2026');
 }
 const altAdvanced=uxAfter.page.locator('[data-planning-advanced]');await altAdvanced.locator(':scope > summary').click();
 assert.match(await uxAfter.page.locator('[data-active-planning-scenario]').innerText(),/retrospectiva.*Experimental/);
 await compareUx('Retrospective values and provenance unchanged with advanced closed');
 for(const w of[uxBefore,uxAfter]){
   const input=mainCells(w.page,'Ingresos previstos').nth(9).locator('input');await input.fill('10');await input.press('Tab');
 }
 await compareUx('Collapsed advanced retains editable cells');
 await altAdvanced.locator(':scope > summary').click();await altAdvanced.locator(':scope > summary').click();
 await compareUx('Toggling advanced retains edits');
 for(const w of[uxBefore,uxAfter])await w.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
 await compareUx('Restore works while advanced is closed');
 await capturesUx('2026-bota-alternative');
 // 2027 keeps explicit confirmation, generation, editable values and selective undo.
 for(const w of[uxBefore,uxAfter])await select(w.page,2027,'INVIERNO-2027',all,all,false);
 assert.equal(await uxAfter.page.locator('[data-collection-planning-advanced]').evaluate(e=>e.open),false);
 assert.equal(await uxAfter.page.getByLabel('Distribución comercial',{exact:true}).inputValue(),'conservative');
 assert.equal(await uxAfter.page.getByLabel('Distribución comercial',{exact:true}).isVisible(),false);
 await compareUx('2027 before generation');
 await capturesUx('2027-before-generation');
 for(const w of[uxBefore,uxAfter]){
   const generate=w.page.getByRole('button',{name:'Generar planificación anual',exact:true});
   await w.page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Generar planificación anual');return b&&!b.disabled;});
   await generate.click();
   assert.equal(await w.page.getByRole('group',{name:'Confirmación de planificación anual',exact:true}).isVisible(),true);
   await w.page.getByRole('button',{name:'Confirmar y generar',exact:true}).click();
   await w.page.waitForFunction(()=>document.querySelector('[aria-label="Resultado de planificación anual"]')?.textContent.includes('Planificación anual generada'));
 }
 await compareUx('2027 generated scenario matches original');
 await capturesUx('2027-generated');
 for(const w of[uxBefore,uxAfter]){
   const input=mainCells(w.page,'Ingresos previstos').nth(3).locator('input');
   await input.fill(String(Number(await input.inputValue())+10));await input.press('Tab');
 }
 await compareUx('2027 edit preserved');
 const advanced27=uxAfter.page.locator('[data-collection-planning-advanced]'),requestCount=uxAfter.calls.length;
 await advanced27.locator(':scope > summary').click();await uxAfter.page.waitForTimeout(300);
 assert.equal(uxAfter.calls.length,requestCount);await advanced27.locator(':scope > summary').click();
 await compareUx('2027 advanced collapse preserves manual decisions');
 const editedReceipt=await mainCells(uxAfter.page,'Ingresos previstos').nth(3).locator('input').inputValue();
 for(const w of[uxBefore,uxAfter])await w.page.getByRole('button',{name:'Deshacer planificación generada',exact:true}).click();
 await compareUx('2027 selective undo identical');
 assert.equal(await mainCells(uxAfter.page,'Ingresos previstos').nth(3).locator('input').inputValue(),editedReceipt,'Undo preserves the later manual receipt');
 assert.ok(uxAfter.calls.every(c=>c.method==='GET'));assert.deepEqual(uxAfter.errors,[]);
 report.push({uxSimplified:true,defaultAdvancedClosed:true,nativeKeyboardDisclosure:true,noRequestsOnDisclosure:true,baseAndAlternativeProvenanceIdentical:true,year2027GenerationConfirmationPreserved:true,selectiveUndoPreservesEdits:true});
 await uxBefore.ctx.close();await uxAfter.ctx.close();

 const before=await setup(true),after=await setup(false);
 const generalButton='Desplegar detalle de Venta neta proyectada por NEGOCIO_DETALLE';
 // Normalize the preexisting sales disclosure state in both reference workspaces.
 for(const p of[before.page,after.page]){const b=p.getByRole('button',{name:generalButton,exact:true});if(await b.getAttribute('aria-expanded')==='false')await b.click();}
 for(const[year,c,g,t]of[[2026,all,all,all],[2026,'INVIERNO-2026',all,all],[2026,'INVIERNO-2026','HOMBRE',all],[2026,'INVIERNO-2026',all,'BOTIN'],[2026,all,'HOMBRE','BOTIN'],[2027,all,all,all],[2027,'INVIERNO-2026','HOMBRE','BOTIN']]){
   await select(before.page,year,c,g,t);await select(after.page,year,c,g,t);
   assert.deepEqual(await snap(after.page),await snap(before.page),'Protected financial selection '+JSON.stringify([year,c,g,t]));
   assert.equal(await after.page.locator('[data-segment-reconstruction]').count(),0);
   tests.push({selection:[year,c,g,t],equal:true});
 }
 assert.equal(after.calls.filter(c=>c.url.includes('reconstruccion-2026')).length,0);
 await select(before.page,2026);await select(after.page,2026);
 const general=await snap(after.page),shape=await tableShape(after.page);
 assert.equal(shape.rows.length,11);
 await visibleTable(after.page).evaluate(t=>window.h156Table=t);
 const buttons=['Desplegar detalle de Venta neta proyectada por NEGOCIO_DETALLE','Desplegar detalle de Margen estimado por NEGOCIO_DETALLE','Desplegar detalle de Salidas a costo por NEGOCIO_DETALLE'];
 for(const gender of ['HOMBRE','MUJER']){
   // The existing collection-only transition auto-opens sales. Compare identical filter journeys, not a stale all-filter state.
   await select(before.page,2026,'INVIERNO-2026',gender,'BOTIN');
   const unchangedSegmentRows=await withoutVariation(before.page);
   const previousVariations=await mainCells(before.page,'Variación vs. referencia').evaluateAll(cells=>cells.map(c=>c.getAttribute('data-planning-value')));
   const previousH1=await visibleTable(before.page).locator('tbody > tr').filter({has:before.page.locator('th').filter({hasText:/^Variaci/})}).locator('td[data-semester="H1"]').getAttribute('data-planning-value');
   await select(before.page,2026);
   const generalExpanded=await Promise.all(buttons.map(name=>before.page.getByRole('button',{name,exact:true}).getAttribute('aria-expanded')));
   await select(after.page,2026,'INVIERNO-2026',gender,'BOTIN');await after.page.getByText('Supuestos y participaciones',{exact:true}).waitFor();
   assert.equal(await visibleTable(after.page).evaluate(t=>t===window.h156Table),true);
   assert.equal(await visibleTable(after.page).count(),1);
   assert.deepEqual((await tableShape(after.page)).rows.map(r=>({label:r.label,unit:r.unit,columns:r.columns,class:r.class})),shape.rows.map(r=>({label:r.label,unit:r.unit,columns:r.columns,class:r.class})));
   const protectedCells=state=>({...state,rows:state.rows.map(r=>({...r,values:/^(Stock|Ingresos|Ajustes|Días Financieros)/.test(r.label)?r.values.slice(0,9):r.values}))});
   assert.deepEqual(protectedCells(await withoutVariation(after.page)),protectedCells(unchangedSegmentRows),'Observed/historical financial rows remain identical for '+gender);
   const expected=reconstruct2026Segment(data,scopeFor(gender),COMPLETE_RECONSTRUCTION_OPTIONS);
   for(let i=0;i<12;i++){
     const m=expected.months[i],cell=mainCells(after.page,'Variación vs. referencia').nth(i);
     if(m.variation===null)assert.equal(await valueOf(cell),null);
     else near(await valueOf(cell),m.variation,'Equivalent collection variation '+gender+'/'+(i+1));
     assert.match(await cell.getAttribute('title'),/INVIERNO-2025/);
   }
   const variationRow=visibleTable(after.page).locator('tbody > tr').filter({has:after.page.locator('th').filter({hasText:/^Variaci/})});
   const h1=variationRow.locator('td[data-semester="H1"]');
   const actualH1=expected.months.slice(0,6).reduce((s,m)=>s+m.sales,0);
   const referenceH1=expected.months.slice(0,6).reduce((s,m)=>s+m.variationReferenceSales,0);
   near(await valueOf(h1),(actualH1/referenceH1-1)*100,'H1 aggregates sales '+gender);
   for(let i=0;i<11;i++)near(await valueOf(mainCells(after.page,'Variación vs. referencia').nth(i)),Number(previousVariations[i]),'January-November unchanged '+gender+'/'+(i+1));
   near(await valueOf(h1),Number(previousH1),'H1 unchanged '+gender);
   const references=Array.from({length:12},(_,i)=>data.commercial.filter(r=>r.year===2025&&r.month===i+1
      &&r.collection?.replace(/[-\s]/g,'')==='INVIERNO2025'&&r.gender===gender&&r.type==='BOTIN').reduce((s,r)=>s+r.sales,0));
   const conditional=(start,end)=>(expected.months.slice(start,end).reduce((s,m)=>s+m.sales,0)/references.slice(start,end).reduce((s,v)=>s+v,0)-1)*100;
   near(await valueOf(variationRow.locator('td[data-semester="H2"]')),conditional(6,12),'H2 full comparable sum '+gender);
   near(await valueOf(variationRow.locator('td[data-annual]')),conditional(0,12),'Annual full comparable sum '+gender);
   const december=mainCells(after.page,'Variación vs. referencia').last();
   near(await valueOf(december),conditional(11,12),'Recovered December '+gender);
   assert.match(await december.getAttribute('title'),/H15.9/);
   assert.match(await december.getAttribute('title'),/usable-with-warning/);
   assert.match(await december.getAttribute('title'),/FORECAST 2026FR/);
   assert.match(await mainCells(after.page,'Variación vs. referencia').last().getAttribute('title'),/incidencias/);
   assert.match(await mainCells(after.page,'Variación vs. referencia').nth(9).getAttribute('title'),/REAL TOOLBOX AGREGADO.*ESTIMADO/);
   assert.match(await mainCells(after.page,'Variación vs. referencia').nth(10).getAttribute('title'),/FORECAST 2026FR/);
   for(let i=0;i<9;i++){
     near(await valueOf(mainCells(after.page,'Venta neta proyectada').nth(i)),expected.months[i].sales,'Observed sale '+gender+'/'+i);
     near(await valueOf(mainCells(after.page,'Salidas a costo').nth(i)),expected.months[i].cost,'Observed cost '+gender+'/'+i);
     assert.equal(await mainCells(after.page,'Salidas a costo').nth(i).locator('input').count(),0);
   }
   near(await valueOf(mainCells(after.page,'Stock inicial').first()),expected.initial,'Opening');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').first()),expected.months[0].closing,'Visible complete modeled balance');
   assert.equal(await visibleTable(after.page).locator('[data-cell-status]').count(),0,'Compact cells: provenance is in tooltips');
   for(let i=0;i<12;i++){
     near(await valueOf(mainCells(after.page,'Stock inicial').nth(i)),expected.months[i].opening,'Default opening '+i);
     near(await valueOf(mainCells(after.page,'Ingresos previstos').nth(i)),expected.months[i].assignedReceipts,'Default receipts '+i);
     near(await valueOf(mainCells(after.page,'Ajustes previstos').nth(i)),expected.months[i].adjustmentsAttributed,'Default financial adjustment '+i);
     near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(i)),expected.months[i].closing,'Default full closure '+i);
     near(await valueOf(mainCells(after.page,'Días Financieros').nth(i)),expected.months[i].days,'Estimated financial days '+i);
     assert.equal(await mainCells(after.page,'Días Financieros').nth(i).locator('.planDaysValue > span').count(),1,'No duplicated indicator value');
     if(i&&expected.months[i-1].closing!==null)near(await valueOf(mainCells(after.page,'Stock inicial').nth(i)),await valueOf(mainCells(after.page,'Stock final proyectado').nth(i-1)),'Monthly continuity '+i);
   }
   assert.match(await mainCells(after.page,'Stock final proyectado').first().getAttribute('title'),/ajuste financiero modelado/);
   assert.match(await mainCells(after.page,'Días Financieros').first().getAttribute('title'),/ESTIMADOS/);
   await after.page.getByText('Supuestos del escenario estimado',{exact:true}).click();
   for(const [index,id]of[[0,'sales'],[1,'margin'],[2,'cost']]){
     const button=after.page.getByRole('button',{name:buttons[index],exact:true});assert.equal(await button.count(),1);
     if(await button.getAttribute('aria-expanded')==='false')await button.click();
     const children=visibleTable(after.page).locator('tr[data-business-indicator="'+id+'"]');
     assert.ok(await children.count()>0,'Actual business rows '+gender+'/'+id);
     if(id!=='margin'){
       const vals=await children.locator('td:not([data-semester]):not([data-annual])').evaluateAll(cells=>cells.map(c=>Number(c.getAttribute('data-planning-value'))));
       const count=await children.count();let total=0;for(let j=0;j<count;j++)total+=vals[j*12];
       near(total,expected.months[0][id],'Business sum '+gender+'/'+id);
     }
     await button.click();assert.equal(await children.count(),0);await button.click();
   }
   const zero=after.page.getByLabel('Aceptar cero financiero como supuesto en meses sin recepción registrada',{exact:true});
   const signed=after.page.getByLabel('Permitir ponderaciones históricas con signo',{exact:true});
   assert.equal(await zero.isChecked(),true);assert.equal(await signed.isChecked(),false);
   await zero.uncheck();assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').nth(3)),null);
   const withoutZero=reconstruct2026Segment(data,scopeFor(gender),{...COMPLETE_RECONSTRUCTION_OPTIONS,allowFinancialZero:false});
   assert.equal(withoutZero.months[3].closing,null);
   assert.equal(withoutZero.months[4].stockAnchor.kind,'recovery');
   near(await valueOf(mainCells(after.page,'Stock inicial').nth(4)),withoutZero.months[4].opening,'May independently recovers after April missing receipt');
   assert.match(await mainCells(after.page,'Stock inicial').nth(4).locator('div[title]').getAttribute('title'),/Tramo activo desde 5/);
   await zero.check();
   const adjustment=after.page.getByLabel('Método de ajustes',{exact:true});
   await adjustment.selectOption('pending');
   assert.equal(await valueOf(mainCells(after.page,'Ajustes previstos').first()),null);
   assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').first()),expected.months[0].operational);
   await adjustment.selectOption('opening');
   await signed.check();
   const complete=reconstruct2026Segment(data,scopeFor(gender),{...COMPLETE_RECONSTRUCTION_OPTIONS,signedFlows:true});
   for(let i=9;i<12;i++){
     near(await valueOf(mainCells(after.page,'Venta neta proyectada').nth(i)),complete.months[i].sales,'Estimated sale '+gender+'/'+i);
     near(await valueOf(mainCells(after.page,'Salidas a costo').nth(i)),complete.months[i].cost,'Estimated cost '+gender+'/'+i);
     near(await valueOf(mainCells(after.page,'Ingresos previstos').nth(i)),complete.months[i].assignedReceipts,'Estimated receipt '+gender+'/'+i);
     near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(i)),complete.months[i].closing,'Complete stock forecast '+gender+'/'+i);
   }
   assert.match(await mainCells(after.page,'Venta neta proyectada').nth(9).locator('div[title]').getAttribute('title'),/REAL TOOLBOX AGREGADO/);
   assert.match(await mainCells(after.page,'Venta neta proyectada').nth(10).locator('div[title]').getAttribute('title'),/2026FR/);
   for(const id of ['sales','cost'])for(const month of [1,10,11,12]){
     const children=visibleTable(after.page).locator('tr[data-business-indicator="'+id+'"]');
     const amounts=await children.evaluateAll((rs,month)=>rs.map(r=>r.querySelectorAll('td:not([data-semester]):not([data-annual])')[month-1].getAttribute('data-planning-value')),month);
     assert.ok(amounts.every(x=>x!==null));near(amounts.reduce((s,x)=>s+Number(x),0),complete.months[month-1][id],'Business reconciliation '+gender+'/'+id+'/'+month);
   }
   const receiptInput=mainCells(after.page,'Ingresos previstos').first().locator('input');
   const old=Number(await receiptInput.inputValue());await receiptInput.fill(String(old+10));await receiptInput.press('Tab');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').first()),complete.months[0].closing+10,'Local receipt edit');
   await after.page.getByRole('button',{name:'Restaurar mes Ene 2026',exact:true}).click();
   near(await valueOf(mainCells(after.page,'Stock final proyectado').first()),complete.months[0].closing,'Local receipt restore');
   const sale=mainCells(after.page,'Venta neta proyectada').nth(9).locator('input');
   await sale.fill(String(complete.months[9].sales+5));await sale.press('Tab');
   near(await valueOf(mainCells(after.page,'Venta neta proyectada').nth(9)),complete.months[9].sales+5,'Local forecast edit');
   await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
   near(await valueOf(mainCells(after.page,'Venta neta proyectada').nth(9)),complete.months[9].sales,'Forecast restore');
   const mode=after.page.getByLabel('Modo de reconstrucción',{exact:true});await mode.selectOption('identified');
   assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').first()),null);
   near(await valueOf(mainCells(after.page,'Salidas a costo').first()),expected.months[0].cost,'Identified mode actual cost');
   await mode.selectOption('simulation');
   const days=mainCells(after.page,'Días Financieros');near(await valueOf(days.last()),complete.months[11].days,'Annual cumulative indicator');
   await signed.uncheck(); // Capture the approved default positive-mix scenario, not the signed sensitivity.
   near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),expected.months[11].closing,'Default scenario restored before capture');
   for(const[name,width]of[['desktop',1500],['mobile',390]]){
     await after.page.setViewportSize({width,height:1050});await before.page.setViewportSize({width,height:1050});
     const sh=await tableShape(after.page),base=await tableShape(before.page);
     assert.deepEqual(sh.headers,base.headers,'Headers and widths '+name);
     // Numeric indicators replace pending text: compare the same CSS and require compact height, not identical glyph boxes.
     const withoutHeight=rows=>rows.map(({height,...r})=>r);
     assert.deepEqual(withoutHeight(sh.rows),withoutHeight(base.rows),'Original main row styles '+name);
     sh.rows.forEach((r,i)=>assert.ok(r.height<=base.rows[i].height,'No expanded warning lines in '+r.label+' '+name));
     report.push({viewport:name,gender,mainRowHeights:sh.rows.map(r=>({label:r.label,segment:r.height,general:base.rows.find(b=>b.label===r.label).height}))});
     assert.deepEqual(sh.groups,base.groups);
     const path=join(dirname(process.argv[2]),'h1525-'+gender+'-'+name+'.png');
     await visibleTable(after.page).locator('..').screenshot({path,animations:'disabled'});images.push(path);
     const reference=join(dirname(process.argv[2]),'h1525-general-'+name+'.png');
     await visibleTable(before.page).locator('..').screenshot({path:reference,animations:'disabled'});images.push(reference);
   }
   await after.page.setViewportSize({width:1500,height:1050});await before.page.setViewportSize({width:1500,height:1050});
   report.push({gender,opening:expected.initial,januaryClosing:expected.months[0].closing,januaryAdjustment:expected.months[0].adjustmentsAttributed,januaryDays:expected.months[0].days,decemberClosing:expected.months[11].closing,signedSensitivityDecember:complete.months[11].closing,businesses:expected.months[0].businesses.map(b=>({name:b.label,sales:b.sales,cost:b.cost})),businessSumsVerified:true,localEditAndRestore:true});
   await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
   assert.deepEqual(await Promise.all(buttons.map(name=>after.page.getByRole('button',{name,exact:true}).getAttribute('aria-expanded'))),generalExpanded,'General disclosure states remain isolated');assert.equal(await visibleTable(after.page).evaluate(t=>t===window.h156Table),true);
 }

 // H15.12: the same sheet starts at a backed later balance; previous flows are not replayed.
 for(const type of ['SLIP ON','BOTIN']){
   await select(after.page,2026,'VERANO-2026','HOMBRE',type);
   const selectedScope={brand:data.brand,className:data.className,year:2026,collection:JSON.stringify('VERANO-2026'),gender:JSON.stringify('HOMBRE'),type:JSON.stringify(type)};
   const result=reconstruct2026Segment(data,selectedScope,COMPLETE_RECONSTRUCTION_OPTIONS);
   assert.equal(result.anchor.month,7);assert.equal(result.anchorCandidates.find(a=>a.month===6).eligible,false);
   assert.equal(await after.page.locator('[data-inventory-anchor="7"]').count(),1);
   assert.equal(await visibleTable(after.page).evaluate(t=>t===window.h156Table),true);
   for(let i=0;i<12;i++){
     const opening=await valueOf(mainCells(after.page,'Stock inicial').nth(i)),closing=await valueOf(mainCells(after.page,'Stock final proyectado').nth(i));
     if(result.months[i].opening===null)assert.equal(opening,null);else near(opening,result.months[i].opening,'Summer opening '+type+'/'+i);
     if(result.months[i].closing===null)assert.equal(closing,null);else near(closing,result.months[i].closing,'Summer closing '+type+'/'+i);
     assert.equal(await valueOf(mainCells(after.page,'Días Financieros').nth(i)),null);
   }
   const input=mainCells(after.page,'Stock inicial').nth(6).locator('input');
   await input.fill(String(result.initial+1));await input.press('Tab');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(6)),result.months[6].closing+1,'Local anchor opening edit');
   await after.page.getByRole('button',{name:'Restaurar mes Jul 2026',exact:true}).click();
   near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(6)),result.months[6].closing,'Local anchor restore');
   for(const name of buttons){const b=after.page.getByRole('button',{name,exact:true});const state=await b.getAttribute('aria-expanded');await b.click();assert.notEqual(await b.getAttribute('aria-expanded'),state);await b.click();}
   for(const [viewport,width]of[['desktop',1500],['mobile',390]]){
     await after.page.setViewportSize({width,height:1050});const shape=await tableShape(after.page);
     assert.equal(shape.rows.length,11);assert.equal(shape.headers.length,16);
     const path=join(dirname(process.argv[2]),'h1525-summer-'+type.replaceAll(' ','-')+'-'+viewport+'.png');
     await visibleTable(after.page).locator('..').screenshot({path,animations:'disabled'});images.push(path);
   }
   await after.page.setViewportSize({width:1500,height:1050});
   report.push({collection:'VERANO-2026',type,anchor:result.anchor,opening:result.initial,months:result.months.map(m=>({month:m.month,opening:m.opening,closing:m.closing,days:m.days}))});
   await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
 }



 // H15.18: recover June only from the independent primary anchor, with unchanged forward months.
 for(const type of ['ZAPATILLA','SLIP ON']){
   await select(after.page,2026,'VERANO-2026','HOMBRE',type);
   await select(before.page,2026,'VERANO-2026','HOMBRE',type);
   const sc={...scopeFor('HOMBRE'),collection:JSON.stringify('VERANO-2026'),type:JSON.stringify(type)};
   const expected=reconstruct2026Segment(data,sc,COMPLETE_RECONSTRUCTION_OPTIONS),june=expected.months[5];
   assert.equal(june.retroactive.status,'recovered');assert.ok(june.opening<0);
   near(await valueOf(mainCells(after.page,'Stock inicial').nth(5)),june.opening,'Retroactive June opening '+type);
   near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(5)),expected.months[6].opening,'June close equals July opening '+type);
   assert.equal(await mainCells(after.page,'Stock inicial').nth(5).locator('input').count(),0);
   assert.match(await mainCells(after.page,'Stock inicial').nth(5).getAttribute('title'),/Apertura retroestimada negativa/);
   assert.match(await mainCells(after.page,'Stock final proyectado').nth(5).getAttribute('title'),/Estimación retroactiva/);
   assert.equal(await valueOf(mainCells(after.page,'Días Financieros').nth(5)),null);
   for(let i=0;i<5;i++){
     assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').nth(i)),null);
     assert.match(await mainCells(after.page,'Venta neta proyectada').nth(i).innerText(),/—/);
   }
   for(const label of ['Stock inicial','Stock final proyectado','Ingresos previstos','Ajustes previstos','Salidas a costo','Venta neta proyectada','Margen estimado','Días Financieros']){
     for(let i=6;i<9;i++)assert.equal(await valueOf(mainCells(after.page,label).nth(i)),await valueOf(mainCells(before.page,label).nth(i)),'Existing forward number '+label+'/'+type+'/'+i);
   }
   const seed=mainCells(after.page,'Stock inicial').nth(6).locator('input');
   await seed.fill(String(expected.initial+1));await seed.press('Tab');
   assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').nth(5)),null,'Local seed is not published evidence');
   await after.page.getByRole('button',{name:'Restaurar mes Jul 2026',exact:true}).click();
   near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(5)),june.closing,'Restore independent endpoint');
   for(const[viewport,width]of[['desktop',1500],['mobile',390]]){
     await after.page.setViewportSize({width,height:1050});
     const shape=await tableShape(after.page);assert.equal(shape.rows.length,11);assert.equal(shape.headers.length,16);
     const imagePath=join(dirname(process.argv[2]),'h1525-retro-'+type.replaceAll(' ','-')+'-'+viewport+'.png');
     await visibleTable(after.page).locator('..').screenshot({path:imagePath,animations:'disabled'});images.push(imagePath);
   }
   await after.page.setViewportSize({width:1500,height:1050});
   report.push({retroactive:type,anchor:expected.anchor,months:expected.months.map(m=>({month:m.month,opening:m.opening,closing:m.closing,days:m.days,retroactive:m.retroactive}))});
 }

 // H15.14: recover the real interrupted pilot without filling missing months or cumulative costs.
 await select(after.page,2026,'INVIERNO-2026','UNISEX','BOTIN');
 const recoveryScope={...scopeFor('UNISEX'),type:JSON.stringify('BOTIN')};
 const recovered=reconstruct2026Segment(data,recoveryScope,COMPLETE_RECONSTRUCTION_OPTIONS);
 assert.deepEqual(recovered.reanchors.map(t=>t.startMonth),[8,10]);
 assert.equal(recovered.anchorCandidates.find(a=>a.month===10).eligible,true);assert.equal(recovered.months[9].reanchorEvaluation.accepted,true);
 for(let i=0;i<12;i++){
   const cell=mainCells(after.page,'Stock final proyectado').nth(i),m=recovered.months[i];
   if(m.closing===null)assert.equal(await valueOf(cell),null);else near(await valueOf(cell),m.closing,'Recovered pilot '+(i+1));
   if(i>=5)assert.equal(await valueOf(mainCells(after.page,'Días Financieros').nth(i)),null);
 }
 assert.equal(await after.page.locator('[data-reconstruction-tranches]').count(),1);
 const recoveredOpeningRow=visibleTable(after.page).locator('tbody > tr').filter({has:after.page.locator('th').filter({hasText:/^Stock inicial/})});
 assert.equal((await recoveredOpeningRow.locator('td[data-semester="H2"]').innerText()).trim(),'Parcial');
 assert.match(await mainCells(after.page,'Stock final proyectado').nth(9).getAttribute('title'),/Tramo activo desde 10/);
 for(const[viewport,width]of[['desktop',1500],['mobile',390]]){
   await after.page.setViewportSize({width,height:1050});const shape=await tableShape(after.page);
   assert.equal(shape.rows.length,11);assert.equal(shape.headers.length,16);
   const imagePath=join(dirname(process.argv[2]),'h1525-recovery-'+viewport+'.png');
   await visibleTable(after.page).locator('..').screenshot({path:imagePath,animations:'disabled'});images.push(imagePath);
 }
 await after.page.setViewportSize({width:1500,height:1050});
 // The negative September pilot must not reanchor merely because it is negative.
 const negativePilot=reconstruct2026Segment(data,scopeFor('HOMBRE'),COMPLETE_RECONSTRUCTION_OPTIONS);
 assert.equal(negativePilot.reanchors.length,0);assert.ok(negativePilot.months[8].closing<0);
 // A source revision moves the first anchor July -> August. Old opening edits are isolated.
 await select(after.page,2026,'VERANO-2026','HOMBRE','SLIP ON');
 const oldOpening=mainCells(after.page,'Stock inicial').nth(6).locator('input');
 await oldOpening.fill('77');await oldOpening.press('Tab');
 near(await valueOf(mainCells(after.page,'Stock inicial').nth(6)),77,'July edit applied before revision');
 const originalRow=data.original.find(r=>r.year===2026&&r.month===6&&r.collection?.replace(/[-\s]/g,'')==='VERANO2026');
 const savedInvalid=originalRow.invalidDates,savedVersion=data.sources.original.version;
 try{
   originalRow.invalidDates=1;data.sources.original.version='2026-11-20T00:00:00Z';
   await after.page.getByRole('button',{name:'Revalidar fuentes',exact:true}).click();
   await after.page.locator('[data-inventory-anchor="8"]').waitFor();
   const newScope={...scopeFor('HOMBRE'),collection:JSON.stringify('VERANO-2026'),type:JSON.stringify('SLIP ON')};
   const current=reconstruct2026Segment(data,newScope,COMPLETE_RECONSTRUCTION_OPTIONS);
   const revisedJuly=await valueOf(mainCells(after.page,'Stock inicial').nth(6));
   if(current.months[6].opening===null)assert.equal(revisedJuly,null);else near(revisedJuly,current.months[6].opening,'July recomputed from current August evidence');
   assert.notEqual(revisedJuly,77,'stale July edit never leaks into a new source revision');
   near(await valueOf(mainCells(after.page,'Stock inicial').nth(7)),current.initial,'New revision excludes stale July draft');
   const august=mainCells(after.page,'Stock inicial').nth(7).locator('input');await august.fill('88');await august.press('Tab');
   near(await valueOf(mainCells(after.page,'Stock inicial').nth(7)),88,'August displayed opening equals engine');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(7)),current.months[7].closing+88-current.initial,'August edit changes closure');
   await after.page.getByRole('button',{name:'Restaurar mes Ago 2026',exact:true}).click();
   near(await valueOf(mainCells(after.page,'Stock inicial').nth(7)),current.initial,'August restored from current anchor');
 }finally{
   originalRow.invalidDates=savedInvalid;data.sources.original.version=savedVersion;
 }
 await after.page.getByRole('button',{name:'Revalidar fuentes',exact:true}).click();
 await after.page.locator('[data-inventory-anchor="7"]').waitFor();
 const assumptions=after.page.getByText('Supuestos y participaciones',{exact:true});
 if(!await assumptions.evaluate(el=>el.parentElement.open))await assumptions.click();
 await after.page.getByRole('button',{name:'Restaurar supuestos',exact:true}).click();
 await select(after.page,2026,'VERANO-2026','HOMBRE','SANDALIA');
 assert.ok((await mainCells(after.page,'Stock final proyectado').allTextContents()).every(v=>v.includes('Pendiente')));
 assert.notEqual(await valueOf(mainCells(after.page,'Salidas a costo').nth(5)),null);
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),reconstruct2026Segment(data,scopeFor('MUJER'),COMPLETE_RECONSTRUCTION_OPTIONS).months[11].closing,'Protected pilot restored');
 await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
 report.push({recoveryPilot:'INVIERNO-2026/UNISEX/BOTIN',anchors:recovered.tranches.map(t=>t.startMonth),december:recovered.months[11].closing,
   decemberDays:recovered.months[11].days,revisionEditAndRestore:true,noParticipationProtected:true});


 // H15.17: contextual absence labels, unchanged values and accessible details.
 for(const [collection,gender,type]of[
   ['INVIERNO-2026','MUJER','BOTIN'],['INVIERNO-2026','MUJER','BOTA'],
   ['VERANO-2026','HOMBRE','SLIP ON'],['VERANO-2026','HOMBRE','SANDALIA'],
   ['INVIERNO-2026','UNISEX','BOTIN'],['VERANO-2026','HOMBRE','ZAPATO'],
   ['VERANO-2022','UNISEX','SLIP ON']]) {
   await select(after.page,2026,collection,gender,type);
   const sc={...scopeFor(gender),collection:JSON.stringify(collection),type:JSON.stringify(type)};
   const expected=reconstruct2026Segment(data,sc,COMPLETE_RECONSTRUCTION_OPTIONS);
   const fields=[['Venta neta proyectada','sales'],['Salidas a costo','cost'],['Stock inicial','opening'],['Ingresos previstos','assignedReceipts'],['Ajustes previstos','adjustmentsAttributed'],['Stock final proyectado','closing'],['Días Financieros','days']];
   for(const[label,field]of fields)for(let i=0;i<12;i++){
     const got=await valueOf(mainCells(after.page,label).nth(i)),want=expected.months[i][field];
     if(want===null)assert.equal(got,null,collection+'/'+gender+'/'+type+'/'+label+'/'+i);else near(got,want,'Presentation preserves '+type+'/'+field+'/'+i);
   }
   assert.equal((await tableShape(after.page)).rows.length,11);assert.equal(await visibleTable(after.page).count(),1);
   assert.equal(await visibleTable(after.page).evaluate(t=>t===window.h156Table),true);
   for(const name of buttons)assert.equal(await after.page.getByRole('button',{name,exact:true}).count(),1);
   if(type==='BOTA'){
     assert.equal((await mainCells(after.page,'Stock inicial').first().innerText()).trim(),'Pendiente');
     assert.match(await mainCells(after.page,'Stock inicial').first().getAttribute('title'),/No existe una participación histórica válida/);
     assert.doesNotMatch(await mainCells(after.page,'Stock inicial').first().getAttribute('title'),/Apertura ESTIMADA;/);
     for(const i of[9,10])assert.match(await mainCells(after.page,'Venta neta proyectada').nth(i).getAttribute('title'),/Existe información agregada.*Género\/Tipo/);
     const summary=after.page.getByText('Supuestos y participaciones',{exact:true});if(!await summary.evaluate(e=>e.parentElement.open))await summary.click();
     const candidates=after.page.getByText('Referencias candidatas no aplicadas',{exact:true});await candidates.click();
     assert.match(await candidates.locator('..').innerText(),/2024/);assert.match(await candidates.locator('..').innerText(),/Candidata no aplicada/);
     const cost=mainCells(after.page,'Salidas a costo').first().locator('span[tabindex="0"]').first();await cost.focus();assert.match(await cost.getAttribute('aria-label'),/Histórico comercial observado/);
   }
   if(collection==='VERANO-2026'&&['SLIP ON','SANDALIA'].includes(type)){
     for(let i=0;i<5;i++)for(const label of['Venta neta proyectada','Salidas a costo'])assert.equal((await mainCells(after.page,label).nth(i).innerText()).trim(),'—');
     assert.match(await mainCells(after.page,'Venta neta proyectada').first().getAttribute('title'),/No equivale a venta cero/);
     assert.match(await mainCells(after.page,'Stock inicial').first().getAttribute('title'),type==='SLIP ON'?/anclaje principal está en julio/:/participación histórica/);
   }
   if(collection==='VERANO-2026'&&type==='SANDALIA'){
     const summary=after.page.getByText('Supuestos y participaciones',{exact:true});if(!await summary.evaluate(e=>e.parentElement.open))await summary.click();
     const candidate=after.page.getByText('Referencias candidatas no aplicadas',{exact:true});await candidate.click();
     assert.match(await candidate.locator('..').innerText(),/7–11\/2025/);
     assert.equal(await valueOf(mainCells(after.page,'Stock inicial').first()),null);
   }
   if(collection==='VERANO-2022'){
     assert.equal(await valueOf(mainCells(after.page,'Salidas a costo').nth(2)),0);
     assert.notEqual((await mainCells(after.page,'Salidas a costo').nth(2).innerText()).trim(),'—');
     assert.match(await mainCells(after.page,'Salidas a costo').nth(2).getAttribute('title'),/Importe cero registrado/);
   }
   if(collection==='INVIERNO-2026'&&type==='BOTIN'&&gender==='MUJER'){
     const receipt=mainCells(after.page,'Ingresos previstos').nth(3);
     near(await valueOf(receipt),0,'Financial assumed zero');assert.match(await receipt.locator('div[title]').getAttribute('title'),/Cero utilizado como supuesto/);
   }
   for(const [viewport,width]of[['desktop',1500],['mobile',390]]){
     await after.page.setViewportSize({width,height:1050});
     const imagePath=join(dirname(process.argv[2]),'h1525-'+collection+'-'+gender+'-'+type.replaceAll(' ','-')+'-'+viewport+'.png');
     await visibleTable(after.page).locator('..').screenshot({path:imagePath,animations:'disabled'});images.push(imagePath);
   }
   await after.page.setViewportSize({width:1500,height:1050});
   report.push({presentationPilot:[collection,gender,type],allAmountsUnchanged:true});
 }
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),reconstruct2026Segment(data,scopeFor('MUJER'),COMPLETE_RECONSTRUCTION_OPTIONS).months[11].closing,'BOTIN after BOTA restored');
 await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
 // Native details are reachable by touch without relying on hover.
 const touch=await setup(false,true);
 await select(touch.page,2026,'INVIERNO-2026','MUJER','BOTA');
 const detail=touch.page.getByText('Conciliación y procedencia del segmento · Solo lectura',{exact:true});await detail.tap();
 const stateDetail=touch.page.getByText('Estados de las celdas · 1/2026',{exact:true});await stateDetail.tap();
 assert.match(await stateDetail.locator('..').innerText(),/No existe una participación histórica válida/);

 await select(touch.page,2026,'VERANO-2026','HOMBRE','ZAPATILLA');
 const retroDetail=touch.page.getByText('Reconstrucción retroactiva pre-ancla',{exact:true});
 const mobileBounds=await touch.page.evaluate(()=>({width:document.documentElement.clientWidth,content:document.documentElement.scrollWidth}));
 assert.ok(mobileBounds.content<=mobileBounds.width+1,'Expanded advanced controls fit the mobile viewport');
 const assumptionsTouch=touch.page.getByText('Supuestos y participaciones',{exact:true});
 if(!await assumptionsTouch.evaluate(el=>el.parentElement.open))await assumptionsTouch.tap();
 await retroDetail.tap();assert.match(await retroDetail.locator('..').innerText(),/Apertura retroestimada negativa/);
 const retroOpening=mainCells(touch.page,'Stock inicial').nth(5).locator('span[tabindex="0"]').first();
 await retroOpening.focus();assert.match(await retroOpening.getAttribute('aria-label'),/Estimación retroactiva/);
 // Keep the concept column and scroll to the newly recovered month on a real touch viewport.
 await visibleTable(touch.page).locator('..').evaluate(el=>{el.scrollLeft=400;});
 const mobileJune=join(dirname(process.argv[2]),'h1525-retro-junio-mobile-scroll.png');
 await visibleTable(touch.page).locator('..').screenshot({path:mobileJune,animations:'disabled'});images.push(mobileJune);

 assert.ok(touch.calls.every(c=>c.method==='GET'));assert.deepEqual(touch.errors,[]);await touch.ctx.close();

 // H15.27: a Collection-wide seasonal zero needs no GT share; other pending concepts stay pending.
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTA');
 const botaReceipt=mainCells(after.page,'Ingresos previstos').nth(9).locator('input');
 for(const i of[9,10,11]){
   assert.equal(await mainCells(after.page,'Ingresos previstos').nth(i).locator('input').inputValue(),'0');
   assert.match(await mainCells(after.page,'Ingresos previstos').nth(i).locator('input').locator('..').getAttribute('title'),/Supuesto estacional/);
   for(const label of['Stock inicial','Stock final proyectado','Días Financieros','Ajustes previstos'])assert.equal(await valueOf(mainCells(after.page,label).nth(i)),null);
 }
 for(const i of[9,10])for(const label of['Venta neta proyectada','Salidas a costo'])assert.equal(await valueOf(mainCells(after.page,label).nth(i)),null);
 await botaReceipt.fill('10');await botaReceipt.press('Tab');
 assert.equal(await botaReceipt.inputValue(),'10');
 assert.match(await botaReceipt.locator('..').getAttribute('title'),/SUPUESTO MANUAL LOCAL/);
 for(const label of['Stock inicial','Stock final proyectado','Días Financieros'])assert.equal(await valueOf(mainCells(after.page,label).nth(9)),null);
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 assert.equal(await mainCells(after.page,'Ingresos previstos').nth(9).locator('input').inputValue(),'0');
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTA');
 assert.equal(await botaReceipt.inputValue(),'10','The local segment draft remains isolated');
 await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
 assert.equal(await botaReceipt.inputValue(),'0');
 assert.match(await botaReceipt.locator('..').getAttribute('title'),/Supuesto estacional/);
 // A new source revision with insufficient evidence removes the automatic seasonal zero.
 const receiptEvidence=data.receipts,receiptVersion=data.sources.receipts.version;
 try{
   data.receipts=data.receipts.filter(r=>!(r.year===2024&&r.month===10));
   data.sources.receipts.version='2026-11-20T12:00:00.000Z';
   await after.page.getByRole('button',{name:'Revalidar fuentes',exact:true}).click();
   await after.page.waitForFunction(()=>{const row=[...document.querySelectorAll('[data-gtc-aggregate] table.planTable tbody tr')].find(r=>r.querySelector('th')?.textContent.startsWith('Ingresos previstos'));return row?.querySelectorAll('td:not([data-semester]):not([data-annual])')[9]?.querySelector('input')?.value==='';});
   assert.equal(await botaReceipt.inputValue(),'');
 }finally{data.receipts=receiptEvidence;data.sources.receipts.version=receiptVersion;}
 await after.page.getByRole('button',{name:'Revalidar fuentes',exact:true}).click();
 await after.page.waitForFunction(()=>{const row=[...document.querySelectorAll('[data-gtc-aggregate] table.planTable tbody tr')].find(r=>r.querySelector('th')?.textContent.startsWith('Ingresos previstos'));return row?.querySelectorAll('td:not([data-semester]):not([data-annual])')[9]?.querySelector('input')?.value==='0';});
 assert.equal(await botaReceipt.inputValue(),'0','Revalidated evidence restores the automatic seasonal assumption');
 for(const[viewport,width]of[['desktop',1500],['mobile',390]]){
   await after.page.setViewportSize({width,height:1050});
   const wrap=visibleTable(after.page).locator('..');await wrap.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
   const path=join(dirname(process.argv[2]),'h1527-bota-'+viewport+'-q4.png');
   await wrap.screenshot({path,animations:'disabled'});images.push(path);
 }
 await after.page.setViewportSize({width:1500,height:1050});
 report.push({seasonalZeroWithoutGtShare:true,botaStockAndForecastStillPending:true,directSegmentReceiptEdit:10,restoreSeasonalZero:true,sourceRevisionRevalidated:true});

 // H15.23: an empty saved plan never prevents generation; manual simulation remains optional.
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTIN');
 const futureDetails=after.page.getByText('Supuestos del escenario estimado',{exact:true});
 if(!await futureDetails.evaluate(e=>e.parentElement.open))await futureDetails.click();
 const baseMode=after.page.getByLabel('Base de movimientos futuros',{exact:true});
 assert.equal(await baseMode.inputValue(),'automatic');
 assert.equal(await baseMode.locator('option[value="saved"]').evaluate(e=>e.disabled),true);
 const receipt10=mainCells(after.page,'Ingresos previstos').nth(9).locator('input');
 const adjustment10=mainCells(after.page,'Ajustes previstos').nth(9).locator('input');
 assert.equal(await receipt10.inputValue(),'0');assert.equal(await adjustment10.inputValue(),'0');
 await receipt10.fill('12');await receipt10.press('Tab');
 await adjustment10.fill('-3');await adjustment10.press('Tab');
 const futureBase=reconstruct2026Segment(data,scopeFor('MUJER'),COMPLETE_RECONSTRUCTION_OPTIONS);
 near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(9)),futureBase.months[9].opening+12-3-futureBase.months[9].cost,'Explicit GT receipt and signed adjustment, applied once');
 assert.match(await adjustment10.locator('..').getAttribute('title'),/SUPUESTO MANUAL LOCAL/);
 await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
 assert.equal(await receipt10.inputValue(),'0');assert.equal(await adjustment10.inputValue(),'0');
 near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(9)),futureBase.months[9].closing,'Restored automatic seasonal stock');
 assert.match(await receipt10.locator('..').getAttribute('title'),/Supuesto estacional/);
 assert.match(await receipt10.locator('..').getAttribute('title'),/supuesto provisional de reconstrucción/);
 assert.equal(await after.page.locator('[data-seasonal-receipt-assumption]').count(),1);
 const seasonal=after.page.getByLabel('Usar cero estacional provisional cuando existe respaldo histórico suficiente',{exact:true});
 assert.equal(await seasonal.isChecked(),true);await seasonal.uncheck();
 assert.equal(await receipt10.inputValue(),'');assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').nth(9)),null);
 await seasonal.check();assert.equal(await receipt10.inputValue(),'0');
 near(await valueOf(mainCells(after.page,'Stock final proyectado').nth(9)),futureBase.months[9].closing,'Seasonal evidence restored');
 await after.page.getByLabel('Supuesto de ajustes futuros',{exact:true}).selectOption('pending');
 assert.equal(await adjustment10.inputValue(),'');
 await after.page.getByLabel('Supuesto de ajustes futuros',{exact:true}).selectOption('zero');
 assert.equal(await adjustment10.inputValue(),'0');
 await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
 for(const[viewport,width]of[['desktop',1500],['mobile',390]]){
   await select(after.page,2026,'INVIERNO-2026','MUJER','BOTIN');await after.page.setViewportSize({width,height:1050});
   const wrap=visibleTable(after.page).locator('..');await wrap.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
   const path=join(dirname(process.argv[2]),'h1525-main-'+viewport+'-q4.png');
   await wrap.screenshot({path,animations:'disabled'});images.push(path);
 }
 await after.page.setViewportSize({width:1500,height:1050});await select(after.page,2026);
 assert.deepEqual(await snap(after.page),general);
 report.push({automaticWithoutSavedPlan:true,automaticSeasonalZero:true,manualPendingReceiptAndSignedAdjustment:true,restoreAutomaticBase:true});

 // H15.29: the same sheet renders two independent scenario sessions.
 const alternateOptions={...COMPLETE_RECONSTRUCTION_OPTIONS,scenarioMode:'retrospective-2026'};
 const chooseScenario=async mode=>{
   const summary=after.page.getByText('Supuestos del escenario estimado',{exact:true});
   if(!await summary.evaluate(e=>e.parentElement.open))await summary.click();
   await after.page.getByLabel('Escenario de estimación 2026',{exact:true}).selectOption(mode);
   await after.page.waitForTimeout(150);
 };
 const scenarioCaptures=async mode=>{
   for(const[viewport,width]of[['desktop',1500],['mobile',390]]){
     await after.page.setViewportSize({width,height:1050});
     const wrap=visibleTable(after.page).locator('..');await wrap.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
     const path=join(dirname(process.argv[2]),'h1529-bota-'+mode+'-'+viewport+'.png');
     await wrap.screenshot({path,animations:'disabled'});images.push(path);
   }
   await after.page.setViewportSize({width:1500,height:1050});
 };
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTA');
 assert.equal(await after.page.getByLabel('Escenario de estimación 2026',{exact:true}).inputValue(),'base');
 const newBotaScope={...scopeFor('MUJER'),type:JSON.stringify('BOTA')};
 const alternateBota=reconstruct2026Segment(data,newBotaScope,alternateOptions);
 assert.equal(alternateBota.reference.valid,true);assert.ok(alternateBota.months.every(m=>m.closing!==null&&m.days!==null));
 await scenarioCaptures('base');
 const localBaseReceipt=mainCells(after.page,'Ingresos previstos').nth(9).locator('input');
 await localBaseReceipt.fill('10');await localBaseReceipt.press('Tab');
 await chooseScenario('retrospective-2026');
 assert.equal(await after.page.locator('[data-retrospective-scenario]').count(),1);
 assert.equal(await localBaseReceipt.inputValue(),'0','Base edit must not enter alternative');
 for(const[label,field]of[['Stock inicial','opening'],['Venta neta proyectada','sales'],['Salidas a costo','cost'],['Stock final proyectado','closing'],['Días Financieros','days']])
   for(let i=0;i<12;i++)near(await valueOf(mainCells(after.page,label).nth(i)),alternateBota.months[i][field],'Alternative BOTA '+field+'/'+i);
 assert.match(await mainCells(after.page,'Stock inicial').first().locator('input').locator('..').getAttribute('title'),/1–9\/2026/);
 assert.match(await mainCells(after.page,'Venta neta proyectada').nth(9).locator('input').locator('..').getAttribute('title'),/Respaldo conjunto/);
 await localBaseReceipt.fill('12');await localBaseReceipt.press('Tab');
 near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),alternateBota.months[11].closing+12,'Alternative direct receipt edit once');
 await chooseScenario('base');assert.equal(await localBaseReceipt.inputValue(),'10');assert.equal(await valueOf(mainCells(after.page,'Stock final proyectado').last()),null);
 await chooseScenario('retrospective-2026');assert.equal(await localBaseReceipt.inputValue(),'12');
 await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
 assert.equal(await localBaseReceipt.inputValue(),'0');near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),alternateBota.months[11].closing,'Alternative restore');
 await scenarioCaptures('alternative');
 await chooseScenario('base');await after.page.getByRole('button',{name:'Restaurar mes Oct 2026',exact:true}).click();
 assert.equal(await localBaseReceipt.inputValue(),'0');
 for(const[gender,type]of[['MUJER','BOTIN'],['MUJER','ZAPATILLA C/CANA'],['HOMBRE','BOTIN'],['UNISEX','BOTIN']]){
   await select(after.page,2026,'INVIERNO-2026',gender,type);
   const sc={...scopeFor(gender),type:JSON.stringify(type)},base=reconstruct2026Segment(data,sc,COMPLETE_RECONSTRUCTION_OPTIONS),alt=reconstruct2026Segment(data,sc,alternateOptions);
   assert.equal(await after.page.getByLabel('Escenario de estimación 2026',{exact:true}).inputValue(),'base');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),base.months[11].closing,'Default base '+type);
   await chooseScenario('retrospective-2026');
   assert.deepEqual(alt.reanchors.map(t=>t.startMonth),base.reanchors.map(t=>t.startMonth));
   for(const[label,field]of[['Stock inicial','opening'],['Venta neta proyectada','sales'],['Salidas a costo','cost'],['Stock final proyectado','closing'],['Días Financieros','days']])
     for(let i=0;i<12;i++)near(await valueOf(mainCells(after.page,label).nth(i)),alt.months[i][field],'Alternative '+gender+'/'+type+'/'+field+'/'+i);
   if(type==='ZAPATILLA C/CANA')assert.ok((await mainCells(after.page,'Variación vs. referencia').last().innerText()).includes('No comp'));
   const summary=after.page.getByText('Supuestos y participaciones',{exact:true});
   if(!await summary.evaluate(e=>e.parentElement.open))await summary.click();
   await after.page.getByRole('button',{name:'Restaurar supuestos',exact:true}).click();
   assert.equal(await after.page.getByLabel('Escenario de estimación 2026',{exact:true}).inputValue(),'retrospective-2026');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),alt.months[11].closing,'Restore selected alternative');
   await chooseScenario('base');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),base.months[11].closing,'Unchanged base restored');
 }
 for(const type of['ZAPATILLA','SLIP ON']){
   await select(after.page,2026,'VERANO-2026','HOMBRE',type);
   const sc={...scopeFor('HOMBRE'),collection:JSON.stringify('VERANO-2026'),type:JSON.stringify(type)},base=reconstruct2026Segment(data,sc,COMPLETE_RECONSTRUCTION_OPTIONS);
   await chooseScenario('retrospective-2026');
   assert.equal(await valueOf(mainCells(after.page,'Stock inicial').nth(6)),null);
   assert.match(await mainCells(after.page,'Stock inicial').nth(6).getAttribute('title'),/Ventana de Colección incompleta/);
   await chooseScenario('base');
   near(await valueOf(mainCells(after.page,'Stock final proyectado').last()),base.months[11].closing,'Seasonal base preserved '+type);
 }
 // Per-filter scenario selection and drafts never leak to a different tuple.
 await select(after.page,2026,'INVIERNO-2026','MUJER','BOTA');
 assert.equal(await after.page.getByLabel('Escenario de estimación 2026',{exact:true}).inputValue(),'base');
 assert.equal(await valueOf(mainCells(after.page,'Stock inicial').first()),null);
 await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
 report.push({alternativeScenario:true,window:'January-September 2026',scenarioEditsIsolated:true,restoreSelectedScenario:true,
   baseAndPartialAnd2027Protected:true,unsupportedCoveragePending:true,bota:{share:alternateBota.share,opening:alternateBota.initial,september:alternateBota.months[8].closing,december:alternateBota.months[11].closing,days:alternateBota.months[11].days}});

 const summer=data.commercial.find(r=>r.year===2026&&r.collection==='VERANO-2026'&&r.gender==='MUJER'&&r.type==='BOTIN');
 assert.ok(summer);await select(after.page,2026,summer.collection,summer.gender,summer.type);
 const summerScope={...scopeFor(summer.gender),collection:JSON.stringify(summer.collection),type:JSON.stringify(summer.type)};
 const summerResult=reconstruct2026Segment(data,summerScope,COMPLETE_RECONSTRUCTION_OPTIONS);
 for(let i=0;i<12;i++){const c=mainCells(after.page,'Variación vs. referencia').nth(i),m=summerResult.months[i];
  if(m.variation!==null)near(await valueOf(c),m.variation,'Summer equivalent variation '+(i+1));
  else assert.equal(await valueOf(c),null);
 }
 assert.match(await mainCells(after.page,'Variación vs. referencia').nth(3).getAttribute('title'),/VERANO-2025/);
 const unsupported=data.commercial.find(r=>r.year===2026&&r.collection==='COLEGIO-2022'&&r.gender&&r.type);
 assert.ok(unsupported);await select(after.page,2026,unsupported.collection,unsupported.gender,unsupported.type);
 assert.ok((await mainCells(after.page,'Variación vs. referencia').allTextContents()).every(t=>t.includes('No comp')));
 await select(after.page,2026);assert.deepEqual(await snap(after.page),general);
 assert.ok(after.calls.every(c=>c.method==='GET'));assert.deepEqual(after.errors,[]);
 console.log(JSON.stringify({referenceSnapshot:process.argv[4],queriesReplayedFrom:data.fetchedAt,protectedSelections:tests,singleTable:true,mainRows:11,threeWorkingBusinessDisclosures:true,observedBusinessAndForecastSumsVerified:true,scopedLocalEdits:true,estimatedDaysVerified:true,compactCells:true,automaticScenarioWithoutSavedPlan:true,equivalentWinterAndSummerReferences:true,winterFinancialValuesUnchanged:true,laterInventoryAnchor:true,tranchesRecovered:true,revisionEditsIsolated:true,scopedReviewAndWarningsPreserved:true,completeDecemberNotFabricated:true,januaryThroughNovemberAndH1Unchanged:true,returnToGeneralIdentical:true,getOnly:true,errors:after.errors,report,images},null,2));
 await before.ctx.close();await after.ctx.close();
}finally{await browser.close();await new Promise(r=>server.close(r));}
