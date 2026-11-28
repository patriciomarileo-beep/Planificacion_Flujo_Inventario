import { canAccessBrand } from '@/lib/compartido/company-policy';
import { ALL_BRANDS_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';

interface Access { user: unknown; status: number; error: string | null }

/** Apply the destination project's current brand scope before any reader/cache. */
export function createGtcRequestAuthorizer(authorize: (request: Request) => Promise<Access>) {
  return async (request: Request): Promise<Access> => {
    const access = await authorize(request);
    if (!access.user) return access;
    const brand = new URL(request.url).searchParams.get('marca');
    // Version metadata has no brand measures. The catalog uses the existing
    // destination endpoint, which filters combinations by the current user.
    if (brand === null) return access;
    const user = access.user as { allowedBrands?: unknown };
    const scope = user.allowedBrands;
    const validScope = scope === null || (Array.isArray(scope) && scope.every(value => typeof value === 'string'));
    if (validScope && (brand === ALL_BRANDS_VALUE ? scope === null
      : canAccessBrand({ allowedBrands: scope as string[] | null }, brand))) return access;
    return { user: null, status: 403, error: 'No tienes acceso a la marca solicitada.' };
  };
}
