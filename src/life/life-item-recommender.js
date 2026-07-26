import { buildLifeHistory, resolveAvailableMinutes } from './life-context.js'

const PRIORITY = Object.freeze({ 0: 25, 1: 50, 2: 75, 3: 100, low: 25, normal: 50, important: 75, urgent: 100 })
const WEIGHTS = Object.freeze({ urgency: 0.30, explicitPriority: 0.20, timeFit: 0.20, habitMatch: 0.15, overdueRecovery: 0.10, feedback: 0.05 })
const DAY = 24 * 60 * 60 * 1000

function dateValue(value) {
  if (!value) return null
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function clamp(value, min = 0, max = 100) { return Math.max(min, Math.min(max, value)) }

function dueUrgency(item, now) {
  const due = dateValue(item.due_at ?? item.dueAt)
  if (!due) {
    const created = dateValue(item.created_at ?? item.createdAt ?? item.updated_at ?? item.updatedAt)
    if (!created) return 20
    return clamp(20 + Math.floor((now.getTime() - created.getTime()) / DAY) * 5)
  }
  const delta = due.getTime() - now.getTime()
  if (delta < 0) return 100
  if (delta <= DAY) return 90
  if (delta <= 3 * DAY) return 70
  return clamp(70 - Math.floor(delta / DAY - 3) * 5, 10, 70)
}

function priorityScore(item) { return PRIORITY[String(item.priority).toLowerCase()] ?? PRIORITY[2] }

function timeFit(item, availableMinutes, source) {
  const estimate = Number(item.estimate_minutes ?? item.estimateMinutes)
  if (!Number.isFinite(estimate) || estimate <= 0) return source === 'default_short_window' ? 65 : 50
  if (!Number.isFinite(availableMinutes)) return estimate >= 5 && estimate <= 15 ? 100 : 40
  if (estimate <= availableMinutes) return 100
  if (availableMinutes <= 0) return 0
  return clamp(Math.round((availableMinutes / estimate) * 100))
}

function historyFor(context, now, items) {
  if (Array.isArray(context?.history)) return buildLifeHistory(context.history, now, items)
  const supplied = context?.history
  if (supplied && typeof supplied === 'object' && Number.isFinite(Number(supplied.completionCount)) && supplied.byTag && supplied.byItem) {
    return { ...supplied, sparse: supplied.sparse ?? Number(supplied.completionCount) < 3 }
  }
  return buildLifeHistory([], now)
}

function habitMatch(item, history, now) {
  const tags = item.context_tags ?? item.contextTags ?? []
  if (!Array.isArray(tags) || !tags.length) return { score: 50, reason: null }
  const weekday = now.getUTCDay(); const hour = now.getUTCHours()
  let best = 0; let matched = false
  for (const tag of tags) {
    const data = history.byTag?.[tag]
    if (!data || data.completions < 3) continue
    const slot = `${weekday}:${hour}`
    const count = data.byWeekdayHour?.[slot] || 0
    const observations = data.byWeekdayHourObserved?.[slot] || count
    const completionRate = observations ? count / observations : 0
    if (count >= 3 && completionRate > 0) { matched = true; best = Math.max(best, Math.min(100, 50 + completionRate * 50)) }
  }
  return { score: matched ? best : 50, reason: matched ? '符合你在相同时间段完成同类事项的习惯。' : null }
}

function itemHistory(item, history) {
  const key = item.item_key ?? item.itemKey
  return history.byItem?.[key] || { completions: 0, snoozes: 0, accepted: 0, ignored: 0, lastCompletedAt: null, lastRecommendedAt: null }
}

function overdueRecovery(item, history) {
  const data = itemHistory(item, history)
  return data.snoozes >= 2 ? 100 : 0
}

function feedback(item, history) {
  const data = itemHistory(item, history)
  const total = data.accepted + data.ignored
  const responseScore = total ? ((data.accepted - data.ignored) / total) * 50 : 0
  const completionScore = Math.min(50, data.completions * 10)
  return clamp(50 + responseScore + completionScore)
}

function conflictPenalty(item, history, now) {
  const data = itemHistory(item, history)
  let penalty = item.status === 'in_progress' ? 35 : 0
  const completed = dateValue(data.lastCompletedAt)
  const recommended = dateValue(data.lastRecommendedAt)
  const completedAge = completed ? now.getTime() - completed.getTime() : null
  const recommendedAge = recommended ? now.getTime() - recommended.getTime() : null
  if (completedAge != null && completedAge >= 0 && completedAge < 2 * 60 * 60 * 1000) penalty += 25
  if (recommendedAge != null && recommendedAge >= 0 && recommendedAge < 2 * 60 * 60 * 1000) penalty += 25
  return penalty
}

function eligible(item, now, includeOverdue) {
  if (!item || item.status === 'done' || item.status === 'cancelled') return false
  const snoozedUntil = dateValue(item.snoozed_until ?? item.snoozedUntil)
  if (item.status === 'snoozed' && (!snoozedUntil || snoozedUntil.getTime() > now.getTime())) return false
  const due = dateValue(item.due_at ?? item.dueAt)
  if (includeOverdue === false && due && due.getTime() < now.getTime()) return false
  const availableAfter = dateValue(item.available_after ?? item.availableAfter)
  if (availableAfter && availableAfter.getTime() > now.getTime()) return false
  return true
}

function dueSortValue(item) { return dateValue(item.due_at ?? item.dueAt)?.getTime() ?? Number.POSITIVE_INFINITY }

export function recommendToday({ items = [], context = {}, now = new Date(), includeOverdue = true } = {}) {
  const reference = dateValue(now) || new Date()
  const requestedMinutes = context.requestedMinutes ?? context.requested_minutes ?? context.available_minutes
  const resolved = context.availableMinutes != null && requestedMinutes == null
    ? { minutes: Number(context.availableMinutes), source: 'explicit', assumption: null }
    : resolveAvailableMinutes({ requestedMinutes, currentTask: context.currentTask ?? context.current_task, config: context.config, now: reference })
  const history = historyFor(context, reference, items)
  const assumptions = []
  if (resolved.assumption) assumptions.push(resolved.assumption)
  if (context.requestedMinutes != null || context.requested_minutes != null || context.available_minutes != null) assumptions.push(`available_minutes=${resolved.minutes}`)

  const scored = (Array.isArray(items) ? items : []).filter(item => eligible(item, reference, includeOverdue)).map(item => {
    const urgency = dueUrgency(item, reference)
    const priority = priorityScore(item)
    const fit = timeFit(item, resolved.minutes, resolved.source)
    const habit = habitMatch(item, history, reference)
    const recovery = overdueRecovery(item, history)
    const feedbackScore = feedback(item, history)
    const penalty = conflictPenalty(item, history, reference)
    const score = Math.round(clamp(WEIGHTS.urgency * urgency + WEIGHTS.explicitPriority * priority + WEIGHTS.timeFit * fit + WEIGHTS.habitMatch * habit.score + WEIGHTS.overdueRecovery * recovery + WEIGHTS.feedback * feedbackScore - penalty) * 100) / 100
    const reasons = []
    const due = dateValue(item.due_at ?? item.dueAt)
    if (due && due.getTime() < reference.getTime()) reasons.push('已逾期，优先处理可避免继续积压。')
    else if (due && due.getTime() - reference.getTime() <= DAY) reasons.push('截止时间在 24 小时内。')
    if (Number(item.priority) >= 2) reasons.push('优先级较高。')
    if (Number.isFinite(Number(item.estimate_minutes ?? item.estimateMinutes)) && Number(item.estimate_minutes ?? item.estimateMinutes) <= resolved.minutes) reasons.push(`预计 ${item.estimate_minutes ?? item.estimateMinutes} 分钟，适合当前空闲时间。`)
    if (habit.reason) reasons.push(habit.reason)
    if (recovery > 0) reasons.push('这项事务曾多次延期，建议尽快恢复。')
    if (!reasons.length) reasons.push('这是当前条件下的合适候选。')
    return { item_key: item.item_key ?? item.itemKey, score, reasons, assumptions: [...assumptions], confidence: Math.max(0.35, Math.min(1, (history.sparse ? 0.65 : 1) * (resolved.source === 'default_short_window' ? 0.85 : 1))), _item: item, _penalty: penalty }
  }).sort((a, b) => {
    const byScore = b.score - a.score
    if (byScore) return byScore
    const byDue = dueSortValue(a._item) - dueSortValue(b._item)
    if (byDue) return byDue
    const left = String(a.item_key); const right = String(b.item_key)
    return left < right ? -1 : left > right ? 1 : 0
  })

  if (!scored.length) return null
  const [best, ...rest] = scored
  return { item_key: best.item_key, score: best.score, reasons: best.reasons, assumptions: best.assumptions, confidence: best.confidence, alternatives: rest.slice(0, 3).map(entry => ({ item_key: entry.item_key, score: entry.score })) }
}

export const RECOMMENDATION_WEIGHTS = WEIGHTS
