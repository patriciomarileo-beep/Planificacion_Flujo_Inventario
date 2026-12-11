import type { ScenarioFinancialPending } from './planning-scenario-financial-model';
import type { TbxFinancialCell } from './planning-tbx-presentation';
import type { PlanningTbxBundle } from './planning-tbx-model';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { editBusinessDetail } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { historyMargin } from './gtc-history-model';
import { inventoryUnits,inventoryMoney,quantizeInventorySource } from './inventory-distribution-money';
import { freezeScenario,scenarioAssert,scenarioCanonical } from './planning-scenario-model';
import { scenarioPoint } from './planning-scenario-source';
import { setScenarioSalesLeaf } from './planning-scenario-sales';
import { distributeScenarioSales } from './planning-scenario-distribution';
import { updateScenarioCommercial,scenarioCommercialPoint } from './planning-scenario-commercial';
import { cellHasProtection,changeCommercialProtection,validateCommercialProtections,commercialScopeId } from './planning-scenario-commercial-constraints';
import { allocateScenarioCostChange } from './planning-scenario-cost-allocation';
import { receiptAmount,putScenarioReceiptIntent } from './planning-scenario-receipts';
import { validateScenarioReceiptPlan } from './planning-scenario-receipts-source';
import { createTbxCommercialPlan } from './planning-tbx-commercial';
import { projectTbxInventory } from './planning-tbx-inventory';
import { createTbxPresentation } from './planning-tbx-presentation';
import { reconcileTbxFutureBudget,TBX_REPLENISHMENT_NOTICE } from './planning-tbx-replenishment';
import type { PlanningScenario,FrozenPlanningScenario,ScenarioAction,ScenarioScope,ScenarioSalesPoint,ScenarioMonth } from './planning-scenario-model';
import type { ScenarioCommercialPoint,ScenarioCommercialMonth } from './planning-scenario-commercial-model';
import type { PlanningFinancialOriginalPacket,PlanningFinancialScopeOriginals } from './planning-financial-originals';
import type { ScenarioAffected } from './planning-scenario-commercial-operations-model';
import type { TbxFutureBudgetPlan,TbxFutureScopeOverride } from './planning-tbx-replenishment';
import type { GtcHistoryFilters } from './gtc-history-model';

