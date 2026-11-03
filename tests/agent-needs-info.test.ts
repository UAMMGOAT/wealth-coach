/* #51: with incomplete data, the AI coach asks for the missing value instead of the app cutting it off. Tools return
 * needs_info with what's missing, the model's fill-in card can be applied, and then the model picks up the question.
 * The model is a fake answering through a stubbed fetch; the rule-based flow and the button/card blocking don't change. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { App } from '../src/legacy/app';
import { $t } from '../src/legacy/i18n';
import { inspectFinancialData } from '../src/legacy/data-contract';
import { Agent } from '../src/agent';
import { handlers, missingInfo, needsInfoResult } from '../src/agent/tools';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const noDebtPayment = (s: State) => { s.profile.debts[0].monthly = null; };
const ctx = (s: State) => ({ state: s, assume: null });

describe('tools on incomplete data', () => {
  it('missingInfo says what is missing in words, and how propose_change can fill it in', () => {
    const s = confirmedFamily();
    noDebtPayment(s);
    s.purchases.find(p => p.id === 'trip').price = null;
    expect(missingInfo(s)).toEqual([
      { field: 'debts.0.monthly', what: 'Car loan: monthly payment', missing: true, fill_with: { field: 'debt_payment', debt_id: 'b1' } },
      { field: 'purchases.trip.price', what: 'Family trip: price', missing: true, fill_with: { field: 'purchase_price', purchase_id: 'trip' } },
    ]);
    expect(needsInfoResult(s)).toMatchObject({ status: 'needs_info', missing: [{ field: 'debts.0.monthly' }, { field: 'purchases.trip.price' }] });
  });

  it('propose_change can fill in the missing value: a fill-in card, applicable while the data is incomplete', () => {
    const s = confirmedFamily();
    noDebtPayment(s);
    const r = handlers.propose_change({ title: 'Add the car loan payment', changes: [{ field: 'debt_payment', debt_id: 'b1', amount: 400 }] }, ctx(s));
    expect(r.result).toMatchObject({ complete_after: true, still_missing: [], saved: false });
    expect(r.cards).toEqual([expect.objectContaining({ type: 'adjust', group: 'ai', fills: true, changes: [expect.objectContaining({ op: 'path', path: 'debts.0.monthly', to: 400 })] })]);
    expect(s.profile.debts[0].monthly).toBeNull();
  });

  it('preview_change on incomplete data says whether it completes it, instead of failing', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').monthly = null;
    const r = handlers.preview_change({ changes: [{ field: 'purchase_monthly_cost', purchase_id: 'robot', amount: 0 }] }, ctx(s));
    expect(r.result).toMatchObject({ fills_missing_data: true, complete_after: true, saved: false });
  });
});

describe('in the app with the AI coach on', () => {
  type Reply = { content: unknown[]; stop_reason: string };
  const text = (t: string): Reply => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
  const tool = (name: string, input: unknown, id: string): Reply => ({ content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' });

  async function setup(replies: Reply[], edit: (s: State) => void, enabled = true) {
    const sent: { messages: { role: string; content: { type: string; text?: string; content?: string }[] }[] }[] = [];
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('document', { getElementById: () => null });
    vi.stubGlobal('fetch', async (_url: string, init?: { method?: string; body?: string }) => {
      if (!init || init.method !== 'POST') return Response.json({ enabled, model: enabled ? 'fake' : null, maxToolRounds: 6 });
      sent.push(JSON.parse(init.body));
      const r = replies.shift();
      if (!r) return Response.json({ error: { type: 'upstream', message: 'no more replies' } }, { status: 502 });
      return Response.json({ ...r, model: 'fake' });
    });
    vi.spyOn(App, 'points').mockImplementation(() => true);
    vi.spyOn(App, 'showTab').mockImplementation(() => {});
    Store.init();
    const s = confirmedFamily();
    s.onboarded = true;
    edit(s);
    Store.set(st => { Object.assign(st, s); });
    await Agent.init();
    return sent;
  }
  const msgs = () => Store.s.threads.overview.messages;
  const toolResults = (m: { messages: { content: { type: string; content?: string }[] }[] }) =>
    m.messages.flatMap(x => x.content).filter(b => b.type === 'tool_result').map(b => b.content).join('\n');

  it('asks for the missing value, fills it in with a card, then answers the question asked before', async () => {
    const sent = await setup([
      tool('get_financial_snapshot', {}, 't1'),
      text('Before I can check that: how much is your car loan payment each month?'),
      tool('propose_change', { title: 'Add the car loan payment', changes: [{ field: 'debt_payment', debt_id: 'b1', amount: 400 }] }, 't2'),
      text('Here it is — confirm the card and I’ll check the trip.'),
      tool('get_financial_snapshot', {}, 't3'),
      text('Thanks, everything is filled in. Yes, the trip fits on its own.'),
    ], noDebtPayment);
    expect(Agent.enabled()).toBe(true);

    Coach.text('Can we afford the trip?', { ai: true });
    await vi.waitFor(() => expect(msgs().some(m => m.ai && /car loan payment/.test(m.text))).toBe(true), { timeout: 20_000 });
    // the model got needs_info, not an error, and the app didn't cut in with its own data prompt
    expect(toolResults(sent[1])).toContain('"status":"needs_info"');
    expect(toolResults(sent[1])).toContain('"debt_id":"b1"');
    expect(msgs().some(m => m.text === $t('dataQuality.incomplete'))).toBe(false);

    Coach.text('It’s 400 a month', { ai: true });
    await vi.waitFor(() => expect(msgs().some(m => m.card?.type === 'adjust' && m.card.fills)).toBe(true), { timeout: 20_000 });
    expect(Store.s.profile.debts[0].monthly).toBeNull();   // nothing written until the user clicks

    const card = msgs().find(m => m.card?.type === 'adjust');
    Coach.cardOp({ dataset: { t: 'overview', m: card.id, op: 'adjust-ok' } });
    expect(Store.s.profile.debts[0].monthly).toBe(400);
    expect(inspectFinancialData(Store.s).status).toBe('ready');
    await vi.waitFor(() => expect(msgs().some(m => m.ai && /trip fits/.test(m.text))).toBe(true), { timeout: 20_000 });
    const resumed = sent[4].messages.at(-1).content.map(b => b.text).join(' ');
    expect(resumed).toContain('the data is complete now');
  }, 60_000);

  it('the rule-based coach still shows the data prompt, and buttons and cards are still blocked', async () => {
    await setup([], noDebtPayment, false);
    expect(Agent.enabled()).toBe(false);
    Coach.text('Can we afford the trip?', { ai: true });
    await Coach.post('overview', []);
    expect(msgs().filter(m => m.text === $t('dataQuality.incomplete'))).toHaveLength(1);
    Coach.act('overview', 'compare');
    await Coach.post('overview', []);
    expect(Store.s.threads.purchase).toBeUndefined();
  });
});
