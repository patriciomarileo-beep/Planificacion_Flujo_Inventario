import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {cacheTrace} from './hybrid-replay-cache-observer.fixtures.mjs';
const base='../../../../components/menus/flujo-inventario-gtc/compartido/';
const{syntheticMerrellTextSource,now}=await import(base+'planning-hybrid-text.fixtures.mjs');
const{preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES:policies}=await import(base+'planning-scenario-runtime.ts');
const{createPlanningEditorEngine}=await import(base+'planning-scenario-editor-engine.ts');
const{freezeScenario}=await import(base+'planning-scenario-model.ts');
const{financialGraphEqual}=await import(base+'planning-scenario-financial-integrity.ts');
const{validateFinancialScenarioCandidate}=await import(base+'planning-scenario-financial-validation.ts');
const{scenarioDraftToken}=await import(base+'planning-scenario-session-model.ts');
const{prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore,releaseHybridPlanRecoveryCache:release}=await import('./hybrid-plan-persistence.ts');
const{recoverPlanningScenarioSession}=await import(base+'planning-scenario-recovery.ts');
let source,prepared;const fetchBefore=globalThis.fetch,general={kind:'general'},woman={kind:'gender',gender:'MUJER'},botin={kind:'type',gender:'MUJER',type:'BOTIN'},shoe={kind:'type',gender:'MUJER',type:'ZAPATILLA'};
before(async()=>{globalThis.fetch=()=>{throw Error('MERRELL synthetic cache regressions forbid network');};source=await syntheticMerrellTextSource();prepared=await preparePlanningRuntime(source.source);});
after(()=>{globalThis.fetch=fetchBefore;release();});
const engine=(original=prepared.session.original)=>createPlanningEditorEngine(original,prepared.session.sources,policies,()=>now);
const point=(e,scope)=>{const m=e.getSession().applied.commercial.commerce.months[11];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);};
const cell=(scope,field='sales')=>({key:JSON.stringify([scope,field,12]),scope,month:12,field});
function commit(e,scope,delta=1,apply=true){const value=point(e,scope).sales+delta;assert.equal(e.run({kind:'commit',cell:cell(scope),text:value.toFixed(9)}).error,null);if(apply)assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);}
const assertBounded=()=>{const s=cacheTrace.summary();assert(s.maxSlots<=2);assert.equal(s.protectedEvictions,0);};

test('discarded preview does not evict the verified applied checkpoint in the reproduced sequence',()=>{
 const e=engine();commit(e,general);commit(e,general);commit(e,woman);const applied=e.getSession().applied;cacheTrace.reset();cacheTrace.mark('discarded-preview');commit(e,botin,3,false);assert.equal(e.run({kind:'discard'}).error,null);assert.equal(e.getSession().applied,applied);cacheTrace.mark('next-application');commit(e,botin,2);assert.equal(e.getSession().applied.version,4);assert.equal(cacheTrace.summary().fullExistingHistories,0);assertBounded();
});

test('the applied checkpoint stays pinned when a draft has more than one operation and many previews',()=>{
 const e=engine();commit(e,general);const applied=e.getSession().applied;cacheTrace.reset();for(let i=1;i<=4;i++)commit(e,botin,i,false);assert.equal(e.getSession().applied,applied);assert.equal(e.getSession().draft.operations.length,4);assert.equal(e.run({kind:'discard'}).error,null);assert.equal(e.getSession().applied,applied);commit(e,woman,2);assert.equal(e.getSession().applied.version,2);assert.equal(e.getSession().applied.commercial.operations.length,2);assert.equal(cacheTrace.summary().fullExistingHistories,0);assertBounded();
});

test('successive discard and restore preserve the diary without repeated validation rebuilds',()=>{
 const e=engine();commit(e,botin);cacheTrace.reset();for(let i=0;i<3;i++){
  assert.equal(e.run({kind:'commit',cell:cell(botin,'margin'),text:String(45+i)}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
  const applied=e.getSession().applied;commit(e,shoe,1,false);assert.equal(e.run({kind:'discard'}).error,null);assert.equal(e.getSession().applied,applied);
  assert.equal(e.run({kind:'restore',cell:cell(botin,'margin')}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
 }
 assert.equal(e.getSession().applied.version,7);assert.equal(e.getSession().applied.commercial.operations.length,7);assert.equal(cacheTrace.summary().fullExistingHistories,0);assert.equal(cacheTrace.summary().restoreResets,3);assertBounded();
});

test('exact journal comparison never returns a discarded branch with different amounts',()=>{
 const e=engine();commit(e,general);const before=point(e,botin).sales;commit(e,botin,10,false);const abandoned=e.getSession().draft.candidate;assert.equal(e.run({kind:'discard'}).error,null);cacheTrace.reset();commit(e,botin,20);assert.equal(point(e,botin).sales,before+20);assert.notEqual(e.getSession().applied.commercial,abandoned);assert.equal(cacheTrace.summary().fullExistingHistories,0);assertBounded();
});

test('a separately frozen original cannot reuse another scenario cache even with equal identity text',()=>{
 const a=engine();commit(a,general);const stable=a.getSession().applied,copy=freezeScenario(structuredClone(prepared.session.original)),b=engine(copy);cacheTrace.reset();commit(b,general);assert.equal(a.getSession().applied,stable);assert(cacheTrace.events.some(e=>e.kind==='replay'&&e.stage==='begin'&&e.requested===1&&e.start===0));commit(a,botin);assert.equal(b.getSession().applied.version,1);assertBounded();
});

test('source revisions and financial tampering still reject a warm cached candidate and preserve the draft',()=>{
 const e=engine();commit(e,botin);commit(e,shoe,1,false);const held=e.getSession();assert(e.run({kind:'apply',sources:{...held.sources,revisions:{...held.sources.revisions,toolbox:'synthetic-new-revision'}}}).error);assert.equal(e.getSession(),held);assert(e.run({kind:'apply',sources:{...held.sources,sourceIdentity:held.sources.sourceIdentity+'-synthetic-revoked-permission'}}).error);assert.equal(e.getSession(),held);
 const candidate=structuredClone(held.draft.candidate);candidate.commerce.months[11].general.sales++;const forged=freezeScenario({...held,draft:{...held.draft,candidate:freezeScenario(candidate)}});const result=validateFinancialScenarioCandidate(forged,{id:'synthetic-cache-tamper',token:scenarioDraftToken(forged),currentSources:held.sources,policies});assert.equal(result.canApply,false);assert.equal(e.getSession(),held);assert.equal(e.run({kind:'discard'}).error,null);
});

test('the two-slot cache preserves reservations, protection, 312 records and exact recovery',()=>{
 const e=engine();assert.equal(e.run({kind:'commit',cell:cell(woman,'receipt-assignment'),text:'100'}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);commit(e,botin);assert.equal(e.run({kind:'protect',cell:cell(botin,'margin'),target:botin,field:'margin',value:true}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
 const saved=e.getSession(),plan=prepare(saved,{id:'a7868641-7b8d-44a7-aaf2-9998c8c4daf5',updatedAt:new Date(now).toISOString(),updatedBy:'synthetic.merrell@forus.cl',identity:source.identity});assert.equal(Object.values(plan.tables).reduce((n,r)=>n+r.length,0),312);release();const recovered=restore(plan,{...source.context,identity:source.identity}).checkpoint;recoverPlanningScenarioSession(recovered,policies);assert(financialGraphEqual(recovered,saved));assertBounded();
});
