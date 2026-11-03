/* Number explanations on the page (NUM-01, #20): an amount becomes a button, and clicking it opens a popover with
 * the formula, inputs, assumptions and as-of date that explainCalc (calc-explain.ts) returns.
 * Cards are drawn from the current state, so their refs are fresh. Cards the AI posted were worked out under the
 * card's assumptions (the priority the user gave), so their amounts carry data-t and data-m pointing at the card,
 * and the popover explains them with the same assumptions. Inputs that have their own explanation open in the
 * same popover, with a Back button.
 */
import { $t } from './i18n';
import { U } from './util';
import { Engine, type TextFormat } from './engine';
import { Store } from './store';
import { calcRef, familyOf } from './calc-ref';
import { explainCalc, factKey, type CalcExplanation, type CalcTerm, type CalcUnit } from './calc-explain';
import type { Assumptions, State } from './types';

/** The card an amount sits on, so the popover can use that card's assumptions */
export interface NumCtx { t: string; m: string }

const strip = (html: string) => html.replace(/<[^>]*>/g, '');

/** Wrap formatted text (an amount, a month) so it opens its explanation; without a ref it stays plain text */
export function link(html: string, ref: string | null | undefined, ctx?: NumCtx | null): string {
  if (!ref) return html;
  const card = ctx ? ` data-t="${U.esc(ctx.t)}" data-m="${U.esc(ctx.m)}"` : '';
  return `<button type="button" class="calc-num" data-action="calc" data-ref="${U.esc(ref)}"${card} aria-haspopup="dialog"`
    + ` aria-label="${U.esc($t('calc.ui.aria', { value: strip(html) }))}">${html}</button>`;
}

/** An amount that opens its explanation */
export const money = (value: number | null | undefined, ref: string | null | undefined, ctx?: NumCtx | null) =>
  link(U.money(value), value == null ? null : ref, ctx);

/** A figure the user gave, by its path in the state (the paths factKey accepts) */
export function fact(s: State, path: string, value: number | null | undefined, ctx?: NumCtx | null) {
  const key = factKey(path);
  return money(value, key ? calcRef(key, s) : null, ctx);
}

/** For the engine's sentences (Engine.consOf, Engine.cutText): amounts become links, everything else is escaped */
export const htmlFormat = (ctx?: NumCtx | null): TextFormat => ({ amt: (v, ref) => money(v, ref, ctx), text: x => U.esc(x) });

/* ---------- popover content ---------- */
export interface ExplainOptions {
  /** show the Back button (we're inside an input) */
  back?: boolean;
  /** the card's assumptions, as HTML that is already escaped */
  assume?: string;
  /** the ref for an input's source path, so a figure the user gave can be opened too */
  factRef?: (path: string) => string | null;
}

function valueText(v: number | string | null, unit: CalcUnit): string {
  if (v == null) return '—';
  if (unit === 'CAD') return U.money(Number(v));
  if (unit === 'months') return $t('calc.ui.months', { n: v });
  return v === 'done' ? U.cap($t('engine.done.reached')) : U.monthLabel(String(v));
}

function termHTML(t: CalcTerm, o: ExplainOptions): string {
  const ref = t.ref ?? (t.kind === 'fact' || t.kind === 'setting' ? o.factRef?.(t.source) : null);
  const v = U.esc(valueText(t.value, t.unit));
  const value = ref && t.value != null
    ? `<button type="button" class="calc-num" data-action="calc" data-ref="${U.esc(ref)}" aria-label="${U.esc($t('calc.ui.openTerm', { label: t.label }))}">${v}</button>`
    : v;
  return `<li><span class="calc-tl">${U.esc(t.label)}</span><span class="calc-kind k-${t.kind}">${$t(`calc.ui.kind.${t.kind}`)}</span><span class="calc-tv">${value}</span></li>`;
}

