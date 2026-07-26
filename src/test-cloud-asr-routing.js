import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bairui-cloud-asr-'))
process.env.BAIRUI_USER_DIR = tmp
process.env.BAIRUI_RESOURCES_DIR = process.cwd()

try {
  const legacyAliyunApiKey = 'sk-legacyaliyunkeyplaceholder1234567890'
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({
    schemaVersion: 3,
    voice: { voiceProvider: 'aliyun', aliyunApiKey: legacyAliyunApiKey },
  }, null, 2))

  const { getVoiceRuntimeConfig, setVoiceConfig } = await import('./config.js')
  const {
    resolveCloudASRSessionConfig,
    routeCloudASRClientPayload,
  } = await import('./voice/cloud-asr.js')

  const migratedRuntime = resolveCloudASRSessionConfig({ provider: 'aliyun', lang: 'zh' })
  assert.equal(migratedRuntime.aliyunApiKey, legacyAliyunApiKey, 'schema-v3 legacy voice blocks are still self-healed')

  const aliyunApiKey = 'sk-aliyunkeyplaceholder1234567890'
  setVoiceConfig({ voiceProvider: 'aliyun', aliyunApiKey })

  const storedRoot = JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf-8'))
  assert.equal(storedRoot.voice, undefined, 'voice credentials are no longer stored in config.json')

  const runtime = resolveCloudASRSessionConfig({ provider: 'aliyun', lang: 'zh' })
  assert.equal(runtime.provider, 'aliyun', 'runtime config uses the saved active voice provider')
  assert.equal(runtime.aliyunApiKey, aliyunApiKey, 'runtime config loads Aliyun key from voice/aliyun.json')
  assert.equal(runtime.lang, 'zh', 'runtime config keeps the language requested by the client')

  let audio = null
  let flushCount = 0
  const session = {
    sendAudio(chunk) { audio = chunk },
    flush() { flushCount++ },
  }

  const flushPayload = Buffer.from(JSON.stringify({ type: 'flush' }))
  assert.equal(routeCloudASRClientPayload(session, flushPayload, false), 'flush')
  assert.equal(flushCount, 1, 'a text WebSocket frame carried as Buffer is routed as flush control')
  assert.equal(audio, null, 'flush JSON must not be forwarded to the ASR provider as PCM audio')

  const pcm = Buffer.from([1, 2, 3, 4])
  assert.equal(routeCloudASRClientPayload(session, pcm, true), 'audio')
  assert.equal(audio, pcm, 'binary WebSocket frames are forwarded as PCM audio')

  setVoiceConfig({ voiceProvider: 'tencent', tencentSecretId: 'AKID-test' })
  assert.throws(
    () => setVoiceConfig({ voiceProvider: 'aliyun', aliyunApiKey: 'not-a-dashscope-key' }),
    /\u963f\u91cc\u4e91|DashScope|API Key/i,
    'invalid Aliyun keys should be rejected instead of reporting a false successful save',
  )
  assert.equal(
    getVoiceRuntimeConfig().provider,
    'tencent',
    'a rejected key must not partially switch the active ASR provider',
  )

  console.log('PASS cloud ASR runtime config and WebSocket routing')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
