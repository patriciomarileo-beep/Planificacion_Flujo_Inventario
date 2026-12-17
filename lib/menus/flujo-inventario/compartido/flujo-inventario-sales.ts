export interface ToolboxSalesFilters { brand: string; className: string; year: number }
export interface ToolboxSalesMonth { month: number; sales: number | null; totalSales: number | null; cost: number | null; realCost: number | null; records: number; salesRecords: number; realRecords: number; nullRecords: number; nullCostRecords: number }
export interface ToolboxSalesBusinessDetail { name: string | null; months: ToolboxSalesMonth[] }
export interface ToolboxSalesScenario { scenario: string; executionDate: string | null; months: ToolboxSalesMonth[]; businessDetails: ToolboxSalesBusinessDetail[] }
export interface ToolboxSalesResponse extends ToolboxSalesFilters {
  cacheVersion?: string | null;
  source: 'bigquery'; table: string; scenarios: ToolboxSalesScenario[];
  classes?: Array<{ className: string; scenarios: ToolboxSalesScenario[] }>;
}
export interface SourcedSales { value: number | null; origin: string; noMovements?: boolean; actual?: boolean }
export type SourcedSalesValues = Record<string, SourcedSales>;
export type SalesMarginBases = Record<string, { sales: number | null; cost: number | null; manualSales?: boolean }>;

export function toolboxSalesScenarioForYear(year: number): string {
  return year === 2024 || year === 2025 ? String(year) : `${year}_E`;
}

export function defaultToolboxSalesScenario(response: ToolboxSalesResponse | null): string {
  if (!response) return '';
  const preferred = toolboxSalesScenarioForYear(response.year);
  return response.scenarios.some(item => item.scenario === preferred) ? preferred : '';
}

export function parseToolboxSalesFilters(params: URLSearchParams): ToolboxSalesFilters | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  const className = params.get('clase')?.trim().toUpperCase() ?? '';
  const year = Number(params.get('anio'));
  if (!brand || brand.length > 120 || brand.startsWith('__') || !className || className.length > 80
    || (className.startsWith('__') && className !== '__TOTAL_BRAND__') || /[\u0000-\u001f]/.test(brand + className)
    || !Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return { brand, className, year };
}

export function previousMonthBoundary(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'America/Santiago', year: 'numeric', month: 'numeric' }).formatToParts(date);
  const year = Number(parts.find(part => part.type === 'year')!.value);
  const month = Number(parts.find(part => part.type === 'month')!.value);
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export function toolboxScenarioSales(response: ToolboxSalesResponse | null, scenario: string, year: number,
  boundary: { year: number; month: number }): SourcedSalesValues {
  return toolboxScenarioValues(response, scenario, year, boundary, 'sales');
}

export interface ToolboxSalesBreakdown { businessDetail: string | null; months: SourcedSalesValues }
export interface ToolboxMarginBreakdown extends ToolboxSalesBreakdown { sales: SourcedSalesValues; cost: SourcedSalesValues }

export function toolboxScenarioCostBreakdown(response: ToolboxSalesResponse | null, scenario: string, year: number,
  boundary: { year: number; month: number }): ToolboxSalesBreakdown[] {
  const sales = toolboxScenarioSalesBreakdown(response, scenario, year, boundary);
  if (!response) return [];
  return sales.map(detail => {
    // Keep the monthly REAL evidence from the total so every business selects the same cost scenario.
    const businessSource = { ...response, scenarios: response.scenarios.map(item => ({ ...item,
      months: item.months.map(total => {
        const point = item.businessDetails.find(group => group.name === detail.businessDetail)?.months.find(row => row.month === total.month);
        return { ...total, cost: total.cost === null || !Number.isFinite(total.cost) ? null : point ? point.cost : 0,
          realCost: total.realCost === null || !Number.isFinite(total.realCost) ? null
            : !point || point.realRecords === 0 ? 0 : point.realCost };
      }),
    })) };
    return { businessDetail: detail.businessDetail, months: toolboxScenarioCosts(businessSource, scenario, year, boundary) };
  });
}

