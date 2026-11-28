import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { parseGtcHistoryFilters } from './gtc-history-model';
import { financialCollection, RECEIPTS_TABLE } from './collection-receipts';
import { collectionSeason } from './historical-planning-base';
import { collectionCommercialPhase } from './planning-source-adapter';
export const STOCK_TOLERANCE = 0.000001; // MM CLP: one peso.
export interface StockFilters { brand: string; className: string; year: number }
export interface StockCompositionRow { year: number; month: number; collection: string | null; value: number | null; records: number; adjustment: number | null; warnings: string[] }
export interface StockComposition { source: 'bigquery'; table: typeof RECEIPTS_TABLE; filters: StockFilters; sourceVersion: string;
 expiresAt: string; rows: StockCompositionRow[]; warnings: string[]; estimatedBytes: number; billedBytes: number }
export interface AggregateStockSource extends StockFilters { value: number; nature: string; planId: string | null; planVersion: string | null;
 referenceDate: string; origin: string; version: string; token: string }
export interface StockAllocation { collection: string; sourceCollection: string; originalShare: number; share: number; amount: number; warnings: string[]; edited?: boolean }
export interface StockDistribution { id: string; source: AggregateStockSource; referenceYear: number; referenceVersion: string;
 historicalTotal: number | null; allocations: StockAllocation[]; residual: number; difference: number; valid: boolean; warnings: string[]; revision: number }
