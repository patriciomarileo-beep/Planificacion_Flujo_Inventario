
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { auditedCommercialAbsence, PROVISIONAL_COMMERCIAL_ZERO_LABEL } from './commercial-source-absence';
import type { AuditedCommercialZero } from './commercial-source-absence';
import { allocationWarnings } from './gtc-allocation-model';
import { hybridIndicatorSnapshot, hybridIndicatorInputs, hybridIndicatorCohort, hybridIndicatorSum } from './planning-hybrid-indicator-inputs';
import type { HybridIndicatorMembership } from './planning-hybrid-indicator-inputs';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';

export const COMMERCIAL_GMROI_FORMULA = '(SUM(Venta neta - Costo comercial, enero-mes) × 12 / mes) / (SUM(Stock final, enero-mes) / mes)';
export interface CommercialGmroiMonth {
  year: number; month: number; margin: number | null; closing: number | null;
  issues: string[]; provenance: string; provisionalZeros?: readonly AuditedCommercialZero[];
}
interface CommercialGmroiResult {
  count:number; total:number; partial:boolean; groupIds:string[]; series:CommercialGmroiMonth[];
  indicators:Array<ReturnType<typeof calculateCommercialGmroi>&{monthlyMargin:number|null;provisionalZeros:readonly AuditedCommercialZero[];provenance:string}>;
  issue:string; revisions:{historical:string|null;commercial:string|null;financial:string|null};
  memberships?:HybridIndicatorMembership[];
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Same annualization and closing-stock mean as GMROI accounting; no accounting response is fabricated. */
export function calculateCommercialGmroi(rows: readonly CommercialGmroiMonth[], year: number, month: number) {
  const valid = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12;
  const prefix = valid ? Array.from({ length: month }, (_, i) => {
    const matches = rows.filter(r => r.year === year && r.month === i + 1), r = matches.length === 1 ? matches[0] : undefined;
    return { month: i + 1, margin: finite(r?.margin) ? r.margin : null,
      closing: finite(r?.closing) && r.closing >= 0 ? r.closing : null,
      reason: matches.length !== 1 ? 'mes ausente o duplicado' : r?.issues.join('; ') ?? '' };
  }) : [];
  const missingMargin = prefix.filter(r => r.margin === null).map(r => r.month);
  const missingStock = prefix.filter(r => r.closing === null).map(r => r.month);
  const cumulativeMargin = valid && !missingMargin.length ? prefix.reduce((n, r) => n + r.margin!, 0) : null;
  const cumulativeStock = valid && !missingStock.length ? prefix.reduce((n, r) => n + r.closing!, 0) : null;
  const annualizedMargin = cumulativeMargin !== null ? cumulativeMargin * 12 / month : null;
  const averageStock = cumulativeStock !== null ? cumulativeStock / month : null;
  const candidate = finite(annualizedMargin) && finite(averageStock) && averageStock > 0 ? annualizedMargin / averageStock : null;
  const value = finite(candidate) ? candidate === 0 ? 0 : candidate : null;
  const reason = !valid ? 'Período no válido.' : missingMargin.length || missingStock.length
    ? (missingMargin.length ? 'Margen comercial pendiente en meses ' + missingMargin.join(', ') + '. ' : '')
      + (missingStock.length ? 'Stock final compatible pendiente en meses ' + missingStock.join(', ') + '. ' : '')
      + prefix.filter(r => r.margin === null || r.closing === null).map(r => r.month + '/2026: ' + r.reason).join(' ')
    : !finite(averageStock) || averageStock <= 0 ? 'Inventario promedio cero o inválido; indicador pendiente.'
      : value === null ? 'Resultado no finito; indicador pendiente.' : 'Calculado sobre margen comercial y promedio de cierres del mismo universo.';
  return { year, month, value, status: value === null ? 'pending' as const : 'provisional' as const,
    cumulativeMargin, annualizedMargin, cumulativeStock, averageStock, missingMargin, missingStock, reason };
}
function hybridCommercialGmroi(s:ObservedPlanningSnapshot,c:JointCommercialDistribution|null,d:JointReplenishment|null,scope:GtcHistoryFilters,now:number):CommercialGmroiResult {
  const memberships:HybridIndicatorMembership[]=[],indicators:CommercialGmroiResult['indicators']=[];
  let issue='',series:CommercialGmroiMonth[]=[];
  try {
    const input=hybridIndicatorInputs(s,c,d,scope,now);
    for(let end=1;end<=12;end++){
      const cohort=hybridIndicatorCohort(input.groups,end,g=>Array.from({length:end},(_,i)=>({month:i+1,closing:input.stock(g,i+1),margin:input.margin(g,i+1)})));
      const member=cohort.membership;memberships.push(member);
      series=Array.from({length:end},(_,i)=>({year:2026,month:i+1,
        margin:cohort.members.length?cohort.members.reduce((n,g)=>n+g.value[i].margin.value,0):null,
        closing:cohort.members.length?hybridIndicatorSum(cohort.members.map(g=>g.value[i].closing)):null,
        issues:member.excluded,provenance:'Stock efectivo híbrido y margen de las fuentes comerciales originales; mismo conjunto en todo el acumulado.',
        provisionalZeros:cohort.members.flatMap(g=>g.value[i].margin.zeros)}));
      const result=calculateCommercialGmroi(series,2026,end);
      indicators.push({...result,monthlyMargin:series[end-1].margin,provisionalZeros:series.flatMap(r=>r.provisionalZeros??[]),
        provenance:'GMROI comercial híbrido provisional. '+COMMERCIAL_GMROI_FORMULA+'. Acumulado enero–'+end+'. Universo '+member.groupIds.length+'/'+member.total
          +' Tipos, fijo dentro de este cálculo: '+member.groupIds.join(', ')+'. '+member.excluded.join(' ')+' Fuente comercial '+s.sources.commercial.table
          +' · revisión '+s.sources.commercial.version+'. Stock efectivo · revisión '+s.revision+'. No depende de ingresos o cierres posteriores al período. '+input.provenance});
    }
  }catch(error){issue=error instanceof Error?error.message:'Fuentes incompatibles.';}
  if(indicators.length!==12){for(let month=indicators.length+1;month<=12;month++){
    memberships.push({month,groupIds:[],total:0,partial:true,excluded:[issue]});
    indicators.push({...calculateCommercialGmroi([],2026,month),monthlyMargin:null,provisionalZeros:[],provenance:issue});
  }}
  const last=memberships[11];
  return {count:last.groupIds.length,total:last.total,partial:last.partial,groupIds:last.groupIds,series,indicators,memberships,issue,
    revisions:{historical:s.revision,commercial:c?.revision??null,financial:d?.revision??null}};
}
/** Fixed-cohort, read-only bridge. Only an independently checked extraction absence permits provisional margin zero. */
export function intermediateCommercialGmroi(s: ObservedPlanningSnapshot | null, c: JointCommercialDistribution | null,
  d: JointReplenishment | null, scope: GtcHistoryFilters, now = Date.now()):CommercialGmroiResult|null {
  if (scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL) return null;
  if(s&&hybridIndicatorSnapshot(s))return hybridCommercialGmroi(s,c,d,scope,now);
  let issue = '', selected: Array<{ id: string; gender: string; type: string }> = [], cohort: typeof selected = [];
  let futureReady = false;
  try {
    if (!s) throw Error('Falta la reconstrucción histórica compatible del contexto.');
    validateObservedPlanningSnapshot(s, scope, now);
    selected = s.study.input.composition.groups.filter(g => JSON.stringify(g.gender) === scope.gender
      && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type));
    if (!selected.length) throw Error('Género/Tipo fuera del universo histórico compatible.');
    const checked = intermediateInventoryTargets(s, c, d, scope, undefined, now);
    futureReady = checked?.state === 'provisional';
    if (scope.type !== GTC_ALL) cohort = selected;
    else {
      if (!futureReady || !d) throw Error('No se puede identificar un subtotal financiero futuro fijo y compatible.');
      // This is the financial cohort, not an intersection that drops Types with missing historical margin.
      cohort = selected.filter(g => [10, 11, 12].every(month => d.months.find(m => m.month === month)?.rows.some(r => r.id === g.id && r.state === 'provisional')));
      if (!cohort.length || cohort.length !== checked!.eligible) throw Error('Los universos comercial y financiero no coinciden.');
      const ids = new Set(cohort.map(g => g.id));
      for (const m of d.months) {
        const displayed = m.rows.filter(r => selected.some(g => g.id === r.id) && r.state === 'provisional');
        if (displayed.length !== cohort.length || displayed.some(r => !ids.has(r.id))) throw Error('El subtotal financiero cambia de Tipos entre meses; no se mezclan universos.');
      }
    }
  } catch (error) { issue = error instanceof Error ? error.message : 'Fuentes incompatibles.'; cohort = []; }
  const partial = cohort.length !== selected.length;
  const scopeText = scope.brand + ' / ' + scope.className + ' / ' + scope.gender + ' / ' + scope.type;
  const sourceText = s ? 'Stock histórico reconstruido, no inventario físico certificado. Fuente comercial ' + s.sources.commercial.table
    + ' · revisión ' + s.sources.commercial.version + '; fuente financiera ' + s.sources.financial.table + ' · revisión ' + s.sources.financial.version + '. ' : '';
  const ids = cohort.map(g => g.id), number = (v: string | number | null | undefined) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return null;
    return Number(v);
  };
  const series: CommercialGmroiMonth[] = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, issues: string[] = [], provisionalZeros: AuditedCommercialZero[] = [];
    let margin: number | null = 0, closing: number | null = 0;
    if (issue || !s || !cohort.length) return { year: 2026, month, margin: null, closing: null,
      issues: [issue || 'Sin cohorte compatible.'], provenance: sourceText };
    for (const g of cohort) {
      if (month <= 9) {
        const stocks = s.study.reconstruction.rows.filter(r => r.month === month && r.groupId === g.id);
        const stock = stocks.length === 1 ? number(stocks[0].closing) : null;
        if (stock === null || stock < 0) { closing = null; issues.push(g.type + ': cierre reconstruido ausente, duplicado o inválido.'); }
        else if (closing !== null) closing += stock;
        const raw = s.commercial.filter(r => r.year === 2026 && r.month === month && JSON.stringify([r.gender, r.type]) === g.id);
        const unique = new Set(raw.map(r => JSON.stringify([r.collection, r.gender, r.type]))).size === raw.length;
        const absence = !raw.length ? auditedCommercialAbsence(s, scope, g.id, month, now) : null;
        if (absence) { provisionalZeros.push(absence); }
        else if (!raw.length || !unique || raw.some(r => !Number.isSafeInteger(r.records) || r.records <= 0 || r.invalidSales !== 0 || r.invalidCost !== 0 || !finite(r.sales) || !finite(r.cost))) {
          margin = null; issues.push(g.type + ': venta/costo comercial histórico ausente, duplicado o inválido; ausencia no equivale a cero.');
        } else if (margin !== null) {
          // Keep the original commercial FLOAT64 precision and all signs.
          margin += raw.reduce((n, r) => n + r.sales! - r.cost!, 0);
        }
      } else {
        const frames = c?.months.filter(m => m.month === month) ?? [], cm = frames.length === 1 ? frames[0] : undefined;
        const allocations = cm?.allocations.filter(r => r.id === g.id) ?? [], a = allocations.length === 1 ? allocations[0] : undefined;
        const dm = d?.months.filter(m => m.month === month) ?? [], own = dm.length === 1 ? dm[0].rows.filter(r => r.id === g.id) : [], r = own.length === 1 ? own[0] : undefined;
        const sales = number(a?.sales), cost = number(a?.cost), stock = number(r?.closing);
        if (!futureReady || !cm || cm.mode !== 'estimated' || sales === null || cost === null) {
          margin = null; issues.push(g.type + ': venta/costo futuro sin una trayectoria compatible.');
        } else if (margin !== null) margin += sales - cost;
        if (!futureReady || !r || r.state !== 'provisional' || stock === null || stock < 0) {
          closing = null; issues.push(g.type + ': cierre futuro pendiente o no viable.');
        } else if (closing !== null) closing += stock;
      }
    }
    if (margin !== null && !Number.isFinite(margin)) { margin = null; issues.push('Margen agregado no finito.'); }
    if (closing !== null && !Number.isFinite(closing)) { closing = null; issues.push('Stock agregado no finito.'); }
    // Future stocks must equal the very same fixed financial subtotal shown in the sheet.
    if (month > 9 && closing !== null && d) {
      const displayed = d.months.find(m => m.month === month)!.rows.filter(r => ids.includes(r.id));
      const exact = inventoryMoney(displayed.reduce((n, r) => n + inventoryUnits(r.closing!, 9), 0n), 9);
      if (Math.abs(closing - Number(exact)) > 1e-8) { closing = null; issues.push('El stock no coincide con el subtotal financiero compatible.'); }
    }
    const future = c?.months.find(m => m.month === month);
    const origin = month <= 9 ? 'Ventas y costos GT históricos registrados; stock reconstruido provisionalmente.'
      : future?.origin === 'REAL' ? 'Octubre: REAL comercial agregado, con venta y costo GT atribuidos; stock futuro simulado.'
        : 'Venta y costo GT proyectados desde FORECAST; stock futuro simulado.';
    return { year: 2026, month, margin, closing, issues, ...(provisionalZeros.length ? { provisionalZeros } : {}), provenance: sourceText + origin
      + (provisionalZeros.length ? ' ' + provisionalZeros.map(p => p.provenance).join(' ') : '')
      + (allocationWarnings(2026, month).length ? ' Advertencias históricas de registros repetidos conservadas; no se deduplican movimientos.' : '')
      + (month > 9 ? ' ' + (future?.provenance ?? 'Sin procedencia futura compatible.') : '') };
  });
  const indicators = series.map(p => ({ ...calculateCommercialGmroi(series, 2026, p.month), monthlyMargin: p.margin,
    provisionalZeros: series.slice(0, p.month).flatMap(r => r.provisionalZeros ?? []),
    provenance: 'GMROI COMERCIAL PROVISIONAL · Pendiente de validación de negocio. ' + scopeText + '. '
      + COMMERCIAL_GMROI_FORMULA + '. Margen mensual = venta neta - costo comercial; no es margen contable. '
      + 'Universo fijo ' + cohort.length + '/' + selected.length + ' Tipos: ' + cohort.map(g => g.type).join(', ') + '. '
      + 'Mismo universo de margen e inventario desde enero; no se promedian GMROI ni porcentajes. '
      + 'El inventario promedio usa cierres mensuales, excluye aperturas. ' + series.slice(0, p.month).map(r => r.provenance).join(' ') }));
  return { count: cohort.length, total: selected.length, partial, groupIds: ids, series, indicators,
    issue, revisions: { historical: s?.revision ?? null, commercial: c?.revision ?? null, financial: d?.revision ?? null } };
}
export function connectIntermediateCommercialGmroi(rows: MonthlyGridRow[], s: ObservedPlanningSnapshot | null,
  c: JointCommercialDistribution | null, d: JointReplenishment | null, scope: GtcHistoryFilters, now = Date.now()): MonthlyGridRow[] {
  const result = intermediateCommercialGmroi(s, c, d, scope, now);
  if (!result) return rows;
  const read = (month: number): MonthlyValueCell => {
    const r = result.indicators[month - 1];
    const member=result.memberships?.[month-1],partial=member?.partial??result.partial,count=member?.groupIds.length??result.count,total=member?.total??result.total;
    const summary = 'GMROI comercial provisional, pendiente de validación de negocio. Margen = venta neta menos costo comercial. '
      + 'Margen acumulado × 12 / mes, dividido por el promedio de cierres desde enero. '
      + (partial ? 'Subtotal fijo ' + count + '/' + total + ' Tipos'+(result.memberships?' en el acumulado solicitado. ':'. ') : '')
      + (r.value === null ? r.reason : 'No es el GMROI contable de Marca/Clase.')
      + (r.provisionalZeros.length ? ' ' + [...new Set(r.provisionalZeros.map(p => p.type))].join(', ') + ': ' + PROVISIONAL_COMMERCIAL_ZERO_LABEL + '. No certifica cierre operacional.' : '');
    return { kind: 'value', context: 'segment', value: r.value, unit: 'ratio', focusable: true, emptyLabel: '—',
      availability: r.value === null ? 'not-connected' : partial ? 'partial' : 'provisional',
      negative: r.value !== null && r.value < 0, warning: summary,
      provenance: r.provenance + ' Margen del mes ' + r.monthlyMargin + ' MM$; acumulado ' + r.cumulativeMargin
        + '; anualizado ' + r.annualizedMargin + '; inventario promedio ' + r.averageStock + ' MM$. ' + r.reason };
  };
  return rows.map(row => row.id !== 'gmroi' ? row : { ...row, label: 'GMROI comercial', unit: 'Veces · ' + (!result.memberships&&result.partial ? 'Parcial ' + result.count + '/' + result.total + ' · ' : '') + 'Provisional',
    description: 'Indicador comercial provisional, pendiente de validación de negocio; distinto del GMROI contable general.',
    cells: result.indicators.map(r => read(r.month)),
    periodCells: { 1: { ...read(6), provenance: 'H1: cierre de junio, acumulado enero-junio. ' + read(6).provenance },
      2: { ...read(12), provenance: 'H2: cierre de diciembre, acumulado enero-diciembre; no solo julio-diciembre. ' + read(12).provenance },
      year: { ...read(12), provenance: 'Total anual: cierre de diciembre, acumulado enero-diciembre. ' + read(12).provenance } } });
}
