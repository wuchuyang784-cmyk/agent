const itemTypeEnum = ['task', 'routine']
const actionEnum = ['create', 'list', 'get', 'update', 'start', 'complete', 'snooze', 'cancel']

export const lifeSchemas = {
  manage_life_item: {
    type: 'function',
    function: {
      name: 'manage_life_item',
      description: 'Create, query, update, and transition personal life tasks and routines. Cancellation, deadline changes, repeated reminders, and starting long tasks return a confirmation request unless confirmed=true.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: actionEnum },
          item_key: { type: 'string' },
          title: { type: 'string' },
          item_type: { type: 'string', enum: itemTypeEnum },
          due_at: { type: 'string', description: 'ISO 8601 date or date-time.' },
          available_after: { type: 'string' },
          estimate_minutes: { type: 'integer', minimum: 1 },
          priority: { type: 'integer', minimum: 0, maximum: 3 },
          recurrence_type: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
          recurrence_config: { type: 'object' },
          context_tags: { type: 'array', items: { type: 'string' } },
          notes: { type: 'string' },
          snooze_until: { type: 'string' },
          create_reminder: { type: 'boolean' },
          reminder: { type: 'object' },
          confirmed: { type: 'boolean' },
        },
        required: ['action'],
      },
    },
  },

  recommend_today: {
    type: 'function',
    function: {
      name: 'recommend_today',
      description: 'Read-only recommendation of the single most worthwhile life item for the current available time, deadlines, and completion history.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          available_minutes: { type: 'integer', minimum: 0 },
          at: { type: 'string', description: 'Optional ISO 8601 reference time.' },
          include_overdue: { type: 'boolean' },
        },
        required: [],
      },
    },
  },
}

