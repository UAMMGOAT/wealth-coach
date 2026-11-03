/* Guides for two groups of users (SEG-01 #27, PRD §8.2, technical contract SegmentTemplate).
 * A guide decides which questions come first, the wording of the opening questions and which planning areas the home
 * page shows by default. It never changes the numbers: the same inputs give the same results under any guide.
 * Users can pick one, both or none, and switch at any time. Picking or switching only records the choice; anything a
 * guide would assume about the user (e.g. whether someone relies on their income) is a suggestion until they confirm it.
 */
import type { State } from './types';

export type SegmentId = 'starter' | 'family';

export interface SegmentTemplate {
  id: SegmentId;
  /** bump when the questions or default areas change, so a saved choice says which version it was made under */
  version: number;
  icon: string;
  /** opening questions, in order (SEG-02 adds the tax question to the starter guide) */
  onboardingFields: string[];
  /** planning areas (DATA.CATEGORIES keys) shown by default; the others stay one click away */
  defaultModules: string[];
  /** what the guide would assume, as profile paths; shown as a suggestion, written only when the user confirms */
  assume: Record<string, unknown>;
}

export const SEGMENTS: Record<SegmentId, SegmentTemplate> = {
  // Starting out on your own (the demo persona is a 19-year-old filing taxes for the first time, SEG-02)
  starter: {
    id: 'starter', version: 1, icon: '🧑',
    onboardingFields: ['necessary', 'stability', 'family', 'months'],
    defaultModules: ['tax', 'invest'],
    assume: { 'ef.family': 'self' },
  },
  // A family with children: the multi-goal demo household
  family: {
    id: 'family', version: 1, icon: '👨‍👩‍👧',
    onboardingFields: ['necessary', 'stability', 'family', 'months'],
    defaultModules: ['edu', 'protect'],
    assume: { 'ef.family': 'kids' },
  },
};
export const SEGMENT_IDS = Object.keys(SEGMENTS) as SegmentId[];

export interface SegmentChoice {
  ids: SegmentId[];
  /** template version each guide was chosen under */
  versions: Partial<Record<SegmentId, number>>;
  at: string;
}

/** The guides the user picked; none for a state saved before SEG-01 or a user who skipped */
export function chosenSegments(s: State): SegmentId[] {
  return (s.segments?.ids ?? []).filter(id => id in SEGMENTS);
}

/** Record which guides the user picked. Touches nothing but s.segments: no profile value, plan or task changes. */
export function setSegments(s: State, ids: SegmentId[], at = new Date().toISOString()): void {
  const keep = SEGMENT_IDS.filter(id => ids.includes(id));
  s.segments = { ids: keep, versions: Object.fromEntries(keep.map(id => [id, SEGMENTS[id].version])), at };
}

export function toggleSegment(s: State, id: SegmentId): void {
  const cur = chosenSegments(s);
  setSegments(s, cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
}

/** Planning areas shown by default. With no guide picked, all of them. */
export function defaultModules(s: State, all: string[]): string[] {
  const ids = chosenSegments(s);
  if (!ids.length) return all;
  const want = new Set(ids.flatMap(id => SEGMENTS[id].defaultModules));
  return all.filter(k => want.has(k));
}

/** Split items keyed by area into those shown by default and the rest (still one click away). */
export function splitModules<T>(s: State, items: T[], key: (x: T) => string): { shown: T[]; more: T[] } {
  const keys = defaultModules(s, items.map(key));
  return { shown: items.filter(x => keys.includes(key(x))), more: items.filter(x => !keys.includes(key(x))) };
}

/** What the picked guides would assume. With both picked and the guides disagreeing, the one with more
 * responsibility wins (someone relies on you), since assuming less would understate the emergency fund. */
export function guideAssumptions(s: State): Record<string, unknown> {
  const ids = chosenSegments(s), out: Record<string, unknown> = {};
  const rank = { self: 0, kids: 1, sole: 2 };
  for (const id of ids) {
    for (const [path, v] of Object.entries(SEGMENTS[id].assume)) {
      if (!(path in out) || (path === 'ef.family' && rank[v as string] > rank[out[path] as string])) out[path] = v;
    }
  }
  return out;
}

const get = (o: unknown, path: string) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);

/** Guide assumptions that differ from what the user already has. These are suggestions to confirm, never applied here. */
export function pendingAssumptions(s: State): { path: string; from: unknown; to: unknown }[] {
  return Object.entries(guideAssumptions(s))
    .map(([path, to]) => ({ path, from: get(s.profile, path), to }))
    .filter(x => x.from !== x.to);
}