export function marginBusinessBreakdown(sales: ToolboxSalesBreakdown[], costs: ToolboxSalesBreakdown[],
  editedMargins: Record<string, number | null>): ToolboxMarginBreakdown[] {
  const finite = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
  const result = sales.map(detail => {
    const cost = costs.find(item => item.businessDetail === detail.businessDetail)?.months ?? {};
    return { businessDetail: detail.businessDetail, sales: detail.months, cost: { ...cost },
      months: Object.fromEntries(Object.entries(detail.months).map(([key, point]) => {
        const expense = cost[key];
        const margin = finite(point.value) && point.value !== 0 && finite(expense?.value) ? (1 - expense.value / point.value) * 100 : null;
        return [key, { value: finite(margin) ? margin : null,
          origin: `Margen por negocio: (venta - salida a costo) / venta × 100 · ${point.origin} · ${expense?.origin ?? 'Costo pendiente'}` }];
      })),
    };
  });
  for (const [key, target] of Object.entries(editedMargins)) {
    const weights = result.map(detail => detail.sales[key]?.value);
    const totalSales = weights.every(finite) ? weights.reduce((sum, value) => sum + value, 0) : null;
    const valid = finite(target) && target >= 0 && target <= 100 && finite(totalSales) && totalSales > 0;
    const base = result.map(detail => detail.months[key]?.value);
    const complete = weights.every((weight, index) => weight === 0 || finite(base[index]));
    const baseMargin = valid && complete ? weights.reduce<number>((sum, weight, index) => sum + (weight === 0 ? 0 : weight! * base[index]!), 0) / totalSales : null;
    const proportional = finite(baseMargin) && baseMargin !== 0;
    for (let index = 0; index < result.length; index += 1) {
      const detail = result[index], weight = weights[index];
      if (!detail.sales[key]) continue;
      const margin = valid && weight !== 0 ? target === 0 ? 0 : proportional ? base[index]! * target / baseMargin : target : null;
      const cost = valid && weight === 0 ? 0 : finite(margin) ? weight! * (1 - margin / 100) : null;
      const origin = valid ? `${proportional ? 'Ajuste proporcional de los márgenes originales' : 'Margen uniforme: base cero o incompleta'} · Margen total editado ${target}% · Promedio ponderado por venta de cada negocio`
        : 'Margen por negocio no calculable: margen total o ventas no disponibles, o venta total cero';
      detail.months[key] = { value: finite(margin) ? margin : null, origin };
      detail.cost[key] = { value: finite(cost) ? cost : null, origin };
    }
  }
  return result;
}

