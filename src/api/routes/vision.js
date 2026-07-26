import { execAnalyzeImage } from '../../capabilities/tools/api-capability.js'
import { jsonResponse, readJsonBody } from '../utils.js'

const MAX_REQUEST_BYTES = 4 * 1024 * 1024
const MAX_IMAGE_BYTES = 3 * 1024 * 1024
const MAX_PROMPT_CHARS = 1000
const DEFAULT_PROMPT = '\u8bf7\u63cf\u8ff0\u6444\u50cf\u5934\u753b\u9762\u4e2d\u7684\u4e3b\u8981\u573a\u666f\u3001\u4eba\u7269\u3001\u7269\u4f53\u548c\u53ef\u89c1\u6587\u5b57'
const IMAGE_DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i

function parseImageDataUrl(value = '') {
  const raw = String(value || '').trim()
  const match = raw.match(IMAGE_DATA_URL_RE)
  if (!match || match[2].length % 4 === 1) return null

  const encoded = match[2]
  const bytes = Buffer.from(encoded, 'base64')
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return null

  // Buffer.from tolerates malformed base64, so compare its canonical form to keep validation strict.
  const canonical = bytes.toString('base64').replace(/=+$/, '')
  if (canonical !== encoded.replace(/=+$/, '')) return null

  return { mimeType: match[1].toLowerCase(), bytes }
}

function normalizeAnalyzerResult(raw) {
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) } catch { return { ok: false, error: 'invalid_analyzer_response' } }
  }
  return raw && typeof raw === 'object' ? raw : { ok: false, error: 'invalid_analyzer_response' }
}

function errorMessage(error) {
  return String(error?.message || error || 'vision analysis failed').slice(0, 1000)
}

export async function handleVisionRoutes(req, res, url, options = {}) {
  if (req.method !== 'POST' || url.pathname !== '/vision/camera/analyze') return false

  let body
  try {
    body = await readJsonBody(req, { maxBytes: MAX_REQUEST_BYTES })
  } catch (error) {
    if (error?.statusCode === 413) {
      jsonResponse(res, 413, { ok: false, error: 'request_body_too_large' })
    } else {
      jsonResponse(res, 400, { ok: false, error: 'invalid_json' })
    }
    return true
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    jsonResponse(res, 400, { ok: false, error: 'invalid_request_body' })
    return true
  }

  const image = parseImageDataUrl(body.imageDataUrl)
  if (!image) {
    jsonResponse(res, 400, { ok: false, error: 'invalid_image_data_url' })
    return true
  }

  const prompt = String(body.prompt || DEFAULT_PROMPT).trim()
  if (!prompt) {
    jsonResponse(res, 400, { ok: false, error: 'prompt_required' })
    return true
  }
  if ([...prompt].length > MAX_PROMPT_CHARS) {
    jsonResponse(res, 400, { ok: false, error: 'prompt_too_long' })
    return true
  }

  const analyzer = options.analyzeImage || execAnalyzeImage
  let analyzed
  try {
    analyzed = normalizeAnalyzerResult(await analyzer({
      image_url: `data:${image.mimeType};base64,${image.bytes.toString('base64')}`,
      prompt,
      detail: 'auto',
    }, {
      currentUserMessage: prompt,
      source: 'camera',
    }))
  } catch (error) {
    jsonResponse(res, 502, { ok: false, error: 'vision_analysis_failed', message: errorMessage(error) })
    return true
  }

  if (analyzed.error === 'not_configured') {
    jsonResponse(res, 503, {
      ok: false,
      error: 'vision_not_configured',
      message: '\u5f53\u524d LLM \u672a\u914d\u7f6e\u6216\u4e0d\u53ef\u7528\u3002\u8bf7\u914d\u7f6e\u652f\u6301\u56fe\u7247\u7406\u89e3\u7684 LLM \u6a21\u578b\u540e\u91cd\u8bd5\u3002',
    })
    return true
  }
  if (!analyzed.ok) {
    jsonResponse(res, 502, {
      ok: false,
      error: 'vision_analysis_failed',
      message: errorMessage(analyzed.error || analyzed.message),
    })
    return true
  }

  const text = String(analyzed.result ?? analyzed.text ?? '').trim()
  if (!text) {
    jsonResponse(res, 502, { ok: false, error: 'vision_analysis_failed', message: 'vision API returned empty text' })
    return true
  }

  jsonResponse(res, 200, {
    ok: true,
    text,
    provider: analyzed.provider || undefined,
    model: analyzed.model || undefined,
  })
  return true
}