export type StockDistributions = Record<string, StockDistribution>;
export const stockContextKey = (s: StockFilters) => JSON.stringify([s.brand,s.className,s.year]);
export const stockDistributionKey = (s: AggregateStockSource) => JSON.stringify([s.brand,s.className,s.year,s.token]);
export function stockFilters(params: URLSearchParams): StockFilters | null {
 const p=parseGtcHistoryFilters(new URLSearchParams({marca:params.get('marca')??'',clase:params.get('clase')??'',anio:params.get('anio')??'',
 coleccion:GTC_ALL,genero:GTC_ALL,tipo:GTC_ALL}));
 return p&&p.year>=2003&&p.year<=2100&&!p.className.startsWith('__')&&!params.has('genero')&&!params.has('tipo')
 ?{brand:p.brand,className:p.className,year:p.year}:null;
}
export function isStockComposition(body:unknown,filters:StockFilters):body is StockComposition {
 if(!body||typeof body!=='object')return false;const b=body as StockComposition;
 return b.source==='bigquery'&&b.table===RECEIPTS_TABLE&&Boolean(b.filters)&&stockContextKey(b.filters)===stockContextKey(filters)
 &&Number.isFinite(Date.parse(b.sourceVersion))&&Number.isFinite(Date.parse(b.expiresAt))&&Array.isArray(b.warnings)&&Array.isArray(b.rows)
 &&b.rows.every(r=>Number.isInteger(r.year)&&r.year>=filters.year-3&&r.year<=filters.year-2&&r.month===12
 &&(r.collection===null||typeof r.collection==='string')&&Number.isInteger(r.records)&&r.records>0
 &&(r.value===null||typeof r.value==='number'&&Number.isFinite(r.value))&&Array.isArray(r.warnings));
}
export function aggregateStockSource(input:Omit<AggregateStockSource,'token'>):AggregateStockSource|null {
 return Number.isFinite(input.value)&&input.value>=0&&input.version&&input.origin?{...input,token:JSON.stringify(input)}:null;
}
function balance(d:StockDistribution):StockDistribution {
 const assigned=d.allocations.reduce((a,r)=>a+r.amount,0),residual=d.source.value-assigned;
 return{...d,residual,difference:assigned+residual-d.source.value,valid:d.historicalTotal!==null&&d.historicalTotal>0
 &&d.allocations.every(r=>Number.isFinite(r.amount)&&r.amount>=0&&r.share>=0&&r.share<=1)
 &&d.allocations.reduce((a,r)=>a+r.share,0)<=1+1e-12&&residual>=-STOCK_TOLERANCE&&Math.abs(assigned+residual-d.source.value)<=STOCK_TOLERANCE};
}
// Financial names omit separators; normalize only at this V2 boundary, then reuse the existing calendar.
function financialSeason(encoded: string) {
 const raw = financialCollection(encoded), match = raw && /^(INVIERNO|VERANO|COLEGIO)(\d{4})$/.exec(raw);
 return match ? collectionSeason(JSON.stringify(match[1] + '-' + match[2])) : null;
}
function financialPhase(encoded: string, year: number) {
 const season = financialSeason(encoded);
 return season ? collectionCommercialPhase(JSON.stringify(season.family + '-' + season.year), year, 1) : 'desconocida';
}
/** Allocation only, never an inventory/cost simulator. Published amounts remain explicitly unvalidated. */
export function proposeStockDistribution(source:AggregateStockSource,composition:StockComposition,referenceYear:number,catalog:readonly string[]):StockDistribution {
 const d:StockDistribution={id:JSON.stringify([source.token,referenceYear,composition.sourceVersion,[...new Set(catalog)].sort()]),source:{...source},referenceYear,
 referenceVersion:composition.sourceVersion,historicalTotal:null,allocations:[],residual:source.value,difference:0,valid:false,revision:1,
 warnings:['Hipótesis basada en consolidada histórica — no validada. No es inventario observado ni presupuesto aprobado.',
 'FECHA no certifica el cierre físico; la consolidada no valida independientemente el inventario original.',
 'No se agregan ingresos futuros ni ajustes históricos a la apertura.']};
 if(!isStockComposition(composition,source)||![source.year-3,source.year-2].includes(referenceYear))return d;
 const rows=composition.rows.filter(r=>r.year===referenceYear),names=rows.map(r=>financialCollection(JSON.stringify(r.collection)));
 if(!rows.length||new Set(names).size!==names.length||rows.some(r=>r.records!==1||r.value===null||r.value<0||!Number.isFinite(r.value))){
 d.warnings.push('Corte ausente, duplicado, negativo o incompleto: no se suman saldos ambiguos.');return d;}
 const total=rows.reduce((a,r)=>a+r.value!,0);
 if(!(total>0)||!Number.isFinite(total)){d.warnings.push('Denominador publicado no positivo; cero no certifica ausencia de inventario.');return d;}
 d.historicalTotal=total;
 for(const row of rows){
 d.warnings.push(...row.warnings);const s=row.collection?financialSeason(JSON.stringify(row.collection)):null;
 if(!s||row.value===0||financialCollection(JSON.stringify(row.collection))==='COLEGIO2006')continue;
 const targetYear=s.year+source.year-(referenceYear+1);
 const matches=[...new Set(catalog)].filter(encoded=>{const t=financialSeason(encoded);return t?.family===s.family&&t.year===targetYear
 &&financialPhase(encoded,source.year)===financialPhase(JSON.stringify(row.collection),referenceYear+1);});
 if(matches.length!==1)continue;
 if(d.allocations.some(r=>r.collection===matches[0])){d.allocations=[];d.warnings.push('Correspondencias superpuestas: todo queda sin asignar.');return d;}
 const share=row.value!/total;d.allocations.push({collection:matches[0],sourceCollection:row.collection!,originalShare:share,share,amount:source.value*share,warnings:[...row.warnings]});
 }
 return balance({...d,warnings:[...new Set(d.warnings)]});
}
export function editStockShare(d:StockDistribution,collection:string,percent:number):StockDistribution {
 if(!Number.isFinite(percent)||percent<0||percent>100)return d;
 return balance({...d,revision:d.revision+1,allocations:d.allocations.map(r=>r.collection===collection
 ?{...r,share:percent/100,amount:d.source.value*percent/100,edited:Math.abs(percent/100-r.originalShare)>1e-12}:r)});
}
export interface AcceptedStockOpening { value:number;distributionId:string;sourceToken:string;revision:number;referenceYear:number;referenceVersion:string;origin:string }
export function acceptedOpeningCurrent(base:AcceptedStockOpening,source:AggregateStockSource|null|undefined,d:StockDistribution|undefined,collection:string):boolean {
 return Boolean(source&&d?.valid&&source.token===base.sourceToken&&d.source.token===source.token&&d.id===base.distributionId
 &&d.allocations.some(r=>r.collection===collection&&Math.abs(r.amount-base.value)<=STOCK_TOLERANCE));
}
