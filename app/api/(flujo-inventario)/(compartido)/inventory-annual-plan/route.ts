import { canAccessBrand, canEditCompanyData } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { AnnualPlanValidationError, parseAnnualPlanFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { AnnualPlanConflictError, createAnnualPlanStore } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-store';
import { inventoryBigQuery, inventoryLocation } from '@/lib/compartido/inventory-bigquery';
import { applicationOrigin } from '@/lib/compartido/google-login';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { isIncludedInventoryClass } from '@/lib/menus/flujo-inventario/compartido/inventory-class-filter';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
const store = createAnnualPlanStore(inventoryBigQuery, inventoryLocation);
function failure(error: unknown) {
  if (error instanceof AnnualPlanValidationError || error instanceof AnnualPlanConflictError) {
    return NextResponse.json({ error: error.message }, { status: error instanceof AnnualPlanConflictError ? 409 : 400, headers });
  }
  console.error('Annual inventory plan:', error instanceof Error ? error.message : 'Unknown error');
  return NextResponse.json({ error: 'No se pudo acceder al plan anual en BigQuery. Revisa credenciales y permisos e intenta nuevamente.' }, { status: 503, headers });
}
export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  try {
    const params = request.nextUrl.searchParams;
    const allClasses = params.get('clase') === TOTAL_BRAND_VALUE;
    const filters = parseAnnualPlanFilters({ year: params.get('anio'), brand: params.get('marca'), className: allClasses ? 'CONSOLIDADO' : params.get('clase') });
    if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
    if (allClasses) {
      const rawYears = params.get('anios')?.split(',') ?? [String(filters.year)];
      if (rawYears.length > 10) throw new AnnualPlanValidationError('Se permiten hasta 10 años para el consolidado.');
      const years = [...new Set([filters.year, ...rawYears.map(year => parseAnnualPlanFilters({ ...filters, year }).year)])];
      if (years.length > 10) throw new AnnualPlanValidationError('Se permiten hasta 10 años para el consolidado.');
      return NextResponse.json({ source: 'bigquery', brand: filters.brand, className: TOTAL_BRAND_VALUE,
        plans: (await store.readBrand({ brand: filters.brand, years })).filter(plan => isIncludedInventoryClass(plan.className)) }, { headers });
    }
    return NextResponse.json({ source: 'bigquery', plan: await store.read(filters) }, { headers });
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
    if (!body || typeof body !== 'object' || (body.expectedId !== null && (typeof body.expectedId !== 'string' || body.expectedId.length > 80))) {
      throw new AnnualPlanValidationError('Solicitud o versión del plan inválida.');
    }
    const filters = parseAnnualPlanFilters(body);
    if (!canAccessBrand(access.user, filters.brand)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403, headers });
    const plan = await store.save(filters, body.months, access.user, body.expectedId);
    return NextResponse.json({ source: 'bigquery', plan }, { headers });
  } catch (error) { return failure(error); }
}
