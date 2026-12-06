<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { api } from '../api'
import Icon from '../components/Icon.vue'
import ModelSetup from '../components/ModelSetup.vue'
import { speak, ttsSupported, zhVoices } from '../composables/speech'
import { meta, prefs } from '../prefs'

const voices = ref<SpeechSynthesisVoice[]>([])
const msg = ref('')
const refresh = () => (voices.value = zhVoices())
onMounted(() => {
  refresh()
  if (ttsSupported) speechSynthesis.addEventListener('voiceschanged', refresh)
  if (location.hash === '#model') document.getElementById('model')?.scrollIntoView({ behavior: 'smooth' })
})
onUnmounted(() => { if (ttsSupported) speechSynthesis.removeEventListener('voiceschanged', refresh) })

async function exportData() {
  const data = await api.exportMe()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = `费曼学习陪练-我的数据-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}
async function wipe() {
  if (!confirm('确定删除你在本机服务上的所有讲解记录和报告吗？删除后无法恢复。')) return
  const r = await api.deleteMe()
  msg.value = `已删除 ${r.deleted} 次讲解记录。`
}
</script>

<template>
  <main class="page settings">
    <p class="kicker">设置</p>
    <h1>按你的习惯调一调</h1>

    <section id="model" class="card">
      <h2><Icon name="cpu" :size="20" /> 接入 AI 模型</h2>
      <p class="muted">选一家模型平台，粘贴 API 密钥，点"保存并启用"。不接入时是演示模式：四个 AI 角色由简单规则模拟，只认识少数几个概念。</p>
      <ModelSetup />
      <p class="muted asr">提示词版本 {{ meta?.promptVersion }} · 语音识别：{{ meta?.asr === 'server' ? '服务端识别（带术语热词）' : '浏览器自带识别' }}</p>
    </section>

    <section class="card">
      <h2><Icon name="speaker" :size="20" /> 声音</h2>
      <label class="sw"><input v-model="prefs.sound" type="checkbox" /><span class="knob" /> 音效<small>星星点亮、贴贴纸、盖章</small></label>
      <label class="sw" :class="{ off: !ttsSupported }"><input v-model="prefs.tts" type="checkbox" :disabled="!ttsSupported" /><span class="knob" /> 语音模式下让学生把话读出来</label>
      <label class="sw"><input v-model="prefs.autoSend" type="checkbox" /><span class="knob" /> 语音识别完直接发送<small>不先检查文字</small></label>
      <div v-if="ttsSupported" class="row voice">
        <select v-model="prefs.ttsVoice" class="field sel" aria-label="学生的音色">
          <option value="">自动选择中文音色</option>
          <option v-for="v in voices" :key="v.name" :value="v.name">{{ v.name }}</option>
        </select>
        <label class="row rate">语速 <input v-model.number="prefs.ttsRate" type="range" min="0.7" max="1.4" step="0.05" /><span class="tnum">{{ Number(prefs.ttsRate).toFixed(2) }}×</span></label>
        <button class="btn btn-sm" @click="speak('老师好！你说的这一步，中间发生了什么呀？', 'layman', true)"><Icon name="play" :size="14" /> 试听</button>
      </div>
      <p v-else class="muted">当前浏览器不支持语音合成。</p>
    </section>

    <section class="card">
      <h2><Icon name="shield" :size="20" /> 数据与隐私</h2>
      <p class="muted">默认只保存文字，不保存录音。数据存在运行本服务的电脑上，不会上传到别处（除了发给你选的模型平台的对话内容）。</p>
      <div class="row">
        <button class="btn" @click="exportData"><Icon name="download" :size="16" /> 导出我的数据</button>
        <button class="btn btn-danger" @click="wipe"><Icon name="trash" :size="16" /> 删除我的所有记录</button>
      </div>
      <p v-if="msg" class="ok">{{ msg }}</p>
    </section>
  </main>
</template>

<style scoped>
.settings { max-width: 760px; display: grid; gap: 1.2rem; }
h1 { font-size: clamp(1.6rem, 3.4vw, 2.2rem); margin: 0.2rem 0 0.4rem; }
.card h2 { display: flex; align-items: center; gap: 0.45rem; font-size: 1.2rem; }
.sw { display: flex; gap: 0.6rem; align-items: center; margin: 0.55rem 0; font-weight: 600; cursor: pointer; user-select: none; }
.sw small { font-weight: 400; color: var(--ink-3); font-size: 0.82rem; }
.sw.off { opacity: 0.5; cursor: not-allowed; }
.sw input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.knob { position: relative; width: 36px; height: 20px; border-radius: 999px; background: var(--paper-3); border: 1.5px solid var(--ink-3); flex: none; transition: background 0.2s, border-color 0.2s; }
.knob::after { content: ""; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%; background: var(--card); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); transition: transform 0.25s var(--spring); }
.sw input:checked + .knob { background: var(--ink); border-color: var(--ink); }
.sw input:checked + .knob::after { transform: translateX(16px); background: var(--hl); }
.sw input:focus-visible + .knob { outline: 2.5px solid var(--blue); outline-offset: 2px; }
.voice { margin-top: 0.8rem; }
.sel { width: auto; min-width: 14em; }
.rate input { accent-color: var(--ink); }
.rate span { font-size: 0.82rem; color: var(--ink-2); width: 3em; }
.asr { font-size: 0.8rem; margin: 0.9rem 0 0; }
.ok { color: var(--green); font-weight: 600; }
</style>
