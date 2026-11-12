import { assetValue, goalBalance } from './assets';
/* Investment drop scenario (STRESS-01 #37, technical contract §3 stress_test).
 * "If my investments drop X%, is my plan still OK?" Only balances that are invested for a goal take the drop:
 * the RESP (education) and RRSP (retirement). The emergency fund, chequing and the purchase fund are cash, so the
 * purchase plan and the emergency-fund date don't move. Like the rest of the engine there is no growth model:
 * the result is a what-if on today's balances, labelled as a scenario and never as a forecast.
 */
import { Engine } from './engine';
import type { State } from './types';

export const STRESS_DEFAULT = 20;
export const STRESS_MIN = 5;
export const STRESS_MAX = 90;

export interface StressGoal {
  id: 'edu' | 'retire';
  /** balance before and after the drop */
  balance: number;
  after: number;
  /** balance × rate */
  loss: number;
  monthly: number;
  /** projected balance at the goal date, without and with the drop (null when the date isn't set) */
  projected: { base: number | null; scenario: number | null };
  /** education target, if the user set one; and the monthly saving needed to still reach it */
  target: number | null;
  need: { base: number | null; scenario: number | null };
  /** retirement: months of the current monthly saving that make up the loss (null if nothing is saved monthly) */
  recoveryMonths: number | null;
  /** years until the goal date; null when the retirement age isn't set */
  years: number | null;
}

export interface StressResult {
  kind: 'scenario';
  /** whole percent, e.g. 20 */
  rate: number;
  goals: StressGoal[];
  /** total drop across the invested balances */
  loss: number;
}

export const clampRate = (n: unknown) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(STRESS_MAX, Math.max(STRESS_MIN, v)) : STRESS_DEFAULT;
};

/** Apply a drop of `ratePct`% to the invested balances and compare with the baseline. Read-only. */
export function stressTest(s: State, ratePct: number = STRESS_DEFAULT): StressResult {
  const rate = clampRate(ratePct), p = s.profile;
  const dropped = structuredClone(s);
  dropped.profile.accounts.edu -= Math.round(p.accounts.edu * rate / 100);
  dropped.profile.accounts.retire -= Math.round(p.accounts.retire * rate / 100);
  // A mixed custom account is shocked proportionally; cash and GICs are held flat.
  // Unknown compositions use a whole-account investment shock, not a market forecast.
  for (const a of dropped.profile.assetBook?.entries ?? []) {
    if (a.core || a.archived || a.kind !== 'investment') continue;
    const before = assetValue(a);
    if (before == null || !before) continue;
    if (a.mode === 'balance') a.balance *= 1 - rate / 100;
    else for (const h of a.holdings) {
      if (h.type === 'Cash' || h.type === 'GIC') continue;
      if (h.unitPrice != null) h.unitPrice *= 1 - rate / 100;
      if (h.value != null) h.value *= 1 - rate / 100;
    }
    const ratio = assetValue(a) / before;
    a.allocations.forEach(x => { x.amount = Math.round(x.amount * ratio * 100) / 100; });
  }
  const loss = { edu: Math.round(goalBalance(p, 'edu') - goalBalance(dropped.profile, 'edu')), retire: Math.round(goalBalance(p, 'retire') - goalBalance(dropped.profile, 'retire')) };

  const eduTarget = s.cats.edu?.target ?? null;
  const eduBase = Engine.eduPlan(s, eduTarget), eduScen = Engine.eduPlan(dropped, eduTarget);
  const edu: StressGoal = {
    id: 'edu', balance: goalBalance(p, 'edu'), after: goalBalance(dropped.profile, 'edu'), loss: loss.edu, monthly: p.alloc.edu,
    projected: { base: Math.round(eduBase.proj), scenario: Math.round(eduScen.proj) },
    target: eduTarget, need: { base: eduBase.need, scenario: eduScen.need },
    recoveryMonths: null, years: eduBase.years,
  };

  const age = s.cats.retire?.age ?? null;
  const retBase = age != null ? Engine.retirePlan(s, age) : null, retScen = age != null ? Engine.retirePlan(dropped, age) : null;
  const retire: StressGoal = {
    id: 'retire', balance: goalBalance(p, 'retire'), after: goalBalance(dropped.profile, 'retire'), loss: loss.retire, monthly: p.alloc.retire,
    projected: { base: retBase ? Math.round(retBase.proj) : null, scenario: retScen ? Math.round(retScen.proj) : null },
    target: null, need: { base: null, scenario: null },
    recoveryMonths: p.alloc.retire > 0 ? Math.ceil(loss.retire / p.alloc.retire) : null,
    years: retBase ? retBase.years : null,
  };

  return { kind: 'scenario', rate, goals: [edu, retire], loss: loss.edu + loss.retire };
}
