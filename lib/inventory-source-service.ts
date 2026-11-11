import { inventoryBigQuery } from './inventory-bigquery';
import { createInventoryVersionReader } from './inventory-source-cache';

export const readInventoryVersions = createInventoryVersionReader(inventoryBigQuery);
