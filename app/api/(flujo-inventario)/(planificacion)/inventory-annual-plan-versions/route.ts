import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { canAccessBrand, canEditCompanyData } from '@/lib/compartido/company-policy';
import { applicationOrigin } from '@/lib/compartido/google-login';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { AnnualPlanValidationError } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { parseAnnualVersionFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import { createAnnualPlanVersionStore } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version-store';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
const store = createAnnualPlanVersionStore(inventoryBigQuery, inventoryLocation);
function failure(error: unknown) {
  if (error instanceof AnnualPlanValidationError) return NextResponse.json({ error: error.message }, { status: 400, headers });
  console.error('Annual inventory versions:', error instanceof Error ? error.message : 'Unknown error');
  return NextResponse.json({ error: 'No se pudo acceder a las versiones en BigQuery. Revisa la conexión, la tabla y los permisos e intenta nuevamente.' }, { status: 503, headers });
}
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  try {
    const params = request.nextUrl.searchParams;
    const filters = parseAnnualVersionFilters({ year: params.get('anio'), brand: params.get('marca'), className: params.get('clase') });
    if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
    if (params.has('version')) {
      const version = await store.read(filters, params.get('version'));
      if (!version) return NextResponse.json({ error: 'La versión no existe para el año, marca y clase seleccionados.' }, { status: 404, headers });
      return NextResponse.json({ source: 'bigquery', version }, { headers });
    }
    return NextResponse.json({ source: 'bigquery', versions: await store.list(filters) }, { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  if (!canEditCompanyData(access.user)) return NextResponse.json({ error: 'Tu rol solo permite consultar datos.' }, { status: 403, headers });
  if (request.headers.get('origin') && request.headers.get('origin') !== applicationOrigin()) {
    return NextResponse.json({ error: 'Origen de solicitud inválido.' }, { status: 403, headers });
  }
  try {
    const text = await request.text();
    if (text.length > 100_000) throw new AnnualPlanValidationError('La hoja supera el tamaño permitido.');
    let body;
    try { body = JSON.parse(text); } catch { throw new AnnualPlanValidationError('Solicitud inválida.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AnnualPlanValidationError('Solicitud inválida.');
    const filters = parseAnnualVersionFilters(body);
    if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
    const version = await store.save(filters, body.months, body.description, access.user.email);
    return NextResponse.json({ source: 'bigquery', version }, { status: 201, headers });
  } catch (error) { return failure(error); }
}
