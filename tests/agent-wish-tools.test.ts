/* #84: the AI coach can add, remove and edit purchase wishes and set the long-term goals. Like every other change it
 * only posts a card (GOV-01): nothing is written until the user confirms, and a confirmed plan that no longer holds is
 * flagged in the preview and marked out of date afterwards (REVIEW-01).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { U } from '../src/legacy/util';
import { $t } from '../src/legacy/i18n';
import type { State, Task } from '../src/legacy/types';
import { parseToolInput, type ToolName } from '../shared/tools';
import { ToolError, runTool } from '../src/agent/tools';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function freeze<T>(x: T): T {
  if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); }
  return x;
}
const run = (name: ToolName, input: unknown, s: State = confirmedFamily()) => {
  const p = parseToolInput(name, input);
  if ('error' in p) throw new Error(p.error);
  return runTool(name, p.input, { state: s, assume: null });
};
const propose = (changes: unknown[], s?: State) => run('propose_change', { title: 'Change wishes', changes }, s);
type Card = { type: string; group: string; changes: { op: string; label: string; from: unknown; to: unknown; fromText?: string; toText?: string; item?: { id: string; name: string; price: number; wantBy: string; flexible: boolean; monthly: number } }[]; impact: string[] };
const cardOf = (o: ReturnType<typeof run>) => o.cards[0] as unknown as Card;

function withPlan(s: State = confirmedFamily()) {
  const d = Engine.scenarios(s).list.find(x => x.id === 'D');
  s.plan = { scenario: d.id, name: d.name, mode: d.mode, prices: d.prices, efCut: d.efCut, sched: d.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  return s;
}
function robotTask(): Task {
  return { id: 'buy-robot', title: 'Buy the robot', due: '2027-04-10T10:00:00Z', status: 'todo', kind: 'task', repeat: 'none', thread: 'purchase',
    group: 'purchase-plan', link: { purchase: 'robot' }, history: [], notified: false, created: DATA.NOW.toISOString() };
}

describe('the tool input', () => {
  it('each new change says what it needs', () => {
    const bad = (c: object) => parseToolInput('propose_change', { title: 'x', changes: [c] });
    const noName = bad({ field: 'add_purchase', amount: 500 });
    expect(noName.ok).toBe(false);
    expect('error' in noName && noName.error).toMatch(/name/);
    expect('error' in bad({ field: 'add_purchase', name: 'Bike' })).toBe(true);
    expect('error' in bad({ field: 'remove_purchase' })).toBe(true);
    expect('error' in bad({ field: 'purchase_flexible', purchase_id: 'trip' })).toBe(true);
    expect('error' in bad({ field: 'retirement_age' })).toBe(true);
    expect('error' in bad({ field: 'retirement_age', age: 120 })).toBe(true);
  });

  it('nothing is written, even on a frozen state', () => {
    const s = freeze(confirmedFamily()), before = JSON.stringify(s);
    const changes = [
      { field: 'add_purchase', name: 'bike', amount: 500, month: '2027-06' },
      { field: 'remove_purchase', purchase_id: 'robot' },
      { field: 'purchase_name', purchase_id: 'trip', name: 'Family trip to Banff' },
      { field: 'purchase_flexible', purchase_id: 'trip', flexible: true },
      { field: 'retirement_age', age: 62 },
    ];
    expect(() => run('preview_change', { changes }, s)).not.toThrow();
    expect(() => propose(changes, s)).not.toThrow();
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('the card', () => {
  it('add_purchase shows the new wish, when it would fit, and nothing is saved', () => {
    const s = confirmedFamily();
    const o = propose([{ field: 'add_purchase', name: 'bike', amount: 500, month: '2027-06', monthly_cost: 20 }], s);
    const c = cardOf(o);
    expect(c).toMatchObject({ type: 'adjust', group: 'ai' });
    expect(c.changes[0]).toMatchObject({ op: 'wish-add', fromText: $t('wish.notOnList') });
    expect(c.changes[0].item).toMatchObject({ name: 'Bike', price: 500, wantBy: '2027-06', flexible: false, monthly: 20 });
    expect(c.changes[0].toText).toContain('$500');
    expect(c.impact.join('\n')).toMatch(/Bike: with today’s numbers it (fits|doesn’t fit)/);
    expect(o.result).toMatchObject({ saved: false });
    expect(s.purchases.some(p => p.name === 'Bike')).toBe(false);
  });

  it('add_purchase without a month is flexible; a name already on the list is refused', () => {
    expect(cardOf(propose([{ field: 'add_purchase', name: 'Bike', amount: 500 }])).changes[0].item).toMatchObject({ flexible: true });
    const laptop = confirmedFamily().purchases.find(p => p.id === 'laptop');
    expect(() => propose([{ field: 'add_purchase', name: laptop.name.toUpperCase(), amount: 900 }])).toThrow(ToolError);
    expect(() => propose([{ field: 'add_purchase', name: laptop.name, amount: 900 }])).toThrow(/purchase_id "laptop"/);
    expect(() => propose([{ field: 'add_purchase', name: 'Bike', amount: 500, month: '2020-01' }])).toThrow(/Plans start/);
  });

  it('removing a purchase in a confirmed plan says the plan stays as it is; adding one it can’t fit says it needs review', () => {
    const s = withPlan();
    const drop = cardOf(propose([{ field: 'remove_purchase', purchase_id: 'robot' }], s));
    expect(drop.changes[0]).toMatchObject({ op: 'wish-drop', fromText: $t('agent.change.onList'), toText: $t('agent.change.removed') });
    expect(drop.impact.join('\n')).not.toContain('would need review');
    const add = cardOf(propose([{ field: 'add_purchase', name: 'Boat', amount: 60_000, month: '2026-12' }], s));
    expect(add.impact.join('\n')).toContain('Your confirmed option D would need review');
  });

  it('goals: education target and retirement age, with their impact; ages that are already past are refused', () => {
    const s = confirmedFamily();
    const edu = cardOf(propose([{ field: 'education_target', amount: 40_000 }], s));
    expect(edu.changes[0]).toMatchObject({ op: 'goal', to: 40_000 });
    expect(edu.impact.some(l => l.startsWith('Education goal $40,000'))).toBe(true);
    expect(cardOf(propose([{ field: 'education_target', amount: 0 }], s)).changes[0]).toMatchObject({ op: 'goal', to: null });
    const ret = cardOf(propose([{ field: 'retirement_age', age: 62 }], s));
    expect(ret.changes[0]).toMatchObject({ op: 'goal', to: 62, toText: '62' });
    expect(ret.impact.some(l => l.startsWith('Retiring at 62'))).toBe(true);
    expect(() => propose([{ field: 'retirement_age', age: s.user.age }], s)).toThrow(/later than/);
    const noKid = confirmedFamily(); noKid.profile.kidAge = null;
    expect(() => propose([{ field: 'education_target', amount: 40_000 }], noKid)).toThrow(/no child/);
  });

  it('name and flexible date show before and after in words', () => {
    const c = cardOf(propose([{ field: 'purchase_name', purchase_id: 'trip', name: 'family trip to Banff' }, { field: 'purchase_flexible', purchase_id: 'trip', flexible: true }]));
    expect(c.changes[0]).toMatchObject({ op: 'purchase', to: 'Family trip to Banff' });
    expect(c.changes[1]).toMatchObject({ op: 'purchase', to: true, toText: $t('agent.change.flexibleYes') });
  });
});

describe('confirming the card in the app', () => {
  function setup(s: State) {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(U, 'wait').mockResolvedValue(undefined);
    vi.spyOn(App, 'points').mockReturnValue(true);
    vi.spyOn(App, 'showTab').mockImplementation(() => {});
    Store.init();
    s.onboarded = true;
    s.threads.purchase ??= DATA.newThread('purchase');
    if (!s.threadOrder.includes('purchase')) s.threadOrder.push('purchase');
    Store.set(st => { Object.assign(st, s); });
    Coach.resnap();
  }
  async function confirm(changes: unknown[]) {
    const card = cardOf(propose(changes, Store.s));
    await Coach.post('purchase', { card });
    const m = Store.s.threads.purchase.messages.at(-1);
    Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: 'adjust-ok' } });
    await Coach.post('purchase', []);
  }

  it('an added wish is on the list and in the next comparison', async () => {
    setup(confirmedFamily());
    await confirm([{ field: 'add_purchase', name: 'Bike', amount: 500, month: '2027-06' }]);
    const bike = Store.s.purchases.find(p => p.name === 'Bike');
    expect(bike).toMatchObject({ status: 'intent', price: 500, wantBy: '2027-06' });
    expect(Store.s.priority).toContain(bike.id);
    expect(Engine.scenarios(Store.s).list[0].items.some(i => i.id === bike.id)).toBe(true);
  }, 60_000);

  it('a removed wish is dropped, leaves the plan, and its open tasks are closed', async () => {
    const s = withPlan();
    s.tasks.push(robotTask());
    setup(s);
    await confirm([{ field: 'remove_purchase', purchase_id: 'robot' }]);
    expect(Store.s.purchases.find(p => p.id === 'robot').status).toBe('dropped');
    expect(Store.s.plan.sched).not.toHaveProperty('robot');
    expect(Store.s.tasks.find(k => k.id === 'buy-robot')).toMatchObject({ status: 'cancelled' });
    expect(Store.s.plan.stale).toBeFalsy();
  }, 60_000);

  it('goals are saved only after the click', async () => {
    setup(confirmedFamily());
    const before = Store.s.cats.retire?.age ?? null;
    const card = cardOf(propose([{ field: 'retirement_age', age: 62 }], Store.s));
    await Coach.post('purchase', { card });
    expect(Store.s.cats.retire?.age ?? null).toBe(before);
    const m = Store.s.threads.purchase.messages.at(-1);
    Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: 'adjust-ok' } });
    await Coach.post('purchase', []);
    expect(Store.s.cats.retire.age).toBe(62);
  }, 60_000);
});
