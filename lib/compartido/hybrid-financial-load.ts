import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInventoryValidationLedger, inventoryValidationClient, InventoryValidationBudgetError } from './inventory-validation-budget';
import type { BigQuery, Query, Job } from '@google-cloud/bigquery';
import type { CompanyUser } from './company-policy';
import type { InventoryValidationState } from './inventory-validation-budget';

type Limits={estimatedBytes:number;billedBytes:number;queryBytes:number};
type Context={brand:string;className:string;year:2026;catalog:boolean};
export interface HybridFinancialPolicy {
  id:string;directory:string;pool:Limits;defaults?:Limits;catalog?:Limits;
  contexts?:Array<{brand:string;className:string;year:2026;limits?:Limits}>;
}
type Scope={context:Context;policy?:HybridFinancialPolicy;revisions?:Record<string,string>;allocation?:Promise<{file:string;limit:number}>;file?:string;limit?:number;failure?:{status:number;error:string;code:string}};
const state=globalThis as typeof globalThis&{__hybridFinancialLoadV1?:AsyncLocalStorage<Scope>};
const storage=state.__hybridFinancialLoadV1??=new AsyncLocalStorage<Scope>();
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const tables=['TB_TOTAL_STOCK_TBX','TB_RECEPCION_TBX']
  .map(t=>'forus-analitica-test-datalake.silver.ft_cl_planificacion_'+t);
const finiteLimits=(v:Limits)=>v&&['estimatedBytes','billedBytes','queryBytes'].every(k=>Number.isSafeInteger(v[k as keyof Limits])&&v[k as keyof Limits]>0&&v[k as keyof Limits]<=5_000_000_000)
  &&v.queryBytes<=v.billedBytes;
export function parseHybridFinancialPolicy(value=process.env.HYBRID_FINANCIAL_BUDGET_POLICY):HybridFinancialPolicy|null {
  if(!value)return null;
  try{
    if(value.length>32768)throw Error();const p=JSON.parse(value) as HybridFinancialPolicy;
    if(!/^[a-zA-Z0-9_-]{1,80}$/.test(p.id)||!path.isAbsolute(p.directory)||!finiteLimits(p.pool)||[p.defaults,p.catalog].some(v=>v!==undefined&&!finiteLimits(v))
      ||p.contexts!==undefined&&(!Array.isArray(p.contexts)||!p.contexts.length||p.contexts.length>100||p.contexts.some(c=>c.year!==2026||![c.brand,c.className].every(s=>typeof s==='string'&&s.length>0&&s.length<=120&&s===s.trim().toUpperCase())||c.limits&&!finiteLimits(c.limits))))throw Error();
    return p;
  }catch{throw new InventoryValidationBudgetError('La política financiera del Híbrido es inválida.','budget');}
}
export const hybridFinancialLoadActive=()=>!!storage.getStore();
export const hybridFinancialBudgetActive=()=>!!storage.getStore()?.policy;
function refuse(message:string,reason:'budget'|'context'|'validation'='budget',status=413):never {
  const scope=storage.getStore();if(scope)scope.failure={status,error:message,code:reason==='context'?'hybrid-context':'hybrid-budget'};
  throw new InventoryValidationBudgetError(message,reason);
}
function blank(policy:HybridFinancialPolicy,context:Context,limits:Limits,pool=false):InventoryValidationState {
  return {hybridContext:{approval:policy.id,brand:context.brand,className:context.className,year:2026,pool,reservations:'queries-v1'},runId:sha([policy.id,context]),estimatedLimit:limits.estimatedBytes,billedLimit:limits.billedBytes,
    halted:null,closed:false,rules:[],allowedTables:tables,tickets:[],estimates:{},versions:{},epoch:0,audit:[{event:'hybrid-policy',policyHash:sha(policy)}]};
}
async function initialize(file:string,body:InventoryValidationState){
  const temporary=file+'.'+randomUUID()+'.init';
  await fs.writeFile(temporary,JSON.stringify(body),{flag:'wx'});
  try{await fs.link(temporary,file);}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
  finally{await fs.unlink(temporary);}
}
/** One existing locked ledger for all authorized contexts; reserve only actual queries, never context quotas. */
export async function hybridFinancialAllocation(policy:HybridFinancialPolicy,context:Context):Promise<{file:string;limit:number}> {
  const matches=(policy.contexts??[{brand:'*',className:'*',year:2026}]).filter(c=>(c.brand==='*'||c.brand===context.brand)&&(c.className==='*'||c.className===context.className));
  if(!matches.length)throw new InventoryValidationBudgetError('El contexto no tiene autorizacion presupuestaria.','context');
  const file=path.join(policy.directory,'pool-'+sha(policy.id)+'.json');
  if(process.env.NODE_ENV==='production'&&!existsSync(file))throw new InventoryValidationBudgetError('Falta el registro presupuestario durable autorizado; no se crea credito en produccion.','budget');
  const created=await fs.mkdir(policy.directory,{recursive:true});
  if(created)await initialize(file,blank(policy,{brand:'*',className:'*',year:2026,catalog:false},policy.pool,true));
  else if(!existsSync(file)){
    // Another process may be publishing the first ledger. Never recreate an issued/deleted fund.
    for(let attempt=0;attempt<20&&!existsSync(file);attempt++)await new Promise(resolve=>setTimeout(resolve,25));
    if(!existsSync(file))throw new InventoryValidationBudgetError('Falta el registro del fondo emitido; no se reinicia credito.','budget');
  }
  await createInventoryValidationLedger(file).transaction(s=>{
    if(s.closed||s.halted||s.audit[0]?.policyHash!==sha(policy)||s.hybridContext?.reservations!=='queries-v1')
      throw new InventoryValidationBudgetError('El presupuesto cambio, se cerro o pertenece a reservas anteriores; no se reutiliza credito.','budget');
  });
  return {file,limit:policy.pool.queryBytes};
}

