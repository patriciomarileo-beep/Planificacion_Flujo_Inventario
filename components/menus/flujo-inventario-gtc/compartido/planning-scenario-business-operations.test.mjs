import test from 'node:test';
import assert from 'node:assert/strict';
import {capturedBusiness, syntheticBusiness, shiftBusiness, commerce, f, selected, allChecks} from './planning-scenario-business.fixtures.mjs';
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {quantizeInventorySource}=await import('./inventory-distribution-money.ts');
const {freezeScenario}=await import('./planning-scenario-model.ts');
const {original:base}=await capturedBusiness();
const point=commerce.point,run=commerce.run,scope=f.type('BOTIN');
const get=(s,sc=scope,month=12,name='BRICK & LIFE')=>selected(s,sc,month).businesses.find(b=>b.projectionBusiness===name);
const sale=(s,sc=scope,value='57.04904088246482',month=12,policy,business='BRICK & LIFE')=>({
 kind:'set-business-sales',scope:sc,month,businessId:get(s,sc,month,business).id,value,policy});
const margin=(s,sc=scope,value='60',month=12,marginPolicy,business='BRICK & LIFE')=>({
 kind:'set-business-margin',scope:sc,month,businessId:get(s,sc,month,business).id,value,marginPolicy});
const protect=(s,sc,field,value=true,business)=>({kind:'protect-commercial',scope:sc,month:12,field,value,
 ...(business?{businessId:get(s,sc,12,business).id}:{})});
const rejected=(s,action,code)=>{const r=applyPlanningScenario(s,{id:'reject-'+s.version,scenarioKey:s.identity.key,expectedVersion:s.version,action});
 assert.equal(r.ok,false);assert.equal(r.scenario,s);if(code)assert.equal(r.code,code,r.reason);return r;};
const near=(a,b,tol=1e-9)=>assert.ok(a!==null&&b!==null&&Math.abs(a-b)<=tol,a+' vs '+b);
const mapped=(s,sc=scope,month=12)=>selected(s,sc,month).businesses.filter(b=>b.projectionMapped);
const rowSum=(s,sc,field,month=12)=>mapped(s,sc,month).reduce((n,b)=>n+b.effective[field],0);
const q=v=>quantizeInventorySource(v,9).value;

