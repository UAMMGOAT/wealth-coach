/* #87: change the user's age, the household, the child's age, who relies on the income and how steady it is.
 * Like every profile change these are previewed on a copy and only written when the user confirms. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { DATA } from '../src/legacy/data';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { U } from '../src/legacy/util';
import { applyAll, draftChanges, draftValue, impactOf, parseAbout, withAll } from '../src/legacy/wishes';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.draft = {}; UI.profileEdit = false; });

function setup() {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(App, 'points').mockImplementation(() => true);
  vi.spyOn(App, 'showTab').mockImplementation(() => {});
  Store.init();
  const s = confirmedFamily();
  s.onboarded = true;
  Store.set(st => { Object.assign(st, s); });
}

describe('reading what the user typed', () => {
  it('takes whole-number ages in range, a known option, and a household description', () => {
    expect(parseAbout('user.age', '41')).toBe(41);
    expect(parseAbout('user.age', '15')).toBeUndefined();
    expect(parseAbout('user.age', '40.5')).toBeUndefined();
    expect(parseAbout('user.age', '')).toBeUndefined();
    expect(parseAbout('kidAge', '0')).toBe(0);
    expect(parseAbout('kidAge', '18')).toBeUndefined();
    expect(parseAbout('kidAge', ' ')).toBeNull();          // no child is an answer
    expect(parseAbout('ef.family', 'sole')).toBe('sole');
    expect(parseAbout('ef.family', 'grandparents')).toBeUndefined();
    expect(parseAbout('ef.stability', 'volatile')).toBe('volatile');
    expect(parseAbout('household', '  Me and two kids ')).toBe('Me and two kids');
    expect(parseAbout('household', '   ')).toBeUndefined();
    expect(parseAbout('accounts.ef', '100')).toBeUndefined();
  });
});

describe('previewing and confirming', () => {
  it('the editor shows the fields, and a draft is only a preview until confirmed', () => {
    setup();
    UI.profileEdit = true;
    let html = Panel.render(Store.s);
    for (const path of ['user.age', 'household', 'kidAge', 'ef.family', 'ef.stability']) expect(html).toContain(`data-path="${path}"`);

    UI.draft = { kidAge: null, 'ef.family': 'sole', 'user.age': 40 };
    html = Panel.saveBar(Store.s);   // #145: the before/after list is in the save bar
    expect(html).toContain('data-k="save-bar"');
    expect(html).toContain($t('panel.editor.about.noKid'));
    expect(html).toContain(DATA.FAMILY.sole.label);
    expect(Store.s.profile.kidAge).toBe(6);
    expect(Store.s.user.age).toBe(34);
    expect(draftValue(Store.s, 'user.age')).toBe(34);

    Store.set(s => applyAll(s, draftChanges(UI.draft)));
    expect(Store.s.profile.kidAge).toBeNull();
    expect(Store.s.profile.ef.family).toBe('sole');
    expect(Store.s.user.age).toBe(40);
  });

  it('a child’s new age changes the education years; no child hides the education fund', () => {
    const s = confirmedFamily();
    const older = draftChanges({ kidAge: 10 });
    expect(impactOf(s, older).join('\n')).toContain('your child is 10, so 8 years to save');
    expect(Engine.eduPlan(withAll(s, older), null).years).toBe(8);

    const none = draftChanges({ kidAge: null });
    expect(impactOf(s, none)).toContain($t('wish.impact.noKid'));
    expect(Engine.goals(withAll(s, none)).map(g => g.id)).not.toContain('edu');
  });

  it('a new age changes the years to a retirement age that is set', () => {
    const s = confirmedFamily();
    s.cats.retire.age = 65;
    const lines = impactOf(s, draftChanges({ 'user.age': 44 }));
    const r = Engine.retirePlan(withAll(s, draftChanges({ 'user.age': 44 })), 65);
    expect(r.years).toBe(21);
    expect(lines).toContain($t('wish.impact.retire', { age: 65, proj: U.money(r.proj), now: U.money(s.profile.alloc.retire) }));
  });

  it('less steady income or more people relying on it raises the suggested emergency fund', () => {
    const s = confirmedFamily();
    s.profile.ef.months = null;   // the suggestion, not a number the user picked
    const before = Engine.ef(s.profile).target;
    expect(Engine.ef(withAll(s, draftChanges({ 'ef.stability': 'volatile' })).profile).target).toBeGreaterThan(before);
    expect(Engine.ef(withAll(s, draftChanges({ 'ef.family': 'sole' })).profile).target).toBeGreaterThan(before);
  });

  it('nothing changes in the state until the changes are applied', () => {
    const s = confirmedFamily(), before = JSON.stringify(s);
    impactOf(s, draftChanges({ 'user.age': 50, kidAge: 2, household: 'Just us', 'ef.stability': 'variable' }));
    expect(JSON.stringify(s)).toBe(before);
  });
});
