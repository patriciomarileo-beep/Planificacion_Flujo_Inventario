export const COMPANY_ROLES = ['ADMINISTRADOR', 'PLANIFICADOR FINANCIERO', 'ANALISTA COMERCIAL'] as const;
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
export interface CompanyUser { email: string; personId: string; role: CompanyRole }
export interface CompanyAccessRow { personId: unknown; active: unknown; role: unknown }
export function resolveCompanyUser(email: string, rows: CompanyAccessRow[]): CompanyUser | null {
  if (!isAllowedCompanyEmail(email) || rows.length === 0 || rows.length > 100) return null;
  if (rows.some(row => (row.active !== 1 && row.active !== '1') || !isCompanyRole(row.role)
    || typeof row.personId !== 'string' || !row.personId.trim())) return null;
  if (new Set(rows.map(row => row.personId)).size !== 1) return null;
  const role = COMPANY_ROLES.find(role => rows.some(row => row.role === role))!;
  return { email: normalizeEmail(email), personId: rows[0].personId as string, role };
}
