import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire, registerHooks } from 'node:module';
import { existsSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { BigQuery: InstalledBigQuery } = require('@google-cloud/bigquery');
const sdkRequire = createRequire(require.resolve('@google-cloud/bigquery'));
const commonRequire = createRequire(sdkRequire.resolve('@google-cloud/common'));
const { util } = sdkRequire('@google-cloud/common');
const { teenyRequest } = commonRequire('teeny-request');
const projectId = 'forus-analitica-test-datalake';
const state = { instances: [] };
class ObservedBigQuery extends InstalledBigQuery {
  constructor(options) {
    super(options);
    state.instances.push({ options, client: this });
    // No ADC/token requests: only the installed SDK's HTTP/retry implementation is exercised.
    this.authClient.authorizeRequest = async request => request;
  }
}
globalThis.__hybridSdkRetryRegression = { BigQuery: ObservedBigQuery };
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) return { url: new URL('../' + specifier.slice(2) + '.ts', import.meta.url).href, shortCircuit: true };
  if (specifier === '@google-cloud/bigquery') return {
    url: 'data:text/javascript,export const BigQuery=globalThis.__hybridSdkRetryRegression.BigQuery;',
    shortCircuit: true,
  };
  try { return next(specifier, context); }
  catch (error) {
    if (specifier.startsWith('.') && context.parentURL && existsSync(new URL(specifier + '.ts', context.parentURL))) {
      return { url: new URL(specifier + '.ts', context.parentURL).href, shortCircuit: true };
    }
    throw error;
  }
} });
const { createTbxReaderServices } = await import('../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/service.ts');
const { createHybridBigQueryStorageClient } = await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-bigquery.ts');

