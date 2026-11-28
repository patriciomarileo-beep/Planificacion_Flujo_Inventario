
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}}});
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {connectEstimatedReceiptAnchor,authorizedMeanReceiptMonth}=await import('./intermediate-receipt-anchor.ts');
const {distributeBaseCommercial,baseReceiptAnchor,createBaseCommercialCache}=await import('./intermediate-base-planning.ts');
const {compatibleEstimatedAggregateActual}=await import('./intermediate-commercial-distribution.ts');
const {simulateJointReplenishment,createReplenishmentCache}=await import('./intermediate-replenishment.ts');
const {intermediateInventoryTargets}=await import('./intermediate-inventory-target.ts');
const {partialPlanningFinancialDays}=await import('./partial-planning-financial-days.ts');
const {selectedReplenishment,replenishmentIncomeOverview}=await import('./intermediate-replenishment-presentation.ts');
const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
const {inventoryUnits:q}=await import('./inventory-distribution-money.ts');
const all='__GTC_ALL__';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const near=(a,b)=>assert.ok(Math.abs(Number(a)-Number(b))<1e-8,a+' != '+b);
function fixture(){
 const f=read('general-receipt-forecast.fixture.json'),s=read('observed-inventory-financial-days.fixture.json').snapshot;
 const ref=read('commercial-monthly-gt.fixture.json').commercialReference;
 s.commercialReference={...ref,rows:[...ref.rows,...read('base-planning-reference.fixture.json').rows]};
 const scope={brand:s.brand,className:s.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type:all};
 const history=Object.values(f.histories).flatMap(b=>b.rows.map(r=>({...r,source:b.source,margin:0})));
 const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:s.sources.financial.version};
 const mean=historicalMeanReceiptProjection(scope,history,source);
 const legacy={brand:s.brand,className:s.className,year:2026,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'legacy',historyVersion:source.historyVersion,sourceModifiedAt:source.sourceModifiedAt,months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:'No source',reason:'Pending'}))};
 return {s,t:f.commercial['2026'],scope,history,source,mean,legacy,now:Date.parse(s.checkedAt)};
}
function run(f=fixture()){
 const c=distributeBaseCommercial(f.s,f.t,{recoverCoverage:true,alignOctoberActual:true});
 const a=baseReceiptAnchor(f.s,connectEstimatedReceiptAnchor(f.legacy,f.mean));
 const opts={scenario:'base-september',allocationPolicy:'future-coverage',now:f.now};
 return {...f,c,a,opts,d:simulateJointReplenishment(f.s,c,a,opts)};
}
const expected=[
 {month:10,budget:342.814713748,minimumAssigned:3.003408659,additionalAssigned:4.315995699,assigned:7.319404358,residual:335.495309390},
 {month:11,budget:514.292721519,minimumAssigned:0,additionalAssigned:4.679574622,assigned:4.679574622,residual:509.613146897},
 {month:12,budget:487.713305916,minimumAssigned:0,additionalAssigned:0,assigned:0,residual:487.713305916}
];
test('October shares and Jan-Sep frames are preserved; aggregate REAL and estimated GT stay distinct',()=>{
 const f=run(),old=distributeBaseCommercial(f.s,f.t,{recoverCoverage:true});
 assert.deepEqual(f.c.months.slice(0,9),old.months.slice(0,9));
 const m=f.c.months[9];assert.equal(m.origin,'REAL');assert.equal(m.mode,'estimated');near(m.sales,1810.453866);near(m.cost,799.399445);
 assert.equal(compatibleEstimatedAggregateActual(f.c,m),true);assert.match(m.provenance,/REAL agregado.*GT estimado/);
 for(const r of m.allocations){const oldRow=old.months[9].allocations.find(g=>g.id===r.id);assert.equal(r.salesShare,oldRow.salesShare);assert.equal(r.costShare,oldRow.costShare);}
 assert.deepEqual(f.c.months.slice(10),old.months.slice(10));
});
for(const [name,change] of [
 ['missing metadata',c=>delete c.projection.aggregateActual],
 ['wrong policy',c=>c.projection.policy='other'],
 ['foreign source',c=>c.projection.aggregateActual.table='not-authorized'],
 ['foreign revision',c=>c.projection.aggregateActual.revision='{"toolbox":"other"}'],
 ['foreign execution',c=>c.projection.aggregateActual.executionDate='2026-01-01'],
 ['unmatched amount',c=>c.projection.aggregateActual.cost+=1],
 ['no positive record evidence',c=>c.projection.aggregateActual.records=0],
 ['observed GT',c=>c.months[9].mode='observed'],
 ['November REAL',c=>c.months[10].origin='REAL'],
 ['December REAL',c=>c.months[11].origin='REAL']
])test(name+' remains blocked by the existing financial guard',()=>{
 const f=run();change(f.c);const d=simulateJointReplenishment(f.s,f.c,f.a,f.opts);assert.equal(d.months.length,0);
 assert.equal(intermediateInventoryTargets(f.s,f.c,d,f.scope,30,f.now).state,'pending');
});
test('November REAL cannot silently replace the retained FORECAST',()=>{const f=fixture();const e=f.t.scenarios.find(s=>s.scenario==='2026E').months[10];Object.assign(e,{sales:99999,realCost:-9999,records:1,salesRecords:1,realRecords:1,nullRecords:0,origins:['REAL']});const a=run(f);assert.equal(a.c.months[10].origin,'FORECAST');near(a.c.months[10].cost,624.175120243);});
test('invalid October actual falls back to the previous eligible prospective reference, not to fabricated REAL',()=>{const f=fixture();f.t.scenarios.find(s=>s.scenario==='2026E').months[9].nullRecords=1;const a=run(f);assert.equal(a.c.months[9].origin,'HISTORICAL');near(a.c.months[9].cost,1021.017499846);assert.equal(a.c.projection.aggregateActual,undefined);});
test('explicit M2 contract retains both source years and matching original financial revision',()=>{const f=run();for(const m of f.a.months){assert.equal(m.kind,'estimated-history');assert.equal(authorizedMeanReceiptMonth(f.a,m.month),true);assert.deepEqual(f.a.estimation.months.find(x=>x.month===m.month).references.map(r=>r.year),[2024,2025]);assert.match(m.origin,/promedio del mismo mes de 2024 y 2025/);}});
for(const [name,change] of [
 ['method',p=>p.method='other'],['table',p=>p.table='not-authorized'],['context',p=>p.brand='OTHER'],
 ['financial revision',p=>p.sourceModifiedAt='2026-01-01T00:00:00Z'],['history revision',p=>p.historyVersion='other'],
 ['duplicate year',p=>p.months[0].references[1].year=2024],['missing year',p=>p.months[0].references.pop()],
 ['missing reference contract',p=>delete p.months[0].references],['missing month contract',p=>delete p.months],['empty month contract',p=>p.months=[]],['nonmatching mean',p=>p.months[0].value+=1],['foreign reference revision',p=>p.months[0].references[0].sourceVersion='1']
])test('invalid M2 '+name+' stays unknown instead of zero',()=>{const f=fixture();change(f.mean);const a=baseReceiptAnchor(f.s,connectEstimatedReceiptAnchor(f.legacy,f.mean));assert.equal(a?.months[0].value??null,null);});
test('missing historical reference blocks continuity and retains later budgets as explicit estimates',()=>{const f=fixture();f.history.find(r=>r.year===2024&&r.month===10).receipts=null;f.mean=historicalMeanReceiptProjection(f.scope,f.history,f.source);const a=run(f);assert.equal(a.d.months[0].budget,null);assert.ok(a.d.months.every(m=>m.rows.every(r=>r.closing===null)));assert.ok(Number(a.d.months[1].budget)>0);});
test('source-backed zero M2 remains a valid zero budget with explicit deficits, no clamp',()=>{const f=fixture();for(const year of [2024,2025]){const r=f.history.find(r=>r.year===year&&r.month===10);r.receipts=0;r.receiptsEvidence=0;r.receiptZeroEvidence.nonzeroRows=0;r.receiptZeroEvidence.zeroRows=r.collections;}f.mean=historicalMeanReceiptProjection(f.scope,f.history,f.source);const a=run(f);assert.equal(a.a.months[0].value,0);assert.equal(a.d.months[0].budget,'0');assert.equal(a.d.months[0].state,'infeasible');assert.ok(a.d.months[0].rows.some(r=>r.state==='infeasible'&&r.closing===null&&Number(r.candidateClosing)<0));});
test('saved plans and untyped general references cannot become M2 budgets',()=>{const f=fixture();f.legacy.months[0].kind='saved-plan';f.legacy.months[0].value=9999;assert.equal(connectEstimatedReceiptAnchor(f.legacy,f.mean),null);const a=baseReceiptAnchor(f.s,{...f.legacy,months:f.legacy.months.map(m=>({...m,kind:'general-reference',value:9999}))});assert.ok(a.months.every(m=>m.value===null));});
for(const e of expected)test('monthly reconciliation and reference figures '+e.month,()=>{const f=run(),m=f.d.months.find(m=>m.month===e.month);for(const [k,v]of Object.entries(e))if(k!=='month')near(m[k],v);assert.equal(q(m.budget,9),q(m.minimumAssigned,9)+q(m.additionalAssigned,9)+q(m.residual,9));assert.equal(q(m.assigned,9),m.rows.reduce((n,r)=>n+(r.receipts===null?0n:q(r.receipts,9)),0n));assert.equal(m.shortfall,'0');assert.equal(m.rows.filter(r=>r.state==='provisional').length,19);assert.ok(q(m.residual,9)>=0n);});
test('all commercial allocations reconcile to the same aggregate pair',()=>{const f=run();for(const m of f.c.months.slice(9))for(const k of ['sales','cost'])assert.equal(q(m[k],9),q(m[k==='sales'?'unassignedSales':'unassignedCost'],9)+m.allocations.reduce((n,r)=>n+(r[k]===null?0n:q(r[k],9)),0n));});
test('chronological continuity, no negative valid closes, no extra December horizon',()=>{const f=run();for(const m of f.d.months)for(const r of m.rows.filter(r=>r.state==='provisional')){assert.equal(q(r.closing,9),q(r.opening,9)+q(r.receipts,9)-q(r.cost,9));assert.equal(r.adjustments,'0');if(m.month>10)assert.equal(r.opening,f.d.months.find(x=>x.month===m.month-1).rows.find(x=>x.id===r.id).closing);}assert.ok(f.d.months[2].rows.every(r=>r.target===null));});
test('MUJER fixed six-Type stock and DF remain compatible and partial',()=>{const f=run(),p=partialPlanningFinancialDays(f.scope,f.d,{snapshot:f.s,commercial:f.c,now:f.now});assert.equal(p.ready,true);assert.equal(p.count,6);assert.equal(p.total,8);for(const [i,stock]of [1293.195630285,1161.341971507,867.659245941].entries()){const m=i+10;near(selectedReplenishment(f.d,f.scope,m).closing,stock);near(calculatePlanningFinancialDays(p.series,2026,m).value,[138.314370008,130.376690253,96.609728857][i]);}});
test('BOTIN receives no extra inventory; BOTA anticipation replaces later minimum receipts',()=>{const f=run();for(const [i,stock]of [564.163861117,540.323251974,506.759980796].entries()){const r=f.d.months[i].rows.find(r=>r.gender==='MUJER'&&r.type==='BOTIN');assert.equal(r.receipts,'0');near(r.closing,stock);}const b=f.d.months.map(m=>m.rows.find(r=>r.gender==='MUJER'&&r.type==='BOTA'));near(b[0].receipts,1.869487994);near(b[1].receipts,.392738605);assert.equal(b[2].receipts,'0');assert.equal(b[1].minimumAssigned,'0');assert.equal(b[2].minimumAssigned,'0');assert.equal(b[2].closing,'0');});
test('the six incomplete groups retain unknown stock and commercial amounts',()=>{const f=run();assert.equal(f.d.months[0].rows.filter(r=>r.closing===null).length,6);assert.equal(f.d.months[2].rows.filter(r=>r.closing===null).length,6);assert.equal(f.c.months[9].allocations.find(r=>r.type==='GUILLERMINA').cost,null);assert.equal(f.c.months[9].allocations.find(r=>r.gender==='MUJER'&&r.type==='SLIP ON').cost,null);});
test('navigation retains one canonical parent anchor and one joint cached allocation',()=>{const f=fixture();const first=connectEstimatedReceiptAnchor(f.legacy,f.mean);const changed=connectEstimatedReceiptAnchor({...f.legacy,id:'hidden-general',months:f.legacy.months.map(m=>({...m,origin:'different hidden row label'}))},f.mean);assert.deepEqual(first,changed);const cc=createBaseCommercialCache({recoverCoverage:true,alignOctoberActual:true}),rc=createReplenishmentCache();const c=cc.read(f.s,f.t,f.now),a=baseReceiptAnchor(f.s,first),opts={scenario:'base-september',allocationPolicy:'future-coverage',now:f.now};const d=rc.read(f.s,c,a,opts);for(const type of [all,JSON.stringify('BOTIN'),JSON.stringify('BOTA'),all]){const scope={...f.scope,type};assert.equal(rc.read(f.s,cc.read(f.s,f.t,f.now),baseReceiptAnchor(f.s,changed),opts),d);const v=replenishmentIncomeOverview(d,scope,a);near(v.totals.assigned,11.99897898);near(v.totals.residual,1332.821762203);assert.match(v.sourceLabel,/Promedio histórico 2024 y 2025/);}});
test('cache invalidates actual October changes even with an unchanged reference version',()=>{const f=fixture(),cache=createBaseCommercialCache({recoverCoverage:true,alignOctoberActual:true});const first=cache.read(f.s,f.t,f.now);f.t.scenarios.find(s=>s.scenario==='2026E').months[9].realCost=-800;const second=cache.read(f.s,f.t,f.now);assert.notEqual(first,second);near(second.months[9].cost,800);});
test('a context switch cannot reuse another brand/class estimate',()=>{const f=fixture();const a=connectEstimatedReceiptAnchor({...f.legacy,brand:'OTHER'},f.mean);assert.ok(a.months.every(m=>m.value===null));const b=baseReceiptAnchor({...f.s,className:'OTHER'},connectEstimatedReceiptAnchor(f.legacy,f.mean));assert.equal(b,null);});
test('historical source inputs are not mutated by commercial alignment or allocation',()=>{const f=fixture(),before=JSON.stringify(f);run(f);assert.equal(JSON.stringify(f),before);});
test('legacy technical baseline remains independently reproducible with explicit 2025 receipts',()=>{const f=fixture(),c=distributeBaseCommercial(f.s,f.t,{recoverCoverage:true});const a={...f.legacy,months:f.mean.months.map(m=>({month:m.month,kind:'general-reference',value:m.references.find(r=>r.year===2025).value,origin:'Explicit diagnostic 2025 hypothesis',reason:'Test only'}))};const d=simulateJointReplenishment(f.s,c,a,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});near(d.months.reduce((n,m)=>n+Number(m.assigned),0),13.718194222);near(d.months.reduce((n,m)=>n+Number(m.residual),0),1621.658830408);});
