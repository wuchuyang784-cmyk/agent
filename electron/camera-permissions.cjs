'use strict'

function isMainWindowMediaPermissionAllowed({ webContents, permission, mainWindow } = {}) {
  if (permission !== 'media') return false
  if (!webContents || !mainWindow || typeof mainWindow.isDestroyed !== 'function') return false
  if (mainWindow.isDestroyed()) return false
  return webContents === mainWindow.webContents
}

function installMainWindowMediaPermissionHandlers(session, getMainWindow) {
  if (!session || typeof getMainWindow !== 'function') return false

  session.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = isMainWindowMediaPermissionAllowed({
      webContents,
      permission,
      mainWindow: getMainWindow(),
    })
    callback(Boolean(allowed))
  })

  session.setPermissionCheckHandler((webContents, permission) => isMainWindowMediaPermissionAllowed({
    webContents,
    permission,
    mainWindow: getMainWindow(),
  }))

  return true
}

module.exports = {
  isMainWindowMediaPermissionAllowed,
  installMainWindowMediaPermissionHandlers,
}
