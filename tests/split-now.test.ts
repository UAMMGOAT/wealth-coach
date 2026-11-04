/* #98 item 1: once a plan that changes the split for its first months is confirmed (option D), the Monthly split
 * shows this month's amounts as the big numbers and the base setting under each; the sliders still edit the base. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Panel } from '../src/legacy/panel';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { U } from '../src/legacy/util';
import { $t } from '../src/legacy/i18n';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); st.threads.purchase = DATA.newThread('purchase'); st.threadOrder.push('purchase'); st.active = 'purchase'; });
}
async function confirm(sc: string) {
  await Coach.post('purchase', { text: 'card', card: { type: 'confirm', what: 'purchase', sc, remindAt: '2026-12-20T09:00:00Z' } });
  Coach.cardOp({ dataset: { t: 'purchase', m: Store.s.threads.purchase.messages.at(-1).id, op: 'confirm' } });
  await Coach.post('purchase', []);
}
const text = (html: string) => html.replace(/<[^>]+>/g, '');
const section = (html: string) => html.slice(html.indexOf('data-k="sec-alloc"'), html.indexOf('data-k="sec-checks"'));
const row = (html: string, label: string) => {
  const i = html.indexOf(`<span class="lg-l">${label}</span>`);
  return html.slice(i, html.indexOf('</div>', i));
};

describe('Monthly split under a confirmed plan', () => {
  it('shows only the base amounts when no plan changes this month', () => {
    setup();
    const html = section(Panel.render(Store.s));
    expect(html).not.toContain('lg-base');
    expect(html).not.toContain('lg-now');
  });

  it('after confirming D: the big numbers are this month’s, the base is under them, the sliders keep the base', async () => {
    setup();
    await confirm('D');
    const s = Store.s, cut = s.plan.efCut;
    expect(cut).toBeTruthy();
    const base = s.profile.alloc.ef, less = Math.min(cut.amount, base);
    const html = section(Panel.render(s));
    expect(html).toContain($t('panel.alloc.now', { id: 'D', month: U.monthLabel(DATA.START), n: cut.months }));

    const ef = row(html, $t('engine.names.ef'));
    expect(ef).toContain(U.money(base - less));
    expect(text(ef)).toContain($t('panel.alloc.base', { amt: U.money(base) }));
    expect(ef).toContain(`value="${base}"`);   // the slider edits the base setting

    const fund = row(html, $t('engine.names.fund'));
    expect(text(fund)).toContain($t('panel.alloc.base', { amt: '' }).trim());
    expect(fund.split('data-action="calc"').length - 1).toBe(2);   // this month's amount and the base can both be explained
    // the other savings aren't changed by the plan
    expect(row(html, $t('engine.names.edu'))).not.toContain('lg-base');
  }, 30_000);
});
