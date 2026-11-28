import type { AnnualInventoryPlan } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { ScenarioMonth } from './projection-model';
/** Compatibility shim: saved annual plans are never sources for automatic V2. */
export function useAnnualInventoryPlan(_active: boolean, _brand: string, _className: string, _year: number, _signature: string) {
  return { plan: null as AnnualInventoryPlan | null, savedMonths: [] as ScenarioMonth[], loadedPlans: [] as AnnualInventoryPlan[],
    loading: false, readError: null, pristine: false, dirty: false, retry: () => {} };
}
