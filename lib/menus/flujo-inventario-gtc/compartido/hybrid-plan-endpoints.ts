import { hybridExecutionAllowed } from './hybrid-plan-execution';
import { hybridBrowserRecoveryResponse, hybridReceiptGeneralPlan, hybridBrowserExpectedHeads } from './hybrid-plan-browser-server';
import { HYBRID_BROWSER_PROTOCOL } from './hybrid-plan-browser';
import { saveAssert, saveDigest } from './hybrid-plan-save-transport';
import { parseAnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { canAccessBrand } from '../../../compartido/company-policy';
import { releaseHybridPlanRecoveryCache } from './hybrid-plan-persistence';
import { financialGraphEqual } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity';
import { createHybridSaveHandler, HYBRID_PUBLICATION_BLOCK } from './hybrid-plan-save-coordinator';
import { createHybridPlanRecovery, hybridRecoveryResponse } from './hybrid-plan-recovery';
import type { HybridSaveDependencies } from './hybrid-plan-save-coordinator';
import type { HybridOriginalRegistration } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
import type { ScenarioPlanningPolicies } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-policies';

const headers={'Cache-Control':'private, no-store'};
const blocked=()=>Response.json({code:HYBRID_PUBLICATION_BLOCK,error:'La persistencia real del Híbrido permanece deshabilitada; requiere autorización explícita.'},{status:423,headers});
/** Both storage modes use the same coordinator. Real I/O additionally requires the live server gate. */
export function createHybridPlanEndpoints(deps?:HybridSaveDependencies&{policies:ScenarioPlanningPolicies;readEnabled?:()=>boolean;currentOriginal?:HybridSaveDependencies['original'];registerOriginals?:(request:Request)=>Promise<HybridOriginalRegistration>}) {
  if(!deps)return {GET:async(_request:Request)=>blocked(),POST:async(_request:Request)=>blocked()};
  const readGate={...deps,realEnabled:deps.readEnabled??deps.realEnabled};
  const save=createHybridSaveHandler(deps);
  const read=createHybridPlanRecovery({mode:deps.mode,realEnabled:readGate.realEnabled,maximumBytesBilled:deps.readMaximumBytesBilled??deps.maximumBytesBilled,backend:deps.backend,
    authorize:deps.authorize,policies:deps.policies,now:deps.now});
  return {POST:(request:Request)=>hybridExecutionAllowed(deps,deps.backend.kind)?save(request):Promise.resolve(blocked()),async GET(request:Request){
    if(!hybridExecutionAllowed(readGate,deps.backend.kind))return blocked();
    const intent=new URL(request.url).searchParams.get('intent');
    try{
      if(intent==='status'){
        const params=new URL(request.url).searchParams,context=parseAnnualPlanFilters(Object.fromEntries(params)),id=params.get('saveId');
        saveAssert(id&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id),400,'save-id','Identificador de guardado inválido.');
        const access=await deps.authorize(request);saveAssert(access.user,[401,403,503].includes(access.status)?access.status:403,'authentication','Se requiere una sesión corporativa vigente.');
        saveAssert(canAccessBrand(access.user,context.brand),403,'brand','No tienes acceso a esta marca.');
        const jobId='hybrid_save_'+saveDigest(JSON.stringify([context,id])),result=await deps.backend.lookup(jobId),current=await deps.authorize(request);
        saveAssert(current.user&&current.permissionScope===access.permissionScope&&current.user.email===access.user.email&&canAccessBrand(current.user,context.brand),403,'authorization-changed','La autorización cambió durante el seguimiento.');
        if(!result||'pending'in result)return Response.json({pending:true,state:result?'running':'unconfirmed',id,jobId},{status:202,headers});
        saveAssert(result.receipt.id===id,409,'storage-job','El resultado corresponde a otro guardado.');
        releaseHybridPlanRecoveryCache();
        return Response.json({...result.receipt,jobId,pending:false,simulated:deps.backend.kind==='local-simulation'},{headers});
      }
      if(intent==='originals'){if(!deps.registerOriginals)return Response.json({code:'session-original-unavailable',error:'El registro de originales de sesion no esta habilitado.'},{status:423,headers});return Response.json(await deps.registerOriginals(request),{headers});}
      // An archived-plan inspection renews only its trusted reference, not the browser's applied state.
      let recovered=await read(request);
      const archivedInspection=intent==='inspect'&&new URL(request.url).searchParams.has('id');
      if(archivedInspection&&request.headers.has('x-hybrid-expected'))saveAssert(financialGraphEqual(recovered.expected,hybridBrowserExpectedHeads(request)),409,'existing-plan-conflict','La planificación vigente cambió; se conserva el aplicado.');
      const captured=(intent!=='inspect'||archivedInspection)&&recovered.editable&&deps.registerRecoveredOriginals
        ?await deps.registerRecoveredOriginals(recovered,request):undefined;
      if(captured)recovered={...recovered,originals:captured.registration};
      if(request.headers.get('x-hybrid-transport')===HYBRID_BROWSER_PROTOCOL&&intent==='inspect')return Response.json({exists:true,metadata:recovered.archive.metadata,expected:recovered.expected,counts:Object.fromEntries(Object.entries(recovered.plan.tables).map(([key,rows])=>[key,rows.length])),plan:hybridReceiptGeneralPlan(recovered.plan,{...recovered.archive.metadata,counts:{general:recovered.plan.tables.general.length,gender:recovered.plan.tables.gender.length,type:recovered.plan.tables.type.length}}),simulated:deps.backend.kind==='local-simulation',...(recovered.originals?{originals:recovered.originals}:{})},{headers});return request.headers.get('x-hybrid-transport')===HYBRID_BROWSER_PROTOCOL?hybridBrowserRecoveryResponse(recovered,captured?.original):hybridRecoveryResponse(recovered);}
    catch(error){
      const e=error&&typeof error==='object'?error as {name?:string;status?:number;code?:string;jobFailed?:boolean}:{};
      const known=e.name==='HybridSaveError'&&typeof e.status==='number'&&[400,401,403,404,405,409,413,423,429,503].includes(e.status)
        &&typeof e.code==='string'&&/^[a-z0-9-]{1,80}$/.test(e.code);
      const status=known?e.status!:503;
      if(intent==='status'&&known&&e.jobFailed)return Response.json({failed:true,error:error instanceof Error?error.message:'BigQuery terminó el trabajo con error.',code:e.code},{headers});
      const text=intent==='originals'&&known&&error instanceof Error?error.message:status===401?'Se requiere una sesión corporativa vigente.':status===403?'No hay permisos vigentes para recuperar esta planificación.':
        status===404?'No existe una planificación vigente para este contexto.':status===409?'El guardado es incompatible, incompleto o cambió independientemente. Se conserva el escenario anterior.':
        status===413?'La planificación excede los límites autorizados.':status===429?'Ya hay una recuperación en curso.':
        status===400?'Selecciona un contexto e identificador válidos.':'No se pudo recuperar la planificación. Se conserva el escenario anterior.';
      return Response.json({code:known?e.code:'recovery-unavailable',error:text},{status,headers});
    }
  }};
}
