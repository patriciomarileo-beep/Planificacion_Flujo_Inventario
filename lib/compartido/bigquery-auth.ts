import { Compute, Impersonated } from 'google-auth-library';
import type { BigQueryOptions } from '@google-cloud/bigquery';

export const BIGQUERY_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/drive.readonly',
];

export function bigQueryOptions(environment: NodeJS.ProcessEnv = process.env): BigQueryOptions {
  const projectId = environment.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake';
  const targetPrincipal = environment.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT?.trim();
  if (!targetPrincipal) return { projectId };
  if (!/^[a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(targetPrincipal)) {
    throw new Error('BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT debe identificar la cuenta de datos de Cloud Run.');
  }
  // Cloud Run metadata identifies the runtime account. A different data account supplies
  // Drive-scoped, automatically renewed tokens without exporting a private key.
  return { projectId, authClient: new Impersonated({
    sourceClient: new Compute({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }),
    targetPrincipal, targetScopes: [...BIGQUERY_DRIVE_SCOPES], lifetime: 3600,
  }) };
}
