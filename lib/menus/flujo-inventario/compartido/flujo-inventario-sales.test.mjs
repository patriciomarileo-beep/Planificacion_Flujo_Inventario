import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultToolboxSalesScenario, historicalToolboxSales, historicalToolboxCosts, parseToolboxSalesFilters, previousMonthBoundary, toolboxScenarioSales, toolboxScenarioCosts, toolboxScenarioMargins, toolboxSalesForecastForYear, toolboxScenarioSalesBreakdown } from './flujo-inventario-sales.ts';
const response = { source:'bigquery', table:'Toolbox', brand:'KEDS', className:'CALZADO', year:2026,
  scenarios:[{scenario:'2026_E',executionDate:'2026-11-01',months:[{month:10,sales:123.456789},{month:11,sales:0},{month:12,sales:-10}]},
    {scenario:'2026E',executionDate:'2026-11-01',months:[{month:10,sales:123.456789},{month:11,sales:0},{month:12,sales:-10}]},
    {scenario:'2026_P',executionDate:'2026-11-01',months:[{month:9,sales:999},{month:10,sales:999}]},
    {scenario:'2026FR',executionDate:'2026-11-02',months:[{month:10,sales:321.987654},{month:11,sales:0},{month:12,sales:-10}]}] };
test('filters normalize brand/class, accept Total marca, and reject invalid or all-brand input',()=>{
  assert.deepEqual(parseToolboxSalesFilters(new URLSearchParams({marca:' keds ',clase:' calzado ',anio:'2026'})),{brand:'KEDS',className:'CALZADO',year:2026});
  assert.ok(parseToolboxSalesFilters(new URLSearchParams({marca:'KEDS',clase:'__TOTAL_BRAND__',anio:'2027'})));
  for(const params of [{marca:'__ALL_BRANDS__',clase:'CALZADO',anio:'2026'},{marca:'KEDS',clase:'CALZADO',anio:'NaN'},
    {marca:'KEDS',clase:'__ALL_CLASSES__',anio:'2026'},{marca:'KEDS\u0000',clase:'CALZADO',anio:'2026'}])assert.equal(parseToolboxSalesFilters(new URLSearchParams(params)),null);
});
test('previous month uses Chilean calendar and crosses the January boundary',()=>{
  assert.deepEqual(previousMonthBoundary(new Date('2026-11-04T12:00:00Z')),{year:2026,month:10});
  assert.deepEqual(previousMonthBoundary(new Date('2027-01-10T12:00:00Z')),{year:2026,month:12});
  assert.deepEqual(previousMonthBoundary(new Date('2027-01-01T01:00:00Z')),{year:2026,month:11});
});
test('monthly sources cover the whole selected year, stay separated by ANO_2, and preserve source precision',()=>{
  const before=structuredClone(response),values=toolboxScenarioSales(response,'2026_E',2026,{year:2026,month:10});
  assert.deepEqual(Object.keys(values),Array.from({length:12},(_,i)=>'2026-'+(i+1)));
  assert.equal(values['2026-1'].value,null);
  assert.equal(values['2026-10'].value,321.987654);
  assert.equal(values['2026-11'].value,0);
  assert.equal(values['2026-12'].value,-10);
  assert.equal(toolboxScenarioSales(response,'2026_P',2026,{year:2026,month:10})['2026-9'].value,999);
  assert.equal(toolboxScenarioSales(response,'2026_P',2026,{year:2026,month:10})['2026-10'].value,321.987654);
  assert.deepEqual(response,before);
});
test('the confirmed estimate YEAR_E is selected automatically without confusing YEAR_E, YEARE and YEARFR',()=>{
  const choices={...response,scenarios:[{...response.scenarios[0],scenario:'2026E'},...response.scenarios,{...response.scenarios[0],scenario:'2026FR'}]};
  assert.equal(defaultToolboxSalesScenario(choices),'2026_E');
  assert.equal(defaultToolboxSalesScenario({...choices,scenarios:choices.scenarios.filter(s=>s.scenario!=='2026_E')}),'');
  assert.equal(defaultToolboxSalesScenario(null),'');
  assert.equal(defaultToolboxSalesScenario({...response,year:2027,scenarios:[{...response.scenarios[0],scenario:'2027_E'}]}),'2027_E');
});
test('missing month, missing scenario and mismatched year stay pending instead of using another group',()=>{
  assert.equal(toolboxScenarioSales(response,'2026_P',2026,{year:2026,month:10})['2026-8'].value,null);
  const noSelection=toolboxScenarioSales(response,'',2026,{year:2026,month:10});
  assert.equal(noSelection['2026-9'].value,null);
  assert.equal(noSelection['2026-10'].value,321.987654);
  assert.equal(Object.keys(toolboxScenarioSales(response,'2026_E',2027,{year:2026,month:10})).length,12);
  assert.ok(Object.values(toolboxScenarioSales(response,'2026_E',2027,{year:2026,month:10})).every(row=>row.value===null));
  assert.deepEqual(toolboxScenarioSales(response,'2026_E',2023,{year:2026,month:10}),{});
});

