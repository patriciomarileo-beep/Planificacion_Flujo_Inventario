import type { InventoryMonth } from './demo-data';

export type HistoricalDaysStatus = 'available' | 'missing' | 'pending' | 'not-calculable';
export interface HistoricalDaysComparison {
  value: number | null;
  comparable: boolean;
  reason: string;
  status?: HistoricalDaysStatus;
}
export const HISTORICAL_DAYS_NOTE = '2027: DIAS_FINAN adaptada sobre la Clase completa. Históricos: DIAS_FINAN de Patricio, costo enero–mes e INVIERNO + VERANO. Misma estructura matemática; alcance de colecciones diferente. Consolidado candidato, no certificado.';
export const historicalDaysStateLabel = (status?: HistoricalDaysStatus): string =>
  status === 'missing' ? 'Sin datos' : status === 'not-calculable' ? 'No calculable' : 'Pendiente';
export interface HistoryDaysSegment { label: string; history: InventoryMonth[] }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Mirrors SAFE_DIVIDE(stock, SAFE_DIVIDE(yearToDateCost, 30 * month)); never changes signs or rounds. */
export function calculateHistoricalFinancialDays(stock: number | null, yearToDateCost: number | null, month: number): number | null {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !finite(stock) || !finite(yearToDateCost)) return null;
  const dailyCost = yearToDateCost / (30 * month);
  if (!finite(dailyCost) || dailyCost === 0) return null;
  const result = stock / dailyCost;
  return finite(result) ? result : null;
}

