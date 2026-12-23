import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectionContext, calculateInventoryAdjustment, simulateInventory } from './projection-model.ts';

const row = (year, month, overrides = {}) => ({
  year, month, opening: 100, receipts: 60, adjustments: 0, sales: 100,
  margin: 40, cost: 60, closing: 100, source: 'bigquery', quality: 'observed',
  salesEvidence: 1, receiptsEvidence: 1, ...overrides,
});
const history = [
  ...Array.from({ length: 12 }, (_, index) => row(2025, index + 1)),
  row(2026, 7, { closing: 110, receipts: 70 }),
  row(2026, 8, { opening: 110, closing: 0, receipts: 0, sales: 0, quality: 'unverified', salesEvidence: 0, receiptsEvidence: 0 }),
];
const inputs = { growth: 5, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const get = (months, year, month) => months.find((item) => item.year === year && item.month === month);

test('REAL Toolbox values replace a saved manual plan and propagate the actual cost to closing stock', () => {
  const context = buildProjectionContext(history);
  const original = get(simulateInventory(context, inputs).months, 2026, 11);
  const saved = { ...original, sales: 600, cost: 274.8, margin: 54.2, salesOrigin: 'Supuesto mensual', marginOrigin: 'Supuesto manual mensual' };
  const key = '2026-11', sales = 564.000896, cost = 266.693864;
  const source = value => ({ value, actual: true, origin: 'Toolbox · ORIGEN_DATO = REAL' });
  const result = simulateInventory(context, { ...inputs, savedMonths: [saved],
    monthlySales: { [key]: 800 }, monthlyMargins: { [key]: 80 }, monthlyCosts: { [key]: 100 },
    sourcedSales: { [key]: source(sales) }, sourcedCosts: { [key]: source(cost) },
    sourcedMargins: { [key]: source((sales - cost) / sales * 100) } });
  const actual = get(result.months, 2026, 11);
  assert.equal(actual.sales, sales);
  assert.equal(actual.cost, cost);
  assert.equal(actual.margin, (sales - cost) / sales * 100);
  assert.equal(actual.actual, true);
  assert.equal(actual.closing, Math.round((actual.opening + actual.receipts + actual.adjustments - cost + Number.EPSILON) * 100) / 100);
  assert.equal(get(result.months, 2026, 12).opening, actual.closing);
  const noReal = get(simulateInventory(context, { ...inputs, savedMonths: [saved] }).months, 2026, 11);
  assert.equal(noReal.sales, 600);
  assert.equal(noReal.margin, 54.2);
});

test('every planned year uses its own sourced monthly receipts with manual priority', () => {
  const context=buildProjectionContext(history),source={
    '2026-8':{value:234.123456789,origin:'CTO_ACUM_INGRESO / COMPRA'},
    '2027-1':{value:0,origin:'COMPRA cero'},'2027-2':{value:null,origin:'Lectura pendiente'},
    '2028-1':{value:812.123456,origin:'COMPRA 2028'},'2029-1':{value:912.123456,origin:'COMPRA 2029'},
  };
  const base=simulateInventory(context,inputs),updated=simulateInventory(context,{...inputs,sourcedReceipts:source});
  assert.equal(get(updated.months,2026,8).receipts,234.123456789);
  assert.equal(get(updated.months,2027,1).receipts,0);
  assert.equal(get(updated.months,2027,2).receipts,null);
  assert.equal(get(updated.months,2027,2).closing,null);
  for(const year of [2028,2029])assert.equal(get(updated.months,year,1).receipts,source[`${year}-1`].value);
  assert.equal(get(updated.months,2028,2).receipts,get(base.months,2028,2).receipts);
  const manual=simulateInventory(context,{...inputs,sourcedReceipts:source,receipts:{'2026-8':500}});
  assert.equal(get(manual.months,2026,8).receipts,500);
  assert.equal(get(manual.months,2026,8).receiptsOrigin,'Supuesto manual');
});

test('the projection horizon follows later selected years and carries December balances into January', () => {
  const result=simulateInventory(buildProjectionContext(history),{...inputs,throughYear:2032,
    sourcedReceipts:{'2031-12':{value:123.456789,origin:'COMPRA 2031'},'2032-1':{value:75,origin:'COMPRA 2032'}}});
  assert.equal(get(result.months,2031,12).receipts,123.456789);
  assert.equal(get(result.months,2032,1).receipts,75);
  assert.equal(get(result.months,2032,1).opening,get(result.months,2031,12).closing);
  assert.ok(get(result.months,2032,12));assert.equal(get(result.months,2033,1),undefined);
});

test('saved automatic receipts refresh from source; saved manual receipts remain and historical stock stays observed', () => {
  const context=buildProjectionContext(history),saved=get(simulateInventory(context,inputs).months,2026,8);
  const source={'2026-8':{value:500,origin:'COMPRA del mes'}};
  const automatic=get(simulateInventory(context,{...inputs,savedMonths:[saved],sourcedReceipts:source}).months,2026,8);
  assert.equal(automatic.receipts,500);assert.notEqual(automatic.closing,saved.closing);
  assert.equal(automatic.receiptsOrigin,'COMPRA del mes');
  const manual=get(simulateInventory(context,{...inputs,savedMonths:[{...saved,receipts:777,receiptsOrigin:'Plan guardado en BigQuery · Supuesto manual'}],sourcedReceipts:source}).months,2026,8);
  assert.equal(manual.receipts,777);
  const historical=get(simulateInventory(context,{...inputs,savedMonths:[{...saved,readOnly:true}],sourcedReceipts:source}).months,2026,8);
  assert.equal(historical.receipts,500);assert.equal(historical.closing,saved.closing);
  assert.equal(historical.adjustments,calculateInventoryAdjustment(historical.closing,historical.opening,500,historical.cost));
});

test('receipts saved from the accumulated report remain in the plan after the fallback changes', () => {
  const context = buildProjectionContext(history), key = '2026-8';
  const saved = { ...get(simulateInventory(context, inputs).months, 2026, 8), receipts: 77,
    receiptsOrigin: 'Ingreso de TB_REPORTE_ACUMULATIVO_E', readOnly: false };
  const source = { [key]: { value: 500, origin: 'COMPRA' } };
  const result = get(simulateInventory(context, { ...inputs, savedMonths: [saved], sourcedReceipts: source }).months, 2026, 8);
  assert.equal(result.receipts, 77);
  const edited = get(simulateInventory(context, { ...inputs, savedMonths: [saved], sourcedReceipts: source, receipts: { [key]: 88 } }).months, 2026, 8);
  assert.equal(edited.receipts, 88);
});

test('adjustments are the residual of final stock, opening stock, receipts and cost, preserving genuine precision and signs', () => {
  assert.equal(calculateInventoryAdjustment(120,100,40,30),10);
  assert.equal(calculateInventoryAdjustment(90,100,40,30),-20);
  assert.equal(calculateInventoryAdjustment(0,0,0,0),0);
  assert.ok(Math.abs(calculateInventoryAdjustment(120,100,40,30.123456)-10.123456)<1e-12);
  assert.equal(calculateInventoryAdjustment(0.1+0.2,0.1,0.2,0),0);
  for (const invalid of [null,undefined,NaN,Infinity,-Infinity]) {
    for (let index=0;index<4;index++) {
      const values=[120,100,40,30]; values[index]=invalid;
      assert.equal(calculateInventoryAdjustment(...values),null);
    }
  }
});

test('simulated adjustments reconcile the actual rounded closing without changing closing stock or carry-forward', () => {
  const context=buildProjectionContext(history);
  const cost=45.123456;
  const result=simulateInventory(context,{...inputs,sourcedCosts:{'2026-8':{value:cost,origin:'Toolbox'}}});
  const august=get(result.months,2026,8);
  assert.equal(august.closing,124.88);
  assert.equal(august.adjustments,calculateInventoryAdjustment(124.88,110,60,cost));
  assert.equal(get(result.months,2026,9).opening,124.88);
  for(const month of result.months){
    assert.equal(month.adjustments,calculateInventoryAdjustment(month.closing,month.opening,month.receipts,month.cost));
  }
  assert.equal(result.completed[0].adjustments,august.adjustments);
  const pending=simulateInventory(context,{...inputs,sourcedCosts:{'2026-8':{value:null,origin:'Toolbox'}}});
  assert.equal(get(pending.months,2026,8).adjustments,null);
});

test('uses July 2026 as candidate and simulates August-December as bridge', () => {
  const context = buildProjectionContext(history);
  assert.equal(context.base?.year, 2026);
  assert.equal(context.base?.month, 7);
  assert.ok(context.baseWarnings.some((warning) => warning.includes('candidato')));
  const result = simulateInventory(context, inputs);
  assert.equal(result.months.filter((month) => month.phase === 'bridge').length, 5);
  const august = get(result.months, 2026, 8);
  assert.equal(august.opening, 110);
  assert.equal(august.sales, 105);
  assert.equal(august.cost, 63);
  assert.equal(august.closing, 107);
});

test('compounds from reference year once and carries each closing across years', () => {
  const result = simulateInventory(buildProjectionContext(history), inputs);
  assert.equal(get(result.months, 2027, 1).sales, 110.25);
  assert.equal(get(result.months, 2028, 1).sales, 115.76);
  for (let index = 1; index < result.months.length; index += 1) {
    assert.equal(result.months[index].opening, result.months[index - 1].closing);
  }
  assert.equal(get(result.months, 2028, 1).opening, get(result.months, 2027, 12).closing);
  assert.equal(get(result.months, 2029, 1).opening, get(result.months, 2028, 12).closing);
  for (const month of result.months) {
    assert.equal(month.closing, Math.round((month.opening + month.receipts + month.adjustments - month.cost) * 100) / 100);
  }
});

test('missing sales blocks the scenario until a manual monthly base is entered', () => {
  const missingFebruary = history.map((item) => item.year === 2025 && item.month === 2
    ? { ...item, salesEvidence: 0 } : item);
  const context = buildProjectionContext(missingFebruary);
  const blocked = simulateInventory(context, inputs);
  assert.equal(get(blocked.months, 2027, 2).closing, null);
  assert.ok(get(blocked.months, 2027, 2).missing.includes('venta base o crecimiento'));
  const filled = simulateInventory(context, { ...inputs, salesBases: { 2: 100 } });
  assert.notEqual(get(filled.months, 2027, 2).closing, null);
});

test('missing arrivals default to zero; changing one month recalculates successors', () => {
  const noAugustReceipt = history.map((item) => item.year === 2025 && item.month === 8
    ? { ...item, receiptsEvidence: 0 } : item);
  const context = buildProjectionContext(noAugustReceipt);
  const august = get(simulateInventory(context, inputs).months, 2026, 8);
  assert.equal(august.receipts, 0);
  assert.equal(august.closing, 47);
  assert.ok(!august.missing.includes('ingresos previstos'));
  const laterAugust = { '2027-8': 60, '2028-8': 60, '2029-8': 60 };
  const first = simulateInventory(context, { ...inputs, receipts: { ...laterAugust, '2026-8': 60 } });
  const second = simulateInventory(context, { ...inputs, receipts: { ...laterAugust, '2026-8': 70 } });
  assert.equal(get(second.months, 2026, 8).closing - get(first.months, 2026, 8).closing, 10);
  assert.equal(get(second.months, 2029, 12).closing - get(first.months, 2029, 12).closing, 10);
});

test('April without receipt data uses zero and preserves valid and invalid manual inputs', () => {
  const context = buildProjectionContext(history.map(item => item.month === 4
    ? { ...item, receiptsEvidence: 0 } : item));
  const april = get(simulateInventory(context, inputs).months, 2027, 4);
  assert.equal(april.receipts, 0);
  assert.equal(april.receiptsOrigin, 'Sin datos de ingresos: 0');
  assert.equal(april.closing, Math.round((april.opening - april.cost) * 100) / 100);
  for (const value of [0, 75, Number.NaN, -1]) {
    const month = get(simulateInventory(context, { ...inputs, receipts: { '2027-4': value } }).months, 2027, 4);
    assert.equal(month.receipts, Number.isFinite(value) && value >= 0 ? value : null);
  }
  assert.equal(get(simulateInventory(context, inputs).months, 2027, 3).receipts, 60);
});

test('without a candidate, a labelled manual December 2026 closing is required', () => {
  const emptyContext = buildProjectionContext([]);
  assert.equal(simulateInventory(emptyContext, inputs).months[0].closing, null);
  const manualInputs = {
    ...inputs, manualOpening: 50,
    salesBases: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index + 1, 100])),
    receipts: Object.fromEntries(Array.from({ length: 36 }, (_, index) => {
      const year = 2027 + Math.floor(index / 12);
      return [`${year}-${index % 12 + 1}`, 60];
    })),
  };
  const result = simulateInventory(emptyContext, manualInputs);
  assert.equal(result.months[0].year, 2027);
  assert.equal(result.months[0].opening, 50);
  assert.equal(result.completed.length, 36);
});

