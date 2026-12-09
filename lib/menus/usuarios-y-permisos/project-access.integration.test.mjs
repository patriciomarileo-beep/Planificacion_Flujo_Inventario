import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });

test('BigQuery executes assignment insert, update and stale-write rejection in a temporary table', {
  skip: process.env.RUN_BIGQUERY_INTEGRATION !== '1', timeout: 90_000,
}, async () => {
  const nextEnv = (await import('@next/env')).default;
  const { BigQuery } = await import('@google-cloud/bigquery');
  const { createProjectAccessStore } = await import('./project-access-store.ts');
  const { PROJECT_ACCESS_TABLE } = await import('./project-access-table.ts');
  nextEnv.loadEnvConfig(process.cwd());
  const calls = [];
  let revision = null;
  const store = createProjectAccessStore({ async query(options) {
    if (options.query.startsWith('BEGIN TRANSACTION')) { calls.push(options); return [[]]; }
    if (options.query.includes('SELECT DISTINCT UPPER(TRIM(MARCA))')) return [[{ brand: 'KEDS' }, { brand: 'ROCKFORD' }]];
    if (options.query.includes('CAST(id_persona')) return [[{ personId: 'validation-person', active: 1, role: 'OTRO', name: 'Validation' }]];
    return [revision ? [{ role: 'ANALISTA COMERCIAL', brands: ['KEDS'], updatedAt: revision }] : []];
  } });
  const input = { email: 'validation@forus.cl', role: 'ANALISTA COMERCIAL', brands: ['KEDS'], expectedUpdatedAt: null };
  await store.save(input, { email: 'validation-admin@forus.cl', personId: 'test-person', role: 'ADMINISTRADOR' });
  revision = '2000-01-01 00:00:00+00';
  await store.save({ ...input, brands: ['ROCKFORD'], expectedUpdatedAt: revision }, { email: 'validation-admin@forus.cl', personId: 'test-person', role: 'ADMINISTRADOR' });
  await store.save({ ...input, expectedUpdatedAt: revision }, { email: 'validation-admin@forus.cl', personId: 'test-person', role: 'ADMINISTRADOR' });
  const params = {}, types = {};
  const sql = calls.map((call, index) => {
    Object.entries(call.params).forEach(([key, value]) => { params[`s${index}_${key}`] = value; });
    types[`s${index}_brands`] = ['STRING'];
    return call.query.replaceAll('`forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY`', 'audit_validation').replaceAll('`' + PROJECT_ACCESS_TABLE + '`', 'permissions_validation').replace(/@(\w+)/g, (_, key) => `@s${index}_${key}`);
  });
  const query = `
    CREATE TEMP TABLE audit_validation AS SELECT * FROM \`forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY\` WHERE FALSE;
    CREATE TEMP TABLE permissions_validation AS SELECT * FROM \`${PROJECT_ACCESS_TABLE}\` WHERE FALSE;
    ${sql[0]}
    ASSERT (SELECT COUNT(*) = 1 FROM permissions_validation) AS 'one_assignment';
    ASSERT (SELECT ROL = 'ANALISTA COMERCIAL' AND ARRAY_LENGTH(MARCAS) = 1 AND MARCAS[SAFE_OFFSET(0)] = 'KEDS' AND ACTUALIZADO_POR = 'validation-admin@forus.cl'
      FROM permissions_validation) AS 'role_brands_audit_saved';
    UPDATE permissions_validation SET ACTUALIZADO_EN = TIMESTAMP('2000-01-01 00:00:00+00') WHERE TRUE;
    ${sql[1]}
    ASSERT (SELECT COUNT(*) = 2 AND COUNTIF(usuario_email = 'validation-admin@forus.cl' AND usuario_id = 'test-person') = 2 FROM audit_validation) AS 'permissions_audit';
    ASSERT (SELECT COUNT(*) = 1 AND COUNTIF(ARRAY_LENGTH(MARCAS) = 1 AND MARCAS[SAFE_OFFSET(0)] = 'ROCKFORD') = 1 FROM permissions_validation) AS 'replace_without_duplicates';
    BEGIN
      ${sql[2]}
      RAISE USING MESSAGE = 'stale_write_was_accepted';
    EXCEPTION WHEN ERROR THEN
      ROLLBACK TRANSACTION;
      ASSERT CONTAINS_SUBSTR(@@error.message, 'Los permisos cambiaron') AS 'stale_write_rejected';
    END;
    SELECT EMAIL, ROL, MARCAS FROM permissions_validation;
  `;
  const client = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT });
  try {
    const [rows] = await client.query({ query, params, types, location: 'us-east4', maximumBytesBilled: '1000000000' });
    assert.equal(rows.length, 1); assert.deepEqual(rows[0].MARCAS, ['ROCKFORD']);
  } catch (error) { throw new Error(error instanceof Error ? error.message : 'BigQuery integration failed'); }
});
