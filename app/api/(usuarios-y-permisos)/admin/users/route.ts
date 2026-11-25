import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/compartido/auth';
import { getSessionAccess, readCompanyAccess } from '@/lib/compartido/auth-service';
import { applicationOrigin } from '@/lib/compartido/google-login';
import { inventoryBigQuery } from '@/lib/compartido/inventory-bigquery';
import { createProjectAccessStore, ProjectAccessValidationError } from '@/lib/menus/usuarios-y-permisos/project-access-store';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
const store = createProjectAccessStore(inventoryBigQuery);
async function authorize(request: NextRequest) {
  const access = await getSessionAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers });
  if (access.user.role !== 'ADMINISTRADOR') return NextResponse.json({ error: 'Solo los administradores activos pueden administrar usuarios.' }, { status: 403, headers });
  return access.user;
}
function failure(error: unknown) {
  return NextResponse.json({ error: error instanceof ProjectAccessValidationError ? error.message
    : 'No se pudieron procesar los permisos en BigQuery. Actualiza el usuario e intenta nuevamente.' },
    { status: error instanceof ProjectAccessValidationError ? 400 : 503, headers });
}
export async function GET(request: NextRequest) {
  const actor = await authorize(request);
  if (actor instanceof NextResponse) return actor;
  try {
    const email = request.nextUrl.searchParams.get('email');
    if (email) {
      const [user, brands] = await Promise.all([store.read(email), store.brands()]);
      return NextResponse.json({ user, brands }, { headers });
    }
    return NextResponse.json(await store.list(request.nextUrl.searchParams.get('q') ?? ''), { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  const actor = await authorize(request);
  if (actor instanceof NextResponse) return actor;
  if (request.headers.get('origin') !== applicationOrigin()) return NextResponse.json({ error: 'Origen de solicitud inválido.' }, { status: 403, headers });
  try {
    const text = await request.text();
    if (text.length > 80_000) throw new ProjectAccessValidationError('Solicitud demasiado extensa.');
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new ProjectAccessValidationError('Solicitud inválida.'); }
    const user = await store.save(body, actor.email);
    await readCompanyAccess(user.email, true);
    return NextResponse.json({ user }, { headers });
  } catch (error) { return failure(error); }
}
