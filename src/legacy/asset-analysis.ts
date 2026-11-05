import { Engine } from './engine';
import { assetRecords, assetValue, goalBalance, netWorth } from './assets';
import { inspectProfile, inspectFinancialData } from './data-contract';
import { planHealth } from './plan-health';
import type { State } from './types';

/** Local asset inspection does not depend on unrelated purchase fields being complete. */
export function analyzeAssets(s: State, today: string) {
  const worth = netWorth(s), p = s.profile;
  const records = assetRecords(p).filter(a => !a.archived);
  const stale = records.filter(a => !a.date || (Date.parse(today) - Date.parse(a.date)) > 31 * 86400000).map(a => a.id);
  const liquid = records.filter(a => a.kind !== 'physical' && a.available);
  const liquidValues = liquid.map(assetValue);
  const available = liquidValues.some(v => v == null) ? null : Math.round(liquidValues.reduce((n, v) => n + v, 0) * 100) / 100;
  const ready = inspectProfile(p).status === 'ready';
  const wholePlanReady = inspectFinancialData(s).status === 'ready';
  const education = ready && p.kidAge != null ? Engine.eduPlan(s, s.cats.edu.target ?? null) : null;
  const retirement = ready && s.cats.retire.age != null ? Engine.retirePlan(s, s.cats.retire.age) : null;
  const emergency = ready ? wholePlanReady ? Engine.currentEf(s) : Engine.ef(p) : null;
  return {
    asOf: today, worth, available, stale,
    records, lastUpdate: p.assetBook?.history.at(-1) ?? null,
    funding: { emergency: goalBalance(p, 'ef'), education: goalBalance(p, 'edu'), retirement: goalBalance(p, 'retire'), purchases: worth.extraFunding.fund },
    goals: {
      emergency: emergency ? { saved: emergency.current, target: emergency.target, gap: emergency.gap, fullBy: emergency.doneMonth, timelineBasis: wholePlanReady ? 'current_plan' : 'baseline_only' } : null,
      education: education ? { saved: goalBalance(p, 'edu'), target: s.cats.edu.target ?? null, projectedBalance: Math.round(education.proj), targetStatus: s.cats.edu.target == null ? 'not_set' : 'set', neededPerMonth: education.need } : null,
      retirement: retirement ? { saved: goalBalance(p, 'retire'), projectedBalance: Math.round(retirement.proj), age: s.cats.retire.age } : null,
    },
    monthly: ready ? { ...Engine.cashflow(p), remainingForPurchases: Engine.allocation(s).remainder } : null,
    plan: planHealth(s), wholePlanReady,
    limitations: ['User-reported values; no live market feed or bank connection.', 'Unknown values are excluded from recorded totals; unknown debt principal prevents a complete net worth.',
      'Goal projections use existing no-growth assumptions and RESP grant assumptions; no tax, fees or inflation adjustment.',
      'Allocation amounts are CAD planning earmarks. No money has moved. Purchase funding is shared across purchase wishes.',
      'Available means user-marked accessible, before taxes, fees and existing goal earmarks. Physical assets are excluded.',
      'Balance changes are not investment returns. News sentiment and market recovery are not predicted.'],
  };
}
