import test from'node:test';import assert from'node:assert/strict';
import * as x from'./planning-scenario-inventory.fixtures.mjs';
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {selectedScenarioReceipts:R}=await import('./planning-scenario-receipts-presentation.ts');
const {inventoryUnits:q}=await import('./inventory-distribution-money.ts');
const {original:base}=await x.capturedInventory(),{f,run}=x,scope=f.type('BOTIN'),woman=f.gender('MUJER');
const budget=(value,month=12,policy='preserve-manual')=>({kind:'set-receipt-budget',value,month,policy});
const assign=(sc=scope,value='100',month=12,policy='preserve-manual')=>({kind:'set-receipt-assignment',scope:sc,value,month,policy,semantics:'total'});
const protect=(sc=scope,value=true,month=12)=>({kind:'protect-receipts',scope:sc,value,month});
const read=(s,sc=scope,month=12)=>R(s,sc,{kind:'month',month});
const flow=x.flow;
const reject=(s,action,code)=>{const r=applyPlanningScenario(s,{id:'rejected-'+s.version,scenarioKey:s.identity.key,expectedVersion:s.version,action});
 assert.equal(r.ok,false);assert.equal(r.scenario,s);if(code)assert.equal(r.code,code,r.reason);return r;};
const near=(a,b,tol=1e-9)=>assert.ok(a!==null&&b!==null&&Math.abs(a-b)<=tol,a+' vs '+b);
function conserves(s){
 for(const m of s.inventory.distribution.months){
  assert.equal(q(m.budget,9),q(m.assigned,9)+q(m.residual,9));
  if(m.reservedResidual!==undefined)assert.equal(q(m.residual,9),q(m.reservedResidual,9)+q(m.unreservedResidual,9));
  if(m.manualAssigned!==undefined)assert.equal(q(m.assigned,9),q(m.manualAssigned,9)+q(m.automaticAssigned,9));
 }
}
test('captured original has separate M2 references and no manual state',()=>{
 assert.equal(base.inventory.receiptPlan,undefined);assert.equal(read(base).budget.originalM2,'487.713305916');
 assert.equal(read(base).budget.effective,'487.713305916');assert.equal(read(base).budget.manual,null);
 assert.equal(read(base).assignment.target,null);assert.equal(flow(base).closing,506.759980796);
});
test('captured BOTIN December 100 reproduces reference, consolidates to MUJER, preserves general stock',()=>{
 const s=run(base,assign(),'botin100'),r=read(s);
 assert.equal(flow(s).receipts,100);assert.equal(flow(s).closing,606.759980796);
 assert.equal(r.global.assigned,'100');assert.equal(r.global.unassigned,'387.713305916');
 assert.equal(r.assignment.knownManual,'100');assert.equal(r.assignment.knownAutomatic,'0');
 assert.equal(read(s).budget.manual,null);assert.equal(flow(s,woman).receipts,flow(base,woman).receipts+100);
 near(flow(s,woman).closing,flow(base,woman).closing+100);
 assert.equal(flow(s,f.general).closing,flow(base,f.general).closing);
 assert.equal(flow(s,f.general).receipts,flow(base,f.general).receipts);
 for(const k of['opening','adjustments','cost'])assert.equal(flow(s)[k],flow(base)[k]);
 conserves(s);
});
test('manual total is replacement, never an additional amount or duplicate on repeated commands',()=>{
 const first=run(base,assign(),'a'),second=run(first,assign(scope,'100'),'b'),third=run(second,assign(scope,'25'),'c');
 assert.equal(flow(second).receipts,100);assert.equal(flow(third).receipts,25);
 assert.equal(third.inventory.receiptPlan.targets.length,1);assert.equal(read(third).global.assigned,'25');conserves(third);
});
for(const month of[11,12])for(const value of['0','700','123.123456789'])
test('captured effective budget '+value+' / '+month+' is manual, preserves M2 and does not spend all money blindly',()=>{
 const s=run(base,budget(value,month));
 assert.equal(read(s,scope,month).budget.effective,value);
 assert.equal(read(s,scope,month).budget.originalM2,read(base,scope,month).budget.originalM2);
 assert.equal(s.inventory.policy,'manual-effective-budget');
 assert.equal(JSON.stringify(s.inventory.source),JSON.stringify(base.inventory.source));
 assert.equal(JSON.stringify(s.inventory.originals),JSON.stringify(base.inventory.originals));
 assert.ok(q(read(s,scope,month).global.assigned,9)<=q(value,9));conserves(s);
 if(month===12&&value==='700'){
  assert.equal(read(s).global.assigned,'0');assert.equal(read(s).global.unassigned,'700');
  near(flow(s,f.general).closing-flow(base,f.general).closing,700-flow(base,f.general).receipts);
 }
});
for(const month of[11,12])for(const sc of[scope,f.type('ZAPATILLA'),f.type('BOTA'),f.type('ZAPATO','HOMBRE')])
test('captured Type total assignment uses same monthly pool '+JSON.stringify(sc)+' / '+month,()=>{
 const s=run(base,assign(sc,'20',month));
 assert.equal(flow(s,sc,month).receipts,20);assert.equal(read(s,sc,month).budget.effective,read(base,sc,month).budget.effective);
 assert.equal(read(s,sc,month).assignment.knownManual,'20');conserves(s);
});
test('gender objective without backed need remains reserved, not uniformly distributed',()=>{
 const s=run(base,assign(woman,'100'),'gender'),r=read(s,woman);
 assert.equal(r.assignment.target.value,'100');assert.equal(flow(s,woman).receipts,flow(base,woman).receipts);
 assert.deepEqual(r.global.genderReservations.find(g=>g.gender==='MUJER'),{gender:'MUJER',target:'100',assigned:'0',pending:'100'});
 assert.equal(r.global.reservedWithinUnassigned,'100');assert.equal(r.global.unreserved,'387.713305916');
 assert.equal(r.global.unassigned,'487.713305916');conserves(s);
});
test('gender total and child assignment are counted once and separate materialized/pending amounts',()=>{
 let s=run(base,assign(woman,'100'),'gender');s=run(s,assign(scope,'25'),'type');
 const g=read(s,woman).global.genderReservations.find(g=>g.gender==='MUJER');
 assert.deepEqual(g,{gender:'MUJER',target:'100',assigned:'25',pending:'75'});
 assert.equal(flow(s,woman).receipts,25);assert.equal(read(s).global.assigned,'25');
 assert.equal(read(s).global.unassigned,'462.713305916');conserves(s);
});
test('gender objective reuses minimum and future coverage needs under captured commercial stress',()=>{
 const commercial=run(base,f.action(scope,'2000',11),'stress'),s=run(commercial,assign(woman,'400',11),'gender');
 const g=read(s,woman,11).global.genderReservations.find(g=>g.gender==='MUJER');
 assert.ok(q(g.assigned,9)>0n);assert.ok(q(g.assigned,9)<q(g.target,9));
 assert.equal(q(g.assigned,9)+q(g.pending,9),q(g.target,9));
 assert.equal(read(s,woman,11).budget.effective,'514.292721519');conserves(s);
});
test('fixed gender objective rejects a larger Type target; explicit redistribution can release an unprotected objective',()=>{
 const s=run(base,assign(woman,'50'),'gender');
 reject(s,assign(scope,'100'),'receipt-gender-conflict');
 const released=run(s,assign(scope,'100',12,'redistribute-unprotected'),'type');
 assert.equal(flow(released).receipts,100);assert.equal(released.inventory.receiptPlan.targets.length,1);
 assert.deepEqual(released.inventory.receiptPlan.released,[{operationId:'gender',releasedBy:'type'}]);conserves(released);
});
test('protected gender target cannot be released or enlarged implicitly',()=>{
 let s=run(base,assign(woman,'50'),'gender');s=run(s,protect(woman),'lock');
 reject(s,assign(scope,'100',12,'redistribute-unprotected'),'receipt-gender-conflict');
 reject(s,assign(woman,'100'),'receipt-protection-conflict');
});
test('protecting a Type does not protect all MUJER; remaining gender reserve remains free to change',()=>{
 let s=run(base,assign(),'type');s=run(s,protect(),'lock');s=run(s,assign(woman,'150'),'gender');
 const next=run(s,assign(woman,'200'),'gender2');
 assert.equal(flow(next).receipts,100);assert.equal(read(next,woman).assignment.target.value,'200');conserves(next);
});
test('protected manual assignment survives commercial edits and keeps the effective budget constant',()=>{
 let s=run(base,assign(),'receipts');s=run(s,protect(),'lock');
 s=run(s,f.action(scope,'100'),'sales');assert.equal(flow(s).receipts,100);assert.equal(flow(s).closing,595.492525458);
 s=run(s,x.commerce.margin(scope,'60'),'margin');assert.equal(flow(s).receipts,100);
 assert.equal(read(s).budget.effective,'487.713305916');conserves(s);
});
test('protected receipts are not topped up silently when later cost exceeds opening plus manual income',()=>{
 let s=run(base,assign(),'receipts');s=run(s,protect(),'lock');s=run(s,f.action(scope,'5000'),'sales');
 const row=s.inventory.distribution.months.find(m=>m.month===12).rows.find(r=>r.id===JSON.stringify(['MUJER','BOTIN']));
 assert.equal(row.receipts,'100');assert.equal(row.closing,null);assert.equal(row.state,'infeasible');
 assert.ok(q(row.shortfall,9)>0n);assert.equal(read(s).budget.effective,'487.713305916');conserves(s);
});
test('assignment exceeding budget is rejected with exact previous reference',()=>{
 reject(base,assign(scope,'500'),'receipt-budget-conflict');
});
test('budget below protected receipts is rejected under both explicit policies',()=>{
 let s=run(base,assign(),'type');s=run(s,protect(),'lock');
 reject(s,budget('50'),'receipt-budget-conflict');
 reject(s,budget('50',12,'redistribute-unprotected'),'receipt-budget-conflict');
});
test('explicit budget redistribution may release unprotected assignments with a trace',()=>{
 const first=run(base,assign(),'type'),s=run(first,budget('50',12,'redistribute-unprotected'),'budget');
 assert.equal(flow(s).receipts,0);assert.equal(read(s).budget.effective,'50');
 assert.ok(s.inventory.receiptPlan.released.some(p=>p.operationId==='type'));conserves(s);
});
test('two incompatible protected Type targets reject atomically rather than enlarge budget',()=>{
 let s=run(base,assign(scope,'400'),'botin');s=run(s,protect(),'lock');
 reject(s,assign(f.type('ZAPATILLA'),'100'),'receipt-budget-conflict');
 reject(s,assign(f.type('ZAPATILLA'),'100',12,'redistribute-unprotected'),'receipt-budget-conflict');
});
test('completely assigned budget has zero unassigned balance and zero duplicate parent allocation',()=>{
 const s=run(base,assign(scope,'487.713305916'),'all');
 assert.equal(read(s).global.unassigned,'0');assert.equal(read(s).global.assigned,'487.713305916');
 assert.equal(flow(s,woman).receipts,487.713305916);assert.equal(flow(s,f.general).receipts,flow(base,f.general).receipts);conserves(s);
});
test('protected general budget is independent of Type/gender targets',()=>{
 const s=run(base,protect(f.general),'lock-budget');
 reject(s,budget('700'),'receipt-protection-conflict');
 const assigned=run(s,assign(),'type');assert.equal(flow(assigned).receipts,100);conserves(assigned);
});
test('explicit unlock permits a formerly conflicting assignment change',()=>{
 let s=run(base,assign(),'type');s=run(s,protect(),'lock');
 reject(s,assign(scope,'50'),'receipt-protection-conflict');
 s=run(s,protect(scope,false),'unlock');s=run(s,assign(scope,'50'),'new');
 assert.equal(flow(s).receipts,50);conserves(s);
});
test('income budget zero preserves unmet additional coverage instead of spending an invented budget',()=>{
 const s=run(base,budget('0',11),'zero');
 const month=s.inventory.distribution.months.find(m=>m.month===11);
 assert.equal(month.assigned,'0');assert.equal(month.residual,'0');assert.equal(month.shortfall,'0');assert.ok(q(month.targetGap,9)>0n);conserves(s);
});
test('manual zero is distinct from absent assignment and remains explicitly represented',()=>{
 const s=run(base,assign(scope,'0'),'zero');
 assert.equal(read(s).assignment.target.value,'0');assert.equal(flow(s).receipts,0);
 assert.equal(base.inventory.receiptPlan,undefined);conserves(s);
});
test('November assignment carries closing into December; restoring its operation recovers the trajectory',()=>{
 const s=run(base,assign(scope,'100',11),'nov');
 assert.equal(flow(s,scope,12).opening,flow(s,scope,11).closing);
 const restored=run(s,{kind:'restore-operation',operationId:'nov'},'restore');
 assert.deepEqual(restored.inventory.scopes,base.inventory.scopes);assert.deepEqual(restored.inventory.distribution,base.inventory.distribution);
});
test('financial replay requires explicit dependency choice and keeps later December assignment',()=>{
 let s=run(base,assign(scope,'100',11),'nov');s=run(s,assign(f.type('ZAPATILLA'),'50'),'dec');
 reject(s,{kind:'restore-operation',operationId:'nov'},'restore-dependency');
 const restored=run(s,{kind:'restore-operation',operationId:'nov',replayDependents:true},'restore');
 assert.equal(flow(restored,scope,11).receipts,flow(base,scope,11).receipts);
 assert.equal(flow(restored,f.type('ZAPATILLA')).receipts,50);
});
test('restore month and restore all preserve independent other-month operations and original M2',()=>{
 let s=run(base,budget('700',11),'nov');s=run(s,assign(scope,'100'),'dec');
 const month=run(s,{kind:'restore-month',month:11},'restore-month');
 assert.equal(read(month,scope,11).budget.effective,read(base,scope,11).budget.effective);assert.equal(flow(month).receipts,100);
 const all=run(s,{kind:'restore-all'},'restore-all');
 assert.equal(all.inventory.receiptPlan,undefined);assert.equal(all.inventory.policy,'fixed-original-m2');
 assert.deepEqual(all.inventory.scopes,base.inventory.scopes);
});
test('commercial restore-cell never discards independent manual income',()=>{
 let s=run(base,f.action(scope,'100'),'sales');s=run(s,assign(),'income');
 const restored=run(s,{kind:'restore-cell',month:12,gender:'MUJER',type:'BOTIN'},'restore-sales');
 assert.equal(flow(restored).receipts,100);assert.equal(flow(restored).cost,flow(base).cost);
});
test('manual income effects leave observed cells, original anchors and cost/sales sources immutable',()=>{
 const frozen=JSON.stringify({original:base.originals,inventory:base.inventory.originals,source:base.inventory.source});
 const s=run(base,assign(),'income');
 assert.equal(JSON.stringify({original:s.originals,inventory:s.inventory.originals,source:s.inventory.source}),frozen);
 for(const sc of[scope,woman,f.general])for(const month of[1,6,9,10])for(const k of['opening','receipts','adjustments','cost','closing'])
  assert.equal(flow(s,sc,month)[k],flow(base,sc,month)[k]);
 assert.deepEqual(s.commerce,base.commerce);assert.deepEqual(s.businessDistribution,base.businessDistribution);
});
for(const sc of[f.type('GUILLERMINA'),f.type('SLIP ON')])for(const value of['0','100'])
test('commercial-only/pending trajectory cannot receive fabricated income '+JSON.stringify(sc)+' / '+value,()=>{
 reject(base,assign(sc,value),'receipt-trajectory');
});
for(const month of[1,9,10,13])for(const kind of['budget','assignment','protection'])
test('observed and unauthorized month stays protected '+month+' / '+kind,()=>{
 reject(base,kind==='budget'?budget('100',month):kind==='assignment'?assign(scope,'100',month):protect(scope,true,month),'historical');
});
for(const value of['-1','NaN','Infinity','','1.1234567891','9007199254740992'])
test('invalid receipt value '+JSON.stringify(value)+' never creates a partial candidate',()=>{
 reject(base,assign(scope,value),'receipt-amount');reject(base,budget(value),'receipt-amount');
});
test('additional semantics, omitted policy and unknown scope are explicitly rejected',()=>{
 reject(base,{...assign(),semantics:'additional'},'receipt-semantics');
 reject(base,{...assign(),policy:undefined},'receipt-policy');reject(base,{...budget('100'),policy:undefined},'receipt-policy');
 reject(base,assign(f.type('UNKNOWN')),'receipt-scope');
 reject(base,{...assign(),scope:f.general},'receipt-scope');
});
test('protection requires an explicit manual assignment/objective and a boolean',()=>{
 reject(base,protect(),'receipt-protection');reject(base,{...protect(f.general),value:'true'},'receipt-protection');
});
test('wrong identity, revision token or stale version preserves exact prior object',()=>{
 for(const overrides of[{scenarioKey:'other revision'},{expectedVersion:42}]){
  const r=applyPlanningScenario(base,{id:'invalid',scenarioKey:base.identity.key,expectedVersion:base.version,action:assign(),...overrides});
  assert.equal(r.ok,false);assert.equal(r.scenario,base);
 }
});
test('operation retry is idempotent and deterministic; ID reuse with another quantity is rejected',()=>{
 const command={id:'once',scenarioKey:base.identity.key,expectedVersion:0,action:assign()};
 const a=applyPlanningScenario(base,command),b=applyPlanningScenario(base,command);
 assert.equal(a.ok,true);assert.deepEqual(a,b);
 assert.equal(applyPlanningScenario(a.scenario,command).scenario,a.scenario);
 const conflict=applyPlanningScenario(a.scenario,{...command,action:assign(scope,'25')});
 assert.equal(conflict.ok,false);assert.equal(conflict.scenario,a.scenario);
});
test('H1 is exact; H2/year income accumulations use existing flow rules',()=>{
 const s=run(base,assign(),'income');
 for(const sc of[scope,woman,f.general]){
  assert.deepEqual(R(s,sc,{kind:'period',period:1}).flow.fields,R(base,sc,{kind:'period',period:1}).flow.fields);
  for(const period of[2,'year']){
   const original=R(base,sc,{kind:'period',period}).flow.fields.receipts;
   const current=R(s,sc,{kind:'period',period}).flow.fields.receipts;
   if(original.value!==null)near(current.value-original.value,sc.kind==='general'?0:100);
  }
 }
});

