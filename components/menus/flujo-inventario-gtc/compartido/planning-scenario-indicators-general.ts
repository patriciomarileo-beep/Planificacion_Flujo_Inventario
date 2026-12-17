import { calculatePlanningFinancialDays, planningFinancialDaysCell, planningFinancialPeriodCells, PLANNING_FINANCIAL_DAYS_FORMULA } from './planning-financial-days';
import { calculatePlanningCoverageDays, PLANNING_COVERAGE_DAYS_FORMULA } from '../../flujo-inventario/compartido/planning-coverage-days';
import { generalProjectedGmroi } from './general-projected-gmroi';
import { hybridIndicatorSnapshot } from './planning-hybrid-indicator-inputs';
import { generalCoverageDays } from './planning-coverage-adapter';
import { hybridFinancialCalendarActive, hybridGeneralStocks, hybridGeneralGmroiStocks } from './planning-hybrid-financial-calendar';
import { generalHistoricalRatios, generalAccountingGmroi, PLANNING_GMROI_FORMULA } from './general-historical-ratios';
import { coverageBudgetMonths } from './coverage-cost-horizon';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { toolboxScenarioSales } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { variationFromSales } from './planning-model';
import { calculateAnnual, calculateSemester } from './semester-totals';
import { indicatorKey, indicatorPeriods } from './planning-scenario-indicators-model';
import type { PlanningScenario } from './planning-scenario-model';
import type { ScenarioIndicatorPoint, ScenarioIndicatorSource, ScenarioIndicatorAudit } from './planning-scenario-indicators-model';
import type { MonthlyValueCell } from './monthly-planning-grid';

