import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { assessInventoryTechnically, validateObservedInventory } from './observed-inventory-distribution';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { financialGraphEqual } from './planning-scenario-financial-integrity';
import { HYBRID_RECEIPTS_METHOD } from './planning-hybrid-receipts';
import { hybridInventoryContextSupported, validateHybridInventorySources, hybridTableFinancialContent, hybridInventoryExpiry } from './planning-hybrid-inventory-sources';
import { possibleHybridScale } from './planning-hybrid-compatibility';
import type { HybridAvailabilityState, HybridInventorySources, HybridInventoryTable } from './planning-hybrid-inventory-sources';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { ObservedInventoryRow, InventoryMonthControl, ObservedInventoryResult } from './observed-inventory-distribution';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { MonthlyGridRow } from './monthly-planning-grid';

export const HYBRID_STOCK_METHOD='hybrid-current-direct-stocks-v1';
export interface HybridStockSource {
  identity:{model:'hybrid';permissionScope:string};context:{brand:string;className:string;year:number};
  table:Omit<HybridInventoryTable,'capture'>&{capture:Omit<HybridInventoryTable['capture'],'sourceCheckedAt'>};
}
export interface HybridStockDecision {
  year:number;month:number;groupId:string;records:number;direct:string|null;reason:string;availability:HybridAvailabilityState;backedZero:boolean;candidate?:string;
}
export interface HybridStockFrame {
  method:typeof HYBRID_STOCK_METHOD;source:HybridStockSource;
  base:Omit<ObservedPlanningSnapshot,'checkedAt'|'expiresAt'|'hybridStocks'>;
  decisions:HybridStockDecision[];
  calendar?:'independent-tbx-calendar-v1';
}
const q=(v:string|number|null)=>inventoryUnits(v,9),money=(v:bigint)=>inventoryMoney(v,9);
const fields=['opening','receipts','adjustments','observedCost','closing'] as const;
const immutableStockDecisions=new WeakMap<object,readonly HybridStockDecision[]>();
export function hybridStockSource(bundle:HybridInventorySources,permissionScope:string):HybridStockSource {
  validateHybridInventorySources(bundle,bundle.context,{model:'hybrid',permissionScope});
  if(bundle.tables.stock.revisionState!=='unchanged-in-record')throw Error('La revisi\u00f3n del stock complementario cambi\u00f3.');
  const {sourceCheckedAt:_checked,...capture}=bundle.tables.stock.capture;
  return {identity:{model:'hybrid',permissionScope},context:{...bundle.context},
    table:{...structuredClone(bundle.tables.stock),capture:structuredClone(capture)}};
}
export const hybridStockIdentity=(s:HybridStockSource)=>JSON.stringify([HYBRID_STOCK_METHOD,s.identity,s.context,
  s.table.table,s.table.revision,s.table.recordedRevision,hybridTableFinancialContent(s.table).capture]);
