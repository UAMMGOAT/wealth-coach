/* TRUST-01 (#21): the user can see what an option is based on and explain a trade-off: the numbers it uses (each
 * opens its calculation), what it keeps or breaks (with where rules came from), how it compares with the
 * recommendation, why the recommendation is what it is, and what the calculation leaves out. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { Engine } from '../src/legacy/engine';
import { explainCalc } from '../src/legacy/calc-explain';
import { basisOf } from '../src/legacy/basis';
import { rememberRule } from '../src/legacy/memory';
import { setCoach } from '../src/legacy/coach-profile';
import { handlers } from '../src/agent/tools';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const B = (k: string, p?: Record<string, unknown>) => $t(`basis.${k}`, p);

describe('what an option is based on', () => {
  it('every number it uses opens a calculation that gives the same value', () => {
    const s = confirmedFamily(), b = basisOf(s, 'D');
    expect(b.facts.map(f => f.value)).toEqual([1500, 700, 0, 11100, 1800, 2400, 600]);
    for (const f of b.facts) expect(explainCalc(s, f.ref), f.label).toMatchObject({ status: 'ok', value: f.value });
  });

  it('the recommended option (D) keeps everything; the reasons say it is the smallest trade-off', () => {
    const b = basisOf(confirmedFamily(), 'D');
    expect(b.recommended).toBe(true);
    expect(b.checks.every(c => c.ok)).toBe(true);
    expect(b.tradeoff).toEqual([]);
    expect(b.ranking).toEqual([Engine.scenarios(confirmedFamily()).rec.why, B('rank.leastCost')]);
  });

  it('explains a trade-off against the recommendation: C, B and A compared with D', () => {
    const s = confirmedFamily(), name = (id: string) => s.purchases.find(p => p.id === id).name;
    expect(basisOf(s, 'C').tradeoff).toEqual([
      B('trade.cheaper', { name: name('laptop'), a: '$1,800', b: '$1,200' }),
      B('trade.ef', { a: '$600', b: '$0' }),
      B('trade.efDone', { a: Engine.doneText('2027-10'), b: Engine.doneText('2027-09') }),
    ]);
    expect(basisOf(s, 'B').tradeoff).toContain(B('trade.later', { name: name('robot'), a: U.monthLabel('2027-04'), b: U.monthLabel('2027-05') }));
    const a = basisOf(s, 'A');
    expect(a.tradeoff[0]).toBe(B('trade.short', { amt: '$600', month: U.monthLabel('2027-04') }));
    expect(a.checks[0]).toMatchObject({ ok: false });
  });

  it('shows the user’s rule and preference, with where they came from', () => {
    const s = confirmedFamily();
    rememberRule(s, 'no-ef-cut', { thread: 'emergency' }, '2026-11-03T18:00:00.000Z');
    const d = basisOf(s, 'D');
    expect(d.checks.at(-1)).toEqual({ label: B('check.rule', { rule: $t('memory.rule.no-ef-cut') }), ok: false, source: B('source', { topic: 'Emergency fund', date: U.fmtDate('2026-11-03T18:00:00.000Z') }) });
    expect(d.ranking).toContain(B('rank.excluded', { id: 'D', rule: $t('memory.rule.no-ef-cut') }));
    setCoach(s, { tradeoff: 'postpone' });
    const b = basisOf(s, 'B');
    expect(b.recommended).toBe(true);
    expect(b.ranking).toEqual(expect.arrayContaining([B('rank.pref', { pref: $t('coach.prefs.tradeoff.postpone') }), B('rank.instead', { id: 'C' })]));
    expect(b.checks.at(-1)).toMatchObject({ ok: true, source: B('sourcePrefs') });
  });

  it('with nothing recommended (#92) every option still has a basis, and none is compared with a recommendation', () => {
    const s = confirmedFamily();
    s.profile.income.forEach(x => { x.amount = 0; });
    const sc = Engine.scenarios(s);
    expect(sc.rec.id).toBeNull();
    expect(sc.list.length).toBeGreaterThan(1);
    for (const { id } of sc.list) {
      const b = basisOf(s, id);
      expect(b.recommended).toBe(false);
      expect(b.tradeoff).toEqual([]);
      expect(b.ranking).not.toContain(B('rank.leastCost'));
    }
    expect(basisOf(s, 'B').checks.find(c => c.label === B('check.dated'))).toMatchObject({ ok: false });
    const r = handlers.compare_purchase_options({}, { state: s, assume: null }).result as { recommended: { ranking_reasons: string[] } };
    expect(r.recommended.ranking_reasons[0]).toBe(Engine.scenarios(s).rec.why);
  });

  it('a purchase that never gets a date is its own check and trade-off, not a $0 shortfall (#92)', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').price = 60_000;
    const sc = Engine.scenarios(s), b = basisOf(s, 'B');
    expect(sc.rec.id).not.toBe('B');
    expect(b.checks.find(c => c.label === B('check.dated'))).toMatchObject({ ok: false });
    expect(b.checks[0]).toMatchObject({ ok: !(sc.list.find(x => x.id === 'B').short > 0) });
    expect(b.tradeoff).toContain(B('trade.never', { names: s.purchases.find(p => p.id === 'laptop').name }));
    expect(b.tradeoff.join(' ')).not.toContain('$0 short');
  });

  it('the AI coach gets the same: what each option keeps, how it compares, and why the recommendation', () => {
    const r = handlers.compare_purchase_options({}, { state: confirmedFamily(), assume: null }).result as { options: { option: string; constraint_results: unknown[]; compared_with_recommended: string[] }[]; recommended: { ranking_reasons: string[] } };
    expect(r.options.find(o => o.option === 'C').compared_with_recommended).toEqual(basisOf(confirmedFamily(), 'C').tradeoff);
    expect(r.options.find(o => o.option === 'A').constraint_results[0]).toMatchObject({ kept: false });
    expect(r.recommended.ranking_reasons).toEqual(basisOf(confirmedFamily(), 'D').ranking);
  });
});

describe('in the app', () => {
  it('“Why?” on an option posts its basis card; its amounts open their calculation', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    vi.spyOn(App, 'showTab').mockImplementation(() => {});
    Store.init();
    const s = confirmedFamily();
    s.onboarded = true;
    Store.set(st => { Object.assign(st, s); });
    Coach.open('purchase');
    await Coach.post('purchase', []);
    Coach.act('purchase', 'compare');
    await Coach.post('purchase', []);
    const sc = Store.s.threads.purchase.messages.find(m => m.card?.type === 'scenarios');
    expect(Cards.render(sc.card, Store.s.threads.purchase, sc)).toContain('data-op="basis" data-arg="C"');
    Coach.cardOp({ dataset: { t: 'purchase', m: sc.id, op: 'basis', arg: 'C' } });
    await Coach.post('purchase', []);
    const card = Store.s.threads.purchase.messages.find(m => m.card?.type === 'basis');
    expect(card.card).toMatchObject({ sc: 'C' });
    const html = Cards.render(card.card, Store.s.threads.purchase, card);
    expect(html).toContain($t('card.basis.title', { id: 'C' }));
    expect(html).toContain('data-action="calc"');
    expect(html).toContain(U.esc(B('trade.cheaper', { name: 'New laptop', a: '$1,800', b: '$1,200' })));
  }, 60_000);
});