export function planningBusinessBreakdown(sourceSales: ToolboxSalesBreakdown[], sourceCosts: ToolboxSalesBreakdown[], options: {
  salesTotals: Record<string, number | null>;
  marginTotals: Record<string, number | null>;
  costTotals: Record<string, number | null>;
  salesCosts: Record<string, number | null>;
  marginBases: SalesMarginBases;
}) {
  const sales = adjustSalesBusinessBreakdown(sourceSales, options.salesTotals);
  // Margin percentages are derived before applying the new sale, never from the new sale and an old cost.
  const referenceSales = adjustSalesBusinessBreakdown(sourceSales, Object.fromEntries(Object.entries(options.marginBases)
    .filter(([, basis]) => basis.manualSales !== false).map(([key, basis]) => [key, basis.sales])));
  const referenceCosts = adjustSalesBusinessBreakdown(sourceCosts, Object.fromEntries(Object.entries(options.marginBases).map(([key, basis]) => [key, basis.cost])));
  const targets = Object.fromEntries(Object.entries(options.marginTotals).filter(([key]) => !(key in options.marginBases) && !(key in options.costTotals)));
  const basis = marginBusinessBreakdown(referenceSales, referenceCosts, targets);
  const margins = basis.map((detail, index) => {
    const cost = { ...detail.cost }, months = { ...detail.months };
    for (const key of Object.keys(options.salesTotals)) {
      if (key in options.costTotals) continue;
      const sale = sales[index].months[key]?.value, margin = detail.months[key]?.value;
      const calculated = sale === 0 ? 0 : typeof sale === 'number' && Number.isFinite(sale)
        && typeof margin === 'number' && Number.isFinite(margin) ? sale * (1 - margin / 100) : null;
      cost[key] = { value: calculated !== null && Number.isFinite(calculated) ? calculated : null,
        origin: 'Venta del negocio × (1 - margen conservado / 100). ' + (detail.months[key]?.origin ?? 'Margen pendiente') };
    }
    return { ...detail, sales: sales[index].months, cost, months };
  });
  // Reconcile displayed cost cents with the stock engine; percentages retain their full original precision.
  const completeSalesCosts = Object.fromEntries(Object.entries(options.salesCosts).filter(([key]) => !(key in options.costTotals)
    && margins.every(detail => typeof detail.cost[key]?.value === 'number' && Number.isFinite(detail.cost[key].value))));
  const reconciled = adjustSalesBusinessBreakdown(margins.map(detail => ({ businessDetail: detail.businessDetail, months: detail.cost })), completeSalesCosts);
  margins.forEach((detail, index) => { detail.cost = reconciled[index].months; });
  const manualCosts = adjustSalesBusinessBreakdown(sourceCosts, options.costTotals);
  const manualMargins = marginBusinessBreakdown(sales, manualCosts, {});
  for (let index = 0; index < margins.length; index += 1) {
    for (const key of Object.keys(options.costTotals)) {
      margins[index].months[key] = manualMargins[index].months[key];
      margins[index].cost[key] = manualMargins[index].cost[key];
    }
  }
  return { sales, margins, costs: margins.map(detail => ({ businessDetail: detail.businessDetail, months: detail.cost })) };
}

export function adjustSalesBusinessBreakdown(details: ToolboxSalesBreakdown[], editedTotals: Record<string, number | null>): ToolboxSalesBreakdown[] {
  if (details.length === 0 || Object.keys(editedTotals).length === 0) return details;
  const adjusted = details.map(detail => ({ ...detail, months: { ...detail.months } }));
  for (const [key, total] of Object.entries(editedTotals)) {
    if (!details.some(detail => detail.months[key])) continue;
    const base = details.map(detail => detail.months[key]?.value);
    const complete = base.every(value => value !== null && value !== undefined && Number.isFinite(value));
    const baseTotal = complete ? (base as number[]).reduce((sum, value) => sum + value, 0) : 0;
    const proportional = complete && Number.isFinite(baseTotal) && baseTotal !== 0;
    const target = total === null ? Number.NaN : Math.round(total * 100);
    const quotas = base.map(value => target * (proportional ? value! / baseTotal : 1 / details.length));
    const units = quotas.map(Math.floor);
    const remaining = target - units.reduce((sum, value) => sum + value, 0);
    const valid = total !== null && Number.isFinite(total) && total >= 0 && Number.isSafeInteger(target)
      && units.every(Number.isSafeInteger) && Number.isSafeInteger(remaining) && remaining >= 0 && remaining <= details.length;
    if (valid) {
      // Largest remainders reconcile cents deterministically, including signed source contributions.
      const order = quotas.map((quota, index) => ({ index, remainder: quota - units[index] }))
        .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
      for (let index = 0; index < remaining; index += 1) units[order[index].index] += 1;
    }
    for (let index = 0; index < adjusted.length; index += 1) {
      const origin = details[index].months[key]?.origin ?? 'Sin base mensual de Toolbox';
      adjusted[index].months[key] = {
        value: valid ? units[index] === 0 ? 0 : units[index] / 100 : null,
        origin: valid ? `${proportional ? 'Distribución proporcional según la participación original' : 'Distribución en partes iguales: base mensual cero o incompleta'} · Total manual ${total} MM CLP · ${origin}`
          : `Distribución pendiente: total manual no válido · ${origin}`,
      };
    }
  }
  return adjusted;
}

