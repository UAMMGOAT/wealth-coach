/* DOC-01 (#28): bringing a spreadsheet in through the coach. Values wait on a card, nothing counts until the user
 * picks "Use" for it, a line that reads like an instruction is never applied by "Use all", and the panel says what's
 * waiting. Reading and applying themselves are covered in doc-import.test.ts. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { Panel } from '../src/legacy/panel';
import { App } from '../src/legacy/app';
import { Engine } from '../src/legacy/engine';
import { $t } from '../src/legacy/i18n';
import { SAMPLE_BUDGET, makeImportFlow, MAX_IMPORT_BYTES } from '../src/legacy/import-flow';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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
const msgs = () => Store.s.threads.overview.messages;
const flush = () => Coach.post('overview', []);
const card = () => [...msgs()].reverse().find(m => m.card?.type === 'import');
const op = async (o: string, arg?: string) => { const m = card(); Coach.cardOp({ dataset: { t: 'overview', m: m.id, op: o, arg } }); await flush(); };
const facts = () => Store.s.imports.at(-1).facts;
const byName = (n: string) => facts().find(f => f.name.startsWith(n));

async function importSample() {
  Coach.act('overview', 'import');
  await flush();
  expect(msgs().at(-1).chips.map(c => c.act)).toEqual(['import_pick', 'import_sample']);
  Coach.act('overview', 'import_sample');
  await flush();
}

describe('importing the sample file', () => {
  it('shows every value on a card and changes nothing until confirmed', async () => {
    setup();
    const income = Engine.cashflow(Store.s.profile).income;
    await importSample();
    expect(card()).toBeTruthy();
    expect(facts().every(f => f.status === 'pending')).toBe(true);
    expect(Engine.cashflow(Store.s.profile).income).toBe(income);
    expect(Panel.render(Store.s)).toContain($t('panel.profile.waiting', { n: facts().length }));
    const html = Cards.render(card().card, { id: 'overview' }, card());
    expect(html).toContain($t('card.import.where', { row: 2, col: 'C' }));
    expect(html).toContain($t('card.import.flag'));
  }, 30_000);

  it('"Use" writes one value with its source; "Skip" never applies it', async () => {
    setup();
    await importSample();
    await op('imp-ok', byName('My pay').id);
    expect(Store.s.profile.income.find(i => i.name === 'My pay (after tax)')).toMatchObject({ amount: 3400, source: { file: SAMPLE_BUDGET.file, row: 2 } });
    await op('imp-no', byName('Streaming').id);
    expect(Store.s.profile.fixed.some(i => i.name === 'Streaming')).toBe(false);
  }, 30_000);

  it('"Use all" leaves the line that reads like an instruction for its own decision', async () => {
    setup();
    await importSample();
    const flagged = facts().find(f => f.flagged);
    await op('imp-all');
    expect(flagged.status).toBe('pending');
    expect(facts().filter(f => !f.flagged).every(f => f.status === 'confirmed')).toBe(true);
    expect(card().card.done).toBeUndefined();
    await op('imp-no', flagged.id);
    expect(card().card.done).toBe('done');
    expect(msgs().some(m => m.text === $t('coach.imp.done', { ok: facts().length - 1, no: 1 }))).toBe(true);
    // nothing from the instruction's text became an item, and the card has no buttons left
    expect(Store.s.profile.daily.some(i => /ignore/i.test(i.name))).toBe(false);
    expect(Cards.render(card().card, { id: 'overview' }, card())).not.toContain('data-op=');
    expect(Panel.render(Store.s)).not.toContain('imp-waiting');
  }, 30_000);
});

describe('files that are refused', () => {
  const flow = () => { const post = vi.fn<(tid: string, m: Record<string, unknown>) => Promise<void>>(async () => {}); return { post, f: makeImportFlow({ post, recheckSoon: () => {} }) }; };
  const t = { id: 'overview' } as never;
  it('a file that isn’t .csv', () => {
    setup();
    const { post, f } = flow();
    expect(f.start(t, 'budget.xlsx', 'x')).toBeNull();
    expect(post.mock.calls[0][1]).toEqual({ text: $t('coach.imp.notCsv', { file: 'budget.xlsx' }) });
    expect(Store.s.imports).toEqual([]);
  });
  it('a file too big to be a monthly budget', () => {
    setup();
    const { f } = flow();
    expect(f.start(t, 'big.csv', 'a'.repeat(MAX_IMPORT_BYTES + 1))).toBeNull();
    expect(Store.s.imports).toEqual([]);
  });
  it('a file with no readable rows', () => {
    setup();
    const { post, f } = flow();
    expect(f.start(t, 'empty.csv', 'type,item,monthly amount\nsavings,Rainy day,100\n')).toBeNull();
    expect((post.mock.calls[0][1] as { text: string }).text).toBe($t('coach.imp.nothing', { file: 'empty.csv', n: 1 }));
  });
});
