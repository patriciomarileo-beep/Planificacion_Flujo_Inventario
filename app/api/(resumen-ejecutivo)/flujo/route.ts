import { canAccessBrand, canEditCompanyData } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { getFlujoInventario, updateExecutiveOtbPct, updateExecutiveTc } from '@/lib/menus/resumen-ejecutivo/bigquery';
import type { DashboardFilters } from '@/types/menus/resumen-ejecutivo';

export const runtime = 'nodejs';

function getApiErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  if (message.includes('invalid_grant') || message.includes('invalid_rapt')) {
    return 'La sesión de Google Cloud expiró. Ejecuta gcloud.cmd auth application-default login y vuelve a refrescar la aplicación.';
  }

  return error instanceof Error ? error.message : 'No se pudieron cargar los datos.';
}

function getApiErrorStatus(error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);

  if (
    message.startsWith('Selecciona ') ||
    message.startsWith('El porcentaje ') ||
    message.startsWith('El TC ') ||
    message.startsWith('Colección no válida')
  ) {
    return 400;
  }

  return 500;
}

export async function GET(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const email = access.user?.email;
  const filters: DashboardFilters = {
    marca: request.nextUrl.searchParams.get('marca') || undefined,
    clase: request.nextUrl.searchParams.get('clase') || undefined,
    anio: request.nextUrl.searchParams.get('anio') || undefined,
  };

  if (!email) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }

  if (filters.marca && !canAccessBrand(access.user!, filters.marca)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403 });

  try {
    const data = await getFlujoInventario(email, filters, access.user!.allowedBrands);
    return NextResponse.json(data);
  } catch (error) {
    console.error('Flujo financiero API Error:', getApiErrorMessage(error));
    return NextResponse.json(
      { error: getApiErrorMessage(error) },
      { status: getApiErrorStatus(error) },
    );
  }
}

export async function POST(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const email = access.user?.email;

  if (!email) {
    return NextResponse.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!canEditCompanyData(access.user!)) return NextResponse.json({ error: 'Tu rol solo permite consultar datos.' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } });

  const body = await request.json().catch(() => null) as {
    filters?: DashboardFilters;
    collection?: 'INVIERNO' | 'VERANO';
    year?: number;
    pctOtb?: number;
    tc?: number;
  } | null;

  if (!body?.filters || !body.collection || body.year === undefined || (body.pctOtb === undefined && body.tc === undefined)) {
    return NextResponse.json(
      { error: 'Faltan datos para actualizar el cálculo.' },
      { status: 400 },
    );
  }

  if (!canAccessBrand(access.user!, body.filters.marca)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403 });

  try {
    if (body.tc !== undefined) {
      await updateExecutiveTc({
        filters: body.filters,
        collection: body.collection,
        year: Number(body.year),
        tc: Number(body.tc),
      }, access.user!);
    } else {
      await updateExecutiveOtbPct({
        filters: body.filters,
        collection: body.collection,
        year: Number(body.year),
        pctOtb: Number(body.pctOtb),
      }, access.user!);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Flujo financiero API Error:', getApiErrorMessage(error));
    return NextResponse.json(
      { error: getApiErrorMessage(error) },
      { status: getApiErrorStatus(error) },
    );
  }
}
