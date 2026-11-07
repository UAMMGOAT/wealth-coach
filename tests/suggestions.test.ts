import { afterEach, describe, expect, it, vi } from 'vitest';
import { suggestions } from '../src/legacy/suggestions';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { Coach } from '../src/legacy/coach';
import { App, UI } from '../src/legacy/app';
import { Store } from '../src/legacy/store';
import { U } from '../src/legacy/util';
import { $t } from '../src/legacy/i18n';
import { setSegments } from '../src/legacy/segments';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); UI.profileEdit = false; });

function state(kind = 'overview') {
  const s = confirmedFamily();
  s.onboarded = true;
  s.threads[kind] ??= DATA.newThread(kind);
  s.threadOrder = [...new Set([...s.threadOrder, kind])];
  s.active = kind;
  return s;
}
function confirm(s: State) {
  const d = Engine.scenarios(s).list.find(x => x.id === 'D');
  s.plan = { scenario: d.id, name: d.name, mode: d.mode, prices: d.prices,
    efCut: d.efCut, sched: d.sched, confirmedAt: DATA.NOW.toISOString() };
}
function dueTask(s: State) {
  s.tasks.push({ id: 'due', title: 'Check the budget', due: '2000-01-01T10:00:00Z',
    status: 'todo', kind: 'task', repeat: 'none', thread: 'overview', group: null,
    link: null, history: [], notified: false, created: DATA.NOW.toISOString() });
}
const ids = (s: State) => suggestions(s).map(x => x.id);

