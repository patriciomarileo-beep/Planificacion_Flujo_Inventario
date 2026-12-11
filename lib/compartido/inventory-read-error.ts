import { InventoryValidationBudgetError } from './inventory-validation-budget';

export type InventoryReadErrorCode = 'authentication_required'|'permission_denied'|'budget_insufficient'
  |'test_context_not_authorized'|'controlled_test_unavailable'|'invalid_request'|'source_incompatible'|'read_failed';
export interface InventoryReadFailure { status:number;code:InventoryReadErrorCode;error:string }
interface KnownReaderError { status:number;error:string }

/** Public messages are constants or explicit application validations, never raw SDK errors. */
export function inventoryReadFailure(error:unknown,fallback:string,known?:KnownReaderError):InventoryReadFailure {
  if(error instanceof InventoryValidationBudgetError){
    if(error.reason==='budget')return {status:413,code:'budget_insufficient',error:'El presupuesto autorizado no alcanza para esta lectura. No se ejecutó la consulta rechazada.'};
    if(error.reason==='context')return {status:403,code:'test_context_not_authorized',error:'El contexto o la lectura no están autorizados para esta prueba controlada.'};
    return {status:409,code:'controlled_test_unavailable',error:'La prueba controlada no está disponible. Revisa su estado antes de volver a intentar la lectura.'};
  }
  if(known)return {status:known.status,error:known.error,code:known.status===413?'budget_insufficient':known.status===403?'test_context_not_authorized':known.status===401?'authentication_required':known.status===409?'source_incompatible':known.status===400?'invalid_request':'read_failed'};
  const value=error&&typeof error==='object'?error as {code?:unknown;errors?:Array<{reason?:string}>;response?:{status?:unknown;data?:{error?:unknown}}}:null;
  const code=value?.code??value?.response?.status;
  const reasons=Array.isArray(value?.errors)?value.errors.map(item=>item&&typeof item==='object'?item.reason:undefined):[];
  if(reasons.includes('billingTierLimitExceeded'))return {status:413,code:'budget_insufficient',error:'La lectura supera el límite de procesamiento autorizado.'};
  if(reasons.some(reason=>reason==='quotaExceeded'||reason==='rateLimitExceeded'))return {status:429,code:'read_failed',error:'El servicio de datos alcanzó su cuota de solicitudes. Intenta nuevamente más tarde.'};
  if([401,16,'401','UNAUTHENTICATED','invalid_grant'].includes(code as string|number)||value?.response?.data?.error==='invalid_grant')
    return {status:401,code:'authentication_required',error:'No se pudo autenticar el lector de datos en Google Cloud. Revisa la sesión ADC del servidor.'};
  if([403,7,'403','PERMISSION_DENIED'].includes(code as string|number)||reasons.includes('accessDenied'))
    return {status:403,code:'permission_denied',error:'La cuenta del lector no tiene permisos para acceder a esta fuente de datos.'};
  return {status:502,code:'read_failed',error:fallback};
}
