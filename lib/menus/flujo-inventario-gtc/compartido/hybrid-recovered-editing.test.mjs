import test,{before,after,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {cacheTrace} from './hybrid-replay-cache-observer.fixtures.mjs';
const base='../../../../components/menus/flujo-inventario-gtc/compartido/';
const {syntheticMerrellTextSource,now}=await import(base+'planning-hybrid-text.fixtures.mjs');
const {preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES:policies}=await import(base+'planning-scenario-runtime.ts');
const {createPlanningEditorEngine}=await import(base+'planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import(base+'planning-scenario-recovery.ts');
const {hasVerifiedHybridRecoverySource,copyHybridFinancialData}=await import(base+'planning-scenario-recovery-working-copy.ts');
const {financialGraphEqual}=await import(base+'planning-scenario-financial-integrity.ts');
const {freezeScenario}=await import(base+'planning-scenario-model.ts');
const {validateFinancialScenarioCandidate}=await import(base+'planning-scenario-financial-validation.ts');
const {scenarioDraftToken}=await import(base+'planning-scenario-session-model.ts');
const {prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore,releaseHybridPlanRecoveryCache:release}=await import('./hybrid-plan-persistence.ts');
let data,prepared,serial=0;const oldFetch=globalThis.fetch;
const general={kind:'general'},woman={kind:'gender',gender:'MUJER'},botin={kind:'type',gender:'MUJER',type:'BOTIN'};
const cell=(scope,field='sales')=>({key:JSON.stringify([scope,field,12]),scope,field,month:12});
const run=(e,m)=>{const r=e.run(m);assert.equal(r.error,null,r.error);return r;};
const engine=r=>createPlanningEditorEngine(r?.original??prepared.session.original,r?.sources??prepared.session.sources,policies,()=>now,r);
const point=(e,scope=botin)=>{const m=e.getSession().applied.commercial.commerce.months[11];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);};
function commit(e,scope,field,value){run(e,{kind:'commit',cell:cell(scope,field),text:Number(value).toFixed(9)});run(e,{kind:'apply',sources:e.getSession().sources});}
const df=(e,scope)=>e.getSession().applied.commercial.indicators.points.find(p=>p.scope.kind===scope.kind&&p.scope.gender===scope.gender&&p.scope.type===scope.type&&p.id==='financial-days'&&p.period.kind==='month'&&p.period.month===12);
function saveRecover(e){const saved=e.getSession(),packet=prepare(saved,{id:'9354b0ea-c711-4b52-9152-'+String(++serial).padStart(12,'0'),updatedAt:new Date(now).toISOString(),updatedBy:'synthetic.merrell@forus.cl',identity:data.identity});release();const recovered=restore(packet,{...data.context,identity:data.identity}).checkpoint;recoverPlanningScenarioSession(recovered,policies);assert(financialGraphEqual(recovered,saved));assert.equal(Object.values(packet.tables).flat().length,312);return recovered;}
before(async()=>{globalThis.fetch=()=>{throw Error('Synthetic MERRELL recovered editing forbids network');};data=await syntheticMerrellTextSource();prepared=await preparePlanningRuntime(data.source);});
after(()=>{release();globalThis.fetch=oldFetch;});
afterEach(()=>{release();global.gc?.();});

test('recovered editing separates verification from live caches and restores only once',()=>{
 const e=engine();commit(e,general,'sales',point(e,general).sales+.1);commit(e,botin,'margin',45);
 const recovered=saveRecover(e);assert(hasVerifiedHybridRecoverySource(recovered.original));const continued=engine(recovered),original=continued.getSession().original;
 cacheTrace.reset();run(continued,{kind:'restore',cell:cell(botin,'margin')});const draft=continued.getSession();
 const request={id:'synthetic-second-validation',token:scenarioDraftToken(draft),currentSources:draft.sources,policies};
 const a=validateFinancialScenarioCandidate(draft,request),b=validateFinancialScenarioCandidate(draft,{...request,id:'synthetic-third-validation'});
 assert(a.canApply&&b.canApply);assert(a.snapshot===b.snapshot,'the same live candidate must reuse its financial snapshot');
 run(continued,{kind:'apply',sources:recovered.sources});
 assert.equal(cacheTrace.summary().restoreResets,1);assert.equal(cacheTrace.summary().fullExistingHistories,0);
 assert(cacheTrace.events.filter(x=>x.kind==='replay').every(x=>x.recovery===false));
 assert(continued.getSession().original===original,'original identity changed');assert.equal(continued.getSession().applied.version,3);
 const held=continued.getSession().applied;run(continued,{kind:'commit',cell:cell(botin),text:(point(continued).sales+.01).toFixed(9)});run(continued,{kind:'discard'});assert(continued.getSession().applied===held,'discard replaced the applied checkpoint');
 assert.equal(Object.values(prepare(continued.getSession(),{id:'9354b0ea-c711-4b52-9152-000000999999',updatedAt:new Date(now).toISOString(),updatedBy:'synthetic.merrell@forus.cl',identity:data.identity}).tables).flat().length,312);assert(cacheTrace.summary().maxSlots<=2);assert.equal(cacheTrace.summary().protectedEvictions,0);
});

test('recovered cached candidates still reject source, permission, token and financial changes atomically',()=>{
 const e=engine();commit(e,botin,'sales',point(e).sales+1);const c=engine(saveRecover(e));run(c,{kind:'commit',cell:cell(botin),text:(point(c).sales+1).toFixed(9)});const held=c.getSession();
 for(const sources of [{...held.sources,revisions:{...held.sources.revisions,toolbox:'synthetic-new'}},{...held.sources,sourceIdentity:held.sources.sourceIdentity+'-revoked'}]){assert(c.run({kind:'apply',sources}).error);assert(c.getSession()===held,'rejected publication replaced the session');}
 const bad=copyHybridFinancialData(held.draft.candidate);bad.commerce.months[11].general.sales++;
 const forged=freezeScenario({...held,draft:{...held.draft,candidate:freezeScenario(bad)}});assert.equal(validateFinancialScenarioCandidate(forged,{id:'synthetic-forged',token:scenarioDraftToken(forged),currentSources:held.sources,policies}).canApply,false);
 assert.equal(validateFinancialScenarioCandidate(held,{id:'synthetic-stale',token:{...scenarioDraftToken(held),appliedVersion:999},currentSources:held.sources,policies}).canApply,false);
 run(c,{kind:'discard'});assert(c.getSession().applied===held.applied,'discard replaced the applied checkpoint');
});

test('compatible DF inverses for General and Type remain exact across save, recovery, discard and restore',()=>{
 for(const scope of [general,botin]){
  const e=engine(),initial=df(e,scope);assert(initial?.value!==null&&initial?.value!==undefined);
  commit(e,scope,'financial-days-target',initial.value+.5);const r=saveRecover(e),c=engine(r),held=c.getSession().applied;
  run(c,{kind:'commit',cell:cell(scope,'financial-days-target'),text:(df(c,scope).value+.1).toFixed(9)});run(c,{kind:'discard'});assert(c.getSession().applied===held,'discard replaced recovered applied');
  run(c,{kind:'restore',cell:cell(scope,'financial-days-target')});run(c,{kind:'apply',sources:r.sources});assert(Math.abs(df(c,scope).value-initial.value)<1e-7);
  commit(c,scope,'financial-days-target',initial.value+.25);assert.equal(c.getSession().applied.commercial.inventory.scopes.length,26);
 }
});

test('mixed history with DF barriers, reservations, protections and a restoration recovers exactly',()=>{
 const e=engine();commit(e,woman,'receipt-assignment',100);commit(e,general,'sales',point(e,general).sales+.2);
 commit(e,general,'financial-days-target',df(e,general).value+.5);commit(e,botin,'margin',45);
 run(e,{kind:'protect',cell:cell(botin,'margin'),target:botin,field:'margin',value:true});run(e,{kind:'apply',sources:e.getSession().sources});
 const r=saveRecover(e),c=engine(r);assert.equal(c.getSession().applied.commercial.inventory.receiptPlan.targets.length,1);assert(c.getSession().applied.commercial.commercialProtections.length>0);
 commit(c,general,'financial-days-target',df(c,general).value+.25);
 run(c,{kind:'restore',cell:cell(general,'financial-days-target')});run(c,{kind:'apply',sources:r.sources});assert.equal(c.getSession().applied.commercial.operations.length,7);
 assert(Object.isFrozen(c.getSession().original));assert.equal(c.getSession().applied.commercial.inventory.scopes.length,26);
});


test('a preexisting incompatible Gender DF target remains rejected without replacing the applied state',()=>{
 const e=engine(),held=e.getSession().applied,p=df(e,woman);
 const result=e.run({kind:'commit',cell:cell(woman,'financial-days-target'),text:(p.value+.5).toFixed(9)});
 assert(result.error?.includes('El candidato no alcanza el objetivo DF'));
 assert(e.getSession().applied===held);run(e,{kind:'discard'});assert(e.getSession().applied===held);
});
