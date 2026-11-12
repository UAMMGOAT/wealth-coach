import { z } from 'zod';
import type { Profile, State } from './types';

export const ASSET_KINDS = ['savings', 'investment', 'physical'] as const;
export const ACCOUNT_TYPES = ['Chequing', 'Savings / HISA', 'TFSA', 'RRSP', 'Spousal RRSP', 'FHSA', 'RESP', 'RRIF', 'LIRA', 'LIF', 'RDSP', 'Non-registered', 'Other'] as const;
export const PRODUCT_TYPES = ['Cash', 'Stock', 'ETF', 'Mutual fund', 'GIC', 'Bond', 'REIT', 'Crypto', 'Other'] as const;
export const PHYSICAL_TYPES = ['Home', 'Vehicle', 'Precious metals', 'Other'] as const;
export const FUNDING_GOALS = ['ef', 'edu', 'retire', 'fund'] as const;
export type FundingGoal = typeof FUNDING_GOALS[number];
export type CoreAccount = 'checking' | 'ef' | 'edu' | 'retire';
export const CORE_KEYS: CoreAccount[] = ['checking', 'ef', 'edu', 'retire'];
const amount = z.number().finite().min(0).max(1e12);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
});
const holdingSchema = z.object({
  id: z.string().min(1).max(80), type: z.enum(PRODUCT_TYPES), name: z.string().trim().min(1).max(100),
  symbol: z.string().trim().max(40), exchange: z.string().trim().max(40),
  quantity: amount.nullable(), unitPrice: amount.nullable(), value: amount.nullable(),
  rate: z.number().finite().min(0).max(100).nullable(), maturity: date.nullable(),
  redeemable: z.boolean(),
});
export type AssetHolding = z.infer<typeof holdingSchema>;
export const assetSchema = z.object({
  id: z.string().min(1).max(80), kind: z.enum(ASSET_KINDS), name: z.string().trim().min(1).max(80),
  accountType: z.string().max(40), institution: z.string().trim().max(80),
  currency: z.enum(['CAD', 'USD', 'EUR', 'GBP']), fx: z.number().finite().positive().max(10000).nullable(),
  fxDate: date.nullable(), date: date.nullable(), source: z.string().trim().max(160),
  mode: z.enum(['balance', 'holdings']), balance: amount.nullable(), cash: amount.nullable(),
  ownership: z.number().finite().positive().max(100), available: z.boolean(),
  allocations: z.array(z.object({ goal: z.enum(FUNDING_GOALS), amount })).max(4),
  holdings: z.array(holdingSchema).max(100), core: z.enum(CORE_KEYS as ['checking', 'ef', 'edu', 'retire']).optional(),
  archived: z.boolean().optional(),
});
export type AssetRecord = z.infer<typeof assetSchema>;
export interface AssetBook {
  entries: AssetRecord[];
  history: { at: string; id: string; reason: string; before: number | null; after: number | null; delta: number | null;
    fundingChanges?: { goal: FundingGoal; before: number | null; after: number | null; delta: number | null }[] }[];
}
export const CHANGE_REASONS = ['deposit', 'withdrawal', 'trade', 'valuation', 'correction', 'unknown'] as const;
export type ChangeReason = typeof CHANGE_REASONS[number];
export const liabilitySchema = z.object({
  id: z.string().min(1).max(80), name: z.string().trim().min(1).max(80), outstanding: amount.nullable(),
  balanceDate: date.nullable(), monthly: amount.nullable(), months: z.number().int().min(0).max(1200).nullable(),
  interestRate: z.number().finite().min(0).max(100).nullable(), assetId: z.string().max(80).nullable(),
});
export type LiabilityInput = z.infer<typeof liabilitySchema>;
export class AssetInputError extends Error {}
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const validAmount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function holdingValue(h: AssetHolding): number | null {
  if (h.quantity != null && h.unitPrice != null) return cents(h.quantity * h.unitPrice);
  return h.value;
}

/** Holdings replace the account balance, never add to it. Prices remain user-reported. */
export function assetValue(a: AssetRecord): number | null {
  let value = a.balance;
  if (a.mode === 'holdings') {
    const values = a.holdings.map(holdingValue);
    value = a.cash == null || values.some(v => v == null) || !values.length ? null
      : a.cash + values.reduce((sum, v) => sum + v, 0);
  }
  const fx = a.currency === 'CAD' ? 1 : a.fxDate ? a.fx : null;
  return value == null || fx == null ? null : cents(value * fx * a.ownership / 100);
}

