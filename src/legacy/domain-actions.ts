import type { State } from './types';
import { fingerprint } from './calc-ref';

export type ActionSource = 'matter' | 'room' | 'card' | 'task' | 'reminder' | 'coach';
export type DomainActionType = 'open_matter' | 'preview_change' | 'compare_scenarios' | 'record_task_event'
  | 'request_review' | 'follow_suggestion' | 'explain_number' | 'snooze_proposal' | 'card_action';
export interface DomainAction {
  type: DomainActionType;
  ownerId: string;
  matterId: string;
  expectedVersion: string;
  source: ActionSource;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

/** Local demo scope; no server authentication or household sharing is implied. */
export const DEMO_OWNER = 'local-demo';
export function actionVersion(s: State): string {
  return JSON.stringify([fingerprint('ef', s), s.plan, s.user.age, s.memories, s.tasks.map(k => [k.id, k.status, k.due, k.history]), s.cats, s.tax]);
}
export type ActionResult = { status: 'accepted'; value: unknown } | { status: 'rejected'; reason: 'owner' | 'stale' | 'duplicate' | 'unsupported' };

/** Every surface passes an intent here; existing business handlers retain confirmation and financial checks. */
export function dispatchAction(
  action: DomainAction,
  context: { state: State; ownerId: string; handlers: Partial<Record<DomainActionType, (a: DomainAction) => unknown>>; record: (a: DomainAction) => void },
): ActionResult {
  if (action.ownerId !== context.ownerId) return { status: 'rejected', reason: 'owner' };
  if (context.state.events?.some(e => e.key === action.idempotencyKey)) return { status: 'rejected', reason: 'duplicate' };
  if (action.expectedVersion !== actionVersion(context.state)) return { status: 'rejected', reason: 'stale' };
  const handler = context.handlers[action.type];
  if (!handler) return { status: 'rejected', reason: 'unsupported' };
  const before = actionVersion(context.state);
  const value = handler(action);
  if (actionVersion(context.state) !== before) context.record(action);
  return { status: 'accepted', value };
}
