/* STATE-01 (#25): stale cards are refused, one-time writes happen once (also after a reload),
 * and a failed save is reported instead of passing silently. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { restoreState } from '../src/legacy/state-restore';
import { claimOnce, isStaleCard, stampCard } from '../src/legacy/state-guard';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

let storage: Map<string, string>;
function setup(edit: (s) => void = () => {}) {
  storage = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); }, removeItem: (k: string) => storage.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);   // points animate in the page; not under test here
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  edit(s);
  Store.set(st => { Object.assign(st, s); });
}
const flush = (tid: string) => Coach.post(tid, []);
function thread(kind: string) {
  Store.set(s => { if (!s.threads[kind]) { s.threads[kind] = DATA.newThread(kind); s.threadOrder.push(kind); } });
  return kind;
}
/** Post a card the way the coach does (so it gets stamped) and return its message id */
async function postCard(tid: string, card) {
  await Coach.post(tid, { text: 'card', card: structuredClone(card) });
  const msgs = Store.s.threads[tid].messages;
  return msgs[msgs.length - 1].id;
}
const click = async (tid: string, mid: string, op: string) => { Coach.cardOp({ dataset: { t: tid, m: mid, op } }); await flush(tid); };
const card = (tid: string, mid: string) => Store.s.threads[tid].messages.find(m => m.id === mid).card;
const purchaseConfirm = { type: 'confirm', what: 'purchase', sc: 'D', remindAt: '2026-12-20T09:00:00Z' };

describe('stale cards', () => {
  it('a card is stamped with the inputs it was worked out from', async () => {
    setup();
    const tid = thread('purchase'), mid = await postCard(tid, purchaseConfirm);
    expect(card(tid, mid).basis).toMatch(/^[0-9a-z]+$/);
    expect(isStaleCard(card(tid, mid), Store.s)).toBe(false);
  });

  it('confirming after the inputs changed saves nothing and shows the plan again with current numbers', async () => {
    setup();
    const tid = thread('purchase'), mid = await postCard(tid, purchaseConfirm);
    Store.set(s => { s.purchases.find(p => p.id === 'robot').price = 650; });
    expect(Engine.scenarios(Store.s).list.find(x => x.id === 'D')).toBeDefined();
    expect(isStaleCard(card(tid, mid), Store.s)).toBe(true);
    await click(tid, mid, 'confirm');
    expect(Store.s.plan).toBeNull();
    expect(card(tid, mid).done).toBe('stale');
    expect(Store.s.events ?? []).toEqual([]);
    const msgs = Store.s.threads[tid].messages;
    expect(msgs.some(m => m.text === $t('coach.stale.plan'))).toBe(true);
    // a fresh confirm card was posted, stamped with the new inputs; confirming it works
    const fresh = [...msgs].reverse().find(m => m.card?.type === 'confirm' && !m.card.done);
    expect(fresh.id).not.toBe(mid);
    expect(isStaleCard(fresh.card, Store.s)).toBe(false);
    await click(tid, fresh.id, 'confirm');
    expect(Store.s.plan?.scenario).toBe('D');
  });

  it('the stale card renders a notice and no confirm button', async () => {
    setup();
    const tid = thread('purchase'), mid = await postCard(tid, purchaseConfirm);
    Store.set(s => { s.purchases.find(p => p.id === 'robot').price = 650; });
    const html = Cards.render(card(tid, mid), { id: tid }, { id: mid });
    expect(html).toContain($t('card.stale.note'));
    expect(html).toContain('data-op="stale-refresh"');
    expect(html).not.toContain('data-op="confirm"');
  });

  it('a card worked out under other priorities can be confirmed, and a refresh keeps those priorities', async () => {
    setup();
    const assume = { priority: ['trip', 'laptop', 'robot'], urgency: 'trip' };
    const tid = thread('purchase'), mid = await postCard(tid, { ...purchaseConfirm, sc: 'B', assume });
    expect(isStaleCard(card(tid, mid), Store.s)).toBe(false);
    expect(isStaleCard(card(tid, mid), Engine.withAssumptions(Store.s, assume))).toBe(false);
    expect(Cards.render(card(tid, mid), { id: tid }, { id: mid })).toContain('data-op="confirm"');

    Store.set(s => { s.purchases.find(p => p.id === 'robot').price = 650; });
    await click(tid, mid, 'stale-refresh');
    const fresh = [...Store.s.threads[tid].messages].reverse().find(m => m.card?.type === 'confirm' && !m.card.done);
    expect(fresh.card.assume).toEqual(assume);
    expect(isStaleCard(fresh.card, Store.s)).toBe(false);
    await click(tid, fresh.id, 'confirm');
    expect(Store.s.plan?.scenario).toBe('B');
    expect(Store.s.priority).toEqual(assume.priority);
  });

  it('a stale suggestion card applies nothing', async () => {
    setup();
    const tid = thread('emergency');
    const changes = [{ op: 'alloc', key: 'ef', to: 750, from: 500, label: 'Emergency fund' }];
    const mid = await postCard(tid, { type: 'adjust', title: 'Save more', changes, impact: [], group: 'ef' });
    Store.set(s => { s.profile.alloc.retire = 100; });
    await click(tid, mid, 'adjust-ok');
    expect(Store.s.profile.alloc.ef).toBe(500);
    expect(card(tid, mid).done).toBe('stale');
  });

  it('a card saved before STATE-01 (no stamp) is not blocked', async () => {
    setup();
    const tid = thread('purchase');
    Store.set(s => { s.threads[tid].messages.push({ id: 'old', role: 'coach', card: structuredClone(purchaseConfirm) }); });
    Store.set(s => { s.purchases.find(p => p.id === 'robot').price = 650; });
    await click(tid, 'old', 'confirm');
    expect(Store.s.plan?.scenario).toBe('D');
  });
});

