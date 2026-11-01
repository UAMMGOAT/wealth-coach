/* Number explanation (#19, for NUM-01): calcRef → value, formula and the inputs it used.
 * Read-only: recomputes with the engine from the state it is given, never stores anything.
 * If the inputs changed since the ref was made, the answer is "stale" rather than a new number under an old label.
 * Agent cards computed under assumptions (a priority order) are explained with Engine.withAssumptions(state, assume).
 * Text comes from the calc section of en.js.
 */
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { FINANCIAL_CONTEXT, FinancialDataError, PLAN_HORIZON_MONTHS } from './data-contract';
import { ENGINE_VERSION, familyOf, fingerprint, parseCalcRef, refMaker, type CalcRef } from './calc-ref';
import type { State } from './types';

export type CalcUnit = 'CAD' | 'month' | 'months';
/** fact: an amount the user gave; setting: a choice the user made; rule: a default from the app's rules; calc: computed (has a ref) */
export type TermKind = 'fact' | 'setting' | 'rule' | 'calc';

export interface CalcTerm {
  label: string;
  value: number | string | null;
  unit: CalcUnit;
  kind: TermKind;
  /** where the input lives in the state, e.g. "profile.income.0.amount" */
  source?: string;
  /** for computed inputs: open this to see how they were worked out */
  ref?: CalcRef;
}

export interface CalcExplanation {
  ref: string;
  key: string | null;
  /** stale: the inputs changed since the ref was made; unknown: not a ref this engine makes; needs_info: data incomplete */
  status: 'ok' | 'stale' | 'unknown' | 'needs_info';
  label: string;
  value: number | string | null;
  unit: CalcUnit;
  formula: string;
  terms: CalcTerm[];
  notes: string[];
  asOf: string;
  engineVersion: string;
  basis: { currency: string; amountUnit: string; incomeBasis: string };
}

type Body = Pick<CalcExplanation, 'label' | 'value' | 'unit' | 'formula' | 'terms'> & { notes?: string[] };
type Mk = (key: string) => CalcRef;

const C = (k: string, p?: Record<string, unknown>) => $t(`calc.${k}`, p);
const ML = (ym: string | null) => U.monthLabel(ym);
const money = (label: string, value: number | null, kind: TermKind, extra: Partial<CalcTerm> = {}): CalcTerm => ({ label, value, unit: 'CAD', kind, ...extra });

/* ---------- cash flow and allocation (profile only) ---------- */
function items(group: 'income' | 'fixed' | 'daily', s: State, filter: (x) => boolean = () => true): CalcTerm[] {
  return s.profile[group].map((x, i) => ({ x, i })).filter(({ x }) => filter(x))
    .map(({ x, i }) => money(x.name, x.amount, 'fact', { source: `profile.${group}.${i}.amount` }));
}
const debtTerms = (s: State, m = 0) => s.profile.debts.map((d, i) => ({ d, i })).filter(({ d }) => m < d.months)
  .map(({ d, i }) => money(C('term.debt', { name: d.name, n: d.months }), d.monthly, 'fact', { source: `profile.debts.${i}.monthly` }));

function cashflowKey(key: string, s: State, mk: Mk): Body | null {
  const cf = Engine.cashflow(s.profile), p = s.profile;
  const sum = (value: number, terms: CalcTerm[]): Body => ({ label: C(`label.${key}`), value, unit: 'CAD', formula: C('formula.sum'), terms });
  switch (key) {
    case 'cf.income': return sum(cf.income, items('income', s));
    case 'cf.fixed': return sum(cf.fixed, items('fixed', s));
    case 'cf.daily': return sum(cf.daily, items('daily', s));
    case 'cf.essential': return sum(cf.essential, items('daily', s, x => x.essential));
    case 'cf.debt': return sum(cf.debt, debtTerms(s));
    case 'cf.free': return {
      label: C('label.cf.free'), value: cf.free, unit: 'CAD', formula: C('formula.free'),
      terms: [
        money(C('label.cf.income'), cf.income, 'calc', { ref: mk('cf.income') }),
        money(C('label.cf.fixed'), cf.fixed, 'calc', { ref: mk('cf.fixed') }),
        money(C('label.cf.daily'), cf.daily, 'calc', { ref: mk('cf.daily') }),
        money(C('label.cf.debt'), cf.debt, 'calc', { ref: mk('cf.debt') }),
      ],
    };
    case 'cf.necessary': return {
      label: C('label.cf.necessary'), value: cf.necessaryCalc, unit: 'CAD', formula: C('formula.necessary'),
      terms: [
        money(C('label.cf.fixed'), cf.fixed, 'calc', { ref: mk('cf.fixed') }),
        money(C('label.cf.debt'), cf.debt, 'calc', { ref: mk('cf.debt') }),
        money(C('label.cf.essential'), cf.essential, 'calc', { ref: mk('cf.essential') }),
      ],
    };
    case 'alloc.remainder': return {
      label: C('label.alloc.remainder'), value: Engine.allocation(s).remainder, unit: 'CAD', formula: C('formula.remainder'),
      terms: [
        money(C('label.cf.free'), cf.free, 'calc', { ref: mk('cf.free') }),
        ...(['ef', 'edu', 'retire'] as const).map(k => money(C('term.saving', { name: $t(`engine.names.${k}`) }), p.alloc[k], 'setting', { source: `profile.alloc.${k}` })),
      ],
    };
  }
  return null;
}

