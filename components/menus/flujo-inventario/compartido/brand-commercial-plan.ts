import type { AnnualInventoryPlan } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { defaultToolboxSalesScenario, toolboxScenarioSales, toolboxScenarioCosts } from '../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { SourcedSalesValues, ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { TOTAL_BRAND_VALUE } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { isIncludedInventoryClass } from '../../../../lib/menus/flujo-inventario/compartido/inventory-class-filter';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const sum = (values: Array<number | null | undefined>): number | null => {
  if (!values.length || !values.every(finite)) return null;
  const result = values.reduce((total, value) => total + value, 0);
  return finite(result) ? result : null;
};

// Sum monetary amounts first. Saved percentages are never added or averaged.
export function brandCommercialPlan(brand: string, plans: readonly AnnualInventoryPlan[], sources: readonly ToolboxSalesResponse[],
  boundary: { year: number; month: number }) {
  const saved = plans.filter(plan => plan.brand === brand && !plan.className.startsWith('__') && isIncludedInventoryClass(plan.className));
  const responses = new Map(sources.filter(source => source.brand === brand && source.className === TOTAL_BRAND_VALUE)
    .map(source => [source.year, source]));
  const sales: SourcedSalesValues = {}, costs: SourcedSalesValues = {}, margins: SourcedSalesValues = {}, references: SourcedSalesValues = {};
  if (!saved.length) return { sales, costs, margins, references };
  const scopes = new Map<string, AnnualInventoryPlan>();
  for (const plan of saved) {
    const key = JSON.stringify([plan.year, plan.className]);
    if (scopes.has(key)) throw new Error('Hay más de un plan guardado para la misma clase y año.');
    scopes.set(key, plan);
  }
  const planFor = (year: number, className: string) => scopes.get(JSON.stringify([year, className]));
  const baseCache = new Map<string, { sales: SourcedSalesValues; cost: SourcedSalesValues }>();
  const base = (year: number, className: string) => {
    const key = JSON.stringify([year, className]);
    if (baseCache.has(key)) return baseCache.get(key)!;
    const response = responses.get(year);
    const group = response?.classes?.find(item => item.className === className);
    const source = response && group ? { ...response, className, scenarios: group.scenarios } : null;
    const scenario = defaultToolboxSalesScenario(source);
    const value = { sales: toolboxScenarioSales(source, scenario, year, boundary), cost: toolboxScenarioCosts(source, scenario, year, boundary) };
    // A class absent from an explicitly enumerated source contributes zero only to available totals.
    if (response?.classes && !group) {
      const totalScenario = defaultToolboxSalesScenario(response);
      for (const [field, totals] of [['sales', toolboxScenarioSales(response, totalScenario, year, boundary)],
        ['cost', toolboxScenarioCosts(response, totalScenario, year, boundary)]] as const) {
        value[field] = Object.fromEntries(Object.entries(totals).map(([month, point]) => [month,
          { value: finite(point.value) ? 0 : null, origin: 'Clase sin registros en el desglose de Toolbox' }]));
      }
    }
    baseCache.set(key, value); return value;
  };
  const years = new Set([...responses.keys(), ...saved.map(plan => plan.year)]);
  for (const year of years) {
    const classes = [...new Set([
      ...(responses.get(year)?.classes ?? []).map(group => group.className),
      ...(responses.get(year - 1)?.classes ?? []).map(group => group.className),
      ...saved.filter(plan => plan.year === year || plan.year === year - 1).map(plan => plan.className),
    ])].filter(isIncludedInventoryClass);
    const savedCount = classes.filter(className => planFor(year, className)).length;
    const origin = `Consolidado por clase · ${savedCount}/${classes.length} clases con plan guardado en BigQuery · Importes sin redondear`;
    for (let month = 1; month <= 12; month++) {
      const key = `${year}-${month}`;
      const amounts = classes.map(className => {
        const plan = planFor(year, className), stored = plan?.months.find(row => row.month === month);
        const previousPlan = planFor(year - 1, className);
        const previous = previousPlan?.months.find(row => row.month === month);
        return {
          sales: plan ? stored?.sales : base(year, className).sales[key]?.value,
          cost: plan ? stored?.cost : base(year, className).cost[key]?.value,
          reference: plan ? stored?.previousYearSales : previousPlan ? previous?.sales : base(year - 1, className).sales[`${year - 1}-${month}`]?.value,
        };
      });
      const sale = sum(amounts.map(row => row.sales)), cost = sum(amounts.map(row => row.cost));
      const margin = sale !== null && sale !== 0 && cost !== null ? (1 - cost / sale) * 100 : null;
      sales[key] = { value: sale, origin };
      costs[key] = { value: cost, origin };
      margins[key] = { value: finite(margin) ? margin : null, origin: 'Margen ponderado sobre venta y costo consolidados · ' + origin };
      references[key] = { value: sum(amounts.map(row => row.reference)),
        origin: 'Suma de referencias por clase: referencia guardada o venta del año anterior · ' + origin };
    }
  }
  return { sales, costs, margins, references };
}
