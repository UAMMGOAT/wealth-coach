import { $t } from './i18n';
import { U } from './util';
import { Store } from './store';
import { CGEB, cgebEstimate } from './benefits';
import { parseCsv } from './doc-import';
import { parseFinancialInput } from './data-contract';
import { cgebBasis, checkCgeb, receiveCgeb } from './cgeb-check';
import type { Message, Thread } from './types';

type Post = (id: string, m: Record<string, unknown>) => Promise<unknown>;
export function readCgebNotice(csv: string): { annual: string; quarterly: string; paymentDate: string } | null {
  const rows = parseCsv(csv);
  if (rows[0]?.map(x => x.trim().toLowerCase()).join(',') !== 'field,value') return null;
  const fields = Object.fromEntries(rows.slice(1).map(r => [r[0]?.trim(), r[1]?.trim()]));
  if (!['annual', 'quarterly', 'paymentDate'].every(k => fields[k] != null)) return null;
  return { annual: fields.annual, quarterly: fields.quarterly, paymentDate: fields.paymentDate };
}
export function makeCgebFlow({ post, resnap }: { post: Post; resnap: () => void }) {
  const open = (t: Thread) => post(t.id, { card: { type: 'cgeb', annual: '', quarterly: '', paymentDate: CGEB.paid[1], source: $t('cgeb.manual') } });
  function op(t: Thread, m: Message, op: string) {
    const c = m.card;
    if (op === 'cgeb-file') {
      const input = document.createElement('input'); input.type = 'file'; input.accept = '.csv,text/csv';
      input.onchange = async () => {
        const f = input.files?.[0]; if (!f) return;
        if (f.size > 200000 || !/\.csv$/i.test(f.name)) return post(t.id, { text: $t('cgeb.invalid') });
        const fields = readCgebNotice(await f.text());
        if (!fields) return post(t.id, { text: $t('cgeb.invalid') });
        Store.set(() => { Object.assign(c, fields, { source: f.name }); });
      }; input.click(); return;
    }
    if (op === 'cgeb-notice' && !c.check) {
      const notice = checkCgeb(Store.s, { annual: parseFinancialInput(String(c.annual)), quarterly: parseFinancialInput(String(c.quarterly)), paymentDate: String(c.paymentDate), source: String(c.source) }, U.uid('cgeb'));
      if (!notice || c.scope !== true) return post(t.id, { text: $t('cgeb.invalidScope') });
      Store.set(s => { s.cgebChecks ??= []; s.cgebChecks.push(notice); c.check = notice.id; c.amount = ''; c.receivedDate = new Date().toLocaleDateString('en-CA'); }); return;
    }
    const check = Store.s.cgebChecks?.find(n => n.id === c.check); if (!check || check.received) return;
    if (op === 'cgeb-missing') { Store.set(() => { check.notReceivedAt = new Date().toISOString(); }); return; }
    if (op === 'cgeb-received') {
      if (!['included', 'add'].includes(String(c.balanceChoice))) return post(t.id, { text: $t('cgeb.balanceRequired') });
      let ok = false; Store.set(s => { ok = receiveCgeb(s, check, { amount: parseFinancialInput(String(c.amount)), date: String(c.receivedDate), includedInBalance: c.balanceChoice === 'included' }); });
      if (!ok) return post(t.id, { text: $t('cgeb.stale') });
      resnap();
    }
  }
  function input(_t: Thread, m: Message, op: string, _arg: string, value: string | boolean) {
    const fields = ['annual', 'quarterly', 'paymentDate', 'scope', 'amount', 'receivedDate', 'balanceChoice'];
    if (fields.includes(op.replace('cgeb-', ''))) Store.set(() => { m.card[op.replace('cgeb-', '')] = value; });
  }
  return { open, op, input };
}
export function renderCgeb(c: Message['card'], action: (op: string) => string, input: (op: string) => string): string {
  const s = Store.s, C = $t('cgeb'), e = cgebEstimate(s), check = s.cgebChecks?.find(n => n.id === c.check);
  const btn = (label: string, op: string) => `<button type="button" class="btn btn-sm" ${action(op)}>${label}</button>`;
  const field = (key: string, label: string, type = 'number') => `<label>${label}<input type="${type}" ${type === 'number' ? 'min="0" step="0.01"' : ''} value="${U.esc(c[key] ?? '')}" ${input(`cgeb-${key}`)}></label>`;
  const header = `<div class="card"><div class="card-h"><span class="card-i">💵</span><b>${C.title}</b></div><p>${C.period}</p>
    <table class="tbl"><tbody><tr><th>${C.base}</th><td>2025</td></tr><tr><th>${C.basic}</th><td>${U.money(CGEB.single)}</td></tr><tr><th>${C.supplement}</th><td>${U.money(CGEB.supplementFrom)}</td></tr><tr><th>${C.phaseout}</th><td>${U.money(CGEB.reductionFrom)}</td></tr></tbody></table>
    <p class="fine"><a href="${CGEB.amountsSource}" target="_blank" rel="noopener">${C.source}</a> · ${CGEB.checkedOn}</p><p>${C.scopeHelp}</p>`;
  if (s.tax.lastYear?.filed !== true) return `${header}<p>${C.backfile}</p><a href="${CGEB.guideSource}" target="_blank" rel="noopener">${C.fileHelp}</a><p>${C.notCash}</p></div>`;
  if (e.status !== 'estimate') return `${header}<p>${C.unsupported}</p><p>${C.notCash}</p></div>`;
  if (!check) return `${header}<p>${$t('cgeb.estimate', { annual: U.money(e.annual), quarterly: U.money(e.quarterly, { cents: true }) })}</p><p>${C.noticeHelp}</p>${btn(C.upload, 'cgeb-file')}<p class="fine">${U.esc(c.source)}</p><div class="form-grid">${field('annual', C.annual)}${field('quarterly', C.quarterly)}<label>${C.paymentDate}<select ${input('cgeb-paymentDate')}>${CGEB.paid.map(d => `<option value="${d}"${c.paymentDate === d ? ' selected' : ''}>${d}</option>`).join('')}</select></label></div><label><input type="checkbox"${c.scope ? ' checked' : ''} ${input('cgeb-scope')}>${C.scopeConfirm}</label><p>${C.notCash}</p>${btn(C.confirmNotice, 'cgeb-notice')}</div>`;
  if (check.received) return `${header}<p>${$t('cgeb.received', { amount: U.money(check.received.amount, { cents: true }), date: check.received.date })}</p><p>${check.received.includedInBalance ? C.alreadyIncluded : C.credited}</p></div>`;
  const stale = check.basis !== cgebBasis(s);
  return `${header}<p>${check.status === 'consistent' ? C.consistent : $t('cgeb.different', { annual: U.money(check.annual - e.annual, { cents: true }), quarterly: U.money(check.quarterly - e.quarterly, { cents: true }) })}</p>${check.status === 'different' ? `<p>${C.reasons}</p>` : ''}<p>${$t('cgeb.notice', { annual: U.money(check.annual, { cents: true }), quarterly: U.money(check.quarterly, { cents: true }), date: check.paymentDate, source: U.esc(check.source) })}</p>
    ${check.notReceivedAt ? `<p>${C.missing}</p><a href="${CGEB.guideSource}" target="_blank" rel="noopener">${C.fileHelp}</a>` : ''}<p>${C.notCash}</p>${stale ? `<p>${C.stale}</p>` : `<div class="form-grid">${field('amount', C.actual)}${field('receivedDate', C.receivedDate, 'date')}<label>${C.balance}<select ${input('cgeb-balanceChoice')}><option value="">${C.choose}</option><option value="included"${c.balanceChoice === 'included' ? ' selected' : ''}>${C.included}</option><option value="add"${c.balanceChoice === 'add' ? ' selected' : ''}>${C.add}</option></select></label></div>${btn(C.confirmReceived, 'cgeb-received')}${btn(C.notReceived, 'cgeb-missing')}`}</div>`;
}
