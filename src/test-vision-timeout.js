import assert from 'node:assert/strict'
import { execAnalyzeImage } from './capabilities/tools/api-capability.js'
import { config } from './config.js'
import { deleteApiCapabilitySlot, listApiCapabilitySlots } from './capabilities/api-slots.js'

function parseJson(value) {
  return JSON.parse(String(value || '{}'))
}

const originalFetch = globalThis.fetch
const configBackup = {
  provider: config.provider,
  model: config.model,
  apiKey: config.apiKey,
  baseURL: config.baseURL,
  needsActivation: config.needsActivation,
}

let fetchSignal = null
let aborted = false
globalThis.fetch = async (_url, options = {}) => {
  fetchSignal = options.signal
  return new Promise((_resolve, reject) => {
    fetchSignal?.addEventListener('abort', () => {
      aborted = true
      reject(fetchSignal.reason || new DOMException('Aborted', 'AbortError'))
    }, { once: true })
  })
}

const keepAlive = setInterval(() => {}, 50)

try {
  for (const slot of listApiCapabilitySlots()) deleteApiCapabilitySlot(slot.id)
  Object.assign(config, {
    provider: 'custom',
    model: 'active-vision-model',
    apiKey: 'sk-activeLlmVisionTimeoutCheck1234567890',
    baseURL: 'https://active.example.test/v1',
    needsActivation: false,
  })
  const parentController = new AbortController()
  const started = Date.now()
  const timeoutResult = parseJson(await execAnalyzeImage({
    image_url: 'data:image/png;base64,AA==',
    prompt: 'describe',
  }, {
    signal: parentController.signal,
    visionTimeoutMs: 10,
  }))
  assert.equal(aborted, true, 'vision request should apply its own timeout even when a parent signal exists')
  assert.equal(parentController.signal.aborted, false, 'vision timeout must not abort the parent turn signal')
  assert.ok(Date.now() - started < 1500, 'vision timeout should fail quickly instead of hanging the chat turn')
  assert.equal(timeoutResult.ok, false)
  assert.match(timeoutResult.error || '', /timeout|abort/i)
  console.log('vision timeout test passed')
} finally {
  clearInterval(keepAlive)
  globalThis.fetch = originalFetch
  Object.assign(config, configBackup)
}


