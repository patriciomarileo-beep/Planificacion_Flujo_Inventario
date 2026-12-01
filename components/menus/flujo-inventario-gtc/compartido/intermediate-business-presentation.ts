import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { commercialBusinessNames } from './commercial-distribution';
import { observedBusinessRows } from './observed-inventory-presentation';
import { selectedIntermediateBusinesses } from './intermediate-business-distribution';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { IntermediateBusinessPresentation } from './intermediate-business-session';
import type { ObservedBusinessDisclosures } from './observed-inventory-presentation';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { SemesterRule } from './semester-totals';

const ids = ['sales','margin','cost'] as const;
type Measure = typeof ids[number];
const hasValue = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const value = (row: MonthlyGridRow | undefined, month: number) => { const c=row?.cells[month-1];return c?.kind==='value'?c.value??null:null; };

/** Blend existing observed child cells with selections from one already-computed matrix. No allocation here. */
export function intermediateBusinessRows(rows: MonthlyGridRow[], scope: GtcHistoryFilters, snapshot: ObservedPlanningSnapshot | null,
  controls: ObservedBusinessDisclosures, state: IntermediateBusinessPresentation, commercialRevision: string | null): MonthlyGridRow[] {
  if(scope.year!==2026||scope.collection!==GTC_ALL)return observedBusinessRows(rows,scope,snapshot,controls);
  const s=snapshot?.brand===scope.brand&&snapshot.className===scope.className&&snapshot.year===scope.year?snapshot:null;
  const source=state.matrix;
  const compatible=!!source&&source.context.brand===scope.brand&&source.context.className===scope.className&&source.context.year===scope.year
    &&source.revisions.snapshot===s?.revision&&source.revisions.commercial===commercialRevision&&!['loading','error','incompatible'].includes(source.state);
  const matrix=compatible&&!state.loading&&!state.error?source:null;
  const selected=[10,11,12].map(month=>matrix?selectedIntermediateBusinesses(matrix,scope,month):null);
  const match=(raw:string|null,encoded:string)=>encoded===GTC_ALL||JSON.stringify(raw)===encoded;
  const historyNames=[...new Set(s?.commercialBusinesses.filter(r=>match(r.gender,scope.gender)&&match(r.type,scope.type)).map(r=>r.business??null)??[])];
  const futureNames=[...new Set(selected.flatMap(m=>m?.businesses.map(b=>b.business)??[]))];
  const aliases=new Map<string|null,string|null>(),ambiguous=new Set<string|null>();
  const names=[...historyNames];
  for(const name of futureNames){
    const matches=historyNames.filter(old=>commercialBusinessNames(name).includes(old));
    if(matches.length>1){matches.forEach(n=>ambiguous.add(n));continue;}
    const display=matches.length===1?matches[0]:name;
    if(aliases.has(display)&&aliases.get(display)!==name){ambiguous.add(display);continue;}
    aliases.set(display,name);if(!names.includes(display))names.push(display);
  }
  const observed=observedBusinessRows(rows,scope,s,controls,names);
  let expandedHistory:MonthlyGridRow[]|undefined;
  const fullObserved=()=>expandedHistory??=observedBusinessRows(rows,scope,s,{...controls,sales:true,cost:true},names);
  const unavailable=state.error??source?.reason??(!compatible&&source?'Matriz de otro contexto o revisión incompatible.':'Detalle comercial por Negocio pendiente.');
  return observed.map(row=>{
    if(!ids.includes(row.id as Measure))return row;
    const id=row.id as Measure;
    const records=selected.flatMap(m=>m?.businesses??[]),available=records.some(b=>hasValue(b[id]));
    const partial=selected.some(m=>m?.state==='partial'||m?.state==='pending');
    const explanation=state.loading?'Cargando el detalle comercial compatible por Negocio…':state.error?'Detalle por Negocio no disponible: '+state.error
      :ambiguous.size?'Desglose proyectado pendiente por equivalencias de Negocio ambiguas; consulta la procedencia.'
      :available?'Desglose proyectado estimado según la participación mensual por Negocio.'+(partial?' Subtotal comercial parcial.':'')
      :source?.state==='incompatible'?'Desglose proyectado incompatible: '+source.reason
      :'Desglose proyectado pendiente; consulta la procedencia de las celdas.';
    const businessRows=row.breakdown?.map((child,index)=>{
      const name=names[index],futureName=aliases.get(name),cells=[...child.cells];
      const future=selected.map((selection,k)=>{
        const month=k+10,b=ambiguous.has(name)?undefined:selection?.businesses.find(r=>r.business===(futureName===undefined?name:futureName));
        const originalSale=value(rows.find(r=>r.id==='sales'),month),originalCost=value(rows.find(r=>r.id==='cost'),month);
        const frame=matrix?.months.find(m=>m.month===month),parts=frame?.rows.filter(r=>r.business===(futureName===undefined?name:futureName));
        const shares=parts?.[0],amount=b?.[id]??null,reason=ambiguous.has(name)?'Equivalencia de Negocio ambigua; no se duplica ni atribuye el importe.':b?.reasons[id]??frame?.reason??unavailable;
        const compatibleMargin=!!b&&JSON.stringify(b.includedSalesGT)===JSON.stringify(b.includedCostGT);
        const info=(v:number|null)=>v===null?'Pendiente':String(v);
        const provenance=(!b?reason+'. ':b.provenance+' ')
          +'Importe GT original: venta '+info(originalSale)+' MM CLP; costo '+info(originalCost)+' MM CLP. '
          +'Participación mensual del Negocio: venta '+(shares?.salesShare==null?'no definida':String(shares.salesShare*100)+' %')
          +'; costo '+(shares?.costShare==null?'no definida':String(shares.costShare*100)+' %')+'. '
          +'Importe atribuido: '+info(amount)+(id==='margin'?' % de margen comercial.':' MM CLP. ')
          +(b?'Universo comercial: '+b.includedSalesGT.length+' GT con venta y '+b.includedCostGT.length+' con costo, de '+b.selectedGT.length+' seleccionados. '
            +(b.partial?'Resultado parcial. ':'')+'Atribución provisional, no observada. Revisión '+b.revision+'. ':'')
          +(amount===null?'Motivo: '+reason:'');
        const cell:MonthlyValueCell={kind:'value',context:'segment',value:amount,unit:id==='margin'?'margin':'money',focusable:true,emptyLabel:'—',
          tooltipExplanation:(amount===null?'Pendiente: '+reason+'. ':'')
            +'Importe GT original: venta '+info(originalSale)+' MM CLP; costo '+info(originalCost)+' MM CLP. '
            +'Participación mensual: venta '+(shares?.salesShare==null?'no definida':String(shares.salesShare*100)+' %')
            +'; costo '+(shares?.costShare==null?'no definida':String(shares.costShare*100)+' %')+'. '
            +'Importe atribuido: '+info(amount)+(id==='margin'?' % de margen comercial. ':' MM CLP. ')
            +'Toolbox · '+(frame?.scenario??'escenario pendiente')+' / '+(frame?.origin??'origen pendiente')+' · Ejecución '+(frame?.executionDate??'pendiente')+'. '
            +'Método proporcional según la composición mensual general por Negocio; atribución GT/Negocio estimada y provisional. '
            +(b?.partial?'Subtotal comercial parcial. ':'')+'Revisión Toolbox '+(matrix?.revisions.toolbox??'pendiente')+'.',
          availability:state.loading?'loading':state.error?'source-error':amount!==null?b?.partial?'partial':'provisional':b?.availability[id]==='not-calculable'?'not-calculable':'not-connected',
          warning:amount!==null&&b?.partial?'Subtotal comercial parcial · Atribución provisional':undefined,provenance};
        cells[month-1]=cell;
        return{b,compatibleMargin};
      });
      const sales=selected.map((m,k)=>{const b=future[k].b;return{month:k+10,value:b?.sales??null}}),costs=selected.map((m,k)=>({month:k+10,value:future[k].b?.cost??null}));
      // Historical monetary series come from the original child rows of each measure, never from rendered percentages.
      const historical=(measure:'sales'|'cost')=>observed.find(r=>r.id===measure)?.breakdown?.find(c=>c.id===JSON.stringify([measure,name]));
      // Other disclosures may be closed: reuse the same observed builder without changing disclosure state.
      const monetary=(measure:'sales'|'cost')=>{
        let h=historical(measure);if(!h){h=fullObserved().find(r=>r.id===measure)?.breakdown?.find(c=>c.id===JSON.stringify([measure,name]));}
        return Array.from({length:9},(_,i)=>({month:i+1,value:h?.cells[i].kind==='value'?h.cells[i].value??null:null})).concat(measure==='sales'?sales:costs);
      };
      const spec:SemesterRule=id==='margin'?{rule:'margin',sales:monetary('sales'),cost:monetary('cost')}:{rule:'sum',values:cells.map((c,i)=>({month:i+1,value:c.kind==='value'?c.value??null:null}))};
      const periodCells={...child.periodCells};
      for(const p of[2,'year'] as const){
        const result=p==='year'?calculateAnnual(spec):calculateSemester(spec,p),incompatible=id==='margin'&&future.some(f=>f.b&&!f.compatibleMargin);
        const partial=future.some(f=>f.b?.partial),numeric=incompatible?null:result.value;
        periodCells[p]={kind:'value',context:'segment',value:numeric,unit:id==='margin'?'margin':'money',focusable:true,
          availability:incompatible||partial||result.status==='partial'?'partial':result.status==='available'?'provisional':result.status==='not-calculable'?'not-calculable':'not-connected',
          emptyLabel:incompatible||result.status==='partial'?'Parcial':'—',warning:partial?'Subtotal comercial parcial · Observado y atribuido':undefined,
          tooltipExplanation:'Acumulado comercial observado y atribuido estimadamente por Negocio. '+result.description
            +(incompatible?' Margen pendiente por universos de venta y costo incompatibles.':'')+(partial?' Subtotal comercial parcial.':'')+' Revisión Toolbox '+(matrix?.revisions.toolbox??'pendiente')+'.',
          provenance:'Acumulado comercial de meses observados y atribuciones estimadas por Negocio. '+result.description
            +(incompatible?' Universos de venta y costo incompatibles: margen acumulado pendiente.':'')+(partial?' Incluye subtotales comerciales parciales.':'')
            +' No se promedian porcentajes de margen. '+(matrix?.revision??unavailable)};
      }
      return{...child,cells,semester:spec,periodCells};
    });
    return{...row,breakdown:businessRows,breakdownNote:explanation};
  });
}
