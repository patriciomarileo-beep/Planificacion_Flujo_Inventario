import { BigQuery } from '@google-cloud/bigquery';
import { bigQueryOptions } from './bigquery-auth';
import { inventoryValidationSplitClient } from './inventory-validation-budget';
import { hybridFinancialClient } from './hybrid-financial-load';

const projectId = process.env.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake';
const processState = globalThis as typeof globalThis & { __inventoryBigQueryClientsV2?: Map<string, BigQuery> };
const clients = processState.__inventoryBigQueryClientsV2 ??= new Map<string, BigQuery>();
const clientKey = JSON.stringify(['hybrid-context-budget-v1',projectId, process.env.BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT?.trim() || null,process.env.INVENTORY_VALIDATION_BUDGET_FILE||null]);

// Share authentication and connections between catalog, history, Toolbox and metadata, including dev reloads.
const raw = clients.has(clientKey) ? null : new BigQuery(bigQueryOptions());
export const inventoryBigQuery = clients.get(clientKey) ?? hybridFinancialClient(raw!,inventoryValidationSplitClient(raw!,process.env.INVENTORY_VALIDATION_BUDGET_FILE,''));
clients.set(clientKey, inventoryBigQuery);
export const inventoryLocation = process.env.BIGQUERY_LOCATION || 'us-east4';
