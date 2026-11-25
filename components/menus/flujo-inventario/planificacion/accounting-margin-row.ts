import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { accountingMarginMonthOrigin, accountingMarginPercent } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { MonthlyReadonlyRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod, SemesterSeries } from '../compartido/semester-totals';

export function accountingMarginRow(response: AccountingMarginResponse | null, year: number, months: readonly number[], sales: SemesterSeries): MonthlyReadonlyRow | null {
  const source = response?.year === year && response.scenario === `${year}E` ? response : null;
  const points = months.map(month => source?.months.find(row => row.month === month));
  const monthlySales = months.map(month => {
    const matches = sales.filter(row => row.month === month);
    return { month, value: matches.length === 1 ? matches[0].value : null };
  });
  const amounts = points.map((point, index) => ({ month: months[index], value: point?.value ?? null }));
  const description = `(SUM(MARGEN_CONTABILIDAD) / Venta neta proyectada) × 100 · Prioridad ORIGEN_DATO = REAL de ANO_2 = ${year}E; sin valor REAL del mes, ANO_2 = ${year}FR; sin ambos, ANO_2 = ${year}_E. FR y _E sin filtro de origen · Solo lectura`;
  const origin = source ? `${source.brand} / ${source.className}. Fuente: ${source.table}.` : 'Consultando Toolbox.';
  const monthOrigin = (month: number) => accountingMarginMonthOrigin(source?.months.find(row => row.month === month), year, source?.executionDate ?? null);
  const finite = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
  const cell = (amount: number | null | undefined, sale: number | null | undefined, period: string, missingLabel: string, details = ''): MonthlyValueCell => {
    const ratio = accountingMarginPercent(amount, sale);
    const invalid = sale === 0 || (finite(amount) && finite(sale) && ratio === null);
    return { kind: 'value', value: invalid ? null : ratio, unit: 'margin',
      emptyLabel: finite(amount) && invalid ? 'No calculable' : missingLabel,
      provenance: `${description}. ${period}. ${origin} ${details} Margen contable: ${finite(amount) ? amount : 'Pendiente'} MM CLP. Venta neta proyectada: ${finite(sale) ? sale : 'Pendiente'} MM CLP. `
        + (sale === 0 ? 'No calculable: venta neta proyectada cero.' : 'Importes sin redondeo previo; se recalcula al editar la venta.') };
  };
  const periodCell = (period: PlanningPeriod) => {
    const periodMonths = Array.from({ length: period === 'year' ? 12 : 6 }, (_, index) => index + (period === 2 ? 7 : 1));
    const included = periodMonths.flatMap(month => {
      const margins = amounts.filter(point => point.month === month), revenues = monthlySales.filter(point => point.month === month);
      const amount = margins[0]?.value, sale = revenues[0]?.value;
      return margins.length === 1 && revenues.length === 1 && finite(amount) && finite(sale) ? [{ month, amount, sale }] : [];
    });
    const numerator = included.length ? included.reduce((sum, point) => sum + point.amount, 0) : null;
    const denominator = included.length ? included.reduce((sum, point) => sum + point.sale, 0) : null;
    const origins = [...new Set(included.map(point => monthOrigin(point.month)))].join(' ');
    const result = cell(numerator, denominator, period === 'year' ? `Total ${year}` : `Total H${period} ${year}`, source ? 'Sin dato' : 'Pendiente', origins);
    return { ...result, provenance: result.provenance + ` Se utilizan ${included.length} de ${periodMonths.length} meses con margen contable y venta disponibles. Meses incluidos: ${included.map(point => point.month).join(', ') || 'ninguno'}.` };
  };
  const cells = points.map((point, index) => cell(point?.value, monthlySales[index].value, `Mes ${months[index]}/${year}`, source ? 'Sin dato' : 'Pendiente', monthOrigin(months[index])));
  if (!cells.some(point => finite(point.value) && point.value > 0)) return null;
  return { id: 'accounting-margin', label: 'Margen Contable (%)', unit: '%', hideUnit: true, kind: 'calculated', description, cells,
    periodCells: { 1: periodCell(1), 2: periodCell(2), year: periodCell('year') },
  };
}
