/* #96: when the confirmed plan stops holding, the wishes and tasks on the right say it needs review and show the new
 * forecast; nothing is rescheduled until the user confirms a new plan. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Panel } from '../src/legacy/panel';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); st.threads.purchase = DATA.newThread('purchase'); st.threadOrder.push('purchase'); st.active = 'purchase'; });
}
async function confirm(sc: string) {
  await Coach.post('purchase', { text: 'card', card: { type: 'confirm', what: 'purchase', sc, remindAt: '2026-12-20T09:00:00Z' } });
  Coach.cardOp({ dataset: { t: 'purchase', m: Store.s.threads.purchase.messages.at(-1).id, op: 'confirm' } });
  await Coach.post('purchase', []);
}
async function incomeDrop() {
  Store.set(s => { s.profile.income[0].amount -= 300; });
  Coach.recheck({ reason: 'Profile changed' });
  await Coach.post('purchase', []);
}
const trip = () => Store.s.tasks.find(t => t.link?.purchase === 'trip');

describe('plan out of date', () => {
  it('marks the wish with the new forecast and keeps the confirmed month and task date', async () => {
    setup();
    await confirm('D');
    const due = trip().due;
    expect(Panel.render(Store.s)).not.toContain('goal-stale');
    await incomeDrop();
    expect(Store.s.plan.stale).toBeTruthy();
    const html = Panel.render(Store.s);
    expect(html).toContain($t('panel.goals.review', { month: 'Jul 2027' }));
    expect(html).toContain($t('panel.goals.planned', { month: 'Apr 2027' }));
    expect(Store.s.purchases.find(p => p.id === 'trip').plannedMonth).toBe('2027-04');
    expect(trip().due).toBe(due);   // not moved silently
  }, 30_000);

  it('marks the plan’s open tasks as needing review', async () => {
    setup();
    await confirm('D');
    await incomeDrop();
    const html = Panel.render(Store.s);
    const open = Store.s.tasks.filter(t => t.group === 'purchase-plan' && t.status === 'todo').length;
    expect(html.split('task-stale').length - 1).toBe(open);
    expect(html).toContain($t('panel.tasks.review'));
  }, 30_000);

  it('a new confirmation replaces the tasks and clears the marks', async () => {
    setup();
    await confirm('D');
    await incomeDrop();
    await confirm(Engine.scenarios(Store.s).rec.id);
    expect(Store.s.plan.stale).toBeUndefined();
    const html = Panel.render(Store.s);
    expect(html).not.toContain('goal-stale');
    expect(html).not.toContain('task-stale');
    expect(Store.s.purchases.find(p => p.id === 'trip').plannedMonth).toBe(Engine.replan(Store.s).items.find(x => x.id === 'trip').month);
  }, 60_000);
});
