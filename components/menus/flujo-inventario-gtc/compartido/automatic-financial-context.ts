import { buildProjectionContext } from './projection-model';
import type { InventoryMonth } from './demo-data';
import type { ProjectionContext } from './projection-model';
/** Original financial history only. No saved plan, calendar-based cutoff or October closing. */
export function automaticFinancialContext(history: InventoryMonth[], year: number): ProjectionContext {
  if (year !== 2026) return buildProjectionContext(history);
  const allowed = history.filter(row => row.year < 2026 || row.year === 2026 && row.month <= 9);
  const context = buildProjectionContext(allowed);
  const september = allowed.filter(row => row.year === 2026 && row.month === 9 && row.source === 'bigquery'
    && row.quality === 'observed' && Number.isFinite(row.closing) && row.closing >= 0);
  return { ...context, base: september.length === 1 ? september[0] : null };
}
