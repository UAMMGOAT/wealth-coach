/* Monetra — calculation engine
 * Every number is calculated here; the coach only explains (as in Networthy: tools own the numbers, AI explains them).
 * Projections leave out interest, investment returns and inflation.
 */
'use strict';

import { extraFunding, goalBalance } from './assets';

import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import type { Assumptions, Profile, ScheduleOptions, SimOptions, State } from './types';
import { inspectCashflow, inspectProfile, inspectFinancialData, requireReady, PLAN_HORIZON_MONTHS } from './data-contract';
import { refMaker } from './calc-ref';
import { ruleExcluding, ruleKeys } from './memory';
import { coachOf } from './coach-profile';

/** How amounts and other text go into the engine's sentences (option cons, cut text): plain text for the model and
 * the coach, or HTML for the cards, where an amount opens its explanation (calc-ui.ts, NUM-01) */
export interface TextFormat {
  /** an amount; ref is the calcRef behind it, if there is one */
  amt(value: number, ref?: string | null): string;
  /** anything else that goes into the sentence: names, notes, month labels */
  text(s: string): string;
}

export const Engine = (() => {
  const H = PLAN_HORIZON_MONTHS;   // simulate 36 months, chart the first 18; data-contract marks a wanted month outside this range invalid
  const M = (n: number, o?: { sign?: boolean }) => U.money(n, o);
  const PLAIN: TextFormat = { amt: v => M(v), text: s => s };

  /* ---------- Cash flow ---------- */
  const debtPay = (p, m) => U.sum(p.debts.filter(d => m < d.months), d => d.monthly);
  const debtEnded = (p, m) => U.sum(p.debts.filter(d => m >= d.months), d => d.monthly);

  function cashflow(p: Profile) {
    requireReady(inspectCashflow(p));
    const income = U.sum(p.income, x => x.amount);
    const fixed = U.sum(p.fixed, x => x.amount);
    const daily = U.sum(p.daily, x => x.amount);
    const debt = debtPay(p, 0);
    const essential = U.sum(p.daily.filter(x => x.essential), x => x.amount);
    return { income, fixed, daily, debt, essential, spend: fixed + daily + debt, free: income - fixed - daily - debt, necessaryCalc: fixed + debt + essential };
  }

  function efContribution(p, m) {
    return p.alloc.ef + (p.ef.afterDebt ? debtEnded(p, m) : 0);
  }

  /* ---------- Personalized emergency fund ---------- */
  function ef(p: Profile) {
    requireReady(inspectProfile(p));
    const cf = cashflow(p);
    const st = DATA.STABILITY[p.ef.stability] || DATA.STABILITY.stable;
    const fa = DATA.FAMILY[p.ef.family] || DATA.FAMILY.self;
    const recommended = st.base + fa.add;
    const months = p.ef.months ?? recommended;
    const necessary = p.ef.necessary ?? cf.necessaryCalc;
    const target = Math.round((necessary * months) / 100) * 100;
    const current = goalBalance(p, 'ef');
    const gap = Math.max(0, target - current);
    let doneIdx = gap === 0 ? -1 : null;
    for (let m = 0, bal = current; m < 120 && doneIdx == null; m++) {
      bal += efContribution(p, m);
      if (bal >= target) doneIdx = m;
    }
    const reasons = [st.why, fa.why];
    if (p.ef.months != null && p.ef.months !== recommended) reasons.push($t('engine.ef.chosen', { months, recommended }));
    if (p.ef.necessary != null && p.ef.necessary !== cf.necessaryCalc) reasons.push($t('engine.ef.necessary', { amt: M(necessary), calc: M(cf.necessaryCalc) }));
    return {
      necessary, necessaryCalc: cf.necessaryCalc, recommended, months, target, current, gap,
      monthly: p.alloc.ef, doneIdx,
      doneMonth: doneIdx == null ? null : doneIdx < 0 ? 'done' : U.addMonths(DATA.START, doneIdx),
      pct: target ? Math.min(1, current / target) : 1,
      cover: necessary ? current / necessary : 0,
      reasons,
    };
  }
  const doneText = d => (d === 'done' ? $t('engine.done.reached') : d ? $t('engine.done.by', { month: U.monthLabel(d) }) : $t('engine.done.never'));

  /* ---------- Monthly allocation ---------- */
  function allocation(s: State) {
    requireReady(inspectProfile(s.profile));
    const p = s.profile, cf = cashflow(p);
    const committed = p.alloc.ef + p.alloc.edu + p.alloc.retire;
    const remainder = cf.free - committed;
    const mk = refMaker(s);
    return {
      free: cf.free, committed, remainder, over: remainder < 0,
      refs: { free: mk('cf.free'), remainder: mk('alloc.remainder') },
      items: [
        { key: 'ef', label: $t('engine.names.ef'), amount: p.alloc.ef, color: 'var(--s1)' },
        { key: 'edu', label: $t('engine.names.edu'), amount: p.alloc.edu, color: 'var(--s2)' },
        { key: 'retire', label: $t('engine.names.retire'), amount: p.alloc.retire, color: 'var(--s3)' },
        { key: 'fund', label: s.plan ? $t('engine.names.fund') : $t('engine.names.rest'), amount: Math.max(0, remainder), color: s.plan ? 'var(--s4)' : null },
      ],
    };
  }

  /* ---------- Purchases: simulation and scheduling ---------- */
  const active = s => s.purchases.filter(x => x.status === 'intent' || x.status === 'planned');
  function ordered(s: State) {
    const idx = id => { const k = s.priority.indexOf(id); return k < 0 ? 99 : k; };
    return active(s).slice().sort((a, b) => idx(a.id) - idx(b.id));
  }
  const wantIdx = it => U.monthDiff(DATA.START, it.wantBy);
  const earliest = it => (it.flexible ? 0 : Math.max(0, wantIdx(it)));
  // Chequing above the buffer; negative when below it, and later surplus has to refill it first
  const potStart = p => { requireReady(inspectProfile(p)); return p.accounts.checking - p.bufferMin + extraFunding(p).fund; };

  // Month by month: the purchase fund (available chequing + unallocated surplus) and the emergency fund balance. The emergency fund is never used for purchases automatically
  function simulate(s: State, o: SimOptions = {}) {
    requireReady(inspectFinancialData(s));
    const p = s.profile, cf = cashflow(p), target = ef(p).target;
    const items = ordered(s);
    const sched = o.sched || {}, prices = o.prices || {};
    let pot = potStart(p), efBal = goalBalance(p, 'ef');
    let subs = 0, paused = 0;
    let efTargetIdx = efBal >= target ? -1 : null;
    let minPot = pot, efMin = efBal;
    const series = [];
    for (let m = 0; m < H; m++) {
      const free = cf.income - cf.fixed - cf.daily - debtPay(p, m);
      let efC = efContribution(p, m);
      if (o.efCut && m < o.efCut.months) { const c = Math.min(efC, o.efCut.amount); efC -= c; paused += c; }
      if (efBal >= target) efC = 0;   // once full, stop adding; the money stays free for other uses
      pot += free - efC - p.alloc.edu - p.alloc.retire - subs;
      efBal += efC;
      if (efTargetIdx == null && efBal >= target) efTargetIdx = m;
      const events = [];
      for (const it of items) {
        if (sched[it.id] !== m) continue;
        const price = prices[it.id] ?? it.price;
        pot -= price;
        subs += it.monthly || 0;
        events.push({ id: it.id, icon: it.icon, name: it.name, price });
      }
      minPot = Math.min(minPot, pot);
      efMin = Math.min(efMin, efBal);
      series.push({ m, month: U.addMonths(DATA.START, m), pot, ef: efBal, events });
    }
    return { series, minPot, efMin, paused, efTargetIdx, subs, target };
  }

  // Buffer rule (used for A's shortfall, B/C/D scheduling, the purchase list and plan checks):
  // purchases may only use chequing above the buffer. Compare "with purchases" and "without" month by month:
  // with purchases, the fund can't go below 0; if it is below 0 even without them (buffer not refilled yet, e.g. just after a purchase or with a negative surplus),
  // the purchase can't push it lower. Returns the largest shortfall and the first month it appears.
  // none: the simulation with the same settings and no purchases
  function bufferGap(run: ReturnType<typeof simulate>, none: ReturnType<typeof simulate>) {
    let short = 0, at = null;
    run.series.forEach((v, m) => {
      const gap = Math.min(0, none.series[m].pot) - v.pot;
      if (gap > 0.5 && at == null) at = v.month;
      short = Math.max(short, gap);
    });
    return { short: Math.round(short), shortMonth: at };
  }

  // Scheduling. ontime: buy everything in its wanted month and report any shortfall (no delay, emergency fund untouched);
  // queue: by priority, find each item's earliest month with no shortfall under the buffer rule (higher-priority items are already placed and never pushed out)
  function schedule(s: State, o: ScheduleOptions = {}) {
    const items = ordered(s);
    const sched = {}, none = simulate(s, { ...o, sched: {} });
    if (o.mode === 'ontime') items.forEach(it => { sched[it.id] = Math.max(0, wantIdx(it)); });
    else {
      for (const it of items) {
        sched[it.id] = null;
        for (let m = earliest(it); m < H; m++) {
          const next = { ...o, sched: { ...sched, [it.id]: m } };
          if (!bufferGap(simulate(s, next), none).short) { sched[it.id] = m; break; }
        }
      }
    }
    const r = simulate(s, { ...o, sched });
    const { short, shortMonth } = bufferGap(r, none);
    const prices = o.prices || {};
    const out = items.map(it => {
      const m = sched[it.id];
      const price = prices[it.id] ?? it.price;
      return {
        id: it.id, icon: it.icon, name: it.name, price, basePrice: it.price, monthly: it.monthly || 0, monthlyNote: it.monthlyNote,
        flexible: it.flexible, wantBy: it.wantBy, m, month: m == null ? null : U.addMonths(DATA.START, m),
        late: m == null ? 99 : it.flexible ? 0 : Math.max(0, m - Math.max(0, wantIdx(it))),
        reduced: price < it.price, cheaperNote: it.cheaper?.note,
      };
    });
    return { ...r, sched, prices, efCut: o.efCut || null, mode: o.mode || 'queue', items: out, short, shortMonth };
  }

  /* ---------- Plan comparison (cached) ---------- */
  // Assumptions for the comparison (priorities the user gave when asked): a shallow copy with priority and urgency swapped, so the real state is untouched. Saved only when the plan is confirmed
  function withAssumptions(s: State, a?: Assumptions | null): State {
    if (!a) return s;
    return { ...s, priority: a.priority ?? s.priority, urgency: a.urgency !== undefined ? a.urgency : s.urgency };
  }
  let memo = { key: null, val: null };
  function scenarios(s: State) {
    requireReady(inspectFinancialData(s));
    const key = JSON.stringify([s.profile, s.purchases, s.priority, s.urgency, s.dataVersion, ruleKeys(s), coachOf(s).tradeoff]);   // same inputs as the calcRef 'sc' fingerprint
    if (memo.key === key) return memo.val;
    memo = { key, val: buildScenarios(s) };
    return memo.val;
  }
  function buildScenarios(s) {
    const items = ordered(s);
    if (!items.length) return null;
    const p = s.profile;
    const cheaper = {};
    items.forEach(it => { if (it.cheaper && it.cheaper.price < it.price) cheaper[it.id] = it.cheaper.price; });
    const base = simulate(s, {});
    const SC = $t('engine.sc');
    // A: same budget, everything on time (shows any shortfall and then can't be chosen); B: same budget, buy once saved; C: cheaper version; D: save a little less into the emergency fund for a while
    const A = schedule(s, { mode: 'ontime' }), B = schedule(s, { mode: 'queue' });
    const raw = [['A', SC.A.name, SC.A.sub, A]];
    if (A.short > 0) raw.push(['B', SC.B.name, SC.B.sub, B]);
    if (Object.keys(cheaper).length) raw.push(['C', SC.C.name, SC.C.sub, schedule(s, { mode: 'queue', prices: cheaper })]);
    const bOnTime = B.items.every(x => x.late === 0);
    if (!bOnTime && p.alloc.ef > 0) {
      // How much less to save each month (multiples of 50) and for how long (at most 6 months) to keep everything on time: smallest total first, then the smallest monthly cut
      const amounts = [];
      for (let a = 50; a < p.alloc.ef; a += 50) amounts.push(a);
      amounts.push(p.alloc.ef);
      let best = null;
      for (const amount of amounts) {
        for (let months = 1; months <= 6; months++) {
          const r = schedule(s, { mode: 'queue', efCut: { amount, months } });
          if (r.items.every(x => x.late === 0)) {
            const cost = amount * months;
            if (!best || cost < best.cost) best = { r, cost };
            break;
          }
        }
      }
      if (best) raw.push(['D', SC.D.name, U.cap(cutText(best.r.efCut, p)), best.r]);
    }
    const e = ef(p);
    const mk = refMaker(s);
    // MEM-01: an option that breaks a rule the user confirmed stays on the card, marked, and is never recommended
    const list = raw.map(([id, name, sub, r]) => {
      const x = withRefs(decorate(id, name, sub, r, base, e, p), mk), rule = ruleExcluding(s, id);
      return { ...x, excludedBy: rule ? { key: rule.key, id: rule.id, thread: rule.source.thread, confirmedAt: rule.confirmedAt } : null };
    });
    return { list, rec: recommend(list, s), individual: individual(s, base), totals: totals(items), base, ef: e, refs: { fund: mk('sc.fund'), potStart: mk('sc.potStart') } };
  }
  // calcRef for every amount on an option card (#19); explainCalc in calc-explain.ts reads them back
  function withRefs(x, mk) {
    const k = `sc.${x.id}`;
    return {
      ...x,
      refs: {
        short: mk(`${k}.short`),
        paused: x.efCut ? mk(`${k}.paused`) : null,
        fundFirst: x.efCut ? mk(`${k}.fundFirst`) : null,
        cut: x.efCut ? mk(`${k}.cut`) : null,
        efDone: mk(`${k}.efDone`),
        items: Object.fromEntries(x.items.map(i => [i.id, mk(`${k}.item.${i.id}.price`)])),
        savings: Object.fromEntries(x.items.filter(i => i.reduced).map(i => [i.id, mk(`${k}.item.${i.id}.saving`)])),
      },
    };
  }

  // Starts lowercase since it is often used mid-sentence; use U.cap when it stands alone
  const cutText = (cut, p, f: TextFormat = PLAIN, ref: string | null = null) =>
    $t(cut.amount >= p.alloc.ef ? 'engine.cut.pause' : 'engine.cut.less', { amt: f.amt(cut.amount, ref), months: cut.months });

  // An option's downsides as sentences. With the default format they are the plain text the model reads (x.cons);
  // the cards pass a format that turns each amount into a link to its explanation, using x.refs.
  function consOf(x, p, f: TextFormat = PLAIN) {
    const refs = x.refs || {}, cons = [];
    if (x.short > 0) cons.push($t('engine.cons.short', { amt: f.amt(x.short, refs.short), month: f.text(U.monthLabel(x.shortMonth)) }));
    if (x.paused > 0) cons.push($t('engine.cons.paused', { cut: U.cap(cutText(x.efCut, p, f, refs.cut)), total: f.amt(x.paused, refs.paused) }));
    if (x.efDelay > 0) cons.push($t('engine.cons.efDelay', { n: x.efDelay }));
    x.late.forEach(i => cons.push($t('engine.cons.late', { name: f.text(i.name), month: f.text(U.monthLabel(i.month)) })));
    x.never.forEach(i => cons.push($t('engine.cons.never', { name: f.text(i.name) })));
    x.reduced.forEach(i => cons.push($t('engine.cons.reduced', { name: f.text(i.name), note: f.text(i.cheaperNote || ''), save: f.amt(i.basePrice - i.price, refs.savings?.[i.id]) })));
    return cons;
  }

  function decorate(id, name, sub, r, base, e, p) {
    const late = r.items.filter(x => !x.flexible && x.late > 0 && x.m != null);
    const never = r.items.filter(x => x.m == null);
    const reduced = r.items.filter(x => x.reduced);
    const baseIdx = base.efTargetIdx ?? H, idx = r.efTargetIdx ?? H;
    const efDelay = baseIdx < 0 ? 0 : Math.max(0, idx - baseIdx);
    const cons = consOf({ ...r, late, never, reduced, efDelay }, p), pros = [];
    // Doable only if nothing is short AND every purchase gets a month: an unscheduled purchase costs nothing in the
    // simulation, so a plan that buys nothing would otherwise look "feasible" (#92)
    const feasible = !(r.short > 0) && !never.length;
    const onTime = feasible && !late.length && !never.length;
    if (onTime) pros.push($t('engine.pros.onTime'));
    if (!r.paused) pros.push($t('engine.pros.efSafe'));
    if (!reduced.length) pros.push($t('engine.pros.original'));
    pros.push($t('engine.pros.edu'));
    const risk = !feasible ? 'infeasible' : (r.paused || late.length || never.length || reduced.length ? 'tradeoff' : 'low');
    return {
      ...r, id, name, sub, cons, pros, onTime, feasible, late, never, reduced, efDelay, risk,
      efTargetMonth: r.efTargetIdx == null ? null : r.efTargetIdx < 0 ? 'done' : U.addMonths(DATA.START, r.efTargetIdx),
    };
  }

  // COACH-01: what the user usually prefers when money is short decides between waiting and a cheaper version.
  // The numbers are the same for everyone; only the order changes. `instead` is what the coach would have suggested
  // without the preference, so the explanation can say why this user's recommendation differs.
  function recommend(list, s) {
    const base = leastCost(list, s), pref = coachOf(s).tradeoff;
    // nothing doable: a preference can't make an option work (#92)
    if (base.id == null) return base;
    const by = doable(list);
    const B = by('B'), C = by('C'), D = by('D');
    // everything fits, or the user said this time everything can wait: no trade-off to choose
    if (base.id === 'A' || base.settled) return base;
    if (pref === 'postpone' && B) return { id: 'B', why: $t('engine.rec.prefPostpone'), alt: C && C.onTime ? 'C' : D ? 'D' : null, byPreference: pref, instead: base.id !== 'B' ? base.id : null };
    if (pref === 'cheaper' && C && C.onTime) return { id: 'C', why: $t('engine.rec.prefCheaper'), alt: D ? 'D' : B ? 'B' : null, byPreference: pref, instead: base.id !== 'C' ? base.id : null };
    return base;
  }
  // An option that can be picked: doable (#92) and not left out by one of the user's rules (#39); null otherwise
  function doable(list) {
    return id => { const x = list.find(v => v.id === id); return x && x.feasible && !x.excludedBy ? x : null; };
  }
  // The recommendation by least cost alone (the coach's default)
  function leastCost(list, s) {
    const by = doable(list);
    const A = by('A'), B = by('B'), C = by('C'), D = by('D');
    // Only doable options can be recommended; when none is, say so instead of falling back to one that can't work (#92)
    if (!A && !B && !C && !D) return { id: null, why: $t(list.some(x => x.feasible && x.excludedBy) ? 'engine.rec.noneRule' : 'engine.rec.none'), alt: null };
    if (A) return { id: 'A', why: $t('engine.rec.A') };
    if (B && B.onTime) return { id: 'B', why: $t('engine.rec.B'), settled: true };
    if (B && s.urgency === 'wait') return { id: 'B', why: $t('engine.rec.wait'), alt: C && C.onTime ? 'C' : null, settled: true };
    // Lowest cost first: filling the emergency fund a month or two later is easier to accept than a cheaper version
    if (D && D.efDelay <= 2) return { id: 'D', why: $t('engine.rec.D', { cut: cutText(D.efCut, s.profile), delay: D.efDelay }), alt: C && C.onTime ? 'C' : B ? 'B' : null };
    if (C && C.onTime) return { id: 'C', why: $t('engine.rec.C'), alt: D ? 'D' : B ? 'B' : null };
    if (D) return { id: 'D', why: $t('engine.rec.D2', { cut: cutText(D.efCut, s.profile) }), alt: B ? 'B' : null };
    if (B) return { id: 'B', why: $t('engine.rec.fallback'), alt: C ? 'C' : null };
    return { id: 'C', why: $t('engine.rec.Clate'), alt: null };
  }

  // "Can I afford it?" asked three times separately vs all together
  function individual(s, base) {
    const items = ordered(s);
    // Each purchase is checked in the month the user wants it (not month 0), the same way option A schedules it
    const at = it => Math.min(H - 1, Math.max(0, wantIdx(it)));
    // One item alone: the same buffer rule, including ongoing monthly costs
    const each = items.map(it => ({ id: it.id, icon: it.icon, name: it.name, ok: !bufferGap(simulate(s, { sched: { [it.id]: at(it) } }), base).short }));
    // All together: everything in its wanted month in one simulation, under the same rule as plan A (with monthly costs), so the shortfall matches A
    const sched = Object.fromEntries(items.map(it => [it.id, at(it)]));
    const together = bufferGap(simulate(s, { sched }), base);
    const dl = Math.max(...items.map(at));
    const total = U.sum(items, it => it.price);
    // When short, report what is left for the one-off prices after monthly fees, so "available + short = total"
    const available = together.short > 0 ? total - together.short : base.series[dl].pot;
    const mk = refMaker(s);
    return {
      each, allOk: each.every(x => x.ok), deadline: U.addMonths(DATA.START, dl), available, total, short: together.short, shortMonth: together.shortMonth, sched,
      refs: { available: mk('ind.available'), total: mk('ind.total'), short: mk('ind.short'), monthly: mk('ind.monthly') },
    };
  }
  const totals = items => ({ oneOff: U.sum(items, x => x.price), monthly: U.sum(items, x => x.monthly || 0) });

  // Reschedule the confirmed plan against the latest profile
  function replan(s) {
    if (!s.plan) return null;
    return schedule(s, { mode: s.plan.mode, prices: s.plan.prices, efCut: s.plan.efCut });
  }

  // A confirmed allocation change affects the displayed timeline, not the baseline settings.
  function currentEf(s: State) {
    const baseline = ef(s.profile), plan = replan(s);
    const mk = refMaker(s);
    const refs = {
      target: mk('ef.target'), current: mk('ef.current'), gap: mk('ef.gap'),
      monthly: mk('ef.monthly'), necessary: mk('ef.necessary'), doneMonth: mk('ef.doneMonth'),
    };
    if (!plan) return { ...baseline, adjustment: null, refs };
    // The plan simulation only covers H months; Engine.ef looks 120 months ahead.
    // If the target isn't reached within H, keep saving the regular amount from the last simulated balance.
    let doneIdx = plan.efTargetIdx;
    if (doneIdx == null) {
      const p = s.profile, last = plan.series[plan.series.length - 1];
      for (let m = H, bal = last ? last.ef : goalBalance(p, 'ef'); m < 120 && doneIdx == null; m++) {
        bal += efContribution(p, m);
        if (bal >= baseline.target) doneIdx = m;
      }
    }
    return { ...baseline, doneIdx, adjustment: plan.efCut, refs,
      doneMonth: doneIdx == null ? null : doneIdx < 0 ? 'done' : U.addMonths(DATA.START, doneIdx) };
  }

  /* ---------- Whole-plan check: rerun after any change ---------- */
  function checks(s) {
    const p = s.profile, a = allocation(s), e = currentEf(s);
    const out = [];
    if (a.over) out.push({ lv: 'risk', text: $t('engine.chk.over', { amt: M(-a.remainder) }), kind: 'overview' });
    else out.push({ lv: 'ok', text: $t('engine.chk.fits', { amt: M(a.remainder), plan: !!s.plan }) });
    if (e.cover < 1) out.push({ lv: 'risk', text: $t('engine.chk.efLow', { n: e.cover.toFixed(1) }), kind: 'emergency' });
    else if (e.gap > 0) out.push({ lv: 'info', text: $t('engine.chk.efGap', { gap: M(e.gap), done: doneText(e.doneMonth) }), kind: 'emergency' });
    else out.push({ lv: 'ok', text: $t('engine.chk.efOk'), kind: 'emergency' });
    const act = ordered(s);
    if (act.length) {
      if (!s.plan) out.push({ lv: 'warn', text: $t('engine.chk.noPlan', { n: act.length, total: M(U.sum(act, x => x.price)) }), kind: 'purchase' });
      else {
        const re = replan(s);
        const rule = ruleExcluding(s, s.plan.scenario);
        if (rule) out.push({ lv: 'warn', text: $t('plan.why.rule', { rule: $t(`memory.rule.${rule.key}`) }), kind: 'purchase' });
        const moved = re.items.filter(x => s.plan.sched[x.id] !== undefined && x.m !== s.plan.sched[x.id]);
        const added = re.items.filter(x => s.plan.sched[x.id] === undefined);
        const how = x => $t(x.m == null ? 'engine.chk.cant' : x.m > s.plan.sched[x.id] ? 'engine.chk.later' : 'engine.chk.earlier', { name: x.name, month: U.monthLabel(x.month) });
        // With the latest data the confirmed plan would dip into the buffer (say, more was spent than planned), so it is no longer "on track"
        if (re.short > 0) out.push({ lv: 'risk', text: $t('engine.chk.belowBuffer', { id: s.plan.scenario, amt: M(re.short), month: U.monthLabel(re.shortMonth) }), kind: 'purchase' });
        if (moved.length) out.push({ lv: 'warn', text: $t('engine.chk.moved', { list: moved.map(how).join($t('fmt.semi')) }), kind: 'purchase' });
        else if (!re.short && !rule) out.push({ lv: 'ok', text: $t('engine.chk.onTrack', { id: s.plan.scenario }), kind: 'purchase' });
        if (added.length) out.push({ lv: 'warn', text: $t('engine.chk.added', { names: U.list(added.map(x => x.name)) }), kind: 'purchase' });
      }
    }
    // no children (the starting-out sample, SEG-02): there is no education fund to check
    if (p.kidAge != null) out.push(p.alloc.edu > 0
      ? { lv: 'ok', text: $t('engine.chk.edu', { amt: M(p.alloc.edu) }), kind: 'cat-edu' }
      : { lv: 'warn', text: $t('engine.chk.eduPaused'), kind: 'cat-edu' });
    p.debts.filter(d => d.months > 0).forEach(d => out.push({ lv: 'info', text: $t('engine.chk.debt', { name: d.name, n: d.months, month: U.monthLabel(U.addMonths(DATA.START, d.months)), amt: M(d.monthly) }) }));
    const subs = U.sum(s.purchases.filter(x => x.status === 'planned'), x => x.monthly || 0);
    if (subs) out.push({ lv: 'info', text: $t('engine.chk.subs', { amt: M(subs) }) });
    return out;
  }

  /* ---------- Snapshots and diffs: explain how one change moves the whole plan ---------- */
  function snapshot(s) {
    const cf = cashflow(s.profile), e = currentEf(s), a = allocation(s);
    const sn = { free: cf.free, remainder: a.remainder, efTarget: e.target, efDone: e.doneMonth, over: a.over ? -a.remainder : 0, edu: s.profile.alloc.edu, retire: s.profile.alloc.retire, items: {} };
    if (s.plan) replan(s).items.forEach(x => { sn.items[x.id] = x.month; });
    return sn;
  }
  function diff(prev, now, s) {
    const L = [];
    if (prev.free !== now.free) L.push($t('engine.diff.free', { a: M(prev.free), b: M(now.free) }));
    if (prev.remainder !== now.remainder && now.remainder >= 0) L.push($t('engine.diff.remainder', { plan: !!s.plan, a: M(Math.max(0, prev.remainder)), b: M(now.remainder) }));
    if (prev.retire !== now.retire) L.push($t('engine.diff.retire', { a: M(prev.retire), b: M(now.retire) }));
    if (prev.edu !== now.edu) L.push($t('engine.diff.edu', { a: M(prev.edu), b: M(now.edu) }));
    if (prev.efTarget !== now.efTarget) L.push($t('engine.diff.efTarget', { a: M(prev.efTarget), b: M(now.efTarget) }));
    if (prev.efDone !== now.efDone) L.push($t('engine.diff.efDone', { a: doneText(prev.efDone), b: doneText(now.efDone) }));
    if (now.over > 0) L.push($t('engine.diff.over', { amt: M(now.over) }));
    for (const id of Object.keys(now.items)) {
      if (prev.items[id] === now.items[id]) continue;
      const it = s.purchases.find(x => x.id === id);
      if (!it) continue;
      L.push($t('engine.diff.item', { icon: it.icon, name: it.name, a: prev.items[id] ? U.monthLabel(prev.items[id]) : '—', b: now.items[id] ? U.monthLabel(now.items[id]) : $t('engine.diff.never') }));
    }
    return L;
  }
  // A path in the profile, such as 'income.0.amount' or 'alloc.ef'
  const getPath = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
  function setPath(o, path, v) {
    const keys = path.split('.');
    let x = o;
    for (let i = 0; i < keys.length - 1; i++) x = x[keys[i]];
    x[keys[keys.length - 1]] = v;
  }
  function applyChanges(s, changes) {
    for (const c of changes) {
      if (c.op === 'daily') { const d = s.profile.daily.find(x => x.id === c.id); if (d) d.amount = c.to; }
      else if (c.op === 'daily-add') { if (!s.profile.daily.find(x => x.id === c.id)) s.profile.daily.push({ id: c.id, name: c.name, amount: c.to }); }
      else if (c.op === 'alloc') s.profile.alloc[c.key] = c.to;
      else if (c.op === 'ef') s.profile.ef[c.key] = c.to;
      else if (c.op === 'path') setPath(s.profile, c.path, c.to);
      else if (c.op === 'purchase') { const it = s.purchases.find(x => x.id === c.id); if (it) it[c.key] = c.to; }
    }
  }
  // Apply changes to a copy (right-panel preview); real data is untouched
  function withChanges(s, changes) {
    const clone = JSON.parse(JSON.stringify(s));
    applyChanges(clone, changes);
    return clone;
  }
  // Preview how a set of changes affects the whole plan (on a copy; real data is untouched)
  function preview(s, changes) {
    const clone = withChanges(s, changes);
    return diff(snapshot(s), snapshot(clone), clone);
  }

  /* ---------- Monthly review ---------- */
  function review(s, budgets, alloc) {
    requireReady(inspectProfile(s.profile));
    const R = DATA.REVIEW;
    const rows = s.profile.daily.map(d => {
      const budget = budgets?.[d.id] ?? d.amount;
      const actual = R.actual[d.id] ?? budget;
      return { id: d.id, name: d.name, budget, actual, over: actual - budget, note: R.notes[d.id] || '' };
    });
    const top = rows.slice().sort((a, b) => b.over - a.over)[0];
    // Long-term goals: planned monthly saving against what the sample transactions really moved (skipped when the plan is 0)
    const plan = alloc || s.profile.alloc;
    const goals = ['ef', 'edu', 'retire'].filter(k => plan[k] > 0).map(k => {
      const actual = R.saved[k] ?? 0;
      return { key: k, name: $t(`engine.names.${k}`), planned: plan[k], actual, ok: actual >= plan[k] };
    });
    return { rows, top, totalBudget: U.sum(rows, r => r.budget), totalActual: U.sum(rows, r => r.actual), goals, goalsOk: goals.filter(g => g.ok).length };
  }

  /* ---------- Goals and strategy by purpose ---------- */
  function goals(s) {
    const p = s.profile, e = currentEf(s);
    const eduTarget = s.cats.edu.target ?? null;
    const retireAge = s.cats.retire.age ?? null;
    const list = [
      { id: 'ef', icon: '🛟', name: $t('engine.goal.ef'), saved: e.current, target: e.target, monthly: p.alloc.ef, color: 'var(--s1)', purpose: 'emergency', open: 'emergency',
        sub: $t('engine.goal.efSub', { amt: M(p.alloc.ef), done: doneText(e.doneMonth) }) },
      { id: 'edu', icon: '🎒', name: $t('engine.goal.edu'), saved: goalBalance(p, 'edu'), target: eduTarget, monthly: p.alloc.edu, color: 'var(--s2)', purpose: 'education', open: 'cat-edu',
        sub: $t('engine.goal.eduSub', { amt: M(p.alloc.edu), age: p.kidAge, target: !!eduTarget }) },
      { id: 'retire', icon: '🌅', name: $t('engine.goal.retire'), saved: goalBalance(p, 'retire'), target: null, monthly: p.alloc.retire, color: 'var(--s3)', purpose: 'retirement', open: 'cat-retire',
        sub: $t('engine.goal.retireSub', { amt: M(p.alloc.retire), age: retireAge }) },
    ];
    return p.kidAge == null ? list.filter(g => g.id !== 'edu') : list;
  }

  // Education: RESP + CESG (20% of contributions, up to $500 a year and $7,200 lifetime; assumes the full grant was received every past year)
  function eduPlan(s, target) {
    requireReady(inspectProfile(s.profile));
    const p = s.profile, years = Math.max(1, 18 - p.kidAge), months = years * 12;
    const grantLeft = Math.max(0, 7200 - 500 * p.kidAge);
    const grantFor = monthly => Math.min(grantLeft, Math.min(500, monthly * 12 * 0.2) * years);
    const proj = goalBalance(p, 'edu') + p.alloc.edu * months + grantFor(p.alloc.edu);
    let need = null;
    if (target) {
      let lo = 0, hi = 20000;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (goalBalance(p, 'edu') + mid * months + grantFor(mid) >= target) hi = mid; else lo = mid;
      }
      need = Math.ceil(hi / 10) * 10;
    }
    return { years, months, proj, need, grantPerYear: Math.min(500, p.alloc.edu * 12 * 0.2), grantLeft };
  }
  function retirePlan(s, age) {
    requireReady(inspectProfile(s.profile));
    const p = s.profile, years = Math.max(1, age - s.user.age);
    return { years, proj: goalBalance(p, 'retire') + p.alloc.retire * 12 * years };
  }
  function strategyRows(s) {
    const p = s.profile, rows = [];
    rows.push({ name: $t('engine.names.ef'), amount: goalBalance(p, 'ef'), purpose: DATA.PURPOSE.emergency, when: $t('engine.strat.anytime') });
    const act = ordered(s);
    if (act.length) {
      const last = s.plan ? Math.max(...replan(s).items.map(x => x.m ?? 0)) : Math.max(...act.map(earliest));
      rows.push({ name: $t('engine.names.fund'), amount: null, purpose: DATA.PURPOSE.short, when: $t('engine.strat.within', { n: last + 1 }) });
    }
    if (p.kidAge != null) rows.push({ name: $t('engine.names.edu'), amount: goalBalance(p, 'edu'), purpose: DATA.PURPOSE.education, when: $t('engine.strat.inYears', { n: 18 - p.kidAge }) });
    const age = s.cats.retire.age;
    rows.push({ name: $t('engine.names.retire'), amount: goalBalance(p, 'retire'), purpose: DATA.PURPOSE.retirement, when: age == null ? $t('dataQuality.retireDateUnknown') : $t('engine.strat.inYears', { n: age - s.user.age }) });
    return rows;
  }

  return {
    H, cashflow, ef, currentEf, efContribution, bufferGap, doneText, allocation, active, ordered, earliest, potStart, simulate, schedule, withAssumptions, scenarios, replan,
    checks, snapshot, diff, getPath, applyChanges, withChanges, preview, review, goals, strategyRows, eduPlan, retirePlan, cutText, consOf,
  };
})();
