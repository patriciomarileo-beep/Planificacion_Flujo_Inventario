import { validateTbxScenarioFinancial } from './planning-tbx-scenario';
import { financialGraphEqual, deeplyImmutableFinancialData } from './planning-scenario-financial-integrity';
import { applyPlanningScenario } from './planning-scenario-operations';
import { checkScenarioDraftToken, checkScenarioSessionSources, planningSessionOriginalIntact } from './planning-scenario-session';
import { validateCommercialProtections } from './planning-scenario-commercial-constraints';
import { validateScenarioReceiptPlan } from './planning-scenario-receipts-source';
import { inventoryUnits } from './inventory-distribution-money';
import { checkInventoryIdentity } from './planning-scenario-inventory';
import { scenarioInventoryBridge, selectedScenarioInventory } from './planning-scenario-inventory-periods';
import { scenarioCommercialResult } from './planning-scenario-commercial-periods';
import { selectedScenarioBusinesses } from './planning-scenario-business-periods';
import { evaluateScenarioAccounting } from './planning-scenario-accounting';
import { validateScenarioPlanningPolicies, validateScenarioOperationPolicy } from './planning-scenario-policies';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import { indicatorPeriods, SCENARIO_INDICATOR_IDS } from './planning-scenario-indicators-model';
import type { PlanningScenarioSession, ScenarioPublicationRequest, ScenarioIssue } from './planning-scenario-session-model';
import type { PlanningScenario, FrozenPlanningScenario, ScenarioCommand } from './planning-scenario-model';
import type { ScenarioFinancialValidation, ScenarioFinancialPending } from './planning-scenario-financial-model';

const verifiedSnapshots=new WeakMap<object,{candidate:FrozenPlanningScenario;baseAppliedVersion:number}>();
export const isValidatedFinancialSnapshot=(snapshot:object)=>verifiedSnapshots.has(snapshot);
export const financialSnapshotMatchesCandidate=(snapshot:object,candidate:FrozenPlanningScenario)=>verifiedSnapshots.get(snapshot)?.candidate===candidate;
const snapshotCache=new WeakMap<object,Map<string,NonNullable<ScenarioFinancialValidation['snapshot']>>>();
const replayCache=new WeakMap<object,Map<string,FrozenPlanningScenario>>();
function replay(original:FrozenPlanningScenario,commands:readonly ScenarioCommand[]) {
  let cache=replayCache.get(original);if(!cache){cache=new Map();replayCache.set(original,cache);}
  const key=scenarioCanonical(commands),cached=cache.get(key);if(cached)return cached;
  let state=original;
  for(const command of commands){
    const r=applyPlanningScenario(state,command);
    scenarioAssert(r.ok,'financial-replay',r.ok?'':r.reason);state=r.scenario;
  }
  if(cache.size>=12)cache.delete(cache.keys().next().value!);
  cache.set(key,state);return state;
}
const canonicalEqual=(a:unknown,b:unknown,code:string,reason:string)=>scenarioAssert(financialGraphEqual(a,b),code,reason);
function validateBinding(session:PlanningScenarioSession,request:ScenarioPublicationRequest) {
  scenarioAssert(planningSessionOriginalIntact(session),'financial-original','La sesión no conserva sus originales registrados e inmutables.');
  scenarioAssert(session.mode==='shadow-session'&&session.domain==='shadow','financial-domain','La aplicación financiera requiere una sesión sombra real; controlled-test no la autoriza.');
  scenarioAssert(session.key===scenarioCanonical([session.domain,session.sources]),'financial-context','Clave/contexto de sesión incompatible.');
  scenarioAssert(request.currentSources,'financial-current-sources','Identificar las fuentes actualmente cargadas antes de aplicar.');
  const sourceIssues=checkScenarioSessionSources(session,request.currentSources);
  scenarioAssert(!sourceIssues.length,'source-conflict',sourceIssues[0]?.reason??'Fuentes incompatibles.');
  const issues=checkScenarioDraftToken(session,request.token);scenarioAssert(!issues.length,issues[0]?.code??'financial-token',issues[0]?.reason??'Token incompatible.');
  scenarioAssert(request.id&&request.id.trim(),'publication-id','Identificador de aplicación requerido.');
  scenarioAssert(session.draft&&!session.draft.edit&&session.draft.operations.length,'financial-draft','Confirmar el texto y preparar operaciones pendientes.');
  scenarioAssert(!request.evidence,'financial-test-evidence','La evaluación financiera calcula sus propias pruebas; no acepta evidencia declarativa o controlled-test.');
  scenarioAssert(request.policies,'financial-policy','Seleccionar un perfil explícito para aplicar en memoria.');
  validateScenarioPlanningPolicies(request.policies);
  if(session.applied.publicationDomain==='original')
    scenarioAssert(session.applied.version===0&&session.applied.publicationId===null&&session.applied.commercial===session.original,
      'financial-applied','Checkpoint original/versiones manipulados.');
  else{
    const proof=session.applied.financial;
    scenarioAssert(session.applied.publicationDomain==='financial-memory'&&proof&&isValidatedFinancialSnapshot(proof)&&financialSnapshotMatchesCandidate(proof,session.applied.commercial)
      &&proof.scenarioKey===session.original.identity.key
      &&session.applied.version===proof.baseAppliedVersion+1&&proof.scenarioVersion===session.applied.commercial.version
      &&scenarioCanonical(proof.policies)===scenarioCanonical(session.applied.publicationRequest?.policies),
      'financial-applied','El aplicado no conserva un checkpoint financiero calculado y sus políticas.');
  }
  const appliedCommands=session.applied.commercial.operations.map(o=>o.command);
  const applied=replay(session.original,appliedCommands);
  canonicalEqual(applied,session.applied.commercial,'financial-applied','El checkpoint aplicado fue manipulado o no deriva de los originales.');
  const commands=[...appliedCommands,...session.draft.operations.map(o=>{
    canonicalEqual(o.origin,session.draft!.origin,'financial-origin','Origen de operación incompatible con el borrador.');
    return o.command;
  })];
  commands.forEach(c=>validateScenarioOperationPolicy(c.action,request.policies!));
  scenarioAssert(deeplyImmutableFinancialData(session.draft.candidate),'financial-data','El candidato debe ser exclusivamente datos profundamente inmutables, sin getters ni contenedores mutables.');
  const calculated=replay(session.original,commands);
  canonicalEqual(calculated,session.draft.candidate,'financial-stale','El candidato contiene resultados manipulados, incompletos u obsoletos respecto de sus operaciones.');
  return calculated;
}
/** Replays actual operations from the immutable registered source, then verifies financial invariants.
 * A cached deterministic replay is still compared in full; no caller's evaluated flag is trusted.
 */
