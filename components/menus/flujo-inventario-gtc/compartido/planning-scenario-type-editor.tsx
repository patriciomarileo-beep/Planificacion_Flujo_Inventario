'use client';
import { useSyncExternalStore } from 'react';
import { hybridCanApplyAndSave } from './planning-hybrid-plan-client';
import { hybridDirectReceiptProtected } from './planning-hybrid-financial-calendar';
import { usePlanningScenarioRuntime } from './planning-scenario-runtime-provider';
import { planningRuntimeScope } from './planning-scenario-runtime-presentation';
import { selectedScenarioBusinesses } from './planning-scenario-business-periods';
import { protectionValue } from './planning-scenario-commercial-constraints';
import type { PlanningRuntimeEntry } from './planning-scenario-runtime';
import type { PlanningEditorCell } from './planning-scenario-editor-engine';
import type { MonthlyGridRow, MonthlyGridCell } from './monthly-planning-grid';
import type { GtcHistoryFilters } from './gtc-history-model';
import styles from './flujo-inventario-gtc.module.css';
import headerStyles from './planning-sheet-header.module.css';

const noSubscription=()=>()=>{};
/** Existing PlanningCell controls; only transport/presentation callbacks live here. */
export function usePlanningScopeEditor(entry:PlanningRuntimeEntry|null,filters:GtcHistoryFilters,rows:MonthlyGridRow[],enabled:boolean,variationReference?:(month:number)=>number|null) {
  const runtime=usePlanningScenarioRuntime(),scope=planningRuntimeScope(filters);
  const plan=enabled&&runtime?.selectedModel==='hybrid'&&runtime.canPersist&&runtime.editing&&entry&&hybridCanApplyAndSave(entry)
    ?runtime.planClient:null;
  const saving=useSyncExternalStore(plan?.subscribe??noSubscription,()=>!!(runtime&&plan?.state(runtime.active.context).busy),()=>false);
  if(!enabled||!runtime||!entry)return {rows,actions:null,restoreMonth:undefined};
  const held=runtime.registry.existingEditor(entry),state=held?.snapshot();
  const scenario=state?.candidate??entry.session.applied.financial?.scenario??entry.session.applied.commercial;
  const getEditor=()=>runtime.registry.editor(entry);
  const editable=(id:string,c:MonthlyGridCell,month:number,businessId?:string):MonthlyGridCell=>{
    const field=id==='receipts'?(scope.kind==='general'?'receipt-budget':'receipt-assignment'):id==='financial-days'?'financial-days-target':id==='variation'?'sales':id;
    const reference=id==='variation'?variationReference?.(month):undefined;
    if(id==='variation'&&(!(Number(reference)>0)||reference==null))return c;
    if(!['sales','cost','margin','receipt-budget','receipt-assignment','financial-days-target'].includes(field)||!((scenario.tbx?[9,10,11,12]:scenario.inventory?.originals.distribution.independentInventory?scenario.months.filter(m=>m.editable).map(m=>m.month):[11,12]).includes(month))||!scenario.months.find(m=>m.month===month)?.editable||c.kind!=='value'||c.value==null&&!(scenario.tbx&&id==='receipts'))return c;
    // Capability belongs to the compatible original trajectory. A failed trial must remain editable so it can be corrected.
    const sameScope=(a:typeof scope)=>JSON.stringify(a)===JSON.stringify(scope);
    const flow=entry.session.original.inventory?.scopes.find(p=>sameScope(p.scope))?.months.find(m=>m.month===month);
    if(scenario.tbx){
      if(businessId||field==='financial-days-target')return c;
      if(field==='receipt-assignment'&&scenario.tbx.funding.publishable&&'futureBudget'in c
        &&(c as import('./planning-tbx-presentation').TbxFinancialCell).futureBudget?.basis==='independent-reference')return c;
      const p=scenario.commerce?.months[month-1];const selected=scope.kind==='general'?p?.general:scope.kind==='gender'?p?.genders.find(g=>g.gender===scope.gender):p?.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);
      if(selected?.sales==null||selected.cost==null)return c;
      if(field==='receipt-assignment'&&!entry.session.original.tbx?.packet.scopes.some(p=>p.planningScope&&JSON.stringify(p.planningScope)===JSON.stringify(scope)&&p.inventoryProjection.state==='available'))return c;
    }else if(flow?.closing==null||flow.opening==null||flow.cost==null||flow.availability==='pending'||flow.availability==='infeasible')return c;
    if(['receipt-budget','receipt-assignment','financial-days-target'].includes(field)&&hybridDirectReceiptProtected(entry.session.original,scope,month))return c;
    if(field==='financial-days-target'){
      const point=scenario.indicators?.points.find(p=>p.id==='financial-days'&&sameScope(p.scope)&&p.period.kind==='month'&&p.period.month===month);
      if(point?.audit.denominator==null||!(Number(point.audit.denominator)>0)||point.partial||point.value==null)return c;
    }
    const cell:PlanningEditorCell={key:JSON.stringify([scope,month,id,businessId]),scope,month,field:field as PlanningEditorCell['field'],businessId,...(reference!=null?{variationReference:reference}:{})};
    const buffered=state?.buffer?.cell.key===cell.key?state.buffer:null;
    const receiptTarget=field==='receipt-assignment'?(scenario.tbx?.receipts??scenario.inventory?.receiptPlan)?.targets.find(p=>p.month===month&&JSON.stringify(p.scope)===JSON.stringify(scope)):null;
    const genderReserve=scope.kind==='gender'?scenario.inventory?.distribution.months.find(m=>m.month===month)?.genderReservations?.find(g=>g.gender===scope.gender):null;
    const actionKinds=businessId?{sales:'set-business-sales',cost:'set-business-cost',margin:'set-business-margin'}:{sales:'set-sales',variation:'set-sales',cost:'set-cost',margin:'set-margin',receipts:scope.kind==='general'?'set-receipt-budget':'set-receipt-assignment','financial-days':'set-receipts-from-financial-days'};
    const active=scenario.operations.some(o=>o.active&&o.command.action.kind===actionKinds[id as keyof typeof actionKinds]&&'month'in o.command.action&&o.command.action.month===month
      &&('scope'in o.command.action?JSON.stringify(o.command.action.scope)===JSON.stringify(scope):o.command.action.kind==='set-receipt-budget'&&scope.kind==='general')
      &&(!businessId||'businessId'in o.command.action&&o.command.action.businessId===businessId));
    return {kind:'editable',props:{label:(businessId?'Negocio '+selectedScenarioBusinesses(scenario,scope,{kind:'month',month}).businesses.find(b=>b.id===businessId)?.label+' · ':'')
      +rows.find(r=>r.id===id)!.label+' '+(['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][month-1])+' 2026'+(field==='margin'||id==='variation'?' en %':field==='financial-days-target'?' en días':' en MM CLP'),
      value:buffered?.text??(c.value==null?'':String(c.value)),exactValue:c.value,unit:id==='variation'?'percent':field==='margin'?'margin':field==='financial-days-target'?'days':'money',origin:c.provenance,
      status:receiptTarget&&scope.kind==='gender'?'Objetivo manual: '+receiptTarget.value+' · Asignado: '+c.value+' · Pendiente reservado: '+(genderReserve?.pending??'Sin reserva informada'):undefined,
      manual:!!buffered||active,min:id==='variation'?-100:c.value!=null&&c.value<0&&!buffered&&!active?undefined:0,max:field==='margin'?100:undefined,disabled:state?.phase==='Aplicando escenario…',
      onChange:text=>getEditor().text(cell,text,(c.value==null?'':String(c.value))),onBlur:()=>{void getEditor().commit(cell);},
      onCancel:()=>{void getEditor().cancel();},onConfirm:()=>{void getEditor().commit(cell);},
      onRestore:active?()=>{void getEditor().restore(cell);}:undefined,restoreLabel:'Restaurar '+rows.find(r=>r.id===id)!.label+' '+(['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][month-1])+' 2026'}};
  };
  const effectiveRows=rows.map(r=>({...r,kind:r.cells.some((c,i)=>editable(r.id,c,i+1).kind==='editable')?'editable' as const:r.kind,
    cells:r.cells.map((c,i)=>editable(r.id,c,i+1)),breakdown:r.breakdown?.map(b=>({...b,cells:b.cells.map((c,i)=>{
      if(scenario.tbx)return c;
      const line=selectedScenarioBusinesses(scenario,scope,{kind:'month',month:i+1}).businesses.find(l=>l.originalName===b.business?.originalName||l.label===b.label);
      return line?.projectionMapped?editable(r.id,c,i+1,line.id):c;
    })}))}));
  const actions=<div className={headerStyles.actions} data-scenario-editor aria-label="Cambios del escenario">
    <span role="status" aria-live="polite">{state?.pending?'Cambios pendientes · '+(state.operations||'celda en edición'):'Sin cambios pendientes'}{state?.pending?' · '+state.phase:''}{state?.buffer&&!state.busy&&!state.error?' · Confirma con Enter o Tab':''}</span>
    <button type="button" className={styles.targetButton} disabled={!state?.canApply||saving}
      onClick={()=>{if(plan)void plan.applyAndSave(entry);else void getEditor().apply();}}>
      {plan?'Aplicar y guardar':'Aplicar al escenario'}
    </button>
    <button type="button" className={styles.targetButton} disabled={!state?.pending||state.phase==='Aplicando escenario…'} onClick={()=>{void getEditor().discard();}}>Descartar cambios</button>
    {state?.error&&<span role="alert">{state.error}</span>}
    <details><summary>Protecciones comerciales</summary>
      {(scenario.tbx?[9,10,11,12]:[11,12]).map(month=>{
        const targets=[scope,...(scope.kind==='type'||scenario.tbx?[]:scenario.inventory!.scopes.filter(s=>s.scope.kind==='type'
          &&(scope.kind==='general'||s.scope.gender===scope.gender)&&s.months.some(m=>m.month===month&&m.closing===null)).map(s=>s.scope))];
        return targets.map(target=><span key={JSON.stringify([month,target])}>
          {['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][month-1]} · {target.kind==='general'?'Marca/Clase':target.kind==='gender'?target.gender:target.gender+'/'+target.type}
          {(['sales','cost','margin'] as const).map(field=><label key={field}>
            <input type="checkbox" aria-label={'Proteger '+(field==='sales'?'venta':field==='cost'?'costo':'margen')+' '+(target.kind==='general'?'Marca/Clase':target.kind==='gender'?target.gender:target.gender+'/'+target.type)+' '+(['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][month-1])+' 2026'} disabled={state?.busy||!!state?.buffer||protectionValue(scenario,target,month,field).value==null} checked={!!scenario.commercialProtections?.some(p=>p.month===month&&p.field===field&&!p.businessId&&JSON.stringify(p.scope)===JSON.stringify(target))}
              onChange={e=>{void getEditor().protect({key:JSON.stringify(['protection',scope,month]),scope,month,field},target,field,e.target.checked);}} />
            Proteger {field==='sales'?'venta':field==='cost'?'costo':'margen'}
          </label>)}
        </span>);
      })}
      <p>Las protecciones son explícitas. Los grupos sin trayectoria financiera deben conservarse o la aplicación se bloqueará si la modificación los afecta.</p>
    </details>
    <span className={styles.planFootnote}>{plan?'El guardado requiere confirmar el reemplazo':'Prueba experimental en memoria'} · Presupuesto fijo y asignaciones protegidas · {scenario.tbx?'Contabilidad pendiente, sin complemento aprobado. Objetivos de cobertura conservan checkpoints independientes.':'Importe contable externo conservado como supuesto.'}</span>
  </div>;
  return {rows:effectiveRows,actions,restoreMonth:(month:number)=>getEditor().restoreMonth({key:JSON.stringify(['restore-month',scope,month]),scope,month,field:'sales'})};
}
