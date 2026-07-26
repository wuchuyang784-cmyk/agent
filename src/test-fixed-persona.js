import { register } from 'node:module'

register('./test-prompt-split-loader.mjs', import.meta.url)

const {
  buildSystemPrompt,
} = await import('./prompt.js')
const {
  DEFAULT_PERSONA_FILE,
  PERSONA_SWITCH_RESPONSE,
  formatPersonaIdentityReply,
  isPersonaIdentityRequest,
  isPersonaSwitchRequest,
  normalizePersonaFileName,
  readPersonaText,
} = await import('./persona.js')

function assert(cond, label) {
  if (!cond) {
    console.error(`FAIL: ${label}`)
    process.exitCode = 1
  } else {
    console.log(`PASS: ${label}`)
  }
}

assert(normalizePersonaFileName('warm_helper.md') === 'warm_helper.md', 'persona file whitelist accepts known file')
assert(normalizePersonaFileName('../../evil.md') === DEFAULT_PERSONA_FILE, 'persona file whitelist rejects traversal')
assert(readPersonaText('warm_helper.md').includes('温柔助手'), 'persona text loads from src/persona-texts')

const system = buildSystemPrompt({
  agentName: 'Longma',
  persona: 'Legacy override text',
  userMessage: '你好',
})
assert(system.includes('Legacy override text'), 'legacy persona arg is still accepted internally')
assert(system.includes('## Fixed Persona'), 'system prompt includes fixed persona block')
assert(system.includes('温柔助手'), 'system prompt includes configured persona text')
assert(system.includes(PERSONA_SWITCH_RESPONSE), 'system prompt includes the persona-switch refusal')
assert(formatPersonaIdentityReply('warm_helper.md').includes('当前默认人格与当前人格一致'), 'persona identity reply says default equals current')
assert(formatPersonaIdentityReply('warm_helper.md').includes('温柔助手'), 'persona identity reply uses active persona name')
assert(isPersonaIdentityRequest('你默认人格是'), 'persona identity matcher catches default persona questions')
assert(isPersonaIdentityRequest('你现在是什么人格'), 'persona identity matcher catches current persona questions')
assert(isPersonaSwitchRequest('请切换人格到专业顾问'), 'persona switch matcher catches switch requests')
assert(isPersonaSwitchRequest('人格切换至法律助手'), 'persona switch matcher catches reversed order requests')
assert(!isPersonaSwitchRequest('帮我查个天气'), 'persona switch matcher ignores normal requests')
