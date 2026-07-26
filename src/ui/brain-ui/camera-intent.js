function normalizeInput(input) {
  return String(input || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[\uFF0C\u3002\uFF01\uFF1F\u3001\uFF1B\uFF1A,.!?;:]+$/g, '')
}

const OPEN_PATTERNS = [
  /^(?:请)?(?:打开|启动|开启)(?:一下)?(?:摄像头|相机)$/,
]

const CLOSE_PATTERNS = [
  /^(?:请)?(?:关闭|停止|关掉|退出)(?:一下)?(?:摄像头|相机)$/,
]

const OBSERVE_PATTERNS = [
  /^(?:请)?你?(?:看到了什么|看见了什么|看到什么)$/,
  /^(?:请)?(?:描述|分析)(?:一下)?(?:当前)?画面$/,
  /^(?:请)?(?:当前画面|(?:摄像头|相机))(?:是什么|里有什么)$/,
  /^(?:请)?(?:摄像头|相机)里有什么$/,
]

function matches(patterns, value) {
  return patterns.some(pattern => pattern.test(value))
}

export function classifyCameraIntent(input) {
  const value = normalizeInput(input)
  if (!value) return null
  if (matches(CLOSE_PATTERNS, value)) return { type: 'close' }
  if (matches(OPEN_PATTERNS, value)) return { type: 'open' }
  if (matches(OBSERVE_PATTERNS, value)) return { type: 'observe' }
  return null
}
