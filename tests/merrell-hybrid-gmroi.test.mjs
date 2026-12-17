import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
const counting={calls:0};globalThis.__merrellAccountingCount=counting;
registerHooks({load(url,context,next){const value=next(url,context);if(url.endsWith('/planning-scenario-accounting.ts')){const source=String(value.source),needle='export function evaluateScenarioAccounting(s: FrozenPlanningScenario,p: ScenarioPlanningPolicies) {';assert(source.includes(needle));return{...value,source:source.replace(needle,needle+'globalThis.__merrellAccountingCount.calls++;')};}return value;}});
const available=existsSync(new URL('../.env.development.local',import.meta.url));
if(!available){test('real MERRELL capture required; no financial fallback is permitted',{skip:'Configure the pinned local frozen capture'},()=>{});}else{
const f=await import('./fixtures/merrell-frozen-runtime.mjs');
const {prepared,runtimeSource,context,identity,now,royaltySnapshot,load,cbase,service}=f;
const{createPlanningEditorEngine}=await load(cbase+'planning-scenario-editor-engine.ts');
const{EXPERIMENTAL_PLANNING_POLICIES:policies}=await load(cbase+'planning-scenario-runtime.ts');
const{hybridGeneralStocks,hybridGeneralGmroiStocks}=await load(cbase+'planning-hybrid-financial-calendar.ts');
const{financialGraphEqual}=await load(cbase+'planning-scenario-financial-integrity.ts');
const{prepareHybridPlanPersistence:save,restoreHybridPlanPersistence:restore,releaseHybridPlanRecoveryCache:release}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence.ts');
const{recoverPlanningScenarioSession}=await load(cbase+'planning-scenario-recovery.ts');
const{withHybridRoyaltyCheckpoint}=await load(cbase+'hybrid-royalty-snapshot.ts');
const{inventoryUnits}=await load(cbase+'inventory-distribution-money.ts');
const original=prepared.session.original,general={kind:'general'},woman={kind:'gender',gender:'MUJER'},botin={kind:'type',gender:'MUJER',type:'BOTIN'},zapatilla={kind:'type',gender:'MUJER',type:'ZAPATILLA'};
const engine=checkpoint=>createPlanningEditorEngine(checkpoint?.original??original,checkpoint?.sources??prepared.session.sources,policies,()=>now,checkpoint);
const sameScope=(a,b)=>a.kind===b.kind&&a.gender===b.gender&&a.type===b.type;
const commerce=(s,scope)=>{const m=s.commerce.months[11];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);};
const flow=(s,scope)=>s.inventory.scopes.find(t=>sameScope(t.scope,scope)).months[11];
const cell=(scope,field)=>({key:JSON.stringify([scope,field,12]),scope,field,month:12});
const act=(e,scope,field,text)=>e.run({kind:'commit',cell:cell(scope,field),text:String(text)});
const publish=e=>{const r=e.run({kind:'apply',sources:e.getSession().sources});assert.equal(r.error,null);return e.getSession().applied.commercial;};
const balanceInput=s=>({scope:context,rows:s.inventory.general,history:s.inventory.source.history,commercial:s.originals.totals,hybridFinancialPreparation:s.inventory.source.hybridFinancialPreparation});
const ledger=p=>inventoryUnits(p.salesLedger,9);
const metadata=id=>({id:'052cf314-e481-42de-b5fa-'+String(id).padStart(12,'0'),updatedAt:new Date(now).toISOString(),updatedBy:'merrell-frozen-local@forus.cl',identity});

test('observed January closing is independent of the still-unreconciled opening; no amount is corrected',()=>{
 const input=balanceInput(original),history=original.inventory.source.history;
 assert.equal(hybridGeneralGmroiStocks(input)[0].closing,5800.25392);
 assert.equal(hybridGeneralStocks(input)[0].closing,null,'flow continuity protection was weakened');
 assert.equal(history.find(r=>r.year===2025&&r.month===12).closing,3027.366959);
 assert.equal(history.find(r=>r.year===2026&&r.month===1).opening,3027.35029);
 const fact=original.inventory.source.hybridFinancialPreparation.scopes.find(s=>s.scope.kind==='general').months[0].directStock;
 assert.equal(fact.state,'incompatible');assert.equal(fact.value,null);assert.match(fact.provenance,/-16669 CLP/);
 for(const field of ['closing','evidence','historical-closing']){const bad=structuredClone(input);if(field==='closing')bad.rows[0].closing=null;else if(field==='historical-closing')bad.history.find(r=>r.year===2026&&r.month===1).closing=null;else bad.history.find(r=>r.year===2026&&r.month===1).daysEvidence.closingNullRows=1;assert.equal(hybridGeneralGmroiStocks(bad)[0].closing,null);}
 const invalid=structuredClone(input);invalid.hybridFinancialPreparation.revisions.financial='not-the-captured-revision';assert.equal(hybridGeneralGmroiStocks(invalid)[0].closing,null);
});

