/* engine 对照验收夹具：wealth-coach-product 的 FLOWS-AND-ACCEPTANCE 第 1 节。
 * 夹具：税后月收入 6,000；自由结余 1,500 = 备用金 500 + 教育金 300 + 购买预算 700；
 * 备用金现有 6,000，用户确认按 3 个月算，目标 11,100；
 * 电脑 1,800 第 3 个月、旅行 2,400 和扫地机器人 600 第 6 个月（从 2026-11 算起）。
 * 夹具数字改了，先改文档，再改这里。
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import type { State } from '../src/legacy/types';

// 和演示脚本一样的选择：备用金按 3 个月算，电脑最急
function fixture(): State {
  const s = DATA.initialState();
  s.profile.ef.months = 3;
  s.urgency = 'laptop';
  return s;
}

describe('收支与分配', () => {
  it('自由结余 1,500，必付支出 3,700，购买预算 700', () => {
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

describe('备用金', () => {
  it('目标 11,100，缺口 5,100，2027-09 补齐（第 11 个月）', () => {
    const e = Engine.ef(fixture().profile);
    expect(e.target).toBe(11100);
    expect(e.gap).toBe(5100);
    expect(e.doneMonth).toBe('2027-09');
  });
});

describe('方案 A–D', () => {
  const sc = Engine.scenarios(fixture());
  const by = (id: string) => sc.list.find(x => x.id === id);
  const plan = (id: string) => Object.fromEntries(by(id).items.map(i => [i.id, `${i.price}@${i.month}`]));

  it('A 原预算全部按期：2027-04 差 600，不可行', () => {
    const A = by('A');
    expect(A.feasible).toBe(false);
    expect(A.short).toBe(600);
    expect(A.shortMonth).toBe('2027-04');
  });

  it('B 延后：扫地机器人晚 1 个月', () => {
    expect(by('B').feasible).toBe(true);
    expect(plan('B')).toEqual({ laptop: '1800@2027-01', trip: '2400@2027-04', robot: '600@2027-05' });
  });

  it('C 降低预算：电脑 1,200，三项按期', () => {
    expect(by('C').feasible).toBe(true);
    expect(plan('C')).toEqual({ laptop: '1200@2027-01', trip: '2400@2027-04', robot: '600@2027-04' });
  });

  it('D 调整分配：前 6 个月备用金每月少存 100，三项按期，补齐晚 1 个月', () => {
    const D = by('D');
    expect(D.feasible).toBe(true);
    expect(D.efCut).toEqual({ amount: 100, months: 6 });
    expect(plan('D')).toEqual({ laptop: '1800@2027-01', trip: '2400@2027-04', robot: '600@2027-04' });
    expect(D.efDelay).toBe(1);
    expect(D.efTargetMonth).toBe('2027-10');
  });

  it('任何方案都不动用现有的备用金', () => {
    for (const x of sc.list) expect(x.efMin).toBeGreaterThanOrEqual(6000);
  });

  it('不推荐不可行的方案', () => {
    expect(by(sc.rec.id).feasible).toBe(true);
  });
});
