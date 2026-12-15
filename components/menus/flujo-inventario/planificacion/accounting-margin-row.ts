import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { accountingMarginMonthOrigin, accountingMarginPercent, accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { MonthlyReadonlyRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod, SemesterSeries } from '../compartido/semester-totals';

export function accountingMarginRow(response: AccountingMarginResponse | null, year: number, months: readonly number[], sales: SemesterSeries, showWhenEmpty = false): MonthlyReadonlyRow | null {
  const source = response?.year === year && response.scenario === `${year}E` ? response : null;
  const points = months.map(month => source?.months.find(row => row.month === month));
  const monthlySales = months.map(month => {
    const matches = sales.filter(row => row.month === month);
    return { month, value: matches.length === 1 ? matches[0].value : null };
  });
  const historical = source?.months.some(point => point.scenario === String(year));
  const description = `(SUM(MARGEN_CONTABILIDAD) / Venta neta proyectada) × 100 · ${historical ? `ANO_2 = ${year}, sin filtro de origen.` : `Prioridad ORIGEN_DATO = REAL de ANO_2 = ${year}E; sin valor REAL del mes, ANO_2 = ${year}FR; sin ambos, ANO_2 = ${year}_E. FR y _E sin filtro de origen.`} Si se modifica Royalty, margen contable = margen estimado + royalty con signo · Solo lectura`;
  const origin = source ? `${source.brand} / ${source.className}. Fuente: ${source.table}.` : 'Consultando Toolbox.';
  const monthOrigin = (month: number) => accountingMarginMonthOrigin(source?.months.find(row => row.month === month), year, source?.executionDate ?? null);
  const finite = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
  const cell = (amount: number | null | undefined, sale: number | null | undefined, period: string, missingLabel: string, details = ''): MonthlyValueCell => {
    const ratio = accountingMarginPercent(amount, sale);
    const invalid = sale === 0 || (finite(amount) && finite(sale) && ratio === null);
    return { kind: 'value', value: invalid ? null : ratio, unit: 'margin',
      emptyLabel: finite(amount) && invalid ? '—' : missingLabel,
      provenance: `${description}. ${period}. ${origin} ${details} Margen contable: ${finite(amount) ? amount : 'Pendiente'} MM CLP. Venta neta proyectada: ${finite(sale) ? sale : 'Pendiente'} MM CLP. `
        + (sale === 0 ? 'No calculable: venta neta proyectada cero.' : 'Importes sin redondeo previo; se recalcula al editar la venta.') };
  };
  const periodCell = (period: PlanningPeriod) => {
    const total = accountingMarginPeriod(source, year, monthlySales, period);
    const origins = [...new Set(total.months.map(monthOrigin))].join(' ');
    const result = cell(total.amount, total.sales, period === 'year' ? `Total ${year}` : `Total H${period} ${year}`, source ? 'Sin dato' : 'Pendiente', origins);
    return { ...result, provenance: result.provenance + ` Se utilizan ${total.count} de ${total.expected} meses con margen contable y venta disponibles. Meses incluidos: ${total.months.join(', ') || 'ninguno'}.` };
  };
  const cells = points.map((point, index) => cell(point?.value, monthlySales[index].value, `Mes ${months[index]}/${year}`, source ? 'Sin dato' : 'Pendiente', monthOrigin(months[index])));
  if (!showWhenEmpty && !cells.some(point => finite(point.value) && point.value > 0) && !source?.months.some(point => point.manual)) return null;
  return { id: 'accounting-margin', label: 'Margen Contable (%)', unit: '%', hideUnit: true, kind: 'calculated', description, cells,
    periodCells: { 1: periodCell(1), 2: periodCell(2), year: periodCell('year') },
  };
}
