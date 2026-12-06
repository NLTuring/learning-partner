<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PERSONAS, type Mood, type Persona, type Stage } from '@shared/types'
import ChatBubble from '../components/ChatBubble.vue'
import Composer from '../components/Composer.vue'
import HintCard from '../components/HintCard.vue'
import Icon from '../components/Icon.vue'
import Notebook from '../components/Notebook.vue'
import SessionOverlay from '../components/SessionOverlay.vue'
import StarMap from '../components/StarMap.vue'
import Xiaowen from '../components/Xiaowen.vue'
import { stopSpeech } from '../composables/speech'
import { useSession } from '../composables/useSession'
import { prefs } from '../prefs'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const { s, phase, split, errorText, live, mood, talking, busy, toast, hint, restore, marks, load, prepare, send, finish, getHint, pickSplit, replay } = useSession(id)
const micLevel = ref(0)
const userFocus = ref(false)
const confirmEnd = ref(false)
const chat = ref<HTMLElement | null>(null)
const stick = ref(true)
const unread = ref(false)
const now = ref(Date.now())
const STEPS: { k: Stage; t: string }[] = [{ k: 'summary', t: '概括' }, { k: 'explain', t: '讲解' }, { k: 'probe', t: '追问' }, { k: 'teach_back', t: '复述' }]
const ORDER: Stage[] = ['summary', 'explain', 'probe', 'teach_back', 'wrap', 'grading', 'done']
const STATUS: Record<Mood, string> = {
  idle: '等你开口', listening: '在听你讲', thinking: '在想……', curious: '有点好奇', confused: '这里没听懂',
  aha: '原来是这样！', happy: '学会了', reciting: '复述给你听，你听听对不对',
}
const saved = (() => {
  try {
    const b = JSON.parse(sessionStorage.getItem(`feynman.setup.${id}`) ?? '{}') as { persona?: Persona; concept?: string }
    return { persona: b.persona && b.persona in PERSONAS ? b.persona : null, concept: typeof b.concept === 'string' ? b.concept : null }
  } catch {
    return { persona: null, concept: null }
  }
})()
// 会话数据还没取回来时，先用开课时选的学生和概念，免得备课画面先闪一下小问、标题空着
const persona = computed<Persona>(() => s.value?.persona ?? saved.persona ?? 'layman')
const concept = computed(() => s.value?.concept ?? saved.concept ?? '')
const info = computed(() => PERSONAS[persona.value])
const stageIdx = computed(() => ORDER.indexOf(s.value?.stage ?? 'summary'))
const shownMood = computed<Mood>(() => (userFocus.value && !busy.value && !talking.value ? 'listening' : mood.value))
const lastStudent = computed(() => [...(s.value?.turns ?? [])].reverse().find((t) => t.who === 'student')?.n)

/** 用了多久：按每句话的时间累加，中间离开超过两分钟的部分不算。 */
const elapsed = computed(() => {
  const ts = (s.value?.turns ?? []).map((t) => t.at)
  if (!ts.length) return 0
  let sum = 0
  for (let i = 1; i < ts.length; i++) sum += Math.min(Math.max(ts[i] - ts[i - 1], 0), 120_000)
  return sum + Math.min(Math.max(now.value - ts[ts.length - 1], 0), 120_000)
})
const clock = computed(() => {
  const sec = Math.floor(elapsed.value / 1000)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
})
const over = computed(() => !!s.value && elapsed.value > s.value.duration * 60_000)

