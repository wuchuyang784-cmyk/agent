import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const visionText = '\u6a21\u62df\u89c6\u89c9\u7ed3\u679c\uff1a\u753b\u9762\u4e2d\u6709\u4e00\u4e2a\u7535\u5b50\u6d4b\u8bd5\u6444\u50cf\u5934\u3002'

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  return ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' })[ext] || 'application/octet-stream'
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) })
  res.end(body)
}

function sendFile(res, filePath) {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) throw new Error('not a file')
    res.writeHead(200, { 'Content-Type': contentType(filePath), 'Cache-Control': 'no-store' })
    fs.createReadStream(filePath).pipe(res)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
}

function collectBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function createServer() {
  let visionCalls = 0
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/vision/camera/analyze' && req.method === 'POST') {
      const raw = await collectBody(req)
      let payload = {}
      try { payload = JSON.parse(raw) } catch {}
      if (!/^data:image\/(jpeg|png|webp);base64,/i.test(String(payload.imageDataUrl || ''))) {
        sendJson(res, 400, { ok: false, error: 'invalid_image' })
        return
      }
      visionCalls += 1
      sendJson(res, 200, { ok: true, text: visionText })
      return
    }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
      res.write('data: {"type":"connected","data":{}}\n\n')
      req.on('close', () => {})
      return
    }
    if (req.method === 'POST') {
      sendJson(res, 200, { ok: true })
      return
    }
    if (url.pathname === '/agent-profile') {
      sendJson(res, 200, { name: 'Bairui' })
      return
    }
    if (url.pathname === '/settings' || url.pathname === '/settings/tts') {
      sendJson(res, 200, { ok: true, llm: { activated: true, provider: 'smoke', model: 'smoke' }, tts: {}, providers: [], voices: {} })
      return
    }
    if (url.pathname === '/memories' || url.pathname === '/conversations' || url.pathname === '/docs' || url.pathname === '/hotspots' || url.pathname === '/aivideo/history') {
      sendJson(res, 200, [])
      return
    }
    if (url.pathname === '/' || url.pathname === '/brain-ui' || url.pathname === '/brain-ui.html') {
      sendFile(res, path.join(root, 'brain-ui.html'))
      return
    }
    if (url.pathname === '/vendor/d3/d3.min.js') {
      sendFile(res, path.join(root, 'node_modules', 'd3', 'dist', 'd3.min.js'))
      return
    }
    if (url.pathname.startsWith('/src/')) {
      const asset = path.resolve(root, decodeURIComponent(url.pathname.slice(1)))
      if (asset.startsWith(path.join(root, 'src')) && fs.existsSync(asset)) {
        sendFile(res, asset)
        return
      }
    }
    res.writeHead(404)
    res.end('not found')
  })
  server.getVisionCalls = () => visionCalls
  return server
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

async function openPage(browser, url, initScript) {
  const context = await browser.newContext({ permissions: ['camera'] })
  if (initScript) await context.addInitScript(initScript)
  const page = await context.newPage()
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => Boolean(window.bairuiMedia), null, { timeout: 15000 })
  return { context, page }
}

const server = createServer()
const port = await listen(server)
const baseUrl = `http://127.0.0.1:${port}`
const browser = await chromium.launch({
  headless: true,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
})

try {
  const { context, page } = await openPage(browser, `${baseUrl}/brain-ui`)
  page.on('console', message => console.log('[page]', message.type(), message.text()))
  const opened = await page.evaluate(() => window.bairuiMedia.openCamera())
  if (opened.status !== 'open') throw new Error(`camera did not open: ${opened.errorCode || opened.status}`)
  await page.waitForFunction(() => {
    const video = document.querySelector('#video-feed')
    return Boolean(video?.srcObject && video.videoWidth > 0 && video.videoHeight > 0)
  }, null, { timeout: 15000 })
  const frame = await page.evaluate(() => window.bairuiMedia.captureCameraFrame())
  if (!/^data:image\/jpeg;base64,/.test(frame)) throw new Error('camera frame is not a JPEG data URL')
  const analysis = await page.evaluate(() => window.bairuiMedia.analyzeCameraFrame({ prompt: 'smoke' }))
  if (analysis.text !== visionText) throw new Error(`unexpected vision response: ${analysis.text}`)
  if (server.getVisionCalls() !== 1) throw new Error(`expected one vision call, saw ${server.getVisionCalls()}`)

  const closed = await page.evaluate(() => {
    const stream = document.querySelector('#video-feed')?.srcObject
    const tracks = stream?.getTracks?.() || []
    const state = window.bairuiMedia.closeCamera()
    return { state, trackStates: tracks.map(track => track.readyState), srcObject: document.querySelector('#video-feed')?.srcObject }
  })
  if (closed.state.status !== 'closed') throw new Error('camera close did not return closed state')
  if (closed.srcObject !== null) throw new Error('video srcObject was not cleared')
  if (!closed.trackStates.length || closed.trackStates.some(state => state !== 'ended')) throw new Error(`tracks not ended: ${closed.trackStates.join(',')}`)
  await context.close()

  const noDeviceScript = () => {
    const original = navigator.mediaDevices
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { ...original, getUserMedia: async () => { throw new DOMException('No camera', 'NotFoundError') } },
    })
  }
  const noDevice = await openPage(browser, `${baseUrl}/brain-ui`, noDeviceScript)
  const noCameraState = await noDevice.page.evaluate(async () => {
    try {
      await window.bairuiMedia.openCamera()
    } catch {}
    return { state: window.bairuiMedia.getCameraState(), error: document.querySelector('#camera-error')?.textContent || '' }
  })
  if (noCameraState.state.errorCode !== 'no-camera') throw new Error(`no-camera state missing: ${noCameraState.state.errorCode}`)
  if (!noCameraState.error.includes('\u672a\u68c0\u6d4b\u5230\u53ef\u7528\u6444\u50cf\u5934')) throw new Error('no-camera UI error is not explicit Chinese')
  await noDevice.context.close()

  console.log('[PASS] camera smoke')
  console.log(JSON.stringify({ opened: opened.status, frame: frame.slice(0, 32), visionCalls: server.getVisionCalls(), closedTracks: closed.trackStates, noCamera: noCameraState.state.errorCode }, null, 2))
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
