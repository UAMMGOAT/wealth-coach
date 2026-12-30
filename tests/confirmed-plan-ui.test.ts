/* After confirming D, the emergency fund confirmation card also shows 2027-10 from the current plan, not the baseline 2027-09 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Cards } from '../src/legacy/cards';
import { confirmedFamily } from './fixtures/family';

afterEach(() => vi.unstubAllGlobals());

function withConfirmedD() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Store.init();
  const s = confirmedFamily(), D = Engine.scenarios(s).list.find(x => x.id === 'D');
  s.plan = { scenario: D.id, name: D.name, mode: D.mode, prices: D.prices, efCut: D.efCut, sched: D.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  Store.set(st => { Object.assign(st, s); });
}

describe('confirmed plan timeline in the emergency-fund flow', () => {
  it('the emergency-fund confirm card uses the plan timeline', () => {
    withConfirmedD();
    const html = Cards.render({ type: 'confirm', what: 'ef', remindAt: '2026-12-01T09:00:00Z' }, { id: 'emergency' }, { id: 'm1' });
    expect(html).toContain('Oct 2027');
    expect(html).not.toContain('Sep 2027');
  });
});
