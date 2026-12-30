/* The engine against the acceptance fixture (FLOWS-AND-ACCEPTANCE §1 in the team's product spec).
 * Fixture: after-tax income 6,000 a month; free surplus 1,500 = emergency fund 500 + education 300 + purchases 700;
 * the emergency fund holds 6,000 and the user confirms 3 months, so the target is 11,100;
 * laptop 1,800 in month 3, trip 2,400 and robot vacuum 600 in month 6 (from 2026-11).
 * If a fixture number changes, change the spec first, then this file.
 */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { confirmedFamily as fixture } from './fixtures/family';

describe('income, spending and allocation', () => {
  it('free surplus 1,500, must-pay 3,700, purchase budget 700', () => {
    const s = fixture();
    const cf = Engine.cashflow(s.profile);
    expect(cf.income).toBe(6000);
    expect(cf.free).toBe(1500);
    expect(cf.necessaryCalc).toBe(3700);
    const a = Engine.allocation(s);
    expect(a.committed).toBe(800);
    expect(a.remainder).toBe(700);
  });
});

describe('emergency fund', () => {
  it('target 11,100, gap 5,100, full in 2027-09 (month 11)', () => {
    const e = Engine.ef(fixture().profile);
    expect(e.target).toBe(11100);
    expect(e.gap).toBe(5100);
    expect(e.doneMonth).toBe('2027-09');
  });
});

describe('plans A–D', () => {
  const sc = Engine.scenarios(fixture());
  const by = (id: string) => sc.list.find(x => x.id === id);
  const plan = (id: string) => Object.fromEntries(by(id).items.map(i => [i.id, `${i.price}@${i.month}`]));

  it('A, same budget and all on time: 600 short in 2027-04, infeasible', () => {
    const A = by('A');
    expect(A.feasible).toBe(false);
    expect(A.short).toBe(600);
    expect(A.shortMonth).toBe('2027-04');
  });

  it('B, delay: robot vacuum one month later', () => {
    expect(by('B').feasible).toBe(true);
    expect(plan('B')).toEqual({ laptop: '1800@2027-01', trip: '2400@2027-04', robot: '600@2027-05' });
  });

  it('C, lower budget: laptop at 1,200, all three on time', () => {
    expect(by('C').feasible).toBe(true);
    expect(plan('C')).toEqual({ laptop: '1200@2027-01', trip: '2400@2027-04', robot: '600@2027-04' });
  });

  it('D, adjusted split: 100 less into the emergency fund for 6 months, all on time, full one month later', () => {
    const D = by('D');
    expect(D.feasible).toBe(true);
    expect(D.efCut).toEqual({ amount: 100, months: 6 });
    expect(plan('D')).toEqual({ laptop: '1800@2027-01', trip: '2400@2027-04', robot: '600@2027-04' });
    expect(D.efDelay).toBe(1);
    expect(D.efTargetMonth).toBe('2027-10');
  });

  it('no plan takes money out of the existing emergency fund', () => {
    for (const x of sc.list) expect(x.efMin).toBeGreaterThanOrEqual(6000);
  });

  it('never recommends an infeasible plan', () => {
    expect(by(sc.rec.id).feasible).toBe(true);
  });
});
