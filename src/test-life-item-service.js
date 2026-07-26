import assert from 'node:assert/strict'
import { runRepositoryTest } from './test-db-repository-helper.js'

const now = new Date('2026-07-25T08:00:00.000Z')
const tomorrow = '2026-07-26T08:00:00.000Z'

await runRepositoryTest('life-item-service', async ({ getDB, closeDBForTest }) => {
  const parser = await import('./life/life-item-parser.js')
  const service = await import('./life/life-item-service.js')
  const repo = await import('./db/repositories/life-items.js')
  const ctx = { userId: 'ID:000001', now, timezone: 'UTC', source: 'test' }

  const normalized = parser.normalizeLifeItemInput({ title: '交电费', estimate_minutes: 10, context_tags: ['home', 'home', 'finance'] }, now, 'UTC')
  assert.equal(normalized.item_type, 'task')
  assert.equal(normalized.priority, 2)
  assert.equal(normalized.status, 'planned')
  assert.deepEqual(normalized.context_tags, ['home', 'finance'])
  assert.equal(normalized.estimate_minutes, 10)
  assert.equal(parser.normalizeLifeItemInput({ title: '上海日程', due_at: '2026-07-26' }, now, 'Asia/Shanghai').due_at, '2026-07-25T16:00:00.000Z')
  assert.throws(() => parser.normalizeLifeItemInput({ title: '无效日期', due_at: '2026-02-30' }, now, 'Asia/Shanghai'), /ISO|date/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: '无效日期', due_at: '2026-04-31' }, now, 'UTC'), /ISO|date/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: '无效时间戳', due_at: '2026-02-30T10:00:00Z' }, now, 'UTC'), /ISO|date/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: '无效时间戳', due_at: '2026-04-31T10:00:00+08:00' }, now, 'Asia/Shanghai'), /ISO|date/i)

  assert.throws(() => parser.normalizeLifeItemInput({ title: 'x', estimate_minutes: 0 }, now, 'UTC'), /estimate/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: 'x', priority: 6 }, now, 'UTC'), /priority/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: 'x', due_at: 'tomorrow' }, now, 'UTC'), /ISO|date/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: 'x', recurrence_type: 'daily', recurrence_config: {} }, now, 'UTC'), /recurrence/i)
  assert.throws(() => parser.normalizeLifeItemInput({ title: 'x', recurrence_type: 'daily', recurrence_config: { time: '99:99' } }, now, 'UTC'), /time/i)

  const item = service.createLifeItem({ ...normalized, item_key: 'life_1' }, ctx)
  assert.equal(item.status, 'planned')
  assert.equal(item.item_key, 'life_1')

  const started = service.transitionLifeItem('life_1', 'start', {}, ctx)
  assert.equal(started.item.status, 'in_progress')
  assert.equal(started.event.event_type, 'started')
  const completed = service.transitionLifeItem('life_1', 'complete', {}, ctx)
  assert.equal(completed.item.status, 'done')
  assert.ok(completed.item.completed_at)
  const eventCount = repo.listLifeItemEvents(completed.item.id, 20).length
  assert.equal(eventCount, 3)

  const idempotent = service.transitionLifeItem('life_1', 'complete', {}, ctx)
  assert.equal(idempotent.item.status, 'done')
  assert.equal(idempotent.event, null)
  assert.equal(repo.listLifeItemEvents(completed.item.id, 20).length, eventCount)
  assert.throws(() => service.transitionLifeItem('life_1', 'start', {}, ctx), /done|cancelled/i)

  const snoozeItem = service.createLifeItem({ title: '取快递', item_key: 'life_2' }, ctx)
  const snoozed = service.transitionLifeItem('life_2', 'snooze', { snooze_until: tomorrow }, ctx)
  assert.equal(snoozed.item.status, 'snoozed')
  assert.equal(snoozed.item.snoozed_until, tomorrow)
  const replanned = service.transitionLifeItem('life_2', 'replan', {}, ctx)
  assert.equal(replanned.item.status, 'planned')
  assert.equal(replanned.item.snoozed_until, null)

  const cancelled = service.createLifeItem({ title: '取消事项', item_key: 'life_3' }, ctx)
  const cancelledResult = service.transitionLifeItem('life_3', 'cancel', {}, ctx)
  assert.equal(cancelledResult.item.status, 'cancelled')
  assert.ok(repo.getLifeItemByKey('life_3'))
  assert.throws(() => service.transitionLifeItem('life_3', 'start', {}, ctx), /cancelled/i)

  const queried = service.queryLifeItems({ statuses: ['planned'] }, ctx)
  assert.ok(queried.every(entry => entry.user_id === ctx.userId))
  const summary = service.getLifeItemSummary('life_1', ctx)
  assert.equal(summary.item_key, 'life_1')
  assert.equal(summary.status, 'done')

  const reminderId = getDB().prepare('INSERT INTO reminders (user_id, due_at, task, system_message) VALUES (?, ?, ?, ?)').run(ctx.userId, tomorrow, '取快递', '提醒').lastInsertRowid
  service.associateReminder('life_2', reminderId, ctx)
  assert.equal(getDB().prepare('SELECT life_item_id FROM reminders WHERE id = ?').get(reminderId).life_item_id, snoozeItem.id)
  const foreignReminderId = getDB().prepare('INSERT INTO reminders (user_id, due_at, task, system_message) VALUES (?, ?, ?, ?)').run('other-user', tomorrow, '他人提醒', '提醒').lastInsertRowid
  assert.throws(() => service.associateReminder('life_2', foreignReminderId, ctx), /owner|user|not found/i)

  const staleCompletion = repo.updateLifeItemAndAppendEvent('life_1', { status: 'done' }, {
    expectedFromStatus: 'in_progress', eventType: 'completed', fromStatus: 'in_progress', toStatus: 'done', source: 'race-test',
  })
  assert.equal(staleCompletion, null)
  assert.equal(repo.listLifeItemEvents(completed.item.id, 20).filter(event => event.event_type === 'completed').length, 1)
  closeDBForTest()
})
