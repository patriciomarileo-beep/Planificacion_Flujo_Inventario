import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(e){const url=new URL(s+'.ts',c.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true};throw e}}});
const {buildAllocationPoints,isAllocationResponse}=await import('./gtc-allocation-model.ts');
const {buildBusinessProposal}=await import('./business-planning-proposal.ts');
const {referenceBusinessMonths}=await import('./aggregate-planning-reference.ts');
const {detailedPlanKey,detailedPlansReducer:reduce,simulateDetailedPlan:simulate}=await import('./detailed-planning-model.ts');
const scope={brand:'CATERPILLAR',className:'CALZADO',collection:'"INVIERNO-2027"',gender:'"HOMBRE"',type:'"BOTIN"',year:2027};
const filters={...scope,collection:'"INVIERNO-2026"',year:2026};
const row=(business,selected,sales,month=3)=>({year:2026,month,business,selected,sales,records:1,invalidSales:0});
function fixture(names=['ECOMMERCE','MARKETPLACE']){
 const base={brand:scope.brand,className:scope.className,year:2027,ready:true,error:null,origin:'Base agregada',scenario:'2027_E',sourceVersion:'version',hasLocalEdits:false,
  rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:200,opening:999,receipts:999,cost:80})),
  businesses:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),[{name:names[0],sales:120,margin:50,cost:60},{name:names[1],sales:80,margin:75,cost:20}]]))};
 const points=buildAllocationPoints(filters,[row(names[0],true,50e6),row(names[0],false,50e6),row(names[1],true,40e6),row(names[1],false,40e6)]);
 const reference={source:'bigquery',kind:'participaciones',filters,points,table:'test.source',sourceModifiedAt:'2026-11-11T18:09:58.575Z',snapshotTime:'snapshot',expiresAt:new Date(Date.now()+60000).toISOString()};
 return{base,reference,proposal:buildBusinessProposal(scope,base,reference)};
}
const adopt=(state,proposal,more={})=>reduce(state,{type:'adopt-business',scope,proposal,months:[3],replaceExisting:false,...more});
const draft=s=>s[detailedPlanKey(scope)];
const edit=(state,field,value,month=3)=>reduce(state,{type:'edit',scope,month,field,value:String(value)});

test('shares use selected / all-category sales of the same month/business, preserving null classifications',()=>{
 const points=buildAllocationPoints(filters,[row('ECOMMERCE',true,25e6),row('ECOMMERCE',false,75e6),row(null,true,10e6),row(null,false,30e6)]);
 assert.equal(points.find(p=>p.month===3&&p.business==='ECOMMERCE').share,.25);
 assert.equal(points.find(p=>p.month===3&&p.business===null).share,.25);
 assert.equal(points.find(p=>p.month===2).share,null);
 assert.equal(points.find(p=>p.month===2).selectedSales,null);
});

test('absent numerator, explicit zero, invalid sums, negative and zero denominator remain distinct',()=>{
 const missing=buildAllocationPoints(filters,[row('X',false,10e6)]).find(p=>p.month===3);assert.equal(missing.status,'missing');assert.equal(missing.share,null);
 const zero=buildAllocationPoints(filters,[row('X',true,0),row('X',false,10e6)]).find(p=>p.month===3);assert.equal(zero.share,0);
 for(const [selected,other]of[[-1e6,10e6],[10e6,-9e6],[0,0]])assert.equal(buildAllocationPoints(filters,[row('X',true,selected),row('X',false,other)]).find(p=>p.month===3).share,null);
 const invalid={...row('X',true,1e6),invalidSales:1};assert.equal(buildAllocationPoints(filters,[invalid,row('X',false,9e6)]).find(p=>p.month===3).status,'pending');
 assert.throws(()=>buildAllocationPoints(filters,[row('X',true,1e6),row('X',true,1e6)]),/repetidas/);
});

test('source categories partition the denominator; their allocated sales reconcile without overlap',()=>{
 const base=120,shares=[.2,.3,.5];
 const result=shares.map(share=>buildAllocationPoints(filters,[row('X',true,share*100e6),row('X',false,(1-share)*100e6)]).find(p=>p.month===3).share);
 assert.equal(result.reduce((sum,n)=>sum+base*n,0),base);
});

