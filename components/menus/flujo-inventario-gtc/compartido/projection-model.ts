import type { InventoryMonth } from './demo-data';
import { meanReceiptForMonth, HISTORICAL_MEAN_RECEIPT_METHOD } from './general-receipt-forecast';
import type { HistoricalMeanReceiptProjection } from './general-receipt-forecast';
import type { SourcedSalesValues, SalesMarginBases } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';

export const INVENTORY_ADJUSTMENT_FORMULA = 'Stock final proyectado - Stock inicial - Ingresos previstos + Salidas a costo';

export function calculateInventoryAdjustment(closing: number | null | undefined, opening: number | null | undefined,
  receipts: number | null | undefined, cost: number | null | undefined): number | null {
  if (closing === null || closing === undefined || opening === null || opening === undefined
    || receipts === null || receipts === undefined || cost === null || cost === undefined
    || ![closing, opening, receipts, cost].every(Number.isFinite)) return null;
  const result = closing - opening - receipts + cost;
  if (!Number.isFinite(result)) return null;
  // Suppress floating-point cancellation noise without rounding genuine monetary differences.
  const tolerance = Number.EPSILON * 8 * Math.max(1, Math.abs(closing), Math.abs(opening), Math.abs(receipts), Math.abs(cost));
  return Math.abs(result) <= tolerance ? 0 : result;
}

export interface MonthlyReference {
  value: number;
  year: number;
  month: number;
}

export interface ProjectionContext {
  base: InventoryMonth | null;
  baseWarnings: string[];
  salesReferences: Record<number, MonthlyReference>;
  receiptReferences: Record<number, MonthlyReference>;
  suggestedMargin: number | null;
  marginMonths: number;
}

export interface SimulationInputs {
  /** Explicit opt-in for the authorized general 2026 monthly historical mean, never a GT anchor. */
  generalReceiptForecast?: HistoricalMeanReceiptProjection;
  /** Automatic V2 may only consume original sources and explicit local assumptions. */
  originalSourcesOnly?: boolean;
  startAfter?: { year: number; month: number };
  /** Optional calendar bounds only; aggregate defaults, arithmetic and rounding remain unchanged. */
  period?: { startYear: number; endYear: number };
  // Opt-in contract for local detailed plans; the aggregate path keeps its defaults.
  localPlan?: { startYear: number; endYear: number; openingOverrides?: Record<number, number | null>;
    businessTotals?: Record<string, { sales: number | null; cost: number | null; margin: number | null }> };
  growth: number | null;
  margin: number | null;
  manualMargin?: boolean;
  manualOpening: number | null;
  salesBases: Record<number, number>;
  receipts: Record<string, number | null>;
  adjustments: Record<string, number | null>;
  savedMonths?: ScenarioMonth[];
  businessTotals?: Record<string, { sales: number | null; cost: number | null; margin: number | null }>;
  monthlySales?: Record<string, number>;
  monthlyMargins?: Record<string, number>;
  monthlyCosts?: Record<string, number>;
  salesMarginBases?: SalesMarginBases;
  sourcedSales?: SourcedSalesValues;
  sourcedCosts?: SourcedSalesValues;
  sourcedMargins?: SourcedSalesValues;
  yearSalesBase?: { year: number; origin: string; values: Record<number, number | null> };
  yearMarginBase?: { year: number; origin: string; values: Record<number, number | null>; origins?: Record<number, string> };
}

export interface ScenarioMonth {
  readOnly?: boolean;
  sourceLabel?: string;
  year: number;
  month: number;
  phase: 'bridge' | 'projection';
  opening: number | null;
  sales: number | null;
  receipts: number | null;
  adjustments: number | null;
  cost: number | null;
  costOrigin?: string;
  margin: number | null;
  marginOrigin?: string;
  closing: number | null;
  salesOrigin: string;
  receiptsOrigin: string;
  receiptEstimateMethod?: typeof HISTORICAL_MEAN_RECEIPT_METHOD;
  missing: string[];
}

export interface SimulationResult {
  months: ScenarioMonth[];
  completed: InventoryMonth[];
}

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const finiteRound = (value: number): number | null => {
  const rounded = round(value);
  return Number.isFinite(rounded) ? rounded : null;
};
const keyOf = (year: number, month: number) => `${year}-${month}`;

