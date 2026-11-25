import { canAccessBrand } from '@/lib/compartido/company-policy';
﻿import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseBrandPlanFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { BudgetReadError } from '../inventory-budget/reader';
import { inventoryBigQuery, inventoryLocation } from '../inventory-budget/service';
import { createBrandPlanReader } from './reader';
import { createBudgetReader } from '../inventory-budget/reader';
import { createInventoryResponseCache, createVersionedReader } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';

export const runtime = 'nodejs';
const cached = createInventoryResponseCache(readInventoryVersions, ['history', 'toolbox'], 40, createInventoryDiskStore('brand-plan-v1', 40));
const reader = createVersionedReader(() => {
  const budget = createBudgetReader(inventoryBigQuery, inventoryLocation);
  return createBrandPlanReader(inventoryBigQuery, inventoryLocation, budget.readBrandBudget);
});
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers });
  }
  const filters = parseBrandPlanFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Se requiere una marca individual y año 2027.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  return cached(JSON.stringify(filters), async version => {
  try { return NextResponse.json(await reader(version)(filters.brand), { headers }); }
  catch (error) {
    if (error instanceof BudgetReadError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error('Brand planning read error:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'No se pudo leer el consolidado. Revisa acceso y permisos; no se sustituyeron datos.' }, { status: 503, headers });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}

