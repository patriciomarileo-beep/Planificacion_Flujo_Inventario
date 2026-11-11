import { BigQuery } from '@google-cloud/bigquery';

const projectId = process.env.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake';
const processState = globalThis as typeof globalThis & { __inventoryBigQueryClients?: Map<string, BigQuery> };
const clients = processState.__inventoryBigQueryClients ??= new Map<string, BigQuery>();

// Share authentication and connections between catalog, history, Toolbox and metadata, including dev reloads.
export const inventoryBigQuery = clients.get(projectId) ?? new BigQuery({ projectId });
clients.set(projectId, inventoryBigQuery);
export const inventoryLocation = process.env.BIGQUERY_LOCATION || 'us-east4';
