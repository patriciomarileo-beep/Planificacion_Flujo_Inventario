'use client';

import type { AnnualPlanMonth } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { useAccountingMargin } from '../compartido/use-accounting-margin';
import type { CalendarScenarioMonth } from '../compartido/scenario-year';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import { accountingMarginRow } from './accounting-margin-row';
import { withRoyaltyOverrides } from './royalty-override';

export function AccountingMarginHistoryRow({ brand, className, year, months, calendar, sales, savedMonths }: {
  brand: string; className: string; year: number; months: number[]; calendar: CalendarScenarioMonth[];
  sales: (month: number) => number | null; savedMonths: AnnualPlanMonth[];
}) {
  const accounting = useAccountingMargin(true, brand, className, year, 'accounting-margin', true);
  const overrides = Object.fromEntries(savedMonths.filter(item => item.year === year && item.royaltyOverride !== null && item.royaltyOverride !== undefined)
    .map(item => [`${year}-${item.month}`, String(item.royaltyOverride)]));
  const effective = withRoyaltyOverrides(accounting.response, calendar.map(row => ({ ...row, sales: sales(row.month) })), overrides);
  const row = accountingMarginRow(effective, year, months, months.map(month => ({ month, value: sales(month) })), true)!;
  return <>
    <MonthlyPlanningReferenceRow row={{ id: `${year}-accounting-margin`, label: String(year), months,
      description: `Margen contable ${year}, solo lectura. Totales ponderados por venta.`, cells: row.cells,
      periodCells: row.periodCells, attributes: { 'data-history-indicator': 'accounting-margin', 'data-history-year': year } }} />
    {accounting.error && <tr><td colSpan={16} role="alert">No se pudo cargar la comparación de margen contable {year}.{' '}
      <button type="button" onClick={accounting.retry}>Reintentar</button></td></tr>}
  </>;
}
