# 摄像头观察与视觉分析功能实施方案

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Bairui Agent 中增加“语音控制摄像头生命周期、按需截取单帧、调用现有视觉能力分析场景、复用现有聊天与 TTS 回复”的完整功能链路。

**Architecture:** 摄像头视频流始终留在 Electron renderer 的 Brain UI 中，前端只在用户明确说“你看到了什么”等观察指令时截取一张 JPEG 单帧并发送到本地 `/vision/camera/analyze` API。后端复用当前 `analyze_image` 视觉能力槽，不新增第二套模型客户端；分析得到的文本回到前端后，走现有聊天消息展示和 TTS 播放链路。项目当前 `src/ui/brain-ui/app.js` 已有视频面板、`showCamera()`、`stopCamera()` 和 `window.bairuiMedia`，本功能以拆分和增强现有能力为主，不重复创建一套摄像头 UI。

**Tech Stack:** Electron 33、Chromium MediaDevices API、HTML `<video>`/`<canvas>`、Node.js HTTP 路由、现有 `analyze_image` API capability、现有 Brain UI voice/chat/TTS 链路、Node 原生断言测试、Playwright/Electron smoke test。

---

## 一、当前项目调查结论

1. **现有摄像头预览基础已经存在**
   - `E:/Bairui/src/ui/brain-ui/app.js:3782` 起有 `initMediaModes()`。
   - `E:/Bairui/src/ui/brain-ui/app.js:3989` 已有 `showCamera()`，内部调用 `navigator.mediaDevices.getUserMedia({ video: true, audio: false })`。
   - `E:/Bairui/src/ui/brain-ui/app.js:3883` 已有 `stopCamera()`，会停止 `MediaStreamTrack`。
   - `E:/Bairui/src/ui/brain-ui/app.js:4375` 已暴露 `window.bairuiMedia.showCamera` 等方法。
   - `E:/Bairui/src/ui/brain-ui/app-shell.js:842` 起已有视频面板和 `<video id="video-feed">`。

2. **现有摄像头能力还不能满足用户需求**
   - 没有“无摄像头、权限拒绝、摄像头被占用”等可区分错误状态。
   - `showCamera()` 只打印 `console.warn`，没有把失败结果返回给语音命令处理器，也没有向 UI 展示错误。
   - 没有从 `<video>` 抓取单帧的 `canvas` 能力。
   - 没有“你看到了什么”到视觉模型的请求链路。
   - 没有对打开、观察、关闭命令做高置信度意图拦截。
   - 没有针对摄像头图片的大小、格式、日志和鉴权限制。

3. **语音文本进入普通聊天前有统一入口**
   - `E:/Bairui/src/ui/brain-ui/voice-core.js:542` 的 `sendRecognizedVoiceText()` 调用 `getSendMessage({ channel, label, text })`。
   - `E:/Bairui/src/ui/brain-ui/app.js:3760` 通过 `getSendMessage: (options) => chat?.send?.(options)` 把语音文本送入聊天。
   - PTT 和连续语音最终都调用 `core.sendRecognizedVoiceText()`，因此摄像头意图应放在这个统一发送边界或其下游的统一消息入口，不应分别修改 PTT、连续语音和唤醒模式。

4. **后端 API 注册方式清晰**
   - `E:/Bairui/src/api.js:119` 的 `dispatchHttpRoutes()` 顺序注册各个 route handler。
   - `E:/Bairui/src/api.js:317` 先执行 loopback/LAN/token 访问控制。
   - `E:/Bairui/src/api/routes/tts.js` 可作为 JSON body、错误响应和 route handler 的实现参考。

5. **已有视觉能力可复用**
   - `E:/Bairui/src/capabilities/tools/api-capability.js` 已导出 `execAnalyzeImage(args, context)`。
   - 该能力会寻找已配置的 `vision` slot，并调用 OpenAI-compatible vision API。
   - `image_url` 支持图片引用，摄像头截图可以直接以 `data:image/jpeg;base64,...` 传入，不需要先写入聊天媒体目录。
   - 如果没有视觉 slot，现有能力会返回 `not_configured`，前端应将其转换为“当前没有配置视觉模型”的可读提示。

