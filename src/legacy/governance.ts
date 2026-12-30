/* Action levels (GOV-01 #22; PRD 8.5, technical contract §1 "action levels").
 * - auto: the coach does it on its own: read, calculate, draft, explain. Shown as a line in "What I just did".
 * - confirm: changes the user's plan, budget, memory or facts. Only a click on a confirmation card does it, and the
 *   card says what will change and what won't.
 * - user_only: moving money, filing taxes, trading. The app has no way to do these; it only gives dated steps,
 *   and the user comes back to record what they did.
 * Every model tool is auto or propose (shared/tools.ts); propose tools only post a card, so they are auto too, and
 * the write behind the card is a confirm action below.
 */
export type Level = 'auto' | 'confirm' | 'user_only';

export const ACTIONS = {
  // auto: no change to anything saved
  'compare-options': 'auto', 'preview-change': 'auto', 'explain-number': 'auto', 'open-topic': 'auto', 'draft-tax-return': 'auto', 'read-file': 'auto',
  // confirm: the click on the card is the confirmation
  'confirm-plan': 'confirm', 'apply-changes': 'confirm', 'confirm-ef': 'confirm', 'confirm-fact': 'confirm', 'record-purchase': 'confirm', 'complete-task': 'confirm', 'save-profile': 'confirm',
  // user_only: no tool or button does these; the app gives steps
  'transfer-money': 'user_only', 'file-taxes': 'user_only', 'trade': 'user_only',
} as const satisfies Record<string, Level>;
export type ActionName = keyof typeof ACTIONS;

/** The card that asks for a confirm action, and which action it is */
export function cardAction(card: { type?: string; what?: string } | null | undefined): ActionName | null {
  if (!card) return null;
  if (card.type === 'confirm') return card.what === 'purchase' ? 'confirm-plan' : 'confirm-ef';
  if (card.type === 'adjust') return 'apply-changes';
  return null;
}
