import { GTC_ALL,gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { calculateAnnual,calculateSemester } from './semester-totals';
import { periodValueCell } from './planning-period-cell';
import { presentIntermediateInventoryNeeds } from './intermediate-planning-needs';
import { presentIntermediateSalesComparison } from './intermediate-sales-comparison';
import type { MonthlyGridRow,MonthlyValueCell } from './monthly-planning-grid';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { IntermediateIndicator,IntermediateScopePresentation } from './intermediate-planning-adapter';
import type { PlanningTbxBundle,TbxRawRow,TbxRead } from './planning-tbx-model';
export const TBX_UNIT_NOTICE='Importes en unidad original sin confirmar; no se convierten a MM CLP. Las cifras históricas no certifican cierre financiero.';
const finite=(v:unknown):number|null=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
const name=(v:unknown):string|null=>v===null||v===undefined?null:String(v);
export function tbxCatalog(bundle:PlanningTbxBundle):GtcCatalog {
  const rows=new Map<string,GtcCatalog['combinations'][number]>();
  for(const table of Object.values(bundle.tables))for(const r of table.rows){if(Number(r.ANO)!==bundle.context.year)continue;
    const dimensions={brand:bundle.context.brand,className:bundle.context.className,gender:name(r.GENERO_NAME),type:name(r.TIPO_NAME),collection:name(r.COLECCION_NAME),years:[bundle.context.year]};
    rows.set(JSON.stringify([r.GENERO_ID,dimensions.gender,dimensions.type,dimensions.collection]),dimensions);
  }
  return {source:'bigquery',table:Object.values(bundle.tables).map(t=>t.table).join(' · '),brand:bundle.context.brand,
    combinations:[...rows.values()],years:[bundle.context.year],sourceModifiedAt:bundle.sourceKey,snapshotTime:bundle.fetchedAt,fetchedAt:bundle.fetchedAt,expiresAt:bundle.expiresAt,
    estimatedBytes:bundle.stats.reduce((s,r)=>s+r.estimatedBytes,0),processedBytes:bundle.stats.reduce((s,r)=>s+r.processedBytes,0),billedBytes:bundle.stats.reduce((s,r)=>s+r.billedBytes,0)};
}
function matches(row:TbxRawRow,scope:GtcHistoryFilters){return Number(row.ANO)===scope.year&&(['gender','type','collection'] as const).every(k=>scope[k]===GTC_ALL||scope[k]===gtcValue(name(row[{gender:'GENERO_NAME',type:'TIPO_NAME',collection:'COLECCION_NAME'}[k]])));}
const definitions=[['sales','Venta neta candidata','money'],['margin','Margen comercial (%)','margin'],['variation','Variación vs. referencia (%)','percent'],
  ['opening','Stock inicial','money'],['receipts','Ingresos de mercadería','money'],['adjustments','Ajustes','money'],['cost','Salidas a costo','money'],['closing','Stock final','money'],
  ['financial-days','Días Financieros','days'],['coverage-days','Días Cobertura','days'],['gmroi','GMROI','ratio'],['stock-target','Stock objetivo','money'],['gap','Brecha','money']] as const;
const reason=(id:string)=>['opening','closing'].includes(id)?'Pendiente: confirmar cierre mensual, valorización, unidad y aditividad del stock. No se suman fotografías.'
  :id==='adjustments'?'Ajustes observados completos no identificados; no se calcula un residuo como movimiento.'
  :id==='margin'?'Margen pendiente de confirmar unidad, signo y universo compatible de ventas y costos.'
  :'Indicador pendiente de insumos financieros compatibles. No se genera proyección TBX ni se utilizan valores del Modelo actual.';
/** Read-only presentation of original units. This is not a financial source for the scenario engine. */
export function createTbxPresentation(bundle:PlanningTbxBundle,clock=Date.now){
  const catalog=tbxCatalog(bundle),cache=new Map<string,IntermediateScopePresentation>();
  function pending(id:string):MonthlyValueCell{return {kind:'value',value:null,unit:definitions.find(d=>d[0]===id)?.[2]??'money',
    provenance:reason(id)+' Fuente: Modelo TBX · '+bundle.sourceKey,tooltipExplanation:reason(id),availability:'not-connected',focusable:true};}
  function flow(scope:GtcHistoryFilters,id:'sales'|'cost'|'receipts',month:number,channel?:string|null):MonthlyValueCell {
    const source:TbxRead=id==='receipts'?'receipts':'commercial',t=bundle.tables[source],rows=t.rows.filter(r=>matches(r,scope)&&Number(r.MES)===month&&(channel===undefined||name(r.CANAL_NAME)===channel));
    const field=id==='sales'?'sales_original_unit':id==='cost'?'cost_original_unit':'receipts_original_unit',known=id==='sales'?'known_sales_rows':'known_cost_rows';
    const available=rows.map(r=>finite(r[field])).filter((v):v is number=>v!==null),totalRows=rows.reduce((s,r)=>s+(finite(r.source_rows)??0),0),knownRows=rows.reduce((s,r)=>s+(finite(r[known])??0),0);
    const raw=available.length?available.reduce((s,v)=>s+v,0):null,partial=knownRows<totalRows;
    const warning=TBX_UNIT_NOTICE+(source==='receipts'&&scope.year===2026&&[7,8].includes(month)?' Recepción julio/agosto: diferencia de escala previa pendiente de negocio.':'')+(partial?' Existen registros nulos; se muestra únicamente el subtotal conocido.':'');
    return {kind:'value',value:raw,unit:'money',valueUnitLabel:'unidad monetaria original (sin confirmar)',provenance:(rows.length===0?'Sin registros en el contexto seleccionado. ':'')+t.table+' · Revisión '+t.revision+' · '+knownRows+'/'+totalRows+' registros con importe conocido. '+warning,
      availability:rows.length===0?'no-records':raw===null?'not-connected':partial?'partial':'provisional',status:raw!==null&&partial?'Parcial':undefined,
      tooltipExplanation:warning,emptyLabel:rows.length===0?'Sin dato':raw===null?'Nulo':undefined,focusable:true};
  }
  function read(scope:GtcHistoryFilters):IntermediateScopePresentation {
    if(scope.brand!==bundle.context.brand||scope.className!==bundle.context.className||scope.year!==bundle.context.year)throw Error('Lectura TBX de otro contexto.');
    if(Date.parse(bundle.expiresAt)<=clock())throw Error('Paquete TBX vencido; revalida sus fuentes.');
    const key=JSON.stringify(scope),held=cache.get(key);if(held)return held;
    const channels=[...new Set(bundle.tables.commercial.rows.filter(r=>matches(r,scope)).map(r=>name(r.CANAL_NAME)))];
    const rows:MonthlyGridRow[]=definitions.map(([id,label,unit])=>{
      const isFlow=id==='sales'||id==='cost'||id==='receipts';
      const cells=Array.from({length:12},(_,i)=>isFlow?flow(scope,id,i+1):pending(id));
      const values=cells.map((c,i)=>({month:i+1,value:c.value}));
      const semester=isFlow?{rule:'sum' as const,values}:undefined;
      const periods=Object.fromEntries(([1,2,'year'] as const).map(period=>{
        const result=semester?(period==='year'?calculateAnnual(semester):calculateSemester(semester,period)):null;
        const subset=cells.filter((_,i)=>period==='year'||(i<6?1:2)===period),partial=subset.some(c=>c.availability==='partial');
        return [period,{kind:'value' as const,value:result?.value??null,unit,valueUnitLabel:isFlow?'unidad monetaria original (sin confirmar)':undefined,availability:result?.value===null||!result?'not-connected' as const:partial?'partial' as const:'provisional' as const,
          provenance:(result?.description??reason(id))+' '+TBX_UNIT_NOTICE,tooltipExplanation:(result?.description??reason(id))+' '+TBX_UNIT_NOTICE,status:result?.value!==null&&partial?'Parcial':undefined}];
      }));
      const breakdown=id==='sales'||id==='cost'?channels.map((channel,i)=>({id:id+'-channel-'+i,label:channel??'Canal no atribuido',note:'Canal original; equivalencia con Negocio pendiente.',
        cells:Array.from({length:12},(_,m)=>flow(scope,id,m+1,channel)),description:'CANAL_NAME original. No se remapea como Negocio.'})):undefined;
      return {id,label,kind:'calculated',unit:isFlow?'Unidad original':unit==='money'?'Pendiente de validación':unit==='days'?'Días':unit==='ratio'?'Índice':'%',
        groupStart:id==='sales'?'commercial':id==='opening'?'inventory':undefined,cells,semester,periodCells:periods,breakdown,breakdownNote:breakdown?'Canales originales; no se presume equivalencia con los Negocios del Modelo actual.':undefined};
    });
    const result:IntermediateScopePresentation={scope:{...scope},rows,
      indicator(id,period):IntermediateIndicator|null{
        const row=rows.find(r=>r.id===id);if(!row)return null;
        const raw=period.kind==='month'?row.cells[period.month-1]:row.periodCells?.[period.period]??periodValueCell(row.semester,period.period);
        const cell:MonthlyValueCell={...(raw as MonthlyValueCell),value:null,status:'Validación pendiente',availability:'not-connected',warning:TBX_UNIT_NOTICE,provenance:(raw as MonthlyValueCell).provenance+' No es un importe financiero normalizado.'};
        return {id,value:null,unit:cell.unit??'money',period,availability:cell.availability,provenance:cell.provenance,warning:cell.warning,status:cell.status,
          partial:true,provisional:true,universe:{basis:'financial',selectedIds:[],includedIds:[],membersByMonth:[]},pendingReason:{state:cell.availability,provenance:cell.provenance,warning:cell.warning},cell};
      },
      inventoryNeeds(period){return presentIntermediateInventoryNeeds(null,null,scope,period,[]);},
      salesComparison(period){return presentIntermediateSalesComparison({scope,period,visible:result.indicator('sales',period),percentage:result.indicator('variation',period),comparison:null,referenceSource:null,revision:bundle.sourceKey});},
    };cache.set(key,result);return result;
  }
  return {catalog,read,types(gender:string){return [...new Set(catalog.combinations.filter(r=>gtcValue(r.gender)===gender).map(r=>gtcValue(r.type)))].map(type=>read({...bundle.context,collection:GTC_ALL,gender,type}));}};
}