---

## 二、方案选择

### 方案 A：直接在现有 `app.js` 中继续堆叠逻辑

优点是改动文件少；缺点是 `app.js` 已经承担大量媒体、语音和 UI 编排职责，继续加入意图、截图、API、错误状态会造成更难测试的耦合。不采用。

### 方案 B：使用原生 Node 摄像头模块

需要额外安装摄像头驱动、处理 Windows 设备枚举和 Electron 原生模块打包，且视频流要从 Node 传到 renderer，复杂度和安装失败风险高。不采用。

### 方案 C：复用现有视频面板，新增纯意图模块、摄像头适配模块和视觉 API route（采用）

视频流继续使用 Chromium 的 `getUserMedia()`，前端管理设备和单帧，后端只负责图片校验和调用已有视觉 capability。这个方案改动最小，符合当前 Electron 架构，也能复用已有视觉 slot、聊天和 TTS。

---

## 三、目标用户链路

```mermaid
flowchart TD
  A[用户说 打开摄像头] --> B[云端 ASR 转文本]
  B --> C[摄像头意图分类]
  C --> D[检查 mediaDevices 与摄像头权限]
  D -->|成功| E[video-feed 绑定 MediaStream]
  D -->|失败| F[UI 显示错误并通过 TTS 播报]
  E --> G[用户说 你看到了什么]
  G --> H[截取 video 单帧 JPEG]
  H --> I[POST /vision/camera/analyze]
  I --> J[execAnalyzeImage / 已配置视觉 slot]
  J --> K[返回场景文本]
  K --> L[聊天显示]
  K --> M[现有 TTS 播放]
  E --> N[用户说 关闭摄像头]
  N --> O[停止所有 MediaStreamTrack]
  O --> P[释放 video.srcObject 并更新 UI]
```

状态机：

```text
closed -> checking -> opening -> open -> analyzing -> open
   ^                                      |
   +------------- close ------------------+

错误状态：no-camera、permission-denied、camera-busy、unsupported、analysis-failed
```

行为约束：

- 只有用户明确说打开、观察或关闭摄像头时，才触发摄像头逻辑。
- 摄像头打开后只保留本地预览，不持续上传视频。
- “你看到了什么”每次只抓取一帧，不录制视频。
- 观察请求完成后摄像头保持打开，便于用户继续提问。
- 关闭摄像头立即停止所有 track，清空 `video.srcObject`。
- 应用窗口隐藏、页面卸载和 Electron 窗口关闭时，都执行关闭逻辑。

---

## 四、文件结构与职责

### 新增

- `E:/Bairui/src/ui/brain-ui/camera-intent.js`
  - 纯函数：把用户文本分类为 `open`、`observe`、`close` 或 `null`。
  - 不访问 DOM、不调用 API、不产生副作用。

- `E:/Bairui/src/ui/brain-ui/camera-vision.js`
  - 前端视觉 API client。
  - 发送单帧到 `/vision/camera/analyze`。
  - 统一解析 HTTP 错误、超时和“未配置视觉能力”错误。

- `E:/Bairui/src/api/routes/vision.js`
  - 实现 `POST /vision/camera/analyze`。
  - 校验图片 Data URL、MIME 类型和请求大小。
  - 调用 `src/capabilities/tools/api-capability.js` 的 `execAnalyzeImage()`。
  - 不把图片写入数据库、聊天媒体目录或日志。

- `E:/Bairui/src/test-camera-intent.js`
  - 摄像头意图分类单元测试。

- `E:/Bairui/src/test-camera-vision-route.js`
  - 视觉 route 的 body 校验、错误映射和 capability 调用测试。

- `E:/Bairui/src/test-camera-controller.js`
  - 现有 `app.js` 摄像头适配接口的浏览器 mock 测试；如果最终把 controller 从 `app.js` 抽出，则测试抽出的模块。

### 修改

- `E:/Bairui/src/ui/brain-ui/app.js`
  - 从现有 `showCamera()`、`stopCamera()`、`resetVideoSurface()` 中抽出或委托摄像头生命周期。
  - 增加 `captureCameraFrame()`、状态同步、错误映射和观察命令处理。
  - 保留现有 YouTube/Bilibili/本地视频功能，不改变其行为。
  - 在现有 `window.bairuiMedia` 上增加 `openCamera`、`closeCamera`、`captureCameraFrame`、`getCameraState`。