test('captured exact cell reference: sales/cost precision, independent other Businesses and deltas to three levels',()=>{
 const s=run(base,sale(base), 'brick10'),b=get(base),a=get(s);
 assert.equal(a.effective.sales,57.04904088246482);assert.equal(a.effective.cost,23.5178165334602);
 assert.equal(point(s,scope).sales,84.86666799);assert.equal(point(s,scope).cost,37.685657140966974);
 assert.equal(point(s,scope).costLedger,'37.685657141');
 assert.equal(point(s,scope).costBoundary.original,'37.685657140966974');
 for(const sc of[f.gender('MUJER'),f.general]){
  near(point(s,sc).sales-point(base,sc).sales,10);
  near(point(s,sc).cost-point(base,sc).cost,a.effective.cost-b.effective.cost);
 }
 for(const other of mapped(base).filter(x=>x.id!==b.id))assert.deepEqual(get(s,scope,12,other.projectionBusiness).effective,other.effective);
 assert.deepEqual(selected(s,f.gender('HOMBRE')).businesses,selected(base,f.gender('HOMBRE')).businesses);
 allChecks(s);
});
for(const month of[11,12])for(const sc of[f.general,f.gender('MUJER'),scope])
test('captured business sale at '+sc.kind+' / '+month+' preserves other columns and reconciles',()=>{
 const target=get(base,sc,month).effective.sales+10,s=run(base,sale(base,sc,String(target),month,sc.kind==='type'?undefined:'effective-shares'));
 near(get(s,sc,month).effective.sales,target);allChecks(s,month);
 for(const old of mapped(base,sc,month).filter(b=>b.projectionBusiness!=='BRICK & LIFE'))
  assert.deepEqual(get(s,sc,month,old.projectionBusiness).effective,old.effective);
 near(rowSum(s,sc,'sales',month),point(s,sc,month).sales);
 near(rowSum(s,sc,'cost',month),point(s,sc,month).cost);
});
for(const month of[11,12])for(const sc of[f.general,f.gender('MUJER')])for(const policy of['sales-weighted-cost-change','protect-specific-margins'])
test('captured aggregate monetary margin '+sc.kind+' / '+month+' / '+policy,()=>{
 const before=point(base,sc,month),target=before.marginPercent+5;
 const s=run(base,{kind:'set-margin',scope:sc,month,value:String(target),marginPolicy:policy});
 assert.equal(point(s,sc,month).costLedger,q(before.sales*(1-target/100)));
 near(point(s,sc,month).marginPercent,target);allChecks(s,month);
 for(const old of mapped(base,sc,month))assert.equal(get(s,sc,month,old.projectionBusiness).effective.sales,old.effective.sales);
 for(const gt of s.commerce.months.find(m=>m.month===month).groups)
  assert.equal(gt.salesLedger,base.commerce.months.find(m=>m.month===month).groups.find(p=>p.id===gt.id).salesLedger);
});
for(const month of[11,12])for(const sc of[f.general,f.gender('MUJER'),scope])
test('captured business monetary margin '+sc.kind+' / '+month,()=>{
 const b=get(base,sc,month),target=b.effective.margin+2;
 const s=run(base,margin(base,sc,String(target),month,sc.kind==='type'?undefined:'sales-weighted-cost-change'));
 near(get(s,sc,month).effective.margin,target,1e-7);allChecks(s,month);
 for(const old of mapped(base,sc,month))assert.equal(get(s,sc,month,old.projectionBusiness).effective.sales,old.effective.sales);
});
test('new operation preserves full source originals and no-op base remains lossless',()=>{
 const original=JSON.stringify(base.originals),matrix=JSON.stringify(base.businessDistribution.originalMatrix);
 const s=run(base,sale(base));
 assert.equal(JSON.stringify(s.originals),original);assert.equal(JSON.stringify(s.businessDistribution.originalMatrix),matrix);
 assert.ok(Object.isFrozen(base));assert.equal(base.version,0);
 assert.deepEqual(selected(base,scope,9),selected(base,scope,9));
 assert.equal(get(s).originalName,'BRICK & MORTAR');assert.equal(get(s).label,'BRICK & LIFE');
});
for(const policy of['original-shares','effective-shares','protect-specific'])
test('crossed cell sale then Type sale requires and respects '+policy,()=>{
 const first=run(base,sale(base),'first'),s=run(first,f.action(scope,'100',12,policy),'second');
 assert.equal(point(s,scope).salesLedger,'100');allChecks(s);
 if(policy==='original-shares')near(get(s).effective.sales,100*get(base).originalShares.sales,2e-9);
 else near(get(s).effective.sales,get(first).effective.sales*100/point(first,scope).sales,2e-9);
});
test('Type edit after cell cannot silently select a redistribution policy',()=>{
 const s=run(base,sale(base));rejected(s,f.action(scope,'100'),'policy');
});
test('protected cross survives Type residual distribution; original/effective policies cannot bypass a lock',()=>{
 let s=run(base,sale(base),'cell');s=run(s,protect(s,scope,'sales',true,'BRICK & LIFE'),'lock');
 const target=get(s).effective.sales;
 rejected(s,f.action(scope,'100',12,'original-shares'),'protected-policy');
 rejected(s,f.action(scope,'100',12,'effective-shares'),'protected-policy');
 const next=run(s,f.action(scope,'100',12,'protect-specific'),'row');
 assert.equal(get(next).effective.sales,target);assert.equal(point(next,scope).salesLedger,'100');
});
test('protected Type is not protection of MUJER; residual MUJER edit changes only its free Types',()=>{
 let s=run(base,f.action(scope,'100'),'type');s=run(s,protect(s,scope,'sales'),'lock');
 const next=run(s,f.action(f.gender('MUJER'),'800',12,'protect-specific'),'gender');
 assert.equal(point(next,scope).salesLedger,'100');assert.equal(point(next,f.gender('MUJER')).salesLedger,'800');
});
test('protected gender subtotal rejects a conflicting Type edit, preserving exact scenario reference',()=>{
 let s=run(base,protect(base,f.gender('MUJER'),'sales'),'lock');
 rejected(s,f.action(scope,'100',12,'effective-shares'),'protected-policy');
});
test('protected Business column remains unchanged under residual row edits',()=>{
 let s=run(base,sale(base),'cell');s=run(s,protect(s,f.general,'sales',true,'BRICK & LIFE'),'lock-column');
 const original=get(s,f.general).effective.sales;
 const next=run(s,f.action(scope,'100',12,'protect-specific'),'row');
 assert.equal(get(next,f.general).effective.sales,original);assert.equal(point(next,scope).salesLedger,'100');
});
test('sales protection does not imply margin protection',()=>{
 let s=run(base,protect(base,scope,'sales',true,'BRICK & LIFE'),'lock-sales');
 const saleBefore=get(s).effective.sales;s=run(s,margin(s,scope,'65'),'margin');
 assert.equal(get(s).effective.sales,saleBefore);near(get(s).effective.margin,65);
});
test('explicit margin protection holds during aggregate monetary adjustment',()=>{
 let s=run(base,margin(base,scope,'60'),'cell-margin');
 s=run(s,protect(s,scope,'margin',true,'BRICK & LIFE'),'lock-margin');
 const old=get(s).effective.cost,target=point(s,f.gender('MUJER')).marginPercent+2;
 const next=run(s,{kind:'set-margin',scope:f.gender('MUJER'),month:12,value:String(target),marginPolicy:'protect-specific-margins'},'aggregate');
 assert.equal(get(next).effective.cost,old);near(get(next).effective.margin,60);
});
test('manual margin is protected only by an explicitly selected protect-specific-margins policy',()=>{
 let s=run(base,margin(base,scope,'60'),'cell-margin');
 const next=run(s,{kind:'set-margin',scope:f.gender('MUJER'),month:12,value:'60',marginPolicy:'protect-specific-margins'},'aggregate');
 assert.equal(get(next).effective.cost,get(s).effective.cost);
});
test('protected cost and margin objectives can coexist; conflicting direct cost implication is rejected atomically',()=>{
 let s=run(base,protect(base,scope,'cost',true,'BRICK & LIFE'),'lock-cost');
 s=run(s,protect(s,scope,'margin',true,'BRICK & LIFE'),'lock-margin');
 rejected(s,sale(s),'commercial-protection-conflict');
});
test('protected total below its fixed amounts cannot publish a partial distribution',()=>{
 let s=run(base,sale(base),'cell');s=run(s,protect(s,scope,'sales',true,'BRICK & LIFE'),'lock');
 rejected(s,f.action(scope,'1',12,'protect-specific'),'protected-target');
});
test('independent business operations can restore one without replay or loss of the other',()=>{
 let s=run(base,sale(base),'brick');
 const e=get(s,scope,12,'ECOMMERCE');s=run(s,sale(s,scope,String(e.effective.sales+5),12,undefined,'ECOMMERCE'),'ecommerce');
 const next=run(s,{kind:'restore-operation',operationId:'brick'},'restore');
 assert.equal(get(next).effective.sales,get(base).effective.sales);
 assert.deepEqual(get(next,scope,12,'ECOMMERCE').effective,get(s,scope,12,'ECOMMERCE').effective);allChecks(next);
});
test('dependent row target requires explicit replay when restoring a prior cell operation',()=>{
 const a=run(base,sale(base),'cell'),b=run(a,f.action(scope,'100',12,'effective-shares'),'row');
 rejected(b,{kind:'restore-operation',operationId:'cell'},'restore-dependency');
 const s=run(b,{kind:'restore-operation',operationId:'cell',replayDependents:true},'restore');
 assert.equal(point(s,scope).salesLedger,'100');allChecks(s);
});
test('restore cell resets its matrix and commercial result without clearing independent Types',()=>{
 const a=run(base,sale(base),'cell'),b=run(a,sale(a,f.type('ZAPATILLA'),String(get(a,f.type('ZAPATILLA')).effective.sales+5)),'other');
 const s=run(b,{kind:'restore-cell',gender:'MUJER',type:'BOTIN',month:12},'restore-cell');
 assert.deepEqual(get(s).effective,get(base).effective);
 assert.deepEqual(get(s,f.type('ZAPATILLA')).effective,get(b,f.type('ZAPATILLA')).effective);
});
test('restore-month and restore-all preserve unmodified periods and originals',()=>{
 let s=run(base,sale(base),'dec');s=run(s,sale(s,scope,String(get(s,scope,11).effective.sales+5),11),'nov');
 const restored=run(s,{kind:'restore-month',month:12},'restore-dec');
 assert.deepEqual(get(restored).effective,get(base).effective);assert.deepEqual(get(restored,scope,11).effective,get(s,scope,11).effective);
 const all=run(s,{kind:'restore-all'},'all');
 assert.deepEqual(all.commerce.months,base.commerce.months);assert.deepEqual(all.businessDistribution.scopes,base.businessDistribution.scopes);
});
for(const value of['0','100'])
test('explicit business margin '+value+' conserves sale and calculates cost',()=>{
 const s=run(base,margin(base,scope,value));
 assert.equal(get(s).effective.sales,get(base).effective.sales);
 near(get(s).effective.cost,get(s).effective.sales*(1-Number(value)/100));near(get(s).effective.margin,Number(value));
});
test('confirmed zero business sale retains compatible margin basis and can later be reopened',()=>{
 const zero=run(base,sale(base,scope,'0'),'zero');
 assert.equal(get(zero).effective.sales,0);assert.equal(get(zero).effective.cost,0);assert.equal(get(zero).effective.margin,null);
 const next=run(zero,sale(zero,scope,'10'),'ten');
 near(get(next).effective.cost,10*(1-get(base).effective.margin/100));
});
test('negative backed commercial margin is preserved on a sale edit without changing its sign',()=>{
 const sc=f.type('ZAPATO','HOMBRE'),b=get(base,sc,11);
 assert.ok(b.effective.margin<0);
 const s=run(base,sale(base,sc,String(b.effective.sales+1),11));
 near(get(s,sc,11).effective.margin,b.effective.margin);
});
for(const value of['-1','101','NaN','Infinity',''])
test('invalid manual margin '+JSON.stringify(value)+' is rejected without mutation',()=>{
 rejected(base,margin(base,scope,value),'manual-margin-policy');
});
for(const value of['-1','NaN','Infinity',''])
test('invalid business sale '+JSON.stringify(value)+' is rejected without mutation',()=>{
 rejected(base,sale(base,scope,value),'amount');
});
test('historical months and October remain protected for business operations',()=>{
 for(const month of[1,9,10])rejected(base,sale(base,scope,'10',month),'historical');
});
test('business identifier uses original ID, never canonical visible label',()=>{
 rejected(base,{...sale(base),businessId:JSON.stringify('BRICK & LIFE')},'business-identity');
 rejected(base,{...sale(base),businessId:'BRICK & MORTAR'},'business-identity');
});
test('synthetic ambiguous Business correspondence is rejected without merging records',()=>{
 const copy=structuredClone(base);copy.businessDistribution.scopes.find(s=>s.id===point(base,scope).id).lines.find(l=>l.id===get(base).id).warning='synthetic ambiguous';
 rejected(freezeScenario(copy),sale(base),'business-identity');
});
test('GUILLERMINA remains pending; SLIP ON retains independent commercial availability',()=>{
 rejected(base,sale(base,f.type('GUILLERMINA'),'10'),'commercial-input-pending');
 const sc=f.type('SLIP ON'),b=get(base,sc);
 assert.notEqual(b.effective.sales,null);
 const next=run(base,sale(base,sc,String(b.effective.sales+0.01)));
 assert.equal(get(next,f.type('GUILLERMINA')).effective.sales,null);
});
test('aggregate zero denominator and signed/unbacked objectives are rejected',()=>{
 const zero=run(base,sale(base,scope,'0'),'zero');
 rejected(zero,margin(zero,scope,'-20'),'manual-margin-policy');
 rejected(base,{kind:'set-margin',scope:f.general,month:12,value:'0',marginPolicy:'sales-weighted-cost-change'},'signed-margin-policy');
});
test('missing policy is rejected for aggregated sales and margins',()=>{
 rejected(base,sale(base,f.general,'1300'),'policy');
 rejected(base,margin(base,f.general,'60'),'aggregate-margin-policy');
 rejected(base,{kind:'set-margin',scope:f.gender('MUJER'),month:12,value:'60'},'aggregate-margin-policy');
});
test('wrong source identity and stale version cannot apply a Business operation',()=>{
 const action=sale(base);
 for(const changes of[{scenarioKey:'other revision'},{expectedVersion:42}]){
  const r=applyPlanningScenario(base,{id:'conflict',scenarioKey:base.identity.key,expectedVersion:base.version,action,...changes});
  assert.equal(r.ok,false);assert.equal(r.scenario,base);
 }
});
test('identical retry is idempotent and deterministic; reused identity with new content is rejected',()=>{
 const command={id:'once',scenarioKey:base.identity.key,expectedVersion:0,action:sale(base)};
 const first=applyPlanningScenario(base,command),again=applyPlanningScenario(first.scenario,command),fresh=applyPlanningScenario(base,command);
 assert.equal(first.ok,true);assert.equal(again.scenario,first.scenario);assert.deepEqual(fresh,first);
 const conflict=applyPlanningScenario(first.scenario,{...command,action:sale(base,scope,'80')});
 assert.equal(conflict.ok,false);assert.equal(conflict.scenario,first.scenario);
});
test('crossed Type, general Business, Gender and Type operations use one matrix and one history',()=>{
 let s=run(base,f.action(scope,'100'),'one');
 s=run(s,sale(s,f.general,String(get(s,f.general).effective.sales+10),12,'effective-shares'),'two');
 s=run(s,f.action(f.gender('MUJER'),'800',12,'effective-shares'),'three');
 s=run(s,f.action(scope,'120',12,'effective-shares'),'four');
 assert.equal(point(s,scope).salesLedger,'120');assert.equal(s.operations.filter(o=>o.active).length,4);
 assert.equal(s.businessDistribution.manualMonths.length,1);allChecks(s);
});
test('aggregate reference simulator still rejects scaling with backed negative margins',()=>{
 for(const [sc,month]of[[f.general,11],[f.general,12],[f.gender('MUJER'),12]]){
  const p=point(base,sc,month),scaled=commerce.simulations.simulateScenarioAggregateMargin(base,sc,month,p.marginPercent+5,'scale-margins');
  assert.equal(scaled.state,'pending');
  const next=run(base,{kind:'set-margin',scope:sc,month,value:String(p.marginPercent+5),marginPolicy:'sales-weighted-cost-change'});
  assert.equal(point(next,sc,month).costLedger,q(p.sales*(1-(p.marginPercent+5)/100)));
 }
});
test('H1 and observed monthly Business cells remain lossless; H2/year use compatible monetary deltas',()=>{
 const s=run(base,sale(base));
 for(const sc of[scope,f.gender('MUJER'),f.general]){
  for(const period of[1,2,'year']){
   const read=t=>xPeriod(t,sc,period);
   if(period===1)assert.deepEqual(read(s).businesses,read(base).businesses);
   else for(const b of read(s).businesses){const old=read(base).businesses.find(p=>p.id===b.id);
    if(old.effective.cost===null)assert.equal(b.effective.cost,null);
    if(b.effective.margin!==null)near(b.effective.margin,(1-b.effective.cost/b.effective.sales)*100);
   }
  }
  for(const month of[1,9,10,11])assert.deepEqual(selected(s,sc,month).businesses,selected(base,sc,month).businesses);
 }
});
const {selectedScenarioBusinesses:xBusiness}=await import('./planning-scenario-business-periods.ts');
const xPeriod=(s,sc,period)=>xBusiness(s,sc,{kind:'period',period});

