BASE: 0c29b78feb50480c63b0e6880e8ce4c6dcc59cbd
TASK 1 CHANGED FILES

diff --git a/src/api.js b/src/api.js
index 00bfff0..2df3bdb 100644
--- a/src/api.js
+++ b/src/api.js
@@ -1,13 +1,14 @@
 import http from 'http'
 import crypto from 'crypto'
 import { WebSocketServer } from 'ws'
 import { handleSceneConnection, setSceneIntentHandler } from './scene/scene-server.js'
 import { sceneStore } from './scene/scene-store.js'
+import { handleLifeRecommendationIntent, getLifeRecommendationSurfaceId } from './capabilities/tools/life.js'
 import { pushMessage } from './inbound-message.js'
 import { getConfig, insertUISignal } from './db.js'
 import { emitEvent, setStickyEvent } from './events.js'
 import { getNetworkConfig, getSecurity, setSecurity } from './config.js'
 import { createCloudASRSession, resolveCloudASRSessionConfig, routeCloudASRClientPayload } from './voice/cloud-asr.js'
 import { jsonResponse } from './api/utils.js'
 import { handleActivationRoutes } from './api/routes/activation.js'
 import { handleAdminRoutes } from './api/routes/admin.js'
@@ -223,16 +224,47 @@ function attachSceneProtocol() {
           '[security settings change] User cancelled - settings unchanged\n(Internal context refresh only. Do NOT call send_message.)',
           'APP_SIGNAL',
           { queue: 'background', persist: false, silent: true },
         )
       }
       return
     }
 
+    if (name === 'select' && getLifeRecommendationSurfaceId(surface)) {
+      const result = handleLifeRecommendationIntent({
+        surface,
+        value: data.value,
+        context: { ...data, ...(data.context || {}), source: 'scene:life-recommendation' },
+      })
+      if (result.needs_follow_up) {
+        pushMessage(
+          `UI:${surface}`,
+          `[life recommendation] Please ask the user when to snooze ${surface}.\n(Internal context refresh only.)`,
+          'APP_SIGNAL',
+          { queue: 'user', persist: false },
+        )
+      } else if (result.ok) {
+        pushMessage(
+          'SYSTEM',
+          `[life recommendation] ${result.action} applied for ${surface}\n(Internal context refresh only. Do NOT call send_message.)`,
+          'APP_SIGNAL',
+          { queue: 'background', persist: false, silent: true },
+        )
+      } else {
+        pushMessage(
+          `UI:${surface}`,
+          `[life recommendation] ${result.error || 'Unable to apply selection'}\n(Internal context refresh only.)`,
+          'APP_SIGNAL',
+          { queue: 'user', persist: false },
+        )
+      }
+      return
+    }
+
     if (!SCENE_PASSIVE_INTENTS.has(name)) {
       pushMessage(`UI:${surface}`, `[UI intent surface=${surface} name=${name}]\n${JSON.stringify(data, null, 2)}`, 'APP_SIGNAL')
     }
   })
 
   return sceneWss
 }
 

UNTRACKED FILE src/test-life-recommendation-intent.js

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

FULL CURRENT src/capabilities/tools/life.js

import { createReminder } from '../../db/repositories/reminders.js'
import { emitEvent } from '../../events.js'
import { PRIMARY_USER_ID } from '../../identity.js'
import { normalizeConversationPartyId } from '../../db/utils.js'
import { recommendToday } from '../../life/life-item-recommender.js'
import * as lifeService from '../../life/life-item-service.js'
import { normalizeLifeItemInput } from '../../life/life-item-parser.js'
import * as lifeRepository from '../../db/repositories/life-items.js'
import { sceneStore } from '../../scene/scene-store.js'

function targetUser(context = {}, args = {}) {
  return normalizeConversationPartyId(
    args.user_id || context.userId || context.user_id || context.visibleTargetIds?.[0] || context.allowedTargetIds?.[0] || PRIMARY_USER_ID,
  )
}

function contextFor(context, args) {
  return { ...context, userId: targetUser(context, args), source: context.source || 'tool:manage_life_item' }
}

function json(payload) { return JSON.stringify(payload, null, 2) }

