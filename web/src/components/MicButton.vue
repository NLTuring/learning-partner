<script setup lang="ts">
import type { VoiceState } from '../composables/voiceInput'
import Icon from './Icon.vue'

defineProps<{ state: VoiceState; level: number; disabled?: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <div class="wrap">
    <button class="mic" :class="state" :disabled="disabled || state === 'busy'" :style="{ '--lv': String(level) }"
      :aria-label="state === 'recording' ? '说完了' : '开始说话'" @click="$emit('toggle')">
      <span class="ring r1" /><span class="ring r2" />
      <span v-if="state === 'recording'" class="bars" aria-hidden="true"><i v-for="n in 5" :key="n" :style="{ '--i': n }" /></span>
      <Icon v-else :name="state === 'busy' ? 'refresh' : 'mic'" :size="34" :stroke="2" />
    </button>
    <span class="cap">
      <template v-if="state === 'recording'">说完了？再点一下</template>
      <template v-else-if="state === 'busy'">识别中…</template>
      <template v-else>点一下开始说 · <kbd>空格</kbd></template>
    </span>
  </div>
</template>

<style scoped>
.wrap { display: flex; flex-direction: column; align-items: center; gap: 0.45rem; }
.mic {
  position: relative; width: 84px; height: 84px; border-radius: 50%; border: 2px solid var(--ink); background: var(--card); color: var(--ink);
  box-shadow: var(--press); cursor: pointer; display: grid; place-items: center; transition: transform 0.15s var(--ease), background 0.25s, color 0.25s, box-shadow 0.15s;
}
.mic:hover:not(:disabled) { transform: translate(-1px, -1px); box-shadow: 4px 4px 0 var(--hl); }
.mic:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: none; }
.mic:disabled { opacity: 0.45; cursor: not-allowed; }
.mic.recording { background: var(--red); border-color: var(--red); color: #fff; box-shadow: 0 0 0 0 transparent; }
.mic.busy .ico { animation: spin 1s linear infinite; }
.bars { display: flex; align-items: center; gap: 4px; height: 34px; }
.bars i {
  width: 4px; border-radius: 2px; background: #fff;
  height: calc(8px + var(--lv) * 26px * (1 - (var(--i) - 3) * (var(--i) - 3) * 0.18)); transition: height 0.08s; min-height: 6px;
}
.ring { position: absolute; inset: -5px; border-radius: 50%; border: 2px solid var(--red); opacity: 0; pointer-events: none; }
.recording .r1 { opacity: 0.55; transform: scale(calc(1 + var(--lv) * 0.55)); transition: transform 0.08s; }
.recording .r2 { animation: ripple 1.5s ease-out infinite; }
.cap { font-size: 0.82rem; font-weight: 600; color: var(--ink-2); }
@keyframes ripple { from { transform: scale(1); opacity: 0.6; } to { transform: scale(1.75); opacity: 0; } }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
