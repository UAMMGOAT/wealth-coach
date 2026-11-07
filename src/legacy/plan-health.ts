/* Is the confirmed plan still the plan? (REVIEW-01 #30, technical contract §5 "profile updated → old scenarios stale").
 * After income, spending or a purchase changes, the saved plan is re-run on the latest numbers. It no longer holds
 * as confirmed when a purchase moves later, no longer fits in the plan's horizon, the plan would dip below the
 * chequing buffer, or a purchase on the list isn't in it. Purchases moving earlier are good news, not a reason.
 * A plan that no longer holds is marked out of date until the user compares the options again and confirms a new one.
 */
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { inspectFinancialData } from './data-contract';
import { ruleExcluding } from './memory';
import type { State } from './types';

export interface PlanHealth {
  /** none: no plan; unknown: data incomplete, can't tell; ok; stale: doesn't hold as confirmed */
  status: 'none' | 'unknown' | 'ok' | 'stale';
  reasons: string[];
}

const L = (k: string, p?: Record<string, unknown>) => $t(`plan.why.${k}`, p);

/** Re-run the confirmed plan on the current numbers. Read-only. */
export function planHealth(s: State): PlanHealth {
  if (!s.plan) return { status: 'none', reasons: [] };
  if (inspectFinancialData(s).status !== 'ready') return { status: 'unknown', reasons: [] };
  const re = Engine.replan(s), reasons: string[] = [];
  const conflict = ruleExcluding(s, s.plan.scenario);
  if (conflict) reasons.push(L('rule', { rule: $t(`memory.rule.${conflict.key}`) }));
  for (const x of re.items) {
    const was = s.plan.sched[x.id];
    if (was === undefined) reasons.push(L('added', { name: x.name }));
    else if (x.m == null) reasons.push(L('cant', { name: x.name }));
    else if (x.m > was) reasons.push(L('later', { name: x.name, a: U.monthLabel(U.addMonths(DATA.START, was)), b: U.monthLabel(x.month) }));
  }
  if (re.short > 0) reasons.push(L('short', { amt: U.money(re.short), month: U.monthLabel(re.shortMonth) }));
  return { status: reasons.length ? 'stale' : 'ok', reasons };
}

/** Record the plan's health on the state (call inside Store.set). Returns whether it just became out of date. */
export function markPlanHealth(s: State): { became: boolean; health: PlanHealth } {
  const health = planHealth(s);
  if (!s.plan || health.status === 'unknown') return { became: false, health };
  if (health.status === 'stale') {
    const became = !s.plan.stale;
    // keep when it first went out of date; the reasons follow the latest numbers
    s.plan.stale = { since: s.plan.stale?.since ?? new Date().toISOString(), reasons: health.reasons };
    return { became, health };
  }
  if (s.plan.stale) delete s.plan.stale;   // the numbers came back: the confirmed plan holds again
  return { became: false, health };
}
