import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {syntheticMerrellTextSource,now,syntheticNotice} from './planning-hybrid-text.fixtures.mjs';
const {preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES:policies}=await import('./planning-scenario-runtime.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import('./planning-scenario-recovery.ts');
const {expandHybridScenarioMetadata}=await import('./planning-hybrid-text.ts');
const {hybridRecoveryOriginalsMatch}=await import('./planning-hybrid-saved-identity.ts');
const {effectivePlanningRuntimeRows}=await import('./planning-scenario-runtime-presentation.ts');
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {financialGraphEqual}=await import('./planning-scenario-financial-integrity.ts');
const {currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
const {planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {packPlanningEditorReply,unpackPlanningEditorReply}=await import('./planning-scenario-editor-wire.ts');
const {freezeScenario}=await import('./planning-scenario-model.ts');
const {inventoryUnits:q}=await import('./inventory-distribution-money.ts');
const {prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore,releaseHybridPlanRecoveryCache}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence.ts');
let source,prepared;
const originalFetch=globalThis.fetch;
before(async()=>{globalThis.fetch=()=>{throw Error('No network in synthetic MERRELL tests');};source=await syntheticMerrellTextSource();prepared=await preparePlanningRuntime(source.source);});
after(()=>{globalThis.fetch=originalFetch;releaseHybridPlanRecoveryCache();});
const type=(gender,type)=>({kind:'type',gender,type}),woman={kind:'gender',gender:'MUJER'},general={kind:'general'},botin=type('MUJER','BOTIN');
const engine=()=>createPlanningEditorEngine(prepared.session.original,prepared.session.sources,policies,()=>now);
const point=(e,scope)=>{const m=e.getSession().applied.commercial.commerce.months[11];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);};
const cell=(scope,field='sales',month=12)=>({key:JSON.stringify([scope,field,month]),scope,month,field});
function commit(e,scope,field,value,apply=true){assert.equal(e.run({kind:'commit',cell:cell(scope,field),text:String(value)}).error,null);if(apply)assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);}
function conserved(e){for(const m of e.getSession().applied.commercial.commerce.months){for(const field of ['salesLedger','costLedger']){assert.equal(m.groups.reduce((n,g)=>n+q(g[field],9),0n),q(m.general[field],9));assert.equal(m.genders.reduce((n,g)=>n+q(g[field],9),0n),q(m.general[field],9));}}}
const metadata=()=>({id:'90328723-e3a4-469d-9eea-17445aa3e418',updatedAt:'2026-12-14T12:00:00.000Z',updatedBy:'synthetic.merrell@forus.cl',identity:source.identity});

test('MERRELL generates all 26 potential sheets, including sheets never visited',()=>{
 assert.match(syntheticNotice,/SYNTHETIC/);assert.equal(prepared.session.original.inventory.scopes.length,26);
 assert.equal(prepared.session.original.inventory.scopes.filter(s=>s.scope.kind==='gender').length,5);
 assert(prepared.session.original.hybridTexts);assert(prepared.session.original.hybridTexts.pool.texts.length>0);
 assert.equal(source.context.brand,'MERRELL');
});
test('metadata compaction preserves source revalidation, execution-only renewals and permission/content conflicts',()=>{
 const input=source.source,entry={...prepared,key:'synthetic-merrell',general:null,binding:{identity:source.identity,context:'synthetic',source:'synthetic'},validity:planningRuntimeValidity(source.snapshot,source.catalog)};
 const incoming={identity:source.identity,context:source.context,snapshot:source.snapshot,catalog:source.catalog,commercial:input.input.totals,
  distribution:input.input.commercial,businesses:input.input.businesses,historyVersion:input.inventory.historyVersion,sourceModifiedAt:input.inventory.sourceModifiedAt,
  history:input.inventory.history,anchor:input.inventory.anchor,generalMonths:input.generalMonths,budget:input.indicators.budget,accounting:input.indicators.accounting,reference:null};
 assert(currentRuntimeOriginalsMatch(entry,incoming,now));
 const renewed=structuredClone(incoming);
 const renew=s=>{s.fetchedAt=new Date(now+500).toISOString();s.checkedAt=new Date(now+1000).toISOString();s.expiresAt=new Date(now+301000).toISOString();for(const row of Object.values(s.sources))row.jobId='synthetic-new-job';if(s.hybridReceipts)renew(s.hybridReceipts.base);if(s.hybridStocks)renew(s.hybridStocks.base);};
 renew(renewed.snapshot);renewed.catalog.fetchedAt=new Date(now+500).toISOString();renewed.catalog.expiresAt=new Date(now+301000).toISOString();
 assert(currentRuntimeOriginalsMatch(entry,renewed,now+1000));
 const amount=structuredClone(incoming);amount.commercial.scenarios[0].months[0].sales++;assert.equal(currentRuntimeOriginalsMatch(entry,amount,now),false);
 const permission=structuredClone(incoming);permission.identity.permissionScope='another-synthetic-scope';assert.equal(currentRuntimeOriginalsMatch(entry,permission,now),false);
});
test('the six communication directions reuse the shared editor and preserve successive Type changes',()=>{
 const e=engine(),first=point(e,botin).sales;commit(e,botin,'sales',first+1);assert.equal(point(e,botin).sales,first+1);conserved(e);
 const other=type('MUJER','ZAPATILLA');commit(e,other,'sales',point(e,other).sales+2);assert.equal(point(e,botin).sales,first+1);conserved(e);
 commit(e,type('HOMBRE','BOTIN'),'sales',point(e,type('HOMBRE','BOTIN')).sales+3);conserved(e);
 commit(e,woman,'sales',point(e,woman).sales+4);conserved(e);
 commit(e,general,'sales',point(e,general).sales+5);conserved(e);
 const s=e.getSession();assert.equal(s.applied.version,5);assert.equal(s.applied.commercial.operations.length,5);
 const applied=s.applied;for(let i=0;i<10;i++)for(const scope of [general,woman,botin,woman,general]){point(e,scope);assert.equal(e.getSession().applied,applied);}
});
test('cost and commercial margin edits retain their existing ledger and rejection rules',()=>{
 const e=engine();commit(e,botin,'margin',45);assert(Math.abs(point(e,botin).marginPercent-45)<1e-10);conserved(e);
 const protectedApplied=e.getSession().applied;assert(e.run({kind:'commit',cell:cell(botin,'cost'),text:String(point(e,botin).cost+1)}).error);assert.equal(e.getSession().applied,protectedApplied);assert.equal(e.run({kind:'discard'}).error,null);
 const costOnly=engine();commit(costOnly,botin,'cost',point(costOnly,botin).cost+1);conserved(costOnly);
 const applied=e.getSession().applied;commit(e,botin,'sales',point(e,botin).sales+1,false);
 assert.equal(e.run({kind:'discard'}).error,null);assert.equal(e.getSession().applied,applied);
});
test('Restore uses the existing operation journal and retains prior applied commands',()=>{
 const e=engine(),initial=point(e,botin).sales;commit(e,botin,'sales',initial+1);
 assert.equal(e.run({kind:'restore',cell:cell(botin)}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
 assert.equal(point(e,botin).sales,initial);assert.equal(e.getSession().applied.commercial.operations.length,2);conserved(e);
});
test('historical direct data stays protected and a source revision conflict preserves the draft',()=>{
 const e=engine(),original=e.getSession();assert(e.run({kind:'commit',cell:cell(botin,'sales',1),text:'1'}).error);assert.equal(e.getSession(),original);
 commit(e,botin,'sales',point(e,botin).sales+1,false);const pending=e.getSession();
 assert(e.run({kind:'apply',sources:{...prepared.session.sources,revisions:{...prepared.session.sources.revisions,toolbox:'changed-synthetic-revision'}}}).error);
 assert.equal(e.getSession(),pending);assert.equal(e.run({kind:'discard'}).error,null);
});
test('existing receipt reservations from 100 to 101 remain applied or discarded atomically',()=>{
 const e=engine();commit(e,woman,'receipt-assignment',100);const one=e.getSession().applied;
 commit(e,woman,'receipt-assignment',101,false);assert.equal(e.run({kind:'discard'}).error,null);assert.equal(e.getSession().applied,one);
 commit(e,woman,'receipt-assignment',101);assert.equal(e.getSession().applied.version,2);
 for(const m of e.getSession().applied.commercial.inventory.distribution.months)if(m.budget!==null)assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));
});
test('three-table round trip preserves the entire applied graph, every warning, ledger and protection',()=>{
 const e=engine();commit(e,botin,'sales',point(e,botin).sales+1);
 const c=cell(botin,'margin');assert.equal(e.run({kind:'protect',cell:c,target:botin,field:'margin',value:true}).error,null);
 assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
 const saved=e.getSession(),packet=prepare(saved,metadata());
 assert.deepEqual(Object.fromEntries(Object.entries(packet.tables).map(([k,v])=>[k,v.length])),{general:12,gender:60,type:240});
 for(const rows of Object.values(packet.tables))for(const row of rows){const {hybrid:_archive,...legacyDetail}=JSON.parse(row.DETALLE_JSON);assert(!JSON.stringify(legacyDetail).includes('[[hybrid-text-v1:'));}
 const recovered=restore(JSON.parse(JSON.stringify(packet)),{...source.context,identity:source.identity}).checkpoint;
 assert(financialGraphEqual(recovered,saved));
 assert(financialGraphEqual(expandHybridScenarioMetadata(recovered.applied.commercial,recovered.applied.commercial),expandHybridScenarioMetadata(saved.applied.commercial,saved.applied.commercial)));
 recoverPlanningScenarioSession(recovered,policies);
 const resumed=createPlanningEditorEngine(recovered.original,recovered.sources,policies,()=>now,recovered);
 commit(resumed,type('HOMBRE','BOTIN'),'sales',point(resumed,type('HOMBRE','BOTIN')).sales+1);conserved(resumed);
});
test('an old literal-metadata Hybrid checkpoint stays editable and matches the new immutable originals',()=>{
 const compact=prepared.session.original,{hybridTexts:_texts,...literal}=expandHybridScenarioMetadata(compact,compact),legacy=freezeScenario(literal);
 assert(hybridRecoveryOriginalsMatch(compact,legacy));assert(hybridRecoveryOriginalsMatch(legacy,compact));
 const e=createPlanningEditorEngine(legacy,prepared.session.sources,policies,()=>now);commit(e,botin,'sales',point(e,botin).sales+1);
 assert.equal(e.getSession().applied.commercial.hybridTexts,undefined);conserved(e);
});

test('new and literal representations produce identical complete financial results and tooltips',()=>{
 const compact=prepared.session.original,{hybridTexts:_texts,...literal}=expandHybridScenarioMetadata(compact,compact),legacy=freezeScenario(literal);
 const optimized=engine(),reference=createPlanningEditorEngine(legacy,prepared.session.sources,policies,()=>now);
 for(const e of [optimized,reference])commit(e,botin,'sales',point(e,botin).sales+1);
 const normalize=s=>{const {hybridTexts:_texts,...plain}=expandHybridScenarioMetadata(s,s);return plain;};
 assert(financialGraphEqual(normalize(optimized.getSession().applied.commercial),normalize(reference.getSession().applied.commercial)));
 const filters={...source.context,collection:GTC_ALL,gender:JSON.stringify('MUJER'),type:JSON.stringify('BOTIN')},rows=source.source.adapter.read(filters).rows;
 const a=effectivePlanningRuntimeRows(optimized.getSession().applied.commercial,botin,rows);
 const b=effectivePlanningRuntimeRows(reference.getSession().applied.commercial,botin,rows);
 assert.deepEqual(a,b);assert(!JSON.stringify(a).includes('[[hybrid-text-v1:'));
});

test('tampering with a financial amount or a pooled warning is rejected with the previous applied intact',async()=>{
 const {validateFinancialScenarioCandidate}=await import('./planning-scenario-financial-validation.ts');
 const {scenarioDraftToken}=await import('./planning-scenario-session-model.ts');
 const e=engine();commit(e,botin,'sales',point(e,botin).sales+1,false);const session=e.getSession();
 for(const change of [s=>s.commerce.months[11].general.sales++,s=>s.hybridTexts.pool.pieces[0]+=' altered warning']){
  const candidate=structuredClone(session.draft.candidate);change(candidate);
  const forged=freezeScenario({...session,draft:{...session.draft,candidate:freezeScenario(candidate)}});
  const r=validateFinancialScenarioCandidate(forged,{id:'synthetic-merrell-tamper',token:scenarioDraftToken(forged),currentSources:session.sources,policies});
  assert.equal(r.canApply,false);assert.equal(e.getSession(),session);
 }
});
test('both existing Worker reply paths retain the complete dictionary and readable tooltips across realms',()=>{
 const e=engine(),original=prepared.session.original,receiver=freezeScenario(structuredClone(original));
 const reply=e.run({kind:'commit',cell:cell(botin),text:String(point(e,botin).sales+1)});assert.equal(reply.error,null);
 const packed=unpackPlanningEditorReply(structuredClone(packPlanningEditorReply(reply,original)),receiver);
 assert(financialGraphEqual(packed,reply));assert(financialGraphEqual(structuredClone(reply),reply));
 assert(financialGraphEqual(expandHybridScenarioMetadata(packed.candidate,packed.candidate),expandHybridScenarioMetadata(reply.candidate,reply.candidate)));
 assert.equal(e.run({kind:'discard'}).error,null);
});
