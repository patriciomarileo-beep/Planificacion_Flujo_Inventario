import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });

test('BigQuery executes real save/read/replacement/conflict SQL using an isolated temporary table', { skip: process.env.RUN_BIGQUERY_INTEGRATION !== '1', timeout: 90_000 }, async () => {
  const nextEnv = (await import('@next/env')).default;
  const { BigQuery } = await import('@google-cloud/bigquery');
  const { ANNUAL_PLAN_TABLE, ANNUAL_RECEIPT_COLLECTION_TABLE } = await import('./inventory-annual-plan.ts');
  const { createAnnualPlanStore } = await import('./inventory-annual-plan-store.ts');
  nextEnv.loadEnvConfig(process.cwd());
  const client = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT });
  const location = process.env.BIGQUERY_LOCATION || 'us-east4';
  const filters = { year: 2027, brand: 'VALIDACION_TEMPORAL', className: 'CALZADO' };
  const months = Array.from({ length: 12 }, (_, index) => ({ year: 2027, month: index + 1, phase: 'projection', readOnly: false,
    opening: 100, sales: index ? 100.123456789 : null, margin: index ? 40 : null, cost: index ? 60 : null,
    closing: index ? -10 : null, receipts: 0, adjustments: -20, previousYearSales: 80, variation: index ? 25 : null,
    inventoryDays: index ? -5 : null, coverageDays: null, gmroi: null,
    salesOrigin: 'Validación temporal', receiptsOrigin: 'Validación temporal', missing: index ? [] : ['venta'] }));
  months[1].margin = (1 - months[1].cost / months[1].sales) * 100;
  months[2].gmroi = 2.644000718202;
  months[11].receiptCollectionDetails = [
    { collection: 'VERANO 2026', value: 21.773733, sources: ['REPORTE_ACUMULATIVO_E'] },
    { collection: 'INVIERNO 2027', value: 809.547992, sources: ['REPORTE_ACUMULATIVO_E'] },
  ];
  months[1].businessDetails = [{ name: 'ONLINE', sales: months[1].sales, cost: months[1].cost,
    margin: months[1].margin, drafts: { sales: String(months[1].sales) } }];
  // Generate the exact application SQL. Only the destination is substituted with a temporary table.
  const calls = [];
  const store = createAnnualPlanStore({ async query(options) { calls.push(options); return [[]]; } }, location);
  const first = await store.save(filters, months, { email: 'validation@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  await store.save({ ...filters, className: 'ACCESORIOS' }, months, { email: 'validation@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, null);
  const changed = months.map(row => ({ ...row, receipts: 88.5 }));
  const latest = await store.save(filters, changed, { email: 'validation@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, first.id);
  await store.save(filters, months, { email: 'validation@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' }, first.id); // This stale revision must fail.
  await store.read(filters); // Its SELECT is executed at the end of the script.
  const params = {};
  const sql = calls.map((call, index) => {
    for (const [key, value] of Object.entries(call.params)) params[`s${index}_${key}`] = value;
    return call.query.replaceAll('`forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY`', 'audit_validation').replaceAll('`' + ANNUAL_PLAN_TABLE + '`', 'annual_plan_validation').replaceAll('`' + ANNUAL_RECEIPT_COLLECTION_TABLE + '`', 'collection_validation')
      .replace(/@(\w+)/g, (_, key) => `@s${index}_${key}`);
  });
  const query = `
    CREATE TEMP TABLE audit_validation AS SELECT * FROM \`forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY\` WHERE FALSE;
    CREATE TEMP TABLE annual_plan_validation AS SELECT * FROM \`${ANNUAL_PLAN_TABLE}\` WHERE FALSE;
    CREATE TEMP TABLE collection_validation (ANIO INT64, MES INT64, MARCA STRING, CLASE STRING, COLECCION STRING, INGRESO_MM_CLP FLOAT64, FUENTES ARRAY<STRING>, ID_GUARDADO STRING, ACTUALIZADO_EN TIMESTAMP, ACTUALIZADO_POR STRING);
    ${sql[0]}
    ASSERT (SELECT COUNT(*) = 12 FROM annual_plan_validation) AS 'first_save';
    ASSERT (SELECT VENTA_NETA IS NULL AND STOCK_FINAL IS NULL AND INGRESOS_PREVISTOS = 0 FROM annual_plan_validation WHERE MES = 1) AS 'nulls_and_zero';
    ASSERT (SELECT VENTA_NETA = 100.123456789 FROM annual_plan_validation WHERE MES = 2) AS 'precision';
    ASSERT (SELECT GMROI = CAST('2.644000718202' AS FLOAT64) FROM annual_plan_validation WHERE MES = 3) AS 'wide_decimal_preserved';
    ASSERT (SELECT JSON_VALUE(DETALLE_JSON, '$.receiptCollectionDetails[0].collection') = 'VERANO 2026' AND CAST(JSON_VALUE(DETALLE_JSON, '$.receiptCollectionDetails[0].value') AS FLOAT64) = 21.773733 FROM annual_plan_validation WHERE MES = 12) AS 'receipt_collection_saved';
    ASSERT (SELECT COUNT(*) = 2 AND SUM(INGRESO_MM_CLP) = 831.321725 FROM collection_validation WHERE MES = 12) AS 'collection_table_saved';
    ASSERT (SELECT CAST(JSON_VALUE(datos_nuevos, '$.meses[2].gmroi') AS FLOAT64) = CAST('2.644000718202' AS FLOAT64) FROM audit_validation WHERE registro_id = @s0_id) AS 'audit_wide_decimal';
    ${sql[1]}
    ${sql[2]}
    ASSERT (SELECT COUNT(*) = 24 FROM annual_plan_validation) AS 'no_duplicates';
    ASSERT (SELECT COUNT(*) = 4 FROM collection_validation) AS 'collection_replaced_per_class';
    ASSERT (SELECT COUNT(*) = 3 AND COUNTIF(usuario_email = 'validation@forus.cl' AND usuario_id = 'test-person' AND estado = 'EXITO') = 3 FROM audit_validation) AS 'audit_identity';
    ASSERT (SELECT JSON_VALUE(datos_anteriores, '$[0].INGRESOS_PREVISTOS') = '0' AND JSON_VALUE(datos_nuevos, '$.meses[0].receipts') = '88.5' FROM audit_validation WHERE registro_id = @s2_id) AS 'audit_before_after';
    ASSERT (SELECT COUNTIF(INGRESOS_PREVISTOS = 0) = 12 FROM annual_plan_validation WHERE CLASE = 'ACCESORIOS') AS 'scope_isolation';
    BEGIN
      ${sql[3]}
      RAISE USING MESSAGE = 'stale_write_was_accepted';
    EXCEPTION WHEN ERROR THEN
      ROLLBACK TRANSACTION;
      ASSERT CONTAINS_SUBSTR(@@error.message, 'ANNUAL_PLAN_CONFLICT') AS 'stale_write_rejected';
    END;
    ${sql[4]}
  `;
  const [rows] = await client.query({ query, params, location, maximumBytesBilled: '1000000000' });
  assert.equal(rows.length, 12); assert.ok(rows.every(row => row.ID_GUARDADO === latest.id && row.INGRESOS_PREVISTOS === 88.5));
  const restored = await createAnnualPlanStore({ async query() { return [rows]; } }).read(filters);
  assert.equal(restored.months[0].sales, null); assert.equal(restored.months[1].sales, 100.123456789);
  assert.equal(restored.months[0].receipts, 88.5); assert.equal(restored.months[1].closing, -10);
  assert.deepEqual(restored.months[1].businessDetails, months[1].businessDetails);
  assert.deepEqual(restored.months[11].receiptCollectionDetails, months[11].receiptCollectionDetails);
  // Confirm the actual destination is readable; validation never writes fixture rows there.
  assert.equal(await createAnnualPlanStore(client, location).read(filters), null);
  await client.query({ location, maximumBytesBilled: '1000000000',
    query: `BEGIN TRANSACTION; DELETE FROM \`${ANNUAL_PLAN_TABLE}\`
      WHERE ANIO = @year AND MARCA = @brand AND CLASE = @className AND FALSE; ROLLBACK TRANSACTION;`, params: filters });
});
