'use client';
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

/** Existing PlanningCell controls; only transport/presentation callbacks live here. */
export function usePlanningScopeEditor(entry:PlanningRuntimeEntry|null,filters:GtcHistoryFilters,rows:MonthlyGridRow[],enabled:boolean,variationReference?:(month:number)=>number|null) {
  const runtime=usePlanningScenarioRuntime(),scope=planningRuntimeScope(filters);
  if(!enabled||!runtime||!entry)return {rows,actions:null,restoreMonth:undefined};
  const held=runtime.registry.existingEditor(entry),state=held?.snapshot();
  const scenario=state?.candidate??entry.session.applied.financial?.scenario??entry.session.applied.commercial;
  const getEditor=()=>runtime.registry.editor(entry);
  const editable=(id:string,c:MonthlyGridCell,month:number,businessId?:string):MonthlyGridCell=>{
    const field=id==='receipts'?(scope.kind==='general'?'receipt-budget':'receipt-assignment'):id==='financial-days'?'financial-days-target':id==='variation'?'sales':id;
    const reference=id==='variation'?variationReference?.(month):undefined;
    if(id==='variation'&&(!(Number(reference)>0)||reference==null))return c;
    if(!['sales','cost','margin','receipt-budget','receipt-assignment','financial-days-target'].includes(field)||!([11,12].includes(month))||!scenario.months.find(m=>m.month===month)?.editable||c.kind!=='value'||c.value==null)return c;
    // Capability belongs to the compatible original trajectory. A failed trial must remain editable so it can be corrected.
    const sameScope=(a:typeof scope)=>JSON.stringify(a)===JSON.stringify(scope);
    const flow=entry.session.original.inventory?.scopes.find(p=>sameScope(p.scope))?.months.find(m=>m.month===month);
    if(flow?.closing==null||flow.opening==null||flow.cost==null||flow.availability==='pending'||flow.availability==='infeasible')return c;
    if(field==='financial-days-target'){
      const point=scenario.indicators?.points.find(p=>p.id==='financial-days'&&sameScope(p.scope)&&p.period.kind==='month'&&p.period.month===month);
      if(point?.audit.denominator==null||!(Number(point.audit.denominator)>0)||point.partial||point.value==null)return c;
    }
    const cell:PlanningEditorCell={key:JSON.stringify([scope,month,id,businessId]),scope,month,field:field as PlanningEditorCell['field'],businessId,...(reference!=null?{variationReference:reference}:{})};
    const buffered=state?.buffer?.cell.key===cell.key?state.buffer:null;
    const receiptTarget=field==='receipt-assignment'?scenario.inventory?.receiptPlan?.targets.find(p=>p.month===month&&JSON.stringify(p.scope)===JSON.stringify(scope)):null;
    const genderReserve=scope.kind==='gender'?scenario.inventory?.distribution.months.find(m=>m.month===month)?.genderReservations?.find(g=>g.gender===scope.gender):null;
    const actionKinds=businessId?{sales:'set-business-sales',cost:'set-business-cost',margin:'set-business-margin'}:{sales:'set-sales',variation:'set-sales',cost:'set-cost',margin:'set-margin',receipts:scope.kind==='general'?'set-receipt-budget':'set-receipt-assignment','financial-days':'set-receipts-from-financial-days'};
    const active=scenario.operations.some(o=>o.active&&o.command.action.kind===actionKinds[id as keyof typeof actionKinds]&&'month'in o.command.action&&o.command.action.month===month
      &&('scope'in o.command.action?JSON.stringify(o.command.action.scope)===JSON.stringify(scope):o.command.action.kind==='set-receipt-budget'&&scope.kind==='general')
      &&(!businessId||'businessId'in o.command.action&&o.command.action.businessId===businessId));
    return {kind:'editable',props:{label:(businessId?'Negocio '+selectedScenarioBusinesses(scenario,scope,{kind:'month',month}).businesses.find(b=>b.id===businessId)?.label+' · ':'')
      +rows.find(r=>r.id===id)!.label+' '+(month===11?'Nov':'Dic')+' 2026'+(field==='margin'||id==='variation'?' en %':field==='financial-days-target'?' en días':' en MM CLP'),
      value:buffered?.text??String(c.value),exactValue:c.value,unit:id==='variation'?'percent':field==='margin'?'margin':field==='financial-days-target'?'days':'money',origin:c.provenance,
      status:receiptTarget&&scope.kind==='gender'?'Objetivo manual: '+receiptTarget.value+' · Asignado: '+c.value+' · Pendiente reservado: '+(genderReserve?.pending??'Sin reserva informada'):undefined,
      manual:!!buffered||active,min:id==='variation'?-100:c.value<0&&!buffered&&!active?undefined:0,max:field==='margin'?100:undefined,disabled:state?.phase==='Aplicando escenario…',
      onChange:text=>getEditor().text(cell,text,String(c.value)),onBlur:()=>{void getEditor().commit(cell);},
      onCancel:()=>{void getEditor().cancel();},onConfirm:()=>{void getEditor().commit(cell);},
      onRestore:active?()=>{void getEditor().restore(cell);}:undefined,restoreLabel:'Restaurar '+rows.find(r=>r.id===id)!.label+' '+(month===11?'Nov':'Dic')+' 2026'}};
  };
  const effectiveRows=rows.map(r=>({...r,kind:r.cells.some((c,i)=>editable(r.id,c,i+1).kind==='editable')?'editable' as const:r.kind,
    cells:r.cells.map((c,i)=>editable(r.id,c,i+1)),breakdown:r.breakdown?.map(b=>({...b,cells:b.cells.map((c,i)=>{
      const line=selectedScenarioBusinesses(scenario,scope,{kind:'month',month:i+1}).businesses.find(l=>l.originalName===b.business?.originalName||l.label===b.label);
      return line?.projectionMapped?editable(r.id,c,i+1,line.id):c;
    })}))}));
  const actions=<div className={headerStyles.actions} data-scenario-editor aria-label="Cambios del escenario">
    <span role="status" aria-live="polite">{state?.pending?'Cambios pendientes · '+(state.operations||'celda en edición'):'Sin cambios pendientes'}{state?.pending?' · '+state.phase:''}{state?.buffer&&!state.busy&&!state.error?' · Confirma con Enter o Tab':''}</span>
    <button type="button" className={styles.targetButton} disabled={!state?.canApply} onClick={()=>{void getEditor().apply();}}>Aplicar al escenario</button>
    <button type="button" className={styles.targetButton} disabled={!state?.pending||state.phase==='Aplicando escenario…'} onClick={()=>{void getEditor().discard();}}>Descartar cambios</button>
    {state?.error&&<span role="alert">{state.error}</span>}
    <details><summary>Protecciones comerciales</summary>
      {[11,12].map(month=>{
        const targets=[scope,...(scope.kind==='type'?[]:scenario.inventory!.scopes.filter(s=>s.scope.kind==='type'
          &&(scope.kind==='general'||s.scope.gender===scope.gender)&&s.months.some(m=>m.month===month&&m.closing===null)).map(s=>s.scope))];
        return targets.map(target=><span key={JSON.stringify([month,target])}>
          {month===11?'Nov':'Dic'} · {target.kind==='general'?'Marca/Clase':target.kind==='gender'?target.gender:target.gender+'/'+target.type}
          {(['sales','cost','margin'] as const).map(field=><label key={field}>
            <input type="checkbox" aria-label={'Proteger '+(field==='sales'?'venta':field==='cost'?'costo':'margen')+' '+(target.kind==='general'?'Marca/Clase':target.kind==='gender'?target.gender:target.gender+'/'+target.type)+' '+(month===11?'noviembre':'diciembre')+' 2026'} disabled={state?.busy||!!state?.buffer||protectionValue(scenario,target,month,field).value==null} checked={!!scenario.commercialProtections?.some(p=>p.month===month&&p.field===field&&!p.businessId&&JSON.stringify(p.scope)===JSON.stringify(target))}
              onChange={e=>{void getEditor().protect({key:JSON.stringify(['protection',scope,month]),scope,month,field},target,field,e.target.checked);}} />
            Proteger {field==='sales'?'venta':field==='cost'?'costo':'margen'}
          </label>)}
        </span>);
      })}
      <p>Las protecciones son explícitas. Los grupos sin trayectoria financiera deben conservarse o la aplicación se bloqueará si la modificación los afecta.</p>
    </details>
    <span className={styles.planFootnote}>Prueba experimental en memoria · Presupuesto fijo y asignaciones protegidas · Importe contable externo conservado como supuesto.</span>
  </div>;
  return {rows:effectiveRows,actions,restoreMonth:(month:number)=>getEditor().restoreMonth({key:JSON.stringify(['restore-month',scope,month]),scope,month,field:'sales'})};
}
