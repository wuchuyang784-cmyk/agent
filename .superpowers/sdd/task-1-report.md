# Task 1 Report: Life Recommendation Intent Adapter

Status: complete

## Changed files

- `src/capabilities/tools/life.js`
  - Added `getLifeRecommendationSurfaceId(surface)`.
  - Added `handleLifeRecommendationIntent({ surface, value, context })`.
  - Delegates `start`, `complete`, and timestamped `snooze` through `manage_life_item`.
  - Records `ignored` as an append-only event without changing item status.
  - Returns `needs_follow_up: true` for snooze without a timestamp.
  - Removes the recommendation root surface only after a successful action.
  - Converts invalid/missing-item failures into structured results.
- `src/api.js`
  - Handles life recommendation `select` intents before the generic UI intent branch.
  - Enqueues visible user-priority APP_SIGNAL messages for follow-up/errors.
  - Enqueues silent background APP_SIGNAL messages for successful actions.
- `src/test-life-recommendation-intent.js`
  - Added repository-isolated tests for start, complete, ignore, snooze follow-up, surface removal, and missing-item errors.

## TDD evidence

Initial run through plain Node:

```text
ERR_DLOPEN_FAILED: better-sqlite3 was compiled against NODE_MODULE_VERSION 130; this Node requires 127.
```

The same test through the project's Electron runtime failed at the intended red assertion:

```text
TypeError: life.handleLifeRecommendationIntent is not a function
```

After implementation, focused tests passed:

```text
$ ELECTRON_RUN_AS_NODE=1 electron src/test-life-recommendation-intent.js
life-recommendation-intent repository tests passed
life recommendation intent tests passed

$ node src/test-life-scene-intent.js
life scene intent tests passed

$ ELECTRON_RUN_AS_NODE=1 electron src/test-life-tools.js
life-tools repository tests passed
life tools tests passed

$ ELECTRON_RUN_AS_NODE=1 electron src/test-life-management-e2e.js
life-management-e2e repository tests passed
life management e2e tests passed
```

Syntax checks also passed for `src/capabilities/tools/life.js` and `src/api.js`.

## Concerns

- There is no dedicated WebSocket integration test for the new `api.js` branch in this task; the routing branch is syntax-checked and uses the adapter's tested structured results.
- Plain Node cannot execute repository tests in this checkout because the installed native `better-sqlite3` binary targets a different Node ABI; Electron is the supported test runtime and was used for all database tests.
- No commit was created, per the task instruction.
