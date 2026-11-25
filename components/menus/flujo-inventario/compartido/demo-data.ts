export const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const;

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
}
