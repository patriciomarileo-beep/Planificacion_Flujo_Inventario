import { scenarioReceiptBudget, receiptScopeKey } from './planning-scenario-receipts-source';
import { indicatorKey } from './planning-scenario-indicators-model';
import { quantizeInventorySource } from './inventory-distribution-money';
import type { ScenarioReceiptPolicy } from './planning-scenario-receipts-model';
import { scenarioBusinessLine } from './planning-scenario-commercial-constraints';
import type { ScenarioMarginPolicy } from './planning-scenario-commercial-operations-model';
import { readScenarioCommercialPoint } from './planning-scenario-commercial-periods';
import { applyPlanningScenario } from './planning-scenario-operations';
import { scenarioMoney, scenarioUnits } from './planning-scenario-source';
import { scenarioCanonical } from './planning-scenario-model';
import { appendPlanningDraftOperation, checkScenarioDraftToken } from './planning-scenario-session';
import { rejectScenarioSession, scenarioDraftToken, sessionFreeze } from './planning-scenario-session-model';
import type { ScenarioCommand, ScenarioPolicy, ScenarioScope } from './planning-scenario-model';
import type { PlanningScenarioSession, ScenarioDraftToken, ScenarioInputValue, ScenarioSessionResult } from './planning-scenario-session-model';

function plainDecimal(text: string) {
  const [whole, fraction = ''] = text.replace(',', '.').split('.');
  const digits = fraction.replace(/0+$/, '');
  return whole.replace(/^0+(?=\d)/, '') + (digits ? '.' + digits : '');
}

