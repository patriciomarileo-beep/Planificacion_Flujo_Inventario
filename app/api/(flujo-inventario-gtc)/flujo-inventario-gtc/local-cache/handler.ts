import { canAccessBrand } from '@/lib/compartido/company-policy';
import type { HybridLocalContext } from '@/lib/compartido/hybrid-local-mode';
import type { CompanyUser } from '@/lib/compartido/company-policy';

export const LOCAL_RESOURCES = new Set(['financial-history/options', 'financial-history', 'sales', 'accounting-margin', 'budget', 'version', 'options', 'history', 'hybrid-sources']
  .map(resource => '/api/flujo-inventario-gtc/' + resource));
export function createHybridLocalGet(deps: {
  enabled(): boolean;
  context?: HybridLocalContext;
  authorize(request: Request): Promise<{ user: unknown; status: number; error: string | null }>;
  read(resource: string, params: URLSearchParams, user: CompanyUser): Promise<unknown>;
  error(error: unknown): string;
}) {
  return async (request: Request) => {
    const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: {
      'Cache-Control': 'private, no-store', 'X-Inventory-Cache': 'AUTHORIZED-LOCAL', 'X-Inventory-New-Financial-Jobs': '0',
    } });
    if (!deps.enabled()) return reply({ error: 'No disponible.' }, 404);
    const access = await deps.authorize(request);
    if (!access.user) return reply({ error: access.error }, access.status);
    const user = access.user as CompanyUser;
    const context = deps.context ?? { brand: 'MERRELL', className: 'CALZADO', year: 2026 };
    if (!canAccessBrand(user, context.brand)) return reply({ error: 'No tienes acceso a ' + context.brand + '.' }, 403);
    const params = new URL(request.url).searchParams, resource = params.get('resource') ?? '';
    params.delete('resource');
    if (!LOCAL_RESOURCES.has(resource)) return reply({ error: 'Endpoint fuera del ensayo local.' }, 400);
    if (params.has('marca') && params.get('marca') !== context.brand) return reply({ error: 'Ensayo local limitado a ' + context.brand + '.' }, 403);
    if (deps.context && params.has('clase') && params.get('clase') !== context.className) return reply({ error: 'Clase fuera del ensayo local.' }, 403);
    try { return reply(await deps.read(resource, params, user)); }
    catch (error) { return reply({ error: deps.error(error) }, 412); }
  };
}
