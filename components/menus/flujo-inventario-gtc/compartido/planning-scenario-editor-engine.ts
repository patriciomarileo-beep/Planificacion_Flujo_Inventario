import { assertRecoveredPlanningSession } from './planning-scenario-recovery';
import { assertTbxOriginalValidity } from './planning-tbx-originals';
import type { PlanningFinancialOriginalValidity } from './planning-financial-originals';
import { createPlanningScenarioSession, createPlanningDraft, appendPlanningDraftOperation, discardPlanningDraft } from './planning-scenario-session';
import { scenarioDraftToken } from './planning-scenario-session-model';
import { beginPlanningScenarioCellEdit, updatePlanningScenarioCellText, confirmPlanningScenarioCellEdit, cancelPlanningScenarioCellEdit } from './planning-scenario-edit';
import { validatePlanningScenarioPublication, publishPlanningScenarioDraft } from './planning-scenario-publication';
import { financialSnapshotMatchesCandidate } from './planning-scenario-financial-validation';
import { scenarioCanonical } from './planning-scenario-model';
import type { ScenarioAccountingEvaluation } from './planning-scenario-financial-model';
import type { ScenarioReadonly } from './planning-scenario-model';
import { evaluateScenarioAccounting } from './planning-scenario-accounting';
import { freezeScenario } from './planning-scenario-model';
import { planningEditorText } from './planning-scenario-editor-input';
import type { PlanningScenarioSession, ScenarioCellEdit, ScenarioSessionResult, ScenarioSessionSources } from './planning-scenario-session-model';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';

export interface PlanningEditorCell { key:string; scope:ScenarioScope; month:number; field:NonNullable<ScenarioCellEdit['field']>; businessId?:string; variationReference?:number }
export type PlanningEditorMessage = {kind:'text'|'commit';cell:PlanningEditorCell;text:string}
  |{kind:'protect';cell:PlanningEditorCell;target:ScenarioScope;field:'sales'|'cost'|'margin';value:boolean}
  |{kind:'restore-month';cell:PlanningEditorCell}
  |{kind:'restore';cell:PlanningEditorCell}|{kind:'discard'}|{kind:'cancel'}|{kind:'apply';sources:ScenarioSessionSources};

