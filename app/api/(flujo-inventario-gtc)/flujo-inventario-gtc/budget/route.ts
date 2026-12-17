import { withHybridFinancialRequest } from '@/lib/compartido/hybrid-financial-load';
import { NextRequest, NextResponse } from 'next/server';
import { inventoryReadFailure } from '@/lib/compartido/inventory-read-error';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { parseBudgetFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import { BudgetReadError } from './reader';
import { createInventoryResponseCache, createVersionedReader } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { createBudgetReader } from './reader';
import { inventoryBigQuery, inventoryLocation } from './service';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
const cached = createInventoryResponseCache(readInventoryVersions, ['toolbox'], 150, createInventoryDiskStore('gtc-budget-v1'));
const reader = createVersionedReader(() => createBudgetReader(inventoryBigQuery, inventoryLocation));

async function readGet(request: NextRequest) {
  const access = await authorizeGtcRequest(request);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const filters = parseBudgetFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Se requiere marca y clase individuales y año 2027.' }, { status: 400, headers });
  return cached(JSON.stringify(filters), async version => {
  try {
    return NextResponse.json(await reader(version)(filters.brand, filters.className), { headers });
  } catch (error) {
    const failure=inventoryReadFailure(error,'No se pudo consultar el estimado Toolbox. Intenta nuevamente o revisa el registro del servidor.',
      error instanceof BudgetReadError?{status:error.status,error:error.message}:undefined);
    console.error('Inventory budget read error:',failure.code);
    return NextResponse.json({error:failure.error,code:failure.code},{status:failure.status,headers});
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}

export async function GET(request: NextRequest) { return withHybridFinancialRequest(request, () => readGet(request)); }