/* ---------- emergency fund (profile + confirmed plan) ---------- */
function efKey(key: string, s: State, mk: Mk): Body | null {
  const p = s.profile, e = Engine.currentEf(s), cf = Engine.cashflow(p);
  const st = DATA.STABILITY[p.ef.stability], fa = DATA.FAMILY[p.ef.family];
  switch (key) {
    case 'ef.necessary': return p.ef.necessary != null
      ? { label: C('label.ef.necessary'), value: e.necessary, unit: 'CAD', formula: C('formula.yourFigure'),
        terms: [money(C('label.ef.necessary'), p.ef.necessary, 'setting', { source: 'profile.ef.necessary' })],
        notes: [C('note.billsSuggest', { amt: U.money(cf.necessaryCalc) })] }
      : { label: C('label.ef.necessary'), value: e.necessary, unit: 'CAD', formula: C('formula.fromBills'),
        terms: [money(C('label.cf.necessary'), cf.necessaryCalc, 'calc', { ref: mk('cf.necessary') })] };
    case 'ef.months': return p.ef.months != null
      ? { label: C('label.ef.months'), value: e.months, unit: 'months', formula: C('formula.yourChoice'),
        terms: [{ label: C('label.ef.months'), value: p.ef.months, unit: 'months', kind: 'setting', source: 'profile.ef.months' }],
        notes: [C('note.suggested', { n: e.recommended })] }
      : { label: C('label.ef.months'), value: e.months, unit: 'months', formula: C('formula.months'),
        terms: [
          { label: C('term.stability', { what: st.short }), value: st.base, unit: 'months', kind: 'rule', source: 'profile.ef.stability' },
          { label: C('term.family', { what: fa.short }), value: fa.add, unit: 'months', kind: 'rule', source: 'profile.ef.family' },
        ] };
    case 'ef.target': return {
      label: C('label.ef.target'), value: e.target, unit: 'CAD', formula: C('formula.target'),
      terms: [
        money(C('label.ef.necessary'), e.necessary, 'calc', { ref: mk('ef.necessary') }),
        { label: C('label.ef.months'), value: e.months, unit: 'months', kind: 'calc', ref: mk('ef.months') },
      ],
    };
    case 'ef.current': return {
      label: C('label.ef.current'), value: e.current, unit: 'CAD', formula: C('formula.balance'),
      terms: [money(p.accountNames?.ef ?? C('label.ef.current'), p.accounts.ef, 'fact', { source: 'profile.accounts.ef' })],
    };
    case 'ef.gap': return {
      label: C('label.ef.gap'), value: e.gap, unit: 'CAD', formula: C('formula.gap'),
      terms: [
        money(C('label.ef.target'), e.target, 'calc', { ref: mk('ef.target') }),
        money(C('label.ef.current'), e.current, 'calc', { ref: mk('ef.current') }),
      ],
    };
    case 'ef.monthly': return {
      label: C('label.ef.monthly'), value: p.alloc.ef, unit: 'CAD', formula: C('formula.yourChoice'),
      terms: [money(C('label.ef.monthly'), p.alloc.ef, 'setting', { source: 'profile.alloc.ef' })],
    };
    case 'ef.doneMonth': {
      const terms: CalcTerm[] = [
        money(C('label.ef.current'), e.current, 'calc', { ref: mk('ef.current') }),
        money(C('label.ef.monthly'), p.alloc.ef, 'calc', { ref: mk('ef.monthly') }),
        money(C('label.ef.target'), e.target, 'calc', { ref: mk('ef.target') }),
      ];
      const notes = [C('note.noGrowth')];
      if (p.ef.afterDebt) p.debts.filter(d => d.months > 0).forEach(d => {
        terms.push(money(C('term.debtFreed', { name: d.name, month: ML(U.addMonths(DATA.START, d.months)) }), d.monthly, 'setting', { source: 'profile.ef.afterDebt' }));
      });
      if (e.adjustment) {
        const less = Math.min(e.adjustment.amount, p.alloc.ef);
        terms.push(money(C('term.planCut', { id: s.plan.scenario, n: e.adjustment.months }), less, 'setting', { source: 'plan.efCut' }));
      }
      if (e.doneIdx != null && e.doneIdx >= PLAN_HORIZON_MONTHS) notes.push(C('note.beyondPlan', { n: PLAN_HORIZON_MONTHS }));
      const value = e.doneMonth;
      return { label: C('label.ef.doneMonth'), value, unit: 'month', formula: C(value === 'done' ? 'formula.reached' : value ? 'formula.done' : 'formula.never'), terms, notes };
    }
  }
  return null;
}