test('confirmed empty movements become zero, while incomplete amounts, unknown counts and unavailable sources stay pending', () => {
  const empty = { sales: null, realCost: null, cost: null, records: 0, salesRecords: 0, realRecords: 0, nullRecords: 0, nullCostRecords: 0 };
  const data = { ...response, scenarios: [
    { scenario: '2026E', months: [
      { ...empty, month: 1, records: 198, cost: -999 }, // Other origins cannot manufacture actual movements.
      { ...empty, month: 2, records: 1, salesRecords: 1, realRecords: 1, nullRecords: 1 },
      { ...empty, month: 3, records: 1, salesRecords: 1, realRecords: 1, sales: 20, realCost: null },
      { month: 4, sales: null, realCost: null },
      { ...empty, month: 10, records: 1, salesRecords: 1, realRecords: 1, nullRecords: 1 },
    ] },
    { scenario: '2026FR', months: [10, 11, 12].map(month => ({ ...empty, month })) },
  ] };
  const before = structuredClone(data), boundary = { year: 2026, month: 10 };
  const sales = toolboxScenarioSales(data, '2026_E', 2026, boundary), costs = toolboxScenarioCosts(data, '2026_E', 2026, boundary);
  assert.equal(sales['2026-1'].value, 0); assert.equal(costs['2026-1'].value, 0);
  assert.match(sales['2026-1'].origin, /Sin movimientos/);
  assert.equal(sales['2026-2'].value, null); assert.equal(costs['2026-2'].value, null);
  assert.equal(sales['2026-3'].value, 20); assert.equal(costs['2026-3'].value, null);
  assert.equal(sales['2026-4'].value, null); assert.equal(costs['2026-4'].value, null);
  assert.equal(sales['2026-10'].value, null, 'An empty forecast cannot hide incomplete existing REAL movements');
  assert.equal(sales['2026-11'].value, 0); assert.equal(costs['2026-11'].value, 0);
  assert.equal(toolboxScenarioSales(null, '2026_E', 2026, boundary)['2026-1'].value, null);
  assert.equal(toolboxScenarioCosts({ ...data, scenarios: [] }, '2026_E', 2026, boundary)['2026-1'].value, null);
  for (const year of [2024, 2025, 2027, 2031]) {
    const scenario = year < 2026 ? String(year) : `${year}_E`;
    const source = { ...data, year, scenarios: [{ scenario, months: [{ ...empty, month: 1 }] }] };
    assert.equal(toolboxScenarioSales(source, scenario, year, boundary)[`${year}-1`].value, 0);
    assert.equal(toolboxScenarioCosts(source, scenario, year, boundary)[`${year}-1`].value, 0);
    assert.equal(toolboxScenarioSales({ ...source, scenarios: [] }, scenario, year, boundary)[`${year}-1`].value, null);
  }
  assert.deepEqual(data, before);
});

