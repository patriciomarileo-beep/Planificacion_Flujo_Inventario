import { parseTbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import { TbxReadError } from './reader';
import { inventoryReadFailure } from '../../../../../lib/compartido/inventory-read-error';
import type { PlanningTbxBundle,TbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
export function createTbxGet(authorize:(request:Request)=>Promise<{user:unknown;status:number;error:string|null}>,
  scope:(user:unknown)=>string,read:(context:TbxContext,permissionScope:string,refresh:boolean)=>Promise<PlanningTbxBundle>,enabled:()=>boolean){
  const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
  return async(request:Request)=>{
    const access=await authorize(request);if(!access.user)return respond({error:access.error},access.status);
    if(!enabled())return respond({error:'Modelo TBX no está habilitado en este entorno.'},404);
    const params=new URL(request.url).searchParams,context=parseTbxContext(params);
    if(!context||[...params.keys()].some(k=>!['marca','clase','anio','actualizar'].includes(k)))return respond({error:'Modelo TBX requiere Marca, Clase y un año histórico entre 2024 y 2026; el paquete incluye todos los Géneros y Tipos.'},400);
    try{return respond(await read(context,scope(access.user),params.get('actualizar')==='1'));}
    catch(error){const failure=inventoryReadFailure(error,'No se pudo cargar Modelo TBX. El escenario del Modelo actual permanece conservado.',
      error instanceof TbxReadError?{status:error.status,error:error.message}:undefined);
      return respond({error:failure.error,code:failure.code},failure.status);}
  };
}
