/* #84: add and change purchase wishes and long-term goals.
 * Every change is tried on a copy first and shown with its impact on the whole plan; it is written only when the
 * user confirms (the chat's adjust card, or the right panel's draft bar). A confirmed plan that no longer holds after
 * the change is marked out of date by the usual recheck (REVIEW-01); the preview says so before the user confirms.
 */
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { inspectFinancialData } from './data-contract';
import { planHealth } from './plan-health';
import { cgebEstimate } from './benefits';
import type { Purchase, State, YearMonth } from './types';

/** A new wish, as the user described it */
export interface WishInput { name: string; price: number; wantBy: YearMonth | null; monthly?: number }

/** Changes the engine applies itself ('path', 'purchase', …) plus the ones added here */
export interface WishAdd { op: 'wish-add'; item: Purchase }
export interface GoalChange { op: 'goal'; cat: 'edu' | 'retire'; key: 'target' | 'age'; to: number | null }
/** #87: the user's own age (state.user, not the profile) */
export interface UserChange { op: 'user'; key: 'age'; to: number }
/** Remove a wish: it stays in the data as dropped, and its open tasks are closed (#93) */
export interface WishDrop { op: 'wish-drop'; id: string }
/** Any change; card changes also carry display fields (label, fromText, toText) */
export type Change = { op: string; [k: string]: unknown };

/** Goals the user can set: education savings target (CAD) and retirement age */
export const GOAL_KEYS = { 'cats.edu.target': ['edu', 'target'], 'cats.retire.age': ['retire', 'age'] } as const;
/** Fields of a wish the right panel can edit */
export const WISH_FIELDS = ['price', 'wantBy'] as const;

export const MAX_WISH_PRICE = 1_000_000;
const NAME_MAX = 40;

const ICONS: [RegExp, string][] = [
  [/bike|bicycle|scooter/i, '🚲'], [/car\b|truck|van\b/i, '🚗'], [/phone|iphone|pixel/i, '📱'], [/\btv\b|television|monitor|screen/i, '📺'],
  [/camera/i, '📷'], [/sofa|couch|chair|table|desk|bed\b|mattress|furniture/i, '🛋️'], [/piano|guitar|keyboard|drum/i, '🎹'],
  [/trip|travel|flight|vacation|holiday/i, '✈️'], [/laptop|computer|tablet|ipad/i, '💻'], [/course|class|lesson|camp/i, '🎓'],
];
const iconFor = (name: string) => ICONS.find(([re]) => re.test(name))?.[1] ?? '🛍️';

/** A purchase record for a new wish. No month given: flexible, placed a year out so it sorts after dated wishes. */
export function newWish(s: State, w: WishInput): Purchase {
  const name = U.cap(w.name.trim().slice(0, NAME_MAX));
  const base = 'w-' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'wish');
  let id = base;
  for (let k = 2; s.purchases.some(p => p.id === id); k++) id = `${base}-${k}`;
  return {
    id, name, icon: iconFor(name), price: w.price, monthly: w.monthly ?? 0, monthlyNote: '',
    wantBy: w.wantBy ?? U.addMonths(DATA.START, 12), flexible: !w.wantBy, why: '', status: 'intent',
  };
}

/** What a new wish is, in one line: price, when, and any monthly cost after buying */
export function wishSummary(item: Purchase): string {
  const W = $t('wish');
  return [U.money(item.price), item.flexible ? W.flexible : $t('wish.by', { month: U.monthLabel(item.wantBy) }), item.monthly ? $t('wish.then', { amt: U.money(item.monthly) }) : ''].filter(Boolean).join(' · ');
}

/** Drop a wish (#93): it leaves the priority list and the confirmed plan, and its open buy/compare tasks are closed,
 * not deleted, so the history stays. Adding it back needs a new comparison and confirmation before it gets tasks. */
export function dropWish(s: State, id: string): number {
  const it = s.purchases.find(p => p.id === id);
  if (!it || it.status === 'dropped') return 0;
  it.status = 'dropped';
  s.priority = s.priority.filter(x => x !== id);
  if (s.plan) delete s.plan.sched[id];
  const at = new Date().toISOString();
  const open = s.tasks.filter(k => k.status === 'todo' && k.link && (k.link.purchase === id || k.link.compareFor === id));
  open.forEach(k => { k.status = 'cancelled'; k.history.push({ a: 'cancel', at, why: 'purchase-dropped' }); });
  return open.length;
}

/** Apply changes to a state (call inside Store.set, or on a copy) */
export function applyAll(s: State, changes: Change[]) {
  const engine: Change[] = [];
  for (const c of changes) {
    if (c.op === 'wish-add') {
      const item = (c as unknown as WishAdd).item;
      if (!s.purchases.some(p => p.id === item.id)) { s.purchases.push({ ...item }); s.priority = [...s.priority.filter(x => x !== item.id), item.id]; }
    } else if (c.op === 'user') {
      const u = c as unknown as UserChange;
      s.user[u.key] = u.to;
    } else if (c.op === 'wish-drop') {
      dropWish(s, (c as unknown as WishDrop).id);
    } else if (c.op === 'goal') {
      const g = c as unknown as GoalChange;
      s.cats[g.cat] ??= {};
      if (g.to == null) delete s.cats[g.cat][g.key]; else s.cats[g.cat][g.key] = g.to;
    } else engine.push(c);
  }
  if (engine.length) Engine.applyChanges(s, engine);
}

