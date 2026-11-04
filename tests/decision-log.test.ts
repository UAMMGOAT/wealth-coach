/* LOG-01 (#26): a confirmation records expectations; a review compares them with now and explains differences. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { restoreState } from '../src/legacy/state-restore';
import { appendReconciliation, latestDecision, reconcileDecision, recordDecision } from '../src/legacy/decision-log';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function confirmD(s: State) {
  const x = Engine.scenarios(s).list.find(v => v.id === 'D');
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  s.purchases.forEach(p => { const i = x.items.find(v => v.id === p.id); if (i) { p.status = 'planned'; p.plannedMonth = i.month; p.plannedPrice = i.price; } });
  recordDecision(s, 'purchase-plan', { id: 'confirm:m1', basis: 'abc' });
  return s;
}
const result = (r, metric: string) => r.results.find(x => x.metric === metric);

describe('recording a decision', () => {
  it('confirming D records the expected months, amounts and the inputs behind them', () => {
    const s = confirmD(confirmedFamily()), d = latestDecision(s);
    expect(d).toMatchObject({ kind: 'purchase-plan', scenario: 'D', basis: 'abc', reconciliations: [] });
    const exp = Object.fromEntries(d.expectations.map(x => [x.metric, x.expected]));
    expect(exp).toMatchObject({
      'purchase.laptop.month': '2027-01', 'purchase.trip.month': '2027-04', 'purchase.robot.month': '2027-04',
      'purchase.laptop.price': 1800, 'fund.monthly': 700, 'edu.monthly': 300, 'ef.doneMonth': '2027-10',
    });
    expect(d.assumptions).toMatchObject({ income: 6000, free: 1500, alloc: { ef: 500, edu: 300 }, efCut: { amount: 100, months: 6 } });
  });
  it('the same confirmation is recorded once', () => {
    const s = confirmD(confirmedFamily());
    recordDecision(s, 'purchase-plan', { id: 'confirm:m1' });
    expect(s.decisions).toHaveLength(1);
  });
});

describe('reconciling', () => {
  it('nothing changed: forecasts on track, settings unchanged, no reasons', () => {
    const s = confirmD(confirmedFamily()), r = reconcileDecision(s, latestDecision(s));
    expect(result(r, 'purchase.laptop.month')).toMatchObject({ status: 'on_track', source: 'forecast' });
    expect(result(r, 'purchase.laptop.price')).toMatchObject({ status: 'pending', source: 'forecast' });
    expect(result(r, 'ef.doneMonth')).toMatchObject({ status: 'on_track', source: 'forecast' });
    expect(result(r, 'fund.monthly')).toMatchObject({ status: 'as_expected', source: 'setting' });
    expect(r.results.flatMap(x => x.reasons)).toEqual([]);
  });
  // #94: without a record, a forecast is never reported as something that happened
  it('no purchase recorded: nothing about a purchase says it went as expected or was done', () => {
    const s = confirmD(confirmedFamily()), r = reconcileDecision(s, latestDecision(s));
    expect(s.purchases.every(p => !p.record)).toBe(true);
    const purchases = r.results.filter(x => x.metric.startsWith('purchase.'));
    expect(purchases.some(x => x.status === 'as_expected' || x.status === 'done')).toBe(false);
    expect(purchases.every(x => x.source === 'forecast')).toBe(true);
  });
  it('a purchase whose month has passed without a record is "not recorded", not on track', () => {
    const s = confirmD(confirmedFamily()), r = reconcileDecision(s, latestDecision(s), '2027-02');
    expect(result(r, 'purchase.laptop.month')).toMatchObject({ status: 'not_recorded', actual: null });
    expect(result(r, 'purchase.laptop.month').reasons.join(' ')).toContain('no purchase has been recorded');
    expect(result(r, 'purchase.trip.month').status).toBe('on_track');
  });
  it('laptop bought a month late for $2,000: done, with the variance and the reason', () => {
    const s = confirmD(confirmedFamily());
    const p = s.purchases.find(x => x.id === 'laptop');
    p.bought = true; p.status = 'bought'; p.record = { amount: 2000, date: '2027-02-10', monthly: 0, recordedAt: '2027-02-10T12:00:00Z' };
    s.profile.accounts.checking -= 2000;
    const r = reconcileDecision(s, latestDecision(s));
    expect(result(r, 'purchase.laptop.month')).toMatchObject({ status: 'done', source: 'recorded', actual: '2027-02', variance: 1 });
    expect(result(r, 'purchase.laptop.price')).toMatchObject({ status: 'done', actual: 2000, variance: 200 });
    expect(result(r, 'purchase.laptop.price').reasons.join(' ')).toContain('$2,000');
    // any purchase that moved is explained by the laptop costing more, not left without a reason
    for (const x of r.results.filter(v => v.status === 'later')) expect(x.reasons.join(' ')).toContain('$2,000');
  });
  it('income drops by $300: less into the purchase fund, explained by the income change', () => {
    const s = confirmD(confirmedFamily());
    s.profile.income[0].amount -= 300;
    const r = reconcileDecision(s, latestDecision(s));
    expect(result(r, 'fund.monthly')).toMatchObject({ status: 'lower', expected: 700, actual: 400, variance: -300 });
    expect(result(r, 'fund.monthly').reasons).toContain($t('log.why.income', { a: '$6,000', b: '$5,700' }));
    expect(result(r, 'purchase.trip.month')).toMatchObject({ status: 'later', actual: '2027-07', variance: 3 });
    expect(result(r, 'ef.doneMonth').status).toBe('on_track');
  });
  it('a purchase taken off the list is reported as dropped', () => {
    const s = confirmD(confirmedFamily());
    s.purchases.find(x => x.id === 'robot').status = 'dropped';
    expect(result(reconcileDecision(s, latestDecision(s)), 'purchase.robot.month').status).toBe('dropped');
  });
  it('missing data: unknown, not a guess', () => {
    const s = confirmD(confirmedFamily());
    s.profile.debts[0].monthly = null;
    const r = reconcileDecision(s, latestDecision(s));
    expect(r.results.every(x => x.status === 'unknown' || x.status === 'dropped')).toBe(true);
  });
  it('expectations are never rewritten; reconciliations are appended', () => {
    const s = confirmD(confirmedFamily()), d = latestDecision(s), before = structuredClone(d.expectations);
    s.profile.income[0].amount -= 300;
    appendReconciliation(s, d.id, reconcileDecision(s, d));
    appendReconciliation(s, d.id, reconcileDecision(s, d));
    expect(d.expectations).toEqual(before);
    expect(d.reconciliations).toHaveLength(2);
  });
  it('a save from before LOG-01 loads with an empty log', () => {
    const old = DATA.initialState();
    delete old.decisions;
    expect(restoreState(JSON.stringify(old)).state.decisions).toEqual([]);
  });
});

describe('in the app', () => {
  function setup() {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    Store.init();
    const s = confirmedFamily();
    s.onboarded = true;
    Store.set(st => { Object.assign(st, s); });
  }
  const thread = (kind: string) => Store.set(s => { if (!s.threads[kind]) { s.threads[kind] = DATA.newThread(kind); s.threadOrder.push(kind); } });

  it('confirming a plan records it, and the monthly review shows the comparison', async () => {
    setup();
    thread('purchase');
    await Coach.post('purchase', { text: 'card', card: { type: 'confirm', what: 'purchase', sc: 'D', remindAt: '2026-12-20T09:00:00Z' } });
    const mid = Store.s.threads.purchase.messages.at(-1).id;
    Coach.cardOp({ dataset: { t: 'purchase', m: mid, op: 'confirm' } });
    await Coach.post('purchase', []);
    expect(Store.s.decisions).toHaveLength(1);
    expect(Store.s.decisions[0]).toMatchObject({ id: `confirm:${mid}`, scenario: 'D' });

    Store.set(s => { s.profile.income[0].amount -= 300; });
    thread('review');
    Coach.act('review', 'restart');
    await Coach.post('review', []);
    const msg = Store.s.threads.review.messages.find(m => m.card?.type === 'reconcile');
    // $300 less a month: $300 less into the purchase fund, so the laptop, trip and robot each move later
    expect(msg.text).toContain($t('coach.rv.logOff', { n: 4 }));
    // nothing was bought, so the message says it compares forecasts (#94)
    expect(msg.text).toContain($t('coach.rv.logForecast'));
    expect(Store.s.decisions[0].reconciliations).toHaveLength(1);
    const html = Cards.render(msg.card, { id: 'review' }, msg);
    expect(html).toContain($t('card.reconcile.title'));
    expect(html).not.toContain('Did the plan happen');
    // the subtitle shows the day the plan was confirmed (#70: a full timestamp used to come out as "Nov NaN")
    expect(html).toContain($t('card.reconcile.sub', { date: U.fmtDate(Store.s.decisions[0].recordedAt), id: 'D' }));
    expect(html).not.toContain('NaN');
    expect(html).toContain('Monthly income went from $6,000 to $5,700.');
  }, 30_000);   // the review now posts one more card (NUM-02), and the coach's typing pauses add up
});

describe('dates', () => {
  it('fmtDate shows a full timestamp as the local calendar day', () => {
    const noon = new Date(2026, 10, 2, 12, 0).toISOString();
    expect(U.fmtDate(noon)).toBe(U.fmtDate('2026-11-02'));
    expect(U.fmtDate(noon)).not.toContain('NaN');
  });
});
