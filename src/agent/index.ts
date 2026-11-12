/* 小小的我 —— 真实 AI 教练：输入框的文字交给模型，工具在浏览器里执行（ARCHITECTURE 2.2）
 * 按钮、卡片和建议问题照旧走规则流程（coach.js）。模型出错或超时：提示一句，退回规则流程。
 * 每个事项各自保留和模型的对话（thread.llm），跟着状态存在 localStorage 里，刷新后还在。
 * 回答标 “AI”；工具贴的卡片由 engine 画，用户点了卡片才写入（coach.js），点了什么也告诉模型。
 */
import { attachmentContext, type AttachmentReport } from '../../shared/attachments';
import { $t } from '../legacy/i18n';
import { U } from '../legacy/util';
import { Store } from '../legacy/store';
import { Coach } from '../legacy/coach';
import { stampCard } from '../legacy/state-guard';
import { fingerprint } from '../legacy/calc-ref';
import { memoryContext } from '../legacy/memory';
import type { Assumptions, State, Thread } from '../legacy/types';
import { LIMITS, type CoachStatus, type TextBlock } from '../../shared/coach-api';
import { isToolName, parseToolInput } from '../../shared/tools';
import { CoachApiError, callCoach, getStatus } from './api';
import { LoopError, appendUser, runTurn, trimHistory, type Executed, type TurnResult } from './loop';
import { FinancialDataError } from '../legacy/data-contract';
import { ToolError, needsInfoResult, runTool, type Card } from './tools';

// 用户在界面上做了什么，告诉模型（发给模型的文字，不是界面文案）
const EVENTS = {
  applied: (p: { title: string }) => `The user applied the changes on the card "${p.title}".`,
  filled: (p: { title: string }) => `The user applied "${p.title}" and the data is complete now. Answer the question they asked before.`,
  rulePaused: (p: { rule: string }) => `The user paused the rule "${p.rule}". It no longer constrains recommendations; keep the rest of the conversation.`,
  remembered: (p: { rule: string }) => `The user confirmed a rule for every topic: "${p.rule}".`,
  prefs: (p: { summary: string }) => `The user changed their coach settings: ${p.summary}.`,
  declined: (p: { title: string }) => `The user kept things as they were instead of applying "${p.title}".`,
  picked: (p: { id: string }) => `The user picked option ${p.id} on the comparison card; the app showed its cash-flow chart and a confirmation card.`,
  saved: (p: { id: string; name: string }) => `The user confirmed and saved option ${p.id} (${p.name}). The plan and its dated tasks are saved.`,
  editing: () => 'The user went back to edit instead of confirming.',
  paused: () => 'The user paused this decision for now.',
};
export type AgentEvent = keyof typeof EVENTS;