- `E:/Bairui/src/ui/brain-ui/app-shell.js`
  - 在现有视频面板内增加摄像头状态、错误提示、分析中提示和关闭按钮。
  - 不新增第二个视频面板。

- `E:/Bairui/src/ui/brain-ui/styles.css`
  - 增加摄像头状态、错误、分析中和无障碍状态样式。

- `E:/Bairui/src/ui/brain-ui/voice-core.js` 或统一聊天发送入口所在文件
  - 将已识别文本交给统一的摄像头命令拦截器。
  - 摄像头命令被消费时不再把原始命令重复发送给普通 Agent。
  - 普通文本保持原有发送路径。

- `E:/Bairui/src/api.js`
  - 导入并注册 `handleVisionRoutes()`。
  - 保持现有全局 loopback/LAN/token 访问控制。

- `E:/Bairui/electron/main.cjs`
  - 检查并补充当前 BrowserWindow 的 media 权限处理，只允许应用窗口请求摄像头。
  - 不全局放行未知权限。

- `E:/Bairui/package.json`
  - 增加单元测试命令和可选的摄像头 smoke 命令。
  - macOS `build.extendInfo` 增加 `NSCameraUsageDescription`。

---

## 五、分任务实施计划

### Task 1：先锁定摄像头意图分类规则

**Files:**
- Create: `E:/Bairui/src/ui/brain-ui/camera-intent.js`
- Test: `E:/Bairui/src/test-camera-intent.js`
- Modify: `E:/Bairui/package.json`

- [ ] **Step 1: 编写失败测试**

测试必须覆盖以下输入和结果：

```js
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
```

- [ ] **Step 2: 运行测试并确认失败**

运行：

```powershell
node E:/Bairui/src/test-camera-intent.js
```

预期：因 `camera-intent.js` 不存在或分类函数未实现而失败。

- [ ] **Step 3: 实现纯函数**

接口固定为：

```js
export function classifyCameraIntent(input) {
  // 返回 { type: 'open' | 'observe' | 'close' } 或 null
}
```

实现规则：先规范化空白、标点和大小写，再按“关闭”优先于“打开”，最后匹配观察命令。必须使用完整短语或高置信度正则，不能只因为文本中出现“摄像头”三个字就触发。

- [ ] **Step 4: 运行测试并确认通过**

运行：

```powershell
node E:/Bairui/src/test-camera-intent.js
```

预期：所有断言通过并输出 `camera intent tests passed`。

- [ ] **Step 5: 增加 package script**

在 `package.json` 增加：

```json
"test:camera-intent": "node ./src/test-camera-intent.js"
```

运行：

```powershell
npm run test:camera-intent
```

预期：退出码为 0。

- [ ] **Step 6: 提交独立变更**

```powershell
git add src/ui/brain-ui/camera-intent.js src/test-camera-intent.js package.json
git commit -m "feat: classify camera voice intents"
```

如果工作区已有用户未提交修改，不要使用 `git add .`，只暂存上述文件。

### Task 2：增强现有摄像头生命周期并补齐单帧抓取

**Files:**
- Modify: `E:/Bairui/src/ui/brain-ui/app.js:3883-4006`
- Modify: `E:/Bairui/src/ui/brain-ui/app.js:4375`
- Modify: `E:/Bairui/src/ui/brain-ui/app-shell.js:838-848`
- Modify: `E:/Bairui/src/ui/brain-ui/styles.css`
- Test: `E:/Bairui/src/test-camera-controller.js`

- [ ] **Step 1: 为浏览器适配接口写失败测试**

mock `navigator.mediaDevices.enumerateDevices()`、`getUserMedia()`、video 元素、canvas 元素和 track，验证：