/** Orchestration only. The existing session, checkpoint and financial validator own every calculation. */
export function createPlanningEditorEngine(original:FrozenPlanningScenario,sources:ScenarioSessionSources,policies:ScenarioPlanningPolicies,clock=()=>Date.now(),recovered?:PlanningScenarioSession) {
  let session=recovered?assertRecoveredPlanningSession(recovered,original,sources,policies):createPlanningScenarioSession(freezeScenario(original),sources),serial=0;
  const namespace=recovered?'recovered-'+crypto.randomUUID()+'-':'';
  const nextId=(prefix:string)=>prefix+'-'+namespace+(++serial);
  let validity=original.tbx?.packet.validity;
  const hybrid=original.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid';
  const accept=(r:ScenarioSessionResult)=>{if(!r.ok)throw Error(r.reason);session=r.session;};
  const request=()=>({id:nextId('experimental-apply'),token:scenarioDraftToken(session)!,currentSources:sources,policies});
  const draft=(cell:PlanningEditorCell)=>{
    if(original.identity.year!==2026||!['general','gender','type'].includes(cell.scope.kind)||!(original.tbx?[9,10,11,12]:original.inventory?.originals.distribution.independentInventory?original.months.filter(m=>m.editable).map(m=>m.month):[11,12]).includes(cell.month))throw Error(original.tbx?'Solo proyecciones compatibles de septiembre a diciembre de 2026.':original.inventory?.originals.distribution.independentInventory?'Solo meses comerciales proyectados compatibles; los datos observados están protegidos.':'Solo contextos compatibles de 2026, noviembre y diciembre.');
    if(!session.draft)accept(createPlanningDraft(session,nextId('experimental-draft'),cell.scope));
  };
  return {
    getSession:()=>session,
    renewValidity(next:PlanningFinancialOriginalValidity){if(!validity)return;assertTbxOriginalValidity(next,clock());
      if(Date.parse(next.checkedAt)<Date.parse(validity.checkedAt))throw Error('Vigencia TBX obsoleta.');validity=Object.freeze({...next});},

    run(message:PlanningEditorMessage){
      const start=performance.now();let error:string|null=null,canApply=false;
      let financial:PlanningScenarioSession['applied']['financial'];
      try{
        if(validity&&!['discard','cancel'].includes(message.kind))assertTbxOriginalValidity(validity,clock());
        if(message.kind==='discard') {if(session.draft)accept(discardPlanningDraft(session,scenarioDraftToken(session)!));}
        else if(message.kind==='cancel'){
          if(session.draft?.edit)accept(cancelPlanningScenarioCellEdit(session,scenarioDraftToken(session)!));
          if(session.draft&&!session.draft.operations.length&&!session.draft.edit)accept(discardPlanningDraft(session,scenarioDraftToken(session)!));
        }
        else if(message.kind==='apply'){
          accept(publishPlanningScenarioDraft(session,{...request(),currentSources:message.sources}));
        }else if(message.kind==='restore-month'){
          draft(message.cell);
          accept(appendPlanningDraftOperation(session,scenarioDraftToken(session)!,{id:nextId('restore-month'),scenarioKey:original.identity.key,
            expectedVersion:session.draft!.candidate.version,action:{kind:'restore-month',month:message.cell.month}},message.cell.scope));
        }else if(message.kind==='protect'){
          draft(message.cell);
          if(session.draft!.edit)throw Error('Confirma o cancela la celda antes de cambiar protecciones.');
          accept(appendPlanningDraftOperation(session,scenarioDraftToken(session)!,{id:nextId('protection'),scenarioKey:original.identity.key,
            expectedVersion:session.draft!.candidate.version,action:{kind:'protect-commercial',scope:message.target,month:message.cell.month,field:message.field,value:message.value}},message.cell.scope));
        }else if(message.kind==='restore'){
          draft(message.cell);
          if(session.draft!.edit)accept(cancelPlanningScenarioCellEdit(session,scenarioDraftToken(session)!));
          const {cell}=message;
          const kinds=cell.businessId?{sales:'set-business-sales',cost:'set-business-cost',margin:'set-business-margin'}:{sales:'set-sales',cost:'set-cost',margin:'set-margin','receipt-budget':'set-receipt-budget','receipt-assignment':'set-receipt-assignment','financial-days-target':'set-receipts-from-financial-days'};
          const kind=kinds[cell.field as keyof typeof kinds];
          const old=session.draft!.candidate.operations.filter(o=>o.active&&o.command.action.kind===kind&&'month'in o.command.action&&o.command.action.month===cell.month
            &&('scope'in o.command.action?JSON.stringify(o.command.action.scope)===JSON.stringify(cell.scope):o.command.action.kind==='set-receipt-budget'&&cell.scope.kind==='general')
            &&(!cell.businessId||'businessId'in o.command.action&&o.command.action.businessId===cell.businessId)).at(-1);
          if(!old)throw Error('No hay una operación específica activa para restaurar.');
          accept(appendPlanningDraftOperation(session,scenarioDraftToken(session)!,{id:nextId('restore'),scenarioKey:session.original.identity.key,
            expectedVersion:session.draft!.candidate.version,action:{kind:'restore-operation',operationId:old.command.id,replayDependents:true}},cell.scope));
        }else{
          draft(message.cell);
          const edit=session.draft!.edit;
          if(edit&&edit.id!==message.cell.key)throw Error('Confirmar o cancelar la celda anterior.');
          if(!edit)accept(beginPlanningScenarioCellEdit(session,scenarioDraftToken(session)!,{id:message.cell.key,operationId:nextId('cell'),
            scope:message.cell.scope,month:message.cell.month,field:message.cell.field,businessId:message.cell.businessId,
            policy:'protect-specific',costPolicy:'protect-specific-margins',marginPolicy:'protect-specific-margins',receiptPolicy:'preserve-manual'}));
          accept(updatePlanningScenarioCellText(session,scenarioDraftToken(session)!,planningEditorText(message.cell,message.text)));
          if(message.kind==='commit'){
            if(session.draft!.edit!.input.kind==='empty'||session.draft!.edit!.input.kind==='incomplete')
              throw Error('Confirma un número o cancela la edición; un campo vacío no es cero.');
            accept(confirmPlanningScenarioCellEdit(session,scenarioDraftToken(session)!));
          }
          if(session.draft?.edit?.error)error=session.draft.edit.error;
        }
        if(session.draft?.operations.length&&!session.draft.edit){
          const validation=validatePlanningScenarioPublication(session,request());canApply=validation.canPublish;
          if(hybrid)financial=validation.financial;
          if(!canApply)error=validation.issues.map(i=>i.reason).join(' ');
        }
      }catch(e){error=e instanceof Error?e.message:'Operación incompatible.';}
      const raw=session.draft?.edit?.preview??session.draft?.candidate??session.applied.commercial;
      if(hybrid){
        let candidate:FrozenPlanningScenario=raw,accounting:readonly ScenarioReadonly<ScenarioAccountingEvaluation>[]=[];
        const proof=financial??(raw===session.applied.commercial?session.applied.financial:undefined);
        if(proof&&financialSnapshotMatchesCandidate(proof,raw)&&scenarioCanonical(proof.policies)===scenarioCanonical(policies)){
          candidate=proof.scenario;accounting=proof.accounting;
        }else if(!error&&raw.version&&!raw.tbx){
          try{const evaluated=evaluateScenarioAccounting(raw,policies);candidate=evaluated.scenario;accounting=evaluated.accounting;}
          catch(e){error=e instanceof Error?e.message:'Operación contable incompatible.';canApply=false;}
        }
        return {session,candidate,accounting,canApply,error,evaluationMs:performance.now()-start};
      }
      const evaluated=raw.version&&!raw.tbx?evaluateScenarioAccounting(raw,policies):null;
      const candidate=evaluated?.scenario??raw;
      return {session,candidate,accounting:evaluated?.accounting??[],canApply,error,evaluationMs:performance.now()-start};
    },
  };
}
export type PlanningEditorReply=ReturnType<ReturnType<typeof createPlanningEditorEngine>['run']>;
