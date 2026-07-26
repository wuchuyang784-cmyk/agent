# 全场景生活管理首期：今日推荐与任务提醒设计

## 1. 背景

Bairui 已有持续运行主循环、SQLite 持久化、任务/提醒工具、记忆检索、时间感知、工具注册与 Scene UI 协议。当前任务模型主要表示唯一的“正在执行任务”，提醒模型主要表示到点触发的动作，无法承载大量可排序、可延后、可追踪的日常事项。

本设计定义全场景生活管理的第一个可交付闭环：用户可以自然语言记录生活事项，查看今日事项，获得基于截止时间、历史行为和当前空闲时间的单项推荐，并接受、开始、延后、完成或取消该事项。

## 2. 目标

- 为未来的账单、出行、文件、物品、家庭和习惯能力提供统一的生活事项底座。
- 支持自然语言创建、查询、更新、开始、完成、延后和取消事项。
- 对“推荐今天该做的事”给出一项可解释、可复现的推荐。
- 复用现有提醒、当前任务、记忆、审计和 Scene UI，不破坏旧行为。
- 对修改截止时间、取消提醒、重复提醒和启动复杂任务等副作用使用确认流程。

## 3. 非目标

首期不实现日历同步、交通路线、账单自动抓取、家庭成员共享、外部支付、复杂机器学习排序或新的 Scene 协议版本。首期不把现有唯一 `current_task` 改造成多任务执行引擎。

## 4. 架构

```text
用户消息
  -> manage_life_item / recommend_today
  -> life-item-service
  -> life_items + life_item_events
  -> life-context + life-item-recommender
  -> 文本回复 + Scene stack/text/metric/choice
  -> 用户 intent
  -> 状态变化、提醒同步、行为事件
```

新增代码按领域边界组织：

- `src/life/life-item-types.js`：类型、状态、事件常量。
- `src/life/life-item-parser.js`：工具参数规范化、相对时间和字段校验。
- `src/life/life-item-service.js`：事项增删改查、状态转换、提醒关联。
- `src/life/life-context.js`：当前任务、空闲窗口和历史行为特征。
- `src/life/life-item-recommender.js`：评分、排序和推荐解释。
- `src/db/repositories/life-items.js`：事项与事件的 SQLite 访问。
- `src/capabilities/schemas/life.js`：生活事项工具 schema。
- `src/capabilities/tools/life.js`：工具执行器。

接入点包括 `src/capabilities/schemas.js`、`src/capabilities/executor.js`、`src/capabilities/marketplace/index.js`、`src/capabilities/tool-policy.js`、`src/memory/tool-router.js`、`src/prompt.js` 和 Brain UI 的 Scene intent 处理。首期不新增公共 `/life/*` API，优先通过现有 `/message`、SSE 和 Scene UI 验证闭环。

## 5. 数据模型

### 5.1 `life_items`

```text
id                  INTEGER PRIMARY KEY
item_key            TEXT UNIQUE
user_id             TEXT NOT NULL
title               TEXT NOT NULL
item_type           TEXT NOT NULL         -- task | routine
status              TEXT NOT NULL         -- inbox | planned | in_progress | done | snoozed | cancelled
priority            INTEGER DEFAULT 2     -- 0=低, 1=普通, 2=重要, 3=紧急
due_at              TEXT                  -- ISO 8601
available_after     TEXT
estimate_minutes    INTEGER
recurrence_type     TEXT                  -- null | daily | weekly | monthly
recurrence_config   TEXT                  -- JSON
context_tags        TEXT                  -- JSON
source              TEXT                  -- user | imported | assistant
notes               TEXT
reminder_id         INTEGER               -- 关联 reminders.id，可为空
created_at          TEXT NOT NULL
updated_at          TEXT NOT NULL
completed_at        TEXT
snoozed_until       TEXT
```

索引覆盖 `(status, due_at)`、`(user_id, status)`、`(user_id, updated_at)` 和 `(item_type, recurrence_type)`。

### 5.2 `life_item_events`

```text
id                  INTEGER PRIMARY KEY
item_id             INTEGER NOT NULL
event_type          TEXT NOT NULL
                    -- created | planned | started | completed
                    -- snoozed | cancelled | accepted
                    -- ignored | reminder_created
from_status         TEXT
to_status           TEXT
payload_json        TEXT
occurred_at         TEXT NOT NULL
source              TEXT NOT NULL
```

事件用于统计完成时段、延后次数、推荐接受率和预计/实际耗时偏差。每次状态变化必须写事件；取消采用软状态，不物理删除。

### 5.3 现有提醒兼容

`reminders` 增加可空 `life_item_id`。独立提醒继续按现有逻辑工作；生活事项创建的提醒携带关联 ID。提醒触发时写入生活事件，事项完成或取消时按策略取消关联的待触发提醒。

