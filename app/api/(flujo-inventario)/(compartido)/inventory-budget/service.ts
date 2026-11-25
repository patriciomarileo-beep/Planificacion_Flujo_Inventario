import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createBudgetReader } from './reader';

export { inventoryBigQuery, inventoryLocation };
export const readInventoryBudget = createBudgetReader(inventoryBigQuery, inventoryLocation);

