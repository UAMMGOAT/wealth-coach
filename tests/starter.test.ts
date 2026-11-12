/* SEG-02 (#33): the 19-year-old first-time filer. The opening asks about taxes, the home page shows "money you only
 * get if you file" and "your first emergency fund", and the numbers match FLOWS-AND-ACCEPTANCE §1. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Panel } from '../src/legacy/panel';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { inspectProfile } from '../src/legacy/data-contract';
import { canSwitchStart, loadStarterSample } from '../src/legacy/samples';
import { CGEB, cgebEstimate } from '../src/legacy/benefits';
import { setSegments } from '../src/legacy/segments';
import type { State } from '../src/legacy/types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function sam(edit: (s: State) => void = () => {}) {
  const s = DATA.initialState();
  expect(loadStarterSample(s)).toBe(true);
  s.profile.ef.months = 1;   // the user confirms one month of essentials
  edit(s);
  return s;
}

describe('the sample matches the fixture', () => {
  it('income 1,800, spending 1,400, 400 free; essentials 1,100', () => {
    const s = sam(), cf = Engine.cashflow(s.profile);
    expect(inspectProfile(s.profile).status).toBe('ready');
    expect([cf.income, cf.spend, cf.free, cf.necessaryCalc]).toEqual([1800, 1400, 400, 1100]);
    expect(s.user).toMatchObject({ name: 'Sam', age: 19 });
  });

  it('first emergency fund: target 1,100, 200 saved, 900 to go, full at the end of month 5 (2027-03)', () => {
    const e = Engine.currentEf(sam());
    expect([e.target, e.current, e.gap, e.monthly, e.doneMonth]).toEqual([1100, 200, 900, 200, '2027-03']);
  });

  it('CGEB: 445 a year, 111.25 a quarter, from 2025 net income 9,000', () => {
    expect(cgebEstimate(sam())).toEqual({ status: 'estimate', annual: 445, quarterly: 111.25, reason: null });
  });

  it('no estimate where our sources don’t give the rates: above the supplement threshold, with children, or under 19', () => {
    expect(cgebEstimate(sam(s => { s.tax.lastYear.netIncome = CGEB.supplementFrom + 1; }))).toMatchObject({ status: 'unknown', annual: null, reason: 'above-supplement' });
    expect(cgebEstimate(sam(s => { s.profile.kidAge = 2; }))).toMatchObject({ status: 'unknown', reason: 'has-family' });
    expect(cgebEstimate(sam(s => { s.user.age = 18; }))).toMatchObject({ status: 'under-age', annual: null });
    expect(cgebEstimate(DATA.initialState())).toMatchObject({ status: 'unknown', annual: null });
  });

  it('with no children there is no education fund in checks, goals or the money-by-purpose table', () => {
    const s = sam();
    expect(Engine.checks(s).some(c => c.kind === 'cat-edu')).toBe(false);
    expect(Engine.goals(s).map(g => g.id)).toEqual(['ef', 'retire']);
    expect(Engine.strategyRows(s).map(r => r.name)).not.toContain($t('engine.names.edu'));
  });

  it('is never loaded over data the user confirmed', () => {
    const s = DATA.initialState();
    s.onboarded = true;
    const before = JSON.stringify(s);
    expect(canSwitchStart(s)).toBe(false);
    expect(loadStarterSample(s)).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('in the app', () => {
  function setup() {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    Store.init();
    Store.set(st => { Object.assign(st, DATA.initialState()); });
  }
  const flush = () => Coach.post('overview', []);
  const last = () => Store.s.threads.overview.messages.filter(m => m.role !== 'user').at(-1);
  async function tap(pick: (c: { label: string; act: string; arg?: unknown }) => boolean) {
    const m = [...Store.s.threads.overview.messages].reverse().find(x => x.chips && x.chipsDone == null);
    const i = m.chips.findIndex(pick);
    expect(i, `chips: ${m.chips.map(c => c.label).join(' | ')}`).toBeGreaterThanOrEqual(0);
    Coach.chip('overview', m.id, i);
    await flush();
  }
  const label = (l: string) => (c: { label: string }) => c.label === l;

  it('starting out: the sample, the tax question, the four questions, then both cards on the home page', async () => {
    setup();
    Coach.init();
    await flush();
    await tap(label($t('coach.seg.name.starter')));
    expect(last().text).toBe($t('coach.start.q'));
    await tap(label($t('coach.start.pick.starter')));
    expect(Store.s.sample).toBe('starter');
    expect(last().text).toBe($t('coach.ob.taxQ'));
    await tap(label($t('coach.ob.taxNo')));
    expect(Store.s.tax.lastYear).toEqual({ year: 2025, filed: false, netIncome: 9000 });
    expect(last().text).toBe($t('coach.ob.q1', { ex: $t('coach.ob.q1Ex.starter') }));
    await tap(label($t('coach.ob.aboutCalc', { amt: U.money(1100) })));
    await tap(c => c.act === 'ob_stab' && c.arg === 'variable');
    await tap(c => c.act === 'ob_fam' && c.arg === 'self');
    await tap(label($t('coach.ob.monthsOne')));
    expect(Store.s.onboarded).toBe(true);
    expect(Store.s.profile.ef.months).toBe(1);

    const html = Panel.render(Store.s);
    expect(html).toContain($t('panel.forYou.benefit.title'));
    expect(html).toContain('445 a year');
    expect(html).toContain('$111.25');
    expect(html).toContain('data-action="benefit-remind"');
    expect(html).toContain(CGEB.source);
    expect(html).toContain($t('panel.forYou.ef.title'));
    expect(html).toContain('$1,100');
    expect(html).toContain('$900 to go');
    expect(html).toContain(Engine.doneText('2027-03'));
  }, 60_000);

  it('already filed: the card shows the payments made so far instead of how to file', () => {
    setup();
    Store.set(s => { loadStarterSample(s); s.profile.ef.months = 1; s.onboarded = true; s.tax.lastYear.filed = true; setSegments(s, ['starter']); });
    const html = Panel.render(Store.s);
    expect(html).toContain(U.fmtDate(CGEB.paid[0]));
    expect(html).not.toContain('data-action="benefit-remind"');
  });

  it('the family guide keeps the family sample and shows no starting-out cards', async () => {
    setup();
    Coach.init();
    await flush();
    await tap(label($t('coach.seg.name.family')));
    await tap(label($t('coach.start.pick.family')));
    expect(Store.s.sample).toBeUndefined();
    expect(last().text).toBe($t('coach.ob.q1', { ex: $t('coach.ob.q1Ex.family') }));
    Store.set(s => { s.onboarded = true; s.profile.ef.months = 3; });
    expect(Panel.render(Store.s)).not.toContain($t('panel.forYou.title'));
  }, 30_000);
});