test('nine December candidates preserve seven compatible publications and two legitimate NINA/SANDALIA rejections',async t=>{
 for(const scope of [general,woman,botin])for(const operation of ['sales','margin','receipts'])await t.test(JSON.stringify(scope)+' '+operation,()=>{
 const e=engine(),old=e.getSession(),n=commerce(original,scope),value=operation==='receipts'?flow(original,scope).receipts:operation==='margin'?(n.sales-n.cost)/n.sales*100:n.sales;
 const text=operation==='margin'?(Math.round(value*100)/100+.01).toFixed(2):String(Math.round(value)+1),field=operation==='receipts'?(scope.kind==='general'?'receipt-budget':'receipt-assignment'):operation;
 const r=act(e,scope,field,text);assert(!r.error?.includes('sensibilidad del universo'));
 const blocked=scope.kind==='general'&&operation!=='receipts';
 if(blocked){assert.match(r.error,/NINA.*SANDALIA/);assert.equal(r.canApply,false);const held=e.getSession(),again=e.run({kind:'apply',sources:held.sources});assert.match(again.error,/NINA.*SANDALIA/);assert(e.getSession().applied===old.applied);assert(e.getSession().draft===held.draft);}
 else{assert.equal(r.error,null);assert(r.canApply);const result=publish(e);assert.equal(e.getSession().applied.version,1);assert.equal(result.inventory.scopes.length,26);assert.equal(result.inventory.scopes.reduce((n,s)=>n+s.months.length,0),312);}
 assert.equal(e.run({kind:'discard'}).error,null);if(global.gc)global.gc();
 });
});

test('the Hybrid editor reuses the validated accounting result, including Apply; rejected operations cannot mask their first error',()=>{
 const e=engine();counting.calls=0;assert(act(e,botin,'sales','91.123456789').canApply);assert.equal(counting.calls,1);publish(e);assert.equal(counting.calls,1,'Apply or rendering redundantly recalculated accounting');
 const before=e.getSession().applied;assert.match(act(e,general,'sales','1847').error,/NINA.*SANDALIA/);assert.equal(counting.calls,1,'accounting ran after a prior financial rejection');
 assert.equal(e.run({kind:'discard'}).error,null);assert(e.getSession().applied===before);assert.equal(counting.calls,1);
});

