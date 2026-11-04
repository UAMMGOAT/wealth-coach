/* #84: the rule-based coach takes "add a bike for $500 in June" and shows the same kind of card as any other change:
 * what changes, its impact on the whole plan, and a button. Nothing is written until the user confirms it.
 * Kept out of coach.js (D-23); coach.js only hands it the text and says what to do after a confirm.
 */
import { $t } from './i18n';
import { U } from './util';
import { Store } from './store';
import { impactOf, newWish, parseWish, type Change } from './wishes';
import type { Purchase, Thread } from './types';

type Post = (tid: string, m: Record<string, unknown> | Record<string, unknown>[]) => Promise<unknown>;
interface Deps { post: Post; existing: (txt: string) => Purchase | undefined }

export function makeWishFlow({ post, existing }: Deps) {
  /** Handle the text if it asks to add a new wish. Returns whether it did. */
  function fromText(t: Thread, txt: string): boolean {
    const w = parseWish(txt);
    if (!w) return false;
    // "get the laptop for $1,200" is about a wish already on the list, not a new one
    const s = Store.s, low = w.name.toLowerCase();
    if (existing(w.name) || s.purchases.some(p => p.status !== 'dropped' && (p.name.toLowerCase().includes(low) || low.includes(p.name.toLowerCase())))) return false;
    const item = newWish(s, w), W = $t('wish');
    const what = [U.money(item.price), item.flexible ? W.flexible : $t('wish.by', { month: U.monthLabel(item.wantBy) }), item.monthly ? $t('wish.then', { amt: U.money(item.monthly) }) : ''].filter(Boolean).join(' · ');
    const changes: Change[] = [{ op: 'wish-add', item, label: `${item.icon} ${item.name}`, fromText: W.notOnList, toText: what }];
    post(t.id, {
      text: $t('wish.ask', { name: item.name }) + (item.flexible ? '\n' + $t('wish.noMonth', { month: U.monthLabel(item.wantBy) }) : ''),
      card: { type: 'adjust', group: 'wish', title: W.title, okLabel: W.ok, changes, impact: impactOf(s, changes) },
      status: 'waiting',
    });
    return true;
  }

  /** After the user confirmed the card */
  function saved(t: Thread, c: { changes: Change[] }) {
    const added = c.changes.find(x => x.op === 'wish-add') as unknown as { item: Purchase } | undefined;
    return post(t.id, {
      text: $t('wish.saved', { name: added?.item.name ?? '' }),
      chips: [{ label: $t('wish.compare'), act: 'compare' }, { label: $t('coach.gotIt'), act: 'noop' }],
      stage: 6, status: 'saved',
    });
  }

  return { fromText, saved };
}
