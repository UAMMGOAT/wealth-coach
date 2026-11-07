/* Decision log (LOG-01 #26, technical contract §2 DecisionLog).
 * When the user confirms a plan or the emergency fund, record what we expect to happen and the inputs it rests on.
 * At review time, compare those expectations with what the engine says now and with what the user recorded
 * (actual purchases), and explain each difference from the inputs that changed.
 * Expectations and reconciliations are append-only: nothing recorded here is ever rewritten.
 */
import type { TaskMatch } from './transaction-reconciliation';
import { $t } from './i18n';
import { U } from './util';
import { Engine } from './engine';
import { DATA } from './data';
import { FinancialDataError } from './data-contract';
import type { State } from './types';

export type DecisionKind = 'purchase-plan' | 'emergency-fund';
type Unit = 'CAD' | 'month';

export interface Expectation {
  /** e.g. "purchase.laptop.month", "ef.doneMonth", "fund.monthly" */
  metric: string;
  /** what is expected, in words, at the time of the decision */
  label: string;
  expected: number | string | null;
  unit: Unit;
}

/** The inputs the expectations rest on, to explain later differences */
export interface DecisionAssumptions {
  income: number; bills: number; everyday: number; debt: number; free: number;
  alloc: { ef: number; edu: number; retire: number };
  efSaved: number; efMonths: number;
  /** price and wanted month of each purchase in the plan */
  purchases: Record<string, { name: string; price: number; wantBy: string }>;
  efCut: { amount: number; months: number } | null;
}

/* #94: a review keeps three things apart — what was expected (read-only), what the engine forecasts with today's numbers,
 * and what the user actually recorded. Only a record says something happened; a forecast that still matches is
 * "on track", not "as expected", and a purchase whose month has passed without a record is "not recorded". */
export type ResultStatus =
  | 'as_expected'   // a setting (monthly amount, target) that hasn't changed
  | 'on_track'      // forecast still matches; nothing has happened yet
  | 'pending'       // price of a purchase not bought yet, unchanged
  | 'not_recorded'  // its month has passed and nothing was recorded
  | 'later' | 'earlier' | 'higher' | 'lower' | 'done' | 'dropped' | 'unknown';
/** Where the "now" value comes from */
export type ResultSource = 'recorded' | 'forecast' | 'setting';

export interface Reconciled {
  metric: string;
  label: string;
  expected: number | string | null;
  actual: number | string | null;
  unit: Unit;
  status: ResultStatus;
  source: ResultSource;
  /** months later (+) / earlier (−), or amount above (+) / below (−) */
  variance: number | null;
  /** why it differs, from the inputs that changed; empty when as expected */
  reasons: string[];
}

export interface Reconciliation { reviewedAt: string; results: Reconciled[]; changes: string[] }

export interface DecisionEntry {
  id: string;
  kind: DecisionKind;
  /** the scenario confirmed (A–D) for a purchase plan */
  scenario: string | null;
  recordedAt: string;
  /** fingerprint of the inputs on the card that was confirmed (STATE-01) */
  basis: string | null;
  expectations: Expectation[];
  assumptions: DecisionAssumptions;
  /** appended at each review, never rewritten */
  reconciliations: Reconciliation[];
  transactionReconciliations?: { batch: string; at: string; matches: TaskMatch[] }[];
}

const L = (k: string, p?: Record<string, unknown>) => $t(`log.${k}`, p);
const ML = (ym: string | null) => U.monthLabel(ym);

function snapshot(s: State): DecisionAssumptions {
  const p = s.profile, cf = Engine.cashflow(p), e = Engine.ef(p);
  const inPlan = Engine.active(s);
  return {
    income: cf.income, bills: cf.fixed, everyday: cf.daily, debt: cf.debt, free: cf.free,
    alloc: { ef: p.alloc.ef, edu: p.alloc.edu, retire: p.alloc.retire },
    efSaved: p.accounts.ef, efMonths: e.months,
    purchases: Object.fromEntries(inPlan.map(x => [x.id, { name: x.name, price: x.plannedPrice ?? x.price, wantBy: x.wantBy }])),
    efCut: s.plan?.efCut ? { amount: s.plan.efCut.amount, months: s.plan.efCut.months } : null,
  };
}

