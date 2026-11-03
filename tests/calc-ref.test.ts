/* #19: every amount on the option cards and in the emergency fund carries a calcRef,
 * and explainCalc turns it back into the same value with its formula and inputs. */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { calcRef, parseCalcRef } from '../src/legacy/calc-ref';
import { explainCalc, type CalcExplanation } from '../src/legacy/calc-explain';
import type { State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';

function confirm(s: State, id: string) {
  const x = Engine.scenarios(s).list.find(v => v.id === id);
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  s.purchases.forEach(p => { const i = x.items.find(v => v.id === p.id); if (i) { p.status = 'planned'; p.plannedMonth = i.month; p.plannedPrice = i.price; } });
  return s;
}
function recordBought(s: State, id: string, amount: number) {
  const p = s.purchases.find(x => x.id === id);
  p.bought = true; p.status = 'bought';
  s.profile.accounts.checking -= amount;
  return s;
}

/** [displayed value, ref] for every amount the cards show */
function shownAmounts(s: State): [string, number | string | null, string][] {
  const out: [string, number | string | null, string][] = [];
  const e = Engine.currentEf(s);
  for (const k of ['target', 'current', 'gap', 'monthly', 'necessary'] as const) out.push([`ef.${k}`, e[k], e.refs[k]]);
  out.push(['ef.doneMonth', e.doneMonth, e.refs.doneMonth]);
  const a = Engine.allocation(s);
  out.push(['free', a.free, a.refs.free], ['remainder', a.remainder, a.refs.remainder]);
  // NUM-01 (#20): the profile card and the right panel
  const cf = Engine.cashflow(s.profile);
  out.push(['cf.spend', cf.spend, calcRef('cf.spend', s)], ['cf.accounts', Object.values(s.profile.accounts).reduce((t, v) => t + v, 0), calcRef('cf.accounts', s)]);
  // figures the user gave
  out.push(['fact checking', s.profile.accounts.checking, calcRef('fact.profile.accounts.checking', s)], ['fact edu saving', s.profile.alloc.edu, calcRef('fact.profile.alloc.edu', s)],
    ['fact first income', s.profile.income[0].amount, calcRef('fact.profile.income.0.amount', s)], ['fact laptop price', s.purchases[0].price, calcRef(`fact.purchases.${s.purchases[0].id}.price`, s)]);
  const sc = Engine.scenarios(s);
  if (!sc) return out;
  out.push(['fund', Math.max(0, a.remainder), sc.refs.fund], ['potStart', Engine.potStart(s.profile), sc.refs.potStart]);
  for (const x of sc.list) {
    out.push([`${x.id}.short`, x.short, x.refs.short]);
    out.push([`${x.id}.efDone`, x.efTargetMonth, x.refs.efDone]);
    if (x.efCut) {
      out.push([`${x.id}.paused`, x.paused, x.refs.paused]);
      out.push([`${x.id}.fundFirst`, Math.max(0, a.remainder) + Math.min(x.efCut.amount, s.profile.alloc.ef), x.refs.fundFirst]);
      out.push([`${x.id}.cut`, x.efCut.amount, x.refs.cut]);
    }
    for (const i of x.items) out.push([`${x.id}.${i.id}`, i.price, x.refs.items[i.id]]);
    for (const i of x.items.filter(v => v.reduced)) out.push([`${x.id}.${i.id}.saving`, i.basePrice - i.price, x.refs.savings[i.id]]);
  }
  const ind = sc.individual;
  out.push(['ind.total', ind.total, ind.refs.total], ['ind.available', ind.available, ind.refs.available], ['ind.short', ind.short, ind.refs.short]);
  out.push(['ind.monthly', sc.totals.monthly, ind.refs.monthly]);
  return out;
}

const states: [string, () => State][] = [
  ['demo fixture', () => confirmedFamily()],
  ['D confirmed', () => confirm(confirmedFamily(), 'D')],
  ['D confirmed, laptop bought for $1,800', () => recordBought(confirm(confirmedFamily(), 'D'), 'laptop', 1800)],
  ['robot fee $800/month', () => { const s = confirmedFamily(); s.purchases.find(p => p.id === 'robot').monthly = 800; return s; }],
  ['user-set essentials and months', () => { const s = confirmedFamily(); s.profile.ef.necessary = 3000; s.profile.ef.months = 4; return s; }],
];

// Follow every ref inside an explanation too: each term with a ref must explain to the same value
function walk(s: State, ref: string, seen = new Set<string>()): CalcExplanation[] {
  if (seen.has(ref)) return [];
  seen.add(ref);
  const x = explainCalc(s, ref);
  const out = [x];
  for (const t of x.terms) if (t.ref) {
    const sub = walk(s, t.ref, seen);
    if (sub.length) expect(sub[0].value, `${t.label} in ${ref}`).toBe(t.value);
    out.push(...sub);
  }
  return out;
}

describe('calcRef on displayed amounts', () => {
  for (const [name, make] of states) {
    it(`${name}: every amount has a ref that explains to the same value`, () => {
      const s = make();
      for (const [what, value, ref] of shownAmounts(s)) {
        expect(parseCalcRef(ref), what).not.toBeNull();
        const x = explainCalc(s, ref);
        expect(x.status, `${what} ${ref}`).toBe('ok');
        expect(x.value, what).toBe(value);
        expect(x.formula.length, what).toBeGreaterThan(0);
        for (const sub of walk(s, ref)) expect(sub.status, sub.ref).toBe('ok');
      }
    });

    it(`${name}: a shortfall breaks down as purchases + fees − money available`, () => {
      const s = make(), sc = Engine.scenarios(s);
      for (const ref of [...sc.list.map(x => x.refs.short), sc.individual.refs.short]) {
        const x = explainCalc(s, ref);
        if (!x.value) continue;
        const available = x.terms.find(t => t.label.startsWith('Money available'));
        const spent = x.terms.filter(t => t !== available).reduce((a, t) => a + (t.value as number), 0);
        expect(spent - (available.value as number), ref).toBe(x.value);
      }
    });
  }
});

describe('fixture explanations', () => {
  it('emergency fund target: essentials × 3 months, rounded to $100 = $11,100', () => {
    const s = confirmedFamily(), x = explainCalc(s, Engine.currentEf(s).refs.target);
    expect(x).toMatchObject({ status: 'ok', value: 11100, unit: 'CAD' });
    const [nec, months] = x.terms;
    expect(months.value).toBe(3);
    expect(Math.round(((nec.value as number) * 3) / 100) * 100).toBe(11100);
    expect(explainCalc(s, months.ref).terms.map(t => t.kind)).toEqual(['setting']);
  });
  it('option A is $600 short and the purchase list says the same', () => {
    const s = confirmedFamily(), sc = Engine.scenarios(s);
    const a = explainCalc(s, sc.list.find(x => x.id === 'A').refs.short), ind = explainCalc(s, sc.individual.refs.short);
    expect(a.value).toBe(600);
    expect(ind.value).toBe(600);
    expect(a.terms.filter(t => t.kind === 'fact').map(t => t.source).sort()).toEqual(['purchases.laptop.price', 'purchases.robot.price', 'purchases.trip.price']);
  });
  it('inputs point back to where they live in the state', () => {
    const s = confirmedFamily(), x = explainCalc(s, calcRef('cf.income', s));
    expect(x.terms.length).toBe(s.profile.income.length);
    x.terms.forEach((t, i) => expect(t).toMatchObject({ kind: 'fact', source: `profile.income.${i}.amount`, value: s.profile.income[i].amount }));
    expect(x.basis).toMatchObject({ currency: 'CAD', incomeBasis: 'net_monthly' });
  });
});

describe('stale, unknown and incomplete refs', () => {
  it('the same inputs give the same refs', () => {
    expect(shownAmounts(confirmedFamily()).map(x => x[2])).toEqual(shownAmounts(confirmedFamily()).map(x => x[2]));
  });
  it('a ref goes stale when one of its inputs changes', () => {
    const s = confirmedFamily(), ref = Engine.scenarios(s).list.find(x => x.id === 'A').refs.short;
    s.purchases.find(p => p.id === 'laptop').price = 1500;
    expect(explainCalc(s, ref)).toMatchObject({ status: 'stale', value: null });
  });
  it('bookkeeping that the calculation doesn’t read leaves it fresh', () => {
    const s = confirmedFamily(), ref = Engine.scenarios(s).list.find(x => x.id === 'A').refs.short;
    s.purchases.find(p => p.id === 'laptop').plannedMonth = '2027-01';
    s.threads = { ...s.threads };
    expect(explainCalc(s, ref).status).toBe('ok');
  });
  it('confirming a plan stales emergency-fund refs (they follow the plan) but not option refs', () => {
    const s = confirmedFamily(), efRef = Engine.currentEf(s).refs.doneMonth, aRef = Engine.scenarios(s).list.find(x => x.id === 'A').refs.short;
    const D = Engine.scenarios(s).list.find(x => x.id === 'D');
    s.plan = { scenario: D.id, name: D.name, mode: D.mode, prices: D.prices, efCut: D.efCut, sched: D.sched, confirmedAt: '2026-10-27T10:00:00Z' };
    expect(explainCalc(s, efRef).status).toBe('stale');
    expect(explainCalc(s, aRef).status).toBe('ok');
    expect(explainCalc(s, Engine.currentEf(s).refs.doneMonth)).toMatchObject({ status: 'ok', value: '2027-10' });
  });
  it('malformed or unknown refs are reported, not guessed', () => {
    const s = confirmedFamily();
    expect(explainCalc(s, 'not a ref').status).toBe('unknown');
    expect(explainCalc(s, calcRef('ef.nothing', s)).status).toBe('unknown');
    expect(explainCalc(s, calcRef('sc.Z.short', s)).status).toBe('unknown');
  });
  it('missing data gives needs_info with the missing field', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'laptop').price = null;
    const x = explainCalc(s, calcRef('ind.short', s));
    expect(x.status).toBe('needs_info');
    expect(x.notes.join(' ')).toContain('purchases.laptop.price');
  });
});
