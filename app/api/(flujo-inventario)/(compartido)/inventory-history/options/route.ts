import { inventoryBigQuery as bigquery } from '@/lib/compartido/inventory-bigquery';
import { NextRequest, NextResponse } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';

export const runtime = 'nodejs';

const MAX_BYTES = 100_000_000;
const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const cached = createInventoryResponseCache(readInventoryVersions, ['history'], 1, createInventoryDiskStore('catalog-v1', 1));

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
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }

  const scope = access.user.allowedBrands;
  const options = {
    query: QUERY.replace('GROUP BY brand', `${scope === null ? '' : scope.length ? 'AND UPPER(TRIM(MARCA)) IN UNNEST(@allowedBrands)' : 'AND FALSE'} GROUP BY brand`),
    params: { blank: '', ...(scope?.length ? { allowedBrands: scope } : {}) },
    location: process.env.BIGQUERY_LOCATION || 'us-east4',
    maximumBytesBilled: String(MAX_BYTES),
  };

  return cached(JSON.stringify(['catalog', scope]), async () => {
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
    console.error('Inventory history options read error:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'No se pudieron cargar los filtros desde BigQuery.' }, { status: 502 });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
