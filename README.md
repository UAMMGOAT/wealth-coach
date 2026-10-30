# Little Me · AI personal finance coach

Little Me (小小的我) helps individuals and families work through money decisions that compete for the same budget: compare the options, confirm a plan, follow the dated steps, and review against what actually happened. Built by team UAMMGOAT for the 2026 WAI Canada Hackathon, Challenge 2.1 (AI Personal Finance Coach).

**Status:** the v0.2 interactive prototype, now a Vite + TypeScript app, with a rule-based coach and a fictional Canadian household (CAD). Next milestone: a real LLM coach that works through tool calls. Every number comes from a deterministic engine; the language model never produces numbers of its own. Not investment advice.

## Run locally

Requires Node 22.12 or later.

```bash
npm install
npm run dev
```

Then open <http://127.0.0.1:5173>.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm test` | Engine checks against the acceptance fixture |
| `npm run check` | Typecheck, lint, test and build (the same steps as CI) |

## Layout

```
src/legacy/   the prototype's modules (engine, data and store are TypeScript)
src/main.ts   entry point
tests/        engine tests
docs/         architecture, decisions, workflow, roadmap, demo script
```

## 团队文档

- [架构](docs/ARCHITECTURE.md)：现在的结构、目标架构，以及每一部分什么时候升级
- [工程决策](docs/DECISIONS.md)
- [协作流程](docs/WORKFLOW.md)：issue、Project、分支和 PR
- [路线图](docs/ROADMAP.md)：里程碑；实时进度看 [GitHub Project「Little Me Roadmap」](https://github.com/orgs/UAMMGOAT/projects/1)
- [演示说明](docs/DEMO.md)：三个区域、5 分钟演示脚本、这一版的边界
- 产品需求和验收标准：[wealth-coach-product](https://github.com/UAMMGOAT/wealth-coach-product)
