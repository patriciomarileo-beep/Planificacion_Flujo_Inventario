import test from'node:test';import assert from'node:assert/strict';
import * as t from'./planning-scenario-cost.fixtures.mjs';
const{f,run,reject,point,cost,businessCost,sales,margin,same,near,cell,brick,protect,protectSlip}=t;
const{original:base}=await t.captured(),scope=f.type('BOTIN'),woman=f.gender('MUJER'),general=f.general;
const changed=run(base,cost(),'cost40');
test('captured Type cost preserves sales and consolidates only monetary cost deltas',()=>{
 same(changed.months,base.months);assert.equal(point(changed).costLedger,'40');
 const delta=40-point(base).cost;
 near(point(changed,woman).cost-point(base,woman).cost,delta);
 near(point(changed,general).cost-point(base,general).cost,delta);
 assert.equal(point(changed).sales,point(base).sales);assert.equal(point(changed).marginPercent,(1-40/point(base).sales)*100);
 for(const p of changed.commerce.months[11].groups)if(p.id!==JSON.stringify(['MUJER','BOTIN']))same(p,base.commerce.months[11].groups.find(b=>b.id===p.id));
});
for(const sc of[scope,woman,general])test('total cost supported at '+sc.kind,()=>{
 const target=String(Number(point(base,sc).costLedger)+5),s=run(base,cost(sc,target));
 assert.equal(point(s,sc).costLedger,target);same(s.months,base.months);
});
for(const sc of[scope,woman,general])test('business cost supported at '+sc.kind,()=>{
 const original=cell(base,sc),target=original.cost+5,s=run(base,businessCost(base,sc,String(target)));
 near(cell(s,sc).cost,target);
 for(const own of s.businessDistribution.scopes){
 const old=base.businessDistribution.scopes.find(o=>o.id===own.id);
 for(const l of own.lines)if(l.projectionBusiness!==brick(base).projectionBusiness)
 assert.equal(l.months[11].value.cost,old.lines.find(b=>b.id===l.id).months[11].value.cost);}
 same(s.months,base.months);
});
test('A sales then cost: new cost wins without changing effective sales or sale operation metadata',()=>{
 const a=run(base,sales(),'sale'),b=run(a,cost(scope,'50'),'cost');
 same(a.months,b.months);assert.equal(point(b).sales,point(a).sales);assert.equal(point(b).costLedger,'50');
});
test('B cost then sales: existing effective margins derive new costs and active manual cost markers clear',()=>{
 const a=run(base,businessCost(base),'cost'),before=cell(a),b=run(a,sales(),'sale');
 near(cell(b).cost,cell(b).sales*(1-before.margin/100));
 assert.equal(cell(b).costOperationId,undefined);assert.equal(point(b).salesLedger,'100');
});
test('C cost then margin: margin wins and cost markers clear',()=>{
 const s=run(changed,margin(),'margin');
 near(point(s).cost,point(s).sales*.4);
 for(const l of s.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines)
 assert.equal(l.months[11].value.costOperationId,undefined);
});
test('D margin then cost: explicit cost wins and margins are recalculated',()=>{
 const a=run(base,margin(),'margin'),b=run(a,cost(),'cost');
 assert.equal(point(b).costLedger,'40');assert.equal(point(b).manualMargin,false);
 assert.notEqual(point(b).marginPercent,60);same(a.months,b.months);
});
test('E Type cost then Gender cost reuses the same residual monetary operator',()=>{
 const s=run(changed,cost(woman,'310'),'woman');assert.equal(point(s,woman).costLedger,'310');same(s.months,base.months);
});
test('F general business cost then Type total cost preserves other Types',()=>{
 const a=run(base,businessCost(base,general,String(cell(base,general).cost+5)),'brick');
 const b=run(a,cost(scope,'40'),'type');
 assert.equal(point(b).costLedger,'40');
 for(const p of b.commerce.months[11].groups)if(p.id!==JSON.stringify(['MUJER','BOTIN']))same(p,a.commerce.months[11].groups.find(g=>g.id===p.id));
});
test('G restoring only an independent business cost retains another business edit',()=>{
 const other=base.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines.find(l=>l.label==='ECOMMERCE');
 const a=run(base,businessCost(base),'brick'),b=run(a,{kind:'set-business-cost',scope,month:12,businessId:other.id,value:'8'},'other');
 const restored=run(b,{kind:'restore-operation',operationId:'brick'},'restore');
 assert.equal(cell(restored).cost,cell(base).cost);
 assert.equal(restored.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines.find(l=>l.id===other.id).months[11].value.cost,8);
});
test('restoration with later dependent sale requires explicit replay and uses the prior margin basis',()=>{
 const s=run(changed,sales(),'sale');
 reject(s,{kind:'restore-operation',operationId:'cost40'},'restore-dependency');
 const restored=run(s,{kind:'restore-operation',operationId:'cost40',replayDependents:true},'restore');
 const expected=run(base,sales(),'sale');same(restored.commerce.months,expected.commerce.months);
});
test('zero total cost is a real manual zero; every unprotected compatible cell reaches zero',()=>{
 const s=run(base,cost(scope,'0'),'zero');assert.equal(point(s).cost,0);assert.equal(point(s).costLedger,'0');
 assert.equal(point(s).marginPercent,100);same(s.months,base.months);
 for(const l of s.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines){
 assert.equal(l.months[11].value.cost,0);assert.equal(l.months[11].value.costOperationId,'zero');}
});
test('zero business cost retains other costs exactly and gives margin 100 for positive sales',()=>{
 const s=run(base,businessCost(base,scope,'0'),'zero');assert.equal(cell(s).cost,0);assert.equal(cell(s).margin,100);
});
test('manual cost identical to current still records its responsible operation',()=>{
 const s=run(base,businessCost(base,scope,String(cell(base).cost)),'same');
 assert.equal(cell(s).cost,cell(base).cost);assert.equal(cell(s).costOperationId,'same');
});
test('an explicitly requested direct business loss is preserved, not clamped',()=>{
 const s=run(base,businessCost(base,scope,'60'),'loss');assert.equal(cell(s).cost,60);assert.ok(cell(s).margin<0);
 const next=run(s,sales(),'sale');assert.ok(cell(next).margin<0);assert.ok(cell(next).cost>cell(next).sales);
});
test('zero sale with a direct positive cost has no invented percentage',()=>{
 const zero=run(base,sales(scope,'0'),'zero'),s=run(zero,businessCost(zero,scope,'5'),'cost');
 assert.equal(cell(s).sales,0);assert.equal(cell(s).cost,5);assert.equal(cell(s).margin,null);
 reject(s,sales(),'zero-denominator');
});
test('cost protection rejects an incompatible direct business cost atomically',()=>{
 const s=protect(base,scope,'cost',12,brick(base).id);
 reject(s,businessCost(base),'commercial-protection-conflict');
});
test('margin protection rejects an incompatible business cost',()=>{
 const s=protect(base,scope,'margin',12,brick(base).id);
 reject(s,businessCost(base),'commercial-protection-conflict');
});
test('protected sales remain exact when costs change',()=>{
 const s=protect(base,scope,'sales'),after=run(s,cost());
 same(s.months,after.months);assert.equal(point(after).sales,point(base).sales);
});
test('Type cost protection is respected in a later Gender cost target',()=>{
 const a=protect(changed,scope,'cost'),b=run(a,cost(woman,'310'),'gender');
 assert.equal(point(b).costLedger,'40');assert.equal(point(b,woman).costLedger,'310');
});
test('zero target conflicting with protected positive costs is rejected without changing prior state',()=>{
 const a=protect(base,scope,'cost',12,brick(base).id);reject(a,cost(scope,'0'));
});
test('implicit specific margin protection is applied only when explicitly selected',()=>{
 const a=run(base,{kind:'set-business-margin',scope,month:12,businessId:brick(base).id,value:'65'},'margin');
 const locked=run(a,cost(scope,'40',12,'protect-specific-margins'),'cost');
 assert.equal(cell(locked).cost,cell(a).cost);
 const free=run(a,cost(scope,'40'),'cost');assert.notEqual(cell(free).cost,cell(a).cost);
});
test('unknown and pending GTs do not turn into zero when cost is requested',()=>{
 for(const name of['GUILLERMINA','UNKNOWN'])reject(base,cost(f.type(name),'0'));
 const s=run(base,cost(woman,'300'),'woman');
 assert.equal(point(s,f.type('GUILLERMINA')).cost,null);
});
test('a supplied cost policy is checked by financial publication',()=>{
 let s=f.op(t.draft(t.session(base)),cost(),'cost');
 const p=t.policies();p.margins.distribution=['protect-specific-margins'];
 t.prior.preserveResult(s,t.publication.publishPlanningScenarioDraft(s,t.request(s,'wrong-policy',p)),'operation-policy');
});
for(const value of['','-1','NaN','Infinity','1e3','9007199254740992'])
 test('invalid direct cost rejected: '+value,()=>reject(base,cost(scope,value)));
