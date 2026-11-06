import { $t } from './i18n';
import { Engine } from './engine';
import { inspectFinancialData, inspectProfile } from './data-contract';
import { planHealth } from './plan-health';
import { chosenSegments } from './segments';
import { fingerprint } from './calc-ref';
import type { State } from './types';

export interface Suggestion {
  id: string;
  label: string;
  topic?: string;
  act?: string;
  arg?: string;
  data?: 'profile' | 'purchases';
  task?: string;
}

const item = (id: string, action: Omit<Suggestion, 'id' | 'label'> = {}): Suggestion => ({
  id, label: $t(`coach.next.${id}`), ...action,
});

const healthCache = new WeakMap<State, { key: string; health: ReturnType<typeof planHealth> }>();
function currentPlanHealth(s: State) {
  // A draft/typing render often leaves saved financial inputs unchanged. Avoid scheduling the same long list again.
  // Include full purchase/plan metadata because reasons also contain names and compare against the saved schedule.
  const key = JSON.stringify([fingerprint('ef', s), s.plan, s.purchases]);
  const cached = healthCache.get(s);
  if (cached?.key === key) return cached.health;
  const health = planHealth(s);
  healthCache.set(s, { key, health });
  return health;
}

/** Read-only rules; actions are explicit so a suggestion never relies on fuzzy text matching. */
export function suggestions(s: State, now = new Date()): Suggestion[] {
  const t = s.threads[s.active];
  if (!t || t.typing) return [];
  // Opening questions take priority even when the profile has unknown fields.
  if (!s.onboarded && t.kind === 'overview') return [];
  if (inspectFinancialData(s).status !== 'ready') {
    return [inspectProfile(s.profile).status !== 'ready'
      ? item('profile', { data: 'profile' })
      : item('purchases', { data: 'purchases' })];
  }

  const out: Suggestion[] = [];
  const hasPurchases = s.purchases.some(p => p.status === 'intent' || p.status === 'planned');
  const health = currentPlanHealth(s);
  if (health.status === 'stale') out.push(item('recheck', { topic: 'purchase', act: 'compare' }));
  const due = s.tasks.filter(k => k.status === 'todo' && new Date(k.due).getTime() <= now.getTime())
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due))[0];
  if (due) out.push({ id: `task:${due.id}`, label: $t('coach.next.task', { title: due.title }), task: due.id });

  const review = () => item('review', { topic: 'review', act: 'restart' });
  const reminders = () => item('reminders', { act: 'reminders' });
  const purchase = () => hasPurchases && health.status !== 'stale' ? [item('compare', { topic: 'purchase', act: 'compare' })] : [];
  const emergency = () => item('emergency', { topic: 'emergency', act: 'show' });
  const tax = () => item('tax', { topic: 'tax', act: s.tax.yearOk ? 'show' : 'begin' });
  const overview = () => item('overview', { topic: 'overview', act: 'hub' });

  if (t.kind === 'overview') {
    if (health.status === 'ok') out.push(reminders(), review());
    const leads = chosenSegments(s).flatMap(id => id === 'starter' ? [emergency(), tax()] : purchase());
    out.push(...leads, ...purchase(), emergency(), tax(), review());
  } else if (t.kind === 'purchase') {
    if (health.status === 'ok') out.push(reminders(), review());
    else if (hasPurchases) out.push(...purchase(), item('editPurchases', { topic: 'purchase', act: 'edit_budget' }));
    else out.push(item('editPurchases', { topic: 'purchase', act: 'edit_budget' }));
    out.push(overview());
  } else if (t.kind === 'emergency') {
    out.push(item('fund', { topic: 'emergency', act: 'show' }));
    if (Engine.ef(s.profile).gap > 0) out.push(item('faster', { topic: 'emergency', act: 'faster' }));
    out.push(overview());
  } else if (t.kind === 'review') {
    out.push(s.review.done ? reminders() : review(), overview());
  } else if (t.kind === 'tax') {
    out.push(s.tax.yearOk ? item('documents', { topic: 'tax', act: 'show' }) : tax(), overview());
  } else {
    out.push(item('areas', { act: 'six' }), overview());
  }
  return out.filter((x, i) => out.findIndex(y => y.id === x.id) === i).slice(0, 3);
}
