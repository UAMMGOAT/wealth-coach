import { describe, expect, it } from 'vitest';
import { stressTest } from '../src/legacy/stress';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { analyzeAssets } from '../src/legacy/asset-analysis';
import { archiveAsset, assetRecords, assetValue, goalBalance, netWorth, saveAsset, saveLiability, validAssetBook, type AssetRecord } from '../src/legacy/assets';
import { restoreState } from '../src/legacy/state-restore';
import { calcRef } from '../src/legacy/calc-ref';
import { explainCalc } from '../src/legacy/calc-explain';
import { runTool } from '../src/agent/tools';

const today = '2026-11-05';
function asset(overrides: Partial<AssetRecord> = {}): AssetRecord {
  return { id: 'asset-test', kind: 'investment', name: 'My TFSA', accountType: 'TFSA', institution: '', currency: 'CAD', fx: 1,
    fxDate: null, date: today, source: 'Statement', mode: 'balance', balance: 10000, cash: 0, ownership: 100, available: false,
    allocations: [], holdings: [], ...overrides };
}

describe('asset valuation and record integrity', () => {
  it('keeps legacy balances canonical and never counts a migrated account twice', () => {
    const s = DATA.initialState();
    const a = assetRecords(s.profile).find(a => a.core === 'edu');
    saveAsset(s, { ...a, date: today, balance: 12000 }, 'correction', today);
    expect(s.profile.accounts.edu).toBe(12000);
    expect(netWorth(s).assets).toBe(51000);
    s.profile.accounts.edu = 13000;
    expect(netWorth(s).assets).toBe(52000);
    expect(assetRecords(s.profile)).toHaveLength(4);
    expect(() => archiveAsset(s, a.id)).toThrow('core');
  });
  it('counts holdings and cash once, applies currency and ownership, and preserves unknowns', () => {
    const a = asset({ mode: 'holdings', currency: 'USD', fx: 1.4, fxDate: today, ownership: 50, balance: 999999, cash: 100,
      holdings: [{ id: 'h', type: 'ETF', name: 'Example ETF', symbol: 'DEMO', exchange: 'NYSE', quantity: 10, unitPrice: 50, value: 800, rate: null, maturity: null, redeemable: true }] });
    expect(assetValue(a)).toBe(420);
    expect(assetValue({ ...a, fxDate: null })).toBeNull();
    expect(assetValue({ ...a, cash: null })).toBeNull();
  });
  it('does not invent loan principal from instalments, and deducts a linked loan once', () => {
    const s = DATA.initialState();
    expect(netWorth(s)).toMatchObject({ net: null, assets: 48000, liabilities: 0, missing: ['b1'] });
    saveAsset(s, asset({ id: 'house', kind: 'physical', accountType: 'Home', balance: 800000, ownership: 50, available: false }), 'valuation', today);
    saveLiability(s, { id: 'b1', name: 'Car loan', outstanding: 8000, balanceDate: today, monthly: 400, months: 24, interestRate: 5, assetId: null }, today);
    saveLiability(s, { id: 'mortgage', name: 'My mortgage share', outstanding: 250000, balanceDate: today, monthly: 1500, months: 300, interestRate: 4, assetId: 'house' }, today);
    expect(netWorth(s)).toMatchObject({ assets: 448000, liabilities: 258000, net: 190000 });
  });
  it('rejects over-allocation, duplicate goals, illiquid cash funding and malformed dates without mutation', () => {
    const s = DATA.initialState(), original = JSON.stringify(s);
    for (const a of [asset({ allocations: [{ goal: 'retire', amount: 11000 }] }),
      asset({ allocations: [{ goal: 'retire', amount: 1 }, { goal: 'retire', amount: 1 }] }),
      asset({ allocations: [{ goal: 'ef', amount: 1000 }] }), asset({ date: '2026-02-30' }),
      asset({ date: '2026-11-06' }), asset({ kind: 'physical', allocations: [{ goal: 'retire', amount: 1 }] }),
      asset({ currency: 'USD', fx: null }), asset({ balance: Number.NaN })]) {
      expect(() => saveAsset(s, a, 'valuation', today)).toThrow();
      expect(JSON.stringify(s)).toBe(original);
    }
  });
  it('archives and restores a custom asset without losing its record or cash-flow settings', () => {
    const s = DATA.initialState();
    saveAsset(s, asset({ allocations: [{ goal: 'retire', amount: 5000 }] }), 'deposit', today);
    expect(goalBalance(s.profile, 'retire')).toBe(35000);
    archiveAsset(s, 'asset-test');
    expect(goalBalance(s.profile, 'retire')).toBe(30000);
    expect(netWorth(s).assets).toBe(48000);
    archiveAsset(s, 'asset-test');
    expect(netWorth(s).assets).toBe(58000);
    expect(s.profile.alloc.retire).toBe(0);
  });
  it('round-trips saved assets and legacy states without resetting existing conversations', () => {
    const s = DATA.initialState();
    saveAsset(s, asset(), 'valuation', today);
    const restored = restoreState(JSON.stringify(s));
    expect(restored.notice).toBeNull();
    expect(restored.state.profile.assetBook).toEqual(s.profile.assetBook);
    expect(restored.state.threads).toEqual(s.threads);
    expect(restoreState(JSON.stringify(DATA.initialState())).notice).toBeNull();
    expect(validAssetBook({ entries: [{ ...asset(), balance: -1 }], history: [] })).toBe(false);
  });
});

