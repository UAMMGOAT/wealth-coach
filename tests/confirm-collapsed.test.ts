/* #98: a handled confirmation card shrinks to its outcome instead of still asking for an OK */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { App } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); st.threads.purchase = DATA.newThread('purchase'); st.threadOrder.push('purchase'); });
}

describe('confirmed card', () => {
  it('after Confirm & save it shows the outcome, not the request', async () => {
    setup();
    await Coach.post('purchase', { card: { type: 'confirm', what: 'purchase', sc: 'D', remindAt: '2026-12-01T20:00:00Z' } });
    const m = Store.s.threads.purchase.messages.at(-1);
    expect(Cards.render(m.card, { id: 'purchase' }, m)).toContain($t('card.confirm.title'));
    Coach.cardOp({ dataset: { t: 'purchase', m: m.id, op: 'confirm' } });
    await Coach.post('purchase', []);
    const html = Cards.render(m.card, { id: 'purchase' }, m);
    expect(m.card.done).toBe('confirmed');
    expect(html).not.toContain($t('card.confirm.title'));
    expect(html).toContain($t('card.done.confirmed'));
    expect(html).toContain($t('card.confirm.savedPurchase', { id: 'D' }));
    expect(html).not.toContain('task-preview');
    expect(html).not.toContain('data-op=');
  });

  it('a replaced card says so and shows nothing to act on', () => {
    setup();
    const html = Cards.render({ type: 'confirm', what: 'purchase', sc: 'B', remindAt: '2026-12-01T20:00:00Z', done: 'superseded' }, { id: 'purchase' }, { id: 'm1' });
    expect(html).toContain($t('card.done.superseded'));
    expect(html).not.toContain($t('card.confirm.title'));
    expect(html).not.toContain('<input');
  });
});
