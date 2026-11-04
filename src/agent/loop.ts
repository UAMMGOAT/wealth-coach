/* 小小的我 —— 一轮对话的工具循环（ARCHITECTURE 2.2）
 * 发对话 → 模型要调工具就执行、把结果发回 → 直到模型写出回答，最多 maxRounds 轮。
 * 回答里的金额要能在这一轮的工具结果或用户这句话里找到；对不上就让模型重写一次，还对不上就不显示文字。
 * 这里不碰界面和状态：模型调用和工具执行都由调用方传进来，测试里用假模型跑。
 * 对话只往后追加，不改已经发给模型的内容（部分模型会校验思考块之前的历史）。
 */
import type { CoachMessage, CoachReply, ToolResultBlock, UserBlock } from '../../shared/coach-api';
import { numbersIn, numbersInText, unverified } from './numbers';
import type { Card, ToolOutcome } from './tools';

export interface Executed {
  /** 发回给模型的结果文字 */
  content: string;
  isError: boolean;
  outcome?: ToolOutcome;
}

export interface LoopDeps {
  call(messages: CoachMessage[]): Promise<CoachReply>;
  exec(name: string, input: unknown): Executed;
}

export interface TurnResult {
  /** 这一轮之后的完整对话，调用方存起来 */
  messages: CoachMessage[];
  /** 模型最后的回答；withheld 时是空的 */
  text: string;
  verdict: 'ok' | 'rewritten' | 'withheld';
  /** 这一轮执行过的工具，按顺序 */
  outcomes: ToolOutcome[];
  /** 最后一次没通过校验的金额 */
  unknown: string[];
}

export class LoopError extends Error {}

// 发给模型的提示：这些不是界面文案，所以不放在 en.js
export const APP = {
  limit: 'Error: tool limit reached for this reply. Answer the user now with what you already have.',
  recheck: (bad: string[]) => `[app] Number check: ${bad.join(', ')} ${bad.length === 1 ? 'is' : 'are'} not in this turn’s tool results, so the reply wasn’t shown. Rewrite it using only amounts from tool results (call a tool if you need one), or leave the amounts out.`,
  withheld: '[app] Your last reply wasn’t shown to the user: it still had amounts that aren’t in the tool results.',
};

/** 往对话末尾加用户这边的内容；末尾已经是用户消息就并进去，保持一问一答交替（Qwen 要求） */
export function appendUser(messages: CoachMessage[], blocks: UserBlock[]): CoachMessage[] {
  const last = messages[messages.length - 1];
  if (last && last.role === 'user') {
    return [...messages.slice(0, -1), { role: 'user', content: [...last.content, ...blocks] }];
  }
  return [...messages, { role: 'user', content: blocks }];
}

/** 对话太长时从前面截掉，截在用户自己说话的地方（不能从工具结果开始） */
export function trimHistory(messages: CoachMessage[], maxMessages: number, maxChars: number): CoachMessage[] {
  const size = (m: CoachMessage[]) => JSON.stringify(m).length;
  let out = messages;
  while (out.length > maxMessages || size(out) > maxChars) {
    const next = out.findIndex((m, i) => i > 0 && m.role === 'user' && m.content.every(b => b.type === 'text'));
    if (next < 0) break;
    out = out.slice(next);
  }
  return out;
}

const textOf = (r: CoachReply) => r.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('\n\n').trim();

export async function runTurn(history: CoachMessage[], user: UserBlock[], deps: LoopDeps, maxRounds = 6): Promise<TurnResult> {
  let messages = appendUser(history, user);
  const sources = numbersInText(user.map(b => (b.type === 'text' ? b.text : '')));
  const outcomes: ToolOutcome[] = [];
  let rounds = 0, rewrote = false, overLimit = false;
  // Text the user will see: models often write the answer next to a tool call, not only in the last message
  let shown: string[] = [];

  for (;;) {
    const reply = await deps.call(messages);
    // 空的回答也要占一个位置，否则下一轮会出现两条连着的用户消息
    messages = [...messages, { role: 'assistant', content: reply.content.length ? reply.content : [{ type: 'text', text: '(no reply)' }] }];
    const said = textOf(reply);
    if (said) shown.push(said);
    const uses = reply.content.filter(b => b.type === 'tool_use');

    if (uses.length) {
      rounds++;
      if (rounds > maxRounds) {
        if (overLimit) throw new LoopError(`still calling tools after ${maxRounds} rounds`);
        overLimit = true;
      }
      // 一次回答里的多个工具调用，结果放在同一条用户消息里发回
      const results: ToolResultBlock[] = uses.map(u => {
        if (overLimit) return { type: 'tool_result', tool_use_id: u.id, content: APP.limit, is_error: true };
        const r = deps.exec(u.name, u.input);
        if (r.outcome) {
          outcomes.push(r.outcome);
          numbersIn(r.outcome.result, sources);
        }
        return { type: 'tool_result', tool_use_id: u.id, content: r.content, ...(r.isError && { is_error: true }) };
      });
      messages = appendUser(messages, results);
      // A question with its answers attached ends the turn: asking the model again only repeats the question.
      // The conversation then ends with the tool result, and the user's pick joins that message next turn.
      const asked = said && uses.length === 1 && uses[0].name === 'offer_choices' && !results[0].is_error;
      if (!asked) continue;
    }

    const text = shown.join('\n\n');
    // 选项按钮和确认卡标题也是模型写的，一起校验
    const bad = unverified([text, ...modelTexts(outcomes)], sources);
    if (!bad.length) return { messages, text, verdict: rewrote ? 'rewritten' : 'ok', outcomes, unknown: [] };
    scrub(outcomes, sources);
    if (!rewrote) {
      rewrote = true;
      shown = [];   // the rewrite replaces everything written so far this turn
      messages = appendUser(messages, [{ type: 'text', text: APP.recheck(bad) }]);
      continue;
    }
    messages = appendUser(messages, [{ type: 'text', text: APP.withheld }]);
    return { messages, text: '', verdict: 'withheld', outcomes, unknown: bad };
  }
}

const titleOf = (c: Card) => (typeof c.title === 'string' ? [c.title] : []);
const modelTexts = (outcomes: ToolOutcome[]) => outcomes.flatMap(o => [...(o.choices || []), ...(o.cards || []).flatMap(titleOf)]);

// 没通过校验的选项不再显示（要的话模型重写时再给）；卡片标题换回默认标题
function scrub(outcomes: ToolOutcome[], sources: Set<number>) {
  for (const o of outcomes) {
    if (o.choices && unverified(o.choices, sources).length) delete o.choices;
    for (const c of o.cards || []) if (titleOf(c).length && unverified(titleOf(c), sources).length) delete c.title;
  }
}
