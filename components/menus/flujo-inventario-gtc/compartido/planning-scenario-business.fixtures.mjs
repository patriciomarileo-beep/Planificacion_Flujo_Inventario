import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';
import * as commerce from './planning-scenario-commercial.fixtures.mjs';
export {commerce};
export const {attachPlanningScenarioBusinesses}=await import('./planning-scenario-business-source.ts');
export const businesses=await import('./planning-scenario-business-periods.ts');
export const f=commerce.prior;
const {selectedIntermediateCommercial}=await import('./intermediate-commercial-distribution.ts');
const {calculateAnnual,calculateSemester}=await import('./semester-totals.ts');
const {businessPlanTotals}=await import('../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan.ts');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
let cached;
export function capturedBusiness(){return cached??=(async()=>{
  const base=await commerce.capturedCommercial();
  const snapshot=read('./observed-inventory-financial-days.fixture.json').snapshot;
  snapshot.commercialReference=read('./coverage-original-response.fixture.json').commercialReference;
  const input={snapshot,now:Date.parse(snapshot.checkedAt),expectedScenarioKey:base.original.identity.key,expectedCommercialSourceIdentity:base.original.commerce.sourceIdentity};
  const original=await attachPlanningScenarioBusinesses(base.original,input);
  return {...base,commercialOriginal:base.original,original,snapshot,businessInput:input};
})();}
export const scopeId=scope=>scope.kind==='general'?'general':JSON.stringify([scope.gender,scope.kind==='type'?scope.type:null]);
export function selected(s,scope=f.type('BOTIN'),month=12){return businesses.selectedScenarioBusinesses(s,scope,{kind:'month',month});}
export function byName(s,scope=f.type('BOTIN'),month=12){return Object.fromEntries(selected(s,scope,month).businesses.map(b=>[b.label,b]));}
export function allChecks(s,month=12){
  const checks=s.businessDistribution.checks.filter(c=>c.month===month);
  assert.ok(checks.length);for(const c of checks)assert.notEqual(c.check.state,'pending',c.scope+'/'+c.field+': '+c.check.reason);
}
export async function syntheticBusiness(mutate){
  const base=await capturedBusiness();
  const input={...base.input,context:{...base.input.context},totals:structuredClone(base.input.totals),
    businesses:structuredClone(base.input.businesses),commercial:structuredClone(base.input.commercial),
    revisions:{...base.input.revisions},expectedRevisions:{...base.input.expectedRevisions}};
  mutate(input);
  const priorRead=base.input.readScope;
  const scopesCache=new Map();
  input.readScope=scope=>{
    const scopeKey=JSON.stringify(scope);
    if(scopesCache.has(scopeKey))return scopesCache.get(scopeKey);
    const monthCache=new Map();
    const view=priorRead(scope),readMonth=(id,month)=>{
      const key=id+':'+month;if(monthCache.has(key))return monthCache.get(key);
      const result=computeMonth(id,month);monthCache.set(key,result);return result;
    },computeMonth=(id,month)=>{
      const original=view.indicator(id,{kind:'month',year:2026,month});
      if(month<10||!['sales','cost','margin'].includes(id))return original;
      const choice=selectedIntermediateCommercial(input.commercial,scope,month);
      const value=id==='sales'?choice.sales:id==='cost'?choice.cost:businessPlanTotals([{name:null,sales:choice.sales,cost:choice.cost,margin:null}]).margin;
      const ids=choice.selected.filter(g=>g.sales!==null&&g.cost!==null).map(g=>g.id);
      return {...original,value,partial:choice.partial,provenance:'Synthetic perturbation of captured contract; no production claim.',
        universe:{...original.universe,includedIds:ids,membersByMonth:[{year:2026,month,ids}]},cell:{...original.cell,value}};
    };
    const wrapped={...view,indicator(id,period){
      if(period.kind==='month')return readMonth(id,period.month);
      if(!['sales','cost','margin'].includes(id))return view.indicator(id,period);
      const months=Array.from({length:period.period==='year'?12:6},(_,i)=>i+1+(period.period===2?6:0));
      const make=id=>months.map(month=>({month,value:readMonth(id,month).value}));
      const spec=id==='margin'?{rule:'margin',sales:make('sales'),cost:make('cost')}:{rule:'sum',values:make(id)};
      const calculated=period.period==='year'?calculateAnnual(spec):calculateSemester(spec,period.period);
      const old=view.indicator(id,period),members=months.flatMap(m=>readMonth(id,m).universe.membersByMonth);
      return {...old,value:calculated.value,universe:{...old.universe,membersByMonth:members,includedIds:[...new Set(members.flatMap(m=>m.ids))]},
        provenance:'Synthetic compatible commercial accumulation.',cell:{...old.cell,value:calculated.value}};
    }};
    scopesCache.set(scopeKey,wrapped);return wrapped;
  };
  const prepared=await commerce.build(input);
  const businessInput={...base.businessInput,expectedScenarioKey:prepared.original.identity.key,expectedCommercialSourceIdentity:prepared.original.commerce.sourceIdentity};
  const original=await attachPlanningScenarioBusinesses(prepared.original,businessInput);
  return {...prepared,original,businessInput};
}
export function zeroDecember(input){
  for(const source of[input.totals,input.businesses])for(const scenario of source.scenarios){
    for(const p of scenario.months.filter(m=>m.month===12)){p.sales=0;p.totalSales=0;p.cost=0;if(p.realCost!==null)p.realCost=0;}
    for(const b of scenario.businessDetails)for(const p of b.months.filter(m=>m.month===12)){p.sales=0;p.totalSales=0;p.cost=0;if(p.realCost!==null)p.realCost=0;}
  }
  const m=input.commercial.months.find(m=>m.month===12);
  m.originalSales=0;m.originalCost=0;m.sales='0';m.cost='0';m.unassignedSales='0';m.unassignedCost='0';
  for(const g of m.allocations){if(g.sales!==null)g.sales='0';if(g.cost!==null)g.cost='0';}
}
export function shiftBusiness(input,field='sales',negative=false){
  const scenario=input.businesses.scenarios.find(s=>s.scenario==='2026FR'),a=scenario.businessDetails[0].months.find(m=>m.month===12),
    b=scenario.businessDetails[1].months.find(m=>m.month===12);
  if(field==='sales'){const wanted=negative?-1:0;b.sales+=a.sales-wanted;b.totalSales=b.sales;a.sales=wanted;a.totalSales=wanted;}
  else {const wanted=negative?1:0;b.cost+=a.cost-wanted;a.cost=wanted;}
}
