/* The tasks a purchase plan turns into (UX-01 #24).
 * One builder for both places that need them: the confirmation card lists exactly these before anything is saved,
 * and confirming saves exactly these. So what the user OKs is what lands in the task list.
 */
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import type { State } from './types';

export interface PlannedTask {
  title: string;
  due: string;
  thread: string;
  group: string;
  kind?: 'task' | 'reminder';
  repeat?: 'none' | 'weekly' | 'monthly';
  link?: { purchase: string };
}

type Option = { efCut?: { amount: number; months: number } | null; items: { id: string; name: string; icon: string; price: number; month: string | null; flexible?: boolean; reduced?: boolean; cheaperNote?: string }[] };

/** Money into the purchase fund each month. With option D the emergency-fund cut goes there too for the first months
 * (the monthly total doesn't change). */
export function fundParams(s: State, cut?: Option['efCut']) {
  const rest = Math.max(0, Engine.allocation(s).remainder), M = (n: number) => U.money(n);
  return cut ? { amt: M(rest), first: M(rest + Math.min(cut.amount, s.profile.alloc.ef)), months: cut.months } : { amt: M(rest) };
}

/** Tasks for option x, in the order they are saved. s must already carry the card's assumptions. */
export function purchasePlanTasks(s: State, x: Option, remindAt: string): PlannedTask[] {
  const out: PlannedTask[] = [], M = (n: number) => U.money(n), G = 'purchase-plan';
  out.push({ title: $t('coach.pu.taskFund', fundParams(s, x.efCut)), due: U.dateAt(DATA.START, 5), thread: 'purchase', group: G });
  x.items.forEach((i, k) => {
    if (!i.month) return;
    if (k === 0 && !i.flexible) out.push({ title: $t('coach.pu.taskCompare', { name: i.name, amt: M(i.price) }), due: U.dateAt(U.addMonths(i.month, -1), 20), thread: 'purchase', group: G });
    out.push({ title: $t('coach.pu.taskBuy', { icon: i.icon, name: i.name, amt: M(i.price), note: i.reduced ? i.cheaperNote : '' }), due: U.dateAt(i.month, 10), thread: 'purchase', group: G, link: { purchase: i.id } });
  });
  if (x.efCut) out.push({ title: $t('coach.pu.taskEf', { amt: M(s.profile.alloc.ef) }), due: U.dateAt(U.addMonths(DATA.START, x.efCut.months), 1), thread: 'emergency', group: G });
  out.push({ title: $t('coach.pu.taskReview'), due: remindAt, repeat: 'monthly', kind: 'reminder', thread: 'purchase', group: G });
  return out;
}