test('forecast sales start at the previous month only in the current year and costs without REAL follow the same scenario',()=>{
  const months=Array.from({length:12},(_,i)=>({month:i+1,sales:100+i,cost:-60-i,realCost:-60-i,realRecords:i<9?1:0}));
  const forecastMonths=months.map(m=>({...m,sales:m.sales*2,cost:-999}));
  const data={...response,scenarios:[{scenario:'2026_E',executionDate:'2026-11-01',months:months.map(m=>({...m,sales:9999}))},
    {scenario:'2026E',executionDate:'2026-11-01',months},
    {scenario:'2026FR',executionDate:'2026-11-02',months:forecastMonths},
    {scenario:'2026_FR',executionDate:'2026-11-03',months:forecastMonths.map(m=>({...m,sales:9999}))}]};
  const boundary=previousMonthBoundary(new Date('2026-11-04T12:00:00Z'));
  const sales=toolboxScenarioSales(data,'2026_E',2026,boundary);
  const costs=toolboxScenarioCosts(data,'2026_E',2026,boundary);
  for(const m of months){
    const key=`2026-${m.month}`;
    assert.equal(sales[key].value,m.month>=10?m.sales*2:m.sales);
    assert.ok(sales[key].origin.includes(m.month>=10?'ANO_2 2026FR':'ANO_2 2026E'));
    if(m.month<10)assert.ok(sales[key].origin.includes('ORIGEN_DATO = REAL'));
    assert.equal(costs[key].value,m.month>=10?999:-m.cost);
  }
  const missingScenario=toolboxScenarioSales({...data,scenarios:data.scenarios.filter(s=>s.scenario!=='2026FR')},'2026_E',2026,boundary);
  assert.equal(missingScenario['2026-9'].value,108);
  assert.equal(missingScenario['2026-10'].value,null);
  assert.ok(missingScenario['2026-10'].origin.includes('2026FR'));
  const missingMonth=toolboxScenarioSales({...data,scenarios:data.scenarios.map(s=>s.scenario==='2026FR'?{...s,months:s.months.filter(m=>m.month!==11)}:s)},'2026_E',2026,boundary);
  assert.equal(missingMonth['2026-11'].value,null);
  const future={...data,year:2027,scenarios:[
    {scenario:'2027_E',executionDate:'2026-11-01',months:months.map(m=>({...m,cost:-60}))},
    {scenario:'2027E',executionDate:'2026-11-01',months:months.map(m=>({...m,sales:m.sales*10,cost:-999}))},
  ]};
  assert.equal(toolboxScenarioSales(future,'2027_E',2027,boundary)['2027-10'].value,109);
  assert.ok(toolboxScenarioSales(future,'2027E',2027,boundary)['2027-10'].origin.includes('ANO_2 2027_E'));
  assert.equal(toolboxScenarioCosts(future,'2027_E',2027,boundary)['2027-10'].value,60);
  assert.ok(toolboxScenarioCosts(future,'2027E',2027,boundary)['2027-10'].origin.includes('ANO_2 2027_E'));
  const missingFutureEstimate=toolboxScenarioSales({...future,scenarios:future.scenarios.filter(s=>s.scenario!=='2027_E')},'2027_E',2027,boundary);
  assert.equal(missingFutureEstimate['2027-10'].value,null);
  assert.ok(missingFutureEstimate['2027-10'].origin.includes('ANO_2 2027_E'));
  const missingFutureCost=toolboxScenarioCosts({...future,scenarios:future.scenarios.filter(s=>s.scenario!=='2027_E')},'2027_E',2027,boundary);
  assert.equal(missingFutureCost['2027-10'].value,null);
  assert.ok(missingFutureCost['2027-10'].origin.includes('ANO_2 2027_E'));
  assert.deepEqual(toolboxSalesForecastForYear(2026,boundary),{scenario:'2026FR',firstMonth:10});
  assert.equal(toolboxSalesForecastForYear(2027,boundary),null);
});