export function toolboxScenarioSalesBreakdown(response: ToolboxSalesResponse | null, scenario: string, year: number,
  boundary: { year: number; month: number }): ToolboxSalesBreakdown[] {
  if (!response || response.year !== year) return [];
  const historical = year === 2024 || year === 2025;
  if (year < 2024) return [];
  const selectedMonth = (month: number) => response.scenarios.find(item => item.scenario ===
    toolboxSalesMonthScenario(scenario, year, month, boundary, response));
  const names = new Set<string | null>();
  for (let month = 1; month <= 12; month += 1) {
    for (const business of selectedMonth(month)?.businessDetails ?? []) {
      if ((business.months.find(row => row.month === month)?.salesRecords ?? 0) > 0) names.add(business.name);
    }
  }
  const totals = toolboxScenarioSales(response, scenario, year, boundary);
  return [...names].sort((a, b) => (a ?? 'Sin negocio informado').localeCompare(b ?? 'Sin negocio informado', 'es-CL'))
    .map(businessDetail => ({ businessDetail, months: Object.fromEntries(Array.from({ length: 12 }, (_, index) => {
      const month = index + 1, key = `${year}-${month}`;
      const group = selectedMonth(month)?.businessDetails?.find(item => item.name === businessDetail);
      const point = group?.months.find(row => row.month === month);
      // A missing group contributes zero only when the complete monthly source is known.
      const value = totals[key]?.value === null || totals[key]?.value === undefined ? null
        : !point || point.salesRecords === 0 ? 0 : point.sales;
      return [key, { value, origin: `${totals[key]?.origin ?? 'Toolbox pendiente'} · NEGOCIO_DETALLE: ${businessDetail ?? 'Sin negocio informado'}` }];
    })) }));
}

export function toolboxSalesForecastForYear(year: number, boundary: { year: number; month: number }) {
  const currentYear = boundary.month === 12 ? boundary.year + 1 : boundary.year;
  if (year !== currentYear || year === 2024 || year === 2025) return null;
  return { scenario: `${year}FR`, firstMonth: boundary.month === 12 ? 1 : boundary.month };
}

function toolboxSalesMonthScenario(scenario: string, year: number, month: number,
  boundary: { year: number; month: number }, response: ToolboxSalesResponse | null): string {
  if (year === 2024 || year === 2025) return String(year);
  const actual = response?.year === year ? response.scenarios.find(item => item.scenario === `${year}E`) : undefined;
  if ((actual?.months.find(item => item.month === month)?.realRecords ?? 0) > 0) return `${year}E`;
  const currentYear = boundary.month === 12 ? boundary.year + 1 : boundary.year;
  const baseScenario = year > currentYear ? `${year}_E`
    : !scenario || scenario === `${year}_E` ? `${year}E` : scenario;
  const forecast = toolboxSalesForecastForYear(year, boundary);
  if (!forecast || month < forecast.firstMonth) return baseScenario;
  const source = response?.year === year ? response : null;
  const forecastPoint = source?.scenarios.find(item => item.scenario === forecast.scenario)?.months.find(row => row.month === month);
  const realPoint = source?.scenarios.find(item => item.scenario === `${year}E`)?.months.find(row => row.month === month);
  const forecastAvailable = typeof forecastPoint?.sales === 'number' && Number.isFinite(forecastPoint.sales);
  const realAvailable = (realPoint?.realRecords ?? 0) > 0 && typeof realPoint?.sales === 'number' && Number.isFinite(realPoint.sales);
  return !forecastAvailable && realAvailable ? `${year}E` : forecast.scenario;
}