test('manual sales base uses the candidate year when the bridge begins before 2026', () => {
  const context = buildProjectionContext([row(2024, 12)]);
  const result = simulateInventory(context, { ...inputs, salesBases: { 1: 100 }, receipts: { '2025-1': 60 } });
  const january = get(result.months, 2025, 1);
  assert.equal(january.sales, 105);
  assert.equal(january.salesOrigin, 'Supuesto manual, base 2024');
});

test('Toolbox cost takes precedence over sales times margin, preserves precision and carries stock forward', () => {
  const context=buildProjectionContext(history);
  const source={value:45.123456,origin:'Toolbox SUM(VENTA_COSTO) ANO_2 2026_E'};
  const result=simulateInventory(context,{...inputs,sourcedCosts:{'2026-8':source}});
  const august=get(result.months,2026,8);
  assert.equal(august.cost,45.123456);
  assert.equal(august.costOrigin,source.origin);
  assert.equal(august.closing,124.88);
  assert.equal(get(result.months,2026,9).opening,august.closing);
  const edited=simulateInventory(context,{...inputs,sourcedCosts:{'2026-8':source},monthlySales:{'2026-8':200},monthlyMargins:{'2026-8':90}});
  assert.equal(get(edited.months,2026,8).cost,200*(1-90/100));
  assert.equal(get(edited.months,2026,8).closing,150);
  for(const value of [null,Number.NaN]){
    const missing=get(simulateInventory(context,{...inputs,sourcedCosts:{'2026-8':{...source,value}}}).months,2026,8);
    assert.equal(missing.cost,null);
    assert.equal(missing.closing,null);
    assert.ok(missing.missing.includes('salidas a costo Toolbox'));
  }
  const zero=get(simulateInventory(context,{...inputs,margin:null,sourcedCosts:{'2026-8':{...source,value:0}}}).months,2026,8);
  assert.equal(zero.cost,0);
  assert.equal(zero.closing,170);
});