test('sales and past costs replace ANO_E with ANOE REAL and never fall back to old estimates or other origins',()=>{
  const boundary={year:2026,month:10};
  const data={...response,scenarios:[
    {scenario:'2026_E',executionDate:'2026-11-01',months:[{month:1,sales:999,cost:-40}]},
    {scenario:'2026E',executionDate:'2026-11-01',months:[{month:1,sales:123.456789,cost:-999,realCost:-25.123456,realRecords:1}]},
  ]};
  const values=toolboxScenarioSales(data,'2026_E',2026,boundary);
  assert.equal(values['2026-1'].value,123.456789);
  assert.ok(values['2026-1'].origin.includes('ANO_2 2026E · ORIGEN_DATO = REAL'));
  const costs=toolboxScenarioCosts(data,'2026_E',2026,boundary);
  assert.equal(costs['2026-1'].value,25.123456);
  assert.ok(costs['2026-1'].origin.includes('ANO_2 2026E · ORIGEN_DATO = REAL'));
  const missing=toolboxScenarioSales({...data,scenarios:data.scenarios.slice(0,1)},'2026_E',2026,boundary);
  assert.equal(missing['2026-1'].value,null);
  assert.equal(toolboxScenarioCosts({...data,scenarios:data.scenarios.slice(0,1)},'2026_E',2026,boundary)['2026-1'].value,null);
  const onlyReal={...data,scenarios:data.scenarios.slice(1)};
  assert.equal(toolboxScenarioSales(onlyReal,defaultToolboxSalesScenario(onlyReal),2026,boundary)['2026-1'].value,123.456789);
  assert.equal(toolboxScenarioCosts(onlyReal,defaultToolboxSalesScenario(onlyReal),2026,boundary)['2026-1'].value,25.123456);
});

test('a forecast gap keeps available REAL sales, their actual margin and business detail; valid forecast zero remains zero',()=>{
  const point=(month,sales,realRecords=1)=>({month,sales,totalSales:sales,records:1,salesRecords:1,realRecords,realCost:-40,cost:-900});
  const data={...response,scenarios:[
    {scenario:'2026E',executionDate:'2026-11-18',months:[point(10,100),point(11,200),point(12,300)],businessDetails:[
      {name:'ONLINE',months:[point(10,100)]},
    ]},
    {scenario:'2026FR',executionDate:'2026-11-18',months:[{...point(10,null,0),records:0},{...point(11,0,0),totalSales:0},{...point(12,null,0)}],businessDetails:[]},
    {scenario:'2026_E',months:[point(10,99999)]},
  ]};
  const boundary={year:2026,month:10}, before=structuredClone(data);
  const sales=toolboxScenarioSales(data,'2026_E',2026,boundary);
  const margins=toolboxScenarioMargins(data,'2026_E',2026,boundary);
  assert.equal(sales['2026-10'].value,100);
  assert.ok(sales['2026-10'].origin.includes('ANO_2 2026E · ORIGEN_DATO = REAL · Sin venta FR utilizable'));
  assert.equal(margins['2026-10'].value,60);
  assert.equal(toolboxScenarioCosts(data,'2026_E',2026,boundary)['2026-10'].value,40);
  assert.equal(toolboxScenarioSalesBreakdown(data,'2026_E',2026,boundary).find(row=>row.businessDetail==='ONLINE').months['2026-10'].value,100);
  assert.equal(sales['2026-11'].value,0);
  assert.ok(sales['2026-11'].origin.includes('ANO_2 2026FR'));
  assert.equal(sales['2026-12'].value,300);
  assert.deepEqual(data,before);
  const missing={...data,scenarios:data.scenarios.filter(row=>row.scenario!=='2026E')};
  assert.equal(toolboxScenarioSales(missing,'2026_E',2026,boundary)['2026-10'].value,null);
});

test('actual monthly costs require ANOE REAL for each current year, preserve zeros and credits and never substitute other amounts',()=>{
  for(const year of [2026,2027]){
    const data={...response,year,scenarios:[
      {scenario:`${year}_E`,months:[1,2,3,4,5].map(month=>({month,cost:-999}))},
      {scenario:`${year}E`,months:[
        {month:1,cost:-999,realCost:-12.345678,realRecords:2},
        {month:2,cost:-999,realCost:0,realRecords:1},
        {month:3,cost:-999,realCost:5,realRecords:1},
        {month:4,cost:-999,realCost:null,realRecords:0},
        {month:5,cost:-999,realCost:null,realRecords:2},
      ]},
    ]};
    const values=toolboxScenarioCosts(data,`${year}_E`,year,{year,month:10});
    assert.deepEqual([1,2,3,4,5].map(month=>values[`${year}-${month}`].value),[12.345678,0,-5,null,null]);
    assert.ok(values[`${year}-1`].origin.includes(`ANO_2 ${year}E`));
    assert.ok(values[`${year}-1`].origin.includes('ORIGEN_DATO = REAL'));
    const absent=toolboxScenarioCosts({...data,scenarios:data.scenarios.slice(0,1)},`${year}_E`,year,{year,month:10});
    assert.equal(absent[`${year}-1`].value,null);
  }
});

