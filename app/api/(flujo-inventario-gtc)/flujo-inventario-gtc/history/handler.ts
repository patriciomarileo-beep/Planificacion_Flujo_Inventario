import type { CommercialComposition } from '../../../../../components/menus/flujo-inventario-gtc/compartido/commercial-distribution';
import { GTC_ALL } from '../../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { commercialMaximumBytes } from './allocation-reader';
import { parseGtcHistoryFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';
import type { GtcHistoryFilters, GtcHistoryResponse } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';
import { GtcHistoryReadError, HISTORY_MAX_BYTES } from './reader';
import { ObservedInventoryBudgetError } from './observed-reader';
import type { GtcAllocationResponse } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-allocation-model';

import { is2026SegmentReconstruction } from '../../../../../components/menus/flujo-inventario-gtc/compartido/segment-reconstruction-2026';
import type { ObservedPlanningSnapshot } from '../../../../../components/menus/flujo-inventario-gtc/compartido/observed-inventory-planning';
import type { SegmentReconstructionData } from '../../../../../components/menus/flujo-inventario-gtc/compartido/segment-reconstruction-2026';

interface Access { user: unknown; status: number; error: string | null }
export function createGtcHistoryGet(authorize: (request: Request) => Promise<Access>,
  read: (filters: GtcHistoryFilters, refresh?: boolean) => Promise<GtcHistoryResponse>,
  allocations?: (filters: GtcHistoryFilters, refresh?: boolean) => Promise<GtcAllocationResponse>,
  composition?: (filters: GtcHistoryFilters, refresh?: boolean) => Promise<CommercialComposition>,
  reconstruction?: (filters: GtcHistoryFilters, refresh?: boolean, includeSavedPlan?: boolean) => Promise<SegmentReconstructionData>,
  observedInventory?: (filters:GtcHistoryFilters,refresh?:boolean)=>Promise<ObservedPlanningSnapshot>) {
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  return async (request: Request) => {
    const access = await authorize(request);
    if (!access.user) return respond({ error: access.error }, access.status);
    const params = new URL(request.url).searchParams, filters = parseGtcHistoryFilters(params);
    if (!filters) return respond({ error: 'Selecciona Marca, Clase, Colección, Género, Tipo y un año histórico válidos.' }, 400);
    const detail = params.get('detalle');
    if(detail==='inventario-observado-2026') {
      if(!observedInventory||filters.year!==2026||filters.className.startsWith('__')||[filters.collection,filters.gender,filters.type].some(v=>v!==GTC_ALL))return respond({error:'La simulación conjunta requiere Marca/Clase/2026 y todos los grupos.'},400);
      try{return respond(await observedInventory(filters,params.get('actualizar')==='1'));}
      catch(error){if(error instanceof GtcHistoryReadError)return respond({error:error.message,estimatedBytes:Number.isFinite(error.estimatedBytes)?error.estimatedBytes:null,maximumBytesBilled:error instanceof ObservedInventoryBudgetError?error.maximumBytesBilled:null,readKey:error instanceof ObservedInventoryBudgetError?error.readKey:null,source:error instanceof ObservedInventoryBudgetError?error.source:null},error.status);
        return respond({error:'Distribución conjunta no disponible. Los movimientos comerciales y los demás escenarios se conservan.'},502);}
    }
    if (detail === 'reconstruccion-2026') {
      if (!reconstruction || !is2026SegmentReconstruction(filters)) return respond({ error: 'La reconstruccion requiere 2026 y Coleccion, Genero y Tipo especificos.' }, 400);
      try { return respond(await reconstruction(filters, params.get('actualizar') === '1', params.get('recuperarPlan') === '1')); }
      catch (error) {
        if (error instanceof GtcHistoryReadError) return respond({ error: error.message }, error.status);
        return respond({ error: 'Reconstruccion no disponible. No se modifico el escenario general.' }, 502);
      }
    }
    if (detail === 'composicion-comercial' && (!composition || filters.className.startsWith('__')
      || [filters.collection,filters.gender,filters.type].some(v=>v!==GTC_ALL))) return respond({error:'La composición requiere Marca/Clase y todas las colecciones, géneros y tipos.'},400);
    if (detail !== null && detail !== 'composicion-comercial' && (detail !== 'participaciones' || !allocations)) return respond({ error: 'Detalle histórico no disponible.' }, 400);
    try { return respond(await (detail === 'composicion-comercial' ? composition! : detail === 'participaciones' ? allocations! : read)(filters, params.get('actualizar') === '1')); }
    catch (error) {
      if (error instanceof GtcHistoryReadError) return respond({ error: error.message,
        estimatedBytes: Number.isFinite(error.estimatedBytes) ? error.estimatedBytes : null, maximumBytesBilled: detail === 'composicion-comercial' ? commercialMaximumBytes() : HISTORY_MAX_BYTES }, error.status);
      console.error('GTC history read failed:', error instanceof Error ? error.message : 'Unknown history error');
      return respond({ error: 'No se pudo consultar el histórico transaccional. Reintenta; el escenario local y sus ediciones permanecen disponibles.' }, 502);
    }
  };
}
