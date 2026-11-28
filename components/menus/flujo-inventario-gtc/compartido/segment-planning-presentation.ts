import { allocationWarnings } from './gtc-allocation-model';
import { collectionIdentity, openingSegmentWeights, forecastSegmentWeights, scenarioForecastSegmentWeights, COMPLETE_RECONSTRUCTION_OPTIONS } from './segment-reconstruction-2026';
import type { ReconstructionOptions, ReconstructionScope, ReconstructionMonth, SegmentReconstructionData, SegmentVariable } from './segment-reconstruction-2026';
import type { SegmentReconstructionResult } from './segment-planning-adapter';

export const SEGMENT_PRESENTATION_LABELS: Record<SegmentVariable,string> = {
  sales:'Venta neta',variation:'Variación vs. referencia',margin:'Margen',opening:'Stock inicial',receipts:'Ingresos',
  adjustments:'Ajustes',cost:'Salidas a costo',closing:'Stock final','financial-days':'Días Financieros','coverage-days':'Días Cobertura',gmroi:'GMROI',
};
export interface SegmentCellExplanation { label:string; reason:string }
const format=(n:number|null|undefined)=>n===null||n===undefined?'Pendiente':new Intl.NumberFormat('es-CL',{maximumFractionDigits:6}).format(n);
const present=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const decode=(s:string|undefined):string|null=>{try{return s===undefined?null:JSON.parse(s) as string|null;}catch{return null;}};

