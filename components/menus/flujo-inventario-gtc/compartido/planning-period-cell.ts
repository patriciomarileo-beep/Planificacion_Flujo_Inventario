import { calculateAnnual, calculateSemester } from './semester-totals';
import type { PlanningPeriod, SemesterRule } from './semester-totals';
import type { MonthlyValueCell } from './monthly-planning-grid';
/** Existing grid presentation, extracted unchanged for the common runtime reader. */
export function periodValueCell(spec: SemesterRule | undefined, period: PlanningPeriod): MonthlyValueCell {
  const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
  return { kind: 'value', value: result.value, provenance: result.description,
    unit: spec?.rule === 'margin' ? 'margin' : spec?.rule === 'variation' ? 'percent' : spec?.rule === 'days' ? 'days' : 'money',
    emptyLabel: result.status === 'not-calculable' ? 'No calculable' : result.status === 'partial' ? 'Parcial' : 'Sin dato',
    negative: spec?.rule === 'closing' && result.value !== null && result.value < 0 };
}