/* ---------- purchases: options A–D and the purchase list ---------- */
// Breaks a bufferGap result down at the month with the largest gap: purchases + fees − money available without them.
function shortfall(s: State, run, none, mk: Mk, label: string): Body {
  const { short, shortMonth } = Engine.bufferGap(run, none);
  const potStart = Engine.potStart(s.profile);
  if (!short) {
    return { label, value: 0, unit: 'CAD', formula: C('formula.noShort'),
      terms: [money(C('label.sc.potStart'), potStart, 'calc', { ref: mk('sc.potStart') })] };
  }
  let worst = 0, gap = -Infinity;
  run.series.forEach((v, m) => { const g = Math.min(0, none.series[m].pot) - v.pot; if (g > gap) { gap = g; worst = m; } });
  const month = run.series[worst].month;
  const bought = run.series.slice(0, worst + 1).flatMap(v => v.events);
  const purchases = U.sum(bought, x => x.price);
  const without = none.series[worst].pot;
  const fees = without - run.series[worst].pot - purchases;
  const terms: CalcTerm[] = [
    ...bought.map(x => money(C('term.bought', { name: x.name, month: ML(run.series.find(v => v.events.includes(x)).month) }), x.price, 'fact', { source: `purchases.${x.id}.price` })),
  ];
  if (fees > 0.5) terms.push(money(C('term.fees', { month: ML(month) }), Math.round(fees), 'calc'));
  terms.push(money(C('term.available', { month: ML(month) }), Math.max(0, Math.round(without)), 'calc'));
  const notes = [C('note.availableFrom', { start: U.money(potStart), added: U.money(Math.round(without - potStart)), month: ML(month) })];
  if (without < 0) notes.push(C('note.belowBuffer', { month: ML(month) }));
  if (shortMonth !== month) notes.push(C('note.firstShort', { month: ML(shortMonth) }));
  return { label, value: short, unit: 'CAD', formula: C('formula.short', { month: ML(month) }), terms, notes };
}

