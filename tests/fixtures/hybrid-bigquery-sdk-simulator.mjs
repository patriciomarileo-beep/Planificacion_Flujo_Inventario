// Test-only SDK boundary. Every row is kept in memory; no BigQuery or network client is used.
import { localBackend } from '../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save.fixtures.mjs';

export function simulatedBigQuerySdk(initial) {
  const local = localBackend(initial), jobs = new Map(), calls = [];
  const handle = (id, rowSet, metadata) => ({
    async getMetadata() {
      if (!metadata) throw Object.assign(Error('Simulated missing job'), { code: 404 });
      return [metadata];
    },
    async getQueryResults(options) {
      calls.push({ phase: 'results', maxResults: options.maxResults, autoPaginate: options.autoPaginate });
      const start = Number(options.pageToken ?? 0), rows = rowSet.slice(start, start + options.maxResults);
      return [rows, start + rows.length < rowSet.length ? { pageToken: String(start + rows.length) } : null];
    },
  });
  const sdk = {
    async createJob(request) {
      calls.push({ phase: 'submit', id: request.jobId, maximumBytesBilled: request.configuration.query.maximumBytesBilled });
      const job = { jobReference: { projectId: 'forus-analitica-test-datalake', location: request.location, jobId: request.jobId },
        configuration: { query: request.configuration.query }, labels: request.configuration.labels };
      const fingerprint = job.labels.hybrid_digest + job.labels.hybrid_digest_tail;
      const receipt = await local.backend.submit(job, fingerprint);
      const metadata = { jobReference: job.jobReference, configuration: request.configuration, status: { state: 'DONE' } };
      const value = handle(request.jobId, [{ ...receipt, counts: JSON.stringify(receipt.counts), hashes: JSON.stringify(receipt.hashes) }], metadata);
      jobs.set(request.jobId, value); return [value];
    },
    async createQueryJob(query) {
      calls.push({ phase: 'read', maximumBytesBilled: query.maximumBytesBilled });
      const rows = []; for await (const row of await local.backend.snapshot(query)) rows.push(row);
      return [handle('simulated-read', rows, {})];
    },
    job(id) { calls.push({ phase: 'lookup', id }); return jobs.get(id) ?? handle(id, [], null); },
  };
  return { sdk, local, calls };
}
