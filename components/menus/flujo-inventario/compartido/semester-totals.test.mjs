import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAnnual, calculateSemester, planningColumns } from './semester-totals.ts';
const points = values => values.map((value,index)=>({month:index+1,value}));
const twelve = (a,b) => points([...a,...b]);
test('columns insert H1 after June, H2 after December and annual total last',()=>{
  const cols=planningColumns(Array.from({length:12},(_,i)=>i+1));
  assert.equal(cols.length,15);
  assert.deepEqual(cols.map(c=>c.kind==='month'?c.month:c.kind==='year'?'year':'H'+c.semester),[1,2,3,4,5,6,'H1',7,8,9,10,11,12,'H2','year']);
});
test('monetary flows sum six months with original precision and allow signed adjustments',()=>{
  const values=twelve([1.123456,2.123456,3,4,-5,6],[10,20,30,40,50,60]);
  assert.equal(calculateSemester({rule:'sum',values},1).value,11.246912);
  assert.equal(calculateSemester({rule:'sum',values},2).value,210);
  assert.equal(calculateSemester({rule:'sum',values:points(Array(12).fill(0))},1).value,0);
});
test('stock totals take opening January/July and closing June/December without summing balances',()=>{
  const values=points(Array.from({length:12},(_,i)=>(i+1)*100));
  assert.equal(calculateSemester({rule:'opening',values},1).value,100);
  assert.equal(calculateSemester({rule:'opening',values},2).value,700);
  assert.equal(calculateSemester({rule:'closing',values},1).value,600);
  assert.equal(calculateSemester({rule:'closing',values},2).value,1200);
  assert.equal(calculateSemester({rule:'closing',values:values.filter(r=>r.month!==3)},1).value,600);
});
test('margin uses aggregated sales and cost, not an average of monthly percentages',()=>{
  const spec={rule:'margin',sales:twelve([100,300,0,0,0,0],Array(6).fill(0)),cost:twelve([40,210,0,0,0,0],Array(6).fill(0))};
  assert.equal(calculateSemester(spec,1).value,37.5);
  assert.notEqual(calculateSemester(spec,1).value,(60+30)/2);
  assert.equal(calculateSemester(spec,2).status,'not-calculable');
  assert.equal(calculateSemester({rule:'margin',sales:points(Array(6).fill(0)),cost:points(Array(6).fill(null))},1).status,'not-calculable');
});
test('variation uses the semester plan and reference totals, with zero-denominator protection',()=>{
  const spec={rule:'variation',sales:points([110,330,0,0,0,0,0,0,0,0,0,0]),reference:points([100,300,0,0,0,0,0,0,0,0,0,0])};
  assert.ok(Math.abs(calculateSemester(spec,1).value-10)<1e-10);
  assert.equal(calculateSemester(spec,2).value,0);
  assert.equal(calculateSemester(spec,2).status,'defaulted');
});
test('days show only the existing indicator at each semester close',()=>{
  const values=points([10,20,30,40,50,110.125,70,80,90,100,110,180.25]);
  assert.equal(calculateSemester({rule:'days',values},1).value,110.125);
  assert.equal(calculateSemester({rule:'days',values},2).value,180.25);
  assert.ok(calculateSemester({rule:'days',values},1).description.includes('Días al cierre del semestre'));
});
test('missing, repeated or invalid months stay partial; no missing value is treated as zero',()=>{
  for(const values of [points([1,2,null,4,5,6]),points([1,2,Infinity,4,5,6]),[...points([1,2,3,4,5,6]),{month:3,value:3}]]){
    const r=calculateSemester({rule:'sum',values},1);assert.equal(r.value,null);assert.equal(r.status,'partial');
  }
  assert.equal(calculateSemester({rule:'sum',values:points(Array(6).fill(null))},1).status,'missing');
  assert.equal(calculateSemester({rule:'margin',sales:points([1,1,1,1,1,1]),cost:points([1,1,null,1,1,1])},1).status,'partial');
});
test('semester presentation aggregation never mutates monthly series or rules',()=>{
  const spec={rule:'margin',sales:points(Array(12).fill(100.123456)),cost:points(Array(12).fill(40.987654))};
  const original=structuredClone(spec);calculateSemester(spec,1);calculateSemester(spec,2);assert.deepEqual(spec,original);
});