function purchaseKey(key: string, s: State, mk: Mk): Body | null {
  const p = s.profile, sc = Engine.scenarios(s);
  if (key === 'sc.potStart') return {
    label: C('label.sc.potStart'), value: Engine.potStart(p), unit: 'CAD', formula: C('formula.potStart'),
    terms: [
      money(p.accountNames?.checking ?? 'Chequing', p.accounts.checking, 'fact', { source: 'profile.accounts.checking' }),
      money(C('term.buffer'), p.bufferMin, 'setting', { source: 'profile.bufferMin' }),
    ],
  };
  if (key === 'sc.fund') return {
    label: C('label.sc.fund'), value: Math.max(0, Engine.allocation(s).remainder), unit: 'CAD', formula: C('formula.fund'),
    terms: [money(C('label.alloc.remainder'), Engine.allocation(s).remainder, 'calc', { ref: mk('alloc.remainder') })],
  };
  if (!sc) return null;
  const ind = sc.individual, items = Engine.active(s);
  if (key === 'ind.total') return {
    label: C('label.ind.total'), value: ind.total, unit: 'CAD', formula: C('formula.sum'),
    terms: items.map(it => money(it.name, it.price, 'fact', { source: `purchases.${it.id}.price` })),
  };
  if (key === 'ind.short') {
    const b = shortfall(s, Engine.simulate(s, { sched: ind.sched }), Engine.simulate(s, {}), mk, C('label.ind.short'));
    return b.value ? { ...b, notes: [...(b.notes || []), C('note.sameAsA')] } : b;
  }
  if (key === 'ind.available') return ind.short > 0
    ? { label: C('label.ind.available'), value: ind.available, unit: 'CAD', formula: C('formula.availableShort'),
      terms: [money(C('label.ind.total'), ind.total, 'calc', { ref: mk('ind.total') }), money(C('label.ind.short'), ind.short, 'calc', { ref: mk('ind.short') })] }
    : { label: C('label.ind.available'), value: ind.available, unit: 'CAD', formula: C('formula.availableOk', { month: ML(ind.deadline) }),
      terms: [money(C('label.sc.potStart'), Engine.potStart(p), 'calc', { ref: mk('sc.potStart') }), money(C('label.sc.fund'), Math.max(0, Engine.allocation(s).remainder), 'calc', { ref: mk('sc.fund') })] };

  const m = /^sc\.([A-D])\.(.+)$/.exec(key);
  const x = m && sc.list.find(v => v.id === m[1]);
  if (!x) return null;
  const what = m[2];
  if (what === 'short') {
    const none = Engine.simulate(s, { prices: x.prices, efCut: x.efCut, sched: {} });
    return shortfall(s, x, none, mk, C('label.sc.short', { id: x.id }));
  }
  if (what === 'paused' && x.efCut) {
    const less = Math.min(x.efCut.amount, p.alloc.ef);
    return { label: C('label.sc.paused', { id: x.id }), value: x.paused, unit: 'CAD', formula: C('formula.paused'),
      terms: [money(C('term.lessPerMonth'), less, 'rule'), { label: C('term.cutMonths'), value: x.efCut.months, unit: 'months', kind: 'rule' }],
      notes: x.paused !== less * x.efCut.months ? [C('note.pausedCapped')] : [] };
  }
  if (what === 'fundFirst' && x.efCut) {
    const less = Math.min(x.efCut.amount, p.alloc.ef), rest = Math.max(0, Engine.allocation(s).remainder);
    return { label: C('label.sc.fundFirst', { n: x.efCut.months }), value: rest + less, unit: 'CAD', formula: C('formula.fundFirst'),
      terms: [money(C('label.sc.fund'), rest, 'calc', { ref: mk('sc.fund') }), money(C('term.lessPerMonth'), less, 'rule')] };
  }
  const im = /^item\.([A-Za-z0-9_-]+)\.price$/.exec(what);
  const it = im && x.items.find(i => i.id === im[1]);
  if (it) return it.reduced
    ? { label: C('label.sc.item', { name: it.name }), value: it.price, unit: 'CAD', formula: C('formula.cheaper'),
      terms: [money(C('term.cheaper', { note: it.cheaperNote || '' }), it.price, 'fact', { source: `purchases.${it.id}.cheaper.price` }), money(C('term.original'), it.basePrice, 'fact', { source: `purchases.${it.id}.price` })] }
    : { label: C('label.sc.item', { name: it.name }), value: it.price, unit: 'CAD', formula: C('formula.price'),
      terms: [money(it.name, it.price, 'fact', { source: `purchases.${it.id}.price` })] };
  return null;
}

/** Explain a calcRef against the current state (or a state with the card's assumptions applied). */
export function explainCalc(s: State, ref: string): CalcExplanation {
  const head = {
    ref, asOf: FINANCIAL_CONTEXT.asOf, engineVersion: ENGINE_VERSION,
    basis: { currency: FINANCIAL_CONTEXT.currency, amountUnit: FINANCIAL_CONTEXT.amountUnit, incomeBasis: FINANCIAL_CONTEXT.incomeBasis },
  };
  const empty = { label: '', value: null, unit: 'CAD' as CalcUnit, formula: '', terms: [], notes: [] };
  const parsed = parseCalcRef(ref);
  if (!parsed) return { ...head, ...empty, key: null, status: 'unknown', notes: [C('note.unknown')] };
  const { key, fp } = parsed;
  if (fingerprint(familyOf(key), s) !== fp) return { ...head, ...empty, key, status: 'stale', notes: [C('note.stale')] };
  const mk = refMaker(s);
  try {
    const family = familyOf(key);
    const body = family === 'cf' ? cashflowKey(key, s, mk) : family === 'ef' ? efKey(key, s, mk) : purchaseKey(key, s, mk);
    if (!body) return { ...head, ...empty, key, status: 'unknown', notes: [C('note.unknown')] };
    return { ...head, key, status: 'ok', ...body, notes: body.notes ?? [] };
  } catch (e) {
    if (e instanceof FinancialDataError) return { ...head, ...empty, key, status: 'needs_info', notes: [C('note.needsInfo', { fields: [...e.readiness.missingFields, ...e.readiness.invalidFields].join(', ') })] };
    throw e;
  }
}
