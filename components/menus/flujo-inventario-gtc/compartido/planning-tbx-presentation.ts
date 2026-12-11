import type { TbxFutureScopeOverride } from './planning-tbx-replenishment';
import { projectTbxInventory, TBX_INVENTORY_PROJECTION_NOTICE } from './planning-tbx-inventory';
import type { TbxInventoryProjection, TbxInventoryTargetDays } from './planning-tbx-inventory';
import type { FutureInventoryCost } from './future-inventory-target';
import { calculatePlanningCoverageDays, PLANNING_COVERAGE_DAYS_FORMULA } from '../../flujo-inventario/compartido/planning-coverage-days';
import { createTbxCommercialPlan } from './planning-tbx-commercial';
import type { TbxCommercialEstimate, TbxCommercialHorizon } from './planning-tbx-commercial';
import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { variationFromSales } from './planning-model';
import { tbxHasCommercialReference } from './planning-tbx-model';
import type { CommercialReferenceEvaluation, IntermediateVariationPoint } from './intermediate-sales-variation';
import { historyMargin } from './gtc-history-model';
import { calculateHistoricalFinancialDays } from './historical-days';
import { calculateCommercialGmroi, COMMERCIAL_GMROI_FORMULA } from './intermediate-commercial-gmroi';
import { inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import type { IntermediateInventoryNeeds, InventoryNeedAmount } from './intermediate-planning-needs';
import { presentIntermediateSalesComparison } from './intermediate-sales-comparison';
import { normalizeTbxMoney, sumTbxMoney, tbxMoneyExplanation, TBX_UNIT_NOTICE, TBX_SCALE_NOTICE } from './planning-tbx-money';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { IntermediateIndicator, IntermediateScopePresentation } from './intermediate-planning-adapter';
import type { PlanningTbxBundle, TbxRawRow, TbxMoneyMetric, TbxNormalizedMoney } from './planning-tbx-model';
import type { PlanningPeriod } from './semester-totals';
export { TBX_UNIT_NOTICE } from './planning-tbx-money';
export const TBX_STOCK_NOTICE = 'Stocks candidatos bajo hipótesis de cierre mensual, aditividad y CLP; valorización y universo sin confirmar. Posible superposición entre TODAS LAS BODEGAS y CD DEVOLUCION (centro 0). No son cierres financieros certificados. Históricos candidatos y proyección C condicionada; Cobertura requiere doce costos posteriores compatibles. No habilita edición.';

export const TBX_RESIDUE_NOTICE = 'Ajuste calculado (residuo) = Stock final − Stock inicial − Ingresos + Salidas a costo. Es un residuo matemático condicionado, no un movimiento ni un ajuste observado. Hereda las hipótesis de cierre, aditividad, CLP y universo. No habilita indicadores, proyección ni edición.';

export const TBX_FINANCIAL_DAYS_NOTICE = 'DF condicionado = Stock final / (Costo acumulado desde enero / (30 × mes)). Utiliza stock directo o proyectado y costos observados o estimados TBX identificados, bajo hipótesis de cierre, aditividad, CLP y universo. No requiere ingresos ni ajustes completos; no habilita Días Cobertura, proyección ni edición.';

export const TBX_COMMERCIAL_GMROI_NOTICE = 'GMROI comercial condicionado = Margen comercial monetario acumulado anualizado / Promedio de stocks finales desde enero al mes. Ventas, costos y stocks TBX observados o proyectados identificados, bajo hipótesis monetarias, de cierre, aditividad y universo. No promedia GMROI mensuales ni requiere ingresos o ajustes completos; no habilita Cobertura, proyección ni edición.';
export const TBX_COVERAGE_DAYS_NOTICE = 'Días Cobertura estimados y condicionados = stock final directo o proyectado condicionado / (costos de los doce meses siguientes / 360), excluyendo el mes del cierre. Costos TBX históricos y estimados 2026 más horizonte propio 2027; sin Toolbox ni distribuciones. Enero–agosto directo; septiembre–diciembre solo con trayectoria C compatible; hereda las hipótesis de cierre, aditividad, valorización, universo y CLP. H1 usa junio; H2 y anual requieren diciembre.';
export const TBX_ACCOUNTING_GMROI_NOTICE = 'GMROI contable pendiente en Marca/Clase: estas tres tablas TBX no contienen margen contable. No se sustituye por GMROI comercial.';

export interface TbxFinancialCell extends MonthlyValueCell {
  futureBudget?: {basis:string;partial:boolean;reason:string};
  indicatorBasis?: {kind:'historical'|'mixed'|'projected';estimatedMonths:readonly number[];projectedStockMonths:readonly number[]};
  inventoryProjection?: {kind:string;targetDays:TbxInventoryTargetDays;months:readonly number[];reason:string};
  monetary?: TbxNormalizedMoney;
  commercialEstimate?: TbxCommercialEstimate;
  variationBasis?: {referenceYear:number;currentSales:number|null;referenceSales:number|null;validated:boolean;referenceState:CommercialReferenceEvaluation;reason:string};
  financialCompatible?: boolean;
  calculation?: {kind:'tbx-residue';originalUnitResult:string;normalizedExact:string;months:readonly number[]};
  commercialGmroiBasis?: {month:number;cumulativeMargin:number|null;annualizedMargin:number|null;averageStock:number|null;missingMargin:readonly number[];missingStock:readonly number[]};
  coverageDaysBasis?: {month:number;futureCost:number|null;dailyCost:number|null;stock:number|null;growthFactor:number|null;horizonRevision:string;missingMonths:readonly string[];window:readonly {year:number;month:number;cost:number|null;basis:'observed'|'estimated'|'pending'}[]};
  financialDaysBasis?: {month:number;commercialDays:number;cumulativeCostExact:string|null;missingCostMonths:readonly number[]};
}
const finite = (v: unknown): number | null => v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null;
const name = (v: unknown): string | null => v === null || v === undefined ? null : String(v);
const shortMonths = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
export function tbxCatalog(bundle: PlanningTbxBundle): GtcCatalog {
  const rows = new Map<string, GtcCatalog['combinations'][number]>();
  for (const table of Object.values(bundle.tables)) for (const r of table.rows) {
    if (Number(r.ANO) !== bundle.context.year) continue;
    const dimensions = { brand: bundle.context.brand, className: bundle.context.className, gender: name(r.GENERO_NAME),
      type: name(r.TIPO_NAME), collection: name(r.COLECCION_NAME), years: [bundle.context.year] };
    rows.set(JSON.stringify([r.GENERO_ID, dimensions.gender, dimensions.type, dimensions.collection]), dimensions);
  }
  return { source: 'bigquery', table: Object.values(bundle.tables).map(t => t.table).join(' ? '), brand: bundle.context.brand,
    combinations: [...rows.values()], years: [bundle.context.year], sourceModifiedAt: bundle.sourceKey,
    snapshotTime: bundle.fetchedAt, fetchedAt: bundle.fetchedAt, expiresAt: bundle.expiresAt,
    estimatedBytes: bundle.stats.reduce((s,r) => s+r.estimatedBytes,0), processedBytes: bundle.stats.reduce((s,r) => s+r.processedBytes,0),
    billedBytes: bundle.stats.reduce((s,r) => s+r.billedBytes,0) };
}
function matches(row: TbxRawRow, scope: GtcHistoryFilters) {
  return Number(row.ANO) === scope.year && (['gender','type','collection'] as const).every(k =>
    scope[k] === GTC_ALL || scope[k] === gtcValue(name(row[{gender:'GENERO_NAME',type:'TIPO_NAME',collection:'COLECCION_NAME'}[k]])));
}
const definitions = [
  ['sales','Venta neta candidata','money'], ['variation','Variación vs. referencia','percent'], ['margin','Margen comercial (%)','margin'],
  ['accounting-margin','Margen contable (%)','margin'], ['opening','Stock inicial','money'], ['receipts','Ingresos','money'],
  ['adjustments','Ajuste calculado (residuo)','money'], ['cost','Salidas a costo','money'], ['closing','Stock final','money'],
  ['financial-days','Días Financieros','days'], ['coverage-days','Días Cobertura','days'], ['gmroi','GMROI','ratio'],
  ['stock-target','Stock objetivo','money'], ['gap','Brecha','money'],
] as const;
const reason = (id: string) => ['opening','closing'].includes(id)
  ? 'Pendiente: confirmar cierre mensual, valorización, unidad, universo y aditividad del stock. No se suman fotografías.'
  : id === 'adjustments' ? 'Ajustes observados completos no identificados; no se presenta un residuo como movimiento.'
  : id === 'accounting-margin' ? 'No hay importe contable en estas tres tablas. El margen comercial no lo sustituye.'
  : id === 'variation' ? 'No hay referencia histórica comparable en el contrato anual TBX cargado; no se usan diagnósticos ni referencias del Modelo actual.'
  : 'Indicador pendiente de insumos financieros compatibles. Sin proyección TBX ni relleno con Modelo actual.';

/** A single read-only, conditional financial presentation shared by grid, summaries and charts.
 * It does not create a scenario, stock trajectory, source reader or financial formula.
 */
export function createTbxPresentation(bundle: PlanningTbxBundle, clock = Date.now, validity = () => ({expiresAt:bundle.expiresAt}), future?: (scope:GtcHistoryFilters,targetDays:TbxInventoryTargetDays)=>TbxFutureScopeOverride|null) {
  const catalog = tbxCatalog(bundle), cache = new Map<string, IntermediateScopePresentation>();
  const auxiliaryHorizons = new Map<string,TbxCommercialHorizon>();
  const inventoryProjections = new Map<string,TbxInventoryProjection>();
  const amounts = new WeakMap<TbxRawRow, Partial<Record<TbxMoneyMetric,TbxNormalizedMoney>>>();
  const stockAmounts = new WeakMap<TbxRawRow,TbxNormalizedMoney>();
  const stockKeys = new WeakMap<TbxRawRow,string>();
  for (const key of ['commercial','receipts'] as const) for (const row of bundle.tables[key].rows) {
    const values: Partial<Record<TbxMoneyMetric,TbxNormalizedMoney>> = {};
    for (const metric of (key === 'receipts' ? ['receipts'] : ['sales','cost']) as TbxMoneyMetric[]) {
      const field = metric === 'sales' ? 'sales_original_unit' : metric === 'cost' ? 'cost_original_unit' : 'receipts_original_unit';
      values[metric] = normalizeTbxMoney(row[field], bundle.tables[key].table+' ? Revisión '+bundle.tables[key].revision,
        'unknown', metric === 'receipts' && Number(row.ANO) === 2026 && [7,8].includes(Number(row.MES)));
    }
    amounts.set(row, values);
  }
  const commercialPlan = createTbxCommercialPlan(bundle,(row,metric)=>amounts.get(row)![metric]!);
  const commercialReady = (cell:TbxFinancialCell) => cell.financialCompatible === true || !!cell.commercialEstimate;
  const observedMoneyReady=(cell:TbxFinancialCell)=>cell.financialCompatible===true&&!!cell.monetary
    &&cell.monetary.financialCompatible&&['conditional-clp','declared-clp'].includes(cell.monetary.validation)
    &&cell.value!=null&&Number.isFinite(cell.value);
  const effectiveMoneyReady=(cell:TbxFinancialCell)=>observedMoneyReady(cell)
    ||!!cell.commercialEstimate&&cell.commercialEstimate.value===cell.value&&cell.value!=null&&Number.isFinite(cell.value)&&cell.availability==='provisional';
  // Keep exact original aggregation for observations; estimates retain their existing FLOAT64 precision.
  function effectiveMoneySum(cells:readonly TbxFinancialCell[]) {
    if (!cells.length||cells.some(c=>!effectiveMoneyReady(c))) return {value:null,normalizedExact:null};
    const observed=cells.filter(c=>!c.commercialEstimate),estimated=cells.filter(c=>c.commercialEstimate);
    const direct=sumTbxMoney(observed.map(c=>c.monetary!),bundle.tables.commercial.table+' · Importes originales sin redondeo');
    if (!estimated.length) return {value:direct.value,normalizedExact:direct.normalizedExact};
    const value=(direct.value??0)+estimated.reduce((n,c)=>n+c.value!,0);
    return Number.isFinite(value)?{value,normalizedExact:String(value)}:{value:null,normalizedExact:null};
  }
  function indicatorBasis(estimatedMonths:readonly number[],projectedStockMonths:readonly number[]=[],allCurrentEstimated=false):NonNullable<TbxFinancialCell['indicatorBasis']> {
    return {kind:projectedStockMonths.length||allCurrentEstimated?'projected':estimatedMonths.length?'mixed':'historical',estimatedMonths,projectedStockMonths};
  }
  const indicatorStatus=(basis:NonNullable<TbxFinancialCell['indicatorBasis']>)=>basis.kind==='projected'?'Proy. · Cond.':basis.kind==='mixed'?'Mixto · Cond.':'Cond.';
  const basisExplanation=(basis:NonNullable<TbxFinancialCell['indicatorBasis']>)=>'Base '+(basis.kind==='historical'?'histórica observada':basis.kind==='mixed'?'mixta observada y estimada':'proyectada con insumos históricos y estimados')
    +'. Meses comerciales estimados: '+(basis.estimatedMonths.join(', ')||'ninguno')+'; cierres proyectados: '+(basis.projectedStockMonths.join(', ')||'ninguno')+'. No son observaciones históricas nuevas. ';
  function estimatedFlow(scope:GtcHistoryFilters,metric:'sales'|'cost',month:number,original:TbxFinancialCell):TbxFinancialCell {
    // Never replace a known/partial observation. Future source records are not treated as forecast blanks.
    if(original.value !== null || month > 8 && original.availability !== 'no-records')return original;
    const estimate=commercialPlan.estimate(scope,month,metric);if(!estimate)return original;
    const explanation=estimate.reason+' Original conservado: '+(original.monetary?.originalAmount??original.emptyLabel??'Sin dato')+'. '+original.provenance;
    return {...original,value:estimate.value,availability:'provisional',financialCompatible:false,showStatus:true,status:'Est.',
      provenance:explanation,tooltipExplanation:explanation,negative:estimate.value<0,
      commercialEstimate:{...estimate,originalValue:original.value??null,originalState:original.availability}};
  }
  function estimatedPeriod(id:string,cells:TbxFinancialCell[],period:PlanningPeriod,sales:TbxFinancialCell[],costs:TbxFinancialCell[]):TbxFinancialCell|null {
    if(!['sales','cost','margin'].includes(id))return null;
    const expectedMonths=Array.from({length:period==='year'?12:6},(_,i)=>i+(period===2?7:1));
    if(!expectedMonths.some(m=>cells[m-1].commercialEstimate || id==='margin'&&(sales[m-1].commercialEstimate||costs[m-1].commercialEstimate)))return null;
    const months=expectedMonths.filter(m=>id==='margin'?commercialReady(sales[m-1])&&commercialReady(costs[m-1]):commercialReady(cells[m-1]));
    const total=(series:TbxFinancialCell[])=>{
      const observed=months.filter(m=>!series[m-1].commercialEstimate);
      const original=observed.length?sumTbxMoney(observed.map(m=>series[m-1].monetary!),bundle.sourceKey).value??0:0;
      return original+months.filter(m=>series[m-1].commercialEstimate).reduce((sum,m)=>sum+series[m-1].value!,0);
    };
    const value=!months.length?null:id==='margin'?total(sales)>0?historyMargin(total(sales),total(costs)):null:total(cells);
    const estimatedMonths=months.filter(m=>!!cells[m-1].commercialEstimate),observedMonths=months.filter(m=>!cells[m-1].commercialEstimate);
    const complete=months.length===expectedMonths.length;
    const explanation='Acumulado comercial '+(complete?'de cierre estimado':'parcial estimado')+'. Meses observados: '+(observedMonths.join(', ')||'ninguno')
      +'; meses con estimación: '+(estimatedMonths.join(', ')||'ninguno')+'. No es un total histórico observado ni un escenario conciliado. '
      +(id==='margin'?'Margen sobre sumas de ventas y costos de los mismos meses; no promedio de porcentajes. ':'')
      +'Sin distribución a Tipos, Canal o Colección. '+TBX_UNIT_NOTICE;
    return {kind:'value',context:'segment',value,unit:id==='margin'?'margin':'money',financialCompatible:false,focusable:true,showStatus:true,
      availability:value===null?'not-connected':complete?'provisional':'partial',emptyLabel:'Pend.',status:value===null?undefined:(complete?'Est. ':'Parcial est. ')+months.length+'/'+expectedMonths.length,
      coverage:{months,expectedMonths,state:value===null?'missing':complete?'complete':'partial'},provenance:explanation,tooltipExplanation:explanation,
      commercialEstimate:value===null?undefined:{method:'period',value,reason:explanation,referenceYear:bundle.context.year-1,trainingMonths:[]}};
  }
  function pending(id: string): TbxFinancialCell {
    return { kind: 'value', context: 'segment', value: null, unit: definitions.find(d => d[0] === id)?.[2] ?? 'money',
      emptyLabel: 'Pend.', provenance: reason(id)+' Fuente: Modelo TBX ? '+bundle.sourceKey,
      tooltipExplanation: reason(id), availability: 'not-connected', focusable: true, financialCompatible: false };
  }
  function flow(scope: GtcHistoryFilters, id: TbxMoneyMetric, month: number, channel?: string | null): TbxFinancialCell {
    const source = id === 'receipts' ? 'receipts' : 'commercial', t = bundle.tables[source];
    const rows = t.rows.filter(r => matches(r,scope) && Number(r.MES) === month && (channel === undefined || name(r.CANAL_NAME) === channel));
    const known = id === 'sales' ? 'known_sales_rows' : 'known_cost_rows';
    const totalRows = rows.reduce((s,r) => s+(finite(r.source_rows) ?? 0),0);
    const knownRows = rows.reduce((s,r) => s+(finite(r[known]) ?? 0),0);
    const partial = knownRows < totalRows;
    const original = rows.map(r => amounts.get(r)![id]!).filter(a => a.originalAmount !== null);
    const monetary = sumTbxMoney(original,t.table+' ? Revisión '+t.revision);
    const invalid = monetary.validation === 'invalid';
    const scale = monetary.validation === 'incompatible-scale';
    const explanation = knownRows+'/'+totalRows+' registros con importe conocido. '+tbxMoneyExplanation(monetary)
      + (partial ? ' Subtotal conocido; registros nulos excluyen este mes de cálculos agregados compatibles.' : '')
      + (!rows.length ? ' Sin registros; no equivale a cero.' : '');
    return { kind:'value', context:'segment', value:monetary.value, unit:'money', valueUnitLabel:'MM CLP ? hipótesis CLP',
      monetary, financialCompatible: monetary.financialCompatible && !partial && knownRows > 0,
      provenance: monetary.provenance+' ? '+explanation, tooltipExplanation:explanation, focusable:true,
      availability: !rows.length ? 'no-records' : invalid ? 'invalid' : monetary.value === null ? 'not-connected' : partial ? 'partial' : 'provisional',
      emptyLabel: !rows.length ? 'Sin dato' : invalid ? 'Inválido' : 'Nulo',
      showStatus:true, status: scale ? 'Escala' : partial && monetary.value !== null ? 'Parcial' : undefined, negative: monetary.value !== null && monetary.value < 0 };
  }
  /** Same-source, same-selection year comparison; never uses a reconstructed historical reference. */
  function salesVariation(current:readonly TbxFinancialCell[],reference:readonly TbxFinancialCell[],months:readonly number[]):TbxFinancialCell {
    const referenceYear=bundle.context.year-1,covered=tbxHasCommercialReference(bundle);
    const compatible=observedMoneyReady;
    const currentReady=(cell:TbxFinancialCell,month:number)=>compatible(cell)||month>=9&&effectiveMoneyReady(cell);
    const ready=months.filter(m=>currentReady(current[m-1],m)&&compatible(reference[m-1]));
    const complete=covered&&ready.length===months.length;
    const estimatedMonths=months.filter(m=>!!current[m-1].commercialEstimate);
    const basis=indicatorBasis(estimatedMonths,[],estimatedMonths.length===months.length);
    const a=complete?effectiveMoneySum(months.map(m=>current[m-1])):null;
    const b=complete?effectiveMoneySum(months.map(m=>reference[m-1])):null;
    const value=complete?variationFromSales(b!.value??undefined,a!.value):null;
    const referenceState:CommercialReferenceEvaluation=!covered?'not-evaluated':months.some(m=>reference[m-1].availability==='invalid')?'invalid'
      :months.some(m=>reference[m-1].availability==='no-records')?'absent':!complete?'incomplete':'available';
    const missing=months.filter(m=>!ready.includes(m)).map(m=>shortMonths[m-1]).join(', ');
    const why=!covered?'El paquete cargado no incluye la extracción comercial del año anterior; requiere una lectura autorizada independiente.'
      :!complete?'Ventas comparables ausentes, nulas, parciales o incompatibles en: '+missing+'. No se rellenan con cero.'
      :value===null?'Referencia acumulada no positiva o venta actual negativa: variación no calculable según la fórmula vigente.'
      :'Relación entre sumas de ventas compatibles de los mismos meses y filtros en ambos años; no promedio de porcentajes.';
    const explanation='Variación vs. referencia '+referenceYear+'. (Venta actual / Venta año anterior − 1) × 100. '
      +'Meses: '+months.map(m=>shortMonths[m-1]).join(', ')+' ('+ready.length+'/'+months.length+' pares compatibles). '
      +'Venta '+bundle.context.year+': '+(a?.normalizedExact??'Pendiente')+' MM CLP; referencia '+referenceYear+': '+(b?.normalizedExact??'Pendiente')+' MM CLP. '
      +why+' '+basisExplanation(basis)+TBX_UNIT_NOTICE+' No requiere costos, stock, ingresos ni ajustes. Sin reconstrucciones ni distribuciones históricas. '
      +bundle.tables.commercial.table+' · Revisión '+bundle.tables.commercial.revision+' · Paquete '+bundle.sourceKey;
    return {kind:'value',context:'segment',value,unit:'percent',valueUnitLabel:'%',financialCompatible:value!==null&&!estimatedMonths.length,
      availability:value!==null?'provisional':complete?'not-calculable':'not-connected',emptyLabel:'Pend.',focusable:true,
      coverage:{months:ready,expectedMonths:months,state:value!==null?'complete':complete?'not-calculable':ready.length?'partial':'missing'},
      showStatus:true,status:value!==null?indicatorStatus(basis):undefined,indicatorBasis:basis,negative:value!==null&&value<0,provenance:explanation,tooltipExplanation:explanation,
      variationBasis:{referenceYear,currentSales:a?.value??null,referenceSales:b?.value??null,validated:complete,referenceState,reason:why}};
  }
  /** Consolidate one published month only. The result is a display candidate, never a certified balance. */
  function stockClose(scope: GtcHistoryFilters, year: number, month: number): TbxFinancialCell {
    const source = bundle.tables.stock, period = year+'-'+String(month).padStart(2,'0');
    const rows = source.rows.filter(r => matches(r,{...scope,year}) && Number(r.MES) === month);
    const keys = new Set<string>(); let repeated = false;
    const monetaryRows = rows.map(row => {
      let key = stockKeys.get(row);
      if (key === undefined) {
        key = JSON.stringify(Object.keys(row).filter(k => !['STOCK_COST','STOCK_UNIT'].includes(k)).sort().map(k => [k,row[k]]));
        stockKeys.set(row,key);
      }
      if (keys.has(key)) repeated = true; keys.add(key);
      let amount = stockAmounts.get(row);
      if (!amount) { amount = normalizeTbxMoney(row.STOCK_COST,source.table+' · Revisión '+source.revision); stockAmounts.set(row,amount); }
      return amount;
    });
    const known = rows.filter(r => r.STOCK_COST !== null).length;
    const monetary = {...sumTbxMoney(monetaryRows,source.table+' · Revisión '+source.revision),financialCompatible:false};
    const usable = !!rows.length && !repeated && known === rows.length && monetary.value !== null;
    const explanation = 'Stock candidato del período '+period+'. '+known+'/'+rows.length+' registros con importe conocido. '
      + 'Cada registro se incluye una vez, conservando ubicaciones, Colección y signos. No se suman meses. '
      + (repeated ? 'Claves publicadas repetidas: consolidación bloqueada; originales conservados sin deduplicar. ' : '')
      + (known < rows.length ? 'Existen importes nulos: saldo completo no disponible. ' : '')
      + (!rows.length ? 'Sin registros; no equivale a cero. ' : '')
      + TBX_STOCK_NOTICE+' '+tbxMoneyExplanation(monetary);
    return {kind:'value',context:'segment',value:usable ? monetary.value : null,unit:'money',valueUnitLabel:'MM CLP · stock condicionado',
      monetary,financialCompatible:false,provenance:explanation,tooltipExplanation:explanation,focusable:true,showStatus:true,
      availability:!rows.length ? 'no-records' : repeated ? 'invalid' : !usable ? 'not-connected' : 'provisional',
      emptyLabel:!rows.length ? 'Sin dato' : repeated ? 'Revisar' : known < rows.length ? 'Nulo' : 'Inválido',
      status:usable ? 'Cond.' : undefined,negative:usable && monetary.value! < 0};
  }
  /** Exact arithmetic on original quanta; no source movement or current-model attribution is fabricated. */
  function residue(month: number, opening: TbxFinancialCell, receipts: TbxFinancialCell,
    cost: TbxFinancialCell, closing: TbxFinancialCell): TbxFinancialCell {
    const inputs: readonly [string,TbxFinancialCell][] = [['Stock final',closing],['Stock inicial',opening],['Ingresos',receipts],['Salidas a costo',cost]];
    const absent = inputs.filter(([,cell],i) => cell.value === null || cell.value === undefined || !Number.isFinite(cell.value)
      || !cell.monetary?.originalAmount || cell.monetary.normalizedUnit !== 'MMCLP'
      || !['conditional-clp','declared-clp'].includes(cell.monetary.validation)
      || (i < 2 ? cell.availability !== 'provisional' : cell.financialCompatible !== true));
    const details = inputs.map(([label,cell]) => label+': '+(cell.value === null || cell.value === undefined ? 'Pendiente' : cell.monetary?.normalizedExact)+' MM CLP'
      +(cell.monetary?.validation === 'incompatible-scale' ? ' (Escala incompatible)' : ''));
    const provenance = TBX_RESIDUE_NOTICE+' Período '+month+'/'+bundle.context.year+'. '+details.join('; ')+'. Paquete '+bundle.sourceKey+'. '
      + ['stock','receipts','commercial'].map(k => {const t=bundle.tables[k as keyof typeof bundle.tables];return t.table+' · Revisión '+t.revision;}).join('; ');
    const empty: TbxFinancialCell = {kind:'value',context:'segment',value:null,unit:'money',valueUnitLabel:'MM CLP · residuo condicionado',
      financialCompatible:false,availability:'not-connected',emptyLabel:'Pend.',focusable:true,showStatus:true,
      provenance,tooltipExplanation:provenance};
    if (absent.length) {
      const why = 'No calculable: '+absent.map(([label,cell]) => label+' ('+(cell.status ?? cell.emptyLabel ?? cell.availability)+')').join('; ')+'. '+provenance;
      return {...empty,provenance:why,tooltipExplanation:why};
    }
    const raw = inventoryUnits(closing.monetary!.originalAmount,9)-inventoryUnits(opening.monetary!.originalAmount,9)
      -inventoryUnits(receipts.monetary!.originalAmount,9)+inventoryUnits(cost.monetary!.originalAmount,9);
    const exact = inventoryMoney(raw,9), normalized = normalizeTbxMoney(exact,'Resultado derivado; '+provenance);
    if (normalized.value === null || normalized.normalizedExact === null) return empty;
    return {...empty,value:normalized.value,availability:'provisional',status:'Cond.',negative:normalized.value<0,
      calculation:{kind:'tbx-residue',originalUnitResult:exact,normalizedExact:normalized.normalizedExact,months:[month]}};
  }
  /** Reuse the historical DF formula with a complete, exact-cost prefix and the selected direct closing. */
  function financialDays(month: number, closing: TbxFinancialCell, costs: readonly TbxFinancialCell[]): TbxFinancialCell {
    const prefix = costs.slice(0,month);
    const missingCostMonths=prefix.flatMap((cell,i)=>effectiveMoneyReady(cell)?[]:[i+1]);
    const cumulative=!missingCostMonths.length?effectiveMoneySum(prefix):null;
    const directStock=!!closing.monetary&&closing.monetary.normalizedExact!==null&&['conditional-clp','declared-clp'].includes(closing.monetary.validation);
    const projectedStock=closing.inventoryProjection?.kind==='closing';
    const closingReady=closing.value!=null&&Number.isFinite(closing.value)&&closing.availability==='provisional'&&(directStock||projectedStock);
    const complete=closingReady&&!!cumulative&&cumulative.value!==null;
    const value=complete?calculateHistoricalFinancialDays(closing.value!,cumulative!.value!,month):null;
    const basis=indicatorBasis(prefix.flatMap((c,i)=>c.commercialEstimate?[i+1]:[]),projectedStock?[month]:[]);
    const explanation = TBX_FINANCIAL_DAYS_NOTICE+' '+basisExplanation(basis)+' Período '+month+'/'+bundle.context.year+'. '
      +'Stock final '+(projectedStock?'proyectado':'directo')+': '+(closingReady ? String(closing.value) : 'Pendiente')+' MM CLP. '
      +'Costo acumulado enero–'+shortMonths[month-1]+': '+(cumulative?.normalizedExact ?? 'Pendiente')+' MM CLP. Días comerciales acumulados: '+(30*month)+'. '
      +(missingCostMonths.length ? 'Costos ausentes, nulos o incompatibles en: '+missingCostMonths.map(m => shortMonths[m-1]).join(', ')+'. ' : '')
      +(!closingReady ? 'Stock final ausente o incompatible: '+(closing.emptyLabel ?? closing.availability)+'. ' : '')
      +(complete && value === null ? 'Denominador cero, no finito o resultado inválido; no se convierte en cero. ' : '')
      +'Sin redondeo de presentación. Paquete '+bundle.sourceKey+'. '+bundle.tables.stock.table+' · Revisión '+bundle.tables.stock.revision+'; '+bundle.tables.commercial.table+' · Revisión '+bundle.tables.commercial.revision;
    return {kind:'value',context:'segment',value,unit:'days',valueUnitLabel:'días · condicionado',dayDecimals:2,
      financialCompatible:false,availability:value !== null ? 'provisional' : complete ? 'not-calculable' : 'not-connected',
      emptyLabel:'Pend.',focusable:true,showStatus:true,status:value !== null ? indicatorStatus(basis) : undefined,indicatorBasis:basis,negative:value !== null && value<0,
      provenance:explanation,tooltipExplanation:explanation,
      financialDaysBasis:{month,commercialDays:30*month,cumulativeCostExact:cumulative?.normalizedExact ?? null,missingCostMonths}};
  }
  /** Reuses the shared twelve-forward-month formula; no inferred future stock is supplied. */
  function coverageDays(month:number,closings:readonly TbxFinancialCell[],costs:readonly TbxFinancialCell[],horizon:TbxCommercialHorizon):TbxFinancialCell {
    const year=horizon.scope.year,stock=closings[month-1];
    const directStock=month<=8&&!!stock.monetary&&stock.monetary.normalizedExact!==null
      &&['conditional-clp','declared-clp'].includes(stock.monetary.validation);
    const projectedStock=month>=9&&stock.inventoryProjection?.kind==='closing';
    const stockReady=year===2026&&(directStock||projectedStock)&&stock.value!==null&&stock.value!==undefined&&Number.isFinite(stock.value)&&stock.value>=0
      &&stock.availability==='provisional';
    const knownCost=(cell:TbxFinancialCell)=>commercialReady(cell)&&cell.value!==null&&cell.value!==undefined&&Number.isFinite(cell.value)&&cell.value>=0;
    const calendar=[...costs.map((cell,i)=>({year,month:i+1,cost:knownCost(cell)?cell.value!:null,
      basis:knownCost(cell)?cell.commercialEstimate?'estimated' as const:'observed' as const:'pending' as const})),
      ...horizon.months.map(p=>({year:p.year,month:p.month,cost:p.cost,basis:p.cost===null?'pending' as const:'estimated' as const}))];
    const window=Array.from({length:12},(_,i)=>{const index=year*12+month+i,futureYear=Math.floor(index/12),m=index%12+1;
      const found=calendar.filter(p=>p.year===futureYear&&p.month===m);return found.length===1?found[0]:{year:futureYear,month:m,cost:null,basis:'pending' as const};});
    const result=calculatePlanningCoverageDays(calendar.map(p=>({...p,closing:p.year===year&&p.month===month&&stockReady?stock.value!:null})),year,month);
    const value=stockReady&&result.status==='available'&&result.dailyCost!==null&&result.dailyCost>0?result.value:null;
    const missingMonths=window.filter(p=>p.cost===null).map(p=>p.month+'/'+p.year);
    const explanation=TBX_COVERAGE_DAYS_NOTICE+' Fórmula existente: '+PLANNING_COVERAGE_DAYS_FORMULA+'. '+result.description
      +' Costos de la ventana (MM CLP): '+window.map(p=>p.month+'/'+p.year+' = '+(p.cost??'Pendiente')+' ('+p.basis+')').join('; ')+'. '
      +(!stockReady?'Stock no compatible: requiere cierre directo enero–agosto o trayectoria C compatible septiembre–diciembre. ':'')
      +(value===null?'Resultado pendiente o no calculable; no equivale a cero. ':'Resultado estimado y condicionado, sin redondeo previo. ')
      +horizon.provenance+' Stock: '+stock.provenance;
    return {kind:'value',context:'segment',value,unit:'days',dayDecimals:2,valueUnitLabel:'días · estimados y condicionados',
      financialCompatible:false,availability:value!==null?'provisional':stockReady&&result.status==='not-calculable'?'not-calculable':'not-connected',
      emptyLabel:'Pend.',focusable:true,showStatus:true,status:value!==null?'Est. · Cond.':undefined,provenance:explanation,tooltipExplanation:explanation,
      coverageDaysBasis:{month,futureCost:result.futureCost,dailyCost:result.dailyCost,stock:stockReady?stock.value!:null,growthFactor:horizon.growthFactor,
        horizonRevision:horizon.revision,missingMonths,window}};
  }
  /** The existing pure GMROI calculator receives direct observations, never a reconstructed snapshot. */
  function commercialGmroi(scope: GtcHistoryFilters, month: number, sales: readonly TbxFinancialCell[],
    costs: readonly TbxFinancialCell[], closings: readonly TbxFinancialCell[]): TbxFinancialCell {
    if (scope.gender === GTC_ALL) return {...pending('gmroi'),ratioDecimals:'display',
      provenance:TBX_ACCOUNTING_GMROI_NOTICE,tooltipExplanation:TBX_ACCOUNTING_GMROI_NOTICE};
    const prefix = Array.from({length:month},(_,i) => {
      const s=sales[i],c=costs[i],stock=closings[i];
      const commercialCompatible=effectiveMoneyReady(s)&&effectiveMoneyReady(c);
      const bothObserved=observedMoneyReady(s)&&observedMoneyReady(c)&&!s.commercialEstimate&&!c.commercialEstimate;
      const stockReady = stock.value !== null && stock.value !== undefined && Number.isFinite(stock.value) && stock.value >= 0
        && stock.availability === 'provisional' && (stock.inventoryProjection?.kind==='closing'||!!stock.monetary&&['conditional-clp','declared-clp'].includes(stock.monetary.validation));
      const margin = commercialCompatible ? bothObserved ? normalizeTbxMoney(inventoryMoney(inventoryUnits(s.monetary!.originalAmount,9)
        -inventoryUnits(c.monetary!.originalAmount,9),9),'Margen monetario calculado desde importes originales TBX').value : s.value!-c.value! : null;
      return {year:scope.year,month:i+1,margin,closing:stockReady ? stock.value! : null,
        issues:[...(!commercialCompatible ? ['Ventas o costos ausentes, nulos o incompatibles.'] : []),...(!stockReady ? ['Stock final ausente, negativo o incompatible.'] : [])],
        provenance:'Observaciones y estimaciones identificadas del paquete '+bundle.sourceKey+'; sin atribución histórica ni distribución.'};
    });
    const result = calculateCommercialGmroi(prefix,scope.year,month);
    const basis=indicatorBasis(prefix.flatMap((_,i)=>sales[i].commercialEstimate||costs[i].commercialEstimate?[i+1]:[]),prefix.flatMap((_,i)=>closings[i].inventoryProjection?.kind==='closing'?[i+1]:[]));
    const explanation = TBX_COMMERCIAL_GMROI_NOTICE+' '+basisExplanation(basis)+' Fórmula existente: '+COMMERCIAL_GMROI_FORMULA+'. Período '+month+'/'+scope.year+'. '
      +'Margen monetario acumulado: '+(result.cumulativeMargin ?? 'Pendiente')+' MM CLP. Margen anualizado (12/'+month+'): '+(result.annualizedMargin ?? 'Pendiente')+' MM CLP. '
      +'Promedio de stocks finales enero–'+shortMonths[month-1]+': '+(result.averageStock ?? 'Pendiente')+' MM CLP. '+result.reason+' '
      +'Sin redondeo de presentación. Paquete '+bundle.sourceKey+'. '+bundle.tables.commercial.table+' · Revisión '+bundle.tables.commercial.revision
      +'; '+bundle.tables.stock.table+' · Revisión '+bundle.tables.stock.revision;
    return {kind:'value',context:'segment',value:result.value,unit:'ratio',valueUnitLabel:'veces · condicionado',ratioDecimals:'display',
      financialCompatible:false,availability:result.value !== null ? 'provisional' : 'not-connected',emptyLabel:'Pend.',focusable:true,showStatus:true,
      status:result.value !== null ? indicatorStatus(basis) : undefined,indicatorBasis:basis,negative:result.value !== null && result.value<0,
      provenance:explanation,tooltipExplanation:explanation,
      commercialGmroiBasis:{month,cumulativeMargin:result.cumulativeMargin,annualizedMargin:result.annualizedMargin,averageStock:result.averageStock,
        missingMargin:result.missingMargin,missingStock:result.missingStock}};
  }
  function margin(sales: TbxFinancialCell, cost: TbxFinancialCell): TbxFinancialCell {
    const compatible = commercialReady(sales) && commercialReady(cost);
    const estimated = !!sales.commercialEstimate || !!cost.commercialEstimate;
    const value = compatible && sales.value! > 0 ? historyMargin(sales.value!,cost.value!) : null;
    const explanation = '(Venta − Costo) / Venta × 100. Importes del mismo paquete, período, selección y Canal; hipótesis comercial y monetaria condicionada. No necesita stock. '
      + (compatible && sales.value! <= 0 ? 'Denominador no positivo: no calculable. ' : '')
      + sales.provenance+' '+cost.provenance;
    return { kind:'value',context:'segment',value,unit:'margin',provenance:explanation,tooltipExplanation:explanation,focusable:true,
      availability:value !== null ? 'provisional' : compatible ? 'not-calculable' : 'not-connected',emptyLabel:'Pend.',
      financialCompatible:value !== null && !estimated, negative:value !== null && value < 0,
      status:estimated&&value!==null?'Est.':undefined,showStatus:estimated,
      commercialEstimate:estimated&&value!==null?{method:'margin',value,reason:explanation,referenceYear:bundle.context.year-1,trainingMonths:[]}:undefined };
  }
  function periodCell(id: string, cells: TbxFinancialCell[], period: PlanningPeriod,
    sales: TbxFinancialCell[], costs: TbxFinancialCell[], reference: TbxFinancialCell[]=[]): TbxFinancialCell {
    const estimated=estimatedPeriod(id,cells,period,sales,costs);if(estimated)return estimated;
    if (['receipts','adjustments'].includes(id) && cells.some((c,i)=>c.inventoryProjection&&(period==='year'||period===1&&i<6||period===2&&i>=6))) {
      const expectedMonths=Array.from({length:period==='year'?12:6},(_,i)=>i+(period===2?7:1));
      const projected=expectedMonths.filter(m=>cells[m-1].inventoryProjection && cells[m-1].value!=null);
      const observed=expectedMonths.filter(m=>!cells[m-1].inventoryProjection && (id==='receipts'?cells[m-1].financialCompatible:cells[m-1].calculation?.kind==='tbx-residue'));
      const direct=id==='receipts'?sumTbxMoney(observed.map(m=>cells[m-1].monetary!),bundle.sourceKey).value
        :observed.reduce((n,m)=>n+Number(cells[m-1].calculation!.normalizedExact),0);
      const months=[...observed,...projected].sort((a,b)=>a-b),value=months.length?(direct??0)+projected.reduce((n,m)=>n+cells[m-1].value!,0):null;
      const explanation='Acumulado mixto condicionado, no movimientos observados completos. '+(id==='receipts'?'Recepciones directas compatibles':'Residuos históricos calculados')
        +': meses '+(observed.join(', ')||'ninguno')+'. '+(id==='receipts'?'Ingresos necesarios proyectados, no compras confirmadas':'Ajustes futuros supuestos en cero')
        +': meses '+(projected.join(', ')||'ninguno')+'. Faltan/excluidos: '+(expectedMonths.filter(m=>!months.includes(m)).join(', ')||'ninguno')+'. '+TBX_INVENTORY_PROJECTION_NOTICE;
      return {kind:'value',context:'segment',value,unit:'money',availability:value===null?'not-connected':months.length===expectedMonths.length?'provisional':'partial',
        financialCompatible:false,emptyLabel:'Pend.',focusable:true,showStatus:true,status:value===null?undefined:'Mixto '+months.length+'/'+expectedMonths.length,
        coverage:{months,expectedMonths,state:value===null?'missing':months.length===expectedMonths.length?'complete':'partial'},provenance:explanation,tooltipExplanation:explanation};
    }
    if(id==='variation')return salesVariation(sales,reference,Array.from({length:period==='year'?12:6},(_,i)=>i+(period===2?7:1)));
    if(['coverage-days','stock-target','gap'].includes(id)){
      const month=period===1?6:12,cell=cells[month-1];
      const explanation=(id==='coverage-days'?'Días Cobertura':id==='stock-target'?'Stock objetivo':'Brecha')+' al cierre de '+(month===6?'junio':'diciembre')+'. No se promedian indicadores mensuales ni se sustituye el cierre por agosto. '+cell.provenance;
      return {...cell,provenance:explanation,tooltipExplanation:explanation};
    }
    if (id === 'gmroi') {
      const cell = cells[(period === 1 ? 6 : 12)-1];
      const explanation = (period === 1 ? 'Cierre de junio; margen y promedio de stocks enero–junio.' : 'Cierre de diciembre; margen y promedio de stocks enero–diciembre.')
        +' No se promedian los GMROI mensuales. '+cell.provenance;
      return {...cell,provenance:explanation,tooltipExplanation:explanation};
    }
    if (id === 'financial-days') {
      const month = period === 1 ? 6 : 12, cell = cells[month-1];
      const explanation = (period === 1 ? 'Cierre de junio; costo acumulado enero–junio.' : 'Cierre de diciembre; costo acumulado enero–diciembre.')
        +' No se promedian ni se suman los DF mensuales. '+cell.provenance;
      return {...cell,provenance:explanation,tooltipExplanation:explanation};
    }
    if (id === 'opening' || id === 'closing') {
      const month = id === 'opening' ? period === 2 ? 7 : 1 : period === 1 ? 6 : 12;
      const cell = cells[month-1], explanation = 'Saldo '+(id === 'opening' ? 'de apertura' : 'de cierre')
        +' del período; no es una suma de stocks mensuales. '+cell.provenance;
      return {...cell,provenance:explanation,tooltipExplanation:explanation};
    }
    if (id === 'adjustments') {
      const expectedMonths = Array.from({length:period === 'year' ? 12 : 6},(_,i) => i+(period === 2 ? 7 : 1));
      const months = expectedMonths.filter(m => cells[m-1].value !== null && cells[m-1].calculation?.kind === 'tbx-residue');
      const raw = months.reduce((sum,m) => sum+inventoryUnits(cells[m-1].calculation!.originalUnitResult,9),0n);
      const normalized = months.length ? normalizeTbxMoney(inventoryMoney(raw,9),'Acumulado de residuos calculados; '+bundle.sourceKey) : null;
      const value = normalized?.value ?? null, complete = months.length === expectedMonths.length;
      const description = (period === 'year' ? 'Año' : 'H'+period)+': '+(complete ? 'acumulado condicionado de residuos' : 'acumulado parcial de residuos; no representa los ajustes completos del semestre o año')
        +'. Meses incluidos: '+(months.map(m => shortMonths[m-1]).join(', ') || 'ninguno')+' ('+months.length+'/'+expectedMonths.length+'). '
        +'Suma de resultados exactos, sin redondeo de presentación. '+TBX_RESIDUE_NOTICE;
      return {kind:'value',context:'segment',value,unit:'money',valueUnitLabel:'MM CLP · residuo condicionado',financialCompatible:false,
        availability:value === null ? 'not-connected' : complete ? 'provisional' : 'partial',emptyLabel:'Pend.',focusable:true,showStatus:true,
        status:value === null ? undefined : complete ? 'Cond. '+months.length+'/'+expectedMonths.length : 'Parcial '+months.length+'/'+expectedMonths.length,
        coverage:{months,expectedMonths,state:value === null ? 'missing' : complete ? 'complete' : 'partial'},negative:value !== null && value<0,
        provenance:description+' Paquete '+bundle.sourceKey,tooltipExplanation:description,
        calculation:normalized?.normalizedExact != null && value !== null ? {kind:'tbx-residue',originalUnitResult:inventoryMoney(raw,9),normalizedExact:normalized.normalizedExact,months} : undefined};
    }
    if (!['sales','cost','receipts','margin'].includes(id)) return pending(id);
    const expectedMonths = Array.from({length:period === 'year' ? 12 : 6},(_,i) => i+(period === 2 ? 7 : 1));
    const months = expectedMonths.filter(m => id === 'margin'
      ? sales[m-1].financialCompatible && costs[m-1].financialCompatible : cells[m-1].financialCompatible);
    const total = (series: TbxFinancialCell[]) => sumTbxMoney(months.map(m => series[m-1].monetary!),'Modelo TBX ? Acumulado sin redondear ? '+bundle.sourceKey);
    const monetary = id !== 'margin' ? total(cells) : undefined;
    const a = id === 'margin' ? total(sales) : null, b = id === 'margin' ? total(costs) : null;
    const value = id === 'margin' ? a?.value !== null && a?.value !== undefined && a.value > 0
      ? historyMargin(a.value,b?.value ?? null) : null : monetary!.value;
    const state = value === null ? months.length ? 'not-calculable' : 'missing' : months.length === expectedMonths.length ? 'complete' : 'partial';
    const monthText = months.map(m => shortMonths[m-1]).join(', ') || 'ninguno';
    const periodName = period === 'year' ? 'A?o' : 'H'+period;
    const description = periodName+': '+(state === 'complete' ? 'total completo' : 'acumulado parcial; no es total completo')
      +'. Meses compatibles: '+monthText+' ('+months.length+'/'+expectedMonths.length+'). '
      + (id === 'margin' ? 'Margen sobre ventas y costos acumulados de los mismos meses; no promedio de porcentajes. ' : 'Suma exacta de importes originales compatibles, convertida una vez. ')
      + TBX_UNIT_NOTICE+' '+(id === 'receipts' && bundle.context.year === 2026 && expectedMonths.some(m => [7,8].includes(m)) ? TBX_SCALE_NOTICE : '');
    return { kind:'value',context:'segment',value,unit:id === 'margin' ? 'margin' : 'money',monetary,
      valueUnitLabel:id === 'margin' ? '%' : 'MM CLP ? hipótesis CLP', financialCompatible:value !== null,
      coverage:{months,expectedMonths,state},provenance:description+' '+(monetary ? tbxMoneyExplanation(monetary) : [a,b].filter(Boolean).map(x => tbxMoneyExplanation(x!)).join(' ')),
      tooltipExplanation:description,availability:value === null ? state === 'not-calculable' ? 'not-calculable' : 'not-connected'
        : state === 'complete' ? 'provisional' : 'partial',focusable:true,emptyLabel:'Pend.',
      showStatus:true, status:value === null ? undefined : state === 'complete' ? 'Completo' : 'Parcial '+months.length+'/'+expectedMonths.length };
  }
  function read(scope: GtcHistoryFilters, targetDays:TbxInventoryTargetDays=30): IntermediateScopePresentation {
    if (scope.brand !== bundle.context.brand || scope.className !== bundle.context.className || scope.year !== bundle.context.year) throw Error('Lectura TBX de otro contexto.');
    if (Date.parse(validity().expiresAt) <= clock()) throw Error('Paquete TBX vencido; revalida sus fuentes.');
    if (![30,60,90,120].includes(targetDays)) throw Error('Objetivo TBX no admitido.');
    const key = JSON.stringify([scope,targetDays]), held = cache.get(key); if (held) return held;
    const effective=future?.(scope,targetDays)??null;
    const futureCell=(id:string,value:number|null,base:TbxFinancialCell):TbxFinancialCell=>({...base,value,financialCompatible:false,
      availability:value===null?'not-connected':'provisional',status:value===null?undefined:'Proy. · '+(effective?.partial?'Parcial':'Cond.'),showStatus:true,
      commercialEstimate:value===null?undefined:{method:'period',value,reason:effective!.reason,referenceYear:scope.year-1,trainingMonths:[]},
      provenance:effective!.reason+' '+base.provenance,tooltipExplanation:effective!.reason,
      futureBudget:{basis:effective!.basis,partial:effective!.partial,reason:effective!.reason}});
    const observedSales = Array.from({length:12},(_,i) => flow(scope,'sales',i+1));
    const sales = observedSales.map((cell,i)=>estimatedFlow(scope,'sales',i+1,cell));
    const reference = Array.from({length:12},(_,i) => tbxHasCommercialReference(bundle)?flow({...scope,year:scope.year-1},'sales',i+1):pending('variation'));

    const observedCost = Array.from({length:12},(_,i) => flow(scope,'cost',i+1));
    const cost = observedCost.map((cell,i)=>estimatedFlow(scope,'cost',i+1,cell));
    if(effective)for(const m of effective.months){sales[m.month-1]=futureCell('sales',m.sales,sales[m.month-1]);cost[m.month-1]=futureCell('cost',m.cost,cost[m.month-1]);}
    const variations = Array.from({length:12},(_,i)=>salesVariation(sales,reference,[i+1]));
    const horizon=effective?.horizon??commercialPlan.horizon(scope,sales.map((cell,i)=>({month:i+1,sales:cell.value??null,cost:cost[i].value??null,
      salesCompatible:commercialReady(cell),costCompatible:commercialReady(cost[i]),
      salesBasis:commercialReady(cell)?cell.commercialEstimate?'estimated' as const:'observed' as const:'pending' as const,
      costBasis:commercialReady(cost[i])?cost[i].commercialEstimate?'estimated' as const:'observed' as const:'pending' as const})));
    auxiliaryHorizons.set(JSON.stringify(scope),horizon);
    const receipts = Array.from({length:12},(_,i) => flow(scope,'receipts',i+1));
    const closing = Array.from({length:12},(_,i) => stockClose(scope,scope.year,i+1));
    const opening: TbxFinancialCell[] = [stockClose(scope,scope.year-1,12),...closing.slice(0,11)].map(cell => ({...cell,
      provenance:'Apertura condicionada al cierre del mes anterior del mismo contexto, revisión, universo y valorización. '+cell.provenance,
      tooltipExplanation:'Apertura condicionada al cierre del mes anterior del mismo contexto, revisión, universo y valorización. '+cell.tooltipExplanation}));
    const adjustments = Array.from({length:12},(_,i) => residue(i+1,opening[i],receipts[i],observedCost[i],closing[i]));
    const groupId=JSON.stringify(scope),revision=bundle.sourceKey;
    const toCost=(year:number,month:number,value:number|null,compatible:boolean,observed:boolean):FutureInventoryCost=>({groupId,year,month,
      value:value!==null&&Number.isFinite(value)?quantizeInventorySource(value,9).value:null,
      evidence:!compatible?'unknown':value===0&&observed?'certified-zero':observed?'observed':'projected',
      zeroCertificate:value===0&&observed?'Importe cero original completo TBX':undefined,revision,provenance:'Costos TBX del contexto y revisión '+revision});
    const projectionCosts=[...cost.map((cell,i)=>toCost(scope.year,i+1,cell.value??null,commercialReady(cell),!cell.commercialEstimate)),
      ...horizon.months.map(m=>toCost(m.year,m.month,m.cost,m.cost!==null,false))];
    const base=closing[7],augustCompatible=base.value!=null&&base.value>=0&&base.availability==='provisional'&&!!base.monetary
      &&['conditional-clp','declared-clp'].includes(base.monetary.validation);
    const futureObserved=Object.values(bundle.tables).some(t=>t.rows.some(r=>matches(r,scope)&&Number(r.MES)>=9));
    const inventory:TbxInventoryProjection=effective?{targetDays,months:effective.months,receiptsTotal:effective.months.every(m=>m.receipts!==null)?effective.months.reduce((n,m)=>n+m.receipts!,0):null,state:effective.months.every(m=>m.closing!==null)?'available':'partial',reason:effective.reason}:projectTbxInventory({year:scope.year,groupId,revision,targetDays,augustStock:augustCompatible?base.value!:null,costs:projectionCosts,
      blockedReason:scope.collection!==GTC_ALL?'Colección sin proyección compatible.':futureObserved?'Existen observaciones posteriores a agosto: no se reemplazan por una proyección.':undefined});
    inventoryProjections.set(key,inventory);
    const targets=Array.from({length:12},()=>pending('stock-target')),gaps=Array.from({length:12},()=>pending('gap'));
    const projectedCell=(kind:string,value:number|null,point:TbxInventoryProjection['months'][number]):TbxFinancialCell=>({
      kind:'value',context:'segment',value,unit:'money',valueUnitLabel:'MM CLP · proyección condicionada',financialCompatible:false,
      availability:value===null?'not-connected':'provisional',emptyLabel:'Pend.',focusable:true,showStatus:true,
      status:value===null?undefined:kind==='adjustments'?'Sup. 0':kind==='receipts'?effective?effective.basis==='independent-reference'?'Neces.':effective.basis==='general-control'?'Presup.':'Asign.':'Neces.':'Proy. · Cond.',negative:value!==null&&value<0,
      provenance:kind+': '+point.reason+' Apertura '+point.opening+(effective&&effective.basis!=='independent-reference'?'; ingresos presupuestados/asignados ':'; ingresos necesarios, no asignados ')+point.receipts+'; costo '+point.cost+'; ajuste supuesto '+point.adjustments+'; cierre '+point.closing+'. Paquete '+revision,
      tooltipExplanation:point.reason,inventoryProjection:{kind,targetDays,months:[point.month],reason:point.reason}});
    for (const point of inventory.months) {
      const i=point.month-1;
      targets[i]=projectedCell('stock-target',point.stockTarget,point);gaps[i]=projectedCell('gap',point.gap,point);
      if (point.closing===null) { if (point.opening!==null) opening[i]=projectedCell('opening',point.opening,point); continue; } // Keep every existing observation and never infer a missing balance.
      opening[i]=projectedCell('opening',point.opening,point);closing[i]=projectedCell('closing',point.closing,point);
      receipts[i]=projectedCell('receipts',point.receipts,point);adjustments[i]=projectedCell('adjustments',point.adjustments,point);
    }
    const days = Array.from({length:12},(_,i) => financialDays(i+1,closing[i],cost));
    const coverage = Array.from({length:12},(_,i)=>coverageDays(i+1,closing,cost,horizon));
    const gmroi = Array.from({length:12},(_,i) => commercialGmroi(scope,i+1,sales,cost,closing));
    const adjustmentLabel=adjustments.some(c=>c.inventoryProjection)?'Ajuste calculado / supuesto':'Ajuste calculado (residuo)';
    const channels = [...new Set(bundle.tables.commercial.rows.filter(r => matches(r,scope)).map(r => name(r.CANAL_NAME)))];
    const rows: MonthlyGridRow[] = definitions.filter(([id]) => id !== 'accounting-margin' || scope.gender === GTC_ALL).map(([id,label,unit]) => {
      const cells: TbxFinancialCell[] = id === 'sales' ? sales : id === 'cost' ? cost : Array.from({length:12},(_,i) =>
        id === 'stock-target' ? targets[i] : id === 'gap' ? gaps[i] : id === 'variation' ? variations[i] : id === 'receipts' ? receipts[i] : id === 'adjustments' ? adjustments[i] : id === 'margin' ? margin(sales[i],cost[i]) : id === 'opening' ? opening[i] : id === 'closing' ? closing[i] : id === 'financial-days' ? days[i] : id === 'coverage-days' ? coverage[i] : id === 'gmroi' ? gmroi[i] : pending(id));
      const periodCells = Object.fromEntries(([1,2,'year'] as const).map(p => [p,periodCell(id,cells,p,sales,cost,reference)]));
      const breakdown = ['sales','cost','margin'].includes(id) ? channels.map((channel,i) => {
        const s = Array.from({length:12},(_,m) => flow(scope,'sales',m+1,channel));
        const c = Array.from({length:12},(_,m) => flow(scope,'cost',m+1,channel));
        const cells = id === 'sales' ? s : id === 'cost' ? c : s.map((v,m) => margin(v,c[m]));
        return {id:id+'-channel-'+i,label:channel ?? 'Canal no atribuido',note:'Canal original; equivalencia con Negocio pendiente.',
          cells,periodCells:Object.fromEntries(([1,2,'year'] as const).map(p => [p,periodCell(id,cells,p,s,c)])),
          description:'CANAL_NAME original. No se remapea como Negocio.'};
      }) : undefined;
      return { id,label:id === 'adjustments' ? adjustmentLabel : id === 'gmroi' ? scope.gender === GTC_ALL ? 'GMROI contable' : 'GMROI comercial' : label,displayLabel:id === 'adjustments' ? adjustmentLabel : undefined,kind:'calculated',unit:unit === 'money' ? 'MM CLP' : unit === 'days' ? 'Días' : unit === 'ratio' ? 'Veces' : '%',
        groupStart:id === 'sales' ? 'commercial' : id === 'opening' ? 'inventory' : undefined,cells,periodCells,breakdown,
        breakdownNote:breakdown ? 'Canales originales; hipótesis CLP. No se presume equivalencia con Negocios.' : undefined };
    });
    if(effective){
      for(const row of rows){
        const original=effective.historicalRows.find(r=>r.id===row.id);
        if(original&&!(row.id==='coverage-days'&&effective.recalculateHistoricalCoverage)){for(let i=0;i<8;i++)row.cells[i]=original.cells[i];if(original.periodCells)row.periodCells![1]=original.periodCells[1];}
        const incompatible=effective.partial&&['variation','financial-days','gmroi'].includes(row.id)||!effective.cohortCompatible&&row.id==='coverage-days';
        const mark=(cell:TbxFinancialCell):TbxFinancialCell=>({...cell,
          value:incompatible?null:cell.value,availability:incompatible?'not-connected':effective.partial&&cell.value!=null?'partial':cell.availability,
          status:incompatible?undefined:effective.partial&&cell.value!=null?'Proy. · Parcial':cell.status,
          futureBudget:{basis:effective.basis,partial:effective.partial,reason:effective.reason},
          provenance:effective.reason+' '+(incompatible?'Indicador pendiente: el subtotal futuro no comparte la cohorte histórica completa. ':'')+cell.provenance,
          tooltipExplanation:effective.reason,
          variationBasis:cell.variationBasis?{...cell.variationBasis,validated:!incompatible&&cell.variationBasis.validated,
            referenceState:incompatible?'incomplete':cell.variationBasis.referenceState}:undefined});
        for(let i=8;i<12;i++)row.cells[i]=mark(row.cells[i] as TbxFinancialCell);
        for(const period of [2,'year'] as const)if(row.periodCells?.[period])row.periodCells[period]=mark(row.periodCells[period] as TbxFinancialCell);
      }
    }
    const result: IntermediateScopePresentation = { scope:{...scope},rows,
      indicator(id,period): IntermediateIndicator | null {
        read(scope,targetDays); // A retained view still checks source freshness.
        if (period.year !== scope.year || period.kind === 'month' && (!Number.isInteger(period.month) || period.month < 1 || period.month > 12)) throw Error('Período TBX incompatible.');
        const row = rows.find(r => r.id === id); if (!row) return null;
        const raw = (period.kind === 'month' ? row.cells[period.month-1] : row.periodCells?.[period.period]) as TbxFinancialCell;
        if (!raw) return null;
        // Incompatible receipts are inspectable in the sheet, never inputs to financial consumers.
        const cell: TbxFinancialCell = raw.monetary?.validation === 'incompatible-scale'
          ? {...raw,value:null,availability:'invalid',provenance:raw.provenance+' Excluido del cálculo financiero.'} : raw;
        const close=period.kind==='month'?period.month:period.period===1?6:12;
        const prefix=['financial-days','gmroi'].includes(id);
        const balance=['opening','closing','coverage-days','stock-target','gap'].includes(id);
        const months=prefix?Array.from({length:close},(_,i)=>i+1):balance?[close]:period.kind==='month'?[period.month]:cell.coverage?.months??[];
        const memberRows=['sales','cost','margin','variation'].includes(id)?bundle.tables.commercial.rows
          :id==='receipts'?bundle.tables.receipts.rows:bundle.tables.stock.rows;
        const idsAt=(month:number)=>{
          const openingMonth=id==='opening'?(period.kind==='period'&&period.period!==2?0:month-1):month;
          let year=openingMonth===0?scope.year-1:scope.year,m=openingMonth===0?12:openingMonth;
          // Projected stock retains the direct August cohort; it is not a new observed snapshot.
          if(memberRows===bundle.tables.stock.rows&&m>8&&scope.year===2026){year=2026;m=8;}
          return [...new Set(memberRows.filter(r=>matches(r,{...scope,year})&&Number(r.MES)===m).map(r=>JSON.stringify([r.GENERO_ID,r.GENERO_NAME,r.TIPO_NAME])))];
        };
        const membersByMonth=months.map(month=>({year:scope.year,month,ids:idsAt(month)}));
        const ids=[...new Set(membersByMonth.flatMap(m=>m.ids))];
        return { id,value:cell.value ?? null,unit:cell.unit ?? 'money',period,availability:cell.availability,provenance:cell.provenance,
          warning:cell.tooltipExplanation??cell.warning??TBX_UNIT_NOTICE,status:cell.status,partial:cell.availability === 'partial' || cell.value == null,provisional:true,
          universe:{basis:['sales','cost','margin','variation'].includes(id) ? 'commercial' : 'financial',selectedIds:ids,includedIds:ids,membersByMonth},
          pendingReason:cell.value == null ? {state:cell.availability,provenance:cell.provenance,warning:TBX_UNIT_NOTICE} : null,cell };
      },
      inventoryNeeds(period):IntermediateInventoryNeeds {
        const target=result.indicator('stock-target',period)!,gap=result.indicator('gap',period)!;
        const month=period.kind==='month'?period.month:period.period===1?6:12;
        const reason='Presentación de los resultados C existentes del mismo contexto y objetivo. No certifica cierres ni asignaciones entre niveles. '+target.provenance;
        const amount=(value:number|null,why=reason):InventoryNeedAmount=>({value,unit:'MMCLP',state:value===null?'pending':'available',reason:why,exact:null});
        const unassigned:InventoryNeedAmount={value:null,unit:'MMCLP',state:'not-applicable',exact:null,reason:'No existe distribución ni asignación conciliada TBX. Los ingresos necesarios de la hoja no son asignaciones ni compras confirmadas.'};
        const value=gap.value;
        return {period,close:{year:scope.year,month},targetDays,stockTarget:amount(target.value),signedGap:amount(value,gap.provenance),
          additionalPending:amount(effective?.months.find(m=>m.month===month)?.allocation?.unfundedCoverage??(value===null?null:Math.max(0,value))),excess:amount(value===null?null:Math.max(0,-value)),
          minimumNeed:effective?.months.find(m=>m.month===month)?.allocation?amount(effective.months.find(m=>m.month===month)!.allocation!.minimumNeed):{...unassigned},
          minimumAssigned:effective?.months.find(m=>m.month===month)?.allocation?amount(effective.months.find(m=>m.month===month)!.allocation!.minimumAssigned):{...unassigned},
          additionalAssigned:effective?.months.find(m=>m.month===month)?.allocation?amount(effective.months.find(m=>m.month===month)!.allocation!.coverageAssigned):{...unassigned},
          shortfall:effective?.months.find(m=>m.month===month)?.allocation?amount(effective.months.find(m=>m.month===month)!.allocation!.unfundedMinimum):{...unassigned},
          targetState:target.value===null?'not-evaluable':'available',state:target.value===null?'pending':'provisional',partial:target.partial||gap.partial,
          provisional:true,revision:bundle.sourceKey,provenance:[reason,gap.provenance],warnings:[TBX_UNIT_NOTICE,TBX_INVENTORY_PROJECTION_NOTICE],
          universe:{selectedIds:target.universe.selectedIds,targetIds:target.universe.includedIds,monthlyIds:gap.universe.includedIds}};
      },
      salesComparison(period) {
        const point=(cell:TbxFinancialCell,month?:number,p?:PlanningPeriod):IntermediateVariationPoint & {availability:'provisional'|'not-calculable'|'not-connected'}=>({month,period:p,
          currentSales:cell.variationBasis!.currentSales,referenceSales:cell.variationBasis!.referenceSales,
          displayedSales:month?sales[month-1].value??null:rows.find(r=>r.id==='sales')?.periodCells?.[p!]?.value??null,
          value:cell.value??null,availability:cell.value!=null?'provisional':cell.availability==='not-calculable'?'not-calculable':'not-connected',partial:!cell.variationBasis!.validated,comparableTypes:[],totalTypes:0,
          reason:cell.variationBasis!.reason,provenance:cell.provenance,warnings:[TBX_UNIT_NOTICE],
          comparison:{validated:cell.variationBasis!.validated,referenceState:cell.variationBasis!.referenceState}});
        const comparison={referenceYear:scope.year-1,months:variations.map((c,i)=>point(c,i+1)),
          periods:([1,2,'year'] as const).map(p=>({...point(rows.find(r=>r.id==='variation')!.periodCells![p] as TbxFinancialCell,undefined,p),period:p}))};
        return presentIntermediateSalesComparison({scope,period,visible:result.indicator('sales',period),percentage:result.indicator('variation',period),
          comparison,referenceSource:tbxHasCommercialReference(bundle)?{table:bundle.tables.commercial.table,revision:bundle.tables.commercial.revision}:null,revision:bundle.sourceKey});
      },
    };
    cache.set(key,result); return result;
  }
  return { catalog,read,commercialReconciliation:commercialPlan.reconciliation,inventoryProjection(scope:GtcHistoryFilters,targetDays:TbxInventoryTargetDays=30){read(scope,targetDays);return inventoryProjections.get(JSON.stringify([scope,targetDays]))!;},auxiliaryCommercialHorizon(scope:GtcHistoryFilters,targetDays:TbxInventoryTargetDays=30){read(scope,targetDays);return auxiliaryHorizons.get(JSON.stringify(scope))!;},types(gender: string,targetDays:TbxInventoryTargetDays=30) { return [...new Set(catalog.combinations.filter(r => gtcValue(r.gender) === gender).map(r => gtcValue(r.type)))]
    .map(type => read({...bundle.context,collection:GTC_ALL,gender,type},targetDays)); },
    forTarget(targetDays:TbxInventoryTargetDays) {
      if(![30,60,90,120].includes(targetDays))throw Error('Objetivo TBX no admitido.');
      return {read:(scope:GtcHistoryFilters)=>read(scope,targetDays),types:(gender:string)=>[...new Set(catalog.combinations.filter(r=>gtcValue(r.gender)===gender).map(r=>gtcValue(r.type)))].map(type=>read({...bundle.context,collection:GTC_ALL,gender,type},targetDays))};
    } } ;
}
