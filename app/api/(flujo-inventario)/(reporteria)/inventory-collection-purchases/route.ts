import { canAccessBrand } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseCollectionPurchaseFilters } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { InventoryReceiptReadError } from '../../(compartido)/inventory-receipts/reader';
import { createCollectionPurchasesReader } from './reader';

export const runtime = 'nodejs';
const read = createCollectionPurchasesReader(inventoryBigQuery, inventoryLocation);
const cached = createInventoryResponseCache(readInventoryVersions, ['purchases'], 150, createInventoryDiskStore('collection-purchases-v1'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const filters = parseCollectionPurchaseFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Marca, clase o año inválidos.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  return cached(JSON.stringify(filters), async () => {
    try { return NextResponse.json(await read(filters), { headers }); }
    catch (error) { return NextResponse.json({ error: error instanceof InventoryReceiptReadError ? error.message
      : 'No se pudieron leer las compras por colección. Comprueba la conexión y los permisos de BigQuery y Drive.' },
    { status: error instanceof InventoryReceiptReadError ? error.status : 502, headers }); }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
