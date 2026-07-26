import assert from 'node:assert/strict'
import fs from 'node:fs'

const fx = fs.readFileSync(new URL('./ui/brain-ui/tts-fx.js', import.meta.url), 'utf8')
const app = fs.readFileSync(new URL('./ui/brain-ui/app.js', import.meta.url), 'utf8')
const shell = fs.readFileSync(new URL('./ui/brain-ui/app-shell.js', import.meta.url), 'utf8')
const generator = new URL('../scripts/gen-fx-password.mjs', import.meta.url)

assert.doesNotMatch(fx, /PW_WINDOW_MS|decodeFxPasswordDiff|tryUnlockFx|isFxUnlocked|向作者索取/)
assert.doesNotMatch(app, /tts-fx-lock|tts-fx-pw|tts-fx-unlock|tryUnlockFx|isFxUnlocked|付费解锁/)
assert.doesNotMatch(shell, /tts-fx-lock|tts-fx-pw|tts-fx-unlock|作者|解锁音效/)
assert.equal(fs.existsSync(generator), false, 'author-only password generator should be removed')

console.log('TTS author password gate removal tests passed')