test('proposals scale each aggregated business separately, retain margin hypothesis and do not adopt automatically',()=>{
 const{proposal}=fixture();const month=proposal.months[2];assert.deepEqual(month.entries.map(e=>e.sales),[60,40]);
 assert.deepEqual(month.entries.map(e=>e.cost),[30,10]);assert.deepEqual(month.entries.map(e=>e.margin),[50,75]);
 assert.equal(simulate({},scope).rows[2].sales,null);assert.equal(proposal.months[0].entries[0].sales,null);
});

test('BRICK & MORTAR is never aliased to BRICK & LIFE or dropped as an unknown source business',()=>{
 const{base,reference}=fixture(['BRICK & LIFE','ECOMMERCE']);
 reference.points=buildAllocationPoints(filters,[row('BRICK & MORTAR',true,50e6),row('BRICK & MORTAR',false,50e6),row('ECOMMERCE',true,20e6),row('ECOMMERCE',false,80e6),row(null,true,5e6)]);
 const proposal=buildBusinessProposal(scope,base,reference),month=proposal.months[2];
 assert.equal(month.entries[0].sales,null);assert.equal(month.entries[0].status,'Correspondencia pendiente');
 assert.equal(month.entries[1].sales,16);assert.deepEqual(month.unmapped,['BRICK & MORTAR',null]);
 const state=adopt({},proposal);assert.equal(simulate(state,scope).rows[2].sales,null);assert.equal(draft(state).businessMonths[3][0].sales,null);
});

test('adoption carries only estimated businesses, leaves opening/receipts/adjustments undefined, and preserves provenance',()=>{
 const{proposal}=fixture(),state=adopt({},proposal),plan=simulate(state,scope),month=plan.rows[2];
 assert.equal(month.sales,100);assert.equal(month.cost,40);assert.equal(month.margin,60);assert.equal(month.closing,null);
 assert.equal(month.opening,null);assert.equal(month.receipts,null);assert.equal(month.adjustments,null);
 assert.match(draft(state).businessOrigins[3]['"ECOMMERCE"'],/numerador 50 \/ denominador 100/);
 assert.match(draft(state).businessOrigins[3]['"ECOMMERCE"'],/Base agregada/);
});

test('business edits reuse the existing cost/weighted-margin engine and propagate stock to following months',()=>{
 const{proposal}=fixture();let state=adopt({},proposal,{months:[3]});
 state=reduce(state,{type:'opening',scope,value:'100'});
 for(let month=1;month<=2;month++)for(const[field,value]of Object.entries({sales:0,margin:50,receipts:0,adjustments:0}))state=edit(state,field,value,month);
 state=edit(edit(state,'receipts',40),'adjustments',0);
 assert.equal(simulate(state,scope).rows[2].closing,100);
 state=reduce(state,{type:'edit-business',scope,month:3,name:'ECOMMERCE',field:'sales',value:'70',names:[]});
 assert.equal(simulate(state,scope).rows[2].cost,45);assert.equal(simulate(state,scope).rows[2].closing,95);
 assert.equal(simulate(state,scope).rows[3].opening,95);
 state=reduce(state,{type:'edit-business',scope,month:3,name:'ECOMMERCE',field:'margin',value:'60',names:[]});
 assert.equal(simulate(state,scope).rows[2].cost,38);assert.equal(simulate(state,scope).rows[2].closing,102);
 state=edit(state,'receipts',50);assert.equal(simulate(state,scope).rows[2].cost,38);assert.equal(simulate(state,scope).rows[2].closing,112);
});

test('manual totals are protected unless replacement is explicit, then undo restores their original precision',()=>{
 const{proposal}=fixture();const state=edit(edit({},'sales','123.456789'),'margin','57.123456');
 assert.equal(adopt(state,proposal),state);
 let replaced=adopt(state,proposal,{replaceExisting:true});assert.equal(simulate(replaced,scope).rows[2].sales,100);
 replaced=reduce(replaced,{type:'undo-business',scope});assert.equal(simulate(replaced,scope).rows[2].sales,123.456789);
 assert.equal(draft(replaced).businessMonths[3],undefined);
});

