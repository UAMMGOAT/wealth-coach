/* NUM-01 (#20): amounts on the cards and in the right panel open their explanation.
 * Every linked amount explains to the value it shows (with the card's assumptions, for AI cards);
 * the cards on the demo path leave no amount unlinked except the ones listed; the popover shows the formula,
 * inputs, assumptions and as-of date, and escapes everything that comes from the user. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Cards } from '../src/legacy/cards';
import { Panel } from '../src/legacy/panel';
import { DATA } from '../src/legacy/data';
import { U } from '../src/legacy/util';
import { calcRef } from '../src/legacy/calc-ref';
import { explainCalc, type CalcExplanation } from '../src/legacy/calc-explain';
import { cardContext, explainHTML, htmlFormat } from '../src/legacy/calc-ui';
import { addImport, confirmFact, readBudgetCsv } from '../src/legacy/doc-import';
import type { Assumptions, State } from '../src/legacy/types';
import { confirmedFamily } from './fixtures/family';
import { BUDGET_CSV, BUDGET_FILE } from './fixtures/budget';

afterEach(() => vi.unstubAllGlobals());

function load(s: State) {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Store.init();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); });
}
function confirmD(s: State) {
  const x = Engine.scenarios(s).list.find(v => v.id === 'D');
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  return s;
}

let seq = 0;
/** Put a card in the purchase topic, as the page holds it, and render it */
function render(card: { type: string } & Record<string, unknown>): string {
  const tid = 'purchase', mid = `m${++seq}`;
  Store.set(s => {
    if (!s.threads[tid]) { s.threads[tid] = DATA.newThread(tid); s.threadOrder.push(tid); }
    s.threads[tid].messages.push({ id: mid, role: 'coach', card: structuredClone(card) });
  });
  const t = Store.s.threads[tid];
  return Cards.render(t.messages.find(m => m.id === mid).card, t, t.messages.find(m => m.id === mid));
}

const LINK = /<button type="button" class="calc-num" data-action="calc" data-ref="([^"]+)"(?: data-t="([^"]*)" data-m="([^"]*)")?[^>]*>([\s\S]*?)<\/button>/g;
const links = (html: string) => [...html.matchAll(LINK)].map(m => ({ ref: m[1], t: m[2], m: m[3], text: m[4] }));

const shown = (x: CalcExplanation) => (x.unit === 'CAD' ? U.money(Number(x.value)) : Engine.doneText(x.value));

/** Every linked amount explains to what it shows, against the state it was worked out from */
function checkLinks(html: string) {
  const found = links(html);
  for (const l of found) {
    const x = explainCalc(cardContext(l.t, l.m).state, l.ref);
    expect(x.status, `${l.ref} shown as ${l.text}`).toBe('ok');
    expect(l.text.toLowerCase(), l.ref).toBe(shown(x).toLowerCase());
  }
  return found;
}
/** Amounts left as plain text, outside charts (NUM-02) and attributes (tooltips, labels) */
const unlinked = (html: string) => [...html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(LINK, '').replace(/<[^>]+>/g, ' ')
  .matchAll(/−?\$[\d,]+/g)].map(m => m[0]);

const REMIND = '2026-12-20T09:00:00Z';
const tripFirst: Assumptions = { urgency: 'trip', priority: ['trip', 'laptop', 'robot'] };

