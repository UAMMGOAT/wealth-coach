/* ENG-01 #18, other edges: debt ending, nothing affordable, extreme amounts, months outside the simulation.
 * The buffer rule itself is in buffer-floor.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { FinancialDataError, inspectFinancialData, lastPlanMonth } from '../src/legacy/data-contract';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

const by = (s: State, id: string) => Engine.scenarios(s).list.find(x => x.id === id);
const pots = (s: State, n = 6) => Engine.simulate(s).series.slice(0, n).map(v => v.pot);

describe('debt ending', () => {
  it('once paid off, the 400 payment returns to the surplus and is no longer counted', () => {
    const s = confirmedFamily();
    s.profile.debts[0].months = 3;
    s.profile.accounts.ef = 20000;   // emergency fund full, so all surplus goes to purchases and is easy to read
    expect(pots(s)).toEqual([1200, 2400, 3600, 5200, 6800, 8400]);
  });
  it('with "move it to the emergency fund afterwards", the extra 400 goes there and the purchase fund is unchanged', () => {
    const s = confirmedFamily();
    s.profile.debts[0].months = 3;
    s.profile.ef.afterDebt = true;
    const run = Engine.simulate(s).series.slice(0, 6);
    expect(run.map(v => v.pot)).toEqual([700, 1400, 2100, 2800, 3500, 4200]);
    expect(run.map(v => v.ef)).toEqual([6500, 7000, 7500, 8400, 9300, 10200]);
  });
});

describe('nothing affordable', () => {
  it('nothing fits within three years: A infeasible, B can place none, no plan is feasible or recommended (#92)', () => {
    const s = confirmedFamily();
    s.purchases.forEach(p => { p.price = 200000; delete p.cheaper; });
    const sc = Engine.scenarios(s);
    expect(by(s, 'A').feasible).toBe(false);
    expect(by(s, 'B').items.every(i => i.m == null)).toBe(true);
    expect(by(s, 'B').never.length).toBe(3);
    expect(sc.individual.each.every(x => !x.ok)).toBe(true);
    expect(sc.list.some(x => x.feasible)).toBe(false);
    expect(sc.rec.id).toBeNull();
    expect(sc.list.some(x => x.onTime)).toBe(false);
  });
});

describe('extreme amounts', () => {
  it('price 0: A is feasible and recommended, no B/C/D needed', () => {
    const s = confirmedFamily();
    s.purchases.forEach(p => { p.price = 0; });
    const sc = Engine.scenarios(s);
    expect(sc.list.map(x => x.id)).toEqual(['A']);
    expect(sc.rec.id).toBe('A');
  });
  it('huge price: the shortfall stays finite, never NaN or Infinity', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').price = 1e9;
    const sc = Engine.scenarios(s), A = by(s, 'A');
    expect(Number.isFinite(A.short)).toBe(true);
    expect(A.short).toBe(1e9 - 1200);
    expect(Number.isFinite(sc.individual.short)).toBe(true);
    expect(by(s, 'B').items.find(i => i.id === 'laptop').m).toBeNull();
  });
});

describe('wanted months', () => {
  it('the last simulated month is 2029-10, and months up to it calculate normally', () => {
    expect(lastPlanMonth()).toBe('2029-10');
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').wantBy = '2029-10';
    expect(inspectFinancialData(s).status).toBe('ready');
    expect(by(s, 'A').items.find(i => i.id === 'robot').month).toBe('2029-10');
  });
  it('a month past the simulation is invalid and blocks the calculation instead of being ignored or throwing a TypeError', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').wantBy = '2030-01';
    expect(inspectFinancialData(s)).toMatchObject({ status: 'invalid', invalidFields: ['purchases.robot.wantBy'] });
    expect(() => Engine.scenarios(s)).toThrow(FinancialDataError);
  });
  it('a month already past is scheduled from the first month, never in the past', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').wantBy = '2026-05';
    const A = by(s, 'A');
    expect(A.items.find(i => i.id === 'laptop').month).toBe('2026-11');
    expect(A.feasible).toBe(false);
    expect(Engine.scenarios(s).individual.each.find(x => x.id === 'laptop').ok).toBe(false);
  });
});
