import { NextRequest, NextResponse } from 'next/server';
import { readSessionEmail, SESSION_COOKIE_NAME } from '@/lib/auth';
import { parseBrandPlanFilters } from '@/lib/inventory-brand-plan';
import { BudgetReadError } from '../inventory-budget/reader';
import { inventoryBigQuery, inventoryLocation, readInventoryBudget } from '../inventory-budget/service';
import { createBrandPlanReader } from './reader';

export const runtime = 'nodejs';
const read = createBrandPlanReader(inventoryBigQuery, inventoryLocation, readInventoryBudget.readBrandBudget);
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  if (!readSessionEmail(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401, headers });
  }
  const filters = parseBrandPlanFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Se requiere una marca individual y año 2027.' }, { status: 400, headers });
  try { return NextResponse.json(await read(filters.brand), { headers }); }
  catch (error) {
    if (error instanceof BudgetReadError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    console.error('Brand planning read error:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'No se pudo leer el consolidado. Revisa acceso y permisos; no se sustituyeron datos.' }, { status: 503, headers });
  }
}

