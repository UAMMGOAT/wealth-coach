/* #95: one AI turn works from one snapshot. If the data changes while the model is answering, the cards it posts are
 * stamped with the snapshot, so they come out stale and can't be confirmed, and a note says the answer is out of date. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { Agent } from '../src/agent';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { isStaleCard } from '../src/legacy/state-guard';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function setup(during: () => void) {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('document', { getElementById: () => null });
  let calls = 0;
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: { method?: string; body?: string }) => {
    if (!init || init.method !== 'POST') return Response.json({ enabled: true, model: 'fake', maxToolRounds: 6 });
    calls++;
    sent.push(init.body);
    if (calls === 1) return Response.json({ content: [{ type: 'tool_use', id: 't1', name: 'choose_option', input: { option: 'D' } }], stop_reason: 'tool_use', model: 'fake' });
    during();   // the user edits while the model writes its answer
    return Response.json({ content: [{ type: 'text', text: 'Save $100 less each month for a while. Please confirm.' }], stop_reason: 'end_turn', model: 'fake' });
  });
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  s.threads.purchase = DATA.newThread('purchase');
  s.threadOrder.push('purchase');
  Store.set(st => Object.assign(st, s));
  await Agent.init();
  return sent;
}
const msgs = () => Store.s.threads.purchase.messages;
const confirmCard = () => msgs().find(m => m.card?.type === 'confirm');

describe('data changed during an AI turn', () => {
  it('the confirmation card is stale, cannot be confirmed, and a note says so', async () => {
    const sent = await setup(() => Store.set(s => { s.profile.income[0].amount -= 300; }));
    expect(await Agent.ask('purchase', 'Choose D')).toBe(true);
    expect(sent[1]).toContain('less_per_month');
    const m = confirmCard();
    expect(isStaleCard(m.card, Store.s)).toBe(true);
    expect(msgs().some(x => x.role === 'note' && x.text === $t('agent.changedDuring'))).toBe(true);

    Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: 'confirm' } });
    await Coach.post('purchase', []);
    expect(Store.s.plan).toBeFalsy();
  });

  it('without a change, the card is fresh and can be confirmed as before', async () => {
    await setup(() => {});
    expect(await Agent.ask('purchase', 'Choose D')).toBe(true);
    const m = confirmCard();
    expect(isStaleCard(m.card, Store.s)).toBe(false);
    expect(msgs().some(x => x.text === $t('agent.changedDuring'))).toBe(false);
    Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: 'confirm' } });
    await Coach.post('purchase', []);
    expect(Store.s.plan?.scenario).toBe('D');
  });

  it('tools read the snapshot, not data changed mid-turn', async () => {
    const sent = await setup(() => {});
    const before = Store.s.profile.income[0].amount;
    await Agent.ask('purchase', 'Choose D');
    // the second request carries the tool result worked out from the snapshot taken at the start of the turn
    expect(sent[1]).toContain('less_per_month');
    expect(Store.s.profile.income[0].amount).toBe(before);
  });
});
