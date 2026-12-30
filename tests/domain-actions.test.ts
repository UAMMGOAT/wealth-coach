import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/legacy/app';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Room } from '../src/legacy/room';
import { U } from '../src/legacy/util';
import { Engine } from '../src/legacy/engine';
import { actionVersion, DEMO_OWNER, type DomainAction } from '../src/legacy/domain-actions';
import { restoreState } from '../src/legacy/state-restore';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('document', { getElementById: () => ({ classList: { add() {}, remove() {} }, offsetWidth: 0 }) });
  vi.spyOn(U, 'wait').mockResolvedValue(undefined);
  vi.spyOn(U, 'toast').mockImplementation(() => () => {});
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(Room, 'walkTo').mockImplementation(() => {});
  vi.spyOn(Room, 'say').mockImplementation(() => {});
  Store.init();
  Store.set(s => { Object.assign(s, confirmedFamily()); s.onboarded = true; });
}
const click = (action: string, data: Record<string, string> = {}) => App.handleAction({ dataset: { action, ...data } });
const flush = (kind: string) => Coach.post(kind, []);
const card = (kind: string, type: string) => [...Store.s.threads[kind].messages].reverse().find(m => m.card?.type === type);
const saved = () => JSON.stringify({ profile: Store.s.profile, plan: Store.s.plan, tasks: Store.s.tasks, purchases: Store.s.purchases });
function task() {
  return App.addTask({ title: 'Monthly review', due: '2026-12-01T20:00:00.000Z', thread: 'purchase', group: 'purchase-plan' });
}
function request(id: string): DomainAction {
  return { type: 'snooze_proposal', ownerId: DEMO_OWNER, matterId: 'purchase', source: 'task',
    idempotencyKey: 'snooze-test', expectedVersion: actionVersion(Store.s), payload: { id } };
}

describe('non-chat entry points share business flows', () => {
  it.each(['matter', 'room'])('%s purchase entry reaches the same comparison and confirmation without saving a preview', async source => {
    setup();
    const before = saved();
    if (source === 'room') click('room', { hot: 'laptop' });
    else click('open', { kind: 'purchase', focus: 'laptop' });
    await flush('purchase');
    expect(Store.s.active).toBe('purchase');
    // The same compare action is available without typing a message.
    App.runAction('compare_scenarios', {}, source);
    await flush('purchase');
    const options = card('purchase', 'scenarios');
    expect(options).toBeDefined();
    click('card', { t: 'purchase', m: options.id, op: 'pick', arg: 'D' });
    await flush('purchase');
    expect(card('purchase', 'confirm').card.sc).toBe('D');
    expect(saved()).toBe(before);
    const confirm = card('purchase', 'confirm');
    click('card', { t: 'purchase', m: confirm.id, op: 'confirm' });
    await flush('purchase');
    expect(Store.s.plan.scenario).toBe('D');
    expect(Store.s.tasks).toHaveLength(7);
    expect(Engine.scenarios(Store.s).list.find(x => x.id === 'D').efCut.amount).toBe(100);
  });

  it('task discussion returns to the same purchase comparison and postponing shares the task event handler', async () => {
    setup();
    click('open', { kind: 'purchase' });
    await flush('purchase');
    const id = task();
    click('task-chat', { id });
    await flush('purchase');
    Coach.act('purchase', 'task_now', id);
    await flush('purchase');
    expect(card('purchase', 'scenarios')).toBeDefined();
    // Snoozing counts from now once a task is overdue, so keep "now" before the due date
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-12T12:00:00.000Z'));
    const before = new Date(Store.s.tasks[0].due).getTime();
    click('task-snooze', { id });
    expect(new Date(Store.s.tasks[0].due).getTime() - before).toBe(864e5);
    expect(Store.s.tasks[0].history.at(-1).a).toBe('snooze');
    expect(Store.s.events.at(-1)).toMatchObject({ type: 'domain-action', source: 'task', matterId: 'purchase', ref: 'snooze_proposal' });
  });

  it.each(['task', 'coach'])('%s completion uses the same task state and points', async source => {
    setup();
    click('open', { kind: 'purchase' });
    await flush('purchase');
    const id = task(), points = Store.s.points;
    if (source === 'task') click('task-done', { id });
    else Coach.act('purchase', 'task_done', id);
    await flush('purchase');
    expect(Store.s.tasks[0].status).toBe('done');
    expect(Store.s.points).toBe(points + 10);
    expect(Store.s.events.at(-1)).toMatchObject({ type: 'domain-action', source, ref: 'record_task_event' });
  });

  it('room and matter entry resume one emergency-fund topic without duplicate copies', async () => {
    setup();
    click('open', { kind: 'emergency' });
    await flush('emergency');
    const messages = Store.s.threads.emergency.messages.length;
    click('room', { hot: 'ef' });
    await flush('emergency');
    expect(Store.s.active).toBe('emergency');
    expect(Store.s.threadOrder.filter(k => k === 'emergency')).toHaveLength(1);
    expect(Store.s.threads.emergency.messages).toHaveLength(messages);
  });
});

describe('action envelope validation', () => {
  it('a duplicated task event cannot postpone twice, including after state restoration', () => {
    setup();
    const id = task(), action = request(id);
    expect(App.dispatchAction(action).status).toBe('accepted');
    const due = Store.s.tasks[0].due;
    Store.set(s => Object.assign(s, restoreState(JSON.stringify(s)).state));
    expect(App.dispatchAction(action)).toEqual({ status: 'rejected', reason: 'duplicate' });
    expect(Store.s.tasks[0].due).toBe(due);
    expect(Store.s.tasks[0].history).toHaveLength(1);
  });

  it('changed inputs or a different owner cannot execute a queued action', () => {
    setup();
    const id = task(), action = request(id), due = Store.s.tasks[0].due;
    expect(App.dispatchAction({ ...action, ownerId: 'another-owner' })).toEqual({ status: 'rejected', reason: 'owner' });
    Store.set(s => { s.profile.income[0].amount -= 100; });
    expect(App.dispatchAction(action)).toEqual({ status: 'rejected', reason: 'stale' });
    expect(Store.s.tasks[0].due).toBe(due);
  });

  it('card confirmation still refuses stale financial inputs', async () => {
    setup();
    App.runAction('compare_scenarios');
    await flush('purchase');
    click('card', { t: 'purchase', m: card('purchase', 'scenarios').id, op: 'pick', arg: 'D' });
    await flush('purchase');
    const confirm = card('purchase', 'confirm');
    Store.set(s => { s.profile.income[0].amount -= 300; });
    click('card', { t: 'purchase', m: confirm.id, op: 'confirm' });
    await flush('purchase');
    expect(Store.s.plan).toBeNull();
    expect(Store.s.tasks).toHaveLength(0);
  });
});
