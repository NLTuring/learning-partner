<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { PERSONAS, type Persona } from '@shared/types'
import type { Phase } from '../composables/useSession'
import Icon from './Icon.vue'
import Xiaowen from './Xiaowen.vue'

const props = defineProps<{ phase: Phase; persona: Persona; concept: string; split: string[]; error: string }>()
defineEmits<{ retry: []; force: []; pick: [c: string] }>()
const LINES: Partial<Record<Phase, (name: string) => string[]>> = {
  preparing: (name) => ['梳理这个概念的知识要点', '标出常见的误解', '准备几道追问', `把参考答案收起来，不让${name}看到`],
  grading: () => ['对照知识要点，逐句核对你的原话', '找出跳过的步骤', '数一数星图亮了几颗', '写评语，盖章'],
}
const idx = ref(0)
const sec = ref(0)
let timer = 0
let tick = 0
onMounted(() => {
  timer = window.setInterval(() => idx.value++, 2200)
  tick = window.setInterval(() => sec.value++, 1000)
})
onUnmounted(() => {
  clearInterval(timer)
  clearInterval(tick)
})
const lines = computed(() => LINES[props.phase === 'loading' ? 'preparing' : props.phase]?.(PERSONAS[props.persona].name) ?? [])
const step = computed(() => Math.min(idx.value, lines.value.length - 1))
</script>

<template>
  <div class="overlay">
    <div class="card box" role="status" aria-live="polite">
      <template v-if="phase === 'loading' || phase === 'preparing' || phase === 'grading'">
        <div class="stage">
          <Xiaowen :persona="persona" :mood="phase === 'grading' ? 'reciting' : 'thinking'" :size="128" />
          <svg class="paper" viewBox="0 0 120 150" aria-hidden="true">
            <rect x="4" y="4" width="112" height="142" rx="4" />
            <path class="ln" d="M18 34h84M18 56h84M18 78h84M18 100h84M18 122h54" />
            <template v-if="phase === 'grading'">
              <path class="pen t1" d="M84 26l6 7 12-14" />
              <path class="pen t2" d="M84 70l6 7 12-14" />
              <path class="pen c1" d="M86 92l14 14M100 92l-14 14" />
            </template>
            <path v-else class="pen w1" d="M18 34c10-4 20 4 30 0s20-4 30 0" />
          </svg>
        </div>
        <p class="kicker">{{ phase === 'grading' ? '评审老师在批改' : '备课老师在准备' }}</p>
        <h2>「{{ concept }}」</h2>
        <ol class="todo">
          <li v-for="(l, i) in lines" :key="l" :class="{ done: i < step, now: i === step }">
            <i><Icon v-if="i < step" name="check" :size="11" :stroke="3" /></i>{{ l }}
          </li>
        </ol>
        <p class="muted small tnum">已经 {{ sec }} 秒{{ sec > 25 ? '，模型有点慢，再等等' : '' }}</p>
      </template>
      <template v-else-if="phase === 'split'">
        <Xiaowen :persona="persona" mood="confused" :size="128" />
        <h2>「{{ concept }}」有点大</h2>
        <p class="muted">一次讲不完，{{ PERSONAS[persona].name }}会听晕的。挑其中一小块讲？</p>
        <div class="picks">
          <button v-for="c in split" :key="c" class="pick" @click="$emit('pick', c)">{{ c }} <Icon name="arrow-r" :size="15" /></button>
        </div>
        <button class="btn btn-ghost btn-sm" @click="$emit('force')">不拆了，就讲整个「{{ concept }}」</button>
      </template>
      <template v-else-if="phase === 'failed' || phase === 'missing'">
        <Xiaowen :persona="persona" mood="confused" :size="128" />
        <h2>{{ phase === 'missing' ? '找不到这次讲解' : '备课没成功' }}</h2>
        <p class="muted">{{ error }}</p>
        <div class="row center">
          <button v-if="phase === 'failed'" class="btn btn-primary" @click="$emit('retry')"><Icon name="refresh" :size="16" /> 再试一次</button>
          <RouterLink to="/" class="btn">回首页</RouterLink>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.box { width: min(460px, 100%); text-align: center; display: flex; flex-direction: column; align-items: center; gap: 0.25rem; animation: pop-in 0.35s var(--spring); padding: 1.6rem 1.6rem 1.3rem; }
.box h2 { margin: 0.1rem 0 0.4rem; font-size: 1.5rem; }
.stage { display: flex; align-items: flex-end; gap: 0.6rem; margin-bottom: 0.6rem; }
.paper { width: 84px; rotate: 4deg; }
.paper rect { fill: #fff; stroke: var(--ink); stroke-width: 2.5; }
.ln { stroke: rgba(60, 111, 180, 0.18); stroke-width: 2.5; }
.pen { fill: none; stroke: var(--red); stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 80; stroke-dashoffset: 80; animation: pen 2.6s ease-in-out infinite; }
.w1 { stroke: var(--ink); stroke-width: 3; animation-duration: 1.8s; }
.t2 { animation-delay: 0.6s; }
.c1 { animation-delay: 1.2s; }
.todo { list-style: none; margin: 0.2rem 0 0.4rem; padding: 0; display: grid; gap: 0.3rem; text-align: left; }
.todo li { display: flex; align-items: center; gap: 0.5rem; font-size: 0.92rem; color: var(--ink-3); transition: color 0.3s; }
.todo li i { width: 15px; height: 15px; border-radius: 50%; border: 1.5px solid currentColor; display: grid; place-items: center; flex: none; transition: background 0.3s; }
.todo li.done { color: var(--ink-2); }
.todo li.done i { background: var(--green); border-color: var(--green); color: #fff; }
.todo li.now { color: var(--ink); font-weight: 600; }
.todo li.now i { border-color: var(--ink); border-top-color: transparent; animation: spin 0.9s linear infinite; }
.small { font-size: 0.78rem; margin: 0.3rem 0 0; }
.picks { display: grid; gap: 0.45rem; width: 100%; margin: 0.6rem 0; }
.pick {
  display: flex; justify-content: space-between; align-items: center; padding: 0.6em 1em; border: 1.5px solid var(--ink); border-radius: 10px;
  background: var(--card); font-weight: 700; cursor: pointer; transition: transform 0.15s var(--ease), box-shadow 0.15s;
}
.pick:hover { transform: translateY(-1px); box-shadow: 0 3px 0 var(--ink); }
.center { justify-content: center; margin: 0.6rem 0 0; }
@keyframes pen { 0% { stroke-dashoffset: 80; } 35%, 85% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 0; opacity: 0; } }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
