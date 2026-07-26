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

**Requirements:**

- Follow TDD: write tool contract tests, run expected RED, implement minimal adapters, rerun GREEN.
- Define strict schema enums for `manage_life_item` actions `create|list|get|update|start|complete|snooze|cancel`, item types `task|routine`, and `recommend_today` parameters `available_minutes`, `at`, `include_overdue`.
- Add both tools to schema aggregate, executor dispatch, marketplace allowlist, risk policy, and life-management intent routing. Follow existing tool loading patterns.
- `manage_life_item` must use `life-item-parser` and `life-item-service`; use current conversation target as default user. Return concise structured results and existing event/audit behavior.
- `recommend_today` is read-only: it must not mutate items, create reminders, call `set_task`, or call network/LLM code.
- Require existing confirmation pathway for cancellation, deadline changes, repeated reminders, and starting a long task. Ordinary create/query/recommend/complete need no confirmation.
- If `create_reminder` is explicitly true and confirmation passed, use existing reminder creation path, link `reminders.life_item_id`, and append `reminder_created`; independent reminders remain unchanged.
- Preserve package-lock and existing capabilities.

**Tests to include:**

- create/list/get/update/start/complete/snooze/cancel happy paths.
- Missing title, invalid dates, duplicate create, confirmation-required responses.
- `recommend_today` read-only behavior and propagation of `reasons`/`assumptions`.
- Explicit reminder linkage and no implicit reminder/task creation.
- Existing `npm.cmd run test:tool-factory` remains green.

The implementer must write `.superpowers/sdd/task-4-report.md` with RED/GREEN evidence, files, self-review and concerns, then commit only Task 4 files if Git permits.
