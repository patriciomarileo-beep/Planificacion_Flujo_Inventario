import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {syntheticMerrellTextSource,now} from './planning-hybrid-text.fixtures.mjs';
const {preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES:policies}=await import('./planning-scenario-runtime.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {hybridRecoveryWorkingCopy,canShareHybridFinancialData,shareHybridFinancialBranches}=await import('./planning-scenario-recovery-working-copy.ts');
const {financialGraphEqual}=await import('./planning-scenario-financial-integrity.ts');
const {freezeScenario}=await import('./planning-scenario-model.ts');
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {expandHybridScenarioMetadata}=await import('./planning-hybrid-text.ts');
const {validateFinancialScenarioCandidate}=await import('./planning-scenario-financial-validation.ts');
const {scenarioDraftToken}=await import('./planning-scenario-session-model.ts');
const {prepareHybridPlanPersistence:serialize,restoreHybridPlanPersistence:deserialize,releaseHybridPlanRecoveryCache}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence.ts');
const {recoverPlanningScenarioSession}=await import('./planning-scenario-recovery.ts');
let prepared,source;const fetchBefore=globalThis.fetch;
before(async()=>{globalThis.fetch=()=>{throw Error('Synthetic MERRELL: network forbidden');};source=await syntheticMerrellTextSource();prepared=await preparePlanningRuntime(source.source);});
after(()=>{globalThis.fetch=fetchBefore;releaseHybridPlanRecoveryCache();});
const general={kind:'general'},woman={kind:'gender',gender:'MUJER'},botin={kind:'type',gender:'MUJER',type:'BOTIN'};
const engine=()=>createPlanningEditorEngine(prepared.session.original,prepared.session.sources,policies,()=>now);
const point=(e,scope=botin)=>{const m=e.getSession().applied.commercial.commerce.months[11];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);};
const cell=(scope=botin,field='sales',month=12)=>({key:JSON.stringify([scope,field,month]),scope,field,month});
function commit(e,value,{scope=botin,field='sales',apply=true}={}){assert.equal(e.run({kind:'commit',cell:cell(scope,field),text:String(value)}).error,null);if(apply)assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);}
const mutable=(o,path,value)=>{assert.throws(()=>{o[path]=value;},TypeError);};
const metadata=()=>({id:'0760b6ed-7ce6-4edf-977d-d774bd63b89b',updatedAt:'2026-12-14T12:00:00.000Z',updatedBy:'synthetic.merrell@forus.cl',identity:source.identity});

test('MERRELL initial effective values alias exactly equal deeply frozen originals',()=>{
 const s=prepared.session.original;assert(canShareHybridFinancialData(s));
 assert.equal(s.months,s.originals.months);assert.equal(s.commerce.months,s.commerce.originals.months);
 assert.equal(s.businessDistribution.scopes,s.businessDistribution.originals.scopes);assert.equal(s.businessDistribution.gt,s.businessDistribution.originals.gt);
 assert.equal(s.inventory.scopes,s.inventory.originals.scopes);assert.equal(s.inventory.general,s.inventory.originals.general);
 assert.equal(s.inventory.distribution,s.inventory.originals.distribution);assert.equal(s.indicators.points,s.indicators.originals);
 mutable(s.originals.months[11].general,'effective',-1);mutable(s.inventory.source.snapshot,'revision','mutated');
 assert.equal(typeof source.source.adapter.revisions,'string');
 const lazy=createIntermediatePlanningAdapter({...source.source.viewInput,cacheRevisionReads:true});lazy.captureImmutableOriginal();
 assert.equal(lazy.revisions,source.source.adapter.revisions);
});

