import { canAccessBrand } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseBudgetFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import { BudgetReadError } from './reader';
import { createInventoryResponseCache, createVersionedReader } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { createBudgetReader } from './reader';
import { inventoryBigQuery, inventoryLocation } from './service';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
const cached = createInventoryResponseCache(readInventoryVersions, ['toolbox'], 150, createInventoryDiskStore('budget-all-classes-v2'));
const reader = createVersionedReader(() => createBudgetReader(inventoryBigQuery, inventoryLocation));

export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const filters = parseBudgetFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Se requiere marca y clase individuales y año 2027.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  return cached(JSON.stringify(filters), async version => {
  try {
    return NextResponse.json(await reader(version)(filters.brand, filters.className), { headers });
  } catch (error) {
    if (error instanceof BudgetReadError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error('Inventory budget read error:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'No se pudo consultar el estimado Toolbox. Revisa credenciales y permisos; no se sustituyeron sus valores.' }, { status: 503, headers });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