test('manual monthly margin replaces Toolbox cost, follows edited sales and restores the original source when removed', () => {
  const context=buildProjectionContext(history);
  const sourcedCosts={'2026-8':{value:45.123456,origin:'Toolbox'},'2026-9':{value:55.123456,origin:'Toolbox'}};
  const baseline=simulateInventory(context,{...inputs,sourcedCosts});
  const changes={...inputs,sourcedCosts,monthlyMargins:{'2026-8':70}};
  const edited=simulateInventory(context,changes);
  const august=get(edited.months,2026,8);
  assert.equal(august.cost,august.sales*(1-70/100));
  assert.ok(august.costOrigin.includes('Supuesto manual mensual'));
  assert.equal(august.closing,138.5);
  assert.equal(august.adjustments,calculateInventoryAdjustment(august.closing,august.opening,august.receipts,august.cost));
  assert.equal(get(edited.months,2026,9).cost,55.123456);
  assert.equal(get(edited.months,2026,9).opening,august.closing);
  assert.notEqual(get(edited.months,2029,12).closing,get(baseline.months,2029,12).closing);
  const saleEdited=simulateInventory(context,{...changes,monthlySales:{'2026-8':200}});
  assert.equal(get(saleEdited.months,2026,8).cost,200*(1-70/100));
  assert.deepEqual(simulateInventory(context,{...changes,monthlyMargins:{}}),baseline);
  for (const margin of [0,100,NaN,-1,101]) {
    const row=get(simulateInventory(context,{...inputs,sourcedCosts,monthlyMargins:{'2026-8':margin}}).months,2026,8);
    const valid=Number.isFinite(margin)&&margin>=0&&margin<=100;
    assert.equal(row.cost,valid?row.sales*(1-margin/100):null);
    if(!valid){assert.equal(row.closing,null);assert.ok(row.missing.includes('margen'));}
  }
  const unavailable=simulateInventory(context,{...changes,sourcedCosts:{'2026-8':{value:null,origin:'Toolbox'}}});
  assert.equal(get(unavailable.months,2026,8).cost,august.cost);
});

