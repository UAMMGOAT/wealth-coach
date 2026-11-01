/* STATE-01 (#25): stale cards and idempotent writes (technical contract §5).
 * - A card that leads to a write (confirm a plan, apply changes) is stamped with the fingerprint of the inputs it was
 *   worked out from when it is posted. If those inputs change before the user clicks, the card is stale and the click
 *   is refused: the user decided on numbers that no longer hold.
 * - Every write that must happen once records an event with an idempotency key; a repeat with the same key is a no-op.
 *   The log is append-only and also gives LOG-01 the "what was confirmed, when, on which inputs" trail.
 */
import { Engine } from './engine';
import { fingerprint, type CalcFamily } from './calc-ref';
import type { Assumptions, State, StateEvent } from './types';

interface CardLike { type?: string; what?: string; basis?: string; done?: string; assume?: Assumptions | null }

// A card worked out under assumptions (the priority order of an AI comparison) is fingerprinted under them too,
// so stamping and checking agree whether the caller passes the saved state or the card's view of it
const basisOf = (f: CalcFamily, card: CardLike, s: State) => fingerprint(f, Engine.withAssumptions(s, card.assume));

/** Which inputs a card's numbers depend on; null for cards that never lead to a write */
export function cardFamily(card: CardLike | null | undefined): CalcFamily | null {
  if (!card) return null;
  if (card.type === 'confirm') return card.what === 'purchase' ? 'sc' : 'ef';
  if (card.type === 'adjust') return 'ef';
  return null;
}

/** Stamp a card with the current inputs (once, when it is posted). Returns the card. */
export function stampCard<C extends CardLike>(card: C, s: State): C {
  const f = cardFamily(card);
  if (f && !card.basis) card.basis = basisOf(f, card, s);
  return card;
}

/** Open card whose inputs changed since it was posted. Cards saved before STATE-01 carry no basis and are not checked. */
export function isStaleCard(card: CardLike | null | undefined, s: State): boolean {
  const f = cardFamily(card);
  return !!(f && card.basis && !card.done && card.basis !== basisOf(f, card, s));
}

/** Record a one-time event. Returns false (and records nothing) if the key was already used. Call inside Store.set. */
export function claimOnce(s: State, key: string, type: StateEvent['type'], extra: Partial<StateEvent> = {}): boolean {
  s.events ??= [];
  if (s.events.some(e => e.key === key)) return false;
  s.events.push({ key, type, at: new Date().toISOString(), ...extra });
  return true;
}
