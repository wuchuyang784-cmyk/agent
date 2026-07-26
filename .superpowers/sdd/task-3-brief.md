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

**Requirements:**

- Follow TDD: write tests, run and observe expected failure, implement minimal code, rerun to pass.
- Keep context and recommender pure/local: no LLM calls and no network access.
- Resolve available minutes in this order: explicit user minutes; active `current_task` occupancy; configured work/rest windows; default 15-minute short window with a visible assumption.
- Implement the documented deterministic weights: urgency .30, explicit priority .20, time fit .20, habit match .15, overdue recovery .10, feedback .05, minus conflict penalty.
- Urgency: overdue 100, due within 24h 90, within 3 days 70, no due date grows with age.
- Priority maps low/normal/important/urgent to 25/50/75/100.
- Time fit favors estimates <= available minutes; with unknown availability favor 5-15 minute items.
- Habit match uses same-tag weekday/time completion rate; insufficient history returns neutral and must not invent a habit reason.
- Overdue recovery boosts repeatedly snoozed items; conflict penalty reduces in-progress, just-completed, or recently recommended items.
- Exclude done/cancelled items and snoozed items until snooze expiry. Sort stably by score descending, due time ascending, item_key ascending.
- Return item_key, score, reasons, assumptions, confidence, and internal alternatives. Expose only one item when requested.
- Add tests for overdue priority, short-window fit, explicit priority, stable ties, exclusion, sparse history, and explicit minutes override.

**Example assertion:**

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

The implementer must write `.superpowers/sdd/task-3-report.md` with RED/GREEN evidence, files, self-review and concerns, then commit only Task 3 files if Git permits.
