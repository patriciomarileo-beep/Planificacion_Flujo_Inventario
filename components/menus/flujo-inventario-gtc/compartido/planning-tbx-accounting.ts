import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { accountingMarginPercent } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { planningGmroiPeriodCells, PLANNING_GMROI_FORMULA } from '../../flujo-inventario/compartido/planning-gmroi';
import { calculateCommercialGmroi } from './intermediate-commercial-gmroi';
import { TBX_TABLES } from './planning-tbx-model';
import type { MonthlyGridRow } from './monthly-planning-grid';
import { formatPlanningMoney } from './planning-number-format';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { normalizeTbxMoney, sumTbxMoney, tbxMoneyExplanation } from './planning-tbx-money';
import type { PlanningTbxBundle, TbxContext, TbxRawRow, TbxNormalizedMoney } from './planning-tbx-model';
import type { IntermediateScopePresentation } from './intermediate-planning-adapter';
import type { TbxFinancialCell } from './planning-tbx-presentation';

export const TBX_ACCOUNTING_CONTRACT = 'tbx-accounting-royalty-snapshot-v1';
export const TBX_ROYALTY_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_ROYALTY_TBX';
export interface TbxAccountingCommercialMonth {
  month:number;records:number;knownSales:number;knownCost:number;salesOriginal:string|null;costOriginal:string|null;
}
/** Authorized historical data cache. It never grants permission to execute another SQL job. */
export interface TbxAccountingRoyaltySnapshot {
  source:'bigquery';model:'tbx';contract:typeof TBX_ACCOUNTING_CONTRACT;cacheVersion:string;
  context:TbxContext;commercialRevision:string;commercialMonths:TbxAccountingCommercialMonth[];
  table:typeof TBX_ROYALTY_TABLE;jobId:string;sqlSha256:string;extractedAt:string;rows:TbxRawRow[];
}
export const tbxAccountingCacheKey=(context:TbxContext)=>JSON.stringify(['tbx',context.brand,context.className,context.year]);
/** Small digest payload; the server verifies this once when reading the saved snapshot. */
export const tbxAccountingSnapshotPayload=(s:TbxAccountingRoyaltySnapshot)=>[
  s.source,s.model,s.contract,s.context,s.commercialRevision,s.commercialMonths,s.table,s.jobId,s.sqlSha256,s.extractedAt,s.rows,
];
const count=(value:unknown):number=>{
  if(value===null||value===undefined||value==='')throw Error('Conteo ausente.');
  const n=Number(value);if(!Number.isSafeInteger(n)||n<0)throw Error('Conteo inválido.');return n;
};
/** Only the financial inputs used by General; exact decimal aggregation, once per adaptation. */
export function tbxAccountingCommercialMonths(bundle:PlanningTbxBundle):TbxAccountingCommercialMonth[] {
  const grouped=new Map<number,{records:number;knownSales:number;knownCost:number;sales:bigint;cost:bigint}>();
  for(const r of bundle.tables.commercial.rows){
    if(Number(r.ANO)!==bundle.context.year)continue;
    const month=Number(r.MES),records=count(r.source_rows),knownSales=count(r.known_sales_rows),knownCost=count(r.known_cost_rows);
    if(!Number.isInteger(month)||month<1||month>12||knownSales>records||knownCost>records)throw Error('Contexto comercial incompatible.');
    const m=grouped.get(month)??{records:0,knownSales:0,knownCost:0,sales:0n,cost:0n};
    m.records+=records;m.knownSales+=knownSales;m.knownCost+=knownCost;
    if(knownSales){if(r.sales_original_unit===null)throw Error('Venta nula.');m.sales+=inventoryUnits(r.sales_original_unit,9);}
    if(knownCost){if(r.cost_original_unit===null)throw Error('Costo nulo.');m.cost+=inventoryUnits(r.cost_original_unit,9);}
    grouped.set(month,m);
  }
  return [...grouped].sort(([a],[b])=>a-b).map(([month,m])=>({month,records:m.records,knownSales:m.knownSales,knownCost:m.knownCost,
    salesOriginal:m.knownSales?inventoryMoney(m.sales,9):null,costOriginal:m.knownCost?inventoryMoney(m.cost,9):null}));
}
export function compatibleTbxAccountingSnapshot(value:unknown,bundle:PlanningTbxBundle):value is TbxAccountingRoyaltySnapshot {
  try{
    if(!value||typeof value!=='object'||bundle.model!=='tbx')return false;
    const s=value as TbxAccountingRoyaltySnapshot;
    if(s.source!=='bigquery'||s.model!=='tbx'||s.contract!==TBX_ACCOUNTING_CONTRACT||s.table!==TBX_ROYALTY_TABLE
      ||!s.context||(['brand','className','year'] as const).some(k=>s.context[k]!==bundle.context[k])
      ||s.commercialRevision!==bundle.tables.commercial.revision||typeof s.cacheVersion!=='string'||!s.cacheVersion
      ||typeof s.jobId!=='string'||!s.jobId||typeof s.sqlSha256!=='string'||!s.sqlSha256||!Number.isFinite(Date.parse(s.extractedAt))
      ||!Array.isArray(s.rows)||!Array.isArray(s.commercialMonths))return false;
    const current=tbxAccountingCommercialMonths(bundle);
    if(current.length!==s.commercialMonths.length||current.some((m,i)=>
      (Object.keys(m) as (keyof TbxAccountingCommercialMonth)[]).some(k=>m[k]!==s.commercialMonths[i]?.[k])))return false;
    const seen=new Set<number>();
    for(const r of s.rows){
      const month=Number(r.MES),records=count(r.source_rows),known=count(r.known_royalty_rows),nulls=count(r.null_royalty_rows);
      const zeros=count(r.zero_royalty_rows),negative=count(r.negative_royalty_rows);
      if(Number(r.ANO)!==bundle.context.year||!Number.isInteger(month)||month<1||month>12||seen.has(month)
        ||records<1||known>records||nulls!==records-known||zeros+negative>known)return false;
      if(known===0?r.royalty_original!==null:r.royalty_original===null)return false;
      if(known)inventoryUnits(r.royalty_original!,9);
      seen.add(month);
    }
    return true;
  }catch{return false;}
}
interface AccountingCell extends TbxFinancialCell {
  accountingBasis?:{sales:TbxNormalizedMoney;cost:TbxNormalizedMoney;royalty:TbxNormalizedMoney;amount:TbxNormalizedMoney};
}
interface AccountingGmroiCell extends TbxFinancialCell {
  accountingGmroiBasis?:{month:number;cumulativeMargin:number|null;annualizedMargin:number|null;cumulativeStock:number|null;averageStock:number|null;missingMargin:readonly number[];missingStock:readonly number[]};
}
/** Reuse V2's existing pure accumulated-margin/closing-stock calculator with accounting amounts.
 * No Toolbox response, stock reconstruction or independent GMROI formula is introduced.
 */
