import {createHash} from 'node:crypto';
const {TBX_QUERIES}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/queries.ts');
const {tbxParameters}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/reader.ts');
const {HYBRID_INVENTORY_TABLES}=await import('./planning-hybrid-inventory-sources.ts');
export const context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
export const identity={model:'hybrid',permissionScope:'hybrid-source-test'};
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dims={GENERO_ID:2,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO'};
export const stock=(month,extra={})=>({ANO:2026,MES:month,...dims,TIENDA_NAME:'LOCAL',TIENDA_NAME_NO_ESTANDAR:null,CENTRO_COSTO_HOST:'C1',CANAL_NAME:'CANAL',CADENA_NAME:'CADENA',MARCA_ID:1,MARCA_NAME:'CATERPILLAR',CLASE_ID:1,CLASE_NAME:'CALZADO',TEMPORADA_COLECCION_NAME:'INVIERNO',STOCK_COST:'-7.000000001',STOCK_UNIT:'1',...extra});
export const receipt=(month,extra={})=>({ANO:2026,MES:month,...dims,source_rows:1,known_cost_rows:1,known_unit_rows:1,null_cost_rows:0,null_unit_rows:0,
 zero_cost_rows:0,negative_cost_rows:0,zero_unit_rows:0,negative_unit_rows:0,opposite_sign_rows:0,receipts_original_unit:'100.000000001',units_original:'2',...extra});
export function capturedSources(){
 const at=Date.UTC(2026,11,7),state={runId:'captured-test',estimatedLimit:1,billedLimit:1,closed:true,halted:'No new queries permitted',rules:[],allowedTables:Object.values(HYBRID_INVENTORY_TABLES),tickets:[],estimates:{},versions:{},epoch:0,audit:[]};
 const rows={stock:[stock(12,{ANO:2025}),stock(1),stock(1)],receipts:[receipt(1),receipt(7),receipt(8)]},files=new Map();
 for(const id of ['stock','receipts']){
  const params=tbxParameters(id,context),ticketId='ticket-'+id,jobId='job-'+id,table=HYBRID_INVENTORY_TABLES[id],sql=TBX_QUERIES[id];
  state.rules.push({sql,hash:digest(sql),endpoint:'tbx:'+id,maximumBytesBilled:1,scope:'tbx',parameters:params});
  state.tickets.push({id:ticketId,fingerprint:digest([sql,params]),endpoint:'tbx:'+id,phase:'done',estimate:1,maximum:1,jobId});
  state.versions[table]='revision-'+id;
  const file='captured-'+id+'.json',body=JSON.stringify({jobId,endpoint:'tbx:'+id,rows:rows[id]});files.set(file,body);
  state.audit.push({event:'validate-sql',endpoint:'tbx:'+id,fingerprint:digest([sql,params]),params,at},
   {event:'table-metadata',table,version:'revision-'+id,at},
   {event:'query-complete',id:ticketId,jobId,at:at+100},
   {event:'original-result-captured',id:ticketId,jobId,file,sha256:digest(body),at:at+200});
 }
 return {state,files,rows,at,async readLedger(){return structuredClone(state);},async readText(file){if(!files.has(file))throw Error('missing capture');return files.get(file);},
  replaceRows(id,newRows){rows[id]=newRows;const file='captured-'+id+'.json',body=JSON.stringify({jobId:'job-'+id,endpoint:'tbx:'+id,rows:newRows});files.set(file,body);state.audit.find(a=>a.event==='original-result-captured'&&a.id==='ticket-'+id).sha256=digest(body);}};
}