const q=(v:number)=>inventoryUnits(quantizeInventorySource(v,9).value,9);
const money=(v:bigint)=>inventoryMoney(v,9);
const book=(v:number|null)=>v===null?null:money(q(v));
const scopeId=(scope:GtcHistoryFilters)=>scope.gender===GTC_ALL?'general':JSON.stringify([JSON.parse(scope.gender),scope.type===GTC_ALL?null:JSON.parse(scope.type)]);
const inside=(scope:ScenarioScope,p:{gender:string|null;type:string|null})=>scope.kind==='general'||p.gender===scope.gender&&(scope.kind==='gender'||p.type===scope.type);
const sourceView=(s:PlanningScenario|FrozenPlanningScenario,id:string)=>s.tbx!.packet.scopes.find(p=>p.planningScope&&commercialScopeId(p.planningScope)===id);
const emptyReceipts=()=>({budgets:[],targets:[],protections:[],released:[],derivations:[]});
function salesPoint(id:string,gender:string|null,type:string|null,value:number|null,source:PlanningFinancialScopeOriginals,month:number):ScenarioSalesPoint{
 const cell=source.months[month-1].cells.sales;
 return {id,gender,type,original:value,effective:value,delta:value===null?null:'0',originalLedger:book(value),effectiveLedger:book(value),
  sourceBoundary:value===null?null:quantizeInventorySource(value,9),modification:'original',operationId:null,protected:false,
  availability:value===null?'pending':'available',partial:!!cell&&cell.availability==='partial',provisional:true,
  provenance:cell?.provenance??'Original directo TBX',originalProvenance:cell?.provenance??'Original directo TBX',
  reason:value===null?'Contexto sin referencia compatible; no equivale a cero.':null,revision:source.sourceIdentity,presentation:null};
}
function commercialPoint(p:ScenarioSalesPoint,cost:number|null):ScenarioCommercialPoint{
 const margin=p.effective!==null&&p.effective>0?historyMargin(p.effective,cost):null;
 return {id:p.id,gender:p.gender,type:p.type,sales:p.effective,cost,marginAmount:p.effective===null||cost===null?null:p.effective-cost,
  marginPercent:margin,marginBasis:margin,salesLedger:p.effectiveLedger,costLedger:book(cost),
  salesIds:p.effective===null?[]:[p.id],costIds:cost===null?[]:[p.id],partial:p.partial,provisional:true,
  provenance:p.provenance,reason:p.reason,manualMargin:false,operationId:null,costBoundary:cost===null?null:quantizeInventorySource(cost,9)};
}
/** Snapshot direct original DTOs into the same command/session model. No fabricated H4.2C or Toolbox. */
export function createTbxPlanningScenario(packet:PlanningFinancialOriginalPacket,baseline:TbxFutureBudgetPlan):FrozenPlanningScenario{
 scenarioAssert(packet.source.identity.model==='tbx'&&packet.source.context.year===2026,'tbx-context','Originales directos TBX de 2026 requeridos.');
 scenarioAssert(!Object.values(packet.source.direct.tables).some(t=>t.rows.some(r=>Number(r.ANO)===2026&&Number(r.MES)>8)),
  'tbx-observed-cutoff','El contexto contiene originales posteriores a agosto; no se habilita la edición sobre esos históricos con el corte provisional actual.');
 const scopes=structuredClone(packet.scopes) as PlanningFinancialScopeOriginals[],general=scopes.find(p=>p.planningScope?.kind==='general');
 scenarioAssert(general&&baseline.sourceIdentity===packet.source.financialIdentity,'tbx-source','Originales y presupuesto TBX incompatibles.');
 const stable=new Set(general.reconciliation.stableTypes.map(t=>JSON.stringify([t.gender,t.type])));
 const types=scopes.filter(p=>p.planningScope?.kind==='type');
 const months:ScenarioMonth[]=[],commerce:ScenarioCommercialMonth[]=[];
 for(let month=1;month<=12;month++){
  const value=(p:PlanningFinancialScopeOriginals,field:'sales'|'cost')=>month>8&&p.planningScope?.kind==='type'&&!stable.has(scopeId(p.selection))?null:p.months[month-1].inputs[field]?.value??null;
  const groups=types.map(p=>salesPoint(scopeId(p.selection),JSON.parse(p.selection.gender),JSON.parse(p.selection.type),value(p,'sales'),p,month));
  const commercial=types.map((p,i)=>commercialPoint(groups[i],value(p,'cost')));
  const genders=scopes.filter(p=>p.planningScope?.kind==='gender').map(p=>{
   const children=groups.filter(g=>g.gender===JSON.parse(p.selection.gender)&&g.effective!==null),v=month<=8||!baseline.publishable?value(p,'sales'):children.length?children.reduce((n,g)=>n+g.effective!,0):null;
   return salesPoint(scopeId(p.selection),JSON.parse(p.selection.gender),null,v,p,month);
  });
  const genderCommerce=genders.map(p=>{
   const original=scopes.find(s=>scopeId(s.selection)===p.id)!,children=commercial.filter(g=>g.gender===p.gender&&g.cost!==null);
   const c=month<=8||!baseline.publishable?value(original,'cost'):children.length?children.reduce((n,g)=>n+g.cost!,0):null;
   return {...commercialPoint(p,c),salesIds:groups.filter(g=>g.gender===p.gender&&g.effective!==null).map(g=>g.id),costIds:children.map(g=>g.id)};
  });
  const point=salesPoint('general',null,null,value(general,'sales'),general,month);
  const cg={...commercialPoint(point,value(general,'cost')),salesIds:groups.filter(g=>g.effective!==null).map(g=>g.id),costIds:commercial.filter(g=>g.cost!==null).map(g=>g.id)};
  const unused=(field:'salesLedger'|'costLedger')=>cg[field]===null?null:money(inventoryUnits(cg[field]!,9)-commercial.reduce((n,g)=>n+(g[field]===null?0n:inventoryUnits(g[field]!,9)),0n));
  months.push({month,editable:month>=9&&general.months[month-1].inputs.sales?.basis==='projected'&&general.months[month-1].inputs.cost?.basis==='projected',editabilityReason:month>=9?'Proyección TBX compatible; histórico directo protegido.':'Histórico TBX protegido, incluso agosto con costo estimado.',
   general:point,genders,groups,unassignedSales:unused('salesLedger'),pendingIds:groups.filter(g=>g.effective===null).map(g=>g.id)});
  commerce.push({month,groups:commercial,genders:genderCommerce,general:cg,unassignedSales:unused('salesLedger'),unassignedCost:unused('costLedger')});
 }
 const sourceIdentity=packet.source.financialIdentity,key=scenarioCanonical(['tbx-planning-v1',packet.source.identity,packet.source.context,sourceIdentity,baseline.targetDays]);
 const revisions={snapshot:packet.source.revisions.stock,toolbox:'tbx-receipts:'+packet.source.revisions.receipts,commercial:packet.source.revisions.commercial};
 const s:PlanningScenario={mode:'shadow',unit:'MMCLP',identity:{...packet.source.context,year:2026,datasetId:sourceIdentity,revisions,key},sourceIdentity,version:0,
  originals:{commercial:null,totals:null,businesses:null,months:structuredClone(months)},months,operations:[],
  commerce:{sourceIdentity,originals:{months:structuredClone(commerce),periods:[],accountingReference:null,generalReference:null},months:commerce,dirtyMonths:[]},
  tbx:{contract:'tbx-planning-v1',packet:freezeScenario(structuredClone(packet)) as PlanningFinancialOriginalPacket,targetDays:baseline.targetDays,baseline:structuredClone(baseline),funding:structuredClone(baseline),receipts:emptyReceipts(),views:[]},
  derived:{state:'original-only',dirtyMonths:[],costs:null,margins:null,inventory:null,businesses:null,reason:'Originales directos y proyecciones TBX; sin reconstrucción histórica.'}};
 updateTbxScenarioFinancial(s);
 return freezeScenario(s);
}
function refreshCommercial(s:PlanningScenario,month:number,id:string){
 const m=s.commerce!.months[month-1],base=s.commerce!.originals.months[month-1],sales=s.months[month-1];
 for(const p of [...m.groups,...m.genders,m.general]){
  if(p.type===null){
   const old=p.id==='general'?base.general:base.genders.find(g=>g.id===p.id)!;
   const children=m.groups.filter(g=>p.id==='general'||g.gender===p.gender);
   if(old.costLedger!==null){p.costLedger=money(inventoryUnits(old.costLedger,9)+children.reduce((n,g)=>{
    const b=base.groups.find(o=>o.id===g.id)!;return n+(g.costLedger===b.costLedger?0n:inventoryUnits(g.costLedger!,9)-inventoryUnits(b.costLedger!,9));},0n));p.cost=p.costLedger===old.costLedger?old.cost:Number(p.costLedger);}
   const sale=p.id==='general'?sales.general:sales.genders.find(g=>g.id===p.id)!;p.sales=sale.effective;p.salesLedger=sale.effectiveLedger;
  }
  p.marginPercent=p.sales!==null&&p.sales>0?historyMargin(p.sales,p.cost):null;
  p.marginAmount=p.sales===null||p.cost===null?null:p.sales-p.cost;p.marginBasis=p.marginPercent;p.operationId=id;
  p.provenance='Escenario TBX · operación '+id+'. '+p.provenance;
 }
 s.commerce!.dirtyMonths=s.commerce!.months.filter((m,i)=>m.groups.some((g,j)=>g.salesLedger!==s.commerce!.originals.months[i].groups[j].salesLedger||g.costLedger!==s.commerce!.originals.months[i].groups[j].costLedger)).map(m=>m.month);
}
/** Source-specific inputs around the same sales/cost kernels and transactional reducer. */
export function applyTbxScenarioMaterial(s:PlanningScenario,a:ScenarioAction,id:string):ScenarioAffected[]{
 scenarioAssert('month'in a&&s.months[a.month-1]?.editable,'historical','Históricos TBX protegidos; solo proyecciones compatibles de septiembre a diciembre.');
 const month=a.month,scope:ScenarioScope=a.kind==='set-receipt-budget'?{kind:'general'}:'scope'in a?a.scope:{kind:'general'};
 const m=s.months[month-1],c=s.commerce!.months[month-1],p=scenarioCommercialPoint(c,scope);
 scenarioAssert(p&&p.sales!==null&&p.cost!==null,'tbx-commercial-pending','El contexto no tiene ventas y costos futuros compatibles.');
 const selected=c.groups.filter(g=>inside(scope,g)&&g.sales!==null&&g.cost!==null);
 if(a.kind==='protect-commercial'){scenarioAssert(!a.businessId,'tbx-business','Canal no equivale a Negocio; edición por Negocio pendiente.');changeCommercialProtection(s,a,id);}
 else if(a.kind==='set-sales'){
  const target=receiptAmount(a.value),sp=scenarioPoint(m,scope)!;
  if(scope.kind==='type'){
   scenarioAssert(!cellHasProtection(s,month,scope.gender,scope.type,null,['sales','cost'])||target===sp.effectiveLedger,'protected-cell','La celda tiene una protección específica.');
   setScenarioSalesLeaf(m,sp,target,id,'direct');
  }else{
   const rows=m.groups.filter(g=>inside(scope,g)).map(g=>({...g,effectiveLedger:selected.some(p=>p.id===g.id)?g.effectiveLedger:null,
    protected:g.protected||cellHasProtection(s,month,g.gender!,g.type!,null,['sales','cost'])}));
   const amounts=distributeScenarioSales(rows,inventoryUnits(target,9)-inventoryUnits(sp.effectiveLedger!,9),a.policy!);
   for(const item of amounts)setScenarioSalesLeaf(m,m.groups.find(g=>g.id===item.id)!,item.value,id,'distributed');
   scenarioAssert(sp.effectiveLedger===target,'reconciliation','El objetivo comercial no conserva los saldos pendientes o protegidos.');
  }
  updateScenarioCommercial(s,a,id);
 }else if(a.kind==='set-cost'||a.kind==='set-margin'){
  const margin=a.kind==='set-margin';
  scenarioAssert(!margin||/^\d+(?:\.\d+)?$/.test(a.value)&&Number(a.value)<=100&&p.sales>0,'manual-margin-policy','Margen entre 0 y 100 y venta positiva requeridos.');
  const target=margin?book(editBusinessDetail([{name:p.id,sales:p.sales,cost:p.cost,margin:p.marginPercent}],p.id,'margin',a.value)[0].cost!):receiptAmount(a.value);
  scenarioAssert(target!==null,'tbx-cost','Costo objetivo pendiente.');
  const free=selected.filter(g=>!cellHasProtection(s,month,g.gender!,g.type!,null,['cost','margin'])&&!(g.manualMargin&&(margin?a.marginPolicy:a.costPolicy)==='protect-specific-margins'));
  const delta=inventoryUnits(target,9)-inventoryUnits(p.costLedger!,9);
  scenarioAssert(free.length||delta===0n,'no-free-groups','No hay Tipos libres para distribuir el costo.');
  const changes=delta===0n?free.map(g=>({id:g.id,cost:g.cost!})):target==='0'?free.map(g=>({id:g.id,cost:0})):
   allocateScenarioCostChange(free.filter(g=>g.sales!>0).map(g=>({id:g.id,groupId:g.id,weight:q(g.sales!),sales:g.sales!,cost:g.cost!})),delta,!margin);
  for(const change of changes){const g=c.groups.find(g=>g.id===change.id)!;g.cost=change.cost;g.costLedger=book(change.cost);g.costBoundary=quantizeInventorySource(change.cost,9);g.manualMargin=margin&&scope.kind==='type';}
  refreshCommercial(s,month,id);
  scenarioAssert(p.costLedger===target,'reconciliation','El costo objetivo no concilia con los importes pendientes o protegidos.');
 }else if(a.kind==='set-receipt-budget'||a.kind==='set-receipt-assignment'){
  const displayed=scope.kind==='gender'?s.tbx!.views.find(v=>scopeId(v.scope)===commercialScopeId(scope))?.rows.find(r=>r.id==='receipts')?.cells[month-1] as TbxFinancialCell|undefined:undefined;
  scenarioAssert(!(scope.kind==='gender'&&s.tbx!.funding.publishable&&displayed?.futureBudget?.basis==='independent-reference'),
   'receipt-cohort','Género conserva una referencia independiente de otra cohorte. Asigna desde los Tipos compatibles o modifica el presupuesto general; no se aplica la referencia como ingreso financiado.');
  scenarioAssert(a.kind==='set-receipt-budget'||a.semantics==='total','receipt-semantics','La asignación debe ser un total mensual.');
  if(scope.kind!=='general')scenarioAssert(s.tbx!.baseline.scopes.some(p=>p.selection.gender===JSON.stringify(scope.gender)&&(scope.kind==='gender'||p.selection.type===JSON.stringify(scope.type)))||
    sourceView(s,scope.kind==='type'?commercialScopeId(scope):selected[0]?.id)?.inventoryProjection.state==='available','receipt-trajectory','No existe una trayectoria directa compatible para asignar ingresos.');
  putScenarioReceiptIntent(s.tbx!.receipts,scope,month,receiptAmount(a.value),a.policy,id);validateScenarioReceiptPlan(s);
 }else scenarioAssert(false,'tbx-operation','Operación no habilitada para este contexto TBX.');
 validateCommercialProtections(s);
 return selected.map(g=>({month,id:g.id}));
}

