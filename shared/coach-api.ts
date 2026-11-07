/* 小小的我 —— /api/coach 的请求和回答，前端和服务端共用
 * 消息是 Anthropic Messages API 格式的子集：服务端只放行下面这几种块，其余的一律拒绝。
 * 系统提示词和工具定义固定在服务端，前端只发对话。
 */

export interface TextBlock { type: 'text'; text: string }
export interface ToolUseBlock { type: 'tool_use'; id: string; name: string; input: unknown }
/** DeepSeek 不认 is_error，所以错误也写进 content 的文字里 */
export interface ToolResultBlock { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
/** 思考块原样带回（Qwen 的 signature 是空字符串） */
export interface ThinkingBlock { type: 'thinking'; thinking: string; signature: string }
export interface RedactedThinkingBlock { type: 'redacted_thinking'; data: string }

export type UserBlock = TextBlock | ToolResultBlock;
export type AssistantBlock = TextBlock | ToolUseBlock | ThinkingBlock | RedactedThinkingBlock;
export type CoachMessage =
  | { role: 'user'; content: UserBlock[] }
  | { role: 'assistant'; content: AssistantBlock[] };

export interface CoachRequest { messages: CoachMessage[] }

export interface CoachReply {
  content: AssistantBlock[];
  stop_reason: string | null;
  model: string;
  /** #88: cache hits and writes, when the provider reports them (Qwen's context cache, DeepSeek's automatic cache).
   * Anthropic-style counts: input_tokens leaves out the cached part. */
  usage?: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
}

export type CoachErrorType = 'not_configured' | 'forbidden' | 'bad_request' | 'auth' | 'rate_limited' | 'timeout' | 'upstream';
export interface CoachError { error: { type: CoachErrorType; message: string } }

/** GET /api/coach：页面据此决定自由输入走模型还是规则流程 */
export interface CoachStatus {
  enabled: boolean;
  model: string | null;
  /** 前端工具循环最多几轮（LLM_MAX_TOOL_ROUNDS，默认 6） */
  maxToolRounds: number;
  /** #16: 'replay' means replies come from a recorded run, and the page says so; 'record' means this run is being recorded */
  replay?: 'record' | 'replay' | null;
  /** #29: 'required' when the server needs an access code and this request didn't carry the right one */
  access?: 'required' | null;
}

export const LIMITS = {
  bodyBytes: 200_000,   // 一次请求的大小
  messages: 80,         // 对话条数
  userText: 2_000,      // 用户一次输入的字数
  blockText: 20_000,    // 其他文字块、思考块、工具结果
};