/** Optional context budgets; normal requests retain their previous readers, permissions and limits. */
export async function withHybridFinancialRequest(request:Request,work:()=>Promise<Response>,options:{
  policy?:()=>HybridFinancialPolicy|null;authorize?:(request:Request)=>Promise<{user:CompanyUser|null;status:number}>;
}={}):Promise<Response>{
  if(request.headers.get('x-planning-model')!=='hybrid'||new URL(request.url).pathname!=='/api/flujo-inventario-gtc/hybrid-sources')return storage.exit(work);
  const authorize=options.authorize??(async req=>{const {authorizeGtcRequest}=await import('../menus/flujo-inventario-gtc/compartido/access');const a=await authorizeGtcRequest(req as never);return {user:a.user as CompanyUser|null,status:a.status};});
  const access=await authorize(request);if(!access.user)return Response.json({error:'Se requiere autorización corporativa vigente.'},{status:access.status});
  const url=new URL(request.url),brand=url.searchParams.get('marca')?.trim().toUpperCase()??'*',className=url.searchParams.get('clase')?.trim().toUpperCase()??'*';
  const catalog=url.pathname.endsWith('/options')||url.pathname.endsWith('/brand-plan'),year=Number(url.searchParams.get('anio')??2026);
  if(!catalog&&(!brand||brand.startsWith('__')||className==='*'||year!==2026))return Response.json({error:'Contexto financiero individual inválido.'},{status:400});
  const scope:Scope={context:{brand,className,year:2026,catalog}};
  return storage.run(scope,async()=>{
    try{
      const policy=(options.policy??parseHybridFinancialPolicy)();
      // Without the optional context policy, retain the existing readers and their own limits.
      if(!policy)return await storage.exit(work);
      scope.policy=policy;
      const response=await work();
      return scope.failure?Response.json(scope.failure,{status:scope.failure.status}):response;
    }catch(error){
      const e=error as {name?:string;reason?:string;message?:string};
      if(e?.name==='InventoryValidationBudgetError'&&['budget','context','validation'].includes(e.reason??''))return Response.json({error:e.message??'Presupuesto no verificable.',code:e.reason==='context'?'hybrid-context':'hybrid-budget'},{status:e.reason==='context'?403:413});
      throw error;
    }
  });
}

