import { analyzeAssets } from '../legacy/asset-analysis';
/* Monetra — how tools run in the browser (defined in shared/tools.ts)
 * Handlers get a copy of the state and only read and calculate. They return the result for the model, plus any cards, options and topic to open.
 * agent/index.ts posts the cards and opens the topic; writes happen only after the user taps a card (the confirm handlers in coach.js).
 * Every amount returned to the model comes from the engine, in whole Canadian dollars.
 */
import { $t } from '../legacy/i18n';
import { U } from '../legacy/util';
import { DATA } from '../legacy/data';
import { Engine } from '../legacy/engine';
import { PLAN_HORIZON_MONTHS, inspectFinancialData, lastPlanMonth } from '../legacy/data-contract';
import { chosenSegments } from '../legacy/segments';
import type { Assumptions, State, TraceItem } from '../legacy/types';
import { activeRules } from '../legacy/memory';
import { coachOf } from '../legacy/coach-profile';
import { basisOf } from '../legacy/basis';
import { impactOf, newWish, wishSummary, withAll } from '../legacy/wishes';
import type { ChangeInput, ToolInput, ToolName } from '../../shared/tools';
import { appHelp } from './app-help';

export interface Card { type: string; [k: string]: unknown }

export interface ToolContext {
  /** A copy of the state */
  state: State;
  /** Assumptions (priorities) from the latest comparison in this topic; falls back to those in the state */
  assume: Assumptions | null;
}

export interface ToolOutcome {
  /** Returned to the model as JSON text */
  result: unknown;
  /** One line in the activity log (What I just did) */
  trace?: TraceItem;
  /** Cards posted after the answer */
  cards?: Card[];
  /** Quick options attached to the answer */
  choices?: string[];
  /** Topic opened after the answer */
  open?: string;
  /** Assumptions used in this comparison, kept in the topic for later tools */
  assume?: Assumptions | null;
}

/** An error the model can understand and correct; written into the tool result */
export class ToolError extends Error {}

/** One handler per tool; a missing one fails the typecheck */
export type ToolHandlers = { [N in ToolName]: (input: ToolInput<N>, ctx: ToolContext) => ToolOutcome };

const TR = () => $t('agent.tr');

/* ---------- Incomplete data (#51): tell the model what's missing and how the user can fill it in ---------- */
export interface MissingItem {
  /** the data path, e.g. "debts.0.monthly" or "purchases.trip.price" */
  field: string;
  /** what it is, in words the model can use to ask */
  what: string;
  missing: boolean;
  /** how propose_change can fill it in; null when only the right-hand panel can */
  fill_with: Record<string, string> | null;
}

export function missingInfo(s: State): MissingItem[] {
  const r = inspectFinancialData(s), p = s.profile;
  const one = (field: string, missing: boolean): MissingItem => {
    const [g, k, f] = field.split('.'), i = Number(k);
    if (g === 'debts' && p.debts?.[i]) {
      const d = p.debts[i];
      return f === 'monthly'
        ? { field, missing, what: `${d.name}: monthly payment`, fill_with: { field: 'debt_payment', debt_id: d.id } }
        : { field, missing, what: `${d.name}: payments left`, fill_with: null };
    }
    if (g === 'daily' && p.daily?.[i]) return { field, missing, what: `${p.daily[i].name}: monthly spending`, fill_with: { field: 'spending', spending_id: p.daily[i].id } };
    if (g === 'purchases') {
      const it = s.purchases.find(x => x.id === k), name = it?.name ?? k;
      if (f === 'price') return { field, missing, what: `${name}: price`, fill_with: { field: 'purchase_price', purchase_id: k } };
      if (f === 'monthly') return { field, missing, what: `${name}: monthly cost after buying (0 if none)`, fill_with: { field: 'purchase_monthly_cost', purchase_id: k } };
      if (f === 'wantBy') return { field, missing, what: `${name}: the month the user wants it`, fill_with: { field: 'purchase_month', purchase_id: k } };
      return { field, missing, what: `${name}: ${f}`, fill_with: null };
    }
    if (g === 'alloc' && k in ALLOC_KEY_OF) return { field, missing, what: `Monthly saving into ${$t(`engine.names.${k}`)}`, fill_with: { field: 'monthly_saving', goal: ALLOC_KEY_OF[k] } };
    // #86: a blank start leaves balances unknown; only the right-hand panel can fill them in
    if (g === 'accounts') return { field, missing, what: `${p.accountNames?.[k] ?? k}: balance now`, fill_with: null };
    if (g === 'bufferMin') return { field, missing, what: 'Amount kept in chequing as a buffer (not for purchases)', fill_with: null };
    const item = (g === 'income' || g === 'fixed') ? p[g]?.[i] : null;
    return { field, missing, what: item ? `${item.name}: monthly amount` : field, fill_with: null };
  };
  return [...r.missingFields.map(f => one(f, true)), ...r.invalidFields.map(f => one(f, false))];
}
const ALLOC_KEY_OF: Record<string, string> = { ef: 'emergency_fund', edu: 'education', retire: 'retirement' };

