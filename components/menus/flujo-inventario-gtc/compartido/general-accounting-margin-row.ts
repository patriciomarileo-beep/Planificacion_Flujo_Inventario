import { accountingMarginPercent, accountingMarginPeriod } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import type { HistoricalRatioInputs } from './general-historical-ratios';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod } from './semester-totals';

type Inputs = Pick<HistoricalRatioInputs, 'scope' | 'rows' | 'commercial' | 'accounting' | 'accountingError'>;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * 32;
const FORMULA = 'Margen Contable (%) = margen contable monetario / venta neta × 100. Totales: suma de márgenes contables / suma de ventas × 100; no se promedian porcentajes.';
function revision(value?: string | null): string | null {
  try { const key = value ? JSON.parse(value).toolbox : null; return typeof key === 'string' && key ? key : null; } catch { return null; }
}
/** Observational, general-sheet-only adapter. Uses already-loaded original reader responses; no fetch or stock calculations. */
export function generalAccountingMarginRow(input: Inputs): MonthlyGridRow | null {
  const {scope, rows, commercial, accounting} = input;
  if (!scope || scope.year !== 2026 || !scope.brand || scope.brand.startsWith('__') || !scope.className || scope.className.startsWith('__')) return null;
  const key = revision(commercial?.cacheVersion);
  const ready = !!accounting && accounting.source === 'bigquery' && accounting.table === commercial?.table
    && accounting.brand === scope.brand && accounting.className === scope.className && accounting.year === scope.year
    && accounting.scenario === scope.year + 'E' && key !== null && revision(accounting.cacheVersion) === key;
  const decisions = selectV2CommercialMonths(commercial ?? null, scope);
  const monthly = Array.from({length:12}, (_,index) => {
    const month=index+1, originals=accounting?.months.filter(p=>p.month===month)??[], point=originals[0];
    const displayed=rows.filter(r=>r.year===scope.year&&r.month===month), row=displayed[0];
    const choice=decisions.find(d=>d.month===month);
    let reason = input.accountingError || (!ready ? 'La fuente contable no corresponde al contexto y revisión Toolbox de la hoja.' : '');
    if (!reason && (originals.length!==1 || !point || !finite(point.value) || !Number.isSafeInteger(point.records) || point.records<=0))
      reason='Margen contable ausente, nulo, inválido o duplicado; no equivale a cero.';
    if (!reason && (!choice || choice.status!=='available' || point.scenario!==choice.scenario
      || point.executionDate!==choice.executionDate || point.records!==choice.records))
      reason='El margen y la venta no comparten escenario, ejecución y universo de registros compatibles.';
    if (!reason && (displayed.length!==1 || !row || !finite(row.sales) || !finite(choice?.sales) || !near(row.sales,choice.sales)))
      reason='La venta visible está ausente, duplicada o no coincide con la referencia comercial seleccionada.';
    const compatible=!reason, amount=compatible?point.value!:null, sale=compatible?row.sales:null;
    const result=accountingMarginPercent(amount,sale);
    const source=choice?.status==='available' ? 'ANO_2 '+choice.scenario+' / ORIGEN_DATO '+choice.origin+' · Ejecución '+choice.executionDate+'. ' : '';
    const provenance=FORMULA+' '+scope.brand+' / '+scope.className+' · '+month+'/'+scope.year+'. '
      +'Fuente: '+(accounting?.table??'pendiente')+' · MARGEN_CONTABILIDAD; importes monetarios en MM CLP. '
      +source+'Revisión Toolbox '+(key??'pendiente')+'. Margen contable: '+(amount??'pendiente')+' MM CLP. Venta neta: '+(sale??'pendiente')+' MM CLP. '
      +(reason || (result===null ? sale===0 ? 'No calculable: venta neta cero.' : 'No calculable: resultado fuera de rango finito.' : 'Pareja contable/comercial compatible; sin redondeo previo.'));
    const cell:MonthlyValueCell={kind:'value',value:result,unit:'margin',provenance,focusable:true,
      availability:!compatible?'not-connected':result===null?'not-calculable':choice?.origin==='REAL'?'observed':'provisional',
      emptyLabel:compatible&&result===null?'No calculable':'Pendiente'};
    return {month,compatible,amount,sale,cell};
  });
  // Reuse V1's monetary aggregation helper only after incompatible points have been removed.
  const validated = ready ? {...accounting!, months:accounting!.months.filter(p=>monthly.some(m=>m.month===p.month&&m.compatible))} : null;
  const sales=monthly.map(m=>({month:m.month,value:m.sale}));
  const periodCell=(period:PlanningPeriod):MonthlyValueCell=>{
    const total=accountingMarginPeriod(validated,scope.year,sales,period),complete=total.count===total.expected;
    const included=monthly.filter(m=>total.months.includes(m.month));
    const expected=monthly.filter(m=>period==='year'||(period===1?m.month<=6:m.month>6));
    return {kind:'value',unit:'margin',value:complete?total.value:null,focusable:true,
      emptyLabel:complete?'No calculable':'Pendiente',availability:!complete?'partial':total.value===null?'not-calculable':'calculated',
      provenance:FORMULA+' '+(period==='year'?'Total '+scope.year:'H'+period+' '+scope.year)+'. '
        +total.count+'/'+total.expected+' meses compatibles. Margen contable: '+(total.amount??'pendiente')+' MM CLP. Venta neta: '+(total.sales??'pendiente')+' MM CLP. '
        +(complete ? total.sales===0 ? 'No calculable: denominador agregado cero. ' : 'Período completo; suma de importes antes de calcular el porcentaje. '
          : 'No se publica un porcentaje parcial como total completo. Meses pendientes: '+expected.filter(m=>!m.compatible).map(m=>m.month).join(', ')+'. ')
        +included.map(m=>m.cell.provenance).join(' ')};
  };
  return {id:'accounting-margin',label:'Margen Contable (%)',unit:'%',hideUnit:true,kind:'calculated',description:FORMULA,
    cells:monthly.map(m=>m.cell),periodCells:{1:periodCell(1),2:periodCell(2),year:periodCell('year')}};
}