/** Decorate the EXISTING SDK transport, retaining all reader SQL, individual caps and accounting. */
export function hybridFinancialClient(raw:BigQuery,legacy:BigQuery=raw):BigQuery {
  const clients=new Map<string,BigQuery>(),running=new Map<string,Promise<unknown[]>>(),equivalent=new Map<string,Promise<unknown[]>>();
  const select=()=>{
    const scope=storage.getStore();if(!scope)return legacy;
    if(!scope.file)return raw; // metadata only; createQueryJob/query are gated below.
    let client=clients.get(scope.file);if(!client){client=inventoryValidationClient(raw,scope.file);clients.set(scope.file,client);if(clients.size>12)clients.delete(clients.keys().next().value!);}
    return client;
  };
  async function create(input:Query,sharedKey?:string){
    const scope=storage.getStore();if(!scope)return legacy.createQueryJob(input);
    if(!scope.policy)refuse('No hay presupuesto financiero autorizado para este contexto.','budget',423);
    Object.assign(scope,await(scope.allocation??=hybridFinancialAllocation(scope.policy,scope.context)));
    const q=input as Query&{query:string;params?:Record<string,string|number>},p=q.params??{},maximum=Number(q.maximumBytesBilled);
    if(typeof q.query!=='string'||!Number.isSafeInteger(maximum)||maximum<=0||maximum>scope.limit!)refuse('La consulta excede su límite individual.');
    const referenced=[...q.query.matchAll(/`([^`]+)`/g)].map(m=>m[1]).filter(t=>t.includes('.'));
    if(referenced.length!==1||referenced.some(t=>!tables.includes(t))||!['brand','marca'].some(k=>p[k]===scope.context.brand)||!['className','clase'].some(k=>p[k]===scope.context.className))refuse('La consulta está fuera del contexto o fuentes autorizados.','context');
    if(!['year','anio'].some(k=>Number(p[k])===2026)||'anio_anterior'in p&&Number(p.anio_anterior)!==2025||'primer_anio'in p&&Number(p.primer_anio)!==2026)refuse('Periodos fuera del alcance complementario autorizado.','context');
    const sourceLimit=referenced[0]===tables[0]?389_021_696:10_485_760;
    if(maximum>sourceLimit)refuse('La consulta excede el limite de su fuente.');
    const ledger=createInventoryValidationLedger(scope.file!),fingerprint=sha([q.query,p]);
    const epoch=await ledger.transaction(s=>{
      if(s.closed||s.halted)throw new InventoryValidationBudgetError('El presupuesto está cerrado.','budget');
      if(!s.rules.some(r=>r.endpoint===fingerprint))s.rules.push({hash:sha(q.query),sql:q.query,endpoint:fingerprint,maximumBytesBilled:Math.min(maximum,scope.limit!),scope:'tbx',parameters:p});
      return s.epoch;
    });
    const key=sha([scope.file,fingerprint,epoch,q.dryRun===true,maximum]);
    if(running.has(key))return running.get(key)!;
    if(running.size>=64)refuse('Se alcanzó el límite de lecturas concurrentes.','budget',429);
    const task=(async()=>{
      try{
        const result=await select().createQueryJob(input);
        if(q.dryRun){running.delete(key);if(sharedKey)equivalent.delete(sharedKey);return result;}
        const job=result[0],wrapped=new Proxy(job,{get(target,property){
          if(property==='getQueryResults')return async(...args:unknown[])=>{try{return await Reflect.apply(target.getQueryResults,target,args);}finally{running.delete(key);if(sharedKey)equivalent.delete(sharedKey);}};
          const value=Reflect.get(target,property);return typeof value==='function'?value.bind(target):value;
        }});
        return [wrapped,...result.slice(1)];
      }catch(error){running.delete(key);if(sharedKey)equivalent.delete(sharedKey);throw error;}
    })();running.set(key,task);return task;
  }
  const guarded=async(input:Query)=>{try{
    const scope=storage.getStore();if(!scope)return create(input);
    const key=sha([scope.policy,scope.context,Object.entries(scope.revisions??{}).sort(([a],[b])=>a.localeCompare(b)),input]);
    const held=equivalent.get(key);if(held)return await held;
    if(equivalent.size>=64)refuse('Se alcanzó el límite de lecturas concurrentes.','budget',429);
    const task=create(input,key);equivalent.set(key,task);
    try{return await task;}catch(error){equivalent.delete(key);throw error;}
  }catch(error){
    const e=error as {name?:string;reason?:string};const scope=storage.getStore();
    if(scope&&e.name==='InventoryValidationBudgetError'&&!scope.failure)scope.failure={status:e.reason==='context'?403:413,code:e.reason==='context'?'hybrid-context':'hybrid-budget',error:'La lectura fue rechazada por su autorización o presupuesto; no equivale a datos ausentes.'};
    throw error;
  }};
  return new Proxy(raw,{get(_target,property){
    if(property==='createQueryJob')return guarded;
    if(property==='query')return async(input:Query)=>{if(!storage.getStore())return legacy.query(input);const [job]=await guarded(input);return (job as Job).getQueryResults();};
    if(property==='dataset'&&storage.getStore())return(name:string,options?:{projectId?:string})=>({table:(id:string)=>({getMetadata:async()=>{
      const full=[options?.projectId??raw.projectId,name,id].join('.');if(!tables.includes(full))refuse('Metadatos fuera de las fuentes autorizadas.','context');
      const selected=select(),result=await selected.dataset(name,options).table(id).getMetadata(),scope=storage.getStore()!,m=result[0];scope.revisions??={};
      scope.revisions[full]=sha([m.lastModifiedTime,m.etag,m.numRows,m.schema,m.streamingBuffer]);return result;
    }})});
    if(storage.getStore()&&['createJob','createDataset','job','getJobs'].includes(String(property)))return ()=>refuse('La carga financiera sólo permite lecturas.','context');
    if(storage.getStore()&&typeof property==='string'&&!['projectId','location'].includes(property))return ()=>refuse('Método fuera del contrato de lectura financiera.','context');
    const selected=select(),value=Reflect.get(selected,property);return typeof value==='function'?value.bind(selected):value;
  }}) as BigQuery;
}
