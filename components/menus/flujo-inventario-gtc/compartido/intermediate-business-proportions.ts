/** The existing Method A row kernel. No rounding, redistribution, residual assignment or source validation here. */
export function attributeBusinessProportions(amount: number | null, originalTotal: number,
  shares: readonly (number | null)[]): Array<number | null> {
  return shares.map(share => amount === null ? null : originalTotal === 0 ? 0 : amount * share!);
}
