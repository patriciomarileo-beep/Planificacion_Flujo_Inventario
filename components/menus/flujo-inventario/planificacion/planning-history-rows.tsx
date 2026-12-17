import type { InventoryMonth } from '../compartido/demo-data';
import { MONTHS } from '../compartido/demo-data';
import { historicalComparison } from '../compartido/planning-model';
import type { HistoricalIndicator } from '../compartido/planning-model';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import type { SemesterRule } from '../compartido/semester-totals';
import { historicalDaysStateLabel } from '../compartido/historical-days';
import type { MonthlyValueCell } from './monthly-planning-grid';
import type { SourcedSalesValues } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { planningHistoryCalendar } from '../compartido/planning-history-calendar';
import { calculatePlanningFinancialDays, planningFinancialDaysAvailability, planningFinancialDaysCell, planningFinancialPeriodCells, PLANNING_FINANCIAL_DAYS_FORMULA } from '../compartido/planning-financial-days';
import { calculatePlanningCoverageDays, planningCoverageDaysCell, planningCoveragePeriodCells, PLANNING_COVERAGE_DAYS_FORMULA } from '../compartido/planning-coverage-days';
import { scenarioYearMonths } from '../compartido/scenario-year';
import type { ScenarioMonth } from '../compartido/projection-model';
import { planningActualOrigin } from '../compartido/planning-actuals';

interface DaysProps {
  years: number[];
  months: number[];
  history: InventoryMonth[];
  sourcedCosts?: SourcedSalesValues;
  scenarioMonths?: ScenarioMonth[];
  indicator: 'financial-days' | 'coverage-days';
  originalsOnly?: boolean;
}

export function PlanningDaysHistoryRows({ years, months, history, sourcedCosts, scenarioMonths, indicator, originalsOnly = false }: DaysProps) {
  return years.map(year => {
    // Closed historical references retain their historical methodology. Later years
    // use the same saved/simulated monthly sheet as the selected plan.
    const sheetReference = year >= 2026 && scenarioMonths !== undefined;
    const calendar = (target: number) => sheetReference
      ? scenarioYearMonths(scenarioMonths, history, target, {}, sourcedCosts)
      : planningHistoryCalendar(history, target, sourcedCosts);
    const rows = [...calendar(year), ...(indicator === 'coverage-days' ? calendar(year + 1) : [])];
    const financial = (month: number) => planningFinancialDaysAvailability(calculatePlanningFinancialDays(rows, year, month), !originalsOnly);
    const coverage = (month: number) => calculatePlanningCoverageDays(rows, year, month);
    const historical = (cell: MonthlyValueCell): MonthlyValueCell => ({ ...cell,
      provenance: (sheetReference ? `Hoja mensual ${year}, solo lectura. Stock final y salidas a costo ${originalsOnly ? 'de las fuentes originales y proyecciones automáticas' : 'del plan guardado o escenario disponible'}. `
        : `Referencia histórica ${year}, solo lectura. Stock final histórico. Salidas a costo de las fuentes mensuales de Toolbox cuando están disponibles, también para el año siguiente; histórico BigQuery para los demás meses. Los costos pendientes de Toolbox no se sustituyen por otra fuente. `) + cell.provenance,
    });
    const periods = indicator === 'financial-days' ? planningFinancialPeriodCells(financial) : planningCoveragePeriodCells(coverage);
    return <MonthlyPlanningReferenceRow key={year} row={{ id: `${year}-${indicator}`, label: String(year), months,
      description: indicator === 'financial-days' ? PLANNING_FINANCIAL_DAYS_FORMULA : PLANNING_COVERAGE_DAYS_FORMULA,
      attributes: { 'data-history-indicator': indicator, 'data-history-year': year },
      cells: months.map(month => historical(indicator === 'financial-days' ? planningFinancialDaysCell(financial(month)) : planningCoverageDaysCell(coverage(month)))),
      periodCells: { 1: historical(periods[1]), 2: historical(periods[2]), year: historical(periods.year) },
    }} />;
  });
}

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
      description: 'Referencia de ' + year + ': ' + label + (indicator === 'margin' ? ' (%)' : '') + ', solo lectura', months, semester,
      attributes: { 'data-history-indicator': indicator, 'data-history-year': year },
      cells: months.map((month) => {
        const result = read(month, indicator);
        return { kind: 'value', value: result.value, unit: indicator === 'margin' ? 'margin' : 'money',
          originData: ['sales', 'margin', 'cost'].includes(indicator) ? planningActualOrigin(result.value, result.reason) : undefined,
          emptyLabel: result.comparable ? 'Sin dato' : 'No comparable',
          provenance: label + ': ' + MONTHS[month - 1] + ' ' + year + '. ' + result.reason };
      }),
    }} />;
  });
}
