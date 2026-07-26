import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sceneRoot = path.join(root, 'src', 'ui', 'scene-shell')

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><div id="root"></div><script type="module">
      import { stack } from '/src/ui/scene-shell/kinds/layout.js'
      import { text } from '/src/ui/scene-shell/kinds/text.js'
      const root = document.querySelector('#root')
      const surface = stack.render({ collapsible: true, collapse_label: '今日推荐', children: [
        { id: 'child', kind: 'text', data: { title: '今日推荐', body: '测试内容' } },
      ] }, {
        renderChild(child) { return text.render(child.data, { kind: child.kind }) },
      })
      root.appendChild(surface)
    </script>`)
    return
  }
  const relative = decodeURIComponent(url.pathname.replace(/^\/src\/ui\/scene-shell\//, ''))
  const file = path.resolve(sceneRoot, relative)
  if (!file.startsWith(`${sceneRoot}${path.sep}`)) {
    res.writeHead(403)
    res.end('forbidden')
    return
  }
  try {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
    fs.createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const browser = await chromium.launch()
const page = await browser.newPage()

try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' })
  const toggle = page.locator('[data-scene-collapse]')
  await toggle.click()
  assert.equal(await page.locator('.k-layout').evaluate(node => node.classList.contains('is-collapsed')), true)
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await toggle.click()
  assert.equal(await page.locator('.k-layout').evaluate(node => node.classList.contains('is-collapsed')), false)
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  console.log('scene layout collapse tests passed')
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
