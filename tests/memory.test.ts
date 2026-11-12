/* MEM-01 (#39): a rule confirmed in one topic is read by every other topic, with where it came from.
 * Only a confirmation click writes it; it never holds amounts, so chat can't overwrite the facts. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { calcRef } from '../src/legacy/calc-ref';
import { restoreState } from '../src/legacy/state-restore';
import { activeRules, rememberRule, retireRule, ruleExcluding } from '../src/legacy/memory';
import { ToolError, handlers } from '../src/agent/tools';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const NOW = '2026-11-03T18:00:00.000Z';
const withRule = (s: State = confirmedFamily()) => { rememberRule(s, 'no-ef-cut', { thread: 'emergency', message: 'm1' }, NOW); return s; };

describe('the memory store', () => {
  it('a confirmed rule records where it came from; confirming it again adds nothing', () => {
    const s = withRule();
    rememberRule(s, 'no-ef-cut', { thread: 'purchase' }, NOW);
    expect(s.memories).toEqual([{ id: 'mem-no-ef-cut-1', type: 'rule', key: 'no-ef-cut', scope: 'personal', ownerId: s.memoryOwnerId, status: 'confirmed',
      source: { thread: 'emergency', message: 'm1' }, confirmedAt: NOW, updatedAt: NOW, supersedesId: null, version: 1 }]);
  });

  it('stopping a rule keeps it in the history; turning it on again is a new version that supersedes it', () => {
    const s = withRule();
    expect(retireRule(s, 'no-ef-cut', NOW)).toBe(true);
    expect(activeRules(s)).toEqual([]);
    rememberRule(s, 'no-ef-cut', { thread: 'purchase' }, NOW);
    expect(s.memories.map(m => [m.id, m.status, m.supersedesId])).toEqual([['mem-no-ef-cut-1', 'superseded', null], ['mem-no-ef-cut-2', 'confirmed', 'mem-no-ef-cut-1']]);
  });

  it('remembering never touches the profile, and holds no amounts', () => {
    const s = confirmedFamily(), before = JSON.stringify(s.profile);
    withRule(s);
    expect(JSON.stringify(s.profile)).toBe(before);
    expect(JSON.stringify(s.memories)).not.toMatch(/"(amount|value|price|monthly|to)"/);
  });

  it('comes back after a reload; older saves load with no memories', () => {
    const s = withRule();
    expect(activeRules(restoreState(JSON.stringify(s)).state).map(m => m.key)).toEqual(['no-ef-cut']);
    const old = DATA.initialState();
    delete old.memories;
    expect(restoreState(JSON.stringify(old)).state.memories).toEqual([]);
  });
});

describe('comparisons follow the rule', () => {
  it('without rules D is recommended; with “don’t cut the emergency fund” D is left out and C is recommended', () => {
    expect(Engine.scenarios(confirmedFamily()).rec.id).toBe('D');
    const s = withRule(), sc = Engine.scenarios(s);
    expect(sc.list.find(x => x.id === 'D').excludedBy).toEqual({ key: 'no-ef-cut', id: 'mem-no-ef-cut-1', thread: 'emergency', confirmedAt: NOW });
    expect(sc.list.filter(x => x.id !== 'D').every(x => !x.excludedBy)).toBe(true);
    expect(sc.rec).toMatchObject({ id: 'C', alt: 'B' });
    expect(ruleExcluding(s, 'D')?.key).toBe('no-ef-cut');
  });

  it('turning a rule on or off makes open cards stale; with no rules, fingerprints are what they were', () => {
    const a = confirmedFamily(), b = withRule();
    expect(calcRef('sc.D.short', b)).not.toBe(calcRef('sc.D.short', a));
    const c = confirmedFamily();
    c.memories = undefined;
    expect(calcRef('sc.D.short', c)).toBe(calcRef('sc.D.short', a));
  });
});

describe('the AI coach sees the rules too', () => {
  const ctx = (s: State) => ({ state: s, assume: null });
  it('the snapshot lists the rule and its topic; D is marked and can’t be chosen', () => {
    const s = withRule();
    const snap = handlers.get_financial_snapshot({}, ctx(s)).result as { your_rules: unknown[] };
    expect(snap.your_rules).toEqual([{ rule: $t('memory.rule.no-ef-cut'), from_topic: DATA.KINDS.emergency.title, confirmed_on: '2026-11-03' }]);
    const cmp = handlers.compare_purchase_options({}, ctx(s)).result as { options: { option: string; excluded_by_rule: unknown }[]; recommended: { option: string } };
    expect(cmp.options.find(o => o.option === 'D').excluded_by_rule).toMatchObject({ from_topic: DATA.KINDS.emergency.title });
    expect(cmp.recommended.option).toBe('C');
    expect(() => handlers.choose_option({ option: 'D' }, ctx(s))).toThrow(ToolError);
  });
});

describe('in the app', () => {
  function setup() {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    vi.spyOn(App, 'showTab').mockImplementation(() => {});
    Store.init();
    const s = confirmedFamily();
    s.onboarded = true;
    Store.set(st => { Object.assign(st, s); });
  }
  const msgs = (tid: string) => Store.s.threads[tid].messages;
  const flush = (tid: string) => Coach.post(tid, []);
  async function tap(tid: string, act: string) {
    const m = [...msgs(tid)].reverse().find(x => x.chips && x.chipsDone == null && x.chips.some(c => c.act === act));
    expect(m, `a chip with act ${act}`).toBeDefined();
    Coach.chip(tid, m.id, m.chips.findIndex(c => c.act === act));
    await flush(tid);
  }

  it('confirmed in the emergency fund topic, followed in the purchase topic, with the source shown', async () => {
    setup();
    Coach.open('emergency');
    await flush('emergency');
    await tap('emergency', 'mem_offer');
    const card = msgs('emergency').find(m => m.card?.type === 'memory');
    expect(Store.s.memories).toEqual([]);   // offering isn't remembering
    Coach.cardOp({ dataset: { t: 'emergency', m: card.id, op: 'mem-ok' } });
    await flush('emergency');
    expect(activeRules(Store.s).map(m => [m.key, m.source.thread])).toEqual([['no-ef-cut', 'emergency']]);

    // a new topic reads it
    Coach.open('purchase');
    await flush('purchase');
    await tap('purchase', 'urgency');
    const cmp = msgs('purchase').find(m => m.card?.type === 'scenarios');
    const date = U.fmtDate(activeRules(Store.s)[0].confirmedAt);
    expect(cmp.trace.some(x => x.detail === $t('coach.mem.traceDetail', { rule: $t('memory.rule.no-ef-cut'), topic: DATA.KINDS.emergency.title, date }))).toBe(true);
    const html = Cards.render(cmp.card, Store.s.threads.purchase, cmp);
    expect(html).toContain($t('card.sc.excludedTag'));
    expect(html).not.toContain('data-op="pick" data-arg="D"');
    expect(html).toContain($t('memory.used', { rule: $t('memory.rule.no-ef-cut'), topic: DATA.KINDS.emergency.title, date }));
    const rec = msgs('purchase').find(m => m.chips?.some(c => c.act === 'choose'));
    expect(rec.text).toContain($t('coach.mem.left', { id: 'D', name: Engine.scenarios(Store.s).list.find(x => x.id === 'D').name, rule: $t('memory.rule.no-ef-cut'), topic: DATA.KINDS.emergency.title }));

    // asking for D anyway says why not, and offers to stop the rule
    Coach.act('purchase', 'choose', 'D');
    await flush('purchase');
    const last = msgs('purchase').at(-1);
    expect(last.text).toContain($t('memory.rule.no-ef-cut'));
    expect(last.chips.some(c => c.act === 'mem_retire')).toBe(true);
    expect(Store.s.plan).toBeNull();
  }, 60_000);

  it('“Not now” remembers nothing', async () => {
    setup();
    Coach.open('emergency');
    await flush('emergency');
    await tap('emergency', 'mem_offer');
    const card = msgs('emergency').find(m => m.card?.type === 'memory');
    Coach.cardOp({ dataset: { t: 'emergency', m: card.id, op: 'mem-no' } });
    await flush('emergency');
    expect(activeRules(Store.s)).toEqual([]);
  }, 30_000);
});
