import type { ScenarioMonth } from './projection-model';
import type { InventoryMonth } from './demo-data';
import { historicalInventoryDays } from './historical-days';
import type { HistoricalDaysComparison } from './historical-days';

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function salesFromVariation(reference: number | undefined, variation: number | null): number | null {
  if (reference === undefined || !Number.isFinite(reference) || reference <= 0
    || variation === null || !Number.isFinite(variation) || variation < -100) return null;
  const value = reference * (1 + variation / 100);
  return Number.isFinite(value) ? round(value) : null;
}

export function variationFromSales(reference: number | undefined, sales: number | null): number | null {
  if (reference === undefined || reference === 0 || sales === null) return 0;
  if (!Number.isFinite(reference) || !Number.isFinite(sales)) return null;
  const result = round((sales / reference - 1) * 100);
  return Number.isFinite(result) ? result : null;
}

export function historicalMargin(sales: number | undefined, cost: number | undefined): number | null {
  if (sales === undefined || cost === undefined || !Number.isFinite(sales) || !Number.isFinite(cost)
    || sales <= 0 || cost < 0 || cost > sales) return null;
  return round((1 - cost / sales) * 100);
}

export type HistoricalIndicator = 'sales' | 'margin' | 'receipts' | 'cost' | 'closing' | 'days';

export function availableHistoricalYears(history: InventoryMonth[]): number[] {
  return [...new Set(history.filter((row) => row.source === 'bigquery' && Number.isInteger(row.year))
    .map((row) => row.year))].sort((a, b) => b - a);
}

export function availableComparisonYears(history: InventoryMonth[], scenarioMonths: readonly ScenarioMonth[], selectedYear: number): number[] {
  const planYears = scenarioMonths.filter(row => Number.isInteger(row.year)
    && [row.sales, row.cost, row.closing].some(value => typeof value === 'number' && Number.isFinite(value))).map(row => row.year);
  return [...new Set([...availableHistoricalYears(history), ...planYears])]
    .filter(year => year < selectedYear && year >= selectedYear - 3).sort((a, b) => b - a);
}

export function historicalComparison(history: InventoryMonth[], year: number, month: number, indicator: HistoricalIndicator): HistoricalDaysComparison {
  if (indicator === 'days') return historicalInventoryDays(history, year, month);
  const matches = history.filter((row) => row.source === 'bigquery' && row.year === year && row.month === month);
  const missing = (reason: string, comparable = true) => ({ value: null, reason, comparable });
  const noReceipts = { value: 0, comparable: true, reason: 'Sin datos de ingresos: se considera 0 en la referencia histórica.' };
  if (matches.length === 0) return indicator === 'receipts' ? noReceipts : missing('Sin registro mensual en el histórico disponible.');
  if (matches.length !== 1) return missing('Más de un agregado mensual: se requiere revisar la granularidad.');
  const row = matches[0];
  if (indicator === 'receipts') {
    return Number.isFinite(row.receipts)
      ? { value: row.receipts, comparable: true, reason: 'CTO_ACUM_INGRESO agregado de BigQuery; incluye ingresos cero. MM CLP, sin redondeo previo.' }
      : noReceipts;
  }
  if (row.quality !== 'observed') return missing('Mes sin evidencia suficiente; puede contener filas de esqueleto o un cierre no comprobado.');
  if ((indicator === 'sales' || indicator === 'margin') && (!((row.salesEvidence ?? 0) > 0) || !Number.isFinite(row.sales) || row.sales === 0)) {
    return missing('Sin señal de venta neta utilizable; un cero no demuestra ausencia de ventas.');
  }
  if ((indicator === 'cost' || indicator === 'margin') && (!Number.isFinite(row.cost) || row.cost === 0)) {
    return missing('Costo sin evidencia suficiente; un cero no está confirmado de forma independiente.');
  }
  if (indicator === 'margin') {
    const margin = historicalMargin(row.sales, row.cost);
    return margin === null ? missing('Venta y costo no permiten obtener un margen referencial comparable.', false)
      : { value: margin, comparable: true, reason: 'Margen referencial = (1 - costo agregado / venta neta agregada) × 100. No es el margen contable oficial.' };
  }
  const value = row[indicator];
  if (!Number.isFinite(value) || (indicator === 'closing' && value === 0)) {
    return missing('Saldo o importe sin evidencia suficiente; no se certifica un cierre cero por la sola existencia de una fila.');
  }
  return { value, comparable: true, reason: indicator === 'sales'
    ? 'VENTA_NETA agregada; puede contener fallback del SQL original. Referencia observada, no certificada.'
    : 'Importe mensual agregado de BigQuery. Referencia observada; completitud y fuentes no certificadas.' };
}

export function summarizePlan(rows: ScenarioMonth[], year: number) {
  const months = rows.filter((row) => row.year === year).sort((a, b) => a.month - b.month);
  const fullYear = months.length === 12 && months.every((row, index) => row.month === index + 1);
  const sum = (field: 'sales' | 'cost' | 'receipts') => fullYear && months.every((row) => row[field] !== null)
    ? months.reduce((total, row) => total + row[field]!, 0) : null;
  const sales = sum('sales');
  const cost = sum('cost');
  return {
    sales,
    receipts: sum('receipts'),
    margin: sales !== null && cost !== null && sales > 0 ? (1 - cost / sales) * 100 : null,
    closing: fullYear && months.every((row) => row.closing !== null) ? months[11].closing : null,
  };
}