/** Ungrouped input text, with comma or dot as decimal separator; visual thousands formatting stays outside this contract. */
export function parsePlanningScenarioInput(text: string, field: 'sales' | 'cost' | 'margin' | 'receipt-budget' | 'receipt-assignment' | 'financial-days-target' = 'sales', business = false): ScenarioInputValue {
  if (field==='financial-days-target')return parsePlanningScenarioInput(text,'sales',true);
  if (text.trim() === '') return { kind: 'empty', value: null, reason: 'Campo temporalmente vacío; no es cero.' };
  if (/^[+-]$/.test(text) || /^\d+[.,]$/.test(text))
    return { kind: 'incomplete', value: null, reason: 'Entrada temporal incompleta.' };
  if (field === 'margin') {
    if (!/^\d+(?:[.,]\d+)?$/.test(text) || text.length > 80 || !Number.isFinite(Number(text.replace(',', '.')))
      || Number(text.replace(',', '.')) > 100)
      return { kind: 'invalid', value: null, reason: 'Margen manual entre 0 y 100; negativos manuales sin política aprobada.' };
    const value = plainDecimal(text);
    return { kind: Number(value) === 0 ? 'zero' : 'valid', value, reason: null };
  }
  if (business) {
    if (!/^\d+(?:[.,]\d{1,17})?$/.test(text) || text.length > 80 || !Number.isFinite(Number(text.replace(',', '.')))
      || Number(text.replace(',', '.')) > Number.MAX_SAFE_INTEGER) return { kind: 'invalid', value: null, reason: 'Importe por Negocio no representable.' };
    const value = plainDecimal(text);
    return { kind: Number(value) === 0 ? 'zero' : 'valid', value, reason: null };
  }
  if (!/^\d+(?:[.,]\d{1,9})?$/.test(text))
    return { kind: 'invalid', value: null, reason: 'Ingresar un importe no negativo sin separador de miles, con hasta nueve decimales.' };
  try {
    const value = scenarioMoney(scenarioUnits(text.replace(',', '.')));
    if (!Number.isFinite(Number(value)) || Number(value) > Number.MAX_SAFE_INTEGER)
      return { kind: 'invalid', value: null, reason: 'Importe no representable.' };
    return { kind: scenarioUnits(value) === 0n ? 'zero' : 'valid', value, reason: null };
  } catch {
    return { kind: 'invalid', value: null, reason: 'Precisión monetaria incompatible.' };
  }
}
export function beginPlanningScenarioCellEdit(session: PlanningScenarioSession, token: ScenarioDraftToken,
  input: { id: string; operationId: string; month: number; scope: ScenarioScope; policy?: ScenarioPolicy; field?: 'sales' | 'cost' | 'margin' | 'receipt-budget' | 'receipt-assignment' | 'financial-days-target'; businessId?: string; marginPolicy?: ScenarioMarginPolicy; costPolicy?: ScenarioMarginPolicy; receiptPolicy?: ScenarioReceiptPolicy }): ScenarioSessionResult {
  const issues = checkScenarioDraftToken(session, token);
  if (issues.length) return rejectScenarioSession(session, issues[0].code, issues[0].reason);
  const d = session.draft!;
  if (d.edit) return rejectScenarioSession(session, 'cell-edit-open', 'Ya hay una celda en edición.');
  if (!input.id.trim() || !input.operationId.trim()
    || d.candidate.operations.some(o => o.command.id === input.operationId))
    return rejectScenarioSession(session, 'edit-identity', 'La edición requiere identificadores nuevos.');
  if (scenarioCanonical(input.scope) !== scenarioCanonical(d.origin))
    return rejectScenarioSession(session, 'draft-origin', 'La celda pertenece a otro alcance.');
  const m = d.candidate.months.find(m => m.month === input.month);
  const scope = input.scope;
  if(input.field==='receipt-budget'||input.field==='receipt-assignment'||input.field==='financial-days-target'){
    if(!m?.editable||!d.candidate.inventory&&!d.candidate.tbx)return rejectScenarioSession(session,'cell-unavailable','Mes o inventario no editable.');
    if(!input.receiptPolicy||!['preserve-manual','redistribute-unprotected'].includes(input.receiptPolicy))
      return rejectScenarioSession(session,'receipt-policy','Seleccionar la política financiera explícita.');
    if(input.field==='receipt-budget'&&scope.kind!=='general'||input.field==='receipt-assignment'&&scope.kind==='general')
      return rejectScenarioSession(session,'receipt-scope','Presupuesto y asignación tienen alcances diferentes.');
    const id=scope.kind==='general'?'general':JSON.stringify([scope.gender,scope.kind==='type'?scope.type:null]);
    const flow=d.candidate.inventory?.scopes.find(p=>p.id===id)?.months.find(p=>p.month===input.month);
    const target=(d.candidate.tbx?.receipts??d.candidate.inventory?.receiptPlan)?.targets.find(p=>p.month===input.month&&receiptScopeKey(p.scope)===receiptScopeKey(scope));
    const df=d.candidate.indicators?.points.find(p=>p.key===indicatorKey(scope,'financial-days',{kind:'month',month:input.month}));
    const initialText=input.field==='receipt-budget'?scenarioReceiptBudget(d.candidate,input.month)??''
      :input.field==='financial-days-target'?df?.value===null||df?.value===undefined?'':String(df.value)
      :target?.value??(d.candidate.tbx?String(d.candidate.tbx.funding.scopes.find(p=>p.selection.gender===(scope.kind==='general'?'__GTC_ALL__':JSON.stringify(scope.gender))&&p.selection.type===(scope.kind==='type'?JSON.stringify(scope.type):'__GTC_ALL__'))?.months.find(p=>p.month===input.month)?.receipts??''):(flow?.receipts===null||flow?.receipts===undefined?'':quantizeInventorySource(flow.receipts,9).value));
    const generation=session.generation+1;
    const edit={...structuredClone(input),checkpoint:d.candidate,initialText,text:initialText,
      input:parsePlanningScenarioInput(initialText,input.field),preview:null,error:null};
    return{ok:true,session:sessionFreeze({...session,generation,draft:{...d,version:generation,edit}})};
  }
  const p = !m ? undefined : scope.kind === 'general' ? m.general : scope.kind === 'gender'
    ? m.genders.find(p => p.gender === scope.gender) : m.groups.find(p => p.gender === scope.gender && p.type === scope.type);
  if (!m?.editable || p?.effectiveLedger === null || p?.effectiveLedger === undefined)
    return rejectScenarioSession(session, 'cell-unavailable', 'Mes o importe no editable; los pendientes no son ceros.');
  if (input.field === 'margin' && input.scope.kind !== 'type' && !input.marginPolicy)
    return rejectScenarioSession(session, 'aggregate-margin-policy', 'Margen de niveles superiores bloqueado.');
  if(input.field==='cost'&&(input.businessId===undefined||scope.kind!=='type')&&!input.costPolicy)
    return rejectScenarioSession(session,'cost-policy','Seleccionar explícitamente la política monetaria de costos.');
  const commercial = input.field === 'margin' || input.field === 'cost' ? readScenarioCommercialPoint(d.candidate, input.scope, input.month) : null;
  if ((input.field === 'margin' || input.field === 'cost') && !commercial)
    return rejectScenarioSession(session, 'commercial-source-required', 'Preparar las fuentes comerciales para editar margen.');
  if (input.field !== 'margin' && input.field !== 'cost' && input.scope.kind !== 'type' && !input.policy)
    return rejectScenarioSession(session, 'policy', 'Seleccionar explícitamente la política del reparto.');
  let business: ReturnType<typeof scenarioBusinessLine>['months'][number]['value'] | undefined;
  if (input.businessId !== undefined) {
    try { business = scenarioBusinessLine(d.candidate, input.scope, input.businessId).months.find(p => p.month === input.month)?.value; }
    catch (error) { return rejectScenarioSession(session, 'business-identity', error instanceof Error ? error.message : 'Negocio no disponible.'); }
    if (!business || business.sales === null || business.cost === null) return rejectScenarioSession(session, 'business-input-pending', 'Cruce comercial pendiente.');
  }
  const generation = session.generation + 1;
  const initialText = business ? String(input.field === 'margin' ? business.marginBasis ?? business.margin ?? '' : input.field === 'cost' ? business.cost : business.sales)
    : input.field === 'cost' ? commercial?.costLedger ?? '' : input.field === 'margin' ? commercial?.marginBasis == null ? '' : String(commercial.marginBasis) : p.effectiveLedger;
  const edit = { ...structuredClone(input), checkpoint: d.candidate, initialText, text: initialText,
    input: parsePlanningScenarioInput(initialText, input.field, input.businessId !== undefined), preview: null, error: null };
  return { ok: true, session: sessionFreeze({ ...session, generation, draft: { ...d, version: generation, edit } }) };
}
function editCommand(session: PlanningScenarioSession, value: string): ScenarioCommand {
  const e=session.draft!.edit!,scope=structuredClone(e.scope);
  const common={id:e.operationId,scenarioKey:e.checkpoint.identity.key,expectedVersion:e.checkpoint.version};
  if(e.field==='receipt-budget')return{...common,action:{kind:'set-receipt-budget',month:e.month,value,policy:e.receiptPolicy!}};
  if(e.field==='receipt-assignment'&&scope.kind!=='general')return{...common,action:{kind:'set-receipt-assignment',month:e.month,scope,value,semantics:'total',policy:e.receiptPolicy!}};
  if(e.field==='financial-days-target')return{...common,action:{kind:'set-receipts-from-financial-days',month:e.month,scope,value,policy:e.receiptPolicy!}};
  if(e.field==='cost')return{...common,action:e.businessId===undefined?{kind:'set-cost',month:e.month,scope,value,costPolicy:e.costPolicy}
    :{kind:'set-business-cost',month:e.month,scope,businessId:e.businessId,value,costPolicy:e.costPolicy}};
  if(e.businessId!==undefined){
    if(e.field==='margin')return{...common,action:{kind:'set-business-margin',month:e.month,scope,businessId:e.businessId,value,marginPolicy:e.marginPolicy}};
    return{...common,action:{kind:'set-business-sales',month:e.month,scope,businessId:e.businessId,value,policy:e.policy}};
  }
  if(e.field==='margin')return{...common,action:{kind:'set-margin',month:e.month,scope,value,marginPolicy:e.marginPolicy}};
  return{...common,action:{kind:'set-sales',month:e.month,scope,value,policy:e.policy}};
}
export function updatePlanningScenarioCellText(session: PlanningScenarioSession, token: ScenarioDraftToken,
  text: string): ScenarioSessionResult {
  const issues = checkScenarioDraftToken(session, token);
  if (issues.length) return rejectScenarioSession(session, issues[0].code, issues[0].reason);
  const d = session.draft!, e = d.edit;
  if (!e) return rejectScenarioSession(session, 'no-cell-edit', 'No hay una celda en edición.');
  if (text === e.text) return { ok: true, session };
  const input = parsePlanningScenarioInput(text, e.field, e.businessId !== undefined);
  // Every valid prefix uses the same checkpoint and command identity, never the previous preview.
  const result = input.value === null ? null : applyPlanningScenario(e.checkpoint, editCommand(session, input.value));
  const preview = result?.ok ? result.scenario : null;
  const error = result && !result.ok ? result.reason : input.kind === 'invalid' ? input.reason : null;
  const generation = session.generation + 1;
  return { ok: true, session: sessionFreeze({ ...session, generation, draft: { ...d, version: generation,
    edit: { ...e, text, input, preview, error } } }) };
}
export function confirmPlanningScenarioCellEdit(session: PlanningScenarioSession, token: ScenarioDraftToken): ScenarioSessionResult {
  const issues = checkScenarioDraftToken(session, token);
  if (issues.length) return rejectScenarioSession(session, issues[0].code, issues[0].reason);
  const d = session.draft!, e = d.edit;
  if (!e || e.input.value === null || e.error)
    return rejectScenarioSession(session, 'unconfirmed-input', e?.error ?? e?.input.reason ?? 'No hay un importe válido para confirmar.');
  // Remove only the buffer in a private branch. A rejected core operation returns the exact incoming session.
  const withoutBuffer = { ...session, draft: { ...d, edit: null } };
  const result = appendPlanningDraftOperation(withoutBuffer, scenarioDraftToken(withoutBuffer)!,
    editCommand(session, e.input.value), d.origin);
  return result.ok ? result : rejectScenarioSession(session, result.code, result.reason);
}
export function cancelPlanningScenarioCellEdit(session: PlanningScenarioSession, token: ScenarioDraftToken): ScenarioSessionResult {
  const issues = checkScenarioDraftToken(session, token);
  if (issues.length) return rejectScenarioSession(session, issues[0].code, issues[0].reason);
  if (!session.draft?.edit) return rejectScenarioSession(session, 'no-cell-edit', 'No hay una celda en edición.');
  const generation = session.generation + 1;
  return { ok: true, session: sessionFreeze({ ...session, generation, draft: { ...session.draft, version: generation, edit: null } }) };
}
