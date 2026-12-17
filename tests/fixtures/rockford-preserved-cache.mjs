import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
registerHooks({ resolve(s, c, next) {
  if (s === 'next/server') return next('next/server.js', c);
  if (s.startsWith('@/')) return { url: new URL(s.slice(2) + '.ts', root).href, shortCircuit: true };
  try { return next(s, c); } catch (error) {
    if (s.startsWith('.') && c.parentURL && existsSync(new URL(s + '.ts', c.parentURL))) return { url: new URL(s + '.ts', c.parentURL).href, shortCircuit: true };
    throw error;
  }
} });
export const captureContext = Object.freeze({ brand: 'ROCKFORD', className: 'CALZADO', year: 2026 });
export const captureUser = Object.freeze({ email: 'offline-rockford@forus.cl', personId: 'synthetic-authorized-test-only', role: 'ADMINISTRADOR', allowedBrands: ['ROCKFORD'] });
export const manifestPath = '.cache/hybrid-local-rockford-live/2026-12-16-8b80a42133cb2171/manifest.json';
export const hasCapture = existsSync(new URL(manifestPath, root)) && !!process.env.HYBRID_TEST_CAPTURE_METADATA;
export const sha = value => createHash('sha256').update(value).digest('hex');
export async function preservedRockfordCache() {
  const { BigQuery } = await import('@google-cloud/bigquery');
  let forbidden = 0;
  const deny = () => { forbidden++; throw Error('Real BigQuery financial calls are forbidden in this test.'); };
  BigQuery.prototype.query = deny; BigQuery.prototype.createQueryJob = deny; BigQuery.prototype.createJob = deny;
  const { createHybridLocalCache } = await import('../../lib/compartido/hybrid-local-cache.ts');
  const manifestBytes = readFileSync(new URL(manifestPath, root));
  const manifest = JSON.parse(manifestBytes), captured = JSON.parse(readFileSync(process.env.HYBRID_TEST_CAPTURE_METADATA, 'utf8'));
  const tables = new Map(captured.tables.map(m => [m.table, { ...m, schema: { fields: m.fields } }]));
  const clock = { value: Date.now() }, stats = { metadata: 0 };
  const metadata = { dataset(dataset, options) { return { table(name) { return { getMetadata: async () => {
    stats.metadata++;
    const value = tables.get([options.projectId, dataset, name].join('.'));
    if (!value) throw Error('Metadata outside the preserved capture.');
    return [structuredClone(value)];
  } }; } }; } };
  const source = createHybridLocalCache({ root: fileURLToPath(root), context: captureContext,
    manifestPath, manifestHash: sha(manifestBytes), metadata, now: () => clock.value });
  return { source, clock, stats, tables, manifest, get forbidden() { return forbidden; } };
}
