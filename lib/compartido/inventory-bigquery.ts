import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from './bigquery-auth';
import { inventoryValidationSplitClient } from './inventory-validation-budget';

const projectId = process.env.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake';
const processState = globalThis as typeof globalThis & { __inventoryBigQueryClientsV2?: Map<string, BigQuery> };
const clients = processState.__inventoryBigQueryClientsV2 ??= new Map<string, BigQuery>();
const clientKey = JSON.stringify([projectId, process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT?.trim() || null,process.env.INVENTORY_VALIDATION_BUDGET_FILE||null,process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE||null]);

// Share authentication and connections between catalog, history, Toolbox and metadata, including dev reloads.
export const inventoryBigQuery = clients.get(clientKey) ?? inventoryValidationSplitClient(new BigQuery(bigQueryOptions()));
clients.set(clientKey, inventoryBigQuery);
export const inventoryLocation = process.env.BIGQUERY_LOCATION || 'us-east4';
