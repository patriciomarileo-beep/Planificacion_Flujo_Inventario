import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {evaluateFutureInventory: evaluate,FUTURE_INVENTORY_POLICY:policy}=await import('./future-inventory-target.ts');
const make=(stock='50',values=['40','30','20'],targetDays=30)=>({groupId:'GT',close:{year:2026,month:9},stock,stockState:'compatible',stockProvenance:'Existing simulation',costRevision:'r1',compatible:true,targetDays,horizonEnd:{year:2026,month:12},costs:values.map((value,i)=>({groupId:'GT',year:2026,month:10+i,value,evidence:'projected',revision:'r1',provenance:'Future monthly estimate'}))});
function freeze(x){if(x&&typeof x==='object'){Object.freeze(x);Object.values(x).forEach(freeze);}return x;}
for(const [days,want] of [[30,40],[60,70],[90,90],[75,80]])test('target '+days+' days uses only subsequent costs and proportional last month',()=>{
 const r=evaluate(make('50',undefined,days));assert.equal(r.target.inventory.value,want);assert.equal(r.target.otb.value,want-50);assert.equal(r.target.additional.value,Math.max(0,want-50));
});
for(const [stock,want] of [['20',15],['50',40],['80',75]])test('coverage '+want+' days consumes progressive month costs',()=>{
 const r=evaluate(make(stock));assert.equal(r.coverage.state,'exact');assert.equal(r.coverage.days,want);
});
test('current month is not consumed a second time',()=>{const x=make();x.costs.push({...x.costs[0],month:9,value:'999'});assert.deepEqual(evaluate(x),evaluate(make()));});
test('certified zero cost advances thirty days without consuming stock or dividing by zero',()=>{
 const x=make('10',['0','30','20'],60);x.costs[0].evidence='certified-zero';x.costs[0].zeroCertificate='audited-exact-source-zero';const r=evaluate(x);assert.equal(r.coverage.days,40);assert.equal(r.target.inventory.value,30);
});
test('a projected zero without explicit certification remains unknown, not free demand',()=>{const r=evaluate(make('10',['0','30']));assert.equal(r.coverage.state,'insufficient-data');assert.equal(r.target.inventory,null);});
test('zero certification cannot contradict positive value',()=>{const x=make();x.costs[0].evidence='certified-zero';x.costs[0].zeroCertificate='proof';assert.equal(evaluate(x).target.state,'insufficient-data');});
test('unknown cost is not zero; target may be valid before a later coverage gap',()=>{const x=make('100');x.costs[1].value=null;const r=evaluate(x);assert.equal(r.target.inventory.value,40);assert.equal(r.coverage.state,'insufficient-data');assert.equal(r.coverage.days,null);assert.equal(r.coverage.demonstratedDays,30);});
test('zero stock and positive future cost has exact zero days and positive additional need',()=>{const r=evaluate(make('0'));assert.equal(r.coverage.days,0);assert.equal(r.coverage.state,'exact');assert.equal(r.target.additional.value,40);});
test('negative stock reports inconsistency without clamping or generating receipts',()=>{const r=evaluate(make('-1'));assert.equal(r.coverage.state,'invalid-stock');assert.equal(r.stock,'-1');assert.equal(r.target.otb,null);});
for(const stock of ['90','100'])test('stock '+stock+' covering the whole available horizon is a lower bound',()=>{const r=evaluate(make(stock));assert.equal(r.coverage.state,'at-least');assert.equal(r.coverage.days,90);});
test('insufficient 90-day horizon at October close does not invent January',()=>{const x=make('80',undefined,90);x.close.month=10;const r=evaluate(x);assert.equal(r.coverage.days,60);assert.equal(r.target.state,'insufficient-horizon');assert.equal(r.target.inventory,null);});
test('December cannot use input data for January 2027 beyond the explicit horizon',()=>{const x=make();x.close.month=12;x.costs.push({...x.costs[0],year:2027,month:1,value:'30'});const r=evaluate(x);assert.equal(r.coverage.state,'insufficient-horizon');assert.equal(r.target.state,'insufficient-horizon');assert.equal(r.target.otb,null);});
test('signed OTB, excess and zero additional preserve negative difference',()=>{const r=evaluate(make('100'));assert.equal(r.target.otb.value,-60);assert.equal(r.target.excess.value,60);assert.equal(r.target.additional.value,0);});
test('positive OTB and additional need do not change the existing stock',()=>{const x=make('20'),copy=JSON.stringify(x),r=evaluate(freeze(x));assert.equal(r.target.additional.value,20);assert.equal(r.stock,'20');assert.equal(JSON.stringify(x),copy);});
test('a fifteen-day fraction retains sub-quantum precision without rounding money',()=>{const r=evaluate(make('0',['0.000000001'],15));assert.equal(r.target.inventory.value,0.0000000005);assert.equal(r.target.inventory.numerator,'15');assert.equal(r.target.inventory.denominator,'30000000000');});
test('decimal sums remain exact rational values instead of premature rounding',()=>{const r=evaluate(make('0.1',['0.1','0.2','0.3'],75));assert.equal(r.target.inventory.value,0.45);assert.equal(r.target.otb.value,0.35);});
for(const [name,change] of [['missing month',x=>x.costs.splice(0,1)],['duplicate month',x=>x.costs.push({...x.costs[0]})],['wrong group',x=>x.costs[0].groupId='OTHER'],['wrong revision',x=>x.costs[0].revision='FOREIGN'],['source error',x=>x.costs[0].evidence='source-error'],['negative cost',x=>x.costs[0].value='-2'],['invalid cost',x=>x.costs[0].value='oops']])test(name+' prevents fictitious coverage or target',()=>{const x=make();change(x);const r=evaluate(x);assert.equal(r.coverage.state,'insufficient-data');assert.equal(r.target.inventory,null);});
for(const stock of [null,'bad'])test('unknown stock '+stock+' is not evaluated',()=>{assert.equal(evaluate(make(stock)).target.state,'not-evaluable');});
test('unknown prior financial trajectory blocks calculation even with a numeric stock',()=>{const x=make();x.stockState='unknown';assert.equal(evaluate(x).target.inventory,null);});
test('technical reference and sensitivity days are centralized and frozen',()=>{assert.equal(policy.referenceDays,30);assert.equal(policy.daysPerMonth,30);assert.deepEqual(policy.sensitivities,[30,60,90]);assert.ok(Object.isFrozen(policy));});
