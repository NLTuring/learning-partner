<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import type { Mode, Stage, TurnKind } from '@shared/types'
import { useVoiceInput } from '../composables/voiceInput'
import { meta, prefs } from '../prefs'
import Icon from './Icon.vue'
import MicButton from './MicButton.vue'

const props = defineProps<{ stage: Stage; mode: Mode; busy: boolean; sessionId: string; restore: { text: string; at: number } | null; name: string }>()
const emit = defineEmits<{ send: [text: string, kind: TurnKind]; hint: []; finish: []; focus: [on: boolean]; level: [v: number] }>()
const text = ref('')
const box = ref<HTMLTextAreaElement | null>(null)
const typing = ref(props.mode === 'text')
const { state, level, interim, error, start, stop } = useVoiceInput(() => meta.value?.asr ?? 'browser', () => props.sessionId)
const PH: Partial<Record<Stage, () => string>> = {
  summary: () => '先用一两句话说说它是什么……',
  explain: () => '从头讲讲吧，可以分几次发。讲完点"我讲完了"',
  probe: () => `回答${props.name}的问题……`,
  teach_back: () => `${props.name}复述得对吗？哪里不对就纠正它`,
}

watch(() => props.restore?.at, () => {
  if (props.restore) text.value = props.restore.text
})
watch(level, (v) => emit('level', v))
watch(state, (s) => emit('focus', s === 'recording'))
watch(() => props.busy, (b, was) => {
  if (was && !b && typing.value && document.activeElement === document.body) box.value?.focus({ preventScroll: true })
})

function send(kind: TurnKind = 'normal', override?: string) {
  const t = (override ?? text.value).trim()
  if (props.busy || (!t && kind === 'normal')) return
  emit('send', t, kind)
  if (override == null) text.value = ''
}
async function toggleMic() {
  if (state.value !== 'recording') return start()
  const t = await stop()
  if (!t) return
  if (prefs.autoSend && !text.value.trim()) return send('normal', t)
  text.value = text.value ? `${text.value} ${t}` : t
  typing.value = true
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    send()
  }
}
function onSpace(e: KeyboardEvent) {
  if (props.mode !== 'voice' || e.code !== 'Space' || e.repeat) return
  if ((e.target as HTMLElement).closest('input, textarea, button, select, [contenteditable]')) return
  e.preventDefault()
  void toggleMic()
}
onMounted(() => window.addEventListener('keydown', onSpace))
onUnmounted(() => window.removeEventListener('keydown', onSpace))
</script>

