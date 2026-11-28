import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const {buildAllocationPoints}=await import('./gtc-allocation-model.ts');
const {prepareCollectionPlanningSource:prepare,collectionCommercialPhase:phase,reconcileCollectionCommercialSet:reconcile}=await import('./planning-source-adapter.ts');
const {annualCollectionReferences,annualReferenceComparable,collectionBusinessMappings}=await import('./use-collection-planning.ts');
const {collectionPlanningReducer:reduce,collectionAssumptions,collectionEngineInputs,collectionCompletionPreview,EMPTY_COLLECTION_DRAFT}=await import('./collection-planning-state.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {businessPlanTotals,editBusinessTotal}=await import('../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan.ts');
const names=['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE'],bases=[100,80,60,40],margins=[50,40,30,25];
export function fixture(collection='INVIERNO-2027'){
 const scope={brand:'CATERPILLAR',className:'CALZADO',year:2027,collection:JSON.stringify(collection),gender:GTC_ALL,type:GTC_ALL};
 const aggregate={brand:scope.brand,className:scope.className,year:2027,ready:true,error:null,origin:'SYNTHETIC financial fixture, not Forus amounts',
 sourceVersion:'financial-fixture-v1',scenario:'2027_E',hasLocalEdits:false,
 rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:280})),
 businesses:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),names.map((name,j)=>({name,sales:bases[j],margin:margins[j],cost:bases[j]*(1-margins[j]/100)}))]))};
 return{scope,aggregate,histories:[],parameters:{}};
}
export function history(f,collection,year,shares){
 const filters={...f.scope,collection:JSON.stringify(collection),year};
 const rows=names.flatMap((name,j)=>Array.from({length:12},(_,i)=>{
 const share=shares(i+1,j);
 return [{year,month:i+1,business:name==='BRICK & LIFE'?'BRICK & MORTAR':name,selected:false,sales:(share===null?1:1-share)*1e6,records:1,invalidSales:0},
 ...(share===null?[]:[{year,month:i+1,business:name==='BRICK & LIFE'?'BRICK & MORTAR':name,selected:true,sales:share*1e6,records:1,invalidSales:0}])];
 }).flat());
 return {source:'bigquery',kind:'participaciones',table:'SYNTHETIC.commercial',filters,
 sourceModifiedAt:'2026-11-15T00:00:00Z',snapshotTime:'2026-11-15T00:00:00Z',fetchedAt:'2026-11-15T00:00:00Z',
 expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,points:buildAllocationPoints(filters,rows)};
}
export function examples(){
 const current=fixture();
 current.histories=[
 history(current,'INVIERNO-2026',2026,(m,j)=>m<3?(j===3?1.5:m===2&&j===1?null:[.2,.1,.05,.15][j]):m<9?[.5,.4,.3,.2][j]:null),
 history(current,'INVIERNO-2025',2025,(m,j)=>m<3?(m===2&&j===1?null:[.2,.1,.05,.15][j]):m<9?[.5,.4,.3,.2][j]:m<12?[.1,.08,.06,.04][j]:null)];
 const old=fixture('INVIERNO-2026');
 old.histories=[history(old,'INVIERNO-2025',2026,(_m,j)=>[.1,.08,.06,.04][j]),
 history(old,'INVIERNO-2024',2025,(_m,j)=>[.1,.08,.06,.04][j])];
 return{current,old};
}
export function project(f,plans={},extra={}){
 const references=f.histories.map(h=>({history:h,
 mappings:collectionBusinessMappings(names,h,{},'fixture-ref').mappings,
 quality:{targetKey:gtcHistoryKey(f.scope),referenceKey:gtcHistoryKey(h.filters),sourceVersion:h.sourceModifiedAt,
 comparable:annualReferenceComparable(f.scope,h.filters),comparisonReason:'Synthetic equivalent age / residual-stage fixture',includesUnclassified:true}}));
 return prepare({scope:f.scope,aggregate:f.aggregate,participations:f.histories[0]??null,
 mappings:references[0]?.mappings??[],quality:references[0]?.quality??null,
 adopted:collectionAssumptions(f.scope,plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT),
 automaticCommercial:{references,phaseShares:f.parameters},...extra});
}
function engine(f,plans={}){
 const p=project(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT,b=collectionEngineInputs(p,draft);
 return {p,b,rows:simulateInventory(b.context,b.inputs).months};
}
export function evidence(){
 return Object.fromEntries(Object.entries(examples()).map(([key,f])=>[key,project(f).months.map(month=>{
 const entries=collectionEngineInputs(project(f),EMPTY_COLLECTION_DRAFT).businessMonths[month.year+'-'+month.month];
 return{month:month.month,phase:phase(f.scope.collection,f.scope.year,month.month),
 sales:month.businesses.map(row=>row.sales.value),total:businessPlanTotals(entries).sales,
 methods:month.businesses.map(row=>({business:row.name,method:row.sales.estimation?.method??'no-estimable',
 refCollection:row.sales.estimation?.referenceCollection,refYear:row.sales.estimation?.referenceYear,
 donorMonths:row.sales.estimation?.donorMonths,warnings:row.sales.warnings}))};
 })]));
}
test('collection selection prepares all twelve commercial months without adopting or storing a parallel plan',()=>{
 const {current}=examples(),original=structuredClone(current),result=engine(current);
 assert.equal(result.rows.length,12);
 assert.ok(result.p.months.every(month=>month.businesses.every(row=>row.sales.status==='estimado')));
 assert.ok(result.rows.every(row=>row.sales!==null&&row.cost!==null&&row.closing===null));
 assert.deepEqual(current,original);
 assert.equal(result.b.inputs.localPlan,undefined);assert.equal(result.p.opening.value,null);
 assert.ok(result.p.months.every(month=>month.receipts.value===null&&month.adjustments.value===null));
});
test('monthly, same-stage pooled and older comparable methods keep exact provenance',()=>{
 const {current}=examples(),p=project(current);
 assert.equal(p.months[2].businesses[0].sales.value,50);
 assert.equal(p.months[1].businesses[1].sales.value,8);
 assert.equal(p.months[1].businesses[1].sales.estimation.method,'patron-etapa');
 assert.equal(p.months[8].businesses[0].sales.estimation.referenceYear,2025);
 assert.equal(p.months[11].businesses[0].sales.estimation.method,'patron-etapa');
 assert.equal(p.months[0].businesses[3].sales.estimation.referenceYear,2025);
 assert.ok(p.months[0].businesses[3].sales.warnings.some(w=>/100%|100/.test(w)));
 assert.match(p.months[2].businesses[0].sales.origin,/no presupuesto aprobado/);
 assert.equal(p.months[2].businesses[0].margin.reference.year,2027);
 assert.match(p.months[2].businesses[0].margin.reference.source,/SYNTHETIC financial/);
});
test('older collection projects residual activity and does not recreate a new main season',()=>{
 const {old,current}=examples(),p=project(old),fresh=project(current);
 assert.match(p.commercial.lifecycle,/anterior/);
 assert.ok(p.months.every(month=>month.businesses.every(row=>row.sales.estimation.phase==='residual')));
 assert.equal(p.months[2].businesses[0].sales.value,10);
 assert.equal(fresh.months[2].businesses[0].sales.value,50);
});
test('same-collection residual observations are usable even if no previous-year collection exists',()=>{
 const f=fixture('INVIERNO-2026');
 f.histories=[history(f,'INVIERNO-2026',2026,(m,j)=>m>=10?[.1,.08,.06,.04][j]:null)];
 const p=project(f);assert.ok(Math.abs(p.months[2].businesses[0].sales.value-10)<1e-10);
 assert.equal(p.months[2].businesses[0].sales.estimation.method,'patron-etapa');
 assert.ok(p.months[2].businesses[0].sales.estimation.donorMonths.every(m=>m>=10));
});
test('future collections use prelaunch age rather than next year main-season curves',()=>{
 const f=fixture('INVIERNO-2028');
 f.histories=[history(f,'INVIERNO-2027',2026,()=>.01),history(f,'INVIERNO-2026',2025,()=>.01)];
 const p=project(f);assert.ok(p.months.every(month=>month.businesses.every(row=>row.sales.estimation.phase==='anticipada')));
 assert.equal(p.months[2].businesses[0].sales.value,1);
});
test('summer lifecycle correctly crosses calendar years, and unknown names stay unknown',()=>{
 assert.equal(phase('"VERANO-2027"',2027,8),'anticipada');
 assert.equal(phase('"VERANO-2027"',2027,9),'principal');
 assert.equal(phase('"VERANO-2027"',2028,2),'principal');
 assert.equal(phase('"VERANO-2027"',2028,3),'residual');
 assert.equal(phase('"COLEGIO-2027"',2027,3),'principal');
 const f=fixture('ESPECIAL');const p=project(f);
 assert.match(p.commercial.lifecycle,/desconocido/);assert.ok(p.months.every(m=>m.businesses.every(row=>row.sales.value===null)));
});
test('missing observations do not become zero and only same-phase donors can fill gaps',()=>{
 const {current}=examples();current.histories=current.histories.slice(0,1);
 const p=project(current);
 assert.equal(p.months[8].businesses[0].sales.value,null);assert.equal(p.months[11].businesses[0].sales.value,null);
 assert.equal(p.months[0].businesses[3].sales.value,null);assert.equal(p.months[1].businesses[1].sales.value,8);
});
test('scenario rates are empty by default, explicit, and only fill otherwise non-estimable cells',()=>{
 const {current}=examples();current.histories=current.histories.slice(0,1);current.parameters={anticipada:7,residual:3};
 const p=project(current);assert.ok(Math.abs(p.months[0].businesses[3].sales.value-2.8)<1e-10);
 assert.equal(p.months[0].businesses[0].sales.value,20);
 assert.equal(p.months[11].businesses[0].sales.value,3);assert.equal(p.months[11].businesses[0].sales.estimation.method,'parametro-escenario');
 assert.equal(p.months[2].businesses[0].sales.value,50);
 current.parameters={residual:101};assert.equal(project(current).months[11].businesses[0].sales.value,null);
});
test('negative net returns and excessive shares are never clamped or repaired by a phase average',()=>{
 const f=fixture();f.histories=[history(f,'INVIERNO-2026',2026,(m)=>m===3?-.2:m===4?1.2:.1)];
 const before=structuredClone(f.histories),p=project(f);
 assert.equal(p.months[2].businesses[0].sales.value,null);assert.equal(p.months[3].businesses[0].sales.value,null);
 assert.deepEqual(f.histories,before);
});
test('quality-flagged observations are excluded; an independent older clean reference can replace their role',()=>{
 const {current}=examples(),p=project(current);
 assert.equal(p.months[8].businesses[0].sales.estimation.referenceYear,2025);
 assert.ok(p.months[8].businesses[0].sales.warnings.some(w=>/registros repetidos/.test(w)));
 assert.ok(!p.months[11].businesses[0].sales.estimation.donorMonths.includes(12));
});
test('BRICK ambiguity never becomes a many-to-one automatic sum',()=>{
 const f=fixture();f.histories=[history(f,'INVIERNO-2026',2026,()=>.2)];
 f.histories[0].points.push(...f.histories[0].points.filter(p=>p.business==='BRICK & MORTAR').map(p=>({...p,business:'BRICK & LIFE'})));
 const p=project(f);assert.equal(p.months[2].businesses[0].sales.value,null);
 assert.equal(p.months[2].businesses[1].sales.value,16);
});
test('same collection aliases cannot generate duplicated automatic assignments',()=>{
 const f=fixture();f.histories=[history(f,'INVIERNO-2026',2026,()=>.2)];
 const p=project(f,{}, {automaticCommercial:{...(() => {
 const h=f.histories[0];return {references:[{history:h,mappings:collectionBusinessMappings(names,h,{},'v').mappings,
 quality:{targetKey:gtcHistoryKey(f.scope),referenceKey:gtcHistoryKey(h.filters),sourceVersion:h.sourceModifiedAt,comparable:true,
 comparisonReason:'fixture',includesUnclassified:true}}],catalogCollections:['"INVIERNO-2027"','"INVIERNO 2027"','"INVIERNO-2026"']};
 })()}});
 assert.equal(p.months[2].businesses[0].sales.value,null);
});
test('controls explicitly retain the unassigned remainder and never hide an over-budget manual edit',()=>{
 const {current}=examples(),p=project(current),point=p.commercial.controls.find(row=>row.month===3&&row.name===names[0]);
 assert.equal(point.aggregate,100);assert.equal(point.assigned,50);assert.equal(point.unassigned,50);
 let plans=reduce({},{type:'business',scope:current.scope,period:'2027-3',name:names[0],field:'sales',raw:'200',
 names,baseline:engine(current).b.businessMonths['2027-3']});
 const over=project(current,plans).commercial.controls.find(row=>row.month===3&&row.name===names[0]);
 assert.equal(over.status,'fuera-de-control');assert.equal(over.unassigned,null);
});
test('complete disjoint sets reconcile arithmetically; partial, duplicated or incompatible sets do not certify a full distribution',()=>{
 const a=fixture('INVIERNO-2027'),b=fixture('VERANO-2027');
 a.histories=[history(a,'INVIERNO-2026',2026,()=>.4)];b.histories=[history(b,'VERANO-2026',2026,()=>.6)];
 const pa=project(a),pb=project(b);
 let rows=reconcile([pa,pb],[a.scope.collection,b.scope.collection]);
 const march=rows.find(row=>row.month===3&&row.name===names[0]);
 assert.equal(march.status,'conjunto-completo');assert.equal(march.assigned,100);assert.equal(march.unassigned,0);
 assert.equal(reconcile([pa],[a.scope.collection,b.scope.collection])[0].status,'cobertura-parcial');
 assert.equal(reconcile([pa,pa],[a.scope.collection])[0].status,'incompatible');
 b.aggregate.sourceVersion='other';assert.equal(reconcile([pa,project(b)],[a.scope.collection,b.scope.collection])[0].status,'incompatible');
});
test('unclassified categories remain part of the denominator and are not declared allocated without evidence',()=>{
 const {current}=examples(),p=project(current),h=current.histories[0].points.find(row=>row.month===3&&row.business==='ECOMMERCE');
 assert.equal(h.totalSales,1);assert.equal(h.selectedSales,.4);
 assert.equal(p.months[2].businesses[1].proposal.denominator,1);
 const set=reconcile([p],[current.scope.collection,'null']);assert.equal(set[2].status,'cobertura-parcial');
 const unclassified=fixture();unclassified.scope.collection='null';assert.ok(project(unclassified).months.every(m=>m.businesses.every(row=>row.sales.value===null)));
});
test('manual, adopted and explicit blank values outrank automatic estimates and receipts/opening remain unchanged',()=>{
 const {current}=examples();let plans=reduce({},{type:'business',scope:current.scope,period:'2027-3',name:names[0],field:'sales',raw:'77',
 names,baseline:engine(current).b.businessMonths['2027-3']});
 plans=reduce(plans,{type:'receipt',scope:current.scope,period:'2027-1',raw:'42'});
 plans=reduce(plans,{type:'business',scope:current.scope,period:'2027-4',name:names[1],field:'sales',raw:'',names});
 const p=project(current,plans);assert.equal(p.months[2].businesses[0].sales.value,77);
 assert.equal(p.months[2].businesses[0].sales.status,'manual');assert.equal(p.months[3].businesses[1].sales.value,null);
 assert.equal(p.months[0].receipts.value,42);assert.equal(p.opening.value,null);
 const adopted={scope:current.scope,months:{'2027-3':{businesses:[{name:names[0],sales:{value:88,status:'adoptado',origin:'prior explicit decision'}}]}}};
 assert.equal(project(current,{}, {adopted}).months[2].businesses[0].sales.value,88);
});
test('editing total/individual values reuses original business allocation, manual cost priority and restoration',()=>{
 const {current}=examples(),before=engine(current).b.businessMonths['2027-3'];
 let plans=reduce({},{type:'total',scope:current.scope,period:'2027-3',field:'sales',raw:'200',names,baseline:before});
 assert.deepEqual(engine(current,plans).b.businessMonths['2027-3'].map(row=>row.sales),editBusinessTotal(before,'sales','200').map(row=>row.sales));
 plans=reduce(plans,{type:'reset-month',scope:current.scope,period:'2027-3'});
 plans=reduce(plans,{type:'business',scope:current.scope,period:'2027-3',name:names[0],field:'cost',raw:'10',names,baseline:before});
 assert.equal(engine(current,plans).b.businessMonths['2027-3'][0].cost,10);
 assert.equal(engine(current,plans).b.businessMonths['2027-3'][0].margin,80);
 plans=reduce(plans,{type:'reset-month',scope:current.scope,period:'2027-3'});
 assert.equal(engine(current,plans).b.businessMonths['2027-3'][0].sales,50);
 assert.equal(engine(current,plans).b.businessMonths['2027-3'][0].cost,25);
});
test('pending completion preserves an automatic estimate; explicit individual editing can still replace it',()=>{
 const {current}=examples(),p=project(current),selection={months:[10],variable:'sales',businesses:[names[0]],decision:'zero'};
 const preview=collectionCompletionPreview(p,EMPTY_COLLECTION_DRAFT,selection);
 assert.equal(preview.cells.length,0);assert.equal(preview.protectedCells.length,1);
 const unchanged=reduce({},{type:'complete-pending',scope:current.scope,prepared:p,selection,reviewedToken:preview.token});
 assert.deepEqual(unchanged,{});
 assert.deepEqual(project(current,unchanged).months[9].businesses[0].sales,p.months[9].businesses[0].sales);
 const plans=reduce(unchanged,{type:'business',scope:current.scope,period:'2027-10',name:names[0],field:'sales',
 raw:'0',names,baseline:engine(current).b.businessMonths['2027-10']});
 assert.equal(project(current,plans).months[9].businesses[0].sales.value,0);
 assert.equal(project(current,plans).months[9].businesses[0].sales.status,'manual');
});
test('reference selection preserves age, limits frames to two, and falls back to same-collection residual data',()=>{
 const {current}=examples();const catalog=current.histories.map(h=>({brand:current.scope.brand,className:current.scope.className,
 collection:JSON.parse(h.filters.collection),gender:'HOMBRE',type:'BOTIN',years:[h.filters.year]}));
 assert.equal(annualCollectionReferences(current.scope,catalog)[0].collection,'"INVIERNO-2026"');
 const old={...current.scope,collection:'"INVIERNO-2026"'};
 assert.equal(annualCollectionReferences(old,catalog)[0].collection,'"INVIERNO-2026"'); // no age-one cohort in this small catalog: residual proxy
 const full=[...catalog,{...catalog[1],years:[2026]}];
 assert.equal(annualCollectionReferences(old,full)[0].collection,'"INVIERNO-2025"');
});
test('changing a reference recomputes automatic values while leaving manual scenario decisions independent',()=>{
 const {current,old}=examples(),baseline=engine(current).b.businessMonths['2027-3'];
 let plans=reduce({},{type:'business',scope:current.scope,period:'2027-3',name:names[0],field:'sales',raw:'73',names,baseline});
 current.histories=current.histories.slice(1);const result=project(current,plans);
 assert.equal(result.months[2].businesses[0].sales.value,73);assert.equal(project(old,plans).months[2].businesses[0].sales.value,10);
 assert.equal(plans[gtcHistoryKey(old.scope)],undefined);
});
test('automatic commercial calculation does not import a stock engine, write transport or second workspace',()=>{
 const code=readFileSync(new URL('./planning-source-adapter.ts',import.meta.url),'utf8');
 assert.ok(!code.includes('simulateInventory'));assert.ok(!code.includes('fetch('));
 const ui=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
 assert.ok(!ui.includes('DetailedPlanningWorkspace'));assert.ok(!ui.includes('localPlan:'));
 assert.ok(!ui.includes('Utilizar base propuesta'));assert.ok(ui.includes('Ingresos estimados automáticamente'));
});
if(process.env.GTC_PROJECTION_EVIDENCE==='1')console.log('EVIDENCE:'+JSON.stringify(evidence()));

test('observed zero participation remains an estimated zero with original cost rules, while missing margins stay pending',()=>{
 const f=fixture();f.histories=[history(f,'INVIERNO-2026',2026,()=>0)];
 assert.equal(project(f).months[2].businesses[0].sales.value,0);assert.equal(engine(f).rows[2].cost,0);
 const {current}=examples();current.aggregate.businesses['2027-3'][0].margin=null;
 assert.equal(project(current).months[2].businesses[0].sales.value,50);assert.equal(engine(current).rows[2].cost,null);
});
