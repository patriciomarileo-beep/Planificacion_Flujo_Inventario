import { stockFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/stock-opening-distribution';
import type { StockFilters,StockComposition } from '../../../../../components/menus/flujo-inventario-gtc/compartido/stock-opening-distribution';
import { StockReadError,STOCK_MAX_BYTES } from './reader';
export function createStockGet(authorize:(r:Request)=>Promise<{user:unknown;status:number;error:string|null}>,read:(f:StockFilters)=>Promise<StockComposition>){
 return async(request:Request)=>{
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
 const access=await authorize(request);if(!access.user)return reply({error:access.error},access.status);
 const filters=stockFilters(new URL(request.url).searchParams);if(!filters)return reply({error:'Selecciona Marca, Clase y año válidos; la fuente no tiene Género ni Tipo.'},400);
 try{return reply(await read(filters));}catch(error){
 if(error instanceof StockReadError)return reply({error:error.message,estimatedBytes:error.estimatedBytes??null,maximumBytesBilled:STOCK_MAX_BYTES},error.status);
 console.error('V2 stock composition read:',error instanceof Error?error.message:'Unknown error');return reply({error:'No se pudo leer la composición publicada de inventario.'},502);
 }};
}
