import { NextRequest, NextResponse } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { parseToolboxSalesFilters } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { inventoryBigQuery, inventoryLocation } from '../budget/service';
import { createToolboxSalesReader, SalesReadError } from './reader';
import { createInventoryResponseCache, createVersionedReader } from '@/lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';
import { createInventoryDiskStore } from '@/lib/menus/flujo-inventario/compartido/inventory-persistent-cache';

export const runtime = 'nodejs';
const reader = createVersionedReader(() => createToolboxSalesReader(inventoryBigQuery, inventoryLocation));
const monthlyCached=createInventoryResponseCache(readInventoryVersions,['toolbox'],150,createInventoryDiskStore('gtc-sales-monthly-origin-v1'));
const cached = createInventoryResponseCache(readInventoryVersions, ['toolbox'], 150, createInventoryDiskStore('gtc-sales-real-cost-v2'));
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const access = await authorizeGtcRequest(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  const filters = parseToolboxSalesFilters(request.nextUrl.searchParams);
  if (!filters) return NextResponse.json({ error: 'Marca, clase o año inválidos.' }, { status: 400, headers });
  const policy=request.nextUrl.searchParams.get('politica');
  if(policy!==null&&(policy!=='real-forecast-2026'||filters.year!==2026))return NextResponse.json({error:'Política mensual no disponible para este contexto.'},{status:400,headers});
  const originEvidence=policy==='real-forecast-2026';
  return (originEvidence?monthlyCached:cached)(JSON.stringify([filters, request.nextUrl.searchParams.get('detalle') === 'negocio']), async version => {
  try { return NextResponse.json(await reader(version)(filters, {
    force: true,originEvidence,
    includeBusinessDetails: request.nextUrl.searchParams.get('detalle') === 'negocio',
  }), { headers }); }
  catch (error) {
    return NextResponse.json({ error: error instanceof SalesReadError ? error.message : 'No se pudieron leer las ventas y costos Toolbox. Revisa la sesión de Google Cloud y los permisos.' },
      { status: error instanceof SalesReadError ? error.status : 502, headers });
  }
  }, request.nextUrl.searchParams.get('actualizar') === '1');
}
