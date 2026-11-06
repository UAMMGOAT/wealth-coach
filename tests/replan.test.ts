/* REVIEW-01 (#30): after income or spending changes, a confirmed plan that no longer holds is marked out of date,
 * the user is asked to compare again, and a new confirmation replaces it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { Cards } from '../src/legacy/cards';
import { U } from '../src/legacy/util';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { restoreState } from '../src/legacy/state-restore';
import { markPlanHealth, planHealth } from '../src/legacy/plan-health';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function confirm(s: State, id: string) {
  const x = Engine.scenarios(s).list.find(v => v.id === id);
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  s.purchases.forEach(p => { if (x.items.some(v => v.id === p.id)) p.status = 'planned'; });
  return s;
}

describe('does the confirmed plan still hold', () => {
  it('no plan, or nothing changed: nothing to report', () => {
    expect(planHealth(confirmedFamily()).status).toBe('none');
    expect(planHealth(confirm(confirmedFamily(), 'D'))).toEqual({ status: 'ok', reasons: [] });
  });
  it('income down $300: D no longer holds, with each purchase that moves later', () => {
    const s = confirm(confirmedFamily(), 'D');
    s.profile.income[0].amount -= 300;
    const h = planHealth(s);
    expect(h.status).toBe('stale');
    expect(h.reasons).toContain($t('plan.why.later', { name: 'New laptop', a: 'Jan 2027', b: 'Feb 2027' }));
    expect(h.reasons.length).toBe(3);
  });
  it('income up: purchases could come earlier, which is not a reason to re-plan', () => {
    const s = confirm(confirmedFamily(), 'B');
    s.profile.income[0].amount += 500;
    expect(planHealth(s).status).toBe('ok');
  });
  it('option A and the buffer: spending that pushes it below the buffer makes it stale', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').price = 1000;   // A becomes doable
    confirm(s, 'A');
    expect(planHealth(s).status).toBe('ok');
    s.profile.daily[0].amount += 200;
    const h = planHealth(s);
    expect(h.status).toBe('stale');
    expect(h.reasons.some(r => r.includes('below your chequing buffer'))).toBe(true);
  });
  it('a new purchase on the list that isn’t in the plan', () => {
    const s = confirm(confirmedFamily(), 'D');
    s.purchases.push({ id: 'bike', name: 'Bike', icon: '🚲', price: 300, monthly: 0, monthlyNote: '', wantBy: '2027-08', flexible: true, why: '', status: 'intent' });
    expect(planHealth(s).reasons).toContain($t('plan.why.added', { name: 'Bike' }));
  });
  it('marking keeps when it first went out of date, and clears when the numbers come back', () => {
    const s = confirm(confirmedFamily(), 'D');
    s.profile.income[0].amount -= 300;
    expect(markPlanHealth(s).became).toBe(true);
    const since = s.plan.stale.since;
    s.profile.income[0].amount -= 50;
    expect(markPlanHealth(s).became).toBe(false);
    expect(s.plan.stale.since).toBe(since);
    s.profile.income[0].amount += 350;
    markPlanHealth(s);
    expect(s.plan.stale).toBeUndefined();
  });
  it('the mark survives a reload', () => {
    const s = confirm(confirmedFamily(), 'D');
    s.profile.income[0].amount -= 300;
    markPlanHealth(s);
    expect(restoreState(JSON.stringify(s)).state.plan.stale.reasons).toHaveLength(3);
  });
});

describe('in the app', () => {
  function setup() {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(U, 'wait').mockResolvedValue(undefined);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    Store.init();
    const s = confirmedFamily();
    s.onboarded = true;
    Store.set(st => { Object.assign(st, s); st.threads.purchase = DATA.newThread('purchase'); st.threadOrder.push('purchase'); st.active = 'purchase'; });
  }
  async function confirmViaCard(sc: string) {
    await Coach.post('purchase', { text: 'card', card: { type: 'confirm', what: 'purchase', sc, remindAt: '2026-12-20T09:00:00Z' } });
    const mid = Store.s.threads.purchase.messages.at(-1).id;
    Coach.cardOp({ dataset: { t: 'purchase', m: mid, op: 'confirm' } });
    await Coach.post('purchase', []);
  }

  it.each([
    { food: 650, id: 'd1', from: 650, to: 900, label: 'Food budget', before: 1500, after: 1250 },
    { food: 950, id: 'd3', from: 300, to: 380, label: 'Shopping budget', before: 1200, after: 1120 },
  ])('a tight budget uses reviewed $id spending and only changes after confirmation', async ({ food, id, from, to, label, before, after }) => {
    setup();
    Store.set(s => {
      s.threads.review = DATA.newThread('review');
      s.threadOrder.push('review');
      s.active = 'review';
      s.profile.daily.find(d => d.id === 'd1').amount = food;
    });
    Coach.act('review', 'obst', 'tight');
    await Coach.post('review', []);
    const message = Store.s.threads.review.messages.at(-1);
    expect(message.card.changes).toEqual([
      { op: 'daily', id, from, to, label },
    ]);
    expect((message.card.impact as string[]).join(' ')).toContain(`$${after.toLocaleString('en-CA')}`);
    expect(Engine.cashflow(Store.s.profile).free).toBe(before);

    Coach.cardOp({ dataset: { t: 'review', m: message.id, op: 'adjust-ok' } });
    await Coach.post('review', []);
    expect(Store.s.profile.daily.find(d => d.id === id).amount).toBe(to);
    expect(Engine.cashflow(Store.s.profile).free).toBe(after);
  });

  it('with no overspending, the tight-plan reply proposes no budget increase', async () => {
    setup();
    Store.set(s => {
      s.threads.review = DATA.newThread('review');
      s.threadOrder.push('review');
      s.active = 'review';
      s.profile.daily.forEach(d => { d.amount = DATA.REVIEW.actual[d.id] ?? d.amount; });
    });
    const before = structuredClone(Store.s.profile);
    Coach.act('review', 'obst', 'tight');
    await Coach.post('review', []);
    const messages = Store.s.threads.review.messages;
    expect(messages.at(-2).text).toBe($t('coach.rv.noIncrease'));
    const proposal = messages.at(-1);
    expect(proposal.card.changes).toEqual([]);
    expect(proposal.card.impact).toEqual([]);
    const html = Cards.render(proposal.card, Store.s.threads.review, proposal);
    expect(html).toContain($t('coach.rv.reminders'));
    expect(html).toContain($t('gov.adjust.values', { n: 0 }));
    expect(html).toContain($t('coach.rv.okThis'));
    expect(html).not.toContain('The 0 values above');
    Coach.cardOp({ dataset: { t: 'review', m: proposal.id, op: 'adjust-ok' } });
    await Coach.post('review', []);
    expect(Store.s.profile).toEqual(before);
    expect(messages.filter(m => m.card?.type === 'steps').at(-1).text).toBe($t('coach.rv.kept'));
    expect(Store.s.tasks.filter(k => k.group === 'review').map(k => k.title)).toEqual([$t('coach.rv.taskKept')]);
    expect(Cards.render(proposal.card, Store.s.threads.review, proposal)).toContain($t('coach.rv.reviewSet'));
  });

  it.each(['special', 'unaware'])('review without amount changes keeps reminders accurate: %s', async obstacle => {
    setup();
    Store.set(s => { s.threads.review = DATA.newThread('review'); s.threadOrder.push('review'); });
    const before = structuredClone(Store.s.profile);
    Coach.act('review', 'obst', obstacle); await Coach.post('review', []);
    const proposal = Store.s.threads.review.messages.at(-1);
    Coach.cardOp({ dataset: { t: 'review', m: proposal.id, op: 'adjust-ok' } }); await Coach.post('review', []);
    expect(Store.s.profile).toEqual(before);
    const weekly = obstacle === 'unaware';
    expect(Store.s.threads.review.messages.filter(m => m.card?.type === 'steps').at(-1).text).toBe($t(weekly ? 'coach.rv.adjusted' : 'coach.rv.kept'));
    expect(Store.s.tasks.filter(k => k.group === 'review')).toHaveLength(weekly ? 2 : 1);
    expect(Store.s.tasks.find(k => k.group === 'review').title).toBe($t(weekly ? 'coach.rv.task' : 'coach.rv.taskKept'));
  });

  it('income drops → plan marked out of date, logged, and the user is asked to compare again; a new confirmation replaces it', async () => {
    setup();
    await confirmViaCard('D');
    expect(Store.s.plan.scenario).toBe('D');
    Store.set(s => { s.profile.income[0].amount -= 300; });
    Coach.recheck({ reason: 'Profile changed' });
    await Coach.post('purchase', []);

    expect(Store.s.plan.stale.reasons).toHaveLength(3);
    const msg = Store.s.threads.purchase.messages.at(-1);
    expect(msg.card.type).toBe('income-review');
    expect(msg.card.planWarning).toContain('Plan D no longer works as you confirmed it');
    expect(Store.s.threads.purchase.messages.filter(m => m.chips?.some(c => c.act === 'compare'))).toHaveLength(0);
    expect(Store.s.decisions[0].reconciliations).toHaveLength(1);   // the moment it went out of date is in the log

    // the options on today's numbers; confirm one again
    const fresh = Engine.scenarios(Store.s).rec.id;
    await confirmViaCard(fresh);
    expect(Store.s.plan.scenario).toBe(fresh);
    expect(Store.s.plan.stale).toBeUndefined();
    expect(Store.s.decisions).toHaveLength(2);
    expect(Store.s.tasks.filter(k => k.group === 'purchase-plan' && k.status !== 'done').length).toBeGreaterThan(0);
  }, 30_000);   // the coach's typing pauses add up over two confirmations
});