function toBottom(smooth = true) {
  const el = chat.value
  if (!el) return
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  stick.value = true
  unread.value = false
}
function onScroll() {
  const el = chat.value
  if (!el) return
  stick.value = el.scrollHeight - el.scrollTop - el.clientHeight < 90
  if (stick.value) unread.value = false
}
watch(() => [s.value?.turns.length, live.value?.text.length, busy.value], async (_n, o) => {
  await nextTick()
  const last = s.value?.turns[s.value.turns.length - 1]
  if (!o?.[0] || stick.value || last?.who === 'user') toBottom(!!o?.[0] && !live.value)
  else unread.value = true
})
function askFinish() {
  if (s.value && ['teach_back', 'wrap'].includes(s.value.stage)) void finish()
  else confirmEnd.value = true
}
function leave() {
  stopSpeech()
  router.push('/')
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && confirmEnd.value) confirmEnd.value = false
}
let timer = 0
onMounted(() => {
  void load()
  timer = window.setInterval(() => (now.value = Date.now()), 1000)
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  stopSpeech()
  clearInterval(timer)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div class="session">
    <header class="top">
      <button class="btn btn-ghost btn-sm" title="离开（进度会保存）" @click="leave"><Icon name="arrow-l" :size="16" /> 离开</button>
      <h1 class="title">讲「{{ concept || '…' }}」</h1>
      <ol class="steps" aria-label="讲解进度">
        <li v-for="(st, i) in STEPS" :key="st.k" :class="{ now: stageIdx === i, done: stageIdx > i }" :aria-current="stageIdx === i ? 'step' : undefined">
          <i class="dot"><Icon v-if="stageIdx > i" name="check" :size="9" :stroke="3.4" /></i><span>{{ st.t }}</span>
        </li>
      </ol>
      <span v-if="s" class="clock tnum" :class="{ over }" :title="over ? '超过预定时长了，讲完再结束也没关系' : '已经讲了多久'">
        <Icon name="clock" :size="15" /> {{ clock }}<small> / {{ s.duration }} 分钟</small>
      </span>
      <span v-if="s" class="budget" :title="`追问 ${s.questionsAsked}/${s.questionBudget} 次`" :aria-label="`追问 ${s.questionsAsked}/${s.questionBudget} 次`">
        <small>追问</small><i v-for="n in s.questionBudget" :key="n" :class="{ on: n <= s.questionsAsked }" />
      </span>
      <button class="btn btn-ghost btn-sm snd" :aria-label="prefs.sound ? '关闭音效' : '打开音效'" :title="prefs.sound ? '关闭音效' : '打开音效'"
        @click="prefs.sound = !prefs.sound"><Icon :name="prefs.sound ? 'bell' : 'bell-off'" :size="17" /></button>
    </header>

    <div class="body">
      <aside class="side">
        <div class="hero">
          <Xiaowen :persona="persona" :mood="shownMood" :talking="talking" :level="micLevel" :size="148" />
          <p class="who"><b class="serif">{{ info.name }}</b><span>{{ info.title }}</span></p>
          <Transition name="st" mode="out-in"><p :key="shownMood" class="status hand">{{ STATUS[shownMood] }}</p></Transition>
        </div>
        <StarMap :points="s?.stars ?? []" />
        <Notebook class="nb" :terms="s?.learnedTerms ?? []" :name="info.name" />
        <p class="ai-note">{{ info.name }}是 AI 扮演的学生，只会问，不会替你讲。</p>
      </aside>

      <section class="main">
        <div class="chat-wrap">
          <div ref="chat" class="chat" aria-live="polite" @scroll.passive="onScroll">
            <ChatBubble v-for="t in s?.turns ?? []" :key="t.n" :who="t.who" :text="t.text" :n="t.who === 'user' ? t.n : undefined"
              :persona="persona" :mood="t.mood" :action="t.action" :kind="t.kind" :marks="marks[t.n]"
              :replay="t.n === lastStudent" @replay="replay(t)" />
            <ChatBubble v-if="live" who="student" :text="live.text" :persona="persona" :mood="mood" :action="live.action" streaming />
            <ChatBubble v-else-if="busy && phase === 'live'" who="student" text="" :persona="persona" mood="thinking" streaming />
          </div>
          <Transition name="pill">
            <button v-if="unread" class="unread" @click="toBottom()"><Icon name="chev-d" :size="15" /> {{ info.name }}说了新的话</button>
          </Transition>
        </div>
        <Transition name="hint"><HintCard v-if="hint" :text="hint" @close="hint = ''" /></Transition>
        <Composer v-if="s && phase === 'live'" :stage="s.stage" :mode="s.mode" :busy="busy" :session-id="id" :restore="restore" :name="info.name"
          @send="send" @hint="getHint" @finish="askFinish" @focus="(on) => (userFocus = on)" @level="(v) => (micLevel = v)" />
      </section>
    </div>

    <SessionOverlay v-if="phase !== 'live'" :phase="phase" :persona="persona" :concept="concept" :split="split" :error="errorText"
      @retry="prepare()" @force="prepare(true)" @pick="pickSplit" />
    <div v-if="confirmEnd" class="overlay" @click.self="confirmEnd = false">
      <div class="card confirm" role="dialog" aria-modal="true" aria-labelledby="end-title">
        <h2 id="end-title">现在就结束？</h2>
        <p class="muted">剩下的追问和复述会跳过，直接出报告。没讲到的地方会算作漏讲。</p>
        <div class="row">
          <button class="btn" @click="confirmEnd = false">再讲讲</button>
          <button class="btn btn-primary" @click="confirmEnd = false; finish()">结束，看报告</button>
        </div>
      </div>
    </div>
    <Transition name="toast"><div v-if="toast" class="toast" role="alert">{{ toast }}</div></Transition>
  </div>
</template>
<style scoped>
.session { height: 100vh; height: 100dvh; display: flex; flex-direction: column; }
.top {
  display: flex; align-items: center; gap: 1rem; padding: 0.45rem 1rem; border-bottom: var(--border);
  background: var(--paper); backdrop-filter: blur(6px);
}
.title { font-size: 1.08rem; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.steps { display: flex; align-items: center; list-style: none; margin: 0 0 0 auto; padding: 0; }
.steps li { display: flex; align-items: center; gap: 0.35rem; font-size: 0.8rem; font-weight: 600; color: var(--ink-3); }
.steps li + li::before { content: ""; width: 1.6rem; height: 1.5px; background: var(--line); margin: 0 0.45rem; transition: background 0.4s; }
.steps li.done + li::before, .steps li.done::before { background: var(--ink-2); }
.steps .dot {
  width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid var(--ink-3); display: grid; place-items: center; background: var(--card);
  transition: background 0.3s, border-color 0.3s, transform 0.4s var(--spring);
}
.steps li.done { color: var(--ink-2); }
.steps li.done .dot { background: var(--ink-2); border-color: var(--ink-2); color: var(--paper); }
.steps li.now { color: var(--ink); }
.steps li.now .dot { border-color: var(--ink); background: var(--hl); transform: scale(1.2); box-shadow: 0 0 0 4px var(--hl-soft); }
.clock { display: inline-flex; align-items: center; gap: 0.3rem; font-weight: 700; font-size: 0.9rem; color: var(--ink-2); }
.clock small { font-weight: 500; color: var(--ink-3); }
.clock.over { color: var(--amber); }
.budget { display: inline-flex; align-items: center; gap: 3px; }
.budget small { font-size: 0.75rem; color: var(--ink-3); margin-right: 0.25rem; font-weight: 600; }
.budget i { width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid var(--ink-3); transition: background 0.3s, border-color 0.3s, transform 0.4s var(--spring); }
.budget i.on { background: var(--blue); border-color: var(--blue); transform: scale(1.1); }
.snd { padding: 0.3em 0.5em; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: 300px 1fr; }
.side { overflow-y: auto; padding: 1.1rem 1rem; display: flex; flex-direction: column; gap: 1rem; border-right: var(--hair); background: var(--paper-2); }
.hero { display: flex; flex-direction: column; align-items: center; }
.who { display: flex; align-items: baseline; gap: 0.45rem; margin: 0.1rem 0 0; }
.who b { font-size: 1.05rem; }
.who span { font-size: 0.78rem; color: var(--ink-2); }
.status { margin: 0.15rem 0 0; font-size: 1.05rem; color: var(--ink-2); min-height: 1.6em; }
.st-enter-active { transition: opacity 0.25s, transform 0.3s var(--ease); }
.st-leave-active { transition: opacity 0.1s; }
.st-enter-from { opacity: 0; transform: translateY(4px); }
.st-leave-to { opacity: 0; }
.ai-note { font-size: 0.76rem; color: var(--ink-3); margin: 0; text-align: center; }
.main { display: flex; flex-direction: column; min-height: 0; }
.chat-wrap { position: relative; flex: 1; min-height: 0; display: flex; }
.chat { flex: 1; overflow-y: auto; padding: 0.6rem 1.4rem 1.2rem; }
.unread {
  position: absolute; left: 50%; bottom: 0.8rem; translate: -50% 0; z-index: 3;
  display: inline-flex; align-items: center; gap: 0.3rem; border: none; background: var(--ink); color: var(--hl);
  padding: 0.35em 0.95em; border-radius: 999px; font-size: 0.82rem; font-weight: 600; cursor: pointer; box-shadow: var(--shadow);
}
.pill-enter-active, .pill-leave-active { transition: opacity 0.2s, transform 0.35s var(--spring); }
.pill-enter-from, .pill-leave-to { opacity: 0; transform: translateY(10px); }
.hint-enter-active { transition: opacity 0.3s, transform 0.45s var(--spring); }
.hint-leave-active { transition: opacity 0.15s, transform 0.2s; }
.hint-enter-from { opacity: 0; transform: translateY(20px); }
.hint-leave-to { opacity: 0; transform: translateY(10px); }
.toast-leave-active { transition: opacity 0.2s; }
.toast-leave-to { opacity: 0; }
.confirm { max-width: 400px; text-align: center; animation: pop-in 0.3s var(--spring); }
.confirm .row { justify-content: center; }
@media (max-width: 1060px) { .steps span { display: none; } .steps li + li::before { width: 1rem; } }
@media (max-width: 1000px) { .body { grid-template-columns: 260px 1fr; } }
@media (max-width: 760px) {
  .top { gap: 0.6rem; padding: 0.4rem 0.6rem; }
  .body { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .side { flex-direction: row; align-items: center; gap: 0.6rem; padding: 0.4rem 0.8rem; border-right: none; border-bottom: 1px dashed var(--rule); overflow: visible; }
  .hero :deep(svg) { width: 64px; height: 64px; }
  .who, .status, .ai-note, .nb { display: none; }
  .side :deep(.starmap) { flex: 1; min-width: 0; padding: 0.3rem 0.5rem 0.1rem; }
  .side :deep(.starmap svg) { height: 58px; }
  .side :deep(.starmap .head) { font-size: 0.78rem; }
  .steps, .title, .clock small, .budget small { display: none; }
  .clock { margin-left: auto; }
  .chat { padding: 0.4rem 0.8rem 1rem; }
}
</style>
