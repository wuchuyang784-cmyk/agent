import assert from 'node:assert/strict'
import { classifyCameraIntent } from './ui/brain-ui/camera-intent.js'

assert.deepEqual(classifyCameraIntent('打开摄像头'), { type: 'open' })
assert.deepEqual(classifyCameraIntent('启动摄像头'), { type: 'open' })
assert.deepEqual(classifyCameraIntent('打开相机'), { type: 'open' })
assert.deepEqual(classifyCameraIntent('你看到了什么'), { type: 'observe' })
assert.deepEqual(classifyCameraIntent('描述一下当前画面'), { type: 'observe' })
assert.deepEqual(classifyCameraIntent('关闭摄像头'), { type: 'close' })
assert.deepEqual(classifyCameraIntent('停止相机'), { type: 'close' })
assert.equal(classifyCameraIntent('今天摄像头价格怎么样'), null)
assert.equal(classifyCameraIntent(''), null)
assert.equal(classifyCameraIntent('打开摄像头然后关闭摄像头'), null)
assert.deepEqual(classifyCameraIntent('\u8bf7\u6253\u5f00\u6444\u50cf\u5934\u3002'), { type: 'open' })

console.log('camera intent tests passed')
