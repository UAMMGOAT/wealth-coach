/* Retired CSV controls stay inaccessible; parser validation remains covered for saved data. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmedFamily } from './fixtures/family';
import { Store } from '../src/legacy/store';
import { Coach } from '../src/legacy/coach';
import { Cards } from '../src/legacy/cards';
import { Panel } from '../src/legacy/panel';
import { App, UI } from '../src/legacy/app';
import { ViewPrefs } from '../src/legacy/ui-preferences';
import { renderTransactions } from '../src/legacy/reconciliation-flow';
import { renderCgeb } from '../src/legacy/cgeb-flow';
import { $t } from '../src/legacy/i18n';
import { makeImportFlow, MAX_IMPORT_BYTES } from '../src/legacy/import-flow';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); UI.profileEdit = false; ViewPrefs.expanded = []; });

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
describe('CSV import entry points are retired', () => {
  it('opens manual profile editing without creating an import or changing financial data', () => {
    setup();
    vi.spyOn(App, 'render').mockImplementation(() => {});
    const before = structuredClone(Store.s.profile);
    Coach.act('overview', 'import');
    expect(Store.s.imports).toEqual([]);
    expect(Store.s.profile).toEqual(before);
    expect(UI.profileEdit).toBe(true);
    expect(ViewPrefs.hidden).not.toContain('profile');
    expect(ViewPrefs.expanded).toContain('profile');
    expect(Panel.render(Store.s)).not.toContain('data-action="import"');
  });

  it('renders no upload controls on a saved legacy import card', () => {
    setup();
    expect(Cards.render({ type: 'import', batch: 'old' }, { id: 'overview' }, { id: 'old' })).toBe('');
    expect(renderTransactions({ type: 'transactions' }, op => `data-op="${op}"`)).not.toMatch(/tx-pick|Upload CSV|CSV columns/);
    expect(renderCgeb({ type: 'cgeb' }, op => `data-op="${op}"`, () => '')).not.toContain('cgeb-file');
  });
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
