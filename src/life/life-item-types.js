export const LIFE_ITEM_TYPES = Object.freeze(['task', 'routine'])
export const LIFE_ITEM_STATUSES = Object.freeze(['inbox', 'planned', 'in_progress', 'done', 'snoozed', 'cancelled'])
export const LIFE_ITEM_ACTIONS = Object.freeze(['start', 'complete', 'snooze', 'replan', 'cancel'])
export const LIFE_ITEM_EVENT_TYPES = Object.freeze(['created', 'started', 'completed', 'snoozed', 'replanned', 'cancelled'])

// Short aliases keep the domain module convenient for callers that do not use the long names.
export const ITEM_TYPES = LIFE_ITEM_TYPES
export const STATUSES = LIFE_ITEM_STATUSES
export const ACTIONS = LIFE_ITEM_ACTIONS
export const EVENT_TYPES = LIFE_ITEM_EVENT_TYPES

export const RECURRENCE_TYPES = Object.freeze(['daily', 'weekly', 'monthly'])