test('general manual margin recalculates costs and monthly edits retain priority', () => {
  const context=buildProjectionContext(history);
  const sourcedCosts={'2026-8':{value:45.123456,origin:'Toolbox'},'2026-9':{value:55.123456,origin:'Toolbox'}};
  const result=simulateInventory(context,{...inputs,sourcedCosts,margin:60,manualMargin:true,monthlyMargins:{'2026-9':80}});
  const august=get(result.months,2026,8),september=get(result.months,2026,9);
  assert.equal(august.cost,august.sales*(1-60/100));
  assert.equal(september.cost,september.sales*(1-80/100));
  const invalid=get(simulateInventory(context,{...inputs,sourcedCosts,margin:null,manualMargin:true}).months,2026,8);
  assert.equal(invalid.cost,null);
  assert.ok(invalid.missing.includes('margen'));
});

test('suggested Toolbox margin replaces the general reference only for sourced months and manual margins take priority',()=>{
  const context=buildProjectionContext(history);
  const sourcedMargins={'2026-8':{value:37.5,origin:'Toolbox 2026FR sin REAL'}};
  const base={...inputs,sourcedMargins,sourcedCosts:{'2026-8':{value:45.123456,origin:'Toolbox'}}};
  const suggested=get(simulateInventory(context,base).months,2026,8);
  assert.equal(suggested.margin,37.5);
  assert.equal(suggested.marginOrigin,sourcedMargins['2026-8'].origin);
  assert.equal(suggested.cost,45.123456);
  assert.equal(get(simulateInventory(context,base).months,2026,9).margin,40);
  const manual=get(simulateInventory(context,{...base,monthlyMargins:{'2026-8':60}}).months,2026,8);
  assert.equal(manual.margin,60);
  assert.equal(manual.cost,manual.sales*(1-60/100));
  const general=get(simulateInventory(context,{...base,manualMargin:true,margin:70}).months,2026,8);
  assert.equal(general.margin,70);
  assert.equal(general.cost,general.sales*(1-70/100));
  assert.deepEqual(get(simulateInventory(context,{...base,monthlyMargins:{}}).months,2026,8),suggested);
  const pending=get(simulateInventory(context,{...base,sourcedMargins:{'2026-8':{value:null,origin:'Toolbox incompleto'}}}).months,2026,8);
  assert.equal(pending.margin,null);
  assert.equal(pending.cost,45.123456);
});

