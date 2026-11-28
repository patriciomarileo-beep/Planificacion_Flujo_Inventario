import assert from 'node:assert/strict';
import { createRequire,registerHooks } from 'node:module';
import { existsSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { createServer } from 'node:http';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const project=process.cwd(),output=resolve(process.argv[2]??'.tmp/historical-ratios');mkdirSync(output,{recursive:true});
const toolchain=createRequire(process.env.GTC_BROWSER_TOOLCHAIN_PACKAGE??resolve(project,'package.json'));
const {build}=toolchain('esbuild'),{chromium}=toolchain('playwright');
const g='components/menus/flujo-inventario-gtc/compartido/';
const read=f=>JSON.parse(readFileSync(resolve(project,f),'utf8'));
const payload=read(g+'general-historical-ratios.fixture.json');
const entry=`import React from 'react';import{createRoot}from'react-dom/client';
import{PlanificacionFlujoInventario}from'./components/menus/flujo-inventario-gtc/planificacion/flujo-inventario-gtc-planificacion';
import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';
import{automaticFinancialContext}from'./components/menus/flujo-inventario-gtc/compartido/automatic-financial-context';
import{simulateInventory}from'./components/menus/flujo-inventario-gtc/compartido/projection-model';
import{scenarioYearMonths}from'./components/menus/flujo-inventario-gtc/compartido/scenario-year';
import{generalHistoricalRatios}from'./components/menus/flujo-inventario-gtc/compartido/general-historical-ratios';
import{toolboxScenarioSales,toolboxScenarioCosts,toolboxScenarioMargins}from'./lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
const data=${JSON.stringify(payload)},noop=()=>{},root=createRoot(document.getElementById('app'));
const scope={brand:data.commercial.brand,className:data.commercial.className,year:2026};
const history=Object.values(data.history).flatMap(h=>h.rows.map(r=>({...r,source:'bigquery',margin:0})));
const boundary={year:2026,month:10},values={sales:toolboxScenarioSales(data.commercial,'2026E',2026,boundary),costs:toolboxScenarioCosts(data.commercial,'2026E',2026,boundary),margins:toolboxScenarioMargins(data.commercial,'2026E',2026,boundary)};
const context=automaticFinancialContext(history,2026),sim=simulateInventory(context,{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:values.sales,sourcedCosts:values.costs,sourcedMargins:values.margins});
const rows=scenarioYearMonths(sim.months,history,2026,values.sales,values.costs,values.margins,true);window.financialRows=rows;
function render(after,mode){
 const budget=mode==='missing-budget'?null:data.budget,accounting=mode==='missing-margin'?null:data.accounting;
 window.historicalRatios=after?generalHistoricalRatios({scope,rows,history,commercial:data.commercial,budget,accounting}):null;
 const props={year:2026,rows,scenarioMonths:sim.months,history,context,businessMonths:{},editedBusinessMonths:[],
 historicalRatioScope:after?scope:undefined,historicalAccountingMargin:accounting,
 monthlySales:{},monthlyMargins:{},monthlyCosts:{},salesMarginBases:{},receipts:{},sourcedSales:values.sales,sourcedCosts:values.costs,
 salesSourceResponse:data.commercial,salesScenario:'2026E',salesSource:'history',budget,comparisonYears:[],showToolboxReference:false,showToolboxMarginReference:false,
 planningSummary:React.createElement('p',null,scope.brand+' / '+scope.className+' · Enero–septiembre 2026 · Capturas compatibles de fuentes originales, sin consultas actuales'),
 onComparisonYearsChange:noop,onToolboxReferenceChange:noop,onToolboxMarginReferenceChange:noop,onBusinessChange:noop,onSalesChange:noop,onMarginChange:noop,
 onResetMargin:noop,onCostChange:noop,onResetCost:noop,onReceiptChange:noop,onResetMonth:noop};
 root.render(React.createElement(PlanningDisplayProvider,null,React.createElement(PlanificacionFlujoInventario,props)));
}
window.renderHistoricalRatios=render;render(false);`;
const bundle=await build({stdin:{contents:entry,loader:'jsx',resolveDir:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'module-styles',setup(api){api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));}}]});
const css=['app/(compartido)/globals.css',g+'flujo-inventario-gtc.module.css'].map(f=>readFileSync(resolve(project,f),'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','application/javascript');res.end(bundle.outputFiles[0].text);}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><main style="padding:24px"><p>F.2.2 · Indicadores históricos · Capturas compatibles de fuentes originales; sin consulta BigQuery</p><div id="app"></div></main><script src="/bundle.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1600,height:1000}}),page=await ctx.newPage(),errors=[],requests=[];
page.on('pageerror',e=>errors.push(String(e)));await ctx.route('**/api/**',route=>{requests.push(route.request().url());return route.abort();});
const table=()=>page.locator('table.planTable').first();
const cells=()=>table().evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelector('th')&&r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>c.querySelector('input')?.value??c.textContent)})));
try{
 await page.goto('http://127.0.0.1:'+server.address().port);await table().waitFor();
 const before=await cells();await table().screenshot({path:join(output,'indicadores-antes.png')});
 await page.evaluate(()=>window.renderHistoricalRatios(true));await page.waitForTimeout(150);
 const after=await cells(),values=await page.evaluate(()=>window.historicalRatios);
 assert.equal(values.length,9);assert.deepEqual(values.map(v=>Math.round(v.coverage.value)),[263,271,258,224,190,155,161,139,152]);
 const gm=after.find(r=>r.label.startsWith('GMROI')),cover=after.find(r=>r.label.startsWith('Días Cobertura'));
 assert.match(gm.cells[0],/1,4/);assert.equal(cover.cells[0],'263');
 for(let i=0;i<after.length;i++){
  if(!/GMROI|Días Cobertura/.test(after[i].label))assert.deepEqual(after[i],before[i]);
  else for(const j of [10,11,12,13,14])assert.equal(after[i].cells[j],before[i].cells[j]);
 }
 const ratios=values.map(m=>({month:m.month,coverage:m.coverage.value,gmroi:m.gmroi.value,averageStock:m.gmroi.averageStock,cumulativeMargin:m.gmroi.cumulativeMargin}));
 const april=await page.evaluate(()=>window.financialRows[3]);assert.equal(april.receipts,0);assert.ok(Math.abs(april.adjustments+8.429579)<1e-10);
 await table().screenshot({path:join(output,'indicadores-corregidos.png')});
 await page.getByRole('button',{name:'2 decimales',exact:true}).click();const detailed=await cells();assert.equal(detailed.find(r=>r.label.startsWith('GMROI')).cells[0],gm.cells[0]);
 await page.setViewportSize({width:390,height:844});await table().screenshot({path:join(output,'indicadores-movil.png')});
 await page.evaluate(()=>window.renderHistoricalRatios(true,'missing-budget'));await page.waitForTimeout(100);
 const noBudget=await cells();assert.match(noBudget.find(r=>r.label.startsWith('Días Cobertura')).cells[0],/Pendiente/);
 assert.match(noBudget.find(r=>r.label.startsWith('GMROI')).cells[0],/1,4/);
 await page.evaluate(()=>window.renderHistoricalRatios(true,'missing-margin'));await page.waitForTimeout(100);
 const noMargin=await cells();assert.match(noMargin.find(r=>r.label.startsWith('GMROI')).cells[0],/Pendiente/);
 assert.equal(noMargin.find(r=>r.label.startsWith('Días Cobertura')).cells[0],'263');
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 const report={before,after,ratios,april,requests,errors,comparisonScope:[payload.commercial.brand,payload.commercial.className,2026],revision:payload.commercial.cacheVersion,
 captures:['indicadores-antes.png','indicadores-corregidos.png','indicadores-movil.png'].map(f=>join(output,f))};
 writeFileSync(join(output,'historical-ratios-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ratios,captures:report.captures,apiRequests:requests.length},null,2));
}finally{await ctx.close();await browser.close();await new Promise(r=>server.close(r));}