export function validateFinancialScenarioCandidate(session:PlanningScenarioSession,request:ScenarioPublicationRequest):ScenarioFinancialValidation {
  const issues:ScenarioIssue[]=[];
  try{
    const s=validateBinding(session,request),p=request.policies!;
    const cacheKey=scenarioCanonical([p,session.applied.version]);
    const cached=snapshotCache.get(session.draft!.candidate)?.get(cacheKey);
    if(cached)return Object.freeze({canApply:true,issues:Object.freeze(issues),token:freezeScenario(structuredClone(request.token)),snapshot:cached});
    if(s.tbx){
      const calculated=validateTbxScenarioFinancial(s,session.original);
      const snapshot=freezeScenario({mode:'evaluated-financial-memory' as const,scenarioKey:s.identity.key,scenarioVersion:s.version,baseAppliedVersion:session.applied.version,
        scenario:s,policies:structuredClone(p),accounting:[],pending:calculated.pending,checks:calculated.checks});
      verifiedSnapshots.set(snapshot,{candidate:session.draft!.candidate,baseAppliedVersion:session.applied.version});
      let cache=snapshotCache.get(session.draft!.candidate);if(!cache){cache=new Map();snapshotCache.set(session.draft!.candidate,cache);}cache.set(cacheKey,snapshot);
      return {canApply:true,issues:[],token:freezeScenario(structuredClone(request.token)),snapshot};
    }
    scenarioAssert(s.commerce&&s.businessDistribution&&s.inventory&&s.indicators,'financial-dependency','Faltan comerciales, Negocios, inventario o indicadores calculados.');
    canonicalEqual(s.identity,session.original.identity,'financial-context','El candidato corresponde a otro contexto o revisión.');
    const privateCopy=structuredClone(s) as PlanningScenario;
    validateCommercialProtections(privateCopy);validateScenarioReceiptPlan(privateCopy);
    let budgetMonths=0,inventoryPoints=0,periods=0;
    const pending:ScenarioFinancialPending[]=[];
    const note=(path:string,state:ScenarioFinancialPending['state'],reason:string)=>pending.push({path,state,reason});
    for(const m of s.inventory.distribution.months){
      const old=s.inventory.originals.distribution.months.find(b=>b.month===m.month)!;
      if(m.budget===null){
        scenarioAssert(old.budget===null&&scenarioCanonical(m)===scenarioCanonical(old),'financial-budget','Presupuesto efectivo pendiente tras una operación.');
        note('budget/'+m.month,'original-pending','Presupuesto original no disponible; no modificado.');continue;
      }
      scenarioAssert(m.assigned!==null&&m.residual!==null,'financial-budget','Reparto sin conservación calculada.');
      const q=(v:string)=>inventoryUnits(v,9);
      scenarioAssert(q(m.budget)===q(m.assigned)+q(m.residual)&&q(m.residual)>=0n,'financial-budget','El presupuesto no coincide con asignado más saldo no distribuido.');
      if(m.reservedResidual!==undefined&&m.reservedResidual!==null)
        scenarioAssert(m.unreservedResidual!==undefined&&m.unreservedResidual!==null&&q(m.residual)===q(m.reservedResidual)+q(m.unreservedResidual),
          'financial-reserve','Reservas y saldo libre duplicados o incompatibles.');
      scenarioAssert(q(m.shortfall)===0n,'financial-shortfall','Necesidades mínimas no satisfechas: no se aplica una trayectoria inviable.');
      for(const g of m.genderReservations??[])if(q(g.pending)>0n)
        note('gender-reservation/'+m.month+'/'+g.gender,'derived-pending','Objetivo reservado sin necesidad respaldada; no contabilizado como ingreso recibido.');
      budgetMonths++;
      scenarioInventoryBridge(s,m.month);
    }
    for(const scope of s.inventory.scopes)for(const v of scope.months){
      const old=s.inventory.originals.scopes.find(o=>o.id===scope.id)!.months.find(o=>o.month===v.month)!;
      const changed=['opening','receipts','adjustments','cost','closing'].some(k=>v[k as 'cost']!==old[k as 'cost']);
      scenarioAssert(v.availability!=='infeasible','financial-infeasible','Stock candidato inviable en '+scope.id+'/'+v.month);
      const fields=[v.opening,v.receipts,v.adjustments,v.cost,v.closing];
      scenarioAssert(fields.every(n=>n===null||Number.isFinite(n)),'financial-nonfinite','Importe de inventario no finito.');
      if(changed){
        scenarioAssert(fields.every(n=>n!==null)&&checkInventoryIdentity(v).state==='reconciled',
          'financial-identity','La operación introduce una identidad incompleta o incompatible en '+scope.id+'/'+v.month);
        scenarioAssert(v.continuity.state!=='pending','financial-continuity','Continuidad efectiva pendiente tras una modificación.');
      }
      if(v.availability==='pending')note('inventory/'+scope.id+'/'+v.month,'original-pending',v.provenance);
      else if(v.partial||v.continuity.state==='cohort-changed')note('inventory/'+scope.id+'/'+v.month,'backed-partial',v.provenance);
      inventoryPoints++;
    }
    // A commercial-only group may stay pending, but a new edit cannot silently require its missing trajectory.
    for(const m of s.commerce.months.filter(m=>m.month>10))for(const g of m.groups){
      const old=s.commerce.originals.months.find(o=>o.month===m.month)!.groups.find(o=>o.id===g.id)!;
      if(g.salesLedger===old.salesLedger&&g.costLedger===old.costLedger)continue;
      const v=s.inventory.scopes.find(o=>o.id===g.id)?.months.find(o=>o.month===m.month);
      scenarioAssert(v&&v.cost!==null&&v.opening!==null&&v.closing!==null,'financial-affected-pending','La edición comercial requiere una trayectoria GT todavía pendiente: '+g.id);
    }
    const evaluation=evaluateScenarioAccounting(s,p),effective=evaluation.scenario;
    const expectedKeys=new Set(effective.inventory!.scopes.flatMap(scope=>indicatorPeriods().flatMap(period=>SCENARIO_INDICATOR_IDS.map(id=>
      JSON.stringify([scope.id,id,period.kind,period.kind==='month'?period.month:period.period])))));
    const actualKeys=effective.indicators!.points.map(v=>v.key);
    scenarioAssert(actualKeys.length===expectedKeys.size&&new Set(actualKeys).size===actualKeys.length
      &&actualKeys.every(k=>expectedKeys.has(k)),'financial-indicators','Indicadores duplicados o contratos de alcance/período incompletos.');
    for(const v of effective.indicators!.points){
      scenarioAssert(v.value===null||Number.isFinite(v.value),'financial-nonfinite','Indicador no finito.');
      scenarioAssert(v.classification!=='incompatible'&&v.classification!=='pending-policy','financial-policy-pending','Indicador incompatible o política requerida pendiente: '+v.key);
      if(v.value===null){
        scenarioAssert(!!v.reason&&!!v.provenance,'financial-representation','Pendiente sin motivo/procedencia.');
        if(v.classification==='new-dependency-pending'){
          const zero=v.audit.denominator===0||v.id==='gmroi'&&effective.commerce!.months.some(m=>m.month<=(v.period.kind==='month'?v.period.month:v.period.period===1?6:12)
            &&(v.scope.kind==='general'?m.general:m.groups.find(g=>g.id===JSON.stringify(['gender'in v.scope?v.scope.gender:null,v.scope.kind==='type'?v.scope.type:null])))?.sales===0);
          scenarioAssert(zero,'financial-new-dependency','Una dependencia nueva no se calculó: '+v.key);
          note('indicator/'+v.key,'derived-pending',v.reason);
        }else note('indicator/'+v.key,'original-pending',v.reason);
      }else if(v.partial)note('indicator/'+v.key,'backed-partial',v.provenance??'Universo parcial respaldado.');
    }
    // Period selectors are the existing accumulation contracts, not stored numbers per sheet.
    for(const scope of effective.inventory!.scopes)for(const period of indicatorPeriods().filter(p=>p.kind==='period')){
      const commercial=scenarioCommercialResult(effective,scope.scope,period);
      const inventory=selectedScenarioInventory(effective,scope.scope,period);
      const businesses=selectedScenarioBusinesses(effective,scope.scope,period);
      scenarioAssert(inventory.scenarioVersion===effective.version&&businesses.scenarioVersion===effective.version,'financial-period-version','Acumulado de otra versión.');
      scenarioAssert(commercial.effective===null||commercial.effective.sales===null||Number.isFinite(commercial.effective.sales),'financial-period','Acumulado comercial no finito.');
      periods++;
    }
    const result=Object.freeze({canApply:true,issues:Object.freeze(issues),token:freezeScenario(structuredClone(request.token)),snapshot:Object.freeze({mode:'evaluated-financial-memory',scenarioKey:s.identity.key,scenarioVersion:s.version,baseAppliedVersion:session.applied.version,
      scenario:effective,policies:freezeScenario(structuredClone(p)),accounting:evaluation.accounting,pending:freezeScenario(pending),
      checks:Object.freeze({replayedOperations:s.operations.length,budgetMonths,inventoryPoints,periods,indicators:effective.indicators!.points.length})})}) as ScenarioFinancialValidation;
    verifiedSnapshots.set(result.snapshot!,{candidate:session.draft!.candidate,baseAppliedVersion:session.applied.version});
    let cachedSnapshots=snapshotCache.get(session.draft!.candidate);if(!cachedSnapshots){cachedSnapshots=new Map();snapshotCache.set(session.draft!.candidate,cachedSnapshots);}
    if(cachedSnapshots.size>=4)cachedSnapshots.delete(cachedSnapshots.keys().next().value!);
    cachedSnapshots.set(cacheKey,result.snapshot!);return result;
  }catch(error){
    issues.push({code:error instanceof Error&&'code'in error?String(error.code):'financial-validation',
      reason:error instanceof Error?error.message:'Candidato financiero inválido.'});
    return freezeScenario({canApply:false,issues,token:request.token,snapshot:null});
  }
}
