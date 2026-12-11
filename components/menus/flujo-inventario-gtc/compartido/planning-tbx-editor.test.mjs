import test from 'node:test';import assert from 'node:assert/strict';
import {bundle,all,now,identity} from './planning-tbx-editor.fixtures.mjs';
const {createPlanningRuntimeRegistry,EXPERIMENTAL_PLANNING_POLICIES}=await import('./planning-scenario-runtime.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {inventoryUnits,quantizeInventorySource}=await import('./inventory-distribution-money.ts');
const registry=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,()=>now);
const o=await registry.prepareTbxOriginals(bundle()),entry=registry.prepareTbxEditor(o,90),original=entry.session.original,sources=entry.session.sources;
const type={kind:'type',gender:'MUJER',type:'BOTIN'},woman={kind:'gender',gender:'MUJER'},general={kind:'general'};
const cell=(field='sales',scope=type,month=12)=>({key:JSON.stringify([field,scope,month]),scope,month,field});
const engine=(source=original,clock=()=>now)=>createPlanningEditorEngine(source,{...sources,scenarioKey:source.identity.key,sourceIdentity:source.sourceIdentity,revisions:source.identity.revisions,financialSourceIdentity:source.commerce.sourceIdentity},EXPERIMENTAL_PLANNING_POLICIES,clock);
const commit=(e,field,value,scope=type,month=12)=>e.run({kind:'commit',cell:cell(field,scope,month),text:value});
const point=(s,scope=type,month=12)=>{const m=s.commerce.months[month-1];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(p=>p.gender===scope.gender):m.groups.find(p=>p.gender===scope.gender&&p.type===scope.type);};
const q=v=>inventoryUnits(quantizeInventorySource(v,9).value,9);
const value=(s,id,scope=type,month=12)=>s.tbx.views.find(v=>v.scope.gender===(scope.kind==='general'?all:JSON.stringify(scope.gender))&&v.scope.type===(scope.kind==='type'?JSON.stringify(scope.type):all)).rows.find(r=>r.id===id).cells[month-1].value;

