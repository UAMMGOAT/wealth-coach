import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA } from '../src/legacy/data';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { Agent } from '../src/agent';
import { U } from '../src/legacy/util';
import { $t } from '../src/legacy/i18n';
import { Engine } from '../src/legacy/engine';
import { markPlanHealth } from '../src/legacy/plan-health';
import { restoreState } from '../src/legacy/state-restore';
import { activeRules, confirmRuleChange, latestRule, memoryRevision, rememberRule, retireRule,
  MemoryAccessError, MemoryConflictError } from '../src/legacy/memory';
import { confirmedFamily } from './fixtures/family';

const source = { thread: 'emergency', message: 'source-message' };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const enabled = () => { const s = confirmedFamily(); rememberRule(s, 'no-ef-cut', source); return s; };

describe('memory lifecycle and ownership', () => {
  it('pausing and enabling preserve versions and only confirmed rules filter options', () => {
    const s = enabled(), profile = JSON.stringify(s.profile);
    expect(Engine.scenarios(s).rec.id).toBe('C');
    confirmRuleChange(s, 'no-ef-cut', 'disable', source, memoryRevision(s));
    expect(activeRules(s)).toEqual([]);
    expect(Engine.scenarios(s).rec.id).toBe('D');
    expect(latestRule(s, 'no-ef-cut')).toMatchObject({ status: 'disabled', version: 2 });
    confirmRuleChange(s, 'no-ef-cut', 'enable', source, memoryRevision(s));
    expect(latestRule(s, 'no-ef-cut')).toMatchObject({ status: 'confirmed', version: 3 });
    expect(Engine.scenarios(s).rec.id).toBe('C');
    expect(JSON.stringify(s.profile)).toBe(profile);
  });

  it('conflicting and repeated mutations require a fresh confirmation', () => {
    const s = enabled(), revision = memoryRevision(s);
    confirmRuleChange(s, 'no-ef-cut', 'disable', source, revision);
    expect(() => confirmRuleChange(s, 'no-ef-cut', 'enable', source, revision)).toThrow(MemoryConflictError);
    expect(() => confirmRuleChange(s, 'no-ef-cut', 'disable', source, revision)).toThrow(MemoryConflictError);
    expect(latestRule(s, 'no-ef-cut').status).toBe('disabled');
  });

  it('another owner cannot read or change memories, even if an entry is copied to another profile', () => {
    const a = enabled(), b = DATA.initialState();
    expect(a.memoryOwnerId).not.toBe(b.memoryOwnerId);
    expect(() => activeRules(a, b.memoryOwnerId)).toThrow(MemoryAccessError);
    expect(() => confirmRuleChange(a, 'no-ef-cut', 'delete', source, memoryRevision(a), b.memoryOwnerId)).toThrow(MemoryAccessError);
    b.memories = structuredClone(a.memories);
    expect(activeRules(b)).toEqual([]);
    expect(activeRules(restoreState(JSON.stringify(b)).state)).toEqual([]);
    expect(activeRules(a)).toHaveLength(1);
  });

  it('legacy states without ownership metadata are read-only empty, while writes and explicit foreign reads remain refused', () => {
    const s = confirmedFamily(); delete s.memoryOwnerId; delete s.memoryRevision; delete s.memories;
    expect(activeRules(s)).toEqual([]);
    expect(Engine.scenarios(s).rec.id).toBe('D');
    expect(() => activeRules(s, 'foreign-owner')).toThrow(MemoryAccessError);
    expect(() => rememberRule(s, 'no-ef-cut', source)).toThrow(MemoryAccessError);
    expect(() => retireRule(s, 'no-ef-cut')).toThrow(MemoryAccessError);
    expect(() => confirmRuleChange(s, 'no-ef-cut', 'enable', source, 0)).toThrow(MemoryAccessError);
  });

  it('enable and pause expire old answers while retaining every topic history and planning assumptions', () => {
    const s = confirmedFamily(); s.threads.purchase = DATA.newThread('purchase');
    for (const t of Object.values(s.threads)) {
      t.llm = [{ role: 'assistant', content: [{ type: 'text', text: 'Earlier conversation about a trip' }] }];
      t.ctx.aiAssume = { urgency: 'wait' };
    }
    const before = JSON.stringify(s.threads);
    rememberRule(s, 'no-ef-cut', source); expect(memoryRevision(s)).toBe(1);
    confirmRuleChange(s, 'no-ef-cut', 'disable', source, memoryRevision(s)); expect(memoryRevision(s)).toBe(2);
    confirmRuleChange(s, 'no-ef-cut', 'enable', source, memoryRevision(s)); expect(memoryRevision(s)).toBe(3);
    retireRule(s, 'no-ef-cut'); expect(memoryRevision(s)).toBe(4);
    expect(JSON.stringify(s.threads)).toBe(before);
  });

  it('initialization and legacy restore work without secure-context randomUUID support', () => {
    vi.stubGlobal('crypto', {});
    const a = DATA.initialState(), b = DATA.initialState();
    expect(a.memoryOwnerId).toMatch(/^owner-/); expect(a.memoryOwnerId).not.toBe(b.memoryOwnerId);
    delete a.memoryOwnerId; delete a.memoryRevision;
    const restored = restoreState(JSON.stringify(a));
    expect(restored.notice).not.toBe('corrupt'); expect(restored.state.memoryOwnerId).toMatch(/^owner-/);
    expect(restoreState(JSON.stringify(restored.state)).state.memoryOwnerId).toBe(restored.state.memoryOwnerId);
  });

  it('legacy local memories receive one stable owner on restore without adopting foreign entries', () => {
    const s = enabled();
    delete s.memoryOwnerId;
    s.memories.forEach(m => { delete m.ownerId; });
    const restored = restoreState(JSON.stringify(s)).state;
    expect(activeRules(restored)).toHaveLength(1);
    expect(restored.memories[0].ownerId).toBe(restored.memoryOwnerId);
    expect(restoreState(JSON.stringify(restored)).state.memoryOwnerId).toBe(restored.memoryOwnerId);
  });

  it('deletion removes every version from retrieval, clears model context, and cannot be restored by a summary or old source', () => {
    const s = enabled();
    s.threads.overview.llm = [{ role: 'assistant', content: [{ type: 'text', text: 'Summary: keep the old rule.' }] }];
    confirmRuleChange(s, 'no-ef-cut', 'disable', source, memoryRevision(s));
    confirmRuleChange(s, 'no-ef-cut', 'enable', source, memoryRevision(s));
    s.threads.overview.llm = [{ role: 'assistant', content: [{ type: 'text', text: 'Summary: restore the old rule.' }] }];
    confirmRuleChange(s, 'no-ef-cut', 'delete', source, memoryRevision(s));
    expect(activeRules(s)).toEqual([]);
    expect(s.memories.every(m => m.status === 'deleted')).toBe(true);
    expect(s.threads.overview.llm).toBeUndefined();
    const restored = restoreState(JSON.stringify(s)).state;
    expect(() => rememberRule(restored, 'no-ef-cut', source)).toThrow(MemoryConflictError);
    expect(() => rememberRule(restored, 'no-ef-cut', { thread: 'overview', message: 'summary' })).toThrow(MemoryConflictError);
    expect(activeRules(restored)).toEqual([]);
    // A new explicit UI confirmation is the only way to remember it again.
    confirmRuleChange(restored, 'no-ef-cut', 'enable', { thread: 'overview', message: 'new-confirmation' }, memoryRevision(restored));
    expect(activeRules(restored)).toHaveLength(1);
  });

  it('a new constraint marks a conflicting saved plan stale without replacing it', () => {
    const s = confirmedFamily(), d = Engine.scenarios(s).list.find(x => x.id === 'D');
    s.plan = { scenario: d.id, name: d.name, mode: d.mode, prices: d.prices, efCut: d.efCut, sched: d.sched, confirmedAt: '2026-11-04' };
    rememberRule(s, 'no-ef-cut', source);
    expect(markPlanHealth(s).health.status).toBe('stale');
    expect(s.plan.scenario).toBe('D');
    expect(s.plan.stale.reasons.join(' ')).toContain($t('memory.rule.no-ef-cut'));
    expect(Engine.checks(s).some(c => c.text.includes($t('memory.rule.no-ef-cut')) && c.lv === 'warn')).toBe(true);
    expect(Engine.checks(s).some(c => c.text === $t('engine.chk.onTrack', { id: 'D' }))).toBe(false);
  });
});

