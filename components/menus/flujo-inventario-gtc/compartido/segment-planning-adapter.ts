import type { MonthlyGridCell, MonthlyGridRow, MonthlyReferenceRow, MonthlyValueCell } from './monthly-planning-grid';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { PlanningPeriod, SemesterRule } from './semester-totals';
import { calculatePlanningFinancialDays, planningFinancialDaysCell, planningFinancialPeriodCells } from './planning-financial-days';
import { createSegmentPlanningExplanation } from './segment-planning-presentation';
import type { SegmentPlanningExplanation } from './segment-planning-presentation';
import type { ReconstructionOptions, ReconstructionScope } from './segment-reconstruction-2026';
import { SEGMENT_TOLERANCE, SEGMENT_EVIDENCE_LABELS } from './segment-reconstruction-2026';
import type { reconstruct2026Segment, SegmentReconstructionData, ReconstructionMonth } from './segment-reconstruction-2026';

export type SegmentReconstructionResult = ReturnType<typeof reconstruct2026Segment>;
export type SegmentEditField = 'opening' | 'sales' | 'margin' | 'cost' | 'receipts' | 'adjustments';
export interface SegmentLocalControls {
  draft: (month: number, field: SegmentEditField) => string | undefined;
  edit: (month: number, field: SegmentEditField, raw: string) => void;
  restore: (month: number, field: SegmentEditField) => void;
}
export interface SegmentPlanningInput {
  result: SegmentReconstructionResult | null; data: SegmentReconstructionData | null;
  scope?: ReconstructionScope; options?: ReconstructionOptions; explanation?: SegmentPlanningExplanation;
  simulation: boolean; businessDisclosure?: { expanded:(field:'sales'|'margin'|'cost')=>boolean; toggle:(field:'sales'|'margin'|'cost')=>void }; message?: string; local?: SegmentLocalControls; referenceVisible?: boolean;
}
const format = (n: number | null) => n === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(n);
const descriptions: Record<string, string> = {
  sales: 'Venta del segmento: histórico comercial o distribución estimada de REAL agregado / forecast. Por negocio conserva el mismo universo.',
  variation: '((Venta del segmento / venta de la Colección equivalente del año anterior) - 1) × 100. Solo INVIERNO con INVIERNO o VERANO con VERANO, misma Marca/Clase/Género/Tipo y mes.',
  margin: 'Margen del segmento calculado desde sus propias ventas y costos; los totales no promedian porcentajes.',
  opening: 'Apertura estimada o arrastre del mismo segmento. Un arrastre parcial conserva movimientos pendientes; no es stock físico certificado.',
  receipts: 'Ingreso estimado del segmento desde la Colección. Género candidato no certificado y Tipo estimado según supuesto activo.',
  adjustments: 'Ajuste financiero modelado con la participación estimada de apertura. No es un movimiento físico observado; los costos de distintas fuentes no se compensan en esta fila.',
  cost: 'Costo comercial real del segmento o costo proyectado asignado; sin reescalar al costo financiero.',
  closing: 'Stock final estimado = apertura + ingresos + ajuste financiero modelado - costo comercial. Un subtotal parcial nunca se muestra como cierre.',
  'financial-days': 'DÍAS FINANCIEROS ESTIMADOS: cierre completo del escenario / (costo acumulado enero–mes / (30 × mes)). No certifica stock físico.',
  'coverage-days': 'Días cobertura: fórmula pendiente de definición.',
  gmroi: 'GMROI: fórmula pendiente de definición.',
};
export function adaptSegmentPlanningRows(base: MonthlyGridRow[], input: SegmentPlanningInput): MonthlyGridRow[] {
  const months = input.result?.months ?? [];
  const explanation=input.explanation??createSegmentPlanningExplanation(input.data,input.result,input.simulation,input.scope,input.options);
  const versions = Object.entries(input.data?.sources ?? {}).map(([k, v]) => k + ': ' + v.version).join(' · ');
  const isActual = (m: ReconstructionMonth) => m.origin.startsWith('REAL COMERCIAL');
  const reconciled = (m: ReconstructionMonth) => m.financialDifference !== null && Math.abs(m.financialDifference) <= SEGMENT_TOLERANCE;
  const read = (id: string, m: ReconstructionMonth): number | null => {
    if (!input.simulation && (!isActual(m) || !['sales', 'margin', 'cost', 'variation'].includes(id))) return null;
    switch (id) {
      case 'sales': return m.sales;
      case 'margin': return m.margin;
      case 'variation': return m.variation;
      case 'opening': return m.opening;
      case 'receipts': return m.assignedReceipts;
      case 'cost': return m.cost;
      case 'adjustments': return m.adjustmentsAttributed;
      case 'closing': return m.closing ?? (input.result?.fullScenario ? null : m.operational);
      default: return null;
    }
  };
  const provenance = (id: string, m?: ReconstructionMonth) => {
    if (!m) return months.length ? descriptions[id] ?? 'Datos de la selección activa.' : input.message ?? 'PENDIENTE · Consultando el segmento.';
    const state=m.states?.[id as keyof NonNullable<ReconstructionMonth['states']>];
    const amount=id==='financial-days'?calculatePlanningFinancialDays(daysRows,2026,m.month).value:read(id,m);
    const display=explanation.describe(id,m,amount);
    const stateNote=(amount!==null&&state?SEGMENT_EVIDENCE_LABELS[state.evidence]+'. ':'')+display.reason+' '
      +(state?.reconciliation==='unreconciled'?'NO CONCILIADO. ':'')
      +(state?.warnings.length?'ADVERTENCIA: '+state.warnings.join(' ')+'. ':'')
      +(state?'Cobertura: '+state.months.join(', ')+'; faltantes: '+(state.missingMonths.join(', ')||'ninguno')+'. ':'');
    const anchorNote = input.result?.anchor && input.result.anchor.month > 1 ? input.result.anchorOrigin + ' ' : '';
    const frameNote=m.stockFrameMonth!==null?'Tramo activo desde '+m.stockFrameMonth+'/2026. ':'';
    const common = stateNote+frameNote+anchorNote+m.origin+'. '+(['sales','margin','cost','variation'].includes(id)?'':m.receiptsOrigin+'. ')+'Fuentes: '+versions;
    if (id === 'closing') return (amount===null?'Cierre completo pendiente. ':'STOCK ESTIMADO. ')+'Apertura: ' + format(m.opening) + '; ingresos: ' + format(m.assignedReceipts)
      + '; ajuste financiero modelado: ' + format(m.adjustmentsAttributed) + '; costo comercial: ' + format(m.cost)
      + ' MM$. Cierre = apertura + ingresos + ajustes - costo. Saldo operativo estimado antes de ajustes: ' + format(m.operational)
      + ' MM$. Subtotal parcial (no es cierre): ' + format(m.partial) + ' MM$. '
      + (m.closing === null ? 'Cierre completo pendiente. ' : 'Todos los componentes del escenario determinados. ')
      + 'El reparto matemático no acredita conciliación física. Diferencia de Colección publicada menos modelo: '
      + format(m.modelledCollectionDifference) + ' MM$. ' + m.adjustmentOrigin + '. ' + m.diagnostics.join(' ') + ' ' + common;
    if (id === 'opening' && amount===null) return common;
    if (id === 'opening') return (m.openingState === 'partial-carry' ? 'ARRASTRE PARCIAL: omite movimientos pendientes; no implica inventario estable.' :
      m.openingState === 'anchor-estimated' ? 'Apertura ESTIMADA desde anclaje financiero posterior; '
        +(months.some(row=>row.retroactive?.status==='recovered')?'la recuperación pre-ancla se identifica por separado.':'sin reconstruir meses anteriores.') :
      m.openingState === 'operational-carry' ? 'Arrastre del cierre estimado anterior del mismo segmento; no es stock físico certificado.' :
      'Apertura ESTIMADA; no es stock físico observado.') + ' ' + common;
    if (id === 'adjustments') return (amount===null?'Ajuste del segmento pendiente de atribución. ':m.adjustmentOrigin) + ' Total de Colección: ' + format(m.adjustmentTotal)
      + ' MM$. Asignado al segmento: ' + format(m.adjustmentsAttributed) + '; pendiente conjunto: ' + format(m.adjustmentPending)
      + ' MM$. Diferencia costo comercial menos financiero (separada, no incorporada al ajuste): ' + format(m.financialCostDifference)
      + ' MM$. ' + m.diagnostics.join(' ') + ' ' + common;
    if (id === 'variation') return stateNote+m.variationOrigin;
    if (id === 'coverage-days' || id === 'gmroi') return stateNote+descriptions[id];
    return descriptions[id] + ' ' + common + (m.forecastTreatment ? ' Mix positivo: costo positivo ' + format(m.forecastTreatment.positiveCost) + '; costo negativo excluido SOLO del ponderador ' + format(m.forecastTreatment.negativeCost) + '; neto original ' + format(m.forecastTreatment.netCost) + ' MM$; ' + m.forecastTreatment.negativeSegments + ' segmentos negativos. Los datos observados no se alteraron.' : '');
  };
  const daysRows = months.map(m => ({ year:2026,month:m.month,closing:input.simulation && (input.result?.fullScenario || reconciled(m)) ? m.closing : null,cost:m.cost }));
  const unitFor = (id: string): MonthlyValueCell['unit'] => id === 'variation' ? 'percent' : id === 'margin' ? 'margin' : id === 'financial-days' || id === 'coverage-days' ? 'days' : 'money';
  const val = (amount:number|null,id:string,m?:ReconstructionMonth):MonthlyValueCell => ({kind:'value',context:'segment',value:amount,unit:unitFor(id),focusable:true,
    emptyLabel:m?explanation.describe(id,m,amount).label:id==='variation'?'No comparable':'Pendiente',negative:amount!==null&&amount < (unitFor(id)==='money' ? -SEGMENT_TOLERANCE : 0),provenance:provenance(id,m),
    testId:'segment-'+id+'-'+(m?.month??'')});
  const series = (field:string) => Array.from({length:12},(_,i)=>({month:i+1,value:months[i]?read(field,months[i]):null}));
  const names=[...new Map(months.flatMap(m=>m.businesses).map(b=>[JSON.stringify(b.name),b])).values()];
  return base.map(row=>{
    const id=row.id,unit=unitFor(id);
    const cells:MonthlyGridCell[]=Array.from({length:12},(_,i)=>{
      const m=months[i];if(!m)return val(null,id);
      if(id==='financial-days')return {context:'segment',...planningFinancialDaysCell(calculatePlanningFinancialDays(daysRows,2026,m.month)),provenance:provenance(id,m)+'. '+calculatePlanningFinancialDays(daysRows,2026,m.month).description};
      const amount=read(id,m);
      const canEdit=input.simulation&&input.local&&(id==='opening'?m.stockAnchor!==null:
        id==='margin'?m.editable.cost&&m.sales!==null&&m.sales>0:
        id==='sales'||id==='cost'||id==='receipts'||id==='adjustments'?m.editable[id]:false);
      if(canEdit){
        const field=id as SegmentEditField,raw=input.local!.draft(m.month,field);
        return {kind:'editable',props:{label:row.label+' '+m.month+'/2026 · segmento',unit:unit==='margin'?'margin':unit==='percent'?'percent':'money',
          value:raw??amount??'',exactValue:amount,min:id==='adjustments'?undefined:0,max:id==='margin'?100:undefined,manual:raw!==undefined,
          origin:provenance(id,m)+' · Edición solo local; no modifica el plan agregado ni otros segmentos.',
          onChange:raw=>input.local!.edit(m.month,field,raw),onRestore:raw!==undefined?()=>input.local!.restore(m.month,field):undefined,
          restoreLabel:'Restaurar '+row.label+' '+m.month+'/2026 · segmento'}};
      }
      return val(amount,id,m);
    });
    let semester:SemesterRule|undefined;
    if(id==='margin')semester={rule:'margin',sales:series('sales'),cost:series('cost')};
    else if(id==='variation')semester={rule:'variation',sales:series('sales'),reference:Array.from({length:12},(_,i)=>({month:i+1,value:months[i]?.variationReferenceSales}))};
    else if(id==='opening'||id==='closing')semester={rule:id,values:series(id)};
    else if(['sales','receipts','adjustments','cost'].includes(id))semester={rule:'sum',values:series(id)};
    const period=(p:PlanningPeriod):MonthlyValueCell=>{
      const total=p==='year'?calculateAnnual(semester):calculateSemester(semester,p);
      const ms=p===1?months.slice(0,6):p===2?months.slice(6):months;
      const bound=id==='opening'?(p===2?months[6]:months[0]):p===1?months[5]:months[11];
      const partialOpening=id==='opening'&&bound?.openingState==='partial-carry';
      return {...val(partialOpening?null:total.value,id,bound),emptyLabel:partialOpening?'Parcial':id==='variation'?'No comparable':id==='opening'&&input.result?.anchor&&input.result.anchor.month>1&&total.value===null?'Pendiente':total.status==='partial'?'Parcial':'Pendiente',
        provenance:(id==='closing'&&bound?.retroactive?.status==='recovered'&&total.value!==null
          ?'Cierre del período retroestimado desde anclaje posterior. No implica reconstrucción completa del período. ':'')+(id==='closing'&&p!==1&&total.value!==null&&months.some(m=>m.closing===null)?'Cierre de diciembre estimado desde el último tramo respaldado. No implica reconstrucción completa del año. ':'')+(total.status==='partial'&&['sales','cost','receipts','adjustments','margin'].includes(id)?'Total incompleto. Existen meses sin registros o sin atribución suficiente: '+ms.filter(m=>id==='margin'?read('sales',m)===null||read('cost',m)===null:read(id,m)===null).map(m=>m.month).join(', ')+'. ':'')+(partialOpening?'Apertura del período arrastrada desde un subtotal parcial; no es un saldo completo. ':'')+total.description+'. '+(input.result?.reanchors.length?'Reconstrucción por tramos; un cierre disponible no acredita el año completo. ':'')+ms.map(m=>m.month+'/2026: '+provenance(id,m)).join(' | ')};
    };
    const businessField=id==='sales'||id==='cost'||id==='margin'?id:null;
    const disclosure=businessField&&input.businessDisclosure&&row.disclosure?{...row.disclosure,expanded:input.businessDisclosure.expanded(businessField),onToggle:()=>input.businessDisclosure!.toggle(businessField)}:businessField?row.disclosure:undefined;
    const breakdown:MonthlyReferenceRow[]=businessField&&disclosure?.expanded?names.map(b=>{
      const get=(m:ReconstructionMonth):number|null=>{
        if(!input.simulation&&!isActual(m))return null;
        const found=m.businesses.find(x=>x.name===b.name);
        return found?found[businessField]:m.businessComplete&&businessField!=='margin'?0:null;
      };
      const businessSeries=(field:'sales'|'cost')=>months.map(m=>({month:m.month,value:(!input.simulation&&!isActual(m))?null:m.businesses.find(x=>x.name===b.name)?.[field]??(m.businessComplete?0:null)}));
      return {id:'segment-business-'+id+'-'+JSON.stringify(b.name),label:b.label,note:b.classificationPending?'Pendiente de clasificación; importe conservado':'Solo lectura · segmento',
        hierarchy:true,attributes:{'data-business-detail':b.name??'__MISSING__','data-business-indicator':businessField},
        cells:months.map(m=>({...val(get(m),id),emptyLabel:explanation.describe(id,m,get(m)).label,
          provenance:m.businesses.find(x=>x.name===b.name)?.origin??(get(m)===0?'Cero del desglose calculado dentro del total comercial identificado; no es un cero registrado específicamente para este negocio.':explanation.describe(id,m,get(m)).reason)})),
        semester:businessField==='margin'?{rule:'margin',sales:businessSeries('sales'),cost:businessSeries('cost')}:{rule:'sum',values:months.map(m=>({month:m.month,value:get(m)}))}};
    }):[];
    if(id==='sales'&&input.referenceVisible)breakdown.push({id:'segment-reference-sales',label:'Referencia 2025 · misma selección',
      cells:months.map(m=>({...val(m.referenceSales,'sales'),provenance:m.referenceOrigin})),
      semester:{rule:'sum',values:months.map(m=>({month:m.month,value:m.referenceSales}))}});
    return {...row,kind:cells.some(c=>c.kind==='editable')?'editable':'calculated',description:provenance(id),cells,semester,
      periodCells:id==='financial-days'?Object.fromEntries(Object.entries(planningFinancialPeriodCells(m=>calculatePlanningFinancialDays(daysRows,2026,m))).map(([key,cell])=>[key,{...cell,context:'segment' as const,provenance:descriptions['financial-days']+' '+cell.provenance}])):{1:period(1),2:period(2),year:period('year')},
      disclosure,breakdown,
      breakdownNote:businessField?'Datos exclusivos del segmento. '+(months.some(m=>!m.businesses.length)?'Sin desglose en meses: '+months.filter(m=>!m.businesses.length).map(m=>m.month).join(', ')+'. ':'Desglose comercial disponible en los doce meses. ')+'Los pendientes de clasificación conservan sus importes; nunca muestran el total Marca/Clase.':undefined,
      references:undefined};
  });
}
