'use client';

import { useState } from 'react';
import { reconcileGtcSelection } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCombination, GtcField } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { DetailedScope } from './detailed-planning-model';
import { detailedPlanKey } from './detailed-planning-model';
import { matchingReferenceRows, suggestHistoryReference } from './historical-planning-base';
import type { HistoryReferenceChoice } from './historical-planning-base';
import { useGtcHistory } from './use-gtc-history';
import type { GtcHistoryCache } from './use-gtc-history';

export function useDetailedHistoryReference(scope: DetailedScope, rows: readonly GtcCombination[],
  choices: Record<string, HistoryReferenceChoice> | undefined,
  onChange: ((scope: DetailedScope, choice: HistoryReferenceChoice) => void) | undefined,
  cache?: GtcHistoryCache) {
  const [ownChoices, setOwnChoices] = useState<Record<string, HistoryReferenceChoice>>({});
  const key = detailedPlanKey(scope);
  const selected = (choices ?? ownChoices)[key] ?? suggestHistoryReference(scope, rows);
  const resolved = reconcileGtcSelection(rows, selected);
  const matching = matchingReferenceRows(rows, resolved);
  const years = [...new Set(matching.flatMap(row => row.years))].sort((a, b) => a - b);
  const year = selected.year !== null && years.includes(selected.year) ? selected.year : years.at(-1) ?? null;
  const choice: HistoryReferenceChoice = { ...resolved, year };
  const change = (next: HistoryReferenceChoice) => {
    if (onChange) onChange(scope, next);
    else setOwnChoices(previous => ({ ...previous, [key]: next }));
  };
  const history = useGtcHistory(year === null || !matching.length ? null
    : { brand: scope.brand, className: scope.className, ...resolved, year }, true, cache);
  return { choice, years, history,
    changeDimension: (field: GtcField, value: string) => change({ ...reconcileGtcSelection(rows, { ...resolved, [field]: value }), year }),
    changeYear: (value: number) => change({ ...resolved, year: value }),
  };
}
export type DetailedHistoryReference = ReturnType<typeof useDetailedHistoryReference>;