describe('asset funding, goals and the coach', () => {
  it('links explicit CAD allocations to the existing engine without changing monthly contributions', () => {
    const s = DATA.initialState(), eduBefore = Engine.eduPlan(s, 60000).proj;
    saveAsset(s, asset({ available: true, allocations: [{ goal: 'ef', amount: 1000 }, { goal: 'edu', amount: 2000 }, { goal: 'retire', amount: 3000 }, { goal: 'fund', amount: 4000 }] }), 'deposit', today);
    expect(Engine.ef(s.profile).current).toBe(7000);
    expect(Engine.eduPlan(s, 60000).proj - eduBefore).toBe(2000);
    expect(Engine.retirePlan(s, 65).proj).toBe(33000);
    expect(Engine.potStart(s.profile)).toBe(4000);
    expect(Engine.allocation(s).remainder).toBe(700);
    expect(s.profile.assetBook.history[0].fundingChanges.find(x => x.goal === 'edu')).toMatchObject({ before: 9000, after: 11000, delta: 2000 });
    const explained = explainCalc(s, calcRef('ef.current', s));
    expect(explained).toMatchObject({ status: 'ok', value: 7000 });
    expect(explained.terms.some(t => t.source === 'profile.assetBook' && t.value === 1000)).toBe(true);
  });
  it('includes custom invested goal funds in stress scenarios and keeps cash and GICs flat', () => {
    const s = DATA.initialState();
    saveAsset(s, asset({ allocations: [{ goal: 'retire', amount: 5000 }] }), 'valuation', today);
    const r = stressTest(s, 20);
    expect(r.goals.find(g => g.id === 'retire')).toMatchObject({ balance: 35000, after: 28000, loss: 7000 });
    expect(goalBalance(s.profile, 'retire')).toBe(35000);
    expect(() => saveAsset(s, asset({ available: true, mode: 'holdings', holdings: [{ id: 'gic', type: 'GIC', name: 'Locked deposit', symbol: '', exchange: '', quantity: null, unitPrice: null, value: 10000, rate: 4, maturity: '2027-01-01', redeemable: false }] }), 'valuation', today)).toThrow('lockedGic');
  });
  it('can review assets when a separate purchase price is missing, even with a confirmed plan', () => {
    const s = DATA.initialState();
    s.plan = { scenario: 'D', name: 'Plan', mode: 'ontime', prices: {}, efCut: { amount: 100, months: 6 }, sched: {}, confirmedAt: today };
    s.purchases[0].price = null;
    const report = analyzeAssets(s, today);
    expect(report.wholePlanReady).toBe(false);
    expect(report.goals.education.projectedBalance).toBe(56400);
    expect(report.plan.status).toBe('unknown');
    expect(runTool('get_asset_analysis', {}, { state: s, assume: null }).result).toHaveProperty('worth');
  });
  it('does not mutate the state when producing an analysis or allow physical equity as available cash', () => {
    const s = DATA.initialState();
    saveAsset(s, asset({ kind: 'physical', accountType: 'Home', balance: 800000 }), 'valuation', today);
    const raw = JSON.stringify(s);
    expect(analyzeAssets(s, today).available).toBe(9000);
    expect(JSON.stringify(s)).toBe(raw);
  });
});
