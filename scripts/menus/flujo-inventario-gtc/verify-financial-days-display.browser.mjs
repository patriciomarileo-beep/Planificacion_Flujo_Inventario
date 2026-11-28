import assert from 'node:assert/strict';
import { createRequire,registerHooks } from 'node:module';
import { existsSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { createServer } from 'node:http';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const project=process.cwd(),output=resolve(process.argv[2]??'.tmp/historical-ratios');mkdirSync(output,{recursive:true});
const toolchain=createRequire(process.env.GTC_BROWSER_TOOLCHAIN_PACKAGE??resolve(project,'package.json'));
const {build}=toolchain('esbuild'),{chromium}=toolchain('playwright');
const baseline=process.argv[3];
const g='components/menus/flujo-inventario-gtc/compartido/';
const read=f=>JSON.parse(readFileSync(resolve(project,f),'utf8'));
const payload=read(g+'general-historical-ratios.fixture.json');
const entry=`import React from 'react';import{createRoot}from'react-dom/client';
import{PlanificacionFlujoInventario}from'./components/menus/flujo-inventario-gtc/planificacion/flujo-inventario-gtc-planificacion';
import{PlanningDisplayProvider}from'./components/menus/flujo-inventario-gtc/compartido/planning-display';
import{automaticFinancialContext}from'./components/menus/flujo-inventario-gtc/compartido/automatic-financial-context';
import{simulateInventory}from'./components/menus/flujo-inventario-gtc/compartido/projection-model';
import{scenarioYearMonths}from'./components/menus/flujo-inventario-gtc/compartido/scenario-year';
import{MonthlyPlanningGrid}from'./components/menus/flujo-inventario-gtc/compartido/monthly-planning-grid';
import{calculatePlanningFinancialDays,planningFinancialDaysCell,planningFinancialPeriodCells}from'./components/menus/flujo-inventario-gtc/compartido/planning-financial-days';
import{generalHistoricalRatios}from'./components/menus/flujo-inventario-gtc/compartido/general-historical-ratios';
import{toolboxScenarioSales,toolboxScenarioCosts,toolboxScenarioMargins}from'./lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
const data=${JSON.stringify(payload)},noop=()=>{},root=createRoot(document.getElementById('app'));
const scope={brand:data.commercial.brand,className:data.commercial.className,year:2026};
const history=Object.values(data.history).flatMap(h=>h.rows.map(r=>({...r,source:'bigquery',margin:0})));
const boundary={year:2026,month:10},values={sales:toolboxScenarioSales(data.commercial,'2026E',2026,boundary),costs:toolboxScenarioCosts(data.commercial,'2026E',2026,boundary),margins:toolboxScenarioMargins(data.commercial,'2026E',2026,boundary)};
const context=automaticFinancialContext(history,2026),sim=simulateInventory(context,{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:values.sales,sourcedCosts:values.costs,sourcedMargins:values.margins});
const rows=scenarioYearMonths(sim.months,history,2026,values.sales,values.costs,values.margins,true);window.financialRows=rows;
function render(after,mode){
 if(mode==='tooltip-probe'){const read=m=>calculatePlanningFinancialDays(rows,2026,m);const df={id:'financial-days',label:'Días Financieros',unit:'Días',kind:'calculated',cells:rows.map(r=>planningFinancialDaysCell(read(r.month))),periodCells:planningFinancialPeriodCells(read)};root.render(React.createElement(PlanningDisplayProvider,null,React.createElement(MonthlyPlanningGrid,{mode:'class',year:2026,months:rows.map(r=>({month:r.month})),rows:[df],comparisons:{availableYears:[],selectedYears:[],onYearsChange:noop,toolbox:{enabled:false,visible:false,onChange:noop},toolboxMargin:{enabled:false,visible:false,onChange:noop}},onRestoreMonth:noop,localPlan:true,cellTooltipContext:'CATERPILLAR / CALZADO',regionLabel:'Prueba de tooltip con datos originales'})));return;}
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
window.renderHistoricalRatios=render;render(true);`;

const bundles={};
for(const name of baseline?['before','after']:['after']) {
 const result=await build({stdin:{contents:entry,loader:'jsx',resolveDir:project},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'isolated-presentation',setup(api){
 api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,k)=>String(k)})',loader:'js'}));
 if(name==='before')api.onLoad({filter:/monthly-planning-grid\.tsx$/},args=>({contents:readFileSync(baseline,'utf8'),loader:'tsx',resolveDir:resolve(args.path,'..')}));
 }}]});bundles[name]=result.outputFiles[0].text;
}
const css=['app/(compartido)/globals.css',g+'flujo-inventario-gtc.module.css'].map(f=>readFileSync(resolve(project,f),'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url?.startsWith('/bundle-')){res.setHeader('Content-Type','application/javascript');res.end(bundles[req.url.includes('before')?'before':'after']);}else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><main style="padding:20px"><p>F.2.3 · CATERPILLAR / CALZADO / 2026 · Capturas existentes; sin consultas BigQuery</p><div id="app"></div></main><script src="/bundle-'+(req.url?.includes('before')?'before':'after')+'.js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,channel:'msedge'}),ctx=await browser.newContext({viewport:{width:1600,height:1000},hasTouch:true}),page=await ctx.newPage(),errors=[],requests=[],checks=[];
page.on('pageerror',e=>errors.push(String(e)));await ctx.route('**/api/**',route=>{requests.push(route.request().url());return route.abort();});
const table=()=>page.locator('table.planTable').first();
const cells=()=>table().evaluate(el=>[...el.querySelectorAll('tbody>tr')].filter(r=>r.querySelector('th')&&r.querySelectorAll('td').length===15).map(r=>({label:r.querySelector('th').textContent,cells:[...r.querySelectorAll('td')].map(c=>c.querySelector('input')?.value??c.textContent)})));
const df=()=>table().locator('tbody>tr').filter({has:page.locator('th').filter({hasText:/^Días Financieros/})}).first();
const format=(v,n)=>new Intl.NumberFormat('es-CL',{minimumFractionDigits:n,maximumFractionDigits:n}).format(v);
try {
 let before;
 if(baseline){await page.goto('http://127.0.0.1:'+server.address().port+'/?before');await table().waitFor();before=await cells();assert.equal(before.find(r=>r.label.startsWith('Días Financieros')).cells[0],'312,99312,99');checks.push('Original duplicate reproduced');}
 await page.goto('http://127.0.0.1:'+server.address().port);await table().waitFor();
 const values=await page.evaluate(()=>window.financialRows),ratios=await page.evaluate(()=>window.historicalRatios);
 // Independent unchanged DF formula, calculated from the captured stock and costs.
 const expected=values.map((r,i)=>r.closing===null||values.slice(0,i+1).some(r=>r.cost===null)?null:r.closing/(values.slice(0,i+1).reduce((n,r)=>n+r.cost,0)/(30*r.month)));
 const checkPrecision=async n=>{
  const all=await cells(),days=all.find(r=>r.label.startsWith('Días Financieros'));
  for(let month=1;month<=9;month++)assert.equal(days.cells[month<=6?month-1:month],format(expected[month-1],n));
  assert.equal(days.cells[6],format(expected[5],n));
  for(const i of [10,11,12,13,14])assert.equal(days.cells[i],'Pendiente');
  for(const td of await df().locator('td').all())assert.equal(await td.locator('span.planDaysValue>span').count(),1);
  return all;
 };
 const after0=await checkPrecision(0);checks.push('One value per cell at 0 decimals; January–September and H1; pending Q4/H2/year preserved');
 if(before){for(const row of before.filter(r=>!r.label.startsWith('Días Financieros')))assert.deepEqual(after0.find(r=>r.label===row.label),row);checks.push('All other financial rows, GMROI and Días Cobertura identical to baseline');}
 await table().screenshot({path:join(output,'dias-financieros-0-decimales.png')});
 await page.getByRole('button',{name:'2 decimales',exact:true}).click();const after2=await checkPrecision(2);checks.push('One value per cell at 2 decimals, including 312,99 / 318,24 / 148,90');
 assert.deepEqual(await page.evaluate(()=>window.financialRows),values);assert.deepEqual(await page.evaluate(()=>window.historicalRatios),ratios);checks.push('Financial inputs, DF results, GMROI and coverage results unchanged by display precision');
 const january=df().locator('td').first(),anchor=january.locator('span.planDaysValue');
 assert.match(await anchor.getAttribute('title'),/SUM\(Salidas a costo/);assert.match(await anchor.getAttribute('aria-label'),/Stock final/);await anchor.focus();assert.equal(await anchor.evaluate(el=>el===document.activeElement),true);checks.push('Original provenance and keyboard-focusable native tooltip preserved');
 await table().screenshot({path:join(output,'dias-financieros-2-decimales.png')});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(output,'dias-financieros-movil.png')});await checkPrecision(2);checks.push('Mobile layout preserves single value');
 await page.setViewportSize({width:1600,height:1000});await page.evaluate(()=>window.renderHistoricalRatios(true,'tooltip-probe'));await page.waitForTimeout(100);
 const check=page.getByRole('checkbox',{name:'Mostrar tooltips',exact:true}),first=df().locator('td').first();
 assert.equal(await check.isChecked(),false);await first.hover();assert.equal(await page.getByRole('tooltip').count(),0);
 await check.check();await first.hover();await page.getByRole('tooltip').waitFor();assert.match(await page.getByRole('tooltip').textContent(),/Días Financieros/);await page.keyboard.press('Escape');assert.equal(await page.getByRole('tooltip').count(),0);
 await first.focus();await page.keyboard.press('Enter');await page.getByRole('tooltip').waitFor();await page.keyboard.press('Escape');
 await first.tap();await page.getByRole('tooltip').waitFor();await check.uncheck();assert.equal(await page.getByRole('tooltip').count(),0);
 assert.equal(await first.textContent(),format(expected[0],2));checks.push('Voluntary tooltip toggle, hover, keyboard, Escape and touch remain functional');
 assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);checks.push('No API/BigQuery requests or browser errors');
 const report={checks,before,after0,after2,financialRows:values,ratios,requests,errors,captures:['dias-financieros-0-decimales.png','dias-financieros-2-decimales.png','dias-financieros-movil.png']};
 writeFileSync(join(output,'financial-days-display-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({checks,captures:report.captures},null,2));
}finally{await ctx.close();await browser.close();await new Promise(r=>server.close(r));}
