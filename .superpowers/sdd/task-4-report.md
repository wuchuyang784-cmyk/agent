# Task 4 Report: Expose Life Tools Through Capability Routing

## RED evidence

The first focused run failed before test isolation was corrected:

```text
npm.cmd run test:life-tools
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

false !== true

    at src/test-life-tools.js:20:10
```

The life-tool test had statically imported capability modules before
`runRepositoryTest` set `BAIRUI_USER_DIR`. Those imports transitively loaded
`paths` and captured the repository database path, so the create assertion saw
persistent data instead of the temporary database. The test was changed to
load schemas, router, policy, and life tools inside the isolated callback.

## GREEN evidence

After moving database-sensitive imports into the temporary database callback,
adding duplicate/confirmation/reminder-event coverage, and fixing the tool
adapters:

```text
npm.cmd run test:life-tools
life-tools repository tests passed
life tools tests passed

npm.cmd run test:tool-factory
Tool factory checks: 42/42 passed
```

The life-tool suite covers schema enums, intent routing, read-only policy,
create/list/get/update/start/complete/snooze/cancel, missing titles, invalid
dates, duplicate keys, deadline and cancellation confirmations, repeated
reminder confirmation without an orphan item, explicit reminder linkage, the
`reminder_created` event, and recommendation non-mutation with reasons and
assumptions preserved.

## Files

- `src/capabilities/schemas/life.js`: strict schemas for both life tools.
- `src/capabilities/tools/life.js`: parser/service adapters, confirmation
  pathway, reminder linkage, event/audit emission, and read-only recommendation.
- `src/capabilities/schemas.js`: schema aggregate registration.
- `src/capabilities/executor.js`: executor dispatch cases.
- `src/capabilities/marketplace/index.js`: built-in marketplace allowlist.
- `src/capabilities/tool-policy.js`: risk classification and autonomous guard.
- `src/memory/tool-router.js`: life-management intent triggers and tool group.
- `src/test-life-tools.js`: isolated contract and integration tests.
- `package.json`: `test:life-tools` script.

## Self-review

- `recommend_today` only queries owned life items and calls the pure
  recommender; it does not create reminders, mutate events, invoke `set_task`,
  call the network, or call an LLM.
- Life-item ownership is enforced by the service for get, list, transitions,
  and reminder association. Duplicate keys are checked before insertion and
  do not expose another user's item.
- Confirmation is returned before persistence for cancellation, deadline
  changes, repeated reminders, and long-task starts. Ordinary create/query,
  complete, and one-off reminders remain direct.
- Explicit reminders are linked through `reminders.life_item_id` and append a
  `reminder_created` life-item event in addition to the existing emitted event.
- Routing, schema registration, executor dispatch, marketplace registration,
  and policy classification are all covered by the focused test and existing
  tool-factory regression.

## Concerns

- Reminder creation is not transactionally coupled to life-item creation. If a
  database failure occurs while inserting or linking a reminder, the item may
  remain without its requested reminder; a later hardening pass could wrap both
  operations in one repository transaction.
- `manage_life_item` currently accepts the reminder payload as an open object;
  stricter nested reminder validation can be added when the reminder schema is
  standardized.
- Git commit was not attempted here because this workspace has the known
  `.git/index.lock` permission problem. Existing `package-lock.json` and
  unrelated task files were preserved and not staged.
