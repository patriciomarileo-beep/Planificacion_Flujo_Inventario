import { generalAccountingGmroi } from './general-historical-ratios';
import { hybridFinancialCalendarActive, hybridGeneralGmroiStocks } from './planning-hybrid-financial-calendar';
import { indicatorPeriods } from './planning-scenario-indicators-model';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';
import type { ScenarioAccountingEvaluation } from './planning-scenario-financial-model';

/** Only a planning interpretation of the validated external amounts. It never edits the source or GT accounting. */
export function evaluateScenarioAccounting(s: FrozenPlanningScenario,p: ScenarioPlanningPolicies) {
  scenarioAssert(s.inventory&&s.indicators&&s.commerce,'financial-dependency','Falta la cadena financiera para evaluar contabilidad.');
  const dynamic=hybridFinancialCalendarActive(s.inventory.source.hybridFinancialPreparation);
  const balances=dynamic?hybridGeneralGmroiStocks({scope:{brand:s.identity.brand,className:s.identity.className,year:s.identity.year},
    rows:s.inventory.general,history:s.inventory.source.history,commercial:s.originals.totals,
    hybridFinancialPreparation:s.inventory.source.hybridFinancialPreparation}):null;
  const source=s.indicators.source.accounting,rows=s.inventory.general.map(r=>{
    const effective=s.commerce!.months.find(m=>m.month===r.month)!.general;
    const old=s.commerce!.originals.months.find(m=>m.month===r.month)!.general;
    const flow=s.inventory!.scopes.find(t=>t.id==='general')!.months.find(m=>m.month===r.month)!;
    // Reuse the independently validated stock, not the availability of unknown historical movements.
    const stock=balances?.find(p=>p.month===r.month)?.closing;
    return {...r,sales:effective.salesLedger!==old.salesLedger?effective.sales:r.sales,
      closing:dynamic?typeof stock==='number'&&stock===r.closing?r.closing:null:flow.availability==='pending'||flow.availability==='infeasible'?null:r.closing};
  });
  const points=s.indicators.points.map(point=>{
    if(point.scope.kind!=='general'||point.id!=='gmroi'||point.classification!=='pending-policy'
      ||p.accounting!=='hold-original-external-amount')return point;
    const end=point.period.kind==='month'?point.period.month:point.period.period===1?6:12;
    // A sensitivity was computed only when the original accounting universe was validated.
    scenarioAssert(point.sensitivity?.kind==='hold-original-accounting-amount','accounting-source','No hay referencia contable validada para el indicador.');
    const result=generalAccountingGmroi(rows,source?{...source,months:source.months.map(m=>({...m}))}:null,2026,end);
    scenarioAssert(result.value===point.sensitivity.value,'accounting-universe','La política no coincide con la sensibilidad del universo validado.');
    const provenance='Supuesto provisional de planificación: importe contable externo original conservado; no es una contabilización nueva. '+result.description;
    return freezeScenario({...point,value:result.value,reason:result.value===null?provenance:null,provenance,
      classification:result.value===null?'new-dependency-pending' as const:'calculated-compatible' as const,
      availability:result.value===null?'not-calculable' as const:'provisional' as const,
      cell:{...point.cell,value:result.value,provenance,availability:result.value===null?'not-calculable' as const:'provisional' as const,
        negative:result.value!==null&&result.value<0},
      audit:{...point.sensitivity.audit,detail:{policy:p.accounting,provisional:true,originalAccountingSourceUnchanged:true,
        cumulativeMargin:result.cumulativeMargin,cumulativeStock:result.cumulativeStock}}});
  });
  const accounting:ScenarioAccountingEvaluation[]=indicatorPeriods().map(period=>{
    const end=period.kind==='month'?period.month:period.period===1?6:12;
    const selected=period.kind==='month'?[end]:Array.from({length:period.period==='year'?12:6},(_,i)=>i+1+(period.period===2?6:0));
    const original=s.indicators!.originals.find(v=>v.scope.kind==='general'&&v.id==='gmroi'&&v.period.kind==='month'&&v.period.month===end);
    // Original GMROI validates the cumulative external amount and its source cohort, not a caller flag.
    const validated=original?.audit.numerator!==null&&original?.audit.numerator!==undefined;
    const amounts=selected.map(month=>source?.months.filter(m=>m.month===month)??[]);
    const originalAmount=validated&&amounts.every(a=>a.length===1&&typeof a[0].value==='number'&&Number.isFinite(a[0].value))
      ?amounts.reduce((n,a)=>n+a[0].value!,0):null;
    const effectiveSales=selected.every(month=>typeof rows[month-1].sales==='number'&&Number.isFinite(rows[month-1].sales))
      ?selected.reduce((n,month)=>n+rows[month-1].sales!,0):null;
    const gmroi=points.find(v=>v.scope.kind==='general'&&v.id==='gmroi'&&JSON.stringify(v.period)===JSON.stringify(period));
    const changed=selected.some(month=>rows[month-1].sales!==s.inventory!.originals.general[month-1].sales);
    const usable=p.accounting==='hold-original-external-amount'||!changed;
    const percent=usable&&originalAmount!==null&&effectiveSales!==null&&effectiveSales!==0?originalAmount/effectiveSales*100:null;
    return {period,originalAmount,effectiveSales,percent,cumulativeAmount:validated?(original!.audit.detail as {cumulativeMargin?:number|null}|null)?.cumulativeMargin??null:null,gmroi:gmroi?.value??null,
      policy:p.accounting,provisional:true,provenance:'Referencia contable externa original; porcentaje sobre venta efectiva compatible. Perfil '+p.id+'. No se distribuye hacia GT.',
      reason:percent===null?'Importe/venta compatible ausente, denominador cero o política contable no resuelta.':null};
  });
  return Object.freeze({scenario:Object.freeze({...s,indicators:Object.freeze({...s.indicators,points:Object.freeze(points)})}),accounting:freezeScenario(accounting)});
}
