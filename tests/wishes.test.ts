/* #84: add a purchase wish from the chat, and change wishes and goals in the right panel.
 * Nothing is written before the user confirms; a confirmed plan that no longer holds is marked for review. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { applyAll, draftChanges, draftValue, impactOf, newWish, parseMonth, parseWish } from '../src/legacy/wishes';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.draft = {}; UI.wishEdit = false; });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); st.threads.purchase = DATA.newThread('purchase'); st.threadOrder.push('purchase'); st.active = 'purchase'; });
}
const last = () => Store.s.threads.purchase.messages.at(-1);
const lastCard = () => [...Store.s.threads.purchase.messages].reverse().find(m => m.card)!;
async function say(text: string) {
  Coach.text(text);
  await Coach.post('purchase', []);
}
async function op(m: { id: string }, name: string) {
  Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: name } });
  await Coach.post('purchase', []);
}
async function confirmPlan(sc: string) {
  await Coach.post('purchase', { text: 'card', card: { type: 'confirm', what: 'purchase', sc, remindAt: '2026-12-20T09:00:00Z' } });
  await op(last(), 'confirm');
}

describe('reading a new wish from what the user typed', () => {
  it('reads the name, price, month and monthly cost', () => {
    expect(parseWish('add a bike for $500 in June')).toEqual({ name: 'bike', price: 500, wantBy: '2027-06', monthly: undefined });
    expect(parseWish('Can you add a new sofa, $1.2k by March 2027?')).toMatchObject({ name: 'sofa', price: 1200, wantBy: '2027-03' });
    expect(parseWish('I want to buy a camera for 900')).toMatchObject({ name: 'camera', price: 900, wantBy: null });
    expect(parseWish('add a gym membership $300 then $40/mo')).toMatchObject({ name: 'gym membership', price: 300, monthly: 40 });
  });
  it('ignores questions and text without a price', () => {
    expect(parseWish('can I afford a laptop')).toBeNull();
    expect(parseWish('add 3 months')).toBeNull();
    expect(parseWish('add a trip in June')).toBeNull();
    expect(parseWish('add a boat for $5,000,000')).toBeNull();
  });
  it('places months on or after the plan’s first month', () => {
    expect(DATA.START).toBe('2026-11');
    expect(parseMonth('in June')).toBe('2027-06');
    expect(parseMonth('by Dec')).toBe('2026-12');
    expect(parseMonth('in 3 months')).toBe('2027-01');
    expect(parseMonth('2026-05')).toBe('2026-11');
    expect(parseMonth('whenever')).toBeNull();
  });
});

describe('adding a wish in the chat', () => {
  it('shows a card first, writes nothing, then adds it to the list and the comparison when confirmed', async () => {
    setup();
    const before = Store.s.purchases.length;
    await say('add a bike for $500 in June');
    const m = lastCard();
    expect(m.card).toMatchObject({ type: 'adjust', group: 'wish' });
    expect((m.card.impact as string[]).join(' ')).toContain('Bike');
    expect(Store.s.purchases).toHaveLength(before);   // nothing saved yet

    await op(m, 'adjust-ok');
    const bike = Store.s.purchases.find(p => p.name === 'Bike')!;
    expect(bike).toMatchObject({ price: 500, wantBy: '2027-06', status: 'intent', flexible: false });
    expect(Store.s.priority.at(-1)).toBe(bike.id);
    expect(Engine.scenarios(Store.s).list[0].items.map(x => x.id)).toContain(bike.id);
    expect(Panel.render(Store.s)).toContain('Bike');
    expect(Store.s.threads.purchase.messages.some(x => x.text === $t('wish.saved', { name: 'Bike' }))).toBe(true);
  }, 30_000);

  it('“Not now” keeps the list as it was', async () => {
    setup();
    await say('add a camera for $900');
    await op(lastCard(), 'adjust-no');
    expect(Store.s.purchases.some(p => p.name === 'Camera')).toBe(false);
  }, 30_000);

  it('a wish already on the list isn’t added again', async () => {
    setup();
    await say('get the laptop for $1,200');
    expect(Store.s.threads.purchase.messages.some(m => m.card?.group === 'wish')).toBe(false);
  }, 30_000);

  it('with a confirmed plan, the card says the plan would need review, and confirming marks it', async () => {
    setup();
    await confirmPlan('D');
    expect(Store.s.plan.stale).toBeFalsy();
    await say('add a bike for $500 in June');
    const m = lastCard();
    expect((m.card.impact as string[]).some(l => l.startsWith($t('wish.impact.stale', { id: 'D', why: '' }).trim()))).toBe(true);
    await op(m, 'adjust-ok');
    expect(Store.s.plan.stale).toBeTruthy();
  }, 30_000);
});

describe('changing wishes and goals in the right panel', () => {
  it('previews a price and an education goal on a copy until confirmed', () => {
    setup();
    UI.wishEdit = true;
    let html = Panel.render(Store.s);
    expect(html).toContain('data-path="purchase.laptop.price"');
    expect(html).toContain('data-path="purchase.laptop.wantBy"');
    expect(html).toContain('data-path="cats.edu.target"');

    UI.draft = { 'purchase.laptop.price': 1500, 'cats.edu.target': 40000 };
    html = Panel.saveBar(Store.s);   // #145: the before/after list is in the save bar
    expect(html).toContain('data-k="save-bar"');
    expect(html).toContain($t('wish.label.price', { name: Store.s.purchases[0].name }));
    expect(html).toContain('$40,000');
    expect(Store.s.purchases[0].price).toBe(1800);   // only previewed
    expect(draftValue(Store.s, 'cats.edu.target')).toBeNull();

    const changes = draftChanges(UI.draft);
    expect(impactOf(Store.s, changes).join(' ')).toContain('$40,000');
    Store.set(s => applyAll(s, changes));
    expect(Store.s.purchases[0].price).toBe(1500);
    expect(Store.s.cats.edu.target).toBe(40000);
  });

  it('a later month for a planned purchase marks the confirmed plan for review', async () => {
    setup();
    await confirmPlan('D');
    const id = Store.s.purchases.find(p => p.status === 'planned' && !p.bought)!.id;
    const changes = draftChanges({ [`purchase.${id}.price`]: 9000 });
    expect(impactOf(Store.s, changes).join(' ')).toContain($t('wish.impact.stale', { id: 'D', why: '' }).trim());
  }, 30_000);

  it('new wishes get a unique id', () => {
    setup();
    const a = newWish(Store.s, { name: 'bike', price: 500, wantBy: null });
    Store.set(s => applyAll(s, [{ op: 'wish-add', item: a }]));
    const b = newWish(Store.s, { name: 'Bike', price: 600, wantBy: '2027-02' });
    expect(b.id).not.toBe(a.id);
    expect(a).toMatchObject({ flexible: true, wantBy: '2027-11' });
  });
});
