from pathlib import Path
p=Path(r'E:\Bairui\src\voice\tts-providers.js')
b=p.read_bytes(); bom=b.startswith(b'\xef\xbb\xbf'); s=b.decode('utf-8-sig'); nl='\r\n' if '\r\n' in s else '\n'
def rep(a,b):
 global s
 assert a in s, a[:100]
 s=s.replace(a,b,1)
rep("export const TTS_PROVIDERS = ["+nl+"  { id: 'doubao'", "export const TTS_PROVIDERS = ["+nl+"  { id: 'aliyun',      label: '\u963f\u91cc\u4e91\u767e\u70bc',       streaming: false },"+nl+"  { id: 'doubao'")
rep("export const TTS_VOICES = {"+nl+"  doubao:", "export const TTS_VOICES = {"+nl+"  aliyun: ["+nl+"    { id: 'longanyang', label: '\u9f99\u5b89\u6d0b\uff08\u4e2d\u6587\u7537\u58f0\uff09' },"+nl+"  ],"+nl+"  doubao:")
rep("export const TTS_PROVIDER_REQUIREMENTS = {"+nl+"  doubao:", "export const TTS_PROVIDER_REQUIREMENTS = {"+nl+"  aliyun: {"+nl+"    label: '\u963f\u91cc\u4e91\u767e\u70bc',"+nl+"    groups: [{ keys: ['aliyunKey'], label: 'API Key' }],"+nl+"    guide: '\u8bf7\u5148\u5728\u300c\u8bed\u97f3\u8bbe\u7f6e \u2192 \u8bed\u97f3\u8bc6\u522b\u300d\u4e2d\u586b\u5199\u963f\u91cc\u4e91\u767e\u70bc/DashScope API Key\uff0cTTS \u4f1a\u76f4\u63a5\u590d\u7528\u8be5\u5bc6\u94a5\u3002',"+nl+"  },"+nl+"  doubao:")
marker='// \u2500\u2500 \u8c46\u5305 TTS\uff08\u8c46\u5305\u8bed\u97f3\u5e73\u53f0 V3 HTTP Chunked\uff0c\u8bed\u97f3\u5408\u6210 2.0\uff09'
i=s.index(marker)
fn="""// \u2500\u2500 \u963f\u91cc\u4e91\u767e\u70bc CosyVoice TTS \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
// \u590d\u7528\u8bed\u97f3\u8bc6\u522b\u4e2d\u4fdd\u5b58\u7684 DashScope API Key\uff1bHTTP API \u8fd4\u56de\u4e34\u65f6\u97f3\u9891 URL\uff0c
// \u540e\u7aef\u7ee7\u7eed\u62c9\u53d6 MP3 \u5e76\u8f6c\u6210\u7edf\u4e00\u7684 Node.js Readable\uff0c\u524d\u7aef\u65e0\u9700\u63a5\u89e6\u5bc6\u94a5\u6216\u4e34\u65f6\u5730\u5740\u3002
async function streamAliyun({ text, voiceId = 'longanyang', apiKey }) {
  if (!apiKey) throw new Error('\u963f\u91cc\u4e91\u767e\u70bc TTS\uff1a\u7f3a\u5c11 API Key\uff0c\u8bf7\u5148\u5728\u8bed\u97f3\u8bc6\u522b\u8bbe\u7f6e\u4e2d\u586b\u5199\u963f\u91cc\u4e91\u767e\u70bc Key')
  const resp = await fetch('https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'cosyvoice-v3-flash',
      input: {
        text,
        voice: voiceId || 'longanyang',
        format: 'mp3',
        sample_rate: 24000,
      },
    }),
  })
  const payloadText = await resp.text()
  let payload = null
  try { payload = JSON.parse(payloadText) } catch {}
  if (!resp.ok) {
    const detail = payload?.message || payload?.code || payloadText || `HTTP ${resp.status}`
    throw new Error(`\u963f\u91cc\u4e91\u767e\u70bc TTS \u5931\u8d25 (${resp.status})\uff1a${String(detail).slice(0, 300)}`)
  }
  const audioData = payload?.output?.audio?.data
  if (audioData) return Readable.from([Buffer.from(audioData, 'base64')])
  const audioUrl = payload?.output?.audio?.url
  if (!audioUrl) throw new Error('\u963f\u91cc\u4e91\u767e\u70bc TTS\uff1a\u54cd\u5e94\u4e2d\u6ca1\u6709\u97f3\u9891\u5730\u5740')
  const audioResp = await fetch(audioUrl)
  if (!audioResp.ok || !audioResp.body) {
    throw new Error(`\u963f\u91cc\u4e91\u767e\u70bc TTS\uff1a\u4e0b\u8f7d\u5408\u6210\u97f3\u9891\u5931\u8d25 (${audioResp.status})`)
  }
  return webStreamToNode(audioResp.body)
}

""".replace('\n',nl)
s=s[:i]+fn+s[i:]
rep("  switch (provider) {"+nl+"    case 'doubao':", "  switch (provider) {"+nl+"    case 'aliyun':"+nl+"      return streamAliyun({ text, voiceId, apiKey: keys.aliyunKey })"+nl+"    case 'doubao':")
out=s.encode('utf-8'); p.write_bytes((b'\xef\xbb\xbf' if bom else b'')+out)
