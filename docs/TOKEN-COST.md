# Token cost of the AI coach (#88)

**Summary:** in short conversations most input is the system prompt and tool definitions, which are sent again with every request. Turn on provider caching first, then reduce requests per turn. Splitting tools by topic saves less and breaks the cache.

These are estimates from the 2026-11-04 Qwen evaluation run at about 4 characters per token. They compare parts with each other and are not exact counts.

| Part | Characters | About, in tokens |
|---|---|---|
| System prompt | 5,584 | 1,400 |
| 8 tool definitions (at the time) | 8,752 | 2,200 |
| Conversation history | 0 to about 120,000 | 0 to about 30,000 |
| `get_financial_snapshot` result (average) | 2,372 | 600 |

The 20 cases took at most about 54 model requests, 2.7 per case. The prompt and tool definitions were about **88%** of input, and every extra tool round sends them again.

## Options

| Option | Estimated saving | Risk | Decision |
|---|---|---|---|
| Provider context caching | 60–80% of input cost in short conversations | Low; the first request after a prompt change misses | First |
| Short snapshot in the opening `[app]` line, saving a round | About a third for common questions | May repeat tool results; needs an evaluation rerun | After caching |
| Shorter tool schemas | 15–20% of the fixed part | More bad arguments; needs a rerun | With the previous one |
| Tighter history limit | Long conversations only | The model loses early context | Once long conversations are measured |
| Tools by topic, or splitting the snapshot | Small | Separate caches per topic, or more rounds | Not now |

## Caching by provider

| Provider | How | Notes (checked 2026-11-05) |
|---|---|---|
| Qwen | Implicit by default; `cache_control` on the `system` block switches to explicit | Hits cost about 20% (implicit) or 10% (explicit) of the input price, explicit writes 125%; valid for 5 minutes; at least 1,024 tokens |
| DeepSeek | Automatic; ignores `cache_control` | Hits are reported in `cache_read_input_tokens`; `input_tokens` leaves them out |
| Claude | Explicit `cache_control` | Prefix order is tools, system, messages |

Sources: [Alibaba Cloud context cache](https://www.alibabacloud.com/help/en/model-studio/user-guide/context-cache), [DeepSeek Anthropic API](https://api-docs.deepseek.com/guides/anthropic_api).

`npm run eval` records requests, input and output tokens and cache hits per case, and the server logs `cached=`.
