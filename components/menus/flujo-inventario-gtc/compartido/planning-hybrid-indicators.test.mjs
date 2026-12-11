import test from 'node:test';
import assert from 'node:assert/strict';
import {hybridIndicatorsFixture} from './planning-hybrid-indicators.fixtures.mjs';
const {intermediateCommercialGmroi,calculateCommercialGmroi}=await import('./intermediate-commercial-gmroi.ts');
const {intermediateCoverageDays}=await import('./planning-coverage-adapter.ts');
const {partialPlanningFinancialDays}=await import('./partial-planning-financial-days.ts');
const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
const {auditedCommercialAbsence}=await import('./commercial-source-absence.ts');
const {inventoryUnits:q}=await import('./inventory-distribution-money.ts');
const p=await hybridIndicatorsFixture(),v=(view,id)=>view.rows.find(r=>r.id===id).cells.map(c=>c.value??null);
const near=(a,b)=>assert(a!==null&&b!==null&&Math.abs(a-b)<1e-10,`${a} / ${b}`);
const metric=(type,d=p.d,c=p.c,h=p.h,s=p.s)=>p.adapter(d,s,c,h).read(p.scope(type));
const original=Object.fromEntries([null,'BOTIN'].map(type=>[type??'MUJER',metric(type)]));
const noNovember=p.missingAfter(11),noDecember=p.missingAfter(12);

for(const type of [null,'BOTIN'])test(`missing November receipts cannot erase complete historical or October indicators: ${type??'MUJER'}`,()=>{
 const base=original[type??'MUJER'],view=metric(type,noNovember);
 for(const id of ['financial-days','coverage-days','gmroi']){assert.deepEqual(v(view,id).slice(0,10),v(base,id).slice(0,10));
 assert.equal(v(view,id)[10],null);assert.equal(v(view,id)[11],null);}
});

for(const type of [null,'BOTIN'])test(`missing December stock affects December only for cumulative indicators: ${type??'MUJER'}`,()=>{
 const base=original[type??'MUJER'],view=metric(type,noDecember);
 for(const id of ['financial-days','coverage-days','gmroi']){assert.deepEqual(v(view,id).slice(0,11),v(base,id).slice(0,11));assert.equal(v(view,id)[11],null);}
 assert.notEqual(view.indicator('gmroi',{kind:'period',year:2026,period:1}).value,null);
 assert.equal(view.indicator('gmroi',{kind:'period',year:2026,period:'year'}).value,null);
});

test('historical commercial GMROI requires neither a future commercial package, receipts, nor the 2027 horizon',()=>{
 for(const type of [null,'BOTIN']){const r=intermediateCommercialGmroi(p.s,null,null,p.scope(type),p.f.now);
 assert.deepEqual(r.indicators.slice(0,9).map(r=>r.value),v(original[type??'MUJER'],'gmroi').slice(0,9));assert.equal(r.indicators[9].value,null);}
});

test('a missing 2027 cost invalidates only coverage windows that actually contain it',()=>{
 const h=structuredClone(p.h),frame=h.frames.find(m=>m.year===2027&&m.month===12);frame.method='pending';frame.allocations.forEach(g=>g.cost=null);
 for(const type of [null,'BOTIN']){const view=metric(type,p.d,p.c,h);assert.deepEqual(v(view,'coverage-days').slice(0,11),v(original[type??'MUJER'],'coverage-days').slice(0,11));
 assert.equal(v(view,'coverage-days')[11],null);assert.deepEqual(v(view,'gmroi'),v(original[type??'MUJER'],'gmroi'));assert.deepEqual(v(view,'financial-days'),v(original[type??'MUJER'],'financial-days'));}
});

test('missing costs inside the forward window remain pending even when all stocks are available',()=>{
 const h=structuredClone(p.h);h.frames.find(m=>m.year===2027&&m.month===1).allocations.find(g=>g.id==='["MUJER","BOTIN"]').cost=null;
 const view=metric('BOTIN',p.d,p.c,h);assert(v(view,'coverage-days').every(v=>v===null));assert(v(view,'financial-days').every(v=>v!==null));
});

test('coverage can use a reconciled projected cost component without a projected sale for that Type',()=>{
 const c=structuredClone(p.c),m=c.months.find(m=>m.month===11),g=m.allocations.find(g=>g.id==='["MUJER","BOTIN"]');
 m.unassignedSales=String(Number(m.unassignedSales)+Number(g.sales));g.sales=null;
 const view=metric('BOTIN',p.d,c);assert.deepEqual(v(view,'coverage-days'),v(original.BOTIN,'coverage-days'));
 assert.equal(v(view,'gmroi')[10],null);assert.equal(v(view,'gmroi')[11],null);
});

test('a missing later commercial pair cannot invalidate an earlier GMROI prefix or financial close',()=>{
 const c=structuredClone(p.c);const m=c.months.find(m=>m.month===12);m.status='pending';m.allocations.forEach(g=>{g.sales=null;g.cost=null;});
 const view=metric('BOTIN',p.d,c);assert.deepEqual(v(view,'gmroi').slice(0,11),v(original.BOTIN,'gmroi').slice(0,11));assert.equal(v(view,'gmroi')[11],null);
 assert(v(view,'coverage-days').slice(0,11).every(x=>x===null)); // December 2026 cost is necessary in each of these windows.
});