/** What a tool returns instead of numbers when the data is incomplete */
export function needsInfoResult(s: State) {
  return {
    status: 'needs_info',
    missing: missingInfo(s),
    next: 'The numbers can’t be worked out until this is filled in. Ask the user for one missing value at a time (attach '
      + 'answers with offer_choices if that helps). Don’t compare options or say what is affordable. When they answer, '
      + 'call propose_change with fill_with plus the amount; where fill_with is null, ask them to fill it in on the right-hand panel.',
  };
}
const ready = (s: State) => inspectFinancialData(s).status === 'ready';
const ymd = (d: Date) => `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`;

function activePurchase(s: State, id: string) {
  const it = Engine.active(s).find(p => p.id === id);
  if (!it) {
    const ids = Engine.active(s).map(p => `"${p.id}" (${p.name})`).join(', ') || 'none';
    throw new ToolError(`Unknown purchase id "${id}". Planned purchases: ${ids}.`);
  }
  return it;
}

// Priorities from the clarifying question. If neither argument is given, reuse this topic's last assumptions
function assumptionsFrom(s: State, input: ToolInput<'compare_purchase_options'>, prev: Assumptions | null): Assumptions | null {
  const { most_urgent, rather_wait } = input;
  if (most_urgent === undefined && rather_wait === undefined) return prev;
  if (most_urgent) activePurchase(s, most_urgent);
  return {
    urgency: rather_wait ? 'wait' : most_urgent ?? null,
    priority: most_urgent ? [most_urgent, ...s.priority.filter(x => x !== most_urgent)] : s.priority,
  };
}

function optionView(x, s: State) {
  const rest = Math.max(0, Engine.allocation(s).remainder);
  return {
    option: x.id,
    name: x.name,
    summary: x.sub,
    feasible: x.feasible,
    everything_on_time: x.onTime,
    shortfall: x.short || 0,
    shortfall_month: x.shortMonth,
    schedule: x.items.map(i => ({ purchase: i.id, name: i.name, month: i.month, price: i.price, months_late: i.m == null ? null : i.late })),
    purchase_fund_per_month: rest,
    emergency_saving_cut: x.efCut
      ? { less_per_month: Math.min(x.efCut.amount, s.profile.alloc.ef), months: x.efCut.months, total: x.paused, purchase_fund_per_month_meanwhile: rest + Math.min(x.efCut.amount, s.profile.alloc.ef) }
      : null,
    emergency_fund_full_by: x.efTargetMonth,
    emergency_fund_delay_months: x.efDelay,
    pros: x.pros,
    cons: x.cons,
    // MEM-01: an option that breaks a rule the user confirmed can't be chosen
    excluded_by_rule: x.excludedBy ? ruleView(s, x.excludedBy) : null,
  };
}

