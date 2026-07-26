import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const {
  isMainWindowMediaPermissionAllowed,
  installMainWindowMediaPermissionHandlers,
} = require('../electron/camera-permissions.cjs')

function fakeWindow(webContents) {
  return { webContents, isDestroyed: () => false }
}

const mainContents = { id: 1 }
const otherContents = { id: 2 }
const mainWindow = fakeWindow(mainContents)

assert.equal(isMainWindowMediaPermissionAllowed({ webContents: mainContents, permission: 'media', mainWindow }), true)
assert.equal(isMainWindowMediaPermissionAllowed({ webContents: otherContents, permission: 'media', mainWindow }), false)
assert.equal(isMainWindowMediaPermissionAllowed({ webContents: mainContents, permission: 'geolocation', mainWindow }), false)
assert.equal(isMainWindowMediaPermissionAllowed({ webContents: mainContents, permission: 'media', mainWindow: fakeWindow(mainContents) }), true)
assert.equal(isMainWindowMediaPermissionAllowed({ webContents: mainContents, permission: 'media', mainWindow: { webContents: mainContents, isDestroyed: () => true } }), false)

let requestDecision = null
const session = {
  setPermissionRequestHandler(handler) { this.requestHandler = handler },
  setPermissionCheckHandler(handler) { this.checkHandler = handler },
}
installMainWindowMediaPermissionHandlers(session, () => mainWindow)
session.requestHandler(mainContents, 'media', value => { requestDecision = value })
session.requestHandler(otherContents, 'media', value => { requestDecision = value })
assert.equal(requestDecision, false)
assert.equal(session.checkHandler(mainContents, 'media'), true)
assert.equal(session.checkHandler(otherContents, 'media'), false)
assert.equal(session.checkHandler(mainContents, 'notifications'), false)

console.log('camera permission policy tests passed')
