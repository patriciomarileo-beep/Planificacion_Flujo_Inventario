import { BigQuery } from '@google-cloud/bigquery';
import { NextRequest, NextResponse } from 'next/server';

import { readSessionEmail, SESSION_COOKIE_NAME } from '@/lib/auth';

export const runtime = 'nodejs';

const MAX_BYTES = 100_000_000;
const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const bigquery = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT || 'forus-analitica-test-datalake' });

interface CatalogRow {
  brand: string;
  className: string;
  year: number;
  rowCount: number;
  monthsWithMovements: number;
}

const QUERY = `
  SELECT UPPER(TRIM(MARCA)) AS brand,
    UPPER(TRIM(CLASE)) AS className,
    ANIO AS year,
    COUNT(*) AS rowCount,
    COUNT(DISTINCT IF(CTO_ACUM_INGRESO != 0 OR COSTO != 0, MES, NULL)) AS monthsWithMovements
  FROM \`${TABLE}\`
  WHERE MARCA IS NOT NULL AND CLASE IS NOT NULL AND ANIO IS NOT NULL
    AND TRIM(MARCA) != @blank AND TRIM(CLASE) != @blank
  GROUP BY brand, className, year
  ORDER BY brand, className, year
`;

export async function GET(request: NextRequest) {
  if (!readSessionEmail(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: 'Sesion no autorizada.' }, { status: 401 });
  }

  const options = {
    query: QUERY,
    params: { blank: '' },
    location: process.env.BIGQUERY_LOCATION || 'us-east4',
    maximumBytesBilled: String(MAX_BYTES),
  };

  try {
    const [dryRun] = await bigquery.createQueryJob({ ...options, dryRun: true });
    const bytes = Number(dryRun.metadata.statistics?.totalBytesProcessed);
    if (!Number.isFinite(bytes) || bytes > MAX_BYTES) {
      return NextResponse.json({ error: 'La consulta excede el limite de lectura.' }, { status: 413 });
    }

    const [rows] = await bigquery.query(options) as [CatalogRow[], unknown];
    return NextResponse.json({ source: 'bigquery', combinations: rows.map((row) => ({
      brand: row.brand,
      className: row.className,
      year: Number(row.year),
      rowCount: Number(row.rowCount),
      monthsWithMovements: Number(row.monthsWithMovements),
    })) });
  } catch (error) {
    console.error('Inventory history options read error:', error);
    return NextResponse.json({ error: 'No se pudieron cargar los filtros desde BigQuery.' }, { status: 502 });
  }
}
