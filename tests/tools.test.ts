/* The coach's tools: definitions (shared/tools.ts) and browser handlers (src/agent/tools.ts)
 * Main point: the model's tools only read and calculate. Each runs on a frozen state, so any write throws.
 * Numbers match the acceptance fixture (FLOWS-AND-ACCEPTANCE §1), as in engine.test.ts.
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

describe('tool definitions', () => {
  it('every tool has a handler, and levels are only auto and propose', () => {
    expect(Object.keys(handlers).sort()).toEqual([...TOOL_NAMES].sort());
    for (const n of TOOL_NAMES) expect(['auto', 'propose']).toContain(TOOLS[n].level);
    expect(TOOLS.choose_option.level).toBe('propose');
    expect(TOOLS.propose_change.level).toBe('propose');
  });

  it('the schema sent to the model is an object without $schema, and fits the MCP format', () => {
    for (const t of modelTools()) {
      expect(t.input_schema.type).toBe('object');
      expect(t.input_schema).not.toHaveProperty('$schema');
      expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    }
    for (const t of mcpTools()) expect(t.annotations.readOnlyHint).toBe(true);
  });

  it('bad arguments give an error the model can read', () => {
    const r = parseToolInput('preview_change', { changes: [{ field: 'purchase_price', amount: 1500 }] });
    expect('error' in r && r.error).toMatch(/purchase_id/);
    expect('error' in parseToolInput('choose_option', { option: 'E' })).toBe(true);
    expect('error' in parseToolInput('offer_choices', { options: ['only one'] })).toBe(true);
  });
});

describe('tools are read-only: run on a frozen state', () => {
  const inputs: { [N in ToolName]: unknown } = {
    get_asset_analysis: {},
    get_financial_snapshot: {},
    list_purchases: {},
    compare_purchase_options: { most_urgent: 'laptop' },
    preview_change: { changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }, { field: 'monthly_saving', goal: 'education', amount: 250 }] },
    choose_option: { option: 'D' },
    propose_change: { title: 'Lower the laptop budget', changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }] },
    open_topic: { topic: 'emergency' },
    offer_choices: { options: ['Laptop first', 'Trip first'] },
    app_help: {},
  };
  for (const name of TOOL_NAMES) {
    it(name, () => {
      const s = fixture(), before = JSON.stringify(s);
      expect(() => run(name, inputs[name], ctx(s))).not.toThrow();
      expect(JSON.stringify(s)).toBe(before);
    });
  }
});

describe('numbers come from the engine', () => {
  it('profile: free surplus 1,500, purchase budget 700, emergency fund target 11,100, gap 5,100', () => {
    const r = run('get_financial_snapshot', {}).result as Record<string, Record<string, unknown>>;
    expect(r.monthly.free_cash_flow).toBe(1500);
    expect(r.monthly_allocation.left_for_purchases).toBe(700);
    expect(r.emergency_fund).toMatchObject({ target: 11100, gap: 5100, full_by: '2027-09' });
  });

  it('purchase list: each affordable alone, 600 short together', () => {
    const r = run('list_purchases', {}).result as { affordability: { all_together: { shortfall: number; total: number } } };
    expect(r.affordability.all_together).toMatchObject({ total: 4800, shortfall: 600 });
  });

  it("plan comparison: A is 600 short and can't be chosen, D is recommended; posts plan cards and records the assumptions", () => {
    const o = run('compare_purchase_options', { most_urgent: 'laptop' });
    const r = o.result as { options: { option: string; feasible: boolean; shortfall: number }[]; recommended: { option: string } };
    expect(r.options.find(x => x.option === 'A')).toMatchObject({ feasible: false, shortfall: 600 });
    expect(r.recommended.option).toBe('D');
    expect(o.cards).toEqual([{ type: 'scenarios', assume: { urgency: 'laptop', priority: ['laptop', 'trip', 'robot'] } }]);
  });

  it('unknown purchase: an error that lists the valid ids', () => {
    expect(() => run('compare_purchase_options', { most_urgent: 'boat' })).toThrow(ToolError);
    expect(() => run('compare_purchase_options', { most_urgent: 'boat' })).toThrow(/laptop/);
  });

  it('previewing a laptop budget change: runs on a copy and matches the engine', () => {
    const s = fixture();
    const r = run('preview_change', { changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }] }, ctx(s)).result as Record<string, Record<string, unknown>>;
    const copy = Engine.withChanges(fixture(), [{ op: 'purchase', id: 'laptop', key: 'price', to: 1500 }]);
    const A = Engine.scenarios(copy).list.find(x => x.id === 'A');
    const after = (r.after.purchase_options as { options: { option: string; shortfall: number }[] }).options.find(x => x.option === 'A');
    expect(after.shortfall).toBe(A.short);
    expect(after.shortfall).toBeLessThan(600);
    expect(r.saved).toBe(false);
  });

  it('choosing a plan: infeasible A is refused; D posts the cash flow and confirmation card but saves nothing', () => {
    expect(() => run('choose_option', { option: 'A' })).toThrow(/can’t be chosen/);
    const o = run('choose_option', { option: 'D' });
    expect(o.cards.map(c => c.type)).toEqual(['cashflow', 'confirm']);
    expect(o.result).toMatchObject({ saved: false });
  });

  it('proposing a change: posts a change card with before, after and effect', () => {
    const o = run('propose_change', { title: 'Lower the laptop budget', changes: [{ field: 'purchase_price', purchase_id: 'laptop', amount: 1500 }] });
    const card = o.cards[0] as { type: string; changes: { op: string; from: number; to: number }[]; impact: string[] };
    expect(card.type).toBe('adjust');
    expect(card.changes[0]).toMatchObject({ op: 'purchase', from: 1800, to: 1500 });
    expect(card.impact.length).toBeGreaterThan(0);
  });
});

describe('the saved plan’s emergency-fund timeline', () => {
  // Option D saved: $100 less into the emergency fund for 6 months, so it fills in Oct 2027 instead of Sep 2027
  function savedD(): State {
    const s = fixture();
    s.urgency = 'laptop';
    const D = Engine.scenarios(s).list.find(x => x.id === 'D');
    s.plan = { scenario: D.id, name: D.name, mode: D.mode, prices: D.prices, efCut: D.efCut, sched: D.sched, confirmedAt: '2026-10-27T10:00:00Z' };
    return s;
  }
  type EfView = { emergency_fund: { full_by: string; plan_adjustment?: unknown } };

  it('get_financial_snapshot gives the same full-by month as the app', () => {
    const s = savedD();
    const r = run('get_financial_snapshot', {}, ctx(s)).result as EfView & { plan_checks: string[] };
    expect(r.emergency_fund.full_by).toBe('2027-10');
    expect(r.emergency_fund.full_by).toBe(Engine.currentEf(s).doneMonth);
    expect(r.emergency_fund.plan_adjustment).toEqual({ less_per_month: 100, months: 6 });
    expect(r.plan_checks.some(x => x.includes('Oct 2027'))).toBe(true);
  });

  it('preview_change uses the saved plan before and after the change', () => {
    const s = savedD();
    const r = run('preview_change', { changes: [{ field: 'monthly_saving', goal: 'emergency_fund', amount: 600 }] }, ctx(s)).result as { before: EfView; after: EfView };
    const applied = Engine.withChanges(s, [{ op: 'alloc', key: 'ef', to: 600 }]);
    expect(r.before.emergency_fund.full_by).toBe('2027-10');
    expect(r.after.emergency_fund.full_by).toBe(Engine.currentEf(applied).doneMonth);
    expect(r.after.emergency_fund.full_by).toBe('2027-08');
  });
});

describe('purchase months beyond the plan horizon', () => {
  it('a month after the last planned month is a ToolError the model can fix', () => {
    const changes = [{ field: 'purchase_month', purchase_id: 'trip', month: '2030-01' }];
    expect(() => run('preview_change', { changes })).toThrow(ToolError);
    expect(() => run('propose_change', { title: 'Trip later', changes })).toThrow(/up to 2029-10/);
    expect(() => run('preview_change', { changes: [{ ...changes[0], month: '2029-10' }] })).not.toThrow();
  });
});
