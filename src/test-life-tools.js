import assert from 'node:assert/strict'
import { runRepositoryTest } from './test-db-repository-helper.js'
await runRepositoryTest('life-tools', async ({ getDB, closeDBForTest }) => {
  const { TOOL_SCHEMAS } = await import('./capabilities/schemas.js')
  const { selectTools: selectToolsFromRouter } = await import('./memory/tool-router.js')
  const { evaluateToolPolicy } = await import('./capabilities/tool-policy.js')
  const { manage_life_item, recommend_today } = await import('./capabilities/tools/life.js')
  const lifeRepository = await import('./db/repositories/life-items.js')
  assert.deepEqual(TOOL_SCHEMAS.manage_life_item.function.parameters.properties.action.enum, ['create', 'list', 'get', 'update', 'start', 'complete', 'snooze', 'cancel'])
  assert.deepEqual(TOOL_SCHEMAS.recommend_today.function.parameters.properties.include_overdue.type, 'boolean')
  assert.ok(selectToolsFromRouter({ messageBody: 'recommend today' }).includes('recommend_today'))
  assert.equal(evaluateToolPolicy('recommend_today', {}, {}).allowed, true)
  const ctx = { userId: 'ID:000001', timezone: 'UTC', now: new Date('2026-07-25T08:00:00.000Z'), source: 'test' }
  const call = (args) => JSON.parse(manage_life_item(args, ctx))

  assert.equal(call({ action: 'create' }).ok, false)
  assert.match(call({ action: 'create', title: 'bad date', due_at: 'tomorrow' }).error, /ISO|date/i)
  const created = call({ action: 'create', item_key: 'tool_item_1', title: 'Pay rent', estimate_minutes: 10, due_at: '2026-07-26T08:00:00Z', priority: 3 })
  assert.equal(created.ok, true)
  assert.equal(created.item.item_key, 'tool_item_1')
  assert.equal(call({ action: 'create', item_key: 'tool_item_1', title: 'duplicate' }).ok, false)
  const repeatedPending = call({ action: 'create', item_key: 'tool_item_repeat', title: 'Repeat task', due_at: '2026-07-26T08:00:00Z', create_reminder: true, reminder: { kind: 'daily', due_at: '2026-07-26T08:00:00Z' } })
  assert.equal(repeatedPending.confirmation_required, true)
  assert.equal(call({ action: 'list' }).items.length, 1)
  assert.equal(call({ action: 'get', item_key: 'tool_item_1' }).item.item_key, 'tool_item_1')

  const deadline = call({ action: 'update', item_key: 'tool_item_1', due_at: '2026-07-27T08:00:00Z' })
  assert.equal(deadline.confirmation_required, true)
  const updated = call({ action: 'update', item_key: 'tool_item_1', due_at: '2026-07-27T08:00:00Z', confirmed: true })
  assert.equal(updated.ok, true)
  assert.equal(updated.item.due_at, '2026-07-27T08:00:00.000Z')
  assert.equal(call({ action: 'start', item_key: 'tool_item_1' }).ok, true)
  assert.equal(call({ action: 'complete', item_key: 'tool_item_1' }).item.status, 'done')

  const snooze = call({ action: 'create', item_key: 'tool_item_2', title: 'Call dentist' })
  assert.equal(snooze.ok, true)
  assert.equal(call({ action: 'snooze', item_key: 'tool_item_2', snooze_until: '2026-07-26T08:00:00Z' }).item.status, 'snoozed')
  assert.equal(call({ action: 'cancel', item_key: 'tool_item_2' }).confirmation_required, true)
  assert.equal(call({ action: 'cancel', item_key: 'tool_item_2', confirmed: true }).item.status, 'cancelled')

  const reminder = call({ action: 'create', item_key: 'tool_item_3', title: 'Take medicine', due_at: '2026-07-26T08:00:00Z', create_reminder: true, reminder: { due_at: '2026-07-26T08:00:00Z', task: 'Take medicine' }, confirmed: true })
  assert.equal(reminder.ok, true)
  const linked = getDB().prepare('SELECT life_item_id FROM reminders WHERE id = ?').get(reminder.reminder.id)
  assert.equal(linked.life_item_id, reminder.item.id)
  assert.equal(getDB().prepare('SELECT COUNT(*) AS n FROM reminders').get().n, 1)
  assert.equal(getDB().prepare("SELECT COUNT(*) AS n FROM life_item_events WHERE item_id = ? AND event_type = 'reminder_created'").get(reminder.item.id).n, 1)

  const before = getDB().prepare('SELECT COUNT(*) AS n FROM life_item_events').get().n
  const recommendation = JSON.parse(recommend_today({ available_minutes: 15, at: '2026-07-25T08:00:00Z' }, ctx))
  assert.equal(recommendation.ok, true)
  assert.ok(recommendation.recommendation === null || Array.isArray(recommendation.recommendation.reasons))
  assert.ok(recommendation.surface === null || recommendation.surface.id.startsWith('life-recommendation:'))
  assert.equal(getDB().prepare('SELECT COUNT(*) AS n FROM life_item_events').get().n, before)
  assert.equal(getDB().prepare('SELECT COUNT(*) AS n FROM reminders').get().n, 1)
  assert.ok(lifeRepository.listLifeItemEventsForUser('ID:000001', 100).length >= 1)
  closeDBForTest()
})

console.log('life tools tests passed')
