import { historyMargin } from './gtc-history-model';
import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { tbxHasCommercialReference } from './planning-tbx-model';
import { normalizeTbxMoney, sumTbxMoney } from './planning-tbx-money';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { PlanningTbxBundle, TbxNormalizedMoney, TbxRawRow } from './planning-tbx-model';

export const TBX_COMMERCIAL_ESTIMATE_NOTICE = 'Plan comercial provisional 2026: agosto conserva ventas observadas y estima costos con el ratio del mismo contexto de agosto 2025. Septiembre–diciembre: C en Marca/Clase y como referencia independiente en Género; A solo en Tipos estables. Sin distribución automática, conciliación certificada, stock futuro ni edición. MM CLP bajo hipótesis CLP.';
export interface TbxCommercialEstimate {
  method: 'A' | 'C' | 'ratio-2025' | 'margin' | 'period';
  value: number;
  reason: string;
  referenceYear: number;
  trainingMonths: readonly number[];
  /** Display calculations never replace or manufacture an original source amount. */
  originalValue?: number | null;
  originalState?: string;
}
export interface TbxCommercialBalance {
  month: number;
  controlSales: number | null;
  controlCost: number | null;
  stableSales: number;
  stableCost: number;
  pendingSales: number | null;
  pendingCost: number | null;
}
export interface TbxGenreCommercialBalance extends TbxCommercialBalance {
  gender: string | null;
  stableTypes: number;
}
export interface TbxCommercialReconciliation {
  months: readonly (TbxCommercialBalance & {
    genreSales: number | null;
    genreCost: number | null;
    classMinusGenresSales: number | null;
    classMinusGenresCost: number | null;
  })[];
  genres: readonly TbxGenreCommercialBalance[];
  stableTypes: readonly { gender: string | null; type: string | null }[];
  pendingTypes: readonly { gender: string | null; type: string | null }[];
  sourceKey: string;
  active: boolean;
}
export const TBX_AUXILIARY_2027_NOTICE = 'Horizonte auxiliar comercial propio TBX 2027: continuidad del cierre estimado 2026. Ventas mensuales 2026 × (venta de cierre 2026 / venta anual 2025); costos con el ratio costo/venta del mismo mes de 2026. Hipótesis CLP y de crecimiento; incluye bases estimadas. Alcances independientes, sin reparto ni conciliación certificada. Toolbox 2027 es solo referencia independiente; no alimenta este horizonte.';
export interface TbxCommercialBaseMonth {
  month: number;
  sales: number | null;
  cost: number | null;
  salesCompatible: boolean;
  costCompatible: boolean;
  salesBasis: 'observed' | 'estimated' | 'pending';
  costBasis: 'observed' | 'estimated' | 'pending';
}
export interface TbxAuxiliaryCommercialMonth {
  year: 2027;
  month: number;
  sales: number | null;
  cost: number | null;
  margin: number | null;
  baseSales: number | null;
  baseCost: number | null;
  baseSalesBasis: TbxCommercialBaseMonth['salesBasis'];
  baseCostBasis: TbxCommercialBaseMonth['costBasis'];
  reason: string;
}
export interface TbxCommercialHorizon {
  year: 2027;
  policy: 'tbx-commercial-continuity-2027-v1';
  scope: GtcHistoryFilters;
  sourceKey: string;
  revision: string;
  referenceSales2025: number | null;
  closingSales2026: number | null;
  growthFactor: number | null;
  state: 'available' | 'partial' | 'pending';
  months: readonly TbxAuxiliaryCommercialMonth[];
  provenance: string;
}
type Metric = 'sales' | 'cost';
type Leaf = { key: string; gender: string | null; type: string | null };
const text = (v: unknown): string | null => v == null ? null : String(v);
const sum = (values: readonly number[]) => values.reduce((a,b) => a+b,0);
const difference = (a: number | null, b: number) => a === null ? null : a-b;
const futureMonths = [9,10,11,12] as const;

