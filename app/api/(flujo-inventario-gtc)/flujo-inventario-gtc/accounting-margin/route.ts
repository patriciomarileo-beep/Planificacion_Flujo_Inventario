import { NextRequest, NextResponse } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { parseToolboxSalesFilters } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { AccountingMarginReadError, readAccountingMargin } from '../../../(flujo-inventario)/(planificacion)/inventory-accounting-margin/reader';
export const runtime = 'nodejs';
const cached = createInventoryResponseCache(readInventoryVersions, ['toolbox'], 150, createInventoryDiskStore('gtc-historical-accounting-margin-v1'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await authorizeGtcRequest(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const filters = parseToolboxSalesFilters(request.nextUrl.searchParams);
  if (!filters || filters.year !== 2026 || filters.className.startsWith('__')) return NextResponse.json({ error: 'El indicador histórico requiere Marca/Clase/2026.' }, { status: 400, headers });
  return cached(JSON.stringify(filters), async () => {
    try { return NextResponse.json(await readAccountingMargin(inventoryBigQuery, inventoryLocation, filters), { headers }); }
    catch (error) { return NextResponse.json({ error: error instanceof AccountingMarginReadError ? error.message : 'Margen contable histórico no disponible.' },
      { status: error instanceof AccountingMarginReadError ? error.status : 502, headers }); }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
