import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { historicalComparison } from './planning-model';
import type { HistoricalIndicator } from './planning-model';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import type { SemesterRule } from './semester-totals';
import { historicalDaysStateLabel } from './historical-days';
import type { MonthlyValueCell } from './monthly-planning-grid';

interface Props {
  years: number[];
  months: number[];
  history: InventoryMonth[];
  indicator: HistoricalIndicator;
  label: string;
  comparison?: (year: number, month: number, indicator: HistoricalIndicator) => ReturnType<typeof historicalComparison>;
}
export function PlanningHistoryRows({ years, months, history, indicator, label, comparison }: Props) {
  return years.map((year) => {
    const read = (month: number, kind: HistoricalIndicator) =>
      comparison ? comparison(year, month, kind) : historicalComparison(history, year, month, kind);
    if (indicator === 'days') {
      const cell = (month: number): MonthlyValueCell => {
        const result = read(month, 'days');
        return { kind: 'value', value: result.value, unit: 'days', focusable: true,
          emptyLabel: historicalDaysStateLabel(result.status), provenance: result.reason };
      };
      const june = cell(6), december = cell(12);
      return <MonthlyPlanningReferenceRow key={year} row={{ id: String(year) + '-days', label: String(year), months,
        description: 'Días financieros históricos candidatos: metodología Patricio, INVIERNO + VERANO, costo acumulado enero–mes; solo lectura',
        attributes: { 'data-history-indicator': 'days', 'data-history-year': year }, cells: months.map(cell),
        periodCells: { 1: { ...june, provenance: 'Días al cierre del semestre. ' + june.provenance },
          2: { ...december, provenance: 'Días al cierre del semestre. ' + december.provenance },
          year: { ...december, provenance: 'Días al cierre del año. ' + december.provenance } } }} />;
    }
    const semester: SemesterRule = indicator === 'margin' ? {
      rule: 'margin',
      sales: months.map((month) => ({ month, value: read(month, 'margin').value === null ? null : read(month, 'sales').value })),
      cost: months.map((month) => ({ month, value: read(month, 'margin').value === null ? null : read(month, 'cost').value })),
    } : { rule: indicator === 'closing' ? 'closing' : 'sum', values: months.map((month) => ({ month, value: read(month, indicator).value })) };
    return <MonthlyPlanningReferenceRow key={year} row={{
      id: String(year) + '-' + indicator, label: String(year),
      description: 'Referencia histórica ' + year + ': ' + label + (indicator === 'margin' ? ' (%)' : '') + ', solo lectura', months, semester,
      attributes: { 'data-history-indicator': indicator, 'data-history-year': year },
      cells: months.map((month) => {
        const result = read(month, indicator);
        return { kind: 'value', value: result.value, unit: indicator === 'margin' ? 'margin' : 'money',
          emptyLabel: result.comparable ? 'Sin dato' : 'No comparable',
          provenance: label + ': ' + MONTHS[month - 1] + ' ' + year + '. ' + result.reason };
      }),
    }} />;
  });
}