/** Pure, bundle-local commercial estimates. No observed inventory adapter, M2, reader or Worker. */
export function createTbxCommercialPlan(bundle: PlanningTbxBundle,
  money: (row:TbxRawRow,metric:Metric)=>TbxNormalizedMoney = (r,m) => normalizeTbxMoney(r[m+'_original_unit'],bundle.tables.commercial.table)) {
  const active = bundle.context.year === 2026 && tbxHasCommercialReference(bundle);
  const prior = bundle.context.year-1, index = new Map<string,TbxRawRow[]>(), leaves = new Map<string,Leaf>();
  for (const r of bundle.tables.commercial.rows) {
    const key = JSON.stringify([r.GENERO_ID,r.GENERO_NAME,r.TIPO_NAME]);
    leaves.set(key,{key,gender:text(r.GENERO_NAME),type:text(r.TIPO_NAME)});
    const point = JSON.stringify([Number(r.ANO),Number(r.MES),key]);
    const rows = index.get(point) ?? []; rows.push(r); index.set(point,rows);
  }
  const keys = [...leaves.keys()], pointCache = new Map<string,number|null>();
  function point(year:number,month:number,key:string,metric:Metric):number|null {
    const id=JSON.stringify([year,month,key,metric]); if(pointCache.has(id))return pointCache.get(id)!;
    const rows=index.get(JSON.stringify([year,month,key])) ?? [];
    const known='known_'+metric+'_rows';
    const complete=rows.length>0&&rows.every(r=>Number(r[known])===Number(r.source_rows)&&money(r,metric).financialCompatible);
    const value=complete?sumTbxMoney(rows.map(r=>money(r,metric)),bundle.sourceKey).value:null;
    pointCache.set(id,value);return value;
  }
  const aggregateCache=new Map<string,number|null>();
  function aggregate(year:number,month:number,selection:readonly string[],metric:Metric):number|null {
    const id=JSON.stringify([year,month,selection,metric]);if(aggregateCache.has(id))return aggregateCache.get(id)!;
    const present=selection.filter(k=>index.has(JSON.stringify([year,month,k])));
    const values=present.map(k=>point(year,month,k,metric));
    const value=!present.length||values.some(v=>v===null)?null:sum(values as number[]);
    aggregateCache.set(id,value);return value;
  }
  function growth(selection:readonly string[],cut:number,strict=false):number|null {
    const pairs=Array.from({length:cut},(_,i)=>[aggregate(2026,i+1,selection,'sales'),aggregate(prior,i+1,selection,'sales')] as const);
    const known=pairs.filter((p):p is readonly[number,number]=>p[0]!==null&&p[1]!==null);
    if(known.length<2||strict&&known.length!==cut)return null;
    const a=sum(known.map(p=>p[0])),b=sum(known.map(p=>p[1]));return b>0&&a>=0?a/b:null;
  }
  function direct(selection:readonly string[],month:number,strict=true):{sales:number|null;cost:number|null} {
    const factor=growth(selection,8,strict),v=aggregate(prior,month,selection,'sales'),c=aggregate(prior,month,selection,'cost');
    const sales=factor===null||v===null||v<0?null:v*factor;
    return {sales,cost:sales===null||v===null||v<=0||c===null||c<0?null:sales*c/v};
  }
  const stableCache=new Map<string,boolean>();
  function stable(key:string):boolean {
    if(stableCache.has(key))return stableCache.get(key)!;
    const leaf=leaves.get(key)!;
    // This policy excludes SANDALIA explicitly, never remaps it to another source label.
    let ready=active&&leaf.type!=='SANDALIA'&&growth([key],8,true)!==null
      &&futureMonths.every(m=>{const p=direct([key],m);return p.sales!==null&&p.cost!==null;});
    if(ready){
      const parents=[keys.filter(k=>k!==key&&leaves.get(k)!.gender===leaf.gender),keys.filter(k=>k!==key)];
      const errors=[0,0,0];let folds=0;
      for(let month=3;month<=8;month++){
        const actual=point(2026,month,key,'sales'),base=point(prior,month,key,'sales');
        const factors=[[key],...parents].map(selection=>growth(selection,month-1));
        if(actual===null||actual<0||base===null||base<0||factors.some(f=>f===null))continue;
        folds++;factors.forEach((f,i)=>{errors[i]+=Math.abs(base*f!-actual);});
      }
      // Same previously evaluated rule, using only dates <= August; no arbitrary growth cap.
      ready=folds>=2&&(errors[0]<=errors[1]||errors[0]<=errors[2]);
    }
    stableCache.set(key,ready);return ready;
  }
  const stableKeys=active?keys.filter(stable):[];
  const scopeKeys=(scope:GtcHistoryFilters)=>keys.filter(k=>{
    const l=leaves.get(k)!;return (scope.gender===GTC_ALL||gtcValue(l.gender)===scope.gender)
      &&(scope.type===GTC_ALL||gtcValue(l.type)===scope.type);
  });
  function estimate(scope:GtcHistoryFilters,month:number,metric:Metric):TbxCommercialEstimate|null {
    if(!active||scope.year!==2026||scope.brand!==bundle.context.brand||scope.className!==bundle.context.className
      ||scope.collection!==GTC_ALL||month<8||month>12||month===8&&metric==='sales')return null;
    const selected=scopeKeys(scope),type=scope.type!==GTC_ALL;
    if(!selected.length||type&&selected.some(k=>!stableKeys.includes(k)))return null;
    let value:number|null;
    if(month===8){
      const actual=aggregate(2026,8,selected,'sales'),v=aggregate(prior,8,selected,'sales'),c=aggregate(prior,8,selected,'cost');
      value=actual===null||actual<0||v===null||v<=0||c===null||c<0?null:actual*c/v;
    }else{
      const p=type?selected.map(k=>direct([k],month)): [direct(selected,month)];
      value=p.some(r=>r[metric]===null)?null:sum(p.map(r=>r[metric]!));
    }
    if(value===null||!Number.isFinite(value))return null;
    const method=month===8?'ratio-2025':type?'A':'C';
    const reason=month===8?'Costo estimado = venta observada agosto 2026 × costo/venta agosto 2025 del mismo contexto. El costo original nulo se conserva.'
      :type?'A: estacionalidad mensual 2025 × evolución propia enero–agosto de un Tipo estable; costo con su ratio mensual 2025.'
      :scope.gender===GTC_ALL?'C: control general directo de Marca/Clase; ratio acumulado enero–agosto × estacionalidad mensual 2025.'
      :'C: referencia directa e independiente de Género; no se fuerza su suma al control de Marca/Clase.';
    return {value,method,referenceYear:prior,trainingMonths:month===8?[]:[1,2,3,4,5,6,7,8],reason:reason+' '+TBX_COMMERCIAL_ESTIMATE_NOTICE+' Revisión '+bundle.tables.commercial.revision};
  }
  let held:TbxCommercialReconciliation|undefined;
  function reconciliation():TbxCommercialReconciliation {
    if(held)return held;
    const genders=[...new Set([...leaves.values()].map(l=>l.gender))];
    const genres:TbxGenreCommercialBalance[]=[];
    const balance=(selection:readonly string[],month:number):TbxCommercialBalance=>{
      const control=direct(selection,month),assigned=stableKeys.filter(k=>selection.includes(k));
      const stableSales=sum(assigned.map(k=>direct([k],month).sales!)),stableCost=sum(assigned.map(k=>direct([k],month).cost!));
      return {month,controlSales:control.sales,controlCost:control.cost,stableSales,stableCost,
        pendingSales:difference(control.sales,stableSales),pendingCost:difference(control.cost,stableCost)};
    };
    const months=active?futureMonths.map(month=>{
      const rows=genders.map(gender=>{const selected=keys.filter(k=>leaves.get(k)!.gender===gender);
        return {...balance(selected,month),gender,stableTypes:stableKeys.filter(k=>selected.includes(k)).length};});
      genres.push(...rows);
      const known=rows.filter(r=>r.controlSales!==null&&r.controlCost!==null);
      const genreSales=known.length?sum(known.map(r=>r.controlSales!)):null,genreCost=known.length?sum(known.map(r=>r.controlCost!)):null;
      const general=balance(keys,month);
      return {...general,genreSales,genreCost,classMinusGenresSales:genreSales===null?null:difference(general.controlSales,genreSales),
        classMinusGenresCost:genreCost===null?null:difference(general.controlCost,genreCost)};
    }):[];
    held={active,months,genres,stableTypes:stableKeys.map(k=>({gender:leaves.get(k)!.gender,type:leaves.get(k)!.type})),
      pendingTypes:keys.filter(k=>!stableKeys.includes(k)).map(k=>({gender:leaves.get(k)!.gender,type:leaves.get(k)!.type})),sourceKey:bundle.sourceKey};
    return held;
  }
  /** Extends only the approved, effective 2026 commercial base; no source files or budget allocation. */
  function horizon(scope:GtcHistoryFilters,base:readonly TbxCommercialBaseMonth[]):TbxCommercialHorizon {
    const selected=scopeKeys(scope);
    const contextReady=active&&scope.year===2026&&scope.brand===bundle.context.brand&&scope.className===bundle.context.className
      &&scope.collection===GTC_ALL&&selected.length>0&&(scope.type===GTC_ALL||selected.every(k=>stableKeys.includes(k)));
    const calendarValid=base.length===12&&base.every(p=>Number.isInteger(p.month)&&p.month>=1&&p.month<=12);
    const calendar=Array.from({length:12},(_,i)=>{const points=base.filter(p=>p.month===i+1);return points.length===1?points[0]:null;});
    const references=Array.from({length:12},(_,i)=>aggregate(prior,i+1,selected,'sales'));
    const referenceSales2025=contextReady&&references.every(v=>v!==null)?sum(references as number[]):null;
    const closingSales2026=contextReady&&calendarValid&&calendar.every(p=>p&&p.salesCompatible&&p.sales!==null&&Number.isFinite(p.sales)&&p.sales>=0)
      ?sum(calendar.map(p=>p!.sales!)):null;
    const candidate=referenceSales2025!==null&&referenceSales2025>0&&closingSales2026!==null&&closingSales2026>0?closingSales2026/referenceSales2025:null;
    const growthFactor=candidate!==null&&Number.isFinite(candidate)&&candidate>0?candidate:null;
    const why=!contextReady?'Contexto o Tipo sin una referencia estable compatible; SANDALIA y Tipos pendientes no se proyectan.'
      :closingSales2026===null?'Cierre comercial 2026 incompleto o incompatible: no se calcula un factor con meses omitidos.'
      :growthFactor===null?'Referencia anual 2025 o cierre 2026 ausente, no positivo o inválido.':'Continuidad de la evolución 2026; supuesto provisional, no una observación ni validación predictiva de 2027.';
    const provenance=TBX_AUXILIARY_2027_NOTICE+' '+why+' Venta anual 2025: '+(referenceSales2025??'Pendiente')
      +' MM CLP; cierre estimado 2026: '+(closingSales2026??'Pendiente')+' MM CLP; factor: '+(growthFactor??'Pendiente')
      +'. Paquete '+bundle.sourceKey+'; fuente '+bundle.tables.commercial.table+'; revisión '+bundle.tables.commercial.revision+'.';
    const months:TbxAuxiliaryCommercialMonth[]=calendar.map((p,i)=>{
      const rawSales=growthFactor!==null&&p?.salesCompatible&&p.sales!==null&&Number.isFinite(p.sales)&&p.sales>=0?p.sales*growthFactor:null;
      const sales=rawSales!==null&&Number.isFinite(rawSales)?rawSales:null;
      const rawCost=sales!==null&&p&&p.sales!==null&&p.sales>0&&p.costCompatible&&p.cost!==null&&Number.isFinite(p.cost)&&p.cost>=0?sales*p.cost/p.sales:null;
      const cost=rawCost!==null&&Number.isFinite(rawCost)&&rawCost>=0?rawCost:null;
      const margin=sales!==null&&sales>0&&cost!==null?historyMargin(sales,cost):null;
      return {year:2027,month:i+1,sales,cost,margin,baseSales:p?.sales??null,baseCost:p?.cost??null,
        baseSalesBasis:p?.salesBasis??'pending',baseCostBasis:p?.costBasis??'pending',
        reason:provenance+' Base '+(i+1)+'/2026: venta '+(p?.sales??'Pendiente')+' ('+(p?.salesBasis??'pending')+'); costo '
          +(p?.cost??'Pendiente')+' ('+(p?.costBasis??'pending')+'). '+(cost===null?'Costo futuro pendiente; no se rellena con cero.':'Costo futuro estimado, sin redondeo de presentación.')};
    });
    return {year:2027,policy:'tbx-commercial-continuity-2027-v1',scope:{...scope},sourceKey:bundle.sourceKey,
      revision:JSON.stringify(['tbx-commercial-continuity-2027-v1',bundle.sourceKey,scope]),referenceSales2025,closingSales2026,growthFactor,
      state:months.every(m=>m.sales!==null&&m.cost!==null)?'available':months.some(m=>m.sales!==null||m.cost!==null)?'partial':'pending',months,provenance};
  }
  return {active,estimate,reconciliation,horizon};
}
