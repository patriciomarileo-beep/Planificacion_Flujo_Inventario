export const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const;

import type { HistoryDaysEvidence } from '../../lib/inventory-history-evidence';
import type { HistoricalFinancialMonth } from '../../lib/inventory-financial-days';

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
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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
