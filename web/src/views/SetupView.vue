<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  DEPTH_LABEL, PERSONAS, QUESTION_BUDGET, type CreateSessionBody, type Depth, type Duration, type Mode, type Persona,
} from '@shared/types'
import { api } from '../api'
import Icon from '../components/Icon.vue'
import SelfRating from '../components/SelfRating.vue'
import Xiaowen from '../components/Xiaowen.vue'
import { sfx } from '../composables/sfx'
import { browserAsrSupported } from '../composables/voiceInput'
import { meta } from '../prefs'

const route = useRoute()
const router = useRouter()
const KEYS = Object.keys(PERSONAS) as Persona[]
const DEPTHS: { k: Depth; d: string }[] = [
  { k: 'intro', d: '讲给完全没学过的人' }, { k: 'exam', d: '要讲准，经得起考题' }, { k: 'pro', d: '术语、边界都要对' },
]
const DURS: Duration[] = [5, 10, 15]
const SAMPLE: Record<Persona, (c: string) => string> = {
  kid: (c) => `${c}是什么呀？能举个我身边的例子吗？`,
  layman: () => '你说的这一步，中间到底发生了什么？',
  stickler: (c) => `${c}在所有情况下都成立吗？有没有反例？`,
}
const concept = ref(String(route.query.concept ?? ''))
const persona = ref<Persona>('layman')
const depth = ref<Depth>('intro')
const duration = ref<Duration>(10)
const mode = ref<Mode>('text')
const material = ref('')
const showMaterial = ref(false)
const rating = ref(false)
const busy = ref(false)
const error = ref('')
const hover = ref<Persona | null>(null)
const input = ref<HTMLInputElement | null>(null)
const voiceOk = computed(() => meta.value?.asr === 'server' || browserAsrSupported())
const c = computed(() => concept.value.trim())
const summary = computed(() => `讲给${PERSONAS[persona.value].name} · ${DEPTH_LABEL[depth.value]} · ${duration.value} 分钟 · ${mode.value === 'voice' ? '说话' : '打字'}`)

function choose(p: Persona) {
  persona.value = p
  sfx.pop()
}
function ask() {
  if (!c.value) return input.value?.focus()
  rating.value = true
}
async function start(selfRating: number) {
  rating.value = false
  busy.value = true
  error.value = ''
  const body: CreateSessionBody = {
    concept: c.value, material: material.value.trim() || undefined,
    depth: depth.value, persona: persona.value, mode: mode.value, duration: duration.value, selfRating,
  }
  try {
    const { id } = await api.create(body)
    sessionStorage.setItem(`feynman.setup.${id}`, JSON.stringify(body))
    router.push(`/session/${id}`)
  } catch (e) {
    error.value = (e as Error).message
    busy.value = false
  }
}
</script>

