import type { AssetBook } from './assets';
/* 小小的我 —— 演示状态的类型（宽松版）
 * 描述 data、store、engine 用到的字段；界面模块（.js）里另加的字段不在这里。
 * 金额目前是整数元。技术契约要求改用最小货币单位（分），见 docs/ARCHITECTURE.md 3.2。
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
  /** 日常支出里算作必付的项 */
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
  /** 还剩几个月 */
  months: number | null;
  source?: FactSource;
}

export interface EmergencyFundSettings {
  /** DATA.STABILITY 的键 */
  stability: string | null;   // null until the opening questions ask it (blank start, #86)
  /** DATA.FAMILY 的键 */
  family: string | null;      // same
  /** 用户确认的月数；null 表示用建议值 */
  months: number | null;
  /** 用户改过的必付支出；null 表示按账单算 */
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
  /** 支票账户里留着周转、不拿来买东西的钱 */
  bufferMin: number | null;
  ef: EmergencyFundSettings;
  /** 每月分配：备用金、教育金、退休 */
  alloc: { ef: number | null; edu: number | null; retire: number | null };
}

export type PurchaseStatus = 'intent' | 'planned' | 'dropped' | 'bought';

export interface Purchase {
  id: string;
  name: string;
  icon: string;
  price: number | null;
  /** 买完以后每月的持续费用 */
  monthly: number | null;
  monthlyNote: string;
  wantBy: YearMonth;
  flexible: boolean;
  why: string;
  /** 便宜一档 */
  cheaper?: { price: number; note: string };
  status: PurchaseStatus;
  plannedMonth?: YearMonth;
  plannedPrice?: number;
  /** 用户记录了实际购买 */
  bought?: boolean;
  /** what the user recorded when they bought it (app.js finishTask) */
  record?: { amount: number; date: string; monthly: number | null; recordedAt: string };
}

/** 方案 D：前几个月少存备用金 */
export interface EfCut {
  amount: number;
  months: number;
}

/** 用户确认的购买方案 */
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

/** 活动记录（What I just did）里的一行 */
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
  /** 文字由语言模型写的（标 “AI”） */
  ai?: boolean;
  /** the AI reply came from a recorded run (#16) */
  replay?: boolean;
}

/** 一个事项（对话标签页） */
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
  /** 这个事项和模型的对话（Anthropic 消息格式），刷新后还在 */
  llm?: CoachMessage[];
}

/** 比较方案时的假设：补问里用户说的优先级。只在用户确认方案时写进状态 */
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
  /** 六类规划里补问到的信息，如 retire.age、edu.target */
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

/** Engine.simulate 的选项 */
export interface SimOptions {
  sched?: Record<string, number>;
  prices?: Record<string, number>;
  efCut?: EfCut | null;
}

/** Engine.schedule 的选项：ontime 按各自想要的月份排，queue 按优先级依次排 */
export interface ScheduleOptions {
  mode?: string;
  prices?: Record<string, number>;
  efCut?: EfCut | null;
}
