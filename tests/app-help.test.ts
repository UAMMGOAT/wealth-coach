/* #89: the AI coach answers questions about the app from app_help, not from guesses.
 * The guide quotes labels from en.js and reads live facts from the state; these tests keep it honest: every quoted
 * label exists, the facts follow the state, it fits in one tool result, and it can't vouch for a money amount.
 */
import { describe, expect, it } from 'vitest';
import { DATA } from '../src/legacy/data';
import { $t } from '../src/legacy/i18n';
import { confirmRuleChange, memoryRevision, rememberRule } from '../src/legacy/memory';
import { setSegments } from '../src/legacy/segments';
import type { State } from '../src/legacy/types';
import { appHelp } from '../src/agent/app-help';
import { numbersIn } from '../src/agent/numbers';
import { runTool } from '../src/agent/tools';
import { HELP_TOPICS, TOOLS, parseToolInput } from '../shared/tools';
import { LIMITS } from '../shared/coach-api';
import { SYSTEM_PROMPT } from '../server/prompt';
import { confirmedFamily } from './fixtures/family';

const text = (x: unknown) => JSON.stringify(x);
const section = (s: State, topic: (typeof HELP_TOPICS)[number]) => appHelp(s, topic).sections[0];

describe('app_help: the tool', () => {
  it('only reads, and takes an optional topic from a fixed list', () => {
    expect(TOOLS.app_help.level).toBe('auto');
    expect('error' in parseToolInput('app_help', {})).toBe(false);
    expect('error' in parseToolInput('app_help', { topic: 'points' })).toBe(false);
    expect('error' in parseToolInput('app_help', { topic: 'bank-sync' })).toBe(true);
  });

  it('the system prompt tells the model to use it and not to invent features', () => {
    expect(SYSTEM_PROMPT).toMatch(/call app_help/);
    expect(SYSTEM_PROMPT).toMatch(/doesn't describe a feature, the app doesn't have it/);
  });

  it('shows in the activity line which part of the guide it read', () => {
    const o = runTool('app_help', { topic: 'points' }, { state: confirmedFamily(), assume: null });
    expect(o.trace).toEqual({ k: 'read', label: $t('agent.tr.help'), detail: $t('agent.tr.helpDetail.points') });
    expect(o.cards).toBeUndefined();
    const all = runTool('app_help', {}, { state: confirmedFamily(), assume: null });
    expect(all.trace?.detail).toBe($t('agent.tr.helpDetail.all'));
    for (const t of HELP_TOPICS) expect($t(`agent.tr.helpDetail.${t}`), t).not.toMatch(/^agent\./);
  });
});

