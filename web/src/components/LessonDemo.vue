<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { Mood } from '@shared/types'
import Icon from './Icon.vue'
import type { IconName } from './icons'
import Xiaowen from './Xiaowen.vue'

type Mk = 'skip' | 'wrong' | 'fix'
interface Line { who: 'you' | 'xw'; parts: { t: string; m?: Mk }[]; tag?: string; mood?: Mood; notes?: { k: Mk; t: string }[] }
const SCRIPT: Line[] = [
  { who: 'xw', parts: [{ t: '光合作用是什么呀？先用一两句话说说？' }] },
  { who: 'you', parts: [{ t: '植物用阳光，把二氧化碳和水做成糖，同时放出氧气。' }] },
  { who: 'xw', mood: 'listening', parts: [{ t: '嗯嗯，然后呢？' }] },
  {
    who: 'you', parts: [{ t: '叶子晒晒太阳，' }, { t: '糖就长出来了', m: 'skip' }, { t: '。' }, { t: '氧气是从二氧化碳里分出来的', m: 'wrong' }, { t: '。' }],
    notes: [{ k: 'skip', t: '跳步：光能怎么变成糖？' }, { k: 'wrong', t: '讲错：氧气来自水' }],
  },
  { who: 'xw', tag: '追问', mood: 'confused', parts: [{ t: '你说「糖就长出来了」，阳光是怎么变成糖的？中间是不是还有一步？' }] },
  {
    who: 'you', parts: [{ t: '叶绿素先吸收光能，' }, { t: '把水拆开，放出氧气', m: 'fix' }, { t: '；再用这些能量把二氧化碳做成糖。' }],
    notes: [{ k: 'fix', t: '补上了，也改正了' }],
  },
  { who: 'xw', mood: 'aha', parts: [{ t: '哦！所以氧气是从水里来的，不是二氧化碳？' }] },
  { who: 'you', parts: [{ t: '对，我前面说反了。' }] },
]
const ICON: Record<Mk, IconName> = { skip: 'bridge', wrong: 'cross', fix: 'check' }

const emit = defineEmits<{ try: [] }>()
const root = ref<HTMLElement | null>(null)
const shown = ref(0)
const marked = ref(-1)
const typing = ref(false)
const ended = ref(false)
const mood = ref<Mood>('idle')
const started = ref(false)
let run = 0
let io: IntersectionObserver | null = null
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const lines = computed(() => SCRIPT.slice(0, shown.value))

async function play() {
  const id = ++run
  started.value = true
  shown.value = 0
  marked.value = -1
  ended.value = false
  mood.value = 'listening'
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    shown.value = SCRIPT.length
    marked.value = SCRIPT.length
    ended.value = true
    mood.value = 'happy'
    return
  }
  for (let i = 0; i < SCRIPT.length; i++) {
    const l = SCRIPT[i]
    if (l.who === 'xw') {
      typing.value = true
      mood.value = 'thinking'
      await sleep(i ? 950 : 500)
      if (id !== run) return
      typing.value = false
    }
    shown.value = i + 1
    mood.value = l.mood ?? (l.who === 'xw' ? 'curious' : 'listening')
    const len = l.parts.reduce((n, p) => n + p.t.length, 0)
    await sleep(l.who === 'you' ? 700 + len * 32 : 1200)
    if (id !== run) return
    if (l.notes) {
      marked.value = i
      await sleep(1500)
      if (id !== run) return
    }
  }
  ended.value = true
  mood.value = 'happy'
}

onMounted(() => {
  io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return
    io?.disconnect()
    void play()
  }, { threshold: 0.35 })
  if (root.value) io.observe(root.value)
})
onUnmounted(() => {
  run++
  io?.disconnect()
})
</script>

<template>
  <div ref="root" class="demo">
    <header class="head">
      <div>
        <p class="kicker">示范 · 一次讲解的片段</p>
        <h2>一堂课是这样的</h2>
        <p class="muted">左边是你和小问的对话，右边是评审老师在后台用红笔记下的问题。讲的时候你看不到红笔，讲完它们会出现在报告里，每一条都引用你的原话。</p>
      </div>
      <Xiaowen :mood="mood" :size="104" />
    </header>

    <div class="paper" :class="{ idle: !started }">
      <div class="cols" aria-hidden="true"><span>讲解记录</span><span>红笔</span></div>
      <TransitionGroup name="ln" tag="ol" class="script" aria-live="polite">
        <li v-for="(l, i) in lines" :key="i" class="line" :class="l.who">
          <span class="who">{{ l.who === 'you' ? '你' : '小问' }}</span>
          <p class="text">
            <span v-if="l.tag" class="tag ask">{{ l.tag }}</span>
            <span v-for="(p, j) in l.parts" :key="j" :class="p.m ? ['m', p.m, { on: marked >= i }] : undefined">{{ p.t }}</span>
          </p>
          <div class="margin">
            <TransitionGroup name="note">
              <template v-if="marked >= i">
                <p v-for="(n, k) in l.notes ?? []" :key="n.t" class="pen" :class="n.k" :style="{ transitionDelay: `${k * 260}ms` }">
                  <Icon :name="ICON[n.k]" :size="15" :stroke="2.4" />{{ n.t }}
                </p>
              </template>
            </TransitionGroup>
          </div>
        </li>
        <li v-if="typing" key="typing" class="line xw">
          <span class="who">小问</span>
          <p class="text"><span class="dots" aria-label="小问在想"><i /><i /><i /></span></p>
        </li>
      </TransitionGroup>

      <Transition name="peek">
        <div v-if="ended" class="peek">
          <span class="stamp">基本讲明白</span>
          <ul>
            <li><b class="tnum">1</b> 处跳步，追问后补上了</li>
            <li><b class="tnum">1</b> 处讲错，自己改正了</li>
            <li>知识星图亮了 <b class="tnum">4/5</b></li>
          </ul>
          <div class="row acts">
            <button class="btn btn-sm btn-ghost" @click="play"><Icon name="refresh" :size="15" /> 重播</button>
            <button class="btn btn-sm" @click="emit('try')">自己讲一个 <Icon name="arrow-r" :size="15" /></button>
          </div>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 1.5rem; margin-bottom: 1rem; }
