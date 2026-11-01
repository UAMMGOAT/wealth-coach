/* ENG-01 #18：周转底线规则。购买只能用支票账户里超出周转底线的钱；
 * 不买也低于底线的月份（刚买过东西、结余为负），购买不能让它更低。
 * 方案 A 的缺口、B/C/D 的排期、购买清单的“分别／放在一起”和计划检查都用同一条规则。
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
// 与 App.finishTask 记录“买到了”时一样：退出购买计划，从支票账户扣实际金额
function recordBought(s: State, id: string, amount: number) {
  const p = s.purchases.find(x => x.id === id);
  p.bought = true; p.status = 'bought';
  s.profile.accounts.checking -= amount;
  return s;
}
const by = (s: State, id: string) => Engine.scenarios(s).list.find(x => x.id === id);

describe('确认 D、记录电脑 1,800 后再比较（已知复现）', () => {
  const s = () => recordBought(confirm(confirmedFamily(), 'D'), 'laptop', 1800);

  it('支票 1,200 低于周转底线 3,000：可动用的钱先是 −1,800', () => {
    expect(s().profile.accounts.checking).toBe(1200);
    expect(Engine.potStart(s().profile)).toBe(-1800);
  });
  it('A 不可行：2027-04 差 600，和购买清单的缺口一致', () => {
    const st = s(), A = by(st, 'A'), ind = Engine.scenarios(st).individual;
    expect(A).toMatchObject({ feasible: false, short: 600, shortMonth: '2027-04' });
    expect(ind).toMatchObject({ deadline: '2027-04', available: 2400, total: 3000, short: 600 });
    expect(A.short).toBe(ind.short);
    expect(Engine.scenarios(st).rec.id).not.toBe('A');
  });
  it('B 延后扫地机器人一个月，不动周转底线', () => {
    const B = by(s(), 'B');
    expect(B.feasible).toBe(true);
    expect(Object.fromEntries(B.items.map(i => [i.id, i.month]))).toEqual({ trip: '2027-04', robot: '2027-05' });
    expect(Math.min(...B.series.filter((v, m) => m >= 5).map(v => v.pot))).toBeGreaterThanOrEqual(0);
  });
  it('已确认的 D 仍然按时、不低于底线，检查显示按计划进行', () => {
    const st = s(), re = Engine.replan(st);
    expect(re.short).toBe(0);
    expect(Engine.checks(st).filter(c => c.kind === 'purchase').map(c => c.lv)).toEqual(['ok']);
  });
});

describe('已确认的方案按最新数据会挪用周转底线', () => {
  it('实际花得比计划多：A 的检查标为风险，不再显示按计划进行', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').status = 'dropped';
    expect(by(s, 'A').feasible).toBe(true);
    confirm(s, 'A');
    recordBought(s, 'laptop', 2000);   // 计划 1,800，实际 2,000
    const re = Engine.replan(s);
    expect(re).toMatchObject({ short: 200, shortMonth: '2027-04' });
    const purchase = Engine.checks(s).filter(c => c.kind === 'purchase');
    expect(purchase.map(c => c.lv)).toEqual(['risk']);
    expect(purchase[0].text).toContain('$200');
    expect(purchase[0].text).toContain('Apr 2027');
  });
});

describe('超支：每月分配超过结余，购买资金先往下走', () => {
  it('不靠后来的回升掩盖：A 全额不可行；B 等资金回到底线以上再买；清单逐项都不够', () => {
    const s = confirmedFamily();
    s.profile.alloc.edu += 800;   // 结余 1,500，分配 1,600
    expect(Engine.allocation(s).remainder).toBe(-100);
    const sc = Engine.scenarios(s), A = by(s, 'A'), B = by(s, 'B');
    expect(A).toMatchObject({ feasible: false, short: 4800, shortMonth: '2027-01' });
    expect(sc.individual.each.every(x => !x.ok)).toBe(true);
    // 备用金补齐、车贷还完后结余回升；B 的每一笔都在资金回到底线以上之后
    expect(B.short).toBe(0);
    const firstBuy = Math.min(...B.items.map(i => i.m));
    expect(sc.base.series[firstBuy].pot).toBeGreaterThanOrEqual(B.items.find(i => i.m === firstBuy).price);
    expect(B.items.every(i => i.late > 0)).toBe(true);
    expect(sc.rec.id).not.toBe('A');
  });
});

describe('月费：买完以后每月的费用也计入缺口', () => {
  it('扫地机器人每月 800（超过每月购买预算 700）：A 的缺口从 600 增加到 1,100', () => {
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
