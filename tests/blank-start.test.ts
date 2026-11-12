/* #86: onboarding can start from the sample family, Sam's sample or a blank profile. From blank the coach asks for each
 * amount; a skipped one stays unknown (never 0), so nothing is worked out from it and nothing is called affordable.
 * Switching starting points never overwrites what the user confirmed. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { FinancialDataError, inspectFinancialData, inspectProfile } from '../src/legacy/data-contract';
import { getFinancialSnapshot } from '../src/legacy/financial-snapshot';
import {
  answerBlank, canSwitchStart, changedByUser, nextBlankStep, startOf, switchStart, unknownLabels, type BlankStep,
} from '../src/legacy/samples';
import { parseAnswer } from '../src/legacy/start-flow';
import { newWish } from '../src/legacy/wishes';
import { handlers, missingInfo } from '../src/agent/tools';
import type { State } from '../src/legacy/types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.draft = {}; UI.profileEdit = false; });

function blank() {
  const s = DATA.initialState();
  expect(switchStart(s, 'blank')).toBe(true);
  return s;
}
// 3,000 in; bills 1,200, essentials 500, everything else 300, a 200 payment for 10 more months → 800 left each month.
// Must-pay spending 1,200 + 500 + 200 = 1,900; 1,500 in chequing, 1,000 set aside for emergencies.
const ANSWERS: [BlankStep, number][] = [
  ['income', 3000], ['fixed', 1200], ['essential', 500], ['other', 300], ['debt', 200], ['debtMonths', 10],
  ['checking', 1500], ['ef', 1000], ['retire', 0], ['edu', 0],
];
function answered(skip: BlankStep[] = []) {
  const s = blank();
  for (const [step, v] of ANSWERS) expect(answerBlank(s, step, skip.includes(step) ? null : v)).toBe(true);
  return s;
}
const ctx = (s: State) => ({ state: s, assume: null });

describe('a blank profile', () => {
  it('has every amount and balance unknown, so nothing is worked out, and keeps nothing from a sample', () => {
    const s = blank(), p = s.profile;
    expect(startOf(s)).toBe('blank');
    expect([...p.income, ...p.fixed, ...p.daily].map(x => x.amount)).toEqual([null, null, null, null]);
    expect(p.debts).toEqual([expect.objectContaining({ monthly: null, months: null })]);
    expect(p.accounts).toEqual({ checking: null, ef: null, edu: null, retire: null });
    expect([p.bufferMin, p.ef.stability, p.ef.family, p.kidAge]).toEqual([null, null, null, null]);
    expect([s.purchases, s.priority, s.tax.lastYear]).toEqual([[], [], undefined]);
    expect(inspectFinancialData(s).status).toBe('needs_info');
    expect(() => Engine.cashflow(p)).toThrow(FinancialDataError);
    expect(getFinancialSnapshot(s).calculations).toBeNull();
  });

  it('answered in full, the surplus and the emergency fund target come from the answers', () => {
    const s = answered();
    s.profile.ef.stability = 'stable';   // 3 months
    s.profile.ef.family = 'self';        // + 0
    expect(inspectProfile(s.profile).status).toBe('ready');
    const cf = Engine.cashflow(s.profile), e = Engine.ef(s.profile);
    expect([cf.income, cf.spend, cf.free, cf.necessaryCalc]).toEqual([3000, 2200, 800, 1900]);
    expect([e.months, e.target, e.current, e.gap]).toEqual([3, 5700, 1000, 4700]);
    expect(s.profile.bufferMin).toBe(1500);   // what's in chequing today is the buffer, as in both samples
  });

  it('a skipped amount stays unknown, never 0, and nothing is called affordable', () => {
    const s = answered(['income', 'retire']);
    s.profile.ef.stability = 'stable';
    s.profile.ef.family = 'self';
    s.purchases.push(newWish(s, { name: 'Bike', price: 500, wantBy: '2027-03' }));
    s.priority.push(s.purchases[0].id);
    expect(s.profile.income[0].amount).toBeNull();
    expect(s.profile.accounts.retire).toBeNull();
    expect(inspectFinancialData(s)).toMatchObject({ status: 'needs_info', missingFields: ['income.0.amount', 'accounts.retire'] });
    expect(() => Engine.scenarios(s)).toThrow(FinancialDataError);
    // the AI coach's tools get needs_info instead of numbers (#51) and are told what to ask for
    expect(() => handlers.list_purchases({}, ctx(s))).toThrow(FinancialDataError);
    expect(() => handlers.compare_purchase_options({}, ctx(s))).toThrow(FinancialDataError);
    expect(missingInfo(s)).toEqual([
      { field: 'income.0.amount', what: 'Take-home pay: monthly amount', missing: true, fill_with: null },
      { field: 'accounts.retire', what: 'RRSP retirement: balance now', missing: true, fill_with: null },
    ]);
    expect(unknownLabels(s)).toEqual(['Take-home pay', 'RRSP retirement']);
  });

  it('answers: no debt removes the placeholder, chequing sets the buffer, and invalid answers are refused', () => {
    let s = blank();
    expect(answerBlank(s, 'debt', 'none')).toBe(true);
    expect(s.profile.debts).toEqual([]);
    expect(nextBlankStep(s, 'debt')).toBe('checking');
    s = blank();
    expect(answerBlank(s, 'debt', 0)).toBe(true);   // paying nothing each month is no debt
    expect(s.profile.debts).toEqual([]);
    s = blank();
    expect(nextBlankStep(s, 'debt')).toBe('checking');   // skipped: no payment, so no "how many months"
    expect(answerBlank(s, 'debt', 250)).toBe(true);
    expect(nextBlankStep(s, 'debt')).toBe('debtMonths');
    for (const bad of [0, 2.5, 601]) expect(answerBlank(s, 'debtMonths', bad)).toBe(false);
    expect(answerBlank(s, 'debtMonths', 24)).toBe(true);
    for (const bad of [-1, 2_000_000, NaN]) expect(answerBlank(s, 'income', bad)).toBe(false);
    expect(s.profile.income[0].amount).toBeNull();
    expect(answerBlank(s, 'checking', 800)).toBe(true);
    expect([s.profile.accounts.checking, s.profile.bufferMin]).toEqual([800, 800]);
    expect(nextBlankStep(s, 'edu')).toBeNull();
    expect(answerBlank(DATA.initialState(), 'income', 100)).toBe(false);   // only a blank start takes these answers
  });

  it('understands typed answers', () => {
    expect(parseAnswer('income', '2.5k')).toBe(2500);
    expect(parseAnswer('income', '$3,200 a month')).toBe(3200);
    for (const skip of ['skip', 'not sure', 'I don’t know', 'I\'m not sure', 'no idea']) expect(parseAnswer('fixed', skip)).toBeNull();
    expect(parseAnswer('fixed', '100 for my transit pass')).toBe(100);
    expect(parseAnswer('ef', 'nothing yet')).toBe(0);
    expect(parseAnswer('debt', 'none')).toBe('none');
    expect(parseAnswer('debtMonths', '2 years')).toBe(24);
    expect(parseAnswer('debtMonths', '18')).toBe(18);
    expect(parseAnswer('debtMonths', 'nothing')).toBeUndefined();
    expect(parseAnswer('income', 'lots')).toBeUndefined();
  });
});

describe('switching starting points', () => {
  it('before anything is confirmed, each of the three loads, and the family comes back exactly as it was', () => {
    const s = DATA.initialState(), family = JSON.stringify(s.profile);
    expect(canSwitchStart(s)).toBe(true);
    expect(switchStart(s, 'starter')).toBe(true);
    expect([s.sample, s.profile.income[0].amount]).toEqual(['starter', 1800]);
    expect(switchStart(s, 'blank')).toBe(true);
    expect([s.sample, s.profile.income[0].amount]).toEqual(['blank', null]);
    // a skipped answer isn't the user's data: nothing is lost by switching
    expect(answerBlank(s, 'income', null)).toBe(true);
    expect(canSwitchStart(s)).toBe(true);
    expect(switchStart(s, 'family')).toBe(true);
    expect(s.sample).toBeUndefined();
    expect(JSON.stringify(s.profile)).toBe(family);
    expect(s.purchases.map(p => p.id)).toEqual(['laptop', 'trip', 'robot']);
    expect(s.user).toMatchObject({ name: DATA.initialState().user.name, age: 34 });
  });

  const locked: [string, () => State][] = [
    ['a typed amount from blank', () => { const s = blank(); answerBlank(s, 'income', 3000); return s; }],
    ['an edited bill in Sam’s sample', () => { const s = DATA.initialState(); switchStart(s, 'starter'); s.profile.fixed[0].amount = 150; return s; }],
    ['a tax answer', () => { const s = DATA.initialState(); switchStart(s, 'starter'); s.tax.lastYear.filed = false; return s; }],
    ['finished opening questions', () => { const s = DATA.initialState(); s.onboarded = true; return s; }],
    ['a task', () => {
      const s = DATA.initialState();
      s.tasks.push({ id: 'k1', title: 'Check', due: '2026-11-20T09:00:00Z', kind: 'task', repeat: 'none', status: 'todo', thread: null, group: null, link: null, history: [], notified: false, created: '2026-10-27T10:00:00Z' });
      return s;
    }],
  ];
  it.each(locked)('after %s, switching changes nothing', (_, make) => {
    const s = make(), before = JSON.stringify(s);
    expect(canSwitchStart(s)).toBe(false);
    for (const id of ['family', 'starter', 'blank'] as const) expect(switchStart(s, id)).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('only the user’s own changes count, not the starting point itself', () => {
    expect(changedByUser(DATA.initialState())).toBe(false);
    expect(changedByUser(blank())).toBe(false);
    expect(changedByUser(answered())).toBe(true);
  });
});

describe('in the app', () => {
  function setup(edit: (s: State) => void = () => {}) {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(U, 'wait').mockResolvedValue(undefined);
    vi.spyOn(U, 'toast').mockImplementation(() => () => {});
    vi.spyOn(App, 'points').mockImplementation(() => true);
    vi.spyOn(App, 'showTab').mockImplementation(() => {});
    Store.init();
    const s = DATA.initialState();
    edit(s);
    Store.set(st => { Object.assign(st, s); });
  }
  const flush = () => Coach.post('overview', []);
  const msgs = () => Store.s.threads.overview.messages;
  const coachTexts = () => msgs().filter(m => m.role === 'coach').map(m => m.text ?? '');
  const last = () => msgs().filter(m => m.role !== 'user').at(-1);
  async function tap(pick: (c: { label: string; act: string; arg?: unknown }) => boolean) {
    const m = [...msgs()].reverse().find(x => x.chips && x.chipsDone == null);
    const i = m.chips.findIndex(pick);
    expect(i, `chips: ${m.chips.map(c => c.label).join(' | ')}`).toBeGreaterThanOrEqual(0);
    Coach.chip('overview', m.id, i);
    await flush();
  }
  const label = (l: string) => (c: { label: string }) => c.label === l;
  async function type(txt: string) { Coach.text(txt); await flush(); }
  async function startBlank() {
    Coach.init();
    await flush();
    await tap(label($t('coach.ob.segSkip')));
    expect(last().text).toBe($t('coach.start.q'));
    await tap(label($t('coach.start.pick.blank')));
    expect(Store.s.sample).toBe('blank');
    expect(last().text).toContain($t('coach.start.ask.income'));
  }
  async function efQuestions() {
    await tap(c => c.act === 'ob_stab' && c.arg === 'stable');
    await tap(c => c.act === 'ob_fam' && c.arg === 'self');
    await tap(label($t('coach.ob.monthsRec', { n: 3 })));
  }
  const draftOk = () => App.handleAction({ dataset: { action: 'draft-ok' } } as unknown as Element);

  it('from blank, typed and tapped answers: the surplus and the emergency fund target are the user’s own numbers', async () => {
    setup();
    await startBlank();
    for (const v of ['3000', '1200', '500', '300', '200', '10', '1500', '1000']) await type(v);
    await tap(label($t('coach.start.nothing')));   // retirement
    await tap(label($t('coach.start.nothing')));   // RESP
    expect(coachTexts()).toContain($t('coach.start.got', { amt: '$0' }) + '\n' + $t('coach.start.summary', { income: '$3,000', spend: '$2,200', free: '$800' }));
    // must-pay spending is stated from the answers, not asked again
    expect(coachTexts()).toContain($t('coach.start.nec', { amt: '$1,900' }));
    await efQuestions();
    expect(Store.s.onboarded).toBe(true);
    expect(msgs().some(m => m.card?.type === 'gap')).toBe(true);
    expect(Engine.currentEf(Store.s)).toMatchObject({ target: 5700, current: 1000, gap: 4700 });
    const html = Panel.render(Store.s);
    expect(html).toContain('$800');
    expect(html).toContain('$5,700');
    expect(html).toContain($t('panel.start.label', { name: $t('panel.start.name.blank') }));
  }, 30_000);

  it('skipped amounts stay blank: no target, no affordability, and the coach points to what’s missing', async () => {
    setup();
    await startBlank();
    await tap(label($t('coach.start.skip')));   // take-home pay
    for (const v of ['1200', '500', '300']) await type(v);
    await tap(label($t('coach.start.noDebt')));
    for (const v of ['1500', '1000']) await type(v);
    await type('skip');                           // retirement, typed
    await type('none');                           // RESP: nothing
    const p = Store.s.profile;
    expect([p.income[0].amount, p.accounts.retire, p.accounts.edu, p.debts]).toEqual([null, null, 0, []]);
    expect(coachTexts().some(x => x.includes('Still blank: **Take-home pay** and **RRSP retirement**'))).toBe(true);
    expect(coachTexts()).toContain($t('coach.start.necUnknown'));   // the engine adds nothing up while income is blank
    await efQuestions();
    expect(Store.s.onboarded).toBe(true);
    expect(last().text).toBe($t('coach.start.done', { list: '**Take-home pay** and **RRSP retirement**', n: 2 }));
    expect(msgs().some(m => m.card?.type === 'gap')).toBe(false);
    expect(Panel.render(Store.s)).toContain($t('dataQuality.incomplete'));

    // asking about a purchase gets the missing-data prompt, never a comparison
    await type('Can I afford a new laptop?');
    expect(last().text).toBe($t('dataQuality.incomplete'));
    expect(Object.values(Store.s.threads).flatMap(t => t.messages).some(m => m.card?.type === 'scenarios')).toBe(false);
    expect(Store.s.plan).toBeNull();
  }, 30_000);

  it('the right panel saves amounts filled in while others are still blank; a blank never replaces a known amount', async () => {
    setup(s => {
      switchStart(s, 'blank');
      for (const [step, v] of ANSWERS) answerBlank(s, step, step === 'income' || step === 'retire' ? null : v);
      Object.assign(s.profile.ef, { stability: 'stable', family: 'self' });
      s.onboarded = true;
    });
    expect(Panel.render(Store.s)).toContain('data-path="bufferMin"');
    UI.draft = { 'income.0.amount': 3000 };
    draftOk();
    expect(Store.s.profile.income[0].amount).toBe(3000);
    expect(inspectFinancialData(Store.s)).toMatchObject({ status: 'needs_info', missingFields: ['accounts.retire'] });
    // the surplus shows as soon as the monthly amounts are known, even with a balance still blank
    expect(Panel.render(Store.s)).toMatch(/tile-hero"><span>[^<]+<\/span><b>\$800</);
    UI.draft = { 'fixed.0.amount': null, 'accounts.retire': 0 };
    draftOk();
    expect(U.toast).toHaveBeenCalledWith($t('dataQuality.required'));
    expect([Store.s.profile.fixed[0].amount, Store.s.profile.accounts.retire]).toEqual([1200, null]);
    UI.draft = { 'accounts.retire': 0 };
    draftOk();
    expect(inspectFinancialData(Store.s).status).toBe('ready');
  });

  it('Change asks again until the user confirms a number of their own, then keeps everything', async () => {
    setup();
    await startBlank();
    // a refresh in the middle doesn't drop a data prompt into the opening questions
    Coach.init();
    await flush();
    expect(coachTexts()).not.toContain($t('dataQuality.incomplete'));
    Coach.act('overview', 'ob_start_ask');
    await flush();
    expect(last().text).toBe($t('coach.start.q'));
    expect(Store.s.threads.overview.ctx.awaiting).toBeNull();
    await tap(label($t('coach.start.pick.starter')));
    expect(Store.s.sample).toBe('starter');
    Coach.act('overview', 'ob_start_ask');
    await flush();
    await tap(label($t('coach.start.pick.blank')));
    await type('3000');
    const before = JSON.stringify(Store.s.profile);
    Coach.act('overview', 'ob_start_ask');
    await flush();
    expect(last().text).toBe($t('coach.start.locked'));
    expect(JSON.stringify(Store.s.profile)).toBe(before);
    expect(Store.s.sample).toBe('blank');
  }, 30_000);
});
