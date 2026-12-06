<script setup lang="ts">
import Icon from './Icon.vue'

defineProps<{ text: string }>()
defineEmits<{ close: [] }>()
</script>

<template>
  <div class="hint" role="status">
    <div class="slip">
      <p class="head"><Icon name="bulb" :size="16" :stroke="2.2" /> 提示 <small>只指方向，不给答案</small></p>
      <p class="hand txt">{{ text }}</p>
    </div>
    <button class="x" aria-label="收起提示" @click="$emit('close')"><Icon name="x" :size="16" /></button>
  </div>
</template>

<style scoped>
.hint { position: relative; margin: 0 1.2rem 0.6rem; }
.slip {
  position: relative; background: #fff8d6; border: 1px solid rgba(201, 138, 27, 0.35); border-radius: 3px 3px 14px 3px;
  box-shadow: var(--shadow-sm); padding: 0.55rem 2.4rem 0.6rem 1rem; rotate: -0.4deg;
}
.slip::before {
  content: ""; position: absolute; top: -9px; left: 1.2rem; width: 62px; height: 18px; rotate: -3deg;
  background: rgba(255, 216, 77, 0.6); mix-blend-mode: multiply;
}
.head { display: flex; align-items: center; gap: 0.35rem; margin: 0; font-weight: 700; font-size: 0.82rem; color: var(--amber); }
.head small { font-weight: 500; color: var(--ink-3); margin-left: 0.3rem; }
.txt { margin: 0.15rem 0 0; font-size: 1.15rem; line-height: 1.55; }
.x {
  position: absolute; top: 6px; right: 6px; width: 1.8rem; height: 1.8rem; display: grid; place-items: center; border: none; background: none;
  border-radius: 6px; cursor: pointer; color: var(--ink-2);
}
.x:hover { background: rgba(35, 38, 58, 0.07); color: var(--ink); }
</style>
