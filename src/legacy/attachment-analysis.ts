import { documentSummary, type AttachmentReport } from '../../shared/attachments';
import { U } from './util';
import { $t } from './i18n';

export function renderAttachmentReport(report: AttachmentReport): string {
  const A = $t('attachments'), summary = documentSummary(report);
  const money = (n: number) => U.esc(new Intl.NumberFormat('en-CA', { style: 'currency', currency: report.currency || 'CAD', currencyDisplay: 'code' }).format(n));
  const t = summary.totals;
  return `<div class="card attachment-report"><div class="attachment-report-head"><span class="attachment-report-icon" aria-hidden="true">↗</span><div><b>${A.reportTitle}</b><span>${U.esc(report.name)}</span></div><span class="attachment-ai">${A.extracted}</span></div>
    <p class="attachment-period">${U.esc(report.period || A.unknownPeriod)} · ${U.esc(report.currency || A.unknownCurrency)}</p>
    ${!report.complete ? `<p class="attachment-notice">${A.partial}</p>` : ''}
    ${t ? `<div class="attachment-totals"><div><span>${A.income}</span><b>${money(t.income)}</b></div><div><span>${A.spending}</span><b>${money(t.spending)}</b></div><div class="attachment-net"><span>${A.net}</span><b>${money(t.net)}</b></div></div>${t.due ? `<p class="small">${A.due}: <b>${money(t.due)}</b></p>` : ''}${t.transfers ? `<p class="fine">${A.transfers}: ${money(t.transfers)}</p>` : ''}` : `<p class="attachment-notice">${A.checkCurrency}</p>`}
    ${summary.spendingByCategory.length ? `<h4>${A.categories}</h4><ul class="attachment-categories">${summary.spendingByCategory.map(row => `<li><span>${U.esc(row.category)}</span><b>${money(row.amount)}</b></li>`).join('')}</ul>` : ''}
    ${report.notes.length ? `<ul class="attachment-notes">${report.notes.map(n => `<li>${U.esc(n)}</li>`).join('')}</ul>` : ''}
    <details class="attachment-details"><summary>${$t('attachments.details', { n: report.transactions.length })}</summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${A.description}</th><th>${A.type}</th><th>${A.amount}</th></tr></thead><tbody>${report.transactions.map(row => `<tr><td>${U.esc(row.description)}${row.date ? `<small>${U.esc(row.date)}</small>` : ''}</td><td>${U.esc(A.directions[row.direction])}</td><td class="num">${report.currency ? money(row.amount) : U.esc(row.amount.toFixed(2))}</td></tr>`).join('')}</tbody></table></div>${report.balances.length ? `<ul class="attachment-categories">${report.balances.map(b => `<li><span>${U.esc(b.label)}</span><b>${report.currency ? money(b.amount) : U.esc(b.amount.toFixed(2))}</b></li>`).join('')}</ul>` : ''}</details>
    <p class="fine">${A.review}</p></div>`;
}
