import assert from 'node:assert/strict';
import { createRequire,registerHooks } from 'node:module';
import { existsSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { createServer } from 'node:http';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const project=process.cwd(),output=resolve(process.argv[2]??'.tmp/april-receipts');mkdirSync(output,{recursive:true});
const toolchain=createRequire(process.env.GTC_BROWSER_TOOLCHAIN_PACKAGE??resolve(project,'package.json'));
const {build}=toolchain('esbuild'),{chromium}=toolchain('playwright');
const g='components/menus/flujo-inventario-gtc/compartido/';
const read=f=>JSON.parse(readFileSync(resolve(project,f),'utf8'));
const payload={history:read(g+'intermediate-receipt-history.fixture.json').histories,
 original:read(g+'original-receipt-zero.fixture.json'),commercial:read('lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals};
const entry=`import React from 'react';import{createRoot}from'react-dom/client';
import{PlanificacionFlujoInventario}from'./components/menus/flujo-inventario-gtc/planificacion/flujo-inventario-gtc-planificacion';
import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';
import{receiptZeroEvidence}from'./components/menus/flujo-inventario-gtc/compartido/original-receipt-evidence';
import{automaticFinancialContext}from'./components/menus/flujo-inventario-gtc/compartido/automatic-financial-context';
import{simulateInventory}from'./components/menus/flujo-inventario-gtc/compartido/projection-model';
import{scenarioYearMonths}from'./components/menus/flujo-inventario-gtc/compartido/scenario-year';
import{v2CommercialValues}from'./lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
const data=${JSON.stringify(payload)},noop=()=>{},root=createRoot(document.getElementById('app'));
const original=data.original,parts=original.rows;
const evidence=receiptZeroEvidence({collections:parts.length,distinctCollections:new Set(parts.map(p=>p.collection)).size,
 receiptsNullRows:parts.filter(p=>p.receipts===null).length,receiptsZeroRows:parts.filter(p=>p.receipts===0).length,
 receiptsEvidence:parts.filter(p=>p.receipts!==null&&p.receipts!==0).length},
 {table:original.source.table,version:String(Date.parse(original.source.version))},original.year,original.month);
const values=v2CommercialValues(data.commercial,data.commercial);
function render(after){
 const history=Object.values(data.history).flatMap(h=>h.rows.map(r=>({...r,source:'bigquery',margin:0,
 ...(after&&r.year===original.year&&r.month===original.month?{receiptZeroEvidence:evidence}:{})})));
 const context=automaticFinancialContext(history,2026),sim=simulateInventory(context,{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:values.sales,sourcedCosts:values.costs,sourcedMargins:values.margins});
 const rows=scenarioYearMonths(sim.months,history,2026,values.sales,values.costs,values.margins,true);window.aprilRows=rows;
 const props={year:2026,rows,scenarioMonths:sim.months,history,context,businessMonths:{},editedBusinessMonths:[],
 monthlySales:{},monthlyMargins:{},monthlyCosts:{},salesMarginBases:{},receipts:{},sourcedSales:values.sales,sourcedCosts:values.costs,
 salesSourceResponse:null,salesScenario:'2026E',salesSource:'history',budget:null,comparisonYears:[],showToolboxReference:false,showToolboxMarginReference:false,
 planningSummary:React.createElement('p',null,original.brand+' / '+original.className+' · Abril 2026 · '+(after?'Cero publicado validado':'Antes: evidencia no diferenciada')+' · Capturas de noviembre 2026, sin consulta actual'),
 onComparisonYearsChange:noop,onToolboxReferenceChange:noop,onToolboxMarginReferenceChange:noop,onBusinessChange:noop,onSalesChange:noop,onMarginChange:noop,
 onResetMargin:noop,onCostChange:noop,onResetCost:noop,onReceiptChange:noop,onResetMonth:noop};
 root.render(React.createElement(PlanningDisplayProvider,null,React.createElement(PlanificacionFlujoInventario,props)));
}
window.renderApril=render;render(false);`;
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'module-styles',setup(api){api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));}}]});
const css=['app/(compartido)/globals.css',g+'flujo-inventario-gtc.module.css'].map(f=>readFileSync(resolve(project,f),'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','application/javascript');res.end(bundle.outputFiles[0].text);}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><main style="padding:24px"><p>F.2.1 · Verificación de abril con fuentes originales capturadas; sin consulta BigQuery</p><div id="app"></div></main><script src="/bundle.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1600,height:1000}}),page=await ctx.newPage(),errors=[],requests=[];
page.on('pageerror',e=>errors.push(String(e)));await ctx.route('**/api/**',route=>{requests.push(route.request().url());return route.abort();});
const table=()=>page.locator('table.planTable').first();
const cells=()=>table().evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelector('th')&&r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>c.querySelector('input')?.value??c.textContent)})));
try{
 await page.goto('http://127.0.0.1:'+server.address().port);await table().waitFor();await page.getByRole('button',{name:'2 decimales',exact:true}).click();
 const before=await cells();await table().screenshot({path:join(output,'abril-antes.png')});
 await page.evaluate(()=>window.renderApril(true));await page.waitForTimeout(150);
 const after=await cells(),month=await page.evaluate(()=>window.aprilRows[3]);
 assert.equal(month.receipts,0);assert.ok(Math.abs(month.adjustments+8.429579)<1e-10);assert.equal(month.cost,920.20916);
 const income=after.find(r=>r.label.startsWith('Ingresos previstos')),adjustment=after.find(r=>r.label.startsWith('Ajustes previstos'));
 assert.match(income.cells[3],/0,00/);assert.match(adjustment.cells[3],/-8,43/);
 for(let r=0;r<after.length;r++){
   for(const i of [0,1,2,4,5,7,8,9,10,11,12])assert.equal(after[r].cells[i],before[r].cells[i],after[r].label+' month slot '+i);
   if(!/Ingresos previstos|Ajustes previstos/.test(after[r].label))assert.deepEqual(after[r],before[r]);
 }
 await table().screenshot({path:join(output,'abril-corregido.png')});
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);await table().screenshot({path:join(output,'abril-movil.png')});
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 const report={before,after,april:month,source:payload.original.source,requests,errors,captures:['abril-antes.png','abril-corregido.png','abril-movil.png'].map(f=>join(output,f))};
 writeFileSync(join(output,'april-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({april:month,captures:report.captures,apiRequests:requests.length},null,2));
}finally{await ctx.close();await browser.close();await new Promise(r=>server.close(r));}
