export const TOOLBOX_LABEL = 'Estimado 2027_E — Toolbox';
export const TOOLBOX_SCENARIO = '2027_E';
export const TOOLBOX_ORIGIN = 'VENTAS_PRESUPUESTO';
export const TOOLBOX_MARGIN_LABEL = 'Margen comercial estimado — Toolbox 2027_E (provisional)';
export type SalesSource = 'history' | 'toolbox';
export type BudgetMonthStatus = 'available' | 'zero' | 'missing' | 'incomplete' | 'invalid';
export type BudgetMarginStatus = 'available' | 'not-calculable' | 'missing' | 'invalid';
export type MissingMarginChoice = 'pending' | 'history' | 'manual';

export interface BudgetMonth {
  year: number;
  month: number;
  sales: number | null;
  records: number;
  nullRecords: number;
  zeroRecords: number;
  negativeRecords: number;
  status: BudgetMonthStatus;
  costSigned: number | null;
  costCandidate: number | null;
  nullCostRecords: number;
  positiveCostRecords: number;
  commercialMarginPercent: number | null;
  marginStatus: BudgetMarginStatus;
  marginReason: string;
}

export interface InventoryBudget {
  source: 'bigquery';
  label: string;
  year: number;
  scenario: string;
  origin: string;
  executionDate: string | null;
  snapshotTime: string | null;
  brand: string;
  className: string;
  businessScope: 'all';
  businesses: string[];
  rows: BudgetMonth[];
  availability: 'available' | 'partial' | 'missing';
  allZero: boolean;
  totalSales: number | null;
  totalCostSigned: number | null;
  commercialMarginPercent: number | null;
  marginLabel: string;
  warnings: string[];
  estimatedBytes: number;
  processedBytes: number;
  billedBytes: number;
}

export interface BudgetSnapshotRow {
  snapshotTime: string | { value: string };
  year: string;
  origin: string;
  executionDate: string | { value: string } | null;
  businesses: string[];
}

export interface BudgetSnapshot {
  snapshotTime: string;
  executionDate: string;
  businesses: string[];
}

const scalar = (value: string | { value: string }) => typeof value === 'string' ? value : value.value;

export function selectBudgetSnapshot(rows: BudgetSnapshotRow[]): BudgetSnapshot | null {
  if (rows.length === 0) return null;
  const times = [...new Set(rows.map((row) => scalar(row.snapshotTime).replace(/(\.\d{6})\d+Z$/, '$1Z')))];
  if (times.length !== 1 || !Number.isFinite(Date.parse(times[0]))) throw new Error('Instantánea de Toolbox inválida.');
  const dated = rows.filter((row) => row.executionDate !== null).map((row) => ({
    ...row, date: scalar(row.executionDate!),
  }));
  if (dated.some((row) => !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date)))) {
    throw new Error('Fecha de ejecución de Toolbox inválida.');
  }
  const candidates = dated.filter((row) => row.year === '2027' && row.origin === TOOLBOX_ORIGIN);
  const executionDate = candidates.map((row) => row.date).sort().at(-1);
  if (!executionDate) return null;
  const selected = dated.filter((row) => row.date === executionDate);
  // The monthly query can omit redundant year/origin columns only after this guard.
  if (selected.some((row) => row.year !== '2027' || row.origin !== TOOLBOX_ORIGIN)) {
    throw new Error('El escenario 2027_E contiene otro año u origen en la ejecución seleccionada.');
  }
  return { snapshotTime: times[0], executionDate,
    businesses: [...new Set(selected.flatMap((row) => row.businesses ?? []))].sort() };
}

export interface BudgetQueryRow {
  month: number;
  sales: number | null;
  records: number;
  nullRecords: number;
  zeroRecords: number;
  negativeRecords: number;
  costSigned: number | null;
  nullCostRecords: number;
  positiveCostRecords: number;
}