for(const month of[1,9,10,13])test('historical or unsupported cost period rejected: '+month,()=>reject(base,cost(scope,'40',month),'historical'));
test('aggregate cost requires its explicit existing monetary policy',()=>reject(base,{kind:'set-cost',scope,month:12,value:'40'},'cost-policy'));
test('higher business cost requires the explicit monetary policy',()=>reject(base,{kind:'set-business-cost',scope:general,month:12,businessId:brick(base,general).id,value:'600'},'cost-policy'));
test('Type book rejects more than nine manual decimals rather than silently rounding',()=>reject(base,cost(scope,'40.0000000001')));
test('cost restore all returns original commercial business and financial values',()=>{
 const restored=run(changed,{kind:'restore-all'},'restore');
 same(restored.commerce.months,base.commerce.months);same(restored.businessDistribution.scopes,base.businessDistribution.scopes);
 same(restored.indicators.points,base.indicators.points);
});
test('determinism and originals are preserved',()=>{
 same(run(base,cost(),'cost40'),changed);same(changed.originals,base.originals);
 same(changed.businessDistribution.originals,base.businessDistribution.originals);same(changed.inventory.source,base.inventory.source);
});

test('explicit aggregate cost may exceed sales without clamping the resulting commercial loss',()=>{
 const s=run(base,cost(scope,'80'),'explicit-loss');
 assert.equal(point(s).costLedger,'80');assert.ok(point(s).marginPercent<0);
 same(s.months,base.months);
});

