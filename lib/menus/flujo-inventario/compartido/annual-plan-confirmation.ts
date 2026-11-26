import { validateAnnualPlanMonths } from './inventory-annual-plan';
import type { AnnualInventoryPlan, AnnualPlanFilters } from './inventory-annual-plan';

export function confirmedAnnualPlan(raw: unknown, filters: AnnualPlanFilters): AnnualInventoryPlan {
  const message = 'No se pudo confirmar la respuesta del guardado. Se conservan tus cambios; vuelve a consultar el plan antes de reintentar.';
  try {
    if (!raw || typeof raw !== 'object') throw new Error();
    const plan = raw as AnnualInventoryPlan;
    if (plan.year !== filters.year || plan.brand !== filters.brand || plan.className !== filters.className
      || typeof plan.id !== 'string' || !plan.id.trim() || plan.id.length > 80
      || typeof plan.updatedAt !== 'string' || !Number.isFinite(Date.parse(plan.updatedAt))
      || typeof plan.updatedBy !== 'string' || !plan.updatedBy.trim()) throw new Error();
    return { ...plan, months: validateAnnualPlanMonths(plan.months, filters.year) };
  } catch { throw new Error(message); }
}
