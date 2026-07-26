import { getDB } from '../connection.js'
import { CANONICAL_USER_ID, normalizeConversationPartyId } from '../utils.js'

const JSON_FIELDS = new Set(['recurrence_config', 'context_tags'])
const ROW_FIELDS = [
  'item_key', 'user_id', 'title', 'item_type', 'status', 'priority', 'due_at',
  'available_after', 'estimate_minutes', 'recurrence_type', 'recurrence_config',
  'context_tags', 'source', 'notes', 'reminder_id', 'completed_at', 'snoozed_until',
]

function encode(value) {
  if (value == null) return null
  return JSON.stringify(value)
}

function decode(value, fallback) {
  if (value == null || value === '') return fallback
  try { return JSON.parse(value) } catch { return fallback }
}

function mapRow(row) {
  if (!row) return null
  return {
    ...row,
    recurrence_config: decode(row.recurrence_config, null),
    context_tags: decode(row.context_tags, []),
  }
}

function mapEvent(row) {
  if (!row) return null
  return { ...row, payload_json: decode(row.payload_json, {}) }
}

export function createLifeItem(input = {}) {
  const db = getDB()
  const itemKey = input.itemKey ?? input.item_key
  const userId = normalizeConversationPartyId(input.userId || input.user_id || CANONICAL_USER_ID)
  const values = {
    item_key: itemKey,
    user_id: userId,
    title: input.title || '',
    item_type: input.itemType || input.item_type || 'task',
    status: input.status || 'planned',
    priority: input.priority ?? 3,
    due_at: input.dueAt ?? input.due_at ?? null,
    available_after: input.availableAfter ?? input.available_after ?? null,
    estimate_minutes: input.estimateMinutes ?? input.estimate_minutes ?? null,
    recurrence_type: input.recurrenceType ?? input.recurrence_type ?? null,
    recurrence_config: input.recurrenceConfig !== undefined ? encode(input.recurrenceConfig) : encode(input.recurrence_config),
    context_tags: encode(input.contextTags ?? input.context_tags ?? []),
    source: input.source || '',
    notes: input.notes || '',
    reminder_id: input.reminderId ?? input.reminder_id ?? null,
    completed_at: input.completedAt ?? input.completed_at ?? null,
    snoozed_until: input.snoozedUntil ?? input.snoozed_until ?? null,
  }
  const columns = Object.keys(values)
  const placeholders = columns.map(() => '?').join(', ')
  const insert = db.prepare(`INSERT INTO life_items (${columns.join(', ')}) VALUES (${placeholders})`)
  const addEvent = db.prepare(`INSERT INTO life_item_events (item_id, event_type, from_status, to_status, payload_json, source) VALUES (?, 'created', NULL, ?, ?, ?)`)
  const transaction = db.transaction(() => {
    const result = insert.run(...columns.map(column => values[column]))
    addEvent.run(result.lastInsertRowid, values.status, JSON.stringify({ itemKey }), values.source)
    return result.lastInsertRowid
  })
  return mapRow(db.prepare('SELECT * FROM life_items WHERE id = ?').get(transaction()))
}

export function getLifeItemByKey(itemKey) {
  return mapRow(getDB().prepare('SELECT * FROM life_items WHERE item_key = ?').get(itemKey))
}

export function listLifeItems({ userId, statuses, dueBefore, limit = 100 } = {}) {
  const db = getDB()
  const clauses = []
  const params = []
  if (userId) { clauses.push('user_id = ?'); params.push(normalizeConversationPartyId(userId)) }
  const statusList = statuses == null ? [] : (Array.isArray(statuses) ? statuses : [statuses])
  if (statusList.length) { clauses.push(`status IN (${statusList.map(() => '?').join(', ')})`); params.push(...statusList) }
  if (dueBefore) { clauses.push('due_at IS NOT NULL AND due_at <= ?'); params.push(dueBefore) }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  return db.prepare(`SELECT * FROM life_items ${where} ORDER BY due_at IS NULL, due_at ASC, priority DESC, id ASC LIMIT ?`).all(...params, Math.max(0, limit)).map(mapRow)
}

