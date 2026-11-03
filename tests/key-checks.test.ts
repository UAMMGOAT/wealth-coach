/* NUM-02 (#23): a review names at most three numbers to check first, each with its kind and the reason. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { BUDGET_CSV, BUDGET_FILE } from './fixtures/budget';
import { Engine } from '../src/legacy/engine';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { explainCalc } from '../src/legacy/calc-explain';
import { keyChecks, MAX_KEY_CHECKS } from '../src/legacy/key-checks';
import { addImport, readBudgetCsv } from '../src/legacy/doc-import';
import { latestDecision, reconcileDecision, recordDecision } from '../src/legacy/decision-log';
import type { State } from '../src/legacy/types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function confirmD(s: State) {
  const x = Engine.scenarios(s).list.find(v => v.id === 'D');
  s.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  s.purchases.forEach(p => { const i = x.items.find(v => v.id === p.id); if (i) { p.status = 'planned'; p.plannedMonth = i.month; p.plannedPrice = i.price; } });
  recordDecision(s, 'purchase-plan', { id: 'confirm:m1' });
  return s;
}

describe('picking the numbers', () => {
  it('nothing changed: income and the biggest planned price, each with its kind and a reason', () => {
    const s = confirmedFamily();
    const k = keyChecks(s);
    expect(k.map(x => [x.kind, x.label])).toEqual([['confirmed', 'income'], ['estimate', 'price']]);
    expect(k[1].params.name).toBe('Family trip');
    for (const x of k) {
      expect($t(`card.keyChecks.why.${x.why}`, { reason: '' })).not.toContain('card.keyChecks');
      // amounts the app can explain keep their calcRef
      expect(explainCalc(s, x.ref).status).toBe('ok');
    }
  });

  it('income drops after a plan: the forecast that moved most comes first, with what it was', () => {
    const s = confirmD(confirmedFamily());
    s.profile.income[0].amount -= 300;
    const k = keyChecks(s, reconcileDecision(s, latestDecision(s)).results);
    expect(k).toHaveLength(MAX_KEY_CHECKS);
    expect(k[0]).toMatchObject({ kind: 'forecast', value: '2027-09', was: '2027-04' });
    expect(k[0].params.reason).toBe($t('log.why.income', { a: '$6,000', b: '$5,700' }));
  });

  it('values from a file waiting for an OK come first, and there are never more than three, one of each kind', () => {
    const s = confirmD(confirmedFamily());
    s.profile.income[0].amount -= 300;
    addImport(s, readBudgetCsv(s, BUDGET_FILE, BUDGET_CSV, 'imp1'));
    const k = keyChecks(s, reconcileDecision(s, latestDecision(s)).results);
    expect(k.map(x => x.kind)).toEqual(['pending', 'forecast', 'confirmed']);
    expect(k[0].params.file).toBe(BUDGET_FILE);
    expect(new Set(k.map(x => x.kind)).size).toBe(k.length);
  });
});

describe('in the monthly review', () => {
  it('the review posts the card after the plan check-in; amounts open their explanation', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.spyOn(App, 'points').mockImplementation(() => true);
    Store.init();
    const s = confirmD(confirmedFamily());
    s.onboarded = true;
    s.profile.income[0].amount -= 300;
    Store.set(st => { Object.assign(st, s); st.threads.review = DATA.newThread('review'); st.threadOrder.push('review'); });
    Coach.act('review', 'restart');
    await Coach.post('review', []);
    const ms = Store.s.threads.review.messages;
    const i = ms.findIndex(m => m.card?.type === 'keychecks');
    expect(i).toBeGreaterThan(ms.findIndex(m => m.card?.type === 'reconcile'));
    const m = ms[i];
    expect(m.text).toBe($t('coach.rv.checks', { n: 3 }));
    const html = Cards.render(m.card, { id: 'review' }, m);
    expect(html).toContain($t('card.keyChecks.title'));
    expect(html).toContain($t('card.keyChecks.kind.forecast'));
    expect(html).toContain($t('card.keyChecks.was', { was: 'Apr 2027' }));
    expect(html).toContain('data-ref="cf.income@');
  }, 30_000);
});
