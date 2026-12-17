import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { promises as fs, readFileSync } from 'node:fs';
import type { BigQuery, Job, Query } from '@google-cloud/bigquery';

interface Rule { hash:string; sql:string; endpoint:string; maximumBytesBilled:number; scope:'context'|'catalog'|'corporate'|'auxiliary'|'tbx'; years?:number[]; parameters?:Record<string,string|number>; maximumExecutions?:number; estimateMaxAgeMs?:number }
interface Ticket { epoch?:number; id:string; fingerprint:string; endpoint:string; phase:'estimating'|'estimated'|'running'|'done'|'failed'; estimate:number; maximum:number; jobId?:string; billedBytes?:number }
interface Estimate { bytes:number; metadata:Record<string,unknown>; jobId:string; tables:string[]; at:number; epoch:number; elapsedMs?:number }
export interface InventoryValidationState {
  hybridContext?:{approval:string;brand:string;className:string;year:2026;pool?:boolean;reservations?:'queries-v1'};
  hybridRevalidation?:{model:'hybrid';brand:'CATERPILLAR';className:'CALZADO';year:2026;maximumBytesBilled:number};
  runId:string; estimatedLimit:number; billedLimit:number; halted:string|null; closed:boolean;
  rules:Rule[]; allowedTables:string[]; tickets:Ticket[]; estimates:Record<string,Estimate>;
  versions:Record<string,string>; epoch:number; audit:Record<string,unknown>[]; captureDirectory?:string;
}
type Options=Record<string,unknown>&{query:string;params?:Record<string,unknown>};
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const queryPool=(s:InventoryValidationState)=>s.hybridContext?.pool===true&&s.hybridContext.reservations==='queries-v1';
const total=(s:InventoryValidationState)=>({estimated:s.tickets.reduce((n,t)=>n+t.estimate,0),billed:s.tickets.reduce((n,t)=>n+(t.phase==='running'||t.phase==='done'||t.phase==='failed'?(queryPool(s)&&t.phase==='done'&&t.billedBytes!==undefined?t.billedBytes:t.maximum):0),0)});
export type InventoryValidationFailureReason = 'budget'|'context'|'validation';
export class InventoryValidationBudgetError extends Error { readonly reason:InventoryValidationFailureReason;constructor(message:string,reason:InventoryValidationFailureReason='validation'){super(message);this.name='InventoryValidationBudgetError';this.reason=reason;} }