export function buildRecommendationSurface(recommendation, item = null) {
  if (!recommendation?.item_key) return null
  const title = item?.title || recommendation.item_key
  const reasonText = Array.isArray(recommendation.reasons) ? recommendation.reasons.join('�?) : ''
  const estimate = item?.estimate_minutes ?? item?.estimateMinutes
  return {
    id: `life-recommendation:${recommendation.item_key}`,
    kind: 'stack',
    intent: 'confront',
    focus: true,
    data: {
      gap: 'md',
      children: [
        { id: `life-recommendation:${recommendation.item_key}:text`, kind: 'text', data: { title: '今日推荐', body: `${title}${reasonText ? `\n${reasonText}` : ''}` } },
        { id: `life-recommendation:${recommendation.item_key}:metric`, kind: 'metric', data: { label: '预计耗时', value: estimate || '未知', unit: estimate ? '分钟' : '' } },
        { id: `life-recommendation:${recommendation.item_key}:choice`, kind: 'choice', data: { prompt: '接下来怎么处理�?, options: [
          { value: 'start', label: '现在�?, tone: 'primary' },
          { value: 'snooze', label: '稍后提醒', tone: 'default' },
          { value: 'complete', label: '已完�?, tone: 'default' },
          { value: 'ignore', label: '忽略', tone: 'default' },
        ] } },
      ],
    },
  }
}

export function getLifeRecommendationSurfaceId(surface) {
  const value = String(surface || '')
  const prefix = 'life-recommendation:'
  const suffix = ':choice'
  if (!value.startsWith(prefix) || !value.endsWith(suffix)) return null
  const itemKey = value.slice(prefix.length, -suffix.length)
  return itemKey ? `${prefix}${itemKey}` : null
}

export function handleLifeRecommendationIntent({ surface, value, context = {} } = {}) {
  const rootSurfaceId = getLifeRecommendationSurfaceId(surface)
  if (!rootSurfaceId) return { ok: false, error: 'invalid life recommendation surface' }
  const itemKey = rootSurfaceId.slice('life-recommendation:'.length)
  const action = String(value || '').trim().toLowerCase()
  if (!['start', 'complete', 'ignore', 'snooze'].includes(action)) {
    return { ok: false, error: `unsupported recommendation action: ${action || '(empty)'}`, action }
  }

  const suppliedContext = context && typeof context === 'object' ? context : {}
  const ctx = { ...suppliedContext, source: suppliedContext.source || 'scene:life-recommendation' }
  try {
    const item = lifeService.getLifeItemSummary(itemKey, ctx)
    if (action === 'snooze' && !suppliedContext.snooze_until && !suppliedContext.snoozed_until) {
      return { ok: false, action, needs_follow_up: true, error: 'snooze_until is required', item }
    }

    let result
    if (action === 'ignore') {
      const event = lifeRepository.appendLifeItemEvent({
        itemId: item.id,
        eventType: 'ignored',
        fromStatus: item.status,
        toStatus: item.status,
        payload: { surface: rootSurfaceId },
        source: ctx.source,
      })
      result = { ok: true, action, item: lifeRepository.getLifeItemByKey(itemKey), event }
    } else {
      const raw = manage_life_item({
        action,
        item_key: itemKey,
        confirmed: true,
        snooze_until: suppliedContext.snooze_until || suppliedContext.snoozed_until,
      }, ctx)
      result = JSON.parse(raw)
    }

    if (result?.ok === true) sceneStore.set(rootSurfaceId, null)
    return result
  } catch (error) {
    return { ok: false, action, error: error.message }
  }
}

function confirmation(action, reason, args) {
  return { ok: false, confirmation_required: true, action, reason, pending_args: args }
}

function needsConfirmation(action, args, item = null) {
  if (args.confirmed === true) return null
  if (action === 'cancel') return confirmation(action, 'cancellation changes persistent life data', args)
  if (action === 'update' && (args.due_at !== undefined || args.dueAt !== undefined)) return confirmation(action, 'changing a deadline changes persistent planning', args)
  if (args.create_reminder === true && (args.recurrence_type || args.reminder?.kind && args.reminder.kind !== 'once')) return confirmation(action, 'creating a repeated reminder requires confirmation', args)
  if (action === 'start' && Number(item?.estimate_minutes || args.estimate_minutes || 0) >= 120) return confirmation(action, 'starting a long task requires confirmation', args)
  return null
}

function createLinkedReminder(item, args, context) {
  if (args.create_reminder !== true) return null
  const reminder = args.reminder || {}
  const dueAt = reminder.due_at || args.due_at
  if (!dueAt) throw new Error('create_reminder requires reminder.due_at or due_at')
  const date = new Date(dueAt)
  if (Number.isNaN(date.getTime())) throw new Error('reminder.due_at must be a valid ISO 8601 date')
  const userId = targetUser(context, args)
  const result = createReminder({
    userId,
    dueAt: date.toISOString(),
    task: reminder.task || item.title,
    systemMessage: reminder.system_message || `Reminder for life item ${item.item_key}`,
    source: 'tool:manage_life_item',
    recurrenceType: reminder.kind && reminder.kind !== 'once' ? reminder.kind : null,
    recurrenceConfig: reminder.config || null,
  })
  const reminderId = Number(result.lastInsertRowid)
  const linked = lifeService.associateReminder(item.item_key, reminderId, { ...context, userId })
  const reminderEvent = lifeRepository.appendLifeItemEvent({
    itemId: item.id,
    eventType: 'reminder_created',
    fromStatus: item.status,
    toStatus: item.status,
    payload: { reminder_id: reminderId, due_at: date.toISOString() },
    source: 'tool:manage_life_item',
  })
  emitEvent('reminder_created', { id: reminderId, user_id: userId, life_item_id: item.id, task: reminder.task || item.title, due_at: date.toISOString() })
  return { id: reminderId, item: linked, event: reminderEvent }
}

export function manage_life_item(args = {}, context = {}) {
  const action = String(args.action || '').trim().toLowerCase()
  if (!action) return json({ ok: false, error: 'action is required' })
  const ctx = contextFor(context, args)
  try {
    if (action === 'create') {
      const duplicate = args.item_key ? lifeRepository.getLifeItemByKey(args.item_key) : null
      if (duplicate && duplicate.user_id !== ctx.userId) return json({ ok: false, error: 'duplicate life item' })
      if (duplicate) return json({ ok: false, error: 'duplicate life item', item: duplicate })
      const pending = needsConfirmation(action, args)
      if (pending) return json(pending)
      const created = lifeService.createLifeItem(args, ctx)
      const reminder = args.create_reminder === true ? createLinkedReminder(created, args, ctx) : null
      return json({ ok: true, action, item: reminder?.item || created, reminder: reminder ? { id: reminder.id } : null })
    }
    if (action === 'list') return json({ ok: true, action, items: lifeService.queryLifeItems(args, ctx) })
    if (action === 'get') return json({ ok: true, action, item: lifeService.getLifeItemSummary(args.item_key, ctx) })

    const item = lifeService.getLifeItemSummary(args.item_key, ctx)
    const pending = needsConfirmation(action, args, item)
    if (pending) return json(pending)
    if (action === 'update') {
      const normalized = normalizeLifeItemInput({ ...item, ...args, item_key: item.item_key, title: args.title ?? item.title, status: item.status }, ctx.now || new Date(), ctx.timezone || 'UTC')
      const patch = {}
      for (const field of ['title', 'item_type', 'priority', 'due_at', 'available_after', 'estimate_minutes', 'recurrence_type', 'recurrence_config', 'context_tags', 'notes']) {
        if (args[field] !== undefined || args[{ item_type: 'itemType', due_at: 'dueAt', available_after: 'availableAfter', estimate_minutes: 'estimateMinutes', recurrence_type: 'recurrenceType', recurrence_config: 'recurrenceConfig', context_tags: 'contextTags' }[field]] !== undefined) patch[field] = normalized[field]
      }
      const next = lifeRepository.updateLifeItem(item.item_key, patch)
      const event = lifeRepository.appendLifeItemEvent({ itemId: next.id, eventType: 'replanned', fromStatus: item.status, toStatus: next.status, payload: args, source: ctx.source })
      return json({ ok: true, action, item: next, event })
    }
    if (['start', 'complete', 'snooze', 'cancel'].includes(action)) {
      const transitioned = lifeService.transitionLifeItem(args.item_key, action, args, ctx)
      return json({ ok: true, action, item: transitioned.item, event: transitioned.event })
    }
    return json({ ok: false, error: `unsupported action: ${action}` })
  } catch (error) {
    return json({ ok: false, action, error: error.message })
  }
}

export function recommend_today(args = {}, context = {}) {
  try {
    const ctx = contextFor(context, args)
    const items = lifeService.queryLifeItems({}, ctx)
    const history = lifeRepository.listLifeItemEventsForUser(ctx.userId, 500)
    const now = args.at ? new Date(args.at) : new Date()
    if (Number.isNaN(now.getTime())) return json({ ok: false, error: 'at must be a valid ISO 8601 date' })
    const result = recommendToday({
      items,
      now,
      includeOverdue: args.include_overdue !== false,
      context: { ...context, available_minutes: args.available_minutes, history, current_task: context.current_task, config: context.config },
    })
    const item = result ? items.find(candidate => candidate.item_key === result.item_key) : null
    const surface = buildRecommendationSurface(result, item)
    if (surface) sceneStore.set(surface.id, surface)
    return json({ ok: true, recommendation: result, surface })
  } catch (error) {
    return json({ ok: false, error: error.message })
  }
}

export const execManageLifeItem = manage_life_item
export const execRecommendToday = recommend_today