test('the Chilean January boundary forecasts the whole new year and never rewrites December of the preceding year',()=>{
  const boundary=previousMonthBoundary(new Date('2027-01-10T12:00:00Z'));
  assert.deepEqual(toolboxSalesForecastForYear(2027,boundary),{scenario:'2027FR',firstMonth:1});
  assert.equal(toolboxSalesForecastForYear(2026,boundary),null);
  const previous=toolboxScenarioSales(response,'2026_E',2026,boundary);
  assert.equal(previous['2026-10'].value,123.456789);
  const next={...response,year:2027,scenarios:[{scenario:'2027_E',months:[{month:1,sales:100}]},{scenario:'2027FR',months:[{month:1,sales:200}]}]};
  assert.equal(toolboxScenarioSales(next,'2027_E',2027,boundary)['2027-1'].value,200);
});

test('2024 and 2025 use exact ANO_2 years, never the similarly named estimates',()=>{
  for(const year of [2024,2025]){
    const historical={...response,year,scenarios:[
      {scenario:String(year),executionDate:'2026-11-04',months:[{month:1,sales:123.456789},{month:2,sales:0}]},
      {scenario:year+'_E',executionDate:'2026-11-04',months:[{month:1,sales:999}]},
    ]};
    assert.equal(defaultToolboxSalesScenario(historical),String(year));
    const values=toolboxScenarioSales(historical,year+'_E',year,{year:2026,month:10});
    assert.equal(Object.keys(values).length,12);
    assert.equal(values[year+'-1'].value,123.456789);
    assert.ok(values[year+'-1'].origin.includes('ANO_2 '+year+' ·'));
    assert.equal(historicalToolboxSales(values,year,1).value,123.456789);
    assert.equal(historicalToolboxSales(values,year,2).value,0);
    assert.equal(historicalToolboxSales(values,year,3).value,null);
    const missing={...historical,scenarios:historical.scenarios.slice(1)};
    assert.equal(defaultToolboxSalesScenario(missing),'');
    const pending=toolboxScenarioSales(missing,year+'_E',year,{year:2026,month:10});
    assert.ok(Object.values(pending).every(row=>row.value===null));
    assert.equal(historicalToolboxSales(undefined,year,1).value,null);
  }
});

test('costs use the same calendar and exact scenarios as sales, reversing expense signs once and preserving missing values',()=>{
  for(const year of [2024,2025,2026,2027]){
    const scenario=year<2026?String(year):`${year}_E`;
    const data={...response,year,scenarios:[
      {scenario,executionDate:'2026-11-04',months:[{month:1,sales:100,cost:-61.123456},{month:2,sales:0,cost:0},{month:3,sales:100,cost:null},{month:5,sales:100,cost:12.345678}]},
      {scenario:year<2026?`${year}_E`:`${year}_P`,executionDate:'2026-11-04',months:[{month:1,cost:-999}]},
      ...(year>=2026?[{scenario:`${year}E`,months:[1,2,3,5].map((month,index)=>({month,realRecords:1,realCost:[-61.123456,0,null,12.345678][index]}))}]:[]),
    ]};
    const before=structuredClone(data);
    const costs=toolboxScenarioCosts(data,defaultToolboxSalesScenario(data),year,{year:2026,month:10});
    assert.equal(Object.keys(costs).length,12);
    assert.equal(costs[`${year}-1`].value,61.123456);
    assert.equal(costs[`${year}-2`].value,0);
    assert.equal(costs[`${year}-3`].value,null);
    assert.equal(costs[`${year}-4`].value,null);
    assert.equal(costs[`${year}-5`].value,-12.345678); // A source credit remains an inflow; never ABS.
    assert.ok(costs[`${year}-1`].origin.includes('-SUM(VENTA_COSTO)'));
    assert.equal(historicalToolboxCosts(costs,year,1).value,61.123456);
    assert.deepEqual(data,before);
    const absent=toolboxScenarioCosts(null,scenario,year,{year:2026,month:10});
    assert.ok(Object.values(absent).every(row=>row.value===null));
  }
});

