import test from 'node:test';
import assert from 'node:assert/strict';
import { readAccountingMargin, ACCOUNTING_MARGIN_QUERY, ROYALTY_QUERY, HISTORICAL_ROYALTY_QUERY, HISTORICAL_ACCOUNTING_MARGIN_QUERY, MAX_ACCOUNTING_MARGIN_BYTES } from './reader.ts';

const filters = { brand: 'CATERPILLAR', className: 'CALZADO', year: 2026 };
function fixture(rows = []) {
  const state = { calls: [], bytes: 237327034, rows, fail: false };
  const client = { async createQueryJob(options) {
    state.calls.push(options);
    if (state.fail) throw new Error('BigQuery unavailable');
    return options.dryRun ? [{ metadata: { statistics: { totalBytesProcessed: String(state.bytes) } } }]
      : [{ async getQueryResults() { return [state.rows]; } }];
  } };
  return { state, read: (scope = filters) => readAccountingMargin(client, 'us-east4', scope) };
}
const row = (month, value) => ({ month, value, records: 2, scenario: '2026E', executionDate: { value: '2026-11-13' } });

test('query selects REAL, then exact ANOFR, then ANO_E per month, with the latest snapshot per scenario', async () => {
  const { state, read } = fixture([row(1, 925.321745)]);
  const result = await read();
  assert.equal(result.scenario, '2026E');
  assert.equal(result.executionDate, '2026-11-13');
  assert.equal(result.months[0].value, 925.321745);
  assert.equal(result.months[0].scenario, '2026E');
  assert.equal(result.months[0].executionDate, '2026-11-13');
  assert.deepEqual(state.calls[0].params, { brand: 'CATERPILLAR', className: 'CALZADO', scenario: '2026E', forecastScenario: '2026FR', estimateScenario: '2026_E', totalBrand: '__TOTAL_BRAND__' });
  assert.match(ACCOUNTING_MARGIN_QUERY, /WHERE ANO_2 IN \(@scenario, @forecastScenario, @estimateScenario\)/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /\(ANO_2 = @scenario AND ORIGEN_DATO = 'REAL'\) OR ANO_2 IN \(@forecastScenario, @estimateScenario\)/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /ROW_NUMBER\(\) OVER \(PARTITION BY month ORDER BY CASE scenario WHEN @scenario THEN 0 WHEN @forecastScenario THEN 1 ELSE 2 END\) = 1/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /SELECT \* FROM monthly\s+WHERE value IS NOT NULL AND NOT IS_NAN\(value\) AND NOT IS_INF\(value\)\s+QUALIFY/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /SUM\(MARGEN_CONTABILIDAD\) \/ 1000000 AS value/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /FECHA_EJECUCION = MAX\(FECHA_EJECUCION\) OVER \(PARTITION BY ANO_2\)/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /UPPER\(TRIM\(MARCA\)\) = @brand/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /@className = @totalBrand OR UPPER\(TRIM\(CLASE\)\) = @className/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /@className != @totalBrand OR COALESCE\(UPPER\(TRIM\(CLASE\)\), ''\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
  assert.match(HISTORICAL_ACCOUNTING_MARGIN_QUERY, /@className != @totalBrand OR COALESCE\(UPPER\(TRIM\(CLASE\)\), ''\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
  assert.match(ACCOUNTING_MARGIN_QUERY, /GROUP BY MES, ANO_2, FECHA_EJECUCION/);
  assert.ok(!/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b/.test(ACCOUNTING_MARGIN_QUERY));
});

test('royalty uses the Toolbox ROYALTY column with the same source precedence and filters', async () => {
  const calls = [];
  const client = { async createQueryJob(options) {
    calls.push(options);
    return options.dryRun ? [{ metadata: { statistics: { totalBytesProcessed: '100' } } }]
      : [{ async getQueryResults() { return [[row(1, -2.5), row(2, 0)]]; } }];
  } };
  const result = await readAccountingMargin(client, 'us-east4', filters, 'royalty');
  assert.match(ROYALTY_QUERY, /SUM\(ROYALTY\) \/ 1000000 AS value/);
  assert.doesNotMatch(ROYALTY_QUERY, /SUM\(MARGEN_CONTABILIDAD\)/);
  assert.equal(calls[1].query, ROYALTY_QUERY);
  assert.equal(result.months[0].value, -2.5);
  assert.equal(result.months[1].value, 0);
});

test('historical royalty uses the same plain year scenario and execution selection as historical sales', async () => {
  for (const year of [2024, 2025]) {
    const calls = [];
    const client = { async createQueryJob(options) {
      calls.push(options);
      return options.dryRun ? [{ metadata: { statistics: { totalBytesProcessed: '100' } } }]
        : [{ async getQueryResults() { return [[{ ...row(1, -12.5), scenario: String(year) }, { ...row(2, 0), scenario: String(year) }]]; } }];
    } };
    const result = await readAccountingMargin(client, 'us-east4', { ...filters, year }, 'royalty');
    assert.equal(calls[1].query, HISTORICAL_ROYALTY_QUERY);
    assert.equal(calls[1].params.scenario, String(year));
    assert.equal(calls[1].params.year, year);
    assert.match(HISTORICAL_ROYALTY_QUERY, /SAFE_CAST\(ANO AS INT64\) = @year AND ANO_2 = @scenario/);
    assert.doesNotMatch(HISTORICAL_ROYALTY_QUERY, /ORIGEN_DATO/);
    assert.equal(result.months[0].scenario, String(year));
    assert.equal(result.months[0].value, -12.5);
    assert.equal(result.months[1].value, 0);
    assert.equal(result.months[2].value, null);
  }
});

test('historical accounting comparisons read plain 2024 and 2025 scenarios', async () => {
  for (const year of [2024, 2025]) {
    const calls = [];
    const client = { async createQueryJob(options) {
      calls.push(options);
      return options.dryRun ? [{ metadata: { statistics: { totalBytesProcessed: '100' } } }]
        : [{ async getQueryResults() { return [[{ ...row(1, 25), scenario: String(year) }]]; } }];
    } };
    const result = await readAccountingMargin(client, 'us-east4', { ...filters, year }, 'accounting-margin', true);
    assert.equal(calls[1].query, HISTORICAL_ACCOUNTING_MARGIN_QUERY);
    assert.equal(calls[1].params.scenario, String(year));
    assert.match(calls[1].query, /SUM\(MARGEN_CONTABILIDAD\)/);
    assert.equal(result.months[0].value, 25);
    assert.equal(result.months[0].scenario, String(year));
  }
});

test('missing months and all-null sums stay null; zero, negative amounts and full precision survive reading', async () => {
  const { read } = fixture([row(1, 0), row(2, -123.456789012), row(4, null)]);
  const result = await read();
  assert.equal(result.months.length, 12);
  assert.equal(result.months[0].value, 0);
  assert.equal(result.months[1].value, -123.456789012);
  assert.deepEqual(result.months[2], { month: 3, value: null, records: 0, scenario: null, executionDate: null });
  assert.equal(result.months[3].value, null);
  assert.ok((await fixture().read()).months.every(month => month.value === null));
});

test('year changes parameterize all three exact scenario suffixes and Total marca aggregates all its classes', async () => {
  for (const year of [2024, 2025, 2026, 2027, 2028, 2029]) {
    for (const className of ['CALZADO', '__TOTAL_BRAND__']) {
      const { state, read } = fixture([
        { ...row(1, 0), scenario: `${year}E` },
        { ...row(11, year + 0.125), scenario: `${year}FR`, executionDate: '2026-11-18' },
        { ...row(12, year + 0.25), scenario: `${year}_E`, executionDate: '2026-11-17' },
      ]);
      const result = await read({ ...filters, year, className });
      assert.equal(state.calls[1].params.scenario, `${year}E`);
      assert.equal(state.calls[1].params.forecastScenario, `${year}FR`);
      assert.equal(state.calls[1].params.estimateScenario, `${year}_E`);
      assert.equal(state.calls[1].params.className, className);
      assert.equal(state.calls[1].maximumBytesBilled, String(MAX_ACCOUNTING_MARGIN_BYTES));
      assert.equal(result.year, year);
      assert.equal(result.months[0].scenario, `${year}E`);
      assert.equal(result.months[0].value, 0);
      assert.equal(result.months[10].scenario, `${year}FR`);
      assert.equal(result.months[10].value, year + 0.125);
      assert.equal(result.months[11].scenario, `${year}_E`);
      assert.equal(result.months[11].value, year + 0.25);
      assert.equal(result.months[1].value, null);
    }
  }
  await assert.rejects(fixture([{ ...row(11, 1), scenario: '2027FR' }]).read({ ...filters, year: 2028 }), error => error.status === 502);
});

test('future years with only ANO_E keep all twelve monthly amounts, true zeros and the actual estimate execution date', async () => {
  for (const year of [2027, 2028, 2029]) {
    const { read } = fixture(Array.from({ length: 12 }, (_, index) => ({ ...row(index + 1, index === 0 ? 0 : 123.456789012),
      scenario: `${year}_E`, executionDate: '2026-11-18' })));
    const result = await read({ ...filters, year });
    assert.equal(result.scenario, `${year}E`);
    assert.equal(result.executionDate, '2026-11-18');
    assert.equal(result.months[0].value, 0);
    assert.equal(result.months[11].value, 123.456789012);
    assert.ok(result.months.every(point => point.scenario === `${year}_E`));
  }
});

test('November and December forecast margins retain their own execution date; a real zero remains a valid value', async () => {
  const { read } = fixture([row(10, 0),
    { ...row(11, 925.123456789), scenario: '2026FR', executionDate: '2026-11-17' },
    { ...row(12, 1234.567891234), scenario: '2026FR', executionDate: '2026-11-17' }]);
  const result = await read();
  assert.equal(result.months[9].value, 0);
  assert.equal(result.months[9].scenario, '2026E');
  assert.equal(result.months[10].value, 925.123456789);
  assert.equal(result.months[11].value, 1234.567891234);
  assert.equal(result.months[10].scenario, '2026FR');
  assert.equal(result.months[11].executionDate, '2026-11-17');
  const forecastOnly = await fixture([{ ...row(11, 5), scenario: '2026FR' }]).read();
  assert.equal(forecastOnly.months[10].value, 5);
  assert.equal(forecastOnly.executionDate, '2026-11-13');
});

test('oversized scans, duplicate months and conflicting execution dates fail instead of showing misleading amounts', async () => {
  const oversized = fixture(); oversized.state.bytes = MAX_ACCOUNTING_MARGIN_BYTES + 1;
  await assert.rejects(oversized.read(), error => error.status === 413);
  assert.equal(oversized.state.calls.length, 1);
  await assert.rejects(fixture([row(1, 10), row(1, 20)]).read(), error => error.status === 502);
  await assert.rejects(fixture([row(1, 10), { ...row(2, 20), executionDate: '2026-11-12' }]).read(), error => error.status === 502);
  await assert.rejects(fixture([{ ...row(11, 10), scenario: '2026_P' }]).read(), error => error.status === 502);
  const failing = fixture(); failing.state.fail = true;
  await assert.rejects(failing.read(), /BigQuery unavailable/);
});
