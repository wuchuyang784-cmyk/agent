import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bairui-tts-aliyun-'))
process.env.BAIRUI_USER_DIR = tmp
fs.mkdirSync(path.join(tmp, 'voice'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({
  schemaVersion: 3,
  tts: { ttsProvider: 'aliyun', ttsVoiceId: 'longanyang' },
}, null, 2))
fs.writeFileSync(path.join(tmp, 'voice', 'active.json'), JSON.stringify({ provider: 'aliyun' }))
fs.writeFileSync(path.join(tmp, 'voice', 'aliyun.json'), JSON.stringify({
  provider: 'aliyun',
  aliyunApiKey: 'sk-test-aliyun-key',
}))

const { getTTSCredentials } = await import(`./config.js?tts-aliyun=${Date.now()}`)
const { streamTTS, validateTTSConfig } = await import(`./voice/tts-providers.js?tts-aliyun=${Date.now()}`)

const creds = getTTSCredentials()
assert.equal(creds.provider, 'aliyun')
assert.equal(creds.voiceId, 'longanyang')
assert.equal(creds.aliyunKey, 'sk-test-aliyun-key')
assert.deepEqual(validateTTSConfig(creds), { ok: true, provider: 'aliyun' })

const originalFetch = globalThis.fetch
const calls = []
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init })
  if (calls.length === 1) {
    return new Response(JSON.stringify({
      output: { audio: { url: 'https://audio.example.test/result.mp3' } },
      request_id: 'req-test',
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(Uint8Array.from([0x49, 0x44, 0x33, 1, 2, 3]), {
    status: 200,
    headers: { 'content-type': 'audio/mpeg' },
  })
}

try {
  const stream = await streamTTS({
    text: 'Hello from Bairui',
    provider: creds.provider,
    voiceId: creds.voiceId,
    keys: creds,
  })
  const chunks = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  assert.equal(Buffer.concat(chunks).length, 6)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test-aliyun-key')
  const requestBody = JSON.parse(calls[0].init.body)
  assert.equal(requestBody.model, 'cosyvoice-v3-flash')
  assert.equal(requestBody.input.voice, 'longanyang')
  assert.equal(requestBody.input.format, 'mp3')
  assert.equal(calls[1].url, 'https://audio.example.test/result.mp3')
} finally {
  globalThis.fetch = originalFetch
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('TTS Aliyun provider tests passed')
