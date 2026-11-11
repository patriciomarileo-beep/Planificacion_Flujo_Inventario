import type { InventoryMonth } from './demo-data';
import type { ScenarioMonth } from './projection-model';

export interface CalendarScenarioMonth extends ScenarioMonth {
  readOnly?: boolean;
  sourceLabel?: string;
}

export function previousYearSalesReference(months: ScenarioMonth[], history: InventoryMonth[], year: number, month: number) {
  const previous = scenarioYearMonths(months, history, year - 1).find((row) => row.month === month);
  if (previous?.sales === null || previous?.sales === undefined || !Number.isFinite(previous.sales)) return null;
  return { year: year - 1, month, value: previous.sales, origin: previous.salesOrigin };
}

// Complete the displayed calendar without changing the simulation or its opening balance.
export function scenarioYearMonths(months: ScenarioMonth[], history: InventoryMonth[], year: number): CalendarScenarioMonth[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const simulated = months.find((row) => row.year === year && row.month === month);
    if (simulated) return simulated;
    const matches = history.filter((row) => row.year === year && row.month === month
      && row.source === 'bigquery' && row.quality === 'observed');
    const observed = matches.length === 1 ? matches[0] : undefined;
    const finite = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? value : null;
    const sales = observed && (observed.salesEvidence ?? 0) > 0 ? finite(observed.sales) : null;
    const cost = finite(observed?.cost);
    const sourceLabel = observed ? 'Histórico BigQuery · Solo lectura' : 'Sin datos disponibles';
    return {
      year, month, phase: 'bridge', readOnly: true, sourceLabel,
      opening: finite(observed?.opening), closing: finite(observed?.closing),
      sales, cost, adjustments: finite(observed?.adjustments),
      receipts: observed && (observed.receiptsEvidence ?? 0) > 0 ? finite(observed.receipts) : null,
      margin: sales !== null && sales > 0 && cost !== null && cost >= 0 && cost <= sales ? (1 - cost / sales) * 100 : null,
      marginOrigin: sourceLabel, salesOrigin: sourceLabel, receiptsOrigin: sourceLabel,
      missing: observed ? [] : ['sin registro histórico utilizable'],
    };
  });
}
