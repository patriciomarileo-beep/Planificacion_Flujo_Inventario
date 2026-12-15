'use client';

import type { AnnualPlanMonth } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { useAccountingMargin } from '../compartido/use-accounting-margin';
import type { CalendarScenarioMonth } from '../compartido/scenario-year';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import { royaltyRow } from './royalty-row';

interface Props {
  brand: string;
  className: string;
  year: number;
  months: number[];
  calendar: CalendarScenarioMonth[];
  sales: (month: number) => number | null;
  savedMonths: AnnualPlanMonth[];
}

export function historicalRoyaltySource(source: AccountingMarginResponse | null, accounting: AccountingMarginResponse | null,
  year: number, calendar: CalendarScenarioMonth[], sales: (month: number) => number | null, savedMonths: AnnualPlanMonth[]) {
  return source && { ...source, months: source.months.map(point => {
    const row = calendar.find(item => item.month === point.month);
    const saved = savedMonths.find(item => item.year === year && item.month === point.month);
    if (!saved || row?.actual) return point;
    const sale = sales(point.month);
    const accountingAmount = accounting?.months.find(item => item.month === point.month)?.value;
    const derived = typeof saved.royalty === 'number' && Number.isFinite(saved.royalty) ? saved.royalty
      : typeof accountingAmount === 'number' && sale !== null && sale !== 0 && typeof row?.margin === 'number'
        ? accountingAmount / sale * 100 - row.margin : null;
    return { ...point, value: derived !== null && sale !== null ? derived * sale / 100 : null, derived: true, records: 1 };
  }) };
}

export function RoyaltyHistoryRow({ brand, className, year, months, calendar, sales, savedMonths }: Props) {
  const royalty = useAccountingMargin(true, brand, className, year, 'royalty');
  const needsAccounting = savedMonths.some(item => item.year === year && (item.royalty === null || item.royalty === undefined));
  const accounting = useAccountingMargin(needsAccounting, brand, className, year);
  const salesSeries = months.map(month => ({ month, value: sales(month) }));
  const source = historicalRoyaltySource(royalty.response, accounting.response, year, calendar, sales, savedMonths);
  const row = royaltyRow(source, year, salesSeries);
  const error = royalty.error || accounting.error;
  return <>
    <MonthlyPlanningReferenceRow row={{ id: `${year}-royalty`, label: String(year), months,
      description: `Royalty ${year}, solo lectura. Totales ponderados por venta.`, cells: row.cells,
      periodCells: row.periodCells, attributes: { 'data-history-indicator': 'royalty', 'data-history-year': year } }} />
    {error && <tr><td colSpan={16} role="alert">No se pudo cargar la comparación de royalty {year}.{' '}
      <button type="button" onClick={() => { royalty.retry(); accounting.retry(); }}>Reintentar</button></td></tr>}
  </>;
}
