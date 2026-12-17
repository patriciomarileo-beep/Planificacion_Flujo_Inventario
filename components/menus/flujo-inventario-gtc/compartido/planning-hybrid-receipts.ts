import { SOURCE_SUM_QUANTIZATION, quantizeObservedFinancialControl } from './inventory-source-quantization';
import { hybridStockRows } from './planning-hybrid-stocks';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { reconstructObservedInventory, validateObservedInventory, assessInventoryTechnically } from './observed-inventory-distribution';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { financialGraphEqual } from './planning-scenario-financial-integrity';
import { planningModelIdentity } from './planning-data-model';
import { hybridInventoryContextSupported, hybridTableFinancialContent, hybridInventoryExpiry, validateHybridInventorySources } from './planning-hybrid-inventory-sources';
import { hybridPilotPolicy, hybridReceiptEvidence, possibleHybridScale } from './planning-hybrid-compatibility';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { HybridInventorySources, HybridInventoryTable } from './planning-hybrid-inventory-sources';
import type { HybridAvailabilityState } from './planning-hybrid-inventory-sources';
import type { ObservedInventoryInput } from './observed-inventory-distribution';
import type { MonthlyGridRow } from './monthly-planning-grid';
import type { InventoryMonth } from './demo-data';
import type { GtcHistoryFilters } from './gtc-history-model';
export const HYBRID_RECEIPTS_METHOD='hybrid-current-direct-receipts-v1';
export interface HybridReceiptSource {
  identity:{model:'hybrid';permissionScope:string};context:{brand:string;className:string;year:number};
  table:Omit<HybridInventoryTable,'capture'>&{capture:Omit<HybridInventoryTable['capture'],'sourceCheckedAt'>};
}
export interface HybridReceiptDecision {
  month:number;accepted:boolean;reason:string;originalControl:string;engineControl:string;directTotal:string|null;differenceClp:string|null;
  materialityAccepted:boolean;engineBudget:string;remaining:string;direct:Record<string,string>;availability:HybridAvailabilityState;backedZero:boolean;
}
export interface HybridReceiptFrame {
  method:typeof HYBRID_RECEIPTS_METHOD;source:HybridReceiptSource;
  controls:{month:number;original:string;value:string;difference:string;quantization?:typeof SOURCE_SUM_QUANTIZATION}[];
  base:Omit<ObservedPlanningSnapshot,'checkedAt'|'expiresAt'|'hybridReceipts'>;decisions:HybridReceiptDecision[];
}
export function hybridReceiptSource(bundle:HybridInventorySources,permissionScope:string):HybridReceiptSource {
  if(bundle.verification==='bigquery-verified')validateHybridInventorySources(bundle,bundle.context,{model:'hybrid',permissionScope});
  if(bundle.model!=='hybrid'||bundle.identity.model!=='hybrid'||bundle.identity.permissionScope!==permissionScope
    ||!hybridInventoryContextSupported(bundle.context)
    ||bundle.tables.receipts.revisionState!=='unchanged-in-record')throw Error('Recepciones híbridas de otro contexto, permisos o revisión.');
  const {sourceCheckedAt:_checked,...capture}=bundle.tables.receipts.capture;
  return {identity:{model:'hybrid',permissionScope},context:{...bundle.context},table:{...structuredClone(bundle.tables.receipts),capture:structuredClone(capture)}};
}
export const hybridReceiptIdentity=(source:HybridReceiptSource)=>JSON.stringify([HYBRID_RECEIPTS_METHOD,source.identity,source.context,
  source.table.table,source.table.revision,source.table.recordedRevision,hybridTableFinancialContent(source.table).capture]);
