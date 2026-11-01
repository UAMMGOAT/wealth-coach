import { DATA } from '../../src/legacy/data';
import type { State } from '../../src/legacy/types';

/** Start from the actual demo and apply the choices in docs/DEMO.md. */
export function confirmedFamily(): State {
  const s = DATA.initialState();
  s.profile.ef.months = 3;
  s.urgency = 'laptop';
  return s;
}