function marginFromSource(sales: number | null, costSigned: number | null, status: BudgetMonthStatus,
  nullCostRecords: number, positiveCostRecords: number, negativeSalesRecords: number) {
  const missing = (marginStatus: BudgetMarginStatus, marginReason: string) => ({ commercialMarginPercent: null, marginStatus, marginReason });
  if (status === 'missing') return missing('missing', 'Sin registros mensuales de Toolbox.');
  if (status === 'incomplete' || sales === null || !Number.isFinite(sales)
    || costSigned === null || !Number.isFinite(costSigned) || !Number.isFinite(nullCostRecords) || nullCostRecords > 0) {
    return missing('not-calculable', 'Venta o costo ausente, nulo o inválido; margen pendiente.');
  }
  if (!Number.isFinite(positiveCostRecords) || positiveCostRecords > 0 || costSigned > 0 || negativeSalesRecords > 0 || sales < 0) {
    return missing('invalid', 'Signos de venta o costo no validados; no se aplica ABS ni se corrigen automáticamente.');
  }
  if (sales === 0) return missing('not-calculable', costSigned === 0
    ? 'Venta y costo cero: 0/0 no permite calcular un margen. Elija un supuesto explícito si desea simular.'
    : 'Venta cero con costo distinto de cero; el margen no es calculable.');
  const margin = (sales + costSigned) / sales * 100;
  if (!Number.isFinite(margin) || margin < 0 || margin > 100) return missing('invalid', 'Margen fuera del rango 0–100%; requiere validación, sin ajuste automático.');
  return { commercialMarginPercent: margin, marginStatus: 'available' as const,
    marginReason: '(SUM(VENTA_NETA) + SUM(VENTA_COSTO)) / SUM(VENTA_NETA) × 100. No incluye royalty ni margen contable; validar con Hugo.' };
}

export function buildInventoryBudget(brand: string, className: string, snapshot: BudgetSnapshot | null,
  result: BudgetQueryRow[]): InventoryBudget {
  const rows: BudgetMonth[] = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const matches = result.filter((row) => Number(row.month) === month);
    const row = matches[0];
    if (!row || Number(row.records) === 0) return { year: 2027, month, sales: null, records: 0,
      nullRecords: 0, zeroRecords: 0, negativeRecords: 0, status: 'missing', costSigned: null, costCandidate: null,
      nullCostRecords: 0, positiveCostRecords: 0, ...marginFromSource(null, null, 'missing', 0, 0, 0) };
    const records = Number(row.records);
    const nullRecords = Number(row.nullRecords);
    const zeroRecords = Number(row.zeroRecords);
    const negativeRecords = Number(row.negativeRecords);
    const sales = row.sales === null ? null : Number(row.sales);
    const rawCost = row.costSigned === null || row.costSigned === undefined ? null : Number(row.costSigned);
    const costSigned = rawCost !== null && Number.isFinite(rawCost) ? rawCost : null;
    const nullCostRecords = Number(row.nullCostRecords);
    const positiveCostRecords = Number(row.positiveCostRecords);
    const status: BudgetMonthStatus = matches.length !== 1 || sales === null || !Number.isFinite(sales) || nullRecords > 0
      ? 'incomplete' : sales < 0 ? 'invalid' : sales === 0 ? 'zero' : 'available';
    const validSales = status === 'incomplete' ? null : sales;
    const costCandidate = costSigned !== null && costSigned <= 0 && nullCostRecords === 0 && positiveCostRecords === 0
      ? costSigned === 0 ? 0 : -costSigned : null;
    return { year: 2027, month, sales: validSales, records, nullRecords, zeroRecords, negativeRecords, status,
      costSigned, costCandidate, nullCostRecords, positiveCostRecords,
      ...marginFromSource(validSales, costSigned, status, nullCostRecords, positiveCostRecords, negativeRecords) };
  });
  const availability = rows.every((row) => row.status === 'missing') ? 'missing'
    : rows.every((row) => row.status === 'available' || row.status === 'zero') ? 'available' : 'partial';
  const allZero = availability === 'available' && rows.every((row) => row.status === 'zero' && row.zeroRecords === row.records);
  const warnings = ['Estimado provisional: no equivale a OP ni a un presupuesto original aprobado.',
    'Conversión a MM CLP según el consumidor existente; moneda, IVA y definición financiera pendientes de certificación.',
    'Incluye todos los negocios de la fuente, sin eliminar filas de tiendas o cadenas por compartir marca, clase y mes.'];
  if (allZero) warnings.push('El estimado 2027_E contiene ventas cero en los doce meses para esta selección. Verificar si existe planificación comercial cargada.');
  if (availability !== 'available') warnings.push('Hay meses ausentes, nulos o no utilizables. No se completan con históricos ni con ceros.');
  if (rows.some((row) => row.negativeRecords > 0)) warnings.push('Existen registros de venta negativa; revisar devoluciones o ajustes. Un agregado mensual negativo no alimenta automáticamente la simulación.');
  if (rows.some((row) => row.marginStatus !== 'available')) warnings.push('Hay márgenes Toolbox no calculables o inválidos. Elija un supuesto explícito; no se asigna margen cero ni un histórico automáticamente.');
  const totalSales = availability === 'available' ? rows.reduce((sum, row) => sum + row.sales!, 0) : null;
  const totalCostSigned = rows.every((row) => row.costSigned !== null && row.nullCostRecords === 0)
    ? rows.reduce((sum, row) => sum + row.costSigned!, 0) : null;
  const annualMargin = totalSales !== null && totalSales > 0 && totalCostSigned !== null && rows.every((row) => row.marginStatus === 'available')
    ? (totalSales + totalCostSigned) / totalSales * 100 : null;
  return { source: 'bigquery', label: TOOLBOX_LABEL, year: 2027, scenario: TOOLBOX_SCENARIO, origin: TOOLBOX_ORIGIN,
    executionDate: snapshot?.executionDate ?? null, snapshotTime: snapshot?.snapshotTime ?? null,
    brand, className, businessScope: 'all', businesses: snapshot?.businesses ?? [], rows, availability, allZero,
    totalSales, totalCostSigned, commercialMarginPercent: annualMargin, marginLabel: TOOLBOX_MARGIN_LABEL,
    warnings, estimatedBytes: 0, processedBytes: 0, billedBytes: 0 };
}

