import { analyzeAssets } from './asset-analysis';
import { DATA } from './data';
import { Engine } from './engine';
import { FINANCIAL_CONTEXT, inspectFinancialData } from './data-contract';
import type { State } from './types';

/** Read-only boundary for AGENT-01. Missing facts remain null, never synthetic zeroes. */
export function getFinancialSnapshot(s: State) {
  const readiness = inspectFinancialData(s);
  const facts = structuredClone({ profile: s.profile, purchases: s.purchases, goals: s.cats, priority: s.priority, urgency: s.urgency, plan: s.plan });
  const assets = analyzeAssets(s, DATA.NOW.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }));
  const context = { ...FINANCIAL_CONTEXT, startMonth: DATA.START, schemaVersion: s.version, dataVersion: s.dataVersion };
  if (readiness.status !== 'ready') return { ...readiness, context, facts, assets, calculations: null };
  const cashflow = Engine.cashflow(s.profile), allocation = Engine.allocation(s), emergency = Engine.currentEf(s);
  return { ...readiness, context, facts, assets, calculations: { cashflow, allocation, emergency, baselineEmergency: Engine.ef(s.profile), initialPurchaseFunds: Engine.potStart(s.profile) } };
}
