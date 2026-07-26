import assert from 'node:assert/strict'
import { runRepositoryTest } from './test-db-repository-helper.js'

await runRepositoryTest('life-management-e2e', async ({ getDB }) => {
  const { manage_life_item, recommend_today } = await import('./capabilities/tools/life.js')
  const { execManageReminder } = await import('./capabilities/tools/reminders.js')
  const { initializeSchema } = await import('./db/schema.js')
  const ctx = { userId: 'ID:000001', timezone: 'UTC', now: new Date('2026-07-25T08:00:00.000Z'), source: 'e2e' }
  const call = args => JSON.parse(manage_life_item(args, ctx))

  const created = call({ action: 'create', item_key: 'e2e_bill', title: '缴水电费', estimate_minutes: 10, priority: 3, due_at: '2026-07-26T08:00:00Z' })
  assert.equal(created.ok, true)
  assert.equal(call({ action: 'list' }).items.length, 1)

  const recommendation = JSON.parse(recommend_today({ available_minutes: 15, at: '2026-07-25T08:00:00Z' }, ctx))
  assert.equal(recommendation.ok, true)
  assert.equal(recommendation.recommendation.item_key, 'e2e_bill')
  assert.equal(recommendation.surface.id, 'life-recommendation:e2e_bill')

  assert.equal(call({ action: 'start', item_key: 'e2e_bill' }).item.status, 'in_progress')
  assert.equal(call({ action: 'snooze', item_key: 'e2e_bill', snooze_until: '2026-07-26T09:00:00Z' }).item.status, 'snoozed')

  const done = call({ action: 'create', item_key: 'e2e_done', title: '阅读 10 分钟', estimate_minutes: 10 })
  assert.equal(done.ok, true)
  assert.equal(call({ action: 'complete', item_key: 'e2e_done' }).item.status, 'done')

  const reminder = await execManageReminder({ action: 'create', kind: 'daily', task: '喝水', time: '21:00' }, { visibleTargetIds: ['ID:000001'] })
  const reminderId = Number(String(reminder).match(/#(\d+)/)?.[1])
  assert.ok(reminderId > 0)
  const cancelled = await execManageReminder({ action: 'cancel', id: reminderId }, {})
  assert.match(String(cancelled), /取消/)

  initializeSchema(getDB())
  assert.equal(call({ action: 'get', item_key: 'e2e_bill' }).item.status, 'snoozed')
  assert.ok(getDB().prepare('SELECT COUNT(*) AS n FROM life_item_events').get().n >= 5)
})

console.log('life management e2e tests passed')
