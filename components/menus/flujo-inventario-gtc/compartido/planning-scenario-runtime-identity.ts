import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';

export interface PlanningRuntimeValidity {
  snapshotCheckedAt: string;
  snapshotExpiresAt: string;
  catalogExpiresAt: string;
}

/** Keep financial content, revisions and provenance; renewal metadata is a separate lease. */
export function planningRuntimeOriginalSignature(value: {
  snapshot: ObservedPlanningSnapshot; catalog: GtcCatalog; [key: string]: unknown;
}) {
  const { snapshot, catalog } = value;
  return JSON.stringify({ ...value,
    snapshot: { ...snapshot, checkedAt: undefined, expiresAt: undefined },
    catalog: { source: catalog.source, table: catalog.table, brand: catalog.brand,
      sourceModifiedAt: catalog.sourceModifiedAt, combinations: catalog.combinations, years: catalog.years },
  });
}

export function planningRuntimeValidity(snapshot: Pick<ObservedPlanningSnapshot,'checkedAt'|'expiresAt'>, catalog: Pick<GtcCatalog,'expiresAt'>): PlanningRuntimeValidity {
  return Object.freeze({ snapshotCheckedAt: snapshot.checkedAt, snapshotExpiresAt: snapshot.expiresAt,
    catalogExpiresAt: catalog.expiresAt });
}

export function planningRuntimeValidityCurrent(value: PlanningRuntimeValidity, now: number) {
  const checked = Date.parse(value.snapshotCheckedAt), snapshot = Date.parse(value.snapshotExpiresAt), catalog = Date.parse(value.catalogExpiresAt);
  return Number.isFinite(checked) && checked <= now + 60_000 && checked < snapshot && snapshot > now && catalog > now;
}
