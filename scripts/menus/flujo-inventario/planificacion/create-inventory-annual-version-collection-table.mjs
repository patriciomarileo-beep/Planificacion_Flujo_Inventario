import nextEnv from '@next/env';
import { BigQuery } from '@google-cloud/bigquery';

nextEnv.loadEnvConfig(process.cwd());
const project = 'forus-analitica-test-datalake';
const table = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_VERSION_COLECCION';
const client = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT || project });
await client.query({ location: process.env.BIGQUERY_LOCATION || 'us-east4', query: `
  CREATE TABLE IF NOT EXISTS \`${table}\` (
    ANIO INT64 NOT NULL, MES INT64 NOT NULL, MARCA STRING NOT NULL, CLASE STRING NOT NULL,
    COLECCION STRING, INGRESO_MM_CLP FLOAT64 NOT NULL, FUENTES ARRAY<STRING>,
    ID_VERSION STRING NOT NULL, CREADO_EN TIMESTAMP NOT NULL, CREADO_POR STRING NOT NULL
  ) PARTITION BY RANGE_BUCKET(ANIO, GENERATE_ARRAY(2000, 2101, 1)) CLUSTER BY MARCA, CLASE, ID_VERSION
` });
console.log('Tabla de detalle de versiones disponible: ' + table);
