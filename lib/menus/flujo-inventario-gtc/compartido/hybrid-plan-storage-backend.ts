import { assertHybridExecution } from './hybrid-plan-execution';
import type { HybridExecutionGate, HybridStorageKind } from './hybrid-plan-execution';
import { prepareHybridRecoveryQuery } from './hybrid-plan-recovery';
import { HYBRID_SAVE_TRANSACTION_SQL, HYBRID_PREVIOUS_SAVE_SQL_HASHES } from './hybrid-plan-save-transaction';
import { HYBRID_PLAN_LIMITS } from './hybrid-plan-persistence';
import { saveAssert, saveDigest, HybridSaveError } from './hybrid-plan-save-transport';
import type { HybridRecoveryQuery, HybridStoredPlanRow } from './hybrid-plan-recovery';
import type { HybridSaveJob } from './hybrid-plan-save-transaction';
import type { HybridLocalSaveBackend, HybridSavedJob, HybridPendingJob, HybridSaveReceipt } from './hybrid-plan-save-coordinator';

interface StorageMetadata {
  jobReference?:{projectId?:string;location?:string;jobId?:string};
  labels?:{hybrid_digest?:string;hybrid_digest_tail?:string;hybrid_receipt?:string;hybrid_receipt_tail?:string};
  configuration?:{query?:{query?:string;queryParameters?:Array<{name:string;parameterValue:{value:string}}>}};
  status?:{state?:string;errorResult?:{reason?:string;message?:string}};
}
interface StorageJob {
  canWait?:boolean;
  getMetadata():Promise<[StorageMetadata]>;
  getQueryResults(options:{autoPaginate:false;maxResults:number;pageToken?:string}):Promise<[readonly Record<string,unknown>[],({pageToken?:string}|null)?,boolean?]>;
}
/** SDK-shaped execution boundary. Both adapters must pass the same contract and live execution gate. */
export interface HybridPlanStorageClient {
  readonly kind:HybridStorageKind;
  createJob(job:HybridSaveJob):Promise<[StorageJob]>;
  createQueryJob(query:HybridRecoveryQuery):Promise<[StorageJob]>;
  job(id:string,options:{location:'us-east4'}):StorageJob;
}
function failure(error:unknown):never {
  const e=error&&typeof error==='object'?error as {code?:unknown;message?:unknown;errors?:Array<{reason?:string}>}:{};
  const message=typeof e.message==='string'?e.message:'';
  if(/HYBRID_(?:SAVE_(?:CONFLICT|CONTENT_CONFLICT|INCOMPATIBLE|INCOMPLETE)|LEGACY_PLAN_PROTECTED)|concurrent update|concurrent transaction/i.test(message))
    throw new HybridSaveError(409,'storage-conflict','La planificación vigente cambió o no admite reemplazo seguro. No se confirmó ningún cambio parcial.');
  if(e.code===401)throw new HybridSaveError(401,'storage-authentication','No se pudo autenticar el acceso al almacenamiento.');
  if(e.errors?.some(x=>x.reason==='billingTierLimitExceeded'))throw new HybridSaveError(413,'storage-budget','El procesamiento supera el límite autorizado.');
  if(e.errors?.some(x=>x.reason==='quotaExceeded'||x.reason==='rateLimitExceeded'))throw new HybridSaveError(429,'storage-quota','El servicio alcanzó su cuota de solicitudes. No se reenviará automáticamente.');
  if(e.code===403||e.errors?.some(x=>x.reason==='accessDenied'))throw new HybridSaveError(403,'storage-permission','No hay permisos vigentes para acceder al almacenamiento.');
  if(error&&typeof error==='object'&&'name'in error&&error.name==='HybridSaveError')throw error;
  throw new HybridSaveError(503,'storage-unconfirmed','No se confirmó la operación. Conserva el escenario y consulta el mismo identificador.');
}
const exactKeys=(value:object,keys:string)=>Object.keys(value).sort().join()===keys;
export function createHybridPlanStorageBackend(options:HybridExecutionGate&{projectId:string;maximumBytesBilled:string;readMaximumBytesBilled?:string;client:HybridPlanStorageClient}):HybridLocalSaveBackend {
  const enabled=()=>assertHybridExecution(options,options.client.kind);
  const validateJob=(job:HybridSaveJob,fingerprint:string)=>{saveAssert(exactKeys(job,'configuration,jobReference,labels')&&exactKeys(job.configuration,'query')
    &&exactKeys(job.configuration.query,'maximumBytesBilled,parameterMode,query,queryParameters,useLegacySql,useQueryCache')
    &&job.configuration.query.useLegacySql===false&&job.configuration.query.useQueryCache===false&&job.configuration.query.parameterMode==='NAMED'
    &&job.configuration.query.queryParameters.length===12&&job.configuration.query.queryParameters.map(p=>p.name).sort().join()==='archive,author,brand,className,heads,manifest,rowCount,rows,saveId,savedAt,texts,year'
    &&job.jobReference.projectId===options.projectId&&job.jobReference.location==='us-east4'
    &&/^hybrid_save_[a-f0-9]{64}$/.test(job.jobReference.jobId)&&job.configuration.query.query===HYBRID_SAVE_TRANSACTION_SQL
    &&job.configuration.query.maximumBytesBilled===options.maximumBytesBilled
    &&/^[a-f0-9]{64}$/.test(fingerprint)&&job.labels.hybrid_digest+job.labels.hybrid_digest_tail===fingerprint,
    400,'storage-job','El trabajo no corresponde al contrato coordinado autorizado.');
    if(job.labels.hybrid_receipt!==undefined||job.labels.hybrid_receipt_tail!==undefined){
      const p=Object.fromEntries(job.configuration.query.queryParameters.map(p=>[p.name,p.parameterValue.value]));
      saveAssert((job.labels.hybrid_receipt??'')+(job.labels.hybrid_receipt_tail??'')===saveDigest(JSON.stringify([p.saveId,p.savedAt,p.author,Number(p.rowCount)])),
        400,'storage-job','El recibo esperado no coincide con el trabajo.');
    }
  };
  const metadata=async(job:StorageJob,id:string)=>{
    const [m]=await job.getMetadata();
    const sql=m.configuration?.query?.query;
    saveAssert(m.jobReference?.jobId===id&&m.jobReference.projectId===options.projectId&&m.jobReference.location==='us-east4'
      &&typeof sql==='string'&&(sql===HYBRID_SAVE_TRANSACTION_SQL||HYBRID_PREVIOUS_SAVE_SQL_HASHES.some(hash=>hash===saveDigest(sql))),409,'storage-job','El identificador pertenece a otro trabajo.');
    const fingerprint=(m.labels?.hybrid_digest??'')+(m.labels?.hybrid_digest_tail??'');
    saveAssert(/^[a-f0-9]{64}$/.test(fingerprint),409,'storage-job','Falta la identidad del trabajo coordinado.');
    if(m.status?.errorResult){
      try{failure({message:m.status.errorResult.message,errors:[{reason:m.status.errorResult.reason}]});}
      catch(error){throw Object.assign(error instanceof HybridSaveError&&error.code==='storage-unconfirmed'
        ?new HybridSaveError(409,'storage-job-failed','BigQuery terminó el trabajo con error. Se conserva el escenario aplicado.'):error as object,
        {jobFailed:m.status.state==='DONE'});}
    }
    return {m,fingerprint};
  };
  const completed=async(job:StorageJob,id:string):Promise<HybridSavedJob|HybridPendingJob>=>{
    const {m,fingerprint}=await metadata(job,id);
    const done=m.status?.state==='DONE';
    if(!done&&(!job.canWait||!m.labels?.hybrid_receipt))return {fingerprint,pending:true};
    const [rows,next,complete]=await job.getQueryResults({autoPaginate:false,maxResults:2}).catch(()=>{throw new HybridSaveError(503,'storage-receipt-unconfirmed','Esperando confirmación del mismo trabajo.');});
    if((!done&&complete!==true)||complete===false)return {fingerprint,pending:true};
    saveAssert(rows.length===1&&!next?.pageToken,503,'storage-receipt-unconfirmed','No se pudo confirmar un resultado único.');
    const row=rows[0],counts=typeof row.counts==='string'?JSON.parse(row.counts):row.counts;
    const receipt={id:row.id,updatedAt:row.updatedAt,updatedBy:row.updatedBy,counts} as HybridSaveReceipt;
    saveAssert(typeof receipt.id==='string'&&/^[a-f0-9-]{36}$/i.test(receipt.id)&&typeof receipt.updatedAt==='string'&&Number.isFinite(Date.parse(receipt.updatedAt))
      &&typeof receipt.updatedBy==='string'&&!!receipt.updatedBy.trim()&&receipt.counts?.general===12
      &&['gender','type'].every(key=>{const n=receipt.counts[key as 'type'];return Number.isSafeInteger(n)&&n>0&&n%12===0;}),503,'storage-receipt-unconfirmed','El resultado coordinado está incompleto.');
    const count=Object.values(receipt.counts).reduce((sum,n)=>sum+n,0);
    let matches:boolean;
    if(m.labels?.hybrid_receipt!==undefined||m.labels?.hybrid_receipt_tail!==undefined){
      const expected=(m.labels.hybrid_receipt??'')+(m.labels.hybrid_receipt_tail??'');
      matches=/^[a-f0-9]{64}$/.test(expected)&&expected===saveDigest(JSON.stringify([receipt.id,receipt.updatedAt,receipt.updatedBy,count]));
    }else{
      // Older jobs carry no compact receipt. Verify their original parameters unchanged.
      const p=Object.fromEntries((m.configuration?.query?.queryParameters??[]).map(p=>[p.name,p.parameterValue.value]));
      matches=receipt.id===p.saveId&&receipt.updatedAt===p.savedAt&&receipt.updatedBy===p.author&&count===Number(p.rowCount);
    }
    saveAssert(matches,503,'storage-receipt-unconfirmed',
      'El recibo no coincide con la identidad del trabajo. Conserva el escenario y consulta el mismo identificador.');
    if(typeof row.hashes==='string'){
      try{
        const hashes=JSON.parse(row.hashes);
        if(hashes&&exactKeys(hashes,'gender,general,type')&&Object.values(hashes).every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)))receipt.hashes=hashes;
      }catch{ /* Fall back to an authenticated recovery for receipts without usable heads. */ }
    }
    return {fingerprint,receipt};
  };
  return {kind:options.client.kind,
    async snapshot(query){
      enabled();const expected=prepareHybridRecoveryQuery(query.params,options.readMaximumBytesBilled??options.maximumBytesBilled);
      saveAssert(exactKeys(query,'location,maximumBytesBilled,params,query,useQueryCache')&&exactKeys(query.params,'brand,className,rowLimit,year')
        &&query.params.year===expected.params.year&&query.params.brand===expected.params.brand&&query.params.className===expected.params.className
        &&query.query===expected.query&&query.maximumBytesBilled===(options.readMaximumBytesBilled??options.maximumBytesBilled)&&query.params.rowLimit===expected.params.rowLimit
        &&query.location==='us-east4'&&query.useQueryCache===false,400,'storage-read','La lectura no corresponde al contexto y límite autorizados.');
      try{
        const [job]=await options.client.createQueryJob(query);
        return (async function*(){let pageToken:string|undefined,rows=0,bytes=0;const seen=new Set<string>();
          do{
            let page:readonly Record<string,unknown>[],next:{pageToken?:string}|null|undefined;
            try{[page,next]=await job.getQueryResults({autoPaginate:false,maxResults:128,...(pageToken?{pageToken}:{})});}catch(error){failure(error);}
            for(const value of page!){
              saveAssert(value.oversized!==true,413,'recovery-size','La planificación supera los límites de recuperación.');
              saveAssert(['general','gender','type'].includes(String(value.level))&&typeof value.rowJson==='string',409,'recovery-row','Registro coordinado inválido.');
              bytes+=Buffer.byteLength(value.rowJson as string);rows++;
              saveAssert(rows<=HYBRID_PLAN_LIMITS.rows&&bytes<=HYBRID_PLAN_LIMITS.packageBytes,413,'recovery-size','La planificación supera los límites de recuperación.');
              yield value as unknown as HybridStoredPlanRow;
            }
            pageToken=next!?.pageToken;
            if(pageToken){saveAssert(!seen.has(pageToken),503,'storage-pagination','La lectura no avanzó de manera segura.');seen.add(pageToken);}
          }while(pageToken);
        })();
      }catch(error){failure(error);}
    },
    async lookup(id){enabled();saveAssert(/^hybrid_save_[a-f0-9]{64}$/.test(id),400,'storage-job','Identificador de trabajo inválido.');
      try{return await completed(options.client.job(id,{location:'us-east4'}),id);}
      catch(error){if(error&&typeof error==='object'&&'code'in error&&error.code===404)return null;failure(error);}
    },
    async submit(job,fingerprint){enabled();validateJob(job,fingerprint);
      try{
        // A single submission. A lost response is resolved through lookup; no automatic resubmission.
        let created:StorageJob;
        try{[created]=await options.client.createJob(job);}
        catch(error){
          if(!error||typeof error!=='object'||!('code'in error)||error.code!==409)throw error;
          // Another process may have admitted this same ID after the initial lookup.
          // Verify that existing job; never turn a conflicting fingerprint into success.
          created=options.client.job(job.jobReference.jobId,{location:'us-east4'});
        }
        const result=await completed(created,job.jobReference.jobId);
        saveAssert(result.fingerprint===fingerprint,409,'id-reused','El identificador pertenece a otro contenido.');
        saveAssert(!('pending'in result),409,'save-pending','El guardado sigue en curso. Consulta el mismo identificador.');
        const params=Object.fromEntries(job.configuration.query.queryParameters.map(p=>[p.name,p.parameterValue.value]));
        saveAssert(result.receipt.id===params.saveId&&result.receipt.updatedBy===params.author&&result.receipt.updatedAt===params.savedAt
          &&Object.values(result.receipt.counts).reduce((a,b)=>a+b,0)===Number(params.rowCount),503,'storage-receipt-unconfirmed','El resultado no corresponde al escenario enviado.');
        return result.receipt;
      }catch(error){failure(error);}
    },
  };
}
