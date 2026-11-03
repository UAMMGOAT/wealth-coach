/* The second demo persona (SEG-02 #33): 19, a part-time job, filing taxes for the first time.
 * Numbers follow FLOWS-AND-ACCEPTANCE §1 "第二个演示 persona": after-tax income 1,800 a month; essentials 1,000 (shares
 * rent and food with family); optional 300; phone and other bills 100; no debt. Free each month 400. Emergency fund
 * 200 now; the user confirms one month of essentials (1,000 + 100 = 1,100) as the target and saves 200 a month, full
 * at the end of month 5. 2025 net income 9,000 (started working in the second half of 2025).
 *
 * Loading it replaces the sample household, so it is only offered before anything is confirmed (onboarding not
 * finished, no plan, no tasks). It never overwrites data the user confirmed.
 */
import { $t } from './i18n';
import type { State } from './types';

/** Can the sample be loaded without overwriting anything the user confirmed? */
export const canLoadSample = (s: State) => !s.onboarded && !s.plan && !(s.tasks || []).length && !(s.decisions || []).length;

export function loadStarterSample(s: State): boolean {
  if (!canLoadSample(s)) return false;
  const N = $t('data.starter');
  s.user = { ...s.user, name: N.userName, age: 19 };
  const p = s.profile;
  p.household = N.household;
  p.kidAge = null;
  p.income = [{ id: 'i1', name: N.names.i1, amount: 1800 }];
  p.fixed = [{ id: 'f1', name: N.names.f1, amount: 100 }];
  p.daily = [
    { id: 'd1', name: N.names.d1, amount: 1000, essential: true },
    { id: 'd3', name: N.names.d3, amount: 300 },
  ];
  p.debts = [];
  p.accounts = { checking: 300, ef: 200, edu: 0, retire: 0 };
  p.accountNames = { ...p.accountNames, ef: N.accounts.ef, edu: N.accounts.edu, retire: N.accounts.retire };
  p.bufferMin = 300;
  // stability and how many months are asked in onboarding; family starts at the guide's guess and is asked too
  p.ef = { stability: 'variable', family: 'self', months: null, necessary: null, afterDebt: false };
  p.alloc = { ef: 200, edu: 0, retire: 0 };
  s.purchases = [];
  s.priority = [];
  s.urgency = null;
  s.tax.lastYear = { year: 2025, filed: null, netIncome: 9000 };
  s.sample = 'starter';
  return true;
}
