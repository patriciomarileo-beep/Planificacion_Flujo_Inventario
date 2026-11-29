import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s, c, next) { try { return next(s, c); } catch (error) {
  if (s.startsWith('.') && c.parentURL) { const u = new URL(s + '.ts', c.parentURL); if (existsSync(u)) return { url: u.href, shortCircuit: true }; } throw error;
} } });
const { generalProjectedGmroi: calculate } = await import('./general-projected-gmroi.ts');
const { generalHistoricalRatios } = await import('./general-historical-ratios.ts');
const { generalCoverageDays } = await import('./planning-coverage-adapter.ts');
const { historicalMeanReceiptProjection } = await import('./general-receipt-forecast.ts');
const { automaticFinancialContext } = await import('./automatic-financial-context.ts');
const { simulateInventory } = await import('./projection-model.ts');
const { scenarioYearMonths } = await import('./scenario-year.ts');
const { v2CommercialValues } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const { readAccountingMargin } = await import('../../../../app/api/(flujo-inventario)/(planificacion)/inventory-accounting-margin/reader.ts');
function fixture() {
  // Full captured HTTP reader responses: per-month E/FR scenarios, counts, dates, revisions and original financial evidence.
  const f = JSON.parse(readFileSync(new URL('./general-receipt-forecast.fixture.json', import.meta.url), 'utf8'));
  const scope = { brand: f.accounting.brand, className: f.accounting.className, year: 2026 };
  const history = Object.values(f.histories).flatMap(h => h.rows.map(r => ({ ...r, source: h.source, margin: 0 })));
  const sourced = v2CommercialValues(f.commercial['2026'], scope);
  const forecast = historicalMeanReceiptProjection(scope, history, { ready: true,
    historyVersion: JSON.parse(f.histories['2026'].cacheVersion).history,
    sourceModifiedAt: new Date(Number(history[0].daysEvidence.version)).toISOString() });
  const context = automaticFinancialContext(history, 2026);
  const sim = simulateInventory(context, { originalSourcesOnly: true, startAfter: { year: 2026, month: 9 },
    period: { startYear: 2026, endYear: 2026 }, growth: 0, margin: null, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {},
    sourcedSales: sourced.sales, sourcedCosts: sourced.costs, sourcedMargins: sourced.margins, generalReceiptForecast: forecast });
  const rows = scenarioYearMonths(sim.months, history, 2026, sourced.sales, sourced.costs, sourced.margins, true);
  return { scope, history, rows, accounting: f.accounting, commercial: f.commercial['2026'], budget: f.budget, sources: f.sources };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' != ' + b);
