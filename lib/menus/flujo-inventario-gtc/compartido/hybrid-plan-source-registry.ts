import { hybridLocalCacheService } from '../../../compartido/hybrid-local-service';
import { hybridLocalStartup, hybridFrozenMode, hybridLocalNormalReads } from '../../../compartido/hybrid-local-mode';
import { hybridNormalSourceService } from './hybrid-plan-normal-sources';
import { saveAssert } from './hybrid-plan-save-transport';
import type { AnnualPlanFilters } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridTrustedSources } from './hybrid-plan-server-originals';

const contextKey = (c: AnnualPlanFilters) => JSON.stringify([c.brand, c.className, c.year]);
/** Normal operation uses existing readers; manifests exist only behind the local test gate. */
export function createHybridOriginalSourceService(options: {
  normal?: (context: AnnualPlanFilters, request?: Request) => HybridTrustedSources;
  local?: () => HybridTrustedSources;
  startup?: typeof hybridLocalStartup;
  frozen?: typeof hybridFrozenMode;
  normalLocal?: typeof hybridLocalNormalReads;
} = {}) {
  return (context: AnnualPlanFilters, request?: Request): HybridTrustedSources => {
    const startup = (options.startup ?? hybridLocalStartup)();
    if (startup) {
      // A local experiment must never escape its capture by selecting another context.
      saveAssert(contextKey(startup.context) === contextKey(context), 423, 'local-source-context', 'Contexto fuera de la prueba local aislada.');
      saveAssert(!(startup.kind === 'merrell' && (options.frozen ?? hybridFrozenMode)()),
        423, 'frozen-persistence', 'Una captura congelada no puede guardarse en BigQuery.');
      if((options.normalLocal??hybridLocalNormalReads)())return (options.normal??hybridNormalSourceService)(context,request);
      return (options.local ?? hybridLocalCacheService)();
    }
    return (options.normal ?? hybridNormalSourceService)(context, request);
  };
}

export const hybridOriginalSourceService = createHybridOriginalSourceService();
