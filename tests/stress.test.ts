/* STRESS-01 (#37): a drop in the invested balances, as a scenario next to the plan */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { clampRate, stressTest } from '../src/legacy/stress';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const goal = (r, id: string) => r.goals.find(g => g.id === id);

describe('the drop', () => {
  it('20% of the RESP ($9,000) and RRSP ($30,000): $1,800 and $6,000 less today and at the goal date', () => {
    const s = confirmedFamily();
    s.cats.retire.age = 60;
    const r = stressTest(s, 20);
    expect(r).toMatchObject({ kind: 'scenario', rate: 20, loss: 7800 });
    const edu = goal(r, 'edu'), ret = goal(r, 'retire');
    expect(edu).toMatchObject({ balance: 9000, after: 7200, loss: 1800 });
    expect(edu.projected.base - edu.projected.scenario).toBe(1800);
    expect(ret).toMatchObject({ balance: 30000, after: 24000, loss: 6000 });
    expect(ret.projected.base - ret.projected.scenario).toBe(6000);
  });
  it('with an education target, the monthly saving needed goes up', () => {
    const s = confirmedFamily();
    s.cats.edu.target = 60000;
    const edu = goal(stressTest(s, 30), 'edu');
    expect(edu.need.scenario).toBeGreaterThan(edu.need.base);
    expect(edu.need.base).toBe(Engine.eduPlan(s, 60000).need);
  });
  it('retirement: months of saving to make up the drop, or none if nothing is saved monthly', () => {
    const s = confirmedFamily();
    expect(goal(stressTest(s, 20), 'retire').recoveryMonths).toBeNull();   // fixture saves $0/mo for retirement
    s.profile.alloc.retire = 400;
    expect(goal(stressTest(s, 20), 'retire').recoveryMonths).toBe(15);    // $6,000 / $400
  });
  it('without a retirement age there is no projection, not a guess', () => {
    expect(goal(stressTest(confirmedFamily(), 20), 'retire').projected).toEqual({ base: null, scenario: null });
  });
  it('nothing is changed: the plan, the emergency fund and the state stay as they are', () => {
    const s = confirmedFamily(), before = structuredClone(s);
    const sc = JSON.stringify(Engine.scenarios(s).list.map(x => [x.id, x.short, x.sched])), ef = Engine.currentEf(s).doneMonth;
    stressTest(s, 50);
    expect(s).toEqual(before);
    expect(JSON.stringify(Engine.scenarios(s).list.map(x => [x.id, x.short, x.sched]))).toBe(sc);
    expect(Engine.currentEf(s).doneMonth).toBe(ef);
  });
  it('the rate is kept in range', () => {
    expect([clampRate(0), clampRate(200), clampRate('abc'), clampRate(33)]).toEqual([5, 90, 20, 33]);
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
    s.cats.retire.age = 60;
    Store.set(st => { Object.assign(st, s); });
    Store.set(st => { st.threads['cat-invest'] = DATA.newThread('cat-invest'); st.threadOrder.push('cat-invest'); });
  }
  it('the investment topic offers the scenario; the card is labelled as a scenario and the drop can be changed', async () => {
    setup();
    Coach.act('cat-invest', 'stress', 20);
    await Coach.post('cat-invest', []);
    const msg = Store.s.threads['cat-invest'].messages.find(m => m.card?.type === 'stress');
    expect(msg.card.rate).toBe(20);
    let html = Cards.render(msg.card, { id: 'cat-invest' }, msg);
    expect(html).toContain($t('card.stress.sub'));
    expect(html).toContain('$24,000');   // RRSP after a 20% drop
    expect(html).toContain($t('card.stress.unaffected'));
    Coach.cardInput({ dataset: { t: 'cat-invest', m: msg.id, op: 'stress-rate' }, type: 'range', value: '40' });
    expect(msg.card.rate).toBe(40);
    html = Cards.render(msg.card, { id: 'cat-invest' }, msg);
    expect(html).toContain('$18,000');   // RRSP after a 40% drop
  });
});
