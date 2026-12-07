import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from './planning-scenario-financial.fixtures.mjs';
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {planningEditorText}=await import('./planning-scenario-editor-input.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {planningRuntimeChartMonths}=await import('./planning-scenario-runtime-presentation.ts');
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {planningScenarioReadEnabled:read,planningScenarioEditEnabled:edit}=await import('./planning-scenario-runtime.ts');
const {quantizeInventorySource,inventoryUnits}=await import('./inventory-distribution-money.ts');
const {original}=await t.x.capturedIndicators(),sources=t.session(original).sources;
const general={kind:'general'},gender={kind:'gender',gender:'MUJER'},type=t.f.type('BOTIN');
const engine=()=>createPlanningEditorEngine(original,sources,t.policies());
const cell=(scope,field='sales',month=12,businessId)=>({key:JSON.stringify([scope,field,month,businessId]),scope,field,month,businessId});
const run=(e,scope,text,field='sales',month=12,businessId)=>e.run({kind:'commit',cell:cell(scope,field,month,businessId),text:['sales','cost'].includes(field)&&!businessId?quantizeInventorySource(Number(text),9).value:text});
const point=(s,scope,month=12)=>scope.kind==='general'?s.commerce.months[month-1].general:scope.kind==='gender'?s.commerce.months[month-1].genders.find(g=>g.gender===scope.gender):s.commerce.months[month-1].groups.find(g=>g.gender===scope.gender&&g.type===scope.type);
const protect=(e,owner,target,field='sales',month=12,value=true)=>e.run({kind:'protect',cell:cell(owner,'sales',month),target,field,value});
const apply=e=>{const r=e.run({kind:'apply',sources});assert.equal(r.error,null);assert.equal(r.session.applied.publicationDomain,'financial-memory');return r;};

test('local development config activates root/menu access without URL parameters',()=>{assert(read('development',undefined,'','edicion'));assert(edit('development',undefined,'','edicion'));});
test('general charts read the same effective values as the grid and keep unavailable values null',()=>{
 const calendar=[{year:2026,month:12,closing:999,receipts:999,cost:999}];
 const cells=value=>Array.from({length:12},()=>({kind:'value',value,provenance:'controlled presentation'}));
 const rows=[{id:'closing',cells:cells(123.123456789)},{id:'receipts',cells:cells(null)},{id:'cost',cells:cells(40)}];
 assert.deepEqual(planningRuntimeChartMonths(calendar,rows),[{year:2026,month:12,closing:123.123456789,receipts:null,cost:40}]);assert.equal(calendar[0].closing,999);
});
test('local configuration is ignored in production even if present in the environment',()=>{assert.equal(edit('production',undefined,'','edicion'),false);assert.equal(read('production',undefined,'','lectura'),false);});
test('legacy rollback and explicit read mode remain available',()=>{assert.equal(read('development',undefined,'','anterior'),false);assert.equal(edit('development',undefined,'?escenarioV2=lectura','edicion'),false);assert(read('development',undefined,'?escenarioV2=lectura','edicion'));});
test('preview and replay reuse only an actually computed immutable checkpoint and identical command',()=>{
 const command={id:'memo-proof',scenarioKey:original.identity.key,expectedVersion:original.version,action:{kind:'set-sales',scope:type,month:12,value:'100',policy:'protect-specific'}};
 const first=applyPlanningScenario(original,command),again=applyPlanningScenario(original,structuredClone(command));assert(first.ok);assert.equal(first,again);assert(Object.isFrozen(first));
 const changed=applyPlanningScenario(original,{...command,action:{...command.action,value:'101'}});assert(changed.ok);assert.notEqual(changed.scenario,first.scenario);assert.equal(point(first.scenario,type).sales,100);
 const foreign=applyPlanningScenario(original,{...command,scenarioKey:'foreign'});assert.equal(foreign.ok,false);assert.equal(foreign.scenario,original);
});
test('a merely shallow-frozen source cannot reuse a result after its context changes',()=>{
 const shallow=Object.freeze(structuredClone(original));
 const command={id:'mutable-context-proof',scenarioKey:shallow.identity.key,expectedVersion:0,action:{kind:'set-sales',scope:type,month:12,value:'100',policy:'protect-specific'}};
 assert.equal(applyPlanningScenario(shallow,command).ok,true);shallow.identity.key='changed-context';
 const result=applyPlanningScenario(shallow,command);assert.equal(result.ok,false);assert.equal(result.code,'context');assert.equal(result.scenario,shallow);
});

test('captured Type changes apply to gender and general through one financial snapshot',()=>{
 const e=engine();const r=run(e,type,'100');assert.equal(r.error,null);assert.equal(point(r.session.applied.commercial,type).sales,point(original,type).sales);
 const a=apply(e);assert.equal(point(a.candidate,type).sales,100);assert.equal(point(a.candidate,general).sales,Number((Number(point(original,general).salesLedger)+100-Number(point(original,type).salesLedger)).toFixed(9)));
 assert.equal(point(a.candidate,gender).sales,Number((Number(point(original,gender).salesLedger)+100-Number(point(original,type).salesLedger)).toFixed(9)));
});
for(const scope of [gender,general])test('captured December aggregate distributes with explicitly protected incomplete SLIP ON: '+scope.kind,()=>{
 const e=engine();assert.equal(protect(e,scope,t.f.type('SLIP ON')).error,null);
 const target=point(original,scope).sales+10,r=run(e,scope,String(target));assert.equal(r.error,null);assert(r.canApply,r.error);
 const a=apply(e);assert.equal(point(a.candidate,scope).salesLedger,quantizeInventorySource(target,9).value);
 assert.equal(point(a.candidate,t.f.type('SLIP ON')).sales,point(original,t.f.type('SLIP ON')).sales);
 assert.notEqual(point(a.candidate,type).sales,point(original,type).sales);
 if(scope.kind==='gender')assert.equal(inventoryUnits(point(a.candidate,general).salesLedger,9)-inventoryUnits(point(original,general).salesLedger,9),inventoryUnits('10',9));
});
test('an aggregate affecting an incompatible financial group cannot publish',()=>{
 const e=engine(),r=run(e,general,String(point(original,general).sales+10));assert(r.error);assert.equal(r.canApply,false);assert.equal(r.session.applied.version,0);assert(r.session.draft);
});
test('specific applied Type protection survives a later gender target',()=>{
 const e=engine();run(e,type,'100');assert.equal(protect(e,type,type).error,null);apply(e);
 protect(e,gender,t.f.type('SLIP ON'));const r=run(e,gender,String(point(e.getSession().applied.commercial,gender).sales+10));assert.equal(r.error,null);const a=apply(e);assert.equal(point(a.candidate,type).sales,100);
});
for(const scope of [gender,general])for(const field of ['cost','margin'])test('aggregate monetary operation is evaluated and keeps sales: '+scope.kind+'/'+field,()=>{
 const e=engine(),m=11,before=point(original,scope,m);const r=run(e,scope,String(field==='cost'?before.cost+1:before.marginPercent+0.1),field,m);assert.equal(r.error,null);assert.equal(point(r.candidate,scope,m).sales,before.sales);assert(r.canApply);apply(e);
});
test('general budget and internal assignments are different operations in one session',()=>{
 const e=engine(),b=run(e,general,'550','receipt-budget');assert.equal(b.error,null);const a=apply(e);assert.equal(a.candidate.inventory.distribution.months.find(m=>m.month===12).budget,'550');
 const previousGeneral=a.candidate.inventory.scopes.find(s=>s.scope.kind==='general').months[11].closing;
 assert.equal(run(e,type,'100','receipt-assignment').error,null);const assigned=apply(e);assert.equal(assigned.candidate.inventory.scopes.find(s=>s.scope.kind==='general').months[11].closing,previousGeneral);
 const draft=run(e,gender,'150','receipt-assignment');assert.equal(draft.error,null);const month=draft.candidate.inventory.distribution.months.find(m=>m.month===12);assert.equal(inventoryUnits(month.budget,9),inventoryUnits(month.assigned,9)+inventoryUnits(month.residual,9));
 const held=e.getSession().applied;assert.equal(e.run({kind:'discard'}).session.applied,held);
});
test('restoring a budget operation uses the original budget; discard recovers the applied checkpoint',()=>{
 const e=engine();run(e,general,'550','receipt-budget');apply(e);run(e,general,'600','receipt-budget');
 assert.equal(e.run({kind:'discard'}).candidate.inventory.distribution.months.find(m=>m.month===12).budget,'550');
 const r=e.run({kind:'restore',cell:cell(general,'receipt-budget')});assert.equal(r.error,null);assert.equal(r.candidate.inventory.distribution.months.find(m=>m.month===12).budget,original.inventory.distribution.months.find(m=>m.month===12).budget);
});
test('variation input reuses salesFromVariation and creates a sales operation',()=>{
 const e=engine(),c={...cell(general,'sales',11),variationReference:1000};assert.equal(planningEditorText(c,'110'),'2100');assert.equal(planningEditorText(c,'-100'),'0');assert.equal(planningEditorText(c,''),'');assert.equal(planningEditorText(c,'1.'),'1.');
 const r=e.run({kind:'commit',cell:c,text:'110'});assert.equal(r.error,null);assert.equal(point(r.candidate,general,11).sales,2100);assert.equal(r.session.draft.operations[0].command.action.kind,'set-sales');apply(e);
});
test('overspending retains previous applied and accepted draft operations',()=>{
 const e=engine();run(e,type,'100');const previous=e.getSession().applied;const r=run(e,type,'999999','receipt-assignment');assert(r.error);assert.equal(r.session.applied,previous);assert.equal(r.session.draft.operations.length,1);
});
test('all levels keep October and historical months protected',()=>{for(const scope of [general,gender,type])for(const month of [1,9,10]){const r=run(engine(),scope,'100','sales',month);assert(r.error);assert.equal(r.session.draft,null);}});
test('Enter followed by blur shares one in-flight confirmation instead of duplicating operations',async()=>{
 const messages=[];let worker;const entry={session:t.session(original),key:'controlled-input'};
 const e=createPlanningRuntimeEditor(entry,t.policies(),()=>{},()=>worker={postMessage:m=>messages.push(m),terminate(){},onmessage:null,onerror:null});
 const c=cell(type);e.text(c,'100','75');const first=e.commit(c),second=e.commit(c);assert.equal(first,second);assert.equal(messages.filter(m=>m.message?.kind==='commit').length,1);
 const id=messages.at(-1).id;worker.onmessage({data:{id,error:'controlled response'}});await first;e.dispose();
});
