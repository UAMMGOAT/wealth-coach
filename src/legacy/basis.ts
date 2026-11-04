/* What an option is based on (TRUST-01 #21; technical contract §7: usedFactIds, constraintResults, rankingReasons,
 * limitations). For one option of the purchase comparison: the facts it used (each opens its calculation, NUM-01),
 * the assumptions, the constraints it keeps or breaks (including the user's rules and preference, with where they
 * came from), what it costs compared with the recommendation, why it is or isn't recommended, and what the
 * calculation leaves out. Read-only: everything comes from the engine and the state; nothing here is new arithmetic
 * except the differences between two options the engine already worked out.
 */
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { refMaker, ENGINE_VERSION } from './calc-ref';
import { activeRules, RULES } from './memory';
import { coachOf } from './coach-profile';
import type { Assumptions, State } from './types';

export interface BasisFact { label: string; value: number; ref: string | null }
export interface BasisCheck { label: string; ok: boolean; source?: string | null }
export interface Basis {
  option: string;
  name: string;
  recommended: boolean;
  facts: BasisFact[];
  assumptions: string[];
  checks: BasisCheck[];
  /** what this option costs compared with the recommended one; empty for the recommended one itself */
  tradeoff: string[];
  /** why the recommendation is what it is (the same for every option, so the user can compare) */
  ranking: string[];
  limitations: string[];
  asOf: string;
  engineVersion: string;
}

const B = (k: string, p?: Record<string, unknown>) => $t(`basis.${k}`, p);
const M = (n: number) => U.money(n);
const topicOf = (thread: string) => DATA.KINDS[thread]?.title ?? thread;

/** null when the option isn't in the comparison */
export function basisOf(state: State, optionId: string, assume: Assumptions | null = null): Basis | null {
  const s = Engine.withAssumptions(state, assume), sc = Engine.scenarios(s);
  const x = sc?.list.find(v => v.id === optionId);
  if (!x) return null;
  const rec = sc.list.find(v => v.id === sc.rec.id), mk = refMaker(s), cf = Engine.cashflow(s.profile), a = Engine.allocation(s);

  const facts: BasisFact[] = [
    { label: B('fact.free'), value: cf.free, ref: mk('cf.free') },
    { label: B('fact.fund'), value: Math.max(0, a.remainder), ref: sc.refs.fund },
    { label: B('fact.chequing'), value: Math.max(0, Engine.potStart(s.profile)), ref: sc.refs.potStart },
    { label: B('fact.efTarget'), value: sc.ef.target, ref: mk('ef.target') },
    ...x.items.map(i => ({ label: B('fact.price', { name: i.name }), value: i.price, ref: x.refs.items[i.id] })),
  ];

  const first = s.urgency && s.urgency !== 'wait' ? s.purchases.find(p => p.id === s.urgency) : null;
  const assumptions = [
    B('assume.horizon', { n: DATA.HORIZON }),
    B('assume.timing'),
    B('assume.noGrowth'),
    first ? B('assume.first', { name: first.name }) : s.urgency === 'wait' ? B('assume.wait') : B('assume.noFirst'),
  ];

  const c = coachOf(s);
  const checks: BasisCheck[] = [
    // #92: feasible also needs every purchase to get a date, so the buffer and the dates are two separate checks
    { label: B('check.buffer', { amt: M(s.profile.bufferMin) }), ok: !(x.short > 0) },
    { label: B('check.dated'), ok: !x.never.length },
    { label: B('check.efNotWithdrawn'), ok: true },
    { label: B('check.edu', { amt: M(s.profile.alloc.edu) }), ok: true },
    ...activeRules(s).map(r => ({
      label: B('check.rule', { rule: $t(`memory.rule.${r.key}`) }),
      ok: RULES[r.key].excludes !== x.id,
      source: B('source', { topic: topicOf(r.source.thread), date: U.fmtDate(r.confirmedAt) }),
    })),
  ];
  if (c.tradeoff) {
    const fits = c.tradeoff === 'postpone' ? x.id === 'B' : x.id === 'C';
    checks.push({ label: B(`check.pref.${c.tradeoff}`), ok: fits, source: B('sourcePrefs') });
  }

  // compared with the recommended option: only differences the engine already worked out
  const tradeoff: string[] = [];
  // with nothing recommended (#92) there is nothing to compare with
  if (rec && x.id !== rec.id) {
    if (x.short > 0) tradeoff.push(B('trade.short', { amt: M(x.short), month: U.monthLabel(x.shortMonth) }));
    if (x.never.length) tradeoff.push(B('trade.never', { names: U.list(x.never.map(i => i.name)) }));
    x.items.forEach(i => {
      const r = rec.items.find(v => v.id === i.id);
      if (!r) return;
      if (i.month && r.month && i.month !== r.month) tradeoff.push(B(i.month > r.month ? 'trade.later' : 'trade.earlier', { name: i.name, a: U.monthLabel(r.month), b: U.monthLabel(i.month) }));
      if (i.price !== r.price) tradeoff.push(B(i.price < r.price ? 'trade.cheaper' : 'trade.dearer', { name: i.name, a: M(r.price), b: M(i.price) }));
    });
    if ((x.paused || 0) !== (rec.paused || 0)) tradeoff.push(B('trade.ef', { a: M(rec.paused || 0), b: M(x.paused || 0) }));
    if (x.efTargetMonth !== rec.efTargetMonth) tradeoff.push(B('trade.efDone', { a: Engine.doneText(rec.efTargetMonth), b: Engine.doneText(x.efTargetMonth) }));
    if (x.excludedBy) tradeoff.push(B('trade.rule', { rule: $t(`memory.rule.${x.excludedBy.key}`) }));
    if (!tradeoff.length) tradeoff.push(B('trade.same'));
  }

  const ranking = [sc.rec.why];
  if (sc.rec.byPreference) ranking.push(B('rank.pref', { pref: $t(`coach.prefs.tradeoff.${sc.rec.byPreference}`) }));
  if (sc.rec.instead) ranking.push(B('rank.instead', { id: sc.rec.instead }));
  sc.list.filter(v => v.excludedBy).forEach(v => ranking.push(B('rank.excluded', { id: v.id, rule: $t(`memory.rule.${v.excludedBy.key}`) })));
  if (!sc.rec.byPreference && sc.rec.id && sc.rec.id !== 'A') ranking.push(B('rank.leastCost'));

  return {
    option: x.id, name: x.name, recommended: !!rec && x.id === rec.id, facts, assumptions, checks, tradeoff, ranking,
    limitations: [B('limit.noGrowth'), B('limit.sample'), B('limit.notAdvice')],
    asOf: `${DATA.NOW.getFullYear()}-${U.pad(DATA.NOW.getMonth() + 1)}-${U.pad(DATA.NOW.getDate())}`,
    engineVersion: ENGINE_VERSION,
  };
}
