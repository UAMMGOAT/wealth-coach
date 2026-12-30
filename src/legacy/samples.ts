/* Where the numbers start (SEG-02 #33, #86): the sample family, Sam's sample, or a blank profile.
 *
 * Sam (SEG-02) is 19, has a part-time job and is filing taxes for the first time. Numbers follow FLOWS-AND-ACCEPTANCE
 * §1 "second demo persona": after-tax income 1,800 a month; essentials 1,000 (shares rent and food with family);
 * optional 300; phone and other bills 100; no debt. Free each month 400. Emergency fund 200 now; the user confirms
 * one month of essentials (1,000 + 100 = 1,100) as the target and saves 200 a month, full at the end of month 5.
 * 2025 net income 9,000 (started working in the second half of 2025).
 *
 * Blank (#86): every amount and balance is unknown (null) until the user gives it, and a skipped one stays unknown,
 * never 0, so the engine works nothing out from it. Monthly savings start at 0: they are the user's plan, set on the
 * right, not facts about their money.
 *
 * Switching replaces the numbers, so it is only allowed before the user confirmed anything: the opening questions
 * are not finished, there is no plan, task or decision, and nothing differs from the starting point as it was loaded
 * (a typed amount, an edit on the right, a tax answer). Otherwise nothing is changed; Reset demo starts over.
 */
import { $t } from './i18n';
import { DATA } from './data';
import { inspectProfile } from './data-contract';
import type { State } from './types';

export type StartId = 'family' | 'starter' | 'blank';
export const START_IDS: StartId[] = ['family', 'starter', 'blank'];

/** Where the numbers came from; a state saved before SEG-02 ran on the family sample */
export const startOf = (s: State): StartId => s.sample ?? 'family';

function family(s: State) {
  const f = DATA.initialState();
  s.user = { ...s.user, name: f.user.name, age: f.user.age };
  s.profile = f.profile;
  s.purchases = f.purchases;
  s.priority = f.priority;
  s.urgency = f.urgency;
  delete s.tax.lastYear;
  delete s.sample;
}

function starter(s: State) {
  const N = $t('data.starter');
  s.user = { ...s.user, name: N.userName, age: 19 };
  const p = s.profile;
  p.household = N.household;
  p.kidAge = null;
  p.income = [{ id: 'i1', name: N.names.i1, amount: 1800 }];
  p.fixed = [{ id: 'f1', name: N.names.f1, amount: 100 }];
  p.daily = [
    { id: 'd1', name: N.names.d1, amount: 1000, essential: true },
    { id: 'd3', name: N.names.d3, amount: 300 },
  ];
  p.debts = [];
  p.accounts = { checking: 300, ef: 200, edu: 0, retire: 0 };
  p.accountNames = { ...p.accountNames, ef: N.accounts.ef, edu: N.accounts.edu, retire: N.accounts.retire };
  p.bufferMin = 300;
  // stability and how many months are asked in onboarding; family starts at the guide's guess and is asked too
  p.ef = { stability: 'variable', family: 'self', months: null, necessary: null, afterDebt: false };
  p.alloc = { ef: 200, edu: 0, retire: 0 };
  s.purchases = [];
  s.priority = [];
  s.urgency = null;
  s.tax.lastYear = { year: 2025, filed: null, netIncome: 9000 };
  s.sample = 'starter';
}

function blank(s: State) {
  const B = $t('data.blank'), fresh = DATA.initialState();
  // Age isn't asked yet, so it stays at the demo's default; no children are assumed (no education goal)
  s.user = { ...s.user, name: $t('app.me'), age: fresh.user.age };
  const p = s.profile;
  p.household = B.household;
  p.kidAge = null;
  p.income = [{ id: 'i1', name: B.names.i1, amount: null }];
  p.fixed = [{ id: 'f1', name: B.names.f1, amount: null }];
  p.daily = [
    { id: 'd1', name: B.names.d1, amount: null, essential: true },
    { id: 'd3', name: B.names.d3, amount: null },
  ];
  // one placeholder debt: unknown until the user says "none" (debts = []) or gives the payment
  p.debts = [{ id: 'b1', name: B.names.b1, monthly: null, months: null }];
  p.accounts = { checking: null, ef: null, edu: null, retire: null };
  p.accountNames = { ...fresh.profile.accountNames };
  p.bufferMin = null;
  // asked by the opening questions after the numbers
  p.ef = { stability: null, family: null, months: null, necessary: null, afterDebt: false };
  p.alloc = { ef: 0, edu: 0, retire: 0 };
  s.purchases = [];
  s.priority = [];
  s.urgency = null;
  delete s.tax.lastYear;
  s.sample = 'blank';
}

const LOAD: Record<StartId, (s: State) => void> = { family, starter, blank };

// Everything a starting point sets that the user can change afterwards (goals and the tax answer included)
const numbersOf = (s: State) => JSON.stringify([s.profile, s.purchases, s.priority, s.urgency, s.cats, s.tax.lastYear ?? null]);
const pristine: Partial<Record<StartId, string>> = {};
function pristineOf(id: StartId): string {
  if (!(id in pristine)) {
    const fresh = DATA.initialState();
    LOAD[id](fresh);
    pristine[id] = numbersOf(fresh);
  }
  return pristine[id];
}

