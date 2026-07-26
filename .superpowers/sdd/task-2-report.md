# Task 2 Report: Life Item Domain Service And State Machine

## RED evidence

Added `src/test-life-item-service.js` before the domain modules existed and ran:

```text
npm.cmd run test:life-item-service
ERR_MODULE_NOT_FOUND: src/life/life-item-parser.js
```

This confirmed the focused test failed for the expected missing-feature reason.

## GREEN evidence

After implementing the parser, constants, service, and repository transaction helper:

```text
npm.cmd run test:life-item-service
life-item-service repository tests passed

npm.cmd run test:life-items-repository
life-items-repository repository tests passed
```

The focused test covers default normalization, tag de-duplication, priority/estimate/date/recurrence validation, planned/in-progress/done transitions, snooze/replan, cancellation without deletion, idempotent completion, invalid transitions, summary/query behavior, and reminder association.

## Files

- `src/life/life-item-types.js`: frozen domain constants.
- `src/life/life-item-parser.js`: input normalization and validation.
- `src/life/life-item-service.js`: create/query/summary APIs, state machine, and reminder association.
- `src/db/repositories/life-items.js`: atomic update-plus-event transaction entry point and reminder update result.
- `src/test-life-item-service.js`: focused Electron-runtime tests.
- `package.json`: `test:life-item-service` script.

## Self-review

- State transitions append one event inside the same SQLite transaction as the item update.
- Completion records `completed_at`; snooze records `snoozed_until`; cancellation is soft.
- Completion is idempotent and does not append a duplicate event.
- Service operations enforce the context user before reading or mutating an item.
- Existing independent reminder behavior and repository APIs remain unchanged.

## Concerns

- Date-only input requires an explicit timezone; date-times are normalized to UTC ISO strings after validating an explicit offset.
- The current parser validates the supported daily/weekly/monthly recurrence shapes but does not calculate future occurrences; scheduling remains a later task.
- Git commit may be blocked by the workspace's `.git/index.lock` permission issue; no package-lock or design/plan files were intentionally edited.

## Review fixes (follow-up RED/GREEN)

The reviewer-requested regression assertions were added before the fixes. The first focused run failed at the new IANA date-only assertion because `Asia/Shanghai` was treated as a numeric offset. After implementing all four fixes, both focused suites pass:

```text
npm.cmd run test:life-item-service
life-item-service repository tests passed

npm.cmd run test:life-items-repository
life-items-repository repository tests passed
```

## Timestamp calendar validation follow-up

Added RED assertions for `2026-02-30T10:00:00Z` and `2026-04-31T10:00:00+08:00`; the first failed with `Missing expected exception`. Calendar validation now runs against the leading `YYYY-MM-DD` for both date-only and timezone-qualified timestamp inputs before JavaScript date parsing.

GREEN verification:

```text
npm.cmd run test:life-item-service
life-item-service repository tests passed

npm.cmd run test:life-items-repository
life-items-repository repository tests passed
```

Fixes included:

- Date-only values now resolve midnight through `Intl.DateTimeFormat` for IANA zones (and continue to support UTC and explicit offsets).
- Reminder linking scopes the update by the context user's `user_id`; cross-user reminder association is rejected.
- Recurrence clock validation now rejects hours above 23 and minutes above 59.
- Transition events compare `expectedFromStatus` inside the SQLite write transaction. A stale completion returns the committed `done` item without appending a second event.

## Date-only calendar validation follow-up

Added regression assertions for `2026-02-30` and `2026-04-31` before changing the parser. The RED run failed with `Missing expected exception`, confirming JavaScript had normalized the invalid date. The parser now validates month bounds, days per month, and Gregorian leap years before timezone conversion.

GREEN verification:

```text
npm.cmd run test:life-item-service
life-item-service repository tests passed

npm.cmd run test:life-items-repository
life-items-repository repository tests passed
```