test('direct TBX originals use the same session without legacy H4.2C, Toolbox or a second registry',()=>{
 assert.equal(original.originals.commercial,null);assert.equal(original.originals.totals,null);assert.equal(original.inventory,undefined);
 assert.equal(original.tbx.packet.source.identity.model,'tbx');assert.equal(entry.session.mode,'shadow-session');assert(Object.isFrozen(original));assert.equal(registry.prepareTbxEditor(o,90),entry);
});
test('Type candidate updates commercial, inventory and indicators while applied remains untouched',()=>{
 const r=commit(engine(),'sales','100');assert.equal(r.error,null);assert.equal(r.canApply,true);assert.equal(point(r.candidate).sales,100);assert.equal(r.session.applied.version,0);
 assert.notEqual(point(r.candidate).cost,point(original).cost);assert.equal(value(r.candidate,'sales'),100);assert.notEqual(value(r.candidate,'closing'),value(original,'closing'));
 for(const id of ['financial-days','coverage-days','gmroi'])assert.notEqual(value(r.candidate,id),null);
});
test('six commercial directions preserve Type-Gender composition and the General unassigned balance',()=>{
 for(const scope of [type,woman,general]){
  const r=commit(engine(),'sales',String(point(original,scope).sales+100),scope);assert.equal(r.error,null);
  const m=r.candidate.commerce.months[11];assert.equal(q(m.general.sales)-m.groups.reduce((n,g)=>n+(g.sales===null?0n:q(g.sales)),0n),inventoryUnits(m.unassignedSales,9));
  assert.equal(q(m.genders.find(p=>p.gender==='MUJER').sales),m.groups.filter(g=>g.gender==='MUJER').reduce((n,g)=>n+q(g.sales),0n));
 }
});
test('cost and margin edits preserve sales and reuse compatible monetary distribution',()=>{
 for(const [field,text] of [['cost','40'],['margin','55']]){
  const r=commit(engine(),field,text);assert.equal(r.error,null);assert.equal(point(r.candidate).sales,point(original).sales);assert.equal(r.canApply,true);
  if(field==='cost')assert.equal(point(r.candidate).cost,40);else assert(Math.abs(point(r.candidate).marginPercent-55)<1e-7);
 }
});
test('financial-memory application and discard preserve every original historical cell',()=>{
 const e=engine();commit(e,'sales','100');const applied=e.run({kind:'apply',sources});assert.equal(applied.error,null);assert.equal(applied.session.applied.publicationDomain,'financial-memory');
 commit(e,'sales','130');const discarded=e.run({kind:'discard'});assert.equal(discarded.session.applied,applied.session.applied);assert.equal(point(discarded.candidate).sales,100);
 for(let i=0;i<8;i++)assert.deepEqual(discarded.candidate.months[i],original.months[i]);
 for(const v of discarded.candidate.tbx.views){const base=original.tbx.views.find(p=>JSON.stringify(p.scope)===JSON.stringify(v.scope));for(const row of v.rows.filter(r=>r.id!=='coverage-days'))assert.deepEqual(row.cells.slice(0,8),base.rows.find(r=>r.id===row.id).cells.slice(0,8));}
});
test('cell and month restoration replay the original financial values',()=>{
 for(const kind of ['restore','restore-month']){
  const e=engine();commit(e,'sales','100');e.run({kind:'apply',sources});const restored=e.run({kind,cell:cell()});assert.equal(restored.error,null);assert.equal(point(restored.candidate).sales,point(original).sales);assert.equal(point(restored.candidate).cost,point(original).cost);
 }
});
test('empty input is not zero and direct historical months remain protected',()=>{
 for(const month of [1,7,8]){const r=commit(engine(),'sales','100',type,month);assert(r.error);assert.equal(r.session.draft,null);}
 const r=engine().run({kind:'commit',cell:cell(),text:''});assert(r.error);assert.equal(point(r.candidate).sales,point(original).sales);assert.equal(r.canApply,false);
});
test('incompatible receipts reject atomically; a valid general budget conserves assigned plus residual',()=>{
 const e=engine(),before=e.getSession().applied,r=commit(e,'receipt-assignment','999999');assert(r.error);assert.equal(r.session.applied,before);assert.equal(r.canApply,false);
 const budget=commit(engine(),'receipt-budget','1000',general);assert.equal(budget.error,null);assert.equal(budget.canApply,true);const m=budget.candidate.tbx.funding.months[3];assert.equal(q(m.budget),q(m.assigned)+q(m.residual));assert.equal(m.budget,1000);
});
test('receipt deficits do not block a compatible commercial-only application',async()=>{
 const b=bundle();for(const r of b.tables.stock.rows)r.STOCK_COST=r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER'?'1000000':'9999999999';
 const registry=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,()=>now);
 const source=await registry.prepareTbxOriginals(b),base=registry.prepareTbxEditor(source,30).session.original;
 assert.equal(base.tbx.funding.publishable,false);const edited=commit(engine(base),'sales','100');assert.equal(edited.error,null);assert.equal(edited.canApply,true);assert.equal(edited.candidate.tbx.funding.publishable,false);assert.notEqual(value(edited.candidate,'closing'),null);
 assert.equal(edited.candidate.tbx.views.find(v=>v.scope.gender===JSON.stringify('MUJER')&&v.scope.type===JSON.stringify('BOTIN')).rows.find(r=>r.id==='receipts').cells[11].futureBudget.basis,'independent-reference');registry.dispose();
});
test('specific protections survive aggregate writes and impossible reductions preserve the prior draft',()=>{
 const e=engine();commit(e,'sales','100');const p=e.run({kind:'protect',cell:cell(),target:type,field:'sales',value:true});assert.equal(p.error,null);
 e.run({kind:'apply',sources});const r=commit(e,'sales',String(point(p.candidate,woman).sales+100),woman);assert.equal(r.error,null);assert.equal(point(r.candidate).sales,100);
 const bad=commit(e,'sales','1',woman);assert(bad.error);assert.equal(point(bad.session.draft.candidate).sales,100);
});
test('different source revisions, expired leases and stale command versions cannot publish',()=>{
 const e=engine();commit(e,'sales','100');const p=e.getSession().applied,rejected=e.run({kind:'apply',sources:{...sources,sourceIdentity:'other'}});assert(rejected.error);assert.equal(rejected.session.applied,p);
 assert(commit(engine(original,()=>now+999999),'sales','100').error);
 const r=applyPlanningScenario(original,{id:'obsolete',scenarioKey:original.identity.key,expectedVersion:55,action:{kind:'set-sales',scope:type,month:12,value:'100',policy:'protect-specific'}});assert.equal(r.ok,false);assert.equal(r.scenario,original);
});
test('goal and permission namespaces remain independent and no draft is created during reads',()=>{
 assert.notEqual(registry.prepareTbxEditor(o,120).key,entry.key);const r=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:'other'});assert.throws(()=>r.prepareTbxEditor(o,90),/permisos/);r.dispose();assert(entry.binding.source.includes('tbx'));assert.equal(registry.pendingEditor(),null);
});

