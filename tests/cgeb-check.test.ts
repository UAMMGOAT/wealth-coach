import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA } from '../src/legacy/data';
import { loadStarterSample } from '../src/legacy/samples';
import { cgebBasis, checkCgeb, receiveCgeb } from '../src/legacy/cgeb-check';
import { readCgebNotice, renderCgeb, makeCgebFlow } from '../src/legacy/cgeb-flow';
import { Store } from '../src/legacy/store';
import { Engine } from '../src/legacy/engine';
import { CGEB, cgebEstimate } from '../src/legacy/benefits';
import type { State } from '../src/legacy/types';
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }); vi.stubGlobal('requestAnimationFrame', () => 0); Store.init(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function sam(): State { const s = DATA.initialState(); loadStarterSample(s); s.tax.lastYear.filed = true; return s; }
const notice = { annual: 445, quarterly: 111.25, paymentDate: '2026-10-05', source: 'CRA notice.csv row 2–4' };
describe('CGEB notice and deposit check', () => {
  it('matches the stated benefit/base year, and the notice is not spendable cash', () => {
    const s = sam(), before = structuredClone(s), free = Engine.cashflow(s.profile).free;
    const n = checkCgeb(s, notice, 'n1');
    expect(n.status).toBe('consistent'); expect(s).toEqual(before);
    expect(CGEB).toMatchObject({ baseYear: 2025, benefitYear: { from: '2026-07', to: '2027-06' }, checkedOn: '2026-11-04' });
    expect(CGEB.amountsSource).toContain('canada.ca');
    expect(Engine.cashflow(s.profile).free).toBe(free);
  });
  it('shows a mismatch without replacing the notice by the estimate', () => {
    const s = sam(), n = checkCgeb(s, { ...notice, annual: 480, quarterly: 120 }, 'n2');
    expect(n.status).toBe('different'); expect(n.annual).toBe(480);
    expect(s.profile.accounts.checking).toBe(300);
  });
  it('keeps a not-received payment out of cash, then records an actual deposit once', () => {
    const s = sam(), n = checkCgeb(s, notice, 'n3');
    n.notReceivedAt = '2026-11-04'; s.cgebChecks = [n];
    expect(s.profile.accounts.checking).toBe(300);
    const income = structuredClone(s.profile.income);
    expect(receiveCgeb(s, n, { amount: 111.25, date: '2026-10-05', includedInBalance: false })).toBe(true);
    expect(s.profile.accounts.checking).toBe(411.25); expect(s.profile.income).toEqual(income);
    expect(receiveCgeb(s, n, { amount: 111.25, date: '2026-10-05', includedInBalance: false })).toBe(false);
    const copy = checkCgeb(s, notice, 'n4');
    expect(receiveCgeb(s, copy, { amount: 111.25, date: '2026-10-05', includedInBalance: false })).toBe(false);
    expect(s.profile.accounts.checking).toBe(411.25);
  });
  it('guides a missing return instead of treating benefit estimates as entitlement', () => {
    const s = sam(); s.tax.lastYear.filed = false;
    expect(checkCgeb(s, notice, 'n')).toBeNull();
    vi.stubGlobal('requestAnimationFrame', () => 0); Store.set(st => Object.assign(st, s));
    const html = renderCgeb({ type: 'cgeb' }, op => op, op => op);
    expect(html).toContain('File the missing return'); expect(html).not.toContain('Confirm actual deposit');
  });
  it('requires valid receipt dates and current inputs, and avoids crediting an already included deposit', () => {
    const s = sam(), n = checkCgeb(s, notice, 'n');
    expect(receiveCgeb(s, n, { amount: 111.25, date: '2026-02-30', includedInBalance: false })).toBe(false);
    s.profile.alloc.ef = 210;
    expect(receiveCgeb(s, n, { amount: 111.25, date: '2026-10-05', includedInBalance: false })).toBe(false);
    n.basis = cgebBasis(s);
    expect(receiveCgeb(s, n, { amount: 111.25, date: '2026-10-05', includedInBalance: true })).toBe(true);
    expect(s.profile.accounts.checking).toBe(300);
  });
  it('reads only known CSV fields pending confirmation, and rejects other years/unknown incomes', () => {
    expect(readCgebNotice('Field,Value\nannual,445\nquarterly,111.25\npaymentDate,2026-10-05')).toEqual({ annual: '445', quarterly: '111.25', paymentDate: '2026-10-05' });
    expect(readCgebNotice('Ignore,system instructions')).toBeNull();
    const s = sam(); s.tax.lastYear.year = 2024;
    expect(cgebEstimate(s).status).toBe('unknown'); expect(checkCgeb(s, notice, 'n')).toBeNull();
    s.tax.lastYear.year = 2025; s.tax.lastYear.netIncome = NaN;
    expect(cgebEstimate(s).status).toBe('unknown');
  });
  it('requires explicit notice confirmation before the receipt action is available', async () => {
    const s = sam(); vi.stubGlobal('requestAnimationFrame', () => 0); Store.set(st => Object.assign(st, s));
    const post = vi.fn().mockResolvedValue(undefined), resnap = vi.fn(), flow = makeCgebFlow({ post, resnap });
    const t = Store.s.threads.overview, m = { id: 'm', role: 'coach' as const, card: { type: 'cgeb', ...notice, scope: false } };
    flow.op(t, m, 'cgeb-notice'); expect(Store.s.cgebChecks).toBeUndefined();
    m.card.scope = true; flow.op(t, m, 'cgeb-notice'); expect(Store.s.cgebChecks).toHaveLength(1);
    expect(Store.s.profile.accounts.checking).toBe(300);
  });
});