function setup() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(U, 'wait').mockResolvedValue(undefined);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(Coach, 'recheckSoon').mockImplementation(() => {});
  Store.init();
  Store.set(s => { Object.assign(s, confirmedFamily()); s.onboarded = true; });
}
const flush = () => Coach.post('overview', []);
const latest = (type: string) => [...Store.s.threads.overview.messages].reverse().find(m => m.card?.type === type);
const click = (m: { id: string }, op: string, arg?: string) => Coach.cardOp({ dataset: { t: 'overview', m: m.id, op, arg } });

describe('memory UI confirmations', () => {
  it('proposing a conflicting change does not apply it, and a changed revision refuses an old card', async () => {
    setup();
    Coach.act('overview', 'mem_offer', 'no-ef-cut');
    await flush();
    const enable = latest('memory');
    expect(activeRules(Store.s)).toEqual([]);
    click(enable, 'mem-ok');
    await flush();
    Coach.act('overview', 'mem_retire', 'no-ef-cut');
    await flush();
    const pause = latest('memory');
    expect(activeRules(Store.s)).toHaveLength(1);
    Store.set(s => rememberRule(s, 'keep-edu', source));
    click(pause, 'mem-ok');
    await flush();
    expect(pause.card.done).toBe('stale');
    expect(activeRules(Store.s).map(m => m.key)).toContain('no-ef-cut');
  });

  it('notifies every AI topic when enabling or pausing, and restores the saved-plan conflict prompt', async () => {
    setup();
    const event = vi.spyOn(Agent, 'event').mockImplementation(() => {});
    Store.set(s => {
      s.threads.purchase = DATA.newThread('purchase');
      const d = Engine.scenarios(s).list.find(x => x.id === 'D');
      s.plan = { scenario: d.id, name: d.name, mode: d.mode, prices: d.prices, efCut: d.efCut, sched: d.sched, confirmedAt: '2026-11-04' };
      s.threads.purchase.llm = [{ role: 'assistant', content: [{ type: 'text', text: 'Trip priority' }] }];
    });
    Coach.act('overview', 'mem_offer', 'no-ef-cut'); await flush(); click(latest('memory'), 'mem-ok'); await flush();
    expect(event).toHaveBeenCalledWith('overview', 'remembered', { rule: $t('memory.rule.no-ef-cut') });
    expect(event).toHaveBeenCalledWith('purchase', 'remembered', { rule: $t('memory.rule.no-ef-cut') });
    expect(Store.s.threads.overview.messages.some(m => m.text === $t('coach.mem.planBreaks', { id: 'D' }) && m.chips?.some(c => c.act === 'compare'))).toBe(true);
    Coach.act('overview', 'mem_retire', 'no-ef-cut'); await flush(); click(latest('memory'), 'mem-ok'); await flush();
    expect(event).toHaveBeenCalledWith('purchase', 'rulePaused', { rule: $t('memory.rule.no-ef-cut') });
    expect(JSON.stringify(Store.s.threads.purchase.llm)).toContain('Trip priority');
  });

  it('deletion needs a confirmation and old proposals cannot restore the rule', async () => {
    setup();
    Store.set(s => rememberRule(s, 'no-ef-cut', source));
    Coach.act('overview', 'mem_offer', 'no-ef-cut');
    await flush();
    const old = latest('memory');
    Coach.act('overview', 'mem_manage');
    await flush();
    click(latest('memory-list'), 'mem-delete', 'no-ef-cut');
    await flush();
    expect(activeRules(Store.s)).toHaveLength(1);
    click(latest('memory'), 'mem-ok');
    await flush();
    click(old, 'mem-ok');
    await flush();
    expect(activeRules(Store.s)).toEqual([]);
    expect(old.card.done).toBe('deleted');
  });

  it('a copied confirmation card cannot write another owner’s memory', async () => {
    setup();
    Coach.act('overview', 'mem_offer', 'no-ef-cut');
    await flush();
    const proposal = latest('memory');
    proposal.card.ownerId = 'foreign-owner';
    click(proposal, 'mem-ok');
    await flush();
    expect(activeRules(Store.s)).toEqual([]);
    expect(proposal.card.done).toBe('stale');
  });

  it('memory controls remain accessible with incomplete financial data', async () => {
    setup();
    Store.set(s => { s.profile.income[0].amount = null; });
    Coach.act('overview', 'mem_manage');
    await flush();
    expect(latest('memory-list')).toBeDefined();
  });
});