```js
await assert.rejects(() => controller.open(), /未检测到可用摄像头/)
await assert.rejects(() => controller.open(), /摄像头权限/)
const state = await controller.open()
assert.equal(state.status, 'open')
assert.equal(video.srcObject, stream)
const frame = await controller.captureFrame()
assert.match(frame, /^data:image\\/jpeg;base64,/)
await controller.close()
assert.equal(track.stopCount, 1)
assert.equal(video.srcObject, null)
```

- [ ] **Step 2: 把现有 `showCamera()` 改成可返回结果的生命周期接口**

保留现有视频面板复用关系，但增加以下接口：

```js
async function openCamera(options = {})
async function closeCamera()
async function captureCameraFrame({ maxWidth = 1280, maxHeight = 720, quality = 0.72 } = {})
function getCameraState()
```

`openCamera()` 执行顺序：

1. 检查 `navigator.mediaDevices?.getUserMedia` 是否存在。
2. 调用 `enumerateDevices()` 获取提示信息；不能把空设备列表直接当作最终结论，因为浏览器授权前可能隐藏设备。
3. 调用 `getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false })`。
4. 把 stream 绑定到现有 `video-feed`，设置 `muted = true`、`playsInline = true` 并播放。
5. 更新 `videoKind = 'camera'` 和 UI 状态。
6. 将异常映射为 `no-camera`、`permission-denied`、`camera-busy` 或 `unsupported`，同时抛出包含用户可读中文消息的 Error。

`captureCameraFrame()` 使用 `video.videoWidth`、`video.videoHeight` 计算不超过 1280×720 的尺寸，将视频绘制到离屏 canvas，调用 `canvas.toDataURL('image/jpeg', 0.72)`。若结果超过 4 MB，降低质量再次编码；仍超过 4 MB 则失败并提示“摄像头画面过大，请重试”。

`closeCamera()` 必须幂等：停止所有 tracks、清空 `srcObject`、隐藏预览、回到 `closed`。关闭视频面板、页面 `visibilitychange` 进入 hidden、`pagehide` 和 `beforeunload` 都调用它。

- [ ] **Step 3: 增加明确的 UI 状态**

在现有视频面板中增加：

```html
<div id="camera-status" role="status">摄像头未开启</div>
<div id="camera-error" role="alert" hidden></div>
<div id="camera-analysis-status" role="status" hidden>正在分析画面…</div>
<button id="camera-close-btn" type="button">关闭摄像头</button>
```

不改变现有媒体视频的展示逻辑；这些元素只在 `videoKind === 'camera'` 时显示。

- [ ] **Step 4: 运行 controller 测试**

```powershell
node E:/Bairui/src/test-camera-controller.js
```

预期：生命周期、截图、幂等关闭和异常映射测试全部通过。

- [ ] **Step 5: 手工确认现有媒体功能没有回归**

```powershell
npm run smoke:brain-ui
```

预期：现有 Brain UI smoke 通过；YouTube/Bilibili/本地视频面板行为不改变。

- [ ] **Step 6: 提交独立变更**

```powershell
git add src/ui/brain-ui/app.js src/ui/brain-ui/app-shell.js src/ui/brain-ui/styles.css src/test-camera-controller.js
git commit -m "feat: manage camera lifecycle and capture frames"
```

### Task 3：增加摄像头视觉分析 API

**Files:**
- Create: `E:/Bairui/src/api/routes/vision.js`
- Create: `E:/Bairui/src/test-camera-vision-route.js`
- Modify: `E:/Bairui/src/api.js:19-132`

- [ ] **Step 1: 编写 route 失败测试**

用 mock request/response 和 mock `execAnalyzeImage()` 覆盖：

```js
POST /vision/camera/analyze + 合法 data:image/jpeg;base64,... -> 200, { ok: true, text }
缺少 imageDataUrl -> 400
MIME 为 text/html -> 400
请求体超过 4 MB -> 413
没有视觉 slot -> 503, error code vision_not_configured
上游视觉调用失败 -> 502
```

测试必须断言：传给 `execAnalyzeImage()` 的参数包含 `image_url` 和中文默认 prompt，且日志中不出现 Base64 数据。

- [ ] **Step 2: 实现请求校验**

路由接口固定为：

```http
POST /vision/camera/analyze
Content-Type: application/json
Authorization: Bearer <BAIRUI_API_TOKEN>   # 仅非 loopback/LAN 情况需要
```

