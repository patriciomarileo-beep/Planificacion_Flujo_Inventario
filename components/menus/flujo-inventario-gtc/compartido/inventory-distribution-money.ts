/** Exact monetary quanta. These helpers do not round source amounts. */
export type InventoryAmount = number | string | null;
export function inventoryUnits(value: InventoryAmount, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 9) throw Error('Invalid monetary precision');
  if (value === null || value === undefined) throw Error('Missing amount');
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) throw Error('Unsafe numeric amount');
  const text = String(value);
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match || text.length > 120) throw Error('Invalid amount');
  const exponent = Number(match[4] ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 100) throw Error('Invalid exponent');
  const digits = match[2] + (match[3] ?? '');
  const power = decimals + exponent - (match[3]?.length ?? 0);
  let amount = BigInt(digits);
  if (power < 0) {
    const divisor = 10n ** BigInt(-power);
    if (amount % divisor !== 0n) throw Error('Amount exceeds declared precision');
    amount /= divisor;
  } else amount *= 10n ** BigInt(power);
  if (amount.toString().length > 48) throw Error('Amount exceeds supported size');
  return match[1] === '-' ? -amount : amount;
}
export function inventoryMoney(amount: bigint, decimals: number): string {
  const sign = amount < 0n ? '-' : '';
  const digits = (amount < 0n ? -amount : amount).toString().padStart(decimals + 1, '0');
  if (!decimals) return sign + digits;
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return sign + digits.slice(0, -decimals) + (fraction ? '.' + fraction : '');
}
export const absInventory = (n: bigint): bigint => n < 0n ? -n : n;
/** Hamilton apportionment, including signed movements; stable ordinal ID ties. */
export function inventoryApportion(total: bigint, weights: readonly { id: string; cost: bigint }[]): bigint[] {
  const denominator = weights.reduce((n, row) => n + row.cost, 0n);
  if (denominator <= 0n || weights.some(row => row.cost < 0n)) throw Error('Invalid joint composition');
  const absolute = absInventory(total);
  const rows = weights.map((row, i) => ({ i, id: row.id, value: absolute * row.cost / denominator, remainder: absolute * row.cost % denominator }));
  let left = absolute - rows.reduce((n, row) => n + row.value, 0n);
  const ordered = [...rows].sort((a, b) => a.remainder === b.remainder ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.remainder > b.remainder ? -1 : 1);
  for (const row of ordered) if (left > 0n) { row.value++; left--; }
  return rows.sort((a, b) => a.i - b.i).map(row => total < 0n ? -row.value : row.value);
}

/** Explicit boundary conversion for existing FLOAT64 readers. Every rounding is returned for audit. */
export function quantizeInventorySource(value: number, decimals: number): { original: string; value: string; difference: string } {
  inventoryUnits(0, decimals);
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) throw Error('Unsafe source amount');
  const original = String(value), match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(original)!;
  const sourceDecimals = Math.max(0, (match[3]?.length ?? 0) - Number(match[4] ?? 0));
  const scale = Math.max(sourceDecimals, decimals);
  const exponent = Number(match[4] ?? 0) + scale - (match[3]?.length ?? 0);
  const signed = (match[1] ? -1n : 1n) * BigInt(match[2] + (match[3] ?? '')) * 10n ** BigInt(exponent);
  const divisor = 10n ** BigInt(scale - decimals), absolute = absInventory(signed);
  const units = (signed < 0n ? -1n : 1n) * (absolute / divisor + (absolute % divisor * 2n >= divisor ? 1n : 0n));
  return { original, value: inventoryMoney(units, decimals), difference: inventoryMoney(units * divisor - signed, scale) };
}