export function buildProjectionContext(history: InventoryMonth[]): ProjectionContext {
  const observed = history
    .filter((row) => row.year <= 2026 && row.quality === 'observed')
    .sort((a, b) => a.year - b.year || a.month - b.month);
  const base = [...observed].reverse().find((row) => Number.isFinite(row.closing) && row.closing > 0) ?? null;
  const baseWarnings: string[] = [];
  if (base) {
    const previous = observed.find((row) => row.year * 12 + row.month === base.year * 12 + base.month - 1);
    if (!previous) baseWarnings.push('No hay un mes observado inmediatamente anterior para comprobar continuidad.');
    else if (Math.abs(base.opening - previous.closing) > 0.000001) {
      baseWarnings.push('La apertura del mes base no coincide con el cierre del mes anterior.');
    }
    baseWarnings.push('Cierre candidato: esta tabla no verifica de forma independiente el saldo de inventario.');
    if (history.some((row) => row.year <= 2026 && row.year * 12 + row.month > base.year * 12 + base.month)) {
      baseWarnings.push('Hay registros posteriores al cierre candidato; se tratarán como meses puente simulados, no como cierres confirmados.');
    }
  }

  const salesReferences: Record<number, MonthlyReference> = {};
  const receiptReferences: Record<number, MonthlyReference> = {};
  for (const row of [...observed].reverse()) {
    if (!salesReferences[row.month] && (row.salesEvidence ?? 0) > 0 && Number.isFinite(row.sales) && row.sales > 0) {
      salesReferences[row.month] = { value: row.sales, year: row.year, month: row.month };
    }
    if (!receiptReferences[row.month] && (row.receiptsEvidence ?? 0) > 0 && Number.isFinite(row.receipts) && row.receipts >= 0) {
      receiptReferences[row.month] = { value: row.receipts, year: row.year, month: row.month };
    }
  }

  const marginRows = [...observed].reverse()
    .filter((row) => (row.salesEvidence ?? 0) > 0 && Number.isFinite(row.sales) && row.sales > 0
      && Number.isFinite(row.cost) && row.cost >= 0 && row.cost <= row.sales)
    .slice(0, 12);
  const salesTotal = marginRows.reduce((total, row) => total + row.sales, 0);
  const costTotal = marginRows.reduce((total, row) => total + row.cost, 0);
  return {
    base,
    baseWarnings,
    salesReferences,
    receiptReferences,
    suggestedMargin: marginRows.length >= 6 && salesTotal > 0 ? round((1 - costTotal / salesTotal) * 100) : null,
    marginMonths: marginRows.length,
  };
}