describe('amounts on the demo-path cards open their explanation', () => {
  // Plain on purpose (listed in DECISIONS): the purchase fund once the car loan ends ($1,100) has no calcRef yet,
  // nor do the car loan left to pay (−$9,600) and the reduced emergency saving while a plan's cut lasts ($400).
  const cases: [string, () => State, { type: string } & Record<string, unknown>, string[]][] = [
    ['purchase list', confirmedFamily, { type: 'purchases' }, []],
    ['option comparison', confirmedFamily, { type: 'scenarios' }, []],
    ['option comparison, trip first (AI card)', confirmedFamily, { type: 'scenarios', assume: tripFirst }, []],
    ['cash flow of D', confirmedFamily, { type: 'cashflow', sc: 'D' }, ['$1,100']],
    ['cash flow of C, trip first (AI card)', confirmedFamily, { type: 'cashflow', sc: 'C', assume: tripFirst }, ['$1,100']],
    ['confirm D', confirmedFamily, { type: 'confirm', what: 'purchase', sc: 'D', remindAt: REMIND }, []],
    ['confirm the emergency fund', confirmedFamily, { type: 'confirm', what: 'ef', remindAt: REMIND }, []],
    ['emergency fund', confirmedFamily, { type: 'ef' }, []],
    ['emergency fund gap', confirmedFamily, { type: 'gap' }, []],
    ['emergency fund gap, D confirmed', () => confirmD(confirmedFamily()), { type: 'gap' }, ['$400']],
    ['shared profile', confirmedFamily, { type: 'profile' }, ['−$9,600']],
  ];
  for (const [name, make, card, plain] of cases) {
    it(name, () => {
      load(make());
      const html = render(card);
      expect(checkLinks(html).length, name).toBeGreaterThan(0);
      expect(unlinked(html), name).toEqual(plain);
    });
  }

  it('the demo numbers: $600 short, $4,200 available, D saves $100 less a month', () => {
    load(confirmedFamily());
    const texts = (html: string) => links(html).map(l => `${l.text} ${l.ref.split('@')[0]}`);
    expect(texts(render({ type: 'purchases' }))).toEqual(expect.arrayContaining(['$4,200 ind.available', '$4,800 ind.total', '$600 ind.short']));
    expect(texts(render({ type: 'scenarios' }))).toEqual(expect.arrayContaining(['$600 sc.A.short', '$100 sc.D.cut', '$600 sc.D.paused', '$1,200 sc.C.item.laptop.price', '$600 sc.C.item.laptop.saving', '$11,100 ef.target']));
  });

  it('amounts on an AI card are explained with that card’s assumptions', () => {
    load(confirmedFamily());
    const found = links(render({ type: 'scenarios', assume: tripFirst }));
    expect(found.every(l => l.t === 'purchase' && l.m)).toBe(true);
    // the same ref against the state without the assumption has different inputs: it reads as stale, not as another number
    const short = found.find(l => l.ref.startsWith('sc.A.short@'));
    expect(explainCalc(Store.s, short.ref).status).toBe('stale');
    expect(explainCalc(cardContext(short.t, short.m).state, short.ref).status).toBe('ok');
  });

  it('the right panel links its numbers, but not while a profile edit is previewed', () => {
    load(confirmD(confirmedFamily()));
    const found = checkLinks(Panel.render(Store.s));
    const keys = found.map(l => l.ref.split('@')[0]);
    expect(keys).toEqual(expect.arrayContaining(['cf.income', 'cf.spend', 'cf.free', 'cf.fixed', 'cf.daily', 'cf.debt', 'alloc.remainder', 'fact.profile.accounts.checking', 'fact.profile.alloc.ef']));
  });

  it('names from the user stay text in the option sentences', () => {
    const s = confirmedFamily(), D = Engine.scenarios(s).list.find(x => x.id === 'D');
    const name = '<img src=x onerror=alert(1)>';
    const late = { ...D, late: [{ name, month: '2027-06' }], never: [{ name }], reduced: [{ name, cheaperNote: name, basePrice: 900, price: 700 }] };
    const html = Engine.consOf(late, s.profile, htmlFormat()).join('');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; pushed to Jun 2027');
    // the made-up cheaper item has no ref, so its saving stays plain text
    expect(links(html).map(l => l.text)).toEqual(['$100', '$600']);
    expect(unlinked(html)).toEqual(['$200']);
  });
});

