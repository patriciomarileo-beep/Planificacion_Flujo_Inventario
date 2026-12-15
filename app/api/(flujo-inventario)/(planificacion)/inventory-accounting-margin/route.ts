import { canAccessBrand } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { parseToolboxSalesFilters } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { createInventoryResponseCache } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { AccountingMarginReadError, readAccountingMargin } from './reader';

export const runtime = 'nodejs';
const cached = createInventoryResponseCache(readInventoryVersions, ['toolbox'], 150, createInventoryDiskStore('accounting-margin-real-fr-estimate-value-v7'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const filters = parseToolboxSalesFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Marca, clase o año inválidos.' }, { status: 400, headers });
  if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
  const metric = request.nextUrl.searchParams.get('metrica') === 'royalty' ? 'royalty' : 'accounting-margin';
  const historicalComparison = request.nextUrl.searchParams.get('historico') === '1';
  return cached(JSON.stringify({ ...filters, metric, historicalComparison }), async () => {
    try { return NextResponse.json(await readAccountingMargin(inventoryBigQuery, inventoryLocation, filters, metric, historicalComparison), { headers }); }
    catch (error) {
      return NextResponse.json({ error: error instanceof AccountingMarginReadError ? error.message : 'No se pudo leer el margen contable de Toolbox.' },
        { status: error instanceof AccountingMarginReadError ? error.status : 502, headers });
    }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
