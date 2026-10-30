/* 教练的工具：定义（shared/tools.ts）和浏览器里的处理函数（src/agent/tools.ts）
 * 重点：模型的工具只读、只算——在冻结的状态上把每个工具跑一遍，谁写了数据谁就会抛错。
 * 数字对照验收夹具（FLOWS-AND-ACCEPTANCE 第 1 节），和 engine.test.ts 一致。
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import type { State } from '../src/legacy/types';
import { TOOLS, TOOL_NAMES, mcpTools, modelTools, parseToolInput, type ToolName } from '../shared/tools';
import { ToolError, handlers, runTool, type ToolContext } from '../src/agent/tools';

function fixture(): State {
  const s = DATA.initialState();
  s.profile.ef.months = 3;
  return s;
}
function freeze<T>(x: T): T {
  if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); }
  return x;
}
const ctx = (s = fixture(), assume = null): ToolContext => ({ state: freeze(s), assume });
const run = <N extends ToolName>(name: N, input: unknown, c = ctx()) => {
  const p = parseToolInput(name, input);
  if ('error' in p) throw new Error(p.error);
  return runTool(name, p.input, c);
};

describe('工具定义', () => {
  it('每个工具都有处理函数，级别只有 auto 和 propose', () => {
    expect(Object.keys(handlers).sort()).toEqual([...TOOL_NAMES].sort());
    for (const n of TOOL_NAMES) expect(['auto', 'propose']).toContain(TOOLS[n].level);
    expect(TOOLS.choose_option.level).toBe('propose');
    expect(TOOLS.propose_change.level).toBe('propose');
  });

  it('发给模型的 schema 是 object，不带 $schema；和 MCP 的格式兼容', () => {
    for (const t of modelTools()) {
      expect(t.input_schema.type).toBe('object');
      expect(t.input_schema).not.toHaveProperty('$schema');
      expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    }
    for (const t of mcpTools()) expect(t.annotations.readOnlyHint).toBe(true);
  });

  it('参数不对时给出模型看得懂的错误', () => {
    const r = parseToolInput('preview_change', { changes: [{ field: 'purchase_price', amount: 1500 }] });
    expect('error' in r && r.error).toMatch(/purchase_id/);
    expect('error' in parseToolInput('choose_option', { option: 'E' })).toBe(true);
    expect('error' in parseToolInput('offer_choices', { options: ['only one'] })).toBe(true);
  });
});

describe('工具只读：在冻结的状态上跑一遍', () => {
  const inputs: { [N in ToolName]: unknown } = {
    get_financial_snapshot: {},
    list_purchases: {},
    compare_purchase_options: { most_urgent: 'laptop' },
    preview_change: { changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }, { field: 'monthly_saving', goal: 'education', amount: 250 }] },
    choose_option: { option: 'D' },
    propose_change: { title: 'Lower the laptop budget', changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }] },
    open_topic: { topic: 'emergency' },
    offer_choices: { options: ['Laptop first', 'Trip first'] },
  };
  for (const name of TOOL_NAMES) {
    it(name, () => {
      const s = fixture(), before = JSON.stringify(s);
      expect(() => run(name, inputs[name], ctx(s))).not.toThrow();
      expect(JSON.stringify(s)).toBe(before);
    });
  }
});

describe('数字来自 engine', () => {
  it('画像：自由结余 1,500，购买预算 700，备用金目标 11,100、缺口 5,100', () => {
    const r = run('get_financial_snapshot', {}).result as Record<string, Record<string, unknown>>;
    expect(r.monthly.free_cash_flow).toBe(1500);
    expect(r.monthly_allocation.left_for_purchases).toBe(700);
    expect(r.emergency_fund).toMatchObject({ target: 11100, gap: 5100, full_by: '2027-09' });
  });

  it('购买清单：单看都买得起，合起来差 600', () => {
    const r = run('list_purchases', {}).result as { affordability: { all_together: { shortfall: number; total: number } } };
    expect(r.affordability.all_together).toMatchObject({ total: 4800, shortfall: 600 });
  });

  it('方案比较：A 差 600 不能选，推荐 D；贴出方案卡并记下假设', () => {
    const o = run('compare_purchase_options', { most_urgent: 'laptop' });
    const r = o.result as { options: { option: string; feasible: boolean; shortfall: number }[]; recommended: { option: string } };
    expect(r.options.find(x => x.option === 'A')).toMatchObject({ feasible: false, shortfall: 600 });
    expect(r.recommended.option).toBe('D');
    expect(o.cards).toEqual([{ type: 'scenarios', assume: { urgency: 'laptop', priority: ['laptop', 'trip', 'robot'] } }]);
  });

  it('不存在的购买项：报错并列出能用的 id', () => {
    expect(() => run('compare_purchase_options', { most_urgent: 'boat' })).toThrow(ToolError);
    expect(() => run('compare_purchase_options', { most_urgent: 'boat' })).toThrow(/laptop/);
  });

  it('试算改电脑预算：在副本上算，结果和 engine 直接算的一致', () => {
    const s = fixture();
    const r = run('preview_change', { changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }] }, ctx(s)).result as Record<string, Record<string, unknown>>;
    const copy = Engine.withChanges(fixture(), [{ op: 'purchase', id: 'laptop', key: 'price', to: 1500 }]);
    const A = Engine.scenarios(copy).list.find(x => x.id === 'A');
    const after = (r.after.purchase_options as { options: { option: string; shortfall: number }[] }).options.find(x => x.option === 'A');
    expect(after.shortfall).toBe(A.short);
    expect(after.shortfall).toBeLessThan(600);
    expect(r.saved).toBe(false);
  });

  it('选方案：做不到的 A 不能选；D 贴出现金流和确认卡，但什么都没保存', () => {
    expect(() => run('choose_option', { option: 'A' })).toThrow(/can’t be chosen/);
    const o = run('choose_option', { option: 'D' });
    expect(o.cards.map(c => c.type)).toEqual(['cashflow', 'confirm']);
    expect(o.result).toMatchObject({ saved: false });
  });

  it('提议改动：贴出改动卡，写明前后和影响', () => {
    const o = run('propose_change', { title: 'Lower the laptop budget', changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }] });
    const card = o.cards[0] as { type: string; changes: { op: string; from: number; to: number }[]; impact: string[] };
    expect(card.type).toBe('adjust');
    expect(card.changes[0]).toMatchObject({ op: 'purchase', from: 1800, to: 1500 });
    expect(card.impact.length).toBeGreaterThan(0);
  });
});
