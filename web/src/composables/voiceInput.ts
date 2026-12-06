import { onUnmounted, ref } from 'vue'
import { api } from '../api'

/* eslint-disable @typescript-eslint/no-explicit-any */
const SR = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : undefined
export const browserAsrSupported = () => !!SR

export type VoiceState = 'idle' | 'recording' | 'busy'

/**
 * 按一下开始说、再按一下说完。
 * engine = 'server'：录成 16kHz WAV 发给服务端识别（可带热词，国内可用）；
 * engine = 'browser'：用浏览器自带识别（有实时字幕，Chrome 依赖境外服务，Edge 一般可用）。
 */
export function useVoiceInput(engine: () => 'server' | 'browser', sessionId: () => string) {
  const state = ref<VoiceState>('idle')
  const level = ref(0)
  const interim = ref('')
  const error = ref('')
  let stream: MediaStream | null = null
  let ac: AudioContext | null = null
  let raf = 0
  let chunks: Float32Array[] = []
  let proc: ScriptProcessorNode | null = null
  let rec: any = null
  let finalText = ''

  async function openMic() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    ac = new AudioContext()
    const src = ac.createMediaStreamSource(stream)
    const an = ac.createAnalyser()
    an.fftSize = 512
    src.connect(an)
    const buf = new Uint8Array(an.fftSize)
    const loop = () => {
      an.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += ((v - 128) / 128) ** 2
      level.value = Math.min(1, Math.sqrt(sum / buf.length) * 4)
      raf = requestAnimationFrame(loop)
    }
    loop()
    return src
  }

  async function start() {
    if (state.value !== 'idle') return
    error.value = ''
    interim.value = ''
    finalText = ''
    try {
      const src = await openMic()
      if (engine() === 'server') {
        chunks = []
        proc = ac!.createScriptProcessor(4096, 1, 1)
        proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
        src.connect(proc)
        proc.connect(ac!.destination)
      } else {
        const r = new SR()
        r.lang = 'zh-CN'
        r.continuous = true
        r.interimResults = true
        r.onresult = (e: any) => {
          let tmp = ''
          for (let i = e.resultIndex; i < e.results.length; i++) {
            if (e.results[i].isFinal) finalText += e.results[i][0].transcript
            else tmp += e.results[i][0].transcript
          }
          interim.value = finalText + tmp
        }
        r.onerror = (e: any) => {
          if (e.error === 'not-allowed') error.value = '没有麦克风权限'
          else if (e.error === 'network') error.value = '浏览器的语音识别连不上网络。可以换 Edge，或改用打字。'
        }
        r.onend = () => { if (rec === r) r.start() }
        rec = r
        r.start()
      }
      state.value = 'recording'
    } catch {
      error.value = '打不开麦克风，请检查权限。'
      cleanup()
    }
  }

  /** 结束录音并返回识别出的文字（可能为空）。 */
  async function stop(): Promise<string> {
    if (state.value !== 'recording') return ''
    state.value = 'busy'
    try {
      if (engine() === 'server') {
        const wav = encodeWav(chunks, ac!.sampleRate)
        cleanup()
        return (await api.transcribe(wav, sessionId())).text
      }
      const r = rec
      rec = null
      const ended = new Promise<void>((res) => { r.addEventListener('end', () => res(), { once: true }); setTimeout(res, 1500) })
      r.stop()
      await ended
      cleanup()
      return (finalText || interim.value).trim()
    } catch (e) {
      error.value = (e as Error).message || '语音识别失败'
      cleanup()
      return ''
    } finally {
      state.value = 'idle'
      interim.value = ''
    }
  }

  function cleanup() {
    cancelAnimationFrame(raf)
    proc?.disconnect()
    proc = null
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    void ac?.close()
    ac = null
    level.value = 0
  }

  onUnmounted(() => {
    if (rec) {
      const r = rec
      rec = null
      r.abort?.()
    }
    cleanup()
  })
  return { state, level, interim, error, start, stop }
}

function encodeWav(chunks: Float32Array[], rate: number, target = 16000): Blob {
  const total = chunks.reduce((a, c) => a + c.length, 0)
  const all = new Float32Array(total)
  let o = 0
  for (const c of chunks) {
    all.set(c, o)
    o += c.length
  }
  const ratio = rate / target
  const n = Math.floor(total / ratio)
  const view = new DataView(new ArrayBuffer(44 + n * 2))
  const w = (off: number, s: string) => [...s].forEach((ch, i) => view.setUint8(off + i, ch.charCodeAt(0)))
  w(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, target, true); view.setUint32(28, target * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  w(36, 'data'); view.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, all[Math.floor(i * ratio)]))
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([view], { type: 'audio/wav' })
}
