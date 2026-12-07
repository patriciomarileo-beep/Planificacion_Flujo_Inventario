import { businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { attributeBusinessProportions } from './intermediate-business-proportions';
import { reconcileBusinessAmount, pendingBusinessReconciliation } from './intermediate-business-reconciliation';
import { quantizeInventorySource } from './inventory-distribution-money';
import { scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { ScenarioCommercialPoint } from './planning-scenario-commercial-model';
import type { PlanningScenario, ScenarioAction } from './planning-scenario-model';
import type { ScenarioBusinessScope, ScenarioBusinessLine, ScenarioBusinessValue, ScenarioBusinessCheck } from './planning-scenario-business-model';

const fieldLedger = (field:'sales'|'cost') => field==='sales'?'salesLedger':'costLedger';
const at = (line:ScenarioBusinessLine, month:number) => line.months.find(p=>p.month===month)!;
const projected = (scope:ScenarioBusinessScope, business:string|null) => scope.lines.find(l=>l.mapped&&l.projectionBusiness===business);
const finite = (v:number|null):v is number => v!==null&&Number.isFinite(v);
function effectiveValue(base:ScenarioBusinessValue,sales:number|null,cost:number|null,reason:string|null,provenance:string,partial=false):ScenarioBusinessValue {
  const compatible=scenarioCanonical(base.includedSalesGT)===scenarioCanonical(base.includedCostGT);
  const margin=compatible?businessPlanTotals([{name:null,sales,cost,margin:null}]).margin:null;
  return {...base,sales,cost,margin,marginAmount:compatible&&sales!==null&&cost!==null?sales-cost:null,
    partial:base.partial||partial||sales===null||cost===null,
    reason:reason??(margin===null?'Margen pendiente por componentes incompatibles o venta cero.':null),provenance,source:'effective'};
}
/** Single dependency update inside F.9.2A's existing atomic command/replay. No independent per-view distribution. */
export function updateScenarioBusinesses(next:PlanningScenario,action:ScenarioAction,operationId:string) {
  const state=next.businessDistribution;
  if(!state||!next.commerce||!('month'in action))return;
  const month=action.month,commercial=next.commerce.months.find(m=>m.month===month)!;
  const changes=commercial.groups.filter(p=>{
    const old=state.gt.find(g=>g.id===p.id&&g.month===month);
    return old&&(old.salesLedger!==p.salesLedger||old.costLedger!==p.costLedger);
  });
  state.lastUpdatedGT=changes.map(p=>p.id);
  if(!changes.length)return;
  scenarioAssert(month>10,'business-historical','No se redistribuyen históricos ni octubre REAL.');
  const frame=state.originalMatrix.months.find(m=>m.month===month);
  scenarioAssert(frame,'business-source-month','No existe el mes original validado.');
  for(const group of changes) {
    const scope=state.scopes.find(s=>s.id===group.id),baseScope=state.originals.scopes.find(s=>s.id===group.id);
    scenarioAssert(scope&&baseScope,'business-scope','El Tipo no pertenece al universo original por Negocio.');
    const oldGT=state.gt.find(g=>g.id===group.id&&g.month===month)!;
    for(const line of scope.lines) {
      const baseLine=baseScope.lines.find(l=>l.id===line.id)!,base=at(baseLine,month).value,current=at(line,month).value;
      const row=line.mapped?frame.rows.find(r=>r.id===group.id&&r.business===line.projectionBusiness):null;
      const failures:string[]=[];
      const assign=(field:'sales'|'cost')=>{
        const key=fieldLedger(field),amount=group[key];
        if(amount===oldGT[key])return current[field];
        if(amount===state.originals.gt.find(g=>g.id===group.id&&g.month===month)![key])return base[field];
        const share=field==='sales'?row?.salesShare:row?.costShare;
        const originalTotal=frame.source[field];
        if(!line.mapped||line.warning||!row||row[field]===null||amount===null||!finite(originalTotal)||Number(amount)<0
          ||(share===null||share===undefined)&&!(originalTotal===0&&Number(amount)===0)) {
          failures.push(field+': participación original no evaluable, ambigua, firmada o componente GT pendiente.');return null;
        }
        if(originalTotal===0&&Number(amount)!==0){failures.push(field+': denominador original cero, sin participación respaldada.');return null;}
        const result=attributeBusinessProportions(Number(amount),originalTotal,[share??null])[0];
        if(result!==null&&(!Number.isFinite(result)||result<0)){failures.push(field+': atribución no representable o firmada sin política.');return null;}
        return result;
      };
      const sales=assign('sales'),cost=assign('cost');
      const originalGT=state.originals.gt.find(g=>g.id===group.id&&g.month===month)!;
      at(line,month).value=group.salesLedger===originalGT.salesLedger&&group.costLedger===originalGT.costLedger?structuredClone(base):
        effectiveValue(base,sales,cost,failures.join(' ')||null,
          'Escenario comercial efectivo · '+operationId+' · GT '+group.id+'; venta '+group.salesLedger+'; costo '+group.costLedger
          +'; participación original venta '+(row?.salesShare??'pendiente')+'; costo '+(row?.costShare??'pendiente')+'. '+base.provenance);
    }
    oldGT.salesLedger=group.salesLedger;oldGT.costLedger=group.costLedger;
  }
  reconcileScenarioBusinesses(next,month,changes,operationId);
}
export function reconcileScenarioBusinesses(next:PlanningScenario,month:number,changes:ScenarioCommercialPoint[],operationId:string,matrixEditing=false){
  const state=next.businessDistribution!,commercial=next.commerce!.months.find(m=>m.month===month)!;
  const frame=state.originalMatrix.months.find(m=>m.month===month)!;
  const parentIds=new Set(['general',...changes.map(g=>JSON.stringify([g.gender,null]))]);
  for(const scope of state.scopes.filter(s=>parentIds.has(s.id))) {
    const baseScope=state.originals.scopes.find(s=>s.id===scope.id)!;
    const children=commercial.groups.filter(g=>scope.id==='general'||g.gender===scope.gender);
    for(const line of scope.lines) {
      if(!line.mapped)continue;
      const base=at(baseScope.lines.find(l=>l.id===line.id)!,month).value;
      const reasons:string[]=[];
      let affected=false;
      const consolidate=(field:'sales'|'cost')=>{
        let delta=0;const key=fieldLedger(field);
        for(const g of children) {
          const old=state.originals.gt.find(p=>p.id===g.id&&p.month===month)!;
          if(!matrixEditing&&g[key]===old[key])continue;
          if(!matrixEditing)affected=true;
          const child=state.scopes.find(s=>s.id===g.id),initial=state.originals.scopes.find(s=>s.id===g.id);
          const currentLine=child&&projected(child,line.projectionBusiness),oldLine=initial&&projected(initial,line.projectionBusiness);
          const current=currentLine?at(currentLine,month).value[field]:null,original=oldLine?at(oldLine,month).value[field]:null;
          if(matrixEditing&&current===original)continue;
          if(!finite(current)||!finite(original)){reasons.push(field+': delta GT/Negocio no evaluable, no se mantiene un total obsoleto.');return null;}
          if(current!==original)affected=true;
          delta+=current-original;
        }
        return delta===0?base[field]:base[field]===null?null:base[field]!+delta;
      };
      const sales=consolidate('sales'),cost=consolidate('cost');
      const parent=scope.id==='general'?commercial.general:commercial.genders.find(p=>p.id===scope.id)!;
      at(line,month).value=!affected?structuredClone(base):effectiveValue(base,sales,cost,reasons.join(' ')||null,
        'Consolidación de deltas GT/Negocio · '+operationId+'. '+base.provenance,parent.partial);
    }
  }
  const checks:ScenarioBusinessCheck[]=[];
  const officialNames=frame.columnsReconciliation.map(c=>c.business);
  for(const scope of state.scopes.filter(s=>parentIds.has(s.id)||changes.some(g=>g.id===s.id))) {
    const target=scope.id==='general'?commercial.general:scope.type===null?commercial.genders.find(g=>g.id===scope.id):commercial.groups.find(g=>g.id===scope.id);
    for(const field of ['sales','cost'] as const){
      const values=officialNames.map(name=>{const line=projected(scope,name);return line?at(line,month).value[field]:null;});
      const expected=target?.[field]??null;
      const envelope=scope.id==='general'&&finite(frame.source[field])?Math.abs(Number(quantizeInventorySource(frame.source[field]!,9).value)-frame.source[field]!):0;
      const check=!officialNames.length||!finite(expected)||values.some(v=>!finite(v))?pendingBusinessReconciliation('Componente o participación pendiente; no se certifica una suma incompleta.'):
        reconcileBusinessAmount(expected,(values as number[]).reduce((n,v)=>n+v,0),scope.id==='general'?frame.rows.length:values.length,envelope);
      if(check.expected!==null)scenarioAssert(check.state!=='pending','business-reconciliation',check.reason??'Fila efectiva no conciliada.');
      checks.push({month,scope:scope.id,business:null,field,check});
    }
  }
  const general=state.scopes.find(s=>s.id==='general')!;
  for(const name of officialNames)for(const field of ['sales','cost'] as const){
    const generalLine=projected(general,name),expected=generalLine?at(generalLine,month).value[field]:null;
    const known=commercial.groups.filter(g=>g[fieldLedger(field)]!==null);
    const values=known.map(g=>{const scope=state.scopes.find(s=>s.id===g.id),line=scope&&projected(scope,name);return line?at(line,month).value[field]:null;});
    const sourceRow=frame.rows.find(r=>r.business===name),share=field==='sales'?sourceRow?.salesShare:sourceRow?.costShare;
    const residual=field==='sales'?frame.source.unassignedSales:frame.source.unassignedCost;
    const zeroResidual=residual!==null&&Number(residual)===0;
    const envelope=finite(frame.source[field])&&share!=null?Math.abs(Number(quantizeInventorySource(frame.source[field]!,9).value)-frame.source[field]!)*Math.abs(share):0;
    const check=!finite(expected)||values.some(v=>!finite(v))||residual===null||(share==null&&!zeroResidual)
      ?pendingBusinessReconciliation('Columna sin cobertura suficiente; saldo declarado y desconocidos se conservan.')
      :reconcileBusinessAmount(expected,(values as number[]).reduce((n,v)=>n+v,0)+(zeroResidual?0:Number(residual)*share!),known.length,envelope);
    if(check.expected!==null)scenarioAssert(check.state!=='pending','business-reconciliation',check.reason??'Columna efectiva no conciliada.');
    checks.push({month,scope:'columns-with-declared-unassigned',business:name,field,check});
  }
  state.checks=state.checks.filter(c=>c.month!==month).concat(checks);
}
export function resetScenarioBusinesses(next:PlanningScenario){
  if(next.businessDistribution){const b=next.businessDistribution;delete b.manualMonths;b.scopes=structuredClone(b.originals.scopes);b.gt=structuredClone(b.originals.gt);b.checks=[];b.lastUpdatedGT=[];}
}