describe('the engine writes each sentence once', () => {
  it('cons with the plain format are the text the model gets', () => {
    for (const s of [confirmedFamily(), confirmD(confirmedFamily())]) {
      for (const x of Engine.scenarios(s).list) expect(Engine.consOf(x, s.profile)).toEqual(x.cons);
    }
  });
});

describe('the explanation popover', () => {
  it('shows the value, formula, inputs with where they come from, and the as-of date', () => {
    const s = confirmedFamily(), A = Engine.scenarios(s).list.find(x => x.id === 'A');
    const html = explainHTML(explainCalc(s, A.refs.short), { factRef: path => calcRef(`fact.${path}`, s) });
    expect(html).toContain('Option A: shortfall');
    expect(html).toContain('<b>$600</b>');
    expect(html).toContain('Purchases + monthly fees − money available for them, in Apr 2027');
    expect(html).toContain('Worked out from');
    expect(html).toContain('Your figure');
    expect(html).toContain('As of Oct 27');
    expect(html).toContain('engine-2026.11.5-assets');
    // the three prices it used open on their own
    expect(links(html).map(l => l.ref.split('@')[0])).toEqual(expect.arrayContaining(['fact.purchases.laptop.price', 'fact.purchases.trip.price', 'fact.purchases.robot.price']));
    expect(html).not.toContain('calc-back');
    expect(explainHTML(explainCalc(s, A.refs.short), { back: true })).toContain('calc-back');
  });

  it('shows the card’s assumption', () => {
    const s = Engine.withAssumptions(confirmedFamily(), tripFirst);
    const html = explainHTML(explainCalc(s, calcRef('sc.D.cut', s)), { assume: 'Assumes ✈️ Family trip comes first, as you said.' });
    expect(html).toContain('Option D: saved less into the emergency fund each month');
    expect(html).toContain('Assumes ✈️ Family trip comes first');
  });

  it('says so when a number changed, is unknown, or misses data', () => {
    const s = confirmedFamily();
    expect(explainHTML(explainCalc(s, 'sc.A.short@zzzz'))).toContain('Changed since it was shown');
    expect(explainHTML(explainCalc(s, calcRef('no.such.number', s)))).toContain('No explanation');
    s.profile.accounts.checking = null;
    const x = explainCalc(s, calcRef('fact.profile.accounts.checking', s));
    expect(x.status).toBe('needs_info');
    expect(explainHTML(x)).toContain('Details missing');
  });

  it('escapes names from the user', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot').name = '<img src=x onerror=alert(1)>';
    const html = explainHTML(explainCalc(s, calcRef('ind.total', s)));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('figures the user gave', () => {
  it('a value confirmed from a spreadsheet shows the file, row and column (DOC-01)', () => {
    const s = confirmedFamily();
    const batch = readBudgetCsv(s, BUDGET_FILE, BUDGET_CSV, 'imp1');
    addImport(s, batch);
    const pay = batch.facts.find(f => f.group === 'income' && f.matches);
    expect(confirmFact(s, pay.id)).toBe(true);
    const i = s.profile.income.findIndex(x => x.id === pay.matches);
    const x = explainCalc(s, calcRef(`fact.profile.income.${i}.amount`, s));
    expect(x.status).toBe('ok');
    expect(x.kind).toBe('fact');
    expect(x.value).toBe(pay.value);
    expect(x.notes.join(' ')).toContain(`From ${BUDGET_FILE}, row ${pay.source.row}, column ${pay.source.column}`);
  });

  it('a monthly saving is a choice, a price is a figure', () => {
    const s = confirmedFamily();
    expect(explainCalc(s, calcRef('fact.profile.alloc.edu', s))).toMatchObject({ status: 'ok', kind: 'setting', value: 300 });
    expect(explainCalc(s, calcRef('fact.purchases.laptop.price', s))).toMatchObject({ status: 'ok', kind: 'fact', value: 1800 });
    expect(explainCalc(s, calcRef('fact.profile.nothing', s)).status).toBe('unknown');
  });
});