/** Existing four balances stay canonical, including edits made by the old flows. */
export function assetRecords(p: Profile): AssetRecord[] {
  const entries = p.assetBook?.entries ?? [];
  const core = CORE_KEYS.map(key => {
    const meta = entries.find(a => a.core === key);
    return {
      id: `core-${key}`, kind: key === 'edu' || key === 'retire' ? 'investment' : 'savings',
      name: p.accountNames[key] ?? key, accountType: key === 'edu' ? 'RESP' : key === 'retire' ? 'RRSP' : key === 'checking' ? 'Chequing' : 'Savings / HISA',
      institution: '', currency: 'CAD', fx: 1, fxDate: null, date: null, source: '', mode: 'balance', cash: 0,
      ownership: 100, available: key === 'checking' || key === 'ef', holdings: [], ...meta,
      core: key, archived: false, balance: p.accounts[key], allocations: [],
    } as AssetRecord;
  });
  return [...core, ...entries.filter(a => !a.core)];
}

/** Only explicitly allocated, eligible funds enter the existing goal engine. */
export function extraFunding(p: Profile): Record<FundingGoal, number> {
  const funds = { ef: 0, edu: 0, retire: 0, fund: 0 };
  for (const a of p.assetBook?.entries ?? []) {
    if (a.core || a.archived || a.kind === 'physical' || assetValue(a) == null) continue;
    for (const allocation of a.allocations) {
      if ((allocation.goal === 'ef' || allocation.goal === 'fund') && !a.available) continue;
      funds[allocation.goal] += allocation.amount;
    }
  }
  return Object.fromEntries(Object.entries(funds).map(([k, v]) => [k, cents(v)])) as typeof funds;
}
export const goalBalance = (p: Profile, goal: 'ef' | 'edu' | 'retire') =>
  p.accounts[goal] == null ? null : cents(p.accounts[goal] + extraFunding(p)[goal]);

function checkDate(value: string | null, today: string) {
  if (value && value > today) throw new AssetInputError('futureDate');
}

export function saveAsset(s: State, input: unknown, reason: ChangeReason, today: string) {
  const parsed = assetSchema.safeParse(input);
  if (!parsed.success || !CHANGE_REASONS.includes(reason)) throw new AssetInputError('invalid');
  const a = parsed.data;
  checkDate(a.date, today); checkDate(a.fxDate, today);
  if (!a.date || (a.currency !== 'CAD' && (!a.fx || !a.fxDate))) throw new AssetInputError('dateRequired');
  if (a.core && (a.id !== `core-${a.core}` || a.mode !== 'balance' || a.currency !== 'CAD' || a.ownership !== 100 || a.archived || a.allocations.length)) throw new AssetInputError('core');
  const existing = assetRecords(s.profile).find(x => x.id === a.id);
  if (existing?.core !== a.core && (existing?.core || a.core)) throw new AssetInputError('core');
  if (a.kind === 'physical' && (a.mode !== 'balance' || a.allocations.length || a.available)) throw new AssetInputError('physicalFunding');
  if (new Set(a.allocations.map(x => x.goal)).size !== a.allocations.length) throw new AssetInputError('invalid');
  if (a.allocations.some(x => (x.goal === 'ef' || x.goal === 'fund') && !a.available)) throw new AssetInputError('locked');
  const value = assetValue(a), allocated = cents(a.allocations.reduce((n, x) => n + x.amount, 0));
  if (allocated > 0 && (value == null || allocated > value)) throw new AssetInputError('overallocated');
  if (a.mode === 'holdings' && (a.kind !== 'investment' || !a.holdings.length || new Set(a.holdings.map(h => h.id)).size !== a.holdings.length)) throw new AssetInputError('invalid');
  if (a.holdings.some(h => h.type === 'GIC' && !h.redeemable && (!h.maturity || h.maturity > today)) && a.available) throw new AssetInputError('lockedGic');
  const book = s.profile.assetBook ??= { entries: [], history: [] };
  const before = existing ? assetValue(existing) : 0;
  const fundingBefore = fundingSnapshot(s.profile);
  if (a.core) {
    s.profile.accounts[a.core] = a.balance;
    s.profile.accountNames[a.core] = a.name;
  }
  const i = book.entries.findIndex(x => x.id === a.id);
  if (i < 0) book.entries.push(a); else book.entries[i] = a;
  const fundingAfter = fundingSnapshot(s.profile);
  book.history.push({ at: `${today}T12:00:00Z`, id: a.id, reason, before, after: value, delta: before == null || value == null ? null : cents(value - before),
    fundingChanges: FUNDING_GOALS.map(goal => ({ goal, before: fundingBefore[goal], after: fundingAfter[goal],
      delta: fundingBefore[goal] == null || fundingAfter[goal] == null ? null : cents(fundingAfter[goal] - fundingBefore[goal]) })) });
  book.history = book.history.slice(-100);
}

