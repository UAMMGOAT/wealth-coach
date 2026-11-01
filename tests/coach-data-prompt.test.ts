/* Coach: the missing-data prompt is posted once, and confirming an option that became infeasible says why */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers?.(); });

function setup(edit: (s) => void) {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  edit(s);
  Store.set(st => { Object.assign(st, s); });
}
const flush = (tid: string) => Coach.post(tid, []);   // resolves after everything queued for this thread
const prompts = (tid: string) => Store.s.threads[tid].messages.filter(m => m.text === $t('dataQuality.incomplete')).length;

describe('missing-data prompt', () => {
  it('is not posted again while it is still the latest message', async () => {
    setup(s => { s.purchases.find(p => p.id === 'laptop').price = null; });
    const tid = 'overview';
    Coach.init();
    Coach.init();          // e.g. a second refresh before the first prompt finished posting
    await flush(tid);
    Coach.init();          // refresh after it was posted
    Coach.act(tid, 'compare');
    await flush(tid);
    expect(prompts(tid)).toBe(1);
    expect(Store.s.threads[tid].messages.filter(m => m.card && m.card.type === 'purchases').length).toBe(1);
  });
});

describe('confirming an option that became infeasible', () => {
  const confirmCard = (tid: string, sc: string) => Store.set(s => {
    s.threads[tid] = DATA.newThread(tid); s.threadOrder.push(tid);
    s.threads[tid].messages.push({ id: 'm-confirm', role: 'coach', card: { type: 'confirm', what: 'purchase', sc, remindAt: '2026-12-20T09:00:00Z' } });
  });
  async function clickConfirm(tid: string) {
    const before = Store.s.threads[tid].messages.length;
    Coach.cardOp({ dataset: { t: tid, m: 'm-confirm', op: 'confirm' } });
    await flush(tid);
    const msgs = Store.s.threads[tid].messages;
    expect(msgs.length).toBe(before + 1);
    expect(msgs[msgs.length - 1].chips?.length).toBeGreaterThan(0);
    expect(Store.s.plan).toBeFalsy();
    expect(msgs.find(m => m.id === 'm-confirm').card.done).toBeFalsy();
  }

  it('A was doable when the card was posted, then a price went up', async () => {
    setup(s => { s.purchases.find(p => p.id === 'laptop').price = 1000; });
    expect(Engine.scenarios(Store.s).list.find(x => x.id === 'A').feasible).toBe(true);
    confirmCard('purchase', 'A');
    Store.set(s => { s.purchases.find(p => p.id === 'laptop').price = 1800; });
    expect(Engine.scenarios(Store.s).list.find(x => x.id === 'A').feasible).toBe(false);
    await clickConfirm('purchase');
  });

  it('the option on the card no longer exists', async () => {
    setup(() => {});
    confirmCard('purchase', 'D');
    Store.set(s => { s.purchases.find(p => p.id === 'laptop').price = 1000; });   // now A works, so B/D are not offered
    expect(Engine.scenarios(Store.s).list.find(x => x.id === 'D')).toBeUndefined();
    await clickConfirm('purchase');
  });
});
