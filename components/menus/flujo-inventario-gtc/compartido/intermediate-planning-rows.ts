import { connectIntermediateCommercialRows } from './intermediate-commercial-presentation';
import type { IntermediateCommercialPresentation } from './intermediate-commercial-presentation';
import { connectObservedInventoryRows } from './observed-inventory-presentation';
import type { ObservedFinancePresentation } from './observed-inventory-presentation';
import { gtcHistoryKey } from './gtc-history-model';
import type { GtcHistoryFilters, GtcHistoryResponse } from './gtc-history-model';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { PlanningPeriod, SemesterRule } from './semester-totals';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';

export type IntermediateReadState = 'loading' | 'error' | 'ready';
type CommercialField = 'sales' | 'cost' | 'margin';
/** Presentation of an existing historical contract; never a financial reconstruction. */
export function intermediatePlanningRows(scope: GtcHistoryFilters, response: GtcHistoryResponse | null,
  state: IntermediateReadState, error?: string | null, finance?:ObservedFinancePresentation, projection?:IntermediateCommercialPresentation): MonthlyGridRow[] {
  const data = response && gtcHistoryKey(response.filters) === gtcHistoryKey(scope) ? response : null;
  const usable = state === 'ready' && data !== null;
  const source = data ? data.table + ' · versión ' + data.sourceModifiedAt + ' · consulta ' + data.fetchedAt : '';
  const warnings = (month: number) => [...(data?.warnings ?? []), ...(data?.rows[month-1]?.warnings ?? [])].join(' ');
  const base = (value: number | null, provenance: string, availability: MonthlyValueCell['availability'],
    unit: MonthlyValueCell['unit'] = 'money'): MonthlyValueCell => ({
      kind:'value',context:'segment',value,unit,provenance,availability,emptyLabel:'—',focusable:true,
      negative:value !== null && value < 0,
    });
  const unavailable = () => state === 'loading'
    ? base(null,'Consultando movimientos comerciales del contexto seleccionado. No se sustituye por cero.','loading')
    : base(null,'Fuente comercial no disponible o incompatible. '+(error ?? 'Sin respuesta validada para este contexto.')+' No equivale a ausencia de registros.','source-error');
  const commercial = (field: CommercialField, month: number): MonthlyValueCell => {
    const unit = field === 'margin' ? 'margin' : 'money';
    if (!usable) return {...unavailable(),unit};
    const row = data.rows[month-1];
    if (!row?.present) return base(null,'Sin registros comerciales para esta selección y mes en la fuente consultada. No equivale a cero; cobertura no certificada. '+source,'no-records',unit);
    const value = row[field];
    if (value === null || !Number.isFinite(value)) return base(null,
      (field === 'margin' && row.marginStatus === 'not-calculable'
        ? 'Margen no calculable según el contrato histórico; no se reemplaza por cero.'
        : 'Importe comercial nulo o inválido; existen registros, pero este valor no está disponible.')
      +' '+source+' '+warnings(month),field === 'margin' && row.marginStatus === 'not-calculable' ? 'not-calculable' : 'invalid',unit);
    return base(value,(field === 'margin' ? 'Margen calculado por el contrato histórico a partir de ventas y costos observados. '
      : value === 0 ? 'Importe cero registrado en la fuente comercial; puede incluir movimientos compensados. '
      : 'Importe comercial observado. ')+month+'/'+scope.year+' · '+row.records+' registros. '+source+' '+warnings(month),
      'observed',unit);
  };
  const notConnected = (label: string, unit: MonthlyValueCell['unit'] = 'money') =>
    base(null,label+': dato no conectado para este nivel. No es cero, no se utiliza el importe general ni se calcula una estimación.','not-connected',unit);
  const series = (field: 'sales' | 'cost') => Array.from({length:12},(_,i)=>({
    month:i+1,value:usable && data.rows[i]?.present ? data.rows[i][field] : null,
  }));
  const periodCell = (field: CommercialField, period: PlanningPeriod): MonthlyValueCell => {
    const unit = field === 'margin' ? 'margin' : 'money';
    if (!usable) return {...unavailable(),unit};
    const spec: SemesterRule = field === 'margin' ? {rule:'margin',sales:series('sales'),cost:series('cost')}
      : {rule:'sum',values:series(field)};
    const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec,period);
    const periodRows = data.rows.slice(period === 2 ? 6 : 0, period === 1 ? 6 : 12);
    const hasRecords = periodRows.some(row=>row.present);
    const cell = base(result.value,'Acumulado comercial observado; exige todos los meses del período. '
      +result.description+' '+source+' '+[...new Set([...(data.warnings??[]),...data.rows.flatMap(r=>r.warnings)])].join(' '),
      result.status === 'available' ? 'calculated' : result.status === 'partial' ? 'partial'
      : result.status === 'not-calculable' ? 'not-calculable' : hasRecords ? 'invalid' : 'no-records',unit);
    return {...cell,emptyLabel:result.status === 'partial' ? 'Parcial' : '—'};
  };
  const definition: Array<{id:string;label:string;unit:string;field?:CommercialField;
    cellUnit?:MonthlyValueCell['unit'];groupStart?:MonthlyGridRow['groupStart'];emphasis?:MonthlyGridRow['emphasis']}> = [
    {id:'sales',label:'Venta neta observada',unit:'Observado · MM CLP',field:'sales',groupStart:'commercial',emphasis:'sales'},
    {id:'variation',label:'Variación vs. referencia',unit:'%',cellUnit:'percent'},
    {id:'margin',label:'Margen comercial observado (%)',unit:'Observado · %',field:'margin'},
    {id:'opening',label:'Stock inicial',unit:'MM CLP · Apertura',groupStart:'inventory'},
    {id:'receipts',label:'Ingresos previstos',unit:'MM CLP · Recepciones'},
    {id:'adjustments',label:'Ajustes previstos',unit:'MM CLP'},
    {id:'cost',label:'Salidas a costo observadas',unit:'Observado · MM CLP',field:'cost'},
    {id:'closing',label:'Stock final proyectado',unit:'MM CLP · Cierre',emphasis:'closing'},
    {id:'financial-days',label:'Días Financieros',unit:'Días',cellUnit:'days',emphasis:'days'},
    {id:'coverage-days',label:'Días Cobertura',unit:'Días',cellUnit:'days'},
    {id:'gmroi',label:'GMROI',unit:'Indicador'},
  ];
  const rows:MonthlyGridRow[]=definition.map(row=>({
    id:row.id,label:row.label,unit:row.unit,kind:row.field?'reference':'calculated',
    groupStart:row.groupStart,emphasis:row.emphasis,
    cells:Array.from({length:12},(_,i)=>row.field?commercial(row.field,i+1):notConnected(row.label,row.cellUnit)),
    periodCells:Object.fromEntries(([1,2,'year'] as const).map(period=>[
      period,row.field?periodCell(row.field,period):notConnected(row.label,row.cellUnit),
    ])),
  }));
  return connectIntermediateCommercialRows(finance?connectObservedInventoryRows(rows,scope,usable?data:null,finance):rows,scope,projection);
}
