<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

defineProps<{ concept: string }>()
const emit = defineEmits<{ pick: [n: number]; close: [] }>()
const OPTS = [
  { n: 1, text: '完全讲不出' },
  { n: 2, text: '只能讲一点' },
  { n: 3, text: '大概能讲' },
  { n: 4, text: '基本能讲清' },
  { n: 5, text: '闭着眼都能讲' },
]
const hover = ref(0)
const dlg = ref<HTMLElement | null>(null)
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') return emit('close')
  const n = Number(e.key)
  if (n >= 1 && n <= 5 && !(e.target as HTMLElement).closest('input, textarea')) emit('pick', n)
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  dlg.value?.focus({ preventScroll: true })
})
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div ref="dlg" class="card dialog" role="dialog" aria-modal="true" aria-labelledby="sr-title" tabindex="-1">
      <p class="kicker">讲之前</p>
      <h2 id="sr-title">你觉得自己能把「{{ concept }}」讲清楚吗？</h2>
      <p class="muted">凭直觉选。讲完会和实测结果对比，看看有没有"以为懂了"。</p>
      <div class="scale" @mouseleave="hover = 0">
        <button v-for="(o, i) in OPTS" :key="o.n" class="opt" :class="{ lit: hover >= o.n }" :style="{ '--h': `${28 + i * 16}px`, animationDelay: `${i * 50}ms` }"
          @mouseenter="hover = o.n" @focus="hover = o.n" @click="emit('pick', o.n)">
          <span class="bar" />
          <b class="tnum">{{ o.n }}</b>
          <small>{{ o.text }}</small>
        </button>
      </div>
      <p class="keys muted">按 <kbd>1</kbd>–<kbd>5</kbd> 直接选，<kbd>Esc</kbd> 取消</p>
      <button class="btn btn-ghost btn-sm" @click="emit('close')">再想想</button>
    </div>
  </div>
</template>

<style scoped>
.dialog { max-width: 580px; width: 100%; text-align: center; animation: pop-in 0.35s var(--spring); padding: 1.6rem 1.6rem 1.1rem; outline: none; }
.dialog h2 { font-size: 1.35rem; margin: 0.15rem 0 0.3rem; }
.dialog > .muted { margin: 0; }
.scale { display: grid; grid-template-columns: repeat(5, 1fr); gap: 0.5rem; margin: 1.4rem 0 0.7rem; align-items: end; }
.opt {
  display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 0.15rem; padding: 0.5rem 0.2rem 0.6rem; cursor: pointer;
  background: none; border: 1.5px solid transparent; border-radius: 10px; animation: rise 0.35s var(--ease) backwards; transition: border-color 0.15s, background 0.15s;
}
.opt:hover, .opt:focus-visible { border-color: var(--ink); background: var(--card); outline: none; }
.bar {
  width: 60%; height: var(--h); border-radius: 4px 4px 2px 2px; background: var(--paper-3); border: 1.5px solid rgba(35, 38, 58, 0.18);
  transition: background 0.2s, border-color 0.2s, transform 0.25s var(--spring); transform-origin: bottom;
}
.opt.lit .bar { border-color: var(--ink); }
.opt.lit .bar { background: var(--hl); }
.opt:hover .bar, .opt:focus-visible .bar { background: var(--ink); transform: scaleY(1.06); }
.opt b { font-family: var(--serif); font-size: 1.3rem; line-height: 1.3; margin-top: 0.3rem; }
.opt small { color: var(--ink-2); font-size: 0.76rem; line-height: 1.3; }
.keys { font-size: 0.78rem; margin: 0 0 0.3rem; }
@media (max-width: 520px) { .opt small { font-size: 0.68rem; } }
</style>
