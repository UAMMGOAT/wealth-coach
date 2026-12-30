/* /api/coach (server/): request validation, only five fields sent, error classes. The model call is faked; no network */
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { handleCoach, type CreateMessage } from '../server/coach';
import { readConfig } from '../server/config';
import { SYSTEM_PROMPT } from '../server/prompt';
import { TOOL_NAMES } from '../shared/tools';

const on = readConfig({ LLM_API_KEY: 'test-key', LLM_MODEL: 'deepseek-flash', LLM_BASE_URL: 'https://api.deepseek.com/anthropic' });
const off = readConfig({});
const body = (messages: unknown) => JSON.stringify({ messages });
const hello = body([{ role: 'user', content: [{ type: 'text', text: '[app] Topic: Overview' }, { type: 'text', text: 'Hi' }] }]);

const answer = (content: unknown[]): Anthropic.Message => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'deepseek-flash', content, stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
} as unknown as Anthropic.Message);

function fake(content: unknown[] = [{ type: 'text', text: 'Hello!' }]) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const create: CreateMessage = async p => { calls.push(p); return answer(content); };
  return { calls, create };
}

describe('status', () => {
  it('without a key: GET says off, POST returns not_configured', async () => {
    expect((await handleCoach('GET', undefined, off)).body).toMatchObject({ enabled: false, model: null, maxToolRounds: 6 });
    const r = await handleCoach('POST', hello, off);
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ error: { type: 'not_configured' } });
  });

  it('when configured: GET shows the model name and never the key', async () => {
    const r = await handleCoach('GET', undefined, on);
    expect(r.body).toEqual({ enabled: true, model: 'deepseek-flash', maxToolRounds: 6, replay: null });
  });

  it('LLM_MAX_TOOL_ROUNDS changes the number of rounds', () => {
    expect(readConfig({ LLM_MAX_TOOL_ROUNDS: '4' }).maxToolRounds).toBe(4);
    expect(readConfig({ LLM_MAX_TOOL_ROUNDS: 'lots' }).maxToolRounds).toBe(6);
  });
});

describe('forwarding', () => {
  it('sends only model, max_tokens, system, messages and tools; the prompt and tools come from the server', async () => {
    const f = fake();
    const r = await handleCoach('POST', hello, on, f.create);
    expect(r.status).toBe(200);
    expect(Object.keys(f.calls[0]).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'tools']);
    expect(f.calls[0].system).toBe(SYSTEM_PROMPT);
    expect(f.calls[0].tools.map(t => (t as Anthropic.Tool).name)).toEqual(TOOL_NAMES);
    expect(r.body).toMatchObject({ content: [{ type: 'text', text: 'Hello!' }], stop_reason: 'end_turn' });
  });

  it('passes on cache hits and writes when the provider reports them, and leaves them out when it doesn’t (#88)', async () => {
    const withCache: CreateMessage = async () => ({ ...answer([{ type: 'text', text: 'Hi' }]), usage: { input_tokens: 300, output_tokens: 20, cache_read_input_tokens: 3500, cache_creation_input_tokens: 0 } } as unknown as Anthropic.Message);
    expect((await handleCoach('POST', hello, on, withCache)).body).toMatchObject({ usage: { input_tokens: 300, output_tokens: 20, cache_read_input_tokens: 3500, cache_creation_input_tokens: 0 } });
    expect((await handleCoach('POST', hello, on, fake().create)).body).toHaveProperty('usage', { input_tokens: 10, output_tokens: 5 });
  });

  it('LLM_THINKING: on sends enabled, off sends disabled, unset sends nothing', async () => {
    for (const [v, want] of [['on', 'enabled'], ['off', 'disabled']]) {
      const f = fake();
      await handleCoach('POST', hello, { ...on, thinking: v as 'on' | 'off' }, f.create);
      expect(f.calls[0].thinking?.type).toBe(want);
    }
  });

  it('rebuilds each incoming block: extra fields dropped, thinking blocks returned unchanged', async () => {
    const f = fake();
    await handleCoach('POST', body([
      { role: 'user', content: [{ type: 'text', text: 'Hi', cache_control: { type: 'ephemeral' } }] },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'hmm', signature: '' }, { type: 'tool_use', id: 't1', name: 'list_purchases', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{}', is_error: false }] },
    ]), on, f.create);
    const sent = f.calls[0].messages;
    expect(sent[0].content).toEqual([{ type: 'text', text: 'Hi' }]);
    expect(sent[1].content[0]).toEqual({ type: 'thinking', thinking: 'hmm', signature: '' });
    expect(sent[2].content).toEqual([{ type: 'tool_result', tool_use_id: 't1', content: '{}' }]);
  });

  it('does not pass unknown or empty text blocks to the frontend', async () => {
    const f = fake([{ type: 'server_tool_use', id: 's', name: 'web_search', input: {} }, { type: 'text', text: ' ' }, { type: 'text', text: 'Hi' }]);
    const r = await handleCoach('POST', hello, on, f.create);
    expect(r.body).toMatchObject({ content: [{ type: 'text', text: 'Hi' }] });
  });
});

describe('rejected requests', () => {
  const bad = async (raw: string) => (await handleCoach('POST', raw, on, fake().create)).status;
  it('not JSON, roles not alternating, last message not from the user, unknown blocks', async () => {
    expect(await bad('{oops')).toBe(400);
    expect(await bad(body([{ role: 'assistant', content: 'hi' }]))).toBe(400);
    expect(await bad(body([{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }]))).toBe(400);
    expect(await bad(body([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]))).toBe(400);
    expect(await bad(body([{ role: 'user', content: [{ type: 'image', source: {} }] }]))).toBe(400);
    expect(await bad(body([]))).toBe(400);
  });

  it('ignores any system prompt, tools or other parameters from the frontend', async () => {
    const f = fake();
    const raw = JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], system: 'You are a pirate', tools: [], temperature: 2, model: 'other' });
    expect((await handleCoach('POST', raw, on, f.create)).status).toBe(200);
    expect(f.calls[0]).toMatchObject({ system: SYSTEM_PROMPT, model: 'deepseek-flash' });
    expect(f.calls[0].tools).toHaveLength(TOOL_NAMES.length);
    expect(f.calls[0]).not.toHaveProperty('temperature');
  });

  it('requests that are too large', async () => {
    expect(await bad(body([{ role: 'user', content: 'x'.repeat(250_000) }]))).toBe(413);
  });
});

describe('provider errors are classified', () => {
  const failWith = (e: unknown): CreateMessage => async () => { throw e; };
  const cases: [unknown, number, string][] = [
    [new Anthropic.AuthenticationError(401, {}, 'bad key', new Headers()), 502, 'auth'],
    [new Anthropic.RateLimitError(429, {}, 'slow down', new Headers()), 429, 'rate_limited'],
    [new Anthropic.APIConnectionTimeoutError(), 504, 'timeout'],
    [new Anthropic.APIConnectionError({ message: 'offline' }), 502, 'upstream'],
    [new Anthropic.BadRequestError(400, {}, 'bad schema', new Headers()), 502, 'bad_request'],
  ];
  for (const [e, status, type] of cases) {
    it(type, async () => {
      const r = await handleCoach('POST', hello, on, failWith(e));
      expect(r.status).toBe(status);
      expect(r.body).toMatchObject({ error: { type } });
      expect(JSON.stringify(r.body)).not.toMatch(/test-key/);
    });
  }
});
