import test from 'node:test';
import assert from 'node:assert/strict';
import { capturedIntermediateContext } from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {prepareTypeAnalysis:prepare,selectTypeAnalysisRows:select,typeAnalysisBars:bars,analysisValue:value,analysisPeriod,TYPE_ANALYSIS_METRICS}=await import('./intermediate-type-analysis-model.ts');
const scope=f=>({...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:f.all});
const originalFetch=globalThis.fetch;
function run(f,adapter,period='year',extra={}){return prepare({scope:scope(f),catalog:f.catalog,adapter,period,...extra})}
const sort=(key='name',direction='asc')=>({key,direction});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
test('original captured contracts retain all 8 Types, 2 zeros, 2 unknown stocks and direct partial Gender totals',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),data=run(f,a);
 assert.equal(data.state,'ready');assert.equal(data.rows.length,8);assert.deepEqual(data.counts,{all:8,zeroStock:2,pendingStock:2});
 near(data.gender.sales.value,7138.025040764);near(data.gender.closing.value,867.659245941);
 assert.equal(data.gender.sales.partial,true);assert.equal(data.gender.closing.partial,true);
 const expected={BOTA:[149.169280184,null,0,0,2.9379135638413927],BOTIN:[2738.447796871,-9.943606562758822,506.759980796,140.11878033626076,1.9805081644566596],
 GUILLERMINA:[null,null,null,null,null],SANDALIA:[121.803940363,-61.26048552959127,0,0,28.514597232141433],
 'SLIP ON':[null,null,null,null,null],ZAPATILLA:[3758.901782966,-12.821983635008227,224.969465605,46.44318572488746,2.724227323452074],
 'ZAPATILLA C/CANA':[365.082891042,-18.34167127754399,123.311046903,141.39288864812968,1.213819309307557],
 ZAPATO:[null,null,12.618752637,151.74062554500196,.09570689656803577]};
 for(const r of data.rows)for(const[id,i]of[['sales',0],['variation',1],['closing',2],['coverage-days',3],['gmroi',4]]){
  if(expected[r.name][i]===null)assert.equal(value(r.indicators[id]),null);else near(value(r.indicators[id]),expected[r.name][i]);
 }
});
test('every metric, monthly and annual, is the exact shared-adapter indicator for MUJER and HOMBRE',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 for(const gender of['MUJER','HOMBRE'])for(const period of[...Array.from({length:12},(_,i)=>i+1),'year']){
  const s={...scope(f),gender:JSON.stringify(gender)},data=prepare({scope:s,catalog:f.catalog,adapter:a,period});assert.equal(data.state,'ready');
  for(const row of data.rows){
   const view=a.read({...s,type:row.type});for(const id of TYPE_ANALYSIS_METRICS)assert.deepEqual(row.indicators[id],view.indicator(id,analysisPeriod(2026,period)));
  }
  for(const id of TYPE_ANALYSIS_METRICS)assert.deepEqual(data.gender[id],a.read(s).indicator(id,analysisPeriod(2026,period)));
 }
});
test('sorts all numeric columns in either direction with unknown values always last and identical chart ordering',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),data=run(f,a);
 for(const key of['sales','variation','closing','coverage-days','gmroi'])for(const direction of['asc','desc']){
  const rows=select(data,'all',sort(key,direction));let missing=false,previous=null;
  for(const row of rows){const v=value(row.indicators[key]);if(v===null)missing=true;else{assert.equal(missing,false);if(previous!==null)assert.ok(direction==='asc'?v>=previous:v<=previous);previous=v}}
  for(const metric of['closing','coverage-days'])assert.deepEqual(bars(rows,metric).rows.map(r=>r.type),rows.map(r=>r.type));
 }
 assert.deepEqual(select(data,'all',sort('name','desc')).map(r=>r.name),select(data,'all',sort()).map(r=>r.name).reverse());
});
test('filters use exact values before formatting and never turn null into a zero',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),data=run(f,a);
 assert.deepEqual(select(data,'zero-stock',sort()).map(r=>r.name),['BOTA','SANDALIA']);
 assert.deepEqual(select(data,'pending-stock',sort()).map(r=>r.name),['GUILLERMINA','SLIP ON']);
 const september=run(f,a,9);assert.ok(!select(september,'zero-stock',sort()).some(r=>r.name==='GUILLERMINA'));
 assert.ok(value(september.rows.find(r=>r.name==='GUILLERMINA').indicators.closing)>0);
});
test('objective signals coexist, with commercial gaps separate from financial continuity',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),data=run(f,a);
 const ids=name=>data.rows.find(r=>r.name===name).signals.map(s=>s.id);
 assert.ok(ids('BOTA').includes('zero-stock'));assert.ok(ids('BOTIN').includes('sales-decline'));
 assert.ok(ids('GUILLERMINA').includes('pending-stock'));assert.ok(ids('GUILLERMINA').includes('financial-incomplete'));
 assert.ok(ids('ZAPATO').includes('commercial-incomplete'));assert.ok(!ids('ZAPATO').includes('financial-incomplete'));
 assert.ok(data.rows.every(r=>!r.signals.some(s=>/sobrestock|falta mercadería|bien|mal/i.test(s.label))));
});
test('signed chart geometry preserves tiny bars and valid zeros while unknown values have no bar',()=>{
 const row=(name,v)=>({name,type:name,indicators:{closing:{value:v},'coverage-days':{value:v===null?null:v*10}}});
 const rows=[row('negative',-5),row('zero',0),row('positive',10),row('tiny',.000001),row('missing',null)];
 const b=bars(rows,'closing');assert.ok(b.zero>0&&b.zero<100);assert.ok(b.rows[0].start<b.zero);assert.equal(b.rows[1].width,0);assert.equal(b.rows[4].width,null);
 assert.ok(b.rows[3].width>0&&b.rows[3].width<.001);assert.ok(bars(rows,'coverage-days').scale.maximum>b.scale.maximum);
 assert.ok(Number.isFinite(bars([row('all-zero',0)],'closing').zero));assert.equal(bars([row('all-unknown',null)],'closing').rows[0].start,null);
});
test('loading, source errors, incompatible contexts, expired revisions and unexpected adapter failures remain distinct',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 assert.equal(run(f,null,12,{sourceState:{loading:true,error:null}}).state,'loading');
 assert.equal(run(f,null,12,{sourceState:{loading:false,error:'Lectura denegada'}}).state,'error');
 assert.equal(run(f,a,12,{scope:{...scope(f),year:2027}}).state,'incompatible');
 assert.equal(run(f,createIntermediatePlanningAdapter({...f.input,now:()=>Date.parse(f.s.expiresAt)+1})).state,'expired');
 f.c.revision=JSON.stringify(['incompatible']);assert.equal(run(f,createIntermediatePlanningAdapter(f.input)).state,'incompatible');
 const failure=run(f,{types(){throw Error('Unexpected')}});assert.equal(failure.state,'error');
 assert.equal(failure.counts.zeroStock,null);assert.ok(failure.rows.every(r=>value(r.indicators.closing)===null));assert.equal(select(failure,'zero-stock',sort()).length,0);
});
test('no fetch or redistribution occurs while changing periods, filters and sorting; source results are unchanged',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),before=JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h});
 globalThis.fetch=()=>{throw Error('Unexpected HTTP request')};
 try{for(const period of[1,6,9,10,11,12,'year']){const data=run(f,a,period);select(data,'zero-stock',sort('closing','desc'));select(data,'pending-stock',sort('sales','asc'))}
  assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),before);
 }finally{globalThis.fetch=originalFetch}
});
