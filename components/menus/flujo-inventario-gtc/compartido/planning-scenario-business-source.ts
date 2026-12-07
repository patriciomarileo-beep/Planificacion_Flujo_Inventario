import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { v2CommercialBusinessValues } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { marginBusinessBreakdown } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { distributeIntermediateBusinesses, selectedIntermediateBusinesses } from './intermediate-business-distribution';
import { intermediateBusinessRows } from './intermediate-business-presentation';
import { presentBusinessRows } from './planning-business-presentation';
import { commercialBusinessNames } from './commercial-distribution';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { calculateAnnual, calculateSemester } from './semester-totals';
import { freezeScenario, scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { FrozenPlanningScenario, PlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { IntermediateBusinessInput } from './intermediate-business-distribution-model';
import type { MonthlyGridRow, MonthlyValueCell, MonthlyGridCell } from './monthly-planning-grid';
import type { ScenarioBusinessLine, ScenarioBusinessScope, ScenarioBusinessValue } from './planning-scenario-business-model';

export interface ScenarioBusinessSourceInput {
  snapshot: ObservedPlanningSnapshot;
  now: number;
  expectedScenarioKey: string;
  expectedCommercialSourceIdentity: string;
}
const value = (c: MonthlyGridCell | undefined) => c?.kind === 'value' ? c.value ?? null : null;
const detail = (c: MonthlyGridCell | undefined) => c?.kind === 'value' ? c : null;
const scopeId = (s: ScenarioScope) => s.kind === 'general' ? 'general' : JSON.stringify([s.gender, s.kind === 'type' ? s.type : null]);
/** Prepare an immutable original matrix and original disclosures. No effective values are put in Toolbox contracts. */
export async function attachPlanningScenarioBusinesses(original: FrozenPlanningScenario, input: ScenarioBusinessSourceInput): Promise<FrozenPlanningScenario> {
  scenarioAssert(original.commerce && !original.businessDistribution && original.version === 0 && !original.operations.length,
    'business-original', 'Preparar Negocios sólo sobre originales comerciales compatibles sin operaciones.');
  scenarioAssert(input.expectedScenarioKey === original.identity.key && input.expectedCommercialSourceIdentity === original.commerce.sourceIdentity,
    'business-source-identity', 'Fuentes comerciales de otra identidad o revisión.');
  const context = { brand: original.identity.brand, className: original.identity.className, year: original.identity.year };
  const snapshot = structuredClone(validateObservedPlanningSnapshot(input.snapshot, context, input.now));
  scenarioAssert(snapshot.revision === original.identity.revisions.snapshot, 'business-history-revision', 'Histórico por Negocio de otra revisión.');
  const officialInput: IntermediateBusinessInput = {
    context, totals: structuredClone(original.originals.totals) as IntermediateBusinessInput['totals'],
    detail: structuredClone(original.originals.businesses) as IntermediateBusinessInput['detail'],
    commercial: structuredClone(original.originals.commercial) as IntermediateBusinessInput['commercial'],
    revisions: { ...original.identity.revisions } };
  const matrix = distributeIntermediateBusinesses(officialInput);
  scenarioAssert(!['incompatible', 'error', 'loading'].includes(matrix.state), 'business-official-source', matrix.reason ?? 'Originales por Negocio incompatibles.');
  scenarioAssert(officialInput.detail, 'business-detail-pending', 'Detalle original por Negocio no disponible.');
  const official = v2CommercialBusinessValues(officialInput.totals!, officialInput.detail);
  const names = official.sales.map(r => r.businessDetail);
  const margins = marginBusinessBreakdown(official.sales, official.costs, {});
  const contexts: ScenarioScope[] = [
    { kind: 'general' }, ...original.months[0].genders.filter(g => g.gender !== null).map(g => ({ kind: 'gender' as const, gender: g.gender! })),
    ...original.months[0].groups.filter(g => g.gender !== null && g.type !== null).map(g => ({ kind: 'type' as const, gender: g.gender!, type: g.type! })) ];
  const scopes: ScenarioBusinessScope[] = contexts.map(scope => {
    const filters = { ...context, collection: GTC_ALL, gender: scope.kind === 'general' ? GTC_ALL : JSON.stringify(scope.gender),
      type: scope.kind === 'type' ? JSON.stringify(scope.type) : GTC_ALL };
    const mainRows: MonthlyGridRow[] = ['sales','cost','margin'].map(id => ({ id, label: id, unit: id === 'margin' ? '%' : 'MMCLP', kind: 'calculated',
      cells: original.commerce!.originals.months.map(m => {
        const p = scope.kind === 'general' ? m.general : scope.kind === 'gender' ? m.genders.find(p => p.gender === scope.gender)!
          : m.groups.find(p => p.gender === scope.gender && p.type === scope.type)!;
        return { kind: 'value' as const, value: id === 'sales' ? p.sales : id === 'cost' ? p.cost : p.marginPercent, provenance: p.provenance };
      }) }));
    let disclosed: MonthlyGridRow[];
    if (scope.kind !== 'general') {
      disclosed = intermediateBusinessRows(mainRows, filters, { ...snapshot, commercialBusinesses:snapshot.commercialBusinesses.filter(r=>r.month<=9) }, { sales:true,cost:true,margin:true,toggle:()=>{} },
        { matrix, loading:false,error:null,requested:true }, matrix.revisions.commercial);
    } else {
      disclosed = mainRows.map(row => ({ ...row, breakdown: names.map(name => {
        const source = row.id === 'sales' ? official.sales : row.id === 'cost' ? official.costs : margins;
        const part = source.find(r => r.businessDetail === name)!;
        const cells: MonthlyValueCell[] = Array.from({length:12},(_,i)=>({kind:'value',value:part.months['2026-'+(i+1)]?.value??null,
          provenance:part.months['2026-'+(i+1)]?.origin??'Detalle original pendiente.',unit:row.id==='margin'?'margin':'money',
          availability:official.states['2026-'+(i+1)]?.available?'provisional':'not-connected'}));
        const series=(field:'sales'|'cost')=>(field==='sales'?official.sales:official.costs).find(p=>p.businessDetail===name)!.months;
        return { id:JSON.stringify([row.id,name]),label:name??'Sin negocio informado',business:{originalName:name},cells,
          periodCells:Object.fromEntries(([1,2,'year'] as const).map(period=>{
            const monthly=(field:'sales'|'cost')=>Array.from({length:12},(_,i)=>({month:i+1,value:series(field)['2026-'+(i+1)]?.value??null}));
            const spec=row.id==='margin'?{rule:'margin' as const,sales:monthly('sales'),cost:monthly('cost')}:{rule:'sum' as const,values:cells.map((c,i)=>({month:i+1,value:c.value}))};
            const total=period==='year'?calculateAnnual(spec):calculateSemester(spec,period);
            return [period,{kind:'value' as const,value:total.value,provenance:total.description,availability:total.status==='available'?'calculated' as const:'partial' as const}];
          })) };
      }) }));
    }
    const salesRow=disclosed.find(r=>r.id==='sales')!,costRow=disclosed.find(r=>r.id==='cost')!,marginRow=disclosed.find(r=>r.id==='margin')!;
    const children = presentBusinessRows((salesRow.breakdown ?? []).map(child => ({ ...child,
      business:child.business??{originalName:JSON.parse(child.id)[1] as string|null} })));
    const lines: ScenarioBusinessLine[] = children.map(child => {
      const name = child.business!.originalName;
      const match = names.filter(n => commercialBusinessNames(n).includes(name));
      const warning = child.business?.warning ?? (match.length > 1 ? 'Correspondencia de Negocio ambigua.' : null);
      const mapped = match.length === 1 && !warning, projectionBusiness = mapped ? match[0] : null;
      const c=costRow.breakdown?.find(p=>p.id===JSON.stringify(['cost',name])),g=marginRow.breakdown?.find(p=>p.id===JSON.stringify(['margin',name]));
      const make = (salesCell: MonthlyGridCell | undefined, costCell: MonthlyGridCell | undefined, marginCell: MonthlyGridCell | undefined,
        month?:number):ScenarioBusinessValue => {
        const sale=value(salesCell),cost=value(costCell),ratio=value(marginCell);
        const projection = month && month >=10 ? selectedIntermediateBusinesses(matrix,filters,month)?.businesses.find(b=>b.business===projectionBusiness) : null;
        const records = month && month<=9 ? snapshot.commercialBusinesses.filter(r=>r.month===month&&(r.business??null)===name
          &&(scope.kind==='general'||r.gender===scope.gender)&&(scope.kind!=='type'||r.type===scope.type)) : [];
        const ids=(field:'sales'|'cost')=>[...new Set(records.filter(r=>r[field]!==null).map(r=>JSON.stringify([r.gender,r.type])))];
        const includedSalesGT=scope.kind==='general'?matrix.months.find(m=>m.month===month)?.universe.includedSalesGT??[]:projection?.includedSalesGT??ids('sales');
        const includedCostGT=scope.kind==='general'?matrix.months.find(m=>m.month===month)?.universe.includedCostGT??[]:projection?.includedCostGT??ids('cost');
        const compatible=scope.kind==='general'||scenarioCanonical(includedSalesGT)===scenarioCanonical(includedCostGT);
        return {sales:sale,cost,margin:ratio,marginAmount:sale===null||cost===null||!compatible?null:sale-cost,
          partial:[salesCell,costCell,marginCell].some(cell=>detail(cell)?.availability==='partial')||!!warning,
          reason:warning??(sale===null||cost===null||ratio===null?detail(marginCell)?.provenance??'Componente comercial pendiente o no calculable.':null),
          provenance:detail(salesCell)?.provenance ?? detail(costCell)?.provenance ?? detail(marginCell)?.provenance ?? 'Fuente comercial original pendiente.',
          includedSalesGT:[...includedSalesGT],includedCostGT:[...includedCostGT],
          source:scope.kind==='general'?'official':month&&month<=9?'observed':'attributed' };
      };
      return {id:JSON.stringify(name),originalName:name,label:child.label,warning,mapped,projectionBusiness,
        months:Array.from({length:12},(_,i)=>({month:i+1,value:make(child.cells[i],c?.cells[i],g?.cells[i],i+1)})),
        periods:([1,2,'year'] as const).map(period=>{const value=make(child.periodCells?.[period],c?.periodCells?.[period],g?.periodCells?.[period]);if(scope.kind!=='general')value.source=period===1?'observed':'mixed';return {period,value};}) };
    });
    return {id:scopeId(scope),gender:scope.kind==='general'?null:scope.gender,type:scope.kind==='type'?scope.type:null,lines};
  });
  const gt=original.commerce.months.flatMap(m=>m.groups.map(p=>({id:p.id,month:m.month,salesLedger:p.salesLedger,costLedger:p.costLedger})));
  const originals=structuredClone({scopes,gt,historyRevision:snapshot.revision});
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scenarioCanonical([matrix,originals])));
  const sourceIdentity=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const next=structuredClone(original) as PlanningScenario;
  next.identity.key=scenarioCanonical([original.identity.key,'effective-businesses-v1',sourceIdentity]);
  next.businessDistribution={sourceIdentity,originalMatrix:matrix,originals,scopes:structuredClone(scopes),gt:structuredClone(gt),checks:[],lastUpdatedGT:[]};
  return freezeScenario(next);
}
