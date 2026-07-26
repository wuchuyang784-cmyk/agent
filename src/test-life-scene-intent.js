import assert from 'node:assert/strict'
import { sceneStore } from './scene/scene-store.js'
import { buildRecommendationSurface } from './capabilities/tools/life.js'

sceneStore.clear()
const recommendation = {
  item_key: 'life_scene_1',
  score: 88,
  reasons: ['距离截止还有 1 天'],
}
const surface = buildRecommendationSurface(recommendation, { title: '缴水电费', estimate_minutes: 10 })
assert.equal(surface.id, 'life-recommendation:life_scene_1')
assert.equal(surface.kind, 'stack')
assert.equal(surface.intent, 'confront')
assert.equal(surface.focus, true)
assert.equal(surface.data.children[2].kind, 'choice')
assert.deepEqual(surface.data.children[2].data.options.map(option => option.value), ['start', 'snooze', 'complete', 'ignore'])

sceneStore.set(surface.id, surface)
sceneStore.set(surface.id, buildRecommendationSurface({ ...recommendation, score: 91 }, { title: '缴水电费', estimate_minutes: 10 }))
assert.equal(sceneStore.snapshot().surfaces.filter(item => item.id === surface.id).length, 1)

console.log('life scene intent tests passed')
