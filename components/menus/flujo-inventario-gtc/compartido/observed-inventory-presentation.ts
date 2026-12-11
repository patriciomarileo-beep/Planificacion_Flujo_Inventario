import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { calculateAnnual, calculateSemester } from './semester-totals';
import { calculatePlanningFinancialDays } from './planning-financial-days';
import { observedPlanningHistory, observedPlanningSnapshotRevision } from './observed-inventory-planning';
import { inventoryUnits } from './inventory-distribution-money';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters, GtcHistoryResponse } from './gtc-history-model';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod, SemesterRule } from './semester-totals';

export interface ObservedFinancePresentation {snapshot:ObservedPlanningSnapshot|null;loading:boolean;error:string|null;active:boolean}
const WARNING='Simulación provisional de inventario · Distribución histórica ajustada · Pendiente de validación financiera';
export { WARNING as OBSERVED_INVENTORY_NOTICE };
/** Adapt only the read-only intermediate rows; all amounts come from the single full-parent result. */
export function connectObservedInventoryRows(rows:MonthlyGridRow[],scope:GtcHistoryFilters,commercial:GtcHistoryResponse|null,finance:ObservedFinancePresentation):MonthlyGridRow[] {
  if(!finance.active)return rows;
  const s=finance.snapshot,r=s?.study.reconstruction,x=s?.study.input;
  const context=s&&commercial&&s.brand===scope.brand&&s.className===scope.className&&scope.year===2026&&scope.collection===GTC_ALL
    &&commercial.sourceModifiedAt===s.sources.commercial.version&&commercial.table===s.sources.commercial.table;
  const usable=!!context&&!!r&&['feasible','unreconciled'].includes(r.status);
  const match=(gender:string,type:string)=>(scope.gender===GTC_ALL||JSON.stringify(gender)===scope.gender)&&(scope.type===GTC_ALL||JSON.stringify(type)===scope.type);
  const selected=x?.composition.groups.filter(g=>match(g.gender,g.type))??[];
  const number=(value:bigint)=>Number(value)/1e9;
  const months=Array.from({length:12},(_,i)=>{
    const month=i+1,modelRows=usable?r!.rows.filter(a=>a.month===month&&match(a.gender,a.type)):[],input=x?.months.find(m=>m.month===month);
    const complete=selected.length>0&&modelRows.length===selected.length&&r!.rows.filter(a=>a.month===month).length===x!.composition.groups.length;
    const sum=(field:'opening'|'receipts'|'adjustments'|'closing'|'observedCost')=>complete?number(modelRows.reduce((n,a)=>n+inventoryUnits(a[field],9),0n)):null;
    const provisionalTypes=selected.filter(g=>input?.costs.find(c=>c.groupId===g.id)?.evidence==='source-zero-provisional').map(g=>g.type);
    const hasUncertified=provisionalTypes.length>0;
    // Numeric availability is separate from provisional quality; unknown costs never become zero.
    const versionsCompatible=!!s&&!finance.error&&!finance.loading&&s.revision===observedPlanningSnapshotRevision(s)
      &&s.sources.commercial.version===s.sources.commercialBusiness.version
      &&x?.context.commercialRevision===s.sources.commercial.version&&x.context.financialRevision===s.sources.financial.version
      &&input?.commercialRevision===s.sources.commercial.version&&input.financialRevision===s.sources.financial.version&&input.coverage==='complete';
    const costCoverageReady=selected.length>0&&selected.every(g=>{
      const costs=input?.costs.filter(c=>c.groupId===g.id)??[];
      if(costs.length!==1||costs[0].value===null||!Number.isFinite(Number(costs[0].value)))return false;
      const c=costs[0];
      if(c.evidence==='observed')return true;
      if(Number(c.value)!==0)return false;
      const coverage=s?.study.coverage.cells.find(a=>a.groupId===g.id&&a.month===month);
      if(c.evidence==='certified-zero')return coverage?.kind==='certified-zero'&&coverage.periodLoadConfirmed===true;
      return c.evidence==='source-zero-provisional'&&coverage?.kind==='source-audited-zero'
        &&s!.study.coverage.audit.periods.some(p=>p.year===2026&&p.month===month&&p.state==='passed');
    });
    const cost=sum('observedCost'),recorded=commercial?.rows[month-1];
    const costForDays=complete&&versionsCompatible&&costCoverageReady
      ?typeof recorded?.cost==='number'&&Number.isFinite(recorded.cost)?recorded.cost
        :recorded&&!recorded.present&&cost===0&&selected.every(g=>input?.costs.find(c=>c.groupId===g.id)?.evidence!=='observed')?0:null
      :null;
    return {month,year:2026,complete,opening:sum('opening'),receipts:sum('receipts'),adjustments:sum('adjustments'),closing:sum('closing'),cost,hasUncertified,provisionalTypes,costForDays};
  });
  const identity=s?'Corte '+s.fetchedAt+' · Fuentes '+Object.entries(s.sources).map(([k,v])=>k+': '+v.version).join('; ')+'. ':'';
  const reconciliation=(month:number)=>{
    const c=r?.controls.find(c=>c.month===month);return c?'Control Marca/Clase (no saldo del segmento): cierre modelado '+c.closing+' MM CLP; publicado '+(c.publishedClosing??'no disponible')+'; diferencia publicado − modelo '+(c.difference??'no verificable')+'. ':'';
  };
  const cell=(value:number|null,provenance:string,unit:MonthlyValueCell['unit']='money',availability:MonthlyValueCell['availability']='provisional'):MonthlyValueCell=>({kind:'value',context:'segment',value,unit,availability,emptyLabel:'—',provenance,focusable:true});
  const absent=(month:number,label:string)=>cell(null,finance.loading?'Consultando la distribución conjunta de Marca/Clase.':finance.error?'Inventario estimado no disponible: '+finance.error:
    !context?'Datos comerciales e inventario no corresponden al mismo corte; no se mezclan fuentes.':x?.months.some(m=>m.month===month)?'Distribución '+r?.status+'. '+r?.issues.map(i=>i.message).join(' '):label+': mes sin reconstrucción observada compatible; no se genera forecast ni se utiliza un cero.',
    label==='Días Financieros'?'days':'money',finance.loading?'loading':finance.error?'source-error':'not-connected');
  const financial=(id:string,month:number):MonthlyValueCell=>{
    const m=months[month-1];if(!m.complete)return absent(month,id);
    const label=id==='opening'?'Estimación de inventario — distribución estadística provisional. ':id==='receipts'?'Ingreso financiero atribuido por distribución estimada; no recepción física observada por Tipo. ':id==='adjustments'?'Atribución provisional de ajustes financieros existentes; no se creó un ajuste para conciliar. ':'Stock final calculado = apertura + ingresos + ajustes − costo registrado. Inventario no negativo de una simulación provisional; no stock físico observado. ';
    return cell(m[id as 'opening'|'receipts'|'adjustments'|'closing'],label+WARNING+'. '+identity+reconciliation(month));
  };
  const days=(month:number):MonthlyValueCell=>{
    const m=months[month-1];if(!m.complete)return absent(month,'Días Financieros');
    const indicator=calculatePlanningFinancialDays(months.map(m=>({year:2026,month:m.month,closing:m.closing,cost:m.costForDays})),2026,month);
    const provisionalMonths=months.filter(m=>m.month<=month&&m.hasUncertified&&m.costForDays!==null);
    const quality=provisionalMonths.length?' Intervienen meses sin costo registrado, tratados provisionalmente como cero bajo controles de extracción (source-zero-provisional): '
      +provisionalMonths.map(m=>m.month+'/2026: '+m.provisionalTypes.join(', ')).join('; ')+'. No certifica cobertura operacional ni un indicador financiero validado. ':'';
    return {...cell(indicator.value,WARNING+'. '+indicator.description+quality+(indicator.cumulativeCost===null?' Hay costos YTD ausentes, incompatibles o sin controles suficientes; no se sustituyen por cero. ':' ')+identity,'days',indicator.value===null?'not-calculable':'provisional'),dayDecimals:2};
  };
  const period=(id:string,p:PlanningPeriod):MonthlyValueCell=>{
    if(id==='financial-days'){const c=days(p===1?6:12);return {...c,provenance:'Indicador al cierre del período; requiere costos completos desde enero. '+c.provenance};}
    const field=id as 'opening'|'receipts'|'adjustments'|'closing',spec:SemesterRule={rule:id==='opening'?'opening':id==='closing'?'closing':'sum',values:months.map(m=>({month:m.month,value:m[field]}))};
    const result=p==='year'?calculateAnnual(spec):calculateSemester(spec,p);
    return {...cell(result.value,WARNING+'. '+result.description+' Un saldo de apertura o cierre no certifica todos los movimientos del período. '+identity),availability:result.status==='available'?'provisional':result.status==='partial'?'partial':'not-connected',emptyLabel:result.status==='partial'?'Parcial':'—'};
  };
  return rows.map(row=>{
    if(['opening','receipts','adjustments','closing','financial-days'].includes(row.id))return {...row,kind:'calculated',unit:row.unit+' · Provisional',cells:months.map(m=>row.id==='financial-days'?days(m.month):financial(row.id,m.month)),periodCells:Object.fromEntries(([1,2,'year'] as const).map(p=>[p,period(row.id,p)]))};
    if(row.id==='cost'&&usable)return {...row,cells:row.cells.map((c,i)=>{
      const m=months[i];if(c.kind!=='value'||!m.complete)return c;
      if(c.value===null&&m.hasUncertified&&m.cost===0)return cell(0,'source-zero-provisional · Costo registrado cero en dos lecturas auditadas del corte; no es cero operacional certificado. '+WARNING+'. '+identity);
      return c;
    })};
    if(['coverage-days','gmroi'].includes(row.id))return {...row,cells:row.cells.map(c=>c.kind==='value'?{...c,provenance:'Indicador sin definición financiera aprobada. No se incorpora una fórmula nueva por disponer de inventario provisional.'}:c)};
    return row;
  });
}
export interface ObservedBusinessDisclosures {sales:boolean;margin:boolean;cost:boolean;toggle:(id:'sales'|'margin'|'cost')=>void}
/** Reuse the existing three business disclosures with observed business measures from the same read. */
export function observedBusinessRows(rows:MonthlyGridRow[],scope:GtcHistoryFilters,s:ObservedPlanningSnapshot|null,controls:ObservedBusinessDisclosures,businessNames?:readonly(string|null)[]):MonthlyGridRow[] {
  if(!s)return rows;
  const match=(v:string|null,encoded:string)=>encoded===GTC_ALL||JSON.stringify(v)===encoded;
  const names=businessNames??[...new Set(s.commercialBusinesses.filter(r=>match(r.gender,scope.gender)&&match(r.type,scope.type)).map(r=>r.business??null))];
  return rows.map(row=>{
    if(!['sales','margin','cost'].includes(row.id))return row;
    const id=row.id as 'sales'|'margin'|'cost';
    return {...row,disclosure:{expanded:controls[id],onToggle:()=>controls.toggle(id),label:'Ver '+row.label+' por negocio'},
      breakdown:controls[id]?names.map(name=>{
        const data=observedPlanningHistory(s,scope,name),values=data.rows.map(m=>({month:m.month,value:m[id]}));
        const spec:SemesterRule=id==='margin'?{rule:'margin',sales:data.rows.map(m=>({month:m.month,value:m.sales})),cost:data.rows.map(m=>({month:m.month,value:m.cost}))}:{rule:'sum',values};
        return {id:JSON.stringify([id,name]),label:name??'Sin negocio informado',...(scope.year===2026&&scope.collection===GTC_ALL&&scope.gender!==GTC_ALL?{business:{originalName:name}}:{}),cells:data.rows.map(m=>({kind:'value' as const,context:'segment' as const,value:m[id],unit:id==='margin'?'margin' as const:'money' as const,availability:m[id]===null?'no-records' as const:'observed' as const,emptyLabel:'—',focusable:true,provenance:'Importe comercial observado por Negocio; no distribuye inventario. '+s.sources.commercial.table+' · versión '+s.sources.commercial.version+' · '+m.month+'/2026.'})),
          periodCells:Object.fromEntries(([1,2,'year'] as const).map(p=>{const total=p==='year'?calculateAnnual(spec):calculateSemester(spec,p);return [p,{kind:'value' as const,context:'segment' as const,value:total.value,unit:id==='margin'?'margin' as const:'money' as const,emptyLabel:total.status==='partial'?'Parcial':'—',availability:total.status==='available'?'calculated' as const:'partial' as const,provenance:total.description,focusable:true}];}))};
      }):[]};
  });
}
