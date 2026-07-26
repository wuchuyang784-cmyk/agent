from pathlib import Path
p=Path(r'E:\Bairui\src\config.js')
b=p.read_bytes(); bom=b.startswith(b'\xef\xbb\xbf'); s=b.decode('utf-8-sig'); nl='\r\n' if '\r\n' in s else '\n'
def rep(a,b):
 global s
 assert a in s, a[:80]
 s=s.replace(a,b,1)
rep('const TTS_CONFIG_KEYS = ['+nl, "const DEFAULT_TTS_VOICES = {"+nl+"  aliyun: 'longanyang',"+nl+"  doubao: 'zh_female_xiaohe_uranus_bigtts',"+nl+"  minimax: 'male-qn-qingse',"+nl+"  openai: 'nova',"+nl+"  elevenlabs: 'pNInz6obpgDQGcFmaJgB',"+nl+"  volcano: 'BV001_streaming',"+nl+"}"+nl+nl+"function getDefaultTTSVoice(provider) {"+nl+"  return DEFAULT_TTS_VOICES[provider] || DEFAULT_TTS_VOICES.aliyun"+nl+"}"+nl+nl+'const TTS_CONFIG_KEYS = ['+nl)
a="""export function getTTSConfig() {
  let stored = {}
  try { stored = JSON.parse(fs.readFileSync(paths.configFile, 'utf-8'))?.tts || {} } catch {}
  return {
    ttsProvider:     stored.ttsProvider  || 'doubao',
    ttsVoiceId:      stored.ttsVoiceId   || 'zh_female_xiaohe_uranus_bigtts',
""".replace('\n',nl)
bb="""export function getTTSConfig() {
  let stored = {}
  try { stored = JSON.parse(fs.readFileSync(paths.configFile, 'utf-8'))?.tts || {} } catch {}
  const ttsProvider = stored.ttsProvider || 'aliyun'
  const aliyunVoice = readVoiceProviderConfig('aliyun')
  return {
    ttsProvider,
    ttsVoiceId:      stored.ttsVoiceId   || getDefaultTTSVoice(ttsProvider),
    aliyunApiKey:    { configured: isValidAliyunAsrKey(aliyunVoice.aliyunApiKey) },
""".replace('\n',nl)
rep(a,bb)
a="""export function getTTSCredentials() {
  let stored = {}
  try { stored = JSON.parse(fs.readFileSync(paths.configFile, 'utf-8'))?.tts || {} } catch {}
  return {
    provider:       stored.ttsProvider  || 'doubao',
    voiceId:        stored.ttsVoiceId   || 'zh_female_xiaohe_uranus_bigtts',
""".replace('\n',nl)
bb="""export function getTTSCredentials() {
  let stored = {}
  try { stored = JSON.parse(fs.readFileSync(paths.configFile, 'utf-8'))?.tts || {} } catch {}
  const provider = stored.ttsProvider || 'aliyun'
  const aliyunVoice = readVoiceProviderConfig('aliyun')
  return {
    provider,
    voiceId:        stored.ttsVoiceId   || getDefaultTTSVoice(provider),
    aliyunKey:      aliyunVoice.aliyunApiKey || process.env.DASHSCOPE_API_KEY || '',
""".replace('\n',nl)
rep(a,bb)
out=s.encode('utf-8'); p.write_bytes((b'\xef\xbb\xbf' if bom else b'')+out)
