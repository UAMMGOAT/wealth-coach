/* #92: an option that leaves purchases without a buying date is not doable, can't be recommended and can't be saved */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { runTool, ToolError } from '../src/agent/tools';
import type { State } from '../src/legacy/types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function noIncome() {
  const s = confirmedFamily();
  s.profile.income.forEach(x => { x.amount = 0; });
  return s;
}
function setup(s: State) {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  Store.init();
  s.onboarded = true;
  s.threads.purchase = DATA.newThread('purchase');
  s.threadOrder.push('purchase');
  Store.set(st => Object.assign(st, s));
}
const msgs = () => Store.s.threads.purchase.messages;

describe('feasibility counts purchases that never get a date', () => {
  it('with no income, no option is doable and none is recommended', () => {
    const sc = Engine.scenarios(noIncome());
    const B = sc.list.find(x => x.id === 'B');
    expect(B.items.every(i => i.month === null)).toBe(true);
    expect(B.feasible).toBe(false);
    expect(B.risk).toBe('infeasible');
    expect(sc.list.some(x => x.feasible)).toBe(false);
    expect(sc.rec).toMatchObject({ id: null, alt: null });
  });

  it('one purchase out of reach makes the option not doable, and it says which one', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').price = 200000;
    delete s.purchases.find(p => p.id === 'robot').cheaper;
    const sc = Engine.scenarios(s);
    for (const x of sc.list) {
      if (x.never.length) {
        expect(x.feasible).toBe(false);
        expect(x.never.map(i => i.id)).toEqual(['robot']);
      }
    }
    const rec = sc.rec.id && sc.list.find(x => x.id === sc.rec.id);
    if (rec) expect(rec.never).toEqual([]);
  });

  it('the demo family keeps the same results', () => {
    const sc = Engine.scenarios(confirmedFamily());
    expect(sc.list.map(x => [x.id, x.feasible])).toEqual([['A', false], ['B', true], ['C', true], ['D', true]]);
    expect(sc.list.every(x => x.never.length === 0)).toBe(true);
  });
});

describe('an option that is not doable cannot be saved', () => {
  it('confirming B with no income is refused, says which purchases have no date, and saves nothing', async () => {
    setup(noIncome());
    await Coach.post('purchase', { card: { type: 'confirm', what: 'purchase', sc: 'B', remindAt: '2026-12-01T20:00:00Z' } });
    const m = msgs().at(-1);
    Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: 'confirm' } });
    await Coach.post('purchase', []);
    expect(Store.s.plan).toBeFalsy();
    expect(Store.s.purchases.every(p => p.status !== 'planned')).toBe(true);
    expect(Store.s.tasks.filter(t => t.link?.purchase)).toHaveLength(0);
    expect(msgs().at(-1).text).toContain('can’t be paid for within the plan’s 3 years');
  });

  it('the recommendation message offers no option to pick when none works', async () => {
    setup(noIncome());
    Coach.act('purchase', 'compare');
    await Coach.post('purchase', []);
    const last = msgs().at(-1);
    expect(last.text).toContain('None of these options works');
    expect(last.text).not.toContain('Option B');
    expect(last.chips.some(c => c.act === 'choose')).toBe(false);
    expect(last.chips.some(c => c.act === 'edit_budget')).toBe(true);
  });

  it('the AI tool refuses the option and explains why', () => {
    const s = noIncome();
    expect(() => runTool('choose_option', { option: 'B' }, { state: s, assume: null })).toThrow(ToolError);
    expect(() => runTool('choose_option', { option: 'B' }, { state: s, assume: null })).toThrow(/can’t be paid for within 36 months.*none/);
  });

  it('an AI change that leaves no option doable says so on the card, with no placeholder', () => {
    const s = confirmedFamily();
    const laptop = s.purchases.find(p => p.id === 'laptop')!;
    delete laptop.cheaper;
    const r = runTool('propose_change', { title: 'Laptop at 1,000,000', changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1_000_000 }] }, { state: s, assume: null });
    const impact = (r.result as { impact: string[] }).impact;
    expect(impact).toContain('Recommended option: D → none (nothing fits)');
    expect(impact.join('\n')).not.toContain('{b}');
  });
});
