import { CGEB, cgebEstimate } from './benefits';
import { fingerprint } from './calc-ref';
import { claimOnce } from './state-guard';
import type { State } from './types';

export interface CgebCheck { id: string; annual: number; quarterly: number; paymentDate: string; source: string; confirmedAt: string; basis: string; status: 'consistent' | 'different'; received?: { amount: number; date: string; includedInBalance: boolean; at: string }; notReceivedAt?: string }
export const cgebBasis = (s: State) => JSON.stringify([fingerprint('ef', s), s.tax.lastYear, s.user.age, s.profile.kidAge]);
/** Only the low-income single-person demonstration is calculated. A CRA notice remains the authority. */
export function checkCgeb(s: State, notice: Pick<CgebCheck, 'annual' | 'quarterly' | 'paymentDate' | 'source'>, id: string): CgebCheck | null {
  const e = cgebEstimate(s);
  if (s.tax.lastYear?.filed !== true || e.status !== 'estimate' || ![notice.annual, notice.quarterly].every(v => Number.isFinite(v) && v >= 0 && v <= 100000) || !CGEB.paid.includes(notice.paymentDate) || !notice.source.trim()) return null;
  return { ...notice, id, confirmedAt: new Date().toISOString(), basis: cgebBasis(s), status: Math.abs(notice.annual - e.annual) < 0.005 && Math.abs(notice.quarterly - e.quarterly) < 0.005 ? 'consistent' : 'different' };
}
/** An entitlement never reaches cashflow. Only an explicitly confirmed, not-already-counted deposit credits cash once. */
export function receiveCgeb(s: State, check: CgebCheck, receipt: { amount: number; date: string; includedInBalance: boolean }): boolean {
  const d = new Date(`${receipt.date}T12:00:00Z`);
  if (check.received || cgebBasis(s) !== check.basis || !Number.isFinite(receipt.amount) || receipt.amount <= 0 || receipt.amount > 100000 || !/^\d{4}-\d{2}-\d{2}$/.test(receipt.date) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== receipt.date || receipt.date < check.paymentDate || receipt.date > new Date().toLocaleDateString('en-CA') || s.profile.accounts.checking == null) return false;
  if (!claimOnce(s, `cgeb-received:${check.paymentDate}`, 'cgeb', { ref: check.id, basis: check.basis })) return false;
  check.received = { ...receipt, at: new Date().toISOString() };
  if (!receipt.includedInBalance) s.profile.accounts.checking = Math.round((s.profile.accounts.checking + receipt.amount) * 100) / 100;
  return true;
}
