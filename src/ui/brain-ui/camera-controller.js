const DEFAULT_CONSTRAINTS = {
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode: 'user',
  },
  audio: false,
}

const ERROR_MESSAGES = {
  unsupported: '当前环境不支持摄像头访问。',
  'no-camera': '未检测到可用摄像头，请检查摄像头连接。',
  'permission-denied': '\u6444\u50cf\u5934\u6743\u9650\u672a\u5f00\u542f\uff0c\u8bf7\u5728\u7cfb\u7edf\u8bbe\u7f6e\u4e2d\u5141\u8bb8 Bairui \u8bbf\u95ee\u6444\u50cf\u5934\u3002Windows \u7528\u6237\u8bf7\u5230\u201c\u8bbe\u7f6e \u2192 \u9690\u79c1\u548c\u5b89\u5168 \u2192 \u6444\u50cf\u5934\u201d\uff0c\u5f00\u542f\u201c\u6444\u50cf\u5934\u8bbf\u95ee\u201d\u548c\u201c\u5141\u8bb8\u684c\u9762\u5e94\u7528\u8bbf\u95ee\u6444\u50cf\u5934\u201d\u3002',
  'camera-busy': '摄像头正在被其他程序占用，请关闭其他使用摄像头的应用后重试。',
  failed: '摄像头打开失败，请检查设备和系统权限后重试。',
}

export class CameraError extends Error {
  constructor(code, message = ERROR_MESSAGES[code] || ERROR_MESSAGES.failed, cause = null) {
    super(message)
    this.name = 'CameraError'
    this.code = code
    this.cause = cause || undefined
  }
}

function stateSnapshot(state) {
  return {
    status: state.status,
    errorCode: state.errorCode,
    errorMessage: state.errorMessage,
    isOpen: state.status === 'open',
  }
}

function errorName(error) {
  return String(error?.name || '').trim()
}

function toCameraError(error) {
  if (error instanceof CameraError) return error
  const name = errorName(error)
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new CameraError('no-camera', ERROR_MESSAGES['no-camera'], error)
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return new CameraError('permission-denied', ERROR_MESSAGES['permission-denied'], error)
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return new CameraError('camera-busy', ERROR_MESSAGES['camera-busy'], error)
  }
  return new CameraError('failed', ERROR_MESSAGES.failed, error)
}

function stopTracks(stream) {
  try {
    for (const track of stream?.getTracks?.() || []) track.stop()
  } catch {}
}

export function createCameraController({
  mediaDevices = globalThis.navigator?.mediaDevices,
  videoElement = null,
  onStateChange = null,
  constraints = DEFAULT_CONSTRAINTS,
  canvasFactory = () => globalThis.document?.createElement?.('canvas') || null,
} = {}) {
  let stream = null
  let openingPromise = null
  let requestId = 0
  let state = {
    status: 'closed',
    errorCode: null,
    errorMessage: '',
  }

  function emit(next) {
    state = { ...state, ...next }
    const snapshot = stateSnapshot(state)
    try { onStateChange?.(snapshot) } catch {}
    return snapshot
  }

  function clearVideo() {
    if (!videoElement) return
    try { videoElement.pause?.() } catch {}
    try { videoElement.srcObject = null } catch {}
    try { videoElement.hidden = true } catch {}
  }

  function close() {
    requestId += 1
    stopTracks(stream)
    stream = null
    clearVideo()
    return emit({ status: 'closed', errorCode: null, errorMessage: '' })
  }

  async function captureFrame({ maxWidth = 1280, maxHeight = 720, quality = 0.72 } = {}) {
    if (state.status !== 'open' || !stream || !videoElement) {
      throw new CameraError('camera-not-open')
    }

    const sourceWidth = Number(videoElement.videoWidth || videoElement.width || 0)
    const sourceHeight = Number(videoElement.videoHeight || videoElement.height || 0)
    if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
      throw new CameraError('capture-failed')
    }

    const safeMaxWidth = Math.max(1, Number(maxWidth) || 1280)
    const safeMaxHeight = Math.max(1, Number(maxHeight) || 720)
    const scale = Math.min(1, safeMaxWidth / sourceWidth, safeMaxHeight / sourceHeight)
    const width = Math.max(1, Math.round(sourceWidth * scale))
    const height = Math.max(1, Math.round(sourceHeight * scale))
    const canvas = canvasFactory?.()
    const context = canvas?.getContext?.('2d')
    if (!canvas || !context || typeof canvas.toDataURL !== 'function') {
      throw new CameraError('capture-failed')
    }

    try {
      canvas.width = width
      canvas.height = height
      context.drawImage(videoElement, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/jpeg', Math.min(1, Math.max(0, Number(quality) || 0.72)))
      if (!/^data:image\/jpeg;base64,/i.test(String(dataUrl || ''))) {
        throw new Error('invalid camera frame data')
      }
      return dataUrl
    } catch (cause) {
      throw new CameraError('capture-failed', undefined, cause)
    }
  }

  async function open({ autoplay = true } = {}) {
    if (state.status === 'open' && stream) return stateSnapshot(state)
    if (openingPromise) return openingPromise

    const currentRequestId = ++requestId
    openingPromise = (async () => {
      emit({ status: 'checking', errorCode: null, errorMessage: '' })

      if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
        const error = new CameraError('unsupported')
        emit({ status: 'error', errorCode: error.code, errorMessage: error.message })
        throw error
      }

      emit({ status: 'opening', errorCode: null, errorMessage: '' })
      try {
        // Before permission is granted, Chromium may return no videoinput devices.
        // Always let getUserMedia make the final availability/permission decision.
        try { await mediaDevices.enumerateDevices?.() } catch {}
        const nextStream = await mediaDevices.getUserMedia(constraints)

        if (currentRequestId !== requestId) {
          stopTracks(nextStream)
          return stateSnapshot(state)
        }

        stream = nextStream
        if (videoElement) {
          videoElement.hidden = false
          videoElement.muted = true
          videoElement.playsInline = true
          videoElement.srcObject = stream
          if (autoplay) {
            try { await videoElement.play?.() } catch {}
          }
        }
        return emit({ status: 'open', errorCode: null, errorMessage: '' })
      } catch (cause) {
        stopTracks(stream)
        stream = null
        clearVideo()
        const error = toCameraError(cause)
        emit({ status: 'error', errorCode: error.code, errorMessage: error.message })
        throw error
      } finally {
        openingPromise = null
      }
    })()

    return openingPromise
  }

  return {
    open,
    close,
    captureFrame,
    isOpen: () => state.status === 'open' && Boolean(stream),
    getState: () => stateSnapshot(state),
    getVideoElement: () => videoElement,
  }
}
