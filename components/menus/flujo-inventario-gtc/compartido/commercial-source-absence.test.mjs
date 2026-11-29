
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}}});
const {intermediateSalesVariation:compare,connectIntermediateVariationRows:connect}=await import('./intermediate-sales-variation.ts');
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {connectEstimatedReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
const {distributeBaseCommercial,baseReceiptAnchor}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {intermediatePlanningRows}=await import('./intermediate-planning-rows.ts');
const {connectReplenishmentRows}=await import('./intermediate-replenishment-presentation.ts');
const {variationFromSales}=await import('./planning-model.ts');
const {calculateAnnual,calculateSemester}=await import('./semester-totals.ts');
const {planningCellExplanation}=await import('./planning-cell-explanation.ts');
const all='__GTC_ALL__';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
function fixture(type='BOTIN'){
 const s=read('observed-inventory-financial-days.fixture.json').snapshot;
 s.commercialReference=read('coverage-original-response.fixture.json').commercialReference;
 const f=read('general-receipt-forecast.fixture.json'),now=Date.parse(s.checkedAt);
 const scope={brand:s.brand,className:s.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type:type==='MUJER'?all:JSON.stringify(type)};
 const history=Object.values(f.histories).flatMap(b=>b.rows.map(r=>({...r,source:b.source,margin:0})));
 const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:s.sources.financial.version};
 const mean=historicalMeanReceiptProjection(scope,history,source);
 const anchor=baseReceiptAnchor(s,connectEstimatedReceiptAnchor({brand:s.brand,className:s.className,year:2026,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'original',historyVersion:source.historyVersion,sourceModifiedAt:source.sourceModifiedAt,months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:'Pending',reason:'Pending'}))},mean));
 const c=distributeBaseCommercial(s,f.commercial['2026'],{recoverCoverage:true,alignOctoberActual:true});
 const d=simulateJointReplenishment(s,c,anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now});
 const initial=intermediatePlanningRows(scope,observedPlanningHistory(s,scope),'ready',null,{snapshot:s,active:true,loading:false,error:null},{distribution:c,loading:false,error:null});
 const rows=connectReplenishmentRows(initial,scope,d,{snapshot:s,commercial:c,now});
 return {s,c,d,rows,scope,now};
}

const {auditedCommercialAbsence:absence,PROVISIONAL_COMMERCIAL_ZERO_LABEL:label}=await import('./commercial-source-absence.ts');
const {intermediateCommercialGmroi:prepare,connectIntermediateCommercialGmroi:connectGmroi}=await import('./intermediate-commercial-gmroi.ts');
const id=JSON.stringify(['MUJER','ZAPATO']);
const check=(f,m=6,g=id)=>absence(f.s,f.scope,g,m,f.now);
const compute=f=>prepare(f.s,f.c,f.d,f.scope,f.now);
const audit=(f,m=6)=>f.s.study.coverage.audit.periods.find(p=>p.year===2026&&p.month===m);
const cell=(f,m=6)=>f.s.study.coverage.cells.find(p=>p.month===m&&p.groupId===id);
const business=f=>f.s.commercialBusinesses.find(r=>r.month===6);
function freeze(v){if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;}

