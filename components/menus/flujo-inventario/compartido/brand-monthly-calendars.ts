import type { AnnualInventoryPlan } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { InventoryReceiptsResponse } from '../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import { inventoryReceiptValues } from '../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import { defaultToolboxSalesScenario, toolboxScenarioSales, toolboxScenarioCosts, toolboxScenarioMargins } from '../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { ToolboxSalesResponse, SourcedSalesValues } from '../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { buildProjectionContext, simulateInventory } from './projection-model';
import type { ScenarioMonth } from './projection-model';
import type { InventoryMonth } from './demo-data';
import { scenarioYearMonths } from './scenario-year';
import { isIncludedInventoryClass } from '../../../../lib/menus/flujo-inventario/compartido/inventory-class-filter';

export interface ClassHistoryCalendar { className: string; rows: InventoryMonth[] }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

// Run the same monthly-sheet engine separately for each class. Add monetary
// balances and flows before calculating ratios; never add or average class days.
export function brandMonthlyCalendars({ brand, years, history, plans, sources, receipts, boundary, missingAsZero = false }: {
  brand: string; years: readonly number[]; history: readonly ClassHistoryCalendar[]; plans: readonly AnnualInventoryPlan[];
  sources: readonly ToolboxSalesResponse[]; receipts: InventoryReceiptsResponse | null; boundary: { year: number; month: number }; missingAsZero?: boolean;
}) {
  const selectedYears = [...new Set(years)].sort((a, b) => a - b);
  const saved = plans.filter(plan => plan.brand === brand && !plan.className.startsWith('__') && isIncludedInventoryClass(plan.className));
  const source = [...new Map(sources.filter(row => row.brand === brand && row.className === '__TOTAL_BRAND__').map(row => [row.year, row])).values()];
  const receiptSource = receipts?.brand === brand && receipts.className === '__TOTAL_BRAND__' ? receipts : null;
  const classNames = [...new Set([...history.map(row => row.className), ...saved.map(row => row.className),
    ...source.flatMap(row => row.classes?.map(group => group.className) ?? []), ...(receiptSource?.classes?.map(row => row.className) ?? [])])]
    .filter(name => name && !name.startsWith('__') && isIncludedInventoryClass(name));
  const throughYear = Math.max(...selectedYears);
  const classes = classNames.map(className => {
    const classHistory = history.filter(group => group.className === className).flatMap(group => group.rows);
    const sales: SourcedSalesValues = {}, costs: SourcedSalesValues = {}, margins: SourcedSalesValues = {};
    for (const response of source) {
      const group = response.classes?.find(row => row.className === className);
      const selected = group ? { ...response, className, scenarios: group.scenarios } : null;
      const scenario = defaultToolboxSalesScenario(selected);
      const classSales = toolboxScenarioSales(selected, scenario, response.year, boundary);
      const classCosts = toolboxScenarioCosts(selected, scenario, response.year, boundary);
      if (response.classes && !group) {
        // An explicitly enumerated source without this class contributes zero
        // only where its brand total is available; missing totals stay pending.
        for (const [values, totals] of [[classSales, toolboxScenarioSales(response, defaultToolboxSalesScenario(response), response.year, boundary)],
          [classCosts, toolboxScenarioCosts(response, defaultToolboxSalesScenario(response), response.year, boundary)]] as const) {
          for (const [key, point] of Object.entries(totals)) values[key] = { value: finite(point.value) ? 0 : null, origin: 'Clase sin registros en Toolbox' };
        }
      }
      Object.assign(sales, classSales); Object.assign(costs, classCosts);
      Object.assign(margins, toolboxScenarioMargins(selected, scenario, response.year, boundary));
    }
    const receiptGroup = receiptSource?.classes?.find(row => row.className === className);
    const receiptValues = receiptSource ? inventoryReceiptValues({ ...receiptSource, className,
      months: receiptGroup?.months ?? (receiptSource.months.map(row => ({ ...row, value: row.value === null ? null : 0 }))) }) : {};
    const context = buildProjectionContext(classHistory);
    const simulation = simulateInventory(context, { growth: 0, margin: context.suggestedMargin, manualOpening: null,
      salesBases: {}, receipts: {}, adjustments: {}, throughYear, savedMonths: saved.filter(plan => plan.className === className).flatMap(plan => plan.months),
      sourcedSales: sales, sourcedCosts: costs, sourcedMargins: margins, sourcedReceipts: receiptValues });
    return { className, months: selectedYears.flatMap(year => scenarioYearMonths(simulation.months, classHistory, year, sales, costs, margins, receiptValues)) };
  });
  const months = selectedYears.flatMap(year => Array.from({ length: 12 }, (_, index): ScenarioMonth => {
    const month = index + 1;
    const points = classes.map(group => group.months.find(row => row.year === year && row.month === month));
    const sum = (field: 'opening' | 'closing' | 'sales' | 'cost' | 'receipts' | 'adjustments') => {
      const values = points.map(row => row?.[field]);
      if (!values.length || (!missingAsZero && !values.every(finite))) return null;
      const value = values.reduce<number>((total, amount) => total + (finite(amount) ? amount : 0), 0);
      return finite(value) ? value : null;
    };
    const opening = sum('opening'), closing = sum('closing'), sales = sum('sales'), cost = sum('cost'), receipts = sum('receipts'), adjustments = sum('adjustments');
    const margin = sales !== null && sales !== 0 && cost !== null ? (1 - cost / sales) * 100 : null;
    const missingDetails = missingAsZero ? classes.flatMap((group, index) => {
      const fields = (['opening', 'closing', 'sales', 'cost', 'receipts', 'adjustments'] as const).filter(field => !finite(points[index]?.[field]));
      return fields.length ? [`${group.className}: ${fields.join(', ')}`] : [];
    }) : [];
    const origin = `Hoja mensual consolidada · ${classes.length} clases · ${month}/${year} · Importes sin redondear`
      + (missingDetails.length ? ` · Datos faltantes considerados cero: ${missingDetails.join('; ')}` : '');
    return { year, month, phase: year < boundary.year + 1 ? 'bridge' : 'projection', readOnly: true, opening, closing, sales, cost, receipts, adjustments,
      margin: finite(margin) ? margin : null, salesOrigin: origin, costOrigin: origin, marginOrigin: origin, receiptsOrigin: origin,
      sourceLabel: origin, missing: missingDetails.length ? missingDetails.map(detail => `Datos faltantes considerados cero: ${detail}`)
        : closing === null || cost === null ? ['Saldos o costos pendientes en una o más clases.'] : [] };
  }));
  return { classes, months };
}
