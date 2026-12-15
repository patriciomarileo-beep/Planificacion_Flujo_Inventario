export const EXCLUDED_INVENTORY_CLASSES = ['SERVICIOS', 'UNIFORMES'] as const;

export function isIncludedInventoryClass(className: string): boolean {
  return !EXCLUDED_INVENTORY_CLASSES.some(excluded => excluded === className.trim().toUpperCase());
}