test('confirmed commercial zero remains distinct from an empty or unknown source value',()=>{
 for(const field of ['sales','cost']){const r=commit(engine(),field,'0');assert.equal(r.error,null);assert.equal(point(r.candidate)[field],0);assert.equal(r.canApply,true);}
});
test('renewing only validity keeps the original, draft and financial publication identity',()=>{
 let clock=now;const e=engine(original,()=>clock),r=commit(e,'sales','100');clock=now+300001;
 e.renewValidity({checkedAt:new Date(clock).toISOString(),expiresAt:new Date(clock+300000).toISOString()});
 assert.equal(e.getSession().draft,r.session.draft);const applied=e.run({kind:'apply',sources});assert.equal(applied.error,null);assert.equal(point(applied.candidate).sales,100);assert.equal(applied.session.original,original);
});
test('the existing Worker transport quarantines a late result from an incompatible source',async()=>{
 const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
 let callback=null,current=true,workerEngine;
 const r=Object.assign({},entry,{session:entry.session}),worker={onmessage:null,onerror:null,terminate(){},
  postMessage(message){if(message.init){workerEngine=engine(message.init.original);return;}callback=()=>worker.onmessage({data:{id:message.id,binding:message.binding,result:workerEngine.run(message.message)}});}};
 const editor=createPlanningRuntimeEditor(r,EXPERIMENTAL_PLANNING_POLICIES,()=>{},()=>worker,()=>current);
 editor.text(cell(),'100',String(point(original).sales));const promise=editor.commit(cell());current=false;callback();assert.equal(await promise,false);assert.equal(r.session.applied,entry.session.applied);assert.match(editor.snapshot().phase,/obsoleto/);editor.dispose();
});
test('real source revisions preserve retained applied/draft sessions and block automatic reuse',async()=>{
 const registry=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,()=>now),b=bundle(),a=await registry.prepareTbxOriginals(b),old=registry.prepareTbxEditor(a,90);
 const newer=structuredClone(b);newer.sourceKey='financial-revision-2';const next=await registry.prepareTbxOriginals(newer),retained=registry.prepareTbxEditor(next,90);
 assert.equal(retained,old);assert.match(retained.sourceConflict,/cambiaron/);assert.equal(retained.session.applied.version,0);registry.dispose();
});

test('coverage responds to changed forward costs without altering direct historical stock or cost',()=>{
 const r=commit(engine(),'cost','1');assert.equal(r.error,null);
 assert.notEqual(value(r.candidate,'coverage-days',type,8),value(original,'coverage-days',type,8));
 for(const id of ['closing','cost','sales','receipts'])assert.equal(value(r.candidate,id,type,8),value(original,id,type,8));
});

test('new observed months beyond August stay protected instead of being overwritten by the provisional editor',async()=>{
 const b=bundle();const observed={...b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===7),MES:9};b.tables.commercial.rows.push(observed);
 const r=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,()=>now),o=await r.prepareTbxOriginals(b);
 assert.throws(()=>r.prepareTbxEditor(o,90),/posteriores a agosto/);r.dispose();
});

