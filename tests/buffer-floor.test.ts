/* ENG-01 #18: the buffer rule. Purchases may only use chequing above the buffer;
 * in months already below the buffer without them (just bought something, negative surplus), a purchase can't push it lower.
 * Plan A's shortfall, B/C/D scheduling, the purchase list (separately and together) and plan checks all use this rule.
 */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

function confirm(s: State, id: string) {
  const x = Engine.scenarios(s).list.find(v => v.id === id);
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  s.purchases.forEach(p => { const i = x.items.find(v => v.id === p.id); if (i) { p.status = 'planned'; p.plannedMonth = i.month; p.plannedPrice = i.price; } });
  return s;
}
// Same as App.finishTask when something is bought: leaves the purchase plan, takes the actual amount off chequing
function recordBought(s: State, id: string, amount: number) {
  const p = s.purchases.find(x => x.id === id);
  p.bought = true; p.status = 'bought';
  s.profile.accounts.checking -= amount;
  return s;
}
const by = (s: State, id: string) => Engine.scenarios(s).list.find(x => x.id === id);

describe('comparing again after confirming D and recording the laptop at 1,800 (known reproduction)', () => {
  const s = () => recordBought(confirm(confirmedFamily(), 'D'), 'laptop', 1800);

  it('chequing 1,200 is below the 3,000 buffer, so available money starts at −1,800', () => {
    expect(s().profile.accounts.checking).toBe(1200);
    expect(Engine.potStart(s().profile)).toBe(-1800);
  });
  it('A is not feasible: 600 short in 2027-04, matching the purchase list', () => {
    const st = s(), A = by(st, 'A'), ind = Engine.scenarios(st).individual;
    expect(A).toMatchObject({ feasible: false, short: 600, shortMonth: '2027-04' });
    expect(ind).toMatchObject({ deadline: '2027-04', available: 2400, total: 3000, short: 600 });
    expect(A.short).toBe(ind.short);
    expect(Engine.scenarios(st).rec.id).not.toBe('A');
  });
  it('B delays the robot vacuum one month and leaves the buffer alone', () => {
    const B = by(s(), 'B');
    expect(B.feasible).toBe(true);
    expect(Object.fromEntries(B.items.map(i => [i.id, i.month]))).toEqual({ trip: '2027-04', robot: '2027-05' });
    expect(Math.min(...B.series.filter((v, m) => m >= 5).map(v => v.pot))).toBeGreaterThanOrEqual(0);
  });
  it('the confirmed D is still on time and above the buffer, and the check says on track', () => {
    const st = s(), re = Engine.replan(st);
    expect(re.short).toBe(0);
    expect(Engine.checks(st).filter(c => c.kind === 'purchase').map(c => c.lv)).toEqual(['ok']);
  });
});

describe('a confirmed plan that would dip into the buffer with the latest data', () => {
  it('spending more than planned: the check for A shows a risk, no longer on track', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').status = 'dropped';
    expect(by(s, 'A').feasible).toBe(true);
    confirm(s, 'A');
    recordBought(s, 'laptop', 2000);   // planned 1,800, actually 2,000
    const re = Engine.replan(s);
    expect(re).toMatchObject({ short: 200, shortMonth: '2027-04' });
    const purchase = Engine.checks(s).filter(c => c.kind === 'purchase');
    expect(purchase.map(c => c.lv)).toEqual(['risk']);
    expect(purchase[0].text).toContain('$200');
    expect(purchase[0].text).toContain('Apr 2027');
  });
});

describe('over-allocating: monthly allocation above the surplus drains the purchase fund first', () => {
  it("a later recovery doesn't hide it: A is infeasible, B waits until money is back above the buffer, and every single item falls short", () => {
    const s = confirmedFamily();
    s.profile.alloc.edu += 800;   // surplus 1,500, allocated 1,600
    expect(Engine.allocation(s).remainder).toBe(-100);
    const sc = Engine.scenarios(s), A = by(s, 'A'), B = by(s, 'B');
    expect(A).toMatchObject({ feasible: false, short: 4800, shortMonth: '2027-01' });
    expect(sc.individual.each.every(x => !x.ok)).toBe(true);
    // The surplus recovers once the emergency fund is full and the car loan is paid; every B purchase comes after money is back above the buffer
    expect(B.short).toBe(0);
    const firstBuy = Math.min(...B.items.map(i => i.m));
    expect(sc.base.series[firstBuy].pot).toBeGreaterThanOrEqual(B.items.find(i => i.m === firstBuy).price);
    expect(B.items.every(i => i.late > 0)).toBe(true);
    expect(sc.rec.id).not.toBe('A');
  });
});

describe('monthly costs after buying count toward the shortfall', () => {
  it("robot vacuum at 800 a month (above the 700 purchase budget): A's shortfall grows from 600 to 1,100", () => {
    const s = confirmedFamily();
    expect(by(s, 'A').short).toBe(600);
    s.purchases.find(p => p.id === 'robot').monthly = 800;
    const A = by(s, 'A');
    expect(A).toMatchObject({ feasible: false, short: 1100, shortMonth: '2027-04' });
    expect(by(s, 'B').short).toBe(0);
    expect(by(s, 'D').short).toBe(0);
  });
});

describe('purchase list: buying alone and together use the same rule as option A (#48 review)', () => {
  it('checks a flexible item alone in the month it is wanted: Bike $1,500 by 2027-06 is affordable alone', () => {
    const s = confirmedFamily();
    s.purchases.push({ id: 'bike', name: 'Bike', icon: '🚲', price: 1500, monthly: 0, monthlyNote: '', wantBy: '2027-06', flexible: true, why: '', status: 'intent' });
    s.priority.push('bike');
    const bike = Engine.scenarios(s).individual.each.find(x => x.id === 'bike');
    expect(bike.ok).toBe(true);
  });
  it('counts monthly fees when buying together: with a $800/month robot fee the list is $1,100 short, same as A', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').monthly = 800;
    const sc = Engine.scenarios(s), A = by(s, 'A');
    expect(sc.individual).toMatchObject({ short: 1100, shortMonth: '2027-04', total: 4800, available: 3700 });
    expect(sc.individual.short).toBe(A.short);
  });
  it('keeps the fixture numbers: by 2027-04 $4,200 of $4,800, $600 short', () => {
    const sc = Engine.scenarios(confirmedFamily());
    expect(sc.individual).toMatchObject({ deadline: '2027-04', available: 4200, total: 4800, short: 600 });
    expect(sc.individual.short).toBe(by(confirmedFamily(), 'A').short);
  });
});
