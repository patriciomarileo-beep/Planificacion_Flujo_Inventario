import { readSession } from './auth';
import { createCompanyAccessReader } from './company-access';
import { inventoryBigQuery } from './inventory-bigquery';
import type { CompanyUser } from './company-policy';

const processState = globalThis as typeof globalThis & { __inventoryProjectAccessReaderV1?: ReturnType<typeof createCompanyAccessReader> };
export const readCompanyAccess = processState.__inventoryProjectAccessReaderV1 ??= createCompanyAccessReader(inventoryBigQuery);
type SessionAccess = { user: CompanyUser & { sub: string }; status: 200; error: null }
  | { user: null; status: 401 | 403 | 503; error: string };
export async function getSessionAccess(token: string | undefined): Promise<SessionAccess> {
  const session = readSession(token);
  if (!session) return { user: null, status: 401, error: 'Inicia sesión con tu cuenta Google de Forus.' };
  try {
    const user = await readCompanyAccess(session.email);
    return user ? { user: { ...user, sub: session.sub }, status: 200, error: null }
      : { user: null, status: 403, error: 'Acceso no autorizado: se requiere un usuario activo y un rol habilitado.' };
  } catch { return { user: null, status: 503, error: 'No se pudo comprobar tu autorización corporativa. Intenta nuevamente.' }; }
}
