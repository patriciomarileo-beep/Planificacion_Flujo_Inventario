import type { InventoryMonth } from './demo-data';
import type { ScenarioMonth } from './projection-model';
import type { SourcedSalesValues } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { hasPublishedReceiptZero } from './original-receipt-evidence';
import { calculateInventoryAdjustment } from './projection-model';

export interface CalendarScenarioMonth extends ScenarioMonth {
  readOnly?: boolean;
  sourceLabel?: string;
}

export function previousYearSalesReference(months: ScenarioMonth[], history: InventoryMonth[], year: number, month: number, sourcedSales: SourcedSalesValues = {}) {
  const previous = scenarioYearMonths(months, history, year - 1, sourcedSales).find((row) => row.month === month);
  if (previous?.sales === null || previous?.sales === undefined || !Number.isFinite(previous.sales)) return null;
  return { year: year - 1, month, value: previous.sales, origin: previous.salesOrigin };
}

// Complete the displayed calendar without changing the simulation or its opening balance.
export function scenarioYearMonths(months: ScenarioMonth[], history: InventoryMonth[], year: number, sourcedSales: SourcedSalesValues = {}, sourcedCosts: SourcedSalesValues = {}, sourcedMargins: SourcedSalesValues = {}, originalSourcesOnly = false): CalendarScenarioMonth[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const simulated = months.find((row) => row.year === year && row.month === month);
    if (simulated) return simulated;
    const matches = history.filter((row) => row.year === year && row.month === month
      && row.source === 'bigquery' && row.quality === 'observed');
    const observed = matches.length === 1 ? matches[0] : undefined;
    const finite = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? value : null;
    const sourced = sourcedSales[`${year}-${month}`];
    const sales = sourced ? sourced.value : observed && (observed.salesEvidence ?? 0) > 0 ? finite(observed.sales) : null;
    const sourcedCost = sourcedCosts[`${year}-${month}`];
    const sourcedMargin = sourcedMargins[`${year}-${month}`];
    const cost = sourcedCost ? finite(sourcedCost.value ?? undefined) : finite(observed?.cost);
    const supportedZero = observed ? hasPublishedReceiptZero(observed) : false;
    const observedReceipts = observed && ((observed.receiptsEvidence ?? 0) > 0 || supportedZero) ? finite(observed.receipts) : null;
    const sourceLabel = observed ? 'Histórico BigQuery · Solo lectura' : 'Sin datos disponibles';
    const opening = finite(observed?.opening);
    const closing = finite(observed?.closing);
    const receipts = originalSourcesOnly ? observedReceipts : observedReceipts ?? 0;
    return {
      year, month, phase: 'bridge', readOnly: true, sourceLabel,
      opening, closing, sales, cost, costOrigin: sourcedCost?.origin ?? sourceLabel,
      adjustments: calculateInventoryAdjustment(closing, opening, receipts, cost), receipts,
      margin: sourcedMargin ? finite(sourcedMargin.value ?? undefined) : sales !== null && sales > 0 && cost !== null && cost >= 0 && cost <= sales ? (1 - cost / sales) * 100 : null,
      marginOrigin: sourcedMargin?.origin ?? sourceLabel, salesOrigin: sourced?.origin ?? sourceLabel,
      receiptsOrigin: observedReceipts === null ? originalSourcesOnly ? 'Pendiente: sin evidencia de ingresos en la fuente original' : 'Sin datos de ingresos: 0' : supportedZero
        ? 'Cero publicado en las ' + observed!.receiptZeroEvidence!.records + ' Colecciones del corte financiero, sin nulos ni duplicados. Hay actividad financiera; no certifica ausencia física de recepciones. ' + sourceLabel : sourceLabel,
      missing: observed ? [] : ['sin registro histórico utilizable'],
    };
  });
}
