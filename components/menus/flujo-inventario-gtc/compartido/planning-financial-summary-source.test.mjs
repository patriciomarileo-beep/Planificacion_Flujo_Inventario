import test from 'node:test';
import assert from 'node:assert/strict';
import { capturedIntermediateContext } from './intermediate-planning-adapter.fixtures.mjs';
const {generalSummaryBinding:bind,generalSummary,intermediateSummary}=await import('./planning-financial-summary-source.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const selected={...f.context},scope={...selected,collection:f.all,gender:f.all,type:f.all};
function input(){return{selected:{...selected},history:{brand:selected.brand,className:selected.className,requestKey:'original-request',versions:Object.values(f.f.histories).map(r=>r.cacheVersion)},requestKey:'original-request',historyLoading:false,historyError:null,
 commercial:f.f.commercial['2026'],commercialLoading:false,commercialError:null,accounting:f.f.accounting,accountingError:null,isCurrent:()=>true};}
const rows=['sales','accounting-margin','receipts','closing'].map((id,i)=>({id,label:id,unit:'MM CLP',kind:'calculated',cells:[],periodCells:{year:{kind:'value',value:i+1,unit:id==='accounting-margin'?'margin':'money',provenance:'Original annual'}}}));
const resolve=()=>{throw Error('Original annual override must be used')};

test('general binding derives origin context and revision from original requests and reader responses',()=>{
 const source=input(),before=JSON.stringify(source),b=bind(source);assert.equal(b.state,'ready');assert.deepEqual(b.sourceContext,scope);
 assert.equal(b.revision,JSON.stringify([source.history.versions,source.commercial.cacheVersion,source.accounting.cacheVersion]));assert.equal(b.expectedRevision,b.revision);
 assert.deepEqual(generalSummary(b,rows,resolve).indicators.map(i=>i.value),[1,2,3,4]);assert.equal(JSON.stringify(source),before);
});
test('different selected brand, class or year never rebinds retained rows to the new selection',()=>{
 for(const patch of[{brand:'KEDS'},{className:'OTHER'},{year:2027}]){const i=input();i.selected={...i.selected,...patch};const b=bind(i),s=generalSummary(b,rows,resolve);
  assert.deepEqual(b.sourceContext,scope);assert.equal(s.state,'incompatible');assert.ok(s.indicators.every(c=>c.value===null));
 }
});
test('independent cache revision checks and request generation reject stale or mixed source frames',()=>{
 for(const change of[i=>i.isCurrent=(v,s)=>s!=='history',i=>i.isCurrent=(v,s)=>s!=='toolbox',i=>i.history.requestKey='old-request',i=>i.history.brand='OTHER',i=>i.accounting={...i.accounting,year:2027}]){
  const i=input();change(i);const s=generalSummary(bind(i),rows,resolve);assert.equal(s.state,'incompatible');assert.ok(s.indicators.every(c=>c.value===null));
 }
});
test('loading and source errors never publish retained values; pending accounting can finish independently',()=>{
 for(const patch of[{historyLoading:true},{commercialLoading:true},{accounting:null}]){const s=generalSummary(bind({...input(),...patch}),rows,resolve);assert.equal(s.state,'loading');assert.ok(s.indicators.every(c=>c.value===null));}
 for(const patch of[{historyError:'Financial error'},{commercialError:'Commercial error'}]){const s=generalSummary(bind({...input(),...patch}),rows,resolve);assert.equal(s.state,'error');assert.ok(s.indicators.every(c=>c.value===null));}
 const b=bind({...input(),accounting:null,accountingError:'Original accounting unavailable'});assert.equal(b.state,'ready');
 const missingMargin=rows.filter(r=>r.id!=='accounting-margin');const s=generalSummary(b,missingMargin,resolve);assert.equal(s.indicators[0].value,1);assert.equal(s.indicators[1].value,null);
});
test('the original shared GT adapter supplies all eight scopes without HTTP or additional distribution',()=>{
 const before=JSON.stringify({s:f.s,d:f.d,c:f.c}),original=globalThis.fetch;globalThis.fetch=()=>{throw Error('No extra HTTP')};
 try{for(const [gender,type]of[['MUJER',f.all],['HOMBRE',f.all],['MUJER','BOTIN'],['MUJER','ZAPATILLA'],['MUJER','BOTA'],['MUJER','GUILLERMINA'],['MUJER','SLIP ON']]){
  const ctx={...scope,gender:JSON.stringify(gender),type:type===f.all?type:JSON.stringify(type)},s=intermediateSummary({scope:ctx,adapter,loading:false,error:null});assert.equal(s.state,'ready');
  for(const card of s.indicators)assert.equal(card.value,adapter.read(ctx).indicator(card.sourceRowId,card.period).value);
 }assert.equal(JSON.stringify({s:f.s,d:f.d,c:f.c}),before);}finally{globalThis.fetch=original;}
});
test('GT loading, errors, absent adapters and incompatible revisions cannot expose earlier context values',()=>{
 const ctx={...scope,gender:JSON.stringify('MUJER')};for(const patch of[{loading:true},{error:'Source error'},{adapter:null}]){
  const s=intermediateSummary({scope:ctx,adapter,loading:false,error:null,...patch});assert.ok(s.indicators.every(c=>c.value===null));
 }
 const invalid=intermediateSummary({scope:{...ctx,brand:'OTHER'},adapter,loading:false,error:null});assert.equal(invalid.state,'incompatible');assert.ok(invalid.indicators.every(c=>c.value===null));
});
test('typed expiration and revision incompatibility keep their original states, reasons and empty values',()=>{
 const ctx={...scope,gender:JSON.stringify('MUJER')};
 const expired=createIntermediatePlanningAdapter({...f.input,now:()=>Date.parse(f.s.expiresAt)+1});
 const result=intermediateSummary({scope:ctx,adapter:expired,loading:false,error:null});
 assert.equal(result.state,'expired');assert.match(result.reason,/venció/);assert.ok(result.indicators.every(c=>c.state==='expired'&&c.value===null));
 const incompatible=intermediateSummary({scope:{...ctx,className:'OTHER'},adapter,loading:false,error:null});
 assert.equal(incompatible.state,'incompatible');assert.ok(incompatible.indicators.every(c=>c.state==='incompatible'&&c.value===null));
});
test('missing source frames remain loading and never manufacture original contexts from the selection',()=>{
 for(const patch of[{history:null},{commercial:null}]){const b=bind({...input(),...patch});assert.equal(b.sourceContext,null);assert.equal(b.revision,null);assert.equal(b.state,'loading');}
});
