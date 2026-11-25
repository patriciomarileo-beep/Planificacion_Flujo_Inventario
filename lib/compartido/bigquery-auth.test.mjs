import test from 'node:test';
import assert from 'node:assert/strict';
import { Compute, Impersonated } from 'google-auth-library';
import { bigQueryOptions, BIGQUERY_DRIVE_SCOPES } from './bigquery-auth.ts';

test('local development keeps its existing application default credentials', () => {
  assert.deepEqual(bigQueryOptions({ GOOGLE_CLOUD_PROJECT: 'query-project' }), { projectId: 'query-project' });
  assert.equal(bigQueryOptions({}).authClient, undefined);
});
test('Cloud Run uses metadata credentials to impersonate a different Drive-enabled data account', async () => {
  const options = bigQueryOptions({ GOOGLE_CLOUD_PROJECT: 'query-project',
    BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT: 'data@deployment-project.iam.gserviceaccount.com' });
  assert.equal(options.projectId, 'query-project');
  assert.ok(options.authClient instanceof Impersonated);
  assert.ok(options.authClient.sourceClient instanceof Compute);
  assert.deepEqual(options.authClient.targetScopes, BIGQUERY_DRIVE_SCOPES);
  let tokenRequests = 0;
  options.authClient.sourceClient.getAccessToken = async () => ({ token: 'source-fixture-token' });
  options.authClient.sourceClient.request = async options => {
    tokenRequests++;
    assert.ok(options.url.endsWith('/data@deployment-project.iam.gserviceaccount.com:generateAccessToken'));
    assert.deepEqual(options.data.scope, BIGQUERY_DRIVE_SCOPES);
    return { data: { accessToken: 'data-fixture-token', expireTime: new Date(Date.now() + 3600000).toISOString() } };
  };
  assert.equal((await options.authClient.getAccessToken()).token, 'data-fixture-token');
  assert.equal((await options.authClient.getAccessToken()).token, 'data-fixture-token');
  assert.equal(tokenRequests, 1);
});
test('malformed impersonation identities cannot change token endpoints', () => {
  for (const value of ['person@forus.cl', 'https://other.example/service-account', 'data@project.iam.gserviceaccount.com/extra']) {
    assert.throws(() => bigQueryOptions({ BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT: value }));
  }
});
