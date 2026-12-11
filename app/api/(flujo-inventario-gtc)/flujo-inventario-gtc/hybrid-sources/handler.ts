import { parseTbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import { hybridInventoryContextSupported } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { HybridInventorySources } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { TbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { PlanningModelIdentity } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-data-model';
import { isHybridInventorySourceError } from './reader';
export function createHybridInventoryGet(authorize:(request:Request)=>Promise<{user:unknown;status:number;error:string|null}>,
  permissions:(user:unknown)=>string,read:(context:TbxContext,identity:PlanningModelIdentity,force:boolean)=>Promise<HybridInventorySources>,enabled:()=>boolean){
  const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
  return async(request:Request)=>{
    const access=await authorize(request);if(!access.user)return respond({error:access.error},access.status);
    if(!enabled())return respond({error:'Acceso complementario híbrido no habilitado en este entorno.'},404);
    const params=new URL(request.url).searchParams,context=parseTbxContext(params);
    if(params.get('modelo')!=='hybrid'||!context||!hybridInventoryContextSupported(context)
      ||[...params.keys()].some(k=>!['modelo','marca','clase','anio','actualizar'].includes(k))
      ||[...params.keys()].some(k=>params.getAll(k).length!==1))
      return respond({error:'Acceso reservado a Modelo híbrido / Marca / Clase / 2026, con contexto completo y permisos vigentes.'},400);
    try{return respond(await read(context,{model:'hybrid',permissionScope:permissions(access.user)},params.get('actualizar')==='1'));}
    catch(error){return respond({error:isHybridInventorySourceError(error)?error.message:'No se pudieron verificar las capturas complementarias guardadas. No se ejecutan consultas adicionales.',
      code:isHybridInventorySourceError(error)?error.code:'hybrid-saved-sources-unavailable'},isHybridInventorySourceError(error)?error.status:424);}
  };
}
