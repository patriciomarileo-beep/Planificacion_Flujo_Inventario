import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {f,runtimeSource,recorded} from './planning-hybrid-stocks.fixtures.mjs';
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
mock.method(Date,'now',()=>f.now);
const p=await runtimeSource(),r=createPlanningRuntimeRegistry(undefined,recorded.identity),entry=await r.prepare('hybrid-diagnostics',p.source);
const incoming=()=>({identity:recorded.identity,context:p.source.input.context,snapshot:structuredClone(p.snapshot),catalog:p.source.indicators.catalog,
 commercial:p.source.input.totals,distribution:p.source.input.commercial,businesses:p.source.input.businesses,
 historyVersion:p.source.inventory.historyVersion,sourceModifiedAt:p.source.inventory.sourceModifiedAt,history:p.source.inventory.history,
 anchor:p.source.inventory.anchor,generalMonths:p.source.generalMonths,budget:p.source.indicators.budget,accounting:p.source.indicators.accounting,reference:p.source.indicators.reference});
test('identical hybrid originals and renewed leases remain compatible without diagnostic warnings',()=>{
 const n=incoming();n.snapshot.checkedAt=new Date(f.now+1000).toISOString();n.snapshot.expiresAt=new Date(f.now+301000).toISOString();let warned=false;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now+1000,()=>warned=true),true);assert.equal(warned,false);
});
test('hybrid diagnostics identify a changed acquisition field, without approving or logging its value',()=>{
 const n=incoming();n.snapshot.fetchedAt='2026-01-01T00:00:00Z';let paths;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,p=>paths=p),false);assert.deepEqual(paths,['snapshot','snapshot.fetchedAt']);assert(!JSON.stringify(paths).includes('2026'));
});
test('hybrid diagnostics identify a changed direct original precisely and retain rejection with the same revision',()=>{
 const n=incoming();n.snapshot.hybridStocks.source.table.rows[0].STOCK_COST='123456789';let paths;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,p=>paths=p),false);assert(paths.includes('snapshot.hybridStocks.source.table.rows.0.STOCK_COST'));assert(!JSON.stringify(paths).includes('123456789'));
});
test('diagnostics neither replace originals nor modify the applied checkpoint or pending state',()=>{
 const original=entry.session,checkpoint=entry.session.applied,n=incoming();n.snapshot.hybridStocks.source.table.recordedRevision='changed';
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,()=>{}),false);assert.equal(entry.session,original);assert.equal(entry.session.applied,checkpoint);assert.equal(entry.session.draft,null);
 r.dispose();
});
