# 路线图

实时进度看 GitHub Project「Little Me Roadmap」的 Roadmap 视图。本文件只写里程碑和每个阶段要达到什么；具体任务、负责人和状态都在 issue 里。

## 里程碑

| 里程碑 | 日期 | 要达到什么 |
|---|---|---|
| M0 起步 | 10/30–11/1 | 新仓库跑起来：demo 导入、ES 模块和 Vite、engine 测试、CI、协作流程。11/1 提交摘要 |
| M1 真实 AI 竖切 | 11/2–11/8 | 自由输入 → 补问 → 方案比较 → 改动重算 → 确认，加一条失败路径（技术契约第 6 节）；数字能解释、能校验；行动分级；决策日志；人群引导 |
| M2 演示完整 | 11/9–11/12 | 复盘、主动提醒、流水对账、第二个 persona、评测题集；排演 |
| M3 汇报 | 11/13 | 提交并汇报 |
| Later | 赛后 | 目标架构里其余的部分（见 ARCHITECTURE 第 3 节） |

M1、M2 的范围沿用 BACKLOG-AND-DECISIONS 的时间节点建议。

## 初始 issue 清单

建好 issue 和 Project 之后删掉这一节，以 Project 为准。仓库一栏：code 指本仓库，docs 指 wealth-coach-product。

### M0 起步（10/30–11/1）

| 标题 | 领域 | 优先级 | 大小 | 仓库 |
|---|---|---|---|---|
| 新仓库导入 demo（保留提交历史）并调整目录 | infra | P0 | S | code |
| demo 改成 ES 模块、用 Vite 打包（逻辑不动） | infra | P0 | M | code |
| AUD-01 按验收表把 demo 主要流程点一遍并记录 | eval | P0 | S | code |
| engine、data、store 转 TypeScript（宽松模式） | engine | P0 | M | code |
| engine 测试：验收夹具第 1 节（自由结余、备用金、方案 A–D） | engine | P0 | S | code |
| CI：类型检查、lint、测试、构建 | infra | P0 | S | code |
| 标签、里程碑、Project 字段和视图、issue 和 PR 模板 | infra | P0 | S | code |
| README（英文简介、本地运行）和 docs | docs | P0 | S | code |
| ABS-01 提交比赛摘要 | docs | P0 | — | docs |
| 决定：仓库是否公开（D-12） | decision | P0 | — | code |
| 决定：任务改由 Project 管理（D-10） | decision | P0 | — | docs |
| 决定：首批人群、定位、小人房间、真实 AI 门槛（DISC-01） | decision | P0 | — | docs |

### M1 真实 AI 竖切（11/2–11/8）

| 标题 | 领域 | 优先级 | 大小 | 仓库 |
|---|---|---|---|---|
| AGENT-01 接入结构化工具调用（父 issue，下面 5 个是子 issue） | agent | P0 | L | code |
| └ 服务端 `/api/coach`：SDK、环境变量、固定提示词、请求校验 | agent | P0 | M | code |
| └ `agent.ts` 工具循环：执行工具、活动记录、AI 标记、退回规则流程 | agent | P0 | M | code |
| └ 第一版 7 个工具和 `shared/tools.ts` | agent | P0 | M | code |
| └ 系统提示词 v1 | agent | P0 | S | code |
| └ 冒烟：补问 → 方案比较 → 改预算重算 → 确认卡，加失败路径 | eval | P0 | S | code |
| 录制回放模式 | agent | P0 | M | code |
| DATA-01 统一画像、预算口径、目标与数据版本 | data | P0 | M | code |
| ENG-01 月度账本与方案比较补齐超支、月费、负结余校验 | engine | P0 | M | code |
| engine 结果带 calcRef | engine | P0 | M | code |
| NUM-01 数字校验（事后校验）和数字解释（点数字看算式） | ui | P0 | M | code |
| TRUST-01 方案依据、来源和假设 | ui | P0 | M | code |
| GOV-01 行动分级与确认卡 | agent | P0 | M | code |
| NUM-02 报告数字规范 | ui | P0 | S | code |
| UX-01 串起画像、补问、对比、确认、任务 | ui | P0 | M | code |
| STATE-01 保存恢复、版本过期、幂等 | engine | P0 | M | code |
| LOG-01 决策日志与对账 | engine | P0 | M | code |
| SEG-01 个人和有孩家庭两套引导 | ui | P0 | M | code |
| DOC-01 文件读取（表格部分） | data | P0 | M | code |
| 部署到 Vercel，加访问码和限流（等 D-12） | infra | P0 | S | code |

### M2 演示完整（11/9–11/12）

| 标题 | 领域 | 优先级 | 大小 | 仓库 |
|---|---|---|---|---|
| REVIEW-01 收支变化后的复盘与重新规划 | ui | P0 | M | code |
| PROACT-01 一个主动提醒场景（先定发工资还是消费前） | agent | P0 | M | code |
| RECON-01 流水对账 | data | P0 | M | code |
| SEG-02 19 岁第一次报税 persona | ui | P0 | M | code |
| EVAL-01 负责任 AI 评测题集 | eval | P0 | M | code |
| TEST-01 五分钟脚本排演 | eval | P0 | S | code |
| BEN-01 CGEB 核对 | data | P1 | M | code |
| STRESS-01 投资波动情景 | engine | P1 | M | code |

### M3 汇报（11/13）

| 标题 | 领域 | 优先级 | 仓库 |
|---|---|---|---|
| 汇报材料和现场演示准备 | docs | P0 | docs |

### 待排期

BACKLOG 把这些标为 P0，但时间节点里没有排，下次团队会决定放进哪个里程碑：COACH-01 偏好卡与个性化排序、MEM-01 跨事项读取已确认记忆、MEM-02 记忆确认与删除、ACTION-01 统一动作入口、REVIEW-02 事件驱动复盘卡、TRUST-02 推荐绑定证据。

### P1 和后续（先建成 Project 里的草稿，排期时再转成 issue）

- STORY-01 月度复盘故事、TIME-01 未来时间线（P1）
- HOME-01 首页最多 3 张卡、ROOM-01 房间入口（待定）
- “我的财务未来”：FI-01、FI-02、PURCHASE-01、DASH-01、FUTURE-LOG-01（P1）；OWNERSHIP-01、DRAWDOWN-01、MC-01（后续）
- 流式输出
- engine 拆成独立包：移出文案，金额改用分
- 存储接口；服务端数据库和登录
- 按事项限定工具；提示词缓存；简单任务换便宜模型
- 其余旧模块转 TS；打开 strict
- 调用追踪
- 后台推送与失败重试

### 待考察／拓展（草稿）

多 agent（A2A）、MCP server、EXP-01 交易与投资 Agent、EXP-02 更多福利核对。

### 待决定的产品问题（docs 仓库，`decision` 标签）

定位句是否加“对账”、首页与信息架构、演示结尾（切 persona 还是展示六类深度）、主动提醒场景二选一、积分装饰保留还是拿掉、对账数据用示例流水还是 Personal Finance Tracker 数据集、六类规划演示深度、商业模式与中立原则。
