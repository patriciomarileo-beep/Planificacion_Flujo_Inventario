import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { historicalComparison } from './planning-model';
import { historicalToolboxCosts } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { SourcedSalesValues } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';

export function planningHistoryCalendar(history: InventoryMonth[], year: number, sourcedCosts?: SourcedSalesValues) {
  return MONTHS.map((_, index) => {
    const month = index + 1;
    // A historical coverage window can cross into a later Toolbox year. Use its
    // selected monthly costs too, rather than the legacy table's unfilled zeros.
    // An explicit pending Toolbox value must not fall back to another source.
    const toolboxCost = year === 2024 || year === 2025 || Object.hasOwn(sourcedCosts ?? {}, `${year}-${month}`);
    const cost = toolboxCost ? historicalToolboxCosts(sourcedCosts, year, month)
      : historicalComparison(history, year, month, 'cost');
    return { year, month, closing: historicalComparison(history, year, month, 'closing').value, cost: cost.value, costOrigin: cost.reason };
  });
}
