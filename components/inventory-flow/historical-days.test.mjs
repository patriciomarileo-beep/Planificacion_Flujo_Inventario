import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { historicalInventoryDays, historicalGroupInventoryDays, historicalDaysStateLabel, calculateHistoricalFinancialDays } = await import('./historical-days.ts');
const { historicalComparison } = await import('./planning-model.ts');
const { brandHistoricalComparison } = await import('./brand-history-references.ts');
const { historyDaysEvidence, readHistoryVersion, stableHistorySource } = await import('../../lib/inventory-history-evidence.ts');
const { aggregateFinancialDays, FINANCIAL_DAYS_SELECT } = await import('../../lib/inventory-financial-days.ts');
const { consolidateHistory } = await import('../../app/api/inventory-history/consolidation.ts');
const { createBrandPlanReader } = await import('../../app/api/inventory-brand-plan/reader.ts');
const { calculateInventoryDays } = await import('./inventory-target-model.ts');

const table = 'project.dataset.history';
function evidence(overrides = {}) {
  return { table, version: '1789407245941', records: 2, collectionsUnique: true, segmentsComplete: true,
    closingNullRows: 0, costNullRows: 0, closingNonzeroRows: 1, costNonzeroRows: 1, ...overrides };
}
function financial(stock = 1000, cost = 40, overrides = {}) {
  return { stock, cost, records: 2, ambiguousRows: 0, closingNullRows: 0, costNullRows: 0,
    closingNonzeroRows: stock === 0 ? 0 : 1, costNonzeroRows: cost === 0 ? 0 : 1,
    negativeClosingRows: stock < 0 ? 1 : 0, negativeCostRows: cost < 0 ? 1 : 0,
    excludedRecords: 0, excludedStock: null, excludedCost: null, excludedCollections: [],
    includedCollections: ['INVIERNO2025', 'VERANO2025'], scopes: ['CATERPILLAR/CALZADO'], complete: true, ...overrides };
}
function history(stock = 1000, cost = 40) {
  return [2024, 2025, 2026].flatMap(year => Array.from({ length: 12 }, (_, i) => ({
    year, month: i + 1, closing: stock, opening: stock, sales: 100, receipts: 40, cost,
    adjustments: 0, margin: 60, source: 'bigquery', quality: 'observed',
    salesEvidence: 1, receiptsEvidence: 1, daysEvidence: evidence(), financialDays: financial(stock, cost),
  })));
}
const mutate = (rows, year, month, change) => rows.map(row => row.year === year && row.month === month ? change(row) : row);

test('original financial formula uses January-to-month costs and resets in January without reading future years', () => {
  const rows = history().map(row => ({ ...row, financialDays: financial(1000, row.month * 10) }));
  const before = structuredClone(rows);
  const result = historicalInventoryDays(rows, 2025, 12);
  assert.equal(result.status, 'available');
  assert.ok(Math.abs(result.value - 1000 / (780 / 360)) < 1e-10);
  assert.match(result.reason, /costo acumulado enero/);
  assert.match(result.reason, /360/);
  assert.match(result.reason, /preliminar/);
  assert.equal(historicalInventoryDays(rows.filter(row => row.year !== 2026), 2025, 12).value, result.value);
  assert.equal(historicalInventoryDays(rows, 2026, 1).value, 3000);
  assert.deepEqual(rows, before);
  assert.equal(historicalComparison(history(), 2025, 6, 'days').value, 750);
});

