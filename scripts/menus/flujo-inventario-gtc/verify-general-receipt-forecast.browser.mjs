import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { createServer } from 'node:http';
const project=process.cwd(),output=resolve(process.argv[2]??'.tmp/general-receipt-forecast'),baseline=process.argv[3];mkdirSync(output,{recursive:true});
const toolchain=createRequire(process.env.GTC_BROWSER_TOOLCHAIN_PACKAGE??resolve(project,'package.json'));
const {build}=toolchain('esbuild'),{chromium}=toolchain('playwright');
const g='components/menus/flujo-inventario-gtc/compartido/',data=JSON.parse(readFileSync(resolve(project,g+'general-receipt-forecast.fixture.json'),'utf8'));
const entry=`import React from'react';import{createRoot}from'react-dom/client';
import{ProyeccionesFlujoInventario}from'./components/menus/flujo-inventario-gtc/proyecciones/flujo-inventario-gtc-proyecciones';
import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';
const root=createRoot(document.getElementById('app'));window.anchors=[];
const defaults={active:true,showPlanningSheet:true,brand:'CATERPILLAR',className:'CALZADO',historicalYears:[2024,2025,2026],selectedYear:2026,catalogLoading:false,catalogError:null,view:'planning',navigation:React.createElement('p',null,'CATERPILLAR / CALZADO / 2026 · Hoja general · Capturas originales'),onReceiptScenarioChange:a=>{window.lastAnchor=a;window.anchors.push(JSON.parse(JSON.stringify(a)));},onEditsChange:edited=>window.hasEdits=edited};
window.renderWorkspace=patch=>root.render(React.createElement(PlanningDisplayProvider,null,React.createElement(ProyeccionesFlujoInventario,{...defaults,...patch})));window.renderWorkspace({});`;
const bundles={};
for(const name of baseline?['before','after']:['after']){
 const result=await build({stdin:{contents:entry,loader:'jsx',resolveDir:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'fixture-only-ui',setup(api){
 api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
 if(name==='before')api.onLoad({filter:/(?:projection-model|flujo-inventario-gtc-proyecciones)\.tsx?$/},args=>{const rel=args.path.slice(project.length+1),old=join(baseline,rel);if(existsSync(old))return{contents:readFileSync(old,'utf8'),loader:args.path.endsWith('.tsx')?'tsx':'ts',resolveDir:dirname(args.path)};});
 api.onLoad({filter:/flujo-inventario-gtc-planificacion\.tsx$/},args=>({contents:readFileSync(args.path,'utf8').replace('export function PlanificacionFlujoInventario(','function CapturedPlanningSheet(')+'\nexport function PlanificacionFlujoInventario(props){window.sheetProps=props;return <CapturedPlanningSheet {...props}/>;}\n',loader:'tsx',resolveDir:dirname(args.path)}));
 }}]});bundles[name]=result.outputFiles[0].text;
}
const css=['app/(compartido)/globals.css',g+'flujo-inventario-gtc.module.css'].map(f=>readFileSync(resolve(project,f),'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','application/javascript');res.end(bundles[req.url.includes('before')?'before':'after']);}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><main style="padding:20px"><p>F.3.2 · Hoja general V2 · Prueba con capturas existentes, sin consultas BigQuery</p><div id="app"></div></main><script src="/bundle-'+(req.url?.includes('before')?'before':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge'}),checks=[];
const table=page=>page.locator('table.planTable').first();
const rendered=page=>table(page).evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelector('th')&&r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>c.querySelector('input')?.value??c.textContent)})));
async function open(before=false,mode='normal'){
 const ctx=await browser.newContext({viewport:{width:1600,height:1100},locale:'es-CL',timezoneId:'America/Santiago',hasTouch:true}),calls=[],errors=[];
 await ctx.addInitScript(()=>{const D=Date;window.Date=class extends D{constructor(...args){super(...(args.length?args:['2026-11-28T15:00:00Z']));}static now(){return new D('2026-11-28T15:00:00Z').valueOf();}};});
 await ctx.route('**/api/**',async route=>{
  const request=route.request(),u=new URL(request.url());calls.push({path:u.pathname,query:u.search,method:request.method()});
  assert.equal(request.method(),'GET');assert.doesNotMatch(u.pathname,/annual|compras|collection-purchases/);
  let body;const year=u.searchParams.get('anio'),brand=u.searchParams.get('marca'),className=u.searchParams.get('clase');
  const alternate=brand==='OTRA MARCA';
  if(u.pathname.endsWith('/financial-history')){body=structuredClone(data.histories[year]);
   if(mode==='missing'&&year==='2024')body.rows.find(r=>r.month===10).receipts=null;
   if(alternate){await new Promise(r=>setTimeout(r,250));if(year==='2024')body.rows.find(r=>r.month===10).receipts=200;if(year==='2025')body.rows.find(r=>r.month===10).receipts=400;}
  }else if(u.pathname.endsWith('/sales')){body=structuredClone(data.commercial[year]);if(!body)throw Error('Unexpected commercial year '+year);if(alternate){body.brand=brand;body.className=className;}}
  else if(u.pathname.endsWith('/budget')){body=structuredClone(data.budget);if(alternate){body.brand=brand;body.className=className;}}
  else if(u.pathname.endsWith('/accounting-margin')){body=structuredClone(data.accounting);if(alternate){body.brand=brand;body.className=className;}}
  else if(u.pathname.endsWith('/version'))body={versions:{history:JSON.parse(data.histories['2026'].cacheVersion).history,toolbox:JSON.parse(data.commercial['2026'].cacheVersion).toolbox}};
  else throw Error('Unexpected endpoint '+u.pathname);
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 });
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(origin+(before?'/?before':''));await table(page).waitFor({timeout:20000});
 await page.waitForFunction(()=>window.lastAnchor?.ready&&window.sheetProps?.rows?.[0]?.sales!==null);
 if(!before)await page.waitForFunction(()=>window.sheetProps?.rows?.[9]?.receiptsOrigin?.startsWith('Estimación provisional'));
 await page.waitForTimeout(100);
 return{ctx,page,calls,errors};
}
try{
 let baselineData;
 if(baseline){const b=await open(true);baselineData={rows:await b.page.evaluate(()=>window.sheetProps.rows),anchor:await b.page.evaluate(()=>window.lastAnchor),cells:await rendered(b.page),calls:b.calls};assert.equal(baselineData.rows[9].receipts,null);await b.ctx.close();}
 const a=await open(),page=a.page;const rows=await page.evaluate(()=>window.sheetProps.rows),anchor=await page.evaluate(()=>window.lastAnchor),cells0=await rendered(page);
 const expected=[342.81471374749996,514.2927215194501,487.7133059160001];
 for(let i=9;i<12;i++){assert.ok(Math.abs(rows[i].receipts-expected[i-9])<1e-9);assert.equal(rows[i].adjustments,0);assert.equal(rows[i].opening,i===9?4705.665044:rows[i-1].closing);assert.equal(rows[i].closing,rows[i].opening+rows[i].receipts-rows[i].cost);}
 assert.equal(rows[9].cost,799.399445);assert.match(rows[9].costOrigin,/REAL/);assert.ok(Math.abs(rows[11].closing-3786.324085644025)<1e-9);checks.push('Automatic monthly means, full precision, continuous stocks and zero future adjustments');
 assert.equal(await page.evaluate(()=>window.hasEdits),false);checks.push('Automatic estimates do not create manual edits or saved plans');
 if(baselineData){assert.deepEqual(rows.slice(0,9),baselineData.rows.slice(0,9));for(let i=0;i<12;i++)for(const field of ['sales','cost','margin','costOrigin','salesOrigin','marginOrigin'])assert.equal(rows[i][field],baselineData.rows[i][field],field);
  for(const label of ['Venta neta','Variación','Margen estimado','Días Cobertura','GMROI']){const before=baselineData.cells.find(r=>r.label.startsWith(label)),after=cells0.find(r=>r.label.startsWith(label));assert.deepEqual(after,before,label);}
  assert.deepEqual(anchor,baselineData.anchor);assert.deepEqual([...new Set(a.calls.map(c=>c.path))].sort(),[...new Set(baselineData.calls.map(c=>c.path))].sort());}
 assert.ok(anchor.months.every(m=>m.value===null));checks.push('History, April, all commercial values, GMROI and Días Cobertura identical; GT anchor remains exactly unchanged');
 assert.ok(a.calls.every(c=>!c.path.includes('annual')&&!c.path.includes('receipts')));checks.push('Existing GET endpoints only; every response served from fixtures, no BigQuery access');
 await page.getByRole('button',{name:'2 decimales',exact:true}).click();
 const section=page.locator('[data-planning-mode]').first();await section.screenshot({path:join(output,'ingresos-promedio-general-escritorio.png')});
 const df=(await rendered(page)).find(r=>r.label.startsWith('Días Financieros'));assert.deepEqual(df.cells.slice(10,13),['136,60','137,20','126,25']);assert.equal(df.cells[13],'126,25');assert.equal(df.cells[14],'126,25');checks.push('DF October–December and H2/annual use the unchanged formula and display precision');
 const incomeRow=table(page).locator('tbody>tr').filter({has:page.locator('th').filter({hasText:/^Ingresos previstos/})}).first();assert.equal(await incomeRow.locator('td').nth(10).locator('.planCellNumber').textContent(),'342,81');
 assert.ok(rows.slice(9).every(r=>r.receiptsOrigin.includes('Confianza limitada')&&r.receiptsOrigin.includes('no es recepción confirmada')));const adjustmentRow=table(page).locator('tbody>tr').filter({has:page.locator('th').filter({hasText:/^Ajustes previstos/})}).first();for(const column of [10,11,12])assert.match(await adjustmentRow.locator('td').nth(column).getAttribute('title'),/Supuesto de planificación: ajuste futuro igual a cero/);assert.doesNotMatch(await adjustmentRow.locator('td').nth(3).getAttribute('title'),/Supuesto de planificación/);checks.push('Estimate provenance, limited confidence and explicit zero-adjustment assumptions retained in existing tooltips');
 await page.setViewportSize({width:390,height:844});await section.scrollIntoViewIfNeeded();await page.locator('.planScroll').first().evaluate(el=>el.scrollLeft=el.scrollWidth);await page.screenshot({path:join(output,'ingresos-promedio-general-movil.png')});checks.push('Mobile view and existing horizontal table navigation preserved');
 await page.setViewportSize({width:1600,height:1100});await page.evaluate(()=>window.renderWorkspace({showPlanningSheet:false}));await page.waitForTimeout(100);assert.equal(await page.locator('table.planTable').count(),0);assert.ok((await page.evaluate(()=>window.lastAnchor)).months.every(m=>m.value===null));await page.evaluate(()=>window.renderWorkspace({showPlanningSheet:true}));await table(page).waitFor();await page.waitForFunction(()=>window.sheetProps.rows[9].receipts>0);checks.push('General estimates disabled in hidden GT workspace and restored on return');
 await page.evaluate(()=>window.renderWorkspace({brand:'OTRA MARCA',className:'OTRA CLASE'}));await page.waitForTimeout(50);assert.equal(await page.locator('table.planTable').count(),0);await table(page).waitFor();await page.waitForFunction(()=>window.sheetProps.rows[9].receipts===300);assert.match(await page.evaluate(()=>window.sheetProps.rows[9].receiptsOrigin),/OTRA MARCA \/ OTRA CLASE/);await page.evaluate(()=>window.renderWorkspace({}));await table(page).waitFor();await page.waitForFunction(()=>Math.abs(window.sheetProps.rows[9].receipts-342.81471374749996)<1e-9);checks.push('Brand/Class changes do not retain another selection’s income estimate');
 assert.deepEqual(a.errors,[]);await a.ctx.close();
 const missing=await open(false,'missing'),mr=await missing.page.evaluate(()=>window.sheetProps.rows);assert.equal(mr[9].receipts,null);assert.equal(mr[9].closing,null);assert.equal(mr[10].opening,null);assert.equal(mr[11].closing,null);assert.ok(mr[10].receipts>0);assert.deepEqual(missing.errors,[]);await missing.ctx.close();checks.push('Missing historical evidence stays pending and blocks subsequent stock continuity');
 const report={checks,rows:rows.slice(9),df:df.cells,anchor,before:baselineData?.rows.slice(9),apiCalls:a.calls,errors:a.errors,captures:['ingresos-promedio-general-escritorio.png','ingresos-promedio-general-movil.png']};
 writeFileSync(join(output,'general-receipt-forecast-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({checks,rows:report.rows.map(r=>({month:r.month,opening:r.opening,receipts:r.receipts,adjustments:r.adjustments,cost:r.cost,closing:r.closing})),df:df.cells,captures:report.captures},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
