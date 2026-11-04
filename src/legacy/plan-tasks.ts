/* The tasks a purchase plan turns into (UX-01 #24).
 * One builder for both places that need them: the confirmation card lists exactly these before anything is saved,
 * and confirming saves exactly these. So what the user OKs is what lands in the task list.
 */
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine, type TextFormat } from './engine';
import type { State } from './types';

export interface PlannedTask {
  title: string;
  due: string;
  thread: string;
  group: string;
  kind?: 'task' | 'reminder';
  repeat?: 'none' | 'weekly' | 'monthly';
  link?: { purchase?: string; compareFor?: string };
  /** GOV-01: the app can't do this step (it moves money); the user does it */
  level?: 'user_only';
  verificationExpected?: { amount: number; category: 'transfer' };
}

type Option = { efCut?: { amount: number; months: number } | null; items: { id: string; name: string; icon: string; price: number; month: string | null; flexible?: boolean; reduced?: boolean; cheaperNote?: string }[] };

const PLAIN: TextFormat = { amt: v => U.money(v), text: s => s };

/** calcRefs for the amounts in the task titles, so the preview on the card can link them (NUM-01) */
export interface TaskRefs { fund?: string | null; fundFirst?: string | null; items?: Record<string, string>; efAlloc?: string | null }

/** Money into the purchase fund each month. With option D the emergency-fund cut goes there too for the first months
 * (the monthly total doesn't change). */
export function fundParams(s: State, cut?: Option['efCut'], f: TextFormat = PLAIN, refs: TaskRefs = {}) {
  const rest = Math.max(0, Engine.allocation(s).remainder);
  return cut ? { amt: f.amt(rest, refs.fund), first: f.amt(rest + Math.min(cut.amount, s.profile.alloc.ef), refs.fundFirst), months: cut.months } : { amt: f.amt(rest, refs.fund) };
}

/** Tasks for option x, in the order they are saved. s must already carry the card's assumptions.
 * Saved titles are plain text; the card's preview passes an HTML format so its amounts open their explanation. */
export function purchasePlanTasks(s: State, x: Option, remindAt: string, f: TextFormat = PLAIN, refs: TaskRefs = {}): PlannedTask[] {
  const out: PlannedTask[] = [], G = 'purchase-plan';
  out.push({ title: $t('coach.pu.taskFund', fundParams(s, x.efCut, f, refs)), due: U.dateAt(DATA.START, 5), thread: 'purchase', group: G, level: 'user_only', verificationExpected: { amount: Math.max(0, Engine.allocation(s).remainder) + (x.efCut ? Math.min(x.efCut.amount, s.profile.alloc.ef) : 0), category: 'transfer' } });
  x.items.forEach((i, k) => {
    if (!i.month) return;
    const amt = f.amt(i.price, refs.items?.[i.id]);
    if (k === 0 && !i.flexible) out.push({ title: $t('coach.pu.taskCompare', { name: f.text(i.name), amt }), due: U.dateAt(U.addMonths(i.month, -1), 20), thread: 'purchase', group: G, link: { compareFor: i.id } });
    out.push({ title: $t('coach.pu.taskBuy', { icon: i.icon, name: f.text(i.name), amt, note: i.reduced ? f.text(i.cheaperNote || '') : '' }), due: U.dateAt(i.month, 10), thread: 'purchase', group: G, link: { purchase: i.id } });
  });
  if (x.efCut) out.push({ title: $t('coach.pu.taskEf', { amt: f.amt(s.profile.alloc.ef, refs.efAlloc) }), due: U.dateAt(U.addMonths(DATA.START, x.efCut.months), 1), thread: 'emergency', group: G, verificationExpected: { amount: s.profile.alloc.ef, category: 'transfer' } });
  out.push({ title: $t('coach.pu.taskReview'), due: remindAt, repeat: 'monthly', kind: 'reminder', thread: 'purchase', group: G });
  return out;
}
