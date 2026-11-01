/* currentEf must look as far ahead as Engine.ef (120 months), not only the 36-month plan simulation */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { confirmedFamily } from './fixtures/family';

function confirmD(s) {
  const D = Engine.scenarios(s).list.find(x => x.id === 'D');
  s.plan = { scenario: D.id, name: D.name, mode: D.mode, prices: D.prices, efCut: D.efCut, sched: D.sched, confirmedAt: '2026-10-27T10:00:00Z' };
  return s;
}

describe('Engine.currentEf beyond the plan horizon', () => {
  it('with a confirmed plan and a slow monthly saving, still finds the fill-up month', () => {
    const s = confirmD(confirmedFamily());
    s.profile.alloc.ef = 140;
    const baseline = Engine.ef(s.profile);
    expect(baseline.doneMonth).toBe('2029-11');
    const cur = Engine.currentEf(s);
    expect(cur.doneMonth).not.toBeNull();
    // The plan saves less for a few months, so it can only be the same month or later than the baseline
    expect(cur.doneIdx).toBeGreaterThanOrEqual(baseline.doneIdx);
  });

  it('keeps the plan timeline when the target is reached inside the horizon', () => {
    const s = confirmD(confirmedFamily());
    expect(Engine.currentEf(s).doneMonth).toBe('2027-10');
  });

  it('returns null only when the target is out of reach within 120 months', () => {
    const s = confirmD(confirmedFamily());
    s.profile.alloc.ef = 1;
    expect(Engine.ef(s.profile).doneMonth).toBeNull();
    expect(Engine.currentEf(s).doneMonth).toBeNull();
  });
});
