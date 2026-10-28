import { NextRequest, NextResponse } from 'next/server';

import { readSessionEmail, SESSION_COOKIE_NAME } from '@/lib/auth';
import { getProjectionPlanner, saveProjectionRows } from '@/lib/bigquery';
import type { DashboardFilters, ProjectionSaveRow } from '@/types';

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
  const email = readSessionEmail(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const filters: DashboardFilters = {
    marca: request.nextUrl.searchParams.get('marca') || undefined,
    clase: request.nextUrl.searchParams.get('clase') || undefined,
    anio: request.nextUrl.searchParams.get('anio') || undefined,
  };

  if (!email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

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
  const email = readSessionEmail(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  if (!email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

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
