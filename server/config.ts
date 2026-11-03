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
}

import { DEFAULT_RECORDING } from './replay.ts';

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): CoachConfig {
  const v = (k: string) => env[k]?.trim() || undefined;
  const thinking = v('LLM_THINKING')?.toLowerCase();
  const rounds = Number(v('LLM_MAX_TOOL_ROUNDS'));
  const replay = v('LLM_REPLAY')?.toLowerCase();
  return {
    baseURL: v('LLM_BASE_URL'),
    apiKey: v('LLM_API_KEY'),
    model: v('LLM_MODEL'),
    thinking: thinking === 'on' || thinking === 'off' ? thinking : undefined,
    maxToolRounds: Number.isInteger(rounds) && rounds >= 1 && rounds <= 12 ? rounds : 6,
    replay: replay === 'record' || replay === 'replay' ? replay : undefined,
    replayFile: v('LLM_REPLAY_FILE') ?? DEFAULT_RECORDING,
  };
}

// Playing a recording needs no key: nothing is sent to a provider
export const isConfigured = (c: CoachConfig) => c.replay === 'replay' || !!(c.apiKey && c.model);
