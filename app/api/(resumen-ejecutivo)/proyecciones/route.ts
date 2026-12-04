import { canAccessBrand, canEditCompanyData } from '@/lib/compartido/company-policy';
import { NextRequest, NextResponse } from 'next/server';

import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess } from '@/lib/compartido/auth-service';
import { getProjectionPlanner, saveProjectionRows } from '@/lib/menus/resumen-ejecutivo/bigquery';
import type { DashboardFilters, ProjectionSaveRow } from '@/types/menus/resumen-ejecutivo';

export const runtime = 'nodejs';

function getProjectionErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  if (message.includes('invalid_grant') || message.includes('invalid_rapt')) {
    return 'La sesion de Google Cloud expiro. Ejecuta gcloud.cmd auth application-default login y vuelve a refrescar la aplicacion.';
  }

  return error instanceof Error ? error.message : 'No se pudieron procesar las proyecciones.';
}

function getProjectionErrorStatus(error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);

  if (
    message.startsWith('Selecciona ') ||
    message.startsWith('No hay filas ') ||
    message.startsWith('Solo se pueden ') ||
    message.startsWith('Hay meses ') ||
    message.includes('ya tiene datos cargados')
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
    const data = await getProjectionPlanner(email, filters);
    return NextResponse.json(data);
  } catch (error) {
    console.error('Proyecciones API Error:', getProjectionErrorMessage(error));
    return NextResponse.json(
      { error: getProjectionErrorMessage(error) },
      { status: getProjectionErrorStatus(error) },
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
    rows?: ProjectionSaveRow[];
  } | null;

  if (!body?.filters || !Array.isArray(body.rows)) {
    return NextResponse.json(
      { error: 'Faltan datos para guardar las proyecciones.' },
      { status: 400 },
    );
  }

  if (!canAccessBrand(access.user!, body.filters.marca)) return NextResponse.json({ error: 'No tienes acceso a esta marca.' }, { status: 403 });

  try {
    await saveProjectionRows({
      filters: body.filters,
      rows: body.rows,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Proyecciones API Error:', getProjectionErrorMessage(error));
    return NextResponse.json(
      { error: getProjectionErrorMessage(error) },
      { status: getProjectionErrorStatus(error) },
    );
  }
}
