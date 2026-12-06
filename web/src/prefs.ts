import { reactive, ref, watch } from 'vue'
import type { Meta } from '@shared/types'
import { api } from './api'

const KEY = 'feynman.prefs'

export interface Prefs { sound: boolean; tts: boolean; ttsVoice: string; ttsRate: number; autoSend: boolean }
const defaults: Prefs = { sound: true, tts: true, ttsVoice: '', ttsRate: 1, autoSend: false }

function load(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...defaults }
  }
}

export const prefs = reactive<Prefs>(load())
watch(prefs, (p) => localStorage.setItem(KEY, JSON.stringify(p)), { deep: true })

/** 服务端的运行模式（演示 / 真实模型、语音识别走哪条路），启动时取一次。 */
export const meta = ref<Meta | null>(null)
export const loadMeta = () => api.meta().then((m) => (meta.value = m)).catch(() => null)
