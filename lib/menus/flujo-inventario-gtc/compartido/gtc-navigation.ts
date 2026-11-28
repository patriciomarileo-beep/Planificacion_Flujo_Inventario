import { GTC_ALL, emptyGtcSelection, gtcValue, gtcLabel, reconcileGtcSelection } from './gtc-catalog';
import type { GtcCombination, GtcField, GtcSelection } from './gtc-catalog';

export type GtcLevel = 'general' | 'gender' | 'type' | 'collection';
export interface GtcNavigationScope { brand: string; className: string; year: number }
export interface GtcNavigationSession {
  /** Complete confirmed route, independent of the currently displayed level. */
  selection: GtcSelection;
  level: GtcLevel;
  legacy: boolean;
  remembered: Record<string, string>;
}
export const navigationScopeKey = (scope: GtcNavigationScope) => JSON.stringify([scope.brand, scope.className, scope.year]);
export const emptyNavigationSession = (): GtcNavigationSession => ({
  selection: emptyGtcSelection(), level: 'general', legacy: false, remembered: {},
});
export function hierarchyOptions(rows: readonly GtcCombination[], field: GtcField, selection: GtcSelection): string[] {
  const scoped = rows.filter(row =>
    (field === 'gender' || gtcValue(row.gender) === selection.gender)
    && (field !== 'collection' || gtcValue(row.type) === selection.type));
  return [...new Set(scoped.map(row => gtcValue(row[field])))].sort((a,b) => gtcLabel(a).localeCompare(gtcLabel(b), 'es-CL'));
}
export function reconcileHierarchy(rows: readonly GtcCombination[], selection: GtcSelection): GtcSelection {
  const next = { ...selection };
  let missing = false;
  for (const field of ['gender', 'type', 'collection'] as const) {
    if (missing || next[field] === GTC_ALL || !hierarchyOptions(rows, field, next).includes(next[field])) {
      next[field] = GTC_ALL; missing = true;
    }
  }
  return next;
}
export function navigationLevel(selection: GtcSelection): GtcLevel {
  return selection.collection !== GTC_ALL ? 'collection' : selection.type !== GTC_ALL ? 'type'
    : selection.gender !== GTC_ALL ? 'gender' : 'general';
}
export const rememberedKey = (field: GtcField, selection: GtcSelection) =>
  JSON.stringify([field, field === 'gender' ? null : selection.gender, field === 'collection' ? selection.type : null]);
export function selectNavigation(session: GtcNavigationSession, field: GtcField, value: string,
  rows: readonly GtcCombination[]): GtcNavigationSession {
  if (!hierarchyOptions(rows, field, session.selection).includes(value)) return session;
  // A confirmed change retains compatible descendants, but never activates them implicitly.
  const selection = reconcileHierarchy(rows, { ...session.selection, [field]: value });
  return { ...session, legacy: false, selection, level: field,
    remembered: { ...session.remembered, [rememberedKey(field, session.selection)]: value } };
}
/** Data consumers receive only the prefix corresponding to the active sheet. */
export function activeNavigationSelection(session: GtcNavigationSession): GtcSelection {
  if (session.level === 'general') return emptyGtcSelection();
  const selection = { ...session.selection };
  if (session.level === 'gender') selection.type = GTC_ALL;
  if (session.level !== 'collection') selection.collection = GTC_ALL;
  return selection;
}
export function visitNavigation(session: GtcNavigationSession, level: GtcLevel): GtcNavigationSession {
  if (level !== 'general' && session.selection[level] === GTC_ALL) return session;
  return level === session.level ? session : { ...session, level };
}
export function reconcileNavigation(rows: readonly GtcCombination[], session: GtcNavigationSession): GtcNavigationSession {
  const selection = session.legacy ? reconcileGtcSelection(rows, session.selection) : reconcileHierarchy(rows, session.selection);
  const levels: GtcLevel[] = ['general', 'gender', 'type', 'collection'];
  const level = levels.slice(0, levels.indexOf(session.level)+1).reverse()
    .find(level => level === 'general' || selection[level] !== GTC_ALL) ?? 'general';
  if (JSON.stringify(selection) === JSON.stringify(session.selection) && level === session.level) return session;
  return { ...session, selection, level };
}