test('annual monetary totals equal original H1 plus H2 without display rounding', () => {
  const values = points([1.123456, 2.987654, 3, 4, -5, 6, 10, 20, 30, 40, 50, 60]);
  const spec = { rule: 'sum', values };
  const annual = calculateAnnual(spec);
  assert.equal(annual.status, 'available');
  assert.ok(Math.abs(annual.value - (calculateSemester(spec, 1).value + calculateSemester(spec, 2).value)) < 1e-12);
  assert.notEqual(annual.value, Math.round(annual.value));
  assert.equal(calculateAnnual({ rule: 'sum', values: points(Array(12).fill(0)) }).value, 0);
});
test('annual balances use January opening and December closing, and days reuse December only', () => {
  const values = points(Array.from({ length: 12 }, (_, i) => (i + 1) * 10.125));
  assert.equal(calculateAnnual({ rule: 'opening', values }).value, 10.125);
  assert.equal(calculateAnnual({ rule: 'closing', values }).value, 121.5);
  assert.equal(calculateAnnual({ rule: 'days', values }).value, 121.5);
  assert.match(calculateAnnual({ rule: 'days', values }).description, /Días al cierre del año/);
  assert.equal(calculateAnnual({ rule: 'days', values: values.filter(row => row.month !== 12) }).status, 'partial');
});
test('annual margin is weighted from twelve sales and cost amounts, never averaged', () => {
  const sales = points([...Array(6).fill(100), ...Array(6).fill(300)]);
  const cost = points([...Array(6).fill(40), ...Array(6).fill(210)]);
  const spec = { rule: 'margin', sales, cost };
  assert.equal(calculateAnnual(spec).value, 37.5);
  assert.notEqual(calculateAnnual(spec).value, (calculateSemester(spec, 1).value + calculateSemester(spec, 2).value) / 2);
  assert.equal(calculateAnnual({ ...spec, sales: points(Array(12).fill(0)) }).status, 'not-calculable');
});
test('annual variation uses aggregate plan and reference with zero denominator protection', () => {
  const sales = points([...Array(6).fill(110), ...Array(6).fill(390)]);
  const reference = points([...Array(6).fill(100), ...Array(6).fill(300)]);
  const spec = { rule: 'variation', sales, reference };
  assert.equal(calculateAnnual(spec).value, 25);
  assert.notEqual(calculateAnnual(spec).value, (calculateSemester(spec, 1).value + calculateSemester(spec, 2).value) / 2);
  assert.equal(calculateAnnual({ ...spec, reference: points(Array(12).fill(0)) }).status, 'defaulted');
  assert.equal(calculateAnnual({ ...spec, reference: points(Array(12).fill(0)) }).value, 0);
  for (const reference of [[], points(Array(12).fill(null)), points(Array(11).fill(100))]) {
    const missing = { ...spec, reference };
    assert.equal(calculateSemester(missing, 2).value, 0);
    assert.equal(calculateAnnual(missing).value, 0);
  }
});
test('annual flow references need all twelve months and never turn missing values into zero', () => {
  const complete = points(Array(12).fill(10));
  for (const values of [
    complete.filter(row => row.month !== 8),
    complete.map(row => row.month === 8 ? { ...row, value: null } : row),
    [...complete, { month: 8, value: 10 }],
    complete.map(row => row.month === 8 ? { ...row, value: Infinity } : row),
  ]) {
    const result = calculateAnnual({ rule: 'sum', values });
    assert.equal(result.status, 'partial');
    assert.equal(result.value, null);
  }
  assert.equal(calculateAnnual({ rule: 'sum', values: [] }).status, 'missing');
  assert.equal(calculateAnnual(undefined).status, 'missing');
  assert.equal(calculateAnnual({ rule: 'margin', sales: complete, cost: complete.slice(0, 11) }).status, 'partial');
});
test('annual totals react to monthly source changes without mutating the series', () => {
  const spec = { rule: 'sum', values: points(Array(12).fill(100.123456)) };
  const original = structuredClone(spec);
  const initial = calculateAnnual(spec).value;
  const changed = { ...spec, values: spec.values.map(row => row.month === 3 ? { ...row, value: row.value + 8.765432 } : row) };
  assert.ok(Math.abs(calculateAnnual(changed).value - initial - 8.765432) < 1e-10);
  assert.deepEqual(spec, original);
});