test('synthetic original zero-share Business never receives a uniform allocation',async()=>{
 const {original:s}=await syntheticBusiness(input=>{shiftBusiness(input,'sales');shiftBusiness(input,'cost');});
 const b=mapped(s).find(b=>b.effective.sales===0&&b.effective.cost===0);assert.ok(b);
 rejected(s,{kind:'set-business-sales',scope,month:12,businessId:b.id,value:'1'},'margin-basis-pending');
 const general=mapped(s,f.general).find(x=>x.projectionBusiness===b.projectionBusiness);
 rejected(s,{kind:'set-business-sales',scope:f.general,month:12,businessId:general.id,value:'10',policy:'original-shares'},'zero-denominator');
});
test('synthetic backed zero can take an explicit margin assumption and then a nonzero sale',async()=>{
 const {original:s}=await syntheticBusiness(input=>{shiftBusiness(input,'sales');shiftBusiness(input,'cost');});
 const b=mapped(s).find(b=>b.effective.sales===0&&b.effective.cost===0);
 const basis=run(s,{kind:'set-business-margin',scope,month:12,businessId:b.id,value:'60'},'basis');
 assert.equal(get(basis,scope,12,b.projectionBusiness).effective.margin,null);
 const next=run(basis,{kind:'set-business-sales',scope,month:12,businessId:b.id,value:'10'},'sale');
 assert.equal(get(next,scope,12,b.projectionBusiness).effective.cost,4);
});
test('synthetic negative costs or nonfinite cell values are rejected atomically',()=>{
 for(const cost of[-1,Number.POSITIVE_INFINITY]){
  const copy=structuredClone(base),line=copy.businessDistribution.scopes.find(s=>s.id===point(base,scope).id).lines.find(l=>l.id===get(base).id);
  line.months.find(p=>p.month===12).value.cost=cost;
  rejected(freezeScenario(copy),sale(base),'business-input-pending');
 }
});
test('a protected aggregate margin does not silently lock sales; uniform effective scaling preserves both ratios',()=>{
 let s=run(base,protect(base,scope,'margin'),'lock');
 const next=run(s,f.action(scope,'100',12,'effective-shares'),'sale');
 assert.equal(point(next,scope).salesLedger,'100');near(point(next,scope).marginPercent,point(s,scope).marginPercent);
});
test('explicit unlock allows a previously conflicting operation',()=>{
 let s=run(base,protect(base,scope,'sales',true,'BRICK & LIFE'),'lock');
 rejected(s,sale(s),'commercial-protection-conflict');
 s=run(s,protect(s,scope,'sales',false,'BRICK & LIFE'),'unlock');
 const next=run(s,sale(s),'edit');assert.equal(get(next).effective.sales,57.04904088246482);
});

test('restoring a Type after direct GT margin and Business edits clears its manual margin assumption',()=>{
 let s=run(base,commerce.margin(scope,'60'),'gt-margin');
 s=run(s,sale(s,scope,String(get(s).effective.sales+10)),'cell');
 const restored=run(s,{kind:'restore-cell',gender:'MUJER',type:'BOTIN',month:12},'restore');
 assert.deepEqual(point(restored,scope),point(base,scope));
 assert.equal(restored.months.find(m=>m.month===12).groups.find(p=>p.id===point(base,scope).id).modification,'restored');
});
test('zero Type target after a cell edit is explicit; reopening requires a backed original-share policy',()=>{
 const edited=run(base,sale(base),'cell');
 const zero=run(edited,f.action(scope,'0',12,'effective-shares'),'zero');
 assert.equal(point(zero,scope).salesLedger,'0');
 assert.equal(point(zero,scope).costLedger,'0');
 assert.equal(point(zero,scope).marginPercent,null);
 rejected(zero,f.action(scope,'100',12,'effective-shares'),'zero-denominator');
 const reopened=run(zero,f.action(scope,'100',12,'original-shares'),'reopen');
 assert.equal(point(reopened,scope).salesLedger,'100');allChecks(reopened);
});
