# 协作流程

任务由 issue 驱动，进度和路线图都在组织级 [GitHub 项目路线图](https://github.com/orgs/UAMMGOAT/projects/1) 里。不按人固定模块：谁有空，就从 Ready 队列里按优先级领。

## 1. 什么放在哪

| 内容 | 位置 |
|---|---|
| 产品需求、验收标准、产品决策 | wealth-coach-product：PRD、FLOWS-AND-ACCEPTANCE、TECHNICAL-CONTRACT、BACKLOG-AND-DECISIONS |
| 工程架构、工程决策 | 本仓库 `docs/`：[ARCHITECTURE](ARCHITECTURE.md)、[DECISIONS](DECISIONS.md) |
| 任务、负责人、进度、路线图 | GitHub 项目路线图（两个仓库的 issue 都在里面） |
| 讨论 | 写在 issue 评论里；会上的结论写回 issue 或文档 |

一件事只在一个地方维护。任务状态不再写进文档表格；BACKLOG-AND-DECISIONS 保留产品决策和编号，状态以 Project 为准（D-10，待团队确认）。

## 2. Issue

### 类型和标签

类型用组织已有的三种：Feature（用户能感知的功能）、Task（工程、文档、调研）、Bug。

| 标签 | 用途 |
|---|---|
| `area:engine` `area:agent` `area:ui` `area:data` `area:infra` `area:docs` `area:eval` | 领域，可以多选 |
| `decision` | 需要团队拍板；结论写进 DECISIONS 或 BACKLOG-AND-DECISIONS 后关闭 |
| `explore` | 待考察／拓展；正文先写清要考察什么 |
| `blocked` | 卡住了，正文写清卡在哪 |

优先级、大小和日期用 Project 字段，不用标签。

### 写法

- 标题以动作开头；对应 BACKLOG 编号的写在最前面，如“AGENT-01 接入结构化工具调用”。
- 正文包括：背景、要做什么、验收标准（勾选框）、相关文档链接。用 issue 模板。
- 预计超过一天的拆成子 issue，父 issue 上能看到整体进度。

## 3. Project

### 字段

| 字段 | 取值 |
|---|---|
| Status | Backlog → Ready → In progress → In review → Done |
| Priority | P0 · P1 · Later · Explore |
| Area | 和领域标签相同 |
| Size | S（半天内）· M（一天内）· L（超过一天，要先拆） |
| Start、Target | 日期，路线图视图用 |
| BACKLOG ID | 对应文档里的编号 |

里程碑用仓库的 Milestone：M0 起步、M1 真实 AI 竖切、M2 演示完整、M3 汇报、Later。

### 视图

| 视图 | 内容 |
|---|---|
| Roadmap | 按 Start、Target 排在时间轴上，按里程碑分组。这就是实时路线图 |
| Board | 按 Status 分列 |
| Ready 队列 | Status 为 Ready、还没人领的，按 Priority 排。领任务从这里挑 |
| My work | 分配给自己的 |
| Backlog | 没排期的，以及 Later、Explore |

### 自动化

| 触发 | 结果 |
|---|---|
| 条目加入 Project | Status 设为 Backlog |
| PR 关联到 issue | Status 改成 In review |
| issue 关闭、PR 合并 | Status 改成 Done |
| Status 改成 Done | 自动关闭 issue |
| 本仓库新开的 issue 或 PR | 自动加入 Project（`is:issue,pr is:open`） |
| 子 issue | 跟着父 issue 自动加入 |
| issue 被 assign | Status 改成 In progress（只从 Backlog、Ready 往前改），Start 为空时填当天。由 `.github/workflows/project-status.yml` 完成，需要仓库 secret `PROJECT_TOKEN` |

免费计划每个 Project 只能设 1 条自动添加规则，用在了本仓库；文档仓库的 issue 要手动加入 Project。

## 4. 领任务

1. 从 Ready 队列按优先级挑，assign 给自己。Status 会自动改成 In progress、Start 填上当天，路线图上就能看到谁在做什么；没配 `PROJECT_TOKEN` 时手动改。
2. 每人同时最多 2 个 In progress。
3. Size 为 L 的，先拆成子 issue 再领。
4. 卡住超过半天：在 issue 里写清卡在哪，加 `blocked`；或者取消 assign，放回 Ready。
5. 谁都可以开 issue，新 issue 先进 Backlog。每次团队会把 Backlog 过一遍：定优先级、里程碑和日期，写清楚的移进 Ready。会与会之间，谁有空都可以把写清楚的 issue 移进 Ready。

## 5. 分支、提交和 PR

- **分支：** `<issue 号>-<简短描述>`，如 `12-agent-loop`。
- **提交：** 以 `feat:` `fix:` `docs:` `test:` `chore:` 开头，和文档仓库一致；一个提交只做一件事。
- **注释：** 新写或改写的代码注释用英文，包括测试名（`describe`／`it`）、JSDoc、配置文件和 `.env.example`；已有的中文注释先不改。docs/ 里的文档、PR 和 issue 仍用中文。
- **PR：** 小而快；正文写 `Closes #12`；按模板写改了什么、怎么验证的，界面改动附截图。
- **重构（D-23）：** 11/13 前不单开重构 PR，改到哪里整理哪里；React、服务端、monorepo 赛后按 DECISIONS 里的触发条件做。PR 主要在改 `coach.js` 的某一个事项，又要往里加一段新流程、新卡片，或者几十行以上的代码时，在同一个 PR 里把这个事项拆成单独的文件：
  - 文件名用 `FLOWS` 里的事项名：`src/legacy/coach-<kind>.js`，`<kind>` 是 `overview`、`purchase`、`emergency`、`review`、`tax`、`category` 之一。只拆自己在改的事项。
  - 几个事项共用的函数（`S`、`T`、`post`、`ensure` 等）由第一个拆分的 PR 移到 `src/legacy/coach-core.js`；后面的 PR 复用它，缺什么往里加，不另建。
  - `FLOWS` 留在 `coach.js`，改成从新文件导入。
  - 先单独提交一次只搬不改的代码，再提交功能改动：审的人好看，同时在改这个事项的人也知道自己的改动该搬到哪。搬的那次保持 `.js`，要转 TS 放在后面的提交里（D-03）。
  - 动手前在 issue 里说一声要拆哪个事项；拆完跑 `npm run check`，在页面上把这个事项的主流程走一遍。
- **合并：** CI 必须通过。下面这些要另一个人审过再合：engine、`shared/tools.ts`、系统提示词、验收夹具、CI 和部署配置。其余的 CI 通过后可以自己合，在 issue 里说一声。
- **强制执行：** 仓库公开后，用 CODEOWNERS 和分支保护强制上面的规则（CODEOWNERS 列三个人，作者以外任意一人批准即可）；仓库私有时靠约定（免费组织计划下这两项只对公开仓库有效）。

## 6. 完成标准

- CI 通过；
- issue 的验收标准逐条勾上；
- 界面改动附截图；
- 新文案只加在 `en.js`；
- 页面上的数字来自 engine；
- 设计有变化的，同一个 PR 里更新 ARCHITECTURE 或 DECISIONS；
- 没有 key 或真实个人数据进仓库。

## 7. 路线图维护

- Project 的 Roadmap 视图是唯一的实时路线图。[ROADMAP.md](ROADMAP.md) 只写里程碑和每个阶段的目标，不抄状态。
- 每次团队会：过一遍 Backlog，调整日期和优先级；范围有变化的，写进 DECISIONS 或 BACKLOG-AND-DECISIONS。
- 里程碑到期前一天：还没完成的 P0，要么顺延并写明原因，要么降级。
