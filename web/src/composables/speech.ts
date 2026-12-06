import { ref } from 'vue'
import { PERSONAS, type Persona } from '@shared/types'
import { prefs } from '../prefs'

/**
 * 学生的声音：先用浏览器自带的语音合成，免费、可离线（Windows 自带晓晓、慧慧等中文音色）。
 * 设计文档里的方案是云端流式合成，接入后替换这里即可。
 */
export const speaking = ref(false)
export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

const PREFERRED = [/Xiaoxiao/i, /Xiaoyi/i, /Huihui/i, /Yaoyao/i, /Ting-?Ting/i, /zh-CN/i]

export function zhVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported) return []
  return speechSynthesis.getVoices().filter((v) => /^zh(-|_)?(CN|Hans)?/i.test(v.lang) || /Chinese|中文|普通话/.test(v.name))
}

function pickVoice(): SpeechSynthesisVoice | null {
  const vs = zhVoices()
  if (prefs.ttsVoice) {
    const v = vs.find((x) => x.name === prefs.ttsVoice)
    if (v) return v
  }
  for (const re of PREFERRED) {
    const v = vs.find((x) => re.test(x.name) || re.test(x.lang))
    if (v) return v
  }
  return vs[0] ?? null
}

if (ttsSupported) speechSynthesis.getVoices()

let session = 0

/** 按句子切开逐句读，绕开部分浏览器长句读到一半就停的问题。返回读完（或被打断）时结束的 Promise。 */
export function speak(text: string, persona: Persona, force = false): Promise<void> {
  if (!ttsSupported || (!prefs.tts && !force) || !text.trim()) return Promise.resolve()
  stopSpeech()
  const my = ++session
  const voice = pickVoice()
  const p = PERSONAS[persona]
  const parts = text.replace(/[「」"“”]/g, '').split(/(?<=[。！？!?；;…])/).map((s) => s.trim()).filter(Boolean)
  return new Promise((resolve) => {
    let i = 0
    const next = () => {
      if (my !== session || i >= parts.length) {
        if (my === session) speaking.value = false
        return resolve()
      }
      const u = new SpeechSynthesisUtterance(parts[i++])
      u.lang = 'zh-CN'
      if (voice) u.voice = voice
      u.pitch = p.ttsPitch
      u.rate = p.ttsRate * prefs.ttsRate
      u.onend = next
      u.onerror = next
      speechSynthesis.speak(u)
    }
    speaking.value = true
    next()
  })
}

export function stopSpeech() {
  if (!ttsSupported) return
  session++
  speechSynthesis.cancel()
  speaking.value = false
}
