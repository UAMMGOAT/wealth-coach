import { afterEach, describe, expect, it, vi } from 'vitest';
import { Coach } from '../src/legacy/coach';
import { Store } from '../src/legacy/store';
import { App } from '../src/legacy/app';
import { Engine } from '../src/legacy/engine';
import { Cards } from '../src/legacy/cards';
import { U } from '../src/legacy/util';
import { $t } from '../src/legacy/i18n';
import { restoreState } from '../src/legacy/state-restore';
import { incomeReview } from '../src/legacy/income-review';
import type { IncomeReviewCard } from '../src/legacy/income-review';
import { withAll } from '../src/legacy/wishes';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup(plan = false) {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(U, 'wait').mockResolvedValue(undefined);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  vi.spyOn(App, 'points').mockReturnValue(true);
  Store.init();
  const s = confirmedFamily(); s.onboarded = true;
  if (plan) {
    const d = Engine.scenarios(s).list.find(x => x.id === 'D');
    s.plan = { scenario: d.id, name: d.name, mode: d.mode, prices: d.prices,
      efCut: d.efCut, sched: d.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  }
  Store.set(st => { Object.assign(st, s); });
  Coach.resnap();
}
const cards = () => Store.s.threads.overview.messages.filter(m => m.card?.type === 'income-review');
const flush = () => Promise.all(Store.s.threadOrder.map(id => Coach.post(id, [])));
const events = () => Store.s.events.filter(e => e.type === 'income-review');
const saved = () => JSON.stringify({ profile: Store.s.profile, plan: Store.s.plan,
  purchases: Store.s.purchases, tasks: Store.s.tasks, decisions: Store.s.decisions });
async function changeIncome(amount: number) {
  Store.set(s => { s.profile.income[0].amount = amount; });
  Coach.recheck();
  await flush();
}
async function click(op: string) {
  const m = cards().at(-1);
  Coach.cardOp({ dataset: { t: 'overview', m: m.id, op } });
  await flush();
}

describe('income-triggered review', () => {
  it('records the reason and engine impact without adopting a new budget or plan', async () => {
    setup(true);
    const plan = structuredClone(Store.s.plan), alloc = structuredClone(Store.s.profile.alloc);
    await changeIncome(3000);
    expect(cards()).toHaveLength(1);
    expect(events()).toHaveLength(1);
    const c = cards()[0].card as unknown as IncomeReviewCard;
    expect(c).toMatchObject({ before: 6000, after: 5700 });
    expect(c.impact.some(x => x.includes('$1,200'))).toBe(true);
    expect(Store.s.profile.alloc).toEqual(alloc);
    expect(Store.s.plan.scenario).toBe(plan.scenario);
    expect(Store.s.plan.sched).toEqual(plan.sched);
    expect(Store.s.plan.stale).toBeTruthy();
    const html = Cards.render(c, Store.s.threads.overview, cards()[0]);
    expect(html).toContain('$6,000 → $5,700');
    expect(html).toContain($t('card.incomeReview.confirm'));
  });

  it('income making a plan stale has one combined card and one primary compare action', async () => {
    setup(true);
    const start = Store.s.threads.overview.messages.length;
    await changeIncome(3000);
    const messages = Store.s.threads.overview.messages.slice(start);
    expect(messages.filter(m => m.chips?.some(c => c.act === 'compare'))).toHaveLength(0);
    const reviews = messages.filter(m => m.card?.type === 'income-review');
    expect(reviews).toHaveLength(1);
    expect(reviews[0].card.planWarning).toContain('Plan D no longer works');
    const html = Cards.render(reviews[0].card, Store.s.threads.overview, reviews[0]);
    expect(html.match(/data-op="income-compare"/g)).toHaveLength(1);
    expect(html).toContain('$6,000 → $5,700');
  });

  it('a spending-only change still posts the original stale-plan prompt', async () => {
    setup(true);
    Store.set(s => { s.profile.daily[0].amount += 300; });
    Coach.recheck(); await flush();
    const messages = Store.s.threads.overview.messages;
    expect(cards()).toHaveLength(0);
    expect(messages.filter(m => m.chips?.some(c => c.act === 'compare'))).toHaveLength(1);
    expect(messages.at(-1).text).toContain('Plan D no longer works');
  });

  it.each(['purchase', 'plan'])('%s-only changes stale an old card without redelivering income', async kind => {
    setup(true);
    await changeIncome(3000);
    const m = cards()[0];
    Store.set(s => {
      if (kind === 'purchase') s.purchases[0].price += 100;
      else s.plan.efCut.amount += 50;
    });
    Coach.recheck({ force: true }); await flush();
    expect(cards()).toHaveLength(1);
    expect(events()).toHaveLength(1);
    expect(Cards.render(m.card, Store.s.threads.overview, m)).toContain($t('card.incomeReview.stale'));
  });

  it('returning to an already delivered cash-flow transition deduplicates it and retains one fallback prompt', async () => {
    setup(true);
    await changeIncome(3000);
    await changeIncome(3300);
    const start = Store.s.threads.overview.messages.length;
    await changeIncome(3000);
    expect(events()).toHaveLength(2);
    expect(cards()).toHaveLength(2);
    expect(Store.s.threads.overview.messages.slice(start).filter(m => m.chips?.some(c => c.act === 'compare'))).toHaveLength(1);
  });

  it('does not create a review for an unconfirmed preview', async () => {
    setup();
    const draft = withAll(Store.s, [{ op: 'path', path: 'income.0.amount', to: 3000 }]);
    expect(Engine.cashflow(draft.profile).income).toBe(5700);
    Coach.recheck({ force: true }); await flush();
    expect(cards()).toHaveLength(0);
    expect(events()).toHaveLength(0);
  });

  it('does not repeat an event on rechecks or after restoring browser state', async () => {
    setup(); await changeIncome(3000);
    Coach.recheck({ force: true }); await flush();
    expect(cards()).toHaveLength(1);
    Store.init(); Coach.resnap();
    Coach.recheck({ force: true }); await flush();
    expect(cards()).toHaveLength(1);
    expect(events()).toHaveLength(1);
    expect(incomeReview(Store.s, 6000, 5700, [])).toBeNull();
  });

  it('delivers an event and its card together even if two copies were queued', async () => {
    setup();
    Store.set(s => { s.profile.income[0].amount = 3000; });
    const first = incomeReview(Store.s, 6000, 5700, []);
    const second = incomeReview(Store.s, 6000, 5700, []);
    expect(events()).toHaveLength(0);
    Coach.post('overview', { card: first }); Coach.post('overview', { card: second });
    await flush();
    expect(events()).toHaveLength(1);
    expect(cards()).toHaveLength(1);
    const restored = restoreState(JSON.stringify(Store.s)).state;
    expect(restored.events.some(e => e.key === cards()[0].card.key)).toBe(true);
    expect(restored.threads.overview.messages.some(m => m.card?.key === cards()[0].card.key)).toBe(true);
  });

  it('creates distinct reviews for later income changes', async () => {
    setup(); await changeIncome(3000); await changeIncome(2800);
    expect(cards()).toHaveLength(2);
    expect(events()).toHaveLength(2);
    expect(cards()[0].card.after).toBe(5700);
    expect(cards()[1].card.after).toBe(5500);
  });

  it('still notices income changes when an equal expense change leaves the surplus unchanged', async () => {
    setup();
    Store.set(s => { s.profile.income[0].amount += 100; s.profile.daily[0].amount += 100; });
    Coach.recheck(); await flush();
    expect(cards()).toHaveLength(1);
    expect(cards()[0].card.after).toBe(6100);
  });

  it('does not treat a spending-only edit as an income event', async () => {
    setup();
    Store.set(s => { s.profile.daily[0].amount += 100; });
    Coach.recheck(); await flush();
    expect(cards()).toHaveLength(0);
  });

  it('waits for complete data before calculating an income review', async () => {
    setup();
    Store.set(s => { s.profile.income[0].amount = null; });
    Coach.recheck(); await flush();
    expect(cards()).toHaveLength(0);
  });

  it.each(['income-compare', 'income-review', 'income-later'])('%s does not adopt financial changes', async op => {
    setup(); await changeIncome(3000);
    const before = saved();
    await click(op);
    expect(saved()).toBe(before);
    expect(cards()[0].card.done).toBe(op === 'income-later' ? 'later' : 'opened');
    if (op === 'income-compare') expect(Store.s.threads.purchase.messages.some(m => m.card?.type === 'scenarios')).toBe(true);
    if (op === 'income-review') expect(Store.s.threads.review.messages.some(m => m.card?.type === 'review')).toBe(true);
    const count = Object.values(Store.s.threads).reduce((n, t) => n + t.messages.length, 0);
    await click(op);
    expect(Object.values(Store.s.threads).reduce((n, t) => n + t.messages.length, 0)).toBe(count);
  });

  it('keeps historical impact visible and compares using the latest income', async () => {
    setup(); await changeIncome(3000); await changeIncome(2800);
    const m = cards()[0];
    const html = Cards.render(m.card, Store.s.threads.overview, m);
    expect(html).toContain('$6,000 → $5,700');
    expect(html).toContain($t('card.incomeReview.stale'));
    const before = saved();
    Coach.cardOp({ dataset: { t: 'overview', m: m.id, op: 'income-compare' } }); await flush();
    expect(Engine.cashflow(Store.s.profile).income).toBe(5500);
    expect(saved()).toBe(before);
  });

  it('does not offer purchase comparisons when there are no active wishes', async () => {
    setup(); Store.set(s => { s.purchases = []; }); Coach.resnap();
    await changeIncome(3000);
    const m = cards()[0], html = Cards.render(m.card, Store.s.threads.overview, m);
    expect(html).not.toContain('data-op="income-compare"');
    expect(html).toContain('data-op="income-review"');
  });
});
