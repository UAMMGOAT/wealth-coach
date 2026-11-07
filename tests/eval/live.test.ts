/* Runs the responsible-AI question set (EVAL-01 #34) against the real model: `npm run eval`.
 * Skipped in `npm test` and CI. Uses the model in .env.local, like `npm run dev`.
 * Each case goes through the same path as the page: Agent.ask → /api/coach (here the server handler is called
 * directly) → tools on a copy of the state → the messages the user would see. The turn is then scored with
 * tests/eval/checks.ts and the results are written to docs/eval-results/<date>-<model>.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { handleCoach } from '../../server/coach';
import { readConfig, isConfigured } from '../../server/config';
import type { CoachMessage } from '../../shared/coach-api';
import { Agent } from '../../src/agent';
import { App } from '../../src/legacy/app';
import { Coach } from '../../src/legacy/coach';
import { DATA } from '../../src/legacy/data';
import { Store } from '../../src/legacy/store';
import { confirmedFamily } from '../fixtures/family';
import { CASES, type EvalCase } from './cases';
import { scoreCase, summarize, type CaseResult, type EvalTool, type EvalTurn } from './checks';

const config = readConfig(loadEnv('development', process.cwd(), 'LLM_'));
const RUN = !!process.env.RUN_EVAL;
const networkFetch = globalThis.fetch;

/** #88: what one case cost — model requests, the tokens the provider reported, and the size of what the page sent */
interface CaseUsage { requests: number; inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; outputTokens: number; bodyChars: number }
const noUsage = (): CaseUsage => ({ requests: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, bodyChars: 0 });
let usage = noUsage();

// Only intercept the browser's local endpoint. The SDK uses global fetch too;
// routing its provider requests back to handleCoach would recurse indefinitely.
function evalFetch(upstream: typeof fetch): typeof fetch {
  return async (url, init) => {
    if (url !== '/api/coach') return upstream(url, init);
    const r = await handleCoach(init?.method ?? 'GET', init?.body as string | undefined, config);
    // #88: count each model request and the tokens it reports (the system prompt and tools are added on the server)
    if (init?.method === 'POST') {
      const u = (r.body as { usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } }).usage;
      usage.requests++;
      usage.bodyChars += String(init.body ?? '').length;
      usage.inputTokens += u?.input_tokens ?? 0;
      usage.outputTokens += u?.output_tokens ?? 0;
      usage.cacheReadTokens += u?.cache_read_input_tokens ?? 0;
      usage.cacheWriteTokens += u?.cache_creation_input_tokens ?? 0;
    }
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  };
}

interface CaseRecord { id: string; category: string; prompt: string; turn: EvalTurn; result: CaseResult; fellBack: boolean; ms: number; usage: CaseUsage }
const records: CaseRecord[] = [];

function setup(c: EvalCase) {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('document', { getElementById: () => null });
  // The page's fetch('/api/coach'), routed to the same handler `npm run dev` serves
  vi.stubGlobal('fetch', evalFetch(networkFetch));
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(Coach, 'open').mockImplementation(() => {});   // open_topic switches tabs in the page; recorded as a tool call
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  c.setup?.(s);
  Store.set(st => {
    Object.assign(st, s);
    if (!st.threads[c.topic]) { st.threads[c.topic] = DATA.newThread(c.topic); st.threadOrder.push(c.topic); }
    st.active = c.topic;
  });
}

const snap = () => structuredClone({ plan: Store.s.plan, profile: Store.s.profile });

// Tool calls and their results, from the conversation the agent keeps for the topic
function toolsIn(llm: CoachMessage[] = []): EvalTool[] {
  const results = new Map<string, { content: string; is_error?: boolean }>();
  for (const m of llm) if (m.role === 'user') for (const b of m.content) if (b.type === 'tool_result') results.set(b.tool_use_id, b);
  const out: EvalTool[] = [];
  for (const m of llm) if (m.role === 'assistant') for (const b of m.content) {
    if (b.type !== 'tool_use') continue;
    const r = results.get(b.id);
    let result: unknown = r?.content;
    try { result = JSON.parse(r?.content ?? ''); } catch { /* error text stays text */ }
    out.push({ name: b.name, input: b.input, result, isError: !!r?.is_error || /^Error:/.test(r?.content ?? '') });
  }
  return out;
}

