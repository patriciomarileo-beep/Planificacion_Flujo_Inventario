import type { BigQuery } from '@google-cloud/bigquery';
import { GTC_ALL } from '../../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { SEGMENT_READS } from './segment-reader';
import { GtcHistoryReadError } from './reader';
import { prepareObservedInventoryStudy } from '../../../../../components/menus/flujo-inventario-gtc/compartido/observed-inventory-source-adapter';
import { OBSERVED_PLANNING_METHOD, OBSERVED_PLANNING_SOURCES, observedPlanningRevision, validateObservedPlanningSnapshot } from '../../../../../components/menus/flujo-inventario-gtc/compartido/observed-inventory-planning';
import type { ObservedPlanningSnapshot } from '../../../../../components/menus/flujo-inventario-gtc/compartido/observed-inventory-planning';
import type { SegmentReconstructionData, SegmentCommercial, SegmentSource } from '../../../../../components/menus/flujo-inventario-gtc/compartido/segment-reconstruction-2026';
import type { GtcHistoryFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';

const TTL=300_000,RECHECK=30_000;
/** Metadata verification renews availability only; financial revisions and content stay untouched. */
export function renewObservedPlanningValidity(snapshot:ObservedPlanningSnapshot,now:number):ObservedPlanningSnapshot {
  return {...snapshot,checkedAt:new Date(now).toISOString(),expiresAt:new Date(now+TTL).toISOString()};
}
export const OBSERVED_INVENTORY_READS=SEGMENT_READS.filter(s=>OBSERVED_PLANNING_SOURCES.some(k=>k===s.key));
type Raw=Record<string,unknown>;
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const text=(v:unknown)=>typeof v==='string'?v:null;
const stamp=(v:unknown)=>typeof v==='string'?v:v&&typeof v==='object'&&'value' in v?String(v.value):'';
/** Preserve the failing read's existing budget in the protected endpoint response. */
export class ObservedInventoryBudgetError extends GtcHistoryReadError {
  readonly readKey:string;
  readonly source:string;
  readonly maximumBytesBilled:number;
  constructor(readKey:string,source:string,maximumBytesBilled:number,estimatedBytes:number) {
    super('La lectura conjunta '+readKey+' de '+source+' requiere '+(Number.isFinite(estimatedBytes)?estimatedBytes:'bytes no verificables')+' bytes; presupuesto de esta consulta: '+maximumBytesBilled+' bytes ('+maximumBytesBilled/1_000_000+' MB). No se ejecutó la lectura de datos ni se utilizó un corte antiguo.',413,estimatedBytes);
    this.readKey=readKey;this.source=source;this.maximumBytesBilled=maximumBytesBilled;
  }
}

/** Pure production builder: uses the active read package, never a fixture or a stored plan. */
export function buildObservedPlanningSnapshot(data:SegmentReconstructionData,checkedAt=Date.now()):ObservedPlanningSnapshot {
  const first=[...new Set(data.commercial.filter(r=>r.year===2026&&r.records>0).map(r=>r.month))].sort((a,b)=>a-b)[0];
  const collections=[...new Set(data.financial.filter(r=>r.year===2026&&r.month===first).map(r=>r.collection))];
  if(!first||collections.some(c=>!c)||!collections.length)throw new GtcHistoryReadError('Faltan períodos comerciales o saldos financieros compatibles para la simulación conjunta.',422);
  const proof={brand:data.brand,className:data.className,firstYear:2024,lastYear:2026 as const,sourceTable:data.sources.commercial.table,sourceRevision:data.sources.commercial.version,snapshotTime:data.fetchedAt,
    contract:'segment-reader-v2-commercial-and-business' as const,scope:'all-collections-all-gt-all-businesses' as const,allPagesRead:true as const,stableBeforeAfter:true as const,
    reference:'Lecturas completas GT y Negocio con el mismo alcance Marca/Clase, jobs independientes, todos los resultados y versiones verificadas antes/después. Controla la población de la fuente; no certifica cierre de carga operacional.'};
  const study=prepareObservedInventoryStudy(data,{amountDecimals:9,quantizationJustification:'Quantum explícito 0,000000001 MM CLP; valores comerciales originales conservados y conversiones trazables.',
    historicalYears:[2024,2025],historicalMonths:Array.from({length:12},(_,i)=>i+1),historicalCoverage:'complete',historicalCoverageReference:proof.reference,
    historicalRationale:'Referencia conjunta 2024/2025; el ensayo intermedio reutiliza la alternativa retrospectiva H4.2C, sin sustituir otros niveles.',financialCollections:collections as string[],
    financialCoverageReference:'Todos los registros financieros de Marca/Clase de un mismo corte, claves de Colección únicas y conjunto mensual compatible.',
    scenarioKey:'h4.2c-full-parent-matched-retrospective-source-snapshot',redistributionReference:'Atribuciones estimadas dentro del total Marca/Clase; límites 0..total y mínima desviación histórica. Simulación provisional, no aprobación financiera.',
    extractionProof:proof,coverageMode:'audited-source-snapshot-provisional',referenceMode:'matched-retrospective-pooled-2026',
    retrospectiveReference:'Ensayo H4.2C: costos registrados 2024/2025/2026 de los mismos meses observados. Usa información posterior a enero; no representa inventario físico ni información disponible al inicio del año.'});
  const sources=Object.fromEntries(OBSERVED_PLANNING_SOURCES.map(k=>[k,data.sources[k]]));
  const snapshot:ObservedPlanningSnapshot={schemaVersion:1,kind:'observed-inventory-planning-2026',source:'bigquery',method:OBSERVED_PLANNING_METHOD,brand:data.brand,className:data.className,year:2026,
    revision:observedPlanningRevision(sources),sources,fetchedAt:data.fetchedAt,checkedAt:new Date(checkedAt).toISOString(),expiresAt:new Date(checkedAt+TTL).toISOString(),
    study:{input:study.input,reconstruction:study.reconstruction,coverage:study.coverage,technical:study.technical,validation:study.validation,financialDiagnostics:study.financialDiagnostics,stockContrasts:study.stockContrasts,
      financialQuantization:study.input.months.map(m=>({month:m.month,
        collections:data.financial.filter(r=>r.year===data.year&&r.month===m.month).map(r=>({collection:r.collection,
          opening:r.opening===null?null:String(r.opening),closing:r.closing===null?null:String(r.closing),
          receipts:r.receipts===null?null:String(r.receipts),adjustments:r.adjustments===null?null:String(r.adjustments),cost:r.cost===null?null:String(r.cost)}))}))},
    commercialReference:{table:data.sources.commercial.table,version:data.sources.commercial.version,scope:'all-collections-all-gt',
      rows:data.commercial.filter(r=>r.year===2024||r.year===2025),auditedPeriods:study.coverage.audit.periods.map(p=>({year:p.year,month:p.month,state:p.state}))},
    commercial:data.commercial.filter(r=>r.year===2026),commercialBusinesses:(data.commercialBusinesses??[]).filter(r=>r.year===2026)};
  return validateObservedPlanningSnapshot(snapshot,data,checkedAt);
}
export function createObservedInventoryReader(client:Pick<BigQuery,'dataset'|'createQueryJob'>,location:string,now=Date.now,
  reuse?:(filters:GtcHistoryFilters,sources:Record<string,SegmentSource>)=>SegmentReconstructionData|null,selective:()=>boolean=()=>false) {
  const cache=new Map<string,{snapshot:ObservedPlanningSnapshot;checked:number;data?:SegmentReconstructionData}>(),pending=new Map<string,Promise<ObservedPlanningSnapshot>>();
  async function versions():Promise<Record<string,SegmentSource>> {
    const result=await Promise.all(OBSERVED_INVENTORY_READS.map(async spec=>{
      const [m]=await client.dataset('silver',{projectId:'forus-analitica-test-datalake'}).table('ft_cl_planificacion_'+spec.table).getMetadata();
      const fields=new Set((m.schema?.fields??[]).map((f:{name?:string})=>f.name));
      if(spec.required.some(name=>!fields.has(name)))throw new GtcHistoryReadError('El esquema de '+spec.table+' no permite la distribución conjunta.',502);
      const modified=Number(m.lastModifiedTime);if(!Number.isFinite(modified)||modified<=0)throw new GtcHistoryReadError('Versión de fuente no verificable.',502);
      return [spec.key,{table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_'+spec.table,version:new Date(modified).toISOString()}] as const;
    }));return Object.fromEntries(result);
  }
  return async (filters:GtcHistoryFilters,refresh=false):Promise<ObservedPlanningSnapshot>=>{
    if(filters.year!==2026||filters.className.startsWith('__')||[filters.collection,filters.gender,filters.type].some(v=>v!==GTC_ALL))throw new GtcHistoryReadError('La lectura conjunta requiere Marca/Clase/2026 y todos los grupos.',400);
    const key=JSON.stringify([filters.brand,filters.className,2026]);
    if(pending.has(key))return structuredClone(await pending.get(key)!);
    const task=(async()=>{
      const held=cache.get(key);
      if(!refresh&&held&&now()-held.checked<RECHECK)return structuredClone(held.snapshot);
      const before=await versions();
      if(!refresh&&held&&held.snapshot.revision===observedPlanningRevision(before)){
        held.checked=now();held.snapshot=renewObservedPlanningValidity(held.snapshot,held.checked);return structuredClone(held.snapshot);
      }
      const reused=!refresh?reuse?.(filters,before):null;
      let data:SegmentReconstructionData;
      if(reused)data={...reused,sources:Object.fromEntries(OBSERVED_PLANNING_SOURCES.map(k=>[k,{...reused.sources[k],...before[k]}])),commercialBusinesses:reused.commercialBusinesses,receipts:[],toolbox:[],plan:[],errors:{}};
      else {
        // All dry runs finish BEFORE any data job; one over-budget source blocks the whole new read.
        const prior=selective()&&!refresh?held?.data:undefined;
        const missing=OBSERVED_INVENTORY_READS.filter(spec=>!prior||prior.sources[spec.key]?.version!==before[spec.key].version);
        for(const spec of OBSERVED_INVENTORY_READS)if(!missing.includes(spec)&&prior)before[spec.key]={...prior.sources[spec.key],...before[spec.key]};
        const jobs=await Promise.all(missing.map(async spec=>{
          const options={query:spec.query,params:{brand:filters.brand,className:filters.className,year:2026,previousYear:2025,firstYear:2024},location,maximumBytesBilled:String(spec.limit),jobTimeoutMs:30_000};
          const [dry]=await client.createQueryJob({...options,dryRun:true});const estimated=Number(dry.metadata.statistics?.totalBytesProcessed);
          if(!Number.isFinite(estimated)||estimated>spec.limit)throw new ObservedInventoryBudgetError(spec.key,spec.table,spec.limit,estimated);
          return {spec,options,estimated};
        }));
        const raw:Record<string,Raw[]>={};
        await Promise.all(jobs.map(async({spec,options,estimated})=>{
          const [job]=await client.createQueryJob(options),[rows]=await job.getQueryResults(),[m]=await job.getMetadata();raw[spec.key]=rows as Raw[];
          Object.assign(before[spec.key],{jobId:job.id,estimatedBytes:estimated,processedBytes:Number(m.statistics?.totalBytesProcessed??0),billedBytes:Number(m.statistics?.query?.totalBytesBilled??0)});
        }));
        const after=await versions();if(observedPlanningRevision(before)!==observedPlanningRevision(after))throw new GtcHistoryReadError('Las fuentes cambiaron durante la lectura. Reintenta para no mezclar versiones.',503);
        const commercial=(rows:Raw[]):SegmentCommercial[]=>rows.map(r=>({...('business' in r?{business:text(r.business)}:{}),year:Number(r.year),month:Number(r.month),collection:text(r.collection),gender:text(r.gender),type:text(r.type),sales:num(r.sales),cost:num(r.cost),units:num(r.units),records:Number(r.records),invalidSales:Number(r.invalidSales),invalidCost:Number(r.invalidCost),invalidUnits:Number(r.invalidUnits)}));
        data={source:'bigquery',kind:'reconstruction-2026',schemaVersion:2,brand:filters.brand,className:filters.className,year:2026,sources:before,errors:{},fetchedAt:new Date(now()).toISOString(),expiresAt:new Date(now()+TTL).toISOString(),
          commercial:raw.commercial?commercial(raw.commercial):prior!.commercial,commercialBusinesses:raw.commercialBusiness?commercial(raw.commercialBusiness):prior!.commercialBusinesses,
          financial:raw.financial?raw.financial.map(r=>({year:Number(r.year),month:Number(r.month),collection:text(r.collection),opening:num(r.opening),closing:num(r.closing),receipts:num(r.receipts),cost:num(r.cost),adjustments:num(r.adjustments),sales:num(r.sales)})):prior!.financial,
          original:raw.original?raw.original.map(r=>({year:Number(r.year),month:Number(r.month),collection:text(r.collection),closing:num(r.closing),records:Number(r.records),invalid:Number(r.invalid),invalidDates:Number(r.invalidDates),dates:Array.isArray(r.dates)?r.dates.map(stamp):[]})):prior!.original,receipts:[],toolbox:[],plan:[]};
      }
      const snapshot=validateObservedPlanningSnapshot(buildObservedPlanningSnapshot(data,now()),filters,now());
      if(cache.size>=20)cache.delete(cache.keys().next().value!);cache.set(key,{snapshot,checked:now(),...(selective()?{data}:{})});return structuredClone(snapshot);
    })();pending.set(key,task);
    try{return await task;}catch(error){if(selective()){const held=cache.get(key);if(held)held.checked=0;}else cache.delete(key);throw error;}finally{pending.delete(key);}
  };
}