/** The state after the changes, on a copy */
export function withAll(s: State, changes: Change[]): State {
  const clone: State = JSON.parse(JSON.stringify(s));
  applyAll(clone, changes);
  return clone;
}

/* ---------- the right panel's draft: key → value; profile paths stay as they were ---------- */

/** Current value behind a draft key */
export function draftValue(s: State, key: string): unknown {
  if (key === 'user.age') return s.user.age;
  if (key in GOAL_KEYS) { const [cat, k] = GOAL_KEYS[key as keyof typeof GOAL_KEYS]; return s.cats[cat]?.[k] ?? null; }
  const w = /^purchase\.([^.]+)\.(\w+)$/.exec(key);
  if (w) return s.purchases.find(p => p.id === w[1])?.[w[2] as keyof Purchase] ?? null;
  return Engine.getPath(s.profile, key);
}

/** #87: a value typed under "About you" in the right panel. undefined: not valid, so nothing is drafted */
export function parseAbout(path: string, value: string): string | number | null | undefined {
  const raw = value.trim();
  if (path === 'household') return raw ? raw.slice(0, 80) : undefined;
  if (path === 'ef.family') return raw in DATA.FAMILY ? raw : undefined;
  if (path === 'ef.stability') return raw in DATA.STABILITY ? raw : undefined;
  if (path === 'kidAge' && !raw) return null;   // no child is an answer, not a missing value
  const n = Number(raw);
  if (!raw || !Number.isInteger(n)) return undefined;
  if (path === 'kidAge') return n >= 0 && n <= 17 ? n : undefined;
  if (path === 'user.age') return n >= 16 && n <= 100 ? n : undefined;
  return undefined;
}

/** The draft as changes */
export function draftChanges(draft: Record<string, unknown>): Change[] {
  return Object.entries(draft).map(([key, to]) => {
    if (key in GOAL_KEYS) { const [cat, k] = GOAL_KEYS[key as keyof typeof GOAL_KEYS]; return { op: 'goal', cat, key: k, to: to as number | null }; }
    if (key === 'user.age') return { op: 'user', key: 'age', to: to as number };
    const w = /^purchase\.([^.]+)\.(\w+)$/.exec(key);
    if (w) return { op: 'purchase', id: w[1], key: w[2], to };
    return { op: 'path', path: key, to };
  });
}

/** Label for a draft key, and whether its values are money */
export function draftLabel(s: State, key: string): [string, 'money' | 'month' | 'plain'] {
  if (key === 'cats.edu.target') return [$t('wish.label.eduTarget'), 'money'];
  if (key === 'cats.retire.age') return [$t('wish.label.retireAge'), 'plain'];
  const w = /^purchase\.([^.]+)\.(\w+)$/.exec(key);
  if (w) {
    const name = s.purchases.find(p => p.id === w[1])?.name ?? w[1];
    return w[2] === 'wantBy' ? [$t('wish.label.month', { name }), 'month'] : [$t('wish.label.price', { name }), 'money'];
  }
  return ['', 'plain'];
}

/* ---------- impact ---------- */