/** Reuses TBX commercial horizon, fixed-budget trajectory and exact receipt pool evaluator. */
export function updateTbxScenarioFinancial(s:PlanningScenario){
 const t=s.tbx!;if(!t)return;
 const commercial=createTbxCommercialPlan(t.packet.source.direct as PlanningTbxBundle),modified=new Map<string,PlanningFinancialScopeOriginals>();
 for(const raw of t.packet.scopes){
  const original={...raw,months:raw.months.map(m=>({...m,inputs:{...m.inputs}}))} as PlanningFinancialScopeOriginals,id=scopeId(raw.selection);
  const values=s.commerce!.months.map(m=>original.planningScope?scenarioCommercialPoint(m,original.planningScope):null);
  for(let i=8;i<12;i++)for(const field of ['sales','cost'] as const)if(values[i]){
   original.months[i].inputs[field]={value:values[i]![field],basis:'projected',conditional:true,reason:'Escenario financiero TBX · versión '+s.version+'. '+values[i]!.provenance};
  }
  original.commercialHorizon=commercial.horizon(original.selection,original.months.map(m=>({month:m.month,
   sales:m.inputs.sales?.value??null,cost:m.inputs.cost?.value??null,salesCompatible:m.inputs.sales?.value!=null,costCompatible:m.inputs.cost?.value!=null,
   salesBasis:m.month<=8?'observed':'estimated',costBasis:m.month<8?'observed':'estimated'})));
  const costs=[...original.months.slice(8).map(m=>({groupId:id,year:2026,month:m.month,value:m.inputs.cost?.value==null?null:quantizeInventorySource(m.inputs.cost.value,9).value,
   evidence:m.inputs.cost?.value===0?'certified-zero' as const:'projected' as const,zeroCertificate:m.inputs.cost?.value===0?'Cero confirmado en escenario local, no observación nueva.':undefined,
   revision:s.sourceIdentity,provenance:m.inputs.cost?.reason??'Costo TBX'})),
   ...original.commercialHorizon.months.map(m=>({groupId:id,year:2027,month:m.month,value:m.cost===null?null:quantizeInventorySource(m.cost,9).value,
    evidence:'projected' as const,revision:s.sourceIdentity,provenance:m.reason}))];
  const fixed=id==='general'?Object.fromEntries(t.baseline.months.map(m=>[m.month,t.receipts.budgets.some(b=>b.month===m.month)?Number(t.receipts.budgets.find(b=>b.month===m.month)!.value):m.budget])):undefined;
  original.inventoryProjection=projectTbxInventory({year:2026,groupId:id,revision:s.sourceIdentity,targetDays:t.targetDays,
   augustStock:raw.months[7].inputs.closing?.value??null,costs,fixedReceipts:fixed});
  modified.set(id,original);
 }
 const plan=reconcileTbxFutureBudget({sourceIdentity:s.sourceIdentity,context:{brand:s.identity.brand,className:s.identity.className,year:s.identity.year},targetDays:t.targetDays,
  read:scope=>{const p=modified.get(scopeId(scope));scenarioAssert(p,'tbx-scope','Contexto directo ausente.');return p;},
  constraints:[9,10,11,12].map(month=>({month,
   types:t.receipts.targets.filter(p=>p.month===month&&p.scope.kind==='type').map(p=>({id:commercialScopeId(p.scope),value:p.value,operationId:p.operationId})),
   genders:t.receipts.targets.filter(p=>p.month===month&&p.scope.kind==='gender').map(p=>({gender:(p.scope as {gender:string}).gender,value:p.value,operationId:p.operationId}))})),
  protections:t.receipts.protections});
 t.funding=plan as TbxFutureBudgetPlan;
 const adapter=createTbxPresentation(t.packet.source.direct as PlanningTbxBundle,()=>Date.parse(t.packet.validity.checkedAt),()=>t.packet.validity,(scope)=>{
  const original=modified.get(scopeId(scope));if(!original)return null;
  const active=plan.scopes.find(p=>scenarioCanonical(p.selection)===scenarioCanonical(scope));
    const sameCommercial=!!active&&active.months.every(m=>(['sales','cost'] as const).every(field=>{
   const value=original.months[m.month-1].inputs[field]?.value??null;
   return m[field]===value||m[field]!==null&&value!==null&&q(m[field]!)===q(value);
  }));
  if(active&&sameCommercial)return {...active,recalculateHistoricalCoverage:s.version>0&&!active.partial} as TbxFutureScopeOverride;
  // Failed funding does not erase a compatible independent projection. These
  // are needs/references only: the rejected pool remains rejected and owns no grants.
  const reference=!plan.publishable||!!active&&!sameCommercial;
  const reason=reference?'Referencia independiente de '+(scope.gender===GTC_ALL?'Marca/Clase':scope.type===GTC_ALL?'Género':'Tipo')
   +': necesidad e inventario estimados, no asignación financiada ni recepción confirmada. '+plan.reason:plan.reason;
  const rows=original.inventoryProjection.months.map(p=>({...p,
   sales:original.months[p.month-1].inputs.sales?.value??null,cost:original.months[p.month-1].inputs.cost?.value??null,
   ...(reference?{}:{opening:null,receipts:null,adjustments:null,closing:null,stockTarget:null,gap:null}),reason:reason+' '+p.reason}));
  return {selection:{...scope},basis:reference?'independent-reference':scope.gender===GTC_ALL?'general-control':scope.type===GTC_ALL?'known-types':'type',
   partial:!reference&&scope.type===GTC_ALL&&scope.gender!==GTC_ALL,cohortCompatible:reference,months:rows,horizon:original.commercialHorizon,
   recalculateHistoricalCoverage:s.version>0,historicalRows:original.rows,reason};
 });
 t.views=t.packet.scopes.map(p=>({scope:{...p.selection},rows:adapter.read(p.selection,t.targetDays).rows,
  horizon:adapter.auxiliaryCommercialHorizon(p.selection,t.targetDays),inventory:adapter.inventoryProjection(p.selection,t.targetDays)}));
}
/** Source-specific invariants; common replay, version/policy checks and immutable proof remain mandatory. */
export function validateTbxScenarioFinancial(s:FrozenPlanningScenario,original:FrozenPlanningScenario){
 scenarioAssert(s.tbx&&original.tbx&&s.commerce,'tbx-source','Falta el original financiero directo.');
 scenarioAssert(s.tbx.packet.source.financialIdentity===original.tbx.packet.source.financialIdentity&&s.sourceIdentity===original.sourceIdentity,
  'source-conflict','Originales TBX de otra identidad, modelo o permisos.');
 for(let i=0;i<8;i++){
  scenarioAssert(scenarioCanonical(s.months[i])===scenarioCanonical(original.months[i])&&scenarioCanonical(s.commerce.months[i])===scenarioCanonical(original.commerce!.months[i]),
   'historical','La operación alteró originales históricos directos TBX.');
 }
 validateScenarioReceiptPlan(s as PlanningScenario);
 const pending:ScenarioFinancialPending[]=[{path:'accounting',state:'original-pending' as const,reason:'Margen contable y GMROI contable pendientes; sin complemento aprobado.'},
  {path:'businesses',state:'original-pending' as const,reason:'Canal se conserva; no se declara una equivalencia automática con Negocio.'}];
 const plan=s.tbx.funding;
 for(const view of s.tbx.views)if(view.rows.find(r=>r.id==='receipts')?.cells.slice(8).some(c=>(c as TbxFinancialCell).futureBudget?.basis==='independent-reference'))
  pending.push({path:'inventory-reference/'+scopeId(view.scope),state:'derived-pending',reason:'Proyección independiente disponible; no equivale a una asignación financiada del reparto.'});
 for(const excluded of plan.excluded)pending.push({path:'inventory/'+JSON.stringify([excluded.gender,excluded.type]),state:'backed-partial',reason:excluded.reason});
 if(!plan.publishable)pending.push({path:'inventory',state:s.version?'derived-pending':'original-pending',reason:plan.reason});
 for(const m of plan.months)if(plan.publishable){
  scenarioAssert(m.budget!==null&&m.assigned!==null&&m.residual!==null&&q(m.budget)===q(m.assigned)+q(m.residual)&&m.residual>=0,
   'financial-budget','El presupuesto no coincide con asignado más saldo pendiente.');
  for(const p of m.rows)scenarioAssert(p.opening!==null&&p.receipts!==null&&p.cost!==null&&p.closing!==null&&q(p.opening)+q(p.receipts)-q(p.cost)===q(p.closing)&&p.closing>=0,
   'financial-identity','Identidad o stock futuro incompatible.');
 }
 for(const view of s.tbx.views)for(const r of view.rows)for(const c of [...r.cells,...Object.values(r.periodCells??{})]){
  scenarioAssert(c.kind==='value'&&(c.value==null||Number.isFinite(c.value)),'financial-representation','La presentación contiene valores inválidos.');
 }
 return {pending,checks:{replayedOperations:s.operations.length,budgetMonths:plan.publishable?4:0,
  inventoryPoints:plan.months.reduce((n,m)=>n+m.rows.length,0),periods:s.tbx.views.length*3,indicators:s.tbx.views.reduce((n,v)=>n+v.rows.length*15,0)}};
}
