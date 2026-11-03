/* #77: unticking a finished task takes back its points; ticking it again gives them again, never twice. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { App } from '../src/legacy/app';
import { Room } from '../src/legacy/room';
import { U } from '../src/legacy/util';
import { $t } from '../src/legacy/i18n';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  // the points animation touches the page; only the numbers are under test
  vi.stubGlobal('document', { getElementById: () => ({ classList: { add() {}, remove() {} }, offsetWidth: 0 }) });
  vi.spyOn(U, 'toast').mockImplementation(() => () => {});
  vi.spyOn(Room, 'say').mockImplementation(() => {});
  Store.init();
  Store.set(st => { Object.assign(st, confirmedFamily()); });
  return App.addTask({ title: 'Set up the auto-transfer', due: '2026-11-05T20:00:00.000Z' });
}
const task = (id: string) => Store.s.tasks.find(k => k.id === id);

describe('unticking a finished task', () => {
  it('done +10, reopened −10, done again +10; the log matches', () => {
    const id = setup(), p0 = Store.s.points;
    App.completeTask(id);
    expect([task(id).status, Store.s.points]).toEqual(['done', p0 + 10]);
    App.completeTask(id);
    expect([task(id).status, Store.s.points]).toEqual(['todo', p0]);
    expect(Store.s.pointsLog[0]).toMatchObject({ delta: -10, reason: $t('app.reopenReason', { title: 'Set up the auto-transfer' }) });
    App.completeTask(id);
    expect([task(id).status, Store.s.points]).toEqual(['done', p0 + 10]);
    expect(Store.s.pointsLog.slice(0, 3).map(l => l.delta)).toEqual([10, -10, 10]);
  });

  it('clicking back and forth never adds or takes more than once per tick', () => {
    const id = setup(), p0 = Store.s.points;
    for (let i = 0; i < 5; i++) App.completeTask(id);   // done, reopen, done, reopen, done
    expect(task(id).status).toBe('done');
    expect(Store.s.points).toBe(p0 + 10);
  });

  it('a task done before this change (no points recorded for it) is reopened without taking any', () => {
    const id = setup();
    Store.set(s => { const k = s.tasks.find(x => x.id === id); k.status = 'done'; k.history.push({ a: 'done', at: '2026-11-01T00:00:00Z' }); });
    const p0 = Store.s.points;
    App.completeTask(id);
    expect([task(id).status, Store.s.points]).toEqual(['todo', p0]);
  });
});
