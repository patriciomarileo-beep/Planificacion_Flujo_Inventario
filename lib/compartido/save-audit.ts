import type { CompanyUser } from './company-policy';

export const SAVE_AUDIT_TABLE = 'forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_USUARIOS_ING_ACCOUNTABILITY';
export type SaveActor = Pick<CompanyUser, 'email' | 'personId' | 'role'>;

// Insert this statement inside the same BigQuery transaction as the change.
export function saveAuditSql(action: string, module: string, route: string, resource: string, previousSql: string, nextSql: string) {
  return `INSERT INTO \`${SAVE_AUDIT_TABLE}\`
    (evento_id, operacion_id, fecha_evento, usuario_email, usuario_id, usuario_rol, accion, modulo,
     descripcion, recurso, registro_id, estado, ruta, metodo, datos_anteriores, datos_nuevos)
    VALUES (GENERATE_UUID(), @auditOperationId, CURRENT_TIMESTAMP(), @auditEmail, @auditPersonId, @auditRole,
      '${action}', '${module}', '${action}', '${resource}', @auditRecordId, 'EXITO', '${route}', 'POST',
      ${previousSql}, ${nextSql});`;
}
export function saveAuditParams(actor: SaveActor, operationId: string, recordId: string) {
  if (!actor.email || !actor.personId || !actor.role) throw new Error('No se pudo identificar al usuario que guarda.');
  return { auditEmail: actor.email, auditPersonId: actor.personId, auditRole: actor.role,
    auditOperationId: operationId, auditRecordId: recordId };
}
