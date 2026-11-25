import nextEnv from '@next/env';
import { BigQuery } from '@google-cloud/bigquery';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { ANNUAL_PLAN_TABLE } = await import('../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan.ts');
const { ANNUAL_PLAN_SCHEMA } = await import('../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan-store.ts');
nextEnv.loadEnvConfig(process.cwd());
const [projectId, datasetId, tableId] = ANNUAL_PLAN_TABLE.split('.');
const client = new BigQuery({ projectId });
const dataset = client.dataset(datasetId);
const [exists] = await dataset.table(tableId).exists();
if (!exists) {
  await dataset.createTable(tableId, { schema: ANNUAL_PLAN_SCHEMA,
    description: 'Hoja mensual de Planificación · Flujo de Inventario. 12 meses por año/marca/clase. Importes en MM CLP; NULL pendiente. Plan simulado compartido.',
    rangePartitioning: { field: 'ANIO', range: { start: '2000', end: '2101', interval: '1' } },
    clustering: { fields: ['MARCA', 'CLASE'] },
  });
  console.log('Tabla creada: ' + ANNUAL_PLAN_TABLE);
} else {
  const [metadata] = await dataset.table(tableId).getMetadata();
  const fields = new Map(metadata.schema.fields.map(field => [field.name, field.type]));
  if (ANNUAL_PLAN_SCHEMA.some(field => fields.has(field.name) && fields.get(field.name) !== field.type)) throw new Error('La tabla existente tiene un esquema diferente; no se modificó.');
  const missing = ANNUAL_PLAN_SCHEMA.filter(field => !fields.has(field.name));
  if (missing.some(field => field.mode === 'REQUIRED')) throw new Error('Faltan columnas obligatorias; no se modificó la tabla existente.');
  if (missing.length) {
    await dataset.table(tableId).setMetadata({ schema: { fields: [...metadata.schema.fields, ...missing] } });
    console.log('Columnas opcionales agregadas: ' + missing.map(field => field.name).join(', '));
  }
  console.log('Tabla existente verificada: ' + ANNUAL_PLAN_TABLE);
}
