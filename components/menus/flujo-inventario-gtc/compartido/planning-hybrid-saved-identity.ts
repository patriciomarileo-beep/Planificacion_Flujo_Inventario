import { expandHybridScenarioMetadata } from './planning-hybrid-text';
import { financialGraphEqual } from './planning-scenario-financial-integrity';
import { planningRuntimeSnapshotContent } from './planning-scenario-runtime-identity';
import { hybridInventoryOriginalContent, hybridIndicatorOriginalContent } from './planning-hybrid-original-content';
import type { FrozenPlanningScenario } from './planning-scenario-model';
export function hybridRecoveryOriginalsMatch(left: FrozenPlanningScenario, right: FrozenPlanningScenario): boolean {
  const content = (s: FrozenPlanningScenario) => {
    const catalog = s.indicators?.source.catalog;
    return { ...s,
      ...(s.inventory ? { inventory: { ...s.inventory, source: { ...hybridInventoryOriginalContent(s.inventory.source),
        snapshot: planningRuntimeSnapshotContent(s.inventory.source.snapshot,true) } } } : {}),
      ...(s.indicators && catalog ? { indicators: { ...s.indicators, source: { ...hybridIndicatorOriginalContent(s.indicators.source,!!s.inventory?.source.snapshot.hybridReceipts),
        catalog: { source: catalog.source, table: catalog.table, brand: catalog.brand, sourceModifiedAt: catalog.sourceModifiedAt,
          combinations: catalog.combinations, years: catalog.years } } } } : {}),
    };
  };
  if (financialGraphEqual(content(left), content(right))) return true;
  // Old archives keep literal metadata. Compare its exact expansion, never just numeric totals.
  const expanded = (s: FrozenPlanningScenario) => {
    const {hybridTexts: _texts, ...data} = expandHybridScenarioMetadata(s, content(s));
    return data;
  };
  return financialGraphEqual(expanded(left), expanded(right));
}