test('original HTTP contract retains Collection-GT and Business granularities, independent extraction jobs and source audit',()=>{
 const f=fixture('MUJER');assert.equal(f.s.commercial.length,583);assert.equal(f.s.commercialBusinesses.length,1452);
 assert.equal(f.s.sources.commercial.version,f.s.sources.commercialBusiness.version);assert.notEqual(f.s.sources.commercial.jobId,f.s.sources.commercialBusiness.jobId);
 for(const [m,a,b]of[[6,71,191],[8,64,170],[9,64,152]]){assert.equal(f.s.commercial.filter(r=>r.month===m).length,a);assert.equal(f.s.commercialBusinesses.filter(r=>r.month===m).length,b);assert.ok(check(f,m));}
});
test('provisional zero is evidence only, keeps false operational completeness and preserves source objects',()=>{
 const f=freeze(fixture('MUJER')),before=JSON.stringify(f),e=check(f);assert.equal(e.sales,0);assert.equal(e.cost,0);assert.equal(e.margin,0);
 assert.equal(e.periodLoadConfirmed,false);assert.equal(e.kind,'source-audited-zero');assert.ok(e.provenance.includes(label));assert.equal(e.snapshotTime,f.s.fetchedAt);
 assert.equal(JSON.stringify(f),before);assert.equal(f.s.commercial.filter(r=>r.month===6&&JSON.stringify([r.gender,r.type])===id).length,0);
});
test('equivalent audited absence works for another Gender and month without product exceptions',()=>{
 const f=fixture('MUJER');f.scope={...f.scope,gender:JSON.stringify('UNISEX'),type:JSON.stringify('ZAPATO')};
 assert.equal(check(f,1,JSON.stringify(['UNISEX','ZAPATO'])).periodLoadConfirmed,false);
});
for(const [name,change]of[
 ['failed source audit',f=>audit(f).state='failed'],['absent audit',f=>f.s.study.coverage.audit.periods=f.s.study.coverage.audit.periods.filter(p=>p.year!==2026||p.month!==6)],
 ['duplicate audit',f=>f.s.study.coverage.audit.periods.push({...audit(f)})],['audit reason',f=>audit(f).reasons.push('incomplete')],
 ['missing audit reference',f=>f.s.study.coverage.audit.reference=''],['wrong audit basis',f=>f.s.study.coverage.audit.basis='unknown'],
 ['wrong source revision',f=>f.s.sources.commercialBusiness.version='2026-11-10T00:00:00.000Z'],['foreign context',f=>f.scope.className='OTHER'],
 ['expired snapshot',f=>f.now=Date.parse(f.s.expiresAt)+1],['missing independent job',f=>delete f.s.sources.commercialBusiness.jobId],
 ['same extraction job',f=>f.s.sources.commercialBusiness.jobId=f.s.sources.commercial.jobId],
 ['wrong coverage revision',f=>f.s.study.coverage.sourceRevision='2026-11-10T00:00:00.000Z'],['wrong coverage capture',f=>f.s.study.coverage.snapshotTime='2026-11-10T00:00:00.000Z'],
 ['wrong coverage source',f=>f.s.study.coverage.sourceTable='unapproved'],['strict coverage without provisional authorization',f=>f.s.study.coverage.mode='strict'],
 ['missing zero cell',f=>f.s.study.coverage.cells=f.s.study.coverage.cells.filter(p=>p!==cell(f))],['duplicate zero cell',f=>f.s.study.coverage.cells.push({...cell(f)})],
 ['wrong zero classification',f=>cell(f).type='OTHER'],['zero with alleged records',f=>cell(f).records=1],['zero without source evidence',f=>cell(f).kind='missing'],
 ['unknown source zero',f=>cell(f).value=null],['unconfirmed source zero value',f=>cell(f).sourceRecordedValue=null],['missing zero reference',f=>cell(f).reference=''],
 ['certified rather than provisional flag',f=>cell(f).periodLoadConfirmed=true],['nonzero supposed zero',f=>cell(f).value='1'],
 ['null control sales',f=>business(f).sales=null],['nonfinite control sales',f=>business(f).sales=Infinity],['invalid sale counter',f=>business(f).invalidSales=1],
 ['null control cost',f=>business(f).cost=null],['invalid cost counter',f=>business(f).invalidCost=1],['invalid row count',f=>business(f).records=0],
 ['unclassified Gender',f=>business(f).gender=null],['unclassified Type',f=>business(f).type=null],['missing Collection',f=>business(f).collection=null],['missing Business',f=>business(f).business=null],
 ['ambiguous classification whitespace',f=>business(f).type=' ZAPATO '],['duplicate control key',f=>f.s.commercialBusinesses.push({...business(f)})],
 ['absent business control',f=>f.s.commercialBusinesses=f.s.commercialBusinesses.filter(r=>r.month!==6)],
 ['unreconciled sales',f=>business(f).sales+=1],['unreconciled signed cost',f=>business(f).cost+=1],['audit record mismatch',f=>audit(f).primaryRecords++],
 ['audit cost mismatch',f=>audit(f).primaryCost='1'],['audit difference mismatch',f=>audit(f).difference='1'],['audit precision envelope mismatch',f=>audit(f).quantizationEnvelope='1'],
 ['control has target movement',f=>f.s.commercialBusinesses.push({...business(f),gender:'MUJER',type:'ZAPATO'})],
])test(name+' rejects provisional commercial zero',()=>{const f=fixture('MUJER');change(f);assert.equal(check(f),null);});
test('opposite sales discrepancies at different original keys cannot cancel into a trusted parent sum',()=>{
 const f=fixture('MUJER'),a=business(f),b=f.s.commercialBusinesses.find(r=>r.month===6&&r.collection!==a.collection);
 a.sales+=1;b.sales-=1;assert.equal(check(f),null);
});
test('signed negative movements elsewhere are retained and do not invalidate a reconciled absence',()=>{
 const f=fixture('MUJER');assert.ok(f.s.commercial.some(r=>r.month===9&&(r.sales<0||r.cost<0)));const before=JSON.stringify(f.s.commercial);
 assert.ok(check(f,9));assert.equal(JSON.stringify(f.s.commercial),before);
});
test('unknown group, foreign Gender, recorded month and invalid periods are not provisional absences',()=>{
 const f=fixture('MUJER');for(const m of[0,13,1.5,7])assert.equal(check(f,m),null);assert.equal(check(f,6,'unknown'),null);assert.equal(check(f,6,JSON.stringify(['UNISEX','ZAPATO'])),null);
});
test('all MUJER months and period cells reach the original expected 6/8 GMROI without changing any other row',()=>{
 const f=fixture('MUJER'),before=JSON.stringify(f),p=compute(f),rows=connectGmroi(f.rows,f.s,f.c,f.d,f.scope,f.now);
 const expected=[1.1969467582585676,1.197431384352493,1.572455689588934,1.6639265778862973,1.8369653131366916,2.0413717467644874,2.0181822869237247,2.035383984259309,2.1125558534045057,2.1566456979059065,2.1431605423795044,2.273130263435077];
 assert.equal(p.count,6);assert.equal(p.total,8);assert.ok(p.groupIds.includes(id));p.indicators.forEach((r,i)=>near(r.value,expected[i]));
 assert.deepEqual(p.series.filter(r=>r.provisionalZeros?.length).map(r=>r.month),[6,8,9]);
 const r=rows.find(r=>r.id==='gmroi');near(r.periodCells[1].value,expected[5]);near(r.periodCells[2].value,expected[11]);near(r.periodCells.year.value,expected[11]);
 assert.match(r.unit,/Parcial 6\/8.*Provisional/);assert.ok(r.cells[11].warning.includes(label));assert.match(r.cells[11].provenance,/periodLoadConfirmed=false/);
 f.rows.forEach(row=>{if(row.id!=='gmroi')assert.equal(rows.find(r=>r.id===row.id),row)});assert.equal(JSON.stringify(f),before);
});
test('an unaudited absence preserves January–May and blocks June and later accumulated GMROI',()=>{
 const f=fixture('MUJER'),before=compute(f);delete f.s.sources.commercialBusiness.jobId;const p=compute(f);
 assert.deepEqual(p.indicators.slice(0,5).map(r=>r.value),before.indicators.slice(0,5).map(r=>r.value));assert.ok(p.indicators.slice(5).every(r=>r.value===null));
});
test('sales reconciliation failure blocks only the missing-margin interpretation, never modifies visible sales or stocks',()=>{
 const f=fixture('MUJER');business(f).sales+=1;const before=JSON.stringify(f),p=compute(f);assert.equal(p.indicators[5].value,null);assert.ok(p.indicators[4].value>0);assert.equal(JSON.stringify(f),before);
});
