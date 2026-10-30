/* 小小的我 —— /api/coach：校验对话，加上固定的系统提示词和工具定义，转给模型服务商
 * 请求只发 model、max_tokens、system、messages、tools（设了 LLM_THINKING 才加 thinking），三家服务商通用。
 * 服务端不存数据，工具在浏览器里执行（D-05）。和框架无关：本地开发由 vite-plugin.ts 调用，部署由 api/coach.ts 调用。
 */
import Anthropic from '@anthropic-ai/sdk';
import { LIMITS, type CoachError, type CoachErrorType, type CoachMessage, type CoachReply, type CoachStatus } from '../shared/coach-api.ts';
import { modelTools } from '../shared/tools.ts';
import { isConfigured, type CoachConfig } from './config.ts';
import { SYSTEM_PROMPT } from './prompt.ts';
import { RequestError, cleanReply, parseCoachRequest } from './validate.ts';

const MAX_TOKENS = 8192;        // 回答很短；部分模型把思考也算在里面，留足余量
const THINKING_BUDGET = 4096;   // LLM_THINKING=on 时；DeepSeek 忽略这个值
const TIMEOUT_MS = 45_000;

export interface CoachResponse { status: number; body: CoachReply | CoachError | CoachStatus }
export type CreateMessage = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

let cached: { key: string; create: CreateMessage } | null = null;
function sdkCreate(c: CoachConfig): CreateMessage {
  const key = `${c.baseURL}|${c.apiKey}`;
  if (cached?.key !== key) {
    const client = new Anthropic({ apiKey: c.apiKey, baseURL: c.baseURL, timeout: TIMEOUT_MS, maxRetries: 1 });
    cached = { key, create: params => client.messages.create(params) };
  }
  return cached.create;
}

export function buildParams(messages: CoachMessage[], c: CoachConfig): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: c.model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages: messages as Anthropic.MessageParam[],
    tools: modelTools(),
    ...(c.thinking === 'on' && { thinking: { type: 'enabled', budget_tokens: THINKING_BUDGET } }),
    ...(c.thinking === 'off' && { thinking: { type: 'disabled' } }),
  };
}

const fail = (status: number, type: CoachErrorType, message: string): CoachResponse => ({ status, body: { error: { type, message } } });

// 先具体后笼统；返回给页面的说明里不带 key
function upstreamError(e: unknown): CoachResponse {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return fail(502, 'auth', 'The model provider rejected the API key');
  if (e instanceof Anthropic.RateLimitError) return fail(429, 'rate_limited', 'The model provider is limiting requests; try again shortly');
  if (e instanceof Anthropic.APIConnectionTimeoutError) return fail(504, 'timeout', 'The model provider took too long to answer');
  if (e instanceof Anthropic.APIConnectionError) return fail(502, 'upstream', 'Could not reach the model provider');
  if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.UnprocessableEntityError) return fail(502, 'bad_request', `The model provider rejected the request: ${e.message}`);
  if (e instanceof Anthropic.APIError) return fail(502, 'upstream', `The model provider returned an error (${e.status ?? 'no status'})`);
  console.error('[coach]', e);
  return fail(500, 'upstream', 'Unexpected server error');
}

/** GET 返回是否已配置；POST 转发一轮对话。create 只在测试里替换 */
export async function handleCoach(method: string, rawBody: string | undefined, c: CoachConfig, create?: CreateMessage): Promise<CoachResponse> {
  if (method === 'GET') {
    return { status: 200, body: { enabled: isConfigured(c), model: isConfigured(c) ? c.model : null, maxToolRounds: c.maxToolRounds } };
  }
  if (method !== 'POST') return fail(405, 'bad_request', 'Use GET or POST');
  if (!isConfigured(c)) return fail(503, 'not_configured', 'Set LLM_API_KEY and LLM_MODEL to turn on the AI coach');
  if (!rawBody) return fail(400, 'bad_request', 'Empty body');
  if (new TextEncoder().encode(rawBody).length > LIMITS.bodyBytes) return fail(413, 'bad_request', `Body is larger than ${LIMITS.bodyBytes} bytes`);

  let messages: CoachMessage[];
  try {
    messages = parseCoachRequest(JSON.parse(rawBody));
  } catch (e) {
    if (e instanceof RequestError || e instanceof SyntaxError) return fail(400, 'bad_request', e.message);
    throw e;
  }

  const t0 = Date.now();
  try {
    const res = await (create ?? sdkCreate(c))(buildParams(messages, c));
    const content = cleanReply(res.content);
    const tools = content.flatMap(b => (b.type === 'tool_use' ? [b.name] : []));
    console.info(`[coach] ${res.model} ${Date.now() - t0}ms in=${res.usage?.input_tokens} out=${res.usage?.output_tokens} stop=${res.stop_reason}${tools.length ? ` tools=${tools.join(',')}` : ''}`);
    return {
      status: 200,
      body: {
        content,
        stop_reason: res.stop_reason,
        model: res.model,
        usage: { input_tokens: res.usage?.input_tokens ?? 0, output_tokens: res.usage?.output_tokens ?? 0 },
      },
    };
  } catch (e) {
    const r = upstreamError(e);
    const { type, message } = (r.body as CoachError).error;
    // Log the provider's reason too (e.g. an unknown model name); it never contains the key
    console.warn(`[coach] ${c.model} ${Date.now() - t0}ms failed: ${type} — ${message.slice(0, 300)}`);
    return r;
  }
}
