import { deeplyImmutableFinancialData } from './planning-scenario-financial-integrity';
import { historyMargin } from './gtc-history-model';
import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { prepareReceiptPools, grantReceiptNeeds, receiptReservations, validateReceiptPoolProtections } from './replenishment-receipt-constraints';
import { evaluateFutureInventory } from './future-inventory-target';
import { inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import { freezeScenario, scenarioCanonical } from './planning-scenario-model';
import type { FutureInventoryCost } from './future-inventory-target';
import type { ReceiptAllocationConstraints } from './replenishment-receipt-constraints';
import type { ScenarioReceiptProtection } from './planning-scenario-receipts-model';
import type { PlanningFinancialScopeOriginals } from './planning-financial-originals';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { TbxInventoryProjection, TbxInventoryProjectionMonth, TbxInventoryTargetDays } from './planning-tbx-inventory';
import type { TbxCommercialHorizon, TbxCommercialReconciliation } from './planning-tbx-commercial';
import type { MonthlyGridRow } from './monthly-planning-grid';

export const TBX_REPLENISHMENT_POLICY = 'tbx-single-monthly-budget-v1';
export const TBX_REPLENISHMENT_NOTICE = 'Reparto provisional TBX: General C conserva el presupuesto mensual; A respalda los Tipos estables y Género C es referencia independiente. Mínimos antes que cobertura, sin anticipar presupuesto posterior. Reservas y saldos sin asignar explícitos; no son históricos sin atribución. No certifica una conciliación completa ni habilita edición.';
export interface TbxFundedRow extends TbxInventoryProjectionMonth {
  id:string;gender:string;type:string;minimumNeed:number;minimumAssigned:number;
  unfundedMinimum:number;unfundedCoverage:number;costBoundary:{original:string;value:string;difference:string};
}
export interface TbxBudgetMonth {
  month:number;budget:number|null;assigned:number|null;residual:number|null;reserved:number|null;
  budgetBoundary?:{original:string;value:string;difference:string};
  commercial?:{controlSales:string;controlCost:string;knownSales:string;knownCost:string;pendingSales:string;pendingCost:string};
  minimumNeed:number|null;unfundedMinimum:number|null;unfundedCoverage:number|null;
  reservations:Array<{gender:string;target:string;assigned:string;pending:string}>;
  rows:TbxFundedRow[];
}
export interface TbxFutureScopeOverride {
  recalculateHistoricalCoverage?:boolean;
  selection:GtcHistoryFilters;partial:boolean;cohortCompatible:boolean;basis:'general-control'|'known-types'|'type'|'independent-reference';
  months:Array<TbxInventoryProjectionMonth & {sales:number|null;allocation?:{minimumNeed:number;minimumAssigned:number;coverageAssigned:number;unfundedMinimum:number;unfundedCoverage:number}}>;
  horizon:TbxCommercialHorizon;historicalRows:MonthlyGridRow[];reason:string;
}
export interface TbxFutureBudgetPlan {
  policy:typeof TBX_REPLENISHMENT_POLICY;sourceIdentity:string;key:string;targetDays:TbxInventoryTargetDays;
  state:'partial'|'infeasible'|'pending';publishable:boolean;reason:string;
  months:TbxBudgetMonth[];scopes:TbxFutureScopeOverride[];
  excluded:Array<{gender:string|null;type:string|null;reason:string}>;
  references:TbxCommercialReconciliation;historicalUnattributed:'separate-original-records';
}
type Original=ScenarioReadonly<PlanningFinancialScopeOriginals>;
export interface TbxFutureSource {
  sourceIdentity:string;context:Pick<GtcHistoryFilters,'brand'|'className'|'year'>;targetDays:TbxInventoryTargetDays;
  read:(scope:GtcHistoryFilters)=>Original;
  constraints?:ReceiptAllocationConstraints['months'];
  protections?:readonly ScenarioReceiptProtection[];
}
const q=(value:number)=>inventoryUnits(quantizeInventorySource(value,9).value,9);
const money=(value:bigint)=>Number(inventoryMoney(value,9));
const sum=(values:readonly bigint[])=>values.reduce((n,x)=>n+x,0n);
const positive=(value:bigint)=>value>0n?value:0n;
const numeric=(values:readonly (number|null)[])=>values.some(v=>v===null)?null:values.reduce<number>((n,v)=>n+v!,0);
const validatedRows=new WeakSet<object>();
function historicalRows(rows:ScenarioReadonly<MonthlyGridRow[]>):MonthlyGridRow[]{
 if(validatedRows.has(rows)||deeplyImmutableFinancialData(rows)){validatedRows.add(rows);return rows as MonthlyGridRow[];}
 return structuredClone(rows) as MonthlyGridRow[];
}
const mutable=<T>(value:ScenarioReadonly<T>):T=>structuredClone(value) as T;
/** Wraps the existing exact pools/needs allocator over direct TBX originals. No historical reconstruction. */
export function reconcileTbxFutureBudget(input:TbxFutureSource):ScenarioReadonly<TbxFutureBudgetPlan> {
  const generalSelection={...input.context,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL},general=input.read(generalSelection);
  if(general.sourceIdentity!==input.sourceIdentity||general.targetDays!==input.targetDays)throw Error('Original general TBX incompatible.');
  const references=mutable<TbxCommercialReconciliation>(general.reconciliation);
  const plan:TbxFutureBudgetPlan={policy:TBX_REPLENISHMENT_POLICY,sourceIdentity:input.sourceIdentity,
    key:scenarioCanonical([TBX_REPLENISHMENT_POLICY,input.sourceIdentity,input.targetDays,input.constraints??[],input.protections??[]]),
    targetDays:input.targetDays,state:'pending',publishable:false,reason:'',months:general.inventoryProjection.months.map(m=>({
      month:m.month,budget:m.receipts,assigned:null,residual:null,reserved:null,minimumNeed:null,
      unfundedMinimum:null,unfundedCoverage:null,reservations:[],rows:[]})),scopes:[],excluded:[],
    references,historicalUnattributed:'separate-original-records'};
  const reject=(reason:string,state:'infeasible'|'pending'='infeasible')=>{
    plan.reason=reason;plan.state=state;plan.scopes=[];return freezeScenario(plan);
  };
  if(input.context.year!==2026||!references.active||general.inventoryProjection.state!=='available')
    return reject('Falta un presupuesto General C compatible desde agosto de 2026.','pending');
  if(references.months.some(m=>m.pendingSales!==null&&m.pendingSales<0||m.pendingCost!==null&&m.pendingCost<0))
    return reject('Los Tipos A superan el control General C; no se recortan ni compensan referencias.');
  const seeds=references.stableTypes.filter(t=>t.gender!==null&&t.type!==null).map(t=>{
    const selection={...generalSelection,gender:gtcValue(t.gender),type:gtcValue(t.type)},original=input.read(selection);
    if(original.sourceIdentity!==input.sourceIdentity||original.targetDays!==input.targetDays)throw Error('Original de Tipo TBX incompatible.');
    return {id:JSON.stringify([t.gender,t.type]),gender:t.gender!,type:t.type!,selection,original,
      ready:original.inventoryProjection.state==='available'&&original.months.slice(8).every(m=>m.inputs.cost?.value!=null&&m.inputs.sales?.value!=null)};
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  for(const t of references.pendingTypes)plan.excluded.push({...t,reason:'Referencia comercial insuficiente; no recibe una distribución automática.'});
  for(const t of seeds.filter(t=>!t.ready))plan.excluded.push({gender:t.gender,type:t.type,reason:'Faltan cierre directo de agosto, costos u horizonte compatibles.'});
  const eligible=seeds.filter(t=>t.ready);
  if(!eligible.length)return reject('No hay Tipos con trayectoria financiera compatible.','pending');
  const previous=new Map(eligible.map(t=>[t.id,q(t.original.inventoryProjection.months[0].opening!)]));
  try {
    if(input.constraints?.some(m=>![9,10,11,12].includes(m.month))||new Set(input.constraints?.map(m=>m.month)).size!==(input.constraints?.length??0))
      throw Error('Períodos de reservas TBX incompatibles o duplicados.');
    for(const budgetMonth of plan.months){
      const selected=general.months[budgetMonth.month-1],sale=selected.inputs.sales?.value,cost=selected.inputs.cost?.value;
      if(sale==null||cost==null)return reject('Control comercial General C incompleto.','pending');
      const sales=seeds.map(t=>t.original.months[budgetMonth.month-1].inputs.sales?.value),costs=seeds.map(t=>t.original.months[budgetMonth.month-1].inputs.cost?.value);
      if(sales.some(v=>v==null)||costs.some(v=>v==null))return reject('Tipo A con proyección comercial incompleta.','pending');
      const controlSales=q(sale),controlCost=q(cost),knownSales=sum(sales.map(v=>q(v!))),knownCost=sum(costs.map(v=>q(v!)));
      if(controlSales<knownSales||controlCost<knownCost)return reject('Los Tipos A superan el control comercial General C; no se recortan sus importes.');
      budgetMonth.commercial={controlSales:inventoryMoney(controlSales,9),controlCost:inventoryMoney(controlCost,9),knownSales:inventoryMoney(knownSales,9),knownCost:inventoryMoney(knownCost,9),pendingSales:inventoryMoney(controlSales-knownSales,9),pendingCost:inventoryMoney(controlCost-knownCost,9)};
      const month=budgetMonth.month,budget=budgetMonth.budget;
      if(budget===null||!Number.isFinite(budget)||budget<0) return reject('Presupuesto mensual ausente o incompatible.','pending');
      const constraint=input.constraints?.find(m=>m.month===month),budgetUnits=q(budget),assigned=new Map(eligible.map(t=>[t.id,0n]));
      budgetMonth.budgetBoundary=quantizeInventorySource(budget,9);budgetMonth.budget=money(budgetUnits);
      validateReceiptPoolProtections(month,budgetUnits,constraint,input.protections??[]);
      const prepared=eligible.map(t=>{
        const opening=previous.get(t.id)!,point=t.original.months[month-1],value=point.inputs.cost!.value!;
        const costBoundary=quantizeInventorySource(value,9),cost=inventoryUnits(costBoundary.value,9);
        if(cost<0n)throw Error('Costo futuro negativo; reparto rechazado.');
        const costs:FutureInventoryCost[]=[...t.original.months.slice(8).map(m=>({groupId:t.id,year:2026,month:m.month,
          value:m.inputs.cost?.value==null?null:quantizeInventorySource(m.inputs.cost.value,9).value,evidence:'projected' as const,revision:input.sourceIdentity,provenance:m.inputs.cost?.reason??''})),
          ...t.original.commercialHorizon.months.map(m=>({groupId:t.id,year:m.year,month:m.month,value:m.cost===null?null:quantizeInventorySource(m.cost,9).value,
            evidence:'projected' as const,revision:input.sourceIdentity,provenance:m.reason}))];
        const assessment=evaluateFutureInventory({groupId:t.id,close:{year:2026,month},stock:inventoryMoney(opening,9),
          stockState:'compatible',stockProvenance:'Cierre directo de agosto y continuidad con asignaciones efectivas TBX.',
          costs,costRevision:input.sourceIdentity,horizonEnd:{year:2027,month:12},targetDays:input.targetDays,compatible:true});
        if(assessment.target.state!=='available'||!assessment.target.inventory)throw Error('Horizonte de cobertura de Tipo incompatible.');
        return {t,opening,cost,costBoundary,target:q(assessment.target.inventory.value),minimum:positive(cost-opening)};
      });
      const poolRows=eligible.map(t=>({id:t.id,gender:t.gender,ready:true}));
      const pools=prepareReceiptPools(poolRows,budgetUnits,constraint,assigned);
      for(const pool of pools)grantReceiptNeeds(pool,prepared.map(p=>({id:p.t.id,cost:positive(p.minimum-assigned.get(p.t.id)!)})),assigned);
      const missingMinimum=sum(prepared.map(p=>positive(p.minimum-assigned.get(p.t.id)!)));
      budgetMonth.minimumNeed=money(sum(prepared.map(p=>p.minimum)));budgetMonth.unfundedMinimum=money(missingMinimum);
      if(missingMinimum>0n){
        budgetMonth.assigned=money(sum([...assigned.values()]));budgetMonth.residual=money(sum(pools.map(p=>p.residual)));
        return reject('Presupuesto de '+month+'/2026 insuficiente para el mínimo de inventario: faltan '+inventoryMoney(missingMinimum,9)+' MM CLP. No se utiliza presupuesto posterior ni se publica un reparto parcial.');
      }
      for(const pool of pools)grantReceiptNeeds(pool,prepared.map(p=>({id:p.t.id,cost:positive(p.cost+p.target-p.opening-assigned.get(p.t.id)!)})),assigned);
      budgetMonth.rows=prepared.map(p=>{
        const receipts=assigned.get(p.t.id)!,closing=p.opening+receipts-p.cost;
        if(closing<0n)throw Error('Stock negativo; reparto rechazado atómicamente.');
        previous.set(p.t.id,closing);
        return {id:p.t.id,gender:p.t.gender,type:p.t.type,month,opening:money(p.opening),receipts:money(receipts),
          adjustments:0,cost:money(p.cost),closing:money(closing),stockTarget:money(p.target),gap:money(p.target-closing),
          minimumNeed:money(p.minimum),minimumAssigned:money(receipts<p.minimum?receipts:p.minimum),
          unfundedMinimum:0,unfundedCoverage:money(positive(p.target-closing)),costBoundary:p.costBoundary,
          reason:TBX_REPLENISHMENT_NOTICE+' Objetivo '+input.targetDays+' días. Asignación financiada del mes, no necesidad independiente ni compra confirmada.'};
      });
      const residual=sum(pools.map(p=>p.residual)),total=sum([...assigned.values()]);
      if(total+residual!==budgetUnits)throw Error('El reparto no conserva exactamente el presupuesto mensual.');
      budgetMonth.assigned=money(total);budgetMonth.residual=money(residual);
      budgetMonth.reservations=receiptReservations(pools,poolRows,assigned);
      budgetMonth.reserved=money(sum(budgetMonth.reservations.map(r=>inventoryUnits(r.pending,9))));
      budgetMonth.unfundedCoverage=money(sum(budgetMonth.rows.map(r=>q(r.unfundedCoverage))));
    }
  } catch(error){return reject(error instanceof Error?error.message:'Reparto incompatible.');}
  const baseOverride=(selection:GtcHistoryFilters,original:Original,basis:TbxFutureScopeOverride['basis'],
    points:TbxFutureScopeOverride['months'],partial:boolean,cohortCompatible:boolean,horizon:TbxCommercialHorizon):TbxFutureScopeOverride=>({
      selection,basis,months:points,partial,cohortCompatible,horizon,historicalRows:historicalRows(original.rows),
      reason:TBX_REPLENISHMENT_NOTICE+(partial?' Subtotal de Tipos respaldados; no representa todo el Género. Los stocks futuros pueden pertenecer a una cohorte menor que el histórico agregado.':'')});
  plan.scopes.push(baseOverride(generalSelection,general,'general-control',general.inventoryProjection.months.map(m=>({...m,
    sales:general.months[m.month-1].inputs.sales?.value??null,allocation:{minimumNeed:plan.months.find(p=>p.month===m.month)!.minimumNeed!,minimumAssigned:plan.months.find(p=>p.month===m.month)!.rows.reduce((n,r)=>n+r.minimumAssigned,0),coverageAssigned:plan.months.find(p=>p.month===m.month)!.rows.reduce((n,r)=>n+Math.max(0,r.receipts!-r.minimumAssigned),0),unfundedMinimum:0,unfundedCoverage:plan.months.find(p=>p.month===m.month)!.unfundedCoverage!}})),false,true,mutable<TbxCommercialHorizon>(general.commercialHorizon)));
  for(const t of seeds){
    if(!t.ready)continue;
    plan.scopes.push(baseOverride(t.selection,t.original,'type',plan.months.map(m=>({...m.rows.find(r=>r.id===t.id)!,
      sales:t.original.months[m.month-1].inputs.sales?.value??null,allocation:{minimumNeed:m.rows.find(r=>r.id===t.id)!.minimumNeed,minimumAssigned:m.rows.find(r=>r.id===t.id)!.minimumAssigned,coverageAssigned:Math.max(0,m.rows.find(r=>r.id===t.id)!.receipts!-m.rows.find(r=>r.id===t.id)!.minimumAssigned),unfundedMinimum:0,unfundedCoverage:m.rows.find(r=>r.id===t.id)!.unfundedCoverage}})),false,true,mutable<TbxCommercialHorizon>(t.original.commercialHorizon)));
  }
  for(const gender of [...new Set(seeds.map(t=>t.gender))]){
    const children=seeds.filter(t=>t.gender===gender),funded=children.filter(t=>t.ready);
    const selection={...generalSelection,gender:gtcValue(gender)},original=input.read(selection);
    const august=numeric(funded.map(t=>t.original.inventoryProjection.months[0].opening));
    const originalAugust=original.months[7].inputs.closing?.value??null;
    const partial=references.pendingTypes.some(t=>t.gender===gender)||funded.length!==children.length||august===null||originalAugust===null||q(august)!==q(originalAugust);
    const horizon=mutable<TbxCommercialHorizon>(original.commercialHorizon);
    horizon.referenceSales2025=numeric(children.map(t=>t.original.commercialHorizon.referenceSales2025));
    horizon.closingSales2026=numeric(children.map(t=>t.original.commercialHorizon.closingSales2026));
    horizon.growthFactor=null;horizon.revision=scenarioCanonical([input.sourceIdentity,TBX_REPLENISHMENT_POLICY,gender]);
    horizon.provenance='Subtotal del horizonte 2027 de los Tipos A compatibles; Género C permanece como referencia independiente.';
    horizon.months=horizon.months.map(m=>({...m,sales:numeric(children.map(t=>t.original.commercialHorizon.months[m.month-1].sales)),
      cost:numeric(children.map(t=>t.original.commercialHorizon.months[m.month-1].cost)),baseSales:numeric(children.map(t=>t.original.commercialHorizon.months[m.month-1].baseSales)),baseCost:numeric(children.map(t=>t.original.commercialHorizon.months[m.month-1].baseCost)),margin:null,reason:horizon.provenance}));
    horizon.months=horizon.months.map(m=>({...m,margin:m.sales!==null&&m.sales>0?historyMargin(m.sales,m.cost):null}));
    const points=plan.months.map(m=>{
      const rows=m.rows.filter(r=>r.gender===gender),field=(k:'opening'|'receipts'|'cost'|'closing'|'stockTarget'|'gap')=>rows.length?numeric(rows.map(r=>r[k])):null;
      return {month:m.month,opening:field('opening'),receipts:field('receipts'),adjustments:rows.length?0:null,
        cost:numeric(children.map(t=>t.original.months[m.month-1].inputs.cost?.value??null)),
        closing:field('closing'),stockTarget:field('stockTarget'),gap:field('gap'),
        sales:numeric(children.map(t=>t.original.months[m.month-1].inputs.sales?.value??null)),allocation:{minimumNeed:rows.reduce((n,r)=>n+r.minimumNeed,0),minimumAssigned:rows.reduce((n,r)=>n+r.minimumAssigned,0),coverageAssigned:rows.reduce((n,r)=>n+Math.max(0,r.receipts!-r.minimumAssigned),0),unfundedMinimum:0,unfundedCoverage:rows.reduce((n,r)=>n+r.unfundedCoverage,0)},
        reason:TBX_REPLENISHMENT_NOTICE+' Subtotal compatible por Género; no se aplica el cero de necesidades C como prohibición de asignar.'};
    });
    plan.scopes.push(baseOverride(selection,original,'known-types',points,partial,funded.length===children.length,horizon));
  }
  plan.state='partial';plan.publishable=true;plan.reason=TBX_REPLENISHMENT_NOTICE;
  return freezeScenario(plan);
}
