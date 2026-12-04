export const COMPANY_ROLES = ['ADMINISTRADOR', 'PLANIFICADOR FINANCIERO', 'ANALISTA COMERCIAL', 'EJECUTIVO COMERCIAL'] as const;
export type CompanyRole = typeof COMPANY_ROLES[number];
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const companyDomains = () => (process.env.ALLOWED_EMAIL_DOMAIN || 'forus.cl').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
export function isAllowedCompanyEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@\u0000-\u001f]+@[^\s@]+$/.test(normalized) && companyDomains().includes(normalized.split('@')[1]);
}
export function isCompanyRole(role: unknown): role is CompanyRole {
  return typeof role === 'string' && (COMPANY_ROLES as readonly string[]).includes(role);
}
export interface CompanyUser { email: string; personId: string; role: CompanyRole; allowedBrands: string[] | null }
export function canEditCompanyData(user: Pick<CompanyUser, 'role'>): boolean {
  return user.role === 'ADMINISTRADOR' || user.role === 'PLANIFICADOR FINANCIERO' || user.role === 'ANALISTA COMERCIAL';
}
export interface CompanyAccessRow { personId: unknown; active: unknown; role: unknown; assignedRole?: unknown; brands?: unknown }
export const normalizeBrand = (brand: string) => brand.trim().toUpperCase();
export function normalizeBrands(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 500 || value.some(brand => typeof brand !== 'string'
    || !brand.trim() || brand.length > 120 || /[\u0000-\u001f]/.test(brand) || brand.startsWith('__'))) return null;
  return [...new Set(value.map(normalizeBrand))].sort();
}
export function canAccessBrand(user: Pick<CompanyUser, 'allowedBrands'>, brand: unknown): boolean {
  return user.allowedBrands === null || (typeof brand === 'string' && user.allowedBrands.includes(normalizeBrand(brand)));
}
export function accessScope(user: CompanyUser): string {
  return JSON.stringify([user.personId, user.email, user.role, user.allowedBrands]);
}
export function resolveCompanyUser(email: string, rows: CompanyAccessRow[]): CompanyUser | null {
  if (!isAllowedCompanyEmail(email) || rows.length === 0 || rows.length > 100) return null;
  if (rows.some(row => (row.active !== 1 && row.active !== '1') || !isCompanyRole(row.assignedRole ?? row.role)
    || typeof row.personId !== 'string' || !row.personId.trim())) return null;
  if (new Set(rows.map(row => row.personId)).size !== 1) return null;
  const assignments = rows.filter(row => row.assignedRole !== undefined && row.assignedRole !== null);
  if (assignments.length && (assignments.length !== rows.length || new Set(assignments.map(row =>
    JSON.stringify([row.assignedRole, normalizeBrands(row.brands)]))).size !== 1
    || assignments.some(row => normalizeBrands(row.brands) === null))) return null;
  const role = assignments.length ? assignments[0].assignedRole as CompanyRole
    : COMPANY_ROLES.find(role => rows.some(row => row.role === role))!;
  return { email: normalizeEmail(email), personId: rows[0].personId as string, role,
    allowedBrands: role === 'ANALISTA COMERCIAL' ? normalizeBrands(assignments[0]?.brands ?? [])! : null };
}