/** Did the user change any number since the starting point was loaded (typed it, edited it, imported it)? */
export const changedByUser = (s: State) => numbersOf(s) !== pristineOf(startOf(s));

/** Can the starting point change without overwriting anything the user confirmed? */
export const canSwitchStart = (s: State) =>
  !s.onboarded && !s.plan && !(s.tasks || []).length && !(s.decisions || []).length && !changedByUser(s);

/** Load a starting point (call inside Store.set). Returns false, changing nothing, once the user confirmed anything. */
export function switchStart(s: State, id: StartId): boolean {
  if (!LOAD[id] || !canSwitchStart(s)) return false;
  LOAD[id](s);
  return true;
}

export const loadStarterSample = (s: State) => switchStart(s, 'starter');

/* ---------- the money questions from a blank start (#86) ---------- */

export type BlankStep = 'income' | 'fixed' | 'essential' | 'other' | 'debt' | 'debtMonths' | 'checking' | 'ef' | 'retire' | 'edu';
export const BLANK_STEPS: BlankStep[] = ['income', 'fixed', 'essential', 'other', 'debt', 'debtMonths', 'checking', 'ef', 'retire', 'edu'];
/** Largest amount a question accepts (same cap as the coach's tools) */
export const MAX_AMOUNT = 1_000_000;
/** Longest debt a question accepts, in months */
export const MAX_DEBT_MONTHS = 600;

const LINE: Partial<Record<BlankStep, ['income' | 'fixed' | 'daily', string]>> = {
  income: ['income', 'i1'], fixed: ['fixed', 'f1'], essential: ['daily', 'd1'], other: ['daily', 'd3'],
};
const ACCOUNT: Partial<Record<BlankStep, 'checking' | 'ef' | 'retire' | 'edu'>> = { checking: 'checking', ef: 'ef', retire: 'retire', edu: 'edu' };

/** The question after this one: payments left only when there is a known debt payment; null after the last */
export function nextBlankStep(s: State, step: BlankStep): BlankStep | null {
  let i = BLANK_STEPS.indexOf(step) + 1;
  if (BLANK_STEPS[i] === 'debtMonths' && s.profile.debts[0]?.monthly == null) i++;
  return BLANK_STEPS[i] ?? null;
}

/** Write one answer (call inside Store.set). null keeps it unknown; 'none' (the debt question) means no debt at all.
 * Returns whether the answer fit: a valid amount for an item the blank profile still has. */
export function answerBlank(s: State, step: BlankStep, v: number | null | 'none'): boolean {
  if (s.sample !== 'blank') return false;
  const p = s.profile;
  if (v === 'none') {
    if (step !== 'debt') return false;
    p.debts = [];
    return true;
  }
  if (v != null && (!Number.isFinite(v) || v < 0 || v > MAX_AMOUNT)) return false;
  if (step === 'debt' || step === 'debtMonths') {
    const d = p.debts.find(x => x.id === 'b1');
    if (!d) return false;
    if (step === 'debt') {
      if (v === 0) p.debts = [];   // paying nothing each month is no debt
      else d.monthly = v;
      return true;
    }
    if (v != null && (!Number.isInteger(v) || v < 1 || v > MAX_DEBT_MONTHS)) return false;
    d.months = v;
    return true;
  }
  if (LINE[step]) {
    const [group, id] = LINE[step], item = p[group].find(x => x.id === id);
    if (!item) return false;
    item.amount = v;
    return true;
  }
  const key = ACCOUNT[step];
  if (!key) return false;
  p.accounts[key] = v;
  // What's in chequing today is kept as the buffer, as in both samples: purchases come from what's left each month
  if (key === 'checking') p.bufferMin = v;
  return true;
}

/** Plain names of the amounts still unknown, for the coach to list. Leaves out the emergency fund settings (the
 * opening questions ask them) and the buffer while chequing is unknown (giving chequing fills it in). */
export function unknownLabels(s: State): string[] {
  const p = s.profile, ED = $t('panel.editor'), missing = inspectProfile(p).missingFields;
  const paths = missing.filter(x => !x.startsWith('ef.') && !(x === 'bufferMin' && missing.includes('accounts.checking')));
  const names = paths.map(path => {
    const [g, k, f] = path.split('.'), i = Number(k);
    if ((g === 'income' || g === 'fixed' || g === 'daily') && p[g][i]) return p[g][i].name;
    if (g === 'debts' && p.debts[i]) return $t(f === 'months' ? 'panel.editor.left' : 'panel.editor.monthly', { name: p.debts[i].name });
    if (g === 'accounts') return p.accountNames[k] ?? k;
    if (g === 'bufferMin') return ED.buffer;
    if (g === 'alloc') return $t('panel.alloc.aria', { label: $t(`engine.names.${k}`) });
    return path;
  });
  return [...new Set(names)];
}