test('six-direction shared communication, consecutive Types, Discard and Restore use the same scenario',()=>{
 const e=engine();assert(act(e,general,'receipt-budget','111').canApply);let s=publish(e);
 assert.equal(s.inventory.distribution.months.find(m=>m.month===12).budget,'111');
 // The general budget is shared by every detail; no receipt is invented when needs are zero.
 assert(s.inventory.scopes.every(t=>t.months.length===12));assert.equal(s.inventory.scopes.length,26);
 let beforeG=ledger(commerce(s,general)),beforeW=ledger(commerce(s,woman)),beforeT=ledger(commerce(s,botin));
 assert(act(e,woman,'sales',(commerce(s,woman).sales+1).toFixed(9)).canApply);s=publish(e);
 assert.equal(ledger(commerce(s,general))-beforeG,ledger(commerce(s,woman))-beforeW);assert.notEqual(ledger(commerce(s,botin)),beforeT,'Gender did not propagate to Type');
 beforeG=ledger(commerce(s,general));beforeW=ledger(commerce(s,woman));beforeT=ledger(commerce(s,botin));
 assert(act(e,botin,'sales',(commerce(s,botin).sales+1).toFixed(9)).canApply);s=publish(e);
 assert.equal(ledger(commerce(s,woman))-beforeW,ledger(commerce(s,botin))-beforeT);assert.equal(ledger(commerce(s,general))-beforeG,ledger(commerce(s,botin))-beforeT);
 const heldBotin=commerce(s,botin).salesLedger,zapaBeforeMargin=commerce(s,zapatilla).costLedger;
 assert(act(e,zapatilla,'margin','55').canApply);s=publish(e);assert.equal(commerce(s,botin).salesLedger,heldBotin);
 const other={kind:'type',gender:'HOMBRE',type:'ZAPATILLA'},otherPoint=commerce(s,other),otherMargin=(otherPoint.sales-otherPoint.cost)/otherPoint.sales*100;
 assert(act(e,other,'margin',(Math.round(otherMargin*100)/100+.01).toFixed(2)).canApply);s=publish(e);assert.equal(commerce(s,botin).salesLedger,heldBotin);
 const held=e.getSession().applied;assert(act(e,botin,'sales',(commerce(s,botin).sales+1).toFixed(9)).canApply);assert.equal(e.run({kind:'discard'}).error,null);assert(e.getSession().applied===held);
 const originalZapa=zapaBeforeMargin;assert.equal(e.run({kind:'restore',cell:cell(zapatilla,'margin')}).error,null);s=publish(e);assert.equal(commerce(s,zapatilla).costLedger,originalZapa);
 const badSources={...e.getSession().sources,revisions:{...e.getSession().sources.revisions,toolbox:'changed-source'}};
 assert(act(e,botin,'sales',(commerce(s,botin).sales+1).toFixed(9)).canApply);const pending=e.getSession();assert(e.run({kind:'apply',sources:badSources}).error);assert(e.getSession().draft===pending.draft&&e.getSession().applied===pending.applied);assert.equal(e.run({kind:'discard'}).error,null);
 for(const t of s.inventory.scopes){const prior=original.inventory.scopes.find(p=>p.id===t.id);assert(financialGraphEqual(t.months.slice(0,8).map(m=>[m.opening,m.receipts,m.cost,m.adjustments,m.closing]),prior.months.slice(0,8).map(m=>[m.opening,m.receipts,m.cost,m.adjustments,m.closing])));}
});

test('simulated persistence recovers all 26 sheets and 312 records, Royalty, ledger and operations, then permits another edit',()=>{
 const e=engine();assert(act(e,botin,'sales','91').canApply);publish(e);assert(act(e,zapatilla,'margin','55').canApply);publish(e);
 const saved=withHybridRoyaltyCheckpoint(e.getSession(),royaltySnapshot),packet=save(saved,metadata(2));assert.equal(Object.values(packet.tables).flat().length,312);
 assert.equal(packet.tables.general.length,12);assert.equal(packet.tables.gender.length,60);assert.equal(packet.tables.type.length,240);
 assert(packet.tables.gender.every(r=>r.ROYALTY===null)&&packet.tables.type.every(r=>r.ROYALTY===null));assert(packet.tables.general.some(r=>r.ROYALTY!==null));
 release();const restored=restore(packet,{...context,identity}).checkpoint;assert(financialGraphEqual(restored,saved));recoverPlanningScenarioSession(restored,policies);
 const continued=engine(restored);assert(act(continued,botin,'margin','58').canApply);publish(continued);assert.equal(continued.getSession().applied.commercial.operations.length,3);
 const again=save(withHybridRoyaltyCheckpoint(continued.getSession(),royaltySnapshot),metadata(3));assert.equal(Object.values(again.tables).flat().length,312);
 const corrupt=structuredClone(packet);corrupt.tables.type.pop();assert.throws(()=>restore(corrupt,{...context,identity}));
});

test('older-format capture checkpoint remains financially recoverable and editable',{skip:!process.env.MERRELL_LEGACY_PLAN_PATH},()=>{
 const checkpoint=restore(JSON.parse(readFileSync(process.env.MERRELL_LEGACY_PLAN_PATH,'utf8')),{...context,identity}).checkpoint;recoverPlanningScenarioSession(checkpoint,policies);const e=engine(checkpoint);assert(act(e,botin,'sales','91').canApply);publish(e);assert.equal(e.getSession().applied.version,2);
});

test('all reads remain inside the downloaded frozen capture',()=>{assert.equal(service.counters.financialQueries,0);assert.equal(service.counters.financialDryRuns,0);assert.equal(service.counters.metadataReads,0);release();});
}