export function generalScenarioIndicators(s:PlanningScenario,source:ScenarioIndicatorSource,original:boolean):ScenarioIndicatorPoint[]{
  const inventory=s.inventory!,context={brand:s.identity.brand,className:s.identity.className,year:2026};
  const base=inventory.originals.general;
  const calendar=inventory.source.hybridFinancialPreparation,dynamic=hybridFinancialCalendarActive(calendar);
  const ratioInput={scope:context,rows:base,history:inventory.source.history,commercial:s.originals.totals!,budget:source.budget,accounting:source.accounting,
    ...(dynamic?{hybridFinancialPreparation:calendar}:{})};
  const historical=generalHistoricalRatios(ratioInput),baseCoverage=generalCoverageDays(ratioInput,historical),baseGmroi=generalProjectedGmroi(ratioInput,historical,baseCoverage,hybridIndicatorSnapshot(inventory.source.snapshot)?'hybrid':'current');
  const decisions=selectV2CommercialMonths(s.originals.totals!,context);
  const futureBudget=coverageBudgetMonths(context,s.identity.revisions.toolbox,source.budget);
  const refs=toolboxScenarioSales(source.reference,'2025',2025,{year:2026,month:12});
  const rows=(original?base:inventory.general).map(r=>{
    const c=s.commerce!.months.find(m=>m.month===r.month)!,old=s.commerce!.originals.months.find(m=>m.month===r.month)!;
    return {...r,sales:!original&&c.general.salesLedger!==old.general.salesLedger?c.general.sales:r.sales};
  });
  const dynamicStocks=dynamic?hybridGeneralStocks({...ratioInput,rows}):null;
  const gmroiStocks=dynamic?hybridGeneralGmroiStocks({...ratioInput,rows}):null;
  const stockValid=(month:number)=>dynamic?dynamicStocks?.find(p=>p.month===month)?.closing??null:month<=9?baseCoverage?.find(p=>p.month===month)?.indicator.closing??null
    :rows.filter(r=>r.month>=10&&r.month<=month).every(r=>{
      const p=inventory.scopes.find(t=>t.id==='general')!.months.find(p=>p.month===r.month)!;
      return r.closing!==null&&r.closing>=0&&p.availability!=='infeasible'&&p.availability!=='pending';
    })?rows.find(r=>r.month===month)?.closing??null:null;
  const coverageRows=[...rows.map(r=>({year:2026,month:r.month,closing:stockValid(r.month),
    cost:decisions.find(d=>d.month===r.month)?.status==='available'?r.cost:null})),
    ...futureBudget.months.map(r=>({...r,closing:null}))];
  const months=Array.from({length:12},(_,i)=>{
    const month=i+1,row=rows[i],old=base[i],df=calculatePlanningFinancialDays(dynamic?rows.map(r=>({...r,closing:stockValid(r.month),
      cost:decisions.find(d=>d.month===r.month)?.status==='available'?r.cost:null})):rows,2026,month);
    const coverage=original?baseCoverage?.find(p=>p.month===month)?.indicator??calculatePlanningCoverageDays([],2026,month)
      :calculatePlanningCoverageDays(coverageRows,2026,month);
    const gmroi=baseGmroi?.find(p=>p.month===month)?.indicator??generalAccountingGmroi([],null,2026,month);
    const affected=!original&&rows.slice(0,month).some((r,i)=>r.closing!==base[i].closing||r.sales!==base[i].sales);
    const reference=refs['2025-'+month]?.value??null;
    const variation=variationFromSales(reference??undefined,row.sales);
    const sensitivity=affected
      ?generalAccountingGmroi(rows.map(r=>({...r,closing:dynamic?gmroiStocks?.find(p=>p.month===r.month)?.closing??null:r.month>9?stockValid(r.month):r.closing})),gmroi.cumulativeMargin!==null?source.accounting:null,2026,month):null;
    return {month,row,old,df,coverage,gmroi,affected,reference,variation,sensitivity};
  });
  const records:ScenarioIndicatorPoint[]=[];
  for(const period of indicatorPeriods()){
    const end=period.kind==='month'?period.month:period.period===1?6:12;
    const m=months[end-1];
    for(const id of ['financial-days','coverage-days','gmroi','variation','stock-target','stock-gap'] as const){
      let cell:MonthlyValueCell,audit:ScenarioIndicatorAudit;
      const ids=['general-original-universe'];
      let blocked=false;
      if(id==='financial-days'){
        cell=period.kind==='month'?planningFinancialDaysCell(m.df,'financial-days-2026-'+end)
          :planningFinancialPeriodCells(month=>months[month-1].df)[period.period];
        if(dynamic&&end>Math.max(...inventory.source.snapshot.study.input.months.map(p=>p.month)))
          cell={...cell,provenance:(cell.provenance??'')+' Modelo híbrido: cierre publicado condicionado en '
            +calendar.effectiveGeneralAnchorMonth+'/'+context.year+' y continuidad estimada posterior; ingresos y ajustes históricos desconocidos permanecen pendientes.'};
        audit={formula:PLANNING_FINANCIAL_DAYS_FORMULA,numerator:m.df.closing,denominator:m.df.dailyCost,ids,detail:{cumulativeCost:m.df.cumulativeCost,periodDays:m.df.periodDays}};
      }else if(id==='coverage-days'||id==='gmroi'){
        const r=id==='coverage-days'?m.coverage:m.gmroi;
        blocked=id==='gmroi'&&m.affected;
        cell={kind:'value',context:'segment',value:blocked?null:r.value,unit:id==='coverage-days'?'days':'ratio',
          ...(id==='coverage-days'?{dayDecimals:0 as const}:{}),emptyLabel:r.status==='not-calculable'?'No calculable':'Pendiente',
          provenance:blocked?'GMROI contable efectivo pendiente: no existe política aprobada de margen contable después de una modificación comercial.':r.description,
          availability:blocked?'not-connected':r.status==='available'?'calculated':'not-calculable',focusable:true,
          negative:!blocked&&r.value!==null&&r.value<0};
        audit=id==='coverage-days'?{formula:PLANNING_COVERAGE_DAYS_FORMULA,numerator:m.coverage.closing,denominator:m.coverage.dailyCost,ids,
          detail:{futureCost:m.coverage.futureCost,firstExcludedMonth:end,windowMonths:12,annualDays:360,budgetRevision:source.budget?.cacheVersion??null}}
          :{formula:PLANNING_GMROI_FORMULA,numerator:blocked?null:m.gmroi.annualizedMargin,denominator:blocked?m.sensitivity?.averageStock??null:m.gmroi.averageStock,ids,
            detail:{cumulativeMargin:m.gmroi.cumulativeMargin,cumulativeStock:blocked?m.sensitivity?.cumulativeStock??null:m.gmroi.cumulativeStock,accountingBasis:blocked?'reference-only':'original'}};
      }else if(id==='variation'){
        let current=m.row.sales,reference=m.reference,value=m.variation,description='((Venta actual / venta referencia 2025) - 1) × 100.';
        if(period.kind==='period'){
          const result=period.period==='year'?calculateAnnual({rule:'variation',sales:months.map(p=>({month:p.month,value:p.row.sales})),reference:months.map(p=>({month:p.month,value:p.reference}))})
            :calculateSemester({rule:'variation',sales:months.map(p=>({month:p.month,value:p.row.sales})),reference:months.map(p=>({month:p.month,value:p.reference}))},period.period);
          const selected=months.filter(p=>period.period==='year'||(period.period===1?p.month<=6:p.month>6));
          current=selected.every(p=>p.row.sales!==null)?selected.reduce((n,p)=>n+p.row.sales!,0):null;
          reference=selected.every(p=>p.reference!==null)?selected.reduce((n,p)=>n+p.reference!,0):null;
          value=result.value;description=result.description;
        }
        cell={kind:'value',value,unit:'percent',provenance:description+' Fuente de referencia Toolbox 2025 original; no se sustituye por otro año.',availability:value===null?'not-calculable':'calculated'};
        audit={formula:description,numerator:current,denominator:reference,ids,detail:{visibleSales:current,comparableSales:current,referenceSales:reference,referenceYear:2025}};
      }else{
        cell={kind:'value',value:null,unit:'money',availability:'not-connected',provenance:'No existe objetivo de reposición agregado Marca/Clase en el contrato vigente. No se inventa ni se agrega desde GT.'};
        audit={formula:'No aplicable: sin contrato general vigente',numerator:null,denominator:null,ids:[],detail:null};
      }
      records.push({key:indicatorKey({kind:'general'},id,period),scope:{kind:'general'},id,period,value:cell.value??null,unit:cell.unit??'money',
        availability:cell.availability,partial:false,provisional:true,provenance:cell.provenance,reason:cell.value==null?cell.provenance:null,
        classification:blocked?'pending-policy':cell.value==null?'preexisting-pending':'calculated-compatible',cell,audit,
        ...(id==='gmroi'&&blocked?{sensitivity:{kind:'hold-original-accounting-amount' as const,approval:'pending' as const,value:m.sensitivity?.value??null,
          audit:{formula:PLANNING_GMROI_FORMULA,numerator:m.sensitivity?.annualizedMargin??null,denominator:m.sensitivity?.averageStock??null,ids,
            detail:{cumulativeMargin:m.sensitivity?.cumulativeMargin??null,cumulativeStock:m.sensitivity?.cumulativeStock??null}},
          reason:m.sensitivity?.description??'Falta margen contable original validado o trayectoria compatible para esta sensibilidad.'}}:{})});
    }
  }
  return records;
}
