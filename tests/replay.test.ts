/* #16: record the model's replies with LLM_REPLAY=record, play them back with LLM_REPLAY=replay. No network: the
 * provider is a fake, and recordings go to a temporary folder. */
import Anthropic from '@anthropic-ai/sdk';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { handleCoach, resetReplay, type CreateMessage } from '../server/coach';
import { isConfigured, readConfig } from '../server/config';
import { DEFAULT_RECORDING, requestKey, type Recording } from '../server/replay';
import type { CoachMessage } from '../shared/coach-api';

beforeEach(() => resetReplay());

const user = (text: string): CoachMessage => ({ role: 'user', content: [{ type: 'text', text: '[app] Topic: Overview' }, { type: 'text', text }] });
const body = (messages: CoachMessage[]) => JSON.stringify({ messages });
const answer = (text: string): Anthropic.Message => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'qwen3.7-plus', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
} as unknown as Anthropic.Message);
const tmpFile = () => join(mkdtempSync(join(tmpdir(), 'replay-')), 'demo.json');
const env = (mode: string, file: string, key = true) => readConfig({ LLM_REPLAY: mode, LLM_REPLAY_FILE: file, ...(key && { LLM_API_KEY: 'test-key', LLM_MODEL: 'qwen3.7-plus' }) });
const text = (r: { body: unknown }) => (r.body as { content: { text: string }[] }).content[0].text;

describe('configuration', () => {
  it('reads LLM_REPLAY and the recording file; anything else means off', () => {
    expect(readConfig({}).replay).toBeUndefined();
    expect(readConfig({ LLM_REPLAY: 'Replay' }).replay).toBe('replay');
    expect(readConfig({ LLM_REPLAY: 'record' }).replay).toBe('record');
    expect(readConfig({ LLM_REPLAY: 'yes' }).replay).toBeUndefined();
    expect(readConfig({}).replayFile).toBe(DEFAULT_RECORDING);
  });
  it('replay needs no key; recording still does', () => {
    expect(isConfigured(readConfig({ LLM_REPLAY: 'replay' }))).toBe(true);
    expect(isConfigured(readConfig({ LLM_REPLAY: 'record' }))).toBe(false);
  });
});

describe('recording', () => {
  it('calls the provider as usual and appends each request and reply to the file', async () => {
    const file = tmpFile(), c = env('record', file);
    const replies = ['Hi! How can I help?', 'You have $700 a month for purchases.'];
    let n = 0;
    const create: CreateMessage = async () => answer(replies[n++]);
    const first = [user('Hi')];
    const second = [...first, { role: 'assistant', content: [{ type: 'text', text: replies[0] }] } as CoachMessage, user('How much can I spend?')];
    expect(text(await handleCoach('POST', body(first), c, create))).toBe(replies[0]);
    expect(text(await handleCoach('POST', body(second), c, create))).toBe(replies[1]);
    const rec = JSON.parse(readFileSync(file, 'utf8')) as Recording;
    expect(rec).toMatchObject({ version: 1, model: 'qwen3.7-plus' });
    expect(rec.turns.map(t => [t.key, t.said])).toEqual([[requestKey(first), 'Hi'], [requestKey(second), 'How much can I spend?']]);
    expect(rec.turns[1].reply.content).toEqual([{ type: 'text', text: replies[1] }]);
    // the key never goes into the recording
    expect(readFileSync(file, 'utf8')).not.toContain('test-key');
  });
});

describe('replay', () => {
  const a = [user('Hi')], b = [user('Can I afford all three?')], c2 = [user('What about option D?')];
  function recording(file: string) {
    const turns = [[a, 'A'], [b, 'B'], [c2, 'C']].map(([m, t]) => ({ key: requestKey(m as CoachMessage[]), said: '', reply: { content: [{ type: 'text' as const, text: t as string }], stop_reason: 'end_turn', model: 'qwen3.7-plus' } }));
    writeFileSync(file, JSON.stringify({ version: 1, model: 'qwen3.7-plus', recordedAt: '2026-11-02T00:00:00Z', turns }));
  }
  const never: CreateMessage = async () => { throw new Error('the provider must not be called in replay'); };

  it('says it is a replay and which model was recorded', async () => {
    const file = tmpFile(); recording(file);
    expect((await handleCoach('GET', undefined, env('replay', file, false))).body).toEqual({ enabled: true, model: 'qwen3.7-plus', maxToolRounds: 6, replay: 'replay' });
  });

  it('answers each request with the reply recorded for it, without calling the provider', async () => {
    const file = tmpFile(), c = env('replay', file, false); recording(file);
    expect(text(await handleCoach('POST', body(b), c, never))).toBe('B');
    expect(text(await handleCoach('POST', body(a), c, never))).toBe('A');
  });

  it('off script: plays the next recorded reply in order; when they run out, fails like an unavailable provider', async () => {
    const file = tmpFile(), c = env('replay', file, false); recording(file);
    expect(text(await handleCoach('POST', body(a), c, never))).toBe('A');
    expect(text(await handleCoach('POST', body([user('Something else')]), c, never))).toBe('B');
    expect(text(await handleCoach('POST', body([user('Another')]), c, never))).toBe('C');
    const r = await handleCoach('POST', body([user('And another')]), c, never);
    expect(r).toMatchObject({ status: 502, body: { error: { type: 'upstream' } } });
  });

  it('starting the demo again plays the recording from the top', async () => {
    const file = tmpFile(), c = env('replay', file, false); recording(file);
    for (const m of [a, b, c2]) await handleCoach('POST', body(m), c, never);
    expect(text(await handleCoach('POST', body(a), c, never))).toBe('A');
    expect(text(await handleCoach('POST', body(b), c, never))).toBe('B');
  });

  it('a missing recording turns the AI coach off instead of crashing', async () => {
    const c = env('replay', join(tmpdir(), 'no-such-dir', 'demo.json'), false);
    expect((await handleCoach('GET', undefined, c)).body).toMatchObject({ enabled: false, model: null, replay: 'replay' });
    expect(await handleCoach('POST', body(a), c, never)).toMatchObject({ status: 503, body: { error: { type: 'not_configured' } } });
  });
});
