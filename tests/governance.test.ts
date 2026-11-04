/* GOV-01 (#22): every tool and action has a level; a confirmation card says what will change and what won't;
 * moving money, filing taxes and trading only appear as steps the user does. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Cards } from '../src/legacy/cards';
import { Panel } from '../src/legacy/panel';
import { App } from '../src/legacy/app';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { ACTIONS, cardAction } from '../src/legacy/governance';
import { purchasePlanTasks } from '../src/legacy/plan-tasks';
import { TOOLS, TOOL_NAMES } from '../shared/tools';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('levels', () => {
  it('every model tool only reads or posts a card; none of them moves money, files or trades', () => {
    for (const n of TOOL_NAMES) {
      expect(['auto', 'propose'], n).toContain(TOOLS[n].level);
      expect(n).not.toMatch(/transfer|pay|file_tax|submit|trade|buy|sell/);
    }
  });
  it('every action has a level; money, taxes and trades are the user’s own', () => {
    expect(Object.values(ACTIONS).every(l => ['auto', 'confirm', 'user_only'].includes(l))).toBe(true);
    expect(Object.entries(ACTIONS).filter(([, l]) => l === 'user_only').map(([a]) => a)).toEqual(['transfer-money', 'file-taxes', 'trade']);
    expect([cardAction({ type: 'confirm', what: 'purchase' }), cardAction({ type: 'confirm', what: 'ef' }), cardAction({ type: 'adjust' })].map(a => ACTIONS[a])).toEqual(['confirm', 'confirm', 'confirm']);
  });
});

describe('confirmation cards say what changes and what doesn’t', () => {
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
  const render = (card: Record<string, unknown>) => Cards.render(card, { id: 'purchase', ctx: {} }, { id: 'm1', card });
  const G = () => $t('gov');

  it('confirming a plan: the plan, the steps, the emergency fund saving and the record; not money, balances, education or income', () => {
    setup();
    const card = { type: 'confirm', what: 'purchase', sc: 'D', remindAt: '2026-12-20T09:00:00Z' };
    const html = render(card), x = Engine.scenarios(Store.s).list.find(v => v.id === 'D');
    expect(html).toContain(G().level.confirm);
    expect(html).toContain(G().will);
    expect(html).toContain($t('gov.plan.tasks', { n: purchasePlanTasks(Store.s, x, card.remindAt).length }));
    expect(html).toContain($t('gov.plan.ef', { n: 6 }));
    for (const k of ['money', 'balances', 'profile']) expect(html).toContain(G().wont_[k]);
    expect(render({ ...card, done: 'confirmed' })).not.toContain(G().will);
  });

  it('the emergency fund and suggested-change cards say it too', () => {
    setup();
    expect(render({ type: 'confirm', what: 'ef', remindAt: '2026-12-01T09:00:00Z' })).toContain(G().ef.others);
    const adjust = render({ type: 'adjust', title: 'Save more', changes: [{ op: 'alloc', key: 'ef', to: 600, from: 500, label: 'Emergency fund' }], impact: [], group: 'ai' });
    expect(adjust).toContain($t('gov.adjust.values', { n: 1 }));
    expect(adjust).toContain(G().wont_.money);
  });

  it('the transfer into the purchase fund is a step the user does, marked in the preview and the task list', () => {
    setup();
    const x = Engine.scenarios(Store.s).list.find(v => v.id === 'D');
    const tasks = purchasePlanTasks(Store.s, x, '2026-12-20T09:00:00Z');
    expect(tasks.filter(k => k.level === 'user_only').map(k => k.title)).toEqual([tasks[0].title]);
    expect(render({ type: 'confirm', what: 'purchase', sc: 'D', remindAt: '2026-12-20T09:00:00Z' })).toContain(G().task);
    tasks.forEach(k => App.addTask(k));
    expect(Store.s.tasks[0].level).toBe('user_only');
    expect(Panel.render(Store.s)).toContain(`<span class="tag tag-you">${G().task}</span>`);
  });
});