/** The popover's inner HTML for one explanation */
export function explainHTML(x: CalcExplanation, o: ExplainOptions = {}): string {
  const UI = $t('calc.ui');
  const ok = x.status === 'ok';
  const top = `<div class="calc-top">${o.back ? `<button type="button" class="link calc-back" data-action="calc-back">${UI.back}</button>` : '<span></span>'}`
    + `<button type="button" class="calc-x" data-action="calc-close" aria-label="${UI.close}">×</button></div>`;
  const head = `<h4 class="calc-h" id="calcPopTitle" tabindex="-1">${U.esc(x.label || UI.title)}</h4>`
    + (ok ? `<div class="calc-v"><b>${U.esc(valueText(x.value, x.unit))}</b>${x.kind ? `<span class="calc-kind k-${x.kind}">${UI.kind[x.kind]}</span>` : ''}</div>`
      : `<div class="calc-v calc-status">${UI.status[x.status]}</div>`);
  const formula = ok && x.formula ? `<p class="calc-f">${U.esc(x.formula)}</p>` : '';
  const terms = ok && x.terms.length ? `<h5 class="calc-sub">${UI.inputs}</h5><ul class="calc-terms">${x.terms.map(t => termHTML(t, o)).join('')}</ul>` : '';
  const notes = x.notes.length ? `<ul class="calc-notes">${x.notes.map(n => `<li>${U.esc(n)}</li>`).join('')}</ul>` : '';
  const assume = ok && o.assume ? `<p class="calc-assume">${o.assume}</p>` : '';
  const meta = `<p class="calc-meta">${$t('calc.ui.asOf', { date: U.fmtDate(x.asOf) })} · ${UI.basis} · ${$t('calc.ui.engine', { v: x.engineVersion })}</p>`;
  return top + head + formula + terms + notes + assume + meta;
}

/* ---------- popover behaviour ---------- */
let anchor: HTMLElement | null = null;
let view: { state: State; assume: Assumptions | null; stack: string[] } | null = null;
const popEl = () => document.getElementById('calcPop');

/** The state an amount was worked out from: the current state, with the card's assumptions if it has any */
export function cardContext(t?: string, m?: string): { state: State; assume: Assumptions | null } {
  const card = t && m ? Store.s.threads[t]?.messages.find(x => x.id === m)?.card : null;
  const assume = (card?.assume as Assumptions | undefined) ?? null;
  return { state: Engine.withAssumptions(Store.s, assume), assume };
}

function assumeText(s: State, a: Assumptions | null): string {
  if (!a) return '';
  if (a.urgency === 'wait') return $t('card.sc.assumeWait');
  const it = a.urgency && s.purchases.find(p => p.id === a.urgency);
  return it ? $t('card.sc.assumeFirst', { icon: it.icon, name: U.esc(it.name) }) : '';
}

function draw(pop: HTMLElement) {
  const { state, assume, stack } = view;
  const x = explainCalc(state, stack[stack.length - 1]);
  pop.innerHTML = explainHTML(x, {
    back: stack.length > 1,
    // a priority order only changes the purchase and emergency-fund numbers, not the cash flow
    assume: x.key && familyOf(x.key) !== 'cf' ? assumeText(state, assume) : '',
    factRef: path => { const k = factKey(path); return k ? calcRef(k, state) : null; },
  });
}

// Below the amount, or above it when there's no room; always inside the window
function place(pop: HTMLElement) {
  if (!anchor || !anchor.isConnected) return;
  const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, gap = 6, pad = 8;
  const left = U.clamp(r.left + r.width / 2 - w / 2, pad, Math.max(pad, innerWidth - w - pad));
  const below = r.bottom + gap, above = r.top - gap - h;
  const top = below + h <= innerHeight - pad || above < pad ? below : above;
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(U.clamp(top, pad, Math.max(pad, innerHeight - h - pad)))}px`;
}

function show(pop: HTMLElement) {
  draw(pop);
  if (!pop.matches(':popover-open')) pop.showPopover();
  place(pop);
  pop.querySelector<HTMLElement>('.calc-h')?.focus({ preventScroll: true });
}

/** An amount was clicked: open its explanation (inside the popover: open that input, with Back) */
export function open(el: HTMLElement) {
  const pop = popEl(), ref = el.dataset.ref;
  if (!pop || !ref) return;
  if (view && pop.contains(el)) view.stack.push(ref);
  else { anchor = el; view = { ...cardContext(el.dataset.t, el.dataset.m), stack: [ref] }; }
  show(pop);
}
export function back() {
  const pop = popEl();
  if (!pop || !view || view.stack.length < 2) return;
  view.stack.pop();
  show(pop);
}
export const close = () => { const pop = popEl(); if (pop?.matches(':popover-open')) pop.hidePopover(); };

/** Once, at start-up: keep the popover next to its amount while lists scroll, and give focus back when it closes */
export function bind() {
  const pop = popEl();
  if (!pop) return;
  const follow = () => { if (pop.matches(':popover-open')) place(pop); };
  addEventListener('scroll', follow, true);
  addEventListener('resize', follow);
  pop.addEventListener('toggle', e => {
    if ((e as ToggleEvent).newState !== 'closed') return;
    // Closed with Esc or ×: focus went away with the popover, so put it back on the amount.
    // Closed by clicking elsewhere: that click already moved focus, so leave it.
    const at = document.activeElement;
    if (anchor?.isConnected && (!at || at === document.body || pop.contains(at))) anchor.focus({ preventScroll: true });
  });
}

export const CalcUI = { link, money, fact, htmlFormat, explainHTML, cardContext, open, back, close, bind };