function expectations(s: State, kind: DecisionKind): Expectation[] {
  const p = s.profile, e = Engine.currentEf(s), out: Expectation[] = [];
  if (kind === 'purchase-plan' && s.plan) {
    for (const x of Engine.replan(s).items) {
      out.push({ metric: `purchase.${x.id}.month`, label: L('exp.month', { name: x.name }), expected: x.month, unit: 'month' });
      out.push({ metric: `purchase.${x.id}.price`, label: L('exp.price', { name: x.name }), expected: x.price, unit: 'CAD' });
    }
    out.push({ metric: 'fund.monthly', label: L('exp.fund'), expected: Math.max(0, Engine.allocation(s).remainder), unit: 'CAD' });
    out.push({ metric: 'edu.monthly', label: L('exp.edu'), expected: p.alloc.edu, unit: 'CAD' });
  }
  if (kind === 'emergency-fund') {
    out.push({ metric: 'ef.target', label: L('exp.efTarget'), expected: e.target, unit: 'CAD' });
    out.push({ metric: 'ef.monthly', label: L('exp.efMonthly'), expected: p.alloc.ef, unit: 'CAD' });
  }
  out.push({ metric: 'ef.doneMonth', label: L('exp.efDone'), expected: e.doneMonth, unit: 'month' });
  return out;
}

/** Record a decision. Call inside Store.set, after the plan or settings are written. Returns the entry. */
export function recordDecision(s: State, kind: DecisionKind, o: { id: string; basis?: string | null }): DecisionEntry {
  s.decisions ??= [];
  const existing = s.decisions.find(d => d.id === o.id);
  if (existing) return existing;   // append-only and idempotent: the same confirmation is never recorded twice
  const entry: DecisionEntry = {
    id: o.id, kind, scenario: kind === 'purchase-plan' ? s.plan?.scenario ?? null : null,
    recordedAt: new Date().toISOString(), basis: o.basis ?? null,
    expectations: expectations(s, kind), assumptions: snapshot(s), reconciliations: [],
  };
  s.decisions.push(entry);
  return entry;
}

export const latestDecision = (s: State, kind?: DecisionKind): DecisionEntry | null =>
  [...(s.decisions ?? [])].reverse().find(d => !kind || d.kind === kind) ?? null;

/* ---------- what changed since the decision ---------- */
function inputChanges(before: DecisionAssumptions, now: DecisionAssumptions): string[] {
  const M = U.money, out: string[] = [];
  const amount = (key: string, a: number, b: number) => { if (a !== b) out.push(L(`why.${key}`, { a: M(a), b: M(b) })); };
  amount('income', before.income, now.income);
  amount('bills', before.bills, now.bills);
  amount('everyday', before.everyday, now.everyday);
  amount('debt', before.debt, now.debt);
  for (const k of ['ef', 'edu', 'retire'] as const) if (before.alloc[k] !== now.alloc[k]) out.push(L('why.alloc', { name: $t(`engine.names.${k}`), a: M(before.alloc[k]), b: M(now.alloc[k]) }));
  if (before.efMonths !== now.efMonths) out.push(L('why.efMonths', { a: before.efMonths, b: now.efMonths }));
  for (const [id, x] of Object.entries(before.purchases)) {
    const y = now.purchases[id];
    if (!y) continue;
    if (x.price !== y.price) out.push(L('why.price', { name: x.name, a: M(x.price), b: M(y.price) }));
    if (x.wantBy !== y.wantBy) out.push(L('why.wantBy', { name: x.name, a: ML(x.wantBy), b: ML(y.wantBy) }));
  }
  return out;
}

const monthsBetween = (a: string, b: string) => U.monthDiff(a, b);

const SETTINGS = new Set(['fund.monthly', 'edu.monthly', 'ef.monthly', 'ef.target']);
const thisMonth = () => U.ym(DATA.NOW);

