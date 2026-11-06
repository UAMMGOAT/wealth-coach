/* Global memory, first part (MEM-01 #39; PRD 8.3, technical contract §7).
 * A rule the user confirms in one topic ("don't save less in the emergency fund") is kept in state.memories and read
 * by every other topic: the option comparison leaves out options that break it and says where the rule came from.
 * - Only a click on a confirmation card writes a memory. Chat text, AI replies and summaries never do, and a memory
 *   never holds amounts: the numbers always come from the profile (facts aren't overwritten by chat).
 * - Changing a rule keeps the history: the old entry is marked superseded, and only one version is current.
 * - Scope: personal to the local profile's owner; household sharing and server account authentication are separate.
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
  ownerId?: string;
  status: 'confirmed' | 'superseded' | 'disabled' | 'deleted';
  /** where the user confirmed it: the topic (thread kind) and the card */
  source: { thread: string; message?: string };
  confirmedAt: string;
  updatedAt: string;
  /** the entry this one replaced, if any */
  supersedesId?: string | null;
  version: number;
}

export class MemoryAccessError extends Error {}
export class MemoryConflictError extends Error {}

function authorize(s: State, actorId = s.memoryOwnerId) {
  if (!actorId || actorId !== s.memoryOwnerId) throw new MemoryAccessError('Memory belongs to another owner');
}
const list = (s: State, actorId = s.memoryOwnerId): Memory[] => {
  if (s.memoryOwnerId == null && actorId == null) return [];
  authorize(s, actorId);
  return (s.memories ?? []).filter(m => m && m.ownerId === actorId && m.scope === 'personal' && m.type === 'rule' && isRuleKey(m.key));
};
export const memoryRevision = (s: State) => s.memoryRevision ?? 0;
export const memoryContext = (s: State) => `${s.memoryOwnerId ?? ''}:${memoryRevision(s)}`;
export const ownedMemories = (s: State, actorId = s.memoryOwnerId) => list(s, actorId);
export const latestRule = (s: State, key: RuleKey, actorId = s.memoryOwnerId): Memory | null => list(s, actorId).filter(m => m.key === key).at(-1) ?? null;

/** Expire old turns on every change; only deletion erases retained model history. */
function invalidateContext(s: State, eraseHistory = false) {
  s.memoryRevision = memoryRevision(s) + 1;
  if (eraseHistory) Object.values(s.threads).forEach(t => { delete t.llm; delete t.ctx.aiAssume; });
}

/** The rules in force, one per key */
export const activeRules = (s: State, actorId = s.memoryOwnerId): Memory[] => list(s, actorId).filter(m => m.status === 'confirmed');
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
  authorize(s);
  const cur = ruleFor(s, key);
  if (cur) return cur;
  if (latestRule(s, key)?.status === 'deleted') throw new MemoryConflictError('Deleted memory needs a fresh explicit confirmation');
  s.memories ??= [];
  const prev = list(s).filter(m => m.key === key).at(-1);
  const m: Memory = {
    id: `mem-${key}-${(prev?.version ?? 0) + 1}`, type: 'rule', key, scope: 'personal', ownerId: s.memoryOwnerId, status: 'confirmed',
    source, confirmedAt: now, updatedAt: now, supersedesId: prev?.id ?? null, version: (prev?.version ?? 0) + 1,
  };
  s.memories.push(m);
  invalidateContext(s);
  return m;
}

/** Stop using a rule (call inside Store.set, only from a click). The entry stays in the history as superseded. */
export function retireRule(s: State, key: RuleKey, now = new Date().toISOString()): boolean {
  authorize(s);
  const cur = ruleFor(s, key);
  if (!cur) return false;
  cur.status = 'superseded';
  cur.updatedAt = now;
  invalidateContext(s);
  return true;
}


export type MemoryOperation = 'enable' | 'disable' | 'delete';

/** Called only after a UI confirmation. A newer memory revision requires a new proposal. */
export function confirmRuleChange(s: State, key: RuleKey, operation: MemoryOperation, source: Memory['source'],
  expectedRevision: number, actorId = s.memoryOwnerId, now = new Date().toISOString()): Memory {
  authorize(s, actorId);
  if (!isRuleKey(key) || !['enable', 'disable', 'delete'].includes(operation)) throw new MemoryConflictError('Unknown memory operation');
  if (expectedRevision !== memoryRevision(s)) throw new MemoryConflictError('Memory changed; confirm a fresh proposal');
  const previous = latestRule(s, key);
  if (operation === 'delete') {
    if (!previous) throw new MemoryConflictError('Memory no longer exists');
    // Keep minimal tombstones and source IDs, never reusable content or model summaries.
    list(s).filter(m => m.key === key).forEach(m => { m.status = 'deleted'; m.updatedAt = now; });
    Object.values(s.threads).forEach(t => t.messages.forEach(m => {
      if (m.card?.type === 'memory' && m.card.key === key) m.card.done = 'deleted';
    }));
    invalidateContext(s, true);
    return previous;
  }
  if (operation === 'enable' && previous?.status === 'confirmed') return previous;
  if (operation === 'disable' && (!previous || previous.status === 'deleted')) throw new MemoryConflictError('No rule to pause');
  list(s).filter(m => m.key === key && m.status !== 'deleted').forEach(m => { m.status = 'superseded'; m.updatedAt = now; });
  const next: Memory = { id: `mem-${key}-${(previous?.version ?? 0) + 1}`, type: 'rule', key, scope: 'personal',
    ownerId: actorId, status: operation === 'enable' ? 'confirmed' : 'disabled', source,
    confirmedAt: now, updatedAt: now, supersedesId: previous?.id ?? null, version: (previous?.version ?? 0) + 1 };
  s.memories ??= [];
  s.memories.push(next);
  invalidateContext(s);
  return next;
}
