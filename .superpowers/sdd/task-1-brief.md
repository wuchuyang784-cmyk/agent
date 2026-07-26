# Task 1: 生活推荐意图适配器

**Files:**
- Modify: `src/capabilities/tools/life.js`
- Modify: `src/api.js:198-234`
- Modify: `src/test-life-scene-intent.js`
- Create: `src/test-life-recommendation-intent.js`

**Interfaces:**
- `getLifeRecommendationSurfaceId(surface) -> string|null`
- `handleLifeRecommendationIntent({ surface, value, context }) -> object`

Implement test-first. Use `runRepositoryTest` to create a planned item and construct a recommendation surface. The test must cover:

```js
const result = handleLifeRecommendationIntent({
  surface: 'life-recommendation:intent_item:choice',
  value: 'start',
  context: { userId: 'ID:000001', timezone: 'UTC', now },
})
assert.equal(result.ok, true)
assert.equal(result.action, 'start')
assert.equal(getLifeItemByKey('intent_item').status, 'in_progress')
```

Also cover `complete`, `ignore`, and `snooze` without `snooze_until`. `ignore` must keep the item `planned` and append an `ignored` event. Missing snooze time must return `needs_follow_up: true` without changing the item.

Parse `life-recommendation:<item_key>:choice`. Delegate `start` and `complete` through `manage_life_item`; remove the root surface only after a successful mutation. Invalid values or missing items return a structured error and must not throw through the WebSocket handler.

In `api.js`, handle life recommendation `select` intents before the generic UI intent branch. For `needs_follow_up`, enqueue a visible user-priority `APP_SIGNAL` message (`queue: 'user', persist: false`). For successful actions, enqueue a silent background signal (`queue: 'background', persist: false, silent: true`).

Global constraints:
- Do not write the database from the frontend.
- `snooze` without a time must not guess a fixed duration.
- `ignore` is not `cancel`.

Report file: `.superpowers/sdd/task-1-report.md`. Report status, changed files, tests and output, and concerns. Do not commit because this checkout may reject `.git/index.lock`; leave changes in the shared worktree.
