import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { historicalComparison } from './planning-model';
import { historicalToolboxCosts } from '@/lib/flujo-inventario-sales';
import type { SourcedSalesValues } from '@/lib/flujo-inventario-sales';

export function planningHistoryCalendar(history: InventoryMonth[], year: number, sourcedCosts?: SourcedSalesValues) {
  return MONTHS.map((_, index) => {
    const month = index + 1;
    const cost = year === 2024 || year === 2025 ? historicalToolboxCosts(sourcedCosts, year, month)
      : historicalComparison(history, year, month, 'cost');
    return { year, month, closing: historicalComparison(history, year, month, 'closing').value, cost: cost.value };
  });
}
