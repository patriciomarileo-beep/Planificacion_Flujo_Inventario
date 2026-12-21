import { hybridInventoryCalendarActive } from './planning-hybrid-financial-calendar';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { hybridIndicatorSnapshot, hybridIndicatorInputs, hybridIndicatorCohort, hybridIndicatorSum } from './planning-hybrid-indicator-inputs';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';

export interface PartialFinancialDaysContext {
  snapshot: ObservedPlanningSnapshot | null;
  commercial: JointCommercialDistribution | null;
  now?: number;
}
const q = (v: string | number | null) => inventoryUnits(v, 9);
const money = (v: bigint) => Number(inventoryMoney(v, 9));
const months = [10, 11, 12] as const;
function hybridPartialDays(scope:GtcHistoryFilters,d:JointReplenishment,context:PartialFinancialDaysContext,end:number){
  const result={ready:false,count:0,total:0,groupIds:[] as string[],reason:'',provenance:'',series:[] as Array<{year:number;month:number;cost:number;closing:number|null}>};
  try{
    if(!context.snapshot||!Number.isInteger(end)||end<(hybridInventoryCalendarActive(context.snapshot)?1:10)||end>12)throw Error('Período híbrido no compatible.');
    const input=hybridIndicatorInputs(context.snapshot,context.commercial,d,scope,context.now??Date.now());
    const cohort=hybridIndicatorCohort(input.groups,end,g=>({closing:input.stock(g,end),costs:Array.from({length:end},(_,i)=>input.cost(g,2026,i+1))}));
    result.groupIds=cohort.membership.groupIds;result.total=cohort.membership.total;result.count=result.groupIds.length;
    if(!result.count)throw Error(cohort.membership.excluded.join(' ')||'Sin cohorte compatible.');
    result.series=Array.from({length:end},(_,i)=>({year:2026,month:i+1,
      cost:hybridIndicatorSum(cohort.members.map(g=>g.value.costs[i])),closing:i+1===end?hybridIndicatorSum(cohort.members.map(g=>g.value.closing)):null}));
    result.provenance='DF híbrido provisional; '+result.count+'/'+result.total+' Tipos, mismos stocks efectivos y costos en todo el acumulado enero–'+end+'. '
      +result.groupIds.join(', ')+'. '+cohort.membership.excluded.join(' ')+' No depende de ingresos ni stocks posteriores al cierre evaluado. '
      +'Los ceros históricos auditados mantienen su condición provisional. Revisión '+context.snapshot.revision+'. '+input.provenance;
    result.ready=true;
  }catch(error){result.reason=error instanceof Error?error.message:'Insumos incompatibles.';}
  return result;
}
/** Prepare a fixed financial subtotal; the shared financial-days function still calculates the indicator. */
export function partialPlanningFinancialDays(scope: GtcHistoryFilters, d: JointReplenishment, context: PartialFinancialDaysContext, end=12) {
  if(hybridIndicatorSnapshot(context.snapshot))return hybridPartialDays(scope,d,context,end);
  const result = { ready: false, count: 0, total: 0, groupIds: [] as string[], reason: '', provenance: '',
    series: [] as Array<{ year: number; month: number; cost: number; closing: number | null }> };
  try {
    const s = context.snapshot, c = context.commercial;
    if (!s || !c) throw Error('Falta el corte histórico o la distribución comercial compatible del subtotal.');
    validateObservedPlanningSnapshot(s, scope, context.now);
    // Reuse the fixed-cohort adapter's source, commercial-pair and continuity checks.
    const checked = intermediateInventoryTargets(s, c, d, scope, undefined, context.now);
    if (!checked || checked.state !== 'provisional') throw Error(checked?.reason || 'No hay trayectoria financiera compatible.');
    if (scope.gender !== JSON.stringify('MUJER') || scope.type !== GTC_ALL) throw Error('El indicador parcial está autorizado únicamente para el subtotal de MUJER.');
    const selected = s.study.input.composition.groups.filter(g => JSON.stringify(g.gender) === scope.gender);
    const cohort = selected.filter(g => months.every(month => d.months.find(m => m.month === month)?.rows.some(r => r.id === g.id && r.state === 'provisional')));
    result.total = selected.length; result.count = cohort.length; result.groupIds = cohort.map(g => g.id).sort();
    if (!cohort.length || cohort.length !== checked.eligible) throw Error('La cohorte comercial y la trayectoria financiera no coinciden.');
    const provisional: string[] = [];
    for (let month = 1; month <= 12; month++) {
      let cost = 0n, closing: number | null = null;
      if (month <= 9) {
        const entries = s.study.input.months.filter(m => m.month === month), input = entries[0];
        if (entries.length !== 1 || input.coverage !== 'complete' || input.commercialRevision !== s.sources.commercial.version
          || input.financialRevision !== s.sources.financial.version) throw Error(month + '/2026: falta cobertura histórica o su revisión compatible.');
        for (const g of cohort) {
          const costs = input.costs.filter(r => r.groupId === g.id), entry = costs[0];
          if (costs.length !== 1 || entry.value === null) throw Error(month + '/2026: costo histórico desconocido o duplicado de ' + g.type + '.');
          const value = q(entry.value), cell = s.study.coverage.cells.find(r => r.month === month && r.groupId === g.id);
          if (entry.evidence === 'observed') { /* Verified against commercial records by the snapshot validator. */ }
          else if (value === 0n && entry.evidence === 'certified-zero' && cell?.kind === 'certified-zero' && cell.periodLoadConfirmed === true) { /* Certified source zero. */ }
          else if (value === 0n && entry.evidence === 'source-zero-provisional' && cell?.kind === 'source-audited-zero'
            && s.study.coverage.audit.periods.some(p => p.year === 2026 && p.month === month && p.state === 'passed')) provisional.push(month + '/2026: ' + g.type);
          else throw Error(month + '/2026: evidencia histórica insuficiente de ' + g.type + '.');
          cost += value;
        }
      } else {
        const rows = d.months.find(m => m.month === month)!.rows;
        const displayed = rows.filter(r => r.gender === 'MUJER' && r.state === 'provisional');
        if (displayed.length !== cohort.length || displayed.some(r => !result.groupIds.includes(r.id))) throw Error(month + '/2026: el stock mostrado usa un conjunto distinto de Tipos.');
        const stock = displayed.reduce((n, r) => n + q(r.closing), 0n);
        const assessment = checked.rows.find(r => r.close.month === month);
        if (!assessment || q(assessment.stock) !== stock) throw Error(month + '/2026: el stock agregado no coincide con el subtotal compatible.');
        cost = displayed.reduce((n, r) => n + q(r.cost), 0n); closing = money(stock);
      }
      result.series.push({ year: 2026, month, cost: money(cost), closing });
    }
    const excluded = selected.filter(g => !result.groupIds.includes(g.id)).map(g => g.type);
    result.provenance = 'Días Financieros provisionales — Subtotal parcial ' + result.count + '/' + result.total + ' Tipos de MUJER. '
      + 'El stock final y los costos acumulados desde enero corresponden únicamente al mismo conjunto fijo: ' + cohort.map(g => g.type).join(', ') + '. '
      + excluded.join(' y ') + ' permanecen excluidos por falta de proyección financiera completa. No representa el indicador total de MUJER. '
      + 'Enero–septiembre conserva el alcance histórico original; desde octubre cambia al subtotal indicado, sin recalcular el histórico. '
      + (provisional.length ? 'Meses sin costo registrado tratados como cero provisional bajo controles de extracción (source-zero-provisional): ' + provisional.join('; ') + '. No son ceros operacionales certificados. ' : '')
      + 'Corte histórico ' + s.fetchedAt + '; revisión ' + s.revision + '; planificación ' + d.revision + '. ';
    result.ready = true;
  } catch (error) { result.reason = error instanceof Error ? error.message : 'Insumos del subtotal incompatibles.'; result.series = []; }
  return result;
}
