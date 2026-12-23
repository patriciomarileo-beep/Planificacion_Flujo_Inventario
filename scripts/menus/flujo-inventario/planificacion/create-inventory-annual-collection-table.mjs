import nextEnv from '@next/env';
import { BigQuery } from '@google-cloud/bigquery';

nextEnv.loadEnvConfig(process.cwd());
const project = 'forus-analitica-test-datalake';
const table = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_COLECCION';
const client = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT || project });
await client.query({ location: process.env.BIGQUERY_LOCATION || 'us-east4', query: `
  CREATE TABLE IF NOT EXISTS \`${table}\` (
    ANIO INT64 NOT NULL, MES INT64 NOT NULL, MARCA STRING NOT NULL, CLASE STRING NOT NULL,
    COLECCION STRING, INGRESO_MM_CLP FLOAT64 NOT NULL, FUENTES ARRAY<STRING>,
    ID_GUARDADO STRING NOT NULL, ACTUALIZADO_EN TIMESTAMP NOT NULL, ACTUALIZADO_POR STRING NOT NULL
  ) PARTITION BY RANGE_BUCKET(ANIO, GENERATE_ARRAY(2000, 2101, 1)) CLUSTER BY MARCA, CLASE
` });
console.log('Tabla de detalle disponible: ' + table);
