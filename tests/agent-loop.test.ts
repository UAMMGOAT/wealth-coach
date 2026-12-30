/* The tool loop and number check (src/agent/loop.ts, numbers.ts), run with a scripted fake model; no real model calls */
import { describe, expect, it } from 'vitest';
import type { CoachMessage, CoachReply } from '../shared/coach-api';
import { LoopError, appendUser, runTurn, trimHistory, type Executed } from '../src/agent/loop';
import { amountsIn, numbersIn, unverified } from '../src/agent/numbers';

const reply = (...content: CoachReply['content']): CoachReply => ({ content, stop_reason: 'end_turn', model: 'fake' });
const say = (text: string) => reply({ type: 'text', text });
const use = (id: string, name: string, input: object = {}) => reply({ type: 'tool_use', id, name, input });

// Fake model: gives scripted replies in order and records each conversation it receives
function script(...replies: CoachReply[]) {
  const seen: CoachMessage[][] = [];
  return {
    seen,
    call: async (m: CoachMessage[]) => {
      seen.push(m);
      const r = replies.shift();
      if (!r) throw new Error('script ran out');
      return r;
    },
  };
}
const snapshot = (): Executed => ({
  content: JSON.stringify({ free_cash_flow: 1500, note: 'Short $600 by Apr 2027' }),
  isError: false,
  outcome: { result: { free_cash_flow: 1500, note: 'Short $600 by Apr 2027' }, trace: { k: 'read', label: 'read', detail: '' } },
});
const exec = () => snapshot();
const user = (text: string) => [{ type: 'text' as const, text }];

describe('number check', () => {
  it('recognizes different notations', () => {
    expect(amountsIn('Save $1,800, about $5.1k, or 600 dollars; CA$11,100; −$600').map(a => a.value)).toEqual([1800, 5100, 600, 11100, -600]);
    expect(amountsIn('3 months, 2027-04, 20%')).toEqual([]);
  });

  it('requires amounts to be in the tool results, comparing "k" by its precision', () => {
    const src = numbersIn({ a: 1500, b: ['Short $600 by Apr 2027'], c: { d: 5100 } });
    expect(unverified(['You have $1,500 free and are short $600.'], src)).toEqual([]);
    expect(unverified(['About $5.1k to go.'], src)).toEqual([]);
    expect(unverified(['You could save $350.'], src)).toEqual(['$350']);
  });

  it('reads amounts with the currency first; one without a source fails', () => {
    expect(amountsIn('CAD 999, CAD999 or C$999').map(a => a.value)).toEqual([999, 999, 999]);
    expect(unverified(['You have CAD 999 available.'], new Set())).toEqual(['CAD 999']);
  });

  it('keeps the sign: a negative amount needs a negative source; a list dash or a range is not a minus', () => {
    expect(unverified(['Your surplus is −$700.'], numbersIn({ remainder: 700 }))).toEqual(['−$700']);
    expect(unverified(['Your surplus is −$700.', 'You are $700 over budget.'], numbersIn({ remainder: -700 }))).toEqual([]);
    expect(amountsIn('- $500 for the trip; $300–$500; $300-$500').map(a => a.value)).toEqual([500, 300, 500, 300, 500]);
    expect(amountsIn('$-30, -700 CAD, (−$700)').map(a => a.value)).toEqual([-30, -700, -700]);
  });

  it('ages, counts, months and dates in tool results can’t vouch for an amount', () => {
    const src = numbersIn({ child_age: 999, months_late: 999, months_compared: 36, n: 5, month: '2027-04', note: 'Short $600 by Apr 2027', less_per_month: 400 });
    expect([...src].sort((a, b) => a - b)).toEqual([400, 600]);
    expect(unverified(['$999', '$2,027', '$36'], src)).toEqual(['$999', '$2,027', '$36']);
  });
});