test('captured commercial stress plus zero budget exposes unmet minimum and invalid closing without clamp',()=>{
 // The existing future-coverage engine can preassign October funds; exceed that support deliberately.
 const commercial=run(base,f.action(scope,'4000',11),'stress'),s=run(commercial,budget('0',11),'zero');
 const month=s.inventory.distribution.months.find(m=>m.month===11);
 assert.ok(q(month.shortfall,9)>0n);
 assert.ok(month.rows.some(r=>r.candidateClosing!==null&&q(r.candidateClosing,9)<0n&&r.closing===null));
 conserves(s);
});
test('restoring a future commercial cost requires explicit replay of an earlier-month financial operation',()=>{
 const commercial=run(base,f.action(scope,'100'),'dec-cost'),s=run(commercial,assign(scope,'100',11),'nov-income');
 reject(s,{kind:'restore-operation',operationId:'dec-cost'},'restore-dependency');
 const restored=run(s,{kind:'restore-operation',operationId:'dec-cost',replayDependents:true},'restore');
 assert.equal(flow(restored,scope,11).receipts,100);assert.equal(flow(restored).cost,flow(base).cost);
});
test('restoring a funding budget rejects an incompatible remaining assignment atomically',()=>{
 const funded=run(base,budget('700'),'funding'),s=run(funded,assign(scope,'600'),'assignment');
 reject(s,{kind:'restore-operation',operationId:'funding',replayDependents:true},'receipt-budget-conflict');
});