it('deleting during an AI answer prevents old replies and queued events from restoring context', async () => {
  setup();
  vi.stubGlobal('document', { getElementById: () => null });
  Store.set(s => rememberRule(s, 'no-ef-cut', source));
  let release: (r: Response) => void;
  const response = new Promise<Response>(resolve => { release = resolve; });
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: { method?: string; body?: string }) => {
    if (!init || init.method !== 'POST') return Response.json({ enabled: true, model: 'fake', maxToolRounds: 6 });
    sent.push(init.body);
    if (sent.length === 1) return response;
    return Response.json({ content: [{ type: 'text', text: 'Let’s start fresh.' }], stop_reason: 'end_turn', model: 'fake' });
  });
  await Agent.init();
  Store.set(s => { s.threads.overview.llm = [{ role: 'assistant', content: [{ type: 'text', text: 'Old summary of the emergency rule' }] }]; });
  const pending = Agent.ask('overview', 'Discuss my old rule');
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  const queued = Agent.ask('overview', 'Old queued question');
  Agent.event('overview', 'remembered', { rule: 'Old remembered event' });
  Store.set(s => confirmRuleChange(s, 'no-ef-cut', 'delete', source, memoryRevision(s)));
  release(Response.json({ content: [{ type: 'text', text: 'Old answer that must be discarded.' }], stop_reason: 'end_turn', model: 'fake' }));
  await Promise.all([pending, queued]);
  expect(Store.s.threads.overview.messages.filter(m => m.role === 'note' && m.text === $t('agent.rulesChangedDuring'))).toHaveLength(2);
  await Agent.ask('overview', 'Start fresh');
  expect(sent[1]).not.toMatch(/Old summary|Old remembered event|Discuss my old rule|Old queued question|Old answer/);
  expect(JSON.stringify(Store.s.threads.overview.llm)).not.toMatch(/Old summary|Old remembered event|Old answer/);
  expect(Store.s.threads.overview.messages.some(m => m.text?.includes('Old answer'))).toBe(false);
  expect(activeRules(Store.s)).toEqual([]);
});