export function historicalInventoryDays(history: InventoryMonth[], year: number, month: number): HistoricalDaysComparison {
  return historicalGroupInventoryDays([{ label: 'Clase individual', history }], year, month);
}
export function historicalGroupInventoryDays(segments: HistoryDaysSegment[], year: number, month: number): HistoricalDaysComparison {
  const format = (value: number | null) => value === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value);
  const base = 'Días financieros históricos ' + month + '/' + year + '. Metodología original de DIAS_FINAN de Patricio. '
    + 'Stock del mes / (costo acumulado enero–' + month + ' de ' + year + ' / ' + (30 * month) + ' días). '
    + 'Incluye exclusivamente INVIERNO + VERANO; no incluye otras colecciones. ';
  const result = (status: HistoricalDaysStatus, reason: string, value: number | null = null): HistoricalDaysComparison =>
    ({ value, comparable: true, status, reason: base + reason });
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return result('not-calculable', 'Período inválido.');
  }
  const periods = Array.from({ length: month }, (_, index) => index + 1);
  const matching = periods.map(period => segments.map(segment => ({
    segment, rows: segment.history.filter(row => row.source === 'bigquery' && row.year === year && row.month === period),
  })));
  if (segments.length === 0 || matching.every(group => group.every(item => item.rows.length === 0))) {
    return result('missing', 'Sin registros históricos para el cierre y el acumulado requerido.');
  }
  const errors: string[] = [], warnings: string[] = [];
  const versions = new Set<string>(), scopes = new Set<string>(), included = new Set<string>(), excluded = new Set<string>();
  let stock = 0, cost = 0, excludedStock = 0, excludedCost = 0, excludedAmountsKnown = true, excludedCount = 0;
  matching.forEach((group, index) => group.forEach(({ segment, rows }) => {
    const label = segment.label + ' ' + (index + 1) + '/' + year;
    if (rows.length !== 1) { errors.push(label + ': ' + (rows.length ? 'más de un agregado mensual' : 'sin registro mensual') + '.'); return; }
    const row = rows[0], evidence = row.daysEvidence, financial = row.financialDays;
    if (!evidence?.version || !evidence.table) errors.push(label + ': sin versión de fuente estable.');
    else {
      versions.add(evidence.table + '|' + evidence.version);
      if (!evidence.collectionsUnique || !evidence.segmentsComplete || evidence.records <= 0) errors.push(label + ': colecciones duplicadas o clases incompletas.');
    }
    if (!financial) { errors.push(label + ': faltan importes y señales de INVIERNO + VERANO; volver a cargar el histórico.'); return; }
    financial.scopes.forEach(scope => scopes.add(scope));
    financial.includedCollections.forEach(name => included.add(name));
    financial.excludedCollections.forEach(name => excluded.add(name));
    if (!financial.complete || financial.records === null || financial.records <= 0) errors.push(label + ': alcance estacional ausente o incompleto.');
    if (financial.ambiguousRows !== 0) errors.push(label + ': colección en ambos grupos o pertenencia no comprobada.');
    if (financial.costNullRows !== 0 || !finite(financial.cost)) errors.push(label + ': costo nulo, ausente o inválido; no se completa con cero.');
    else cost += financial.cost;
    // A zero cost is accepted only with evidence in the same included scope.
    if (row.quality !== 'observed' || financial.closingNonzeroRows === null || financial.costNonzeroRows === null
      || financial.closingNonzeroRows + financial.costNonzeroRows === 0) errors.push(label + ': sin señales suficientes; posible fila esqueleto o mes no validado.');
    if (financial.negativeCostRows === null) errors.push(label + ': signos de costo sin comprobar.');
    else if (financial.negativeCostRows > 0) warnings.push('Costos negativos por colección conservados con su signo; requieren revisión financiera.');
    if (index === month - 1) {
      if (financial.closingNullRows !== 0 || !finite(financial.stock)) errors.push(label + ': stock final nulo, ausente o inválido.');
      else stock += financial.stock;
      if (financial.closingNonzeroRows === null || financial.closingNonzeroRows === 0) errors.push(label + ': cierre cero sin comprobación independiente; no equivale a cero días confirmado.');
      if (financial.negativeClosingRows === null) errors.push(label + ': signos de stock sin comprobar.');
      else if (financial.negativeClosingRows > 0) warnings.push('Saldos negativos por colección conservados con su signo; requieren revisión financiera.');
      if (financial.excludedRecords === null) excludedAmountsKnown = false;
      else {
        excludedCount += financial.excludedRecords;
        if (financial.excludedRecords > 0) {
          if (finite(financial.excludedStock)) excludedStock += financial.excludedStock; else excludedAmountsKnown = false;
        }
      }
    }
    if (financial.excludedRecords === null) excludedAmountsKnown = false;
    else if (financial.excludedRecords > 0) {
      if (finite(financial.excludedCost)) excludedCost += financial.excludedCost; else excludedAmountsKnown = false;
    }
  }));
  if (versions.size !== 1) errors.push('Se requiere la misma tabla y versión histórica para todas las clases y meses del acumulado.');
  const source = [...versions].join(', ') || 'versión no comprobada';
  const timestamps = [...versions].map(value => Number(value.slice(value.lastIndexOf('|') + 1)));
  const versionDates = timestamps.filter(Number.isFinite).map(value => new Date(value).toISOString());
  const provenance = 'Marca/Clase: ' + ([...scopes].join(', ') || segments.map(segment => segment.label).join(', ')) + '. '
    + 'Fuente BigQuery: ' + source + '. Versión analítica: ' + (versionDates.join(', ') || 'no disponible') + '. '
    + 'La analítica no incorpora automáticamente actualizaciones posteriores de sus fuentes ni certifica completitud. ';
  const scope = 'Colecciones incluidas: ' + ([...included].sort().join(', ') || 'sin información') + '. '
    + 'Colecciones excluidas: ' + ([...excluded].sort().join(', ') || 'ninguna identificada') + '. '
    + (excluded.size > 0 || excludedCount > 0 ? 'Importes excluidos: stock del cierre '
      + (excludedAmountsKnown ? format(excludedStock) : 'Pendiente') + ' MM CLP; costo enero–mes '
      + (excludedAmountsKnown ? format(excludedCost) : 'Pendiente') + ' MM CLP. No representa todas las colecciones de la clase o marca. ' : '');
  if (errors.length) return result('pending', provenance + scope + [...new Set(errors)].join(' '));
  const value = calculateHistoricalFinancialDays(stock, cost, month);
  const amounts = 'Stock consolidado: ' + format(stock) + ' MM CLP. Costo acumulado: ' + format(cost) + ' MM CLP. '
    + 'Días del denominador: ' + (30 * month) + '. Costo diario acumulado: ' + format(cost / (30 * month)) + ' MM CLP/día. ';
  if (value === null) return result('not-calculable', provenance + scope + amounts + 'Denominador cero o resultado matemático inválido.');
  if (stock < 0 || cost < 0 || value < 0) warnings.push('Resultado con saldo o costo neto negativo: matemáticamente reproducible, financieramente cuestionable.');
  return result('available', provenance + scope + amounts + 'Resultado: ' + format(value) + ' días. '
    + [...new Set(warnings)].join(' ') + ' Consolidado candidato preliminar; no certificado. '
    + '2027 utiliza la misma estructura matemática sobre la Clase completa; históricos INVIERNO + VERANO. El alcance de colecciones impide una comparación financiera estrictamente equivalente.', value);
}
