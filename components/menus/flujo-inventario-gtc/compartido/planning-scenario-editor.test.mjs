import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from './planning-scenario-financial.fixtures.mjs';
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {effectivePlanningRuntimeRows}=await import('./planning-scenario-runtime-presentation.ts');
const {planningScenarioReadEnabled,planningScenarioEditEnabled}=await import('./planning-scenario-runtime.ts');
const {original}=await t.x.capturedIndicators(),sources=t.session(original).sources;
const type=t.f.type('BOTIN');
const cell=(field='sales',typeName='BOTIN',month=12,businessId)=>({key:JSON.stringify([field,typeName,month,businessId]),scope:t.f.type(typeName),field,month,businessId});
const engine=()=>createPlanningEditorEngine(original,sources,t.policies());
const point=s=>s.commerce.months[11].groups.find(g=>g.type==='BOTIN'&&g.gender==='MUJER');
const flow=s=>s.inventory.scopes.find(g=>g.scope.kind==='type'&&g.scope.type==='BOTIN'&&g.scope.gender==='MUJER').months[11];
const commit=(e,field,text,typeName='BOTIN',month=12,businessId)=>e.run({kind:'commit',cell:cell(field,typeName,month,businessId),text});
const edited=engine(),pending=commit(edited,'sales','100');
test('real captured sales input recalculates the global candidate without changing applied',()=>{
  assert.equal(pending.error,null);assert.equal(pending.canApply,true);assert.equal(pending.session.applied.version,0);
  assert.equal(point(pending.candidate).sales,100);assert.equal(point(pending.candidate).cost,44.830726516);
  assert.equal(flow(pending.candidate).closing,495.492525458);assert.equal(point(pending.session.original).sales,74.86666799);
});
const published=edited.run({kind:'apply',sources});
test('application uses a validated financial-memory snapshot, never controlled-test',()=>{
  assert.equal(published.error,null);assert.equal(published.session.applied.publicationDomain,'financial-memory');
  assert.equal(published.session.applied.version,1);assert.equal(published.session.draft,null);
  assert.equal(t.gmroi(published.candidate).value,2.232001563987329);
});
test('discard of ZAPATILLA after application preserves every applied result',()=>{
  const before=published.session.applied;
  const r=commit(edited,'sales','600','ZAPATILLA');assert.equal(r.error,null);
  const discarded=edited.run({kind:'discard'});assert.equal(discarded.session.applied,before);
  assert.equal(discarded.session.draft,null);assert.equal(point(discarded.candidate).sales,100);
  assert.deepEqual(discarded.candidate,before.financial.scenario);
});
test('empty and incomplete text never changes the candidate or becomes zero',()=>{
  const e=engine();for(const text of ['','1.']){const r=e.run({kind:'text',cell:cell(),text});assert.equal(point(r.candidate).sales,point(original).sales);assert.equal(r.canApply,false);}
  assert.equal(e.run({kind:'commit',cell:cell(),text:''}).session.draft.operations.length,0);
});
for(const prefixes of [['100'],['','100'],['1','10','100']])test('checkpoint keyboard path is deterministic '+JSON.stringify(prefixes),()=>{
  const e=engine();for(const text of prefixes)e.run({kind:'text',cell:cell(),text});
  const r=commit(e,'sales','100');assert.equal(r.error,null);assert.equal(point(r.candidate).cost,44.830726516);assert.equal(flow(r.candidate).closing,495.492525458);
});
test('cancel restores the pre-cell checkpoint without accepting a prefix',()=>{
  const e=engine();e.run({kind:'text',cell:cell(),text:'100'});const r=e.run({kind:'cancel'});
  assert.equal(point(r.candidate).sales,point(original).sales);assert.equal(r.session.draft,null);
  const next=commit(e,'sales','600','ZAPATILLA');assert.equal(next.error,null);assert.equal(point(next.candidate).sales,point(original).sales);
});
test('explicit zero is a valid manual operation, separate from an empty buffer',()=>{
  const r=commit(engine(),'sales','0');assert.equal(r.error,null);assert.equal(point(r.candidate).sales,0);
  assert.equal(r.session.draft.operations.length,1);assert.equal(r.canApply,true);
});
test('income assignment retains the global budget and general stock',()=>{
  const r=commit(engine(),'receipt-assignment','100');assert.equal(r.error,null);assert.equal(flow(r.candidate).closing,606.759980796);
  const m=r.candidate.inventory.distribution.months.find(m=>m.month===12);assert.equal(m.residual,'387.713305916');
  assert.equal(r.candidate.inventory.scopes.find(s=>s.scope.kind==='general').months[11].closing,original.inventory.scopes.find(s=>s.scope.kind==='general').months[11].closing);
});
test('direct cost keeps sales and recalculates the existing inventory and indicators',()=>{
  const r=commit(engine(),'cost','40');assert.equal(r.error,null);assert.equal(point(r.candidate).sales,74.86666799);
  assert.equal(point(r.candidate).cost,40);assert.equal(flow(r.candidate).closing,500.323251974);
});
test('margin keeps sales and uses the same financial chain',()=>{
  const r=commit(engine(),'margin','50');assert.equal(r.error,null);assert.equal(point(r.candidate).sales,74.86666799);
  assert(Math.abs(point(r.candidate).marginPercent-50)<=Number.EPSILON*50*4);assert.equal(point(r.candidate).costLedger,'37.433333995');
});
test('incompatible income cannot be applied and preserves all prior accepted draft operations',()=>{
  const e=engine();const valid=commit(e,'sales','100');const before=valid.session.applied;
  const invalid=commit(e,'receipt-assignment','999999');assert(invalid.error);assert.equal(invalid.session.applied,before);
  assert.equal(invalid.session.draft.operations.length,1);assert.equal(invalid.canApply,false);
});
test('restoring only one independent operation preserves the other',()=>{
  const e=engine();commit(e,'sales','100');commit(e,'receipt-assignment','100');
  const r=e.run({kind:'restore',cell:cell('receipt-assignment')});assert.equal(r.error,null);
  assert.equal(point(r.candidate).sales,100);assert.equal(flow(r.candidate).receipts,flow(original).receipts);
});
test('sources changing before application reject atomically',()=>{
  const e=engine();const r=commit(e,'sales','100');const result=e.run({kind:'apply',sources:{...sources,revisions:{...sources.revisions,toolbox:'foreign'}}});
  assert(result.error);assert.equal(result.session.applied,r.session.applied);assert.equal(result.session.draft,r.session.draft);
});
for(const month of [1,9,10])test('protected historical month '+month,()=>{
  const r=commit(engine(),'sales','100','BOTIN',month);assert(r.error);assert.equal(r.session.draft,null);
});
test('raw original source is immutable and unchanged throughout the integration operations',()=>{
  assert.equal(point(original).cost,33.563271178);assert.equal(flow(original).closing,506.759980796);assert(Object.isFrozen(original));
});
test('presentation preserves exact original cells and metadata when there are no operations',()=>{
  const rows=[{id:'sales',kind:'calculated',label:'Ventas',unit:'MM',cells:[{kind:'value',value:74.86666799,provenance:'original'}]}];
  assert.equal(effectivePlanningRuntimeRows(original,type,rows),rows);
});
test('captured historical data retain exact cells after December edits; coverage may depend on changed future costs',async()=>{
  const {capturedIntermediateContext}=await import('./intermediate-planning-adapter.fixtures.mjs');
  const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
  const c=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(c.input);
  const before=adapter.read({...c.context,collection:c.all,gender:JSON.stringify('MUJER'),type:JSON.stringify('BOTIN')}).rows;
  const after=effectivePlanningRuntimeRows(pending.candidate,type,before);
  for(const id of ['sales','cost','margin','opening','receipts','adjustments','closing']){
    const a=before.find(r=>r.id===id),b=after.find(r=>r.id===id);
    for(let i=0;i<9;i++)assert.equal(b.cells[i],a.cells[i],id+'/'+(i+1));
  }
  assert.equal(after.find(r=>r.id==='sales').cells[11].value,100);
});
for(const mode of ['','lectura','edicion'])test('explicit activation and read/edit separation '+mode,()=>{
  const search='?escenarioV2='+mode;assert.equal(planningScenarioReadEnabled('development',undefined,search),!!mode);
  assert.equal(planningScenarioEditEnabled('development',undefined,search),mode==='edicion');
  assert.equal(planningScenarioEditEnabled('production',undefined,search),false);
});
test('obsolete worker replies cannot overwrite more recent input or release Apply',async()=>{
  let worker;const entry={session:t.session(original),key:'capture'};
  const editor=createPlanningRuntimeEditor(entry,t.policies(),()=>{},()=>worker={postMessage(){},onmessage:null,onerror:null,terminate(){}});
  const initial=entry.session;
  editor.text(cell(),'100','74.86666799');const first=editor.commit(cell());
  editor.text(cell(),'200','74.86666799');
  worker.onmessage({data:{id:2,result:{...pending,canApply:true}}});await first;
  assert.equal(entry.session,initial);assert.equal(editor.snapshot().buffer.text,'200');assert.equal(editor.snapshot().canApply,false);editor.dispose();
});