const point = (f, m = 10) => f.accounting.months.find(p => p.month === m);
function freeze(o) { if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(freeze); } return o; }
test('original captured reader contract includes October REAL and November/December FORECAST with matching revisions and records', () => {
  const f = fixture(); assert.equal(f.accounting.months.length, 12);
  assert.equal(f.accounting.cacheVersion, f.commercial.cacheVersion);
  assert.deepEqual(f.accounting.months.slice(9).map(p => [p.scenario, p.records]), [['2026E', 454], ['2026FR', 49], ['2026FR', 49]]);
  assert.ok(f.sources.some(s => s.path.includes('gtc-historical-accounting-margin-v1') && s.sha256.length === 64));
  const result = calculate(f); [2.1730, 2.1753, 2.2316].forEach((value, i) => assert.ok(Math.abs(result[i + 9].indicator.value - value) < .00005));
});
test('replays the unchanged original reader mapping before the adapter, using only captured selected monthly values and a fake BigQuery client', async () => {
  const f = fixture(), calls = [];
  // SQL-result shape reconstructed from the captured response; not a new source capture or a real query.
  const raw = f.accounting.months.map(p => ({ ...p, executionDate: { value: p.executionDate } }));
  const client = { async createQueryJob(options) { calls.push(options); return options.dryRun
    ? [{ metadata: { statistics: { totalBytesProcessed: '0' } } }] : [{ async getQueryResults() { return [raw]; } }]; } };
  const parsed = await readAccountingMargin(client, 'us-east4', f.scope);
  assert.deepEqual(parsed, Object.fromEntries(Object.entries(f.accounting).filter(([k]) => k !== 'cacheVersion')));
  const result = calculate({ ...f, accounting: { ...parsed, cacheVersion: f.accounting.cacheVersion } });
  assert.deepEqual(result, calculate(f)); assert.equal(calls.length, 2); assert.equal(calls[0].dryRun, true);
});
test('all twelve GMROI values use the accounting amounts, mean closing stocks and original annualization without rounding', () => {
  const f = fixture(), result = calculate(f); let margin = 0, stocks = 0;
  result.forEach(({ month, indicator }) => {
    margin += point(f, month).value; stocks += f.rows[month - 1].closing;
    near(indicator.cumulativeMargin, margin); near(indicator.annualizedMargin, margin * 12 / month);
    near(indicator.averageStock, stocks / month); near(indicator.value, margin * 12 / stocks);
    assert.equal(indicator.status, 'available');
  });
  assert.notEqual(result[9].indicator.cumulativeMargin, f.rows.slice(0, 10).reduce((n, r) => n + r.sales - r.cost, 0));
});
test('January–September retain the exact historical indicator objects and original inputs are immutable', () => {
  const f = freeze(fixture()), before = JSON.stringify(f), history = generalHistoricalRatios(f), coverage = generalCoverageDays(f, history);
  const result = calculate(f, history, coverage);
  result.slice(0, 9).forEach((p, i) => assert.equal(p.indicator, history[i].gmroi));
  assert.deepEqual(generalCoverageDays(f), coverage); assert.equal(JSON.stringify(f), before);
});
test('GMROI does not depend on the availability of a 2027 coverage horizon', () => {
  const f = fixture(), before = calculate(f); f.budget = null;
  assert.deepEqual(calculate(f).map(p => p.indicator.value), before.map(p => p.indicator.value));
});
for (const [label, change] of [
  ['missing margin', f => point(f).value = null], ['absent month', f => f.accounting.months.splice(9, 1)],
  ['nonfinite margin', f => point(f).value = Infinity], ['duplicated month', f => f.accounting.months.push({ ...point(f) })],
  ['unverified records', f => point(f).records = 0], ['incompatible record universe', f => point(f).records++],
  ['wrong accounting context', f => f.accounting.className = 'OTHER'], ['wrong source', f => f.accounting.source = 'simulation'],
  ['wrong source table', f => f.accounting.table = 'unapproved'], ['different revision', f => f.accounting.cacheVersion = '{"toolbox":"other"}'],
  ['unverifiable revision', f => f.accounting.cacheVersion = '{}'], ['wrong execution', f => point(f).executionDate = '2026-11-27'],
  ['estimate instead of REAL', f => point(f).scenario = '2026_E'], ['FORECAST instead of REAL', f => point(f).scenario = '2026FR'],
  ['changed sheet sales', f => f.rows[9].sales++], ['changed sheet cost', f => f.rows[9].cost++],
  ['missing stock', f => f.rows[9].closing = null], ['broken stock continuity', f => f.rows[9].opening++],
  ['unverified estimation policy', f => f.rows[9].receiptEstimateMethod = undefined], ['nonzero adjustment', f => f.rows[9].adjustments = 1],
  ['missing historical margin', f => point(f, 6).value = null], ['missing historical stock', f => f.rows[5].closing = null],
  ['partial historical stock', f => f.history.find(r => r.year === 2026 && r.month === 6).daysEvidence.segmentsComplete = false],
  ['accounting source error', f => f.accountingError = 'Fuente contable no disponible'],
]) test(label + ' keeps future cumulative GMROI pending without altering financial inputs', () => {
  const f = fixture(); change(f); const before = JSON.stringify(f), result = calculate(f);
  assert.ok(result.slice(9).every(p => p.indicator.value === null)); assert.equal(JSON.stringify(f), before);
});
for (const month of [11, 12]) test('invalid FORECAST in ' + month + ' affects that month and later accumulations only', () => {
  const f = fixture(); point(f, month).scenario = '2026_E'; const r = calculate(f);
  assert.ok(r.slice(9, month - 1).every(p => p.indicator.value !== null)); assert.ok(r.slice(month - 1).every(p => p.indicator.value === null));
});
test('REAL in November cannot silently replace the authorized FORECAST accounting scenario', () => {
  const f = fixture(); point(f, 11).scenario = '2026E'; assert.equal(calculate(f)[10].indicator.value, null);
});
test('zero and negative accounting margins retain their signed meanings; unknown is not zero', () => {
  const f = fixture(); point(f).value = 0; assert.ok(calculate(f)[9].indicator.value > 0);
  f.accounting.months.forEach(p => p.value = 0); assert.equal(calculate(f)[11].indicator.value, 0);
  f.accounting.months.forEach(p => p.value = -1); assert.ok(calculate(f)[11].indicator.value < 0);
  point(f).value = null; assert.equal(calculate(f)[9].indicator.value, null);
});
test('source-level execution mismatches and incomplete commercial months are rejected', () => {
  const f = fixture(); f.commercial.scenarios.find(s => s.scenario === '2026FR').executionDate = '2026-11-27';
  assert.ok(calculate(f).slice(9).every(p => p.indicator.value === null));
  const g = fixture(); g.commercial.scenarios.find(s => s.scenario === '2026E').months[9].nullCostRecords++;
  assert.equal(calculate(g)[9].indicator.value, null);
});
test('unsupported context and 2027 callers stay outside the adapter', () => {
  const f = fixture(); assert.equal(calculate({ ...f, scope: undefined }), null);
  assert.equal(calculate({ ...f, scope: { ...f.scope, year: 2027 } }), null);
  assert.equal(calculate({ ...f, scope: { ...f.scope, className: '__TOTAL_BRAND__' } }), null);
});
test('June and December period cells consume the same calculated monthly cell and preserve one-decimal ratio formatting', () => {
  const source = readFileSync(new URL('../planificacion/flujo-inventario-gtc-planificacion.tsx', import.meta.url), 'utf8');
  assert.match(source, /generalProjectedGmroi\(ratioInputs, historicalRatios, coverage\)/);
  assert.match(source, /indicator.days \|\| gmroi \? \{ 1: ratioCell\(indicator.id,6\).*2: ratioCell\(indicator.id,12\).*year: ratioCell\(indicator.id,12\)/);
  assert.match(source, /'days' : 'ratio'/);
});
test('projected provenance identifies accounting REAL/FORECAST and estimated closing stock instead of commercial margin', () => {
  const r = calculate(fixture())[11].indicator; assert.match(r.description, /MARGEN_CONTABILIDAD REAL.*FORECAST.*Stocks futuros proyectados con M2.*Revisión Toolbox/);
});
