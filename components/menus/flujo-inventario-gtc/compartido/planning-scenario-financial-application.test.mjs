import test from'node:test';import assert from'node:assert/strict';
import * as t from'./planning-scenario-financial.fixtures.mjs';
const{x,f,apply,draft,session,request,publication:pub,freezeScenario}=t;
const{original:base}=await x.capturedIndicators(),botin=f.type('BOTIN'),general=f.general;
test('captured November macro application preserves a protected specific Type',()=>{
 let s=f.op(draft(session(base),general),f.action(botin,'100',11),'botin');
 s=f.op(s,{kind:'protect-commercial',month:11,scope:botin,field:'sales',value:true},'protect');
 s=f.op(s,f.action(general,'2100',11,'protect-specific'),'general');
 const result=apply(s,'macro-november');
 assert.equal(f.point(result.applied.commercial,botin,11).effective,100);
 assert.equal(result.applied.commercial.commerce.months[10].general.salesLedger,'2100');
 assert.ok(result.applied.financial.scenario.inventory.scopes.length>3);
});
test('December macro touching commercial-only SLIP ON is blocked and retains the full draft',()=>{
 const s=f.op(draft(session(base),general),f.action(general,'2100',12,'protect-specific'),'general');
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s)),'financial-identity');
});
test('December macro can keep incomplete SLIP ON explicitly protected without invented stocks',()=>{
 let s=f.op(draft(session(base),general),{kind:'protect-commercial',month:12,scope:f.type('SLIP ON'),field:'sales',value:true},'slip-protected');
 s=f.op(s,f.action(general,'2100',12,'protect-specific'),'general');
 const result=apply(s,'macro-december');
 assert.equal(result.applied.commercial.commerce.months[11].general.salesLedger,'2100');
 assert.equal(x.flow.flow(result.applied.financial.scenario,f.type('SLIP ON')).closing,null);
 assert.equal(result.applied.commercial.commerce.months[11].groups.find(g=>g.type==='SLIP ON'&&g.gender==='MUJER').cost,
 base.commerce.months[11].groups.find(g=>g.type==='SLIP ON'&&g.gender==='MUJER').cost);
});
test('minimum financial shortfall is not relabelled as a legitimate pending',()=>{
 let s=f.op(draft(session(base),general),f.action(botin,'4000',11),'stress');
 s=f.op(s,t.budget('0',11),'budget-zero');
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s)),'financial-shortfall');
});
test('financial application performs zero HTTP calls',()=>{
 const prior=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('HTTP forbidden');};
 try{const s=f.op(draft(session(base)),f.action(botin,'90'),'sale');
 assert.equal(pub.publishPlanningScenarioDraft(s,request(s,'no-http')).ok,true);assert.equal(calls,0);}
 finally{globalThis.fetch=prior;}
});
test('applied financial snapshot cannot be replaced with a different calculated checkpoint',()=>{
 const a=apply(f.op(draft(session(base)),f.action(botin,'100'),'sale'),'a');
 const b=apply(f.op(draft(session(base)),t.income(),'income'),'b');
 let s=f.op(draft(a),t.income(),'pending');
 s=freezeScenario({...s,applied:{...s.applied,financial:b.applied.financial}});
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s,'wrong-proof')),'financial-applied');
});
test('pending candidate edited after a validation cannot reuse the earlier result',()=>{
 const first=f.op(draft(session(base)),f.action(botin,'100'),'sale');
 const old=request(first,'old');assert.equal(pub.validatePlanningScenarioPublication(first,old).canPublish,true);
 const second=f.op(first,t.income(),'income');
 t.preserveResult(second,pub.publishPlanningScenarioDraft(second,old),'draft-version');
});
test('known protected commercial amounts remain in the applied snapshot',()=>{
 let s=f.op(draft(session(base)),f.action(botin,'100'),'sale');
 s=f.op(s,{kind:'protect-commercial',month:12,scope:botin,field:'sales',value:true},'lock');
 const applied=apply(s,'protected');
 assert.equal(applied.applied.financial.scenario.commercialProtections[0].target,100);
});
test('all observations and historical financial inputs remain byte-equivalent after application',()=>{
 const s=apply(f.op(draft(session(base)),t.income(),'income'),'history');
 assert.equal(JSON.stringify(s.applied.financial.scenario.inventory.source),JSON.stringify(base.inventory.source));
 for(const scope of base.inventory.scopes){
 const after=s.applied.financial.scenario.inventory.scopes.find(p=>p.id===scope.id);
 assert.equal(JSON.stringify(after.months.filter(p=>p.month<=9)),JSON.stringify(scope.months.filter(p=>p.month<=9)));}
});

test('new currently loaded source identities reject an old otherwise valid draft token',()=>{
 const s=f.op(draft(session(base)),f.action(botin,'100'),'sale'),req=request(s,'source-conflict');
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,{...req,currentSources:{...s.sources,revisions:{...s.sources.revisions,toolbox:'new revision'}}}),'source-conflict');
});
test('current source evidence is required and never inferred from an old token',()=>{
 const s=f.op(draft(session(base)),f.action(botin,'100'),'sale'),req=request(s);
 delete req.currentSources;
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,req),'financial-current-sources');
});

test('exact graph equality handles repeated references without hiding distinct amounts',async()=>{
 const {financialGraphEqual}=await import('./planning-scenario-financial-integrity.ts');
 const shared={money:'1.000000001'},a={one:shared,two:shared};
 assert.equal(financialGraphEqual(a,structuredClone(a)),true);
 assert.equal(financialGraphEqual(a,{one:shared,two:{money:'1.000000002'}}),false);
});
test('exact graph equality keeps null and zero distinct',async()=>{
 const {financialGraphEqual}=await import('./planning-scenario-financial-integrity.ts');
 assert.equal(financialGraphEqual({cost:null},{cost:0}),false);
});
test('deep immutable source proof rejects shallow frozen data and frozen mutable containers',async()=>{
 const {deeplyImmutableFinancialData}=await import('./planning-scenario-financial-integrity.ts');
 assert.equal(deeplyImmutableFinancialData(Object.freeze({nested:{value:1}})),false);
 assert.equal(deeplyImmutableFinancialData(Object.freeze(new Date())),false);
 assert.equal(deeplyImmutableFinancialData(Object.freeze({nested:Object.freeze({value:1})})),true);
});
test('deep immutable source proof rejects an accessor even when the object is frozen',async()=>{
 const {deeplyImmutableFinancialData}=await import('./planning-scenario-financial-integrity.ts');
 assert.equal(deeplyImmutableFinancialData(Object.freeze({get amount(){return 1;}})),false);
});
test('a candidate containing a non-data accessor is never accepted as a financial result',()=>{
 const s=f.op(draft(session(base)),f.action(botin,'100'),'sale'),candidate=structuredClone(s.draft.candidate);
 Object.defineProperty(candidate,'untrusted',{enumerable:true,get(){return 'changing data';}});
 const bad=freezeScenario({...s,draft:{...s.draft,candidate}});
 t.preserveResult(bad,pub.publishPlanningScenarioDraft(bad,request(bad)),'financial-data');
});