describe('one-time writes', () => {
  it('confirming twice, or again after a reload, adds no second plan or tasks', async () => {
    setup();
    const tid = thread('purchase'), mid = await postCard(tid, purchaseConfirm);
    await click(tid, mid, 'confirm');
    const tasks = Store.s.tasks.length, events = Store.s.events.length;
    expect(events).toBe(1);
    expect(Store.s.events[0]).toMatchObject({ type: 'confirm-purchase', ref: 'D', basis: card(tid, mid).basis });
    await click(tid, mid, 'confirm');
    // reload: the saved state comes back and the same card is clicked again
    const saved = [...storage.entries()].find(([k]) => !k.includes('recovery'))[1];
    const { state } = restoreState(saved);
    Store.set(st => { Object.assign(st, state); });
    await click(tid, mid, 'confirm');
    expect(Store.s.tasks.length).toBe(tasks);
    expect(Store.s.events.length).toBe(events);
  });

  it('a second emergency-fund confirmation replaces the monthly reminder instead of adding one', async () => {
    setup();
    const tid = thread('emergency');
    const a = await postCard(tid, { type: 'confirm', what: 'ef', remindAt: '2026-12-01T09:00:00Z' });
    await click(tid, a, 'confirm');
    const b = await postCard(tid, { type: 'confirm', what: 'ef', remindAt: '2026-12-01T09:00:00Z' });
    await click(tid, b, 'confirm');
    expect(Store.s.tasks.filter(k => k.group === 'ef' && k.kind === 'reminder' && k.status !== 'done').length).toBe(1);
    expect(Store.s.events.map(e => e.type)).toEqual(['confirm-ef', 'confirm-ef']);
  });

  it('claimOnce records a key once', () => {
    const s = confirmedFamily();
    expect(claimOnce(s, 'bought:laptop', 'record-purchase', { ref: 'laptop' })).toBe(true);
    expect(claimOnce(s, 'bought:laptop', 'record-purchase', { ref: 'laptop' })).toBe(false);
    expect(s.events).toHaveLength(1);
  });

  it('cards that never lead to a write are not stamped', () => {
    const c: { type: string; basis?: string } = stampCard({ type: 'scenarios' }, confirmedFamily());
    expect(c.basis).toBeUndefined();
  });
});

describe('saving', () => {
  it('a failed save is reported once per failure streak', () => {
    setup();
    const failed = vi.fn();
    Store.onSaveFail(failed);
    let fail = true;
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { if (fail) throw new Error('QuotaExceededError'); }, removeItem: () => {} });
    Store.set(() => {});
    Store.set(() => {});
    expect(failed).toHaveBeenCalledTimes(1);
    expect(Store.saveOk).toBe(false);
    fail = false;
    Store.set(() => {});
    expect(Store.saveOk).toBe(true);
    fail = true;
    Store.set(() => {});
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it('a state saved before STATE-01 loads with an empty event log', () => {
    const old = DATA.initialState();
    delete old.events;
    const { state, notice } = restoreState(JSON.stringify(old));
    expect(notice).toBeNull();
    expect(state.events).toEqual([]);
  });
});