it.each(['enable', 'disable'] as const)('a rule %s during an AI tool call keeps history but refuses old results with a visible note', async operation => {
  setup();
  vi.stubGlobal('document', { getElementById: () => null });
  Store.set(s => rememberRule(s, 'no-ef-cut', source));
  let release: (r: Response) => void;
  const response = new Promise<Response>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', async (_url: string, init?: { method?: string }) => !init || init.method !== 'POST'
    ? Response.json({ enabled: true, model: 'fake', maxToolRounds: 6 }) : response);
  await Agent.init();
  const history = [{ role: 'assistant' as const, content: [{ type: 'text' as const, text: 'Trip priority retained' }] }];
  Store.set(s => { s.threads.overview.llm = history; s.threads.overview.ctx.aiAssume = { urgency: 'wait' }; });
  const pending = Agent.ask('overview', 'Compare my options');
  await vi.waitFor(() => expect(Store.s.threads.overview.typing).toBe(true));
  Store.set(s => confirmRuleChange(s, operation === 'enable' ? 'keep-edu' : 'no-ef-cut', operation, source, memoryRevision(s)));
  release(Response.json({ content: [{ type: 'tool_use', id: 'old-tool', name: 'get_financial_snapshot', input: {} }], stop_reason: 'tool_use', model: 'fake' }));
  expect(await pending).toBe(true);
  expect(Store.s.threads.overview.llm).toEqual(history);
  expect(Store.s.threads.overview.ctx.aiAssume).toEqual({ urgency: 'wait' });
  expect(Store.s.threads.overview.messages.some(m => m.role === 'note' && m.text === $t('agent.rulesChangedDuring'))).toBe(true);
  expect(Store.s.threads.overview.typing).toBe(false);
});
