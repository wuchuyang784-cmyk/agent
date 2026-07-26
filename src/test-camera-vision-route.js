import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { handleVisionRoutes } from './api/routes/vision.js'

class MockRequest extends Readable {
  constructor(body, headers = {}) {
    super()
    this.body = Buffer.isBuffer(body) ? body : Buffer.from(body)
    this.method = 'POST'
    this.headers = { 'content-type': 'application/json', ...headers }
  }

  _read() {
    this.push(this.body)
    this.push(null)
  }
}

function makeResponse() {
  return {
    status: null,
    headers: {},
    body: '',
    writeHead(status, headers = {}) {
      this.status = status
      this.headers = headers
    },
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body = '') {
      this.body += body
    },
  }
}

async function callRoute(body, options = {}) {
  const req = new MockRequest(typeof body === 'string' ? body : JSON.stringify(body), options.headers)
  const res = makeResponse()
  const handled = await handleVisionRoutes(
    req,
    res,
    new URL('http://localhost/vision/camera/analyze'),
    options,
  )
  return { handled, status: res.status, body: JSON.parse(res.body || '{}'), req, res }
}

const imageDataUrl = `data:image/jpeg;base64,${Buffer.from('camera-frame').toString('base64')}`

{
  let received = null
  const result = await callRoute({
    imageDataUrl,
    prompt: '\u8bf7\u63cf\u8ff0\u753b\u9762',
  }, {
    analyzeImage: async (args, context) => {
      received = { args, context }
      return JSON.stringify({
        ok: true,
        tool: 'analyze_image',
        provider: 'test-provider',
        model: 'test-vision',
        result: '\u753b\u9762\u4e2d\u6709\u4e00\u5f20\u684c\u5b50\u3002',
      })
    },
  })
  assert.equal(result.handled, true)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, {
    ok: true,
    text: '\u753b\u9762\u4e2d\u6709\u4e00\u5f20\u684c\u5b50\u3002',
    provider: 'test-provider',
    model: 'test-vision',
  })
  assert.deepEqual(received.args, { image_url: imageDataUrl, prompt: '\u8bf7\u63cf\u8ff0\u753b\u9762', detail: 'auto' })
  assert.deepEqual(received.context, { currentUserMessage: '\u8bf7\u63cf\u8ff0\u753b\u9762', source: 'camera' })
}

{
  const result = await callRoute({ imageDataUrl }, {
    analyzeImage: async () => JSON.stringify({ ok: false, error: 'not_configured' }),
  })
  assert.equal(result.status, 503)
  assert.deepEqual(result.body, {
    ok: false,
    error: 'vision_not_configured',
    message: '\u5f53\u524d LLM \u672a\u914d\u7f6e\u6216\u4e0d\u53ef\u7528\u3002\u8bf7\u914d\u7f6e\u652f\u6301\u56fe\u7247\u7406\u89e3\u7684 LLM \u6a21\u578b\u540e\u91cd\u8bd5\u3002',
  })
}

{
  const result = await callRoute({ imageDataUrl }, {
    analyzeImage: async () => JSON.stringify({ ok: false, error: 'upstream unavailable' }),
  })
  assert.equal(result.status, 502)
  assert.equal(result.body.ok, false)
  assert.equal(result.body.error, 'vision_analysis_failed')
  assert.equal(result.body.message, 'upstream unavailable')
}

{
  const result = await callRoute({ imageDataUrl }, {
    analyzeImage: async () => JSON.stringify({
      ok: false,
      error: 'Free quota exhausted. To continue accessing the model on a paid basis, please add funds or disable the "use free tier only" mode in the management console.',
    }),
  })
  assert.equal(result.status, 502)
  assert.equal(result.body.error, 'vision_analysis_failed')
  assert.equal(result.body.message, 'Free quota exhausted. To continue accessing the model on a paid basis, please add funds or disable the "use free tier only" mode in the management console.')
}

for (const invalidImage of [
  'data:image/gif;base64,R0lGODlh',
  'data:image/jpeg,not-base64',
  'https://example.com/frame.jpg',
]) {
  const result = await callRoute({ imageDataUrl: invalidImage }, {
    analyzeImage: async () => { throw new Error('must not call analyzer') },
  })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, 'invalid_image_data_url')
}

{
  const result = await callRoute({ imageDataUrl, prompt: 'x'.repeat(1001) }, {
    analyzeImage: async () => { throw new Error('must not call analyzer') },
  })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, 'prompt_too_long')
}

{
  const result = await callRoute({ imageDataUrl: 'data:image/jpeg;base64,' }, {
    analyzeImage: async () => { throw new Error('must not call analyzer') },
  })
  assert.equal(result.status, 400)
  assert.equal(result.body.error, 'invalid_image_data_url')
}

console.log('camera vision route tests passed')
