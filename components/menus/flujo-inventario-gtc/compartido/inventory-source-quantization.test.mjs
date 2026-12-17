import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL&&existsSync(new URL(s+'.ts',c.parentURL)))return{url:new URL(s+'.ts',c.parentURL).href,shortCircuit:true};throw e;}}});
const { inventoryUnits, inventoryMoney, quantizeInventorySource } = await import('./inventory-distribution-money.ts');
const { sumInventorySourceQuantization:sum, sourceQuantizationDifference:delta, validateFinancialSourceQuantization:validate, quantizeObservedFinancialControl:control, SOURCE_SUM_QUANTIZATION:method } = await import('./inventory-source-quantization.ts');
const proof = values => [{month:1,collections:values.map((n,i)=>({collection:'source-'+i,opening:String(n),closing:String(n),receipts:String(n),adjustments:String(n),cost:String(n)}))}];
const input = values => ({amountDecimals:9,months:[{month:1,coverage:'complete',publishedOpening:sum(values,9).value,publishedClosing:sum(values,9).value,receipts:sum(values,9).value,adjustments:sum(values,9).value,financialCost:sum(values,9).value}]});
test('source-first ledger precision is exact and independent of aggregation order',()=>{
 for(const values of [[1.0000000004,2.0000000004],[0.0000000005,0.0000000005],[-1.0000000005,0.0000000005],[10,20,0],[1e-14,-1e-14,12.3333333335]]){
  const expected=inventoryMoney(values.reduce((n,v)=>n+inventoryUnits(quantizeInventorySource(v,9).value,9),0n),9);
  assert.equal(sum(values,9).value,expected);assert.deepEqual(sum(values,9),sum([...values].reverse(),9));
 }
});
test('a single source uses exactly the established quantizer for signed values and exponents',()=>{
 for(const decimals of [0,2,6,9])for(const value of [0,-0,1,1.2345678905,-1.2345678905,1e-24,-1e-24,123456789.12345]){
  const actual=sum([value],decimals),expected=quantizeInventorySource(value,decimals);
  assert.equal(actual.value,expected.value);assert.equal(actual.difference,expected.difference);assert.equal(actual.aggregateValue,expected.value);
 }
});
test('monthly and per-source boundaries keep their precision differences without distributing them',()=>{
 const values=[1.0000000004,2.0000000004],before=[...values],p=proof(values),i=input(values);
 const actual=control(i,p,1,'receipts',3.0000000008);
 assert.equal(actual.value,'3');assert.equal(actual.original,'3.0000000008');assert.equal(actual.difference,'-0.0000000008');assert.equal(actual.quantization,method);
 assert.deepEqual(values,before);assert.deepEqual(p,proof(values));validate(i,p);
});
test('the same boundary governs openings, closings, receipts, adjustments and costs in any month',()=>{
 const values=[0.0000000006,0.0000000006],i=input(values),p=proof(values);
 for(let month=1;month<=12;month++){
  i.months[0].month=p[0].month=month;
  for(const field of ['opening','closing','receipts','adjustments','cost'])assert.equal(control(i,p,month,field,0.0000000012).value,'0.000000002');
  validate(i,p);
 }
});
test('changed source amounts, missing periods, duplicate collections and altered monthly totals are rejected',()=>{
 const i=input([1,2]),p=proof([1,2]);validate(i,p);
 const changed=structuredClone(p);changed[0].collections[0].receipts='1.000000001';assert.throws(()=>validate(i,changed));
 assert.throws(()=>validate(i,[]));const dup=structuredClone(p);dup[0].collections[1].collection='source-0';assert.throws(()=>validate(i,dup));
 const monthly=structuredClone(i);monthly.months[0].receipts='3.000000001';assert.throws(()=>validate(monthly,p));
 assert.throws(()=>control(i,p,1,'receipts',3.000000001));
});
test('null source values stay pending and never become backed zeroes',()=>{
 const i=input([0]),p=proof([0]);i.months[0].receipts=null;p[0].collections[0].receipts=null;validate(i,p);
 assert.throws(()=>control(i,p,1,'receipts',0));const invalid=structuredClone(i);invalid.months[0].receipts='0';assert.throws(()=>validate(invalid,p));
});
test('older snapshots retain the scalar contract and all original safety limits',()=>{
 const i=input([1]);validate(i,undefined);assert.deepEqual(control(i,undefined,1,'receipts',1.1234567894),quantizeInventorySource(1.1234567894,9));
 for(const values of [[],[NaN],[Infinity],[Number.MAX_SAFE_INTEGER+1]])assert.throws(()=>sum(values,9));
 assert.throws(()=>sum([1],10));assert.throws(()=>inventoryUnits('0.0000000001',9));
});
test('source differences use exact decimal arithmetic with no tolerance',()=>{
 assert.equal(delta('573.885594983','573.8855949821'),'0.0000000009');assert.equal(delta('1','1.0000000000000001'),'-0.0000000000000001');
 assert.equal(delta('-1','-1.0000000005'),'0.0000000005');assert.equal(delta('0','1e-25'),'-0.0000000000000000000000001');
});
