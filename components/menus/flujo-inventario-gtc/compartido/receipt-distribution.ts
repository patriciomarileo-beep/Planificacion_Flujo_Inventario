import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { parseGtcHistoryFilters } from './gtc-history-model';
import { collectionSeason } from './historical-planning-base';
import { financialCollection, RECEIPTS_TABLE } from './collection-receipts';
import type { AggregatePlanningReference } from './aggregate-planning-reference';
import type { CollectionPlanningDrafts } from './collection-planning-state';

export const RECEIPT_TOLERANCE = 0.000001; // One CLP, expressed in MM CLP.
export interface ReceiptPeriod { year: number; month: number }
export interface ReceiptCompositionFilters { brand: string; className: string; periods: ReceiptPeriod[] }
export interface ReceiptCompositionRow extends ReceiptPeriod {
  collection: string | null; value: number | null; records: number; invalid: number; negative: number;
}
export interface ReceiptComposition {
  source: 'bigquery'; table: typeof RECEIPTS_TABLE; kind: 'receipt-composition'; filters: ReceiptCompositionFilters;
  rows: ReceiptCompositionRow[]; sourceModifiedAt: string; fetchedAt: string; expiresAt: string;
  estimatedBytes: number; billedBytes: number; warnings: string[]; historyVersion?: string;
}
export const receiptPeriodKey = (p: ReceiptPeriod) => p.year + '-' + String(p.month).padStart(2, '0');
export const receiptCompositionKey = (f: ReceiptCompositionFilters) => JSON.stringify([f.brand, f.className, f.periods.map(receiptPeriodKey).sort()]);
export function receiptCompositionParams(f: ReceiptCompositionFilters) {
  return new URLSearchParams({ modo: 'composicion', marca: f.brand, clase: f.className, periodos: f.periods.map(receiptPeriodKey).sort().join(',') });
}
export function parseReceiptCompositionFilters(params: URLSearchParams): ReceiptCompositionFilters | null {
  if (params.get('modo') !== 'composicion' || params.has('genero') || params.has('tipo') || params.has('coleccion')) return null;
  const keys = (params.get('periodos') ?? '').split(',');
  if (!keys.length || keys.length > 12 || new Set(keys).size !== keys.length || keys.some(k => !/^20\d{2}-(0[1-9]|1[0-2])$/.test(k))) return null;
  const scope = parseGtcHistoryFilters(new URLSearchParams({ marca: params.get('marca') ?? '', clase: params.get('clase') ?? '',
    anio: keys[0].slice(0,4), coleccion: GTC_ALL, genero: GTC_ALL, tipo: GTC_ALL }));
  if (!scope || scope.className.startsWith('__')) return null;
  return { brand: scope.brand, className: scope.className, periods: keys.sort().map(k => ({ year: Number(k.slice(0,4)), month: Number(k.slice(5)) })) };
}
export function isReceiptComposition(value: unknown, filters: ReceiptCompositionFilters): value is ReceiptComposition {
  if (!value || typeof value !== 'object') return false;
  const body = value as ReceiptComposition, keys = new Set(filters.periods.map(receiptPeriodKey));
  return body.kind === 'receipt-composition' && body.source === 'bigquery' && body.table === RECEIPTS_TABLE
    && Boolean(body.filters) && receiptCompositionKey(body.filters) === receiptCompositionKey(filters)
    && Number.isFinite(Date.parse(body.sourceModifiedAt)) && Number.isFinite(Date.parse(body.expiresAt))
    && Array.isArray(body.rows) && Array.isArray(body.warnings) && body.rows.every(row =>
      Number.isInteger(row.year) && Number.isInteger(row.month) && keys.has(receiptPeriodKey(row)) && (row.collection === null || typeof row.collection === 'string')
      && (row.value === null || Number.isFinite(row.value)) && [row.records,row.invalid,row.negative].every(Number.isInteger)
      && row.records > 0 && row.invalid >= 0 && row.negative >= 0);
}
/** Preserve age and month, including summer's year crossing. This is an explicit cohort modelling rule, not an observed future receipt. */
export function receiptTargetCollection(raw: string | null, referenceYear: number, planYear: number): string | null {
  const canonical = financialCollection(JSON.stringify(raw)), match = /^(INVIERNO|VERANO|COLEGIO)(\d{4})$/.exec(canonical ?? '');
  // COLEGIO2006 is already quarantined by the V2 stock audit as an unresolved reclassification.
  if (!match || canonical === 'COLEGIO2006') return null;
  const historical = collectionSeason(gtcValue(match[1] + '-' + match[2]));
  return historical ? historical.family + '-' + (historical.year + planYear - referenceYear) : null;
}
interface ReceiptOverride { collection: string; month: number; value: number | null; origin: string; experimental?: boolean }
export function collectionReceiptOverrides(drafts: CollectionPlanningDrafts, scope: { brand: string; className: string; year: number }): ReceiptOverride[] {
  const result: ReceiptOverride[] = [];
  for (const [key,draft] of Object.entries(drafts)) {
    let identity: unknown; try { identity = JSON.parse(key); } catch { continue; }
    if (!Array.isArray(identity) || identity.length !== 6 || identity[0] !== scope.brand || identity[1] !== scope.className
      || identity[5] !== scope.year || identity[3] !== GTC_ALL || identity[4] !== GTC_ALL) continue;
    const collection = financialCollection(identity[2]); if (!collection) continue;
    for (let month=1;month<=12;month++) {
      const row=draft.months[scope.year+'-'+month];
      if (row?.receipt !== undefined) result.push({ collection,month,
        value:row.receipt.trim()!==''&&Number.isFinite(Number(row.receipt))?Number(row.receipt):null,origin:'Ingreso manual de Colección.' });
      else if (row?.receiptBase) result.push({ collection,month,value:row.receiptBase.value,origin:'Ingreso adoptado previamente; conserva prioridad.' });
      else if (draft.receiptMethod === 'comparable') result.push({collection,month,value:null,origin:'Método comparable experimental fuera del reparto V1.',experimental:true});
    }
  }
  return result.sort((a,b)=>a.month-b.month||a.collection.localeCompare(b.collection));
}
export function receiptOverridesToken(drafts: CollectionPlanningDrafts, scope: { brand: string; className: string; year: number }) {
  return JSON.stringify(collectionReceiptOverrides(drafts,scope));
}
export interface ReceiptAllocation { collection: string; amount: number; share: number | null; origin: string; sourceCollections: string[]; manual: boolean }
export interface ReceiptDistributionMonth {
  month: number; total: number | null; reference?: { year: number; month: number; value: number };
  referenceVersion: string | null; allocations: ReceiptAllocation[]; residual: number | null; difference: number | null;
  status: 'distributed' | 'residual' | 'pending' | 'exceeded'; completeBasis: boolean; warnings: string[]; origin: string;
  pendingCollections: string[];
}
export interface ReceiptDistribution { id: string; overridesToken: string; months: ReceiptDistributionMonth[]; warnings: string[] }
export function distributeCollectionReceipts(aggregate: AggregatePlanningReference, composition: ReceiptComposition | null,
  drafts: CollectionPlanningDrafts): ReceiptDistribution {
  const overrides=collectionReceiptOverrides(drafts,aggregate), expected=aggregate.receiptReferences ?? {};
  const sourceMatches=Boolean(composition&&composition.filters.brand===aggregate.brand&&composition.filters.className===aggregate.className
    && composition.table===RECEIPTS_TABLE&&composition.kind==='receipt-composition'
    && (!aggregate.receiptHistoryVersion||composition.historyVersion===aggregate.receiptHistoryVersion));
  const months=Array.from({length:12},(_,i):ReceiptDistributionMonth=>{
    const month=i+1,rows=aggregate.rows.filter(r=>r.year===aggregate.year&&r.month===month),row=rows[0],reference=expected[month];
    const total=aggregate.ready&&aggregate.receiptsReady!==false&&rows.length===1&&row.receipts!==null&&Number.isFinite(row.receipts)&&row.receipts>=0?row.receipts:null;
    const warnings:string[]=[],pendingCollections:string[]=[],allocations:ReceiptAllocation[]=[];
    let completeBasis=false;
    const raw=sourceMatches&&reference&&reference.month===month&&reference.year<=aggregate.year?composition!.rows.filter(r=>r.year===reference.year&&r.month===reference.month):[];
    const identities=raw.map(r=>financialCollection(JSON.stringify(r.collection))??JSON.stringify(r.collection));
    const invalid=raw.some(r=>r.records!==1||r.invalid!==0||r.negative!==0||r.value===null||!Number.isFinite(r.value)||r.value<0)
      ||new Set(identities).size!==identities.length;
    const denominator=raw.length&&!invalid?raw.reduce((sum,r)=>sum+r.value!,0):null;
    if(total===null) warnings.push('Ingreso efectivo V1 pendiente; no se sustituye por otro total.');
    else if(reference&&denominator!==null&&denominator>0&&Math.abs(denominator-reference.value)<=RECEIPT_TOLERANCE){
      completeBasis=true;
      for(const item of raw.filter(r=>r.value!>0)){
        const destination=receiptTargetCollection(item.collection,reference.year,aggregate.year);
        if(!destination){completeBasis=false;warnings.push('Colección histórica sin correspondencia: '+(item.collection??'Sin clasificar')+'. Permanece en residual.');continue;}
        const share=item.value!/denominator,amount=total*share;
        const old=allocations.find(a=>a.collection===destination);
        if(old){old.amount+=amount;old.share!+=share;old.sourceCollections.push(item.collection!);}
        else allocations.push({collection:destination,amount,share,manual:false,sourceCollections:[item.collection!],
          origin:'Distribuido desde V1. Referencia '+reference.month+'/'+reference.year+'; cohorte '+item.collection+' → '+destination
            +'. Total efectivo × participación de recepciones; correspondencia de igual edad y mes, no recepción futura observada.'});
      }
    }else if(total===0){completeBasis=true;warnings.push('El total efectivo de V1 es cero sin referencia elegible; no es un cero histórico observado.');}
    else warnings.push(invalid?'Composición ambigua, duplicada, negativa o inválida; no se suman saldos conflictivos.'
      :denominator!==null&&reference&&Math.abs(denominator-reference.value)>RECEIPT_TOLERANCE?'La composición no coincide con la referencia V1; revisa la versión o cobertura.'
      :'Sin composición verificable del período elegido por V1; se conserva residual.');
    const own=overrides.filter(o=>o.month===month),counts=new Map<string,number>();
    own.forEach(o=>counts.set(o.collection,(counts.get(o.collection)??0)+1));
    for(const edit of own){
      const normalized=edit.collection,index=allocations.findIndex(a=>financialCollection(gtcValue(a.collection))===normalized);
      if(index>=0)allocations.splice(index,1);
      if(counts.get(normalized)!==1||edit.value===null||edit.value<0||edit.experimental){
        if(!pendingCollections.includes(normalized))pendingCollections.push(normalized);
        warnings.push(edit.experimental?edit.origin:'Ingreso manual pendiente, inválido o con alias de escenario duplicados: '+normalized+'.');
        completeBasis=false;continue;
      }
      allocations.push({collection:normalized,amount:edit.value,share:null,manual:true,sourceCollections:[],origin:edit.origin});
    }
    allocations.sort((a,b)=>a.collection.localeCompare(b.collection));
    const assigned=allocations.reduce((sum,a)=>sum+a.amount,0),available=total===null?null:total-assigned;
    const residual=available===null?null:available>=-RECEIPT_TOLERANCE?Math.max(0,available):0;
    const difference=total===null?null:total-assigned-residual!;
    const exceeded=difference!==null&&difference < -RECEIPT_TOLERANCE;
    if(exceeded)warnings.push('Las decisiones individuales exceden el ingreso V1. No se redujeron otras colecciones ni se creó un residual negativo.');
    return {month,total,reference,referenceVersion:composition?.sourceModifiedAt??null,allocations,residual,difference,completeBasis,
      pendingCollections,status:total===null?'pending':exceeded?'exceeded':!completeBasis||pendingCollections.length?'residual':'distributed',
      warnings,origin:row?.receiptsOrigin??aggregate.origin};
  });
  const overridesToken=JSON.stringify(overrides);
  return {id:JSON.stringify([aggregate.brand,aggregate.className,aggregate.year,aggregate.receiptScenarioId,expected,
    months.map(m=>[m.total,m.origin]),composition?.sourceModifiedAt,composition?.rows,overridesToken]),overridesToken,months,
    warnings:['Reparto conjunto de ingresos del escenario V1; la conciliación aritmética no certifica las correspondencias de cohortes.']};
}
export function selectedReceiptAllocation(distribution: ReceiptDistribution, collection: string, month: number) {
  const row=distribution.months.find(r=>r.month===month),key=financialCollection(collection);
  const item=row?.allocations.find(r=>financialCollection(gtcValue(r.collection))===key);
  const pending=row?.pendingCollections.includes(key??'');
  const known=Boolean(key&&/^(INVIERNO|VERANO|COLEGIO)\d{4}$/.test(key)&&key!=='COLEGIO2006');
  return {row,item,value:pending?null:item?.amount??(known&&row?.completeBasis&&row.total!==null?0:null)};
}
