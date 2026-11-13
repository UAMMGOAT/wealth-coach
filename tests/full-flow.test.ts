/* UX-01 (#24): one complete pass from the profile to saved tasks, and every way of backing out leaves the saved
 * data as it was. Profile → follow-up question → compare → choose → preview tasks → confirm → tasks. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { purchasePlanTasks } from '../src/legacy/plan-tasks';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.draft = {}; });

function setup() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  // Typing animation delays are irrelevant to the persisted workflow assertions.
  vi.spyOn(U, 'wait').mockResolvedValue(undefined);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init();
  Store.set(st => { Object.assign(st, DATA.initialState()); });
}
const flush = (tid: string) => Coach.post(tid, []);
const msgs = (tid: string) => Store.s.threads[tid].messages;
async function tap(tid: string, pick: (c: { label: string; act: string; arg?: unknown }) => boolean) {
  const m = [...msgs(tid)].reverse().find(x => x.chips && x.chipsDone == null);
  const i = m.chips.findIndex(pick);
  expect(i, `chips: ${m.chips.map(c => c.label).join(' | ')}`).toBeGreaterThanOrEqual(0);
  Coach.chip(tid, m.id, i);
  await flush(tid);
}
const byLabel = (label: string) => (c: { label: string }) => c.label === label;
const lastCard = (tid: string, type: string) => [...msgs(tid)].reverse().find(m => m.card?.type === type && !m.card.done);
async function cardOp(tid: string, op: string, type: string, arg?: string) {
  const m = lastCard(tid, type);
  Coach.cardOp({ dataset: { t: tid, m: m.id, op, arg } });
  await flush(tid);
  return m;
}
/** What the user has saved: changes here mean something was written for real */
const saved = () => JSON.stringify({ plan: Store.s.plan, tasks: Store.s.tasks, profile: Store.s.profile, purchases: Store.s.purchases, decisions: Store.s.decisions });

async function onboard() {
  Coach.init();
  await flush('overview');
  // a guide question comes first once SEG-01 (#27) is in; pick the family guide when it's there
  if (msgs('overview').some(m => m.chips?.some(c => c.act === 'ob_seg'))) await tap('overview', c => c.act === 'ob_seg' && (c.arg as string[]).join() === 'family');
  // then where the numbers start (#86): keep the sample family
  if (msgs('overview').some(m => m.chipsDone == null && m.chips?.some(c => c.act === 'ob_start'))) await tap('overview', c => c.act === 'ob_start' && c.arg === 'family');
  const nec = Engine.cashflow(Store.s.profile).necessaryCalc;
  await tap('overview', byLabel($t('coach.ob.aboutCalc', { amt: U.money(nec) })));
  await tap('overview', byLabel(DATA.STABILITY.stable.label));
  await tap('overview', c => c.act === 'ob_fam' && c.arg === 'kids');
  await tap('overview', byLabel($t('coach.ob.monthsLess', { n: 3 })));
}

describe('the whole flow', () => {
  it('goes from the profile to saved tasks, and the saved tasks are the ones previewed', async () => {
    setup();
    await onboard();
    expect(Store.s.onboarded).toBe(true);
    expect(Store.s.profile.ef.months).toBe(3);

    // follow-up question, then the comparison
    Coach.open('purchase');
    await flush('purchase');
    const laptop = Store.s.purchases.find(p => p.id === 'laptop');
    await tap('purchase', byLabel($t('coach.pu.urgent', { icon: laptop.icon, name: laptop.name })));
    expect(lastCard('purchase', 'scenarios')).toBeDefined();

    // choosing is not saving
    const before = saved();
    await cardOp('purchase', 'pick', 'scenarios', 'D');
    expect(saved()).toBe(before);
    expect(Store.s.plan).toBeNull();

    // the confirmation card lists the exact tasks that will be saved
    const confirm = lastCard('purchase', 'confirm');
    const s = Engine.withAssumptions(Store.s, confirm.card.assume), x = Engine.scenarios(s).list.find(v => v.id === 'D');
    const preview = purchasePlanTasks(s, x, confirm.card.remindAt as string);
    expect(preview.length).toBeGreaterThan(3);
    const html = Cards.render(confirm.card, { id: 'purchase' }, confirm);
    // the preview's amounts are links (NUM-01); as text it reads exactly like the titles that will be saved
    const text = html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    for (const k of preview) expect(text).toContain(k.title);

    await cardOp('purchase', 'confirm', 'confirm');
    expect(Store.s.plan?.scenario).toBe('D');
    expect(Store.s.tasks.map(k => [k.title, k.due])).toEqual(preview.map(k => [k.title, k.due]));
    expect(Store.s.decisions).toHaveLength(1);
  }, 60_000);

  it('pausing or changing course at the confirmation step saves nothing, and keeps the plan already saved', async () => {
    setup();
    await onboard();
    Coach.open('purchase');
    await flush('purchase');
    const laptop = Store.s.purchases.find(p => p.id === 'laptop');
    await tap('purchase', byLabel($t('coach.pu.urgent', { icon: laptop.icon, name: laptop.name })));

    // first time round: pause → nothing saved
    let before = saved();
    await cardOp('purchase', 'pick', 'scenarios', 'D');
    await cardOp('purchase', 'pause', 'confirm');
    expect(saved()).toBe(before);
    expect(Store.s.plan).toBeNull();

    // confirm D, then start again with B
    Coach.act('purchase', 'compare');
    await flush('purchase');
    await cardOp('purchase', 'pick', 'scenarios', 'D');
    await cardOp('purchase', 'confirm', 'confirm');
    expect(Store.s.plan?.scenario).toBe('D');
    before = saved();

    Coach.act('purchase', 'compare');
    await flush('purchase');
    await cardOp('purchase', 'pick', 'scenarios', 'B');
    await cardOp('purchase', 'edit', 'confirm');     // "Make changes"
    expect(saved()).toBe(before);

    Coach.act('purchase', 'compare');
    await flush('purchase');
    await cardOp('purchase', 'pick', 'scenarios', 'B');
    await cardOp('purchase', 'pause', 'confirm');    // "Pause for now"
    expect(saved()).toBe(before);
    expect(Store.s.plan?.scenario).toBe('D');
  }, 60_000);

  it('editing the profile in the right panel is only a preview until confirmed', () => {
    setup();
    Store.set(s => { s.onboarded = true; s.profile.ef.months = 3; });
    const before = saved();
    UI.draft = { 'income.0.amount': 2000 };
    Panel.render(Store.s);   // drawing the preview saves nothing
    expect(Panel.saveBar(Store.s)).toContain($t('panel.draft.count', { n: 1 }));
    expect(saved()).toBe(before);
    UI.draft = {};   // what "Discard" does
    expect(saved()).toBe(before);
  });
});