## 6. 推荐算法

第一版使用确定性、可解释的 0-100 评分：

```text
score =
  0.30 * urgency
+ 0.20 * explicit_priority
+ 0.20 * time_fit
+ 0.15 * habit_match
+ 0.10 * overdue_recovery
+ 0.05 * feedback
- conflict_penalty
```

- `urgency`：逾期 100；24 小时内 90；3 天内 70；无截止时间按停留时间递增。
- `explicit_priority`：低/普通/重要/紧急映射为 25/50/75/100。
- `time_fit`：预计耗时不超过空闲时间时得高分；超过时显著降分；无空闲信息时优先 5-15 分钟事项。
- `habit_match`：按同类标签的星期和时段完成率计算；数据不足返回中性分。
- `overdue_recovery`：多次延后但未逾期的事项适度加分。
- `feedback`：接受、忽略、完成等历史反馈形成小幅调整。
- `conflict_penalty`：已在执行、刚完成或刚推荐的事项降分。

推荐器返回 `item_key`、`score`、`reasons`、`assumptions`、`confidence` 和内部备选项。用户要求“推荐今天该做的事”时只展示一项；要求列表时才展示多项。不得从不足的历史数据推断不存在的习惯。

首期空闲时间的优先级为：用户本轮明确给出的分钟数、当前 `current_task` 占用、用户工作/休息时段配置、默认短空闲窗口。无法可靠判断时必须在推荐中说明假设。

## 7. 工具与交互

### 7.1 `manage_life_item`

支持 `create | list | get | update | start | complete | snooze | cancel`。参数包括 `item_key`、`title`、`item_type`、`priority`、`due_at`、`available_after`、`estimate_minutes`、重复配置、标签、备注、延后时间和是否创建提醒。

### 7.2 `recommend_today`

支持 `available_minutes`、`at` 和 `include_overdue`。只读事项和事件，不自动变更事项。

### 7.3 状态与副作用

- 新事项默认进入 `planned`。
- 用户明确“现在做”才进入 `in_progress`；需要复杂执行时才映射到现有 `set_task`。
- “完成”是幂等操作，写入一次有效状态变化。
- 延后保留原截止时间和新时间。
- 创建重复提醒、修改截止时间、取消已有提醒、批量取消和启动长任务需要确认。
- 创建普通待办、查询、查看推荐和标记完成无需确认。
- 内容+时间窗口或稳定 `item_key` 去重，重复请求不得创建重复事项。

### 7.4 Scene UI

使用现有 `stack`、`text`、`metric` 和 `choice` 组合推荐卡片，按钮意图为“现在做”“延后”“完成”“忽略”。前端只上报 intent，业务决策仍由 Agent Core 和 life-item-service 完成。文本和卡片调用同一服务入口。

## 8. 实施阶段

### 阶段 1：领域底座

增加表、迁移、repository、service 和状态机；为 reminders 增加关联字段；先完成迁移幂等、事件写入和重启恢复测试。

### 阶段 2：工具闭环

增加 schema、执行器、白名单、风险策略和动态加载；接入自然语言创建、查询、更新、完成、延后、取消和提醒创建；处理中文相对时间和缺失字段追问。

### 阶段 3：推荐器

实现 `life-context`、评分、解释、置信度和事件反馈；增加 `recommend_today`；验证逾期、空闲窗口、稳定排序和无历史数据降级。

### 阶段 4：卡片与回归

完成 Scene choice intent 回流；让卡片和文本操作共享服务；运行任务、提醒、工具路由、运行时投递、记忆和 Scene 回归测试。

## 9. 测试与验收

- 单元测试：时间解析、周期计算、评分、状态机、稳定排序。
- 仓储测试：迁移幂等、事件写入、关联提醒、重启恢复。
- 工具契约测试：参数校验、确认策略、幂等和错误消息。
- 集成测试：`/message -> tool -> DB -> reply/Scene`。
- 手工验收：截止时间、相对时间、重复创建、当前任务冲突、提醒触发和卡片按钮。

验收指标：本地推荐正常情况下小于 500ms；相同状态得到相同推荐；重复创建不产生重复事项；状态、提醒和事件一致；每次推荐至少给出一个可验证原因；高影响操作不绕过确认；现有回归测试无新增失败。

## 10. 风险控制

- 时间歧义统一按用户时区处理，无法确认时追问。
- 默认不主动创建提醒，重复提醒合并并可关闭。
- `current_task` 作为冲突因素，不被推荐器擅自覆盖。
- 历史不足使用中性分并明确提示。
- SQLite 迁移幂等，失败时保持只读降级。
- 首期生活事件不直接写入长期记忆，由后续摘要器提炼。
- 严格限制首期范围，不接入日历、账单、家庭或交通外部服务。
