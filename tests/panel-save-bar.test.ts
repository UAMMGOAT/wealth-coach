/* #145: right-panel edits wait in one save bar, in the plan column's footer, and are saved together. Changing several
 * values pops no confirmation card up in the panel; "Save changes" writes them all at once and closes the editors. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { Coach } from '../src/legacy/coach';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.draft = {}; UI.profileEdit = false; UI.wishEdit = false; });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(U, 'toast').mockImplementation(() => () => {});
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  vi.spyOn(Coach, 'recheckSoon').mockImplementation(() => {});
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); });
}
const click = (action: string) => App.handleAction({ dataset: { action } } as unknown as Element);
const bar = () => Panel.saveBar(Store.s);

describe('the save bar in the plan column', () => {
  it('is there as soon as an editor opens, and changing values adds nothing to the panel itself', () => {
    setup();
    UI.profileEdit = true;
    expect(bar()).toContain($t('panel.draft.hint'));
    expect(bar()).toMatch(/data-action="draft-ok" disabled/);
    expect(bar()).not.toContain('data-action="draft-cancel"');

    UI.draft = { 'income.0.amount': 3500, 'fixed.0.amount': 1500 };
    // the panel only marks the changed fields and previews the numbers; no card is put above the fields being edited
    const panel = Panel.render(Store.s);
    expect(panel.match(/ed-row ed-changed/g)).toHaveLength(2);
    expect(panel).not.toContain('sec-draft');
    expect(panel).not.toContain('save-bar');
    expect(bar()).toContain($t('panel.draft.count', { n: 2 }));
    expect(bar()).not.toMatch(/data-action="draft-ok" disabled/);
    expect(bar()).toContain('data-action="draft-cancel"');
    // what changes and the impact are one click away
    expect(bar()).toContain($t('panel.draft.review'));
    expect(bar()).toContain($t('panel.draft.impact'));
    expect(bar()).toContain('$3,500');
    expect(Store.s.profile.income[0].amount).toBe(3300);   // only previewed
  });

  it('shows for changes made outside an editor too (the monthly split), and not at all when nothing waits', () => {
    setup();
    expect(bar()).toBe('');
    UI.draft = { 'alloc.ef': 300 };
    expect(bar()).toContain($t('panel.draft.count', { n: 1 }));
  });

  it('Save changes writes the profile and goal changes at once and closes both editors', () => {
    setup();
    UI.profileEdit = true;
    UI.wishEdit = true;
    UI.draft = { 'income.0.amount': 3500, 'purchase.laptop.price': 1500, 'cats.edu.target': 40000 };
    click('draft-ok');
    expect(Store.s.profile.income[0].amount).toBe(3500);
    expect(Store.s.purchases.find(p => p.id === 'laptop')?.price).toBe(1500);
    expect(Store.s.cats.edu.target).toBe(40000);
    expect([UI.draft, UI.profileEdit, UI.wishEdit]).toEqual([{}, false, false]);
    expect(U.toast).toHaveBeenCalledWith($t('panel.draft.done'));
    expect(bar()).toBe('');
  });

  it('an invalid change still can’t be saved and stays open to fix; Discard drops everything and closes the editor', () => {
    setup();
    UI.profileEdit = true;
    UI.draft = { 'income.0.amount': 3500, 'fixed.0.amount': null };   // a known amount can't be cleared
    click('draft-ok');
    expect(U.toast).toHaveBeenCalledWith($t('dataQuality.required'));
    expect(Store.s.profile.income[0].amount).toBe(3300);
    expect(UI.profileEdit).toBe(true);
    expect(Object.keys(UI.draft)).toHaveLength(2);

    click('draft-cancel');
    expect([UI.draft, UI.profileEdit]).toEqual([{}, false]);
    expect(Store.s.profile.income[0].amount).toBe(3300);
    expect(Store.s.profile.fixed[0].amount).toBe(1450);
  });
});