describe('app_help: what it says', () => {
  it('covers every topic when no topic is given; one topic otherwise, with the others named', () => {
    const s = confirmedFamily();
    expect(appHelp(s).sections.map(x => x.topic)).toEqual([...HELP_TOPICS]);
    const one = appHelp(s, 'tasks');
    expect(one.sections.map(x => x.topic)).toEqual(['tasks']);
    expect(one.other_topics).toHaveLength(HELP_TOPICS.length - 1);
    expect(appHelp(s).other_topics).toBeUndefined();
  });

  it('always says what the app can’t do: money, banks, filing, products, notifications', () => {
    const no = appHelp(confirmedFamily(), 'room').not_in_the_app.join(' ');
    for (const re of [/transfers/, /Connecting to a bank/, /Filing taxes/, /recommending specific products/, /push notifications/, /points for cash/]) expect(no).toMatch(re);
  });

  it('every label it quotes exists in the interface copy', () => {
    const s = confirmedFamily();
    setSegments(s, ['starter', 'family']);
    const all = text(appHelp(s));
    // a missing key comes back from $t as the key itself, e.g. “panel.profile.titel”
    expect(all.match(/“[a-zA-Z]+(?:\.[\w-]+)+”/g)).toBeNull();
    expect(all).not.toMatch(/\{\w+\}/);   // no placeholder left unfilled
    for (const label of [$t('panel.profile.title'), $t('panel.profile.edit'), $t('panel.tasks.add'), $t('panel.tasks.export'), $t('room.dressUp'), $t('calc.ui.title'), $t('card.confirm.ok'), $t('app.reset'),
      $t('panel.editor.about.title'), $t('panel.start.change'), $t('coach.start.pick.blank'), $t('card.memory.manage')]) {
      expect(all).toContain(`“${label}”`);
    }
  });

  it('the profile: “About you”, and where the numbers started, as the right-hand panel shows it (#86, #87)', () => {
    const s = confirmedFamily();
    const startLine = (x: State) => section(x, 'profile').how.find(h => h.includes(`“${$t('panel.start.change')}”`));
    expect(section(s, 'profile').how.join(' ')).toContain(`“${$t('panel.editor.about.title')}”`);
    expect(startLine(s)).toContain(`“${$t('panel.start.label', { name: $t('panel.start.name.family') })}”`);
    s.sample = 'blank';
    expect(startLine(s)).toContain(`“${$t('panel.start.label', { name: $t('panel.start.name.blank') })}”`);
    expect(startLine(s)).toMatch(/only during the opening questions/);
  });

  it('rules: every change is confirmed first; “Your rules” pauses or deletes one, and paused rules are listed (#40)', () => {
    const s = confirmedFamily();
    const how = section(s, 'coach').how.join(' ');
    expect(how).toMatch(/shows a confirmation card first/);
    expect(how).toContain(`“${$t('card.memory.manage')}”`);
    expect(how).toMatch(/pause .* delete/);
    confirmRuleChange(s, 'no-ef-cut', 'enable', { thread: 'purchase', message: 'm1' }, memoryRevision(s));
    confirmRuleChange(s, 'no-ef-cut', 'disable', { thread: 'overview', message: 'm2' }, memoryRevision(s));
    expect(section(s, 'coach').now).toMatchObject({ rules_on: [], rules_paused: [$t('memory.rule.no-ef-cut')] });
  });

  it('points: the balance, how to earn them and what each decor item costs, from the same data as the room', () => {
    const s = confirmedFamily();
    s.points = 70;
    s.decor.owned = ['plant'];
    const p = section(s, 'points');
    expect(p.now?.point_count).toBe(70);
    expect(p.now?.earn).toHaveLength(DATA.POINT_RULES.length);
    const decor = p.now?.decor as string[];
    expect(decor).toHaveLength(DATA.DECOR.length);
    expect(decor[0]).toMatch(/Cactus: 40 points \(owned, in the room\)/);
    expect(decor[1]).toMatch(/Sage rug: 60 points \(can redeem now\)/);
    expect(decor[2]).toMatch(/Floor lamp: 80 points \(needs 10 more\)/);
    expect(p.how.join(' ')).toMatch(/can’t be exchanged for cash/);
  });

  it('the room: counts the wishes still on the list; the kid’s drawing only when there is a child', () => {
    const s = confirmedFamily();
    s.purchases.find(p => p.id === 'robot')!.status = 'dropped';
    let things = section(s, 'room').now?.things_to_tap as string[];
    expect(things.filter(t => t.includes($t('room.wishWall')))).toEqual([expect.stringMatching(/each purchase wish \(2 now\)/)]);
    expect(things.some(t => t.includes($t('room.drawing')))).toBe(true);
    s.profile.kidAge = null;
    things = section(s, 'room').now?.things_to_tap as string[];
    expect(things.some(t => t.includes($t('room.drawing')))).toBe(false);
  });

  it('adding a wish: through the coach or the purchase list, never a button the panel doesn’t have', () => {
    const w = section(confirmedFamily(), 'wishes').how.join(' ');
    expect(w).toMatch(/tells the coach the item, its price and when/);
    expect(w).toMatch(/right-hand panel has no add button/);
    expect(w).toContain(`“${$t('card.pu.add')}”`);
  });

  it('the guide and the coach settings follow what the user chose', () => {
    const s = confirmedFamily();
    expect(section(s, 'planning').now?.guide).toBe('none');
    setSegments(s, ['starter']);
    expect(section(s, 'planning').now?.guide).toEqual([$t('coach.seg.name.starter')]);
    rememberRule(s, 'no-ef-cut', { thread: 'purchase', message: 'm1' });
    expect(section(s, 'coach').now?.rules_on).toEqual([$t('memory.rule.no-ef-cut')]);
  });

  // The whole guide is about 11,800 characters, close to this margin: the next feature should shorten something too.
  // The server refuses a tool result over LIMITS.blockText, and then the page falls back to the rule-based coach.
  // It mustn't grow with the user's data.
  it('fits in one tool result with room to spare, even with a long wish list', () => {
    const s = confirmedFamily();
    const before = text(appHelp(s)).length;
    for (let i = 0; i < 20; i++) s.purchases.push({ ...s.purchases[0], id: `p${i}`, name: `Something with a longish name ${i}` });
    expect(text(appHelp(s)).length).toBeLessThan(LIMITS.blockText * 0.6);
    expect(text(appHelp(s)).length - before).toBeLessThan(10);
  });

  it('holds no money amounts, so it can never vouch for a figure in the coach’s reply', () => {
    const s = confirmedFamily();
    s.points = 75;
    expect([...numbersIn(appHelp(s))]).toEqual([]);
  });
});