test('TBX Worker replies preserve financial equality and immutable original aliases without transferring duplicate packets',async()=>{
 const {packPlanningEditorReply,unpackPlanningEditorReply}=await import('./planning-scenario-editor-wire.ts');
 const e=engine(),reply=commit(e,'sales','100'),wire=packPlanningEditorReply(reply,original),decoded=unpackPlanningEditorReply(structuredClone(wire),original);
 assert.deepEqual(decoded,reply);assert.equal(decoded.session.original,original);assert.equal(decoded.candidate.tbx.packet,original.tbx.packet);
 assert.equal(decoded.candidate.originals,original.originals);assert.equal(decoded.candidate.commerce.originals,original.commerce.originals);
 assert(Object.isFrozen(decoded));assert(Object.isFrozen(decoded.candidate));assert(Object.isFrozen(decoded.candidate.months[11].groups[0]));
 assert(JSON.stringify(wire).length<JSON.stringify(reply).length/2);
 for(let i=0;i<8;i++){const next=commit(e,'sales',String(100+i)),r=unpackPlanningEditorReply(packPlanningEditorReply(next,original),original);
  assert.equal(r.candidate.tbx.packet,original.tbx.packet);assert.equal(r.candidate.tbx.baseline,original.tbx.baseline);
  assert.equal(point(r.candidate).sales,100+i);}
});
test('compact Worker transport rejects references from a different original or an unknown source node',async()=>{
 const {packPlanningEditorReply,unpackPlanningEditorReply}=await import('./planning-scenario-editor-wire.ts');
 const wire=packPlanningEditorReply(commit(engine(),'sales','100'),original);
 assert.throws(()=>unpackPlanningEditorReply({...wire,sourceKey:'other-financial-revision'},original),/otro original/);
 assert.throws(()=>unpackPlanningEditorReply({...wire,root:{source:99999999}},original),/original incompatible/);
});
test('the existing transport accepts compact replies and preserves Apply/Discard state',async()=>{
 const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
 const {packPlanningEditorReply}=await import('./planning-scenario-editor-wire.ts');
 const r={...entry,session:entry.session};let workerEngine;
 const worker={onmessage:null,onerror:null,terminate(){},postMessage(message){
  if(message.init){workerEngine=engine(message.init.original);return;}
  queueMicrotask(()=>worker.onmessage({data:{id:message.id,binding:message.binding,packed:structuredClone(packPlanningEditorReply(workerEngine.run(message.message),original))}}));
 }};
 const editor=createPlanningRuntimeEditor(r,EXPERIMENTAL_PLANNING_POLICIES,()=>{},()=>worker,()=>true);
 editor.text(cell(),'100',String(point(original).sales));assert.equal(await editor.commit(cell()),true);assert.equal(editor.snapshot().candidate.tbx.packet,original.tbx.packet);
 assert.equal(await editor.apply(),true);assert.equal(r.session.applied.version,1);assert.equal(r.session.original,original);
 editor.text(cell(),'125','100');assert.equal(await editor.commit(cell()),true);assert.equal(await editor.discard(),true);
 assert.equal(point(editor.snapshot().candidate).sales,100);editor.dispose();
});

test('aggregate cost and margin commands use the same monetary kernels and preserve commercial residuals',()=>{
 for(const scope of [woman,general])for(const field of ['cost','margin']){
  const before=point(original,scope),text=field==='cost'?String(before.cost+10):'55',r=commit(engine(),field,text,scope);
  assert.equal(r.error,null);assert.equal(r.canApply,true);assert.equal(point(r.candidate,scope).sales,before.sales);
  if(field==='cost')assert(Math.abs(point(r.candidate,scope).cost-before.cost-10)<1e-7);
  else assert(Math.abs(point(r.candidate,scope).marginPercent-55)<1e-7);
 }
});
test('freezing shared financial graphs proves all nested data and never trusts a shallow-frozen mutable child',async()=>{
 const {freezeScenario}=await import('./planning-scenario-model.ts');
 const {deeplyImmutableFinancialData}=await import('./planning-scenario-financial-integrity.ts');
 const child={amount:100},root=Object.freeze({left:child,right:child});
 freezeScenario(root);assert(Object.isFrozen(child));assert(deeplyImmutableFinancialData(root));
 const aliased={a:root,b:root};freezeScenario(aliased);assert.equal(aliased.a,root);assert(deeplyImmutableFinancialData(aliased));
 const date={value:new Date(0)};freezeScenario(date);date.value.setTime(1);assert.equal(deeplyImmutableFinancialData(date),false);
});
