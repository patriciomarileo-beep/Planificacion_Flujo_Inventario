import { inventoryBigQuery, inventoryLocation } from '@/lib/inventory-bigquery';
import { createBudgetReader } from './reader';

export { inventoryBigQuery, inventoryLocation };
export const readInventoryBudget = createBudgetReader(inventoryBigQuery, inventoryLocation);

