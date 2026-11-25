import { planningDataCache } from './planning-data-cache';

type Reader = typeof planningDataCache.read;

export function preloadInventoryEntry(read: Reader = planningDataCache.read) {
  // Warm only the authorized catalog. Financial reads belong to the visible view
  // after the user's filters have settled, never to a guessed default brand.
  // Failures remain retryable by the foreground catalog consumer.
  return Promise.allSettled([read('/api/inventory-history/options')]);
}
