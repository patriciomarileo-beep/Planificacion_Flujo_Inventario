import type { ScenarioMonth } from './projection-model';

export type Semester = 1 | 2;
export const monthKey = (year: number, month: number) => `${year}-${month}`;
const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const valid = (value: number | null | undefined): value is number => value !== null && value !== undefined && Number.isFinite(value);

export function semesterMonths(year: number, semester: Semester) {
  return Array.from({ length: 6 }, (_, index) => ({ year, month: (semester === 1 ? 1 : 7) + index }));
}

export function calculateInventoryDays(rows: ScenarioMonth[], year: number, closingMonth: number) {
  const closeRows = rows.filter((row) => row.year === year && row.month === closingMonth);
  const closing = closeRows.length === 1 && valid(closeRows[0].closing) ? closeRows[0].closing : null;
  const reference = Array.from({ length: 6 }, (_, offset) => {
    const index = year * 12 + closingMonth + offset;
    const refYear = Math.floor(index / 12);
    const month = index % 12 + 1;
    const matches = rows.filter((row) => row.year === refYear && row.month === month);
    return { year: refYear, month, cost: matches.length === 1 && valid(matches[0].cost) && matches[0].cost >= 0 ? matches[0].cost : null };
  });
  const errors: string[] = [];
  const missingCosts = reference.filter((row) => row.cost === null);
  if (missingCosts.length > 0) errors.push(`Costos futuros pendientes o invalidos: ${missingCosts.map((row) => monthKey(row.year, row.month)).join(', ')}.`);
  const totalCost = missingCosts.length === 0 ? reference.reduce((sum, row) => sum + row.cost!, 0) : null;
  const dailyCost = valid(totalCost) && totalCost > 0 && Number.isFinite(totalCost / 180) ? totalCost / 180 : null;
  if (missingCosts.length === 0 && dailyCost === null) errors.push('El costo diario de referencia debe ser positivo y calculable.');
  if (closing === null) errors.push(`El cierre de ${monthKey(year, closingMonth)} esta pendiente; complete el escenario y sus meses anteriores.`);
  const currentDaysValue = closing !== null && dailyCost !== null ? closing / dailyCost : null;
  const currentDays = valid(currentDaysValue) ? currentDaysValue : null;
  if (closing !== null && dailyCost !== null && currentDays === null) errors.push('Los dias estimados estan fuera del rango calculable.');
  return { closingMonth, closing, reference, totalCost, dailyCost, currentDays, errors };
}

export function calculateInventoryTarget(rows: ScenarioMonth[], year: number, semester: Semester, targetDays: number | null) {
  const indicator = calculateInventoryDays(rows, year, semester === 1 ? 6 : 12);
  const { closingMonth, closing, reference, totalCost, dailyCost, currentDays } = indicator;
  const errors = [...indicator.errors];
  const daysValid = valid(targetDays) && targetDays >= 0;
  if (!daysValid) errors.push('Ingrese dias objetivo validos, mayores o iguales a cero.');
  const stockValue = dailyCost !== null && daysValid ? targetDays * dailyCost : null;
  const targetStock = valid(stockValue) ? stockValue : null;
  if (dailyCost !== null && daysValid && targetStock === null) errors.push('El inventario objetivo esta fuera del rango calculable.');
  const differenceValue = targetStock !== null && closing !== null ? targetStock - closing : null;
  const difference = valid(differenceValue) ? differenceValue : null;
  if (targetStock !== null && closing !== null && difference === null) errors.push('La diferencia de inventario esta fuera del rango calculable.');
  return {
    year, semester, closingMonth, closing, reference, totalCost, dailyCost, currentDays, targetStock, difference,
    additional: difference !== null && Number.isFinite(money(difference)) ? Math.max(0, money(difference)) : null,
    excess: difference === null ? null : Math.max(0, -difference), errors,
  };
}

export interface DistributionEntry { selected: boolean; amount: string }
export type Distribution = Record<string, DistributionEntry>;
export interface DistributionDraft {
  year: number;
  semester: Semester;
  targetDays: number;
  requested: number;
  signature: string;
  entries: Distribution;
}
export interface ObjectiveSettings { semester: Semester; days: string; draft: DistributionDraft | null }

export function scenarioSignature(rows: ScenarioMonth[]): string {
  return JSON.stringify(rows.map((row) => [row.year, row.month, row.opening, row.sales, row.margin, row.receipts, row.adjustments, row.cost, row.closing]));
}

export function validateDistribution(rows: ScenarioMonth[], draft: DistributionDraft) {
  const errors: string[] = [];
  const objective = calculateInventoryTarget(rows, draft.year, draft.semester, draft.targetDays);
  errors.push(...objective.errors);
  if (objective.additional !== draft.requested) errors.push('La necesidad solicitada ya no coincide con el objetivo; prepare una nueva distribucion.');
  const allowed = new Set(semesterMonths(draft.year, draft.semester).map((row) => monthKey(row.year, row.month)));
  const additions: Record<string, number> = {};
  if (draft.year !== 2027) errors.push('La distribucion esta habilitada solo para 2027.');
  if (!Number.isFinite(draft.requested) || draft.requested <= 0 || !Number.isSafeInteger(Math.round(draft.requested * 100))) errors.push('El monto solicitado debe ser positivo y estar dentro del rango calculable.');
  for (const [key, entry] of Object.entries(draft.entries)) {
    if (!entry.selected) continue;
    const row = rows.find((item) => monthKey(item.year, item.month) === key);
    const value = entry.amount.trim() === '' ? Number.NaN : Number(entry.amount);
    if (!allowed.has(key) || !row || row.phase !== 'projection' || !valid(row.receipts) || row.receipts < 0 || !valid(row.closing)) {
      errors.push(`${key}: mes no planificable o con informacion incompleta.`);
    } else if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100)) || Math.abs(value - money(value)) > 0.0000001) {
      errors.push(`${key}: ingrese un adicional no negativo con hasta dos decimales.`);
    } else if (value > 0) additions[key] = money(value);
  }
  const assigned = money(Object.values(additions).reduce((sum, value) => sum + value, 0));
  const remaining = money(draft.requested - assigned);
  if (Object.keys(additions).length === 0) errors.push('Seleccione al menos un mes y asigne un importe positivo.');
  if (remaining > 0) errors.push(`La distribucion no alcanza el monto solicitado: faltan ${remaining} MM CLP.`);
  if (remaining < 0) errors.push(`La distribucion supera el monto solicitado en ${-remaining} MM CLP.`);
  return { additions, assigned, remaining, errors, valid: errors.length === 0 };
}