export function hybridReceiptBase(snapshot:ObservedPlanningSnapshot):ObservedPlanningSnapshot {
  if(!snapshot.hybridReceipts)return snapshot;
  return {...snapshot.hybridReceipts.base,checkedAt:snapshot.checkedAt,expiresAt:snapshot.expiresAt} as ObservedPlanningSnapshot;
}
function receiptControl(base:ObservedPlanningSnapshot,month:number,original:number):HybridReceiptFrame['controls'][number] {
  return {month,...quantizeObservedFinancialControl(base.study.input,base.study.financialQuantization,month,'receipts',original)};
}
function prepareInput(base:ObservedPlanningSnapshot,source:HybridReceiptSource,controls:HybridReceiptFrame['controls'],now:number){
  hybridInventoryExpiry(source.table,base.expiresAt,now);
  planningModelIdentity(source.identity);
  if(base.hybridReceipts||!hybridInventoryContextSupported(base)
    ||source.identity.model!=='hybrid'||!source.identity.permissionScope||source.context.brand!==base.brand||source.context.className!==base.className||source.context.year!==base.year
    ||source.table.table!=='forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_RECEPCION_TBX'
    ||source.table.revisionState!=='unchanged-in-record'||source.table.revision!==source.table.recordedRevision
    ||source.table.originalUnit!=='unknown'||!source.table.capture.jobId
    ||source.table.capture.parameters.marca!==base.brand||source.table.capture.parameters.clase!==base.className
    ||source.table.capture.parameters.anio!==base.year||source.table.capture.parameters.primer_anio!==base.year)throw Error('Origen híbrido incompatible.');
  const input=structuredClone(base.study.input),groups=input.composition.groups;
  const oldRows=new Map(base.study.reconstruction.rows.map(row=>[JSON.stringify([row.month,row.groupId]),row]));
  if(controls.length!==input.months.length)throw Error('Control general histórico incompleto.');
  const decisions:HybridReceiptDecision[]=[];
  for(const month of input.months){
    const matches=controls.filter(c=>c.month===month.month),control=matches[0];
    if(matches.length!==1||!financialGraphEqual(receiptControl(base,month.month,Number(control.original)),control)||control.value!==month.receipts)throw Error('El control general no conserva su importe original.');
    const rows=source.table.rows.filter(row=>Number(row.ANO)===base.year&&Number(row.MES)===month.month),direct=new Map<string,bigint>();
    const evidence=hybridReceiptEvidence(rows),policy=hybridPilotPolicy(source.context,month.month);
    let reason='',complete=true,availability:HybridAvailabilityState=evidence.absent?'absent':evidence.invalid?'incompatible':!evidence.known?'null':evidence.nulls?'partial':'available';
    if(policy.originalOnly)reason=policy.scale?'Escala incompatible del piloto aprobado: método original conservado.':'Excepción del piloto aprobado: método original conservado en este mes.';
    else if(!rows.length)reason='Sin registros directos; método original, no cero observado.';
    if(evidence.invalid){complete=false;reason||='Conteos o precision monetaria incompatibles; metodo original conservado.';}
    for(const row of rows){
      const id=JSON.stringify([row.GENERO_NAME,row.TIPO_NAME]);
      if(!groups.some(g=>g.id===id)){complete=false;reason||='Existe un Tipo sin correspondencia compatible.';continue;}
      if(row.receipts_original_unit===null||Number(row.known_cost_rows)!==Number(row.source_rows)||Number(row.null_cost_rows)!==0){complete=false;reason||='Ingresos nulos o incompletos; método original.';continue;}
      try{
        // CLP hypothesis; exact boundary into the existing 9-decimal MM CLP ledger, never rounding a direct amount.
        const amount=inventoryUnits(row.receipts_original_unit,3);
        if(amount<0n){complete=false;reason||='Retorno directo conservado como evidencia; no compatible con los límites de este reparto.';continue;}
        direct.set(id,(direct.get(id)??0n)+amount);
      }catch{complete=false;reason||='Importe o precisión directa incompatible; no se corrige ni redondea.';}
    }
    const parent=inventoryUnits(month.receipts,9),sum=[...direct.values()].reduce((n,v)=>n+v,0n),difference=sum-parent;
    if(evidence.known>0&&!evidence.invalid&&evidence.nulls===0&&(policy.scale||complete&&possibleHybridScale(sum,parent,groups.every(g=>direct.has(g.id))))){
      availability='possible-scale';reason||='Posible diferencia de unidad/escala con el control original; sin corregir importes, método original conservado.';
    }
    // The 11 CLP cap compares original FLOAT64 evidence, independently of the ledger's existing boundary rounding.
    const rawDifferenceClp=Number(inventoryMoney(difference,3))+Number(control.difference)*1e6;
    const materiality=!reason&&difference>0n&&policy.materialityClp>0&&rawDifferenceClp<=policy.materialityClp;
    if(!reason&&difference>0n&&!materiality)reason='El directo supera el control fuera de la materialidad aprobada; no se recorta.';
    const missing=groups.filter(g=>!direct.has(g.id));
    if(!reason&&difference<0n&&!missing.length)reason='Saldo compatible sin destinatarios: método original conservado.';
    const accepted=!reason,budget=accepted&&difference>0n?sum:parent;
    month.receipts=inventoryMoney(budget,9);
    month.receiptBounds=groups.map(g=>{
      const old=oldRows.get(JSON.stringify([month.month,g.id]));if(!old)throw Error('Falta una asignación original; no se inventa un respaldo.');
      const fixed=accepted?direct.get(g.id):inventoryUnits(old.receipts,9);
      return {groupId:g.id,minimum:fixed===undefined?'0':inventoryMoney(fixed,9),maximum:fixed===undefined?inventoryMoney(budget-sum,9):inventoryMoney(fixed,9)};
    });
    decisions.push({month:month.month,accepted,reason:reason||'Directos fijos; únicamente el saldo compatible se atribuye con el motor original.',
      originalControl:control.original,engineControl:inventoryMoney(parent,9),directTotal:rows.length&&complete?inventoryMoney(sum,9):null,
      differenceClp:rows.length&&complete?String(Number(rawDifferenceClp.toFixed(9))):null,materialityAccepted:materiality,engineBudget:inventoryMoney(budget,9),
      remaining:accepted&&parent>sum?inventoryMoney(parent-sum,9):'0',direct:Object.fromEntries([...direct].map(([id,v])=>[id,inventoryMoney(v,9)])),availability,backedZero:evidence.backedZero});
  }
  input.redistributionReference+=' · '+HYBRID_RECEIPTS_METHOD+'; control general original preservado fuera del reparto; diferencia de materialidad explícita, no movimiento ni tolerancia técnica.';
  return {input,decisions};
}
export function deriveHybridReceiptSnapshot(base:ObservedPlanningSnapshot,source:HybridReceiptSource,now:number,history:readonly InventoryMonth[]):ObservedPlanningSnapshot {
  validateObservedPlanningSnapshot(base,{brand:base.brand,className:base.className,year:base.year},now);
  const controls=base.study.input.months.map(m=>{
    const rows=history.filter(r=>r.year===base.year&&r.month===m.month&&r.source==='bigquery'&&r.quality==='observed');
    if(rows.length!==1)throw Error('No se dispone del control general histórico original.');
    return receiptControl(base,m.month,rows[0].receipts);
  });
  const {input,decisions}=prepareInput(base,source,controls,now),reconstruction=reconstructObservedInventory(input);
  if(!['feasible','unreconciled'].includes(reconstruction.status))throw Error('Los ingresos directos no producen una reconstrucción compatible: '+reconstruction.issues.map(x=>x.message).join(' '));
  const {checkedAt:_checked,expiresAt:_expires,hybridReceipts:_hybrid,...original}=base;
  const frame:HybridReceiptFrame={method:HYBRID_RECEIPTS_METHOD,controls,base:structuredClone(original),source:structuredClone(source),decisions};
  const snapshot:ObservedPlanningSnapshot={...base,kind:'hybrid-inventory-planning-2026',method:HYBRID_RECEIPTS_METHOD,
    revision:JSON.stringify([HYBRID_RECEIPTS_METHOD,base.revision,hybridReceiptIdentity(source)]),hybridReceipts:frame,expiresAt:hybridInventoryExpiry(source.table,base.expiresAt,now),
    study:{...base.study,input,reconstruction,validation:validateObservedInventory(input,reconstruction),technical:assessInventoryTechnically(input,reconstruction)}};
  return validateObservedPlanningSnapshot(snapshot,{brand:base.brand,className:base.className,year:base.year},now);
}
/** Prove the derived frame against the untouched source graph; the ordinary full inventory checks still run afterwards. */
export function validateHybridReceiptFrame(snapshot:ObservedPlanningSnapshot,now:number):void {
  const proof=snapshot.hybridReceipts;
  if(!proof||proof.method!==HYBRID_RECEIPTS_METHOD||snapshot.kind!=='hybrid-inventory-planning-2026'||snapshot.method!==HYBRID_RECEIPTS_METHOD
    ||proof.base.kind!=='observed-inventory-planning-2026'||'hybridReceipts' in proof.base)throw Error('Contrato derivado híbrido inválido.');
  const base=hybridReceiptBase(snapshot);validateObservedPlanningSnapshot(base,{brand:base.brand,className:base.className,year:base.year},now);
  const expected=prepareInput(base,proof.source,proof.controls,now);
  if(snapshot.revision!==JSON.stringify([HYBRID_RECEIPTS_METHOD,base.revision,hybridReceiptIdentity(proof.source)])
    ||!financialGraphEqual(expected.input,snapshot.study.input)||!financialGraphEqual(expected.decisions,proof.decisions)||!financialGraphEqual(snapshot.study.financialQuantization,base.study.financialQuantization)
    ||!financialGraphEqual(snapshot.sources,base.sources)||!financialGraphEqual(snapshot.commercial,base.commercial)
    ||!financialGraphEqual(snapshot.commercialBusinesses,base.commercialBusinesses)||!financialGraphEqual(snapshot.commercialReference,base.commercialReference))
    throw Error('Se alteraron las fuentes o límites del reparto híbrido.');
  for(const row of snapshot.study.reconstruction.rows){
    const decision=proof.decisions.find(d=>d.month===row.month)!,direct=decision.accepted?decision.direct[row.groupId]:undefined;
    if(direct!==undefined&&row.receipts!==direct)throw Error('Un ingreso directo fue recortado o redistribuido.');
    const bound=expected.input.months.find(m=>m.month===row.month)!.receiptBounds.find(b=>b.groupId===row.groupId)!;
    const amount=inventoryUnits(row.receipts,9);
    if(amount<inventoryUnits(bound.minimum,9)||amount>inventoryUnits(bound.maximum,9))throw Error('Asignación fuera de los límites híbridos.');
  }
}
export function hybridReceiptNote(snapshot:ObservedPlanningSnapshot,month:number,scope?:Pick<GtcHistoryFilters,'gender'|'type'>):string {
  const proof=snapshot.hybridReceipts,d=proof?.decisions.find(d=>d.month===month);
  if(!proof)return '';
  if(!d)return HYBRID_RECEIPTS_METHOD+' · Proyección original octubre–diciembre conservada; no recepción observada TBX.';
  let label=d.accepted?'Recepción directa TBX compatible + atribución original del saldo, bajo hipótesis CLP. ':d.reason+' ';
  if(!scope||scope.gender==='__GTC_ALL__')label='Control general original conservado; el directo TBX se contrasta sin sustituirlo. '+(d.accepted?'':d.reason+' ');
  if(scope&&scope.gender!=='__GTC_ALL__'){
    const matches=Object.keys(d.direct).filter(id=>{const [gender,type]=JSON.parse(id);return JSON.stringify(gender)===scope.gender&&(scope.type==='__GTC_ALL__'||JSON.stringify(type)===scope.type);});
    if(d.accepted&&!matches.length)label='Sin recepción directa en este alcance: saldo atribuido por el método original; no cero observado. ';
  }
  const boundary=proof.controls.find(c=>c.month===month);
  const precision=boundary?.quantization?('Precisión: suma exacta de los importes fuente cuantizados; diferencia con el control original '+boundary.difference+' MM CLP, sin movimiento ni tolerancia adicional. '):'';
  return HYBRID_RECEIPTS_METHOD+' · '+label+'Control general original: '+d.originalControl+' MM CLP. Directo total: '+(d.directTotal??'ausente')+' MM CLP. Diferencia TBX − control: '+(d.differenceClp??'no comparable')+' CLP. '
    +(d.materialityAccepted?'Materialidad experimental admitida, máximo 11 CLP exclusivamente enero/febrero/mayo; diferencia conservada en el puente, no ajuste observado ni ampliación de tolerancias. ':'')
    +precision+'Procedencia: '+proof.source.table.table+' · revisión '+proof.source.table.revision+' · job '+proof.source.table.capture.jobId+'.';
}
export function hybridReceiptRows(snapshot:ObservedPlanningSnapshot|null,rows:MonthlyGridRow[],scope?:Pick<GtcHistoryFilters,'gender'|'type'>):MonthlyGridRow[]{
  if(!snapshot?.hybridReceipts)return rows;
  return hybridStockRows(snapshot,rows.map(row=>row.id!=='receipts'?row:{...row,cells:row.cells.map((cell,index)=>cell.kind!=='value'?cell:{...cell,
    provenance:hybridReceiptNote(snapshot,index+1,scope)+' '+(snapshot.hybridReceipts!.decisions[index]?.accepted?'':cell.provenance),
    ...(snapshot.hybridReceipts!.decisions[index]?.materialityAccepted?{tooltipExplanation:hybridReceiptNote(snapshot,index+1,scope)}:{})})}),scope);
}
