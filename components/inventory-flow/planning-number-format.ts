export type MoneyDecimals = 0 | 2;

const moneyFormats = {
  0: new Intl.NumberFormat('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};
export function formatPlanningMoney(value: number, decimals: MoneyDecimals): string {
  return moneyFormats[decimals].format(Object.is(value, -0) ? 0 : value);
}
const marginFormat = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export function formatPlanningMargin(value: number): string {
  return marginFormat.format(Object.is(value, -0) ? 0 : value);
}
// Display precision never participates in editing or scenario calculations.
export function planningEditValue(value: string | number, exactValue: number | null | undefined, manual: boolean): string | number {
  return !manual && exactValue !== null && exactValue !== undefined && Number.isFinite(exactValue) ? exactValue : value;
}