<template>
  <main class="page setup">
    <p class="kicker">开课准备</p>
    <h1>先定好讲什么、讲给谁</h1>

    <section class="block">
      <h2 class="label"><span class="n">01</span> 讲什么</h2>
      <input id="concept" ref="input" v-model="concept" class="concept hand" maxlength="40" placeholder="例如：光合作用" aria-label="要讲的概念"
        autocomplete="off" @keydown.enter.prevent="ask" />
      <button class="btn btn-ghost btn-sm mat-toggle" :aria-expanded="showMaterial" @click="showMaterial = !showMaterial">
        <Icon name="clip" :size="16" /> {{ showMaterial ? '收起资料' : '贴上学习资料（可选，判断会更准）' }}
      </button>
      <Transition name="mat">
        <div v-if="showMaterial" class="mat">
          <textarea v-model="material" class="field" rows="7" maxlength="12000"
            placeholder="把课本段落、笔记粘贴进来。有资料时，评审老师以资料为准判断对错，报告会注明依据是第几段。" />
          <small class="muted tnum">{{ material.length }} / 12000</small>
        </div>
      </Transition>
    </section>

    <section class="block">
      <h2 class="label"><span class="n">02</span> 讲给谁听</h2>
      <div class="students">
        <button v-for="k in KEYS" :key="k" type="button" class="student" :class="{ on: persona === k }" :aria-pressed="persona === k"
          @click="choose(k)" @mouseenter="hover = k" @mouseleave="hover = null">
          <span v-if="persona === k" class="pick"><Icon name="check" :size="13" :stroke="3" /> 就它了</span>
          <Xiaowen :persona="k" :mood="persona === k ? 'happy' : hover === k ? 'curious' : 'idle'" :size="104" />
          <b class="serif">{{ PERSONAS[k].name }}</b>
          <span class="title">{{ PERSONAS[k].title }} · {{ PERSONAS[k].blurb }}</span>
          <span class="diff" :aria-label="`难度 ${PERSONAS[k].difficulty}/3`">
            <i v-for="n in 3" :key="n" :class="{ on: n <= PERSONAS[k].difficulty }" :style="{ height: `${5 + n * 3}px` }" />
            <small>{{ ['', '温和', '适中', '较真'][PERSONAS[k].difficulty] }}</small>
          </span>
          <span class="sample hand">“{{ SAMPLE[k](c || '它') }}”</span>
        </button>
      </div>
    </section>

    <section class="block">
      <h2 class="label"><span class="n">03</span> 怎么讲</h2>
      <div class="opts">
        <div class="opt">
          <span class="ol">目标深度</span>
          <div class="seg" role="radiogroup" aria-label="目标深度">
            <button v-for="d in DEPTHS" :key="d.k" role="radio" :aria-checked="depth === d.k" :class="{ on: depth === d.k }" @click="depth = d.k">
              {{ DEPTH_LABEL[d.k] }}<small>{{ d.d }}</small>
            </button>
          </div>
        </div>
        <div class="opt">
          <span class="ol">讲多久</span>
          <div class="seg" role="radiogroup" aria-label="讲多久">
            <button v-for="m in DURS" :key="m" role="radio" :aria-checked="duration === m" :class="{ on: duration === m }" @click="duration = m">
              {{ m }} 分钟<small>约 {{ QUESTION_BUDGET[m] }} 次追问</small>
            </button>
          </div>
        </div>
        <div class="opt">
          <span class="ol">讲的方式</span>
          <div class="seg" role="radiogroup" aria-label="讲的方式">
            <button role="radio" :aria-checked="mode === 'text'" :class="{ on: mode === 'text' }" @click="mode = 'text'">
              <span><Icon name="keyboard" :size="16" /> 打字</span><small>边想边写</small>
            </button>
            <button role="radio" :aria-checked="mode === 'voice'" :class="{ on: mode === 'voice' }" :disabled="!voiceOk" @click="mode = 'voice'">
              <span><Icon name="mic" :size="16" /> 说话</span><small>更像真的在讲课</small>
            </button>
          </div>
        </div>
        <p v-if="!voiceOk" class="muted tip">当前浏览器不支持语音识别。可以用 Edge 打开，或在服务端配置语音识别。</p>
      </div>
    </section>

    <p v-if="error" class="err"><Icon name="alert" /> {{ error }}</p>
    <div class="go">
      <span class="sum muted">{{ c ? `「${c}」· ` : '' }}{{ summary }}</span>
      <button class="btn btn-primary btn-lg" :disabled="!c || busy" @click="ask">
        {{ busy ? '正在准备…' : '开讲' }} <Icon v-if="!busy" name="arrow-r" />
      </button>
    </div>
    <SelfRating v-if="rating" :concept="c" @pick="start" @close="rating = false" />
  </main>
</template>

