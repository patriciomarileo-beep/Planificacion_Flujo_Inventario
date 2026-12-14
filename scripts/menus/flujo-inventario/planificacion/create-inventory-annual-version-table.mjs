import nextEnv from '@next/env';
import { BigQuery } from '@google-cloud/bigquery';
import { registerHooks } from 'node:module';
import { resolveTypeScriptImport } from '../../../compartido/resolve-typescript-import.mjs';
registerHooks({ resolve: resolveTypeScriptImport });
const { ANNUAL_PLAN_VERSION_TABLE } = await import('../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan-version.ts');
const { ANNUAL_PLAN_VERSION_SCHEMA } = await import('../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan-version-store.ts');
nextEnv.loadEnvConfig(process.cwd());
const [projectId, datasetId, tableId] = ANNUAL_PLAN_VERSION_TABLE.split('.');
const client = new BigQuery({ projectId });
const dataset = client.dataset(datasetId);
const table = dataset.table(tableId);
const [exists] = await table.exists();
if (!exists) {
  await dataset.createTable(tableId, { schema: ANNUAL_PLAN_VERSION_SCHEMA,
    description: 'Versiones de Hoja mensual por año, marca y clase. 12 meses por UUID; autor autenticado, fecha y descripción. Conserva todas las versiones.',
    rangePartitioning: { field: 'ANIO', range: { start: '2000', end: '2101', interval: '1' } },
    clustering: { fields: ['MARCA', 'CLASE', 'ID_VERSION'] },
  });
  console.log('Tabla creada: ' + ANNUAL_PLAN_VERSION_TABLE);
} else {
  const [metadata] = await table.getMetadata();
  const fields = new Map(metadata.schema.fields.map(field => [field.name, field]));
  const aliases = { INTEGER: 'INT64', FLOAT: 'FLOAT64' };
  const type = value => aliases[value] ?? value;
  if (ANNUAL_PLAN_VERSION_SCHEMA.some(field => fields.has(field.name)
    && (type(fields.get(field.name).type) !== type(field.type) || (fields.get(field.name).mode ?? 'NULLABLE') !== field.mode))) {
    throw new Error('La tabla existente tiene un esquema diferente; no se modificó.');
  }
  const missing = ANNUAL_PLAN_VERSION_SCHEMA.filter(field => !fields.has(field.name));
  if (missing.some(field => field.mode === 'REQUIRED')) throw new Error('Faltan columnas obligatorias; no se modificó la tabla existente.');
  if (missing.length) {
    await table.setMetadata({ schema: { fields: [...metadata.schema.fields, ...missing] } });
    console.log('Columnas opcionales agregadas: ' + missing.map(field => field.name).join(', '));
  }
  console.log('Tabla existente verificada: ' + ANNUAL_PLAN_VERSION_TABLE);
}