/** Compare a decision with the current state. Read-only. `today` (YYYY-MM) decides which purchases are due. */
export function reconcileDecision(s: State, d: DecisionEntry, today: string = thisMonth()): Reconciliation {
  let now: DecisionAssumptions | null = null;
  const current: Record<string, number | string | null> = {};
  try {
    now = snapshot(s);
    const e = Engine.currentEf(s);
    current['ef.doneMonth'] = e.doneMonth;
    current['ef.target'] = e.target;
    current['ef.monthly'] = s.profile.alloc.ef;
    current['fund.monthly'] = Math.max(0, Engine.allocation(s).remainder);
    current['edu.monthly'] = s.profile.alloc.edu;
    if (s.plan) for (const x of Engine.replan(s).items) { current[`purchase.${x.id}.month`] = x.month; current[`purchase.${x.id}.price`] = x.price; }
  } catch (err) {
    if (!(err instanceof FinancialDataError)) throw err;
  }
  // purchases the user has recorded override the plan: that's what actually happened
  const bought = Object.fromEntries(s.purchases.filter(p => p.bought).map(p => [p.id, p]));
  const changes = now ? inputChanges(d.assumptions, now) : [];
  // what the user recorded buying also explains later purchases moving (less money left in the fund)
  for (const [id, x] of Object.entries(d.assumptions.purchases)) {
    const rec = bought[id]?.record;
    if (rec && rec.amount !== x.price) changes.push(L('why.boughtPrice', { name: x.name, a: U.money(x.price), b: U.money(rec.amount) }));
  }
  const results = d.expectations.map((x): Reconciled => {
    const m = /^purchase\.(.+)\.(month|price)$/.exec(x.metric);
    const base = { metric: x.metric, label: x.label, expected: x.expected, unit: x.unit, source: (SETTINGS.has(x.metric) ? 'setting' : 'forecast') as ResultSource };
    if (m) {
      const p = s.purchases.find(v => v.id === m[1]);
      const rec = bought[m[1]]?.record;
      if (rec) {
        const actual = m[2] === 'month' ? String(rec.date).slice(0, 7) : rec.amount;
        const variance = m[2] === 'month' ? monthsBetween(String(x.expected), String(actual)) : (actual as number) - (x.expected as number);
        const reasons = variance ? [L(m[2] === 'month' ? 'why.boughtMonth' : 'why.boughtPrice', { name: p.name, a: m[2] === 'month' ? ML(String(x.expected)) : U.money(x.expected as number), b: m[2] === 'month' ? ML(String(actual)) : U.money(actual as number) })] : [];
        return { ...base, source: 'recorded', actual, variance, status: 'done', reasons };
      }
      if (!p || p.status === 'dropped') return { ...base, actual: null, variance: null, status: 'dropped', reasons: [L('why.dropped', { name: p?.name ?? m[1] })] };
      // the month it was planned for has passed and nothing was recorded: we don't know whether it happened
      if (m[2] === 'month' && typeof x.expected === 'string' && x.expected !== 'done' && U.monthDiff(x.expected, today) > 0) {
        return { ...base, actual: null, variance: null, status: 'not_recorded', reasons: [L('why.notRecorded', { name: p.name, month: ML(x.expected) })] };
      }
    }
    if (!(x.metric in current)) return { ...base, actual: null, variance: null, status: 'unknown', reasons: now ? [L('why.notInPlan')] : [L('why.needsInfo')] };
    const actual = current[x.metric];
    if (actual === x.expected) {
      const status: ResultStatus = base.source === 'setting' ? 'as_expected' : m?.[2] === 'price' ? 'pending' : 'on_track';
      return { ...base, actual, variance: 0, status, reasons: [] };
    }
    let status: ResultStatus = 'unknown', variance: number | null = null;
    if (x.unit === 'month') {
      if (x.expected && x.expected !== 'done' && actual && actual !== 'done') { variance = monthsBetween(String(x.expected), String(actual)); status = variance > 0 ? 'later' : 'earlier'; }
      else status = actual === 'done' ? 'earlier' : 'later';
    } else if (typeof actual === 'number' && typeof x.expected === 'number') {
      variance = actual - x.expected; status = variance > 0 ? 'higher' : 'lower';
    }
    // The inputs that changed are the reasons; if none did, say so rather than invent one
    return { ...base, actual, variance, status, reasons: changes.length ? changes : [L('why.none')] };
  });
  return { reviewedAt: new Date().toISOString(), results, changes };
}

/** Append a reconciliation to the decision (call inside Store.set). Never rewrites earlier ones. */
export function appendReconciliation(s: State, id: string, r: Reconciliation): void {
  const d = (s.decisions ?? []).find(x => x.id === id);
  if (d) d.reconciliations.push(r);
}