describe('state-based suggestions', () => {
  it('changes after confirmation and detects a stale plan even before its saved marker updates', () => {
    const s = state('purchase');
    expect(ids(s)).toContain('compare');
    confirm(s);
    expect(ids(s)).toEqual(['reminders', 'review', 'overview']);
    s.purchases.find(p => p.id === 'laptop').price = 100_000;
    expect(ids(s)[0]).toBe('recheck');
    expect(s.plan.stale).toBeUndefined();
  });

  it('prioritizes the appropriate missing-data editor without calculating a plan', () => {
    const s = state('purchase');
    s.purchases[0].price = null;
    expect(ids(s)).toEqual(['purchases']);
    s.profile.income[0].amount = null;
    expect(ids(s)).toEqual(['profile']);
  });

  it('finishes opening questions before suggesting missing-data edits', () => {
    const s = state();
    s.onboarded = false;
    s.profile.income[0].amount = null;
    expect(ids(s)).toEqual([]);
    s.onboarded = true;
    expect(ids(s)).toEqual(['profile']);
    s.onboarded = false;
    s.profile.income[0].amount = 3300;
    s.purchases[0].price = null;
    expect(ids(s)).toEqual([]);
    s.onboarded = true;
    expect(ids(s)).toEqual(['purchases']);
  });

  it('reuses unchanged plan health and invalidates it when facts, names or the saved schedule change', () => {
    const s = state('purchase'); confirm(s);
    const replan = vi.spyOn(Engine, 'replan');
    ids(s); ids(s);
    expect(replan).toHaveBeenCalledTimes(1);
    s.profile.income[0].amount -= 300;
    expect(ids(s)[0]).toBe('recheck');
    expect(replan).toHaveBeenCalledTimes(2);
    s.purchases[0].name = 'Replacement laptop'; ids(s);
    expect(replan).toHaveBeenCalledTimes(3);
    s.plan.sched.laptop = 20; ids(s);
    expect(replan).toHaveBeenCalledTimes(4);
  });

  it('uses actual due times and excludes completed, cancelled and future tasks', () => {
    const s = state();
    dueTask(s);
    const due = s.tasks[0];
    expect(suggestions(s, new Date('1999-01-01')).some(x => x.task)).toBe(false);
    expect(suggestions(s, new Date('2001-01-01'))[0].task).toBe('due');
    for (const status of ['done', 'cancelled']) {
      due.status = status;
      expect(suggestions(s).some(x => x.task)).toBe(false);
    }
  });

  it('orders entry points by the selected guides without changing financial facts', () => {
    const s = state();
    setSegments(s, ['starter']);
    expect(ids(s).slice(0, 2)).toEqual(['emergency', 'tax']);
    setSegments(s, ['family']);
    expect(ids(s)[0]).toBe('compare');
    setSegments(s, ['starter', 'family']);
    const before = JSON.stringify(s);
    expect(ids(s)).toEqual(['emergency', 'tax', 'compare']);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('does not interrupt onboarding, typing or offer purchases that no longer exist', () => {
    const s = state();
    s.onboarded = false;
    expect(ids(s)).toEqual([]);
    s.onboarded = true;
    s.threads.overview.typing = true;
    expect(ids(s)).toEqual([]);
    s.threads.overview.typing = false;
    s.purchases.forEach(p => { p.status = 'dropped'; });
    expect(ids(s)).not.toContain('compare');
    expect(suggestions(s).some(x => /1800|laptop/i.test(x.label))).toBe(false);
  });
});

function setup(s: State) {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(U, 'wait').mockResolvedValue(undefined);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  vi.spyOn(App, 'points').mockReturnValue(true);
  Store.init();
  Store.set(st => { Object.assign(st, s); });
}
const flush = () => Promise.all(Store.s.threadOrder.map(id => Coach.post(id, [])));
const messages = () => Object.values(Store.s.threads).flatMap(t => t.messages);
const responseCards: Record<string, string> = {
  compare: 'scenarios', recheck: 'scenarios', editPurchases: 'purchases', purchases: 'purchases',
  reminders: 'reminders', review: 'review', emergency: 'gap', fund: 'gap', documents: 'tax', areas: 'six',
};

describe('clicking suggestions through the coach', () => {
  const cases: [string, (s: State) => void][] = [
    ['overview', () => {}], ['purchase', () => {}], ['emergency', () => {}],
    ['review', () => {}], ['tax', () => {}], ['cat-retire', () => {}],
    ['purchase', confirm], ['purchase', s => { confirm(s); s.purchases[0].price = 100_000; }],
    ['overview', dueTask], ['purchase', s => { s.purchases[0].price = null; }],
    ['overview', s => { s.profile.income[0].amount = null; }],
    ['tax', s => { s.tax.yearOk = true; }], ['review', s => { s.review.done = true; }],
    ['overview', s => { setSegments(s, ['starter']); }],
  ];
  for (const [index, [kind, edit]] of cases.entries()) {
    const initial = state(kind); edit(initial);
    for (const suggestion of suggestions(initial)) {
      it(`responds to ${suggestion.id} in ${kind} (state ${index}) without saving financial changes`, async () => {
        const s = state(kind); edit(s); setup(s);
        const facts = () => JSON.stringify({ profile: Store.s.profile, plan: Store.s.plan, purchases: Store.s.purchases, tasks: Store.s.tasks });
        const before = facts();
        App.handleAction({ dataset: { action: 'suggest', id: suggestion.id } });
        await flush();
        const replies = messages().filter(m => m.role === 'coach');
        expect(replies.length).toBeGreaterThan(0);
        expect(replies.some(m => m.text === $t('coach.unknown', { coach: DATA.COACH }))).toBe(false);
        const card = responseCards[suggestion.id];
        if (card) expect(replies.some(m => m.card?.type === card)).toBe(true);
        else if (suggestion.task) expect(replies.some(m => m.chips?.some(c => c.act === 'task_now' && c.arg === 'due'))).toBe(true);
        else if (suggestion.id === 'profile') expect(UI.profileEdit).toBe(true);
        else if (suggestion.id === 'tax') expect(replies.some(m => m.chips?.some(c => c.act === 'year_ok'))).toBe(true);
        else if (suggestion.id === 'faster') expect(replies.some(m => m.chips?.some(c => c.act === 'more'))).toBe(true);
        else if (suggestion.id === 'overview') expect(replies.some(m => m.chips?.length)).toBe(true);
        expect(facts()).toBe(before);
      });
    }
  }

  it('renders explicit suggestion IDs and dispatches the same ID through domain actions', async () => {
    setup(state());
    const nodes = new Map<string, object>();
    vi.stubGlobal('document', { getElementById: (id: string) => {
      if (!nodes.has(id)) nodes.set(id, { id, dataset: {}, scrollHeight: 0, scrollTop: 0, clientHeight: 500 });
      return nodes.get(id);
    } });
    const morph = vi.spyOn(U, 'morph').mockImplementation(() => {});
    Coach.render(Store.s);
    const html = morph.mock.calls.find(([node]) => node === nodes.get('suggest'))[1] as string;
    expect(html).toContain('data-action="suggest" data-id="compare"');
    expect(html).not.toContain('data-text=');
    const result = App.handleAction({ dataset: { action: 'suggest', id: 'compare' } });
    expect(result.status).toBe('accepted');
    await flush();
    expect(messages().some(m => m.card?.type === 'scenarios')).toBe(true);
  });

  it('ignores a task suggestion removed since rendering', async () => {
    const s = state(); dueTask(s); setup(s);
    Store.set(s => { s.tasks[0].status = 'done'; });
    App.handleAction({ dataset: { action: 'suggest', id: 'task:due' } });
    await flush();
    expect(messages()).toEqual([]);
  });
});
