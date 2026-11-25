import { inventoryBigQuery } from '../../../compartido/inventory-bigquery';
import { createInventoryVersionReader } from './inventory-source-cache';

export const readInventoryVersions = createInventoryVersionReader(inventoryBigQuery);