test('automatic source margins preserve losses and signed cost ratios while manual margin limits remain enforced', () => {
  const context = buildProjectionContext(history);
  for (const value of [-30.123456789, 120.123456789]) {
    const base = { ...inputs, sourcedMargins: { '2026-8': { value, origin: 'Margen calculado de Toolbox' } },
      sourcedCosts: { '2026-8': { value: 145.123456, origin: 'Toolbox' } } };
    const automatic = get(simulateInventory(context, base).months, 2026, 8);
    assert.equal(automatic.margin, value); assert.equal(automatic.cost, 145.123456);
    assert.notEqual(automatic.closing, null);
    const manual = get(simulateInventory(context, { ...base, monthlyMargins: { '2026-8': value } }).months, 2026, 8);
    assert.equal(manual.margin, null); assert.equal(manual.cost, null); assert.equal(manual.closing, null);
    const general = get(simulateInventory(context, { ...base, manualMargin: true, margin: value }).months, 2026, 8);
    assert.equal(general.margin, null); assert.equal(general.cost, null);
  }
});

test('confirmed no movements recover stored automatic gaps and following balances without replacing manual or historical unknowns', () => {
  const context = buildProjectionContext(history);
  const missing = { value: null, origin: 'Toolbox pendiente' };
  const sourcedSales = { '2026-8': missing, '2026-9': missing }, sourcedCosts = { ...sourcedSales };
  const before = simulateInventory(context, { ...inputs, sourcedSales, sourcedCosts });
  const savedMonths = before.months.filter(row => row.year === 2026 && [8, 9].includes(row.month));
  const zero = { value: 0, origin: 'Toolbox · Sin movimientos', noMovements: true };
  const nextInputs = { ...inputs, savedMonths, sourcedSales: { '2026-8': zero, '2026-9': zero }, sourcedCosts: { '2026-8': zero, '2026-9': zero } };
  const result = simulateInventory(context, nextInputs);
  for (const month of [8, 9]) {
    const row = get(result.months, 2026, month);
    assert.equal(row.sales, 0); assert.equal(row.cost, 0); assert.equal(row.adjustments, 0);
    assert.equal(row.closing, month === 8 ? 170 : 230); assert.equal(row.missing.length, 0);
    assert.match(row.salesOrigin, /Sin movimientos/); assert.match(row.costOrigin, /Sin movimientos/);
  }
  const manual = simulateInventory(context, { ...nextInputs, savedMonths: savedMonths.map(row => ({ ...row,
    salesOrigin: 'Supuesto mensual 2026', costOrigin: 'Salidas a costo manual mensual' })) });
  assert.equal(get(manual.months, 2026, 8).sales, null); assert.equal(get(manual.months, 2026, 8).cost, null);
  assert.equal(get(manual.months, 2026, 8).closing, null);
  const historical = simulateInventory(context, { ...nextInputs, savedMonths: savedMonths.map(row => ({ ...row, readOnly: true })) });
  assert.equal(get(historical.months, 2026, 8).closing, null);
  assert.equal(savedMonths[0].sales, null); assert.equal(savedMonths[0].cost, null);
});


test('restored version receipts survive source refresh and remain editable', () => {
  const context = buildProjectionContext(history), key = '2026-8';
  const saved = { ...get(simulateInventory(context, inputs).months, 2026, 8), receipts: 777, receiptsOrigin: 'Automatic source' };
  const sourcedReceipts = { [key]: { value: 500, origin: 'Updated source' } };
  const restored = get(simulateInventory(context, { ...inputs, savedMonths: [saved], sourcedReceipts, restoredMonthKeys: new Set([key]) }).months, 2026, 8);
  assert.equal(restored.receipts, 777);
  const edited = get(simulateInventory(context, { ...inputs, savedMonths: [saved], sourcedReceipts, restoredMonthKeys: new Set([key]), receipts: { [key]: 900 } }).months, 2026, 8);
  assert.equal(edited.receipts, 900);
  assert.equal(saved.receipts, 777);
});