/** What the changes do to the whole plan, worked out on a copy. Includes whether a confirmed plan would still hold. */
export function impactOf(s: State, changes: Change[]): string[] {
  const after = withAll(s, changes);
  if (inspectFinancialData(after).status !== 'ready' || inspectFinancialData(s).status !== 'ready') return [$t('dataQuality.incomplete')];
  const lines = Engine.diff(Engine.snapshot(s), Engine.snapshot(after), after);
  // Wishes added or changed: where they'd land with today's numbers (when there's no confirmed plan, the diff has no items)
  if (!after.plan) {
    const ids = new Set(changes.flatMap(c => (c.op === 'wish-add' ? [(c as unknown as WishAdd).item.id] : c.op === 'purchase' ? [String(c.id)] : [])));
    if (ids.size) {
      const sc = Engine.schedule(after, { mode: 'queue' });
      for (const x of sc.items.filter(i => ids.has(i.id))) {
        lines.push(x.month ? $t('wish.impact.fits', { icon: x.icon, name: x.name, month: U.monthLabel(x.month), late: x.late > 0 && x.late < 99 }) : $t('wish.impact.noFit', { icon: x.icon, name: x.name }));
      }
    }
  }
  for (const c of changes) {
    if (c.op !== 'goal') continue;
    const g = c as unknown as GoalChange;
    if (g.cat === 'edu' && g.to) {
      const e = Engine.eduPlan(after, g.to);
      lines.push($t('wish.impact.edu', { target: U.money(g.to), need: U.money(e.need), now: U.money(after.profile.alloc.edu), enough: e.need <= after.profile.alloc.edu }));
    }
    if (g.cat === 'retire' && g.to) {
      const r = Engine.retirePlan(after, g.to);
      lines.push($t('wish.impact.retire', { age: g.to, proj: U.money(r.proj), now: U.money(after.profile.alloc.retire) }));
    }
  }
  // #87: who's in the household and how old: education years, retirement years, and whether CGEB can be estimated
  if (after.profile.kidAge !== s.profile.kidAge) {
    if (after.profile.kidAge == null) lines.push($t('wish.impact.noKid'));
    else {
      const e = Engine.eduPlan(after, after.cats.edu?.target ?? null);
      lines.push($t('wish.impact.kid', { age: after.profile.kidAge, years: e.years, proj: U.money(Math.round(e.proj)), now: U.money(after.profile.alloc.edu) }));
    }
  }
  const retireAge = after.cats.retire?.age;
  if (after.user.age !== s.user.age && retireAge != null && !changes.some(c => c.op === 'goal' && (c as unknown as GoalChange).cat === 'retire')) {
    const r = Engine.retirePlan(after, retireAge);
    lines.push($t('wish.impact.retire', { age: retireAge, proj: U.money(r.proj), now: U.money(after.profile.alloc.retire) }));
  }
  const cg0 = cgebEstimate(s).status, cg1 = cgebEstimate(after).status;
  if (cg0 !== cg1) lines.push($t(cg1 === 'estimate' ? 'wish.impact.cgebOn' : 'wish.impact.cgebOff'));
  const was = planHealth(s), now = planHealth(after);
  if (now.status === 'stale' && was.status !== 'stale') lines.push($t('wish.impact.stale', { id: s.plan!.scenario, why: now.reasons[0] }));
  return lines;
}

/* ---------- the rule-based coach: "add a bike for $500 in June" ---------- */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A month the user named, on or after the plan's first month. null when none or not understood. */
export function parseMonth(text: string, start: YearMonth = DATA.START): YearMonth | null {
  const t = text.toLowerCase();
  const iso = /\b(20\d\d)-(0[1-9]|1[0-2])\b/.exec(t);
  if (iso) return (U.monthDiff(start, `${iso[1]}-${iso[2]}`) < 0 ? start : `${iso[1]}-${iso[2]}`) as YearMonth;
  const inN = /\b(?:in|within)\s+(\d{1,2})\s*months?\b/.exec(t);
  if (inN) return U.addMonths(start, Math.max(0, Number(inN[1]) - 1)) as YearMonth;
  if (/\bnext year\b/.test(t)) return U.addMonths(start, 12) as YearMonth;
  const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s*,?\s*(20\d\d))?\b/.exec(t);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1].slice(0, 3)) + 1;
  const [sy, sm] = start.split('-').map(Number);
  const y = m[2] ? Number(m[2]) : mi >= sm ? sy : sy + 1;
  const out = `${y}-${String(mi).padStart(2, '0')}` as YearMonth;
  // a month already gone means the soonest the plan can do it
  return U.monthDiff(start, out) < 0 ? start : out;
}

const VERB = /^\s*(?:(?:can|could)\s+you\s+|please\s+|i'?d\s+like\s+to\s+|let'?s\s+|i\s+(?:also\s+)?(?:want|need|plan)\s+to\s+)?(?:also\s+)?(?:add|buy|get|plan(?:\s+(?:to\s+buy|for))?|save\s+(?:up\s+)?for)\s+/i;
const AMOUNT = /(?:\bCAD\s*)?\$\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?|\b(?:for|at|costing|costs?|about|around)\s+(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?(?!\s*(?:months?|years?)\b)/i;
const LEAD = /^(?:a|an|the|my|our|some|another|new|one)\s+/i;
const TAIL = /\s*(?:,|—|-|–|that\s+costs?|which\s+costs?|for|at|costing|costs?|about|around|~)\s*$/i;

/** A new wish in what the user typed, or null. The caller checks it isn't one of the existing wishes. */
export function parseWish(text: string): WishInput | null {
  const v = VERB.exec(text);
  if (!v) return null;
  const rest = text.slice(v[0].length), a = AMOUNT.exec(rest);
  if (!a) return null;
  const num = Number((a[1] ?? a[3]).replace(/,/g, '')) * ((a[2] ?? a[4]) ? 1000 : 1);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_WISH_PRICE) return null;
  let name = rest.slice(0, a.index).trim();
  for (let k = 0; k < 3; k++) name = name.replace(LEAD, '').replace(TAIL, '').trim();
  if (!name || name.length > NAME_MAX || /\$|\d{3,}/.test(name)) return null;
  const after = rest.slice(a.index + a[0].length);
  const monthly = /\bthen\s+(?:CAD\s*)?\$?\s?(\d[\d,]*)\s*(?:\/\s*mo(?:nth)?|a\s+month|per\s+month|monthly)\b/i.exec(after);
  return { name, price: Math.round(num), wantBy: parseMonth(after.replace(/\bthen\b.*$/i, '')), monthly: monthly ? Number(monthly[1].replace(/,/g, '')) : undefined };
}