test('restoring the cost assumption removes successive overrides but preserves an independent month',()=>{
 let s=run(base,cost(scope,'35'),'first');s=run(s,cost(scope,'40'),'second');s=run(s,cost(scope,'30',11),'nov');
 const restored=run(s,{kind:'restore-cost',scope,month:12},'restore');
 assert.equal(point(restored).costLedger,point(base).costLedger);assert.equal(point(restored,scope,11).costLedger,'30');
});
test('restoring a business cost assumption preserves independent other-business edits',()=>{
 const other=base.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines.find(l=>l.label==='ECOMMERCE');
 let s=run(base,businessCost(base,scope,'20'),'first');s=run(s,businessCost(s,scope,'21'),'second');
 s=run(s,{kind:'set-business-cost',scope,month:12,businessId:other.id,value:'8'},'other');
 const restored=run(s,{kind:'restore-cost',scope,month:12,businessId:brick(base).id},'restore');
 assert.equal(cell(restored).cost,cell(base).cost);
 assert.equal(restored.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines.find(l=>l.id===other.id).months[11].value.cost,8);
});
test('restoring the cost field after a dependent sale requires explicit replay',()=>{
 const s=run(changed,sales(),'sale');
 reject(s,{kind:'restore-cost',scope,month:12},'restore-dependency');
 const restored=run(s,{kind:'restore-cost',scope,month:12,replayDependents:true},'restore');
 near(point(restored).cost,point(run(base,sales(),'sale')).cost);
});
test('a cost-field reset cannot silently rebind an active protected cost',()=>{
 const s=protect(changed,scope,'cost');
 reject(s,{kind:'restore-cost',scope,month:12,replayDependents:true},'commercial-protection-conflict');
});

test('restoring one protected cost operation cannot silently capture a different protection target',()=>{
 const s=protect(changed,scope,'cost');
 reject(s,{kind:'restore-operation',operationId:'cost40',replayDependents:true},'commercial-protection-conflict');
});
test('restoring cost cannot change a protected receipt assignment derived from financial days',()=>{
 let s=run(changed,{kind:'set-receipts-from-financial-days',scope,month:12,value:'200',policy:'preserve-manual'},'df');
 s=run(s,{kind:'protect-receipts',scope,month:12,value:true},'protect-income');
 reject(s,{kind:'restore-cost',scope,month:12,replayDependents:true},'receipt-protection-conflict');
});
