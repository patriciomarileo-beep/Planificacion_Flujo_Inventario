import { businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { PlanningPeriod } from './semester-totals';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { ScenarioBusinessValue } from './planning-scenario-business-model';

function availability(p:ScenarioReadonly<ScenarioBusinessValue>) {
  return {sales:p.sales===null?'pending' as const:'available' as const,cost:p.cost===null?'pending' as const:'available' as const,
    margin:p.margin!==null?'available' as const:p.sales===0?'not-calculable' as const:'pending' as const,financial:'not-evaluated' as const};
}
export function selectedScenarioBusinesses(s:FrozenPlanningScenario,scope:ScenarioScope,
  period:{kind:'month';month:number}|{kind:'period';period:PlanningPeriod}) {
  const state=s.businessDistribution;
  scenarioAssert(state,'business-source-required','Fuentes originales por Negocio no preparadas.');
  const id=scope.kind==='general'?'general':JSON.stringify([scope.gender,scope.kind==='type'?scope.type:null]);
  const current=state.scopes.find(p=>p.id===id),base=state.originals.scopes.find(p=>p.id===id);
  scenarioAssert(current&&base,'business-scope','El alcance no pertenece a este escenario.');
  if(period.kind==='month')scenarioAssert(Number.isInteger(period.month)&&period.month>=1&&period.month<=12,'business-period','Mes no disponible.');
  const revision=JSON.stringify([s.identity.key,s.version,state.sourceIdentity]);
  const result=current.lines.map(line=>{
    const originalLine=base.lines.find(p=>p.id===line.id)!;
    const original=period.kind==='month'?originalLine.months.find(p=>p.month===period.month)!.value:
      originalLine.periods.find(p=>p.period===period.period)!.value;
    let effective:ScenarioReadonly<ScenarioBusinessValue>;
    if(period.kind==='month')effective=line.months.find(p=>p.month===period.month)!.value;
    else {
      const selected=line.months.filter(p=>period.period==='year'||(period.period===1?p.month<=6:p.month>6));
      const changed=selected.some(p=>{const b=originalLine.months.find(b=>b.month===p.month)!.value;return p.value.sales!==b.sales||p.value.cost!==b.cost;});
      if(!changed)effective=original;
      else {
        const apply=(field:'sales'|'cost')=>{
          if(original[field]===null)return null;
          let delta=0;
          for(const p of selected){const b=originalLine.months.find(b=>b.month===p.month)!.value;
            if(p.value[field]===b[field])continue;
            if(p.value[field]===null||b[field]===null)return null;
            delta+=p.value[field]!-b[field]!;
          }
          return delta===0?original[field]:original[field]!+delta;
        };
        const sales=apply('sales'),cost=apply('cost');
        const compatible=selected.every(p=>JSON.stringify(p.value.includedSalesGT)===JSON.stringify(p.value.includedCostGT))||scope.kind==='general';
        const margin=compatible&&(original.margin!==null||original.sales===0)?businessPlanTotals([{name:line.originalName,sales,cost,margin:null}]).margin:null;
        effective={...original,sales,cost,margin,marginAmount:compatible&&sales!==null&&cost!==null?sales-cost:null,
          source:'effective',partial:original.partial||selected.some(p=>p.value.partial)||sales===null||cost===null,
          reason:sales===null||cost===null?'Acumulado original incompleto o delta no evaluable; no se completa con meses conocidos.':margin===null?'Margen acumulado no calculable con universos compatibles.':null,
          provenance:'Acumulado comercial efectivo desde su original y deltas compatibles; margen sobre importes, no promedio de porcentajes. '+original.provenance};
      }
    }
    const originalOfficial=scope.kind==='general'?original:period.kind==='month'&&line.mapped
      ?state.originals.scopes.find(p=>p.id==='general')?.lines.find(l=>l.mapped&&l.projectionBusiness===line.projectionBusiness)?.months.find(p=>p.month===period.month)?.value??null:null;
    const frame=period.kind==='month'?state.originalMatrix.months.find(m=>m.month===period.month):null;
    const shares=line.mapped?frame?.rows.find(r=>r.business===line.projectionBusiness):null;
    return {id:line.id,originalName:line.originalName,label:line.label,warning:line.warning,projectionMapped:line.mapped,projectionBusiness:line.mapped?line.projectionBusiness:null,
      original,effective,availability:availability(effective),originalOfficialBusiness:originalOfficial,
      originalShares:{sales:shares?.salesShare??null,cost:shares?.costShare??null},
      differenceFromOriginal:{sales:effective.sales===null||original.sales===null?null:effective.sales-original.sales,
        cost:effective.cost===null||original.cost===null?null:effective.cost-original.cost},
      differenceFromToolbox:scope.kind==='general'?{sales:effective.sales===null||original.sales===null?null:effective.sales-original.sales,
        cost:effective.cost===null||original.cost===null?null:effective.cost-original.cost}:null};
  });
  return freezeScenario({scope:structuredClone(scope),period:structuredClone(period),revision,scenarioVersion:s.version,financialComplete:false as const,
    businesses:result,checks:period.kind==='month'?state.checks.filter(c=>c.month===period.month):[],
    state:result.every(r=>r.effective.sales===null&&r.effective.cost===null)?'pending' as const:result.some(r=>r.effective.partial||r.effective.sales===null||r.effective.cost===null)?'partial' as const:'available' as const});
}
/** Commercial feed only. Existing inventory engines must reevaluate globally; no stock or income values are invented. */
export function scenarioInventoryCommercialInput(s:FrozenPlanningScenario){
  scenarioAssert(s.commerce,'commercial-source-required','Faltan los comerciales efectivos.');
  return freezeScenario({context:{brand:s.identity.brand,className:s.identity.className,year:s.identity.year},
    scenarioKey:s.identity.key,scenarioVersion:s.version,commercialRevision:s.commerce.sourceIdentity,
    businessRevision:s.businessDistribution?.sourceIdentity??null,financialComplete:false as const,
    groups:s.commerce.months.flatMap(m=>m.groups.map(p=>{
      const original=s.commerce!.originals.months.find(b=>b.month===m.month)!.groups.find(b=>b.id===p.id)!;
      return {id:p.id,gender:p.gender,type:p.type,month:m.month,sales:p.sales,cost:p.cost,salesLedger:p.salesLedger,costLedger:p.costLedger,
        salesIds:p.salesIds,costIds:p.costIds,partial:p.partial,provenance:p.provenance,operationId:p.operationId,
        financialAvailability:'not-evaluated' as const,requiresNeedsReevaluation:p.costLedger!==original.costLedger};
    })),
    general:s.commerce.months.map(m=>({month:m.month,sales:m.general.sales,cost:m.general.cost,partial:m.general.partial})),
    affectedMonths:s.derived.dirtyMonths,
    warning:'Costos comerciales disponibles no certifican trayectoria financiera. El reparto conjunto puede afectar otros GT; se requiere reevaluación global con el presupuesto original compatible.'});
}
