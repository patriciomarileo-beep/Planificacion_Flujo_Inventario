export function normalizeBrandSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-CL').trim();
}

export function filterBrands(brands: readonly string[], search: string): string[] {
  const term = normalizeBrandSearch(search);
  return term ? brands.filter((brand) => normalizeBrandSearch(brand).includes(term)) : [...brands];
}