function setup(t, respond = () => ({ status: 503 })) {
  state.instances.length = 0;
  for (const name of ['INVENTORY_VALIDATION_BUDGET_FILE', 'INVENTORY_VALIDATION_HYBRID_BUDGET_FILE',
    'INVENTORY_VALIDATION_TBX_BUDGET_FILE', 'BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT']) {
    const previous = process.env[name];
    delete process.env[name];
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  t.mock.method(globalThis, 'fetch', () => { throw Error('External network is forbidden'); });
  const requests = [];
  t.mock.method(teenyRequest, 'defaults', () => (options, callback) => {
    assert.match(String(options.uri), /^https:\/\/bigquery\.googleapis\.com\//);
    requests.push(options);
    const answer = respond(options);
    setImmediate(() => {
      if (answer.error) callback(answer.error);
      else callback(null, { statusCode: answer.status, headers: {} }, answer.body ?? {
        error: { code: answer.status, message: 'Offline SDK regression', errors: [{ reason: 'backendError' }] },
      });
    });
    return Object.assign(new EventEmitter(), { abort() {} });
  });
  return requests;
}
function assertRetryOptions(options) {
  assert.deepEqual(options.retryOptions, { autoRetry: false, maxRetries: 0 });
  assert.equal(Object.hasOwn(options, 'autoRetry'), false);
  assert.equal(Object.hasOwn(options, 'maxRetries'), false);
}
const gate = { mode: 'bigquery', realEnabled: () => true };
const id = 'hybrid_save_' + 'a'.repeat(64);
const job = {
  jobReference: { projectId, location: 'us-east4', jobId: id },
  configuration: { query: { query: '-- Offline transport only', maximumBytesBilled: '33554432' } },
  labels: { hybrid_digest: 'a'.repeat(32), hybrid_digest_tail: 'a'.repeat(32) },
};

test('the installed SDK rejects mixed legacy/current retry options before HTTP', t => {
  const requests = setup(t);
  assert.throws(() => util.makeRequest({ uri: 'https://bigquery.googleapis.com/' }, {
    autoRetry: false, retryOptions: { autoRetry: false, maxRetries: 0 },
  }, () => {}), /autoRetry is deprecated/);
  assert.equal(requests.length, 0);
});

test('both TBX service variants receive only the current retry configuration', t => {
  setup(t);
  const services = createTbxReaderServices(client => ({ client, peekOriginals: () => [] }));
  services.get('hybrid');
  services.get('tbx');
  assert.equal(state.instances.length, 2);
  state.instances.forEach(instance => assertRetryOptions(instance.options));
});

test('a TBX SDK metadata failure performs one HTTP attempt', { timeout: 2000 }, async t => {
  const requests = setup(t);
  const services = createTbxReaderServices(client => ({ client, peekOriginals: () => [] }));
  const reader = services.get('hybrid');
  assertRetryOptions(state.instances[0].options);
  await assert.rejects(reader.client.dataset('silver').table('offline').getMetadata(), error => error.code === 503);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method ?? 'GET', 'GET');
});

test('save uses compact insert metadata and follows the same job until its receipt', async t => {
  let running=true;
  const requests=setup(t, options => ({status:200,body:options.method==='POST'
    ? {jobReference:job.jobReference,configuration:{...job.configuration,labels:job.labels},status:{state:'RUNNING'}}
    : running?{jobReference:job.jobReference,jobComplete:false}
    : {jobReference:job.jobReference,jobComplete:true,schema:{fields:[{name:'id',type:'STRING'}]},rows:[{f:[{v:'confirmed'}]}]}}));
  const client=createHybridBigQueryStorageClient({gate,projectId});
  const [created]=await client.createJob(job);
  assert.equal(created.canWait,true);
  const [metadata]=await created.getMetadata();
  assert.equal(metadata.status.state,'RUNNING');
  assert.equal(requests.length,1);
  assert.match(requests[0].qs.fields,/query\(query\)/);
  assert(!requests[0].qs.fields.includes('queryParameters'));
  const [pending,,done]=await created.getQueryResults({autoPaginate:false,maxResults:2});
  assert.equal(done,false);assert.equal(pending.length,0);running=false;
  const [rows,,complete]=await created.getQueryResults({autoPaginate:false,maxResults:2});
  assert.equal(complete,true);assert.equal(rows[0].id,'confirmed');
  assert.equal(requests.length,3);assert.equal(requests.filter(r=>r.method==='POST').length,1);
  for(const r of requests.slice(1))assert.match(r.uri,new RegExp('/queries/'+id));
});

test('failed save keeps its job ID, submits once and can look up that same job', { timeout: 2000 }, async t => {
  const requests = setup(t, options => options.method === 'POST' ? { status: 503 } : {
    status: 200, body: { jobReference: job.jobReference, configuration: { labels: job.labels }, status: { state: 'DONE' } },
  });
  const client = createHybridBigQueryStorageClient({ gate, projectId });
  await assert.rejects(client.createJob(job), error => error.code === 503);
  assertRetryOptions(state.instances[0].options);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].json.jobReference.jobId, id);
  assert.deepEqual(requests[0].json.configuration.labels, job.labels);
  const [metadata] = await client.job(id, { location: 'us-east4' }).getMetadata();
  assert.equal(metadata.jobReference.jobId, id);
  assert.equal(requests.filter(request => request.method === 'POST').length, 1);
  assert.match(requests[1].uri, new RegExp('/jobs/' + id));
});

test('an uncertain connection failure never resends the save', { timeout: 2000 }, async t => {
  const requests = setup(t, () => ({ error: Object.assign(Error('Offline lost response'), { code: 'ECONNRESET' }) }));
  const client = createHybridBigQueryStorageClient({ gate, projectId });
  await assert.rejects(client.createJob(job), /Offline lost response/);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].json.jobReference.jobId, id);
});

test('a recovery SDK failure is returned without resubmitting its query', { timeout: 2000 }, async t => {
  const requests = setup(t);
  const client = createHybridBigQueryStorageClient({ gate, projectId });
  await assert.rejects(client.createQueryJob({
    query: '-- Offline transport only',
    params: { brand: 'ROCKFORD', className: 'CALZADO', year: 2026, rowLimit: 12001 },
    maximumBytesBilled: '33554432', location: 'us-east4', useQueryCache: false,
  }), error => error.code === 503);
  assertRetryOptions(state.instances[0].options);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
});

test('the real-storage gate still blocks before SDK construction or HTTP', async t => {
  const requests = setup(t);
  const client = createHybridBigQueryStorageClient({
    gate: { mode: 'bigquery', realEnabled: () => false }, projectId,
  });
  await assert.rejects(client.createJob(job), error => error.status === 423);
  await assert.rejects(client.createQueryJob({}), error => error.status === 423);
  assert.throws(() => client.job(id, { location: 'us-east4' }), error => error.status === 423);
  assert.equal(state.instances.length, 0);
  assert.equal(requests.length, 0);
});
