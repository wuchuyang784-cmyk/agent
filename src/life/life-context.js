const DEFAULT_SHORT_WINDOW = 15
const MIN_HISTORY_FOR_HABIT = 3

function asDate(value, fallback = new Date()) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value ?? fallback)
  return Number.isNaN(date.getTime()) ? new Date(fallback.getTime()) : date
}

function numberValue(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function asMinutes(value) {
  const number = numberValue(value)
  return number != null && number >= 0 ? Math.floor(number) : null
}

function field(object, snake, camel) {
  return object?.[snake] ?? object?.[camel]
}

function clockMinutes(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1]); const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

function localClock(date, timezone = 'UTC') {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour12: false, hour: '2-digit', minute: '2-digit' }).formatToParts(date)
    const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
    return Number(values.hour) * 60 + Number(values.minute)
  } catch {
    return date.getUTCHours() * 60 + date.getUTCMinutes()
  }
}

function windowBounds(window) {
  const start = clockMinutes(field(window, 'start', 'from'))
  const end = clockMinutes(field(window, 'end', 'to'))
  return start == null || end == null ? null : { start, end }
}

function windowRemaining(windows, rests, nowMinutes) {
  for (const raw of windows) {
    const current = windowBounds(raw)
    if (!current) continue
    const { start, end } = current
    const startOffset = (start - nowMinutes + 1440) % 1440
    const endOffset = (end - nowMinutes + 1440) % 1440
    const active = endOffset === 0 ? startOffset === 0 : (startOffset === 0 || startOffset > endOffset)
    if (!active) continue
    let remaining = endOffset || 1440
    for (const restRaw of rests) {
      const rest = windowBounds(restRaw)
      if (!rest) continue
      const restStartOffset = (rest.start - nowMinutes + 1440) % 1440
      const restEndOffset = (rest.end - nowMinutes + 1440) % 1440
      const restActive = restEndOffset === 0 ? restStartOffset === 0 : (restStartOffset === 0 || restStartOffset > restEndOffset)
      if (restActive) return 0
      if (restStartOffset > 0 && restStartOffset < remaining) remaining = restStartOffset
    }
    return Math.max(0, Math.floor(remaining))
  }
  return null
}

export function resolveAvailableMinutes({ requestedMinutes, currentTask, config = {}, now = new Date() } = {}) {
  const explicit = asMinutes(requestedMinutes ?? config.requested_minutes ?? config.requestedMinutes)
  if (explicit != null) return { minutes: explicit, source: 'explicit', assumption: null }

  if (currentTask && currentTask.active !== false && currentTask.status !== 'done' && currentTask.status !== 'cancelled') {
    const remaining = asMinutes(field(currentTask, 'remaining_minutes', 'remainingMinutes'))
    if (remaining != null) return { minutes: 0, source: 'current_task', assumption: `当前任务仍在进行（约剩余 ${remaining} 分钟），暂按没有空闲时间处理。` }
    const estimate = asMinutes(field(currentTask, 'estimate_minutes', 'estimateMinutes') ?? field(currentTask, 'duration_minutes', 'durationMinutes'))
    const startedAt = field(currentTask, 'started_at', 'startedAt')
    const elapsed = asMinutes(field(currentTask, 'elapsed_minutes', 'elapsedMinutes')) ?? (startedAt && estimate != null ? Math.max(0, Math.floor((asDate(now).getTime() - asDate(startedAt).getTime()) / 60_000)) : 0)
    if (estimate != null) return { minutes: 0, source: 'current_task', assumption: `当前任务仍在进行（约剩余 ${Math.max(0, estimate - elapsed)} 分钟），暂按没有空闲时间处理。` }
    return { minutes: 0, source: 'current_task', assumption: '当前任务仍在占用时间，暂按没有空闲时间处理。' }
  }

  const directWindow = asMinutes(config.available_minutes ?? config.availableMinutes)
  if (directWindow != null) return { minutes: directWindow, source: 'configured_window', assumption: null }
  const windows = config.work_windows ?? config.workWindows
  if (Array.isArray(windows) && windows.length) {
    const rests = config.rest_windows ?? config.restWindows ?? []
    const minutes = windowRemaining(windows, Array.isArray(rests) ? rests : [], localClock(asDate(now), config.timezone || 'UTC'))
    if (minutes != null) return { minutes, source: 'configured_window', assumption: null }
  }

  return { minutes: DEFAULT_SHORT_WINDOW, source: 'default_short_window', assumption: `按默认 ${DEFAULT_SHORT_WINDOW} 分钟短空闲窗口估计。` }
}

