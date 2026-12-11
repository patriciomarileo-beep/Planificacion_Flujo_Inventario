import test from'node:test';import assert from'node:assert/strict';import{registerHooks}from'node:module';import{existsSync,readFileSync}from'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){for(const ext of['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}}if(s.startsWith('@/')){const u=new URL('../../../../'+s.slice(2)+'.ts',import.meta.url);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});

const {reconcileTbxFutureBudget}=await import('./planning-tbx-replenishment.ts');
const {inventoryUnits,quantizeInventorySource}=await import('./inventory-distribution-money.ts');
const all='__GTC_ALL__',context={brand:'CONTROLLED',className:'CALZADO',year:2026},sourceIdentity='controlled-source';
const scope={...context,collection:all,gender:all,type:all};
const q=v=>inventoryUnits(quantizeInventorySource(v,9).value,9);
function fixture({budgets=[100,100,100,100],leaves=[['MUJER','BOTIN',100,10],['MUJER','ZAPATILLA',100,10]],pending=true,incompatible=[]}={}){
 const refs={active:true,sourceKey:'r',stableTypes:leaves.map(([gender,type])=>({gender,type})),pendingTypes:pending?[{gender:'MUJER',type:'SANDALIA'}]:[],months:[9,10,11,12].map(month=>({month,controlSales:1000,controlCost:1000,stableSales:500,stableCost:500,pendingSales:500,pendingCost:500,genreSales:1200,genreCost:1200,classMinusGenresSales:-200,classMinusGenresCost:-200})),genres:[]};
 const horizon=selection=>({year:2027,policy:'tbx-commercial-continuity-2027-v1',scope:selection,sourceKey:'r',revision:'r',referenceSales2025:1200,closingSales2026:1200,growthFactor:1,state:'available',provenance:'controlled own TBX horizon',months:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:100,cost:leaves.find(l=>JSON.stringify(l[0])===selection.gender&&JSON.stringify(l[1])===selection.type)?.[3]??10,margin:90,baseSales:100,baseCost:10,baseSalesBasis:'estimated',baseCostBasis:'estimated',reason:'controlled compatible cost'}))});
 const read=selection=>{
  const leaf=leaves.find(l=>JSON.stringify(l[0])===selection.gender&&JSON.stringify(l[1])===selection.type),base=leaf?.[2]??leaves.reduce((n,l)=>n+l[2],0),cost=leaf?.[3]??10;
  return {contract:'tbx-direct-financial-originals-v1',key:'controlled',sourceIdentity,identity:{model:'tbx',permissionScope:'test'},context,selection,planningScope:{kind:'general'},targetDays:90,
   rows:[],months:Array.from({length:12},(_,i)=>({year:2026,month:i+1,cells:{},inputs:{sales:{value:selection.gender===all?1000:100,reason:'direct or forecast'},cost:{value:selection.gender===all?1000:cost,reason:'compatible cost'},closing:{value:base,reason:'direct August closing'}}})),
   commercialHorizon:horizon(selection),inventoryProjection:{targetDays:90,state:leaf&&incompatible.includes(leaf[1])?'pending':'available',receiptsTotal:0,reason:'controlled originals',months:[9,10,11,12].map((month,i)=>({month,opening:base,receipts:selection.gender===all?budgets[i]:0,adjustments:0,cost,closing:base,stockTarget:30,gap:30-base,reason:'controlled reference'}))},reconciliation:refs,conflicts:[],interlevelState:'independent-unreconciled',accountingState:'pending-independent-component',editable:false};
 };
 return {read,refs,options:{sourceIdentity,context,targetDays:90,read}};
}
const run=(f,extra={})=>reconcileTbxFutureBudget({...f.options,...extra});
test('one exact monthly budget finances only eligible Types; reference Gender C conflicts stay explicit',()=>{
 const f=fixture(),before=JSON.stringify(f.refs),p=run(f);assert.equal(p.publishable,true);assert.equal(p.state,'partial');
 for(const m of p.months){assert.equal(q(m.budget),q(m.assigned)+q(m.residual));assert.equal(q(m.assigned),m.rows.reduce((n,r)=>n+q(r.receipts),0n));assert(m.residual>=0);assert.equal(inventoryUnits(m.commercial.controlSales,9),inventoryUnits(m.commercial.knownSales,9)+inventoryUnits(m.commercial.pendingSales,9));assert.equal(inventoryUnits(m.commercial.controlCost,9),inventoryUnits(m.commercial.knownCost,9)+inventoryUnits(m.commercial.pendingCost,9));}
 assert.equal(p.references.months[0].classMinusGenresSales,-200);assert.equal(p.historicalUnattributed,'separate-original-records');assert.equal(JSON.stringify(f.refs),before);assert(p.excluded.some(t=>t.type==='SANDALIA'));
 assert.deepEqual(structuredClone(p),p);assert(Object.isFrozen(p.months[0].rows));
});
test('minimum needs receive funding before coverage and excess stock is not transferred between Types',()=>{
 const f=fixture({budgets:[10,30,30,30],leaves:[['MUJER','BOTIN',0,10],['MUJER','ZAPATILLA',15,10]]}),p=run(f);assert.equal(p.publishable,true);
 const a=p.months[0].rows.find(r=>r.type==='BOTIN'),b=p.months[0].rows.find(r=>r.type==='ZAPATILLA');assert.equal(a.receipts,10);assert.equal(b.receipts,0);assert.equal(a.closing,0);assert.equal(b.closing,5);assert.equal(p.months[0].unfundedMinimum,0);assert(p.months[0].unfundedCoverage>0);
});
test('no budget from later months can cure an earlier minimum deficit; rejection publishes no scope',()=>{
 const p=run(fixture({budgets:[0,0,0,1000],leaves:[['MUJER','BOTIN',0,10]]}));assert.equal(p.publishable,false);assert.equal(p.state,'infeasible');assert.equal(p.months[0].unfundedMinimum,10);assert.deepEqual(p.scopes,[]);assert.match(p.reason,/posterior/);
});
test('monthly carry-forward uses actual assigned receipts rather than independent replenishment needs',()=>{
 const p=run(fixture({budgets:[10,30,30,30],leaves:[['MUJER','BOTIN',0,10],['MUJER','ZAPATILLA',15,10]]}));assert.equal(p.publishable,true);
 for(let i=0;i<4;i++)for(const row of p.months[i].rows){assert.equal(q(row.opening)+q(row.receipts)-q(row.cost),q(row.closing));if(i)assert.equal(row.opening,p.months[i-1].rows.find(r=>r.id===row.id).closing);assert(row.closing>=0);}
});
test('a zero independent Gender need does not become an automatic reservation or veto for its children',()=>{
 const p=run(fixture({budgets:[0,0,0,100],leaves:[['MUJER','ZAPATILLA',50,10]]}));assert.equal(p.publishable,true);const genre=p.scopes.find(s=>s.basis==='known-types');assert(genre.months[3].receipts>0);assert.equal(p.months[3].reservations.length,0);
});
test('explicit Gender reservations count Type assignments once and keep unused reserved amounts pending',()=>{
 const f=fixture({budgets:[30,100,100,100],leaves:[['MUJER','BOTIN',100,10],['HOMBRE','BOTIN',100,10]]}),constraints=[{month:9,types:[{id:'["MUJER","BOTIN"]',value:'5',operationId:'t'}],genders:[{gender:'MUJER',value:'20',operationId:'g'}]}];
 const p=run(f,{constraints});assert.equal(p.publishable,true);const m=p.months[0];assert.equal(m.rows.find(r=>r.gender==='MUJER').receipts,5);assert.equal(m.reserved,15);assert.equal(inventoryUnits(m.reservations[0].pending,9),q(15));assert.equal(q(m.assigned)+q(m.residual),q(m.budget));
});
test('protected assignments remain exact and incompatible changes fail atomically',()=>{
 const f=fixture(),constraints=[{month:9,types:[{id:'["MUJER","BOTIN"]',value:'5',operationId:'t'}],genders:[]}],protections=[{month:9,scope:{kind:'type',gender:'MUJER',type:'BOTIN'},target:'5',operationId:'protect'}];
 const p=run(f,{constraints,protections});assert.equal(p.publishable,true);assert.equal(p.months[0].rows.find(r=>r.type==='BOTIN').receipts,5);
 const rejected=run(f,{constraints:[{...constraints[0],types:[{...constraints[0].types[0],value:'6'}]}],protections});assert.equal(rejected.publishable,false);assert.deepEqual(rejected.scopes,[]);assert.match(rejected.reason,/protegido/);
});
test('over-budget, duplicate, foreign and inconsistent nested assignments are rejected without trimming',()=>{
 for(const constraints of [
  [{month:9,types:[{id:'["MUJER","BOTIN"]',value:'101',operationId:'x'}],genders:[]}],
  [{month:9,types:[{id:'foreign',value:'1',operationId:'x'}],genders:[]}],
  [{month:9,types:[{id:'["MUJER","BOTIN"]',value:'6',operationId:'x'}],genders:[{gender:'MUJER',value:'5',operationId:'g'}]}],
  [{month:8,types:[],genders:[]}],
  [{month:9,types:[],genders:[]},{month:9,types:[],genders:[]}],
 ]){const p=run(fixture(),{constraints});assert.equal(p.publishable,false);assert.deepEqual(p.scopes,[]);}
});
test('missing stock or horizon excludes a Type without manufacturing an allocation or commercial zero',()=>{
 const p=run(fixture({incompatible:['ZAPATILLA']}));assert.equal(p.publishable,true);assert(p.excluded.some(t=>t.type==='ZAPATILLA'));assert(p.months.every(m=>m.rows.every(r=>r.type!=='ZAPATILLA')));assert.equal(p.scopes.find(s=>s.basis==='known-types').cohortCompatible,false);
});
test('negative commercial remainders reject the working baseline rather than alter Type A or General C',()=>{
 const f=fixture();f.refs.months[0].pendingCost=-1;const p=run(f);assert.equal(p.publishable,false);assert.equal(p.references.months[0].pendingCost,-1);assert.deepEqual(p.scopes,[]);
});
test('the nine-decimal ledger conserves very small budgets deterministically',()=>{
 const f=fixture({budgets:[.000000003,.00000001,.00000001,.00000001],leaves:[['MUJER','BOTIN',0,.000000001],['MUJER','ZAPATILLA',0,.000000001]]}),a=run(f),b=run(f);assert.equal(a.publishable,true);assert.deepEqual(a,b);for(const m of a.months)assert.equal(q(m.assigned)+q(m.residual),q(m.budget));
});
test('a budget protection cannot be silently increased when a new goal has a different budget',()=>{
 const p=run(fixture(),{protections:[{month:9,scope:{kind:'general'},target:'99',operationId:'fixed'}]});assert.equal(p.publishable,false);assert.match(p.reason,/protegido/);
});