test('documented CATERPILLAR CALZADO controls are obtained from unrounded stock and cost amounts', () => {
  const cases = [
    [2024,1,6772.914833,790.0478676956816,257.18],
    [2024,6,4723.221745,6555.366206484328,129.69],
    [2024,12,4025.152258,11404.94955427824,127.05],
    [2025,1,5644.120711,866.4695041779264,195.42],
    [2025,6,4974.051279,6465.50280290958,138.48],
    [2025,12,5649.585402,11160.867609094908,182.23],
    [2026,1,7889.186315,786.831821007082,300.80],
    [2026,6,4719.818355,6473.844711714759,131.23],
    [2026,7,4907.744378,7159.094557798759,143.96],
  ];
  for (const [year,month,stock,cost,expected] of cases) {
    const rows = history(stock,cost/month);
    const result = historicalInventoryDays(rows,year,month);
    assert.equal(result.status,'available');
    assert.equal(Number(result.value.toFixed(2)),expected);
  }
});

test('missing data, incomplete accumulated months and invalid denominators have different states', () => {
  assert.equal(historicalInventoryDays([], 2025, 1).status, 'missing');
  assert.equal(historicalDaysStateLabel('missing'), 'Sin datos');
  const rows = history().filter(row => !(row.year === 2025 && row.month === 3));
  assert.equal(historicalInventoryDays(rows, 2025, 6).status, 'pending');
  assert.equal(historicalInventoryDays(history(1000, 0), 2025, 6).status, 'not-calculable');
  assert.equal(historicalDaysStateLabel('pending'), 'Pendiente');
  assert.equal(historicalDaysStateLabel('not-calculable'), 'No calculable');
  for (const args of [[null,40,1],[1000,null,1],[1000,0,1],[Infinity,40,1],[1000,40,0],[1000,40,13]]) {
    assert.equal(calculateHistoricalFinancialDays(...args),null);
  }
});

test('original signs and legitimate monthly zero costs are preserved without ABS or automatic repairs', () => {
  const negative = historicalInventoryDays(history(1000,-40),2025,6);
  assert.equal(negative.value,-750);
  assert.match(negative.reason,/negativ/);
  const negativeStock = historicalInventoryDays(history(-1000,40),2025,6);
  assert.equal(negativeStock.value,-750);
  assert.match(negativeStock.reason,/cuestionable/);
  const zeroMonth = mutate(history(),2025,2,row=>({...row,financialDays:financial(1000,0)}));
  assert.equal(historicalInventoryDays(zeroMonth,2025,2).value,1500);
});

test('skeleton rows and zero closes without independent evidence never become zero financial days', () => {
  for (const change of [
    row => ({...row,quality:'unverified'}),
    row => ({...row,financialDays:financial(0,0)}),
    row => ({...row,financialDays:financial(0,40)}),
    row => ({...row,financialDays:financial(1000,null,{costNullRows:1})}),
    row => ({...row,financialDays:undefined}),
  ]) {
    const result = historicalInventoryDays(mutate(history(),2026,8,change),2026,8);
    assert.equal(result.status,'pending');
    assert.equal(result.value,null);
  }
});

test('2026 availability is evaluated per month with no hardcoded July cutoff', () => {
  const rows=history().map(row=>row.year===2026&&row.month>7
    ? {...row,quality:'unverified',financialDays:financial(0,0)}:row);
  for(let month=1;month<=7;month++)assert.equal(historicalInventoryDays(rows,2026,month).status,'available');
  for(let month=8;month<=12;month++)assert.equal(historicalInventoryDays(rows,2026,month).status,'pending');
  assert.equal(historicalInventoryDays(history(),2026,10).status,'available');
});

test('versions, null evidence, class completeness, overlap and duplicate collections block only the new comparison', () => {
  for(const override of [{version:'1790000000000'},{table:'other.dataset.table'},{version:null},
    {collectionsUnique:false},{segmentsComplete:false},{records:0}]) {
    const rows=mutate(history(),2025,4,row=>({...row,daysEvidence:evidence(override)}));
    assert.equal(historicalInventoryDays(rows,2025,6).status,'pending');
  }
  for(const override of [{ambiguousRows:1},{complete:false},{records:0},{costNullRows:1},
    {stock:null,closingNullRows:1},{cost:NaN},{costNonzeroRows:null}]) {
    const rows=mutate(history(),2025,6,row=>({...row,financialDays:financial(1000,40,override)}));
    assert.equal(historicalInventoryDays(rows,2025,6).status,'pending');
  }
  const rows=history(),current=rows.find(row=>row.year===2025&&row.month===6);
  assert.equal(historicalInventoryDays([...rows,current],2025,6).status,'pending');
});