test('future costs without REAL use the exact YEAR_E scenario; current-year costs use the selected sales scenario',()=>{
  const data={...response,scenarios:[
    {scenario:'2026E',executionDate:'2026-11-05',months:[
      {month:1,realRecords:1,sales:0,cost:-999,realCost:-25},
      {month:3,realRecords:0,cost:-123.456789},
      {month:10,realRecords:0,cost:-999},
    ]},
    {scenario:'2026_E',executionDate:'2026-11-05',months:[{month:1,cost:-40},{month:3,cost:-999},{month:10,cost:-1000}]},
    {scenario:'2026FR',executionDate:'2026-11-05',months:[{month:10,cost:-782.6642859448871},{month:11,cost:0},{month:12,cost:5}]},
  ]};
  const before=structuredClone(data);
  const costs=toolboxScenarioCosts(data,'2026_E',2026,{year:2026,month:10});
  assert.equal(costs['2026-1'].value,25); // A REAL row with zero sales is still REAL.
  assert.equal(costs['2026-3'].value,null); // Non-REAL costs cannot replace missing actuals.
  assert.equal(costs['2026-10'].value,782.6642859448871);
  assert.ok(costs['2026-10'].origin.includes('2026FR · Sin registros REAL'));
  assert.equal(costs['2026-11'].value,0);
  assert.equal(costs['2026-12'].value,-5); // Preserve credits instead of applying ABS.
  assert.deepEqual(data,before);
  const missing=toolboxScenarioCosts({...data,scenarios:data.scenarios.filter(s=>s.scenario!=='2026FR')},'2026_E',2026,{year:2026,month:10});
  assert.equal(missing['2026-10'].value,null);
  assert.equal(missing['2026-1'].value,25);
  const future={...data,year:2027,scenarios:[
    {scenario:'2027_E',months:[{month:1,realRecords:0,cost:-60}]},
    {scenario:'2027E',months:[{month:1,realRecords:0,cost:-600}]},
  ]};
  const futureCost=toolboxScenarioCosts(future,'2027_E',2027,{year:2026,month:10})['2027-1'];
  assert.equal(futureCost.value,60);
  assert.ok(futureCost.origin.includes('ANO_2 2027_E'));
});

test('months without REAL keep usable YEARFR margins and use the projected sales condition when FR is missing',()=>{
  const data={...response,scenarios:[
    {scenario:'2026E',executionDate:'2026-11-05',months:[
      {month:1,realRecords:2,totalSales:100,cost:-60},
      {month:2,realRecords:1,totalSales:0,cost:0},
      {month:3,realRecords:0,totalSales:400,cost:-250},
      {month:10,realRecords:0,totalSales:999,cost:-900},
    ]},
    {scenario:'2026FR',executionDate:'2026-11-05',months:[
      {month:1,totalSales:100,cost:-99},
      {month:2,totalSales:100,cost:-99},
      {month:3,totalSales:500,cost:-300},
      {month:10,totalSales:1786.078770999769,cost:-800.123456},
      {month:11,totalSales:200,cost:-50},
      {month:12,totalSales:100,cost:0},
    ]},
    {scenario:'2026_E',executionDate:'2026-11-05',months:[{month:10,totalSales:9999,cost:-9999}]},
  ]};
  const before=structuredClone(data);
  const margins=toolboxScenarioMargins(data,'2026_E',2026,{year:2026,month:10});
  assert.equal(margins['2026-1'],undefined);
  assert.equal(margins['2026-2'],undefined); // Confirmed REAL zero is not absence of REAL records.
  assert.equal(margins['2026-3'].value,40); // Missing REAL uses FR even before the month boundary.
  assert.ok(margins['2026-3'].origin.includes('ANO_2 2026FR'));
  assert.equal(margins['2026-10'].value,((1786.078770999769-800.123456)/1786.078770999769)*100);
  assert.ok(margins['2026-10'].origin.includes('ANO_2 2026FR'));
  assert.equal(margins['2026-11'].value,75);
  assert.equal(margins['2026-12'].value,100);
  assert.equal(toolboxScenarioMargins(data,'2026_P',2026,{year:2026,month:12})['2026-3'].value,40);
  assert.deepEqual(data,before);
  const future={...data,year:2027,scenarios:[
    {scenario:'2027_E',months:[{month:1,realRecords:0,sales:100,totalSales:100,cost:-40}]},
    {scenario:'2027E',months:[{month:1,realRecords:0,totalSales:1000,cost:-900}]},
    {scenario:'2027FR',months:[{month:1,totalSales:100,cost:-45}]},
  ]};
  const futureMargin=toolboxScenarioMargins(future,'2027_E',2027,{year:2026,month:10})['2027-1'];
  assert.ok(Math.abs(futureMargin.value-55)<1e-10);
  assert.ok(futureMargin.origin.includes('ANO_2 2027FR'));
  const missingFutureEstimate=toolboxScenarioMargins({...future,scenarios:future.scenarios.filter(s=>s.scenario!=='2027FR')},'2027_E',2027,{year:2026,month:10});
  assert.equal(missingFutureEstimate['2027-1'].value,60);
  assert.ok(missingFutureEstimate['2027-1'].origin.includes('ANO_2 2027_E'));
  assert.ok(missingFutureEstimate['2027-1'].origin.includes('Sin filtro ORIGEN_DATO'));
  const missingCurrentForecast=toolboxScenarioMargins({...data,scenarios:data.scenarios.filter(s=>s.scenario!=='2026FR')},'2026_E',2026,{year:2026,month:10});
  assert.equal(missingCurrentForecast['2026-3'].value,null);
  assert.equal(missingCurrentForecast['2026-10'].value,null);
  assert.equal(missingCurrentForecast['2026-1'],undefined);
});

