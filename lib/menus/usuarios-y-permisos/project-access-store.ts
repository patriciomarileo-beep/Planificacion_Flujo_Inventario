import { randomUUID } from 'node:crypto';
import { saveAuditParams, saveAuditSql } from '../../compartido/save-audit';
import type { SaveActor } from '../../compartido/save-audit';
import type { BigQuery, Query } from '@google-cloud/bigquery';
import { COMPANY_USERS_TABLE } from '../../compartido/company-access';
import { PROJECT_ACCESS_TABLE } from './project-access-table';
import { companyDomains, isAllowedCompanyEmail, isCompanyRole, normalizeBrands, normalizeEmail } from '../../compartido/company-policy';
import type { CompanyRole } from '../../compartido/company-policy';
import { INVENTORY_BRAND_TABLE } from '../flujo-inventario/compartido/inventory-brand-catalog';

export class ProjectAccessValidationError extends Error {}
export interface ManagedUser {
  personId: string; email: string; name: string; corporateRole: string;
  role: CompanyRole | null; brands: string[]; updatedAt: string | null;
}
export function parseProjectAssignment(body: unknown) {
  if (!body || typeof body !== 'object') throw new ProjectAccessValidationError('Solicitud inválida.');
  const value = body as Record<string, unknown>;
  const brands = normalizeBrands(value.brands);
  if (typeof value.email !== 'string' || !isAllowedCompanyEmail(value.email) || !isCompanyRole(value.role)
    || !brands || (value.role === 'ANALISTA COMERCIAL' && !brands.length)
    || (value.expectedUpdatedAt !== null && typeof value.expectedUpdatedAt !== 'string')) {
    throw new ProjectAccessValidationError('Selecciona un usuario activo, un rol válido y al menos una marca para Analista Comercial.');
  }
  return { email: normalizeEmail(value.email), role: value.role, brands, expectedUpdatedAt: value.expectedUpdatedAt as string | null };
}
export function createProjectAccessStore(client: Pick<BigQuery, 'query'>) {
  const query = async (sql: string, params: Record<string, unknown> = {}, types?: Query['types']) => {
    const [rows] = await client.query({ query: sql, params, ...(types ? { types } : {}), location: 'us-east4',
      maximumBytesBilled: '100000000', useQueryCache: false });
    return rows as Array<Record<string, unknown>>;
  };
  async function brands(): Promise<string[]> {
    return (await query(`SELECT DISTINCT UPPER(TRIM(MARCA)) AS brand FROM \`${INVENTORY_BRAND_TABLE}\`
      WHERE MARCA IS NOT NULL AND TRIM(MARCA) != '' ORDER BY brand`)).map(row => String(row.brand));
  }
  async function read(email: string): Promise<ManagedUser> {
    if (!isAllowedCompanyEmail(email)) throw new ProjectAccessValidationError('Correo corporativo inválido.');
    email = normalizeEmail(email);
    const rows = await query(`SELECT DISTINCT CAST(id_persona AS STRING) AS personId, activo AS active,
      UPPER(TRIM(rol)) AS role, TRIM(CONCAT(COALESCE(nombre, ''), ' ', COALESCE(apellido_paterno, ''), ' ', COALESCE(apellido_materno, ''))) AS name
      FROM \`${COMPANY_USERS_TABLE}\` WHERE LOWER(TRIM(mail)) = @email LIMIT 101`, { email });
    if (!rows.length || rows.length > 100 || rows.some(row => Number(row.active) !== 1 || !row.personId)
      || new Set(rows.map(row => row.personId)).size !== 1) throw new ProjectAccessValidationError('El usuario debe estar activo y tener una identidad única en Talana.');
    const personId = String(rows[0].personId);
    const assignments = await query(`SELECT ROL AS role, MARCAS AS brands, CAST(ACTUALIZADO_EN AS STRING) AS updatedAt
      FROM \`${PROJECT_ACCESS_TABLE}\` WHERE ID_PERSONA = @personId AND EMAIL = @email LIMIT 2`, { personId, email });
    if (assignments.length > 1) throw new Error('Asignación duplicada: revisa la tabla de permisos.');
    const assignment = assignments[0];
    const corporateRole = rows.map(row => String(row.role ?? '')).join(', ');
    return { personId, email, name: String(rows[0].name || email), corporateRole,
      role: isCompanyRole(assignment?.role) ? assignment.role : isCompanyRole(rows[0].role) ? rows[0].role : null,
      brands: normalizeBrands(assignment?.brands ?? []) ?? [], updatedAt: assignment ? String(assignment.updatedAt) : null };
  }
  async function list(search: string) {
    const users = await query(`WITH people AS (
      SELECT LOWER(TRIM(mail)) AS email, CAST(id_persona AS STRING) AS personId,
        MAX(TRIM(CONCAT(COALESCE(nombre, ''), ' ', COALESCE(apellido_paterno, ''), ' ', COALESCE(apellido_materno, '')))) AS name,
        STRING_AGG(DISTINCT UPPER(TRIM(rol)), ', ') AS corporateRole
      FROM \`${COMPANY_USERS_TABLE}\`
      WHERE mail IS NOT NULL AND SPLIT(LOWER(TRIM(mail)), '@')[SAFE_OFFSET(1)] IN UNNEST(@domains)
      GROUP BY email, personId HAVING COUNTIF(activo IS NULL OR activo != 1) = 0
    ) SELECT email, personId, name, corporateRole FROM people
    WHERE @search = '' OR STRPOS(LOWER(CONCAT(name, ' ', email)), @search) > 0
    ORDER BY name, email LIMIT 101`, { domains: companyDomains(), search: search.trim().toLowerCase().slice(0, 120) });
    return { users: users.slice(0, 100), hasMore: users.length > 100 };
  }
  async function save(body: unknown, actor: SaveActor): Promise<ManagedUser> {
    const input = parseProjectAssignment(body);
    const person = await read(input.email);
    const available = await brands();
    if (input.brands.some(brand => !available.includes(brand))) throw new ProjectAccessValidationError('Una de las marcas seleccionadas no está disponible en el portal.');
    if (person.updatedAt !== input.expectedUpdatedAt) throw new ProjectAccessValidationError('Otro administrador modificó este usuario. Vuelve a abrirlo antes de guardar.');
    const audit = saveAuditParams(actor, randomUUID(), person.personId);
    await query(`BEGIN TRANSACTION;
      ASSERT (SELECT COUNT(*) FROM \`${PROJECT_ACCESS_TABLE}\` WHERE ID_PERSONA = @personId AND EMAIL = @email) <= 1 AS 'Asignacion duplicada';
      ASSERT (SELECT COALESCE(MAX(CAST(ACTUALIZADO_EN AS STRING)), '') FROM \`${PROJECT_ACCESS_TABLE}\`
        WHERE ID_PERSONA = @personId AND EMAIL = @email) = @expected AS 'Los permisos cambiaron; vuelve a cargar el usuario';
      ${saveAuditSql('GUARDAR_PERMISOS', 'USUARIOS_Y_PERMISOS', '/api/admin/users', PROJECT_ACCESS_TABLE,
        `(SELECT TO_JSON(ARRAY(SELECT AS STRUCT * FROM \`${PROJECT_ACCESS_TABLE}\` WHERE ID_PERSONA = @personId AND EMAIL = @email)))`,
        `TO_JSON(STRUCT(@personId AS personId, @email AS email, @role AS rol, @brands AS marcas))`)}
      MERGE \`${PROJECT_ACCESS_TABLE}\` t USING (SELECT @personId AS id, @email AS email) s
      ON t.ID_PERSONA = s.id AND t.EMAIL = s.email
      WHEN MATCHED THEN UPDATE SET ROL = @role, MARCAS = @brands, ACTUALIZADO_EN = CURRENT_TIMESTAMP(), ACTUALIZADO_POR = @actor
      WHEN NOT MATCHED THEN INSERT (ID_PERSONA, EMAIL, ROL, MARCAS, ACTUALIZADO_EN, ACTUALIZADO_POR)
        VALUES (@personId, @email, @role, @brands, CURRENT_TIMESTAMP(), @actor);
      COMMIT TRANSACTION;`, { personId: person.personId, email: input.email, role: input.role, brands: input.brands,
        ...audit, actor: normalizeEmail(actor.email), expected: input.expectedUpdatedAt ?? '' }, { brands: ['STRING'] });
    return read(input.email);
  }
  return { list, read, brands, save };
}
