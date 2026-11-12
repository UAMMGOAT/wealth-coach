/* COACH-01 (#38): the same finances with different preferences give different, explained recommendations; two
 * explanation depths; settings carry over to every topic. The numbers never change with preferences. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { calcRef } from '../src/legacy/calc-ref';
import { restoreState } from '../src/legacy/state-restore';
import { coachOf, setCoach } from '../src/legacy/coach-profile';
import { activeRules, rememberRule } from '../src/legacy/memory';
import { handlers } from '../src/agent/tools';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const prefer = (tradeoff: 'postpone' | 'cheaper' | null, s: State = confirmedFamily()) => { setCoach(s, { tradeoff }); return s; };
const numbers = (s: State) => Engine.scenarios(s).list.map(x => [x.id, x.sched, x.short, x.paused, x.efTargetMonth]);

describe('preferences change the order, not the numbers', () => {
  it('same finances: no preference → D; “wait” → B; “cheaper” → C, each saying what it would have been without it', () => {
    expect(Engine.scenarios(confirmedFamily()).rec).toMatchObject({ id: 'D' });
    expect(Engine.scenarios(prefer('postpone')).rec).toMatchObject({ id: 'B', byPreference: 'postpone', instead: 'D', why: $t('engine.rec.prefPostpone') });
    expect(Engine.scenarios(prefer('cheaper')).rec).toMatchObject({ id: 'C', byPreference: 'cheaper', instead: 'D', why: $t('engine.rec.prefCheaper') });
    expect(numbers(prefer('postpone'))).toEqual(numbers(confirmedFamily()));
    expect(numbers(prefer('cheaper'))).toEqual(numbers(confirmedFamily()));
  });

  it('a rule and a preference together: “don’t cut the emergency fund” leaves out D; “wait” still picks B', () => {
    const s = confirmedFamily();
    rememberRule(s, 'no-ef-cut', { thread: 'emergency' });
    expect(Engine.scenarios(s).rec.id).toBe('C');
    prefer('postpone', s);
    expect(Engine.scenarios(s).rec).toMatchObject({ id: 'B', instead: 'C' });
  });

  it('when everything fits, there is no trade-off and the preference changes nothing', () => {
    const s = prefer('cheaper');
    s.purchases.find(p => p.id === 'robot').price = 0;
    expect(Engine.scenarios(s).rec.id).toBe(Engine.scenarios(Object.assign(confirmedFamily(), { purchases: s.purchases })).rec.id);
  });

  it('changing the preference makes open cards stale; no preference keeps the old fingerprint', () => {
    expect(calcRef('sc.D.short', prefer('cheaper'))).not.toBe(calcRef('sc.D.short', confirmedFamily()));
    expect(calcRef('sc.D.short', prefer(null))).toBe(calcRef('sc.D.short', confirmedFamily()));
  });

  it('settings are versioned, survive a reload, and default when missing', () => {
    const s = prefer('cheaper');
    setCoach(s, { depth: 'short' });
    expect(coachOf(s)).toMatchObject({ tradeoff: 'cheaper', depth: 'short', version: 2 });
    expect(coachOf(restoreState(JSON.stringify(s)).state)).toMatchObject({ tradeoff: 'cheaper', depth: 'short' });
    expect(coachOf(DATA.initialState())).toEqual({ tradeoff: null, depth: 'detailed', version: 0, updatedAt: null });
  });

  it('a preference only picks among doable options: “wait” does not pick B when a purchase never fits at full price (#92)', () => {
    const s = prefer('postpone');
    s.purchases.find(p => p.id === 'laptop').price = 60_000;
    const sc = Engine.scenarios(s);
    expect(sc.list.find(x => x.id === 'B').feasible).toBe(false);
    expect(sc.rec.id).not.toBe('B');
    expect(sc.rec.id).toBeTruthy();
    expect(sc.list.find(x => x.id === sc.rec.id).feasible).toBe(true);
  });

  it('with nothing doable, no preference recommends anything (#92)', () => {
    for (const pref of ['postpone', 'cheaper'] as const) {
      const s = prefer(pref);
      s.profile.income.forEach(x => { x.amount = 0; });
      expect(Engine.scenarios(s).rec).toMatchObject({ id: null, alt: null });
    }
  });

  it('the AI coach sees the profile and why its recommendation is what it is', () => {
    const s = prefer('cheaper');
    setCoach(s, { depth: 'short' });
    const ctx = { state: s, assume: null };
    expect((handlers.get_financial_snapshot({}, ctx).result as { coach_profile: unknown }).coach_profile).toEqual({ when_money_is_short: 'cheaper', explanation_depth: 'short' });
    expect((handlers.compare_purchase_options({}, ctx).result as { recommended: unknown }).recommended).toMatchObject({ option: 'C', by_preference: 'cheaper', without_preference: 'D' });
  });
});

describe('in the app', () => {
  function setup(edit: (s: State) => void = () => {}) {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    vi.spyOn(App, 'showTab').mockImplementation(() => {});
    Store.init();
    const s = confirmedFamily();
    s.onboarded = true;
    edit(s);
    Store.set(st => { Object.assign(st, s); });
  }
  const msgs = (tid: string) => Store.s.threads[tid].messages;
  const flush = (tid: string) => Coach.post(tid, []);
  async function compare() {
    Coach.open('purchase');
    await flush('purchase');
    const m = [...msgs('purchase')].reverse().find(x => x.chips?.some(c => c.act === 'urgency'));
    Coach.chip('purchase', m.id, m.chips.findIndex(c => c.act === 'urgency'));
    await flush('purchase');
    return msgs('purchase').find(x => x.chips?.some(c => c.act === 'choose')).text;
  }

  it('the My coach card saves each choice as it is made, and the next comparison uses it', async () => {
    setup();
    Coach.act('overview', 'prefs');
    await flush('overview');
    const card = msgs('overview').find(m => m.card?.type === 'prefs');
    const html = Cards.render(card.card, Store.s.threads.overview, card);
    expect(html).toContain('value="cheaper"');
    expect(html).toContain('data-op="rule-on" data-arg="no-ef-cut"');
    Coach.cardInput({ dataset: { t: 'overview', m: card.id, op: 'pref-tradeoff' }, type: 'radio', value: 'cheaper' } as never, false);
    Coach.cardOp({ dataset: { t: 'overview', m: card.id, op: 'rule-on', arg: 'keep-edu' } });
    await flush('overview');
    expect(coachOf(Store.s).tradeoff).toBe('cheaper');
    expect(activeRules(Store.s)).toEqual([]);
    const confirmation = [...msgs('overview')].reverse().find(m => m.card?.type === 'memory');
    Coach.cardOp({ dataset: { t: 'overview', m: confirmation.id, op: 'mem-ok' } });
    await flush('overview');
    expect(activeRules(Store.s).map(r => [r.key, r.source.thread])).toEqual([['keep-edu', 'overview']]);

    const text = await compare();
    expect(text).toContain($t('engine.rec.prefCheaper'));
    expect(text).toContain($t('coach.prefs.instead', { id: 'D', name: Engine.scenarios(Store.s).list.find(x => x.id === 'D').name }));
  }, 60_000);

  it('short explanations stop at the suggestion; detailed ones add the alternative', async () => {
    setup(s => setCoach(s, { depth: 'short' }));
    const short = await compare();
    const alt = Engine.scenarios(Store.s).rec.alt;
    expect(short).not.toContain(`${alt} ·`);
    expect(short.split('\n')).toHaveLength(2);

    setup();
    const detailed = await compare();
    expect(detailed.split('\n').length).toBeGreaterThan(2);
    expect(detailed).toContain(`${alt} ·`);
  }, 60_000);

  it('a short explanation with nothing doable does not say “your call” or offer an option to pick (#92)', async () => {
    setup(s => { setCoach(s, { depth: 'short' }); s.profile.income.forEach(x => { x.amount = 0; }); s.threads.purchase = DATA.newThread('purchase'); s.threadOrder.push('purchase'); });
    Coach.act('purchase', 'compare');
    await flush('purchase');
    const last = msgs('purchase').at(-1);
    expect(last.text).toContain($t('coach.pu.recNone'));
    expect(last.text).not.toContain($t('coach.pu.yourCall'));
    expect(last.chips.some(c => c.act === 'choose')).toBe(false);
  }, 60_000);
});
