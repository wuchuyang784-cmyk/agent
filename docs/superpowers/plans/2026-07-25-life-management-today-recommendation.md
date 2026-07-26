# 今日推荐与任务提醒 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不破坏现有任务、提醒和 Scene UI 的前提下，增加可持久化、可解释、可延后和可追踪的生活事项，并支持“推荐今天该做的事”。

**Architecture:** 新增 `src/life/` 领域层和 SQLite `life_items`/`life_item_events` 表。工具层通过 `manage_life_item` 与 `recommend_today` 暴露领域能力；推荐器只读领域状态和行为事件，用户确认后的状态变化统一经 service 写回，并适配现有提醒、`current_task` 和 Scene intent。

**Tech Stack:** Node.js ESM, SQLite via `better-sqlite3`, existing capability schemas/executor, existing Scene Protocol v1, existing direct Node/Electron test scripts.

## Global Constraints

- 首期不实现日历同步、交通、账单、家庭共享、外部支付或机器学习排序。
- `current_task` 仍是唯一复杂执行任务；生活事项只能在用户明确开始后映射它。
- 所有时间存储为 ISO 8601；解析使用用户本地时区，歧义时间必须追问。
- 事项取消使用软状态；每个状态变化写入 `life_item_events`。
- 修改截止时间、取消提醒、重复提醒和启动长任务必须经过确认。
- 保持现有 `reminders`、工具审计、动态工具加载和 Scene Protocol v1 兼容。

---

### Task 1: Add Life Item Schema And Repository

**Files:**
- Modify: `src/db/schema.js`
- Modify: `src/db.js`
- Create: `src/db/repositories/life-items.js`
- Create: `src/test-life-items-repository.js`
- Modify: `package.json` (add `test:life-items-repository` script)

**Interfaces:**
- `createLifeItem(input) -> row`
- `getLifeItemByKey(itemKey) -> row | null`
- `listLifeItems({ userId, statuses, dueBefore, limit }) -> row[]`
- `updateLifeItem(itemKey, patch) -> row | null`
- `appendLifeItemEvent({ itemId, eventType, fromStatus, toStatus, payload, source }) -> event`
- `listLifeItemEvents(itemId, limit) -> event[]`
- `linkReminderToLifeItem(reminderId, itemId) -> void`

- [ ] **Step 1: Write migration and repository tests**

```js
assert.equal(createLifeItem({ itemKey: 'life_test_1', userId: 'ID:000001', title: '缴水电费', itemType: 'task' }).status, 'planned')
assert.equal(getLifeItemByKey('life_test_1').title, '缴水电费')
assert.equal(listLifeItemEvents(row.id, 10)[0].event_type, 'created')
assert.doesNotThrow(() => initializeSchema(getDB()))
```

Include tests for migration idempotency, indexed queries, soft cancellation, JSON field round-tripping, and duplicate `item_key` rejection.

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `npm run test:life-items-repository`
Expected: FAIL because the migration, repository, and script do not exist.

- [ ] **Step 3: Add idempotent schema migration**

In `src/db/schema.js`, add `CREATE TABLE IF NOT EXISTS life_items`, `CREATE TABLE IF NOT EXISTS life_item_events`, the four indexes from the design, and `ALTER TABLE reminders ADD COLUMN life_item_id INTEGER` guarded by the existing `try/catch` migration pattern.

- [ ] **Step 4: Implement repository functions**

Use prepared statements from `getDB()`. Serialize `recurrence_config`, `context_tags`, and event payload with `JSON.stringify`; parse them on reads. `createLifeItem` must insert the initial `created` event in one transaction. `updateLifeItem` must only update supplied fields and preserve `created_at`.

- [ ] **Step 5: Register and run the test**

Add the direct Electron/Node command following the existing DB test style in `package.json`, then run `npm run test:life-items-repository`.
Expected: PASS, including a second schema initialization in the same process.

- [ ] **Step 6: Commit**

```bash
git add src/db/schema.js src/db.js src/db/repositories/life-items.js src/test-life-items-repository.js package.json
git commit -m "feat: add life item persistence"
```

### Task 2: Implement Life Item Domain Service And State Machine

**Files:**
- Create: `src/life/life-item-types.js`
- Create: `src/life/life-item-parser.js`
- Create: `src/life/life-item-service.js`
- Create: `src/test-life-item-service.js`
- Modify: `src/db/repositories/life-items.js`
- Modify: `package.json` (add `test:life-item-service` script)

**Interfaces:**
- `normalizeLifeItemInput(args, now, timezone) -> normalizedInput`
- `createLifeItem(input, context) -> item`
- `transitionLifeItem(itemKey, action, input, context) -> { item, event }`
- `queryLifeItems(query, context) -> item[]`
- `getLifeItemSummary(itemKey, context) -> summary`

- [ ] **Step 1: Write state and parser tests**

