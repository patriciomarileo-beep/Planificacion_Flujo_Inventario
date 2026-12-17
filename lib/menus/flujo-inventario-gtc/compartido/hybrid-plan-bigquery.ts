import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from '../../../compartido/bigquery-auth';
import { assertHybridExecution } from './hybrid-plan-execution';
import { HYBRID_SAVE_LIMITS, saveAssert } from './hybrid-plan-save-transport';
import type { HybridExecutionGate } from './hybrid-plan-execution';
import type { HybridPlanStorageClient } from './hybrid-plan-storage-backend';

/** Translate the internal transaction contract to the actual SDK, without submitting until called. */
export function createHybridBigQueryStorageClient(options: {
  gate: HybridExecutionGate; projectId: string;
  client?: Pick<BigQuery, 'createJob' | 'createQueryJob' | 'job'>;
}): HybridPlanStorageClient {
  let sdk = options.client;
  const client = () => {
    assertHybridExecution(options.gate, 'bigquery');
    return sdk ??= new BigQuery({ ...bigQueryOptions(), projectId: options.projectId, location: 'us-east4', retryOptions: { autoRetry: false, maxRetries: 0 } });
  };
  const wrap = (job: ReturnType<BigQuery['job']>): ReturnType<HybridPlanStorageClient['job']> => ({
    async getMetadata() {
      assertHybridExecution(options.gate, 'bigquery');
      const [metadata] = await job.getMetadata();
      // REST labels live in configuration. Keep the already validated internal storage contract.
      return [{ ...metadata, labels: metadata.configuration?.labels } as Awaited<ReturnType<ReturnType<HybridPlanStorageClient['job']>['getMetadata']>>[0]];
    },
    async getQueryResults(request) {
      assertHybridExecution(options.gate, 'bigquery');
      const [rows, next] = await job.getQueryResults({ ...request, autoPaginate: false, timeoutMs: 10000 });
      return [rows, next ? { pageToken: next.pageToken } : null];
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
      const [created] = await api.createJob(request);
      return [wrap(created)];
    },
    async createQueryJob(query) {
      const [created] = await client().createQueryJob({ ...query, types: { brand: 'STRING', className: 'STRING', year: 'INT64', rowLimit: 'INT64' } });
      return [wrap(created)];
    },
    job(id, settings) { return wrap(client().job(id, settings)); },
  };
}