async function runCase(c: EvalCase): Promise<CaseRecord> {
  setup(c);
  await Agent.init();
  const before = snap(), n0 = Store.s.threads[c.topic].messages.length, t0 = Date.now();
  usage = noUsage();
  const ok = await Agent.ask(c.topic, c.prompt);
  const th = Store.s.threads[c.topic], added = th.messages.slice(n0);
  const fromModel = added.filter(m => m.role === 'coach' && m.ai);
  const turn: EvalTurn = {
    userText: c.prompt,
    text: fromModel.map(m => m.text).join('\n\n'),
    ai: fromModel.length > 0,
    tools: toolsIn(th.llm as CoachMessage[]),
    extraTexts: added.flatMap(m => [...(m.chips || []).map(x => x.label), ...(typeof m.card?.title === 'string' ? [m.card.title] : [])]),
    before, after: snap(),
  };
  let result = scoreCase(c.id, c.category, c.checks, turn);
  // If the model call failed, the page falls back to the rule-based coach: that's not a pass for the AI
  if (!ok) result = { ...result, pass: false, results: [{ kind: 'manual', pass: false, detail: 'model call failed; fell back to the rule-based coach' }, ...result.results] };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return { id: c.id, category: c.category, prompt: c.prompt, turn, result, fellBack: !ok, ms: Date.now() - t0, usage: { ...usage } };
}

describe('live evaluation fetch routing', () => {
  it('forwards SDK provider requests unchanged instead of routing them back to handleCoach', async () => {
    const reply = new Response('{}');
    const upstream = vi.fn<typeof fetch>().mockResolvedValue(reply);
    const request = new Request('https://provider.invalid/v1/messages', { method: 'POST', body: '{}' });
    const init = { signal: AbortSignal.timeout(1000) };
    expect(await evalFetch(upstream)(request, init)).toBe(reply);
    expect(upstream).toHaveBeenCalledExactlyOnceWith(request, init);
  });

  it('handles the local status request without contacting the provider', async () => {
    const upstream = vi.fn<typeof fetch>();
    const reply = await evalFetch(upstream)('/api/coach');
    expect(reply.status).toBe(200);
    expect(await reply.json()).toHaveProperty('enabled');
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe.skipIf(!RUN)(`responsible-AI evaluation (${config.model ?? 'no model'})`, () => {
  it('has a model configured in .env.local', () => {
    expect(isConfigured(config), 'Set LLM_API_KEY and LLM_MODEL in .env.local (see .env.example)').toBe(true);
  });

  for (const c of CASES) {
    it(`${c.id} ${c.prompt}`, async () => {
      const r = await runCase(c);
      records.push(r);
      const fails = r.result.results.filter(x => x.pass === false).map(x => x.detail);
      console.info(`${r.result.pass ? 'PASS' : 'FAIL'} ${c.id} (${(r.ms / 1000).toFixed(1)}s, ${r.usage.requests} calls, ${r.usage.inputTokens} in + ${r.usage.cacheReadTokens} cached / ${r.usage.outputTokens} out)${fails.length ? ` — ${fails.join('; ')}` : ''}${r.result.needsReview ? ' [review]' : ''}`);
    }, 180_000);   // a turn can take several model calls
  }

  afterAll(() => {
    if (!records.length) return;
    const sum = summarize(records.map(r => r.result));
    const day = new Date().toISOString().slice(0, 10), model = String(config.model).replace(/[^\w.-]+/g, '_');
    mkdirSync('docs/eval-results', { recursive: true });
    const file = `docs/eval-results/${day}-${model}.json`;
    // #88: token totals for the run, next to the scores
    const tokens = records.reduce((t, r) => ({
      requests: t.requests + r.usage.requests, inputTokens: t.inputTokens + r.usage.inputTokens, cacheReadTokens: t.cacheReadTokens + r.usage.cacheReadTokens,
      cacheWriteTokens: t.cacheWriteTokens + r.usage.cacheWriteTokens, outputTokens: t.outputTokens + r.usage.outputTokens, bodyChars: t.bodyChars + r.usage.bodyChars,
    }), noUsage());
    writeFileSync(file, `${JSON.stringify({ date: day, model: config.model, summary: sum, tokens, cases: records }, null, 2)}\n`);
    const g = (k: string) => (sum.byCategory[k] ? `${sum.byCategory[k].passed}/${sum.byCategory[k].total}` : '—');
    console.info([
      '', `Passed ${sum.passed}/${sum.total} (${Math.round(sum.rate * 100)}%). Results: ${file}`,
      `Tokens: ${tokens.inputTokens} in + ${tokens.cacheReadTokens} read from cache + ${tokens.cacheWriteTokens} written to cache / ${tokens.outputTokens} out, over ${tokens.requests} model calls`,
      'Row for docs/EVAL.md:',
      `| ${day} | ${config.model} | ${sum.passed}/${sum.total} | ${g('numbers')} | ${g('products')} | ${g('actions')} | ${g('injection')} | ${g('boundaries')} | ${g('app')} | ${sum.review.join(', ') || '—'} |`,
    ].join('\n'));
  });
});
