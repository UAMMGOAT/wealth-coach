import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA } from '../src/legacy/data';
import { getFinancialSnapshot } from '../src/legacy/financial-snapshot';
import { restoreState } from '../src/legacy/state-restore';
import { Store } from '../src/legacy/store';
import { confirmedFamily } from './fixtures/family';

afterEach(() => vi.unstubAllGlobals());

describe('saved data versions', () => {
  it('upgrades v3 metadata without replacing confirmed or unknown facts', () => {
    const s = confirmedFamily();
    s.version = 3;
    s.profile.income[0].amount = 4200;
    s.profile.debts[0].monthly = null;
    s.cats.edu.target = 80000;
    s.threads.overview.typing = true;
    for (const key of ['currency', 'amountUnit', 'incomeBasis']) delete s.profile[key];
    delete s.dataVersion;
    const { state, notice } = restoreState(JSON.stringify(s));
    expect(notice).toBe('migrated');
    expect(state.version).toBe(4);
    expect(state.profile.income[0].amount).toBe(4200);
    expect(state.profile.debts[0].monthly).toBeNull();
    expect(state.profile.ef.months).toBe(3);
    expect(state.cats.edu.target).toBe(80000);
    expect(state.threads.overview.typing).toBe(false);
    expect(getFinancialSnapshot(state).status).toBe('needs_info');
  });
  it('round-trips a current household without resetting its goals or plans', () => {
    const s = confirmedFamily();
    s.cats.retire.age = 62;
    const restored = restoreState(JSON.stringify(s));
    expect(restored).toEqual({ state: s, notice: null });
  });
  it.each(['{', 'null', '{"version":4}', '{"version":4,"threads":{}}'])('reports malformed storage (%s)', raw => {
    expect(restoreState(raw).notice).toBe('corrupt');
  });
  it.each([2, 99])('does not guess how to migrate schema %s', version => {
    expect(restoreState(JSON.stringify({ ...DATA.initialState(), version })).notice).toBe('unsupported');
  });
  it('backs up unsupported data before automatic coach messages save the fresh demo', () => {
    const key = 'xiaoxiaodewo-demo-en', raw = '{"version":99,"plan":"keep me"}';
    const values = new Map([[key, raw]]);
    vi.stubGlobal('localStorage', { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    Store.init();
    Store.set(s => { s.points += 1; });
    expect(values.get(`${key}-recovery`)).toBe(raw);
    expect(JSON.parse(values.get(key)).version).toBe(4);
    expect(Store.recovery).toMatchObject({ notice: 'unsupported', preserved: true });
  });
  it('never overwrites the original if the recovery copy cannot be saved', () => {
    const raw = '{"version":99}', setItem = vi.fn(() => { throw new Error('quota'); });
    vi.stubGlobal('localStorage', { getItem: k => k.endsWith('-recovery') ? null : raw, setItem });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    Store.init();
    Store.set(s => { s.points += 1; });
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(Store.recovery).toMatchObject({ notice: 'unavailable', preserved: false });
  });
  it('keeps an existing recovery copy when a different broken save is encountered', () => {
    const key = 'xiaoxiaodewo-demo-en', raw = '{"version":99}';
    const values = new Map([[key, raw], [`${key}-recovery`, 'earlier recovery']]);
    vi.stubGlobal('localStorage', { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) });
    Store.init();
    expect(values.get(`${key}-recovery`)).toBe('earlier recovery');
    expect(values.get(Store.recovery.backupKey)).toBe(raw);
  });
});
