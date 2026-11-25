import { canAccessBrand } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseInventoryReceiptFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { createInventoryReceiptsReader, InventoryReceiptReadError } from './reader';

export const runtime = 'nodejs';
const read = createInventoryReceiptsReader(inventoryBigQuery, inventoryLocation);
const cached = createInventoryResponseCache(readInventoryVersions, ['history', 'purchases'], 150, createInventoryDiskStore('receipts-2026-2027-v1'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const filters = parseInventoryReceiptFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Marca o clase inválidas.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  return cached(JSON.stringify(filters), async () => {
    try { return NextResponse.json(await read(filters), { headers }); }
    catch (error) {
      return NextResponse.json({ error: error instanceof InventoryReceiptReadError ? error.message
        : 'No se pudieron leer los ingresos 2026–2027. Comprueba los permisos de BigQuery y de lectura de Drive para la tabla de compras.' },
      { status: error instanceof InventoryReceiptReadError ? error.status : 502, headers });
    }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