test('manual business drafts, resets, and overlapping selections remain isolated',()=>{
 const{proposal}=fixture();let state=adopt({},proposal);
 state=reduce(state,{type:'edit-business',scope,month:3,name:'ECOMMERCE',field:'sales',value:'88',names:[]});
 const undone=reduce(state,{type:'undo-business',scope});assert.equal(draft(undone).businessMonths[3][0].sales,88);
 assert.equal(simulate(state,{...scope,gender:'"MUJER"'}).rows[2].sales,null);
 assert.equal(simulate(state,{...scope,gender:'__GTC_ALL__'}).rows[2].sales,null);
 const reset=reduce(state,{type:'reset-month',scope,month:3});assert.equal(draft(reset).businessMonths[3],undefined);assert.equal(simulate(reset,scope).rows[2].sales,null);
});

test('warned months and unreconciled aggregate business totals do not produce trusted allocations',()=>{
 const{base,reference}=fixture();reference.points=buildAllocationPoints(filters,[row('ECOMMERCE',true,50e6,9),row('ECOMMERCE',false,50e6,9)]);
 const warned=buildBusinessProposal(scope,base,reference);assert.equal(warned.months[8].entries[0].sales,null);assert.equal(adopt({},warned,{months:[9]})[detailedPlanKey(scope)],undefined);
 const f=fixture();f.base.rows[2].sales=999;assert.equal(buildBusinessProposal(scope,f.base,f.reference).months[2].entries[0].sales,null);
 assert.equal(buildBusinessProposal({...scope,brand:'KEDS'},base,reference),null);
});

test('an incomplete business base cannot cause equal-parts redistribution from a typed total',()=>{
 let state=reduce({}, {type:'edit-business',scope,month:1,name:'ECOMMERCE',field:'sales',value:'60',names:['ECOMMERCE','MARKETPLACE']});
 const original=draft(state).businessMonths[1];state=edit(state,'sales',100,1);
 assert.deepEqual(draft(state).businessMonths[1],original);assert.equal(simulate(state,scope).rows[0].sales,null);
});

test('wire validation rejects foreign scopes, duplicate business periods, NaN shares and expired-schema payloads',()=>{
 const{reference}=fixture();assert.equal(isAllocationResponse(reference,filters),true);
 assert.equal(isAllocationResponse(reference,{...filters,year:2025}),false);
 const duplicate=structuredClone(reference);duplicate.points.push(duplicate.points[0]);assert.equal(isAllocationResponse(duplicate,filters),false);
 const invalid=structuredClone(reference);invalid.points[0].share=NaN;assert.equal(isAllocationResponse(invalid,filters),false);
});

test('aggregate reference adapter retains the existing business allocation and weights after a monthly total edit',()=>{
 const key='2027-3',series=(name,value)=>({businessDetail:name,months:{[key]:{value,origin:'Toolbox'}}});
 const result=referenceBusinessMonths([{year:2027,month:3,sales:200,cost:80,margin:60,readOnly:false}],{},
  [series('ECOMMERCE',60),series('WHOLESALE',40)],[series('ECOMMERCE',30),series('WHOLESALE',10)],
  {persisted:false,sales:{[key]:'200'},margins:{},costs:{},marginBases:{}});
 assert.deepEqual(result[key].map(e=>({name:e.name,sales:e.sales,cost:e.cost,margin:e.margin})),[
  {name:'ECOMMERCE',sales:120,cost:60,margin:50},{name:'WHOLESALE',sales:80,cost:20,margin:75}]);
});

test('saved business gaps are not filled with zeros or a different Toolbox source',()=>{
 const key='2027-3',series=(name,value)=>({businessDetail:name,months:{[key]:{value,origin:'Toolbox'}}});
 const stored={name:'ECOMMERCE',sales:60,cost:30,margin:50};
 const result=referenceBusinessMonths([{year:2027,month:3,sales:60,cost:30,margin:50,readOnly:false}],{[key]:[stored]},
  [series('ECOMMERCE',60),series('WHOLESALE',40)],[series('ECOMMERCE',30),series('WHOLESALE',10)],
  {persisted:true,sales:{},margins:{},costs:{},marginBases:{}});
 assert.equal(result[key].find(e=>e.name==='WHOLESALE').sales,null);
 result[key][0].sales=999;assert.equal(stored.sales,60);
});