export function simulateInventory(context: ProjectionContext, inputs: SimulationInputs): SimulationResult {
  if (inputs.originalSourcesOnly) inputs = { ...inputs, savedMonths: [] };
  const local = inputs.localPlan;
  // Local adjustments are explicit, so no rounding residual may be assigned to them.
  const finalizeAmount = local ? (value: number): number | null => Number.isFinite(value) ? value : null : finiteRound;
  if (local) {
    if (!Number.isInteger(local.startYear) || !Number.isInteger(local.endYear)
      || local.startYear < 2000 || local.endYear > 2100 || local.endYear < local.startYear) {
      return { months: [], completed: [] };
    }
    // Detailed selections never consume aggregate history, saved plans or Toolbox bases.
    context = { base: null, baseWarnings: [], salesReferences: {}, receiptReferences: {}, suggestedMargin: null, marginMonths: 0 };
    inputs = { localPlan: local, growth: null, margin: null, manualOpening: inputs.manualOpening,
      salesBases: {}, receipts: inputs.receipts, adjustments: inputs.adjustments,
      monthlySales: inputs.monthlySales, monthlyMargins: inputs.monthlyMargins, businessTotals: local.businessTotals };
  }
  const period = inputs.period;
  if (period && (!Number.isInteger(period.startYear) || !Number.isInteger(period.endYear)
    || period.startYear < 2000 || period.endYear > 2100 || period.endYear < period.startYear)) return { months: [], completed: [] };
  const months: ScenarioMonth[] = [];
  const completed: InventoryMonth[] = [];
  const openingValue = context.base?.closing ?? inputs.manualOpening;
  let closing = openingValue !== null && Number.isFinite(openingValue) && openingValue >= 0 ? openingValue : null;
  const originalStart = local ? local.startYear * 12 : inputs.startAfter ? inputs.startAfter.year * 12 + inputs.startAfter.month : context.base ? context.base.year * 12 + context.base.month : (period?.startYear ?? 2027) * 12;
  const savedMonths = new Map((inputs.savedMonths ?? []).map(row => [keyOf(row.year, row.month), row]));
  const startIndex = Math.min(originalStart, ...(inputs.savedMonths ?? []).map(row => row.year * 12 + row.month - 1));

  for (let index = startIndex; index < (local ? local.endYear + 1 : period ? period.endYear + 1 : 2030) * 12; index += 1) {
    const year = Math.floor(index / 12);
    const month = index % 12 + 1;
    const key = keyOf(year, month);
    if (local && month === 1 && Object.hasOwn(local.openingOverrides ?? {}, year)) {
      const manual = local.openingOverrides![year];
      closing = manual !== null && Number.isFinite(manual) && manual >= 0 ? manual : null;
    }
    const saved = savedMonths.get(key);
    const business = inputs.businessTotals?.[key];
    if (index < originalStart && !saved) continue;
    if (index === originalStart && !savedMonths.has(keyOf(Math.floor((index - 1) / 12), (index - 1) % 12 + 1))) {
      closing = openingValue !== null && Number.isFinite(openingValue) && openingValue >= 0 ? openingValue : null;
    }
    const phase = !local && !period && year < 2027 ? 'bridge' as const : 'projection' as const;
    const salesOverride = inputs.salesBases[month];
    const candidateSalesReference = context.salesReferences[month];
    const salesReference = candidateSalesReference?.year <= year ? candidateSalesReference : undefined;
    const salesBase = salesOverride !== undefined ? salesOverride : salesReference?.value;
    const manualReferenceYear = context.base?.year ?? 2026;
    const salesYear = salesOverride !== undefined ? manualReferenceYear : salesReference?.year;
    const growthValid = inputs.growth !== null && Number.isFinite(inputs.growth) && inputs.growth >= -100 && inputs.growth <= 200;
    const suggestedSales = salesBase !== undefined && Number.isFinite(salesBase) && salesBase >= 0 && salesYear !== undefined && growthValid
      ? finalizeAmount(salesBase * (1 + inputs.growth! / 100) ** (year - salesYear)) : null;
    const monthlySale = inputs.monthlySales?.[key];
    const yearBase = inputs.yearSalesBase?.year === year ? inputs.yearSalesBase : undefined;
    const baseValue = yearBase?.values[month];
    // Preserve source precision; display rounding must not change the annual Toolbox total.
    const sourced = inputs.sourcedSales?.[key];
    const sourceSales = sourced ? sourced.value !== null && Number.isFinite(sourced.value) ? sourced.value : null
      : yearBase ? baseValue !== null && baseValue !== undefined && Number.isFinite(baseValue) && baseValue >= 0 ? baseValue : null : suggestedSales;
    const sales = business ? business.sales : monthlySale === undefined ? sourceSales
      : Number.isFinite(monthlySale) && monthlySale >= 0 ? finalizeAmount(monthlySale) : null;
    const receiptEstimate = inputs.originalSourcesOnly && !local ? meanReceiptForMonth(inputs.generalReceiptForecast, year, month) : undefined;
    const receiptOverride = inputs.receipts[key];
    const candidateReceiptReference = inputs.originalSourcesOnly ? undefined : context.receiptReferences[month];
    const receiptReference = candidateReceiptReference && candidateReceiptReference.year <= year ? candidateReceiptReference : undefined;
    const receiptValue = receiptOverride !== undefined ? receiptOverride : receiptEstimate ? receiptEstimate.value : receiptReference?.value ?? (local || inputs.originalSourcesOnly ? null : 0);
    const receipts = receiptValue !== null && Number.isFinite(receiptValue) && receiptValue >= 0 ? receiptValue : null;
    const adjustmentOverride = inputs.adjustments[key];
    const adjustmentAssumption = adjustmentOverride === undefined ? local ? null : 0 : Number.isFinite(adjustmentOverride) ? adjustmentOverride : null;
    const yearMarginBase = inputs.yearMarginBase?.year === year ? inputs.yearMarginBase : undefined;
    const sourcedMargin = inputs.manualMargin ? undefined : inputs.sourcedMargins?.[key];
    const held = inputs.salesMarginBases?.[key];
    const heldMargin = held && held.sales !== null && held.sales !== 0 && held.cost !== null ? (1 - held.cost / held.sales) * 100 : null;
    const marginValue = held ? heldMargin : inputs.monthlyMargins?.[key] ?? (sourcedMargin ? sourcedMargin.value : yearMarginBase ? yearMarginBase.values[month] : inputs.margin);
    let marginOrigin = held ? 'Margen conservado al editar ventas después de un costo manual' : inputs.monthlyMargins?.[key] !== undefined ? 'Supuesto manual mensual'
      : sourcedMargin ? sourcedMargin.origin : yearMarginBase ? yearMarginBase.origins?.[month] ?? yearMarginBase.origin : inputs.manualMargin ? 'Supuesto manual general' : 'Supuesto general';
    let margin = marginValue !== null && Number.isFinite(marginValue) && (held || marginValue >= 0 && marginValue <= 100) ? marginValue : null;
    if (business) { margin = business.margin; marginOrigin = 'Margen ponderado de los negocios: (venta total - costo total) / venta total × 100'; }
    const sourcedCost = inputs.sourcedCosts?.[key];
    const manualCost = monthlySale !== undefined || held !== undefined || inputs.monthlyMargins?.[key] !== undefined || inputs.manualMargin === true;
    const useToolboxCost = sourcedCost !== undefined && !manualCost;
    const calculatedCost = sales !== null && margin !== null ? sales * (1 - margin / 100) : null;
    const costOverride = inputs.monthlyCosts?.[key];
    const cost = business ? business.cost : costOverride !== undefined ? Number.isFinite(costOverride) && costOverride >= 0 ? finalizeAmount(costOverride) : null
      : useToolboxCost ? sourcedCost.value !== null && Number.isFinite(sourcedCost.value) ? sourcedCost.value : null
      : calculatedCost !== null && Number.isFinite(calculatedCost) ? manualCost ? calculatedCost : finalizeAmount(calculatedCost) : null;
    if (costOverride !== undefined) {
      const impliedMargin = sales !== null && sales !== 0 && cost !== null ? (1 - cost / sales) * 100 : null;
      margin = impliedMargin !== null && Number.isFinite(impliedMargin) ? impliedMargin : null;
      marginOrigin = 'Derivado de Salidas a costo manual: (Venta neta proyectada - Salidas a costo) / Venta neta proyectada × 100';
    }
    const opening = closing;
    const missing: string[] = [];
    if (opening === null) missing.push('stock inicial o mes anterior');
    if (sales === null) missing.push(local ? 'venta planificada' : 'venta base o crecimiento');
    if (receipts === null) missing.push('ingresos previstos');
    if (cost === null) {
      if (local && margin === null) missing.push('margen planificado');
      else if (business) missing.push('detalle por negocio incompleto');
      else if (costOverride !== undefined) missing.push('salidas a costo manual');
      else if (useToolboxCost) missing.push('salidas a costo Toolbox');
      else if (sales !== null) missing.push('margen');
    }
    if (adjustmentAssumption === null) missing.push('ajustes');
    closing = opening !== null && receipts !== null && adjustmentAssumption !== null && cost !== null
      ? (receiptEstimate ? Number.isFinite(opening + receipts + adjustmentAssumption - cost) ? opening + receipts + adjustmentAssumption - cost : null
        : finalizeAmount(opening + receipts + adjustmentAssumption - cost)) : null;
    const adjustments = local || inputs.originalSourcesOnly ? adjustmentAssumption : calculateInventoryAdjustment(closing, opening, receipts, cost);
    if (closing === null && missing.length === 0) missing.push('resultado fuera de rango');
    const item: ScenarioMonth = {
      year, month, phase, opening, sales, receipts, adjustments, cost, closing, margin, marginOrigin,
      costOrigin: business ? 'Suma de salidas a costo por negocio' : costOverride !== undefined ? 'Salidas a costo manual mensual' : useToolboxCost ? sourcedCost.origin : manualCost ? `Venta neta proyectada × (1 - margen estimado / 100). ${marginOrigin}.` : 'Venta × (1 - margen / 100).',
      salesOrigin: business ? 'Suma de ventas por negocio' : monthlySale !== undefined ? `Supuesto mensual ${year}` : sourced ? sourced.origin : yearBase ? yearBase.origin : salesOverride !== undefined ? `Supuesto manual, base ${manualReferenceYear}` : salesReference ? `BigQuery ${salesReference.year}` : 'Sin referencia',
      receiptsOrigin: receiptOverride !== undefined ? 'Supuesto manual' : receiptEstimate ? receiptEstimate.origin : receiptReference ? `Patrón BigQuery ${receiptReference.year}` : inputs.originalSourcesOnly ? 'Pendiente: sin fuente de ingresos autorizada; no se utilizan planes guardados' : 'Sin datos de ingresos: 0',
      ...(receiptEstimate && receiptOverride === undefined ? { receiptEstimateMethod: HISTORICAL_MEAN_RECEIPT_METHOD } : {}),
      missing,
    };
    if (local) {
      item.sourceLabel = 'Escenario detallado local — No guardado en BigQuery';
      item.salesOrigin = 'Venta planificada manual del alcance seleccionado';
      item.receiptsOrigin = 'Ingresos planificados manuales; sin fuente automática';
      item.marginOrigin = 'Margen planificado manual del alcance seleccionado';
      item.costOrigin = 'Venta planificada × (1 - margen planificado / 100)';
    }
    if (saved) {
      const previousIndex = index - 1;
      const previousSaved = savedMonths.get(keyOf(Math.floor(previousIndex / 12), previousIndex % 12 + 1));
      item.readOnly = saved.readOnly;
      item.sourceLabel = 'Plan anual guardado en BigQuery · ' + (saved.readOnly ? 'Solo lectura' : 'Editable');
      item.phase = saved.phase;
      item.sales = saved.readOnly || (!business && monthlySale === undefined) ? saved.sales : sales;
      const editedMargin = business !== undefined || held !== undefined || inputs.monthlyMargins?.[key] !== undefined || inputs.manualMargin === true;
      item.margin = saved.readOnly || !editedMargin ? saved.margin : margin;
      item.receipts = saved.readOnly || receiptOverride === undefined ? saved.receipts : receipts;
      item.adjustments = saved.readOnly || adjustmentOverride === undefined ? saved.adjustments : adjustments;
      // A stored year has its own opening. An edit to the preceding stored month still carries forward.
      item.opening = saved.readOnly || !previousSaved || opening === previousSaved.closing ? saved.opening : opening;
      const editedCost = monthlySale !== undefined || editedMargin;
      const candidateCost = item.sales !== null && item.margin !== null ? item.sales * (1 - item.margin / 100) : null;
      item.cost = saved.readOnly ? saved.cost : business ? business.cost : costOverride !== undefined ? cost
        : !editedCost ? saved.cost : candidateCost !== null && Number.isFinite(candidateCost) ? candidateCost : null;
      if (!saved.readOnly && costOverride !== undefined) {
        const impliedMargin = item.sales !== null && item.sales !== 0 && item.cost !== null ? (1 - item.cost / item.sales) * 100 : null;
        item.margin = impliedMargin !== null && Number.isFinite(impliedMargin) ? impliedMargin : null;
        item.marginOrigin = 'Derivado de salidas a costo manual sobre la venta del plan guardado';
      }
      const unchanged = (['opening', 'sales', 'margin', 'receipts', 'adjustments', 'cost'] as const).every(field => item[field] === saved[field]);
      item.closing = unchanged ? saved.closing
        : item.opening !== null && item.receipts !== null && item.adjustments !== null && item.cost !== null
          ? finalizeAmount(item.opening + item.receipts + item.adjustments - item.cost) : null;
      item.missing = unchanged ? [...saved.missing] : [
        ...(item.opening === null ? ['stock inicial o mes anterior'] : []),
        ...(item.sales === null ? ['venta base'] : []), ...(item.margin === null ? ['margen'] : []),
        ...(item.receipts === null ? ['ingresos previstos'] : []), ...(item.adjustments === null ? ['ajustes'] : []),
        ...(item.closing === null ? ['cierre pendiente'] : []),
      ];
      const storedOrigin = (origin: string) => origin.startsWith('Plan guardado en BigQuery') ? origin : 'Plan guardado en BigQuery · ' + origin;
      item.salesOrigin = (!business && monthlySale === undefined) || saved.readOnly ? storedOrigin(saved.salesOrigin) : item.salesOrigin;
      item.receiptsOrigin = receiptOverride === undefined || saved.readOnly ? storedOrigin(saved.receiptsOrigin) : item.receiptsOrigin;
      if ((!editedMargin && costOverride === undefined) || saved.readOnly) item.marginOrigin = storedOrigin(saved.marginOrigin ?? 'Margen de la hoja');
      item.costOrigin = !saved.readOnly && (costOverride !== undefined || editedCost) ? item.costOrigin : storedOrigin(saved.costOrigin ?? 'Salidas a costo de la hoja');
      closing = item.closing;
    }
    months.push(item);
    if (item.closing !== null && item.sales !== null && item.receipts !== null && item.adjustments !== null && item.cost !== null && item.opening !== null) {
      completed.push({ year, month, opening: item.opening, receipts: item.receipts, adjustments: item.adjustments,
        sales: item.sales, margin: item.margin!, cost: item.cost, closing: item.closing,
        source: phase === 'bridge' ? 'bridge' : 'simulation' });
    }
  }
  return { months, completed };
}
