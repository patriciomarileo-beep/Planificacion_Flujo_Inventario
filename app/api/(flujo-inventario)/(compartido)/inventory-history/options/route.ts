import { inventoryBigQuery as bigquery } from '@/lib/compartido/inventory-bigquery';
import { NextRequest, NextResponse } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { inventoryCatalogQuery, inventoryCatalogResponse } from './reader';
import type { CatalogRow } from './reader';

export const runtime = 'nodejs';

const MAX_BYTES = 100_000_000;
const cached = createInventoryResponseCache(readInventoryVersions, ['history', 'toolbox'], 1, createInventoryDiskStore('catalog-toolbox-brands-with-classes-v7', 1));

export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }

  const scope = access.user.allowedBrands;
  const options = {
    ...inventoryCatalogQuery(scope),
    location: process.env.BIGQUERY_LOCATION || 'us-east4',
    maximumBytesBilled: String(MAX_BYTES),
  };

  return cached(JSON.stringify(['catalog-toolbox-brands-from-2024-with-classes-v7', scope]), async () => {
  try {
    const [dryRun] = await bigquery.createQueryJob({ ...options, dryRun: true });
    const bytes = Number(dryRun.metadata.statistics?.totalBytesProcessed);
    if (!Number.isFinite(bytes) || bytes > MAX_BYTES) {
      return NextResponse.json({ error: 'La consulta excede el limite de lectura.' }, { status: 413 });
    }

    const [rows] = await bigquery.query(options) as [CatalogRow[], unknown];
    return NextResponse.json(inventoryCatalogResponse(rows));
  } catch (error) {
    console.error('Inventory history options read error:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'No se pudieron cargar los filtros desde BigQuery.' }, { status: 502 });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
