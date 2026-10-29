import type { InventoryMonth } from './demo-data';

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
  growth: number | null;
  margin: number | null;
  manualOpening: number | null;
  salesBases: Record<number, number>;
  receipts: Record<string, number>;
  adjustments: Record<string, number>;
  monthlySales?: Record<string, number>;
  monthlyMargins?: Record<string, number>;
  yearSalesBase?: { year: number; origin: string; values: Record<number, number | null> };
  yearMarginBase?: { year: number; origin: string; values: Record<number, number | null>; origins?: Record<number, string> };
}

export interface ScenarioMonth {
  year: number;
  month: number;
  phase: 'bridge' | 'projection';
  opening: number | null;
  sales: number | null;
  receipts: number | null;
  adjustments: number | null;
  cost: number | null;
  margin: number | null;
  marginOrigin?: string;
  closing: number | null;
  salesOrigin: string;
  receiptsOrigin: string;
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
  const months: ScenarioMonth[] = [];
  const completed: InventoryMonth[] = [];
  const openingValue = context.base?.closing ?? inputs.manualOpening;
  let closing = openingValue !== null && Number.isFinite(openingValue) && openingValue >= 0 ? openingValue : null;
  const startIndex = context.base ? context.base.year * 12 + context.base.month : 2027 * 12;

  for (let index = startIndex; index < 2030 * 12; index += 1) {
    const year = Math.floor(index / 12);
    const month = index % 12 + 1;
    const key = keyOf(year, month);
    const phase = year < 2027 ? 'bridge' as const : 'projection' as const;
    const salesOverride = inputs.salesBases[month];
    const candidateSalesReference = context.salesReferences[month];
    const salesReference = candidateSalesReference?.year <= year ? candidateSalesReference : undefined;
    const salesBase = salesOverride !== undefined ? salesOverride : salesReference?.value;
    const manualReferenceYear = context.base?.year ?? 2026;
    const salesYear = salesOverride !== undefined ? manualReferenceYear : salesReference?.year;
    const growthValid = inputs.growth !== null && Number.isFinite(inputs.growth) && inputs.growth >= -100 && inputs.growth <= 200;
    const suggestedSales = salesBase !== undefined && Number.isFinite(salesBase) && salesBase >= 0 && salesYear !== undefined && growthValid
      ? finiteRound(salesBase * (1 + inputs.growth! / 100) ** (year - salesYear)) : null;
    const monthlySale = inputs.monthlySales?.[key];
    const yearBase = inputs.yearSalesBase?.year === year ? inputs.yearSalesBase : undefined;
    const baseValue = yearBase?.values[month];
    // Preserve source precision; display rounding must not change the annual Toolbox total.
    const sourceSales = yearBase ? baseValue !== null && baseValue !== undefined && Number.isFinite(baseValue) && baseValue >= 0 ? baseValue : null : suggestedSales;
    const sales = monthlySale === undefined ? sourceSales
      : Number.isFinite(monthlySale) && monthlySale >= 0 ? finiteRound(monthlySale) : null;
    const receiptOverride = inputs.receipts[key];
    const candidateReceiptReference = context.receiptReferences[month];
    const receiptReference = candidateReceiptReference?.year <= year ? candidateReceiptReference : undefined;
    const receiptValue = receiptOverride !== undefined ? receiptOverride : receiptReference?.value;
    const receipts = receiptValue !== undefined && Number.isFinite(receiptValue) && receiptValue >= 0 ? receiptValue : null;
    const adjustmentOverride = inputs.adjustments[key];
    const adjustments = adjustmentOverride === undefined ? 0 : Number.isFinite(adjustmentOverride) ? adjustmentOverride : null;
    const yearMarginBase = inputs.yearMarginBase?.year === year ? inputs.yearMarginBase : undefined;
    const marginValue = inputs.monthlyMargins?.[key] ?? (yearMarginBase ? yearMarginBase.values[month] : inputs.margin);
    const marginOrigin = inputs.monthlyMargins?.[key] !== undefined ? 'Supuesto manual mensual'
      : yearMarginBase ? yearMarginBase.origins?.[month] ?? yearMarginBase.origin : 'Supuesto general';
    const margin = marginValue !== null && Number.isFinite(marginValue) && marginValue >= 0 && marginValue <= 100 ? marginValue : null;
    const cost = sales !== null && margin !== null ? finiteRound(sales * (1 - margin / 100)) : null;
    const opening = closing;
    const missing: string[] = [];
    if (opening === null) missing.push('stock inicial o mes anterior');
    if (sales === null) missing.push('venta base o crecimiento');
    if (receipts === null) missing.push('ingresos previstos');
    if (cost === null && sales !== null) missing.push('margen');
    if (adjustments === null) missing.push('ajustes');
    closing = opening !== null && receipts !== null && adjustments !== null && cost !== null
      ? finiteRound(opening + receipts + adjustments - cost) : null;
    if (closing === null && missing.length === 0) missing.push('resultado fuera de rango');
    const item: ScenarioMonth = {
      year, month, phase, opening, sales, receipts, adjustments, cost, closing, margin, marginOrigin,
      salesOrigin: monthlySale !== undefined ? `Supuesto mensual ${year}` : yearBase ? yearBase.origin : salesOverride !== undefined ? `Supuesto manual, base ${manualReferenceYear}` : salesReference ? `BigQuery ${salesReference.year}` : 'Sin referencia',
      receiptsOrigin: receiptOverride !== undefined ? 'Supuesto manual' : receiptReference ? `Patrón BigQuery ${receiptReference.year}` : 'Sin referencia',
      missing,
    };
    months.push(item);
    if (closing !== null && sales !== null && receipts !== null && adjustments !== null && cost !== null && opening !== null) {
      completed.push({ year, month, opening, receipts, adjustments, sales, margin: margin!, cost, closing,
        source: phase === 'bridge' ? 'bridge' : 'simulation' });
    }
  }
  return { months, completed };
}
