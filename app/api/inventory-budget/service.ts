import { BigQuery } from '@google-cloud/bigquery';
import { createBudgetReader } from './reader';

export const inventoryBigQuery = new BigQuery({
  projectId: process.env.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake',
});
export const inventoryLocation = process.env.BIGQUERY_LOCATION || 'us-east4';
export const readInventoryBudget = createBudgetReader(inventoryBigQuery, inventoryLocation);