<template>
  <div class="composer" :class="{ busy }">
    <div class="quick">
      <button v-if="stage === 'explain'" class="q primary" :disabled="busy" @click="send('done_explaining')">
        <Icon name="chat-done" :size="16" /> 我讲完了，你问吧
      </button>
      <button v-if="stage === 'explain' || stage === 'probe'" class="q" :disabled="busy" @click="emit('hint')">
        <Icon name="bulb" :size="16" /> 我卡住了
      </button>
      <button v-if="stage === 'probe'" class="q" :disabled="busy" @click="send('dont_know')">
        <Icon name="help" :size="16" /> 这个我不知道
      </button>
      <button v-if="stage === 'teach_back'" class="q primary" :disabled="busy" @click="send('normal', '对，你理解得没错！')">
        <Icon name="check" :size="16" /> 说得对
      </button>
      <button v-if="stage !== 'summary'" class="q end" :disabled="busy" @click="emit('finish')">
        <Icon name="flag" :size="16" /> 结束讲解
      </button>
    </div>
    <div v-if="mode === 'voice'" class="voice">
      <Transition name="cap" mode="out-in">
        <p v-if="interim" key="i" class="caption">{{ interim }}</p>
        <p v-else-if="error" key="e" class="caption err">{{ error }}</p>
      </Transition>
      <MicButton :state="state" :level="level" :disabled="busy" @toggle="toggleMic" />
      <button class="btn btn-ghost btn-sm" @click="typing = !typing"><Icon name="keyboard" :size="16" /> {{ typing ? '收起键盘' : '改用打字' }}</button>
    </div>
    <form v-if="mode === 'text' || typing" class="box" @submit.prevent="send()">
      <textarea ref="box" v-model="text" rows="1" maxlength="2000" :placeholder="PH[stage]?.() ?? ''" aria-label="你要说的话"
        @keydown="onKey" @focus="emit('focus', true)" @blur="emit('focus', false)" />
      <div class="bar">
        <small class="keys"><kbd>Enter</kbd> 发送 · <kbd>Shift</kbd>+<kbd>Enter</kbd> 换行</small>
        <small v-if="text.length > 1500" class="cnt tnum">{{ text.length }}/2000</small>
        <button class="send" :class="{ ready: !!text.trim(), pulse: mode === 'voice' && !!text.trim() }" :disabled="busy || !text.trim()" aria-label="发送">
          <Icon name="arrow-r" :size="18" :stroke="2.4" />
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.composer { border-top: var(--hair); background: var(--paper); padding: 0.6rem 1.2rem 0.85rem; }
.quick { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.55rem; }
.q {
  display: inline-flex; align-items: center; gap: 0.35em; padding: 0.3em 0.8em; border-radius: 8px; border: 1px solid var(--line);
  background: var(--card); font-size: 0.86rem; font-weight: 600; color: var(--ink-2); cursor: pointer;
  transition: border-color 0.15s, color 0.15s, transform 0.15s var(--ease), background 0.15s;
}
.q:hover:not(:disabled) { border-color: var(--ink); color: var(--ink); transform: translateY(-1px); }
.q:active:not(:disabled) { transform: translateY(1px); }
.q.primary { border-color: var(--ink); color: var(--ink); }
.q.end { margin-left: auto; }
.q:disabled { opacity: 0.4; cursor: not-allowed; }
.voice { display: flex; flex-direction: column; align-items: center; gap: 0.35rem; margin-bottom: 0.4rem; }
.caption { margin: 0; padding: 0.4em 0.9em; background: var(--card); border: 1px dashed var(--ink-3); border-radius: 10px; max-width: 100%; font-family: var(--hand); font-size: 1.05rem; }
.caption.err { color: var(--red); border-color: var(--red); font-family: var(--font); font-size: 0.9rem; }
.cap-enter-active, .cap-leave-active { transition: opacity 0.2s; }
.cap-enter-from, .cap-leave-to { opacity: 0; }
.box {
  background: var(--card); border: 1.5px solid var(--ink-3); border-radius: 14px; padding: 0.55rem 0.6rem 0.45rem 0.95rem;
  transition: border-color 0.15s, box-shadow 0.2s;
}
.box:focus-within { border-color: var(--ink); box-shadow: 0 0 0 4px rgba(255, 216, 77, 0.45); }
.box textarea {
  display: block; width: 100%; border: none; outline: none; background: transparent; resize: none; padding: 0.15rem 0;
  min-height: 1.7em; max-height: 11em; field-sizing: content; line-height: 1.65;
}
.bar { display: flex; align-items: center; gap: 0.6rem; }
.keys { color: var(--ink-3); font-size: 0.72rem; }
.cnt { color: var(--amber); font-size: 0.75rem; }
.send {
  margin-left: auto; width: 2.3rem; height: 2.3rem; border-radius: 10px; border: none; display: grid; place-items: center; cursor: pointer;
  background: var(--paper-3); color: var(--ink-3); transition: background 0.2s, color 0.2s, transform 0.2s var(--spring);
}
.send.ready { background: var(--ink); color: var(--hl); }
.send.ready:hover { transform: translateX(2px); }
.send:active { transform: scale(0.92); }
.send:disabled { cursor: not-allowed; }
.busy .send.ready { background: var(--ink-3); }
.pulse { animation: pulse 1.1s ease-in-out infinite; }
@keyframes pulse { 50% { transform: scale(1.08); } }
@media (max-width: 760px) {
  .composer { padding: 0.5rem 0.7rem 0.7rem; }
  .keys { display: none; }
}
</style>
