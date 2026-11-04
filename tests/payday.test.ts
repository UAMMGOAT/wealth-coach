import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { Cards } from '../src/legacy/cards';
import { U } from '../src/legacy/util';
import { fingerprint } from '../src/legacy/calc-ref';
import { confirmPayday, validPayday } from '../src/legacy/payday-flow';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup() {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(U, 'wait').mockResolvedValue(undefined);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init(); Store.set(s => { Object.assign(s, confirmedFamily()); s.onboarded = true; });
}
const card = () => Store.s.threads.overview.messages.filter(m => m.card?.type === 'payday').at(-1);
async function click(op: string) {
  Coach.cardOp({ dataset: { t: 'overview', m: card().id, op } }); await Coach.post('overview', []);
}
const finances = () => JSON.stringify([Store.s.profile, Store.s.plan, Store.s.tasks, Store.s.purchases]);
describe('user-recorded payday', () => {
  it('shows its trigger, can defer and resume, and records only a confirmed intention', async () => {
    setup(); const before = finances();
    await Coach.payday(); await click('payday-record');
    expect(Store.s.paydays).toHaveLength(1);
    expect(Store.s.paydays[0].confirmedAt).toBeUndefined();
    expect(Cards.render(card().card, Store.s.threads.overview, card())).toContain('Why this appeared: you recorded salary received');
    await click('payday-later'); expect(card().card.done).toBe('later');
    expect(finances()).toBe(before);
    await click('payday-resume'); await click('payday-confirm'); await click('payday-confirm');
    expect(Store.s.paydays[0].allocation.find(a => a.key === 'ef').amount).toBe(500);
    expect(Store.s.events.filter(e => e.key.startsWith('payday-confirm:'))).toHaveLength(1);
    expect(finances()).toBe(before);
  });
  it('deduplicates the same received date after a reload', async () => {
    setup(); await Coach.payday(); await click('payday-record'); await click('payday-later');
    Store.init(); await click('payday-resume'); await click('payday-record');
    expect(Store.s.paydays).toHaveLength(1);
    expect(Store.s.events.filter(e => e.key.startsWith('payday:'))).toHaveLength(1);
  });
  it('rejects stale, incomplete and overallocated confirmations', () => {
    setup(); const s = Store.s, date = '2026-10-31';
    s.paydays = [{ date, recordedAt: '2026-10-31' }];
    const basis = fingerprint('ef', s); s.profile.alloc.ef = 700;
    expect(confirmPayday(s, date, basis)).toBe(false);
    s.profile.alloc.ef = 99999;
    expect(confirmPayday(s, date, fingerprint('ef', s))).toBe(false);
    s.profile.alloc.ef = 500; s.profile.income[0].amount = null;
    expect(confirmPayday(s, date, fingerprint('ef', s))).toBe(false);
    expect(s.paydays[0].confirmedAt).toBeUndefined();
  });
  it('does not accept invalid or future received dates', () => {
    expect(validPayday('2026-02-30')).toBe(false);
    expect(validPayday('2026-99-99')).toBe(false);
    expect(validPayday('2099-01-01')).toBe(false);
    expect(validPayday('2026-10-31')).toBe(true);
  });
});
