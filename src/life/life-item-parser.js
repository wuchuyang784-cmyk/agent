import { LIFE_ITEM_STATUSES, LIFE_ITEM_TYPES, RECURRENCE_TYPES } from './life-item-types.js'

const ISO_WITH_TIMEZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function sourceValue(input, snake, camel) {
  return input[snake] !== undefined ? input[snake] : input[camel]
}

function normalizeDate(value, field, timezone) {
  if (value == null || value === '') return null
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error(`${field} must be a valid ISO 8601 date`)
    return value.toISOString()
  }
  if (typeof value !== 'string' || (!ISO_WITH_TIMEZONE.test(value) && !ISO_DATE.test(value))) {
    throw new Error(`${field} must be a valid ISO 8601 date`)
  }
  if (!validCalendarDate(value.slice(0, 10))) throw new Error(`${field} must be a valid ISO 8601 date`)
  // Date-only values are interpreted at midnight in the caller's timezone. A timezone is
  // deliberately required for date-times so a machine-local timezone cannot be introduced.
  if (ISO_DATE.test(value)) {
    if (!timezone || typeof timezone !== 'string') throw new Error(`${field} requires timezone for date-only values`)
    const candidate = Date.parse(`${value}T00:00:00Z`)
    if (Number.isNaN(candidate)) throw new Error(`${field} must be a valid ISO 8601 date`)
    if (timezone === 'UTC') return new Date(candidate).toISOString()
    const offset = /^[+-]\d{2}:?\d{2}$/.test(timezone)
      ? Date.parse(`${value}T00:00:00${timezone}`)
      : dateAtMidnightInZone(candidate, timezone)
    if (Number.isNaN(offset)) throw new Error(`${field} must be a valid ISO 8601 date`)
    return new Date(offset).toISOString()
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new Error(`${field} must be a valid ISO 8601 date`)
  return parsed.toISOString()
}

function validCalendarDate(value) {
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= daysInMonth[month - 1]
}

function dateAtMidnightInZone(candidate, timezone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(candidate))
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
    const localAsUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second))
    return candidate - (localAsUtc - candidate)
  } catch {
    return Number.NaN
  }
}

function validClock(value) {
  if (typeof value !== 'string' || !/^(\d{2}):(\d{2})$/.test(value)) return false
  const [, hour, minute] = value.match(/^(\d{2}):(\d{2})$/)
  return Number(hour) <= 23 && Number(minute) <= 59
}

function normalizeTags(value) {
  const values = value == null ? [] : (Array.isArray(value) ? value : [value])
  const tags = []
  const seen = new Set()
  for (const raw of values) {
    const tag = String(raw ?? '').trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    tags.push(tag)
  }
  return tags
}

function validateRecurrence(type, config) {
  if (type == null || type === '') return null
  if (!RECURRENCE_TYPES.includes(type)) throw new Error('recurrence_type must be daily, weekly, or monthly')
  if (config == null || typeof config !== 'object' || Array.isArray(config)) throw new Error('recurrence_config must be an object')
  if (config.interval !== undefined && (!Number.isInteger(config.interval) || config.interval <= 0)) {
    throw new Error('recurrence interval must be a positive integer')
  }
  if (type === 'daily' && !validClock(config.time)) throw new Error('recurrence daily time is invalid')
  if (type === 'weekly') {
    if (!Number.isInteger(config.day_of_week) || config.day_of_week < 0 || config.day_of_week > 6) throw new Error('recurrence day_of_week is invalid')
    if (!validClock(config.time)) throw new Error('recurrence weekly time is invalid')
  }
  if (type === 'monthly') {
    if (!Number.isInteger(config.day_of_month) || config.day_of_month < 1 || config.day_of_month > 31) throw new Error('recurrence day_of_month is invalid')
    if (!validClock(config.time)) throw new Error('recurrence monthly time is invalid')
  }
  return config
}

export function normalizeLifeItemInput(args = {}, now = new Date(), timezone = 'UTC') {
  const title = String(args.title ?? '').trim()
  if (!title) throw new Error('title is required')
  const itemType = sourceValue(args, 'item_type', 'itemType') ?? 'task'
  if (!LIFE_ITEM_TYPES.includes(itemType)) throw new Error(`item_type must be one of ${LIFE_ITEM_TYPES.join(', ')}`)
  const status = args.status ?? 'planned'
  if (!LIFE_ITEM_STATUSES.includes(status)) throw new Error(`status must be one of ${LIFE_ITEM_STATUSES.join(', ')}`)
  const priority = args.priority ?? 2
  if (!Number.isInteger(priority) || priority < 0 || priority > 3) throw new Error('priority must be an integer between 0 and 3')
  const estimate = sourceValue(args, 'estimate_minutes', 'estimateMinutes')
  if (estimate != null && (!Number.isInteger(estimate) || estimate <= 0)) throw new Error('estimate_minutes must be a positive integer')
  const recurrenceType = sourceValue(args, 'recurrence_type', 'recurrenceType') ?? null
  const recurrenceConfig = sourceValue(args, 'recurrence_config', 'recurrenceConfig')
  validateRecurrence(recurrenceType, recurrenceConfig)
  const normalized = {
    item_key: sourceValue(args, 'item_key', 'itemKey') ?? null,
    title,
    item_type: itemType,
    status,
    priority,
    due_at: normalizeDate(sourceValue(args, 'due_at', 'dueAt'), 'due_at', timezone),
    available_after: normalizeDate(sourceValue(args, 'available_after', 'availableAfter'), 'available_after', timezone),
    estimate_minutes: estimate ?? null,
    recurrence_type: recurrenceType,
    recurrence_config: recurrenceConfig ?? null,
    context_tags: normalizeTags(sourceValue(args, 'context_tags', 'contextTags')),
    source: String(args.source ?? ''),
    notes: String(args.notes ?? ''),
    reminder_id: sourceValue(args, 'reminder_id', 'reminderId') ?? null,
    completed_at: normalizeDate(sourceValue(args, 'completed_at', 'completedAt'), 'completed_at', timezone),
    snoozed_until: normalizeDate(sourceValue(args, 'snoozed_until', 'snoozedUntil'), 'snoozed_until', timezone),
  }
  if (normalized.completed_at && status !== 'done') throw new Error('completed_at requires done status')
  return normalized
}