export function archiveAsset(s: State, id: string) {
  const a = s.profile.assetBook?.entries.find(x => x.id === id);
  if (!a || a.core) throw new AssetInputError('core');
  const before = a.archived ? 0 : assetValue(a), fundingBefore = fundingSnapshot(s.profile);
  a.archived = !a.archived;
  const after = a.archived ? 0 : assetValue(a), fundingAfter = fundingSnapshot(s.profile);
  s.profile.assetBook.history.push({ at: new Date().toISOString(), id, reason: a.archived ? 'archive' : 'restore', before, after,
    delta: before == null || after == null ? null : cents(after - before),
    fundingChanges: FUNDING_GOALS.map(goal => ({ goal, before: fundingBefore[goal], after: fundingAfter[goal], delta: fundingBefore[goal] == null || fundingAfter[goal] == null ? null : cents(fundingAfter[goal] - fundingBefore[goal]) })) });
  s.profile.assetBook.history = s.profile.assetBook.history.slice(-100);
}

function fundingSnapshot(p: Profile) {
  return { ef: goalBalance(p, 'ef'), edu: goalBalance(p, 'edu'), retire: goalBalance(p, 'retire'), fund: extraFunding(p).fund };
}

export function saveLiability(s: State, input: unknown, today: string) {
  const parsed = liabilitySchema.safeParse(input);
  if (!parsed.success) throw new AssetInputError('invalid');
  const d = parsed.data;
  checkDate(d.balanceDate, today);
  if (!d.balanceDate) throw new AssetInputError('dateRequired');
  if (d.assetId && !assetRecords(s.profile).some(a => a.id === d.assetId && !a.archived)) throw new AssetInputError('invalid');
  const previous = s.profile.debts.find(x => x.id === d.id);
  const before = previous ? previous.outstanding ?? null : 0;
  if (previous) Object.assign(previous, d);
  else s.profile.debts.push({ ...d, monthly: d.monthly ?? null, months: d.months ?? null });
  const book = s.profile.assetBook ??= { entries: [], history: [] };
  book.history.push({ at: `${today}T12:00:00Z`, id: d.id, reason: 'correction', before, after: d.outstanding,
    delta: before == null || d.outstanding == null ? null : cents(d.outstanding - before) });
  book.history = book.history.slice(-100);
}

/** Unknown principal is not monthly payment multiplied by remaining instalments. */
export function netWorth(s: State) {
  const records = assetRecords(s.profile).filter(a => !a.archived);
  const values = records.map(a => ({ id: a.id, name: a.name, kind: a.kind, value: assetValue(a), date: a.date, core: a.core ?? null }));
  const debts = s.profile.debts.filter(d => d.outstanding == null ? d.months !== 0 : d.outstanding !== 0 || d.months !== 0).map(d => ({
    id: d.id, name: d.name, outstanding: validAmount(d.outstanding) ? d.outstanding : null,
    date: d.balanceDate ?? null, assetId: d.assetId ?? null, monthly: d.monthly, months: d.months,
  }));
  const assets = cents(values.reduce((n, a) => n + (a.value ?? 0), 0));
  const liabilities = cents(debts.reduce((n, d) => n + (d.outstanding ?? 0), 0));
  const missing = [...values.filter(a => a.value == null).map(a => a.id), ...debts.filter(d => d.outstanding == null).map(d => d.id)];
  const undated = [...values.filter(a => !a.date).map(a => a.id), ...debts.filter(d => !d.date).map(d => d.id)];
  return { currency: 'CAD', assets, liabilities, net: missing.length ? null : cents(assets - liabilities),
    recordedNet: cents(assets - liabilities), missing, undated, complete: !missing.length && !undated.length,
    values, debts, extraFunding: extraFunding(s.profile) };
}

/** Reject malformed additions without silently discarding the user's saved records. */
export function validAssetBook(raw: unknown): boolean {
  const schema = z.object({ entries: z.array(assetSchema), history: z.array(z.object({
    at: z.string(), id: z.string(), reason: z.string(), before: amount.nullable(), after: amount.nullable(), delta: z.number().finite().nullable(),
    fundingChanges: z.array(z.object({ goal: z.enum(FUNDING_GOALS), before: amount.nullable(), after: amount.nullable(), delta: z.number().finite().nullable() })).optional(),
  })) });
  const result = schema.safeParse(raw);
  if (!result.success) return false;
  const entries = result.data.entries;
  return new Set(entries.map(a => a.id)).size === entries.length && entries.every(a => {
    if (a.core && (a.id !== `core-${a.core}` || a.currency !== 'CAD' || a.mode !== 'balance' || a.archived || a.ownership !== 100 || a.allocations.length)) return false;
    if (a.kind === 'physical' && (a.available || a.allocations.length || a.mode !== 'balance')) return false;
    if (a.allocations.some(x => (x.goal === 'ef' || x.goal === 'fund') && !a.available)) return false;
    const total = a.allocations.reduce((n, x) => n + x.amount, 0), value = assetValue(a);
    return new Set(a.allocations.map(x => x.goal)).size === a.allocations.length && (!total || value != null && total <= value + 0.001);
  });
}