请求体：

```json
{
  "imageDataUrl": "data:image/jpeg;base64,...",
  "prompt": "请描述摄像头画面中的主要场景、人物、物体和可见文字"
}
```

校验规则：

- body 使用 `readJsonBody(req, { maxBytes: 4 * 1024 * 1024 })`。
- 只接受 `image/jpeg`、`image/png`、`image/webp`。
- 严格匹配 `data:image/(jpeg|png|webp);base64,` 前缀。
- 解码前后都检查大小，拒绝超过 3 MB 的二进制图像。
- prompt 限制为 1000 个字符；空 prompt 使用固定中文默认值。
- 不将 `imageDataUrl` 写入 console、事件、数据库或聊天媒体目录。

- [ ] **Step 3: 复用已有视觉能力**

从 `E:/Bairui/src/capabilities/tools/api-capability.js` 导入 `execAnalyzeImage`，调用：

```js
const raw = await execAnalyzeImage(
  {
    image_url: imageDataUrl,
    prompt,
    detail: 'auto',
  },
  {
    currentUserMessage: prompt,
    source: 'camera',
  },
)
const result = JSON.parse(raw)
```

成功响应统一为：

```json
{ "ok": true, "text": "画面中……", "provider": "...", "model": "..." }
```

错误映射：

- `not_configured` -> HTTP 503、`vision_not_configured`。
- 视觉 provider 不支持图片 -> HTTP 503、`vision_unsupported`。
- 上游网络/API 错误 -> HTTP 502、`vision_upstream_failed`。
- 请求格式/大小错误 -> HTTP 400/413。

响应中的 provider/model 只能返回非敏感标识，不能返回 API key 或完整 slot 配置。

- [ ] **Step 4: 注册 route**

在 `E:/Bairui/src/api.js`：

1. 增加 `import { handleVisionRoutes } from './api/routes/vision.js'`。
2. 在 `dispatchHttpRoutes()` 中加入 `if (await handleVisionRoutes(req, res, url)) return true`。
3. 放在 `handleTTSRoutes()` 附近即可，继续复用 `hasAllowedAccess()` 和 `requireLocalOrToken()` 的全局访问控制。
4. 不把 `/vision/camera/analyze` 加入普通公网匿名白名单。

- [ ] **Step 5: 运行 API 测试**

```powershell
node E:/Bairui/src/test-camera-vision-route.js
```

预期：所有输入校验、错误映射和成功响应测试通过。

- [ ] **Step 6: 提交独立变更**

```powershell
git add src/api/routes/vision.js src/test-camera-vision-route.js src/api.js
git commit -m "feat: add camera vision analysis endpoint"
```

### Task 4：接入前端视觉 client 和摄像头语音命令

**Files:**
- Create: `E:/Bairui/src/ui/brain-ui/camera-vision.js`
- Modify: `E:/Bairui/src/ui/brain-ui/app.js`
- Modify: `E:/Bairui/src/ui/brain-ui/voice-core.js` 或当前统一聊天发送入口
- Modify: `E:/Bairui/src/ui/brain-ui/app-shell.js`
- Modify: `E:/Bairui/src/ui/brain-ui/styles.css`

- [ ] **Step 1: 实现前端 API client**

接口：

```js
export async function analyzeCameraFrame(imageDataUrl, prompt = DEFAULT_CAMERA_PROMPT) {
  const response = await fetch(apiUrl('/vision/camera/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageDataUrl, prompt }),
    signal: AbortSignal.timeout(30_000),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.ok) throw new CameraVisionError(body.error || '摄像头画面分析失败', body)
  return body.text
}
```

- [ ] **Step 2: 在统一文本发送边界消费摄像头意图**

所有 ASR 模式都已经进入 `voice-core.js` 的 `sendRecognizedVoiceText()`，因此增加一个可注入回调：

```js
const handled = await onRecognizedText?.(lastTranscriptText)
if (handled) {
  resetTranscriptAccumulation()
  lastTranscriptText = ''
  transcript.textContent = ''
  return
}
getSendMessage?.({ channel: '语音识别', label: 'You · 语音对话', text: lastTranscriptText })
```