/* ---------- MEM-01: rules the user confirmed, with where they came from ---------- */
function ruleView(s: State, r: { key: string; thread: string; confirmedAt: string }) {
  return { rule: $t(`memory.rule.${r.key}`), from_topic: DATA.KINDS[r.thread]?.title ?? r.thread, confirmed_on: r.confirmedAt.slice(0, 10) };
}
const yourRules = (s: State) => activeRules(s).map(m => ruleView(s, { key: m.key, thread: m.source.thread, confirmedAt: m.confirmedAt }));

function compareView(s: State, assume: Assumptions | null) {
  const v = Engine.withAssumptions(s, assume);
  const sc = Engine.scenarios(v);
  if (!sc) return null;
  return {
    assumptions: { priority_order: v.priority, rather_wait: v.urgency === 'wait' },
    months_compared: DATA.HORIZON,
    emergency_fund_target: sc.ef.target,
    options: sc.list.map(x => {
      // TRUST-01: what each option keeps or breaks, and what it costs compared with the recommendation
      const b = basisOf(s, x.id, assume);
      return { ...optionView(x, v), constraint_results: b?.checks.map(k => ({ constraint: k.label, kept: k.ok, from: k.source ?? null })) ?? [], compared_with_recommended: b?.tradeoff ?? [] };
    }),
    recommended: {
      option: sc.rec.id, why: sc.rec.why, alternative: sc.rec.alt ?? null,
      // COACH-01: set when the user's trade-off preference changed the suggestion, and what it would have been
      by_preference: sc.rec.byPreference ?? null, without_preference: sc.rec.instead ?? null,
      // the ranking is the same for every option, so it is still there when nothing is recommended (#92)
      ranking_reasons: basisOf(s, sc.rec.id ?? sc.list[0].id, assume)?.ranking ?? [],
    },
  };
}

// Short plan comparison, used before and after a change
function optionsBrief(s: State, assume: Assumptions | null) {
  const c = compareView(s, assume);
  if (!c) return null;
  return {
    recommended: c.recommended.option,
    options: c.options.map(o => ({ option: o.option, feasible: o.feasible, everything_on_time: o.everything_on_time, shortfall: o.shortfall, shortfall_month: o.shortfall_month })),
  };
}

/* ---------- Changes: model arguments → the engine's applyChanges ---------- */
const ALLOC_KEY = { emergency_fund: 'ef', education: 'edu', retirement: 'retire' } as const;

function checkMonth(month: string) {
  if (U.monthDiff(DATA.START, month) < 0) throw new ToolError(`Plans start in ${DATA.START}; pick that month or later.`);
  // The engine only plans PLAN_HORIZON_MONTHS ahead and treats later months as invalid data
  if (month > lastPlanMonth()) throw new ToolError(`Plans cover ${PLAN_HORIZON_MONTHS} months, up to ${lastPlanMonth()}; pick that month or earlier.`);
}

