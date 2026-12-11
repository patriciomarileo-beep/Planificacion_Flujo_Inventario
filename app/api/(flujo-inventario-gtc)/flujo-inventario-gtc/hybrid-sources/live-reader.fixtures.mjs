import {readFileSync,existsSync} from 'node:fs';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
export const base=new URL('../../../../../components/menus/flujo-inventario-gtc/compartido/',import.meta.url);
const recorded=id=>JSON.parse(readFileSync(new URL('planning-hybrid-'+id+'.fixture.json',base),'utf8'));
export const context={brand:'CATERPILLAR',className:'CALZADO',year:2026},identity={model:'hybrid',permissionScope:'controlled-live-reader'};
// Simulated transport schema. Money comes from saved test evidence; missing location dimensions are explicitly synthetic.
export const rows={stock:recorded('stocks').table.rows.map(r=>({GENERO_ID:null,COLECCION_NAME:'SIMULATED-LOCATION-SCHEMA',TIENDA_NAME_NO_ESTANDAR:null,
 CENTRO_COSTO_HOST:'SIMULATED',CANAL_NAME:'SIMULATED',CADENA_NAME:'SIMULATED',MARCA_ID:null,CLASE_ID:null,TEMPORADA_COLECCION_NAME:'SIMULATED',...r})),
 receipts:recorded('receipts').table.rows,commercial:[]};
const{TBX_TABLES,TBX_MAXIMUM_BYTES}=await import(new URL('planning-tbx-model.ts',base));
const{TBX_QUERIES,TBX_COLUMNS}=await import('../tbx/queries.ts');
export function simulatedSdk(options={}){
 const calls=[],state={revision:'revision-1',generation:1,...options};
 return{calls,state,dataset(){return{table(name){const id=Object.keys(TBX_TABLES).find(id=>TBX_TABLES[id].endsWith(name));if(!id)throw Error('unexpected table');return{async getMetadata(){
  calls.push({kind:'metadata',id});if(state.metadataError)throw state.metadataError;
  return[{lastModifiedTime:state.revision,schema:{fields:TBX_COLUMNS[id].map(name=>({name,type:'STRING'}))},type:'TABLE'}];
 }};}};},async createQueryJob(request){
  const id=Object.keys(TBX_QUERIES).find(id=>TBX_QUERIES[id]===request.query);if(!id)throw Error('unapproved SQL');
  calls.push({kind:request.dryRun?'dry':'data',id,request});if(state.queryError)throw state.queryError;
  if(state.delay)await state.delay;
  if(request.dryRun)return[{metadata:{statistics:{totalBytesProcessed:String(state.estimate??100)}}}];
  return[{id:'simulated-'+state.generation+'-'+id,async getQueryResults(){
    const result=structuredClone(state.rows?.[id]??rows[id]);if(id==='stock')for(const r of result){r.MARCA_NAME=request.params.marca;r.CLASE_NAME=request.params.clase;}
    if(state.changedDuringRead)state.revision='changed';return[result];
   },async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'10485760',cacheHit:false}}}];}}];
 }};
}
export {TBX_TABLES,TBX_MAXIMUM_BYTES,TBX_QUERIES};