<style scoped>
.setup { max-width: 880px; }
h1 { font-size: clamp(1.7rem, 3.6vw, 2.3rem); margin: 0.2rem 0 1.4rem; }
.block { padding: 1.4rem 0; border-top: 1px dashed var(--rule); }
.label { display: flex; align-items: baseline; gap: 0.6rem; font-size: 1.15rem; margin: 0 0 0.9rem; }
.n { font-size: 0.85rem; color: var(--red); letter-spacing: 0.05em; }
.concept {
  width: 100%; font-size: 1.8rem; border: none; border-bottom: 2px solid var(--ink); background: transparent; outline: none; padding: 0.1em 0.1em 0.15em;
  transition: background 0.2s; border-radius: 0;
}
.concept::placeholder { color: var(--ink-3); }
.concept:focus { background: linear-gradient(transparent 60%, var(--hl-soft) 60%); }
.mat-toggle { margin-top: 0.7rem; color: var(--ink-2); }
.mat { margin-top: 0.5rem; display: grid; gap: 0.25rem; }
.mat small { text-align: right; font-size: 0.75rem; }
.mat-enter-active { transition: opacity 0.25s, transform 0.3s var(--ease); }
.mat-enter-from { opacity: 0; transform: translateY(-6px); }
.students { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; }
.student {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 0.15rem; padding: 0.9rem 0.9rem 1rem; text-align: center;
  background: var(--card); border: var(--hair); border-radius: var(--radius); box-shadow: var(--shadow-sm); cursor: pointer;
  transition: transform 0.25s var(--ease), box-shadow 0.25s var(--ease), border-color 0.2s;
}
.student:hover { transform: translateY(-3px); box-shadow: var(--shadow); }
.student.on { border: var(--border); background: #fff; box-shadow: 6px 6px 0 var(--amber); transform: translate(-3px, -3px) rotate(-1deg); padding: calc(0.9rem - 1px) calc(0.9rem - 1px) calc(1rem - 1px); }
.pick {
  position: absolute; top: -11px; right: 12px; display: inline-flex; align-items: center; gap: 0.25em; background: var(--hl); border: 1.5px solid var(--ink);
  border-radius: 999px; padding: 0 0.6em; font-size: 0.76rem; font-weight: 700; animation: pop-in 0.3s var(--spring);
}
.student b { font-size: 1.2rem; margin-top: 0.2rem; }
.title { color: var(--ink-2); font-size: 0.82rem; }
.diff { display: inline-flex; align-items: flex-end; gap: 2px; margin: 0.3rem 0 0.1rem; }
.diff i { width: 5px; border-radius: 1px; background: rgba(29, 26, 43, 0.18); }
.diff i.on { background: var(--ink); }
.diff small { margin-left: 0.35rem; font-size: 0.72rem; color: var(--ink-3); line-height: 1; }
.sample { margin-top: 0.45rem; padding-top: 0.55rem; border-top: 2px dashed var(--ink-3); font-size: 1rem; line-height: 1.5; color: var(--ink-2); width: 100%; }
.student.on .sample { color: var(--ink); }
.opts { display: grid; gap: 1rem; }
.opt { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
.ol { width: 5em; font-weight: 600; color: var(--ink-2); font-size: 0.92rem; }
.seg { display: inline-flex; border: 1.5px solid var(--ink); border-radius: 10px; overflow: hidden; background: var(--card); }
.seg button {
  border: none; background: none; padding: 0.45em 1.05em; cursor: pointer; font-weight: 700; display: flex; flex-direction: column; align-items: flex-start;
  line-height: 1.3; text-align: left; transition: background 0.18s, color 0.18s;
}
.seg button > span { display: inline-flex; align-items: center; gap: 0.3em; }
.seg button + button { border-left: 1.5px solid var(--ink); }
.seg button small { font-size: 0.7rem; color: var(--ink-3); font-weight: 500; }
.seg button:hover:not(:disabled):not(.on) { background: var(--paper-2); }
.seg button.on { background: var(--ink); color: var(--hl); }
.seg button.on small { color: rgba(255, 216, 74, 0.75); }
.seg button:disabled { opacity: 0.4; cursor: not-allowed; }
.tip { margin: 0; font-size: 0.85rem; }
.err { color: var(--red); font-weight: 600; display: flex; gap: 0.4rem; align-items: center; }
.go {
  position: sticky; bottom: 0; z-index: 4; display: flex; align-items: center; justify-content: flex-end; gap: 1.2rem; margin-top: 1rem;
  padding: 0.85rem 0 1rem; border-top: 1px dashed var(--rule);
}
.go::before {
  content: ""; position: absolute; z-index: -1; top: 0; bottom: 0; left: 50%; width: 100vw; translate: -50% 0;
  background: var(--paper); backdrop-filter: blur(6px);
}
.sum { font-size: 0.86rem; text-align: right; }
@media (max-width: 680px) {
  .students { grid-template-columns: 1fr; }
  .student { display: grid; grid-template-columns: 76px 1fr; text-align: left; align-items: center; column-gap: 0.8rem; }
  .student :deep(svg) { width: 76px; height: 76px; grid-row: span 4; }
  .sample { grid-column: 1 / -1; }
  .seg { width: 100%; }
  .seg button { flex: 1; padding: 0.45em 0.6em; }
  .go { flex-direction: column; align-items: stretch; gap: 0.5rem; }
  .sum { text-align: center; }
}
</style>
