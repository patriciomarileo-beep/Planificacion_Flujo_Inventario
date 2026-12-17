import { planningRuntimeSnapshotContent } from './planning-scenario-runtime-identity';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { ScenarioInventorySource } from './planning-scenario-inventory-model';
import type { ScenarioIndicatorSource } from './planning-scenario-indicators-model';

/** A reader-validation clock is retained as evidence, never a new financial source revision.
 * Period cutoffs, original content, policies, projections and every computed result stay bound. */
export function hybridInventoryOriginalContent(source: ScenarioReadonly<ScenarioInventorySource>) {
  if (!source.snapshot.hybridReceipts) return source;
  return { ...source, snapshot: planningRuntimeSnapshotContent(source.snapshot, true), now: undefined };
}
export function hybridIndicatorOriginalContent(source: ScenarioReadonly<ScenarioIndicatorSource>, hybrid: boolean) {
  if (!hybrid) return source;
  const c = source.catalog;
  return { ...source, now: undefined, catalog: { source: c.source, table: c.table, brand: c.brand,
    sourceModifiedAt: c.sourceModifiedAt, combinations: c.combinations, years: c.years } };
}
