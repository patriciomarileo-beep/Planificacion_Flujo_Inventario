const ROYALTY_CLASSES: Readonly<Record<string, readonly string[]>> = {
  'CATERPILLAR': ['CALZADO'],
  'MERRELL': ['CALZADO'],
  'HUSH PUPPIES': ['CALZADO'],
  'HUSH PUPPIES KIDS': ['VESTUARIO'],
  'UNDER ARMOUR': ['ACCESORIOS'],
};

export function showRoyalty(brand: string, className: string): boolean {
  return ROYALTY_CLASSES[brand.trim().toUpperCase()]?.includes(className.trim().toUpperCase()) ?? false;
}