test('only the written monthly sales and business branches become mutable workspaces',()=>{
 const s=prepared.session.original,action={kind:'set-sales',month:12,scope:botin,value:'101'};
 const work=hybridRecoveryWorkingCopy(s,action);
 assert.equal(work.originals,s.originals);assert.equal(work.inventory.source,s.inventory.source);assert.equal(work.indicators.source,s.indicators.source);
 assert.equal(work.businessDistribution.originalMatrix,s.businessDistribution.originalMatrix);
 assert.equal(work.months[0],s.months[0]);assert.notEqual(work.months[11],s.months[11]);
 assert.equal(work.commerce.months[0],s.commerce.months[0]);assert.notEqual(work.commerce.months[11],s.commerce.months[11]);
 const a=work.businessDistribution.scopes[0].lines[0],b=s.businessDistribution.scopes[0].lines[0];assert.equal(a.months[0],b.months[0]);assert.notEqual(a.months[11],b.months[11]);
 work.months[11].general.effective=999;assert.notEqual(s.months[11].general.effective,999);
 mutable(work.originals.months[11].general,'effective',999);mutable(work.inventory.originals.scopes[0].months[0],'closing',999);
});

test('mutable graphs and other model markers never qualify for Hybrid reference reuse',()=>{
 const s=prepared.session.original;const mutableCopy=structuredClone(s);assert.equal(canShareHybridFinancialData(mutableCopy),false);assert.throws(()=>hybridRecoveryWorkingCopy(mutableCopy));
 const current=freezeScenario({...s,inventory:{...s.inventory,source:{...s.inventory.source,hybridFinancialPreparation:undefined}}});assert.equal(canShareHybridFinancialData(current),false);
 assert.equal(canShareHybridFinancialData({...s,tbx:{}}),false);
 const withDate=Object.freeze({...s,unexpected:Object.freeze(new Date(now))});assert.equal(canShareHybridFinancialData(withDate),false);
 const hidden=Object.freeze({...s,unexpected:Object.freeze({[Symbol('hidden')]:new Map()})});assert.equal(canShareHybridFinancialData(hidden),false);
 const getter=Object.freeze({...s,unexpected:Object.freeze({get value(){throw Error('must not run getter');}})});assert.equal(canShareHybridFinancialData(getter),false);
});

test('applications share original sources and unchanged branches without linking independent editors',()=>{
 const a=engine(),b=engine(),initial=a.getSession().original,untouched=b.getSession();
 commit(a,point(a).sales+1);const s=a.getSession().applied.commercial;
 assert.equal(s.originals,initial.originals);assert.equal(s.inventory.source,initial.inventory.source);assert.equal(s.indicators.source,initial.indicators.source);
 assert.equal(s.commerce.originals,initial.commerce.originals);assert.equal(s.businessDistribution.originalMatrix,initial.businessDistribution.originalMatrix);
 assert.equal(s.months[0],initial.months[0]);assert.equal(s.commerce.months[0],initial.commerce.months[0]);
 const oldOther=initial.months[11].groups.find(g=>g.gender==='HOMBRE'&&g.type==='BOTIN');const newOther=s.months[11].groups.find(g=>g.id===oldOther.id);assert.equal(newOther,oldOther);
 assert.equal(b.getSession(),untouched);assert.notEqual(point(a).sales,point(b).sales);
 mutable(s.inventory.source.snapshot,'brand','other');mutable(s.months[11].groups[0],'effective',0);
 commit(b,point(b).sales+2);assert.notEqual(point(a).sales,point(b).sales);
 const draftBase=a.getSession().applied;commit(a,point(a).sales+3,{apply:false});assert.equal(a.run({kind:'discard'}).error,null);assert.equal(a.getSession().applied,draftBase);
});

test('restoration can replay multiple months while every earlier checkpoint stays unchanged',()=>{
 const e=engine(),original=e.getSession().original;commit(e,point(e).sales+1);const first=e.getSession().applied;
 commit(e,point(e,woman).sales+2,{scope:woman});const second=e.getSession().applied;
 assert.equal(first.commercial.version,1);assert.equal(first.commercial.operations.length,1);
 assert.equal(e.run({kind:'restore-month',cell:cell()}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
 assert.equal(point(e).sales,original.commerce.months[11].groups.find(p=>p.gender==='MUJER'&&p.type==='BOTIN').sales);
 assert.equal(e.getSession().applied.commercial.operations.length,3);assert.equal(second.commercial.operations.length,2);
 assert.equal(e.getSession().applied.commercial.inventory.source,original.inventory.source);
});

test('exact command caches reject a reused operation id with different contents and retain the source',()=>{
 const s=prepared.session.original;const command={id:'merrell-weak-cache',scenarioKey:s.identity.key,expectedVersion:0,action:{kind:'set-sales',month:12,scope:botin,value:'101'}};
 const first=applyPlanningScenario(s,command);assert(first.ok);const identical=applyPlanningScenario(s,structuredClone(command));assert(identical.ok);assert(financialGraphEqual(first.scenario,identical.scenario));
 const retry=applyPlanningScenario(first.scenario,{...command,action:{...command.action,value:'102'}});assert.equal(retry.ok,false);assert.equal(retry.scenario,first.scenario);
 const branch=applyPlanningScenario(s,{...command,action:{...command.action,value:'102'}});assert(branch.ok);assert.notEqual(first.scenario.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).effective,branch.scenario.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).effective);
});

