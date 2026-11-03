/* NUM-02 (#23, technical contract §9.6): in a review, pick at most three numbers the user should check first,
 * chosen by how much they move the conclusion and how unsure they are, and say why for each.
 * Each item also says what kind of number it is (§9.2), in words, not only by colour.
 * Picked when the review is posted, so the card keeps what was true then; amounts that have a calcRef keep it,
 * and an explanation opened later says if the number has changed since.
 */
import { U } from './util';
import { Engine } from './engine';
import { calcRef } from './calc-ref';
import { inspectFinancialData } from './data-contract';
import { pendingFacts } from './doc-import';
import type { State } from './types';

/** What kind of number it is (§9.2) */
export type CheckKind = 'pending' | 'unrecorded' | 'forecast' | 'confirmed' | 'estimate';

export interface KeyCheck {
  kind: CheckKind;
  /** i18n key under card.keyChecks.label / .why, and their parameters */
  label: string; why: string;
  params: Record<string, string | number>;
  value: number | string | null;
  /** what it was when the user decided, for a forecast that moved */
  was?: number | string | null;
  unit: 'CAD' | 'month';
  /** calcRef for amounts the app can explain; null otherwise */
  ref: string | null;
  score: number;
}

/** A review result, as decision-log returns it (only the fields used here) */
interface Result { metric: string; label: string; status: string; unit: 'CAD' | 'month'; expected: number | string | null; actual: number | string | null; variance: number | null; reasons: string[] }

export const MAX_KEY_CHECKS = 3;

export function keyChecks(s: State, results: Result[] = []): KeyCheck[] {
  const out: KeyCheck[] = [];
  // Read from a file, not confirmed: the most unsure number there is; it doesn't count until confirmed
  for (const f of pendingFacts(s)) {
    out.push({ kind: 'pending', label: 'pending', why: 'pending', params: { name: f.name, file: f.source.file }, value: f.value, unit: 'CAD', ref: null, score: 100 + f.value / 100 });
  }
  // Due but not recorded: we don't know whether it happened
  for (const x of results.filter(r => r.status === 'not_recorded')) {
    out.push({ kind: 'unrecorded', label: 'raw', why: 'unrecorded', params: { text: x.label }, value: null, unit: x.unit, ref: null, score: 90 });
  }
  // The forecast that moved most since the decision
  const moved = results.filter(r => ['later', 'earlier', 'higher', 'lower'].includes(r.status) && r.variance != null)
    .map(r => ({ r, size: r.unit === 'month' ? Math.abs(r.variance) * 200 : Math.abs(r.variance) }))
    .sort((a, b) => b.size - a.size)[0];
  if (moved) {
    const r = moved.r;
    out.push({ kind: 'forecast', label: 'raw', why: 'moved', params: { text: r.label, reason: r.reasons[0] ?? '' }, value: r.actual, was: r.expected, unit: r.unit, ref: null, score: 60 + Math.min(30, moved.size / 50) });
  }
  if (inspectFinancialData(s).status === 'ready') {
    // Income: every date in the plan rests on it
    const cf = Engine.cashflow(s.profile);
    out.push({ kind: 'confirmed', label: 'income', why: 'income', params: {}, value: cf.income, unit: 'CAD', ref: calcRef('cf.income', s), score: 40 });
    // The biggest price still to pay is a planned figure, not a quote
    const p = s.purchases.filter(x => !x.bought && x.status !== 'dropped').sort((a, b) => (b.plannedPrice ?? b.price) - (a.plannedPrice ?? a.price))[0];
    if (p) {
      const price = p.plannedPrice ?? p.price;
      out.push({ kind: 'estimate', label: 'price', why: 'price', params: { name: p.name }, value: price, unit: 'CAD', ref: calcRef(`fact.purchases.${p.id}.price`, s), score: 35 + price / 1000 });
    }
  }
  // At most three, most important first, one of each kind so the list isn't three of the same thing
  const seen = new Set<CheckKind>();
  return out.sort((a, b) => b.score - a.score).filter(x => (seen.has(x.kind) ? false : (seen.add(x.kind), true))).slice(0, MAX_KEY_CHECKS);
}

/** Plain-text version, e.g. for the model or a summary */
export const keyCheckValue = (x: KeyCheck) => (x.value == null ? '' : x.unit === 'month' ? (x.value === 'done' ? 'done' : U.monthLabel(String(x.value))) : U.money(Number(x.value)));