test('COLEGIO and other excluded collections stay out of the numerator and denominator and remain traceable', () => {
  const rows=history().map(row=>({...row,closing:9999,cost:999,
    financialDays:financial(1000,40,{excludedRecords:1,excludedStock:8999,excludedCost:959,excludedCollections:['COLEGIO2006']})}));
  const result=historicalInventoryDays(rows,2025,6);
  assert.equal(result.value,750);
  assert.match(result.reason,/COLEGIO2006/);
  assert.match(result.reason,/8\.999/);
  assert.match(result.reason,/No representa todas las colecciones/);
  assert.match(result.reason,/INVIERNO \+ VERANO/);
});

test('brand totals aggregate identical class stocks and year-to-date costs before dividing', () => {
  const segments=[{label:'CALZADO',history:history(1000,40)},{label:'VESTUARIO',history:history(4000,210)}];
  const initial=structuredClone(segments);
  assert.equal(historicalGroupInventoryDays(segments,2025,6).value,600);
  assert.notEqual(historicalGroupInventoryDays(segments,2025,6).value,
    segments.reduce((sum,s)=>sum+historicalInventoryDays(s.history,2025,6).value,0)/2);
  const plan={included:segments.map(s=>({className:s.label,source:{history:s.history}})),excluded:[]};
  assert.equal(brandHistoricalComparison(plan,2025,6,'days').value,600);
  plan.excluded.push({className:'ACCESORIOS'});
  assert.equal(brandHistoricalComparison(plan,2025,6,'days').status,'pending');
  assert.deepEqual(segments,initial);
});

test('a missing accumulated month in one class blocks the brand instead of shrinking its class pool', () => {
  const segments=[{label:'CALZADO',history:history()},{label:'VESTUARIO',history:history().filter(row=>!(row.year===2025&&row.month===5))}];
  const result=historicalGroupInventoryDays(segments,2025,6);
  assert.equal(result.status,'pending');
  assert.match(result.reason,/VESTUARIO 5\/2025/);
});

test('historical results do not depend on scenario edits; the projected six-month function remains unchanged', () => {
  const rows=history(),before=structuredClone(rows),result=historicalInventoryDays(rows,2025,6);
  const scenario=Array.from({length:7},(_,i)=>({year:2027,month:i+6,closing:1000,cost:40}));
  assert.equal(calculateInventoryDays(scenario,2027,6).currentDays,750);
  scenario[1].cost=80;scenario[0].closing=2000;
  assert.deepEqual(historicalInventoryDays(rows,2025,6),result);
  assert.deepEqual(rows,before);
  assert.notEqual(calculateInventoryDays(scenario,2027,6).currentDays,750);
});

