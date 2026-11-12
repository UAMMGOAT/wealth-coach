/* #86: where the numbers start (the sample family, Sam's sample or the user's own) and, from a blank start, the money
 * questions one item at a time. Skip leaves an item unknown, never 0, so nothing is worked out from it.
 * Kept out of coach.js (D-23): the opening questions there hand over here and get the thread back through next().
 */
import { $t } from './i18n';
import { U } from './util';
import { Store } from './store';
import { Engine } from './engine';
import { inspectCashflow } from './data-contract';
import { chosenSegments } from './segments';
import {
  BLANK_STEPS, MAX_AMOUNT, MAX_DEBT_MONTHS, answerBlank, canSwitchStart, nextBlankStep, switchStart, unknownLabels,
  type BlankStep, type StartId,
} from './samples';
import type { Thread } from './types';

type Post = (tid: string, m: Record<string, unknown> | Record<string, unknown>[]) => Promise<unknown>;
interface Deps {
  post: Post;
  /** carry on with the opening questions once the numbers are in */
  next: (t: Thread) => void;
}
type Answer = number | null | 'none';

const SKIP = /^\s*(?:i'?m\s+|i\s+)?(skip|pass|not sure|unsure|no idea|don['’]?t know|dunno|idk)\b/i;
const NONE = /^\s*(none|nothing|nope|no|zero|nil|n\/a)\b/i;
const YEARS = /(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/i;
const SAVINGS: BlankStep[] = ['ef', 'retire', 'edu'];

/** What the user typed for a money question: an amount, null (skip), 'none' (no debt), or undefined (not understood) */
export function parseAnswer(step: BlankStep, txt: string): Answer | undefined {
  if (SKIP.test(txt)) return null;
  if (step === 'debtMonths') {
    const y = YEARS.exec(txt), n = y ? Math.round(Number(y[1]) * 12) : U.parseAmount(txt);
    return n != null && Number.isInteger(n) && n >= 1 && n <= MAX_DEBT_MONTHS ? n : undefined;
  }
  if (NONE.test(txt)) return step === 'debt' ? 'none' : 0;
  const n = U.parseAmount(txt);
  return n != null && n >= 0 && n <= MAX_AMOUNT ? n : undefined;
}

export function makeStartFlow({ post, next }: Deps) {
  const S = () => Store.s;
  const M = (n: number) => U.money(n);
  const ST = () => $t('coach.start');

  // The guide's own sample comes first; starting blank is always on offer
  function order(): StartId[] {
    const ids = chosenSegments(S());
    return ids.length === 1 && ids[0] === 'starter' ? ['starter', 'family', 'blank'] : ['family', 'starter', 'blank'];
  }

  /** Close the opening questions still waiting for an answer, so an old button can't act after a switch */
  function closeOpen(t: Thread) {
    Store.set(() => {
      t.messages.forEach(m => { if (m.chipsDone == null && m.chips?.some(c => c.act.startsWith('ob_'))) m.chipsDone = -1; });
      t.ctx.awaiting = null;
      t.ctx.blank = null;
    });
  }

  /** Ask where the numbers should start (the caller checks that switching is still allowed) */
  function ask(t: Thread) {
    closeOpen(t);
    return post(t.id, { text: ST().q, stage: 0, chips: order().map(id => ({ label: ST().pick[id], act: 'ob_start', arg: id })) });
  }

  /** From the right panel: ask again, or say why not once the user has confirmed anything */
  function again(t: Thread) {
    if (!canSwitchStart(S())) return post(t.id, { text: ST().locked });
    return ask(t);
  }

  function pick(t: Thread, id: StartId) {
    let ok = false;
    Store.set(s => { ok = switchStart(s, id); });
    if (!ok) return post(t.id, { text: ST().locked });
    if (id === 'blank') return askStep(t, 'income', ST().blank);
    const cf = Engine.cashflow(S().profile);
    post(t.id, { text: $t(`coach.start.set.${id}`, { income: M(cf.income), spend: M(cf.spend), free: M(cf.free) }) });
    next(t);
  }

  function askStep(t: Thread, step: BlankStep, lead?: string) {
    const chips = [
      step === 'debt' ? { label: ST().noDebt, act: 'ob_blank', arg: { step, v: 'none' } } : null,
      SAVINGS.includes(step) ? { label: ST().nothing, act: 'ob_blank', arg: { step, v: 0 } } : null,
      { label: step === 'debtMonths' ? ST().notSure : ST().skip, act: 'ob_blank', arg: { step, v: null } },
    ].filter(Boolean);
    Store.set(() => { t.ctx.awaiting = 'blank'; t.ctx.blank = step; });
    return post(t.id, { text: [lead, ST().ask[step]].filter(Boolean).join('\n'), stage: 1, chips });
  }

  function ack(step: BlankStep, v: Answer): string {
    if (v == null) return ST().skipped;
    if (v === 'none' || (step === 'debt' && v === 0)) return ST().noDebtSet;
    if (step === 'debtMonths') return $t('coach.start.gotMonths', { n: v });
    if (step === 'checking') return $t('coach.start.gotChequing', { amt: M(v) });
    return $t('coach.start.got', { amt: M(v) });
  }

  /** What the answers add up to, and what is still blank */
  function summary(): string {
    const s = S(), left = unknownLabels(s), lines: string[] = [];
    if (inspectCashflow(s.profile).status === 'ready') {
      const cf = Engine.cashflow(s.profile);
      lines.push($t('coach.start.summary', { income: M(cf.income), spend: M(cf.spend), free: M(cf.free) }));
    }
    if (left.length) lines.push($t('coach.start.stillBlank', { list: U.list(left.map(x => `**${x}**`)), n: left.length }));
    return lines.join('\n');
  }

  function answer(t: Thread, step: BlankStep, v: Answer) {
    let ok = false;
    Store.set(s => {
      ok = answerBlank(s, step, v);
      // answered by typing: the question's buttons are done too
      if (ok) t.messages.forEach(m => { if (m.chipsDone == null && m.chips?.[0]?.act === 'ob_blank') m.chipsDone = -1; });
    });
    if (!ok) return post(t.id, { text: ST().bad });
    const after = nextBlankStep(S(), step);
    if (after) return askStep(t, after, ack(step, v));
    Store.set(() => { t.ctx.awaiting = null; t.ctx.blank = null; });
    post(t.id, { text: [ack(step, v), summary()].filter(Boolean).join('\n'), stage: 1 });
    next(t);
  }

  /** A button under a money question; one from an earlier question does nothing */
  function chip(t: Thread, arg: { step: BlankStep; v: Answer }) {
    if (!arg || t.ctx.blank !== arg.step) return;
    answer(t, arg.step, arg.v);
  }

  /** Text typed while a money question is open. Returns whether it was handled. */
  function typed(t: Thread, txt: string): boolean {
    const step = t.ctx.blank as BlankStep;
    if (t.ctx.awaiting !== 'blank' || !BLANK_STEPS.includes(step)) return false;
    const v = parseAnswer(step, txt);
    if (v === undefined) post(t.id, { text: step === 'debtMonths' ? ST().badMonths : ST().bad });
    else answer(t, step, v);
    return true;
  }

  /** Instead of asking for must-pay spending again: what the user's own amounts add up to */
  function necLine(): string {
    const p = S().profile;
    return inspectCashflow(p).status === 'ready' ? $t('coach.start.nec', { amt: M(Engine.cashflow(p).necessaryCalc) }) : ST().necUnknown;
  }

  /** The end of the opening questions while some amounts are still blank */
  function doneText(): string {
    const left = unknownLabels(S());
    return left.length ? $t('coach.start.done', { list: U.list(left.map(x => `**${x}**`)), n: left.length }) : $t('dataQuality.incomplete');
  }

  return { canSwitch: () => canSwitchStart(S()), ask, again, pick, chip, typed, necLine, doneText };
}