export function proportionalDistribution(rows: ScenarioMonth[], draft: DistributionDraft): Distribution | null {
  const selected = semesterMonths(draft.year, draft.semester)
    .map((item) => monthKey(item.year, item.month)).filter((key) => draft.entries[key]?.selected)
    .map((key) => ({ key, row: rows.find((row) => monthKey(row.year, row.month) === key) }));
  if (selected.length === 0 || selected.some(({ row }) => !row || !valid(row.receipts) || row.receipts < 0)) return null;
  const weights = selected.reduce((sum, { row }) => sum + row!.receipts!, 0);
  const cents = Math.round(draft.requested * 100);
  if (!Number.isFinite(weights) || weights <= 0 || !Number.isSafeInteger(cents) || cents <= 0) return null;
  const shares = selected.map(({ key, row }) => {
    const exact = cents * (row!.receipts! / weights);
    return { key, cents: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let rest = cents - shares.reduce((sum, row) => sum + row.cents, 0);
  const ordered = [...shares].sort((a, b) => b.remainder - a.remainder || a.key.localeCompare(b.key));
  for (let index = 0; rest > 0; index += 1, rest -= 1) ordered[index % ordered.length].cents += 1;
  const entries = { ...draft.entries };
  for (const share of shares) entries[share.key] = { selected: true, amount: (share.cents / 100).toFixed(2) };
  return entries;
}

export interface ReceiptApplication {
  year: number;
  semester: Semester;
  targetDays: number;
  before: Record<string, string | undefined>;
  after: Record<string, string>;
  additions: Record<string, number>;
  afterSignature: string;
}
export interface ReceiptPlanState {
  values: Record<string, string>;
  application: ReceiptApplication | null;
  notice: string | null;
}
export const createReceiptPlan = (): ReceiptPlanState => ({ values: {}, application: null, notice: null });
export type ReceiptPlanAction =
  | { type: 'reset-all' }
  | { type: 'edit'; key: string; value: string }
  | { type: 'reset'; key: string }
  | { type: 'apply'; draft: DistributionDraft; rows: ScenarioMonth[]; expectedValues: string; afterSignature: string }
  | { type: 'undo' };

export function previewReceipts(values: Record<string, string>, rows: ScenarioMonth[], draft: DistributionDraft): Record<string, string> | null {
  const validated = validateDistribution(rows, draft);
  if (!validated.valid) return null;
  const next = { ...values };
  for (const [key, extra] of Object.entries(validated.additions)) {
    const row = rows.find((row) => monthKey(row.year, row.month) === key)!;
    const total = row.receipts! + extra;
    if (!Number.isFinite(total)) return null;
    next[key] = String(total);
  }
  return next;
}

export function receiptPlanReducer(state: ReceiptPlanState, action: ReceiptPlanAction): ReceiptPlanState {
  if (action.type === 'reset-all') return createReceiptPlan();
  if (action.type === 'edit') return { ...state, values: { ...state.values, [action.key]: action.value }, notice: null };
  if (action.type === 'reset') {
    const values = { ...state.values }; delete values[action.key];
    return { ...state, values, notice: null };
  }
  if (action.type === 'undo') {
    if (!state.application) return state;
    const values = { ...state.values };
    const preserved: string[] = [];
    for (const [key, previous] of Object.entries(state.application.before)) {
      if (values[key] !== state.application.after[key]) { preserved.push(key); continue; }
      if (previous === undefined) delete values[key]; else values[key] = previous;
    }
    return { values, application: null, notice: preserved.length > 0
      ? `Aplicacion deshecha. Se conservaron ediciones posteriores en: ${preserved.join(', ')}.`
      : 'Aplicacion deshecha; se restauraron las recepciones anteriores.' };
  }
  if (state.application) return { ...state, notice: 'Ya hay una aplicacion activa; deshagala antes de aplicar otra distribucion.' };
  if (JSON.stringify(state.values) !== action.expectedValues || scenarioSignature(action.rows) !== action.draft.signature) {
    return { ...state, notice: 'La sugerencia quedo obsoleta. Genere una nueva distribucion.' };
  }
  const values = previewReceipts(state.values, action.rows, action.draft);
  if (!values) return { ...state, notice: 'La distribucion no es valida; revise los importes y los meses.' };
  const additions = validateDistribution(action.rows, action.draft).additions;
  const before: ReceiptApplication['before'] = {};
  const after: ReceiptApplication['after'] = {};
  for (const key of Object.keys(additions)) { before[key] = state.values[key]; after[key] = values[key]; }
  return { values, notice: 'Recepciones adicionales aplicadas al escenario temporal.', application: {
    year: action.draft.year, semester: action.draft.semester, targetDays: action.draft.targetDays,
    before, after, additions, afterSignature: action.afterSignature,
  } };
}
