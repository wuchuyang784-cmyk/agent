# Task 3 Report: Local Context And Deterministic Recommendation

## RED evidence

Created `src/test-life-recommender.js` before either production module existed and ran:

```text
node ./src/test-life-recommender.js
ERR_MODULE_NOT_FOUND: src/life/life-context.js
```

This was the expected missing-feature failure for the new context and recommendation interfaces.

During self-review, the active-task occupancy assertion was corrected to reflect the plan's requirement that an active `current_task` consumes the user's free time. The focused run failed before the fix:

```text
npm.cmd run test:life-recommender
AssertionError: 50 !== 0
```

## GREEN evidence

After implementing the pure context/history builder and deterministic recommender, then fixing active-task occupancy:

```text
npm.cmd run test:life-recommender
life-recommender tests passed
```

The focused suite covers explicit-minute precedence, active-task occupancy, configured work/rest windows, visible default-window assumptions, history aggregation, overdue priority, short-window fit, explicit priority, stable ties, status/snooze exclusion, sparse-history confidence, absent habit claims, and explicit-minute recommendation override.

Related life-domain regression checks also pass:

```text
npm.cmd run test:life-item-service
life-item-service repository tests passed

npm.cmd run test:life-items-repository
life-items-repository repository tests passed
```

## Files

- `src/life/life-context.js`: local available-time resolution and event-history features.
- `src/life/life-item-recommender.js`: deterministic weighted ranking, exclusions, explanations, confidence, and stable alternatives.
- `src/test-life-recommender.js`: focused pure-module tests.
- `package.json`: `test:life-recommender` script.

## Self-review

- The recommender has no LLM, network, database, or tool/UI dependencies.
- The score uses the documented weights and clamps the normalized final score to 0-100.
- Candidate ordering is deterministic: score descending, due time ascending, then item key ascending.
- Reasons are generated only from item/context/history fields; sparse history cannot produce a habit reason.
- Active `current_task` occupancy resolves to zero available minutes with a visible assumption rather than presenting task duration as free time.
- Done/cancelled, unavailable, and not-yet-expired snoozed items are excluded without mutating them.

## Concerns

- Habit time buckets currently use UTC because the required `buildLifeHistory(events, now)` interface has no timezone argument. A later caller needing user-local habit buckets should normalize event timestamps before passing them or extend the interface explicitly.
- Work/rest window resolution supports contiguous `HH:mm` windows and stops at the next rest boundary; overlapping and overnight rest windows are intentionally kept conservative for this first phase.
- Internal alternatives contain only item keys and scores. Tool/UI exposure remains a later task and must continue to show only the selected recommendation unless a list is explicitly requested.

## Reviewer follow-up RED/GREEN

Added regressions before the follow-up fixes for repository-shaped events, same-hour habit matching, event-order independence, repeated recovery, overnight windows, and completion feedback. The first run failed at item metadata lookup as expected:

```text
npm.cmd run test:life-recommender
TypeError: Cannot read properties of undefined (reading 'completions')
```

The follow-up implementation then:

- accepts optional item metadata and maps real `item_id` events to item keys/tags;
- requires at least three completions in the same weekday/hour bucket before emitting a habit reason;
- retains the newest completed/recommended timestamps independent of event ordering;
- only applies recovery credit after at least two snoozes;
- handles overnight work/rest windows without overstating the available interval;
- includes completion history in the feedback component while preserving the recent-completion conflict penalty.
- treats manually supplied empty history objects as sparse when deriving confidence.

Fresh GREEN verification:

```text
npm.cmd run test:life-recommender
life-recommender tests passed

npm.cmd run test:life-item-service
life-item-service repository tests passed

npm.cmd run test:life-items-repository
life-items-repository repository tests passed
```

## Future-event follow-up RED/GREEN

Added a future-dated completed/recommended event regression and corrected the timestamp-order test so its input is genuinely newest-first. Before the fix:

```text
npm.cmd run test:life-recommender
AssertionError: Expected values to be strictly equal: 1 !== 0
```

`buildLifeHistory` now ignores events after its `now` boundary. Conflict penalties also require a non-negative event age, so a future timestamp in a manually supplied history object cannot be treated as recently completed or recommended.

GREEN verification:

```text
npm.cmd run test:life-recommender
life-recommender tests passed
```
- Git commit may be blocked by the workspace `.git/index.lock` permission issue. Existing `package-lock.json`, design documents, and earlier uncommitted task files were not intentionally modified.