/** Explicit temporary authorization applies only to the two Hybrid inventory readers. */
function hybridRevalidationAuthorized(s:InventoryValidationState):boolean {
  const a=s.hybridRevalidation;
  if(!a||a.model!=='hybrid'||a.brand!=='CATERPILLAR'||a.className!=='CALZADO'||a.year!==2026||a.maximumBytesBilled!==5_000_000_000)return false;
  const sources=[
    {endpoint:'tbx:stock',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TOTAL_STOCK_TBX',maximum:389_021_696,params:{marca:a.brand,clase:a.className,anio:a.year,anio_anterior:a.year-1}},
    {endpoint:'tbx:receipts',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_RECEPCION_TBX',maximum:10_485_760,params:{marca:a.brand,clase:a.className,primer_anio:a.year,anio:a.year}},
  ];
  return s.allowedTables.length===sources.length&&s.rules.length===sources.length&&sources.every(source=>{
    const rule=s.rules.find(r=>r.endpoint===source.endpoint),params=rule?.parameters;
    return s.allowedTables.includes(source.table)&&rule?.scope==='tbx'&&rule.maximumBytesBilled===source.maximum&&rule.maximumExecutions===1&&params
      &&Object.keys(params).length===Object.keys(source.params).length&&Object.entries(source.params).every(([k,v])=>params[k]===v)
      &&rule.hash===sha(rule.sql)&&rule.sql.includes(String.fromCharCode(96)+source.table+String.fromCharCode(96));
  });
}

/** Server-created finite context allocations. No brand-specific exceptions or automatic renewal. */
function hybridContextAuthorized(s:InventoryValidationState):boolean {
  const c=s.hybridContext;
  return !!c&&/^[a-zA-Z0-9_-]{1,80}$/.test(c.approval)&&c.year===2026
    &&[c.brand,c.className].every(v=>typeof v==='string'&&v.length>0&&v.length<=120)
    &&Array.isArray(s.allowedTables)&&Array.isArray(s.rules);
}

/** One external ledger and exclusive file lock cover concurrent routes, HMR and Node processes. No reset or refund API. */
export function createInventoryValidationLedger(file:string) {
  const checked=(s:InventoryValidationState)=>{
    const hybrid=Array.isArray(s.rules)&&Array.isArray(s.allowedTables)&&(hybridRevalidationAuthorized(s)||hybridContextAuthorized(s));
    if(!s.runId||!Number.isSafeInteger(s.estimatedLimit)||!Number.isSafeInteger(s.billedLimit)||!(s.estimatedLimit>0&&s.estimatedLimit<=(hybrid?5_000_000_000:2_000_000_000))||!(s.billedLimit>0&&s.billedLimit<=(hybrid?5_000_000_000:2_500_000_000))||!Array.isArray(s.tickets)||!Array.isArray(s.rules))throw new InventoryValidationBudgetError('Control acumulado inválido; no se ejecutó la lectura.');
    if(queryPool(s)&&s.tickets.some(t=>t.billedBytes!==undefined&&(!Number.isSafeInteger(t.billedBytes)||t.billedBytes<0||t.billedBytes>t.maximum)))throw new InventoryValidationBudgetError('Consumo efectivo incompatible con su reserva.','budget');
    const n=total(s);if(n.estimated>s.estimatedLimit||n.billed>s.billedLimit)throw new InventoryValidationBudgetError('El registro de reservas excede los límites autorizados.','budget');return s;
  };
  checked(JSON.parse(readFileSync(file,'utf8')) as InventoryValidationState);
  async function transaction<T>(change:(s:InventoryValidationState)=>T):Promise<T>{
    const deadline=Date.now()+15_000;let lock;
    while(!lock){try{lock=await fs.open(file+'.lock','wx');}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST'||Date.now()>deadline)throw new InventoryValidationBudgetError('No se pudo reservar el presupuesto acumulado; lectura detenida.');await new Promise(resolve=>setTimeout(resolve,15));}}
    try{
      const state=checked(JSON.parse(await fs.readFile(file,'utf8')) as InventoryValidationState),result=change(state);checked(state);
      const pending=file+'.'+process.pid+'.'+randomUUID()+'.tmp';await fs.writeFile(pending,JSON.stringify(state));
      // Windows readers/antivirus can briefly deny replacement. Keep the ledger lock,
      // reserve/change once, and retry only the local atomic rename, never SQL.
      const retryReplacement=process.platform==='win32'&&(hybridRevalidationAuthorized(state)||hybridContextAuthorized(state));
      for(let attempt=0;;attempt++){
        try{await fs.rename(pending,file);break;}
        catch(error){
          const code=(error as NodeJS.ErrnoException).code;
          if(!retryReplacement||!['EPERM','EACCES','EBUSY'].includes(code??'')||attempt>=7)throw error;
          await new Promise(resolve=>setTimeout(resolve,Math.min(25*2**attempt,400)));
        }
      }
      return result;
    }finally{await lock.close();await fs.unlink(file+'.lock');}
  }
  const available=(s:InventoryValidationState)=>{if(s.closed||s.halted)throw new InventoryValidationBudgetError(s.halted??'La prueba controlada está cerrada.');};
  return {transaction,
    async validate(options:Options){return transaction(s=>{available(s);const rule=s.rules.find(r=>r.hash===sha(options.query)
      &&(!hybridContextAuthorized(s)||JSON.stringify(r.parameters)===JSON.stringify(options.params??{})));
      if(!rule||rule.sql!==options.query||!/^(?:\s|--[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/)*(SELECT|WITH)\b/i.test(options.query.replace(/\r\n?/g,'\n'))||options.useLegacySql===true||['destination','destinationTable','writeDisposition','createDisposition','connectionProperties'].some(k=>options[k]!==undefined))throw new InventoryValidationBudgetError('SQL u operación fuera del plan de lectura autorizado.','context');
      const maximum=Number(options.maximumBytesBilled);if(!Number.isSafeInteger(maximum)||maximum<=0||maximum>rule.maximumBytesBilled)throw new InventoryValidationBudgetError('Límite individual ausente o superior al autorizado.','budget');
      const p=options.params??{};
      if(rule.scope==='tbx'&&(!rule.parameters||Object.keys(p).length!==Object.keys(rule.parameters).length||Object.entries(rule.parameters).some(([k,v])=>p[k]!==v)))throw new InventoryValidationBudgetError('Los parámetros TBX no corresponden al contexto autorizado.','context');
      if(rule.scope==='context'&&(p.brand!=='CATERPILLAR'||p.className!=='CALZADO'||p.year!==undefined&&!rule.years?.includes(Number(p.year))))throw new InventoryValidationBudgetError('La lectura no corresponde a CATERPILLAR/CALZADO y sus períodos autorizados.','context');
      // Values used for Google/corporate identity are never stored in the ledger.
      const params=Object.fromEntries(Object.entries(p).filter(([k])=>k!=='email'));
      const fingerprint=sha([options.query,params,options.location,options.useQueryCache??null]);
      s.audit.push({event:'validate-sql',at:Date.now(),endpoint:rule.endpoint,fingerprint,params});return {rule,maximum,fingerprint};
    });},
    cached(fingerprint:string,verifiedTables:ReadonlySet<string>=new Set()){return transaction(s=>{available(s);const value=s.estimates[fingerprint],endpoint=s.tickets.find(t=>t.fingerprint===fingerprint)?.endpoint;
      const maxAge=s.rules.find(r=>r.endpoint===endpoint)?.estimateMaxAgeMs??30_000;
      // An old TBX estimate is reusable only after this client verified identical table revisions.
      const unchangedTbx=endpoint?.startsWith('tbx:')&&value?.tables.length>0&&value.tables.every(table=>verifiedTables.has(table));
      return value&&value.epoch===s.epoch&&(Date.now()-value.at<Math.min(maxAge,1_800_000)||unchangedTbx)?value:null;});},
    completed(fingerprint:string){return transaction(s=>{available(s);const ticket=s.tickets.find(t=>t.fingerprint===fingerprint&&t.phase==='done'&&t.endpoint.startsWith('tbx:')&&(!hybridRevalidationAuthorized(s)||(t.epoch??0)===s.epoch));return ticket?.jobId?{id:ticket.id,jobId:ticket.jobId}:null;});},
    reserveDry(fingerprint:string,rule:Rule,maximum:number){return transaction(s=>{available(s);const n=total(s);
      if(rule.maximumExecutions&&s.tickets.some(t=>t.fingerprint===fingerprint&&t.phase==='estimating'))throw new InventoryValidationBudgetError('Ya existe una estimación concurrente para esta consulta.');
      if(n.estimated+maximum>s.estimatedLimit)throw new InventoryValidationBudgetError('No hay reserva acumulada suficiente para estimar esta lectura.','budget');
      const ticket:Ticket={id:randomUUID(),fingerprint,epoch:s.epoch,endpoint:rule.endpoint,phase:'estimating',estimate:maximum,maximum:0};s.tickets.push(ticket);
      s.audit.push({event:'reserve-dry',at:Date.now(),id:ticket.id,endpoint:rule.endpoint,reservedEstimated:maximum,...total(s)});return ticket.id;
    });},
    finishDry(id:string,value:Estimate){return transaction(s=>{const ticket=s.tickets.find(t=>t.id===id)!;
      if(!Number.isSafeInteger(value.bytes)||value.bytes<0||value.bytes>ticket.estimate||value.tables.some(t=>!s.allowedTables.includes(t))){s.halted='Estimación o tablas incompatibles con el presupuesto autorizado.';ticket.phase='failed';s.audit.push({event:'dry-rejected',at:Date.now(),id,estimate:value.bytes,tables:value.tables,jobId:value.jobId});return false;}
      ticket.estimate=value.bytes;ticket.phase='estimated';s.estimates[ticket.fingerprint]={...value,epoch:s.epoch};
      s.audit.push({event:'dry-run',at:Date.now(),id,endpoint:ticket.endpoint,jobId:value.jobId,estimatedBytes:value.bytes,tables:value.tables,elapsedMs:value.elapsedMs,...total(s)});return true;
    });},
    reserveExecution(fingerprint:string,value:Estimate,maximum:number,endpoint:string){return transaction(s=>{available(s);const rule=s.rules.find(r=>r.endpoint===endpoint);
      const hybrid=hybridRevalidationAuthorized(s);
      if((hybrid||queryPool(s))&&s.tickets.some(t=>t.endpoint===endpoint&&t.phase==='running'))throw new InventoryValidationBudgetError('Ya existe una lectura concurrente de esta fuente; no se duplica la consulta.','budget');
      if(rule?.maximumExecutions&&s.tickets.filter(t=>t.endpoint===endpoint&&t.maximum>0&&(!hybrid||(t.epoch??0)===s.epoch)).length>=rule.maximumExecutions)throw new InventoryValidationBudgetError('La consulta ya utilizó su ejecución autorizada; se requiere reutilizar la caché.','budget');
      let ticket=s.tickets.find(t=>t.fingerprint===fingerprint&&t.phase==='estimated');
      if(!ticket){if(total(s).estimated+value.bytes>s.estimatedLimit)throw new InventoryValidationBudgetError('La ejecución excedería el presupuesto estimado acumulado.','budget');ticket={id:randomUUID(),fingerprint,epoch:s.epoch,endpoint,phase:'estimated',estimate:value.bytes,maximum:0};s.tickets.push(ticket);}
      if(total(s).billed+maximum>s.billedLimit)throw new InventoryValidationBudgetError('La ejecución excedería la suma máxima reservada para facturación.','budget');
      ticket.epoch=s.epoch;ticket.maximum=maximum;ticket.phase='running';s.audit.push({event:'reserve-execution',at:Date.now(),id:ticket.id,endpoint,estimatedBytes:value.bytes,maximumBytesBilled:maximum,...total(s)});return ticket.id;
    });},
    async capture(id:string,jobId:string,rows:unknown){
      const settings=await transaction(s=>{const ticket=s.tickets.find(t=>t.id===id);return s.captureDirectory&&ticket?.endpoint.startsWith('tbx:')?{directory:s.captureDirectory,endpoint:ticket.endpoint}:null;});
      if(!settings)return;
      await fs.mkdir(settings.directory,{recursive:true});
      const file=path.join(settings.directory,(settings.endpoint+'-'+jobId).replace(/[^a-zA-Z0-9_-]/g,'_')+'.json');
      const content=JSON.stringify({jobId,endpoint:settings.endpoint,rows});await fs.writeFile(file,content);
      await transaction(s=>{s.audit.push({event:'original-result-captured',at:Date.now(),id,jobId,file,sha256:sha(content)});});
    },
    async capturedResult(id:string,jobId:string){
      const proof=await transaction(s=>{
        const ticket=s.tickets.find(t=>t.id===id&&t.jobId===jobId&&t.phase==='done');
        const record=[...s.audit].reverse().find(a=>a.event==='original-result-captured'&&a.id===id&&a.jobId===jobId&&typeof a.sha256==='string');
        const complete=[...s.audit].reverse().find(a=>a.event==='query-complete'&&a.id===id&&a.jobId===jobId);
        return ticket&&record&&complete?{record,complete}:null;
      });
      if(!proof)return null;
      const content=await fs.readFile(String(proof.record.file),'utf8');
      if(sha(content)!==proof.record.sha256)throw new InventoryValidationBudgetError('La respuesta TBX guardada cambió; no se ejecuta otra consulta.');
      const result=JSON.parse(content) as {jobId:string;rows:unknown[]};
      if(result.jobId!==jobId||!Array.isArray(result.rows))throw new InventoryValidationBudgetError('Respuesta TBX guardada incompatible.');
      return {rows:result.rows,metadata:{status:{state:'DONE'},statistics:{totalBytesProcessed:proof.complete.processedBytes,query:{totalBytesBilled:proof.complete.billedBytes,cacheHit:proof.complete.cacheHit}}}};
    },
    note(event:Record<string,unknown>){return transaction(s=>{s.audit.push({at:Date.now(),...event});});},
    fail(id:string|undefined,code:unknown){return transaction(s=>{if(!hybridContextAuthorized(s))s.halted='La prueba se detuvo por un error de lectura; no se autorizan nuevos trabajos.';const t=s.tickets.find(t=>t.id===id);if(t)t.phase='failed';s.audit.push({event:'query-error',at:Date.now(),id,code:typeof code==='number'?code:'read-error'});});},
    metadata(table:string,version:string){return transaction(s=>{available(s);if(!s.allowedTables.includes(table))throw new InventoryValidationBudgetError('Metadatos de una tabla fuera del alcance autorizado.','context');
      if(s.versions[table]&&s.versions[table]!==version){
        if(hybridRevalidationAuthorized(s)||hybridContextAuthorized(s))s.audit.push({event:'hybrid-source-revalidation',at:Date.now(),table,previous:s.versions[table],version});
        else s.halted='Cambió una revisión de las fuentes durante la prueba; se detienen nuevas lecturas.';
        s.epoch++;
      }
      s.versions[table]=version;s.audit.push({event:'table-metadata',at:Date.now(),table,version});return !s.halted;
    });},
    allowedTable(table:string){return transaction(s=>{available(s);if(!s.allowedTables.includes(table))throw new InventoryValidationBudgetError('Tabla fuera del alcance autorizado.','context');});},
    complete(id:string,jobId:string,metadata:Record<string,unknown>){return transaction(s=>{const t=s.tickets.find(t=>t.id===id)!;t.phase='done';t.jobId=jobId;
      const stats=metadata.statistics as {creationTime?:string;startTime?:string;endTime?:string;totalBytesProcessed?:string;query?:{totalBytesProcessed?:string;totalBytesBilled?:string;cacheHit?:boolean}}|undefined;
      if(queryPool(s)){
        const billed=stats?.query?.totalBytesBilled,actual=billed!==undefined&&billed!==null&&billed!==''?Number(billed):NaN;
        if(!Number.isSafeInteger(actual)||actual<0||actual>t.maximum)throw new InventoryValidationBudgetError('No se pudo verificar el consumo facturado; se conserva la reserva.','budget');
        t.billedBytes=actual;
      }
      s.audit.push({event:'query-complete',at:Date.now(),id,endpoint:t.endpoint,jobId,estimatedBytes:t.estimate,maximumBytesBilled:t.maximum,
        processedBytes:stats?.query?.totalBytesProcessed??stats?.totalBytesProcessed??null,billedBytes:stats?.query?.totalBytesBilled??null,cacheHit:stats?.query?.cacheHit??false,
        creationTime:stats?.creationTime??null,startTime:stats?.startTime??null,endTime:stats?.endTime??null,...total(s)});
    });},
  };
}

/** Opt-in transport guard only. The normal client and all financial readers remain unchanged. */
export function inventoryValidationClient(client:BigQuery,file=process.env.INVENTORY_VALIDATION_BUDGET_FILE):BigQuery {
  if(!file)return client;
  const ledger=createInventoryValidationLedger(file),rawCreate=client.createQueryJob.bind(client),verifiedTables=new Set<string>();
  const options=(input:unknown):Options=>{if(!input||typeof input!=='object'||typeof(input as Options).query!=='string')throw new InventoryValidationBudgetError('La prueba requiere SQL y límite individual explícitos.');return structuredClone(input) as Options;};
  const tableName=(r:{projectId?:string;datasetId?:string;tableId?:string})=>[r.projectId,r.datasetId,r.tableId?.replace(/@\d+$/,'')].join('.');
  async function estimate(input:Options){
    const proof=await ledger.validate(input),held=await ledger.cached(proof.fingerprint,verifiedTables);
    if(held){await ledger.note({event:'dry-cache',endpoint:proof.rule.endpoint,jobId:held.jobId,estimatedBytes:held.bytes});return {...proof,value:held};}
    const id=await ledger.reserveDry(proof.fingerprint,proof.rule,proof.maximum);
    try{
      const started=performance.now();const [job]=await rawCreate({...input,dryRun:true,useQueryCache:false} as Query),m=job.metadata;
      const q=m.statistics?.query;
      if(q?.statementType!=='SELECT')throw new InventoryValidationBudgetError('El dry run no confirmó una sentencia SELECT.');
      const value:Estimate={bytes:Number(m.statistics?.totalBytesProcessed??q.totalBytesProcessed),metadata:{statistics:{totalBytesProcessed:m.statistics?.totalBytesProcessed,
        query:{statementType:q.statementType,totalBytesProcessed:q.totalBytesProcessed,referencedTables:q.referencedTables,cacheHit:q.cacheHit}},jobReference:m.jobReference,status:{state:m.status?.state}},
        jobId:job.id??m.jobReference?.jobId??'dry-run-without-job-id',tables:(q.referencedTables??[]).map(tableName),at:Date.now(),epoch:0,elapsedMs:performance.now()-started};
      if(!await ledger.finishDry(id,value))throw new InventoryValidationBudgetError('El plan superó un límite o cambió de universo; no se ejecutó la consulta.');return {...proof,value};
    }catch(e){await ledger.fail(id,(e as {code?:unknown}).code);throw e;}
  }
  function wrapJob(job:Job,id:string){let completed:Record<string,unknown>|null=null;
    const finish=async()=>{if(!completed){const [m]=await job.getMetadata();if(m.status?.state==='DONE'){completed=m;await ledger.complete(id,job.id!,m);}}return completed;};
    return new Proxy(job,{get(target,property){
      if(property==='getQueryResults')return async(...args:unknown[])=>{try{const result=await Reflect.apply(target.getQueryResults,target,args);await finish();await ledger.capture(id,job.id!,result[0]);await ledger.note({event:'result-page',id,jobId:job.id,rows:Array.isArray(result[0])?result[0].length:null});return result;}catch(e){await ledger.fail(id,(e as {code?:unknown}).code);throw e;}};
      if(property==='getMetadata')return async()=>{const m=await finish();return m?[m]:target.getMetadata();};
      if(property==='id'||property==='metadata')return Reflect.get(target,property);
      throw new InventoryValidationBudgetError('Método de job fuera del flujo de lectura autorizado.');
    }});
  }
  async function create(input:unknown){const original=options(input),p=await estimate(original);
    if(original.dryRun)return [{id:p.value.jobId,metadata:p.value.metadata,getMetadata:async()=>[p.value.metadata]}];
    // Resume the result of this run's completed TBX job without creating another SQL job.
    const completed=p.rule.scope==='tbx'?await ledger.completed(p.fingerprint):null;
    const captured=completed&&p.value.tables.every(table=>verifiedTables.has(table))?await ledger.capturedResult(completed.id,completed.jobId):null;
    if(completed&&captured)return [{id:completed.jobId,metadata:captured.metadata,getMetadata:async()=>[captured.metadata],getQueryResults:async()=>{
      await ledger.note({event:'captured-result-reused',id:completed.id,jobId:completed.jobId,endpoint:p.rule.endpoint,rows:captured.rows.length,newSqlJobs:0});return [captured.rows];
    }}];
    if(completed&&typeof client.job==='function'){
      const job=client.job(completed.jobId,{location:String(original.location??'us-east4')}),[metadata]=await job.getMetadata();
      const query=metadata.configuration?.query,params=Object.fromEntries((query?.queryParameters??[]).map((parameter:{name?:string;parameterValue?:{value?:unknown}})=>[parameter.name,parameter.parameterValue?.value]));
      if(metadata.status?.state!=='DONE'||metadata.status.errorResult||query?.query!==original.query||Object.keys(params).length!==Object.keys(original.params??{}).length||Object.entries(original.params??{}).some(([k,v])=>String(params[k])!==String(v)))throw new InventoryValidationBudgetError('El resultado anterior no corresponde al SQL y contexto autorizados.');
      return [{id:job.id,metadata,getMetadata:async()=>[metadata],getQueryResults:async()=>{
        const result=await job.getQueryResults();await ledger.capture(completed.id,completed.jobId,result[0]);await ledger.note({event:'completed-job-result-reused',id:completed.id,jobId:completed.jobId,endpoint:p.rule.endpoint,rows:result[0].length,newSqlJobs:0});return result;
      }}];
    }
    // Lower the original cap only; reserve the chargeable minimum and full estimate before submitting the job.
    const quantum=1_048_576,maximum=Math.min(p.maximum,Math.max(Math.ceil(p.value.bytes/quantum)*quantum,10*quantum*Math.max(1,p.value.tables.length)));
    const id=await ledger.reserveExecution(p.fingerprint,p.value,maximum,p.rule.endpoint);
    try{const [job,response]=await rawCreate({...original,maximumBytesBilled:String(maximum)} as Query);await ledger.note({event:'query-submitted',id,endpoint:p.rule.endpoint,jobId:job.id});return [wrapJob(job,id),response];}
    catch(e){await ledger.fail(id,(e as {code?:unknown}).code);throw e;}
  }
  return new Proxy(client,{get(target,property){
    if(property==='createQueryJob')return create;
    if(property==='query')return async(input:unknown)=>{const [job]=await create(input);const [rows]=await(job as Job).getQueryResults();return [rows];};
    if(property==='dataset')return (dataset:string,settings?:{projectId?:string})=>{
      const raw=target.dataset(dataset,settings);return new Proxy(raw,{get(d,k){
        if(k!=='table')throw new InventoryValidationBudgetError('Solo se permiten metadatos de tablas explícitas.');
        return (name:string)=>{const full=[settings?.projectId??target.projectId,dataset,name].join('.'),table=d.table(name);return {getMetadata:async()=>{
          await ledger.allowedTable(full);const result=await table.getMetadata(),m=result[0];
          const version=sha([m.lastModifiedTime,m.etag,m.numRows,m.streamingBuffer]),previous=await ledger.transaction(s=>s.versions[full]);
          if(!await ledger.metadata(full,version))throw new InventoryValidationBudgetError('Cambió una fuente durante la prueba.');
          if(previous===version)verifiedTables.add(full);else verifiedTables.delete(full);return result;
        }};};
      }});
    };
    throw new InventoryValidationBudgetError('La prueba solo autoriza consultas SELECT y metadatos de sus tablas.');
  }});
}


/** Separate, independently capped ledgers; unknown SQL never reaches the unguarded SDK. */
export function inventoryValidationSplitClient(client:BigQuery,file=process.env.INVENTORY_VALIDATION_BUDGET_FILE,tbxFile=process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE):BigQuery {
  if(!file&&!tbxFile)return client;
  if(!file||file===tbxFile)throw new InventoryValidationBudgetError('La validación TBX requiere registros presupuestarios independientes.');
  const parent=JSON.parse(readFileSync(file,'utf8')) as InventoryValidationState&{delegations?:Array<{file:string;ticketId:string}>};
  createInventoryValidationLedger(file);
  const delegated=parent.delegations??[];
  if(!tbxFile&&!delegated.length)return inventoryValidationClient(client,file);
  const files=delegated.length?delegated.map(d=>d.file):[file];
  const selectedFiles=[...files,...(tbxFile?[tbxFile]:[])];
  if(new Set(selectedFiles).size!==selectedFiles.length)throw new InventoryValidationBudgetError('Los registros de dependencia deben ser independientes.');
  for(const entry of delegated){
    const state=JSON.parse(readFileSync(entry.file,'utf8')) as InventoryValidationState,ticket=parent.tickets.find(t=>t.id===entry.ticketId);
    if(!parent.closed||!ticket||ticket.phase!=='running'||!ticket.endpoint.startsWith('delegated:')||state.estimatedLimit>ticket.estimate||state.billedLimit>ticket.maximum)throw new InventoryValidationBudgetError('La dependencia no tiene una reserva válida dentro del presupuesto original.');
  }
  const budgets=selectedFiles.map(file=>({file,state:JSON.parse(readFileSync(file,'utf8')) as InventoryValidationState,client:inventoryValidationClient(client,file)}));
  const fallback=inventoryValidationClient(client,file);
  const select=(input:unknown)=>{
    const matches=input&&typeof input==='object'?budgets.filter(b=>b.state.rules.some(r=>r.hash===sha((input as Options).query))):[];
    if(matches.length>1)throw new InventoryValidationBudgetError('SQL ambiguo entre presupuestos.');return matches[0]?.client??fallback;
  };
  return new Proxy(client,{get(_target,property){
    if(property==='query')return(input:unknown)=>select(input).query(input as Query);
    if(property==='createQueryJob')return(input:unknown)=>select(input).createQueryJob(input as Query);
    if(property==='dataset')return(dataset:string,settings?:{projectId?:string})=>({table:(name:string)=>({getMetadata:()=>{
      const full=[settings?.projectId??client.projectId,dataset,name].join('.'),matches=budgets.filter(b=>b.state.allowedTables.includes(full));
      if(matches.length>1)throw new InventoryValidationBudgetError('Metadatos ambiguos entre presupuestos.');
      return(matches[0]?.client??fallback).dataset(dataset,settings).table(name).getMetadata();
    }})});
    throw new InventoryValidationBudgetError('La prueba solo autoriza consultas SELECT y metadatos de sus tablas.');
  }});
}