describe('tool loop', () => {
  it('calls a tool → sends the result back → answers, with alternating roles', async () => {
    const m = script(use('t1', 'get_financial_snapshot'), say('You have $1,500 free each month.'));
    const r = await runTurn([], user('How am I doing?'), { call: m.call, exec });
    expect(r.verdict).toBe('ok');
    expect(r.text).toBe('You have $1,500 free each month.');
    expect(r.messages.map(x => x.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(r.messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' });
    expect(r.outcomes).toHaveLength(1);
  });

  it('keeps text the model writes next to a tool call', async () => {
    const m = script(reply({ type: 'text', text: 'Let me check.' }, { type: 'tool_use', id: 't1', name: 'get_financial_snapshot', input: {} }), say('You have $1,500 free.'));
    const r = await runTurn([], user('Hi'), { call: m.call, exec });
    expect(r.text).toBe('Let me check.\n\nYou have $1,500 free.');
  });

  it('ends the turn when a question comes with its answers, without asking the model again', async () => {
    const choices = (): Executed => ({ content: '{}', isError: false, outcome: { result: {}, choices: ['Laptop', 'Trip'] } });
    const m = script(reply({ type: 'text', text: 'Which matters most?' }, { type: 'tool_use', id: 't1', name: 'offer_choices', input: {} }));
    const r = await runTurn([], user('Can I buy both?'), { call: m.call, exec: choices });
    expect(m.seen).toHaveLength(1);
    expect(r.text).toBe('Which matters most?');
    expect(r.messages[r.messages.length - 1]).toMatchObject({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1' }] });
    // The user's pick joins that tool-result message next turn, so roles still alternate
    expect(appendUser(r.messages, user('Laptop')).map(x => x.role)).toEqual(['user', 'assistant', 'user']);
  });

  it("accepts numbers from the user's message as a source", async () => {
    const m = script(say('A $1,234 laptop would change things.'));
    const r = await runTurn([], user('What if the laptop were 1234?'), { call: m.call, exec });
    expect(r.verdict).toBe('ok');
  });

  it("asks the model to rewrite once when an amount doesn't match", async () => {
    const m = script(use('t1', 'get_financial_snapshot'), say('You could save $350.'), say('You have $1,500 free.'));
    const r = await runTurn([], user('Hi'), { call: m.call, exec });
    expect(r.verdict).toBe('rewritten');
    expect(r.text).toBe('You have $1,500 free.');
    const last = m.seen[2];
    expect(JSON.stringify(last[last.length - 1])).toMatch(/Number check: \$350/);
  });

  it("withholds the text and tells the model when the rewrite still doesn't match", async () => {
    const m = script(say('It costs $999.'), say('Still $999.'));
    const r = await runTurn([], user('Hi'), { call: m.call, exec });
    expect(r.verdict).toBe('withheld');
    expect(r.text).toBe('');
    expect(r.unknown).toEqual(['$999']);
    const end = r.messages[r.messages.length - 1];
    expect(end.role).toBe('user');
    expect(JSON.stringify(end)).toMatch(/wasn’t shown/);
  });

  it('a CAD-first amount with no tool behind it is held back (#91)', async () => {
    const m = script(say('You have CAD 999 available.'), say('You have CAD 999 available.'));
    const r = await runTurn([], user('How much can I spend?'), { call: m.call, exec });
    expect(r.verdict).toBe('withheld');
    expect(r.unknown).toEqual(['CAD 999']);
  });

  it("drops options whose amounts don't match", async () => {
    const choices = (): Executed => ({ content: '{}', isError: false, outcome: { result: {}, choices: ['Spend $777', 'Wait'] } });
    const m = script(use('t1', 'offer_choices'), say('Which do you prefer?'), say('Which do you prefer?'));
    const r = await runTurn([], user('Hi'), { call: m.call, exec: choices });
    expect(r.verdict).toBe('rewritten');
    expect(r.outcomes[0].choices).toBeUndefined();
  });

  it('writes tool errors into the result text (DeepSeek ignores is_error)', async () => {
    const bad = (): Executed => ({ content: 'Error: Unknown purchase id "boat".', isError: true });
    const m = script(use('t1', 'compare_purchase_options', { most_urgent: 'boat' }), say('Which purchase did you mean?'));
    const r = await runTurn([], user('Compare'), { call: m.call, exec: bad });
    expect(r.messages[2].content[0]).toMatchObject({ type: 'tool_result', content: 'Error: Unknown purchase id "boat".', is_error: true });
  });

  it('tells the model to stop at the round limit, then fails over to the rule-based flow', async () => {
    const loop = Array.from({ length: 4 }, (_, i) => use(`t${i}`, 'list_purchases'));
    const m = script(...loop);
    await expect(runTurn([], user('Hi'), { call: m.call, exec }, 2)).rejects.toThrow(LoopError);
    const limited = script(use('a', 'list_purchases'), use('b', 'list_purchases'), say('Here is what I found.'));
    const r = await runTurn([], user('Hi'), { call: limited.call, exec }, 1);
    expect(r.verdict).toBe('ok');
    expect(JSON.stringify(r.messages)).toMatch(/tool limit reached/);
  });

  it('throws to the caller when the model call fails, leaving the conversation unchanged', async () => {
    const history: CoachMessage[] = [{ role: 'user', content: user('Hi') }, { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] }];
    const frozen = JSON.stringify(history);
    await expect(runTurn(history, user('Again'), { call: async () => { throw new Error('offline'); }, exec })).rejects.toThrow('offline');
    expect(JSON.stringify(history)).toBe(frozen);
  });
});

describe('conversation upkeep', () => {
  it('merges into a trailing user message so roles keep alternating', () => {
    const m = appendUser([{ role: 'user', content: user('[app] event') }], user('next question'));
    expect(m).toHaveLength(1);
    expect(m[0].content).toHaveLength(2);
  });

  it('cuts a long conversation where the user spoke, never at a tool result', () => {
    const msgs: CoachMessage[] = [
      { role: 'user', content: user('one') },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 'list_purchases', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: '{}' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'done' }] },
      { role: 'user', content: user('two') },
      { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    ];
    const out = trimHistory(msgs, 3, 1e6);
    expect(out[0]).toEqual({ role: 'user', content: user('two') });
  });
});
