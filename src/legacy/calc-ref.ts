/* calcRef (#19, technical contract §3): a reference from a displayed amount back to the calculation that produced it.
 * Format "<key>@<fingerprint>":
 *   key         which calculation, e.g. "ef.target", "sc.A.short", "sc.D.item.laptop.price";
 *               "fact.<path>" is a figure the user gave, e.g. "fact.profile.accounts.checking", "fact.purchases.laptop.price"
 *   fingerprint hash of the engine version plus only the inputs that calculation reads
 * A ref goes stale as soon as those inputs change, so an old number is never explained with new data.
 * explainCalc() in calc-explain.ts turns a ref back into the value, formula and inputs.
 * This module has no engine import, so the engine can use it to label its own results.
 */
import { DATASET_VERSION } from './data-contract';
import type { State } from './types';
import { ruleKeys } from './memory';
import { coachOf } from './coach-profile';

/** Bump when a formula changes: every existing ref then reads as stale. */
export const ENGINE_VERSION = 'engine-2026.11.5-assets';

export type CalcRef = string;
/** cf: profile only (cash flow, allocation). sc: profile + purchases + priority. ef: sc + the confirmed plan. */
export type CalcFamily = 'cf' | 'sc' | 'ef';

export function familyOf(key: string): CalcFamily {
  if (key.startsWith('cf.') || key.startsWith('alloc.') || key.startsWith('fact.profile.')) return 'cf';
  if (key.startsWith('ef.')) return 'ef';
  return 'sc';
}

// Only the purchase fields the engine reads; bookkeeping such as plannedMonth doesn't stale a ref.
const purchaseInputs = (s: State) => s.purchases
  .filter(p => p.status === 'intent' || p.status === 'planned')
  .map(p => ({ id: p.id, price: p.price, monthly: p.monthly, wantBy: p.wantBy, flexible: p.flexible, cheaper: p.cheaper?.price ?? null }));

export function inputsOf(family: CalcFamily, s: State): unknown {
  const base = { engine: ENGINE_VERSION, data: s.dataVersion ?? DATASET_VERSION, profile: s.profile };
  if (family === 'cf') return base;
  // MEM-01: confirmed rules change which options are allowed; added only when there are any, so fingerprints made
  // before rules existed still match
  const rules = ruleKeys(s), tradeoff = coachOf(s).tradeoff;
  // COACH-01: the trade-off preference changes the recommendation; added only when set, for the same reason
  const sc = { ...base, purchases: purchaseInputs(s), priority: s.priority, urgency: s.urgency, ...(rules.length && { rules }), ...(tradeoff && { tradeoff }) };
  if (family === 'sc') return sc;
  const plan = s.plan ? { mode: s.plan.mode, prices: s.plan.prices, efCut: s.plan.efCut } : null;
  return { ...sc, plan };
}

// JSON with sorted keys, so the same inputs always hash the same
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map(k => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(x ?? null);
}
// FNV-1a, 32 bit: short and deterministic; this is a change detector, not a security measure
function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export const fingerprint = (family: CalcFamily, s: State) => fnv1a(stable(inputsOf(family, s)));

export const calcRef = (key: string, s: State): CalcRef => `${key}@${fingerprint(familyOf(key), s)}`;

/** One maker per state, so a result with many amounts hashes each input family once. */
export function refMaker(s: State): (key: string) => CalcRef {
  const fps: Partial<Record<CalcFamily, string>> = {};
  return key => {
    const f = familyOf(key);
    fps[f] ??= fingerprint(f, s);
    return `${key}@${fps[f]}`;
  };
}

export function parseCalcRef(ref: unknown): { key: string; fp: string } | null {
  if (typeof ref !== 'string') return null;
  const m = /^([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)@([0-9a-z]{1,8})$/.exec(ref);
  return m ? { key: m[1], fp: m[2] } : null;
}