/** Read-only presentation metadata. Never feeds amounts, options or decisions back into the engine. */
export function createSegmentPlanningExplanation(data:SegmentReconstructionData|null,result:SegmentReconstructionResult|null,
  simulation:boolean,scope?:ReconstructionScope,options:ReconstructionOptions=COMPLETE_RECONSTRUCTION_OPTIONS) {
  const collection=decode(scope?.collection),gender=decode(scope?.gender),type=decode(scope?.type);
  const reference=result?.reference;
  const selectedYear=Number(/\/(\d{4})$/.exec(reference?.reference??'')?.[1]);
  const alternatives:Array<{reference:string;share:number;version:string;reason:string}>=[];
  if(data&&scope&&result&&result.share===null&&reference?.valid&&Number.isInteger(selectedYear)&&!data.errors.commercial) {
    const candidates=[
      openingSegmentWeights({...data,commercial:data.commercial.filter(r=>r.year<selectedYear)},scope,{...options,scenarioMode:'base',retrospective:false}),
      openingSegmentWeights(data,scope,{...options,scenarioMode:'base',firstMonth:7,lastMonth:11,retrospective:false}),
    ];
    for(const candidate of candidates) {
      const selected=candidate.weights.find(w=>w.gender===gender&&w.type===type);
      if(candidate.valid&&selected&&present(selected.share)&&selected.share>=0&&candidate.reference!==reference.reference
        &&!alternatives.some(a=>a.reference===candidate.reference))
        alternatives.push({reference:candidate.reference,share:selected.share,version:data.sources.commercial?.version??'No informada',
          reason:'Candidata no aplicada. Requiere aprobación metodológica para la composición conjunta, su fase comercial y período; modificaría otros segmentos.'});
    }
  }
  const referenceNote=result?'Referencia aplicada: '+(reference?.reference||reference?.reason||'No disponible')
    +'. Participación del segmento: '+(result.share===null?'sin participación; no equivale a 0%':format(result.share*100)+'%')
    +'. '+(reference?.retrospective?reference.reason+' ':'')+'Cobertura de segmentos actuales: '+result.coverage.coveredSegments+'/'+result.coverage.currentSegments
    +'. Versión comercial: '+(data?.sources.commercial?.version??'no disponible')+'. '
    +alternatives.map(a=>'Alternativa identificada: '+a.reference+'. '+a.reason).join(' '):'';
  const frames=new Map<number,ReturnType<typeof forecastSegmentWeights>>();
  const sourceError=(keys:string[])=>keys.flatMap(k=>data?.errors[k]?[k+': '+data.errors[k]]:[]);
  const actualRows=(m:ReconstructionMonth)=>scope&&data?data.commercial.filter(r=>r.year===2026&&r.month===m.month
    &&collectionIdentity(r.collection)===collectionIdentity(collection)&&r.gender===gender&&r.type===type):null;
  const noRecords=(m:ReconstructionMonth)=>Boolean(data&&!data.errors.commercial&&data.sources.commercial
    &&m.month<=9&&!m.origin.startsWith('REAL COMERCIAL')&&(actualRows(m)?.length??0)===0);
  const forecastReason=(m:ReconstructionMonth)=>{
    const errors=sourceError(['commercial','toolbox']);if(errors.length)return 'Fuente no disponible. '+errors.join(' ');
    if(!present(m.aggregateSales)||!present(m.aggregateCost))return 'Falta el agregado comercial de origen o una versión compatible de Toolbox para este mes. '+m.origin;
    if(!data)return 'Fuente comercial no disponible para evaluar el ponderador.';
    let frame=frames.get(m.month);if(!frame){frame=scope?scenarioForecastSegmentWeights(data,scope,options,m.month):forecastSegmentWeights(data,m.month,options.signedFlows,options.futureWeightMethod==='positive'&&!options.signedFlows);frames.set(m.month,frame);}
    if(!frame.valid)return 'Referencia de forecast rechazada por calidad o elegibilidad: '+frame.reason+'. '+m.reference;
    if(scope) {
      const same=frame.weights.filter(w=>collectionIdentity(w.collection)===collectionIdentity(collection));
      if(!same.length)return 'Existe información agregada, pero falta la Colección en la composición mensual seleccionada. '+m.reference;
      if(!same.some(w=>w.gender===gender&&w.type===type))return 'Existe información agregada, pero la composición comercial seleccionada no permite atribuir la proyección a este Género/Tipo. '
        +(gender??'Sin Género')+'/'+(type??'Sin Tipo')+' no aparece en '+m.reference+'.';
    }
    return 'Existe información agregada, pero falta un ponderador válido para atribuir la proyección al segmento. '+m.reference;
  };
  const forecastQualityNote=(m:ReconstructionMonth)=>{
    if(m.month<10||m.origin.startsWith('REAL COMERCIAL'))return '';
    const selected=Number(/\/(\d{4})\s*→/.exec(m.reference)?.[1]);
    const warnings=allocationWarnings(2025,m.month);
    return selected<2025&&warnings.length?' Referencia de '+selected+' utilizada por la política vigente de calidad: '+m.month
      +'/2025 tiene advertencias generales. No se desactivan ni se extienden validaciones específicas. '+warnings.join(' '):'';
  };
  const stockReason=(m:ReconstructionMonth)=>{
    const errors=sourceError(['financial','original','commercial']);if(errors.length)return 'Fuentes necesarias no disponibles. '+errors.join(' ');
    if(reference&&!reference.valid)return 'Referencia histórica rechazada: '+reference.reason+'. '+referenceNote;
    if(result?.share===null)return 'No existe una participación histórica válida para este Género/Tipo dentro de la referencia seleccionada. '
      +'El inventario de la Colección está disponible como control cuando está respaldado; falta una participación para atribuirlo al segmento. '+referenceNote;
    if(m.retroactive&&m.retroactive.status!=='recovered')return 'Reconstrucción retroactiva detenida: '+m.retroactive.reason
      +(m.retroactive.closingReference!==null?' Extremo referencial auxiliar: '+format(m.retroactive.closingReference)+' MM$; no es un cierre completo.':'')+' '+referenceNote;
    if(result?.anchor&&m.month<result.anchor.month)return 'El inventario segmentado no tiene apertura respaldada para este período. '
      +(result.months.some(row=>row.retroactive?.status==='recovered')?'El anclaje principal está en ':'La simulación comienza en ')
      +new Intl.DateTimeFormat('es-CL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,result.anchor.month-1,1)))
      +' de 2026; los meses anteriores solo se recuperan con componentes completos. '+referenceNote;
    if(!result?.anchor)return 'No existe una apertura financiera respaldada para iniciar esta reconstrucción. '+referenceNote;
    return 'Hay información disponible, pero faltan componentes para calcular el resultado completo: '+m.missing.join('; ')+'. '+referenceNote;
  };
  const describe=(id:string,m:ReconstructionMonth,amount:number|null):SegmentCellExplanation=>{
    const field=id as SegmentVariable,state=m.states?.[field];
    const errors=sourceError(id==='sales'||id==='cost'||id==='margin'||id==='variation'?['commercial',...(m.month>=10?['toolbox']:[])]
      :id==='receipts'?['receipts','financial','original','commercial',...(options?.futurePlanMode==='saved'?['plan']:[])]:['financial','original','commercial']);
    if(id==='coverage-days'||id==='gmroi')return{label:'Pendiente',reason:'Indicador pendiente de definición metodológica.'};
    if(!simulation&&(!m.origin.startsWith('REAL COMERCIAL')||!['sales','cost','margin','variation'].includes(id)))
      return{label:'Pendiente',reason:'Modo Datos identificados: las estimaciones del escenario no se muestran. Los movimientos observados se conservan.'};
    if(id==='variation')return{label:'No comparable',reason:m.variationOrigin};
    if(amount===null&&errors.length)return{label:'Pendiente',reason:'Fuente no disponible o error de lectura. '+errors.join(' ')};
    if(['sales','cost','margin'].includes(id)) {
      if(amount===null&&noRecords(m))return{label:'—',reason:'Sin registros comerciales para esta selección y mes en la fuente consultada. No equivale a venta cero; la cobertura no está certificada.'};
      if(amount===null&&m.month>=10&&!m.origin.startsWith('REAL COMERCIAL'))return{label:'Pendiente',reason:forecastReason(m)};
      if(amount===null)return{label:state?.evidence==='partial'?'Parcial':'Pendiente',reason:id==='margin'&&m.sales===0
        ?'Margen porcentual no calculable con venta neta cero.':state?.reason??'Importe comercial inválido o incompleto; no se interpreta como ausencia de registros.'};
      return{label:'Pendiente',reason:(m.origin.startsWith('REAL COMERCIAL')?(amount===0&&id!=='margin'
        ?'Importe cero registrado en la fuente comercial. Puede existir compensación entre movimientos; no demuestra ausencia de transacciones.'
        :id==='margin'?'Margen calculado desde la venta y el costo observados del mismo segmento.':'Histórico comercial observado; signo e importe originales conservados.')
        :'Valor estimado mediante distribución comercial. No es REAL observado del segmento. '+m.origin+forecastQualityNote(m))+'.'};
    }
    if(id==='opening') {
      if(amount===null)return{label:'Pendiente',reason:stockReason(m)};
      if(m.retroactive?.status==='recovered')return{label:'Pendiente',reason:'Estimación retroactiva desde anclaje posterior '
        +m.retroactive.anchorMonth+'/2026. Apertura = cierre ('+format(m.closing)+') - ingresos ('+format(m.assignedReceipts)
        +') - ajustes financieros modelados ('+format(m.adjustmentsAttributed)+') + costo comercial ('+format(m.cost)+') MM$. '
        +m.retroactive.warnings.join(' ')+' '+referenceNote};
      return{label:'Pendiente',reason:(m.openingState==='partial-carry'
        ?'Arrastre parcial: omite movimientos pendientes y no implica inventario estable. '+m.missing.join('; ')
        :m.stockAnchor?'Apertura estimada desde saldo financiero de Colección y participación histórica.'
        :'Arrastre del cierre estimado anterior del mismo segmento.')+' '+referenceNote};
    }
    if(id==='closing') {
      if(amount===null)return{label:m.partial!==null?'Parcial':'Pendiente',reason:(m.partial!==null
        ?'Hay información disponible, pero faltan componentes para calcular el resultado completo. Subtotal parcial: '+format(m.partial)+' MM$; no es un cierre. ':'')+stockReason(m)};
      if(m.retroactive?.status==='recovered')return{label:'Pendiente',reason:'Estimación retroactiva desde anclaje posterior '
        +m.retroactive.anchorMonth+'/2026. El cierre se infiere de la apertura estimada del mes siguiente, bajo continuidad mensual validada. '
        +'No corresponde a stock físico observado. '+m.retroactive.warnings.join(' ')+' '+referenceNote};
      return{label:'Pendiente',reason:(m.closing===null?'Saldo operativo estimado antes de ajustes no atribuidos; no es cierre financiero conciliado.'
        :'Stock final estimado con todos los componentes del escenario determinados; no certifica inventario físico.')+' '+referenceNote};
    }
    if(id==='receipts'||id==='adjustments') {
      const origin=id==='receipts'?m.receiptsOrigin:m.adjustmentOrigin;
      if(amount===null)return{label:'Pendiente',reason:(result?.share===null?stockReason(m):'Falta atribución completa del '+(id==='receipts'?'ingreso':'ajuste financiero')+' del segmento. ')+origin};
      if(id==='receipts'&&m.manual.receipts===undefined&&m.receiptDecision?.kind==='seasonal-zero')
        return{label:'Pendiente',reason:m.receiptDecision.origin};
      if(id==='receipts'&&m.manual.receipts===undefined&&m.receiptDecision?.kind==='historical'&&m.receiptTotal===0)
        return{label:'Pendiente',reason:'Ingreso estimado desde un cero registrado en la referencia histórica; no es un cero observado del mes actual. '+m.receiptsOrigin};
      if(id==='receipts'&&m.manual.receipts===undefined&&(m.receiptDecision?.kind==='observed'||m.receiptDecision?.kind==='observed-partial'))
        return{label:'Pendiente',reason:m.receiptDecision.origin+' La atribución a Género/Tipo sigue siendo estimada, no recepción física observada por Tipo.'};
      return{label:'Pendiente',reason:(amount===0?'Cero utilizado como supuesto del escenario financiero. No representa una observación física certificada. '
        :id==='receipts'?'Ingreso estimado del segmento; no recepción física certificada. ':'Ajuste financiero estimado; no movimiento físico observado. ')+origin+'. '+referenceNote};
    }
    if(id==='financial-days')return{label:'Pendiente',reason:amount===null
      ?(m.closing!==null?'Existe un cierre estimado, pero faltan costos acumulados desde enero para calcular el indicador. ':'')
        +'Días Financieros pendientes: se requiere cierre completo y costo acumulado de enero al mes, sin completar ausencias con cero. '
        +(state?.reason??'')+' '+(m.closing===null?stockReason(m):'')
      :'DÍAS FINANCIEROS ESTIMADOS. Se conserva la fórmula original y la cobertura del costo acumulado desde enero.'};
    return{label:'Pendiente',reason:state?.reason??'Información insuficiente para este concepto.'};
  };
  const monthNotes=(m:ReconstructionMonth)=>{
    const values:Record<SegmentVariable,number|null>={sales:m.sales,variation:m.variation,margin:m.margin,opening:m.opening,receipts:m.assignedReceipts,
      adjustments:m.adjustmentsAttributed,cost:m.cost,closing:m.closing??(result?.fullScenario?null:m.operational),'financial-days':m.days,'coverage-days':null,gmroi:null};
    return (Object.keys(SEGMENT_PRESENTATION_LABELS) as SegmentVariable[]).map(id=>({id,name:SEGMENT_PRESENTATION_LABELS[id],...describe(id,m,values[id])}));
  };
  return{describe,referenceNote,alternatives,monthNotes};
}
export type SegmentPlanningExplanation=ReturnType<typeof createSegmentPlanningExplanation>;
