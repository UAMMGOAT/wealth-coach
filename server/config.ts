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
}

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): CoachConfig {
  const v = (k: string) => env[k]?.trim() || undefined;
  const thinking = v('LLM_THINKING')?.toLowerCase();
  const rounds = Number(v('LLM_MAX_TOOL_ROUNDS'));
  return {
    baseURL: v('LLM_BASE_URL'),
    apiKey: v('LLM_API_KEY'),
    model: v('LLM_MODEL'),
    thinking: thinking === 'on' || thinking === 'off' ? thinking : undefined,
    maxToolRounds: Number.isInteger(rounds) && rounds >= 1 && rounds <= 12 ? rounds : 6,
  };
}

export const isConfigured = (c: CoachConfig) => !!(c.apiKey && c.model);
