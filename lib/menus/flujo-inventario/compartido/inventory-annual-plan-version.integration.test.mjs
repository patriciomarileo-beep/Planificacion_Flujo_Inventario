import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolveTypeScriptImport } from '../../../../scripts/compartido/resolve-typescript-import.mjs';
registerHooks({ resolve: resolveTypeScriptImport });

test('BigQuery executes version inserts and history queries using a temporary table and preserves both snapshots', {
  skip: process.env.RUN_BIGQUERY_INTEGRATION !== '1', timeout: 90_000,
}, async () => {
  (await import('@next/env')).default.loadEnvConfig(process.cwd());
  const { BigQuery } = await import('@google-cloud/bigquery');
  const { ANNUAL_PLAN_VERSION_TABLE, ANNUAL_VERSION_COLLECTION_TABLE } = await import('./inventory-annual-plan-version.ts');
  const { createAnnualPlanVersionStore } = await import('./inventory-annual-plan-version-store.ts');
  const client = new BigQuery({ projectId: 'forus-analitica-test-datalake' });
  const location = process.env.BIGQUERY_LOCATION || 'us-east4';
  const filters = { year: 2027, brand: 'VALIDACION_TEMPORAL', className: 'CALZADO' };
  const months = Array.from({ length: 12 }, (_, i) => ({ year: 2027, month: i + 1, phase: 'projection',
    opening: 100, sales: i ? 100.123456789 : null, margin: 40, receipts: 0, cost: 60, closing: -20,
    adjustments: -30, previousYearSales: 80, variation: 25, inventoryDays: -10, coverageDays: null, gmroi: null,
    accountingMarginAmount: -5, accountingMarginPct: i ? -5 : null, salesOrigin: 'Manual', receiptsOrigin: 'Toolbox', missing: [] }));
  months[2].gmroi = 2.644000718202;
  months[11].receiptCollectionDetails = [{ collection: 'VERANO 2026', value: 21.773733, sources: ['REPORTE_ACUMULATIVO_E'] }];
  const calls = [];
  const store = createAnnualPlanVersionStore({ async query(options) { calls.push(options); return [[]]; } });
  const first = await store.save(filters, months, 'Versión inicial', { email: 'first@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' });
  const second = await store.save(filters, months.map(point => ({ ...point, receipts: 123.456789,
    ...(point.month === 12 ? { receiptCollectionDetails: [{ collection: 'VERANO 2026', value: 90.123456, sources: ['REPORTE_ACUMULATIVO_E'] }] } : {}) })), 'Revisión\nDiciembre', { email: 'second@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' });
  await store.save({ ...filters, year: 2028 }, months.map(point => ({ ...point, year: 2028 })), 'Otro año', { email: 'first@forus.cl', personId: 'test-person', role: 'PLANIFICADOR FINANCIERO' });
  await store.list(filters);
  await store.read(filters, first.id);
  const params = {};
  const sql = calls.map((call, index) => {
    for (const [key, value] of Object.entries(call.params)) params[`v${index}_${key}`] = value;
    return call.query.replaceAll('`forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY`', 'audit_validation').replaceAll('`' + ANNUAL_PLAN_VERSION_TABLE + '`', 'version_validation').replaceAll('`' + ANNUAL_VERSION_COLLECTION_TABLE + '`', 'version_collection_validation')
      .replace(/@(\w+)/g, (_, key) => `@v${index}_${key}`);
  });
  const [rows] = await client.query({ location, maximumBytesBilled: '1000000000', params, query: `
    CREATE TEMP TABLE audit_validation AS SELECT * FROM \`forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY\` WHERE FALSE;
    CREATE TEMP TABLE version_validation AS SELECT * FROM \`${ANNUAL_PLAN_VERSION_TABLE}\` WHERE FALSE;
    CREATE TEMP TABLE version_collection_validation (ANIO INT64, MES INT64, MARCA STRING, CLASE STRING, COLECCION STRING, INGRESO_MM_CLP FLOAT64, FUENTES ARRAY<STRING>, ID_VERSION STRING, CREADO_EN TIMESTAMP, CREADO_POR STRING);
    ${sql[0]} ${sql[1]} ${sql[2]}
    ASSERT (SELECT COUNT(*) = 36 FROM version_validation) AS 'all_versions_retained';
    ASSERT (SELECT COUNT(*) = 3 FROM version_collection_validation) AS 'all_version_collections_retained';
    ASSERT (SELECT COUNT(*) = 1 AND LOGICAL_AND(INGRESO_MM_CLP = 21.773733) FROM version_collection_validation WHERE ID_VERSION = @v0_id AND MES = 12) AS 'first_collection_unchanged';
    ASSERT (SELECT COUNT(*) = 1 AND LOGICAL_AND(INGRESO_MM_CLP = 90.123456) FROM version_collection_validation WHERE ID_VERSION = @v1_id AND MES = 12) AS 'second_collection_independent';
    ASSERT (SELECT COUNT(*) = 3 AND COUNTIF(usuario_id = 'test-person' AND estado = 'EXITO') = 3 FROM audit_validation) AS 'version_audit';
    ASSERT (SELECT JSON_VALUE(datos_nuevos, '$.meses[0].receipts') = '123.456789' FROM audit_validation WHERE registro_id = @v1_id) AS 'version_audit_values';
    ASSERT (SELECT COUNT(*) = 12 FROM version_validation WHERE ID_VERSION = @v0_id AND INGRESOS_PREVISTOS = 0) AS 'first_unchanged';
    ASSERT (SELECT COUNT(*) = 12 FROM version_validation WHERE ID_VERSION = @v1_id AND INGRESOS_PREVISTOS = 123.456789) AS 'second_independent';
    ASSERT (SELECT VENTA_NETA IS NULL AND MARGEN_CONTABLE_PCT IS NULL FROM version_validation WHERE ID_VERSION = @v0_id AND MES = 1) AS 'pending_values';
    ASSERT (SELECT VENTA_NETA = 100.123456789 AND STOCK_FINAL = -20 FROM version_validation WHERE ID_VERSION = @v0_id AND MES = 2) AS 'precision_and_sign';
    ASSERT (SELECT GMROI = CAST('2.644000718202' AS FLOAT64) FROM version_validation WHERE ID_VERSION = @v0_id AND MES = 3) AS 'wide_decimal_preserved';
    ASSERT (SELECT CAST(JSON_VALUE(datos_nuevos, '$.meses[2].gmroi') AS FLOAT64) = CAST('2.644000718202' AS FLOAT64) FROM audit_validation WHERE registro_id = @v0_id) AS 'audit_wide_decimal';
    SELECT ARRAY(SELECT AS STRUCT * FROM (${sql[3]})) AS versions,
      ARRAY(SELECT AS STRUCT * FROM (${sql[4]})) AS records
  ` });
  const restored = await createAnnualPlanVersionStore({ async query() { return [rows[0].versions]; } }).list(filters);
  assert.equal(restored.length, 2);
  assert.deepEqual(new Set(restored.map(version => version.id)), new Set([first.id, second.id]));
  assert.equal(restored.find(version => version.id === first.id).createdBy, 'first@forus.cl');
  assert.equal(restored.find(version => version.id === second.id).description, 'Revisión\nDiciembre');
  const selected = await createAnnualPlanVersionStore({ async query() { return [rows[0].records]; } }).read(filters, first.id);
  assert.equal(selected.id, first.id); assert.equal(selected.createdBy, 'first@forus.cl');
  assert.equal(selected.months[0].sales, null); assert.equal(selected.months[1].sales, 100.123456789);
  assert.equal(selected.months[11].receipts, 0); assert.equal(selected.months[11].closing, -20);
  assert.deepEqual(selected.months[11].receiptCollectionDetails, months[11].receiptCollectionDetails);
  await client.query({ location, maximumBytesBilled: '1000000000', query: `
    BEGIN TRANSACTION;
    INSERT INTO \`${ANNUAL_PLAN_VERSION_TABLE}\` SELECT * FROM \`${ANNUAL_PLAN_VERSION_TABLE}\` WHERE FALSE;
    ROLLBACK TRANSACTION;
  ` });
});