test('pending future margins share the exact sales scenario and retain the formula, precision, zeros and missing data',()=>{
  for(const year of [2027,2028,2029]){
    const months=[
      {month:1,sales:1767.449126952385,totalSales:1767.449126952385,cost:-884.8114905325089,realRecords:0},
      {month:2,sales:100,totalSales:100,cost:-100,realRecords:0},
      {month:3,sales:100,totalSales:100,cost:0,realRecords:0},
      {month:4,sales:0,totalSales:0,cost:0,realRecords:0},
      {month:5,sales:100,totalSales:100,cost:null,realRecords:0},
    ];
    const data={...response,year,scenarios:[
      {scenario:`${year}_E`,executionDate:'2026-11-18',months},
      {scenario:`${year}FR`,months:[{month:1,totalSales:null,cost:null},{month:2,totalSales:100,cost:-100},
        {month:3,totalSales:0,cost:0},{month:5,totalSales:100,cost:Infinity}]},
      {scenario:`${year}E`,months:months.map(point=>({...point,sales:null,realCost:null,totalSales:9999,cost:-9999}))},
      {scenario:`${year}_P`,months:months.map(point=>({...point,sales:9999,cost:-9999}))},
    ]};
    const before=structuredClone(data), boundary={year:2026,month:10};
    const sales=toolboxScenarioSales(data,`${year}_P`,year,boundary);
    const margins=toolboxScenarioMargins(data,`${year}_P`,year,boundary);
    assert.equal(margins[`${year}-1`].value,((months[0].sales+months[0].cost)/months[0].sales)*100);
    assert.ok(sales[`${year}-1`].origin.includes(`ANO_2 ${year}_E`));
    assert.ok(margins[`${year}-1`].origin.includes(`ANO_2 ${year}_E`));
    assert.ok(margins[`${year}-1`].origin.includes('Ejecución 2026-11-18'));
    assert.equal(margins[`${year}-2`].value,0);
    assert.ok(margins[`${year}-2`].origin.includes(`ANO_2 ${year}FR`)); // A valid zero does not trigger fallback.
    assert.equal(margins[`${year}-3`].value,100);
    for(const month of [4,5,6]) assert.equal(margins[`${year}-${month}`].value,null);
    assert.deepEqual(data,before);
  }
});

