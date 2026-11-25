import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const inventory = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const schema = ['MARCA', 'CLASE', 'COLECCION'].map(name => ({ name, type: 'STRING' })).concat(
  ['ANIO', 'MES'].map(name => ({ name, type: 'INTEGER' })),
  ['STOCK_FINAL_VNUEVO', 'VENTA_NETA', 'COSTO', 'CTO_ACUM_INGRESO', 'DIAS_FINAN'].map(name => ({ name, type: 'FLOAT' })),
);
const calls = [];
globalThis.__scopedDashboardTest = { calls, schema };
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) return next(pathToFileURL(path.join(process.cwd(), specifier.slice(2) + '.ts')).href, context);
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.replaceAll('\\', '/').includes('/@google-cloud/bigquery/')) return { format: 'module', shortCircuit: true,
      source: `export class BigQuery {
        dataset(){return {table(){return {async getMetadata(){return [{etag:'test-v1',lastModifiedTime:'1',schema:{fields:globalThis.__scopedDashboardTest.schema}}];}};}};}
        async query(options){globalThis.__scopedDashboardTest.calls.push(options);
          if(options.query.includes('SELECT DISTINCT CAST'))return [[{value:'KEDS'},{value:'ROCKFORD'}]];
          return [[]];
        }
      }` };
    return next(url, context);
  },
});
const { getFlujoInventario } = await import('../resumen-ejecutivo/bigquery.ts');
function financialQueries() {
  return calls.filter(call => /AS total_rows|AS initial_no_collection_amount|AS approved_budget_amount|SELECT `MARCA`|SUM\(SAFE_CAST/.test(call.query));
}
test('executive, OTB budget and summary SQL all enforce the same brand scope', async () => {
  const response = await getFlujoInventario('test@forus.cl', {}, ['KEDS']);
  assert.deepEqual(response.filterOptions.marcas, ['KEDS']);
  const queries = financialQueries();
  assert.ok(queries.length >= 5);
  assert.ok(queries.some(call => call.query.includes('AS initial_no_collection_amount')));
  assert.ok(queries.some(call => call.query.includes('AS approved_budget_amount')));
  for (const call of queries) {
    assert.match(call.query, /IN UNNEST\(@allowedBrands\)/);
    assert.deepEqual(call.params.allowedBrands, ['KEDS']);
  }
});
test('different authorized brand sets do not reuse another scope response', async () => {
  calls.length = 0;
  const response = await getFlujoInventario('other@forus.cl', {}, ['ROCKFORD']);
  assert.deepEqual(response.filterOptions.marcas, ['ROCKFORD']);
  assert.ok(financialQueries().length);
  assert.ok(financialQueries().every(call => call.params.allowedBrands?.join() === 'ROCKFORD'));
});
test('an unassigned analyst receives no brand options and every financial query matches no rows', async () => {
  calls.length = 0;
  const response = await getFlujoInventario('empty@forus.cl', {}, []);
  assert.deepEqual(response.filterOptions.marcas, []);
  assert.ok(financialQueries().length);
  assert.ok(financialQueries().every(call => call.query.includes('FALSE')));
  assert.ok(financialQueries().every(call => !('allowedBrands' in call.params)));
});
