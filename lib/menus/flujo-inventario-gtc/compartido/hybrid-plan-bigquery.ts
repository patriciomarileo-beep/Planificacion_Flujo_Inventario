import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from '../../../compartido/bigquery-auth';
import { assertHybridExecution } from './hybrid-plan-execution';
import { HYBRID_SAVE_LIMITS, saveAssert } from './hybrid-plan-save-transport';
import type { HybridExecutionGate } from './hybrid-plan-execution';
import type { HybridPlanStorageClient } from './hybrid-plan-storage-backend';

const SAVE_FIELDS='jobReference,configuration(labels,query(query)),status,statistics(creationTime,startTime,endTime)';

/** Translate the internal transaction contract to the actual SDK, without submitting until called. */
export function createHybridBigQueryStorageClient(options: {
  gate: HybridExecutionGate; projectId: string;
  client?: Pick<BigQuery, 'createJob' | 'createQueryJob' | 'job'>;
}): HybridPlanStorageClient {
  let sdk = options.client;
  const client = () => {
    assertHybridExecution(options.gate, 'bigquery');
    if(!sdk){
      const api=new BigQuery({ ...bigQueryOptions(), projectId: options.projectId, location: 'us-east4', retryOptions: { autoRetry: false, maxRetries: 0 } });
      // jobs.insert otherwise echoes the entire compressed plan in queryParameters.
      api.interceptors.push({request(req){
        if(req.method==='POST'&&req.json?.jobReference?.jobId?.startsWith('hybrid_save_'))req.qs={...req.qs,fields:SAVE_FIELDS};
        return req as Parameters<typeof api.request>[0];
      }});
      sdk=api;
    }
    return sdk;
  };
  const wrap = (job: ReturnType<BigQuery['job']>,created=false): ReturnType<HybridPlanStorageClient['job']> => ({
    canWait:!!job.id?.startsWith('hybrid_save_'),
    async getMetadata() {
      assertHybridExecution(options.gate, 'bigquery');
      // Poll the existing job without downloading the archive/query parameters again.
      let metadata = created && job.metadata?.status?.state && job.metadata?.configuration?.query?.query
        ? job.metadata : (await job.getMetadata({ fields:SAVE_FIELDS }))[0];
      created=false;
      const stats=metadata.statistics;
      if(stats?.startTime&&stats.endTime&&stats.creationTime)console.info('[V2 Hibrido] BigQuery',JSON.stringify({
        event:'hybrid-save-job-timing',queueMs:Number(stats.startTime)-Number(stats.creationTime),executionMs:Number(stats.endTime)-Number(stats.startTime)}));
      if(metadata.status?.state==='DONE'&&!metadata.configuration?.labels?.hybrid_receipt&&!metadata.configuration?.labels?.hybrid_receipt_tail){
        [metadata]=await job.getMetadata({ fields:'jobReference,configuration(labels,query(query,queryParameters)),status' });
      }
      // REST labels live in configuration. Keep the already validated internal storage contract.
      return [{ ...metadata, labels: metadata.configuration?.labels } as Awaited<ReturnType<ReturnType<HybridPlanStorageClient['job']>['getMetadata']>>[0]];
    },
    async getQueryResults(request) {
      assertHybridExecution(options.gate, 'bigquery');
      const [rows, next, result] = await job.getQueryResults({ ...request, autoPaginate: false, ...(job.id?.startsWith('hybrid_save_')?{}:{timeoutMs:10000}) });
      return [rows, next ? { pageToken: next.pageToken } : null, result?.errors?.length ? undefined : result?.jobComplete];
    },
  });
  return {
    kind: 'bigquery',
    async createJob(job) {
      const api = client();
      saveAssert(job.jobReference.projectId === options.projectId && job.jobReference.location === 'us-east4', 400, 'storage-project', 'Proyecto o ubicación no autorizados.');
      const request = { jobId: job.jobReference.jobId, location: job.jobReference.location,
        configuration: { ...job.configuration, labels: job.labels } };
      saveAssert(Buffer.byteLength(JSON.stringify(request)) <= HYBRID_SAVE_LIMITS.jobBytes, 413, 'bigquery-size', 'La solicitud supera el límite existente.');
      // BigQuery.createJob overwrites jobReference: explicit jobId is essential for durable idempotency.
      const start=performance.now();
      const [created] = await api.createJob(request);
      console.info('[V2 Hibrido] BigQuery',JSON.stringify({event:'hybrid-save-insert-timing',insertMs:Math.round(performance.now()-start)}));
      return [wrap(created,true)];
    },
    async createQueryJob(query) {
      const [created] = await client().createQueryJob({ ...query, types: { brand: 'STRING', className: 'STRING', year: 'INT64', rowLimit: 'INT64' } });
      return [wrap(created)];
    },
    job(id, settings) { return wrap(client().job(id, settings)); },
  };
}
