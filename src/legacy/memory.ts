/* Global memory, first part (MEM-01 #39; PRD 8.3, technical contract §7).
 * A rule the user confirms in one topic ("don't save less in the emergency fund") is kept in state.memories and read
 * by every other topic: the option comparison leaves out options that break it and says where the rule came from.
 * - Only a click on a confirmation card writes a memory. Chat text, AI replies and summaries never do, and a memory
 *   never holds amounts: the numbers always come from the profile (facts aren't overwritten by chat).
 * - Changing a rule keeps the history: the old entry is marked superseded, and only one version is current.
 * - Scope: everything here is the user's own (personal); household sharing comes later with MEM-02.
 */
import type { State } from './types';

/** Rules the app understands. `excludes`: the purchase option that breaks the rule. keep-edu is already true of
 * every option (none of them touches the education saving), so it only shows as respected. */
export const RULES = {
  'no-ef-cut': { excludes: 'D' },
  'keep-edu': { excludes: null },
} as const;
export type RuleKey = keyof typeof RULES;
export const isRuleKey = (k: unknown): k is RuleKey => typeof k === 'string' && Object.hasOwn(RULES, k);

export interface Memory {
  id: string;
  type: 'rule';
  key: RuleKey;
  scope: 'personal';
  status: 'confirmed' | 'superseded';
  /** where the user confirmed it: the topic (thread kind) and the card */
  source: { thread: string; message?: string };
  confirmedAt: string;
  updatedAt: string;
  /** the entry this one replaced, if any */
  supersedesId?: string | null;
  version: number;
}

const list = (s: State): Memory[] => (s.memories ?? []).filter(m => m && m.type === 'rule' && isRuleKey(m.key));

/** The rules in force, one per key */
export const activeRules = (s: State): Memory[] => list(s).filter(m => m.status === 'confirmed');
export const ruleFor = (s: State, key: RuleKey): Memory | null => activeRules(s).find(m => m.key === key) ?? null;

/** The rule an option breaks, if any */
export function ruleExcluding(s: State, optionId: string): Memory | null {
  return activeRules(s).find(m => RULES[m.key].excludes === optionId) ?? null;
}

/** Fingerprint input for cards and the comparison memo: only which rules are on matters, not when */
export const ruleKeys = (s: State): RuleKey[] => activeRules(s).map(m => m.key).sort();

/** Confirm a rule (call inside Store.set, only from a confirmation card click). Returns the new entry, or the
 * existing one if the same rule is already on. */
export function rememberRule(s: State, key: RuleKey, source: Memory['source'], now = new Date().toISOString()): Memory {
  const cur = ruleFor(s, key);
  if (cur) return cur;
  s.memories ??= [];
  const prev = list(s).filter(m => m.key === key).at(-1);
  const m: Memory = {
    id: `mem-${key}-${(prev?.version ?? 0) + 1}`, type: 'rule', key, scope: 'personal', status: 'confirmed',
    source, confirmedAt: now, updatedAt: now, supersedesId: prev?.id ?? null, version: (prev?.version ?? 0) + 1,
  };
  s.memories.push(m);
  return m;
}

/** Stop using a rule (call inside Store.set, only from a click). The entry stays in the history as superseded. */
export function retireRule(s: State, key: RuleKey, now = new Date().toISOString()): boolean {
  const cur = ruleFor(s, key);
  if (!cur) return false;
  cur.status = 'superseded';
  cur.updatedAt = now;
  return true;
}