function accountingGmroiRow(original:MonthlyGridRow,view:IntermediateScopePresentation,bundle:PlanningTbxBundle,
  accounting:readonly AccountingCell[],provenance:string):MonthlyGridRow {
  const closings=view.rows.find(row=>row.id==='closing');
  const inputs=Array.from({length:12},(_,index)=>{
    const stock=closings?.cells[index] as TbxFinancialCell|undefined,basis=accounting[index]?.accountingBasis;
    const direct=stock?.monetary;
    const compatibleStock=bundle.tables.stock.table===TBX_TABLES.stock&&stock?.kind==='value'&&stock.availability==='provisional'
      &&!stock.inventoryProjection&&direct?.originalAmount!==null&&direct?.normalizedExact!=null
      &&['conditional-clp','declared-clp'].includes(direct.validation)&&direct.provenance===bundle.tables.stock.table+' · Revisión '+bundle.tables.stock.revision
      &&stock.value!=null&&Number.isFinite(stock.value)
      &&stock.value>=0&&stock.value===direct.value;
    return {year:bundle.context.year,month:index+1,margin:basis?.amount.value??null,closing:compatibleStock?stock!.value!:null,
      issues:[...(!basis?['Margen contable del mes ausente o incompatible.']:[]),...(!compatibleStock?['Stock final directo ausente o incompatible.']:[])],
      provenance:'Mes '+(index+1)+': margen contable '+(basis?.amount.normalizedExact??'Pendiente')+' MM CLP; cierre directo '+(compatibleStock?direct!.normalizedExact:'Pendiente')+' MM CLP.'};
  });
  const results=inputs.map((_,index)=>{
    const result=calculateCommercialGmroi(inputs,bundle.context.year,index+1);
    const status=result.missingMargin.length||result.missingStock.length?'pending' as const:result.value===null?'not-calculable' as const:'available' as const;
    const description='GMROI contable candidato: '+(result.value===null?'Pendiente':new Intl.NumberFormat('es-CL',{minimumFractionDigits:4,maximumFractionDigits:4}).format(result.value))+' veces. Marca/Clase TBX. Fórmula vigente V2: '+PLANNING_GMROI_FORMULA+'. '
      +'Se utiliza margen contable monetario, no margen comercial. Cierres mensuales históricos directos; no aperturas ni stocks proyectados. '
      +'Margen contable acumulado: '+(result.cumulativeMargin??'Pendiente')+' MM CLP; margen anualizado: '+(result.annualizedMargin??'Pendiente')+' MM CLP. '
      +'Stock final acumulado: '+(result.cumulativeStock??'Pendiente')+' MM CLP; promedio de cierres: '+(result.averageStock??'Pendiente')+' MM CLP. '
      +result.reason.replaceAll('comercial','contable')+' '+provenance+' '
      +bundle.tables.stock.table+' · Revisión '+bundle.tables.stock.revision+'. '
      +'Stock condicionado a cierre mensual, aditividad, ubicaciones sin solapamiento, valorización y unidad CLP. Sin redondear insumos ni promediar GMROI mensuales. '
      +inputs.slice(0,index+1).map(p=>p.provenance).join(' ');
    return {...result,status,description};
  });
  const cells:AccountingGmroiCell[]=results.map((result,index)=>({kind:'value',context:'segment',unit:'ratio',value:result.value,
    valueUnitLabel:'veces · condicionado',ratioDecimals:(original.cells[index] as TbxFinancialCell).ratioDecimals,
    financialCompatible:false,availability:result.status==='available'?'provisional':result.status==='not-calculable'?'not-calculable':'not-connected',
    emptyLabel:'Pend.',focusable:true,negative:result.value!==null&&result.value<0,provenance:result.description,
    tooltipExplanation:result.value===null?result.description:'GMROI contable candidato: '+formatPlanningMoney(result.value,2)+' veces. '+result.description,
    accountingGmroiBasis:{month:index+1,cumulativeMargin:result.cumulativeMargin,annualizedMargin:result.annualizedMargin,
      cumulativeStock:result.cumulativeStock,averageStock:result.averageStock,missingMargin:result.missingMargin,missingStock:result.missingStock}}));
  const periods=planningGmroiPeriodCells(month=>results[month-1]);
  return {...original,description:'GMROI contable candidato · '+PLANNING_GMROI_FORMULA,cells,
    periodCells:{1:{...cells[5],...periods[1]},2:{...cells[11],...periods[2]},year:{...cells[11],...periods.year}}};
}
const formula='Margen contable candidato = Venta − Costo total − Royalty. Porcentaje = margen contable monetario / Venta × 100. Costo total ya incluye castigos y pérdidas; no se descuentan otra vez.';
/** Existing General accounting rows only. No Worker/scenario, allocation or lower-level changes. */
export function adaptTbxAccountingView(view:IntermediateScopePresentation,bundle:PlanningTbxBundle,clock=Date.now):IntermediateScopePresentation {
  const scope=view.scope;
  if(scope.gender!==GTC_ALL||scope.type!==GTC_ALL||scope.collection!==GTC_ALL||scope.year!==bundle.context.year
    ||scope.brand!==bundle.context.brand||scope.className!==bundle.context.className||!bundle.accountingRoyalty)return view;
  const original=view.rows.find(r=>r.id==='accounting-margin');if(!original)return view;
  const snapshot=bundle.accountingRoyalty,compatible=compatibleTbxAccountingSnapshot(snapshot,bundle);
  const fresh=Number.isFinite(Date.parse(bundle.expiresAt))&&Date.parse(bundle.expiresAt)>clock();
  const commercial=compatible?tbxAccountingCommercialMonths(bundle):[];
  const provenance=formula+' '+bundle.context.brand+'/'+bundle.context.className+'/'+bundle.context.year+'. '
    +bundle.tables.commercial.table+' · Revisión '+bundle.tables.commercial.revision+'. '
    +snapshot.table+' · Job '+snapshot.jobId+' · Lectura '+snapshot.extractedAt+' · Revisión '+snapshot.cacheVersion+'. '
    +'MM CLP bajo hipótesis CLP; compatibilidad monetaria, universo y reconocimiento contable pendientes. Histórico directo, sin Toolbox ni estimaciones.';
  const pending=(reason:string):AccountingCell=>({kind:'value',value:null,unit:'margin',emptyLabel:'Pend.',focusable:true,
    availability:'not-connected',financialCompatible:false,provenance:provenance+' '+reason,tooltipExplanation:reason});
  const cells:AccountingCell[]=Array.from({length:12},(_,i)=>{
    if(!compatible)return pending('La captura de royalty no corresponde al contexto, revisión o importes comerciales actuales.');
    if(!fresh)return pending('Originales TBX vencidos; no se calcula con datos fuera de vigencia.');
    const m=commercial.find(p=>p.month===i+1),royalties=snapshot.rows.filter(r=>Number(r.MES)===i+1),r=royalties[0];
    if(!r)return pending('Royalty sin registros para este mes; no equivale a cero.');
    if(royalties.length!==1||!m||m.knownSales!==m.records||m.knownCost!==m.records||m.salesOriginal===null||m.costOriginal===null
      ||Number(r.known_royalty_rows)!==Number(r.source_rows)||r.royalty_original===null)return pending('Venta, costo o royalty ausente, nulo, parcial o incompatible. Sin estimaciones ni relleno.');
    const sales=normalizeTbxMoney(m.salesOriginal,provenance),cost=normalizeTbxMoney(m.costOriginal,provenance),royalty=normalizeTbxMoney(r.royalty_original,provenance);
    if(!sales.financialCompatible||!cost.financialCompatible||!royalty.financialCompatible||sales.value===null||sales.value<=0)
      return pending('Importes incompatibles o venta no positiva; denominador no válido.');
    const raw=inventoryUnits(m.salesOriginal,9)-inventoryUnits(m.costOriginal,9)-inventoryUnits(r.royalty_original,9);
    const amount=normalizeTbxMoney(inventoryMoney(raw,9),provenance),value=accountingMarginPercent(amount.value,sales.value);
    if(value===null)return pending('Margen contable no calculable.');
    return {kind:'value',unit:'margin',value,availability:'provisional',focusable:true,financialCompatible:true,
      provenance:provenance+' Mes '+(i+1)+'. Venta: '+sales.normalizedExact+'; costo: '+cost.normalizedExact+'; royalty: '+royalty.normalizedExact+'; margen contable monetario: '+amount.normalizedExact+' MM CLP. Margen contable porcentual: '+formatPlanningMoney(value,2)+' %. '+tbxMoneyExplanation(royalty),
      tooltipExplanation:'Margen contable candidato: '+formatPlanningMoney(value,2)+' %. Royalty observado; compatibilidad pendiente. Sin redondeo previo.',
      accountingBasis:{sales,cost,royalty,amount}};
  });
  const period=(p:1|2|'year'):AccountingCell=>{
    const expected=Array.from({length:p==='year'?12:6},(_,i)=>i+(p===2?7:1)),included=expected.filter(m=>cells[m-1].accountingBasis);
    if(included.length!==expected.length)return {...pending('Período incompleto: '+included.length+'/'+expected.length+' meses compatibles. No se publica un acumulado parcial como total contable.'),
      coverage:{months:included,expectedMonths:expected,state:'partial'}};
    const bases=included.map(m=>cells[m-1].accountingBasis!),amount=sumTbxMoney(bases.map(b=>b.amount),provenance),sales=sumTbxMoney(bases.map(b=>b.sales),provenance);
    return {kind:'value',unit:'margin',value:accountingMarginPercent(amount.value,sales.value),availability:'provisional',focusable:true,financialCompatible:true,
      coverage:{months:included,expectedMonths:expected,state:'complete'},provenance:provenance+' Total compatible: suma de márgenes contables / suma de ventas; no se promedian porcentajes. Margen monetario: '+amount.normalizedExact+' MM CLP; venta: '+sales.normalizedExact+' MM CLP.',
      tooltipExplanation:'Total condicionado de meses completos; sin promediar porcentajes mensuales.'};
  };
  const row={...original,description:formula,cells,periodCells:{1:period(1),2:period(2),year:period('year')}};
  const originalGmroi=view.rows.find(r=>r.id==='gmroi'),gmroi=originalGmroi?accountingGmroiRow(originalGmroi,view,bundle,cells,provenance):null;
  return {...view,rows:view.rows.map(r=>r===original?row:r===originalGmroi&&gmroi?gmroi:r),indicator(id,period){
    const base=view.indicator(id,period),selected=id==='accounting-margin'?row:id==='gmroi'?gmroi:null;if(!selected||!base)return base;
    const cell=(period.kind==='month'?selected.cells[period.month-1]:selected.periodCells![period.period]) as TbxFinancialCell;
    return {...base,value:cell.value??null,cell,availability:cell.availability,provenance:cell.provenance,
      warning:cell.tooltipExplanation,partial:cell.value===null,provisional:true,
      pendingReason:cell.value===null?{state:cell.availability,provenance:cell.provenance,warning:cell.tooltipExplanation}:null};
  }};
}
