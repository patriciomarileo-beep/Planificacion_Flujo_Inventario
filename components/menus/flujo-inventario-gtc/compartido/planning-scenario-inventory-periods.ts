import { calculateAnnual, calculateSemester } from './semester-totals';
import { scenarioCommercialResult } from './planning-scenario-commercial-periods';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import { INVENTORY_FIELDS } from './planning-scenario-inventory';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { PlanningPeriod } from './semester-totals';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { hybridFinancialCalendarActive } from './planning-hybrid-financial-calendar';
import { HYBRID_RECONCILED_RECEIPT_METHOD } from './planning-hybrid-financial-preparation';

export function selectedScenarioInventory(s:FrozenPlanningScenario,scope:ScenarioScope,
  period:{kind:'month';month:number}|{kind:'period';period:PlanningPeriod}){
  scenarioAssert(s.inventory,'inventory-source','Fuentes de inventario no preparadas.');
  const id=scope.kind==='general'?'general':JSON.stringify([scope.gender,scope.kind==='type'?scope.type:null]);
  const current=s.inventory.scopes.find(t=>t.id===id),base=s.inventory.originals.scopes.find(t=>t.id===id);
  scenarioAssert(current&&base,'inventory-scope','Alcance fuera de este escenario.');
  const revision=JSON.stringify([s.identity.key,s.version,s.inventory.sourceIdentity]);
  const commercial=scenarioCommercialResult(s,scope,period);
  if(period.kind==='month'){
    const original=base.months.find(p=>p.month===period.month),effective=current.months.find(p=>p.month===period.month);
    scenarioAssert(original&&effective,'inventory-period','Mes no disponible.');
    const allocation=s.inventory.distribution.months.find(m=>m.month===period.month);
    return freezeScenario({scope,period,original,effective,commercial,revision,scenarioVersion:s.version,
      financialComplete:false as const,indicators:'pending-recalculation' as const,
      budget:allocation?{original:s.inventory.originals.distribution.months.find(m=>m.month===period.month)!.budget,
        effective:allocation.budget,assigned:allocation.assigned,unassigned:allocation.residual,
        minimumAssigned:allocation.minimumAssigned??null,additionalAssigned:allocation.additionalAssigned??null,
        shortfall:allocation.shortfall,minimumNeed:allocation.minimumNeed,
        pendingGTIds:allocation.rows.filter(r=>r.receipts===null||r.cost===null).map(r=>r.id),
        state:allocation.state,origin:allocation.origin,
        sourceQuantization:allocation.budgetQuantization}:null});
  }
  scenarioAssert([1,2,'year'].includes(period.period),'inventory-period','Período no admitido.');
  const selected=current.months.filter(p=>period.period==='year'||(period.period===1?p.month<=6:p.month>6));
  const calendar=s.inventory.source.hybridFinancialPreparation;
  const estimatedMonths=scope.kind==='general'&&hybridFinancialCalendarActive(calendar)
    ?calendar.scopes.find(p=>p.scope.kind==='general')!.months.filter(p=>selected.some(m=>m.month===p.month)
      &&p.effectiveReceipts.estimationMethod===HYBRID_RECONCILED_RECEIPT_METHOD).map(p=>p.month):[];
  const members=selected.map(p=>p.financialIds.join('\0')),uniform=members.every(m=>m===members[0]);
  const fields=Object.fromEntries(INVENTORY_FIELDS.map(field=>{
    const spec={rule:field==='opening'?'opening' as const:field==='closing'?'closing' as const:'sum' as const,
      values:current.months.map(p=>({month:p.month,value:p[field]}))};
    const result=period.period==='year'?calculateAnnual(spec):calculateSemester(spec,period.period);
    const mixed=estimatedMonths.length>0&&(field==='receipts'||field==='adjustments');
    return [field,{...result,
      description:result.description+(mixed?' Acumulado mixto: incluye ingresos estimados por conciliación y ajustes supuestos cero en los meses '
        +estimatedMonths.join(', ')+'. No representa movimientos históricos completos ni observados.':''),
      partial:mixed||selected.some(p=>p.partial||p.availability==='pending'||p.availability==='infeasible')||!uniform}];
  }));
  return freezeScenario({scope,period,fields,commercial,revision,scenarioVersion:s.version,financialComplete:false as const,
    indicators:'pending-recalculation' as const,universe:{uniform,membersByMonth:selected.map(p=>({month:p.month,ids:p.financialIds}))},
    warning:!uniform?'Los componentes mensuales tienen cohortes diferentes; no se certifica una identidad de flujo anual de un universo fijo.':null});
}
/** An explanatory bridge, never an allocation or a stock correction. */
export function scenarioInventoryBridge(s:FrozenPlanningScenario,month:number){
  scenarioAssert(s.inventory,'inventory-source','Inventario no preparado.');
  const general=s.inventory.scopes.find(t=>t.id==='general')!.months.find(m=>m.month===month);
  scenarioAssert(general,'inventory-period','Mes fuera del escenario.');
  const types=s.inventory.scopes.filter(t=>t.scope.kind==='type').map(t=>({id:t.id,point:t.months.find(p=>p.month===month)!}));
  const included=types.filter(t=>t.point.availability!=='infeasible'&&INVENTORY_FIELDS.every(k=>t.point[k]!==null));
  const sum=(field:typeof INVENTORY_FIELDS[number])=>included.length?included.reduce((n,t)=>n+t.point[field]!,0):null;
  const difference=(field:typeof INVENTORY_FIELDS[number])=>general[field]===null||sum(field)===null?null:general[field]!-sum(field)!;
  const terms={opening:difference('opening'),receipts:difference('receipts'),adjustments:difference('adjustments'),cost:difference('cost'),closing:difference('closing')};
  const explained=terms.opening===null||terms.receipts===null||terms.adjustments===null||terms.cost===null?null:
    terms.opening+terms.receipts+terms.adjustments-terms.cost;
  const residual=explained===null||terms.closing===null?null:terms.closing-explained;
  const tolerance=Number.EPSILON*8*Math.max(1,...INVENTORY_FIELDS.map(k=>Math.abs(general[k]??0)));
  scenarioAssert(residual===null||Math.abs(residual)<=tolerance,'inventory-bridge','El puente financiero no concilia.');
  const allocation=s.inventory.distribution.months.find(m=>m.month===month);
  const allocated=(compatible:boolean)=>allocation?inventoryMoney(allocation.rows.filter(r=>
    included.some(t=>t.id===r.id)===compatible&&r.receipts!==null).reduce((n,r)=>n+inventoryUnits(r.receipts!,9),0n),9):null;
  return freezeScenario({month,scenarioVersion:s.version,partial:included.length!==types.length,general,
    compatibleGT:Object.fromEntries(INVENTORY_FIELDS.map(k=>[k,sum(k)])),difference:terms,explainedClosingDifference:explained,
    floatingResidual:residual,tolerance,
    includedIds:included.map(t=>t.id),excluded:types.filter(t=>!included.some(g=>g.id===t.id)).map(t=>({id:t.id,reason:t.point.provenance})),
    budgetResidual:allocation?.residual??null,totalAssigned:allocation?.assigned??null,
    assignedToCompatibleGT:allocated(true),assignedToExcludedGT:allocated(false),
    warning:'Diferencia de apertura, ingresos sin atribuir, ajustes y universos de costo. No es un stock asignable ni una compensación financiera.'
      +(hybridFinancialCalendarActive(s.inventory.source.hybridFinancialPreparation)&&general.receipts===null
        ?' Los ingresos detallados siguen siendo una referencia prospectiva presupuestada; no acreditan los movimientos desconocidos del cierre publicado general.':'')});
}
/** Effective flow only: financial indicators, accounting margin and publication remain unavailable. */
export function scenarioFinancialIndicatorInput(s:FrozenPlanningScenario){
  scenarioAssert(s.inventory&&s.commerce,'inventory-source','Falta el candidato de inventario.');
  return freezeScenario({context:{brand:s.identity.brand,className:s.identity.className,year:s.identity.year},
    scenarioKey:s.identity.key,scenarioVersion:s.version,inventoryRevision:s.inventory.sourceIdentity,commercialRevision:s.commerce.sourceIdentity,
    policy:s.inventory.policy,financialComplete:false as const,indicators:'pending-recalculation' as const,
    scopes:s.inventory.scopes.map(t=>({id:t.id,scope:t.scope,months:t.months.map(flow=>({
      flow,commercial:scenarioCommercialResult(s,t.scope,{kind:'month',month:flow.month}).effective
    }))})),originalBudget:s.inventory.source.anchor,allocation:s.inventory.distribution,
    affected:s.inventory.changedFinancialGT,effectiveAccountingMargin:null,
    warning:'Universos comerciales y financieros independientes. No calcular indicadores combinando costos comerciales excluidos con stocks de otra cohorte.'});
}
