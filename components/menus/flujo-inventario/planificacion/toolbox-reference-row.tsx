import type { SemesterRule } from '../compartido/semester-totals';
import type { InventoryBudget } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import { MONTHS } from '../compartido/demo-data';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import { PLANNING_BUDGET_DESCRIPTION, PLANNING_BUDGET_LABEL, PLANNING_MARGIN_REFERENCE_LABEL } from '../compartido/planning-reference-labels';

export function ToolboxReferenceRow({ budget, months, kind = 'sales', scopeLabel, totalIndicator }: {
  budget: InventoryBudget | null; months: number[]; kind?: 'sales' | 'margin'; scopeLabel?: string; totalIndicator?: string;
}) {
  const isMargin = kind === 'margin';
  const sourcePoints = (kind: 'sales' | 'cost') => months.map((month) => {
    const row = budget?.rows.find((item) => item.month === month);
    const available = row && (row.status === 'available' || row.status === 'zero');
    const marginCompatible = row && (row.marginStatus === 'available' || (row.status === 'zero' && row.sales === 0 && row.costCandidate === 0));
    return { month, value: available && (!isMargin || marginCompatible) ? kind === 'sales' ? row.sales : row.costCandidate : null };
  });
  const semester: SemesterRule = isMargin ? { rule: 'margin', sales: sourcePoints('sales'), cost: sourcePoints('cost') }
    : { rule: 'sum', values: sourcePoints('sales') };
  return <MonthlyPlanningReferenceRow row={{
    months, semester,
    id: isMargin ? 'toolbox-margin' : 'toolbox-sales',
    label: isMargin ? PLANNING_MARGIN_REFERENCE_LABEL : PLANNING_BUDGET_LABEL,
    description: PLANNING_BUDGET_DESCRIPTION + '. ' + (isMargin ? 'Margen comercial provisional, no margen contable' : 'Venta neta estimada original') + ', solo lectura, no OP. ' + (scopeLabel ?? ''),
    attributes: { 'data-toolbox-reference': isMargin ? undefined : '2027_E',
      'data-toolbox-margin-reference': isMargin ? '2027_E' : undefined, 'data-total-indicator': totalIndicator },
    cells: months.map((month) => {
      const row = budget?.rows.find((item) => item.month === month);
      const amount = isMargin ? row?.commercialMarginPercent : row?.sales;
      const usable = row && (isMargin ? row.marginStatus === 'available' : row.status === 'available' || row.status === 'zero') && amount !== null && amount !== undefined;
      const help = PLANNING_BUDGET_DESCRIPTION + '. ' + MONTHS[month - 1] + ' 2027; ejecución ' + (budget?.executionDate ?? 'no disponible') + '. '
        + (isMargin ? (row?.marginReason ?? 'Sin margen comercial disponible.') + ' Referencia original sin editar; pendiente de validación de Hugo.'
          : usable ? row.records + ' registros; ' + row.zeroRecords + ' con venta cero. Importe original sin editar, en MM CLP según convención de la fuente. No equivale a OP.'
          : 'Referencia ausente, nula o inválida; no se reemplaza por cero.')
        + (amount === null || amount === undefined ? '' : ' Valor sin redondear: ' + new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(amount) + (isMargin ? '%' : ' MM CLP') + '.')
        + (scopeLabel ? ' ' + scopeLabel : '');
      return { kind: 'value', value: usable ? amount : null, unit: isMargin ? 'margin' : 'money',
        emptyLabel: isMargin ? 'No calculable' : 'Sin dato', provenance: help };
    }),
  }} />;
}
