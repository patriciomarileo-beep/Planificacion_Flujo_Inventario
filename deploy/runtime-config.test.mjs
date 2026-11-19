import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRuntimeConfiguration } from './runtime-config.mjs';
const configuration = {
  APP_URL: 'https://inventory.example.com', GOOGLE_CLIENT_ID: 'production.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'oauth-fixture-secret', FORUS_SESSION_SECRET: 'fixture-session-secret-with-at-least-32-characters',
  GOOGLE_CLOUD_PROJECT: 'query-project', BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT: 'data@deployment-project.iam.gserviceaccount.com',
};
test('production starts with runtime-injected secrets and a stable HTTPS origin', () => {
  assert.doesNotThrow(() => validateRuntimeConfiguration(configuration));
  assert.doesNotThrow(() => validateRuntimeConfiguration({ ...configuration, GOOGLE_REDIRECT_URI: configuration.APP_URL + '/api/auth/google/callback' }));
});
test('missing or mismatched production settings stop startup without disclosing secret values', () => {
  for (const change of [{ APP_URL: 'http://localhost:3000' }, { FORUS_SESSION_SECRET: '' }, { GOOGLE_CLIENT_SECRET: '' },
    { GOOGLE_CLIENT_ID: 'your-client.apps.googleusercontent.com' }, { GOOGLE_APPLICATION_CREDENTIALS: '/private/key.json' },
    { BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT: '' }, { GOOGLE_REDIRECT_URI: 'https://other.example/callback' }, { USE_MOCK_FLUJO_DATA: 'true' }]) {
    assert.throws(() => validateRuntimeConfiguration({ ...configuration, ...change }), error => !error.message.includes(configuration.GOOGLE_CLIENT_SECRET)
      && !error.message.includes(configuration.FORUS_SESSION_SECRET));
  }
});
