import assert from 'node:assert/strict'
import { runRepositoryTest } from './test-db-repository-helper.js'

await runRepositoryTest('life-items-repository', async (connection) => {
  const { getDB, closeDBForTest } = connection
  const repo = await import('./db/repositories/life-items.js')
  const db = getDB()

  // Migrations must be safe to run repeatedly on an existing database.
  const { initializeSchema } = await import('./db/schema.js')
  assert.doesNotThrow(() => initializeSchema(db))
  assert.doesNotThrow(() => initializeSchema(db))
  const lifeIndexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_life_items_%'`).all().map(({ name }) => name)
  assert.ok(lifeIndexes.includes('idx_life_items_status_due'))
  assert.ok(lifeIndexes.includes('idx_life_items_user_status'))
  const indexedPlan = db.prepare(`EXPLAIN QUERY PLAN SELECT * FROM life_items WHERE status = ? AND due_at <= ?`).all('planned', '2026-07-26T00:00:00.000Z').map(row => row.detail).join(' ')
  assert.match(indexedPlan, /idx_life_items_status_due/)

  const row = repo.createLifeItem({
    itemKey: 'life_test_1',
    userId: 'ID:000001',
    title: '缴纳电费',
    itemType: 'task',
    dueAt: '2026-07-25T10:00:00.000Z',
    estimateMinutes: 15,
    contextTags: ['finance', 'home'],
    recurrenceConfig: { interval: 1, unit: 'month' },
  })
  assert.equal(row.status, 'planned')
  assert.equal(row.item_key, 'life_test_1')
  assert.deepEqual(row.context_tags, ['finance', 'home'])
  assert.deepEqual(row.recurrence_config, { interval: 1, unit: 'month' })
  assert.equal(repo.getLifeItemByKey('life_test_1').title, '缴纳电费')
  assert.throws(() => repo.createLifeItem({ itemKey: 'life_test_1', userId: 'ID:000001', title: 'duplicate', itemType: 'task' }), /UNIQUE|constraint/i)

  const events = repo.listLifeItemEvents(row.id, 10)
  assert.equal(events.length, 1)
  assert.equal(events[0].event_type, 'created')
  assert.deepEqual(events[0].payload_json, { itemKey: 'life_test_1' })

  repo.createLifeItem({ itemKey: 'life_test_2', userId: 'ID:000001', title: '阅读', itemType: 'habit', dueAt: '2026-07-26T10:00:00.000Z' })
  repo.createLifeItem({ itemKey: 'life_test_3', userId: 'other-user', title: '清洁', itemType: 'task', dueAt: '2026-07-24T10:00:00.000Z' })
  assert.equal(repo.listLifeItems({ userId: 'ID:000001', statuses: ['planned'], dueBefore: '2026-07-26T00:00:00.000Z', limit: 1 }).length, 1)
  assert.equal(repo.listLifeItems({ userId: 'ID:000001', statuses: ['planned'] })[0].item_key, 'life_test_1')

  const updated = repo.updateLifeItem('life_test_1', { status: 'cancelled', notes: '已由银行代扣', contextTags: ['finance'] })
  assert.equal(updated.status, 'cancelled')
  assert.deepEqual(updated.context_tags, ['finance'])
  assert.ok(repo.getLifeItemByKey('life_test_1'))

  const customEvent = repo.appendLifeItemEvent({ itemId: row.id, eventType: 'snoozed', fromStatus: 'cancelled', toStatus: 'cancelled', payload: { until: 'tomorrow' }, source: 'test' })
  assert.equal(customEvent.event_type, 'snoozed')
  assert.deepEqual(customEvent.payload_json, { until: 'tomorrow' })
  assert.equal(repo.listLifeItemEvents(row.id, 1).length, 1)

  const reminderId = db.prepare(`INSERT INTO reminders (user_id, due_at, task, system_message) VALUES (?, ?, ?, ?)`).run('ID:000001', '2026-07-25T12:00:00.000Z', '缴费', '提醒').lastInsertRowid
  repo.linkReminderToLifeItem(reminderId, row.id)
  assert.equal(db.prepare('SELECT life_item_id FROM reminders WHERE id = ?').get(reminderId).life_item_id, row.id)
  closeDBForTest()
})
