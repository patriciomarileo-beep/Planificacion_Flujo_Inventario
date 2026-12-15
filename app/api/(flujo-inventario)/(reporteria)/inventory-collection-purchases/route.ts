import { canAccessBrand, normalizeBrands } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseCollectionPurchaseFilters } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { InventoryReceiptReadError } from '../../(compartido)/inventory-receipts/reader';
import { createBatchCollectionPurchasesReader, createCollectionPurchasesReader } from './reader';

export const runtime = 'nodejs';
const read = createCollectionPurchasesReader(inventoryBigQuery, inventoryLocation);
const readBatch = createBatchCollectionPurchasesReader(inventoryBigQuery, inventoryLocation);
const cached = createInventoryResponseCache(readInventoryVersions, ['purchases'], 150, createInventoryDiskStore('collection-purchases-v3'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const params = request.nextUrl.searchParams;
  const requestedBrands = params.getAll('marcas');
  if (requestedBrands.length) {
    const brands = normalizeBrands(requestedBrands);
    const batchParams = new URLSearchParams(params);
    if (!brands?.length) return NextResponse.json({ error: 'Marcas inválidas.' }, { status: 400, headers });
    batchParams.set('marca', brands[0]);
    const filters = parseCollectionPurchaseFilters(batchParams);
    if (!filters) return NextResponse.json({ error: 'Marca, clase o año inválidos.' }, { status: 400, headers });
    if (brands.some(brand => !canAccessBrand(access.user!, brand))) return NextResponse.json({ error: 'No tienes acceso a una de las marcas.' }, { status: 403, headers });
    const batch = { brands, className: filters.className, year: filters.year };
    return cached(JSON.stringify(['batch', batch]), async () => {
      try { return NextResponse.json(await readBatch(batch), { headers }); }
      catch (error) { return NextResponse.json({ error: error instanceof InventoryReceiptReadError ? error.message
        : 'No se pudieron leer las compras por colección. Comprueba la conexión y los permisos de BigQuery y Drive.' },
      { status: error instanceof InventoryReceiptReadError ? error.status : 502, headers }); }
    }, params.get('actualizar') === '1');
  }
  const filters = parseCollectionPurchaseFilters(params);
  if (!filters) return NextResponse.json({ error: 'Marca, clase o año inválidos.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  return cached(JSON.stringify(filters), async () => {
    try { return NextResponse.json(await read(filters), { headers }); }
    catch (error) { return NextResponse.json({ error: error instanceof InventoryReceiptReadError ? error.message
      : 'No se pudieron leer las compras por colección. Comprueba la conexión y los permisos de BigQuery y Drive.' },
    { status: error instanceof InventoryReceiptReadError ? error.status : 502, headers }); }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
