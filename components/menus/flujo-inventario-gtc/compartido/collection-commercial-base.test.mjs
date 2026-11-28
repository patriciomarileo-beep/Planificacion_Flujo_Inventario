import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const { collectionBusinessMappings, collectionProposalProgress, collectionHistoryReference } = await import('./use-collection-planning.ts');
const { prepareCollectionPlanningSource: prepare } = await import('./planning-source-adapter.ts');
const { buildAllocationPoints } = await import('./gtc-allocation-model.ts');
const { gtcHistoryKey } = await import('./gtc-history-model.ts');
const { commercialSeasonMonths } = await import('./historical-planning-base.ts');
const { collectionPlanningReducer: reduce, collectionAssumptions, collectionEngineInputs, EMPTY_COLLECTION_DRAFT } = await import('./collection-planning-state.ts');
const { simulateInventory } = await import('./projection-model.ts');
const { GTC_ALL } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
function fixture(names=['BRICK & LIFE','ECOMMERCE']) {
 const scope={brand:'TEST BRAND',className:'TEST CLASS',year:2027,collection:'"INVIERNO-2027"',gender:GTC_ALL,type:GTC_ALL};
 const filters={...scope,year:2026,collection:'"INVIERNO-2026"'};
 const history={source:'bigquery',kind:'participaciones',table:'fixture.commercial',filters,
  sourceModifiedAt:'2026-11-15T00:00:00Z',snapshotTime:'2026-11-15T00:00:00Z',
  fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,points:[]};
 const aggregate={brand:scope.brand,className:scope.className,year:scope.year,ready:true,error:null,
  origin:'Financial fixture',scenario:'2027_E',sourceVersion:'fixture',hasLocalEdits:false,
  rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:100*names.length})),
  businesses:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),names.map(name=>({name,sales:100,margin:50,cost:50}))]))};
 const raw=names.flatMap(name=>Array.from({length:12},(_,i)=>[true,false].map(selected=>({
  year:2026,month:i+1,business:name==='BRICK & LIFE'?'BRICK & MORTAR':name,selected,sales:(selected?25:75)*1e6,records:1,invalidSales:0})))).flat();
 history.points=buildAllocationPoints(filters,raw);
 return {scope,aggregate,participations:history,mappings:[],
  quality:{targetKey:gtcHistoryKey(scope),referenceKey:gtcHistoryKey(filters),sourceVersion:history.sourceModifiedAt,comparable:true,comparisonReason:'Fixture',includesUnclassified:true}};
}
function mapped(f) {
 const id='reference', verified=Object.fromEntries(Object.values(f.aggregate.businesses).flat()[0]?
  [...new Set(Object.values(f.aggregate.businesses).flat().map(row=>row.name))].map(name=>[JSON.stringify([id,name]),true]):[]);
 return collectionBusinessMappings([...new Set(Object.values(f.aggregate.businesses).flat().map(row=>row.name))],f.participations,verified,id);
}
function ready(f,plans={}){return prepare({...f,mappings:mapped(f).mappings,adopted:collectionAssumptions(f.scope,plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT)});}
function run(f,plans){const source=ready(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT,b=collectionEngineInputs(source,draft);return simulateInventory(b.context,b.inputs).months;}
test('confirmed BRICK alias uses NEGOCIO, preserves source and denominator, and requires no repeated checkbox',()=>{
 const f=fixture(),m=collectionBusinessMappings(['BRICK & LIFE'],f.participations,{},'version');
 assert.equal(m.matches.length,0);assert.equal(m.issues.length,0);assert.equal(m.mappings.length,12);
 const row=prepare({...f,mappings:m.mappings}).months[2].businesses[0];
 assert.equal(row.name,'BRICK & LIFE');assert.equal(row.proposal.sales.value,25);
 assert.equal(row.proposal.denominator,100);assert.deepEqual(row.proposal.sourceBusinesses,['BRICK & MORTAR']);
 assert.match(row.proposal.sales.origin,/Regla de negocio confirmada/);assert.match(row.proposal.sales.origin,/todos sus CANAL/);
});
test('same-month aliases remain unassigned instead of being summed twice',()=>{
 const f=fixture(['BRICK & LIFE']);
 f.participations.points.push(...f.participations.points.map(row=>({...row,business:'BRICK & LIFE'})));
 const m=mapped(f);assert.equal(m.mappings.length,0);assert.equal(m.issues.length,12);
 assert.equal(ready(f).months[2].businesses[0].proposal.sales.value,null);
});
test('aliases in disjoint months map each origin once without changing any source amount',()=>{
 const f=fixture(['BRICK & LIFE']);
 f.participations.points=f.participations.points.map(row=>({...row,business:row.month<7?'BRICK & MORTAR':'BRICK & LIFE'}));
 const before=structuredClone(f.participations),m=mapped(f),r=ready(f);
 assert.equal(m.issues.length,0);assert.equal(m.mappings.length,12);
 assert.equal(r.months[2].businesses[0].proposal.sales.value,25);assert.equal(r.months[6].businesses[0].proposal.sales.value,25);
 assert.deepEqual(f.participations,before);
});
test('a financial source containing both BRICK destinations cannot reuse one origin twice',()=>{
 const f=fixture(['BRICK & LIFE']);f.aggregate.businesses['2027-3'].push({name:'BRICK & MORTAR',sales:10,cost:5,margin:50});
 f.aggregate.rows[2].sales=110;
 const r=ready(f);assert.equal(r.months[2].businesses.find(row=>row.name==='BRICK & LIFE').proposal.sales.value,null);
 assert.ok(mapped(f).issues.length>0);
});
test('a channel label cannot turn an unrelated NEGOCIO into BRICK; all channels of a valid NEGOCIO stay included',()=>{
 const f=fixture(['BRICK & LIFE']);
 f.participations.points.forEach(point=>{point.channel='DIGITAL CHANNEL';});
 assert.equal(ready(f).months[2].businesses[0].proposal.sales.value,25);
 f.participations.points.forEach(point=>{point.business='OTHER';point.channel='BRICK & MORTAR';});
 assert.equal(ready(f).months[2].businesses[0].proposal.sales.value,null);
 const sql=readFileSync(new URL('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/allocation-reader.ts',import.meta.url),'utf8');
 assert.match(sql,/NULLIF\(TRIM\(NEGOCIO\)/);assert.doesNotMatch(sql,/TRIM\(CANAL\)/);
});
test('other legitimate businesses remain dynamic and retain explicit mapping confirmation',()=>{
 const f=fixture(['NEW BUSINESS']);
 assert.equal(collectionBusinessMappings(['NEW BUSINESS'],f.participations,{},'v').mappings.length,0);
 assert.equal(ready(f).months[2].businesses[0].proposal.sales.value,25);
});
test('winter, school and summer use the calendar year of the selected plan correctly',()=>{
 const s=fixture().scope;
 assert.deepEqual(commercialSeasonMonths(s),[3,4,5,6,7,8]);
 assert.deepEqual(commercialSeasonMonths({...s,collection:'"COLEGIO-2027"'}),[1,2,3]);
 assert.deepEqual(commercialSeasonMonths({...s,collection:'"VERANO-2027"'}),[9,10,11,12]);
 assert.deepEqual(commercialSeasonMonths({...s,collection:'"VERANO-2027"',year:2028}),[1,2]);
});
test('default adoption seeds only the winter main season; costs use the existing engine and stock stays pending',()=>{
 const f=fixture(),plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f)});
 const rows=run(f,plans);
 assert.equal(rows.length,12);
 for(const i of [2,3,4,5,6,7]){assert.equal(rows[i].sales,50);assert.equal(rows[i].cost,25);assert.equal(rows[i].closing,null);}
 for(const i of [0,1,8,9,10,11])assert.equal(rows[i].sales,null);
 assert.equal(plans[gtcHistoryKey(f.scope)].opening,'');
 assert.equal(ready(f,plans).months[2].receipts.value,null);
});
test('explicit review adopts an anticipated or residual month but never a quality-flagged month, including its margins',()=>{
 const f=fixture();let plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f),months:[1]});
 assert.equal(run(f,plans)[0].sales,50);assert.equal(run(f,plans)[2].sales,null);
 plans=reduce(plans,{scope:f.scope,type:'adopt',prepared:ready(f,plans),months:[9]});
 assert.equal(run(f,plans)[8].sales,null);assert.equal(ready(f,plans).months[8].businesses[0].margin.value,null);
});
test('unknown historical periods stay absent and never produce an automatic zero',()=>{
 const f=fixture();f.participations.points=f.participations.points.filter(row=>row.month!==4);
 const plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f)});
 assert.equal(run(f,plans)[3].sales,null);assert.equal(run(f,plans)[2].sales,50);
});
test('a missing business keeps a partial monthly total pending after adoption',()=>{
 const f=fixture();f.participations.points=f.participations.points.filter(row=>row.business==='BRICK & MORTAR');
 const plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f)});
 assert.equal(ready(f,plans).months[2].businesses[0].sales.value,25);
 assert.equal(run(f,plans)[2].sales,null);
});
test('manual decisions, explicit zero and provenance survive season adoption; restore returns to the adopted base',()=>{
 const f=fixture();let plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f)});
 const names=['BRICK & LIFE','ECOMMERCE'];
 plans=reduce(plans,{scope:f.scope,type:'business',period:'2027-3',name:'BRICK & LIFE',field:'sales',raw:'0',names});
 plans=reduce(plans,{scope:f.scope,type:'adopt',prepared:ready(f,plans)});
 let row=ready(f,plans).months[2].businesses[0];assert.equal(row.sales.value,0);assert.equal(row.sales.status,'manual');
 plans=reduce(plans,{scope:f.scope,type:'reset-month',period:'2027-3'});
 row=ready(f,plans).months[2].businesses[0];assert.equal(row.sales.value,25);assert.equal(row.sales.status,'adoptado');
 assert.match(row.sales.origin,/BRICK & MORTAR/);
});
test('repeated adoption, foreign scopes and overlapping selections cannot overwrite a local plan',()=>{
 const f=fixture();let plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f)});
 const before=structuredClone(plans);
 plans=reduce(plans,{scope:{...f.scope,collection:'"VERANO-2027"'},type:'adopt',prepared:ready(f)});
 assert.deepEqual(plans,before);
 plans=reduce(plans,{scope:f.scope,type:'adopt',prepared:ready(f,plans)});
 assert.deepEqual(plans,before);
});
test('summer crossing the calendar boundary adopts January/February in the following planned year only',()=>{
 const f=fixture();f.scope={...f.scope,collection:'"VERANO-2026"'};
 f.quality.targetKey=gtcHistoryKey(f.scope);
 const plans=reduce({},{scope:f.scope,type:'adopt',prepared:ready(f)});
 assert.equal(run(f,plans)[0].sales,50);assert.equal(run(f,plans)[1].sales,50);
 assert.equal(run(f,plans)[8].sales,null);
});

test('summer tail does not substitute anticipatory January/February from the wrong movement year',()=>{
 const base=fixture().scope,scope={...base,year:2028,collection:'"VERANO-2027"'};
 const rows=[{brand:scope.brand,className:scope.className,collection:'VERANO-2026',gender:'HOMBRE',type:'BOTIN',years:[2026]}];
 assert.equal(collectionHistoryReference(scope,rows).year,null);
 rows[0].years.push(2027);
 assert.equal(collectionHistoryReference(scope,rows).year,2027);
 assert.equal(collectionHistoryReference(scope,rows).collection,'"VERANO-2026"');
});
