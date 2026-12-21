import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { ScenarioReadonly } from './planning-scenario-model';
import { hybridTableFinancialContent } from './planning-hybrid-inventory-sources';

export interface PlanningRuntimeValidity {
  snapshotCheckedAt: string;
  snapshotExpiresAt: string;
  catalogExpiresAt: string;
}

type RuntimeSnapshotContent = Pick<ScenarioReadonly<ObservedPlanningSnapshot>, 'sources'>
  & Partial<Pick<ScenarioReadonly<ObservedPlanningSnapshot>, 'checkedAt' | 'expiresAt' | 'fetchedAt' | 'study' | 'hybridReceipts' | 'hybridStocks'>>;

/** Project identity only. Preserve the original acquisition evidence and every financial field. */
export function planningRuntimeSnapshotContent(snapshot: RuntimeSnapshotContent, acquisitionMetadata = false, parentCheckedAt?: string): Record<string, unknown> {
  const sources = Object.fromEntries(Object.entries(snapshot.sources).map(([key, source]) => {
    // Only known reader execution evidence is auxiliary, never arbitrary jobId/amount fields.
    if (Object.getPrototypeOf(source) !== Object.prototype) return [key, source];
    const { jobId: _execution, estimatedBytes: _estimated, detailEstimatedBytes: _detail,
      processedBytes: _processed, billedBytes: _billed, ...content } = source;
    return [key, content];
  }));
  const coverage = snapshot.study?.coverage, source = snapshot.sources.commercial;
  const checkedAt = snapshot.checkedAt ?? parentCheckedAt ?? snapshot.fetchedAt;
  // This builder-owned field records acquisition, not an accounting period or a source revision.
  const acquiredCoverage = acquisitionMetadata && coverage && source
    && (coverage.mode === 'strict' || coverage.mode === 'audited-source-snapshot-provisional')
    && coverage.sourceTable === source.table && coverage.sourceRevision === source.version
    && Number.isFinite(Date.parse(coverage.snapshotTime)) && Number.isFinite(Date.parse(checkedAt ?? ''))
    && Date.parse(coverage.snapshotTime) <= Date.parse(checkedAt!);
  return { ...snapshot, sources, checkedAt: undefined, expiresAt: undefined,
    ...(acquiredCoverage ? {study:{...snapshot.study,coverage:{...coverage,snapshotTime:undefined}}} : {}),
    ...(acquisitionMetadata ? {fetchedAt:undefined} : {}),
    ...(snapshot.hybridReceipts ? { hybridReceipts: { ...snapshot.hybridReceipts,
      source:{...snapshot.hybridReceipts.source,table:hybridTableFinancialContent(snapshot.hybridReceipts.source.table)},
      base: planningRuntimeSnapshotContent(snapshot.hybridReceipts.base, acquisitionMetadata, checkedAt) } } : {}),
    ...(snapshot.hybridStocks ? { hybridStocks: { ...snapshot.hybridStocks,
      source:{...snapshot.hybridStocks.source,table:hybridTableFinancialContent(snapshot.hybridStocks.source.table)},
      base: planningRuntimeSnapshotContent(snapshot.hybridStocks.base, acquisitionMetadata, checkedAt) } } : {}),
  };
}

/** Keep financial content, revisions and semantic provenance; execution evidence stays in originals. */
export function planningRuntimeOriginalSignature(value: {
  snapshot: ObservedPlanningSnapshot; catalog: GtcCatalog; [key: string]: unknown;
}) {
  const { snapshot, catalog } = value;
  const identity=(value.identity??value.model) as {model?:string}|undefined;
  return JSON.stringify({ ...value,
    snapshot: planningRuntimeSnapshotContent(snapshot, identity?.model==='hybrid'),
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
