import assert from 'node:assert/strict';
import { syntheticScenarioInput, capturedScenarioInput, sourceBytes } from './planning-scenario.fixtures.mjs';
import * as prior from './planning-scenario-session.fixtures.mjs';
export { prior, sourceBytes };
export const { attachPlanningScenarioCommercial } = await import('./planning-scenario-commercial-source.ts');
export const commercial = await import('./planning-scenario-commercial-periods.ts');
export const simulations = await import('./planning-scenario-margin-simulation.ts');
const { businessPlanTotals } = await import('../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan.ts');
const { calculateAnnual, calculateSemester } = await import('./semester-totals.ts');

export function syntheticCommercialInput(options = {}) {
  const input = syntheticScenarioInput(options), rows = options.rows ?? [['MUJER','A','30','12'],['MUJER','B','70','28']];
  input.readScope = scope => ({ scope, rows: [], indicator(id, period) {
    const selected = rows.filter(r => JSON.stringify(r[0]) === scope.gender && (scope.type === '__GTC_ALL__' || JSON.stringify(r[1]) === scope.type));
    const known = selected.filter(r => (id === 'cost' ? r[3] : r[2]) !== null);
    const sum = field => known.length ? known.reduce((n, r) => n + Number(r[field]), 0) : null;
    const monthValue = id === 'sales' ? sum(2) : id === 'cost' ? sum(3) : businessPlanTotals(selected.map(r => ({
      name:r[1],sales:r[2]===null?null:Number(r[2]),cost:r[3]===null?null:Number(r[3]),margin:null }))).margin;
    const ids = known.map(r=>JSON.stringify(r.slice(0,2)));
    const months = period.kind === 'month' ? [period.month] : Array.from({length:period.period==='year'?12:6},(_,i)=>i+1+(period.period===2?6:0));
    const result = period.kind === 'month' ? {value:monthValue} : (() => {
      const make = f => months.map(month=>({month,value:sum(f)}));
      const rule = id==='margin'?{rule:'margin',sales:make(2),cost:make(3)}:{rule:'sum',values:months.map(month=>({month,value:monthValue}))};
      return period.period==='year'?calculateAnnual(rule):calculateSemester(rule,period.period);
    })();
    const value = result.value, partial = known.length!==selected.length;
    return {id,value,unit:id==='margin'?'margin':'money',period,availability:value===null?'unavailable':partial?'partial':'available',
      partial,provisional:months.some(m=>m>10),provenance:'Synthetic commercial fixture; not observed production data',warning:undefined,status:undefined,
      universe:{basis:'commercial',selectedIds:selected.map(r=>JSON.stringify(r.slice(0,2))),includedIds:ids,membersByMonth:months.map(month=>({year:2026,month,ids}))},
      pendingReason:value===null?{state:'unavailable',provenance:'Synthetic missing commercial input'}:null,
      cell:{value,unit:id==='margin'?'margin':'money',provenance:'Synthetic fixture'} };
  } });
  return input;
}
export async function build(input=syntheticCommercialInput(), accounting=null) {
  const core=await prior.original(input);
  const result=await attachPlanningScenarioCommercial(core,input,accounting);
  assert.equal(result.commerce.dirtyMonths.length,0);return {input,core,original:result};
}
export async function capturedCommercial() { return build(await capturedScenarioInput()); }
export function session(original, domain='shadow') {
  return prior.sessions.createPlanningScenarioSession(original,{...prior.sources(original),financialSourceIdentity:original.commerce.sourceIdentity},domain);
}
export function point(s,scope=prior.type(),month=12) { return commercial.readScenarioCommercialPoint(s,scope,month); }
export function run(s,action,id='op-'+s.version) {
  const {applyPlanningScenario}=priorCore;
  const result=applyPlanningScenario(s,{id,scenarioKey:s.identity.key,expectedVersion:s.version,action});
  assert.equal(result.ok,true,result.ok?'':result.code+': '+result.reason);return result.scenario;
}
const priorCore=await import('./planning-scenario-operations.ts');
export function reject(s,action,code) {
  const result=priorCore.applyPlanningScenario(s,{id:'reject-'+s.version,scenarioKey:s.identity.key,expectedVersion:s.version,action});
  assert.equal(result.ok,false);assert.equal(result.scenario,s);if(code)assert.equal(result.code,code);return result;
}
export const margin=(scope=prior.type(),value='50',month=12)=>({kind:'set-margin',scope,value,month});
