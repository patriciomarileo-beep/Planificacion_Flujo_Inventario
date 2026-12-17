import { hybridExecutionAllowed } from './hybrid-plan-execution';
import { hybridBrowserRecoveryResponse } from './hybrid-plan-browser-server';
import { HYBRID_BROWSER_PROTOCOL } from './hybrid-plan-browser';
import { createHybridSaveHandler, HYBRID_PUBLICATION_BLOCK } from './hybrid-plan-save-coordinator';
import { createHybridPlanRecovery, hybridRecoveryResponse } from './hybrid-plan-recovery';
import type { HybridSaveDependencies } from './hybrid-plan-save-coordinator';
import type { ScenarioPlanningPolicies } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-policies';

const headers={'Cache-Control':'private, no-store'};
const blocked=()=>Response.json({code:HYBRID_PUBLICATION_BLOCK,error:'La persistencia real del Híbrido permanece deshabilitada; requiere autorización explícita.'},{status:423,headers});
/** Both storage modes use the same coordinator. Real I/O additionally requires the live server gate. */
export function createHybridPlanEndpoints(deps?:HybridSaveDependencies&{policies:ScenarioPlanningPolicies;readEnabled?:()=>boolean}) {
  if(!deps)return {GET:async(_request:Request)=>blocked(),POST:async(_request:Request)=>blocked()};
  const readGate={...deps,realEnabled:deps.readEnabled??deps.realEnabled};
  const save=createHybridSaveHandler(deps);
  const read=createHybridPlanRecovery({mode:deps.mode,realEnabled:readGate.realEnabled,maximumBytesBilled:deps.readMaximumBytesBilled??deps.maximumBytesBilled,backend:deps.backend,
    authorize:deps.authorize,current:deps.original,policies:deps.policies,now:deps.now});
  return {POST:(request:Request)=>hybridExecutionAllowed(deps,deps.backend.kind)?save(request):Promise.resolve(blocked()),async GET(request:Request){
    if(!hybridExecutionAllowed(readGate,deps.backend.kind))return blocked();
    try{const recovered=await read(request);if(request.headers.get('x-hybrid-transport')===HYBRID_BROWSER_PROTOCOL&&new URL(request.url).searchParams.get('intent')==='inspect')return Response.json({exists:true,metadata:recovered.archive.metadata,expected:recovered.expected,counts:Object.fromEntries(Object.entries(recovered.plan.tables).map(([key,rows])=>[key,rows.length])),simulated:deps.backend.kind==='local-simulation'},{headers});return request.headers.get('x-hybrid-transport')===HYBRID_BROWSER_PROTOCOL?hybridBrowserRecoveryResponse(recovered):hybridRecoveryResponse(recovered);}
    catch(error){
      const e=error&&typeof error==='object'?error as {name?:string;status?:number;code?:string}:{};
      const known=e.name==='HybridSaveError'&&typeof e.status==='number'&&[400,401,403,404,405,409,413,423,429,503].includes(e.status)
        &&typeof e.code==='string'&&/^[a-z0-9-]{1,80}$/.test(e.code);
      const status=known?e.status!:503;
      const text=status===401?'Se requiere una sesión corporativa vigente.':status===403?'No hay permisos vigentes para recuperar esta planificación.':
        status===404?'No existe una planificación vigente para este contexto.':status===409?'El guardado es incompatible, incompleto o cambió independientemente. Se conserva el escenario anterior.':
        status===413?'La planificación excede los límites autorizados.':status===429?'Ya hay una recuperación en curso.':
        status===400?'Selecciona un contexto e identificador válidos.':'No se pudo recuperar la planificación. Se conserva el escenario anterior.';
      return Response.json({code:known?e.code:'recovery-unavailable',error:text},{status,headers});
    }
  }};
}