test('zero denominator, incomplete Toolbox totals and unavailable data leave suggested margins pending',()=>{
  for(const [sales,cost] of [[0,-10],[null,-10],[100,null],[NaN,-10],[100,Infinity]]){
    const data={...response,scenarios:[{scenario:'2026FR',months:[{month:10,totalSales:sales,cost}]}]};
    assert.equal(toolboxScenarioMargins(data,'2026_E',2026,{year:2026,month:10})['2026-10'].value,null);
  }
  assert.equal(toolboxScenarioMargins(null,'2026_E',2026,{year:2026,month:10})['2026-10'].value,null);
  assert.deepEqual(toolboxScenarioMargins(response,'2024',2024,{year:2026,month:10}),{});
});

test('business breakdown reconciles the same REAL and forecast months, distinguishes inactivity from missing data and preserves the input',()=>{
  const point=(month,sales,salesRecords=1)=>({month,sales,salesRecords});
  const data={...response,scenarios:[
    {scenario:'2026E',months:[point(1,100),point(2,0),point(9,300)],businessDetails:[
      {name:'DIRECTO',months:[point(1,60),point(2,0)]},
      {name:'ONLINE',months:[point(1,30),point(9,300)]},
      {name:null,months:[point(1,10)]},
      {name:'SOLO ESTIMADO',months:[point(1,null,0)]},
    ]},
    {scenario:'2026FR',months:[point(10,200),point(11,100),point(12,null)],businessDetails:[
      {name:'DIRECTO',months:[point(10,80),point(11,60),point(12,50)]},
      {name:'ONLINE',months:[point(10,120),point(11,40),point(12,null)]},
    ]},
    {scenario:'2026_E',months:[point(1,9999)],businessDetails:[{name:'OTRO ESCENARIO',months:[point(1,9999)]}]},
  ]};
  const before=structuredClone(data),boundary={year:2026,month:10};
  const details=toolboxScenarioSalesBreakdown(data,'2026_E',2026,boundary);
  assert.equal(details.length,3);
  const direct=details.find(d=>d.businessDetail==='DIRECTO');
  const online=details.find(d=>d.businessDetail==='ONLINE');
  const unnamed=details.find(d=>d.businessDetail===null);
  assert.equal(direct.months['2026-1'].value,60);
  assert.equal(direct.months['2026-9'].value,0);
  assert.equal(online.months['2026-2'].value,0);
  assert.equal(unnamed.months['2026-10'].value,0);
  assert.ok(online.months['2026-1'].origin.includes('2026E · ORIGEN_DATO = REAL'));
  assert.ok(online.months['2026-10'].origin.includes('2026FR'));
  assert.ok(details.every(d=>d.months['2026-12'].value===null));
  const total=toolboxScenarioSales(data,'2026_E',2026,boundary);
  for(const month of [1,2,9,10,11])assert.equal(details.reduce((sum,d)=>sum+d.months[`2026-${month}`].value,0),total[`2026-${month}`].value);
  assert.deepEqual(data,before);
  assert.deepEqual(toolboxScenarioSalesBreakdown(null,'2026_E',2026,boundary),[]);
  assert.deepEqual(toolboxScenarioSalesBreakdown(data,'2026_E',2027,boundary),[]);
  const missingForecast=toolboxScenarioSalesBreakdown({...data,scenarios:data.scenarios.filter(s=>s.scenario!=='2026FR')},'2026_E',2026,boundary);
  assert.ok(missingForecast.every(d=>d.months['2026-10'].value===null));
});

test('historical business breakdown keeps bare ANO_2 years and future sales detail uses exact YEAR_E',()=>{
  for(const year of [2024,2025,2027]){
    const scenario=year<2026?String(year):`${year}_E`;
    const otherScenario=year===2027?`${year}E`:`${year}_E`;
    const data={...response,year,scenarios:[
      {scenario,months:[{month:1,sales:123.456789}],businessDetails:[{name:'TIENDA',months:[{month:1,sales:123.456789,salesRecords:1}]}]},
      {scenario:otherScenario,months:[{month:1,sales:999}],businessDetails:[{name:'NO USAR',months:[{month:1,sales:999,salesRecords:1}]}]},
    ]};
    const details=toolboxScenarioSalesBreakdown(data,`${year}_E`,year,{year:2026,month:10});
    assert.equal(details.length,1);
    assert.equal(details[0].businessDetail,'TIENDA');
    assert.equal(details[0].months[`${year}-1`].value,123.456789);
  }
});
