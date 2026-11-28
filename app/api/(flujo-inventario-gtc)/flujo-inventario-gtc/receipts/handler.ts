import { parseReceiptCompositionFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/receipt-distribution';
import type { ReceiptComposition, ReceiptCompositionFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/receipt-distribution';
import { parseReceiptFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/collection-receipts';
import type { ReceiptFilters, ReceiptResponse } from '../../../../../components/menus/flujo-inventario-gtc/compartido/collection-receipts';
import { ReceiptReadError, RECEIPTS_MAX_BYTES } from './reader';

export function createReceiptGet(authorize: (request: Request) => Promise<{ user: unknown; status: number; error: string | null }>,
  read: (filters: ReceiptFilters) => Promise<ReceiptResponse>,
  readComposition?: (filters: ReceiptCompositionFilters, refresh?: boolean) => Promise<ReceiptComposition>) {
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  return async (request: Request) => {
    const access = await authorize(request);
    if (!access.user) return respond({ error: access.error }, access.status);
    const params = new URL(request.url).searchParams;
    if (params.get('modo') === 'composicion') {
      const filters = parseReceiptCompositionFilters(params);
      if (!filters || !readComposition) return respond({ error: 'Selecciona Marca, Clase y hasta doce períodos históricos válidos, sin Género ni Tipo.' }, 400);
      try { return respond(await readComposition(filters, params.get('actualizar') === '1')); }
      catch (error) {
        if (error instanceof ReceiptReadError) return respond({ error: error.message, estimatedBytes: error.estimatedBytes ?? null,
          maximumBytesBilled: RECEIPTS_MAX_BYTES }, error.status);
        console.error('GTC receipts composition:', error instanceof Error ? error.message : 'Unknown error');
        return respond({ error: 'No se pudo leer la composición financiera; se conservan las decisiones locales.' }, 502);
      }
    }
    if (params.has('modo')) return respond({ error: 'Modo de lectura no válido.' }, 400);
    const filters = parseReceiptFilters(params);
    if (!filters) return respond({ error: 'Selecciona Marca, Clase, ColecciÃ³n especÃ­fica y un rango de hasta tres aÃ±os. Esta fuente no tiene GÃ©nero ni Tipo.' }, 400);
    try { return respond(await read(filters)); }
    catch (error) {
      if (error instanceof ReceiptReadError) return respond({ error: error.message,
        estimatedBytes: Number.isFinite(error.estimatedBytes) ? error.estimatedBytes : null,
        maximumBytesBilled: RECEIPTS_MAX_BYTES }, error.status);
      console.error('GTC financial receipts read failed:', error instanceof Error ? error.message : 'Unknown error');
      return respond({ error: 'No se pudieron consultar los ingresos financieros. Las ediciones locales se conservan.' }, 502);
    }
  };
}