function eventDate(event) {
  const value = event?.occurred_at ?? event?.occurredAt ?? event?.created_at ?? event?.createdAt
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function metadataMap(metadata) {
  const map = new Map()
  if (Array.isArray(metadata)) {
    for (const item of metadata) {
      if (item?.id != null) map.set(String(item.id), item)
      if (item?.item_id != null) map.set(String(item.item_id), item)
      if (item?.item_key != null) map.set(String(item.item_key), item)
    }
  } else if (metadata && typeof metadata === 'object') {
    for (const [key, item] of Object.entries(metadata)) map.set(String(key), item)
  }
  return map
}

function metadataFor(event, map) {
  if (event?.item && typeof event.item === 'object') return event.item
  if (event?.life_item && typeof event.life_item === 'object') return event.life_item
  const id = event?.item_id ?? event?.itemId
  return id == null ? {} : (map.get(String(id)) || {})
}

function tagsFor(event, metadata = {}) {
  const tags = event?.context_tags ?? event?.contextTags ?? event?.tags ?? event?.payload_json?.context_tags ?? event?.payload_json?.contextTags ?? metadata.context_tags ?? metadata.contextTags ?? []
  return (Array.isArray(tags) ? tags : [tags]).map(tag => String(tag).trim()).filter(Boolean)
}

export function buildLifeHistory(events = [], now = new Date(), itemMetadata = []) {
  const reference = asDate(now)
  const metadata = metadataMap(itemMetadata)
  const history = {
    completionCount: 0,
    byTag: {},
    byItem: {},
    recentRecommendations: {},
    sparse: true,
  }
  for (const event of Array.isArray(events) ? events : []) {
    const date = eventDate(event)
    if (!date || date.getTime() > reference.getTime()) continue
    const eventType = String(event.event_type ?? event.eventType ?? '').toLowerCase()
    const itemInfo = metadataFor(event, metadata)
    const itemKey = event.item_key ?? event.itemKey ?? event.payload_json?.item_key ?? event.payload_json?.itemKey ?? itemInfo.item_key ?? itemInfo.itemKey ?? ((event.item_id ?? event.itemId) != null ? `item:${event.item_id ?? event.itemId}` : null)
    const item = itemKey ? (history.byItem[itemKey] ||= { completions: 0, snoozes: 0, accepted: 0, ignored: 0, lastCompletedAt: null, lastRecommendedAt: null }) : null
    const weekday = date.getUTCDay(); const hour = date.getUTCHours(); const slotKey = `${weekday}:${hour}`
    const eventTags = tagsFor(event, itemInfo)
    for (const tag of eventTags) {
      const entry = (history.byTag[tag] ||= { completions: 0, observations: 0, byWeekday: {}, byWeekdayHour: {}, byWeekdayHourObserved: {} })
      entry.observations += 1
      entry.byWeekdayHourObserved[slotKey] = (entry.byWeekdayHourObserved[slotKey] || 0) + 1
    }
    if (eventType === 'completed') {
      history.completionCount += 1
      if (item) {
        item.completions += 1
        if (!item.lastCompletedAt || date.getTime() > new Date(item.lastCompletedAt).getTime()) item.lastCompletedAt = date.toISOString()
      }
      for (const tag of eventTags) {
        const entry = (history.byTag[tag] ||= { completions: 0, observations: 0, byWeekday: {}, byWeekdayHour: {}, byWeekdayHourObserved: {} })
        entry.completions += 1
        entry.byWeekday[weekday] = (entry.byWeekday[weekday] || 0) + 1
        entry.byWeekdayHour[slotKey] = (entry.byWeekdayHour[slotKey] || 0) + 1
      }
    } else if (eventType === 'snoozed' && item) {
      item.snoozes += 1
    } else if (eventType === 'accepted' && item) {
      item.accepted += 1
    } else if (eventType === 'ignored' && item) {
      item.ignored += 1
    } else if ((eventType === 'recommended' || eventType === 'recommendation') && item) {
      if (!item.lastRecommendedAt || date.getTime() > new Date(item.lastRecommendedAt).getTime()) item.lastRecommendedAt = date.toISOString()
      if (!history.recentRecommendations[itemKey] || date.getTime() > new Date(history.recentRecommendations[itemKey]).getTime()) history.recentRecommendations[itemKey] = date.toISOString()
    }
  }
  history.sparse = history.completionCount < MIN_HISTORY_FOR_HABIT
  return history
}

export const LIFE_CONTEXT_DEFAULTS = Object.freeze({ DEFAULT_SHORT_WINDOW, MIN_HISTORY_FOR_HABIT })
