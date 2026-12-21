import { calculateAnnual } from './semester-totals';
import type { ScenarioAction, ScenarioScope } from './planning-scenario-model';
import type { PlanningRuntimeEntry } from './planning-scenario-runtime';
import type { HybridMonthlyRecord } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence';

export interface FinancialTreeNode {
  id:string; scope:ScenarioScope; name:string; sales:number|null; state:'available'|'partial'|'pending';
  direct:boolean; propagated:boolean; unchanged:boolean; children:FinancialTreeNode[];
  edit?:{label:string;month:number;previous:number;value:number;unit:'money'|'percent'};
}
export interface FinancialTree {
  id:string; brand:string; className:string; year:number; author:string; savedAt:string;
  sheets:number; genders:number; types:number; directSheets:number; propagatedSheets:number; root:FinancialTreeNode;
}
export const financialTreeScopeKey=(scope:ScenarioScope)=>JSON.stringify(scope.kind==='general'?['general']:
  scope.kind==='gender'?['gender',scope.gender]:['type',scope.gender,scope.type]);
const financialActions=new Set(['set-sales','set-cost','set-margin','set-business-sales','set-business-cost','set-business-margin',
  'set-receipt-budget','set-receipt-assignment','set-receipts-from-financial-days']);
const protectionActions=new Set(['protect','protect-commercial','protect-receipts']);
const amounts=['VENTA_NETA','SALIDAS_COSTO','STOCK_INICIAL','INGRESOS_PREVISTOS','AJUSTES_PREVISTOS','STOCK_FINAL'] as const;
const collator=new Intl.Collator('es-CL');
function operationOrigin(action:ScenarioAction):ScenarioScope|null {
  if('scope'in action)return action.scope;
  if(action.kind==='set-receipt-budget')return {kind:'general'};
  if(action.kind==='protect'||action.kind==='restore-cell')return {kind:'type',gender:action.gender,type:action.type};
  return null;
}
/** A small presentation model only. Amounts always come from the verified stored monthly records. */
export function buildFinancialTree(entry:PlanningRuntimeEntry):FinancialTree {
  if(!entry.saved?.authorized||!entry.saved.ready)throw Error('No hay una planificación recuperada y autorizada para explorar.');
  const {plan,recovery}=entry.saved.packet,meta=recovery.metadata;
  const scenario=entry.session.applied.financial?.scenario??entry.session.applied.commercial;
  const header=JSON.parse(plan.tables.general[0].DETALLE_JSON).hybrid.manifest;
  const atSavedVersion=header.appliedVersion===entry.session.applied.version&&header.scenarioVersion===scenario.version;
  const grouped=new Map<string,{scope:ScenarioScope;rows:HybridMonthlyRecord[];partial:boolean}>();
  for(const level of ['general','gender','type'] as const)for(const row of plan.tables[level]){
    const scope:ScenarioScope=level==='general'?{kind:'general'}:level==='gender'?{kind:'gender',gender:row.GENERO!}:
      {kind:'type',gender:row.GENERO!,type:row.TIPO!};
    const key=financialTreeScopeKey(scope),group=grouped.get(key)??{scope,rows:[],partial:false};
    group.rows.push(row);
    const evidence=JSON.parse(row.DETALLE_JSON).hybrid.evidence;
    group.partial ||= evidence.flow.partial||evidence.commercial.partial||['pending','infeasible'].includes(evidence.flow.availability);
    grouped.set(key,group);
  }
  const nodes=new Map<string,FinancialTreeNode>();
  for(const [id,{scope,rows,partial}] of grouped){
    const annual=calculateAnnual({rule:'sum',values:rows.map(row=>({month:row.MES,value:row.VENTA_NETA}))});
    const values=rows.flatMap(row=>amounts.map(field=>row[field])),known=values.filter(v=>v!==null&&Number.isFinite(v)).length;
    const name=scope.kind==='general'?`${header.context.brand} / ${header.context.className}`:
      scope.kind==='gender'?scope.gender??'Sin género':scope.type??'Sin tipo';
    nodes.set(id,{id,scope,name,sales:annual.value,state:known===0?'pending':partial||known!==12*amounts.length||annual.status!=='available'?'partial':'available',
      direct:false,propagated:false,unchanged:false,children:[]});
  }
  const general=nodes.get(financialTreeScopeKey({kind:'general'}));
  if(!general)throw Error('La planificación recuperada no contiene su hoja Marca/Clase.');
  for(const node of nodes.values()){
    if(node.scope.kind==='general')continue;
    const parent=node.scope.kind==='gender'?general:nodes.get(financialTreeScopeKey({kind:'gender',gender:node.scope.gender}));
    if(!parent)throw Error('Una hoja guardada no tiene su Género correspondiente.');
    parent.children.push(node);
  }
  for(const node of nodes.values())node.children.sort((a,b)=>collator.compare(a.name,b.name));
  const differences=new Map<string,boolean>();
  const scopeChanged=(scope:ScenarioScope)=>{
    const id=financialTreeScopeKey(scope),held=differences.get(id);if(held!==undefined)return held;
    const now=scenario.inventory?.scopes.find(p=>financialTreeScopeKey(p.scope)===id),before=entry.session.original.inventory?.scopes.find(p=>financialTreeScopeKey(p.scope)===id);
    let changed=!!now?.months.some(point=>{const old=before?.months.find(p=>p.month===point.month);return !!old&&(['opening','receipts','cost','adjustments','closing'] as const).some(field=>point[field]!==old[field]);});
    type Month=NonNullable<typeof scenario.commerce>['months'][number];
    const selected=(month:Month|undefined)=>scope.kind==='general'?month?.general:scope.kind==='gender'?month?.genders.find(p=>p.gender===scope.gender):month?.groups.find(p=>p.gender===scope.gender&&p.type===scope.type);
    changed ||= !!scenario.commerce?.months.some(month=>{const current=selected(month),old=selected(entry.session.original.commerce?.months.find(p=>p.month===month.month));
      return !!current&&!!old&&(['sales','cost','marginPercent'] as const).some(field=>current[field]!==old[field]);});
    differences.set(id,changed);return changed;
  };
  // Causal badges use the saved operation journal, never differences between sibling totals.
  let classified=atSavedVersion;
  const changed=new Set<string>(),leaves=new Map<string,ScenarioScope>();
  const activeOperations=atSavedVersion?scenario.operations.filter(operation=>operation.active):[];
  if(atSavedVersion){
    for(const month of scenario.commerce?.months??[])for(const group of month.groups)
      leaves.set(group.id,{kind:'type',gender:group.gender!,type:group.type!});
    const ancestors=(scope:ScenarioScope)=>scope.kind==='type'?[scope,{kind:'gender' as const,gender:scope.gender},{kind:'general' as const}]:
      scope.kind==='gender'?[scope,{kind:'general' as const}]:[scope];
    for(const operation of activeOperations){
      const action=operation.command.action,origin=operationOrigin(action),financial=financialActions.has(action.kind);
      if(!origin||!financial&&!protectionActions.has(action.kind)){classified=false;continue;}
      const originId=financialTreeScopeKey(origin),direct=nodes.get(originId);if(direct)direct.direct=true;
      if(!financial)continue; // A protection is not evidence of monetary propagation.
      for(const affected of operation.affected){
        const leaf=leaves.get(affected.id);if(!leaf){classified=false;continue;}
        for(const scope of ancestors(leaf)){
          const id=financialTreeScopeKey(scope),node=nodes.get(id);
          if(node&&id!==originId&&scopeChanged(scope))node.propagated=true;
        }
      }
    }
    for(const point of scenario.inventory?.changedFinancialGT??[]){
      const leaf=leaves.get(point.id);if(leaf)for(const scope of ancestors(leaf))changed.add(financialTreeScopeKey(scope));
      else classified=false;
    }
  }
  for(const node of nodes.values())node.unchanged=classified&&!node.direct&&!node.propagated&&!changed.has(node.id);
  // No operation replay: summarize only one unambiguous direct commercial edit.
  if(activeOperations.length===1){
    const action=activeOperations[0].command.action;
    if(action.kind==='set-sales'||action.kind==='set-cost'||action.kind==='set-margin'){
      const scope=action.scope,node=nodes.get(financialTreeScopeKey(scope));
      type Month=NonNullable<typeof scenario.commerce>['months'][number];
      const selected=(month:Month|undefined)=>scope.kind==='general'?month?.general:scope.kind==='gender'?month?.genders.find(p=>p.gender===scope.gender):month?.groups.find(p=>p.gender===scope.gender&&p.type===scope.type);
      const field=action.kind==='set-sales'?'sales':action.kind==='set-cost'?'cost':'marginPercent';
      const previous=selected(entry.session.original.commerce?.months.find(month=>month.month===action.month))?.[field];
      const value=selected(scenario.commerce?.months.find(month=>month.month===action.month))?.[field];
      if(node&&typeof previous==='number'&&Number.isFinite(previous)&&typeof value==='number'&&Number.isFinite(value)&&previous!==value&&value===Number(action.value))
        node.edit={label:field==='sales'?'Venta':field==='cost'?'Costo':'Margen',month:action.month,previous,value,unit:field==='marginPercent'?'percent':'money'};
    }
  }
  const genders=general.children.length,types=[...nodes.values()].filter(node=>node.scope.kind==='type').length;
  return {id:meta.id,brand:header.context.brand,className:header.context.className,year:header.context.year,
    author:meta.updatedBy,savedAt:meta.updatedAt,sheets:nodes.size,genders,types,
    directSheets:[...nodes.values()].filter(node=>node.direct).length,propagatedSheets:[...nodes.values()].filter(node=>node.propagated).length,root:general};
}

/** Visual projection only: retain changed nodes and the ancestors connecting them. */
export function filterFinancialTree(node:FinancialTreeNode,modifiedOnly:boolean):FinancialTreeNode|null {
  if(!modifiedOnly)return node;
  const children=node.children.map(child=>filterFinancialTree(child,true)).filter((child):child is FinancialTreeNode=>child!==null);
  return node.direct||node.propagated||children.length?{...node,children}:null;
}