如果当前 voice core 不适合等待异步回调，则在 `app.js` 的 `getSendMessage` 统一包装层消费命令，保证 PTT、连续模式和唤醒模式都只走一处。不得分别改三套发送逻辑。

- [ ] **Step 3: 实现三个命令分支**

`open`：

```js
await window.bairuiMedia.openCamera()
replyToChatAndSpeech('摄像头已打开，你可以问我“你看到了什么”。')
```

`observe`：

```js
if (!window.bairuiMedia.getCameraState().isOpen) {
  replyToChatAndSpeech('摄像头尚未打开，请先说“打开摄像头”。')
  return
}
const frame = await window.bairuiMedia.captureCameraFrame()
setCameraAnalyzing(true)
const text = await analyzeCameraFrame(frame)
replyToChatAndSpeech(text)
setCameraAnalyzing(false)
```

`close`：

```js
await window.bairuiMedia.closeCamera()
replyToChatAndSpeech('摄像头已关闭。')
```

`replyToChatAndSpeech()` 必须复用现有聊天回复函数和 TTS 调用，不新增第二套播报逻辑。摄像头错误也要通过相同链路播报。

- [ ] **Step 4: 增加并发保护**

摄像头命令处理器使用单一互斥 Promise：

- 打开中再次打开：返回“摄像头正在打开”。
- 分析中再次观察：返回“上一张画面正在分析，请稍候”。
- 分析中关闭：先取消/忽略当前分析结果，再关闭视频流；HTTP 请求使用 AbortController。
- 2 秒内最多发起一次观察请求。

- [ ] **Step 5: 增加鼠标兜底**

现有 `camera-close-btn` 点击后调用同一个 `closeCamera()`。可以增加“分析当前画面”按钮，但它与语音观察调用同一函数，不复制业务逻辑。

- [ ] **Step 6: 运行前端 smoke 和已有语音回归测试**

```powershell
npm run smoke:brain-ui
npm run test:voice-continuous
```

预期：Brain UI smoke 和连续语音回归测试通过，普通聊天文本仍然照常发送，摄像头命令不进入普通 Agent 两次。

- [ ] **Step 7: 提交独立变更**

```powershell
git add src/ui/brain-ui/camera-vision.js src/ui/brain-ui/app.js src/ui/brain-ui/voice-core.js src/ui/brain-ui/app-shell.js src/ui/brain-ui/styles.css
git commit -m "feat: control camera vision from voice commands"
```

### Task 5：补齐 Electron 权限、平台配置和退出清理

**Files:**
- Modify: `E:/Bairui/electron/main.cjs`
- Modify: `E:/Bairui/package.json`
- Modify: `E:/Bairui/src/ui/brain-ui/app.js`
- Test: `E:/Bairui/scripts/smoke-camera.mjs`

- [ ] **Step 1: 检查 Electron media permission handler**

只允许主窗口对 `media` 权限请求进行摄像头授权；未知窗口或未知权限请求拒绝。不得为了摄像头而全局放行所有权限。

- [ ] **Step 2: 增加平台声明**

在 `package.json` 的 Electron Builder macOS `extendInfo` 中增加：

```json
"NSCameraUsageDescription": "Bairui uses the camera for user-requested scene analysis."
```

Windows 无需 manifest 字段，但文档和错误提示要明确说明：

```text
Windows 设置 → 隐私和安全 → 摄像头 → 开启“摄像头访问”和“允许桌面应用访问摄像头”。
```

- [ ] **Step 3: 增加退出与隐藏清理**

在 `app.js` 注册 `pagehide`、`beforeunload` 和 `visibilitychange`，调用 `closeCamera()`。Electron 主窗口销毁前也发送前端关闭事件；前端关闭逻辑必须幂等。

- [ ] **Step 4: 编写 fake camera smoke**

`smoke-camera.mjs` 使用 Electron/Chromium 参数：

```text
--use-fake-device-for-media-stream
--use-fake-ui-for-media-stream
```

验证：