test('prefix reuse still detects altered financial state, old tokens and permission revisions',()=>{
 const e=engine();commit(e,point(e).sales+1);commit(e,point(e,woman).sales+1,{scope:woman});commit(e,point(e).sales+2,{apply:false});const session=e.getSession();
 const candidate=structuredClone(session.draft.candidate);candidate.inventory.scopes[0].months[11].closing++;
 const forged=freezeScenario({...session,draft:{...session.draft,candidate:freezeScenario(candidate)}});
 const validation=validateFinancialScenarioCandidate(forged,{id:'merrell-forged-prefix',token:scenarioDraftToken(forged),currentSources:session.sources,policies});assert.equal(validation.canApply,false);assert.equal(e.getSession(),session);
 const r=e.run({kind:'apply',sources:{...session.sources,revisions:{...session.sources.revisions,snapshot:'synthetic-real-change'}}});assert(r.error);assert.equal(e.getSession(),session);assert.equal(e.run({kind:'discard'}).error,null);
});

test('sharing preserves nulls, zero signs, aliases, warnings and sparse arrays',()=>{
 const value=freezeScenario({a:[1,null,-0],b:{warning:'Full warning',missing:undefined},sparse:new Array(2)});
 const next=structuredClone(value),reused=shareHybridFinancialBranches(value,next);assert.equal(reused,value);assert(Object.is(reused.a[2],-0));assert.equal(0 in reused.sparse,false);
 const changed=shareHybridFinancialBranches(value,{...next,b:{...next.b,warning:'Different warning'}});assert.notEqual(changed,value);assert.equal(changed.a,value.a);assert.equal(changed.b.warning,'Different warning');
});

test('shared MERRELL plans recover all 312 records and remain editable with full metadata',()=>{
 const e=engine();commit(e,point(e).sales+1);commit(e,100,{scope:woman,field:'receipt-assignment'});const saved=e.getSession(),packet=serialize(saved,metadata());assert.equal(Object.values(packet.tables).reduce((n,r)=>n+r.length,0),312);
 releaseHybridPlanRecoveryCache();const recovered=deserialize(packet,{...source.context,identity:source.identity}).checkpoint;recoverPlanningScenarioSession(recovered,policies);assert(financialGraphEqual(saved,recovered));
 assert.deepEqual(expandHybridScenarioMetadata(saved.applied.commercial,saved.applied.commercial),expandHybridScenarioMetadata(recovered.applied.commercial,recovered.applied.commercial));
 const resumed=createPlanningEditorEngine(recovered.original,recovered.sources,policies,()=>now,recovered);commit(resumed,point(resumed).sales+1);assert.equal(resumed.getSession().applied.version,3);assert.equal(saved.applied.version,2);
});

test('owned MERRELL metadata fragments preserve exact unicode and repeated revision contents',async()=>{
 const {financialTextWriter,financialTextReader}=await import('./financial-text-pool.ts');
 const writer=financialTextWriter(),expected=[];
 for(let version=1;version<=10;version++){const text=JSON.stringify({context:'MERRELL/CALZADO/2026',version,body:('Informaci?n sint?tica \uD83D\uDC5F \uD800 \u0000; ').repeat(2000)});expected.push([writer.intern(text),text]);}
 const read=financialTextReader(writer.pool);for(const[id,text]of expected)assert.equal(read(id),text);
});