export function toolboxScenarioCosts(response: ToolboxSalesResponse | null, scenario: string, year: number,
  boundary: { year: number; month: number }): SourcedSalesValues {
  const values = toolboxScenarioValues(response, scenario, year, boundary, 'cost');
  return Object.fromEntries(Object.entries(values).map(([key, row]) => [key, {
    // Toolbox stores expenses as negative movements; the stock engine subtracts an outflow.
    value: row.value === null ? null : row.value === 0 ? 0 : -row.value,
    origin: `${row.origin} · -SUM(VENTA_COSTO)`,
    ...(row.actual ? { actual: true } : {}),
    ...(row.noMovements ? { noMovements: true } : {}),
  }]));
}

export function toolboxScenarioMargins(response: ToolboxSalesResponse | null, scenario: string, year: number,
  boundary: { year: number; month: number }): SourcedSalesValues {
  if (year < 2026) return {};
  const source = response?.year === year ? response : null;
  const actual = source?.scenarios.find(item => item.scenario === `${year}E`);
  const ratio = (sales: number | null | undefined, cost: number | null | undefined) => {
    const value = sales !== null && sales !== undefined && Number.isFinite(sales) && sales !== 0
      && cost !== null && cost !== undefined && Number.isFinite(cost) ? ((sales + cost) / sales) * 100 : null;
    return value !== null && Number.isFinite(value) ? value : null;
  };
  const values: SourcedSalesValues = {};
  for (let month = 1; month <= 12; month += 1) {
    // Presence of REAL records, including a confirmed zero sale, keeps the existing actual margin.
    const realPoint = actual?.months.find(row => row.month === month);
    if ((realPoint?.realRecords ?? 0) > 0) {
      values[`${year}-${month}`] = { value: ratio(realPoint?.sales, realPoint?.realCost), actual: true,
        origin: `Toolbox · ANO_2 ${year}E · ${month}/${year} · ORIGEN_DATO = REAL · ((SUM(VENTA_NETA) + SUM(VENTA_COSTO)) / SUM(VENTA_NETA)) × 100 · Ejecución ${actual?.executionDate ?? 'no disponible'}` };
      continue;
    }
    let monthScenario = `${year}FR`;
    let selected = source?.scenarios.find(item => item.scenario === monthScenario);
    let row = selected?.months.find(item => item.month === month);
    let value = ratio(row?.totalSales, row?.cost);
    let condition = 'Sin registros REAL';
    if (value === null) {
      monthScenario = toolboxSalesMonthScenario(scenario, year, month, boundary, source);
      selected = source?.scenarios.find(item => item.scenario === monthScenario);
      row = selected?.months.find(item => item.month === month);
      const realOnly = monthScenario === `${year}E`;
      value = ratio(row?.sales, realOnly ? row?.realCost : row?.cost);
      condition = `Sin margen FR utilizable · Misma condición que Venta neta proyectada · ${realOnly ? 'ORIGEN_DATO = REAL' : 'Sin filtro ORIGEN_DATO'}`;
    }
    values[`${year}-${month}`] = {
      value,
      origin: `Toolbox · ANO_2 ${monthScenario} · ${month}/${year} · ${condition} · ((SUM(VENTA_NETA) + SUM(VENTA_COSTO)) / SUM(VENTA_NETA)) × 100 · Ejecución ${selected?.executionDate ?? 'no disponible'}`,
    };
  }
  return values;
}

