/* UI restyle (2026-11): the decor shop is folded until asked for, and the plan column opens its summary sections
 * on a first visit. Both are defaults only: the shop keeps its items in the page, and a saved layout always wins. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UI } from '../src/legacy/app';
import { Store } from '../src/legacy/store';
import { Room } from '../src/legacy/room';
import { Panel } from '../src/legacy/panel';
import { DEFAULT_EXPANDED, PANEL_IDS, ViewPrefs } from '../src/legacy/ui-preferences';
import { confirmedFamily } from './fixtures/family';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); UI.shopOpen = false; });

function load() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Store.init();
  Store.set(s => { Object.assign(s, confirmedFamily()); s.onboarded = true; });
  return Store.s;
}

describe('room: the decor shop', () => {
  it('is folded by default, with its heading as the toggle and its items still in the page', () => {
    const html = Room.render(load());
    expect(html).toMatch(/data-action="shop-toggle" aria-expanded="false" aria-controls="decorShop"/);
    expect(html).toMatch(/<div class="shop" id="decorShop" hidden>/);
    expect(html).toContain('data-action="decor-buy"');
    expect(html).toContain('data-action="points-rules"');   // how to earn points stays outside the fold
  });

  it('shows the items once it is opened', () => {
    const s = load();
    UI.shopOpen = true;
    const html = Room.render(s);
    expect(html).toMatch(/data-action="shop-toggle" aria-expanded="true"/);
    expect(html).toMatch(/<div class="shop" id="decorShop">/);
  });
});

describe('plan column: which sections start open', () => {
  it('opens the numbers, the goals and the tasks on a first visit', () => {
    expect(DEFAULT_EXPANDED.every(id => PANEL_IDS.includes(id))).toBe(true);
    expect(ViewPrefs.expanded).toEqual(DEFAULT_EXPANDED);
    const html = Panel.render(load());
    for (const id of DEFAULT_EXPANDED) expect(html, id).toMatch(new RegExp(`id="panel-body-${id}">`));
    expect(html).toMatch(/id="panel-body-alloc" hidden>/);
  });

  it('keeps a saved layout, including one with every section closed', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ expanded: [] }), setItem: () => {} });
    const closed = await import('../src/legacy/ui-preferences');
    expect(closed.ViewPrefs.expanded).toEqual([]);
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ expanded: ['alloc', 'not-a-section'] }), setItem: () => {} });
    const one = await import('../src/legacy/ui-preferences');
    expect(one.ViewPrefs.expanded).toEqual(['alloc']);
  });
});
