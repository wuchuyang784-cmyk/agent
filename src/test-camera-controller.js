import assert from 'node:assert/strict'
import { createCameraController } from './ui/brain-ui/camera-controller.js'

function makeTrack() {
  return {
    readyState: 'live',
    stopCount: 0,
    stop() {
      this.stopCount += 1
      this.readyState = 'ended'
    },
  }
}

function makeStream(track = makeTrack()) {
  return {
    getTracks() { return [track] },
  }
}

function makeVideo() {
  return {
    hidden: true,
    muted: false,
    playsInline: false,
    srcObject: null,
    videoWidth: 1920,
    videoHeight: 1080,
    playCount: 0,
    pauseCount: 0,
    async play() { this.playCount += 1 },
    pause() { this.pauseCount += 1 },
  }
}

async function testOpenAndClose() {
  const track = makeTrack()
  const stream = makeStream(track)
  const video = makeVideo()
  const states = []
  const controller = createCameraController({
    mediaDevices: {
      async enumerateDevices() { return [{ kind: 'videoinput', deviceId: 'camera-1' }] },
      async getUserMedia() { return stream },
    },
    videoElement: video,
    onStateChange: state => states.push(state),
  })

  assert.equal(controller.getState().status, 'closed')
  const opened = await controller.open()
  assert.equal(opened.status, 'open')
  assert.equal(controller.isOpen(), true)
  assert.equal(video.srcObject, stream)
  assert.equal(video.hidden, false)
  assert.equal(video.muted, true)
  assert.equal(video.playsInline, true)
  assert.equal(video.playCount, 1)

  const closed = controller.close()
  assert.equal(closed.status, 'closed')
  assert.equal(controller.isOpen(), false)
  assert.equal(track.stopCount, 1)
  assert.equal(video.srcObject, null)
  assert.equal(video.hidden, true)
  assert.equal(video.pauseCount, 1)
  assert.ok(states.some(state => state.status === 'opening'))
  assert.ok(states.some(state => state.status === 'open'))
  assert.ok(states.some(state => state.status === 'closed'))
}

async function testCaptureFrame() {
  const track = makeTrack()
  const stream = makeStream(track)
  const video = makeVideo()
  const canvas = {
    width: 0,
    height: 0,
    drawCalls: [],
    getContext() {
      return {
        drawImage: (...args) => this.drawCalls.push(args),
      }
    },
    toDataURL(type, quality) {
      this.type = type
      this.quality = quality
      return 'data:image/jpeg;base64,Y2FtZXJhLWZyYW1l'
    },
  }
  const controller = createCameraController({
    mediaDevices: { async getUserMedia() { return stream } },
    videoElement: video,
    canvasFactory: () => canvas,
  })

  await assert.rejects(controller.captureFrame(), error => error.code === 'camera-not-open')
  await controller.open()
  const frame = await controller.captureFrame({ maxWidth: 1280, maxHeight: 720, quality: 0.7 })
  assert.match(frame, /^data:image\/jpeg;base64,/)
  assert.equal(canvas.width, 1280)
  assert.equal(canvas.height, 720)
  assert.equal(canvas.type, 'image/jpeg')
  assert.equal(canvas.quality, 0.7)
  assert.equal(canvas.drawCalls.length, 1)
  controller.close()
}

async function testAutoplayCanBeDisabled() {
  const video = makeVideo()
  const controller = createCameraController({
    mediaDevices: {
      async getUserMedia() { return makeStream() },
    },
    videoElement: video,
  })

  await controller.open({ autoplay: false })
  assert.equal(video.playCount, 0)
  controller.close()
}

async function testEmptyDeviceListDoesNotRejectBeforePermission() {
  const video = makeVideo()
  const stream = makeStream()
  let getUserMediaCalls = 0
  const controller = createCameraController({
    mediaDevices: {
      async enumerateDevices() { return [] },
      async getUserMedia() {
        getUserMediaCalls += 1
        return stream
      },
    },
    videoElement: video,
  })

  await controller.open()
  assert.equal(getUserMediaCalls, 1)
  assert.equal(controller.getState().status, 'open')
  controller.close()
}

async function testNoCameraError() {
  const video = makeVideo()
  const controller = createCameraController({
    mediaDevices: {
      async enumerateDevices() { return [] },
      async getUserMedia() {
        const error = new DOMException('No camera', 'NotFoundError')
        throw error
      },
    },
    videoElement: video,
  })

  await assert.rejects(controller.open(), error => {
    assert.equal(error.code, 'no-camera')
    assert.match(error.message, /未检测到可用摄像头/)
    return true
  })
  assert.equal(controller.getState().status, 'error')
  assert.equal(controller.getState().errorCode, 'no-camera')
}

async function testPermissionError() {
  const controller = createCameraController({
    mediaDevices: {
      async getUserMedia() {
        throw new DOMException('Permission denied', 'NotAllowedError')
      },
    },
    videoElement: makeVideo(),
  })

  await assert.rejects(controller.open(), error => {
    assert.equal(error.code, 'permission-denied')
    assert.match(error.message, /摄像头权限/)
    return true
  })
}

async function testBusyCameraError() {
  const controller = createCameraController({
    mediaDevices: {
      async getUserMedia() {
        throw new DOMException('Camera busy', 'NotReadableError')
      },
    },
    videoElement: makeVideo(),
  })

  await assert.rejects(controller.open(), error => {
    assert.equal(error.code, 'camera-busy')
    assert.match(error.message, /正在被其他程序占用/)
    return true
  })
}

async function testUnsupportedBrowserError() {
  const controller = createCameraController({ mediaDevices: null, videoElement: makeVideo() })

  await assert.rejects(controller.open(), error => {
    assert.equal(error.code, 'unsupported')
    assert.match(error.message, /不支持摄像头访问/)
    return true
  })
}

await testOpenAndClose()
await testCaptureFrame()
await testAutoplayCanBeDisabled()
await testEmptyDeviceListDoesNotRejectBeforePermission()
await testNoCameraError()
await testPermissionError()
await testBusyCameraError()
await testUnsupportedBrowserError()

console.log('camera controller tests passed')