1. 打开摄像头后 `video-feed.srcObject` 存在。
2. `captureCameraFrame()` 返回 JPEG Data URL。
3. 观察调用能收到 mock vision response。
4. 关闭后每个 track 的 `readyState` 为 `ended`。
5. 没有设备时 UI 显示明确中文错误。

- [ ] **Step 5: 运行 smoke**

```powershell
node E:/Bairui/scripts/smoke-camera.mjs
```

预期：fake camera 场景全部通过。

- [ ] **Step 6: 提交独立变更**

```powershell
git add electron/main.cjs package.json src/ui/brain-ui/app.js scripts/smoke-camera.mjs
git commit -m "feat: secure camera permissions and cleanup"
```

### Task 6：最终回归、隐私检查和手工验收

**Files:**
- Modify: `E:/Bairui/README.md` 或现有部署文档
- Modify: `E:/Bairui/.env.example`（如果项目已有该文件）

- [ ] **Step 1: 运行相关自动化测试**

```powershell
npm run test:camera-intent
node E:/Bairui/src/test-camera-controller.js
node E:/Bairui/src/test-camera-vision-route.js
npm run test:voice-continuous
npm run smoke:brain-ui
```

预期：所有命令退出码为 0；没有新增未处理异常。

- [ ] **Step 2: 检查敏感信息泄漏**

```powershell
Get-ChildItem src electron scripts -Recurse -File | Select-String -Pattern 'imageDataUrl|data:image|base64' | Select-Object Path,LineNumber,Line
```

预期：只有请求构造、校验和测试 fixture 出现这些字段；不得存在把图片完整内容写入 console、事件或持久化日志的代码。

- [ ] **Step 3: Windows 手工验收**

逐项验证：

1. 有摄像头且权限允许：说“打开摄像头”，预览打开。
2. 说“你看到了什么”：返回中文场景分析并通过现有 TTS 播放。
3. 说“关闭摄像头”：预览消失，摄像头指示灯熄灭。
4. 无摄像头：返回“未检测到可用摄像头”。
5. 关闭 Windows 摄像头权限：返回权限提示，而不是无响应。
6. 摄像头被其他应用占用：返回占用/无法打开提示。
7. 连续说两次观察：第二次被节流，不产生重复上游请求。
8. 普通聊天中提到“摄像头”：不自动打开摄像头。

- [ ] **Step 4: 更新使用说明**

文档必须写清楚：

- 需要在设置中配置一个支持视觉理解的 API capability slot。
- 摄像头只在用户明确打开时启用。
- 只有用户发起观察请求时才上传当前单帧给视觉模型。
- 原始视频不持续上传，也不默认保存。
- Windows 摄像头权限位置。
- 当前模型不支持视觉时的错误提示和解决方法。

- [ ] **Step 5: 最终检查 Git 工作区**

```powershell
git status --short
git diff --check
```

预期：没有本次改动引入的空白错误；保留项目原有未提交改动，不执行 `git reset --hard`、`git clean -fd` 或覆盖用户已有文件。

---

## 六、验收标准

功能完成必须同时满足：

- “打开摄像头/启动摄像头/打开相机”能打开现有视频面板中的电脑摄像头。
- 检测不到设备、权限拒绝、设备占用时都能返回明确错误。
- 摄像头打开期间 UI 有明显状态，且不自动上传连续视频。
- “你看到了什么/描述一下画面”只截取一帧并调用当前已配置的视觉能力。
- 视觉结果同时显示在聊天区并复用现有 TTS 播放。
- “关闭摄像头/关闭相机/停止摄像头”能停止所有 track 并释放设备。
- 普通聊天提到“摄像头”不会误触发。
- 无视觉模型时不出现未捕获异常，而是给出明确配置提示。
- 摄像头图片不写入日志、数据库或聊天媒体持久化目录。
- 现有 ASR、TTS、普通聊天、视频播放功能回归测试通过。

## 七、明确不在本次范围内

- 不做持续视频流上传。
- 不做后台自动观察或定时拍摄。
- 不新增独立视觉供应商或新的 API Key 配置页面。
- 不修改当前阿里云 ASR/TTS 逻辑。
- 不重写现有视频媒体模式。
- 不把摄像头原始图片默认保存到聊天历史。
