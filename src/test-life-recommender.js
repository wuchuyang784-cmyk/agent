import assert from 'node:assert/strict'
import { resolveAvailableMinutes, buildLifeHistory } from './life/life-context.js'
import { recommendToday } from './life/life-item-recommender.js'

const now = new Date('2026-07-25T08:00:00.000Z')
const iso = minutes => new Date(now.getTime() + minutes * 60_000).toISOString()

function item(itemKey, overrides = {}) {
  return {
    item_key: itemKey,
    title: itemKey,
    due_at: null,
    estimate_minutes: 10,
    priority: 2,
    context_tags: [],
    status: 'planned',
    ...overrides,
  }
}

assert.deepEqual(resolveAvailableMinutes({ requestedMinutes: 25, currentTask: { estimate_minutes: 90 }, now }), {
  minutes: 25,
  source: 'explicit',
  assumption: null,
})

const occupied = resolveAvailableMinutes({
  currentTask: { active: true, started_at: new Date(now.getTime() - 10 * 60_000).toISOString(), estimate_minutes: 60 },
  now,
})
assert.equal(occupied.source, 'current_task')
assert.equal(occupied.minutes, 0)
assert.match(occupied.assumption, /当前任务/)

const configured = resolveAvailableMinutes({
  config: { work_windows: [{ start: '09:00', end: '17:00' }], rest_windows: [{ start: '12:00', end: '13:00' }], timezone: 'UTC' },
  now: new Date('2026-07-25T10:00:00.000Z'),
})
assert.equal(configured.source, 'configured_window')
assert.equal(configured.minutes, 120)

const fallback = resolveAvailableMinutes({ now })
assert.equal(fallback.minutes, 15)
assert.equal(fallback.source, 'default_short_window')
assert.match(fallback.assumption, /15/)

const history = buildLifeHistory([
  { item_key: 'exercise', event_type: 'completed', occurred_at: '2026-07-18T08:10:00.000Z', context_tags: ['health'] },
  { item_key: 'exercise', event_type: 'completed', occurred_at: '2026-07-20T08:10:00.000Z', context_tags: ['health'] },
  { item_key: 'exercise', event_type: 'completed', occurred_at: '2026-07-22T08:10:00.000Z', context_tags: ['health'] },
])
assert.equal(history.completionCount, 3)
assert.equal(history.byTag.health.completions, 3)

const mappedHistory = buildLifeHistory([
  { item_id: 42, event_type: 'completed', occurred_at: '2026-07-18T08:10:00.000Z', payload_json: {} },
  { item_id: 42, event_type: 'completed', occurred_at: '2026-07-11T08:10:00.000Z', payload_json: {} },
], now, [{ id: 42, item_key: 'mapped', context_tags: ['health'] }])
assert.equal(mappedHistory.byItem.mapped.completions, 2)
assert.deepEqual(mappedHistory.byTag.health.completions, 2)
assert.equal(mappedHistory.byItem.mapped.lastCompletedAt, '2026-07-18T08:10:00.000Z')
const newestFirstRecommendations = buildLifeHistory([
  { item_key: 'mapped', event_type: 'recommended', occurred_at: '2026-07-21T08:00:00.000Z' },
  { item_key: 'mapped', event_type: 'recommended', occurred_at: '2026-07-20T08:00:00.000Z' },
], now)
assert.equal(newestFirstRecommendations.byItem.mapped.lastRecommendedAt, '2026-07-21T08:00:00.000Z')
const futureHistory = buildLifeHistory([
  { item_key: 'future', event_type: 'recommended', occurred_at: '2026-07-26T08:00:00.000Z' },
  { item_key: 'future', event_type: 'completed', occurred_at: '2026-07-26T09:00:00.000Z' },
], now)
assert.equal(futureHistory.completionCount, 0)
assert.equal(futureHistory.byItem.future, undefined)
const futureScore = recommendToday({ items: [item('future')], context: { availableMinutes: 15, history: futureHistory }, now }).score
const baselineScore = recommendToday({ items: [item('future')], context: { availableMinutes: 15, history: {} }, now }).score
assert.equal(futureScore, baselineScore)
const suppliedFutureHistory = {
  completionCount: 0,
  byTag: {},
  byItem: { future: { completions: 0, snoozes: 0, accepted: 0, ignored: 0, lastCompletedAt: '2026-07-26T09:00:00.000Z', lastRecommendedAt: '2026-07-26T08:00:00.000Z' } },
}
const suppliedFutureScore = recommendToday({ items: [item('future')], context: { availableMinutes: 15, history: suppliedFutureHistory }, now }).score
assert.equal(suppliedFutureScore, baselineScore)

const habitAtOtherHour = buildLifeHistory([
  { item_key: 'morning', event_type: 'completed', occurred_at: '2026-07-18T10:00:00.000Z', context_tags: ['health'] },
  { item_key: 'morning', event_type: 'completed', occurred_at: '2026-07-11T10:00:00.000Z', context_tags: ['health'] },
  { item_key: 'morning', event_type: 'completed', occurred_at: '2026-07-04T10:00:00.000Z', context_tags: ['health'] },
], now)
const noWrongHourHabit = recommendToday({
  items: [item('morning', { context_tags: ['health'] })],
  context: { availableMinutes: 15, history: habitAtOtherHour },
  now,
})
assert.ok(!noWrongHourHabit.reasons.some(reason => /习惯|同类|时间段/i.test(reason)))