```js
assert.equal(normalizeLifeItemInput({ title: '交电费', estimate_minutes: 10 }).item_type, 'task')
assert.equal(transitionLifeItem('life_1', 'complete', {}, ctx).item.status, 'done')
assert.equal(transitionLifeItem('life_1', 'snooze', { snooze_until: tomorrow }, ctx).item.status, 'snoozed')
assert.throws(() => transitionLifeItem('life_1', 'start', {}, ctx), /cancelled|done/)
```

Cover `planned -> in_progress -> done`, `planned -> snoozed -> planned`, cancellation, idempotent completion, invalid transitions, priority bounds, positive estimates, and ISO time validation.

- [ ] **Step 2: Run focused test to verify failure**

Run: `npm run test:life-item-service`
Expected: FAIL because the domain modules do not exist.

- [ ] **Step 3: Implement constants and normalization**

Define frozen arrays for item types, statuses, actions, and event types. Normalize missing `item_type` to `task`, missing priority to `2`, missing status to `planned`, and tags to a de-duplicated string array. Convert dates to ISO strings without silently changing a supplied timezone.

- [ ] **Step 4: Implement transactional transitions**

Load the item, validate the transition, update only the state timestamps relevant to the action, and append one event in a single repository transaction. Completion sets `completed_at`; snooze sets `snoozed_until`; cancellation never deletes the row. Return a stable summary for tool replies.

- [ ] **Step 5: Add reminder association hooks**

Expose a service helper that receives an existing reminder ID and writes `life_item_id`. Do not change existing reminder behavior when no life item ID is provided.

- [ ] **Step 6: Run focused tests and commit**

Run: `npm run test:life-item-service`
Expected: PASS.

```bash
git add src/life src/db/repositories/life-items.js src/test-life-item-service.js package.json
git commit -m "feat: add life item state transitions"
```

### Task 3: Build Context And Deterministic Recommendation

**Files:**
- Create: `src/life/life-context.js`
- Create: `src/life/life-item-recommender.js`
- Create: `src/test-life-recommender.js`
- Modify: `package.json` (add `test:life-recommender` script)

**Interfaces:**
- `resolveAvailableMinutes({ requestedMinutes, currentTask, config, now }) -> { minutes, source, assumption }`
- `buildLifeHistory(events, now) -> historyFeatures`
- `recommendToday({ items, context, now, includeOverdue }) -> recommendation | null`

- [ ] **Step 1: Write deterministic scoring tests**

```js
const result = recommendToday({
  items: [
    { item_key: 'late', title: '逾期事项', due_at: yesterday, estimate_minutes: 10, priority: 1, status: 'planned' },
    { item_key: 'long', title: '长事项', due_at: tomorrow, estimate_minutes: 60, priority: 3, status: 'planned' }
  ],
  context: { availableMinutes: 15, history: emptyHistory },
  now
})
assert.equal(result.item_key, 'late')
assert.ok(result.reasons.length >= 1)
```

Also test short-window fit, explicit priority, same-score stable tie-break, cancelled/done exclusion, insufficient history, and a user-provided `available_minutes` overriding inferred context.

- [ ] **Step 2: Run focused test to verify failure**

Run: `npm run test:life-recommender`
Expected: FAIL because context and recommender modules do not exist.

- [ ] **Step 3: Implement context resolution**

Prefer an explicit minute value, then treat an active `current_task` as occupied, then read configured work/rest windows, then fall back to 15 minutes with `source: 'default_short_window'` and a user-visible assumption. Keep this module free of LLM calls and network access.

- [ ] **Step 4: Implement score components and stable sort**

Implement the documented weights as pure functions. Exclude `done` and `cancelled`; exclude `snoozed` until `snoozed_until <= now`; apply conflict penalties for `in_progress` and recently recommended items. Sort by score descending, then due timestamp ascending, then `item_key` ascending.

- [ ] **Step 5: Build explanation and confidence**

Return normalized score, one or more reasons backed by actual fields, assumptions when context is inferred, and a confidence value reduced when history is sparse. Never produce a habit reason unless the matching event count meets the configured minimum of three completions.

- [ ] **Step 6: Run tests and commit**

Run: `npm run test:life-recommender`
Expected: PASS.

```bash
git add src/life/life-context.js src/life/life-item-recommender.js src/test-life-recommender.js package.json
git commit -m "feat: add explainable life item recommendations"
```

### Task 4: Expose Life Tools Through Capability Routing

**Files:**
- Create: `src/capabilities/schemas/life.js`
- Create: `src/capabilities/tools/life.js`
- Modify: `src/capabilities/schemas.js`
- Modify: `src/capabilities/executor.js`
- Modify: `src/capabilities/marketplace/index.js`
- Modify: `src/capabilities/tool-policy.js`
- Modify: `src/memory/tool-router.js`
- Create: `src/test-life-tools.js`
- Modify: `package.json` (add `test:life-tools` script)

**Interfaces:**
- `manage_life_item(args, context) -> string | object`
- `recommend_today(args, context) -> recommendationPayload`

