import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { TypeAnalysisFilter, TypeAnalysisPeriod, TypeAnalysisSort } from './intermediate-type-analysis-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { GtcNavigationSession } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';

/** Presentation preferences only. No financial scenario or selection is stored here. */
export interface TypeAnalysisViewState {
  scrollTop: number;
  pageScrollTop?: number;
  tableScrollLeft?: number;
  month?: number;
  period?: TypeAnalysisPeriod;
  filter?: TypeAnalysisFilter;
  sort?: TypeAnalysisSort;
  indicator?: string;
  ordering?: string;
}
export interface TypeAnalysisSession {
  contextKey: string;
  view: 'analysis' | 'type';
  selectedType?: string;
  state: TypeAnalysisViewState;
}
export function typeAnalysisContextKey(scope: GtcHistoryFilters, active: boolean): string | null {
  return active && scope.year === 2026 && scope.collection === GTC_ALL && scope.gender !== GTC_ALL
    ? JSON.stringify([scope.brand, scope.className, scope.year, scope.gender]) : null;
}
export function compatibleTypeAnalysis(session: TypeAnalysisSession | null, key: string | null,
  navigation: GtcNavigationSession): TypeAnalysisSession | null {
  if (!session || !key || session.contextKey !== key) return null;
  if (session.view === 'analysis') return navigation.level === 'gender' ? session : null;
  return navigation.level === 'type' && session.selectedType === navigation.selection.type ? session : null;
}
export function openTypeAnalysis(key: string, previous: TypeAnalysisSession | null = null): TypeAnalysisSession {
  return { contextKey: key, view: 'analysis', state: previous?.contextKey === key ? previous.state : { scrollTop: 0 } };
}
