import { CANONICAL_USER_ID, normalizeConversationPartyId } from '../db/utils.js'
import * as repository from '../db/repositories/life-items.js'
import { normalizeLifeItemInput } from './life-item-parser.js'
import { LIFE_ITEM_ACTIONS } from './life-item-types.js'

function contextValue(context = {}, key, fallback) {
  return context[key] ?? fallback
}

function userIdFor(context = {}) {
  return normalizeConversationPartyId(context.userId ?? context.user_id ?? CANONICAL_USER_ID)
}

function nowFor(context = {}) {
  const value = context.now ?? new Date()
  return value instanceof Date ? value : new Date(value)
}

function makeItemKey() {
  return `life_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function ownedItem(itemKey, context) {
  const item = repository.getLifeItemByKey(itemKey)
  if (!item) throw new Error(`life item not found: ${itemKey}`)
  if (item.user_id !== userIdFor(context)) throw new Error(`life item not found: ${itemKey}`)
  return item
}

export function createLifeItem(input = {}, context = {}) {
  const now = nowFor(context)
  const normalized = normalizeLifeItemInput(input, now, contextValue(context, 'timezone', 'UTC'))
  const itemKey = normalized.item_key || makeItemKey()
  return repository.createLifeItem({ ...normalized, item_key: itemKey, user_id: userIdFor(context), source: normalized.source || context.source || '' })
}

function normalizedTransitionInput(item, input, context, status) {
  const merged = { ...item, ...input, status, title: item.title, item_key: item.item_key }
  return normalizeLifeItemInput(merged, nowFor(context), contextValue(context, 'timezone', 'UTC'))
}

export function transitionLifeItem(itemKey, action, input = {}, context = {}) {
  if (!LIFE_ITEM_ACTIONS.includes(action)) throw new Error(`unsupported life item action: ${action}`)
  const item = ownedItem(itemKey, context)
  if (action === 'complete' && item.status === 'done') return { item, event: null }

  const transitions = {
    start: new Set(['planned']),
    complete: new Set(['planned', 'in_progress']),
    snooze: new Set(['planned', 'in_progress']),
    replan: new Set(['snoozed']),
    cancel: new Set(['inbox', 'planned', 'in_progress', 'snoozed']),
  }
  if (!transitions[action].has(item.status)) throw new Error(`cannot ${action} item from ${item.status}`)

  const now = nowFor(context)
  const source = context.source || input.source || ''
  let nextStatus
  let patch = {}
  let eventType
  if (action === 'start') {
    nextStatus = 'in_progress'; eventType = 'started'; patch = { status: nextStatus, snoozed_until: null }
  } else if (action === 'complete') {
    nextStatus = 'done'; eventType = 'completed'; patch = { status: nextStatus, completed_at: now.toISOString(), snoozed_until: null }
  } else if (action === 'snooze') {
    const normalized = normalizedTransitionInput(item, { ...input, snoozed_until: input.snooze_until ?? input.snoozed_until }, context, 'snoozed')
    if (!normalized.snoozed_until) throw new Error('snooze_until is required')
    if (new Date(normalized.snoozed_until).getTime() <= now.getTime()) throw new Error('snooze_until must be in the future')
    nextStatus = 'snoozed'; eventType = 'snoozed'; patch = { status: nextStatus, snoozed_until: normalized.snoozed_until }
  } else if (action === 'replan') {
    const normalized = normalizedTransitionInput(item, input, context, 'planned')
    nextStatus = 'planned'; eventType = 'replanned'; patch = { status: nextStatus, snoozed_until: null }
    for (const field of ['due_at', 'available_after', 'estimate_minutes', 'priority', 'context_tags', 'recurrence_type', 'recurrence_config', 'notes']) {
      if (input[field] !== undefined || input[({ due_at: 'dueAt', available_after: 'availableAfter', estimate_minutes: 'estimateMinutes', context_tags: 'contextTags', recurrence_type: 'recurrenceType', recurrence_config: 'recurrenceConfig' }[field])] !== undefined) patch[field] = normalized[field]
    }
  } else {
    nextStatus = 'cancelled'; eventType = 'cancelled'; patch = { status: nextStatus }
  }

  const result = repository.updateLifeItemAndAppendEvent(itemKey, patch, {
    eventType,
    fromStatus: item.status,
    toStatus: nextStatus,
    expectedFromStatus: item.status,
    payload: input,
    source,
  })
  if (result) return result
  // Another writer may have completed the item after our initial read. Re-read
  // the committed state and preserve completion idempotence without an event.
  const latest = ownedItem(itemKey, context)
  if (action === 'complete' && latest.status === 'done') return { item: latest, event: null }
  throw new Error(`life item changed while attempting to ${action}`)
}

export function queryLifeItems(query = {}, context = {}) {
  const statuses = query.statuses ?? (query.status ? [query.status] : undefined)
  const items = repository.listLifeItems({ userId: userIdFor(context), statuses, dueBefore: query.due_before ?? query.dueBefore, limit: query.limit ?? 100 })
  const type = query.item_type ?? query.itemType
  const search = query.search == null ? '' : String(query.search).trim().toLowerCase()
  const tags = query.context_tags ?? query.contextTags
  return items.filter(item => {
    if (type && item.item_type !== type) return false
    if (search && !`${item.title} ${item.notes}`.toLowerCase().includes(search)) return false
    if (tags && ![].concat(tags).every(tag => item.context_tags.includes(tag))) return false
    return true
  })
}

export function getLifeItemSummary(itemKey, context = {}) {
  const item = ownedItem(itemKey, context)
  const events = repository.listLifeItemEvents(item.id, 100)
  return {
    ...item,
    event_count: events.length,
    last_event: events[0] || null,
    events,
  }
}

export function associateReminder(itemKey, reminderId, context = {}) {
  const item = ownedItem(itemKey, context)
  if (!Number.isInteger(Number(reminderId)) || Number(reminderId) <= 0) throw new Error('reminder_id must be a positive integer')
  if (!repository.linkReminderToLifeItem(Number(reminderId), item.id, userIdFor(context))) throw new Error(`reminder not found or not owned by user: ${reminderId}`)
  return repository.getLifeItemByKey(itemKey)
}

export const associateReminderWithLifeItem = associateReminder
export const associateReminderWithItem = associateReminder
export const linkReminderToLifeItem = associateReminder
