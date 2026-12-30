import type { AssetBook } from './assets';
/* Monetra — types for the app state (loose version)
 * Covers the fields that data, store and engine use; extra fields added by the UI modules (.js) aren't listed here.
 * Amounts are whole dollars for now. The technical contract asks for minor units (cents); see docs/ARCHITECTURE.md 3.2.
 */

import type { CgebCheck } from './cgeb-check';
import type { TransactionBatch } from './transaction-reconciliation';
import type { CoachMessage } from '../../shared/coach-api';
import type { DecisionEntry } from './decision-log';
import type { ImportBatch } from './doc-import';
import type { SegmentChoice } from './segments';
import type { Memory } from './memory';
import type { CoachProfile } from './coach-profile';

/** Where a confirmed value came from, when it was read from a file (DOC-01) */
export interface FactSource { type: 'file'; file: string; row: number; column: string; confirmedAt: string }

/** 'YYYY-MM' */
export type YearMonth = string;

export interface LineItem {
  id: string;
  name: string;
  amount: number | null;
  /** Everyday spending that counts as must-pay */
  essential?: boolean;
  source?: FactSource;
}

export interface Debt {
  outstanding?: number | null;
  balanceDate?: string | null;
  interestRate?: number | null;
  assetId?: string | null;
  id: string;
  name: string;
  monthly: number | null;
  /** Months left */
  months: number | null;
  source?: FactSource;
}

export interface EmergencyFundSettings {
  /** A key of DATA.STABILITY */
  stability: string | null;   // null until the opening questions ask it (blank start, #86)
  /** A key of DATA.FAMILY */
  family: string | null;      // same
  /** Months the user confirmed; null means use the suggestion */
  months: number | null;
  /** Must-pay amount the user edited; null means derive it from the bills */
  necessary: number | null;
  afterDebt: boolean;
}

export interface Profile {
  assetBook?: AssetBook;
  currency: 'CAD';
  amountUnit: 'dollars';
  incomeBasis: 'net_monthly';
  household: string;
  /** null: no children (the starting-out sample, SEG-02) */
  kidAge: number | null;
  income: LineItem[];
  fixed: LineItem[];
  daily: LineItem[];
  debts: Debt[];
  accounts: { checking: number | null; ef: number | null; edu: number | null; retire: number | null };
  accountNames: Record<string, string>;
  /** Kept in chequing for day-to-day cash, not for purchases */
  bufferMin: number | null;
  ef: EmergencyFundSettings;
  /** Monthly allocation: emergency fund, education, retirement */
  alloc: { ef: number | null; edu: number | null; retire: number | null };
}

export type PurchaseStatus = 'intent' | 'planned' | 'dropped' | 'bought';

export interface Purchase {
  id: string;
  name: string;
  icon: string;
  price: number | null;
  /** Ongoing monthly cost after buying */
  monthly: number | null;
  monthlyNote: string;
  wantBy: YearMonth;
  flexible: boolean;
  why: string;
  /** The cheaper version */
  cheaper?: { price: number; note: string };
  status: PurchaseStatus;
  plannedMonth?: YearMonth;
  plannedPrice?: number;
  /** The user recorded the actual purchase */
  bought?: boolean;
  /** what the user recorded when they bought it (app.js finishTask) */
  record?: { amount: number; date: string; monthly: number | null; recordedAt: string };
}

/** Plan D: save less into the emergency fund for the first months */
export interface EfCut {
  amount: number;
  months: number;
}

/** The purchase plan the user confirmed */
export interface Plan {
  scenario: string;
  name: string;
  mode: string;
  prices: Record<string, number>;
  efCut: EfCut | null;
  sched: Record<string, number>;
  confirmedAt: string;
  /** REVIEW-01: set when the latest numbers no longer support the plan as confirmed; cleared by a new confirmation */
  stale?: { since: string; reasons: string[] };
}

/** One-time write, keyed for idempotency (STATE-01). Append-only. */
export interface StateEvent {
  key: string;
  type: 'confirm-purchase' | 'confirm-ef' | 'apply-changes' | 'record-purchase' | 'income-review' | 'domain-action' | 'transaction-reconciliation' | 'payday' | 'cgeb';
  at: string;
  /** fingerprint of the inputs the decision was made on */
  basis?: string;
  /** the scenario or purchase it concerns */
  ref?: string;
  source?: string;
  matterId?: string;
}

