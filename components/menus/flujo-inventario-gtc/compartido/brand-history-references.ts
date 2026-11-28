import { buildInventoryBudget } from '../../../../lib/menus/flujo-inventario/compartido/inventory-budget';
import type { InventoryBudget, BudgetQueryRow } from '../../../../lib/menus/flujo-inventario/compartido/inventory-budget';
import type { BrandPlanSource } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { availableHistoricalYears, historicalComparison, historicalMargin } from './planning-model';
import type { HistoricalIndicator } from './planning-model';
import type { BrandReferencePlan } from './brand-plan-model';
import { historicalGroupInventoryDays } from './historical-days';
import type { HistoricalDaysComparison } from './historical-days';

export function brandHistoricalYears(plan: BrandReferencePlan): number[] {
  return availableHistoricalYears(plan.included.flatMap((item) => item.source.history));
}
export function brandHistoricalComparison(plan: BrandReferencePlan, year: number, month: number, indicator: HistoricalIndicator): HistoricalDaysComparison {
  if (indicator === 'days') {
    if (plan.excluded.length > 0) return { value: null, comparable: true, status: 'pending', reason: 'Consolidado pendiente: no se excluyen clases silenciosamente. Clases no incluidas: ' + plan.excluded.map(item => item.className).join(', ') + '.' };
    return historicalGroupInventoryDays(plan.included.map(item => ({ label: item.className, history: item.source.history })), year, month);
  }
  const missing = (reason: string, comparable = true) => ({ value: null as number | null, reason, comparable });
  if (plan.included.length === 0) return missing('No hay clases incluidas para construir una referencia comparable.');
  const checks = plan.included.map((item) => ({ item,
    result: historicalComparison(item.source.history, year, month, indicator) }));
  const unavailable = checks.filter(({ result }) => result.value === null || !result.comparable);
  if (unavailable.length > 0) return missing('Se requieren las mismas clases incluidas. ' + unavailable.map(({ item, result }) =>
    item.className + ': ' + result.reason).join(' '), unavailable.every(({ result }) => result.comparable));
  const scope = 'Clases incluidas: ' + plan.included.map((item) => item.className).join(', ') + '. ';
  if (indicator === 'margin') {
    const sales = plan.included.reduce((sum, item) => sum + historicalComparison(item.source.history, year, month, 'sales').value!, 0);
    const cost = plan.included.reduce((sum, item) => sum + historicalComparison(item.source.history, year, month, 'cost').value!, 0);
    const value = historicalMargin(sales, cost);
    return value === null ? missing(scope + 'No hay margen agregado comparable.', false) : {
      value, comparable: true, reason: scope + 'Margen referencial desde ventas y costo agregados, no promedio de porcentajes. No es margen contable oficial.',
    };
  }
  const value = checks.reduce((sum, { result }) => sum + result.value!, 0);
  return Number.isFinite(value) ? { value, comparable: true,
    reason: scope + 'Suma de importes comparables del mismo mes. Referencia observada no certificada; ventas pueden contener fallback del SQL original.' }
    : missing(scope + 'Importe agregado no válido.', false);
}
export function brandToolboxReference(plan: BrandReferencePlan, source: BrandPlanSource): InventoryBudget | null {
  if (plan.included.length === 0 || !source.snapshotTime || !source.executionDate) return null;
  const budgets = plan.included.map((item) => item.source.budget);
  if (budgets.some((budget) => !budget || budget.brand !== source.brand || budget.year !== 2027
    || budget.scenario !== '2027_E' || budget.snapshotTime !== source.snapshotTime || budget.executionDate !== source.executionDate)) return null;
  const total = (values: Array<number | null | undefined>): number | null =>
    values.every((value): value is number => value !== null && value !== undefined && Number.isFinite(value))
      ? values.reduce((sum, value) => sum + value, 0) : null;
  const rows: BudgetQueryRow[] = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const matches = budgets.map((budget) => budget!.rows.filter((row) => row.month === month));
    // Missing or repeated months remain absent; they are not converted to a zero reference.
    if (matches.some((items) => items.length !== 1 || items[0].status === 'missing')) return {
      month, records: 0, nullRecords: 0, zeroRecords: 0, negativeRecords: 0, sales: null,
      costSigned: null, nullCostRecords: 0, positiveCostRecords: 0,
    };
    const items = matches.map((items) => items[0]);
    return { month, records: items.reduce((sum, row) => sum + row.records, 0),
      nullRecords: items.reduce((sum, row) => sum + row.nullRecords, 0),
      zeroRecords: items.reduce((sum, row) => sum + row.zeroRecords, 0),
      negativeRecords: items.reduce((sum, row) => sum + row.negativeRecords, 0),
      sales: items.every((row) => row.status === 'available' || row.status === 'zero') ? total(items.map((row) => row.sales)) : null,
      costSigned: total(items.map((row) => row.costSigned)),
      nullCostRecords: items.reduce((sum, row) => sum + row.nullCostRecords, 0),
      positiveCostRecords: items.reduce((sum, row) => sum + row.positiveCostRecords, 0) };
  });
  // This is a presentation-only reference object. No class value is sent to SQL.
  return buildInventoryBudget(source.brand, 'Total marca · referencia', {
    snapshotTime: source.snapshotTime, executionDate: source.executionDate,
    businesses: [...new Set(budgets.flatMap((budget) => budget!.businesses))].sort(),
  }, rows);
}
