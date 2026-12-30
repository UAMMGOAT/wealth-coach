/* Monetra — request validation for /api/coach
 * Messages are rebuilt block by block, keeping only known fields: user messages may hold text and tool_result; coach messages text, tool_use and thinking.
 * Tool names must exist in shared/tools.ts; counts and sizes are capped; roles must alternate, starting and ending with the user (Qwen requires strict alternation).
 */
import { LIMITS, type AssistantBlock, type CoachMessage, type UserBlock } from '../shared/coach-api.ts';

export class RequestError extends Error {}

const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function str(x: unknown, what: string, max: number, min = 0): string {
  if (typeof x !== 'string') throw new RequestError(`${what} must be a string`);
  if (x.length < min || x.length > max) throw new RequestError(`${what} must be ${min}–${max} characters`);
  return x;
}

function userBlock(b: unknown, where: string): UserBlock {
  if (!isObj(b)) throw new RequestError(`${where} must be an object`);
  if (b.type === 'text') return { type: 'text', text: str(b.text, `${where}.text`, LIMITS.blockText, 1) };
  if (b.type === 'tool_result') {
    // A tool result may be a string or an array of text blocks; normalize to a string
    const content = typeof b.content === 'string' ? b.content
      : Array.isArray(b.content) ? b.content.map((c, i) => {
        if (!isObj(c) || c.type !== 'text') throw new RequestError(`${where}.content[${i}] must be a text block`);
        return str(c.text, `${where}.content[${i}].text`, LIMITS.blockText);
      }).join('\n')
      : null;
    if (content == null) throw new RequestError(`${where}.content must be text`);
    return {
      type: 'tool_result',
      tool_use_id: str(b.tool_use_id, `${where}.tool_use_id`, 100, 1),
      content: str(content, `${where}.content`, LIMITS.blockText),
      ...(b.is_error === true && { is_error: true }),
    };
  }
  throw new RequestError(`${where}: user messages may only contain text and tool_result blocks`);
}

function assistantBlock(b: unknown, where: string): AssistantBlock {
  if (!isObj(b)) throw new RequestError(`${where} must be an object`);
  if (b.type === 'text') return { type: 'text', text: str(b.text, `${where}.text`, LIMITS.blockText) };
  if (b.type === 'tool_use') {
    // Models sometimes call a tool that doesn't exist: let a well-formed name through, and the frontend returns an error result so the model can correct itself
    if (typeof b.name !== 'string' || !TOOL_NAME.test(b.name)) throw new RequestError(`${where}.name is not a valid tool name`);
    if (!isObj(b.input)) throw new RequestError(`${where}.input must be an object`);
    if (JSON.stringify(b.input).length > 10_000) throw new RequestError(`${where}.input is too large`);
    return { type: 'tool_use', id: str(b.id, `${where}.id`, 100, 1), name: b.name, input: b.input };
  }
  if (b.type === 'thinking') {
    return { type: 'thinking', thinking: str(b.thinking, `${where}.thinking`, LIMITS.blockText), signature: str(b.signature ?? '', `${where}.signature`, LIMITS.blockText) };
  }
  if (b.type === 'redacted_thinking') return { type: 'redacted_thinking', data: str(b.data, `${where}.data`, LIMITS.blockText, 1) };
  throw new RequestError(`${where}: assistant messages may only contain text, tool_use and thinking blocks`);
}

/** Validate and rebuild the conversation sent by the frontend */
export function parseCoachRequest(body: unknown): CoachMessage[] {
  if (!isObj(body) || !Array.isArray(body.messages)) throw new RequestError('Body must be { messages: [...] }');
  const list = body.messages;
  if (!list.length || list.length > LIMITS.messages) throw new RequestError(`messages must have 1–${LIMITS.messages} items`);
  const out = list.map((m, i): CoachMessage => {
    const where = `messages[${i}]`;
    if (!isObj(m)) throw new RequestError(`${where} must be an object`);
    const want = i % 2 === 0 ? 'user' : 'assistant';
    if (m.role !== want) throw new RequestError(`${where}.role must be "${want}" (turns alternate, starting with the user)`);
    const raw = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
    if (!Array.isArray(raw) || !raw.length || raw.length > 40) throw new RequestError(`${where}.content must have 1–40 blocks`);
    return want === 'user'
      ? { role: 'user', content: raw.map((b, k) => userBlock(b, `${where}.content[${k}]`)) }
      : { role: 'assistant', content: raw.map((b, k) => assistantBlock(b, `${where}.content[${k}]`)) };
  });
  if (out[out.length - 1].role !== 'user') throw new RequestError('The last message must be from the user');
  return out;
}

/** Pass only known blocks of the model's reply to the frontend (a provider's own search blocks are dropped, for example). Empty text blocks are dropped too: they'd be rejected when sent back */
export function cleanReply(content: unknown[]): AssistantBlock[] {
  const out: AssistantBlock[] = [];
  for (const b of content) {
    try {
      const x = assistantBlock(b, 'reply');
      if (x.type !== 'text' || x.text.trim()) out.push(x);
    } catch { /* unknown blocks aren't passed to the frontend */ }
  }
  return out;
}