export interface Task {
  id: string;
  title: string;
  due: string;
  kind: 'task' | 'reminder';
  repeat: 'none' | 'weekly' | 'monthly';
  status: string;
  thread: string | null;
  group: string | null;
  link: { purchase?: string; compareFor?: string } | null;
  /** GOV-01: user_only for steps the app can't do for the user (moving money); missing for ordinary tasks */
  level?: 'user_only' | null;
  history: { a: string; at?: string; why?: string }[];
  verificationExpected?: { amount: number; category: 'transfer' };
  reconciliation?: { status: 'verified' | 'missing' | 'pending'; batch: string; due: string; reviewDate: string | null; confirmedAt: string };
  notified: boolean;
  created: string;
}

/** One line in the activity log (What I just did) */
export interface TraceItem {
  k: string;
  label: string;
  detail: string;
}

export interface Message {
  id: string;
  role: 'coach' | 'user' | 'note';
  text?: string;
  attachments?: { name: string; kind: string }[];
  /** basis: fingerprint of the inputs the card was worked out from (STATE-01) */
  card?: { type: string; done?: string; basis?: string } & Record<string, unknown>;
  chips?: { label: string; act: string; arg?: unknown }[];
  chipsDone?: number;
  trace?: TraceItem[];
  /** Text written by the language model (tagged "AI") */
  ai?: boolean;
  /** the AI reply came from a recorded run (#16) */
  replay?: boolean;
}

/** One topic (a conversation tab) */
export interface Thread {
  id: string;
  kind: string;
  title: string;
  icon: string;
  status: string;
  stage: number;
  messages: Message[];
  ctx: Record<string, unknown>;
  unread: number;
  typing: boolean;
  /** This topic's conversation with the model (Anthropic message format); survives a refresh */
  llm?: CoachMessage[];
}

/** Assumptions for a plan comparison: priorities the user gave when asked. Saved only when the plan is confirmed */
export interface Assumptions {
  priority?: string[];
  urgency?: string | null;
}

export interface State {
  /** Fixture revision, independent of the persisted schema version. */
  dataVersion: string;
  version: number;
  onboarded: boolean;
  points: number;
  pointsLog: { at: string; reason: string; delta: number }[];
  awarded: Record<string, boolean>;
  user: { name: string; age: number; character?: string; hair?: string; hairColor?: string; top?: string; skin?: string };
  decor: { owned: string[]; hidden: string[] };
  profile: Profile;
  purchases: Purchase[];
  priority: string[];
  urgency: string | null;
  plan: Plan | null;
  tasks: Task[];
  threads: Record<string, Thread>;
  threadOrder: string[];
  active: string;
  /** Answers collected in the six planning areas, such as retire.age and edu.target */
  cats: Record<string, { age?: number; target?: number } & Record<string, unknown>>;
  tax: {
    yearOk: boolean; province: string | null; drafted: boolean; docs: unknown[];
    /** SEG-02: last year's return; filed is the user's answer to "have you filed this year?" (null: not asked) */
    lastYear?: { year: number; filed: boolean | null; netIncome: number | null };
  };
  /** where the numbers started (SEG-02, #86): a sample household or blank; missing means the family sample */
  sample?: 'family' | 'starter' | 'blank';
  review: { done: boolean } & Record<string, unknown>;
  /** One-time writes (STATE-01). Missing in states saved before it; treated as empty. */
  events?: StateEvent[];
  /** Decision log (LOG-01): expectations recorded at each confirmation, append-only. Missing in older saves. */
  decisions?: DecisionEntry[];
  /** Guides the user picked (SEG-01). Missing in older saves and until the user picks; null when they skipped. */
  segments?: SegmentChoice | null;
  /** Confirmed memories (MEM-01): rules the user confirmed in one topic, read by every topic. Missing in older saves. */
  memories?: Memory[];
  memoryOwnerId?: string;
  memoryRevision?: number;
  /** The user's coach profile (COACH-01): trade-off preference and explanation depth. Missing means the defaults. */
  coach?: CoachProfile;
  /** Values read from files, pending until the user confirms each one (DOC-01). Never used in calculations. */
  imports?: ImportBatch[];
  cgebChecks?: CgebCheck[];
  transactionBatches?: TransactionBatch[];
  /** User-reported paydays and confirmed monthly allocation intents; never bank transactions. */
  paydays?: { date: string; recordedAt: string; confirmedAt?: string; allocation?: { key: string; amount: number }[] }[];
}

/** Options for Engine.simulate */
export interface SimOptions {
  sched?: Record<string, number>;
  prices?: Record<string, number>;
  efCut?: EfCut | null;
}

/** Options for Engine.schedule: ontime uses each wanted month, queue goes by priority */
export interface ScheduleOptions {
  mode?: string;
  prices?: Record<string, number>;
  efCut?: EfCut | null;
}
