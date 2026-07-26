import fs from 'fs'
import path from 'path'
import { paths } from './paths.js'

export const DEFAULT_PERSONA_FILE = 'warm_helper.md'
export const PERSONA_SWITCH_RESPONSE = '固定人格无法切换，请关闭后在相关配置文件设置'

const PERSONA_FILE_SET = new Set([
  'warm_helper.md',
  'professional_advisor.md',
  'anime_helper.md',
  'legal_advisor.md',
])

const PERSONA_SWITCH_VERBS_RE = /(?:切换|更换|更改|修改|变更|切到|换成|改成|变成|设为|设置为|指定为|切换至|换到|改到|调整为)/i
const PERSONA_NOUNS_RE = /(?:人格|人设|角色|风格|persona|personality|assistant|助手|顾问)/i
const PERSONA_SWITCH_RE = new RegExp([
  '(?:切换|更换|更改|修改|变更|切到|换成|改成|变成|设为|设置为|指定为|切换至|换到|改到|调整为).{0,16}(?:人格|人设|角色|风格|persona|personality|assistant|助手|顾问)',
  '(?:人格|人设|角色|风格|persona|personality|assistant|助手|顾问).{0,16}(?:切换|更换|更改|修改|变更|切到|换成|改成|变成|设为|设置为|指定为|切换至|换到|改到|调整为)',
  '(?:switch|change|set|use).{0,16}(?:persona|personality|role|assistant|advisor)',
  '(?:persona|personality|role|assistant|advisor).{0,16}(?:switch|change|set|use)',
].join('|'), 'i')

export function normalizePersonaFileName(fileName = DEFAULT_PERSONA_FILE) {
  const name = String(fileName || '').trim()
  return PERSONA_FILE_SET.has(name) ? name : DEFAULT_PERSONA_FILE
}

export function getPersonaTextPath(fileName = DEFAULT_PERSONA_FILE) {
  return path.join(paths.personaTextsDir, normalizePersonaFileName(fileName))
}

export function readPersonaText(fileName = DEFAULT_PERSONA_FILE) {
  const file = getPersonaTextPath(fileName)
  try {
    return fs.readFileSync(file, 'utf-8').trim()
  } catch {
    return ''
  }
}

export function describePersona(fileName = DEFAULT_PERSONA_FILE) {
  const text = readPersonaText(fileName)
  if (!text) {
    return { name: '温柔助手', description: '' }
  }
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const titleLine = lines[0] || ''
  const nameMatch = titleLine.match(/固定人格[:：]\s*(.+)$/)
  const name = (nameMatch?.[1] || titleLine.replace(/^#+\s*/, '') || '温柔助手').trim()
  const description = lines.slice(1).join(' ').replace(/\s+/g, ' ').trim()
  return { name, description }
}

export function formatPersonaIdentityReply(fileName = DEFAULT_PERSONA_FILE) {
  const { name, description } = describePersona(fileName)
  const detail = description ? `——${description}` : ''
  return `当前默认人格与当前人格一致，都是“${name}”人格${detail}`
}

export function formatPersonaBlock(fileName = DEFAULT_PERSONA_FILE) {
  const text = readPersonaText(fileName)
  if (!text) return ''
  return `## Fixed Persona\n${text}`
}

export function isPersonaIdentityRequest(text = '') {
  const body = String(text || '').trim()
  if (!body) return false
  return /(?:默认人格|当前人格|现在人格|现在是什么人格|当前是什么人格|你默认人格是|你现在是什么人格|你当前是什么人格|默认固定人格|当前固定人格|what(?:'s| is) your (?:default|current) persona|what persona are you)/i.test(body)
}

export function isPersonaSwitchRequest(text = '') {
  const body = String(text || '').trim()
  if (!body) return false
  if (!PERSONA_NOUNS_RE.test(body)) return false
  if (!PERSONA_SWITCH_VERBS_RE.test(body) && !/(switch|change|set|use)/i.test(body)) return false
  return PERSONA_SWITCH_RE.test(body)
}
