import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from './bigquery-auth';
import { createHybridLocalCache, HybridLocalCacheError } from './hybrid-local-cache';
import { hybridLocalStartup, hybridFrozenMode } from './hybrid-local-mode';

const state = globalThis as typeof globalThis & { __hybridLocalMerrellCacheV2?: Map<string, ReturnType<typeof createHybridLocalCache>> };
export function hybridLocalCacheService() {
  const startup = hybridLocalStartup();
  if (!startup) throw new HybridLocalCacheError('La precarga local no está habilitada.');
  // Only the local launch configuration selects the test context. Readers and the engine remain generic.
  const prefix = startup.kind === 'rockford-preparation' ? 'HYBRID_LOCAL_ROCKFORD' : 'HYBRID_LOCAL_MERRELL';
  const manifestPath = process.env[prefix + '_MANIFEST'] ?? '';
  const manifestHash = process.env[prefix + '_MANIFEST_SHA256'] ?? '';
  const frozen = startup.kind === 'merrell' && hybridFrozenMode();
  const key = JSON.stringify([startup.context, frozen, process.cwd(), manifestPath, manifestHash, process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT]);
  const entries = state.__hybridLocalMerrellCacheV2 ??= new Map();
  let service = entries.get(key);
  if (!service) {
    // The cache receives only the metadata interface. Its financial jobs are served from verified originals.
    const client = frozen ? undefined : new BigQuery({ ...bigQueryOptions(), autoRetry: false, maxRetries: 0 });
    service = createHybridLocalCache({ root: process.cwd(), context: startup.context, manifestPath, manifestHash, frozen, metadata: client });
    entries.set(key, service);
    if (entries.size > 2) entries.delete(entries.keys().next().value!);
  }
  return service;
}
export function hybridLocalPublicError(error: unknown) {
  return error instanceof Error && error.name === 'HybridLocalCacheError' ? error.message
    : 'No se pudo verificar la precarga local. No se ejecutaron consultas financieras; revisa la disponibilidad de metadatos.';
}
