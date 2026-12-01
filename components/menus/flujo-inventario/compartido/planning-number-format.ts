export type MoneyDecimals = 0 | 2;

const moneyFormats = {
  0: new Intl.NumberFormat('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};
export function formatPlanningMoney(value: number, decimals: MoneyDecimals): string {
  const displayedValue = Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value;
  return moneyFormats[decimals].format(displayedValue);
}
const percentFormat = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ratioFormat = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dayFormats = {
  0: new Intl.NumberFormat('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
  2: new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  auto: new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }),
};
export function formatPlanningDays(value: number, decimals?: 0 | 2): string {
  return dayFormats[decimals ?? 'auto'].format(value);
}
export function formatPlanningPercent(value: number): string {
  return percentFormat.format(Object.is(value, -0) ? 0 : value);
}
export function formatPlanningRatio(value: number): string {
  return ratioFormat.format(Object.is(value, -0) ? 0 : value);
}
export function formatPlanningMargin(value: number): string {
  return formatPlanningPercent(value);
}
// Display precision never participates in editing or scenario calculations.
export function planningEditValue(value: string | number, exactValue: number | null | undefined, manual: boolean): string | number {
  return !manual && exactValue !== null && exactValue !== undefined && Number.isFinite(exactValue) ? exactValue : value;
}