test('read aggregates preserve nulls and signed amounts and do not use repeated DIAS_FINAN values', () => {
  const raw={financialStock:1000000000,financialCost:-40000000,financialRows:2,financialAmbiguousRows:0,
    financialClosingNullRows:0,financialCostNullRows:0,financialClosingNonzeroRows:1,financialCostNonzeroRows:1,
    financialNegativeClosingRows:0,financialNegativeCostRows:1,financialExcludedRows:1,
    financialExcludedStock:500000,financialExcludedCost:100000,
    financialIncludedCollections:['INVIERNO2025','VERANO2025'],financialExcludedCollections:['COLEGIO2006']};
  const result=aggregateFinancialDays([raw],['B/CALZADO']);
  assert.equal(result.stock,1000);assert.equal(result.cost,-40);assert.equal(result.excludedStock,0.5);
  assert.equal(aggregateFinancialDays([{...raw,financialStock:null}],[]).stock,null);
  assert.equal(aggregateFinancialDays([{...raw,financialClosingNullRows:undefined}],[]).closingNullRows,null);
  assert.equal(aggregateFinancialDays([{...raw,financialRows:undefined}],[]),undefined);
  assert.doesNotMatch(FINANCIAL_DAYS_SELECT,/SUM\(DIAS_FINAN\)|AVG\(DIAS_FINAN\)|ABS\(/i);
  assert.match(FINANCIAL_DAYS_SELECT,/%INVIERNO%/);assert.match(FINANCIAL_DAYS_SELECT,/%VERANO%/);
});

test('legacy history values and quality remain unchanged when financial evidence is attached', () => {
  const row={month:1,brand:'B',className:'CALZADO',collections:2,distinctCollections:2,
    opening:1000000000,closing:1000000000,receipts:40000000,cost:40000000,adjustments:0,sales:100000000,
    signalRows:1,salesEvidence:1,receiptsEvidence:1,closingNullRows:0,costNullRows:0,closingNonzeroRows:1,costNonzeroRows:1};
  const raw={financialStock:1000000000,financialCost:40000000,financialRows:2,financialAmbiguousRows:0,
    financialClosingNullRows:0,financialCostNullRows:0,financialClosingNonzeroRows:1,financialCostNonzeroRows:1,
    financialNegativeClosingRows:0,financialNegativeCostRows:0,financialExcludedRows:0,
    financialExcludedStock:null,financialExcludedCost:null,financialIncludedCollections:['INVIERNO2025'],financialExcludedCollections:[]};
  const legacy=consolidateHistory([row],2025,{allBrands:false,allClasses:false});
  const next=consolidateHistory([{...row,...raw}],2025,{allBrands:false,allClasses:false});
  const {financialDays:ignore,...unchanged}=next.rows[0],{financialDays:old,...previous}=legacy.rows[0];
  assert.deepEqual(unchanged,previous);
  assert.equal(ignore.stock,1000);
  const counts=historyDaysEvidence([row],{table,version:'100'});
  assert.equal(counts.costNullRows,0);
});

test('metadata drift remains a pending comparison without changing authentication or credentials', async () => {
  assert.equal(stableHistorySource(table,'100','101').version,null);
  assert.equal(stableHistorySource(table,'100','100').version,'100');
  assert.equal(await readHistoryVersion({},table),null);
});

test('brand reader retains the 100 MB cap, read cache and source version handling', async () => {
  for(const changed of[false,true]){
    let calls=0,meta=0;
    const client={
      dataset(){return{table(){return{async getMetadata(){return[{lastModifiedTime:String(changed&&++meta===2?101:100)}];}};}};},
      async createQueryJob(options){
        calls++;assert.match(options.query,/^\s*SELECT/);assert.equal(options.maximumBytesBilled,'100000000');
        assert.match(options.query,/financialStock/);
        if(options.dryRun)return[{metadata:{statistics:{totalBytesProcessed:'100'}}}];
        return[{async getQueryResults(){return[[{year:2025,month:1,brand:'B',className:'CALZADO',
          collections:1,distinctCollections:1,opening:1000,closing:1000,cost:40,receipts:40,adjustments:0,
          sales:100,signalRows:1,salesEvidence:1,receiptsEvidence:1,nullRows:0,
          closingNullRows:0,costNullRows:0,closingNonzeroRows:1,costNonzeroRows:1}]];},
          async getMetadata(){return[{statistics:{query:{totalBytesProcessed:100,totalBytesBilled:100}}}];}}];
      },
    };
    const read=createBrandPlanReader(client,'us-east4',async()=>({brand:'B',classes:[],snapshotTime:'S',executionDate:null,estimatedBytes:0,processedBytes:0,billedBytes:0}));
    const result=await read('B');
    assert.equal(result.classes[0].history[0].daysEvidence.version,changed?null:'100');
    await read('B');assert.equal(calls,2);
  }
});
