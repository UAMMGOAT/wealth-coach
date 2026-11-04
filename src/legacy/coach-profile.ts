/* The user's coach profile (COACH-01 #38; PRD 8.1, technical contract CoachProfile).
 * - tradeoff: what the user usually prefers when the money is short: wait for things (option B) or buy a cheaper
 *   version (option C). It reorders the recommendation; it never changes a number.
 * - depth: how much the coach explains, short or detailed.
 * Rules the user must never break ("don't cut the emergency fund") are memories (memory.ts); this is the softer layer.
 * Only the user's own choices on the "My coach" card write here, never chat or the model.
 */
import type { State } from './types';

export type Tradeoff = 'postpone' | 'cheaper';
export type Depth = 'short' | 'detailed';

export interface CoachProfile {
  /** null: no stated preference; the coach recommends by least cost */
  tradeoff: Tradeoff | null;
  depth: Depth;
  version: number;
  updatedAt: string | null;
}

export const DEFAULT_COACH: CoachProfile = { tradeoff: null, depth: 'detailed', version: 0, updatedAt: null };

export function coachOf(s: State): CoachProfile {
  const c = s.coach;
  return {
    tradeoff: c?.tradeoff === 'postpone' || c?.tradeoff === 'cheaper' ? c.tradeoff : null,
    depth: c?.depth === 'short' ? 'short' : 'detailed',
    version: c?.version ?? 0,
    updatedAt: c?.updatedAt ?? null,
  };
}

/** Change one setting (call inside Store.set, only from the user's click). Returns whether anything changed. */
export function setCoach(s: State, patch: Partial<Pick<CoachProfile, 'tradeoff' | 'depth'>>, now = new Date().toISOString()): boolean {
  const cur = coachOf(s), next = { ...cur, ...patch };
  if (next.tradeoff === cur.tradeoff && next.depth === cur.depth) return false;
  s.coach = { ...next, version: cur.version + 1, updatedAt: now };
  return true;
}
