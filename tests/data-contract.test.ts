import { describe, expect, it } from 'vitest';
import { DATA } from '../src/legacy/data';
import { FinancialDataError, inspectFinancialData, parseFinancialInput } from '../src/legacy/data-contract';
import { Engine } from '../src/legacy/engine';
import { getFinancialSnapshot } from '../src/legacy/financial-snapshot';
import { confirmedFamily } from './fixtures/family';

describe('one household and one budget', () => {
  it('keeps the initial recommendation separate from the user-confirmed fixture', () => {
    const initial = DATA.initialState();
    expect(initial.profile.ef.months).toBeNull();
    expect(Engine.ef(initial.profile)).toMatchObject({ recommended: 4, months: 4, target: 14800 });
    expect(Engine.ef(confirmedFamily().profile)).toMatchObject({ recommended: 4, months: 3, target: 11100 });
  });
  it('exposes units, provenance, independent facts, and the accepted numbers', () => {
    const state = confirmedFamily();
    const snapshot = getFinancialSnapshot(state);
    expect(snapshot.status).toBe('ready');
    expect(snapshot.context).toMatchObject({ currency: 'CAD', amountUnit: 'dollars', incomeBasis: 'net_monthly', startMonth: '2026-11', schemaVersion: 4 });
    expect(snapshot.calculations).toMatchObject({ cashflow: { income: 6000, necessaryCalc: 3700, free: 1500 }, allocation: { committed: 800, remainder: 700 }, initialPurchaseFunds: 0 });
    snapshot.facts.profile.accounts.ef = 0;
    expect(state.profile.accounts.ef).toBe(6000);
  });
  it('uses only chequing cash above the buffer, never earmarked balances', () => {
    const s = confirmedFamily();
    s.profile.accounts.checking = 3500;
    s.profile.accounts.edu = 900000;
    s.profile.accounts.retire = 900000;
    expect(getFinancialSnapshot(s).calculations.initialPurchaseFunds).toBe(500);
  });
  it('keeps the confirmed plan timeline consistent across goals, checks and the agent snapshot', () => {
    const s = confirmedFamily(), option = Engine.scenarios(s).list.find(x => x.id === 'D');
    s.plan = { scenario: option.id, name: option.name, mode: option.mode, prices: option.prices, efCut: option.efCut, sched: option.sched, confirmedAt: '2026-10-27T10:00:00Z' };
    expect(getFinancialSnapshot(s).calculations).toMatchObject({ emergency: { doneMonth: '2027-10' }, baselineEmergency: { doneMonth: '2027-09' } });
    expect(Engine.snapshot(s).efDone).toBe('2027-10');
    expect(Engine.goals(s).find(g => g.id === 'ef').sub).toContain('Oct 2027');
    expect(Engine.checks(s).find(c => c.kind === 'emergency').text).toContain('Oct 2027');
  });
});

describe('unknown is different from zero', () => {
  it('does not report affordability when debt payment is unknown, including after JSON round-trip', () => {
    const s = confirmedFamily();
    s.profile.debts[0].monthly = null;
    const result = getFinancialSnapshot(JSON.parse(JSON.stringify(s)));
    expect(result).toMatchObject({ status: 'needs_info', missingFields: ['debts.0.monthly'], calculations: null });
    expect(result.facts.profile.debts[0].monthly).toBeNull();
    expect(() => Engine.cashflow(s.profile)).toThrow(FinancialDataError);
    expect(() => Engine.scenarios(s)).toThrow(FinancialDataError);
  });
  it('accepts a confirmed zero debt payment', () => {
    const s = confirmedFamily();
    s.profile.debts[0].monthly = 0;
    expect(getFinancialSnapshot(s).calculations.cashflow.free).toBe(1900);
  });
  it('does not mistake a missing debt list for a confirmed empty debt list', () => {
    const s = confirmedFamily();
    s.profile.debts = undefined;
    expect(inspectFinancialData(s).missingFields).toContain('debts');
    s.profile.debts = [];
    expect(inspectFinancialData(s).status).toBe('ready');
  });
  it.each(['price', 'monthly'] as const)('blocks an unknown purchase %s', field => {
    const s = confirmedFamily();
    s.purchases[0][field] = null;
    expect(getFinancialSnapshot(s)).toMatchObject({ status: 'needs_info', calculations: null });
    expect(() => Engine.simulate(s)).toThrow(FinancialDataError);
  });
  it.each(['', '2027-13'])('blocks a missing or invalid purchase month (%s)', month => {
    const s = confirmedFamily();
    s.purchases[0].wantBy = month;
    expect(getFinancialSnapshot(s).calculations).toBeNull();
  });
  it('does not assume a fixed or flexible date when that preference is unknown', () => {
    const s = confirmedFamily();
    s.purchases[0].flexible = null;
    expect(inspectFinancialData(s).missingFields).toContain('purchases.laptop.flexible');
  });
  it.each([NaN, Infinity, -1, '400'])('rejects invalid numeric facts (%s)', invalid => {
    const s = confirmedFamily();
    Object.assign(s.profile.debts[0], { monthly: invalid });
    expect(getFinancialSnapshot(s)).toMatchObject({ status: 'invalid', invalidFields: ['debts.0.monthly'], calculations: null });
  });
  it('keeps unknown long-term targets unknown while preserving an explicit zero target', () => {
    const s = confirmedFamily();
    expect(getFinancialSnapshot(s).facts.goals.edu.target).toBeUndefined();
    expect(Engine.strategyRows(s).find(row => row.name === 'Retirement').when).toBe('Retirement date not set');
    expect(Engine.goals(s).find(g => g.id === 'edu').target).toBeNull();
    s.cats.edu.target = 0;
    expect(Engine.goals(s).find(g => g.id === 'edu').target).toBe(0);
  });
  it.each([{ currency: 'USD' }, { amountUnit: 'cents' }, { incomeBasis: 'gross_monthly' }])('blocks incompatible financial context %s', change => {
    const s = confirmedFamily();
    Object.assign(s.profile, change);
    expect(getFinancialSnapshot(s).status).toBe('invalid');
    expect(() => Engine.cashflow(s.profile)).toThrow(FinancialDataError);
  });
  it('retains a negative remainder as a conflict', () => {
    const s = confirmedFamily();
    s.profile.alloc.ef = 2000;
    expect(getFinancialSnapshot(s).calculations.allocation).toMatchObject({ remainder: -800, over: true });
  });
});

describe('form parsing', () => {
  it('keeps blanks unknown and zero explicit', () => {
    expect(parseFinancialInput('  ')).toBeNull();
    expect(parseFinancialInput('0')).toBe(0);
    expect(parseFinancialInput('111.25')).toBe(111.25);
  });
  it.each(['no', 'Infinity', '-4'])('rejects %s instead of clamping it to zero', raw => {
    expect(parseFinancialInput(raw)).toBeNaN();
  });
  it('rejects fractional debt months', () => { expect(parseFinancialInput('2.5', true)).toBeNaN(); });
});
