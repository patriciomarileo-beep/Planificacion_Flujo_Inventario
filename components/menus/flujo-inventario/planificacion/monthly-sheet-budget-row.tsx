import type { MonthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import { MONTHS } from '../compartido/demo-data';

export function MonthlySheetBudgetRow({ data, months, kind = 'sales' }: {
  data: MonthlySheetCommercialData; months: readonly number[]; kind?: 'sales' | 'margin';
}) {
  const points = months.map(month => {
    const matches = data.budget.filter(row => row.month === month && row.year === data.year);
    return matches.length === 1 ? matches[0] : null;
  });
  const margin = kind === 'margin';
  const series = (field: 'sales' | 'cost') => months.map((month, index) => ({ month, value: points[index]?.[field] ?? null }));
  return <MonthlyPlanningReferenceRow row={{ id: margin ? 'sheet-budget-margin' : 'sheet-budget-sales', months: [...months],
    label: margin ? `Margen estimado (%) · ${data.year} PPTO` : `${data.year} PPTO (provisorio)`,
    description: 'Referencia mensual PPTO compartida con los tres recuadros de Reportería. Solo lectura.',
    attributes: margin ? { 'data-toolbox-margin-reference': `${data.year}_E` } : { 'data-toolbox-reference': `${data.year}_E` },
    semester: margin ? { rule: 'margin', sales: series('sales'), cost: series('cost') } : { rule: 'sum', values: series('sales') },
    cells: months.map((month, index) => ({ kind: 'value', value: points[index]?.[kind] ?? null, unit: margin ? 'margin' : 'money',
      emptyLabel: 'Sin dato', provenance: `${MONTHS[month - 1]} ${data.year}. PPTO de Hoja mensual. Misma referencia de Reportería. Fuente ${data.year}_E, ejecución ${data.budgetExecutionDate ?? 'no disponible'}.` })),
  }} />;
}