.head h2 { font-size: clamp(1.5rem, 3vw, 2rem); margin-bottom: 0.3rem; }
.head p.muted { max-width: 38em; margin: 0; }
.paper {
  --mc: 13.5rem; position: relative; background: var(--card); border: var(--hair); border-radius: 6px; box-shadow: var(--shadow);
  padding: 0.6rem 1.4rem 1.2rem; min-height: 22rem;
  background-image: linear-gradient(90deg, transparent calc(100% - var(--mc) - 1.6rem), rgba(200, 67, 47, 0.28) calc(100% - var(--mc) - 1.6rem), rgba(200, 67, 47, 0.28) calc(100% - var(--mc) - 1.6rem + 1.5px), transparent calc(100% - var(--mc) - 1.6rem + 1.5px));
}
.cols { display: grid; grid-template-columns: 1fr var(--mc); gap: 2rem; font-size: 0.72rem; letter-spacing: 0.16em; color: var(--ink-3); border-bottom: 1px dashed var(--rule); padding: 0.2rem 0 0.4rem; margin-bottom: 0.4rem; }
.cols span:last-child { color: rgba(200, 67, 47, 0.7); }
.script { list-style: none; margin: 0; padding: 0; }
.line { display: grid; grid-template-columns: 2.6rem 1fr var(--mc); gap: 0 1rem; padding: 0.5rem 0; border-bottom: 1px dashed var(--rule); align-items: start; }
.who { font-family: var(--serif); font-weight: 700; font-size: 0.92rem; padding-top: 0.08em; }
.xw .who { color: var(--amber); }
.text { margin: 0; line-height: 1.85; }
.xw .text { font-family: var(--hand); font-size: 1.08rem; color: #3a3d55; }
.ask { color: var(--blue); margin-right: 0.4em; font-family: var(--font); vertical-align: 0.1em; }
.m { background-repeat: no-repeat; box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: background-size 0.7s var(--ease), text-decoration-color 0.6s; }
.m.wrong { background-image: linear-gradient(var(--red), var(--red)); background-position: 0 94%; background-size: 0% 2px; }
.m.wrong.on { background-size: 100% 2px; }
.m.skip { text-decoration: underline wavy transparent 1.5px; text-underline-offset: 5px; }
.m.skip.on { text-decoration-color: var(--amber); }
.m.fix { background-image: linear-gradient(var(--green-soft), var(--green-soft)); background-position: 0 0; background-size: 0% 100%; }
.m.fix.on { background-size: 100% 100%; }
.margin { display: grid; gap: 0.25rem; padding-left: 0.6rem; }
.pen { margin: 0; font-family: var(--hand); color: var(--red); font-size: 1rem; line-height: 1.4; display: flex; gap: 0.35em; align-items: flex-start; rotate: -1.5deg; }
.pen .ico { margin-top: 0.15em; }
.pen.skip { color: #b06f0c; }
.pen.fix { color: var(--green); }
.dots { display: inline-flex; gap: 4px; padding: 0.55em 0; }
.dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-3); animation: dot 1s infinite; }
.dots i:nth-child(2) { animation-delay: 0.15s; }
.dots i:nth-child(3) { animation-delay: 0.3s; }
.peek { display: flex; align-items: center; gap: 1.4rem; flex-wrap: wrap; margin-top: 1rem; padding-top: 0.9rem; border-top: 2px solid var(--ink); }
.stamp { font-family: var(--serif); color: var(--blue); border: 2.5px solid var(--blue); border-radius: 6px; padding: 0.1em 0.6em; font-size: 1.2rem; rotate: -6deg; letter-spacing: 0.1em; }
.peek ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.3rem 1.2rem; font-size: 0.92rem; color: var(--ink-2); }
.peek b { color: var(--ink); font-size: 1.05rem; }
.acts { margin-left: auto; }
.ln-enter-active { transition: opacity 0.4s var(--ease), transform 0.45s var(--spring); }
.ln-enter-from { opacity: 0; transform: translateY(10px); }
.ln-leave-active { display: none; }
.note-enter-active { transition: opacity 0.4s var(--ease), transform 0.5s var(--spring); }
.note-enter-from { opacity: 0; transform: translateX(-14px) rotate(-6deg); }
.peek-enter-active { transition: opacity 0.5s var(--ease), transform 0.5s var(--ease); }
.peek-enter-from { opacity: 0; transform: translateY(8px); }
.peek-enter-active .stamp { animation: stamp 0.5s var(--spring) 0.15s backwards; }
@keyframes dot { 0%, 60%, 100% { transform: translateY(0); opacity: 0.4; } 30% { transform: translateY(-3px); opacity: 1; } }
@keyframes stamp { from { transform: scale(2.4); opacity: 0; } }
@media (max-width: 760px) {
  .paper { background-image: none; padding: 0.4rem 0.9rem 1rem; }
  .cols { display: none; }
  .line { grid-template-columns: 2.4rem 1fr; }
  .margin { grid-column: 2; padding-left: 0; }
  .head :deep(svg) { display: none; }
  .acts { margin-left: 0; }
}
</style>
