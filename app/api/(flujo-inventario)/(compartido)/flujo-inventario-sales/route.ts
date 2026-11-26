import { canAccessBrand } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseToolboxSalesFilters } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { inventoryBigQuery, inventoryLocation } from '../inventory-budget/service';
import { createToolboxSalesReader, SalesReadError } from './reader';
import { createInventoryResponseCache, createVersionedReader } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';

export const runtime = 'nodejs';
const reader = createVersionedReader(() => createToolboxSalesReader(inventoryBigQuery, inventoryLocation));
const cached = createInventoryResponseCache(readInventoryVersions, ['toolbox'], 150, createInventoryDiskStore('sales-real-cost-v2'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const filters = parseToolboxSalesFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Marca, clase o año inválidos.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  const includeBusinessDetails = request.nextUrl.searchParams.get('detalle') === 'negocio';
  const variant = includeBusinessDetails ? true : filters.className === '__TOTAL_BRAND__' ? 'clases-v1' : false;
  return cached(JSON.stringify([filters, variant]), async version => {
  try { return NextResponse.json(await reader(version)(filters, {
    force: true,
    includeBusinessDetails,
  }), { headers }); }
  catch (error) {
    return NextResponse.json({ error: error instanceof SalesReadError ? error.message : 'No se pudieron leer las ventas y costos Toolbox. Revisa la sesión de Google Cloud y los permisos.' },
      { status: error instanceof SalesReadError ? error.status : 502, headers });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