test('each requested GMROI period has one cohort for every numerator and denominator month',()=>{
 const view=original.MUJER;
 for(const end of [1,3,6,9,10,11,12]){const item=view.indicator('gmroi',{kind:'month',year:2026,month:end}),ids=item.universe.includedIds;
 assert.equal(ids.length,end<=9?8:6);assert.equal(item.partial,end>9);
 for(const m of item.universe.membersByMonth)assert.deepEqual(m.ids,ids);
 const series=Array.from({length:end},(_,i)=>{const month=i+1,stock=p.s.study.reconstruction.rows.filter(r=>r.month===month&&ids.includes(r.groupId));
 let closing=stock.reduce((n,r)=>n+Number(r.closing),0),margin=0;
 if(month<=9){for(const id of ids){const rows=p.s.commercial.filter(r=>r.month===month&&r.year===2026&&JSON.stringify([r.gender,r.type])===id);
 if(!rows.length)assert(auditedCommercialAbsence(p.s,p.scope(),id,month,p.f.now));margin+=rows.reduce((n,r)=>n+r.sales-r.cost,0);}}
 else{const m=p.c.months.find(m=>m.month===month);margin=m.allocations.filter(g=>ids.includes(g.id)).reduce((n,g)=>n+Number(g.sales)-Number(g.cost),0);
 closing=p.d.months.find(m=>m.month===month).rows.filter(r=>ids.includes(r.id)).reduce((n,r)=>n+Number(r.closing),0);}
 return{year:2026,month,margin,closing,issues:[],provenance:'Independent source sum'};});
 near(item.value,calculateCommercialGmroi(series,2026,end).value);}
});

test('restoring a partial DF uses only its requested closing and cost prefix, matching the existing formula',()=>{
 const partial=partialPlanningFinancialDays(p.scope(),noNovember,{snapshot:p.s,commercial:p.c,now:p.f.now},10);assert.equal(partial.ready,true,partial.reason);assert.equal(partial.count,6);
 const item=metric(null,noNovember).indicator('financial-days',{kind:'month',year:2026,month:10});
 assert.deepEqual(item.universe.includedIds,partial.groupIds);near(item.value,calculatePlanningFinancialDays(partial.series,2026,10).value);
 assert.equal(partialPlanningFinancialDays(p.scope(),noNovember,{snapshot:p.s,commercial:p.c,now:p.f.now},11).ready,false);
});

test('period totals use the closing indicator rather than averaging ratios',()=>{
 for(const type of [null,'BOTIN'])for(const id of ['financial-days','coverage-days','gmroi']){const view=original[type??'MUJER'];
 assert.equal(view.indicator(id,{kind:'period',year:2026,period:1}).value,v(view,id)[5]);
 assert.equal(view.indicator(id,{kind:'period',year:2026,period:2}).value,v(view,id)[11]);
 assert.equal(view.indicator(id,{kind:'period',year:2026,period:'year'}).value,v(view,id)[11]);}
});

test('expired snapshots, altered historical content and foreign permissions cannot retain valid indicators',()=>{
 for(const change of [s=>s.expiresAt=new Date(p.f.now-1).toISOString(),s=>s.study.reconstruction.rows[0].closing='999',s=>s.hybridStocks.source.identity.permissionScope='OTHER']){
 const s=structuredClone(p.s);change(s);const g=intermediateCommercialGmroi(s,p.c,p.d,p.scope('BOTIN'),p.f.now),cov=intermediateCoverageDays(s,p.c,p.d,p.scope('BOTIN'),p.h,p.f.now);
 assert(g.indicators.every(p=>p.value===null));assert(cov.indicators.every(p=>p.value===null));}
});

test('foreign horizon and financial revisions block only computations that consume those sources',()=>{
 const h=structuredClone(p.h),r=JSON.parse(h.revision);r[1]='foreign';h.revision=JSON.stringify(r);
 assert(intermediateCoverageDays(p.s,p.c,p.d,p.scope('BOTIN'),h,p.f.now).indicators.every(r=>r.value===null));
 const d=structuredClone(p.d),dr=JSON.parse(d.revision);dr[3]='foreign';d.revision=JSON.stringify(dr);
 const g=intermediateCommercialGmroi(p.s,p.c,d,p.scope('BOTIN'),p.f.now);assert(g.indicators.slice(0,9).every(r=>r.value!==null));assert(g.indicators.slice(9).every(r=>r.value===null));
});

test('an unbacked zero projected cost or a broken financial identity never produces a valid future ratio',()=>{
 const c=structuredClone(p.c);c.months.find(m=>m.month===12).allocations.find(g=>g.id==='["MUJER","BOTIN"]').cost='0';
 assert.equal(intermediateCoverageDays(p.s,c,p.d,p.scope('BOTIN'),p.h,p.f.now).indicators[0].value,null);
 const d=structuredClone(p.d);d.months.find(m=>m.month===10).rows.find(r=>r.id==='["MUJER","BOTIN"]').closing='1';
 assert.equal(intermediateCommercialGmroi(p.s,p.c,d,p.scope('BOTIN'),p.f.now).indicators[9].value,null);
});

test('the read adapters do not change receipt allocations, commercial sources or direct historical records',()=>{
 const before=structuredClone({s:p.s,c:p.c,d:p.d,h:p.h});for(const type of [null,'BOTIN']){const v=metric(type);for(let month=1;month<=12;month++)for(const id of ['financial-days','coverage-days','gmroi'])v.indicator(id,{kind:'month',year:2026,month});}
 assert.deepEqual({s:p.s,c:p.c,d:p.d,h:p.h},before);
 for(const m of p.d.months)assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));
});