export function updateLifeItem(itemKey, patch = {}) {
  const db = getDB()
  const current = db.prepare('SELECT * FROM life_items WHERE item_key = ?').get(itemKey)
  if (!current) return null
  const aliases = {
    itemKey: 'item_key', userId: 'user_id', itemType: 'item_type', dueAt: 'due_at', availableAfter: 'available_after',
    estimateMinutes: 'estimate_minutes', recurrenceType: 'recurrence_type', recurrenceConfig: 'recurrence_config',
    contextTags: 'context_tags', reminderId: 'reminder_id', completedAt: 'completed_at', snoozedUntil: 'snoozed_until',
  }
  const updates = []
  const params = []
  for (const [key, raw] of Object.entries(patch)) {
    const column = aliases[key] || key
    if (!ROW_FIELDS.includes(column) || column === 'item_key' || column === 'user_id') continue
    updates.push(`${column} = ?`)
    params.push(JSON_FIELDS.has(column) ? encode(raw) : raw)
  }
  if (!updates.length) return mapRow(current)
  updates.push("updated_at = datetime('now')")
  params.push(itemKey)
  const transaction = db.transaction(() => {
    db.prepare(`UPDATE life_items SET ${updates.join(', ')} WHERE item_key = ?`).run(...params)
    const next = db.prepare('SELECT * FROM life_items WHERE item_key = ?').get(itemKey)
    if (patch.status && patch.status !== current.status) {
      db.prepare(`INSERT INTO life_item_events (item_id, event_type, from_status, to_status, payload_json, source) VALUES (?, 'status_changed', ?, ?, '{}', ?)`)
        .run(current.id, current.status, patch.status, patch.source || '')
    }
    return next
  })
  return mapRow(transaction())
}

// State transitions use this entry point so the row update and append-only event
// cannot be observed separately or leave the item without its audit record.
export function updateLifeItemAndAppendEvent(itemKey, patch = {}, event = {}) {
  const db = getDB()
  const aliases = {
    itemKey: 'item_key', userId: 'user_id', itemType: 'item_type', dueAt: 'due_at', availableAfter: 'available_after',
    estimateMinutes: 'estimate_minutes', recurrenceType: 'recurrence_type', recurrenceConfig: 'recurrence_config',
    contextTags: 'context_tags', reminderId: 'reminder_id', completedAt: 'completed_at', snoozedUntil: 'snoozed_until',
  }
  const updates = []
  const params = []
  for (const [key, raw] of Object.entries(patch)) {
    const column = aliases[key] || key
    if (!ROW_FIELDS.includes(column) || column === 'item_key' || column === 'user_id') continue
    updates.push(`${column} = ?`)
    params.push(JSON_FIELDS.has(column) ? encode(raw) : raw)
  }
  const transaction = db.transaction(() => {
    // Read and compare inside the write transaction so a stale completion
    // cannot append a second event after another writer has completed it.
    const current = db.prepare('SELECT * FROM life_items WHERE item_key = ?').get(itemKey)
    if (!current) return null
    if (event.expectedFromStatus !== undefined && current.status !== event.expectedFromStatus) return null
    if (updates.length) {
      updates.push("updated_at = datetime('now')")
      params.push(itemKey)
      db.prepare(`UPDATE life_items SET ${updates.join(', ')} WHERE item_key = ?`).run(...params)
    }
    const result = db.prepare(`INSERT INTO life_item_events (item_id, event_type, from_status, to_status, payload_json, source) VALUES (?, ?, ?, ?, ?, ?)`).run(
      current.id,
      event.eventType,
      event.fromStatus ?? current.status,
      event.toStatus ?? patch.status ?? current.status,
      JSON.stringify(event.payload || {}),
      event.source || '',
    )
    const item = db.prepare('SELECT * FROM life_items WHERE item_key = ?').get(itemKey)
    const eventRow = db.prepare('SELECT * FROM life_item_events WHERE id = ?').get(result.lastInsertRowid)
    return { item: mapRow(item), event: mapEvent(eventRow) }
  })
  return transaction()
}

export function appendLifeItemEvent({ itemId, eventType, fromStatus = null, toStatus = null, payload = {}, source = '' } = {}) {
  const db = getDB()
  const result = db.prepare(`INSERT INTO life_item_events (item_id, event_type, from_status, to_status, payload_json, source) VALUES (?, ?, ?, ?, ?, ?)`).run(itemId, eventType, fromStatus, toStatus, JSON.stringify(payload || {}), source)
  return mapEvent(db.prepare('SELECT * FROM life_item_events WHERE id = ?').get(result.lastInsertRowid))
}

export function listLifeItemEvents(itemId, limit = 50) {
  return getDB().prepare(`SELECT * FROM life_item_events WHERE item_id = ? ORDER BY occurred_at DESC, id DESC LIMIT ?`).all(itemId, Math.max(0, limit)).map(mapEvent)
}

export function listLifeItemEventsForUser(userId, limit = 500) {
  return getDB().prepare(`
    SELECT e.*
    FROM life_item_events e
    JOIN life_items i ON i.id = e.item_id
    WHERE i.user_id = ?
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT ?
  `).all(userId, Math.max(0, limit)).map(mapEvent)
}

export function linkReminderToLifeItem(reminderId, itemId, userId = null) {
  const db = getDB()
  const statement = userId
    ? db.prepare('UPDATE reminders SET life_item_id = ? WHERE id = ? AND user_id = ?')
    : db.prepare('UPDATE reminders SET life_item_id = ? WHERE id = ?')
  const result = userId ? statement.run(itemId, reminderId, userId) : statement.run(itemId, reminderId)
  return result.changes
}
