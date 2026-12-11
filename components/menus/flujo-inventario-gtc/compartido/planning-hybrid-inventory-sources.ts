import { planningModelIdentity, planningModelKey } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
import { TBX_TABLES } from './planning-tbx-model';
import type { TbxContext, TbxRawRow } from './planning-tbx-model';
import { inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { hybridPilotPolicy, hybridReceiptEvidence, possibleHybridScale } from './planning-hybrid-compatibility';

export const HYBRID_INVENTORY_SOURCE_CONTRACT='hybrid-inventory-saved-v1';
export const HYBRID_INVENTORY_LIVE_CONTRACT='hybrid-inventory-bigquery-v1';
const HYBRID_INVENTORY_CACHE_CONTRACT='hybrid-inventory-sources-v2';
export const HYBRID_INVENTORY_TABLES=Object.freeze({stock:TBX_TABLES.stock,receipts:TBX_TABLES.receipts});
export type HybridInventorySourceId=keyof typeof HYBRID_INVENTORY_TABLES;
export interface HybridInventoryCapture {
  jobId:string;sqlHash:string;resultHash:string;capturedAt:string;
  parameters:Record<string,string|number>;sourceCheckedAt:string;
}
export interface HybridInventoryTable {
  origin?:'tbx-reader-v1';validity?:{checkedAt:string;expiresAt:string};
  execution?:{estimatedBytes:number;processedBytes:number;billedBytes:number;cacheHit:boolean};
  table:string;revision:string;recordedRevision:string;revisionState:'unchanged-in-record'|'conflict-in-record';
  originalUnit:'unknown';rows:TbxRawRow[];capture:HybridInventoryCapture;
}
/** Auxiliary originals only. They are not inputs to the applied financial scenario in Step 3. */
export interface HybridInventorySources {
  contract:typeof HYBRID_INVENTORY_SOURCE_CONTRACT|typeof HYBRID_INVENTORY_LIVE_CONTRACT;model:'hybrid';identity:PlanningModelIdentity;context:TbxContext;
  sourceKey:string;retrievedAt:string;verification:'saved-results-not-live'|'bigquery-verified';financialReplacement:false;
  checkedAt?:string;expiresAt?:string;
  tables:Record<HybridInventorySourceId,HybridInventoryTable>;
}
type HybridTableEvidence=Omit<HybridInventoryTable,'capture'|'rows'>&{capture:Omit<HybridInventoryCapture,'sourceCheckedAt'>&{sourceCheckedAt?:string};rows:readonly TbxRawRow[]};
/** Project only known execution metadata. Raw rows, units, SQL, revisions and permission context remain financial evidence. */
export function hybridTableFinancialContent(table:HybridTableEvidence) {
  if(table.origin!=='tbx-reader-v1')return table;
  const {validity:_validity,execution:_execution,capture,...content}=table;
  const {jobId:_job,capturedAt:_captured,sourceCheckedAt:_checked,...financialCapture}=capture;
  return {...content,capture:financialCapture};
}
export function hybridInventoryExpiry(table:HybridTableEvidence,baseExpiry:string,now:number):string {
  if(table.origin!=='tbx-reader-v1')return baseExpiry;
  const checked=Date.parse(table.validity?.checkedAt??''),expires=Date.parse(table.validity?.expiresAt??'');
  if(!Number.isFinite(checked)||!Number.isFinite(expires)||checked>now+60000||expires<=now||checked>=expires||expires>now+600000)throw Error('Original complementario vencido o con vigencia incompatible.');
  return new Date(Math.min(Date.parse(baseExpiry),expires)).toISOString();
}
export type HybridAvailabilityState='available'|'absent'|'null'|'partial'|'possible-scale'|'incompatible';
export interface HybridMetricAvailability {known:number;nulls:number;zeros:number;negative:number;invalid:number}
export interface HybridInventoryAvailability {
  source:HybridInventorySourceId;year:number;month:number;state:HybridAvailabilityState;
  rawRows:number;sourceRows:number;money:HybridMetricAvailability;units:HybridMetricAvailability;issues:string[];backedZero:boolean;
}
export function hybridInventoryContextSupported(context:TbxContext):boolean {
  return context.year===2026&&[context.brand,context.className].every(v=>typeof v==='string'&&v.length>0&&v.length<=120&&v===v.trim().toUpperCase()&&!v.startsWith('__')&&!/[\u0000-\u001f]/.test(v));
}
export function hybridInventorySourceKey(identity:PlanningModelIdentity,context:TbxContext):string {
  const checked=planningModelIdentity(identity);
  if(checked.model!=='hybrid'||!hybridInventoryContextSupported(context))throw Error('Fuentes complementarias reservadas a Modelo híbrido / Marca / Clase / 2026, con contexto completo.');
  return planningModelKey(checked,JSON.stringify([HYBRID_INVENTORY_CACHE_CONTRACT,context.brand,context.className,context.year]));
}
const count=(value:unknown)=>(typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isSafeInteger(Number(value))&&Number(value)>=0;
export function validateHybridInventorySources(value:unknown,context:TbxContext,identity:PlanningModelIdentity,now=Date.now()):HybridInventorySources {
  hybridInventorySourceKey(identity,context);
  if(!value||typeof value!=='object')throw Error('Fuentes complementarias inválidas.');
  const b=value as HybridInventorySources;
  const live=b.contract===HYBRID_INVENTORY_LIVE_CONTRACT;
  if((!live&&b.contract!==HYBRID_INVENTORY_SOURCE_CONTRACT)||b.model!=='hybrid'||b.identity?.model!=='hybrid'
    ||b.identity.permissionScope!==identity.permissionScope||(['brand','className','year'] as const).some(k=>b.context?.[k]!==context[k])
    ||b.verification!==(live?'bigquery-verified':'saved-results-not-live')||b.financialReplacement!==false||!b.sourceKey||!Number.isFinite(Date.parse(b.retrievedAt))
    ||!b.tables||Object.keys(b.tables).length!==2)throw Error('Modelo, contexto, permisos o contrato complementario incompatibles.');
  if(live&&(!Number.isFinite(Date.parse(b.checkedAt!))||Date.parse(b.checkedAt!)>now+60000||Date.parse(b.expiresAt!)<=now||!Number.isFinite(Date.parse(b.expiresAt!))
    ||Date.parse(b.expiresAt!)<=Date.parse(b.checkedAt!)||Date.parse(b.expiresAt!)>now+600000))throw Error('La vigencia complementaria no es compatible o esta vencida.');
  for(const id of ['stock','receipts'] as const){
    const t=b.tables[id],p=t?.capture;
    if(t?.table!==HYBRID_INVENTORY_TABLES[id]||!t.revision||!t.recordedRevision||t.originalUnit!=='unknown'||!Array.isArray(t.rows)
      ||t.revisionState!==(t.revision===t.recordedRevision?'unchanged-in-record':'conflict-in-record')||!p?.jobId
      ||![p.sqlHash,p.resultHash].every(v=>/^[a-f0-9]{64}$/.test(v))||![p.capturedAt,p.sourceCheckedAt].every(v=>Number.isFinite(Date.parse(v)))
      ||p.parameters?.marca!==context.brand||p.parameters?.clase!==context.className||p.parameters?.anio!==context.year)
      throw Error('Procedencia o revisión complementaria no verificable.');
    if(live?(t.origin!=='tbx-reader-v1'||t.validity?.checkedAt!==b.checkedAt||t.validity?.expiresAt!==b.expiresAt):t.origin!==undefined)
      throw Error('La procedencia o vigencia de los originales complementarios no corresponde a su contrato.');
    if(id==='stock'?p.parameters.anio_anterior!==context.year-1:p.parameters.primer_anio!==context.year)
      throw Error('Períodos complementarios incompatibles.');
    const required=id==='stock'?['STOCK_COST','STOCK_UNIT','TIENDA_NAME','TIENDA_NAME_NO_ESTANDAR','CENTRO_COSTO_HOST','CANAL_NAME','CADENA_NAME','MARCA_ID','MARCA_NAME','CLASE_ID','CLASE_NAME','TEMPORADA_COLECCION_NAME']:
      ['receipts_original_unit','units_original','source_rows','known_cost_rows','known_unit_rows','null_cost_rows','null_unit_rows',
        'zero_cost_rows','negative_cost_rows','zero_unit_rows','negative_unit_rows','opposite_sign_rows'];
    for(const row of t.rows){
      const year=Number(row.ANO),month=Number(row.MES);
      if([...required,'ANO','MES','GENERO_ID','GENERO_NAME','TIPO_NAME','COLECCION_NAME'].some(k=>!(k in row))
        ||!Number.isInteger(month)||month<1||month>12||!(year===context.year||id==='stock'&&year===context.year-1&&month===12)
        ||Object.values(row).some(v=>v!==null&&typeof v!=='string'&&typeof v!=='number'||typeof v==='number'&&!Number.isFinite(v)))
        throw Error('Registro complementario fuera de contexto o contrato.');
      if(id==='stock'&&(row.MARCA_NAME!==context.brand||row.CLASE_NAME!==context.className))throw Error('Stock de otra Marca/Clase.');
      if(id==='receipts'&&(!count(row.source_rows)||Number(row.source_rows)<1||['known_cost_rows','known_unit_rows','null_cost_rows','null_unit_rows','zero_cost_rows','negative_cost_rows','zero_unit_rows','negative_unit_rows','opposite_sign_rows']
        .some(k=>!count(row[k])||Number(row[k])>Number(row.source_rows))
        ||Number(row.known_cost_rows)+Number(row.null_cost_rows)!==Number(row.source_rows)||Number(row.known_unit_rows)+Number(row.null_unit_rows)!==Number(row.source_rows)))
        throw Error('Conteos de recepción incompatibles.');
    }
  }
  return b;
}
const emptyMetric=():HybridMetricAvailability=>({known:0,nulls:0,zeros:0,negative:0,invalid:0});
/** Count original evidence; optional control comparison is diagnostic only, never an adjusted financial input. */
export function hybridInventoryAvailability(bundle:HybridInventorySources,id:HybridInventorySourceId,
  year:number,month:number,scope:{gender?:string;type?:string}={},controlMMCLP?:string|number):HybridInventoryAvailability {
  if(!Number.isInteger(month)||month<1||month>12||!(year===bundle.context.year||id==='stock'&&year===bundle.context.year-1&&month===12)||scope.type&&!scope.gender)
    throw Error('Período o granularidad fuera del acceso complementario.');
  const table=bundle.tables[id],rows=table.rows.filter(r=>Number(r.ANO)===year&&Number(r.MES)===month
    &&(scope.gender===undefined||r.GENERO_NAME===scope.gender)&&(scope.type===undefined||r.TIPO_NAME===scope.type));
  const money=emptyMetric(),units=emptyMetric();let records=0;
  for(const row of rows){
    const n=id==='stock'?1:Number(row.source_rows);records+=n;
    for(const [metric,column,knownColumn,zeroColumn,negativeColumn] of [
      [money,id==='stock'?'STOCK_COST':'receipts_original_unit','known_cost_rows','zero_cost_rows','negative_cost_rows'],
      [units,id==='stock'?'STOCK_UNIT':'units_original','known_unit_rows','zero_unit_rows','negative_unit_rows'],
    ] as const){
      const known=id==='stock'?(row[column]===null?0:1):Number(row[knownColumn]);
      metric.known+=known;metric.nulls+=n-known;
      if(row[column]!==null){try{const raw=inventoryUnits(row[column],9);
        if(!known)metric.invalid++;
        metric.zeros+=id==='stock'?(raw===0n?1:0):count(row[zeroColumn])?Number(row[zeroColumn]):0;
        metric.negative+=id==='stock'?(raw<0n?1:0):count(row[negativeColumn])?Number(row[negativeColumn]):0;
      }catch{metric.invalid++;}}else if(known)metric.invalid++;
    }
  }
  const issues=['Unidad monetaria original sin confirmar. '+(bundle.verification==='bigquery-verified'?'Originales verificados por el lector BigQuery; cierre financiero condicionado.':'Captura guardada; no revalidada ahora contra BigQuery.')];
  if(id==='stock')issues.push('Cierre mensual, aditividad, valorización y posibles superposiciones de ubicaciones pendientes; no se consolidan importes en este paso.');
  const receiptEvidence=id==='receipts'?hybridReceiptEvidence(rows):null;
  let control:bigint|null=null;
  if(controlMMCLP!==undefined){try{control=inventoryUnits(typeof controlMMCLP==='number'?quantizeInventorySource(controlMMCLP,9).value:controlMMCLP,9);}catch{issues.push('Control monetario no verificable.');}}
  const scale=id==='receipts'&&money.known>0&&(hybridPilotPolicy(bundle.context,month).scale
    ||receiptEvidence&&!receiptEvidence.invalid&&control!==null&&possibleHybridScale(receiptEvidence.amount,control,receiptEvidence.nulls===0));
  if(scale)issues.push('Posible diferencia de unidad/escala frente a la evidencia del contexto; original conservado, sin conversión adicional.');
  if(table.revisionState==='conflict-in-record')issues.push('La revisión registrada difiere de la revisión de extracción.');
  const state:HybridAvailabilityState=table.revisionState==='conflict-in-record'||money.invalid||units.invalid?'incompatible':!rows.length?'absent':
    !money.known?'null':scale?'possible-scale':money.nulls||units.nulls?'partial':'available';
  if(!rows.length)issues.push('Sin registros en la captura para este mes y contexto; no equivale a cero ni demuestra ausencia de actividad.');
  return {source:id,year,month,state,rawRows:rows.length,sourceRows:records,money,units,issues,
    backedZero:rows.length>0&&money.known>0&&money.nulls===0&&money.invalid===0&&money.zeros===money.known};
}
