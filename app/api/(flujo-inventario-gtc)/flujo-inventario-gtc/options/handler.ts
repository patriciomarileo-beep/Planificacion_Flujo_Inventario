import { parseGtcBrand } from '../../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { GtcReadError } from './reader';

interface Access { user: unknown; status: number; error: string | null }
export function createGtcOptionsGet(authorize: (request: Request) => Promise<Access>, read: (brand: string) => Promise<GtcCatalog>) {
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  return async (request: Request) => {
    const access = await authorize(request);
    if (!access.user) return respond({ error: access.error }, access.status);
    const brand = parseGtcBrand(new URL(request.url).searchParams);
    if (!brand) return respond({ error: 'Selecciona una marca individual válida para consultar sus clasificaciones.' }, 400);
    try { return respond(await read(brand)); }
    catch (error) {
      if (error instanceof GtcReadError) return respond({ error: error.message }, error.status);
      console.error('GTC catalog read failed:', error instanceof Error ? error.message : 'Unknown read error');
      return respond({ error: 'No se pudo consultar el catálogo comercial. Reintenta; la planificación agregada permanece disponible.' }, 502);
    }
  };
}