export function hybridStockBase(s:ObservedPlanningSnapshot):ObservedPlanningSnapshot {
  if(!s.hybridStocks)throw Error('Falta la prueba del stock h\u00edbrido.');
  return {...s.hybridStocks.base,checkedAt:s.checkedAt,expiresAt:s.expiresAt} as ObservedPlanningSnapshot;
}
/** Reuse the exact source, duplicate, null and scale checks for every requested month. */
export function hybridStockDecisions(base:ObservedPlanningSnapshot,source:HybridStockSource,fullYear=false):HybridStockDecision[]{
  const key=fullYear&&base.hybridStocks?.source===source&&Object.isFrozen(base.hybridStocks)&&Object.isFrozen(source.table.rows)?base.hybridStocks:null;
  const held=key?immutableStockDecisions.get(key):null;if(held)return [...held];
  const input=base.study.input,groups=input.composition.groups,ids=new Set(groups.map(g=>g.id));
  const buckets=new Map<string,{year:number;month:number;groupId:string;sum:bigint;records:number;reason:string;nulls:number;invalid:boolean}>(),keys=new Set<string>();
  for(const row of source.table.rows){
    const year=Number(row.ANO),month=Number(row.MES),id=JSON.stringify([row.GENERO_NAME,row.TIPO_NAME]);
    if(row.MARCA_NAME!==base.brand||row.CLASE_NAME!==base.className||!Number.isInteger(month)||month<1||month>12
      ||!(year===base.year||year===base.year-1&&month===12))throw Error('Stock de otro contexto o periodo; no se incorpora.');
    const key=JSON.stringify([year,month,id]),b=buckets.get(key)??{year,month,groupId:id,sum:0n,records:0,reason:'',nulls:0,invalid:false};b.records++;
    // Every physical record is retained. Repeated dimension keys are incompatible, never silently deduplicated.
    const dimensions=JSON.stringify(Object.keys(row).filter(k=>!['STOCK_COST','STOCK_UNIT'].includes(k)).sort().map(k=>[k,row[k]]));
    if(keys.has(dimensions)){b.invalid=true;b.reason='Claves de ubicaci\u00f3n/dimensiones repetidas; posible duplicaci\u00f3n.';}
    keys.add(dimensions);
    try{b.sum+=inventoryUnits(row.STOCK_COST,3);}catch{if(row.STOCK_COST===null)b.nulls++;else b.invalid=true;b.reason='Stock nulo o con precisi\u00f3n incompatible; no cero observado.';}
    buckets.set(key,b);
  }
  const decisions:HybridStockDecision[]=[],periods=[[base.year-1,12],...(fullYear?Array.from({length:12},(_,i)=>i+1):input.months.map(m=>m.month)).map(month=>[base.year,month])];
  for(const [year,month]of periods)for(const g of groups){
    const b=buckets.get(JSON.stringify([year,month,g.id]));
    const reason=!b?'Sin registros; metodo original, no cero observado.':b.reason||(b.sum<0n?'Saldo agregado negativo incompatible; respaldo original sin recorte.':'');
    const availability:HybridAvailabilityState=!b?'absent':b.invalid||b.sum<0n?'incompatible':b.nulls===b.records?'null':b.nulls?'partial':'available';
    decisions.push({year,month,groupId:g.id,records:b?.records??0,direct:!reason&&b?money(b.sum):null,reason,availability,backedZero:!!b&&!reason&&b.sum===0n});
  }
  // Keep unclassified evidence visible in the proof; never invent a financial group for it.
  for(const b of buckets.values())if(!ids.has(b.groupId)&&periods.some(([y,m])=>y===b.year&&m===b.month))
    decisions.push({year:b.year,month:b.month,groupId:b.groupId,records:b.records,direct:null,reason:'Sin correspondencia con la composicion original; registro conservado, no incorporado.',availability:'incompatible',backedZero:false});
  for(const m of input.months){
    const selected=[...buckets.values()].filter(b=>b.year===base.year&&b.month===m.month),control=m.publishedClosing;
    const complete=groups.every(g=>selected.some(b=>b.groupId===g.id&&!b.reason));
    if(control!==null&&selected.length&&selected.every(b=>!b.reason)&&possibleHybridScale(selected.reduce((n,b)=>n+b.sum,0n),q(control),complete))
      for(const d of decisions.filter(d=>d.year===base.year&&d.month===m.month&&d.direct!==null)){
        d.candidate=d.direct!;d.direct=null;d.availability='possible-scale';d.reason='Posible unidad/escala incompatible con el control original; sin conversion adicional.';
      }
  }
  if(key)immutableStockDecisions.set(key,Object.freeze(decisions.map(p=>Object.freeze(p))));
  return decisions;
}
function prepare(base:ObservedPlanningSnapshot,source:HybridStockSource,now:number) {
  hybridInventoryExpiry(source.table,base.expiresAt,now);
  if(base.method!==HYBRID_RECEIPTS_METHOD||!base.hybridReceipts||base.hybridStocks
    ||!hybridInventoryContextSupported(base)
    ||source.identity.model!=='hybrid'||source.identity.permissionScope!==base.hybridReceipts.source.identity.permissionScope
    ||source.context.brand!==base.brand||source.context.className!==base.className||source.context.year!==base.year
    ||source.table.table!=='forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TOTAL_STOCK_TBX'
    ||source.table.revisionState!=='unchanged-in-record'||source.table.revision!==source.table.recordedRevision
    ||source.table.originalUnit!=='unknown'||!source.table.capture.jobId
    ||source.table.capture.parameters.marca!==base.brand||source.table.capture.parameters.clase!==base.className
    ||source.table.capture.parameters.anio!==base.year||source.table.capture.parameters.anio_anterior!==base.year-1)
    throw Error('Stock complementario de otro contexto, modelo, permisos o revisi\u00f3n.');
  const input=structuredClone(base.study.input),groups=input.composition.groups;
  const decisions=hybridStockDecisions(base,source);
  const lookup=new Map(decisions.map(d=>[JSON.stringify([d.year,d.month,d.groupId]),d]));
  const paths=new Map<string,ObservedInventoryRow[]>(),oldRows=new Map(base.study.reconstruction.rows.map(r=>[JSON.stringify([r.month,r.groupId]),r]));
  for(const g of groups){
    let previous:string|null=null,compatible=true;const path:ObservedInventoryRow[]=[];
    for(const m of input.months){
      const old=oldRows.get(JSON.stringify([m.month,g.id]));if(!old)throw Error('Respaldo original de inventario incompleto.');
      const opening:string=m.month===1?lookup.get(JSON.stringify([base.year-1,12,g.id]))!.direct??old.opening:previous!;
      const direct=lookup.get(JSON.stringify([base.year,m.month,g.id]))!.direct;
      const adjustments=direct===null?old.adjustments:money(q(direct)-q(opening)-q(old.receipts)+q(old.observedCost));
      const closing:string=direct??money(q(opening)+q(old.receipts)+q(adjustments)-q(old.observedCost));
      if(q(opening)<0n||q(closing)<0n){compatible=false;break;}
      path.push({...old,opening,closing,adjustments,openingDifference:money(q(opening)-q(old.preferredOpening)),openingShare:null,
        anchor:m.month===1&&lookup.get(JSON.stringify([base.year-1,12,g.id]))!.direct!==null?HYBRID_STOCK_METHOD+'/'+(base.year-1)+'-12':old.anchor,
        origin:{...old.origin,opening:m.month===1&&lookup.get(JSON.stringify([base.year-1,12,g.id]))!.direct!==null?'direct-conditioned':m.month>1?'calculated':old.origin.opening,
          closing:direct===null?'calculated':'direct-conditioned',adjustments:direct===null?old.origin.adjustments:'calculated-source-residual'}});
      previous=closing;
    }
    if(!compatible){
      // A direct anchor that makes its original continuation infeasible is not compatible.
      // Fall back for this complete group, retaining its already-prepared receipt methodology.
      for(const d of decisions.filter(d=>d.groupId===g.id&&d.direct!==null)){
        d.candidate=d.direct!;d.direct=null;d.availability='incompatible';d.reason='La trayectoria directa no permite continuidad no negativa; metodo original conservado para el grupo.';
      }
      paths.set(g.id,base.study.reconstruction.rows.filter(r=>r.groupId===g.id).map(r=>structuredClone(r)));
    }else paths.set(g.id,path);
  }
  const rows:ObservedInventoryRow[]=[],controls:InventoryMonthControl[]=[];
  for(const m of input.months){
    for(const g of groups)rows.push(paths.get(g.id)!.find(r=>r.month===m.month)!);
    const selected=rows.filter(r=>r.month===m.month),sums=Object.fromEntries(fields.map(k=>[k,money(selected.reduce((n,r)=>n+q(r[k]),0n))])) as Record<typeof fields[number],string>;
    m.adjustments=sums.adjustments;
    if(m.month===1){input.opening=sums.opening;input.openingReference+='; '+HYBRID_STOCK_METHOD+' diciembre 2025 directo compatible y respaldo original expl\u00edcito.';
      input.openingBounds=selected.map(r=>({groupId:r.groupId,minimum:r.opening,maximum:r.opening}));}
    controls.push({...base.study.reconstruction.controls.find(c=>c.month===m.month)!,...sums,
      difference:m.publishedClosing===null?null:money(q(m.publishedClosing)-q(sums.closing)),
      sourceEquationDifference:m.publishedClosing===null||m.publishedOpening===null||m.financialCost===null?null:
        money(q(m.publishedClosing)-q(m.publishedOpening)-q(m.receipts)-q(m.adjustments)+q(m.financialCost)),
      anchorDifference:m.anchor?money(q(sums.opening)-q(m.anchor.opening)):null,reconciled:false});
  }
  input.redistributionReference+='; '+HYBRID_STOCK_METHOD+': directos condicionados, residuos calculados y respaldo original; General no se sustituye.';
  const reconstruction:ObservedInventoryResult={...base.study.reconstruction,method:HYBRID_STOCK_METHOD,status:'unreconciled' as const,rows,controls,objectiveDeviation:null,unfulfilled:null,
    issues:[...base.study.reconstruction.issues,{code:'hybrid-stock-source-difference',message:'Stocks directos condicionados y residuos calculados; diferencias con General conservadas, no conciliaci\u00f3n certificada.'}]};
  return {input,reconstruction,decisions};
}
export function deriveHybridStockSnapshot(base:ObservedPlanningSnapshot,source:HybridStockSource,now:number):ObservedPlanningSnapshot {
  validateObservedPlanningSnapshot(base,{brand:base.brand,className:base.className,year:base.year},now);
  const {input,reconstruction,decisions}=prepare(base,source,now);
  const {checkedAt:_checked,expiresAt:_expires,hybridStocks:_stocks,...original}=base;
  const proof:HybridStockFrame={method:HYBRID_STOCK_METHOD,base:structuredClone(original),source:structuredClone(source),decisions,calendar:'independent-tbx-calendar-v1'};
  const snapshot:ObservedPlanningSnapshot={...base,method:HYBRID_STOCK_METHOD,
    revision:JSON.stringify([HYBRID_STOCK_METHOD,base.revision,hybridStockIdentity(source),proof.calendar]),hybridStocks:proof,expiresAt:hybridInventoryExpiry(source.table,base.expiresAt,now),
    study:{...base.study,input,reconstruction,validation:validateObservedInventory(input,reconstruction),technical:assessInventoryTechnically(input,reconstruction)}};
  return validateObservedPlanningSnapshot(snapshot,{brand:base.brand,className:base.className,year:base.year},now);
}
export function validateHybridStockFrame(snapshot:ObservedPlanningSnapshot,now:number):void {
  const proof=snapshot.hybridStocks;
  if(!proof||proof.calendar!==undefined&&proof.calendar!=='independent-tbx-calendar-v1'||proof.method!==HYBRID_STOCK_METHOD||snapshot.method!==HYBRID_STOCK_METHOD||!snapshot.hybridReceipts)throw Error('Prueba del stock h\u00edbrido incompleta.');
  const base=hybridStockBase(snapshot);validateObservedPlanningSnapshot(base,{brand:base.brand,className:base.className,year:base.year},now);
  const expected=prepare(base,proof.source,now);
  if(proof.calendar&&snapshot.revision!==JSON.stringify([HYBRID_STOCK_METHOD,base.revision,hybridStockIdentity(proof.source),proof.calendar]))throw Error('Calendario de otra revisión de originales.');
  if(!financialGraphEqual(expected.input,snapshot.study.input)||!financialGraphEqual(expected.reconstruction,snapshot.study.reconstruction)
    ||!financialGraphEqual(expected.decisions,proof.decisions)||!financialGraphEqual(snapshot.hybridReceipts,base.hybridReceipts)
    ||!financialGraphEqual(snapshot.sources,base.sources)||!financialGraphEqual(snapshot.commercial,base.commercial)
    ||!financialGraphEqual(snapshot.commercialBusinesses,base.commercialBusinesses)||!financialGraphEqual(snapshot.commercialReference,base.commercialReference)
    ||!financialGraphEqual(snapshot.study.coverage,base.study.coverage)
    ||!financialGraphEqual(snapshot.study.financialQuantization,base.study.financialQuantization))throw Error('Los stocks, residuos o fuentes h\u00edbridos cambiaron sin una prueba compatible.');
}
export function hybridStockNote(s:ScenarioReadonly<ObservedPlanningSnapshot>,month:number,scope?:Pick<GtcHistoryFilters,'gender'|'type'>):string {
  const p=s.hybridStocks;if(!p)return '';
  const general=!scope||scope.gender==='__GTC_ALL__',matches=(id:string)=>{const [g,t]=JSON.parse(id);return !scope||
    (scope.gender==='__GTC_ALL__'||JSON.stringify(g)===scope.gender)&&(scope.type==='__GTC_ALL__'||JSON.stringify(t)===scope.type);};
  const decisions=p.calendar&&!p.decisions.some(d=>d.year===s.year&&d.month===month)?hybridStockDecisions(s as ObservedPlanningSnapshot,p.source as HybridStockSource,true):p.decisions;
  const selected=decisions.filter(d=>d.year===s.year&&d.month===month&&matches(d.groupId));
  const control=s.study.reconstruction.controls.find(c=>c.month===month);
  const openingDec=month===1?p.decisions.filter(d=>d.year===s.year-1&&matches(d.groupId)&&d.direct===null):[];
  return HYBRID_STOCK_METHOD+' \u00b7 '+(general?'Control General original conservado. ':'')
    +(selected.some(d=>d.direct!==null)?'Cierres candidatos directos bajo hip\u00f3tesis CLP, cierre mensual, valorizaci\u00f3n y aditividad; posibles superposiciones de ubicaciones pendientes de confirmar. '
      +'Apertura = cierre efectivo anterior; enero usa diciembre 2025 compatible. '
      +(general?'El ajuste General conserva su fuente original; los residuos calculados corresponden a Género/Tipo. ':'Ajuste = residuo calculado, no movimiento observado. ')
      +selected.map(d=>JSON.parse(d.groupId).join('/')+': '+(d.direct??d.reason)).join('; ')+'. '
      +(openingDec.length?'Apertura con respaldo original en '+openingDec.map(d=>JSON.parse(d.groupId).join('/')+': '+d.reason).join('; ')+'. ':'')
      :'Sin cierre directo compatible en este mes; continuidad desde el ultimo cierre efectivo y respaldo de la metodologia original. '
        +selected.map(d=>JSON.parse(d.groupId).join('/')+': '+d.reason).join('; ')+'. ')
    +(control?'Diferencia General publicado menos suma de cierres efectivos: '+control.difference+' MM CLP; no se recorta ni distribuye. ':'')
    +'Procedencia: '+p.source.table.table+'; revisi\u00f3n '+p.source.table.revision+'; job '+p.source.table.capture.jobId+'.';
}
/** Provenance is exclusively in existing tooltips; labels, amounts and layout stay shared with V2. */
export function hybridStockRows(s:ScenarioReadonly<ObservedPlanningSnapshot>,rows:MonthlyGridRow[],scope?:Pick<GtcHistoryFilters,'gender'|'type'>):MonthlyGridRow[]{
  if(!s.hybridStocks)return rows;
  return rows.map(r=>!['opening','closing','adjustments'].includes(r.id)?r:{...r,cells:r.cells.map((c,i)=>c.kind!=='value'?c:{...c,
    provenance:hybridStockNote(s,i+1,scope)+' Referencia metodol\u00f3gica original: '+c.provenance,tooltipExplanation:hybridStockNote(s,i+1,scope)}),
    periodCells:r.periodCells?Object.fromEntries(Object.entries(r.periodCells).map(([k,c])=>[k,c.kind!=='value'?c:{...c,
      provenance:hybridStockNote(s,k==='1'?6:12,scope)+' '+c.provenance,tooltipExplanation:hybridStockNote(s,k==='1'?6:12,scope)}])):r.periodCells});
}
