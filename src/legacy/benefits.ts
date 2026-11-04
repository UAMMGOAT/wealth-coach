/* "Money you only get if you file" (SEG-02 #33): the Canada Groceries and Essentials Benefit (CGEB, formerly the
 * GST/HST credit). Parameters are the ones in PRD §5 and FLOWS-AND-ACCEPTANCE §1, checked on canada.ca on 2026-11-04:
 * the July 2026 – June 2027 payments are based on the 2025 tax return. For a single person the basic amount is 445 a
 * year; the single supplement only starts above 11,564 of net income, and nothing is taken off below 46,432 of
 * adjusted family net income. The supplement and reduction rates are not in our sources, so for anyone outside the
 * range where they don't apply we don't estimate: CRA works it out after the return is filed.
 * Notice/deposit reconciliation is in cgeb-check.ts (BEN-01 #36).
 */
import type { State } from './types';

export const CGEB = {
  benefitYear: { from: '2026-07', to: '2027-06' },
  baseYear: 2025,
  single: 445,
  supplementFrom: 11564,
  reductionFrom: 46432,
  minAge: 19,
  /** payment dates published so far; the January and April 2027 dates are announced by CRA */
  paid: ['2026-07-03', '2026-10-05'],
  checkedOn: '2026-11-04',
  guideSource: 'https://www.canada.ca/en/revenue-agency/services/forms-publications/publications/rc4210/canada-groceries-essentials-benefit.html',
  source: 'https://www.canada.ca/en/revenue-agency/services/child-family-benefits/canada-groceries-essentials-benefit.html',
  amountsSource: 'https://www.canada.ca/en/revenue-agency/services/child-family-benefits/canada-groceries-essentials-benefit/how-much/payment-amounts.html',
};

export interface CgebEstimate {
  /** estimate: worked out from the published parameters; unknown: we can't, CRA will; under-age: not eligible yet */
  status: 'estimate' | 'unknown' | 'under-age';
  annual: number | null;
  quarterly: number | null;
  reason: 'no-income' | 'above-supplement' | 'has-family' | null;
}

/** Only the simple case is estimated: single, no children, net income at or below where the supplement starts. */
export function cgebEstimate(s: State): CgebEstimate {
  const ly = s.tax.lastYear, none = (reason: CgebEstimate['reason']): CgebEstimate => ({ status: 'unknown', annual: null, quarterly: null, reason });
  if (s.user.age < CGEB.minAge) return { status: 'under-age', annual: null, quarterly: null, reason: null };
  if (s.profile.kidAge != null) return none('has-family');
  if (ly?.year !== CGEB.baseYear || ly?.netIncome == null || !Number.isFinite(ly.netIncome) || ly.netIncome < 0) return none('no-income');
  if (ly.netIncome > CGEB.supplementFrom) return none('above-supplement');
  return { status: 'estimate', annual: CGEB.single, quarterly: CGEB.single / 4, reason: null };
}
