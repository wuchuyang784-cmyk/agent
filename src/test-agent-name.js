import fs from 'fs'
import os from 'os'
import path from 'path'

const tempUserDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bairui-agent-name-'))
process.env.BAIRUI_USER_DIR = tempUserDir

let failed = 0
function assert(condition, label) {
  if (!condition) {
    console.error(`FAIL: ${label}`)
    failed += 1
    process.exitCode = 1
  } else {
    console.log(`PASS: ${label}`)
  }
}

const { setConfig, closeDBForTest } = await import(`./db.js?v=${Date.now()}`)
const { getAgentName } = await import(`./api/agent.js?v=${Date.now()}`)

setConfig('agent_name', '')
assert(getAgentName() === '百瑞', '空配置时默认 AI 名称为百瑞')

closeDBForTest()
closeDBForTest()
fs.rmSync(tempUserDir, { recursive: true, force: true })
if (failed) process.exitCode = 1
