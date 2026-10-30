# M1 数据口径与 AGENT-01 接口

对应 #17 DATA-01。产品基线为 `wealth-coach-product/FLOWS-AND-ACCEPTANCE.md` 第 1 节；工程入口是 `src/legacy/data.ts`，测试统一从 `tests/fixtures/family.ts` 取得确认后的家庭，不再各自复制数字。

## 单位、日期与预算

- `profile.currency = CAD`、`amountUnit = dollars`、`incomeBasis = net_monthly`。M1 延续以 CAD 元为单位的 Engine API，允许小数金额；不是分。技术契约要求的最小货币单位迁移按 ARCHITECTURE 3.2 延后，不能仅把元数据改成 cents。
- 演示基准日 2026-10-27，排期从 2026-11 开始；`wantBy` 使用 YYYY-MM。`flexible=false` 表示固定购买月份，不提前；`true` 允许提前。延期方案可以推迟。月份索引 0 对应 2026-11。
- 每月先计入收支，再分配，再购买；购买后持续费用从次月起计入。这里不计收益、通胀和税务变化。
- 税后月收入 6,000；账单 2,500；日常 1,600（必要 800 + 可选 800）；债务 400。自由结余 1,500，必付支出 3,700。
- 备用金 500、教育金 300、退休金 0 为每月新增分配，剩余购买预算 700。已有教育金 9,000、退休金 30,000、备用金 6,000 不再算作收入或可购买资金。
- 初始购买资金 = 支票余额 3,000 − 周转底线 3,000 = 0。若低于底线，保留负值表示需要先补足，不把它截成零。
- 初始家庭建议 4 个月备用金；用户确认选 3 个月后，目标为 11,100、缺口 5,100，2027-09 补齐。不能为通过测试而把用户选择预先写进初始状态。

## 读取与缺失信息

AGENT-01 可导入 `getFinancialSnapshot(state)`（`src/legacy/financial-snapshot.ts`），或在控制台调用 `LM.getFinancialSnapshot(LM.Store.s)`。它返回：

| 字段 | 含义 |
|---|---|
| `status` | `ready` / `needs_info` / `invalid`，表示输入是否齐全有效，不表示方案一定可行 |
| `missingFields` / `invalidFields` | 字段路径，供工具补问或错误提示使用 |
| `context` | 币种、单位、税后月收入口径、基准日、开始月份、月内时序、schemaVersion、dataVersion |
| `facts` | 独立副本中的画像、购买清单、长期目标输入、优先级、紧急程度与已确认计划；不替未知目标补值 |
| `calculations` | 完整有效时返回 Engine 的 cashflow / allocation / emergency / baselineEmergency / initialPurchaseFunds；否则为 null |

此接口只读，不保存、不确认。Agent 看到非 ready 状态时先补问，不调用方案比较，也不声称可负担。`ready` 仍可能有负结余，必须检查 `allocation.over` 和方案的 `feasible`。新增读取层不改变 `shared/tools.ts`、系统提示词或工具循环。

`emergency` 使用已确认计划的备用金时间线，`baselineEmergency` 表示未应用该计划调整的基线。选 D 后前者为 2027-10，后者为 2027-09；目标卡、检查和预览读取前者。`Engine.ef(profile)` 保留基线 API，新增 `Engine.currentEf(state)` 提供当前计划时间线。每月常规分配仍为 500，临时调整单列 `adjustment`，不把临时少存改写成永久分配。

数值 null / undefined / 空白表示未知；明确 0 才表示零。负金额、非有限数、字符串数值、非整数债务月份为无效；负结余属于计算结果，应保留。`debts=[]` 表示明确没有债务，缺少债务列表不能理解为空列表。未知债务月供、购买价格或持续费用会阻止确定性方案计算。旧 Engine 入口遇到不完整数据抛出带 readiness 的 FinancialDataError，工具应捕获并转成结构化错误。

两个保留的派生设置例外：`ef.months=null` 表示使用建议月数，`ef.necessary=null` 表示按账单计算。界面在“Reset to recommendation”后恢复派生，不把它当作用户确认了一个数值。教育金额和退休年龄未补问时仍为未知，目标没有因每月有分配就自动成为已知。

画像表单空白留在待确认草稿中，禁止确认且保留原正式画像；购买清单空白存为 null，并显示补全提示。均不使用 Number(value) || 0 处理这些入口。

## 存档与版本

- `State.version = 4` 是存储结构版本；`State.dataVersion = family-2026-10-v1` 是样例来源修订。两者均不表示画像修改次数。
- v3 已使用相同的税后月 CAD 元口径，升级只补元信息；保留所有金额、未知值、用户确认的备用金月数、目标、计划、任务与对话。恢复时清除中断的 typing 状态。
- 未知旧版、未来版或损坏内容先在 localStorage 的 `xiaoxiaodewo-demo-en-recovery` 留备份，再打开新 demo，并提示用户；已有不同备份时另加唯一后缀，不覆盖旧备份。备份或读取失败时禁止本会话覆盖原存档。`Store.recovery.backupKey` 返回本次备份位置，Reset demo 不删除恢复副本。
- 画像修订号、旧方案 stale、expectedVersion 和幂等事件属于 STATE-01；calcRef 属于 NUM-01。本 PR 不把存储格式版本冒充这些能力。

## 验证

固定验证值：自由结余 1,500、购买预算 700、备用金目标 11,100；A 缺 600；B 机器人 2027-05；C 电脑 1,200 于 2027-01 购买；D 前 6 个月每月少存备用金 100，教育金保持 300，备用金补齐延至 2027-10。

自动检查包括未知／零／无效值、币种与单位不兼容、长期目标未知、专款不重复分配、v3 无损升级、损坏存档备份和备份失败保护。浏览器验收记录见 `docs/ACCEPTANCE-2026-10-30.md`。
