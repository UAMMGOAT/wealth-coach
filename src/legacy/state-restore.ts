import { validAssetBook } from './assets';
import { DATA } from './data';
import { newMemoryOwnerId } from './memory-owner';
import { DATASET_VERSION, FINANCIAL_CONTEXT } from './data-contract';
import type { State } from './types';

export type RestoreNotice = 'migrated' | 'unsupported' | 'corrupt' | 'unavailable' | null;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// Check the shell needed by the legacy UI. Financial nulls are deliberately allowed;
// readiness validation handles them without replacing the household with sample values.
function hasStateShape(s: Record<string, unknown>): boolean {
  if (!record(s.profile) || !record(s.threads) || !record(s.cats) || !record(s.tax) || !record(s.decor)) return false;
  const p = s.profile;
  if (p.assetBook !== undefined && !validAssetBook(p.assetBook)) return false;
  if (!['income', 'fixed', 'daily', 'debts'].every(k => Array.isArray(p[k]) && p[k].every(record))) return false;
  if (!['accounts', 'accountNames', 'alloc', 'ef'].every(k => record(p[k]))) return false;
  if (!['purchases', 'priority', 'tasks', 'threadOrder', 'pointsLog'].every(k => Array.isArray(s[k]))) return false;
  if (!(s.purchases as unknown[]).every(record) || !(s.tasks as unknown[]).every(record)) return false;
  if (!['estate', 'protect', 'retire', 'edu', 'invest'].every(k => record(s.cats[k]))) return false;
  if (!record(s.user) || !record(s.awarded) || !record(s.review) || !Array.isArray(s.tax.docs)) return false;
  if (!Array.isArray(s.decor.owned) || !Array.isArray(s.decor.hidden)) return false;
  if (!record(s.threads.overview) || !record(s.threads[String(s.active)])) return false;
  return (s.threadOrder as unknown[]).every(id => typeof id === 'string' && record(s.threads[id])) &&
    Object.values(s.threads).every(t => record(t) && Array.isArray(t.messages) && record(t.ctx));
}

export function restoreState(raw: string | null): { state: State; notice: RestoreNotice } {
  if (raw == null) return { state: DATA.initialState(), notice: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!record(parsed)) return { state: DATA.initialState(), notice: 'corrupt' };
    if (parsed.version !== 3 && parsed.version !== DATA.VERSION) return { state: DATA.initialState(), notice: 'unsupported' };
    if (!hasStateShape(parsed)) return { state: DATA.initialState(), notice: 'corrupt' };
    const s = parsed as unknown as State;
    const migrated = s.version === 3;
    if (migrated) {
      // v3 already used net monthly CAD dollars. Never overwrite balances, unknowns,
      // confirmed EF months, goals, tasks or conversations with fixture defaults.
      s.version = DATA.VERSION;
      s.dataVersion = DATASET_VERSION;
      s.profile.currency ??= FINANCIAL_CONTEXT.currency;
      s.profile.amountUnit ??= FINANCIAL_CONTEXT.amountUnit;
      s.profile.incomeBasis ??= FINANCIAL_CONTEXT.incomeBasis;
    }
    if (!Array.isArray(s.events)) s.events = [];         // added by STATE-01 without a schema bump: an optional, append-only log
    if (!Array.isArray(s.decisions)) s.decisions = [];   // LOG-01, same as events: optional and append-only
    if (!Array.isArray(s.imports)) s.imports = [];       // DOC-01: pending values read from files
    if (s.segments && !Array.isArray(s.segments.ids)) s.segments = null;   // SEG-01: optional; a broken choice means "not picked"
    if (!Array.isArray(s.memories)) s.memories = [];     // MEM-01: confirmed rules
    if (typeof s.memoryOwnerId !== 'string' || !s.memoryOwnerId) s.memoryOwnerId = newMemoryOwnerId();
    if (!Number.isSafeInteger(s.memoryRevision) || s.memoryRevision < 0) s.memoryRevision = 0;
    s.memories = s.memories.filter(m => m && typeof m === 'object');
    s.memories.forEach(m => { m.ownerId ??= s.memoryOwnerId; });
    Object.values(s.threads).forEach(t => { t.typing = false; });
    return { state: s, notice: migrated ? 'migrated' : null };
  } catch {
    return { state: DATA.initialState(), notice: 'corrupt' };
  }
}