export function toolboxSalesValues(budget: InventoryBudget | null): Record<number, number | null> {
  return Object.fromEntries((budget?.rows ?? []).map((row) => [row.month,
    row.status === 'available' || row.status === 'zero' ? row.sales : null]));
}

export function provisionalSalesBase(budget: InventoryBudget | null, currentYear: number) {
  const year = currentYear + 1;
  return { year, origin: `${year} PPTO (provisorio)`, values: toolboxSalesValues(budget?.year === year ? budget : null) };
}

export function toolboxMarginBase(budget: InventoryBudget | null, fallback: {
  choice: MissingMarginChoice; historical: number | null; manual: number | null; generalOverride?: number | null;
}) {
  const values: Record<number, number | null> = {};
  const origins: Record<number, string> = {};
  const valid = (value: number | null | undefined): value is number => value !== null && value !== undefined && Number.isFinite(value) && value >= 0 && value <= 100;
  for (let month = 1; month <= 12; month++) {
    const row = budget?.rows.find((item) => item.month === month);
    if (fallback.generalOverride !== undefined) {
      values[month] = valid(fallback.generalOverride) ? fallback.generalOverride : null;
      origins[month] = 'Supuesto manual general';
    } else if (row?.marginStatus === 'available' && valid(row.commercialMarginPercent)) {
      values[month] = row.commercialMarginPercent; origins[month] = TOOLBOX_MARGIN_LABEL;
    } else if (fallback.choice === 'history') {
      values[month] = valid(fallback.historical) ? fallback.historical : null;
      origins[month] = 'Supuesto histórico elegido explícitamente';
    } else if (fallback.choice === 'manual') {
      values[month] = valid(fallback.manual) ? fallback.manual : null;
      origins[month] = 'Supuesto manual para meses sin margen Toolbox';
    } else {
      values[month] = null; origins[month] = 'Toolbox: no calculable; falta supuesto explícito';
    }
  }
  return { year: 2027, origin: TOOLBOX_MARGIN_LABEL, values, origins };
}

export function salesAfterSourceChange(values: Record<string, string>, keepManual: boolean): Record<string, string> {
  return keepManual ? { ...values } : Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith('2027-')));
}

export function parseBudgetFilters(params: URLSearchParams): { brand: string; className: string } | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  const className = params.get('clase')?.trim().toUpperCase() ?? '';
  if (params.get('anio') !== '2027' || !brand || brand.length > 120 || !className || className.length > 80
    || /[\u0000-\u001f]/.test(brand + className) || brand.startsWith('__ALL_') || className.startsWith('__ALL_')) return null;
  return { brand, className };
}
