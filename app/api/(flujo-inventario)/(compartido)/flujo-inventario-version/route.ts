import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { readInventoryVersions } from '@/lib/menus/flujo-inventario/compartido/inventory-source-service';

export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers });
  }
  const versions = await readInventoryVersions(['history', 'toolbox', 'purchases'], true);
  return versions ? NextResponse.json({ versions }, { headers })
    : NextResponse.json({ error: 'No se pudo comprobar si BigQuery cambió. Revisa la conexión y la sesión de Google Cloud.' }, { status: 503, headers });
}
