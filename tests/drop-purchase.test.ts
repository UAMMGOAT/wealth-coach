/* #93: removing a purchase closes its open tasks, and its old task can no longer record a purchase */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { U } from '../src/legacy/util';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  s.threads.purchase = DATA.newThread('purchase');
  s.threadOrder.push('purchase');
  Store.set(st => Object.assign(st, s));
}
const last = () => Store.s.threads.purchase.messages.at(-1);
async function confirm(option = 'D') {
  await Coach.post('purchase', { card: { type: 'confirm', what: 'purchase', sc: option, remindAt: '2026-12-01T20:00:00Z' } });
  Coach.cardOp({ dataset: { t: 'purchase', m: last().id, op: 'confirm' } });
  await Coach.post('purchase', []);
}
async function drop(id: string) {
  await Coach.post('purchase', { card: { type: 'purchases', editable: true } });
  Coach.cardOp({ dataset: { t: 'purchase', m: last().id, op: 'p-drop', arg: id } });
  await Coach.post('purchase', []);
}
const linked = (id: string) => Store.s.tasks.filter(t => t.link?.purchase === id || t.link?.compareFor === id);

describe('removing a purchase', () => {
  it('closes its buy task and keeps the history', async () => {
    setup();
    await confirm();
    const before = linked('robot');
    expect(before.length).toBeGreaterThan(0);
    await drop('robot');
    expect(Store.s.purchases.find(p => p.id === 'robot').status).toBe('dropped');
    for (const t of linked('robot')) {
      expect(t.status).toBe('cancelled');
      expect(t.history.at(-1)).toMatchObject({ a: 'cancel', why: 'purchase-dropped' });
    }
    expect(Store.s.tasks.filter(t => t.status === 'todo').some(t => t.link?.purchase === 'robot')).toBe(false);
    expect(Store.s.threads.purchase.messages.some(m => m.text?.includes('I also closed'))).toBe(true);
  }, 30_000);   // the coach's typing pauses add up

  it('closes the compare task of the first purchase too', async () => {
    setup();
    await confirm();
    expect(linked('laptop').map(t => t.status)).toEqual(['todo', 'todo']);
    await drop('laptop');
    expect(linked('laptop').map(t => t.status)).toEqual(['cancelled', 'cancelled']);
  }, 30_000);   // the coach's typing pauses add up

  it('leaves the other purchases’ tasks alone', async () => {
    setup();
    await confirm();
    await drop('robot');
    expect(linked('trip').every(t => t.status === 'todo')).toBe(true);
  }, 30_000);   // the coach's typing pauses add up

  it('an old task of a removed purchase cannot record it or change the balance', async () => {
    setup();
    await confirm();
    const task = linked('robot').find(t => t.link?.purchase);
    await drop('robot');
    // even if the task were still open (e.g. saved before this fix), completing it is refused
    Store.set(() => { Store.s.tasks.find(t => t.id === task.id).status = 'todo'; });
    const toast = vi.spyOn(U, 'toast').mockImplementation(() => () => {});
    const checking = Store.s.profile.accounts.checking;
    expect(App.completeTask(task.id)).toBe(false);
    expect(toast).toHaveBeenCalled();
    const p = Store.s.purchases.find(x => x.id === 'robot');
    expect(p.status).toBe('dropped');
    expect(p.bought).toBeFalsy();
    expect(Store.s.profile.accounts.checking).toBe(checking);
  }, 30_000);   // the coach's typing pauses add up

  it('adding it back does not bring the old tasks back', async () => {
    setup();
    await confirm();
    await drop('robot');
    Coach.act('purchase', 'restore', 'robot');
    await Coach.post('purchase', []);
    expect(Store.s.purchases.find(p => p.id === 'robot').status).toBe('intent');
    expect(linked('robot').every(t => t.status === 'cancelled')).toBe(true);
  }, 30_000);   // the coach's typing pauses add up
});
