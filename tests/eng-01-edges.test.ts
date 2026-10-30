/* ENG-01 #18 其余边界：债务结束、全部无解、极端金额、超出推演期的月份。
 * 周转底线规则本身见 buffer-floor.test.ts。
 */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { FinancialDataError, inspectFinancialData, lastPlanMonth } from '../src/legacy/data-contract';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

const by = (s: State, id: string) => Engine.scenarios(s).list.find(x => x.id === id);
const pots = (s: State, n = 6) => Engine.simulate(s).series.slice(0, n).map(v => v.pot);

describe('债务结束', () => {
  it('还完以后，月供 400 回到结余；不再计入还款', () => {
    const s = confirmedFamily();
    s.profile.debts[0].months = 3;
    s.profile.accounts.ef = 20000;   // 备用金已满，结余全部进购买资金，方便看
    expect(pots(s)).toEqual([1200, 2400, 3600, 5200, 6800, 8400]);
  });
  it('选了“还完转进备用金”：多出的 400 进备用金，购买资金不变', () => {
    const s = confirmedFamily();
    s.profile.debts[0].months = 3;
    s.profile.ef.afterDebt = true;
    const run = Engine.simulate(s).series.slice(0, 6);
    expect(run.map(v => v.pot)).toEqual([700, 1400, 2100, 2800, 3500, 4200]);
    expect(run.map(v => v.ef)).toEqual([6500, 7000, 7500, 8400, 9300, 10200]);
  });
});

describe('全部无解', () => {
  it('三年内一样都买不起：A 不可行，B 全部排不进，推荐的方案不会动用周转底线', () => {
    const s = confirmedFamily();
    s.purchases.forEach(p => { p.price = 200000; delete p.cheaper; });
    const sc = Engine.scenarios(s), rec = sc.list.find(x => x.id === sc.rec.id);
    expect(by(s, 'A').feasible).toBe(false);
    expect(by(s, 'B').items.every(i => i.m == null)).toBe(true);
    expect(sc.individual.each.every(x => !x.ok)).toBe(true);
    expect(rec.short).toBe(0);
    expect(rec.onTime).toBe(false);
    expect(rec.never.length).toBe(3);
    expect(sc.list.some(x => x.onTime)).toBe(false);
  });
});

describe('极端金额', () => {
  it('价格为 0：A 可行并推荐，不需要 B/C/D', () => {
    const s = confirmedFamily();
    s.purchases.forEach(p => { p.price = 0; });
    const sc = Engine.scenarios(s);
    expect(sc.list.map(x => x.id)).toEqual(['A']);
    expect(sc.rec.id).toBe('A');
  });
  it('价格极大：缺口仍是有限数，不出现 NaN 或 Infinity', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').price = 1e9;
    const sc = Engine.scenarios(s), A = by(s, 'A');
    expect(Number.isFinite(A.short)).toBe(true);
    expect(A.short).toBe(1e9 - 1200);
    expect(Number.isFinite(sc.individual.short)).toBe(true);
    expect(by(s, 'B').items.find(i => i.id === 'laptop').m).toBeNull();
  });
});

describe('想要的月份', () => {
  it('推演期最后一个月是 2029-10；在这之内照常计算', () => {
    expect(lastPlanMonth()).toBe('2029-10');
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').wantBy = '2029-10';
    expect(inspectFinancialData(s).status).toBe('ready');
    expect(by(s, 'A').items.find(i => i.id === 'robot').month).toBe('2029-10');
  });
  it('超出推演期：标为无效、阻止计算，不会悄悄不计入或报 TypeError', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').wantBy = '2030-01';
    expect(inspectFinancialData(s)).toMatchObject({ status: 'invalid', invalidFields: ['purchases.robot.wantBy'] });
    expect(() => Engine.scenarios(s)).toThrow(FinancialDataError);
  });
  it('已经过去的月份：从第一个月开始安排，不排到过去', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').wantBy = '2026-05';
    const A = by(s, 'A');
    expect(A.items.find(i => i.id === 'laptop').month).toBe('2026-11');
    expect(A.feasible).toBe(false);
    expect(Engine.scenarios(s).individual.each.find(x => x.id === 'laptop').ok).toBe(false);
  });
});
