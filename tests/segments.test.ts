/* SEG-01 (#27): two guides (starting out, family with kids) that can be picked, combined and switched without
 * overwriting confirmed data; whatever a guide assumes is asked, not filled in. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { restoreState } from '../src/legacy/state-restore';
import { chosenSegments, defaultModules, guideAssumptions, pendingAssumptions, setSegments, toggleSegment } from '../src/legacy/segments';
import { handlers } from '../src/agent/tools';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.allAreas = false; });

const AREAS = DATA.CATEGORIES.map(c => c.key);
const withoutGuide = (s: State) => JSON.stringify({ ...s, segments: undefined });
function confirmD(s: State) {
  const x = Engine.scenarios(s).list.find(v => v.id === 'D');
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  return s;
}

describe('picking guides', () => {
  it('picking, combining and switching guides changes nothing but the choice', () => {
    const s = confirmD(confirmedFamily()), before = withoutGuide(s);
    setSegments(s, ['family']);
    expect(withoutGuide(s)).toBe(before);
    toggleSegment(s, 'starter');
    expect(chosenSegments(s)).toEqual(['starter', 'family']);
    toggleSegment(s, 'family');
    expect(chosenSegments(s)).toEqual(['starter']);
    expect(withoutGuide(s)).toBe(before);
    expect(s.segments).toMatchObject({ ids: ['starter'], versions: { starter: 1 } });
  });

  it('the same inputs give the same numbers under any guide', () => {
    const a = confirmedFamily(), b = confirmedFamily();
    setSegments(b, ['starter']);
    expect(Engine.scenarios(b).list.map(x => x.sched)).toEqual(Engine.scenarios(a).list.map(x => x.sched));
    expect(Engine.ef(b.profile)).toEqual(Engine.ef(a.profile));
  });

  it('each guide shows its own areas first; none or both show more, and nothing is removed', () => {
    const s = confirmedFamily();
    expect(defaultModules(s, AREAS)).toEqual(AREAS);
    setSegments(s, ['family']);
    expect(defaultModules(s, AREAS)).toEqual(['protect', 'edu']);
    setSegments(s, ['starter']);
    expect(defaultModules(s, AREAS)).toEqual(['tax', 'invest']);
    setSegments(s, ['starter', 'family']);
    expect(defaultModules(s, AREAS)).toEqual(['tax', 'protect', 'edu', 'invest']);
  });

  it('what a guide assumes is only a suggestion; combined, the one with more responsibility wins', () => {
    const s = confirmedFamily();   // the household said family relies on them
    setSegments(s, ['starter']);
    expect(pendingAssumptions(s)).toEqual([{ path: 'ef.family', from: 'kids', to: 'self' }]);
    expect(s.profile.ef.family).toBe('kids');
    setSegments(s, ['starter', 'family']);
    expect(guideAssumptions(s)).toEqual({ 'ef.family': 'kids' });
    expect(pendingAssumptions(s)).toEqual([]);
  });

  it('a state saved before SEG-01 loads with no guide; a broken choice counts as none', () => {
    const old = DATA.initialState();
    expect(chosenSegments(restoreState(JSON.stringify(old)).state)).toEqual([]);
    const broken = { ...old, segments: { ids: 'family' } };
    const { state, notice } = restoreState(JSON.stringify(broken));
    expect(notice).toBeNull();
    expect(state.segments).toBeNull();
  });

  it('the AI coach sees which guides were picked', () => {
    const s = confirmedFamily();
    setSegments(s, ['family']);
    const r = handlers.get_financial_snapshot({}, { state: s } as never).result as { guides: string[] };
    expect(r.guides).toEqual(['family']);
  });
});

describe('in the app', () => {
  function setup(edit: (s: State) => void = () => {}) {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    Store.init();
    const s = DATA.initialState();
    edit(s);
    Store.set(st => { Object.assign(st, s); });
  }
  const flush = (tid = 'overview') => Coach.post(tid, []);
  const last = (tid = 'overview') => Store.s.threads[tid].messages.filter(m => m.role !== 'user').at(-1);
  async function tap(label: string, tid = 'overview') {
    const m = [...Store.s.threads[tid].messages].reverse().find(x => x.chips && x.chipsDone == null);
    const i = m.chips.findIndex(c => c.label === label);
    expect(i, `chip "${label}" in ${m.chips.map(c => c.label).join(' | ')}`).toBeGreaterThanOrEqual(0);
    Coach.chip(tid, m.id, i);
    await flush(tid);
  }

  it('onboarding asks for a guide first, words the questions for it, and suggests rather than sets', async () => {
    setup();
    Coach.init();
    await flush();
    expect(last().text).toBe($t('coach.ob.q0'));
    const profile = JSON.stringify(Store.s.profile);
    await tap($t('coach.seg.name.starter'));
    expect(Store.s.segments).toMatchObject({ ids: ['starter'], versions: { starter: 1 } });
    expect(JSON.stringify(Store.s.profile)).toBe(profile);
    // SEG-02 (#33), #86: starting out puts Sam's sample first and asks about taxes first; keep the family numbers here
    expect(last().chips.map(c => c.arg)).toEqual(['starter', 'family', 'blank']);
    await tap($t('coach.start.pick.family'));
    await tap($t('coach.ob.taxUnsure'));
    expect(JSON.stringify(Store.s.profile)).toBe(profile);
    expect(last().text).toBe($t('coach.ob.q1', { ex: $t('coach.ob.q1Ex.starter') }));

    const nec = Engine.cashflow(Store.s.profile).necessaryCalc;
    await tap($t('coach.ob.aboutCalc', { amt: U.money(nec) }));
    await tap(DATA.STABILITY.stable.label);
    // the guide's guess comes first and is labelled; the profile still says what the sample said
    const q3 = last();
    expect(q3.chips[0]).toMatchObject({ label: $t('coach.ob.suggested', { label: DATA.FAMILY.self.label }), arg: 'self' });
    expect(Store.s.profile.ef.family).toBe('kids');
    await tap($t('coach.ob.suggested', { label: DATA.FAMILY.self.label }));
    expect(Store.s.profile.ef.family).toBe('self');
  }, 30_000);

  it('skipping the guide keeps the general wording and shows every area', async () => {
    setup();
    Coach.init();
    await flush();
    await tap($t('coach.ob.segSkip'));
    expect(Store.s.segments).toBeNull();
    expect(last().chips.map(c => c.arg)).toEqual(['family', 'starter', 'blank']);
    await tap($t('coach.start.pick.family'));
    expect(last().text).toBe($t('coach.ob.q1', { ex: $t('coach.ob.q1Ex.any') }));
    expect(defaultModules(Store.s, AREAS)).toEqual(AREAS);
  }, 30_000);

  it('switching guides later keeps the plan and the answers, and offers the guide’s assumption to confirm', async () => {
    setup(s => { s.onboarded = true; s.profile.ef.months = 3; confirmD(s); setSegments(s, ['family']); });
    const plan = JSON.stringify(Store.s.plan), tasks = Store.s.tasks.length;
    Coach.act('overview', 'guide');
    await flush();
    const card = last();
    expect(card.card.type).toBe('segments');
    const html = Cards.render(card.card, { id: 'overview' }, card);
    expect(html).toContain('data-op="seg-toggle" data-arg="starter"');
    expect(html).toContain('aria-pressed="true"');

    const toggle = (id: string) => Coach.cardOp({ dataset: { t: 'overview', m: card.id, op: 'seg-toggle', arg: id } });
    toggle('family'); toggle('starter');
    await flush();
    expect(chosenSegments(Store.s)).toEqual(['starter']);
    expect(Store.s.profile.ef.family).toBe('kids');
    expect(JSON.stringify(Store.s.plan)).toBe(plan);
    expect(Store.s.tasks.length).toBe(tasks);
    expect(last().text).toBe($t('coach.seg.suggest', { now: $t('coach.seg.what.ef.family.kids'), to: $t('coach.seg.what.ef.family.self') }));

    await tap($t('coach.seg.keep'));
    expect(Store.s.profile.ef.family).toBe('kids');

    const openOffers = () => Store.s.threads.overview.messages.filter(m => m.chips?.[0]?.act === 'seg_assume' && m.chipsDone == null);
    toggle('family');   // both picked: the guides together assume what the user said, so nothing is offered
    await flush();
    expect(openOffers()).toHaveLength(0);
    toggle('family');   // back to starting out: offered again, once, still nothing written
    await flush();
    expect(openOffers()).toHaveLength(1);
    toggle('starter'); toggle('starter');   // off closes the offer, on makes it again: never two open at once
    await flush();
    expect(openOffers()).toHaveLength(1);
    expect(Store.s.profile.ef.family).toBe('kids');
    await tap($t('coach.seg.yes'));
    expect(Store.s.profile.ef.family).toBe('self');
  }, 30_000);

  it('the right panel shows the guide’s areas, names the guide, and opens the rest in one click', () => {
    setup(s => { s.onboarded = true; s.profile.ef.months = 3; setSegments(s, ['family']); });
    const name = (k: string) => DATA.CATEGORIES.find(c => c.key === k).name;
    let html = Panel.render(Store.s);
    expect(html).toContain(`data-kind="cat-edu"`);
    expect(html).toContain(`data-kind="cat-protect"`);
    expect(html).not.toContain(`data-kind="cat-estate"`);
    expect(html).toContain($t('panel.guide.label', { guide: $t('coach.seg.name.family') }));
    expect(html).toContain($t('card.six.more', { n: 4 }));
    UI.allAreas = true;
    html = Panel.render(Store.s);
    for (const k of AREAS) expect(html).toContain(name(k));
  });
});