function toolboxScenarioValues(response: ToolboxSalesResponse | null, scenario: string, year: number,
  boundary: { year: number; month: number }, metric: 'sales' | 'cost'): SourcedSalesValues {
  const historical = year === 2024 || year === 2025;
  if (year < 2024) return {};
  if (historical) scenario = String(year);
  const currentYear = boundary.month === 12 ? boundary.year + 1 : boundary.year;
  const costScenario = !historical && year <= currentYear && (!scenario || scenario === `${year}_E`) ? `${year}E` : scenario;
  const actual = response?.year === year ? response.scenarios.find(item => item.scenario === `${year}E`) : undefined;
  const forecast = toolboxSalesForecastForYear(year, boundary);
  return Object.fromEntries(Array.from({ length: 12 }, (_, index) => index + 1)
    .map(month => {
      const realPoint = actual?.months.find(row => row.month === month);
      if (!historical && (realPoint?.realRecords ?? 0) > 0) {
        const amount = metric === 'sales' ? realPoint?.sales : realPoint?.realCost;
        return [`${year}-${month}`, { value: amount ?? null, actual: true,
          origin: `Toolbox (${response!.table}) · ANO_2 ${year}E · ORIGEN_DATO = REAL · ${month}/${year} · Ejecución ${actual?.executionDate ?? 'no disponible'}` }];
      }
      const noRealCost = metric === 'cost' && !historical && (actual?.months.find(row => row.month === month)?.realRecords ?? 0) === 0;
      const useSalesScenario = metric === 'sales' || noRealCost;
      const monthScenario = useSalesScenario ? toolboxSalesMonthScenario(scenario, year, month, boundary, response) : costScenario;
      const recoveredReal = useSalesScenario && forecast && month >= forecast.firstMonth && monthScenario === `${year}E`;
      const realOrigin = monthScenario === `${year}E` ? ` · ORIGEN_DATO = REAL${recoveredReal ? ' · Sin venta FR utilizable' : ''}` : noRealCost ? ' · Sin registros REAL' : '';
      const selected = response?.year === year ? response.scenarios.find(item => item.scenario === monthScenario) : undefined;
      const row = selected?.months.find(item => item.month === month);
      const amount = metric === 'cost' && monthScenario === `${year}E` ? row?.realCost : row?.[metric];
      // Only a successful, counted source can establish an empty month. Null
      // amounts in existing movements, missing scenarios and failed reads stay pending.
      const noMovements = response?.source === 'bigquery' && row !== undefined
        && Number.isInteger(row.records) && row.records >= 0 && row.salesRecords === 0 && row.realRecords === 0 && row.nullRecords === 0
        && (amount === null || amount === undefined || amount === 0)
        && (monthScenario === `${year}E` || row.records === 0 && row.nullCostRecords === 0 && !(forecast?.scenario === monthScenario
            && (actual?.months.find(item => item.month === month)?.realRecords ?? 0) > 0));
      return [`${year}-${month}`, {
        value: noMovements ? 0 : amount ?? null,
        ...(noMovements ? { noMovements: true } : {}),
        origin: selected ? `Toolbox (${response!.table}) · ANO_2 ${monthScenario}${realOrigin} · ${month}/${year} · Ejecución ${selected.executionDate ?? 'no disponible'}`
          + (noMovements ? ' · Sin movimientos en el alcance consultado: se considera 0 según criterio de Hoja mensual.' : '')
          : `Toolbox · ANO_2 ${monthScenario || 'sin seleccionar'}${realOrigin} · ${month}/${year}: pendiente de datos`,
      }];
    }));
}

export function historicalToolboxCosts(values: SourcedSalesValues | undefined, year: number, month: number) {
  const row = values?.[`${year}-${month}`];
  return { value: row?.value ?? null, comparable: true,
    reason: row?.origin ?? `Toolbox · ANO_2 ${year}: costo mensual pendiente; no se sustituye por ${year}_E ni por otra tabla.` };
}

export function historicalToolboxSales(values: SourcedSalesValues | undefined, year: number, month: number) {
  const row = values?.[`${year}-${month}`];
  return { value: row?.value ?? null, comparable: true,
    reason: row?.origin ?? `Toolbox · ANO_2 ${year}: venta mensual pendiente; no se sustituye por ${year}_E ni por otra tabla.` };
}
