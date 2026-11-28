export const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const;
export const BRANDS = ['KEDS', 'ROCKFORD', 'CATERPILLAR'] as const;
export const CLASSES = ['CALZADO', 'VESTUARIO', 'ACCESORIOS'] as const;

import type { ReceiptZeroEvidence } from './original-receipt-evidence';
import type { HistoryDaysEvidence } from '../../../../lib/menus/flujo-inventario/compartido/inventory-history-evidence';
import type { HistoricalFinancialMonth } from '../../../../lib/menus/flujo-inventario/compartido/inventory-financial-days';

export interface InventoryMonth {
  daysEvidence?: HistoryDaysEvidence;
  financialDays?: HistoricalFinancialMonth;
  year: number;
  month: number;
  opening: number;
  receipts: number;
  adjustments: number;
  sales: number;
  margin: number;
  cost: number;
  closing: number;
  source: 'demo-history' | 'simulation' | 'bridge' | 'bigquery';
  quality?: 'observed' | 'unverified';
  salesEvidence?: number;
  receiptsEvidence?: number;
  /** Complete, versioned original Collection-row evidence for an explicit published zero. */
  receiptZeroEvidence?: ReceiptZeroEvidence;
  collections?: number;
}

export interface ScenarioAssumptions {
  salesGrowth: number;
  margin: number;
  monthlyReceipts: number;
  monthlyAdjustments: number;
}

interface DemoSeries {
  brand: string;
  className: string;
  opening2024: number;
  sales: readonly number[];
  receipts: readonly number[];
  costShare: number;
}

const DEMO_SERIES: DemoSeries[] = [
  {
    brand: 'KEDS', className: 'CALZADO', opening2024: 100,
    sales: [50, 53, 58, 61, 64, 60, 57, 55, 62, 68, 72, 66],
    receipts: [40, 35, 39, 43, 38, 45, 37, 41, 44, 42, 48, 46],
    costShare: 0.6,
  },
  {
    brand: 'ROCKFORD', className: 'VESTUARIO', opening2024: 180,
    sales: [71, 69, 76, 82, 88, 94, 92, 90, 98, 106, 113, 121],
    receipts: [62, 54, 58, 65, 72, 79, 68, 64, 73, 81, 86, 92],
    costShare: 0.64,
  },
  {
    brand: 'CATERPILLAR', className: 'CALZADO', opening2024: 260,
    sales: [105, 101, 112, 117, 125, 131, 129, 124, 135, 143, 151, 160],
    receipts: [88, 80, 92, 97, 105, 110, 102, 99, 113, 120, 127, 132],
    costShare: 0.67,
  },
];

export const DEFAULT_ASSUMPTIONS: ScenarioAssumptions = {
  salesGrowth: 5,
  margin: 40,
  monthlyReceipts: 42,
  monthlyAdjustments: 0,
};

export function getDefaultAssumptions(brand: string, className: string): ScenarioAssumptions {
  const series = DEMO_SERIES.find((item) => item.brand === brand && item.className === className);
  if (!series) return { ...DEFAULT_ASSUMPTIONS };
  const averageReceipts2026 = series.receipts.reduce((total, value) => total + value, 0) / 12 * 1.12;
  return { ...DEFAULT_ASSUMPTIONS, monthlyReceipts: Math.round(averageReceipts2026 * 1.05) };
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getDemoHistory(brand: string, className: string): InventoryMonth[] {
  const series = DEMO_SERIES.find((item) => item.brand === brand && item.className === className);
  if (!series) return [];

  const rows: InventoryMonth[] = [];
  let opening = series.opening2024;

  for (let year = 2024; year <= 2026; year += 1) {
    const factor = 1 + (year - 2024) * 0.06;
    for (let month = 1; month <= 12; month += 1) {
      const sales = round(series.sales[month - 1] * factor);
      const receipts = round(series.receipts[month - 1] * factor);
      const cost = round(sales * series.costShare);
      const closing = round(opening + receipts - cost);
      rows.push({ year, month, opening, receipts, adjustments: 0, sales, margin: round((1 - series.costShare) * 100), cost, closing, source: 'demo-history' });
      opening = closing;
    }
  }

  return rows;
}

export function projectDemoMonths(history: InventoryMonth[], assumptions: ScenarioAssumptions): InventoryMonth[] {
  if (history.length === 0) return [];
  const base2026 = history.filter((row) => row.year === 2026);
  if (base2026.length !== 12) return [];

  const rows: InventoryMonth[] = [];
  let opening = history[history.length - 1].closing;

  for (let year = 2027; year <= 2029; year += 1) {
    for (let month = 1; month <= 12; month += 1) {
      const baseline = base2026[month - 1].sales;
      const sales = round(baseline * (1 + assumptions.salesGrowth / 100) ** (year - 2026));
      const cost = round(sales * (1 - assumptions.margin / 100));
      const receipts = round(assumptions.monthlyReceipts);
      const adjustments = round(assumptions.monthlyAdjustments);
      const closing = round(opening + receipts + adjustments - cost);
      rows.push({ year, month, opening, receipts, adjustments, sales, margin: assumptions.margin, cost, closing, source: 'simulation' });
      opening = closing;
    }
  }

  return rows;
}

export function summarizePeriod(rows: InventoryMonth[]) {
  const valid = rows.filter((row) => row.quality !== 'unverified');
  if (valid.length === 0) return null;
  return {
    opening: valid[0].opening,
    receipts: round(valid.reduce((total, row) => total + row.receipts, 0)),
    adjustments: round(valid.reduce((total, row) => total + row.adjustments, 0)),
    cost: round(valid.reduce((total, row) => total + row.cost, 0)),
    closing: valid[valid.length - 1].closing,
  };
}
