import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks}from'node:module';
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}return n(s,c);}});
const{buildDashboardFinancialSummary}=await import('./dashboard-financial-summary-model.ts');
const months=(year,days)=>Array.from({length:12},(_,i)=>({year,month:i+1,cost:100,closing:(Array.isArray(days)?days[i]:days)*100/30}));
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);
const fixture=()=>({year:2026,current:months(2026,[200,220,240,260,280,300,300,320,340,360,380,400]),previous:months(2025,100),older:months(2024,200)});
test('Rockford summary averages semester/year days, uses June/December closings and computes rotation with 365',()=>{
 const input=fixture(),before=structuredClone(input),s=buildDashboardFinancialSummary(input);assert.deepEqual(s.years,[2024,2025,2026]);
 const inv=s.rows[0],summer=s.rows[1],annual=s.rows[2],rotation=s.rows[3];
 near(inv.values[2],250);near(inv.values[5],300);near(summer.values[2],350);near(summer.values[5],400);
 near(annual.values[2],300);near(annual.values[5],400);near(annual.values[0],200);near(annual.values[1],100);
 near(rotation.values[2],365/300);near(rotation.values[5],365/400);assert.deepEqual(input,before);
});
test('partial averages follow Excel AVERAGE and expose month counts; a missing closing is never replaced by a prior month',()=>{
 const input=fixture();input.current[8].cost=null;const s=buildDashboardFinancialSummary(input);
 near(s.rows[1].values[2],310);assert.deepEqual(s.rows[1].completeness[2],{count:2,expected:6});
 assert.deepEqual(s.rows[2].completeness[2],{count:8,expected:12});assert.equal(s.rows[2].values[5],null);assert.equal(s.rows[3].values[5],null);
 input.current=[];assert.equal(buildDashboardFinancialSummary(input).rows[2].values[2],null);
});
test('zero days stay zero, rotation with zero denominator stays unavailable, and monthly edits recalculate without altering other years',()=>{
 const input=fixture();input.current=months(2026,0);let s=buildDashboardFinancialSummary(input);assert.equal(s.rows[2].values[2],0);assert.equal(s.rows[3].values[2],null);
 input.current=months(2026,-100);s=buildDashboardFinancialSummary(input);near(s.rows[2].values[2],-100);near(s.rows[3].values[2],-3.65);
 const before=buildDashboardFinancialSummary(fixture());const edited=fixture();edited.current[0].cost=200;const after=buildDashboardFinancialSummary(edited);
 assert.notEqual(after.rows[2].values[2],before.rows[2].values[2]);assert.equal(after.rows[2].values[0],before.rows[2].values[0]);
});
