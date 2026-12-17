import { calculatePlanningCoverageDays, PLANNING_COVERAGE_DAYS_FORMULA } from '../../flujo-inventario/compartido/planning-coverage-days';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { generalHistoricalRatios } from './general-historical-ratios';
import { hybridFinancialCalendarActive, hybridGeneralStocks } from './planning-hybrid-financial-calendar';
import { coverageBudgetMonths, auxiliaryCoverageCosts } from './coverage-cost-horizon';
import { HISTORICAL_MEAN_RECEIPT_METHOD } from './general-receipt-forecast';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { hybridIndicatorSnapshot, hybridIndicatorInputs, hybridIndicatorCohort, hybridIndicatorSum } from './planning-hybrid-indicator-inputs';
import type { HybridIndicatorMembership } from './planning-hybrid-indicator-inputs';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import type { HistoricalRatioInputs } from './general-historical-ratios';
import type { CoverageBudget } from './coverage-cost-horizon';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * 32;
/** Explicit authorization, not a generic absent-row-to-zero fallback. */
export const COVERAGE_PROVISIONAL_ZERO_POLICY = Object.freeze({ year: 2026, gender: 'MUJER', type: 'ZAPATO', months: Object.freeze([6, 8, 9]) });
/** Keep historical coverage byte-identical; extend only the observational coverage row, never accounting GMROI. */
export function generalCoverageDays(input: HistoricalRatioInputs, historical = generalHistoricalRatios(input)) {
  if (!historical || !input.scope) return null;
  const { scope, rows, history, commercial: c } = input;
  const budget = coverageBudgetMonths(scope, c?.cacheVersion, input.budget ?? null);
  const decisions = c && c.source === 'bigquery' && c.table === 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL'
    && c.brand === scope.brand && c.className === scope.className && c.year === scope.year ? selectV2CommercialMonths(c, scope) : [];
  if (hybridFinancialCalendarActive(input.hybridFinancialPreparation)) {
    const stocks = hybridGeneralStocks(input);
    const costs = Array.from({ length: 12 }, (_, i) => {
      const month = i + 1, own = rows.filter(r => r.year === scope.year && r.month === month), r = own[0];
      const selected = decisions.filter(d => d.month === month), d = selected[0];
      return { year: scope.year, month, closing: stocks?.find(p => p.month === month)?.closing ?? null,
        cost: own.length === 1 && selected.length === 1 && d.status === 'available'
          && finite(r.cost) && finite(d.cost) && near(r.cost, d.cost) ? r.cost : null };
    });
    const horizon = [...costs, ...budget.months.map(p => ({ year: p.year, month: p.month, closing: null, cost: p.cost }))];
    return costs.map(p => {
      const indicator = calculatePlanningCoverageDays(horizon, scope.year, p.month);
      return { month: p.month, indicator: { ...indicator, description: indicator.description
        + ' Corte independiente del Modelo híbrido. Stock publicado condicionado hasta '
        + input.hybridFinancialPreparation!.effectiveGeneralAnchorMonth + '/' + scope.year
        + '; continuidad posterior estimada con el motor y presupuesto M2 existentes. Los ingresos históricos desconocidos no invalidan un cierre publicado compatible. '
        + budget.provenance + ' ' + budget.reason } };
    });
  }
  const unique = (month: number) => { const a = rows.filter(r => r.year === scope.year && r.month === month); return a.length === 1 ? a[0] : null; };
  const september = history.filter(r => r.year === 2026 && r.month === 9 && r.source === 'bigquery' && r.quality === 'observed');
  const e = september[0]?.daysEvidence;
  let previous = september.length === 1 && e?.table === 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO'
    && Number(e.version) > 0 && e.records > 0 && e.segmentsComplete && e.collectionsUnique && e.closingNullRows === 0
    && unique(9)?.readOnly && unique(9)?.closing === september[0].closing && finite(september[0].closing) && september[0].closing >= 0 ? september[0].closing : null;
  const projected = [10, 11, 12].map(month => {
    const r = unique(month);
    const valid = previous !== null && r && !r.readOnly && r.receiptEstimateMethod === HISTORICAL_MEAN_RECEIPT_METHOD
      && finite(r.opening) && finite(r.receipts) && r.receipts >= 0 && finite(r.adjustments) && r.adjustments === 0
      && finite(r.cost) && r.cost >= 0 && finite(r.closing) && r.closing >= 0 && near(r.opening, previous)
      && near(r.closing, r.opening + r.receipts + r.adjustments - r.cost);
    previous = valid ? r.closing : null;
    return { year: 2026, month, closing: previous, cost: null as number | null };
  });
  const costs = rows.filter(r => r.year === 2026).map(r => {
    const found = decisions.filter(d => d.month === r.month), d = found[0];
    return { year: r.year, month: r.month, closing: projected.find(p => p.month === r.month)?.closing ?? null,
      cost: found.length === 1 && d?.status === 'available' && finite(d.cost) && d.cost >= 0 && finite(r.cost) && r.cost >= 0 && near(r.cost, d.cost) ? r.cost : null };
  });
  const horizon = [...costs, ...budget.months.map(p => ({ year: p.year, month: p.month, closing: null, cost: p.cost }))];
  return [...historical.map(p => ({ month: p.month, indicator: p.coverage })), ...projected.map(p => {
    const indicator = calculatePlanningCoverageDays(horizon, scope.year, p.month);
    return { month: p.month, indicator: { ...indicator, description: indicator.description + ' Cobertura provisional Marca/Clase. Stock proyectado M2 desde septiembre; costos generales sin modificar. '
      + budget.provenance + ' ' + budget.reason + (p.closing === null ? ' Falta una trayectoria M2 continua y compatible desde septiembre.' : '')
      + ' No es la cobertura objetivo de reposición de 30 días.' } };
  })];
}
export function coverageAuditedZero(s: ObservedPlanningSnapshot, month: number, id: string): boolean {
  const policy = COVERAGE_PROVISIONAL_ZERO_POLICY;
  if (s.year !== policy.year || !policy.months.includes(month) || id !== JSON.stringify([policy.gender, policy.type])) return false;
  const points = s.study.input.months.filter(m => m.month === month), costs = points.length === 1 ? points[0].costs.filter(r => r.groupId === id) : [];
  const cells = s.study.coverage.cells.filter(r => r.month === month && r.groupId === id), cell = cells[0];
  const audits = s.study.coverage.audit.periods.filter(r => r.year === s.year && r.month === month), audit = audits[0];
  return costs.length === 1 && costs[0].evidence === 'source-zero-provisional' && costs[0].value === '0'
    && cells.length === 1 && !!cell && cell.kind === 'source-audited-zero' && cell.periodLoadConfirmed === false
    && audits.length === 1 && !!audit && audit.state === 'passed' && audit.primaryRecords === audit.businessRecords && audit.primaryCost === audit.businessCost
    && s.sources.commercial.version === s.sources.commercialBusiness.version
    && !s.commercial.some(r => r.month === month && JSON.stringify([r.gender, r.type]) === id)
    && !s.commercialBusinesses.some(r => r.month === month && JSON.stringify([r.gender, r.type]) === id);
}
type JointCosts = ReturnType<typeof auxiliaryCoverageCosts>;
interface IntermediateCoverageResult {
  ids:string[];count:number;total:number;partial:boolean;issue:string;
  rows:Array<{year:number;month:number;closing:number|null;cost:number|null}>;
  indicators:Array<ReturnType<typeof calculatePlanningCoverageDays>&{warning:string;provenance:string}>;
  memberships?:HybridIndicatorMembership[];
}
function hybridCoverageDays(s:ObservedPlanningSnapshot,c:JointCommercialDistribution|null,d:JointReplenishment|null,
  scope:GtcHistoryFilters,horizon:JointCosts|null,now:number):IntermediateCoverageResult {
  const memberships:HybridIndicatorMembership[]=[],indicators:IntermediateCoverageResult['indicators']=[];
  let rows:IntermediateCoverageResult['rows']=[],issue='';
  try{
    const input=hybridIndicatorInputs(s,c,d,scope,now,horizon);
    for(let end=1;end<=12;end++){
      const cohort=hybridIndicatorCohort(input.groups,end,g=>({closing:input.stock(g,end),costs:Array.from({length:12},(_,i)=>{
        const n=end+i+1,year=2026+Math.floor((n-1)/12),month=(n-1)%12+1;
        return {year,month,cost:input.cost(g,year,month,(id,m)=>coverageAuditedZero(s,m,id))};
      })})),member=cohort.membership;memberships.push(member);
      rows=Array.from({length:24},(_,i)=>{
        const year=2026+Math.floor(i/12),month=i%12+1,index=i+1-end-1;
        return {year,month,closing:year===2026&&month===end&&cohort.members.length?hybridIndicatorSum(cohort.members.map(m=>m.value.closing)):null,
          cost:index>=0&&index<12&&cohort.members.length?hybridIndicatorSum(cohort.members.map(m=>m.value.costs[index].cost)):null};
      });
      const indicator=calculatePlanningCoverageDays(rows,2026,end);
      const description='Cobertura híbrida provisional. Stock efectivo al cierre de '+end+'/2026; doce costos posteriores, excluido el mes del cierre. '
        +'Universo fijo '+member.groupIds.length+'/'+member.total+' dentro de este cálculo: '+member.groupIds.join(', ')+'. '+member.excluded.join(' ')
        +' Revisión histórica '+s.revision+'; comercial '+(c?.revision??'no requerida')+'. Las recepciones y stocks posteriores al cierre no intervienen en el indicador. '
        +'Se conservan los costos cero provisionales auditados y las condiciones de las proyecciones originales. '+input.provenance;
      indicators.push({...indicator,warning:(member.partial?'Parcial '+member.groupIds.length+'/'+member.total+'. ':'')+description,provenance:indicator.description+' '+description});
    }
  }catch(error){issue=error instanceof Error?error.message:'Fuentes incompatibles.';}
  if(indicators.length!==12)for(let month=indicators.length+1;month<=12;month++){
    memberships.push({month,groupIds:[],total:0,partial:true,excluded:[issue]});indicators.push({...calculatePlanningCoverageDays([],2026,month),warning:issue,provenance:issue});
  }
  const last=memberships[11];return {ids:last.groupIds,count:last.groupIds.length,total:last.total,partial:last.partial,issue,rows,indicators,memberships};
}
/** Fixed financial cohort. Missing cost/stock never removes a Type from the numerator or denominator. */
export function intermediateCoverageDays(s: ObservedPlanningSnapshot | null, c: JointCommercialDistribution | null,
  d: JointReplenishment | null, scope: GtcHistoryFilters, horizon: JointCosts | null, now = Date.now()):IntermediateCoverageResult|null {
  if (scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL) return null;
  if(s&&hybridIndicatorSnapshot(s))return hybridCoverageDays(s,c,d,scope,horizon,now);
  let issue = '', selected: string[] = [], ids: string[] = [], labels: string[] = [];
  try {
    if (!s || !c || !d || !horizon) throw Error('Falta el horizonte auxiliar o una trayectoria financiera compatible.');
    validateObservedPlanningSnapshot(s, scope, now);
    const expectedRevision = JSON.parse(horizon.revision) as unknown[];
    if (expectedRevision[1] !== s.revision || expectedRevision[2] !== c.revision) throw Error('El horizonte auxiliar pertenece a otra revisión.');
    const groups = s.study.input.composition.groups.filter(g => JSON.stringify(g.gender) === scope.gender && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type));
    selected = groups.map(g => g.id);
    const checked = intermediateInventoryTargets(s, c, d, scope, undefined, now);
    if (checked?.state !== 'provisional') throw Error(checked?.reason || 'No hay una trayectoria financiera completa.');
    ids = groups.filter(g => [10, 11, 12].every(month => d.months.find(m => m.month === month)?.rows.some(r => r.id === g.id && r.state === 'provisional'))).map(g => g.id);
    if (!ids.length || ids.length !== checked.eligible) throw Error('Universos financieros incompatibles.');
    for (const m of d.months) {
      const displayed = m.rows.filter(r => selected.includes(r.id) && r.state === 'provisional').map(r => r.id);
      if (displayed.length !== ids.length || displayed.some(id => !ids.includes(id))) throw Error('El subtotal cambia de Tipos entre meses.');
    }
    labels = groups.filter(g => ids.includes(g.id)).map(g => g.type);
  } catch (error) { issue = error instanceof Error ? error.message : 'Fuentes incompatibles.'; ids = []; }
  const partial = ids.length !== selected.length, reasons = new Map<string, string>(), zeroMonths: number[] = [];
  const sum = (values: string[]) => Number(inventoryMoney(values.reduce((n, v) => n + inventoryUnits(v, 9), 0n), 9));
  const rows = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    if (issue || !s || !c || !d) return { year: 2026, month, closing: null, cost: null };
    const stocks = ids.map(id => month <= 9 ? s.study.reconstruction.rows.filter(r => r.groupId === id && r.month === month).map(r => r.closing)
      : d.months.filter(m => m.month === month).flatMap(m => m.rows.filter(r => r.id === id && r.state === 'provisional').map(r => r.closing)));
    const closing = stocks.every(a => a.length === 1 && a[0] !== null && finite(Number(a[0])) && Number(a[0]) >= 0) ? sum(stocks.map(a => a[0]!)) : null;
    const costs = ids.map(id => {
      if (month > 9) {
        const a = c.months.filter(m => m.month === month).flatMap(m => m.allocations.filter(r => r.id === id));
        return a.length === 1 ? a[0].cost : null;
      }
      const points = s.study.input.months.filter(m => m.month === month), a = points.length === 1 ? points[0].costs.filter(r => r.groupId === id) : [];
      if (a.length !== 1) return null;
      if (a[0].evidence === 'observed' || a[0].evidence === 'certified-zero') return a[0].value;
      if (coverageAuditedZero(s, month, id)) { zeroMonths.push(month); return a[0].value; }
      return null;
    });
    const cost = costs.every(v => v !== null && finite(Number(v)) && Number(v) >= 0) ? sum(costs as string[]) : null;
    if (cost === null) reasons.set(month + '/2026', 'Falta costo compatible del conjunto fijo; ausencia no equivale a cero.');
    return { year: 2026, month, closing, cost };
  });
  for (let month = 1; month <= 12; month++) {
    const frames = horizon?.frames.filter(m => m.year === 2027 && m.month === month) ?? [], frame = frames.length === 1 ? frames[0] : null;
    const values = ids.map(id => { const a = frame?.allocations.filter(r => r.id === id) ?? []; return a.length === 1 ? a[0].cost : null; });
    const cost = !issue && ids.length > 0 && values.every(v => v !== null && finite(Number(v)) && Number(v) >= 0) ? sum(values as string[]) : null;
    if (cost === null) reasons.set(month + '/2027', frame?.reason || 'Grupo sin referencia auxiliar de costo suficiente.');
    rows.push({ year: 2027, month, closing: null, cost });
  }
  const indicators = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, indicator = calculatePlanningCoverageDays(rows, 2026, month);
    const missing = rows.filter(r => r.cost === null && r.year * 12 + r.month > 2026 * 12 + month && r.year * 12 + r.month <= 2026 * 12 + month + 12);
    const zeroWarning = zeroMonths.some(m => m > month) ? ' Incluye costos cero provisionales auditados de ZAPATO: no certifican cierre operacional.' : '';
    return { ...indicator, warning: 'Días Cobertura provisionales: stock final / consumo diario promedio de los doce meses siguientes. '
      + (partial ? 'Subtotal fijo ' + ids.length + '/' + selected.length + ' Tipos. ' : '') + zeroWarning
      + (issue ? ' ' + issue : indicator.value === null ? ' Pendiente: ' + missing.map(r => r.month + '/' + r.year + ' ' + reasons.get(r.month + '/' + r.year)).join('; ') : ' Horizonte de costos estimado y condicional; no es la cobertura objetivo de 30 días.'),
      provenance: indicator.description + ' ' + issue + ' Universo fijo ' + ids.length + '/' + selected.length + ': ' + labels.join(', ')
        + '. Stock histórico reconstruido y stock futuro simulado del mismo conjunto. Enero-septiembre no cambia de universo dentro del indicador. Revisión histórica '
        + (s?.revision ?? 'pendiente') + '. ' + [...new Set(horizon?.frames.map(f => f.provenance) ?? [])].join(' ') + zeroWarning };
  });
  return { ids, count: ids.length, total: selected.length, partial, issue, rows, indicators };
}
export function connectIntermediateCoverageRows(rows: MonthlyGridRow[], s: ObservedPlanningSnapshot | null, c: JointCommercialDistribution | null,
  d: JointReplenishment | null, scope: GtcHistoryFilters, horizon: JointCosts | null, now = Date.now()): MonthlyGridRow[] {
  const result = intermediateCoverageDays(s, c, d, scope, horizon, now);
  if (!result) return rows;
  const read = (month: number): MonthlyValueCell => {
    const r = result.indicators[month - 1];
    const partial=result.memberships?.[month-1].partial??result.partial;
    return { kind: 'value', context: 'segment', value: r.value, unit: 'days', dayDecimals: 0, emptyLabel: 'Pendiente',
      availability: r.value === null ? 'not-connected' : partial ? 'partial' : 'provisional', focusable: true, warning: r.warning, provenance: r.provenance };
  };
  return rows.map(row => row.id !== 'coverage-days' ? row : { ...row, label: 'Días Cobertura',
    unit: 'Días · ' + (!result.memberships&&result.partial ? 'Parcial ' + result.count + '/' + result.total + ' · ' : '') + 'Provisional', description: PLANNING_COVERAGE_DAYS_FORMULA,
    cells: result.indicators.map(r => read(r.month)), periodCells: {
      1: { ...read(6), provenance: 'H1: cobertura al cierre de junio. ' + read(6).provenance },
      2: { ...read(12), provenance: 'H2: cobertura al cierre de diciembre. ' + read(12).provenance },
      year: { ...read(12), provenance: 'Total anual: cobertura al cierre de diciembre. ' + read(12).provenance } } });
}
