import { $t } from './i18n';
import { Store } from './store';
import { Engine } from './engine';
import { U } from './util';
import { fingerprint } from './calc-ref';
import { inspectFinancialData } from './data-contract';
import { claimOnce } from './state-guard';
import type { Message, State, Thread } from './types';

type Post = (tid: string, m: Record<string, unknown>) => Promise<unknown>;
export const paydayKey = (date: string) => `payday:${date}`;
export function validPayday(date: string): boolean {
  const d = new Date(`${date}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === date && date <= new Date().toLocaleDateString('en-CA');
}
/** Only records the user's intent. No balance, budget, task or bank transfer is changed. */
export function confirmPayday(s: State, date: string, basis: string): boolean {
  const p = s.paydays?.find(p => p.date === date);
  if (!p || p.confirmedAt || basis !== fingerprint('ef', s) || s.plan?.stale || inspectFinancialData(s).status !== 'ready') return false;
  const a = Engine.allocation(s);
  if (a.over || !claimOnce(s, `payday-confirm:${date}`, 'payday', { basis })) return false;
  p.confirmedAt = new Date().toISOString();
  p.allocation = a.items.map(({ key, amount }) => ({ key, amount }));
  return true;
}
export function makePaydayFlow({ post }: { post: Post }) {
  function offer(t: Thread) {
    const pending = [...t.messages].reverse().find(m => m.card?.type === 'payday' && !m.card.done);
    if (pending) { Store.set(s => { s.active = t.id; }); return; }
    return post(t.id, { card: { type: 'payday', date: new Date().toLocaleDateString('en-CA'), phase: 'record' } });
  }
  function op(t: Thread, m: Message, op: string) {
    const c = m.card;
    if (c.done === 'confirmed') return;
    if (op === 'payday-record') {
      const date = String(c.date);
      if (!validPayday(date)) return post(t.id, { text: $t('payday.invalid') });
      let accepted = false;
      Store.set(s => {
        if (!claimOnce(s, paydayKey(date), 'payday', { ref: date })) return;
        s.paydays ??= [];
        s.paydays.push({ date, recordedAt: new Date().toISOString() });
        c.phase = 'allocate'; c.basis = fingerprint('ef', s); accepted = true;
      });
      if (!accepted) return post(t.id, { text: $t('payday.duplicate') });
    }
    if (op === 'payday-later') Store.set(() => { c.done = 'later'; });
    if (op === 'payday-resume' || op === 'payday-refresh') Store.set(s => { c.done = undefined; c.basis = fingerprint('ef', s); });
    if (op === 'payday-confirm') {
      let accepted = false;
      Store.set(s => { accepted = confirmPayday(s, String(c.date), String(c.basis)); if (accepted) c.done = 'confirmed'; });
      if (!accepted) return post(t.id, { text: $t('payday.refreshFirst') });
    }
  }
  function input(_t: Thread, m: Message, op: string, _arg: string, value: string) {
    if (op === 'payday-date' && m.card.phase === 'record') Store.set(() => { m.card.date = value; });
  }
  return { offer, op, input };
}
export function renderPayday(c: Message['card'], s: State, action: (op: string) => string, input: string): string {
  const P = $t('payday');
  const button = (label: string, op: string) => `<button type="button" class="btn btn-sm" ${action(op)}>${label}</button>`;
  const header = `<div class="card"><div class="card-h"><span class="card-i">📅</span><b>${P.title}</b></div>`;
  if (c.phase === 'record') return `${header}<p>${P.recordHelp}</p><label>${P.date}<input type="date" value="${U.esc(c.date)}" ${input}></label><div class="card-actions">${button(P.received, 'payday-record')}</div></div>`;
  const trigger = `<p>${$t('payday.trigger', { date: U.esc(c.date) })}</p><p class="fine">${P.noTransfer}</p>`;
  if (c.done === 'confirmed') return `${header}${trigger}<p>${P.confirmed}</p></div>`;
  if (c.done === 'later') return `${header}${trigger}<p>${P.deferred}</p>${button(P.resume, 'payday-resume')}</div>`;
  if (inspectFinancialData(s).status !== 'ready') return `${header}${trigger}<p>${P.missing}</p>${button(P.later, 'payday-later')}</div>`;
  const a = Engine.allocation(s), stale = c.basis !== fingerprint('ef', s);
  return `${header}${trigger}<p>${P.monthly}</p><ul>${a.items.map(i => `<li>${U.esc(i.label)}: ${U.money(i.amount)}</li>`).join('')}</ul>
    ${a.over ? `<p role="status">${P.over}</p>` : ''}${s.plan?.stale ? `<p role="status">${P.planStale}</p>` : ''}
    <div class="card-actions">${stale ? button(P.refresh, 'payday-refresh') : !a.over && !s.plan?.stale ? button(P.confirm, 'payday-confirm') : ''}${button(P.later, 'payday-later')}</div></div>`;
}
