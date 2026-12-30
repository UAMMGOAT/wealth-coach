import type { Profile, State } from './types';

/** M1 keeps the legacy engine's CAD-dollar API; converting to cents is a separate migration. */
export const FINANCIAL_CONTEXT = {
  currency: 'CAD', amountUnit: 'dollars', incomeBasis: 'net_monthly',
  asOf: '2026-10-27', startMonth: '2026-11',
  monthlyOrder: 'income_then_allocations_then_purchases',
} as const;
export const DATASET_VERSION = 'family-2026-10-v1';
export const STATE_SCHEMA_VERSION = 4;
/** Months in the purchase simulation, from startMonth. A wanted month outside it is invalid input, never silently ignored. */
export const PLAN_HORIZON_MONTHS = 36;
/** Last month of the simulation (YYYY-MM), for form max values and validation */
export function lastPlanMonth(): string {
  const [y, m] = FINANCIAL_CONTEXT.startMonth.split('-').map(Number);
  const k = y * 12 + (m - 1) + PLAN_HORIZON_MONTHS - 1;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
}

export interface DataIssue { path: string; reason: 'missing' | 'invalid' }
export interface DataReadiness {
  status: 'ready' | 'needs_info' | 'invalid';
  missingFields: string[];
  invalidFields: string[];
}

function readiness(issues: DataIssue[]): DataReadiness {
  const missingFields = issues.filter(x => x.reason === 'missing').map(x => x.path);
  const invalidFields = issues.filter(x => x.reason === 'invalid').map(x => x.path);
  return { status: invalidFields.length ? 'invalid' : missingFields.length ? 'needs_info' : 'ready', missingFields, invalidFields };
}

/** Empty form fields stay unknown; invalid entries never become zero. */
export function parseFinancialInput(raw: string, integer = false): number | null {
  if (!raw.trim()) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) return NaN;
  return value;
}

function numberIssue(issues: DataIssue[], path: string, value: unknown, integer = false) {
  if (value == null || value === '') issues.push({ path, reason: 'missing' });
  else if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) issues.push({ path, reason: 'invalid' });
}

function cashflowIssues(p: Profile): DataIssue[] {
  const issues: DataIssue[] = [];
  for (const key of ['currency', 'amountUnit', 'incomeBasis'] as const) {
    if (p[key] == null) issues.push({ path: key, reason: 'missing' });
    else if (p[key] !== FINANCIAL_CONTEXT[key]) issues.push({ path: key, reason: 'invalid' });
  }
  for (const group of ['income', 'fixed', 'daily'] as const) {
    if (!Array.isArray(p[group])) { issues.push({ path: group, reason: 'missing' }); continue; }
    p[group].forEach((item, i) => numberIssue(issues, `${group}.${i}.amount`, item?.amount));
  }
  if (!Array.isArray(p.debts)) issues.push({ path: 'debts', reason: 'missing' });
  else p.debts.forEach((d, i) => {
    numberIssue(issues, `debts.${i}.monthly`, d?.monthly);
    numberIssue(issues, `debts.${i}.months`, d?.months, true);
  });
  return issues;
}

export function inspectCashflow(p: Profile): DataReadiness { return readiness(cashflowIssues(p)); }

export function inspectProfile(p: Profile): DataReadiness {
  const issues = cashflowIssues(p);
  for (const key of ['checking', 'ef', 'edu', 'retire'] as const) numberIssue(issues, `accounts.${key}`, p.accounts?.[key]);
  for (const key of ['ef', 'edu', 'retire'] as const) numberIssue(issues, `alloc.${key}`, p.alloc?.[key]);
  numberIssue(issues, 'bufferMin', p.bufferMin);
  // null in these two legacy settings means "derive from bills / recommendation", not a missing fact.
  if (p.ef?.months != null) {
    numberIssue(issues, 'ef.months', p.ef.months, true);
    if (p.ef.months === 0) issues.push({ path: 'ef.months', reason: 'invalid' });
  }
  if (p.ef?.necessary != null) numberIssue(issues, 'ef.necessary', p.ef.necessary);
  if (!['stable', 'variable', 'volatile'].includes(p.ef?.stability)) issues.push({ path: 'ef.stability', reason: p.ef?.stability == null ? 'missing' : 'invalid' });
  if (!['self', 'kids', 'sole'].includes(p.ef?.family)) issues.push({ path: 'ef.family', reason: p.ef?.family == null ? 'missing' : 'invalid' });
  if (typeof p.ef?.afterDebt !== 'boolean') issues.push({ path: 'ef.afterDebt', reason: 'missing' });
  return readiness(issues);
}

export function inspectFinancialData(s: State): DataReadiness {
  const profile = inspectProfile(s.profile);
  const issues: DataIssue[] = [];
  if (!s.dataVersion) issues.push({ path: 'dataVersion', reason: 'missing' });
  if (s.version !== STATE_SCHEMA_VERSION) issues.push({ path: 'version', reason: 'invalid' });
  s.purchases.filter(p => p.status === 'intent' || p.status === 'planned').forEach(p => {
    const path = `purchases.${p.id}`;
    numberIssue(issues, `${path}.price`, p.price);
    numberIssue(issues, `${path}.monthly`, p.monthly);
    if (p.flexible == null) issues.push({ path: `${path}.flexible`, reason: 'missing' });
    else if (typeof p.flexible !== 'boolean') issues.push({ path: `${path}.flexible`, reason: 'invalid' });
    if (!p.wantBy) issues.push({ path: `${path}.wantBy`, reason: 'missing' });
    else if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.wantBy) || p.wantBy > lastPlanMonth()) issues.push({ path: `${path}.wantBy`, reason: 'invalid' });
    if (p.cheaper) numberIssue(issues, `${path}.cheaper.price`, p.cheaper.price);
  });
  const purchases = readiness(issues);
  const missingFields = [...profile.missingFields, ...purchases.missingFields];
  const invalidFields = [...profile.invalidFields, ...purchases.invalidFields];
  return { status: invalidFields.length ? 'invalid' : missingFields.length ? 'needs_info' : 'ready', missingFields, invalidFields };
}

export class FinancialDataError extends Error {
  constructor(public readonly readiness: DataReadiness) {
    super(`Financial data requires attention: ${[...readiness.missingFields, ...readiness.invalidFields].join(', ')}`);
    this.name = 'FinancialDataError';
  }
}
export function requireReady(result: DataReadiness): void {
  if (result.status !== 'ready') throw new FinancialDataError(result);
}
