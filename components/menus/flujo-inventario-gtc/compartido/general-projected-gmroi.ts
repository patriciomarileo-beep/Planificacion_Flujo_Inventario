import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { generalAccountingGmroi, generalHistoricalRatios } from './general-historical-ratios';
import { generalCoverageDays } from './planning-coverage-adapter';
import { hybridFinancialCalendarActive, hybridGeneralGmroiStocks } from './planning-hybrid-financial-calendar';
import type { HistoricalRatioInputs } from './general-historical-ratios';
import type { PlanningDataModel } from './planning-data-model';

const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * 32;
function revision(value?: string | null): string | null {
  try { const key = value ? JSON.parse(value).toolbox : null; return typeof key === 'string' && key ? key : null; } catch { return null; }
}
/** Extend only accounting GMROI. Historical objects and all financial inputs remain untouched. */
export function generalProjectedGmroi(input: HistoricalRatioInputs, historical = generalHistoricalRatios(input),
  stocks = generalCoverageDays(input, historical), model: PlanningDataModel = 'current') {
  if (!historical || !input.scope) return null;
  const { scope, rows, commercial, accounting } = input;
  const dynamic = model === 'hybrid' && hybridFinancialCalendarActive(input.hybridFinancialPreparation);
  const gmroiStocks = dynamic ? hybridGeneralGmroiStocks(input) : null;
  const key = revision(commercial?.cacheVersion);
  const ready = !!commercial && !!accounting && accounting.source === 'bigquery' && accounting.table === TABLE
    && accounting.brand === scope.brand && accounting.className === scope.className && accounting.year === scope.year
    && accounting.scenario === scope.year + 'E' && key !== null && revision(accounting.cacheVersion) === key;
  const decisions = selectV2CommercialMonths(commercial ?? null, scope);
  const reasons: Array<{ month: number; text: string }> = [];
  const validated = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1, own = rows.filter(r => r.year === scope.year && r.month === month), row = own[0];
    if (!dynamic && month <= 9) {
      const original = historical.find(r => r.month === month)?.gmroi;
      // A zero cumulative mean can become positive later; it is not missing historical stock.
      const valid = original?.cumulativeMargin !== null && original?.cumulativeMargin !== undefined
        && original.cumulativeStock !== null && own.length === 1;
      if (!valid) reasons.push({ month, text: 'Faltan insumos históricos contables o stocks compatibles en ' + month + '/' + scope.year + '.' });
      return { year: scope.year, month, sales: valid ? row.sales : null, closing: valid ? row.closing : null };
    }
    const points = accounting?.months.filter(p => p.month === month) ?? [], point = points[0];
    const choices = decisions.filter(d => d.month === month), choice = choices[0];
    // Only Hybrid follows General's validated monthly pair; other models retain their existing policy.
    const expected = model === 'hybrid' ? choice?.scenario : month === 10 ? scope.year + 'E' : scope.year + 'FR';
    const expectedOrigin = model === 'hybrid' ? choice?.origin : month === 10 ? 'REAL' : 'FORECAST';
    const sourcePoints = commercial?.scenarios.filter(s => s.scenario === expected).flatMap(s => s.months.filter(p => p.month === month)) ?? [];
    const compatible = sourcePoints.length === 1 && sourcePoints[0].nullCostRecords === 0 && ready && !input.accountingError && points.length === 1 && point && finite(point.value)
      && point.scenario === expected && Number.isSafeInteger(point.records) && point.records > 0
      && choices.length === 1 && choice?.status === 'available' && choice.scenario === expected
      && choice.origin === expectedOrigin && point.executionDate === choice.executionDate
      && point.records === choice.records && own.length === 1 && finite(row.sales) && finite(choice.sales) && near(row.sales, choice.sales)
      && finite(row.cost) && finite(choice.cost) && near(row.cost, choice.cost);
    // Reuse the existing M2 trajectory validation; coverage's 2027 costs/value are irrelevant to GMROI.
    const stock = stocks?.filter(p => p.month === month) ?? [];
    const closing = dynamic ? gmroiStocks?.find(p => p.month === month)?.closing ?? null
      : stock.length === 1 && finite(stock[0].indicator.closing) ? stock[0].indicator.closing : null;
    if (!compatible) reasons.push({ month, text: 'Margen contable ' + month + '/' + scope.year + ' pendiente o incompatible: se exige '
      + (expected ?? 'selección pendiente') + ' / ' + (expectedOrigin ?? 'origen pendiente') + ', mismo contexto, revisión, ejecución y registros que la hoja comercial.' });
    if (closing === null) reasons.push({ month, text: hybridFinancialCalendarActive(input.hybridFinancialPreparation)
      ? 'Falta stock publicado o continuidad proyectada compatible con el corte independiente para ' + month + '/' + scope.year + '.'
      : 'Falta una trayectoria de stock M2 continua y compatible desde septiembre para ' + month + '/' + scope.year + '.' });
    return { year: scope.year, month, sales: compatible ? row.sales : null, closing };
  });
  const resultMonths = dynamic ? Array.from({ length: 12 }, (_, i) => i + 1) : [10, 11, 12];
  return [...(dynamic ? [] : historical.map(r => ({ month: r.month, indicator: r.gmroi }))), ...resultMonths.map(month => {
    const indicator = generalAccountingGmroi(validated, ready ? accounting! : null, scope.year, month);
    return { month, indicator: { ...indicator, description: indicator.description
      + ' GMROI contable general ' + scope.brand + ' / ' + scope.className + (dynamic ? '. Cierres mensuales validados por sus propios respaldos; continuidad de apertura controlada independientemente; ' : '. Enero–septiembre conserva el histórico; ')
      + (model === 'hybrid' ? 'MARGEN_CONTABILIDAD sigue el escenario REAL o FORECAST seleccionado por General en cada mes compatible. ' : 'octubre usa MARGEN_CONTABILIDAD REAL y noviembre–diciembre FORECAST. ')
      + (hybridFinancialCalendarActive(input.hybridFinancialPreparation)
        ? 'Cierres publicados condicionados y stocks posteriores proyectados desde el corte independiente de ' + input.hybridFinancialPreparation!.effectiveGeneralAnchorMonth + '/' + scope.year + '; '
        : 'Stocks futuros proyectados con M2 desde septiembre; ')
      + (hybridFinancialCalendarActive(input.hybridFinancialPreparation) ? 'Las proyecciones posteriores no son cierres observados. Revisión Toolbox ' : 'no son cierres observados. Revisión Toolbox ') + (key ?? 'pendiente') + '. '
      + (input.accountingError ?? '') + ' ' + reasons.filter(r => r.month <= month).map(r => r.text).join(' ') } };
  })];
}
