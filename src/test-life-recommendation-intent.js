import assert from 'node:assert/strict'
import { runRepositoryTest } from './test-db-repository-helper.js'

const now = new Date('2026-07-25T08:00:00.000Z')
const context = { userId: 'ID:000001', timezone: 'UTC', now }

await runRepositoryTest('life-recommendation-intent', async () => {
  const life = await import('./capabilities/tools/life.js')
  const repo = await import('./db/repositories/life-items.js')
  const { sceneStore } = await import('./scene/scene-store.js')
  sceneStore.clear()

  const create = (itemKey) => JSON.parse(life.manage_life_item({ action: 'create', item_key: itemKey, title: itemKey }, context))
  create('intent_item')
  const surface = life.buildRecommendationSurface({ item_key: 'intent_item', reasons: [] }, repo.getLifeItemByKey('intent_item'))
  sceneStore.set(surface.id, surface)
  const result = life.handleLifeRecommendationIntent({
    surface: 'life-recommendation:intent_item:choice',
    value: 'start',
    context,
  })
  assert.equal(result.ok, true)
  assert.equal(result.action, 'start')
  assert.equal(repo.getLifeItemByKey('intent_item').status, 'in_progress')
  assert.equal(sceneStore.get('life-recommendation:intent_item'), null)

  create('complete_item')
  sceneStore.set('life-recommendation:complete_item', life.buildRecommendationSurface({ item_key: 'complete_item' }, repo.getLifeItemByKey('complete_item')))
  const complete = life.handleLifeRecommendationIntent({ surface: 'life-recommendation:complete_item:choice', value: 'complete', context })
  assert.equal(complete.ok, true)
  assert.equal(repo.getLifeItemByKey('complete_item').status, 'done')

  create('ignore_item')
  sceneStore.set('life-recommendation:ignore_item', life.buildRecommendationSurface({ item_key: 'ignore_item' }, repo.getLifeItemByKey('ignore_item')))
  const ignore = life.handleLifeRecommendationIntent({ surface: 'life-recommendation:ignore_item:choice', value: 'ignore', context })
  assert.equal(ignore.ok, true)
  assert.equal(repo.getLifeItemByKey('ignore_item').status, 'planned')
  assert.equal(repo.listLifeItemEvents(repo.getLifeItemByKey('ignore_item').id, 10)[0].event_type, 'ignored')

  create('snooze_item')
  sceneStore.set('life-recommendation:snooze_item', life.buildRecommendationSurface({ item_key: 'snooze_item' }, repo.getLifeItemByKey('snooze_item')))
  const snooze = life.handleLifeRecommendationIntent({ surface: 'life-recommendation:snooze_item:choice', value: 'snooze', context })
  assert.equal(snooze.ok, false)
  assert.equal(snooze.needs_follow_up, true)
  assert.equal(repo.getLifeItemByKey('snooze_item').status, 'planned')
  assert.ok(sceneStore.get('life-recommendation:snooze_item'))

  const invalid = life.handleLifeRecommendationIntent({ surface: 'life-recommendation:missing:choice', value: 'start', context })
  assert.equal(invalid.ok, false)
  assert.equal(typeof invalid.error, 'string')
})

console.log('life recommendation intent tests passed')
