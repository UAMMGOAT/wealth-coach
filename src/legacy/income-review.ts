import { $t } from './i18n';
import { U } from './util';
import { fingerprint } from './calc-ref';
import type { State } from './types';

export interface IncomeReviewCard {
  type: 'income-review';
  key: string;
  before: number;
  after: number;
  impact: string[];
  basis: string;
  done?: string;
}

/** Build a read-only review for an undelivered event. Totals and impacts come from the engine. */
export function incomeReview(s: State, before: number, after: number, impact: string[]): IncomeReviewCard | null {
  if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) return null;
  const key = `income-review:${before}:${fingerprint('cf', s)}`;
  const basis = fingerprint('ef', s);
  if (s.events?.some(e => e.key === key)) return null;
  return { type: 'income-review', key, before, after, impact: [...impact], basis };
}

/** Historical amounts stay tied to the triggering event; buttons always calculate on the latest state. */
export function renderIncomeReview(c: IncomeReviewCard, s: State, action: (op: string) => string): string {
  const T = $t('card.incomeReview');
  const buttons = c.done ? `<p class="fine">${U.esc(c.done === 'later' ? T.deferred : T.opened)}</p>` :
    `<div class="card-actions">
      ${s.purchases.some(p => p.status === 'intent' || p.status === 'planned')
        ? `<button type="button" class="btn btn-primary" ${action('income-compare')}>${T.compare}</button>` : ''}
      <button type="button" class="btn btn-sm" ${action('income-review')}>${T.review}</button>
      <button type="button" class="btn btn-sm btn-ghost" ${action('income-later')}>${T.later}</button>
    </div>`;
  return `<div class="card">
    <div class="card-h"><span class="card-i">🔁</span><b>${T.title}</b></div>
    <p>${$t('card.incomeReview.trigger', { before: U.money(c.before), after: U.money(c.after) })}</p>
    <h5>${T.impact}</h5>
    ${c.impact.length ? `<ul>${c.impact.map(x => `<li>${U.md(x)}</li>`).join('')}</ul>` : `<p>${T.noImpact}</p>`}
    ${fingerprint('ef', s) !== c.basis ? `<p class="fine">${T.stale}</p>` : ''}
    <p class="fine">${T.confirm}</p>${buttons}
  </div>`;
}
