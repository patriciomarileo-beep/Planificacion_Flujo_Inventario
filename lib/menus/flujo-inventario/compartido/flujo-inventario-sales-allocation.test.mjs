import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustSalesBusinessBreakdown } from './flujo-inventario-sales.ts';

const detail=(name,october,november=10)=>({businessDetail:name,months:{
  '2026-10':{value:october,origin:'Toolbox octubre'},'2026-11':{value:november,origin:'Toolbox noviembre'},
}});
const values=(rows,key='2026-10')=>rows.map(row=>row.months[key].value);
const cents=amounts=>amounts.reduce((sum,value)=>sum+Math.round(value*100),0);

test('edited totals scale every business using original monthly weights, reconcile cents and leave other months unchanged',()=>{
  const source=[detail('TIENDA',60),detail('ONLINE',30),detail(null,10)];
  const before=structuredClone(source);
  const result=adjustSalesBusinessBreakdown(source,{'2026-10':123.45});
  assert.deepEqual(values(result),[74.07,37.04,12.34]);
  assert.equal(cents(values(result)),12345);
  assert.deepEqual(values(result,'2026-11'),values(source,'2026-11'));
  assert.ok(result.every(row=>row.months['2026-10'].origin.includes('Distribución proporcional')));
  assert.deepEqual(source,before);
});

test('repeated edits always use original weights and restoring edits recovers full source precision',()=>{
  const source=[detail('A',689.1017638867119),detail('B',525.497500724895),detail('C',207.72898377290701),detail('D',363.750522615255)];
  const before=structuredClone(source);
  for(const total of [2000,100.01,5000.73,0,1786.08,0.01,9999.99]){
    const result=adjustSalesBusinessBreakdown(source,{'2026-10':total});
    assert.equal(cents(values(result)),Math.round(total*100));
  }
  const same=adjustSalesBusinessBreakdown(source,{});
  assert.equal(same,source);
  assert.deepEqual(source,before);
  const first=adjustSalesBusinessBreakdown(source,{'2026-10':2000});
  assert.deepEqual(values(first),values(adjustSalesBusinessBreakdown(source,{'2026-10':2000})));
});

test('zero or unavailable bases split equally among existing businesses with deterministic cent residuals',()=>{
  for(const source of [[detail('A',0),detail('B',0),detail('C',0)], [detail('A',null),detail('B',10),detail('C',20)]]){
    const result=adjustSalesBusinessBreakdown(source,{'2026-10':100});
    assert.deepEqual(values(result),[33.34,33.33,33.33]);
    assert.equal(cents(values(result)),10000);
    assert.ok(result.every(row=>row.months['2026-10'].origin.includes('partes iguales')));
  }
  assert.deepEqual(adjustSalesBusinessBreakdown([],{'2026-10':100}),[]);
});

test('signed contributions remain signed, invalid edits stay pending, and multiple month edits reconcile independently',()=>{
  const source=[detail('VENTAS',120,75),detail('DEVOLUCIONES',-20,25)];
  const result=adjustSalesBusinessBreakdown(source,{'2026-10':200,'2026-11':50});
  assert.deepEqual(values(result),[240,-40]);
  assert.deepEqual(values(result,'2026-11'),[37.5,12.5]);
  for(const total of [null,NaN,Infinity,-1,1e20]){
    assert.ok(values(adjustSalesBusinessBreakdown(source,{'2026-10':total})).every(value=>value===null));
  }
});