- [ ] **Step 1: Write tool contract tests**

Test create/list/get/update/start/complete/snooze/cancel, missing title, invalid dates, duplicate create, and confirmation-required responses. Test that `recommend_today` is read-only and returns the exact `reasons` and `assumptions` produced by the recommender.

- [ ] **Step 2: Run focused test to verify failure**

Run: `npm run test:life-tools`
Expected: FAIL because schemas, executor cases, and tool functions do not exist.

- [ ] **Step 3: Add schemas and tool loading**

Define strict enums for actions and item types. Add both names to the schema aggregate, marketplace allowlist, and life-management intent routing. Keep `manage_life_item` medium risk for ordinary changes; require the existing confirmation pathway for cancellation, deadline changes, repeated reminders, and starting a long task.

- [ ] **Step 4: Implement executor adapters**

Validate arguments through `life-item-parser`, call the service, emit existing events, and return concise structured results. Use current conversation target as default `user_id`. Never call `set_task` or create a reminder implicitly from `recommend_today`.

- [ ] **Step 5: Add reminder creation linkage**

When `create_reminder` is explicitly true and confirmation has passed, call the existing reminder repository/tool path, then link the new reminder ID to the item and append `reminder_created`. Keep independent reminders unchanged.

- [ ] **Step 6: Run tests and commit**

Run: `npm run test:life-tools` and the existing `npm run test:tool-factory`.
Expected: both PASS.

```bash
git add src/capabilities src/memory/tool-router.js src/test-life-tools.js package.json
git commit -m "feat: expose life item management tools"
```

### Task 5: Add Recommendation Scene Card And Intent Handling

**Files:**
- Modify: `src/prompt.js`
- Modify: `src/capabilities/tools/life.js`
- Modify: the existing Brain UI Scene intent handler identified by `rg -n "type.*intent|name.*select|ui_set" src/ui src`
- Create: `src/test-life-scene-intent.js`
- Modify: `package.json` (add `test:life-scene-intent` script)

**Interfaces:**
- `buildRecommendationSurface(recommendation) -> { id, kind: 'stack', data, intent: 'confront', focus: true }`
- Scene selections map to `start`, `snooze`, `complete`, or `ignored` through `manage_life_item`.

- [ ] **Step 1: Write intent round-trip tests**

Assert that a recommendation creates a stable surface ID, each choice carries only semantic data, and a returned `select` intent updates the same item through the service. Assert that dismissing a card does not complete or cancel the item.

- [ ] **Step 2: Run focused test to verify failure**

Run: `npm run test:life-scene-intent`
Expected: FAIL because the surface builder and intent adapter do not exist.

- [ ] **Step 3: Build the semantic card**

Compose `stack` with `text` for title/reasons, `metric` for estimate/deadline, and `choice` for actions. Use a stable ID such as `life-recommendation:<item_key>` so updates morph the existing surface. Do not add placement, CSS, or renderer code to the core payload.

- [ ] **Step 4: Route intents through the service**

Map `now`, `snooze`, `done`, and `ignore` values to the corresponding service action. Require a follow-up time for `snooze`; return a clarification instead of guessing. Keep card and text commands on the same service path.

- [ ] **Step 5: Run tests and commit**

Run: `npm run test:life-scene-intent` and `npm run smoke:brain-ui`.
Expected: PASS; existing cards continue to render.

```bash
git add src/prompt.js src/capabilities/tools/life.js src/ui src/test-life-scene-intent.js package.json
git commit -m "feat: add today recommendation scene card"
```

### Task 6: Regression, Documentation, And Acceptance Checks

**Files:**
- Create: `src/test-life-management-e2e.js`
- Modify: `package.json` (add `test:life-management-e2e` script)
- Modify: `README.md` (document supported first-phase commands)

- [ ] **Step 1: Write end-to-end scenarios**

Cover: create a task with a Friday deadline; list today; recommend with 15 minutes; accept and start; snooze to tomorrow; complete; create and cancel an explicitly requested daily reminder; restart/reinitialize schema and query the item; verify duplicate create is idempotent.

- [ ] **Step 2: Run the new end-to-end test before broad regression**

Run: `npm run test:life-management-e2e`
Expected: PASS with no duplicate items and a complete event history.

- [ ] **Step 3: Run targeted existing regressions**

Run: `npm run test:db-schema-module`, `npm run test:tool-factory`, `npm run test:complex-task`, `npm run test:rule-context`, and `npm run smoke:brain-ui`.
Expected: PASS with no changes to existing task, reminder, tool loading, or Scene behavior.

- [ ] **Step 4: Perform acceptance review**

Verify local recommendation latency under 500ms, deterministic output for the same state, visible explanation for every recommendation, confirmation for high-impact actions, and correct behavior when a current task occupies the user.

- [ ] **Step 5: Commit documentation and final test updates**

```bash
git add src/test-life-management-e2e.js README.md package.json
git commit -m "test: cover first life management workflow"
```
