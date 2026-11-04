/* 小小的我 —— 模型服务商的配置，全部从环境变量读（ARCHITECTURE 2.7）
 * 本地放 .env.local（不进仓库），部署时放部署平台的环境变量。换服务商只改这里读到的值。
 */

export interface CoachConfig {
  baseURL: string | undefined;
  apiKey: string | undefined;
  model: string | undefined;
  /** on：发 thinking enabled；off：发 thinking disabled；不设：不发 thinking 字段 */
  thinking: 'on' | 'off' | undefined;
  /** 前端工具循环最多几轮 */
  maxToolRounds: number;
  /** LLM_REPLAY (#16): record the model's replies to a file, or play them back without calling the provider */
  replay: 'record' | 'replay' | undefined;
  /** LLM_REPLAY_FILE: where the recording lives (default recordings/demo.json) */
  replayFile: string;
  /** LLM_ACCESS_CODE (#29): when set, requests must carry it (server/guard.ts) */
  accessCode: string | undefined;
  /** LLM_RATE_PER_MIN: model calls per client per minute (default 30) */
  ratePerMinute: number;
  /** LLM_RATE_PER_DAY: model calls per day for the whole server (default 1000) */
  ratePerDay: number;
}

import { DEFAULT_RECORDING } from './replay.ts';

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): CoachConfig {
  const v = (k: string) => env[k]?.trim() || undefined;
  const thinking = v('LLM_THINKING')?.toLowerCase();
  const rounds = Number(v('LLM_MAX_TOOL_ROUNDS'));
  const replay = v('LLM_REPLAY')?.toLowerCase();
  const int = (k: string, def: number, max: number) => { const n = Number(v(k)); return Number.isInteger(n) && n >= 1 && n <= max ? n : def; };
  return {
    baseURL: v('LLM_BASE_URL'),
    apiKey: v('LLM_API_KEY'),
    model: v('LLM_MODEL'),
    thinking: thinking === 'on' || thinking === 'off' ? thinking : undefined,
    maxToolRounds: Number.isInteger(rounds) && rounds >= 1 && rounds <= 12 ? rounds : 6,
    replay: replay === 'record' || replay === 'replay' ? replay : undefined,
    replayFile: v('LLM_REPLAY_FILE') ?? DEFAULT_RECORDING,
    accessCode: v('LLM_ACCESS_CODE'),
    ratePerMinute: int('LLM_RATE_PER_MIN', 30, 600),
    ratePerDay: int('LLM_RATE_PER_DAY', 1000, 100_000),
  };
}

// Playing a recording needs no key: nothing is sent to a provider
export const isConfigured = (c: CoachConfig) => c.replay === 'replay' || !!(c.apiKey && c.model);
