// Test template: copied ONLY into an isolated standalone build by prepare-hybrid-certification.mjs.
import { readFileSync } from 'node:fs';
import { BigQuery } from '@google-cloud/bigquery';
import config from '@/__cert/config.json';
import { createHybridLocalCache } from '@/lib/compartido/hybrid-local-cache';
import { hybridLocalStartup, hybridFrozenMode } from '@/lib/compartido/hybrid-local-mode';
import { createHybridRealPlanService } from '@/lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service';
import { createHybridBigQueryStorageClient } from '@/lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-bigquery';
import { createHybridTrustedOriginalResolver } from '@/lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals';
import { simulatedBigQuerySdk } from '@/tests/fixtures/hybrid-bigquery-sdk-simulator.mjs';

export const runtime = 'nodejs';
const user = { email: 'isolated-certification@forus.cl', personId: 'isolated-certification-only', role: 'ADMINISTRADOR', allowedBrands: [config.context.brand] };
const source = createHybridLocalCache({ root: process.cwd(), context: config.context, manifestPath: config.manifestPath, manifestHash: config.manifestHash,
  metadata: new BigQuery({ projectId: 'forus-analitica-test-datalake', autoRetry: false, maxRetries: 0 }) });
const simulation = simulatedBigQuerySdk();
const original = createHybridTrustedOriginalResolver({ sources: () => source });
const client = createHybridBigQueryStorageClient({ gate: { mode: 'bigquery', realEnabled: () => true }, projectId: 'forus-analitica-test-datalake', client: simulation.sdk });
const endpoints = createHybridRealPlanService({ config: { projectId: 'forus-analitica-test-datalake', maximumBytesBilled: '33554432', readMaximumBytesBilled: '33554432', contexts: [config.context] },
  enabled: () => true, origin: config.origin, original, client, authorize: async () => ({ user, status: 200 }) });
function admitted(request) { return !!process.env.HYBRID_CERT_TOKEN && request.headers.get('x-hybrid-cert-token') === process.env.HYBRID_CERT_TOKEN; }
function cgroup(name) {
  try { return readFileSync('/sys/fs/cgroup/' + name, 'utf8').trim(); } catch { return null; }
}
export async function GET(request) {
  if (!admitted(request)) return Response.json({ error: 'Isolated test token required' }, { status: 404 });
  const url = new URL(request.url), kind = url.searchParams.get('kind');
  if (kind === 'bootstrap') return Response.json({ context: config.context, user });
  if (kind === 'metrics') return Response.json({ pid: process.pid, memory: process.memoryUsage(), maxRssKiB: process.resourceUsage().maxRSS,
    cgroup: { current: cgroup('memory.current'), peak: cgroup('memory.peak'), max: cgroup('memory.max'), events: cgroup('memory.events'), swapMax: cgroup('memory.swap.max') },
    nodeEnv: process.env.NODE_ENV, frozenEnabled: hybridFrozenMode(), localEnabled: hybridLocalStartup() !== null,
    rows: Object.values(simulation.local.state).reduce((sum, rows) => sum + rows.length, 0), counters: source.counters,
    simulatedStorage: true, sdkCalls: simulation.calls.length });
  if (kind === 'financial') {
    const resource = url.searchParams.get('resource'); url.searchParams.delete('resource'); url.searchParams.delete('kind');
    try { return Response.json(await source.read(resource, url.searchParams, user), { headers: { 'X-Inventory-New-Financial-Jobs': '0' } }); }
    catch { return Response.json({ error: 'Captured financial input is unavailable or incompatible' }, { status: 412 }); }
  }
  return endpoints.GET(request);
}
export async function POST(request) {
  if (!admitted(request)) return Response.json({ error: 'Isolated test token required' }, { status: 404 });
  return endpoints.POST(request);
}
