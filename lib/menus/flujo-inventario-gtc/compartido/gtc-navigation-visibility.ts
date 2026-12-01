import { GTC_ALL } from './gtc-catalog';
import type { GtcSelection } from './gtc-catalog';
import type { GtcNavigationSession } from './gtc-navigation';

/** Temporary V2 public-navigation policy. Readers and financial Collection contracts remain intact. */
export const GTC_COLLECTION_NAVIGATION_ENABLED = false;

export function visiblePlanningSelection(selection: GtcSelection, collectionEnabled = GTC_COLLECTION_NAVIGATION_ENABLED): GtcSelection {
  return collectionEnabled || selection.collection === GTC_ALL ? selection : { ...selection, collection: GTC_ALL };
}

/** Normalize before catalog reconciliation, rendering and data consumers; never infer a missing parent. */
export function visiblePlanningNavigation(session: GtcNavigationSession, collectionEnabled = GTC_COLLECTION_NAVIGATION_ENABLED): GtcNavigationSession {
  if (collectionEnabled) return session;
  const selection = visiblePlanningSelection(session.selection, collectionEnabled);
  const level = session.level !== 'collection' ? session.level
    : selection.gender === GTC_ALL ? 'general' : selection.type === GTC_ALL ? 'gender' : 'type';
  return selection === session.selection && level === session.level ? session : { ...session, selection, level };
}
