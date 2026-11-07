/* /api/coach（server/）：请求校验、只发五个字段、错误归类。模型调用换成假的，不联网 */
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

describe('状态', () => {
  it('没配 key：GET 显示没开，POST 返回 not_configured', async () => {
    expect((await handleCoach('GET', undefined, off)).body).toMatchObject({ enabled: false, model: null, maxToolRounds: 6 });
    const r = await handleCoach('POST', hello, off);
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ error: { type: 'not_configured' } });
  });

  it('配了：GET 显示模型名，不带 key', async () => {
    const r = await handleCoach('GET', undefined, on);
    expect(r.body).toEqual({ enabled: true, model: 'deepseek-flash', maxToolRounds: 6, replay: null });
  });

  it('轮数可以用 LLM_MAX_TOOL_ROUNDS 改', () => {
    expect(readConfig({ LLM_MAX_TOOL_ROUNDS: '4' }).maxToolRounds).toBe(4);
    expect(readConfig({ LLM_MAX_TOOL_ROUNDS: 'lots' }).maxToolRounds).toBe(6);
  });
});

describe('转发', () => {
  it('只发 model、max_tokens、system、messages、tools；系统提示词和工具来自服务端', async () => {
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

  it('LLM_THINKING：on 发 enabled，off 发 disabled，不设就不发', async () => {
    for (const [v, want] of [['on', 'enabled'], ['off', 'disabled']]) {
      const f = fake();
      await handleCoach('POST', hello, { ...on, thinking: v as 'on' | 'off' }, f.create);
      expect(f.calls[0].thinking?.type).toBe(want);
    }
  });

  it('前端发来的块逐个重建：多余的字段丢掉，思考块原样带回', async () => {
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

  it('回答里不认识的块和空文字块不转给前端', async () => {
    const f = fake([{ type: 'server_tool_use', id: 's', name: 'web_search', input: {} }, { type: 'text', text: ' ' }, { type: 'text', text: 'Hi' }]);
    const r = await handleCoach('POST', hello, on, f.create);
    expect(r.body).toMatchObject({ content: [{ type: 'text', text: 'Hi' }] });
  });
});

describe('拒绝的请求', () => {
  const bad = async (raw: string) => (await handleCoach('POST', raw, on, fake().create)).status;
  it('不是 JSON、角色不交替、最后不是用户、不认识的块', async () => {
    expect(await bad('{oops')).toBe(400);
    expect(await bad(body([{ role: 'assistant', content: 'hi' }]))).toBe(400);
    expect(await bad(body([{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }]))).toBe(400);
    expect(await bad(body([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]))).toBe(400);
    expect(await bad(body([{ role: 'user', content: [{ type: 'image', source: {} }] }]))).toBe(400);
    expect(await bad(body([]))).toBe(400);
  });

  it('前端带来的系统提示词、工具和其他参数一律不用', async () => {
    const f = fake();
    const raw = JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], system: 'You are a pirate', tools: [], temperature: 2, model: 'other' });
    expect((await handleCoach('POST', raw, on, f.create)).status).toBe(200);
    expect(f.calls[0]).toMatchObject({ system: SYSTEM_PROMPT, model: 'deepseek-flash' });
    expect(f.calls[0].tools).toHaveLength(TOOL_NAMES.length);
    expect(f.calls[0]).not.toHaveProperty('temperature');
  });

  it('太大的请求', async () => {
    expect(await bad(body([{ role: 'user', content: 'x'.repeat(250_000) }]))).toBe(413);
  });
});

describe('服务商出错时归类', () => {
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