function toOp(c: ChangeInput, s: State) {
  const C = $t('agent.change');
  switch (c.field) {
    case 'purchase_price': {
      const it = activePurchase(s, c.purchase_id);
      if (!(c.amount >= 1)) throw new ToolError('purchase_price needs an amount of at least 1.');
      return { op: 'purchase', id: it.id, key: 'price', to: Math.round(c.amount), from: it.price, label: $t('agent.change.price', { name: it.name }) };
    }
    case 'purchase_month': {
      const it = activePurchase(s, c.purchase_id);
      checkMonth(c.month);
      return { op: 'purchase', id: it.id, key: 'wantBy', to: c.month, from: null, fromText: U.monthLabel(it.wantBy), toText: U.monthLabel(c.month), label: $t('agent.change.month', { name: it.name }) };
    }
    case 'monthly_saving': {
      const key = ALLOC_KEY[c.goal];
      return { op: 'alloc', key, to: Math.round(c.amount), from: s.profile.alloc[key], label: $t('agent.change.saving', { name: $t(`engine.names.${key}`) }) };
    }
    case 'spending': {
      const d = s.profile.daily.find(x => x.id === c.spending_id);
      if (!d) throw new ToolError(`Unknown spending_id "${c.spending_id}". Everyday spending: ${s.profile.daily.map(x => `"${x.id}" (${x.name})`).join(', ')}.`);
      return { op: 'daily', id: d.id, to: Math.round(c.amount), from: d.amount, label: $t('coach.rv.budgetOf', { name: d.name }) };
    }
    // #84: purchase wishes and long-term goals. Same card and confirmation as every other change (GOV-01).
    case 'purchase_name': {
      const it = activePurchase(s, c.purchase_id), name = U.cap(c.name.trim());
      return { op: 'purchase', id: it.id, key: 'name', to: name, from: it.name, fromText: it.name, toText: name, label: $t('agent.change.name', { icon: it.icon }) };
    }
    case 'purchase_flexible': {
      const it = activePurchase(s, c.purchase_id), txt = (f: boolean) => (f ? C.flexibleYes : C.flexibleNo);
      return { op: 'purchase', id: it.id, key: 'flexible', to: c.flexible, from: !!it.flexible, fromText: txt(!!it.flexible), toText: txt(c.flexible), label: $t('agent.change.flexible', { name: it.name }) };
    }
    case 'add_purchase': {
      if (!(c.amount >= 1)) throw new ToolError('add_purchase needs a price (amount) of at least 1.');
      const low = c.name.trim().toLowerCase();
      const dup = Engine.active(s).find(p => p.name.toLowerCase() === low);
      if (dup) throw new ToolError(`"${dup.name}" is already on the list as purchase_id "${dup.id}"; change it instead of adding it again.`);
      if (c.month) checkMonth(c.month);
      const item = newWish(s, { name: c.name, price: Math.round(c.amount), wantBy: c.month ?? null, monthly: c.monthly_cost != null ? Math.round(c.monthly_cost) : undefined });
      return { op: 'wish-add', item, label: `${item.icon} ${item.name}`, from: null, fromText: $t('wish.notOnList'), toText: wishSummary(item) };
    }
    case 'remove_purchase': {
      const it = activePurchase(s, c.purchase_id);
      return { op: 'wish-drop', id: it.id, label: `${it.icon} ${it.name}`, from: null, fromText: C.onList, toText: C.removed };
    }
    case 'education_target': {
      if (s.profile.kidAge == null) throw new ToolError('There is no child in the profile, so there is no education goal to set.');
      const to = c.amount >= 1 ? Math.round(c.amount) : null;
      return { op: 'goal', cat: 'edu', key: 'target', to, from: s.cats.edu?.target ?? null, label: $t('wish.label.eduTarget') };
    }
    case 'retirement_age': {
      if (!(c.age > s.user.age)) throw new ToolError(`The retirement age has to be later than the user's age now (${s.user.age}).`);
      const was = s.cats.retire?.age ?? null;
      return { op: 'goal', cat: 'retire', key: 'age', to: c.age, from: was, fromText: was == null ? null : String(was), toText: String(c.age), label: $t('wish.label.retireAge') };
    }
    case 'purchase_monthly_cost': {
      const it = activePurchase(s, c.purchase_id);
      return { op: 'purchase', id: it.id, key: 'monthly', to: Math.round(c.amount), from: it.monthly ?? null, label: $t('agent.change.monthly', { name: it.name }) };
    }
    case 'debt_payment': {
      const i = (s.profile.debts || []).findIndex(d => d.id === c.debt_id);
      if (i < 0) throw new ToolError(`Unknown debt_id "${c.debt_id}". Debts: ${(s.profile.debts || []).map(d => `"${d.id}" (${d.name})`).join(', ') || 'none'}.`);
      const d = s.profile.debts[i];
      return { op: 'path', path: `debts.${i}.monthly`, to: Math.round(c.amount), from: d.monthly ?? null, label: $t('agent.change.debt', { name: d.name }) };
    }
    case 'emergency_fund_months': {
      const e = Engine.ef(s.profile);
      return { op: 'ef', key: 'months', to: c.months, from: null, fromText: C.months({ n: e.months }), toText: C.months({ n: c.months }), label: C.efMonths };
    }
  }
}

