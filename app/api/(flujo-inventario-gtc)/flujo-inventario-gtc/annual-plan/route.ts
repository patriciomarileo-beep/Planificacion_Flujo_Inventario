import { NextRequest, NextResponse } from 'next/server';
import { authorizeGtcRequest } from '@/lib/menus/flujo-inventario-gtc/compartido/access';
export const runtime = 'nodejs';
/** Retired V2 automatic endpoint. V1 persistence and explicit Collection recovery are separate. */
export async function GET(request: NextRequest) {
  const access = await authorizeGtcRequest(request);
  return NextResponse.json({ error: access.user ? 'Los planes guardados no son una fuente financiera automática de V2.' : access.error },
    { status: access.user ? 410 : access.status, headers: { 'Cache-Control': 'private, no-store' } });
}
