import type { BigQuery } from '@google-cloud/bigquery';
import { RECEIPTS_TABLE } from '../../../../../components/menus/flujo-inventario-gtc/compartido/collection-receipts';
import { stockContextKey } from '../../../../../components/menus/flujo-inventario-gtc/compartido/stock-opening-distribution';
import type { StockFilters, StockComposition, StockCompositionRow } from '../../../../../components/menus/flujo-inventario-gtc/compartido/stock-opening-distribution';
export const STOCK_MAX_BYTES=100_000_000;
export const STOCK_QUERY=['SELECT ANIO AS year,MES AS month,COLECCION AS collection,COUNT(*) AS records,',
 'SUM(STOCK_FINAL_VNUEVO) AS value,SUM(CALCULO_AJUSTE_STOCK) AS adjustment,',
 'COUNTIF(STOCK_FINAL_VNUEVO IS NULL OR IS_NAN(STOCK_FINAL_VNUEVO) OR IS_INF(STOCK_FINAL_VNUEVO)) AS invalid',
 'FROM '+String.fromCharCode(96)+RECEIPTS_TABLE+String.fromCharCode(96),
 'WHERE UPPER(TRIM(MARCA))=@brand AND UPPER(TRIM(CLASE))=@className',
 'AND ANIO BETWEEN @firstYear AND @lastYear AND MES=@month GROUP BY ANIO,MES,COLECCION ORDER BY ANIO,COLECCION'].join('\n');
export class StockReadError extends Error { readonly status:number; readonly estimatedBytes?:number; constructor(message:string,status:number,estimatedBytes?:number){super(message);this.status=status;this.estimatedBytes=estimatedBytes;}}
export function createStockReader(client:BigQuery,location:string,now=Date.now){
 const cache=new Map<string,StockComposition>(),pending=new Map<string,Promise<StockComposition>>();
 const metadata=async()=>{
 const[m]=await client.dataset('silver',{projectId:'forus-analitica-test-datalake'}).table('ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO').getMetadata();
 const fields=new Map((m.schema?.fields??[]).map((f:{name?:string;type?:string})=>[f.name,f.type]));
 for(const[key,types]of Object.entries({ANIO:['INTEGER','INT64'],MES:['INTEGER','INT64'],MARCA:['STRING'],CLASE:['STRING'],COLECCION:['STRING'],
 STOCK_FINAL_VNUEVO:['FLOAT','FLOAT64'],CALCULO_AJUSTE_STOCK:['FLOAT','FLOAT64']}))
 if(!types.includes(String(fields.get(key))))throw new StockReadError('Esquema de inventario no verificable.',502);
 if(!Number.isFinite(Number(m.lastModifiedTime))||Number(m.lastModifiedTime)<=0)throw new StockReadError('Versión no verificable.',502);
 return new Date(Number(m.lastModifiedTime)).toISOString();};
 return async(filters:StockFilters):Promise<StockComposition>=>{
 const version=await metadata(),key=stockContextKey(filters),stored=cache.get(key);
 if(stored&&stored.sourceVersion===version&&Date.parse(stored.expiresAt)>now())return structuredClone(stored);
 if(pending.has(key))return structuredClone(await pending.get(key)!);
 const task=(async()=>{
 const options={query:STOCK_QUERY,params:{brand:filters.brand,className:filters.className,firstYear:filters.year-3,lastYear:filters.year-2,month:12},
 location,maximumBytesBilled:String(STOCK_MAX_BYTES),jobTimeoutMs:20_000};
 const[dry]=await client.createQueryJob({...options,dryRun:true}),bytes=Number(dry.metadata.statistics?.totalBytesProcessed);
 if(!Number.isFinite(bytes)||bytes>STOCK_MAX_BYTES)throw new StockReadError('La composición supera el máximo de 100 MB; no se ejecutó la lectura.',413,bytes);
 const[job]=await client.createQueryJob(options),[raw]=await job.getQueryResults({timeoutMs:20_000}),[details]=await job.getMetadata();
 if(await metadata()!==version)throw new StockReadError('La fuente cambió durante la consulta; reintenta.',503);
 const rows:StockCompositionRow[]=(raw as Array<Record<string,unknown>>).map(r=>{
 const records=Number(r.records),value=r.value===null?null:Number(r.value),warnings:string[]=[];
 if(records!==1||Number(r.invalid)!==0||value===null||!Number.isFinite(value))warnings.push('Filas publicadas duplicadas o importe incompleto: no se asigna.');
 if(Number(r.year)===2025)warnings.push('Diciembre 2025: ajustes extraordinarios y cobertura original no validada.');
 if(String(r.collection)==='INVIERNO2025'&&Number(r.year)===2025)warnings.push('INVIERNO2025: cobertura original potencialmente superpuesta; solo importe publicado experimental.');
 if(String(r.collection)==='COLEGIO2006')warnings.push('COLEGIO2006 contiene reclasificaciones: permanece sin asignar.');
 return{year:Number(r.year),month:Number(r.month),collection:r.collection===null?null:String(r.collection),records,
 value:records===1&&Number(r.invalid)===0&&value!==null&&Number.isFinite(value)?value/1e6:null,
 adjustment:r.adjustment===null?null:Number(r.adjustment)/1e6,warnings};});
 const body:StockComposition={source:'bigquery',table:RECEIPTS_TABLE,filters:{...filters},sourceVersion:version,
 expiresAt:new Date(now()+300000).toISOString(),estimatedBytes:bytes,billedBytes:Number(details.statistics?.query?.totalBytesBilled??0),rows,
 warnings:['Composición publicada de diciembre; no certifica fotografía física, cobertura ni valoración independiente.']};
 if(cache.size>=40)cache.delete(cache.keys().next().value!);cache.set(key,body);return body;})();
 pending.set(key,task);try{return structuredClone(await task);}finally{pending.delete(key);}
 };
}
