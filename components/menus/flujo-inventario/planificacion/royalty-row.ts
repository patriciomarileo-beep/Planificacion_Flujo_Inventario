import { accountingMarginMonthOrigin, accountingMarginPercent, accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { MonthlyReadonlyRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod, SemesterSeries } from '../compartido/semester-totals';

export function royaltyRow(response: AccountingMarginResponse | null, year: number, sales: SemesterSeries): MonthlyReadonlyRow {
  const source = response?.year === year && response.scenario === `${year}E` ? response : null;
  const description = 'Royalty con signo: Toolbox para REAL; para un plan guardado sin REAL, margen contable menos margen estimado; una edición manual tiene prioridad.';
  const cell = (amount: number | null | undefined, sale: number | null | undefined, detail: string): MonthlyValueCell => ({
    kind: 'value', value: accountingMarginPercent(amount, sale), unit: 'margin', showEmptyLabel: true, emptyLabel: '—',
    provenance: `${description} ${detail} Royalty: ${amount ?? 'Pendiente'} MM CLP. Venta: ${sale ?? 'Pendiente'} MM CLP.`,
  });
  const cells = sales.map(({ month, value: sale }) => {
    const point = source?.months.find(row => row.month === month);
    return { ...cell(point?.value, sale, accountingMarginMonthOrigin(point, year, source?.executionDate ?? null)),
      originData: !point?.manual && !point?.derived && point?.scenario === `${year}E` && point.records > 0 ? 'REAL' as const : undefined };
  });
  const periodCell = (period: PlanningPeriod) => {
    const result = accountingMarginPeriod(source, year, sales, period);
    return cell(result.amount, result.sales, `Meses incluidos: ${result.months.join(', ') || 'ninguno'} (${result.count}/${result.expected}).`);
  };
  return { id: 'royalty', label: 'Royalty %', unit: '%', hideUnit: true, kind: 'calculated', description, cells,
    periodCells: { 1: periodCell(1), 2: periodCell(2), year: periodCell('year') } };
}
