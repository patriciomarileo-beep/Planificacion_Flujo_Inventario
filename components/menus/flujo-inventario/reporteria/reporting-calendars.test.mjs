import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) specifier=new URL('../../../../'+specifier.slice(2),import.meta.url).href;
    if ((specifier.startsWith('.')||specifier.startsWith('file:'))&&!/\.[a-z]+$/i.test(specifier)&&!context.parentURL?.includes('/node_modules/')) {
      for (const extension of ['.ts','.tsx']) {try{return next(specifier+extension,context);}catch{}}
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if(url.endsWith('.css'))return{format:'module',source:'export default new Proxy({}, {get:(_,key)=>key});',shortCircuit:true};
    if(url.endsWith('.tsx'))return{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText};
    return next(url,context);
  },
});
const {DashboardFlujoInventario}=await import('./flujo-inventario-dashboard.tsx');
const {DashboardFinancialSummary}=await import('./dashboard-financial-summary.tsx');
const {ReportingPresentationDownload}=await import('./reporting-presentation-download.tsx');
const {PlanningCharts}=await import('../compartido/planning-charts.tsx');
const {DashboardCostSummary}=await import('./dashboard-cost-summary.tsx');
const find=(node,type)=>{if(node?.type===type)return node;if(!node?.props)return null;return [node.props.children].flat(Infinity).map(child=>find(child,type)).find(Boolean);};
const months=year=>Array.from({length:12},(_,i)=>({year,month:i+1,phase:'projection',opening:400,closing:400,sales:300,cost:180,receipts:180,
  margin:40,adjustments:0,salesOrigin:'Guardado',receiptsOrigin:'Supuesto manual',missing:[]}));

test('reporting shares future year financial calendars across summary, charts and PowerPoint and blocks failed comparisons',()=>{
  const year=2031,current=months(year),previous=months(year-1),older=months(year-2);
  const props={brand:'KEDS',className:'__TOTAL_BRAND__',year,rows:current,scenarioMonths:[...older,...previous,...current],history:[]};
  const tree=DashboardFlujoInventario(props),summary=find(tree,DashboardFinancialSummary),presentation=find(tree,ReportingPresentationDownload),charts=find(tree,PlanningCharts);
  assert.deepEqual(summary.props.previous,previous);assert.deepEqual(summary.props.older,older);
  assert.equal(presentation.props.previousFinancial,summary.props.previous);
  assert.equal(charts.props.previousFinancialRows,summary.props.previous);
  const failed=DashboardFlujoInventario({...props,unavailableYears:[2030]});
  const failedSummary=find(failed,DashboardFinancialSummary),failedPresentation=find(failed,ReportingPresentationDownload);
  assert.ok(failedSummary.props.previous.every(row=>row.closing===null&&row.cost===null));
  assert.equal(failedPresentation.props.previousFinancial,failedSummary.props.previous);
  assert.deepEqual(failedSummary.props.current,current);assert.deepEqual(failedSummary.props.older,older);
});

test('a failed historical comparison stays pending instead of silently reverting to observed values',()=>{
  const history=[{year:2025,month:12,source:'bigquery',quality:'observed',opening:400,closing:400,cost:180,sales:300,receipts:180,adjustments:0,margin:40}];
  const tree=DashboardFlujoInventario({brand:'KEDS',className:'CALZADO',year:2026,rows:months(2026),scenarioMonths:months(2025),history,unavailableYears:[2025]});
  assert.ok(find(tree,DashboardFinancialSummary).props.previous.every(row=>row.closing===null&&row.cost===null));
});

test('consolidated reporting shares historical and budget calendars across dashboard and presentation',()=>{
  const year=2026,current=months(year),previous=months(year-1),older=months(year-2);
  const budget=current.map(row=>({year,month:row.month,cost:77}));
  const tree=DashboardFlujoInventario({brand:'MARCAS SELECCIONADAS',className:'__TOTAL_BRAND__',year,rows:current,
    scenarioMonths:current,history:[],comparisonCalendars:{previous,older},budgetMonths:budget});
  assert.equal(find(tree,DashboardFinancialSummary).props.previous,previous);
  assert.equal(find(tree,PlanningCharts).props.previousFinancialRows,previous);
  assert.equal(find(tree,DashboardCostSummary).props.budgetMonths,budget);
  assert.equal(find(tree,ReportingPresentationDownload).props.budgetMonths,budget);
});