const overnight = resolveAvailableMinutes({
  config: { work_windows: [{ start: '22:00', end: '02:00' }], rest_windows: [{ start: '00:30', end: '01:00' }], timezone: 'UTC' },
  now: new Date('2026-07-25T23:00:00.000Z'),
})
assert.equal(overnight.source, 'configured_window')
assert.equal(overnight.minutes, 90)
const atWindowEnd = resolveAvailableMinutes({
  config: { work_windows: [{ start: '09:00', end: '17:00' }] },
  now: new Date('2026-07-25T17:00:00.000Z'),
})
assert.equal(atWindowEnd.source, 'default_short_window')

const late = recommendToday({
  items: [
    item('late', { title: 'Overdue', due_at: '2026-07-24T08:00:00.000Z', estimate_minutes: 10, priority: 1 }),
    item('long', { title: 'Tomorrow long', due_at: iso(24 * 60), estimate_minutes: 60, priority: 3 }),
  ],
  context: { availableMinutes: 15, history: {} },
  now,
})
assert.equal(late.item_key, 'late')
assert.ok(late.reasons.length >= 1)
assert.ok(late.score > 0)

const shortFit = recommendToday({
  items: [
    item('short', { estimate_minutes: 10, priority: 1, due_at: iso(48 * 60) }),
    item('long', { estimate_minutes: 60, priority: 3, due_at: iso(48 * 60) }),
  ],
  context: { availableMinutes: 15, history: {} },
  now,
})
assert.equal(shortFit.item_key, 'short')
assert.ok(shortFit.reasons.some(reason => /10|fit|minute/i.test(reason)))

const priority = recommendToday({
  items: [
    item('urgent', { priority: 3, due_at: iso(3 * 24 * 60), estimate_minutes: 10 }),
    item('low', { priority: 0, due_at: iso(3 * 24 * 60), estimate_minutes: 10 }),
  ],
  context: { availableMinutes: 15, history: {} },
  now,
})
assert.equal(priority.item_key, 'urgent')

const tie = recommendToday({
  items: [
    item('b', { due_at: iso(24 * 60) }),
    item('a', { due_at: iso(24 * 60) }),
  ],
  context: { availableMinutes: 15, history: {} },
  now,
})
assert.equal(tie.item_key, 'a')

const filtered = recommendToday({
  items: [
    item('done', { status: 'done' }),
    item('cancelled', { status: 'cancelled' }),
    item('sleeping', { status: 'snoozed', snoozed_until: iso(60) }),
    item('ready', { status: 'planned' }),
  ],
  context: { availableMinutes: 15, history: {} },
  now,
})
assert.equal(filtered.item_key, 'ready')

const sparse = recommendToday({
  items: [item('exercise', { context_tags: ['health'] })],
  context: { availableMinutes: 15, history: buildLifeHistory([{ item_key: 'exercise', event_type: 'completed', occurred_at: iso(-24 * 60), context_tags: ['health'] }], now) },
  now,
})
assert.ok(!sparse.reasons.some(reason => /habit|usual|routine/i.test(reason)))
assert.ok(sparse.confidence < 1)
const sparseObject = recommendToday({ items: [item('sparse-object')], context: { availableMinutes: 15, history: { completionCount: 0, byTag: {}, byItem: {} } }, now })
assert.ok(sparseObject.confidence < 1)

const override = recommendToday({
  items: [item('fit', { estimate_minutes: 20 }), item('tiny', { estimate_minutes: 5 })],
  context: { availableMinutes: 15, requestedMinutes: 20, history: {} },
  now,
})
assert.equal(override.assumptions[0], 'available_minutes=20')
assert.equal(override.item_key, 'fit')

const oneSnooze = buildLifeHistory([{ item_key: 'recover', event_type: 'snoozed', occurred_at: iso(-60) }], now)
const twoSnoozes = buildLifeHistory([
  { item_key: 'recover', event_type: 'snoozed', occurred_at: iso(-60) },
  { item_key: 'recover', event_type: 'snoozed', occurred_at: iso(-120) },
], now)
const oneRecovery = recommendToday({ items: [item('recover')], context: { availableMinutes: 15, history: oneSnooze }, now })
const repeatedRecovery = recommendToday({ items: [item('recover')], context: { availableMinutes: 15, history: twoSnoozes }, now })
assert.ok(!oneRecovery.reasons.some(reason => /延期|恢复/i.test(reason)))
assert.ok(repeatedRecovery.reasons.some(reason => /延期|恢复/i.test(reason)))
assert.ok(repeatedRecovery.score > oneRecovery.score)

const completionFeedback = buildLifeHistory([{ item_key: 'feedback', event_type: 'completed', occurred_at: iso(-180) }], now)
const feedbackResult = recommendToday({
  items: [item('feedback'), item('plain')],
  context: { availableMinutes: 15, history: completionFeedback },
  now,
})
assert.equal(feedbackResult.item_key, 'feedback')

console.log('life-recommender tests passed')