// Effect on the purchase plan (the engine's diff compares purchases only when there is a plan)
function purchaseImpact(before, after) {
  if (!before || !after) return [];
  const I = $t('agent.impact');
  const A0 = before.options.find(o => o.option === 'A'), A1 = after.options.find(o => o.option === 'A');
  const aText = o => (o.feasible ? I.fits : $t('agent.impact.short', { amt: U.money(o.shortfall), month: U.monthLabel(o.shortfall_month) }));
  const lines = [];
  if (A0 && A1 && (A0.feasible !== A1.feasible || A0.shortfall !== A1.shortfall)) lines.push($t('agent.impact.allOnTime', { a: aText(A0), b: aText(A1) }));
  if (before.recommended !== after.recommended) lines.push($t('agent.impact.rec', { a: before.recommended ?? I.noRec, b: after.recommended ?? I.noRec }));
  return lines;
}

function changeView(op) {
  return { what: op.label, from: op.fromText ?? op.from, to: op.toText ?? op.to };
}

/* ---------- Handlers ---------- */
export const handlers: ToolHandlers = {
  get_asset_analysis(_, { state: s }) {
    return { result: analyzeAssets(s, ymd(DATA.NOW)) };   // the demo's “today”, same as the snapshot
  },
  get_financial_snapshot(_, { state: s }) {
    // currentEf, not ef: a saved plan can save less for a few months, and the app shows that timeline
    const p = s.profile, cf = Engine.cashflow(p), a = Engine.allocation(s), e = Engine.currentEf(s);
    return {
      result: {
        today: ymd(DATA.NOW),
        plans_start: DATA.START,
        currency: DATA.REGION.currency,
        household: p.household,
        // which guides the user picked (SEG-01): they set what to ask first, never the numbers
        guides: chosenSegments(s),
        user_age: s.user.age,
        child_age: p.kidAge,
        monthly: {
          income_after_tax: cf.income, bills: cf.fixed, everyday_spending: cf.daily, of_which_essential: cf.essential,
          debt_payments: cf.debt, free_cash_flow: cf.free,
        },
        monthly_allocation: {
          emergency_fund: p.alloc.ef, education: p.alloc.edu, retirement: p.alloc.retire,
          left_for_purchases: a.remainder, over_allocated: a.over,
        },
        emergency_fund: {
          target: e.target, saved: e.current, gap: e.gap, months_of_essentials: e.months, recommended_months: e.recommended,
          essentials_per_month: e.necessary, full_by: e.doneMonth, why: e.reasons,
          plan_adjustment: e.adjustment ? { less_per_month: Math.min(e.adjustment.amount, p.alloc.ef), months: e.adjustment.months } : null,
        },
        // #134 review: totals only; records, holdings and limitations come from get_asset_analysis
        asset_summary: (({ asOf, worth, available, stale, funding }) => ({
          as_of: asOf, total_assets: worth.assets, liabilities: worth.liabilities, net_worth: worth.net,
          available_to_use: available, goal_funding: funding, records_to_revalue: stale.length,
          details: 'call get_asset_analysis',
        }))(analyzeAssets(s, ymd(DATA.NOW))),
        accounts: Object.entries(p.accounts).map(([k, amount]) => ({ name: p.accountNames[k], amount })),
        chequing_kept_as_buffer: p.bufferMin,
        income: p.income.map(x => ({ name: x.name, amount: x.amount })),
        bills: p.fixed.map(x => ({ name: x.name, amount: x.amount })),
        everyday_spending: p.daily.map(x => ({ id: x.id, name: x.name, amount: x.amount, essential: !!x.essential })),
        debts: p.debts.filter(d => d.months > 0).map(d => ({ name: d.name, monthly: d.monthly, months_left: d.months, ends: U.addMonths(DATA.START, d.months) })),
        goals: { education_target: s.cats.edu.target ?? null, retirement_age: s.cats.retire.age ?? null },
        your_rules: yourRules(s),
        coach_profile: { when_money_is_short: coachOf(s).tradeoff ?? 'no preference', explanation_depth: coachOf(s).depth },
        confirmed_plan: s.plan
          ? {
            option: s.plan.scenario, name: s.plan.name, schedule: Engine.replan(s).items.map(i => ({ name: i.name, month: i.month, price: i.price })),
            // REVIEW-01: the latest numbers no longer support it as confirmed; the user needs to compare and confirm again
            out_of_date: s.plan.stale ? { since: s.plan.stale.since.slice(0, 10), reasons: s.plan.stale.reasons } : null,
          }
          : null,
        plan_checks: Engine.checks(s).map(c => c.text),
      },
      trace: { k: 'read', label: TR().read, detail: $t('agent.tr.readDetail', { free: U.money(cf.free), saved: U.money(e.current), target: U.money(e.target) }) },
    };
  },

  list_purchases(_, { state: s }) {
    const sc = Engine.scenarios(s);
    const list = s.purchases.filter(p => p.status !== 'dropped');
    return {
      result: {
        purchases: list.map(p => ({
          id: p.id, name: p.name, price: p.price, monthly_cost_after: p.monthly || 0, wanted_by: p.wantBy, date_flexible: p.flexible,
          cheaper_option: p.cheaper && p.cheaper.price < p.price ? { price: p.cheaper.price, note: p.cheaper.note } : null,
          status: p.bought ? 'bought' : p.status === 'planned' ? 'planned' : 'wish',
          planned_month: p.plannedMonth ?? null, planned_price: p.plannedPrice ?? null,
        })),
        priority_order: s.priority,
        totals: sc ? { one_off: sc.totals.oneOff, monthly: sc.totals.monthly } : null,
        affordability: sc
          ? {
            each_alone: sc.individual.each.map(x => ({ purchase: x.id, affordable_alone: x.ok })),
            all_together: { by: sc.individual.deadline, money_available: sc.individual.available, total: sc.individual.total, shortfall: sc.individual.short },
          }
          : null,
      },
      trace: { k: 'find', label: TR().find, detail: $t('agent.tr.findDetail', { n: list.length }) },
    };
  },

  compare_purchase_options(input, { state: s, assume: prev }) {
    const assume = assumptionsFrom(s, input, prev);
    const view = compareView(s, assume);
    if (!view) throw new ToolError('There are no planned purchases to compare. Ask the user what they want to buy.');
    return {
      result: { ...view, shown_to_user: 'The comparison card with these options is now in the chat.' },
      trace: { k: 'calc', label: TR().compare, detail: $t('coach.pu.calcDetail', { n: view.options.length, h: DATA.HORIZON }) },
      cards: [{ type: 'scenarios', assume }],
      assume,
    };
  },

  preview_change(input, { state: s, assume }) {
    const ops = input.changes.map(c => toOp(c, s));
    const clone = withAll(s, ops);
    // filling in missing data (#51): there is nothing to compare against yet; say whether the data is complete after
    if (!ready(s)) {
      return {
        result: { changes: ops.map(changeView), fills_missing_data: true, complete_after: ready(clone), still_missing: missingInfo(clone), saved: false,
          next: 'Nothing was saved. To let the user apply this, call propose_change.' },
        trace: { k: 'recheck', label: TR().preview, detail: $t('coach.onCopy') },
      };
    }
    const summary = (st: State) => {
      const a = Engine.allocation(st), e = Engine.currentEf(st);
      return {
        free_cash_flow: a.free, left_for_purchases: a.remainder,
        emergency_fund: { target: e.target, full_by: e.doneMonth },
        purchase_options: optionsBrief(st, assume),
      };
    };
    return {
      result: {
        changes: ops.map(changeView),
        impact: impactOf(s, ops),
        before: summary(s),
        after: summary(clone),
        saved: false,
        next: 'Nothing was saved. To let the user apply this, call propose_change.',
      },
      trace: { k: 'recheck', label: TR().preview, detail: $t('coach.onCopy') },
    };
  },

  choose_option(input, { state: s, assume }) {
    const view = compareView(s, assume);
    if (!view) throw new ToolError('There are no planned purchases to choose from.');
    const x = view.options.find(o => o.option === input.option);
    if (!x) throw new ToolError(`Option ${input.option} isn’t available. Available: ${view.options.map(o => o.option).join(', ')}.`);
    if (x.excluded_by_rule) {
      const ok = view.options.filter(o => o.feasible && !o.excluded_by_rule).map(o => o.option).join(', ');
      throw new ToolError(`Option ${x.option} breaks the user's rule "${x.excluded_by_rule.rule}" (confirmed in ${x.excluded_by_rule.from_topic}). Options that keep it: ${ok}. Only the user can change the rule.`);
    }
    if (!x.feasible) {
      const ok = view.options.filter(o => o.feasible).map(o => o.option).join(', ');
      const why = x.shortfall > 0
        ? `it falls short by ${U.money(x.shortfall)} in ${x.shortfall_month}`
        : `${x.schedule.filter(i => i.month == null).map(i => i.name).join(', ')} can’t be paid for within ${PLAN_HORIZON_MONTHS} months`;
      throw new ToolError(`Option ${x.option} can’t be chosen: ${why}. Feasible options: ${ok || 'none — the user needs to change the budget or the purchases'}.`);
    }
    return {
      result: { option: x, saved: false, shown_to_user: 'The cash-flow chart and a confirmation card. Nothing is saved until the user clicks Confirm & save.' },
      trace: { k: 'plan', label: TR().plan, detail: $t('coach.pu.planDetail', { id: x.option }) },
      cards: [
        { type: 'cashflow', sc: x.option, assume },
        { type: 'confirm', what: 'purchase', sc: x.option, remindAt: U.dateAt('2026-12', 1, 20), assume },
      ],
    };
  },

  propose_change(input, { state: s, assume }) {
    const ops = input.changes.map(c => toOp(c, s));
    const clone = withAll(s, ops);
    // filling in missing data (#51): the card can be applied even though the data is incomplete now
    if (!ready(s)) {
      const done = ready(clone);
      const impact = [$t(done ? 'agent.fill.complete' : 'agent.fill.partial')];
      return {
        result: { changes: ops.map(changeView), complete_after: done, still_missing: missingInfo(clone), saved: false,
          shown_to_user: 'A card with the values to fill in. Nothing changes until the user clicks Confirm changes; then you can answer their question.' },
        trace: { k: 'plan', label: TR().propose, detail: input.title },
        cards: [{ type: 'adjust', title: input.title, changes: ops, impact, group: 'ai', fills: true }],
      };
    }
    const impact = [...impactOf(s, ops), ...purchaseImpact(optionsBrief(s, assume), optionsBrief(clone, assume))];
    return {
      result: { changes: ops.map(changeView), impact, saved: false, shown_to_user: 'A card with the changes and their impact. Nothing changes until the user clicks Confirm changes.' },
      trace: { k: 'plan', label: TR().propose, detail: input.title },
      cards: [{ type: 'adjust', title: input.title, changes: ops, impact, group: 'ai' }],
    };
  },

  open_topic(input) {
    const title = DATA.KINDS[input.topic].title;
    return {
      result: { opened: title, next: 'The topic tab opens after your reply and the app guides the user there.' },
      trace: { k: 'tool', label: TR().open, detail: title },
      open: input.topic,
    };
  },

  offer_choices(input) {
    return {
      result: { shown: input.options.length, next: 'End your turn now with your question; the user’s pick comes back as their next message.' },
      choices: input.options,
    };
  },

  // #89: questions about the app itself are answered from the app's own description, not the model's guesses
  app_help(input, { state }) {
    return {
      result: appHelp(state, input.topic),
      trace: { k: 'read', label: TR().help, detail: $t(`agent.tr.helpDetail.${input.topic ?? 'all'}`) },
    };
  },
};

/** Run one tool; the result is always text that fits in a tool_result */
export function runTool<N extends ToolName>(name: N, input: ToolInput<N>, ctx: ToolContext): ToolOutcome {
  return (handlers[name] as (i: ToolInput<N>, c: ToolContext) => ToolOutcome)(input, ctx);
}