export const Agent = (() => {
  let status: CoachStatus = { enabled: false, model: null, maxToolRounds: 6 };
  const queues: Record<string, Promise<unknown>> = {};
  // 同一个事项里的请求排队，不并发
  function enqueue<T>(tid: string, job: () => Promise<T>): Promise<T> {
    const p = (queues[tid] || Promise.resolve()).then(job, job);
    queues[tid] = p.catch(() => {});
    return p;
  }

  async function init() {
    status = await getStatus();
    const pill = document.getElementById('coachPill');
    if (pill && status.enabled) {
      // #16: a recorded run is labelled as one, so nobody mistakes it for a live model
      const replay = status.replay === 'replay';
      const long = pill.querySelector('.pl-long'), short = pill.querySelector('.pl-short');
      if (long) long.textContent = $t(replay ? 'agent.pillReplay' : 'agent.pill'); else pill.textContent = $t(replay ? 'agent.pillReplay' : 'agent.pill');
      if (short) short.textContent = $t(replay ? 'agent.pillReplayShort' : 'agent.pillShort');
      document.body.dataset.coach = 'ai';   // #98: the panel footer follows the coach that is on
      pill.dataset.tip = $t(replay ? 'agent.pillReplayTip' : 'agent.pillTip', { model: status.model ?? '—' });
    }
  }

  // 每轮开头一行：用户在哪个事项里（系统提示词里解释了 [app] 行）
  const contextLine = (t: Thread): TextBlock => ({ type: 'text', text: `[app] Topic: ${t.icon} ${t.title} (${t.kind})` });

  // #95: one turn works from one snapshot of the data, taken when it starts. Tools compute from it and the cards it
  // posts are stamped with it, so if the user changes something while the model is answering, those cards come out
  // stale (and can't be confirmed) instead of pairing old numbers with the new fingerprint.
  interface TurnCtx { assume: Assumptions | null; snap: State }
  const changedSince = (snap: State) => (['sc', 'ef'] as const).some(f => fingerprint(f, snap) !== fingerprint(f, Store.s));

  class ExpiredMemoryContext extends Error {}
  const memoryCurrent = (snap: State) => memoryContext(snap) === memoryContext(Store.s);

  function execute(name: string, raw: unknown, ctx: TurnCtx): Executed {
    if (!memoryCurrent(ctx.snap)) throw new ExpiredMemoryContext();
    if (!isToolName(name)) return { content: `Error: there is no tool called "${name}".`, isError: true };
    const parsed = parseToolInput(name, raw);
    if ('error' in parsed) return { content: `Error: invalid input for ${name}.\n${parsed.error}`, isError: true };
    try {
      // 工具拿到的是副本：模型的工具写不了真实数据
      const outcome = runTool(name, parsed.input, { state: structuredClone(ctx.snap), assume: ctx.assume });
      if (outcome.assume !== undefined) ctx.assume = outcome.assume;
      return { content: JSON.stringify(outcome.result), isError: false, outcome };
    } catch (e) {
      if (e instanceof ToolError) return { content: `Error: ${e.message}`, isError: true };
      // #51: incomplete data is not a failure; the model learns what's missing and asks the user
      if (e instanceof FinancialDataError) return { content: JSON.stringify(needsInfoResult(ctx.snap)), isError: false };
      console.error('[agent] tool failed:', name, e);
      return { content: `Error: ${name} failed inside the app. Don’t guess the result; tell the user this step didn’t work.`, isError: true };
    }
  }

  // 一模一样的卡片只贴一次：重写回答时模型可能把同一个工具再调一遍
  function unique(cards: Card[]) {
    const seen = new Set<string>();
    return cards.filter(c => { const k = JSON.stringify(c); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  const CARD_STEP = { scenarios: { stage: 3 }, cashflow: { stage: 4 }, confirm: { stage: 5, status: 'waiting' }, adjust: { stage: 5, status: 'waiting' } };

  // 回答、卡片和对话在同一次 Store.set 里写进去：中途刷新也不会出现“模型说了、页面没显示”
  function present(tid: string, r: TurnResult, assume: Assumptions | null, snap: State) {
    if (!memoryCurrent(snap)) return;
    const trace = r.outcomes.flatMap(o => (o.trace ? [o.trace] : []));
    const choices = [...r.outcomes].reverse().find(o => o.choices)?.choices;
    const cards = unique(r.outcomes.flatMap(o => o.cards || []));

    const list: Record<string, unknown>[] = [];
    if (r.verdict === 'withheld') list.push({ trace, text: $t('agent.withheld') });
    else if (r.text) list.push({ trace, text: r.text, ai: true, ...(status.replay === 'replay' && { replay: true }), chips: choices?.map(label => ({ label, act: 'ai', arg: label })) });
    else if (!cards.length) list.push({ trace, text: $t('agent.empty') });
    cards.forEach((card, i) => list.push({ card, ...CARD_STEP[card.type], ...(i === 0 && !list.length && { trace }) }));
    // the data changed while the model was answering: say the answer used the earlier numbers
    if (r.outcomes.length && changedSince(snap)) list.push({ role: 'note', text: $t('agent.changedDuring') });

    Store.set(s => {
      const t = s.threads[tid];
      t.llm = r.messages;
      t.typing = false;
      if (assume) t.ctx.aiAssume = assume;
      // 和规则流程一样维护事项的界面状态：新的方案比较可以重新选；新的确认卡替换还没处理的旧卡
      if (cards.some(c => c.type === 'scenarios')) Object.assign(t.ctx, { compared: true, chosen: null, confirmed: false });
      const confirm = cards.find(c => c.type === 'confirm');
      if (confirm) {
        t.ctx.chosen = confirm.sc;
        t.messages.forEach(m => { if (m.card && m.card.type === 'confirm' && !m.card.done) m.card.done = 'superseded'; });
      }
      for (const { stage, status, ...m } of list) {
        // STATE-01: cards the model posts are stamped like the rule-based ones, so they can go stale too
        if (m.card) stampCard(m.card as Card, snap);
        t.messages.push({ id: U.uid('m'), role: 'coach', ...m });
        if (stage != null) t.stage = stage as number;
        if (status) t.status = status as string;
        if (s.active !== tid) t.unread = (t.unread || 0) + 1;
      }
    });
  }

  /** Explain a discarded turn without restoring old content or leaking into a different profile. */
  function stoppedForRules(tid: string, ownerId: State['memoryOwnerId']) {
    if (Store.s.memoryOwnerId !== ownerId || !Store.s.threads[tid]) return;
    Store.set(s => {
      const t = s.threads[tid];
      t.typing = false;
      t.messages.push({ id: U.uid('m'), role: 'note', text: $t('agent.rulesChangedDuring') });
      if (s.active !== tid) t.unread = (t.unread || 0) + 1;
    });
  }

  /** 交给模型回答；返回 false 表示失败了，调用方退回规则流程 */
  function ask(tid: string, text: string, reports: AttachmentReport[] = []): Promise<boolean> {
    const requestedContext = memoryContext(Store.s), requestedOwner = Store.s.memoryOwnerId;
    return enqueue(tid, async () => {
      const t = Store.s.threads[tid];
      if (!t) return true;
      if (requestedContext !== memoryContext(Store.s)) { stoppedForRules(tid, requestedOwner); return true; }
      // #133 review: a document goes to the model with the turn it was attached to; runTurn keeps that turn in t.llm,
      // so follow-up questions see it in the history instead of a fresh copy on every turn
      const documents = reports;
      const ctx: TurnCtx = { assume: (t.ctx.aiAssume as Assumptions | undefined) ?? null, snap: structuredClone(Store.s) };
      Store.set(s => { s.threads[tid].typing = true; });
      try {
        // 给这一轮留出余地：最多十几条消息、几十 KB 的工具结果
        const history = trimHistory(t.llm || [], LIMITS.messages - 16, LIMITS.bodyBytes * 0.6);
        const r = await runTurn(history, [contextLine(t), ...documents.map(report => ({ type: 'text' as const, text: attachmentContext([report]) })), { type: 'text', text }], {
          call: msgs => {
            if (!memoryCurrent(ctx.snap)) throw new ExpiredMemoryContext();
            return callCoach(msgs);
          },
          exec: (name, input) => execute(name, input, ctx),
        }, status.maxToolRounds);
        if (r.verdict !== 'ok') console.warn(`[agent] number check: ${r.verdict}`, r.unknown);
        if (!memoryCurrent(ctx.snap)) { stoppedForRules(tid, requestedOwner); return true; }
        present(tid, r, ctx.assume, ctx.snap);
        const open = [...r.outcomes].reverse().find(o => o.open)?.open;
        if (open) { await U.wait(400); if (memoryCurrent(ctx.snap)) Coach.open(open); }
        return true;
      } catch (e) {
        Store.set(s => { s.threads[tid].typing = false; });
        if (!memoryCurrent(ctx.snap) || e instanceof ExpiredMemoryContext) { stoppedForRules(tid, requestedOwner); return true; }
        const why = e instanceof CoachApiError ? e.reason : e instanceof LoopError ? 'loop' : 'upstream';
        console.warn('[agent] falling back to the rule-based coach:', e);
        await Coach.post(tid, { role: 'note', text: documents.length ? $t('attachments.agentFailed') : $t('agent.fallback', { why: $t(`agent.why.${why}`) }) });
        return false;
      }
    });
  }

  /** 用户点了 AI 贴的卡片：记进这个事项的对话，下一轮模型就知道 */
  function event<E extends AgentEvent>(tid: string, e: E, p?: Parameters<(typeof EVENTS)[E]>[0]) {
    if (!Store.s.threads[tid]?.llm?.length) return;
    const context = memoryContext(Store.s);
    const text = `[app] ${(EVENTS[e] as (x: unknown) => string)(p)}`;
    enqueue(tid, async () => {
      if (context !== memoryContext(Store.s)) return;
      Store.set(s => { const th = s.threads[tid]; th.llm = appendUser(th.llm, [{ type: 'text', text }]); });
    });
  }

  /** #51: after the user filled in missing data, let the model pick up the question they asked before */
  function resume(tid: string, title: string): Promise<boolean> {
    return ask(tid, `[app] ${EVENTS.filled({ title })}`);
  }

  async function analyzeAttachments(tid: string, text: string, reports: AttachmentReport[], submission = ''): Promise<boolean> {
    if (!status.enabled || status.replay === 'replay') return false;
    // Only compact extracted facts are saved. Original files and image payloads stay out of localStorage.
    Store.set(s => {
      const t = s.threads[tid];
      if (submission && t.ctx.lastAttachmentSubmission === `${submission}:${text}`) return;
      t.ctx.lastAttachmentSubmission = `${submission}:${text}`;
      t.messages.push({ id: U.uid('m'), role: 'user', text, attachments: reports.map(r => ({ name: r.name, kind: r.kind })) });
      for (const report of reports) t.messages.push({ id: U.uid('m'), role: 'coach', card: { type: 'attachment-analysis', report } });
    });
    return ask(tid, text, reports);
  }

  return { init, ask, analyzeAttachments, event, resume, enabled: () => status.enabled, status: () => status };
})();
