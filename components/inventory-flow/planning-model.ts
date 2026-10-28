import type { ScenarioMonth } from './projection-model';

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function salesFromVariation(reference: number | undefined, variation: number | null): number | null {
  if (reference === undefined || !Number.isFinite(reference) || reference <= 0
    || variation === null || !Number.isFinite(variation) || variation < -100) return null;
  const value = reference * (1 + variation / 100);
  return Number.isFinite(value) ? round(value) : null;
}

export function variationFromSales(reference: number | undefined, sales: number | null): number | null {
  if (reference === undefined || !Number.isFinite(reference) || reference <= 0
    || sales === null || !Number.isFinite(sales) || sales < 0) return null;
  return round((sales / reference - 1) * 100);
}

export function historicalMargin(sales: number | undefined, cost: number | undefined): number | null {
  if (sales === undefined || cost === undefined || !Number.isFinite(sales) || !Number.isFinite(cost)
    || sales <= 0 || cost < 0 || cost > sales) return null;
  return round((1 - cost / sales) * 100);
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
