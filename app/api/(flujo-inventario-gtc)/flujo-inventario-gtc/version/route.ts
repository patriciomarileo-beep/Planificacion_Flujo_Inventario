import { NextRequest, NextResponse } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';

export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const access = await authorizeGtcRequest(request);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers });
  }
  const versions = await readInventoryVersions(['history', 'toolbox'], true);
  return versions ? NextResponse.json({ versions }, { headers })
    : NextResponse.json({ error: 'No se pudo comprobar si BigQuery cambió. Revisa la conexión y la sesión de Google Cloud.' }, { status: 503, headers });
}
