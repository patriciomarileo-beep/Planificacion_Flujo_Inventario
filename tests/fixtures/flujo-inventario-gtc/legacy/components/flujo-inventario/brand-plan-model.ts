import { toolboxMarginBase, toolboxSalesValues } from '../../../../../../lib/menus/flujo-inventario/compartido/inventory-budget';
import type { BrandPlanClassSource, BrandPlanSource } from '../../../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { buildProjectionContext, simulateInventory } from './projection-model';
import type { ScenarioMonth, SimulationInputs } from './projection-model';
import { calculateProjectedFinancialDays } from './projected-financial-days';

export type BrandMetric = 'sales' | 'toolbox' | 'variation' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing' | 'days';
export interface BrandClassPlan {
  className: string;
  included: boolean;
  reasons: string[];
  warnings: string[];
  months: ScenarioMonth[];
  source: BrandPlanClassSource;
  basePeriod: string | null;
}
const fields = ['opening', 'sales', 'receipts', 'adjustments', 'cost', 'closing'] as const;
const finite = (value: number | null | undefined): value is number => value !== null && value !== undefined && Number.isFinite(value);
const normalize = (value: string) => value.trim().toUpperCase();
const match = (months: ScenarioMonth[], year: number, month: number) => {
  const rows = months.filter((row) => row.year === year && row.month === month);
  return rows.length === 1 ? rows[0] : null;
};
const strictSum = (values: Array<number | null | undefined>): number | null => {
  if (values.length === 0 || !values.every(finite)) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Number.isFinite(total) ? total : null;
};
const ratio = (sales: number | null, cost: number | null) => sales !== null && sales > 0 && cost !== null
  ? (sales - cost) / sales * 100 : null;
const originalSale = (plan: BrandClassPlan, month: number) => {
  const row = plan.source.budget?.rows.find((item) => item.month === month);
  return row && (row.status === 'available' || row.status === 'zero') ? row.sales : null;
};
export function buildBrandReferencePlan(source: BrandPlanSource, expectedClasses: string[] = []) {
  const names = [...new Set([...expectedClasses, ...source.classes.map((item) => item.className)].map(normalize))]
    .sort((a, b) => a.localeCompare(b, 'es-CL'));
  const classes: BrandClassPlan[] = names.map((className) => {
    const matches = source.classes.filter((item) => normalize(item.className) === className);
    const item = matches[0] ?? { className, history: [], budget: null, warnings: [], blocked: ['Clase del catálogo sin datos en esta lectura.'] };
    const context = buildProjectionContext(item.history);
    const inputs: SimulationInputs = {
      growth: 0, margin: context.suggestedMargin, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {},
      yearSalesBase: { year: 2027, origin: 'Toolbox 2027_E', values: toolboxSalesValues(item.budget) },
      yearMarginBase: toolboxMarginBase(item.budget, { choice: 'pending', historical: context.suggestedMargin, manual: null }),
    };
    const simulation = simulateInventory(context, inputs);
    const selected = simulation.months.filter((row) => row.year === 2027);
    const reasons = [...item.blocked];
    if (matches.length > 1) reasons.push('Clase repetida en la respuesta; no se duplica su importe.');
    if (!context.base) reasons.push('Sin cierre histórico candidato para iniciar el escenario.');
    if (!item.budget || item.budget.availability === 'missing') reasons.push('Sin referencia Toolbox 2027_E.');
    const pending = selected.filter((row) => fields.some((field) => !finite(row[field])));
    if (selected.length !== 12 || pending.length > 0) reasons.push('Meses 2027 pendientes: ' + pending.map((row) =>
      String(row.month) + ' (' + row.missing.join(', ') + ')').join('; '));
    const warnings = [...context.baseWarnings, ...item.warnings];
    if (simulation.months.some((row) => finite(row.closing) && row.closing < 0)) warnings.push('El escenario de referencia contiene stock negativo.');
    return { className, included: reasons.length === 0, reasons, warnings, months: simulation.months,
      source: item, basePeriod: context.base ? String(context.base.month) + '/' + String(context.base.year) : null };
  });
  const included = classes.filter((item) => item.included);
  const months: ScenarioMonth[] = Array.from({ length: 36 }, (_, index) => {
    const year = 2027 + Math.floor(index / 12), month = index % 12 + 1;
    const rows = included.map((item) => match(item.months, year, month));
    const totals = Object.fromEntries(fields.map((field) => [field, strictSum(rows.map((row) => row?.[field]))])) as Record<typeof fields[number], number | null>;
    return { year, month, phase: 'projection', ...totals, margin: ratio(totals.sales, totals.cost),
      marginOrigin: 'Razón sobre importes consolidados', salesOrigin: 'Suma de clases incluidas',
      receiptsOrigin: 'Sugerencias históricas de las mismas clases', missing: fields.filter((field) => totals[field] === null) };
  });
  const warnings: string[] = [];
  for (let index = 1; index < months.length; index++) {
    const current = months[index], previous = months[index - 1];
    if (finite(current.opening) && finite(previous.closing) && Math.abs(current.opening - previous.closing) > 0.000001) {
      warnings.push('Continuidad pendiente en ' + current.year + '-' + current.month);
    }
  }
  for (const row of months) {
    if (fields.every((field) => finite(row[field])) && Math.abs(row.closing! - row.opening! - row.receipts!
      - row.adjustments! + row.cost!) > included.length * 0.005 + 0.000001) warnings.push('Revisar conciliación de ' + row.year + '-' + row.month);
  }
  const yearRows = months.filter((row) => row.year === 2027);
  const sales = strictSum(yearRows.map((row) => row.sales)), cost = strictSum(yearRows.map((row) => row.cost));
  return { classes, included, excluded: classes.filter((item) => !item.included), months,
    partial: included.length !== classes.length || classes.length === 0,
    summary: { sales, margin: ratio(sales, cost), receipts: strictSum(yearRows.map((row) => row.receipts)), closing: yearRows[11]?.closing ?? null },
    warnings };
}
export type BrandReferencePlan = ReturnType<typeof buildBrandReferencePlan>;
export function brandFinancialDays(plan: BrandReferencePlan, month: number, classPlan?: BrandClassPlan) {
  const excluded = classPlan ? classPlan.included ? [] : [classPlan] : plan.excluded;
  const pendingReasons = excluded.map(item => 'Clase pendiente: ' + item.className + '. ' + item.reasons.join(' '));
  return calculateProjectedFinancialDays(classPlan?.months ?? plan.months, 2027, month, {
    scope: classPlan ? classPlan.className + ' completa' : 'Total Marca de referencia: ' + plan.included.map(item => item.className).join(', ') + '; no incorpora ediciones manuales de otras clases',
    pendingReasons,
  });
}
export function brandMetric(plan: BrandReferencePlan, metric: BrandMetric, month: number, classPlan?: BrandClassPlan): number | null {
  if (classPlan && !classPlan.included) return null;
  const months = classPlan?.months ?? plan.months;
  const row = match(months, 2027, month);
  if (metric === 'toolbox' || metric === 'variation') {
    const base = classPlan ? originalSale(classPlan, month) : strictSum(plan.included.map((item) => originalSale(item, month)));
    if (metric === 'toolbox') return base;
    return finite(base) && base > 0 && finite(row?.sales) ? (row.sales - base) / base * 100 : null;
  }
  if (metric === 'days') return brandFinancialDays(plan, month, classPlan).value;
  if (metric === 'margin') return row ? ratio(row.sales, row.cost) : null;
  return row?.[metric] ?? null;
}

