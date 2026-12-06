<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { GRADE_LABEL, HINT_LEVEL_LABEL, SUBJECT_LABEL, type BTurn, type BuddyEvent, type HintLevel, type StudyView, type XMood } from '@shared/buddy'
import { useRoute } from 'vue-router'
import { buddy } from '../buddyApi'
import AboTools from '../components/AboTools.vue'
import BrainMap from '../components/BrainMap.vue'
import BuddyFace from '../components/BuddyFace.vue'
import ChessPanel from '../components/ChessPanel.vue'
import Confetti from '../components/Confetti.vue'
import Icon from '../components/Icon.vue'
import { useVoiceInput } from '../composables/voiceInput'
import { meta } from '../prefs'
import { createDesk, type DeskScene } from '../three/desk'

const route = useRoute()
const id = route.params.id as string
const view = ref<StudyView | null>(null)
const turns = ref<BTurn[]>([])
const chessOn = ref(false)
const live = ref<{ who: 'xiaowen' | 'abo'; text: string; hintLevel?: HintLevel } | null>(null)
const text = ref('')
const target = ref<'xiaowen' | 'abo'>('xiaowen')
const busy = ref(false)
const error = ref('')
const flash = ref<string[]>([])
type Drawer = 'brain' | 'weak' | 'quiz' | 'log' | 'abo'
const drawer = ref<Drawer | null>(null)
/** 阿博在用工具（建模、整理大纲）时，舞台上他做出思考的样子。 */
const aboWorking = ref(false)
function onAboBusy(on: boolean) {
  aboWorking.value = on
  setMood('abo', on ? 'thinking' : 'idle')
  desk.value?.talk(on ? 'abo' : null)
}
const canvas = ref<HTMLCanvasElement | null>(null)
const xwEl = ref<HTMLElement | null>(null)
const aboEl = ref<HTMLElement | null>(null)
const input = ref<HTMLTextAreaElement | null>(null)
const desk = shallowRef<DeskScene | null>(null)
const no3d = ref(false)
const moods = ref<{ xiaowen: XMood; abo: XMood }>({ xiaowen: 'idle', abo: 'idle' })
const pos = ref({ xiaowen: { x: 0, y: 0, visible: false }, abo: { x: 0, y: 0, visible: false } })
const toast = ref<{ text: string; kind: 'aha' | 'info' } | null>(null)
const party = ref(0)
const partyOn = ref(false)
watch(party, () => {
  partyOn.value = true
  setTimeout(() => (partyOn.value = false), 3600)
})
let raf = 0
let toastTimer = 0

const voice = useVoiceInput(() => meta.value?.asr ?? 'browser', () => '')

const lastQuiz = computed(() => view.value?.quizzes.at(-1) ?? null)
const pct = computed(() => Math.round((view.value?.progress ?? 0) * 100))
/** 舞台上显示每个角色最近说的一句话；正在说的那句优先。 */
function lastOf(who: 'xiaowen' | 'abo') {
  if (live.value?.who === who) return { text: live.value.text, hintLevel: live.value.hintLevel, live: true }
  // 下棋时只显示棋局里说的话（编号为负），教室里的上一句先收起来
  const t = [...turns.value].reverse().find((x) => x.who === who && (!chessOn.value || x.n < 0))
  return t ? { text: t.text, hintLevel: t.hintLevel, live: false } : null
}
const xwSay = computed(() => lastOf('xiaowen'))
const aboSay = computed(() => lastOf('abo'))
const mine = computed(() => [...turns.value].reverse().find((t) => t.who === 'user') ?? null)
/** 这一轮的主角：最后说话的那个角色的气泡更显眼。 */
const speaker = computed(() => live.value?.who ?? [...turns.value].reverse().find((t) => t.who !== 'user')?.who ?? 'xiaowen')
const wrongCount = computed(() => view.value?.brain.filter((b) => b.state === 'wrong' && !b.fading).length ?? 0)
const name = { user: '我', xiaowen: '小问', abo: '阿博' }
const DRAWER_TITLE: Record<Drawer, string> = { brain: '小问的大脑', weak: '我的薄弱点', quiz: '小测成绩', log: '全部对话', abo: '阿博的工具' }

async function load() {
  view.value = await buddy.study(id)
  turns.value = [...view.value.turns]
}

function setMood(who: 'xiaowen' | 'abo', m: XMood) {
  moods.value[who] = m
  desk.value?.setMood(who, m)
}
function notify(t: string, kind: 'aha' | 'info' = 'info') {
  toast.value = { text: t, kind }
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = null), 3200)
}

function onEvent(e: BuddyEvent) {
  const v = view.value!
  switch (e.type) {
    case 'user_turn':
      turns.value.push(e.turn)
      break
    case 'start':
      live.value = { who: e.who, text: '', hintLevel: e.hintLevel }
      desk.value?.talk(e.who)
      if (e.who === 'xiaowen' && e.mood) setMood('xiaowen', e.mood)
      if (e.who === 'abo') setMood('abo', 'idle')
      break
    case 'delta':
      if (live.value) live.value.text += e.text
      break
    case 'end':
      turns.value.push(e.turn)
      live.value = null
      desk.value?.talk(null)
      break
    case 'retract':
      live.value = null
      break
    case 'brain': {
      const before = v.progress
      v.brain = e.brain
      v.progress = e.progress
      flash.value = e.changed.map((c) => c.edge)
      setTimeout(() => (flash.value = []), 2600)
      if (e.changed.some((c) => c.from === 'wrong' && c.to === 'right')) {
        desk.value?.spark()
        notify('讲通了！小问改掉了一个错误想法', 'aha')
        party.value++
      } else if (e.changed.some((c) => c.to === 'right')) {
        desk.value?.spark()
        notify(`小问学会了一条 · ${Math.round(e.progress * 100)}%`, 'aha')
      } else if (e.changed.some((c) => c.to === 'wrong')) notify('小问被带偏了，他记住了一个错误说法')
      if (before < 1 && e.progress >= 1) party.value++
      break
    }
    case 'weak':
      v.weak = e.weak
      break
    case 'error':
      error.value = e.message
      if (e.rollback) turns.value = turns.value.filter((t) => t.n < e.rollback!)
      live.value = null
      desk.value?.talk(null)
      break
  }
}

/** 小问或阿博还在说话时按发送：等他说完再发，不丢掉。 */
let queued: (() => void) | null = null

async function run(fn: () => Promise<void>, abo = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  setMood(abo ? 'abo' : 'xiaowen', 'thinking')
  try {
    await fn()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
    desk.value?.talk(null)
    if (moods.value.abo === 'thinking') setMood('abo', 'idle')
    view.value = { ...(await buddy.study(id)), turns: turns.value }
    const q = queued
    queued = null
    q?.()
  }
}

function send() {
  const t = text.value.trim()
  if (!t && target.value === 'xiaowen') return
  if (busy.value) {
    queued = send
    return
  }
  text.value = ''
  if (target.value === 'abo') run(() => buddy.ask(id, t || '我卡住了，帮帮我', onEvent), true)
  else run(() => buddy.teach(id, t, onEvent))
}
function quiz() {
  drawer.value = 'quiz'
  run(async () => {
    await buddy.quiz(id, onEvent)
    const q = (await buddy.study(id)).quizzes.at(-1)
    if (q && q.score === 100) party.value++
  })
}
function sleep() {
  setMood('xiaowen', 'sleepy')
  notify('小问睡了一觉：今天学的记牢了，没复习的会变模糊')
  run(() => buddy.sleep(id, onEvent))
}
function openChess() {
  if (busy.value) return
  drawer.value = null
  chessOn.value = true
}
/** 下棋时小问、阿博的话直接显示在头顶气泡里，不进对话记录。 */
function chessSay(who: 'xiaowen' | 'abo', t: string) {
  live.value = null
  turns.value = [...turns.value.filter((x) => !(x.n < 0 && x.who === who)), { n: -Date.now(), who, text: t, at: Date.now() }]
  desk.value?.talk(who)
  setTimeout(() => desk.value?.talk(null), 900)
}
async function chessClose() {
  chessOn.value = false
  turns.value = turns.value.filter((x) => x.n >= 0)
  view.value = { ...(await buddy.study(id)), turns: turns.value }
}
function pick(who: 'xiaowen' | 'abo') {
  target.value = who
  nextTick(() => input.value?.focus())
}
async function toggleMic() {
  if (voice.state.value === 'recording') {
    const t = await voice.stop()
    if (t) text.value = (text.value + t).trim()
  } else await voice.start()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  } else if (e.key === 'Tab' && !text.value && !e.shiftKey) {
    // 输入框空着时按 Tab 在"教小问 / 问阿博"之间切换
    e.preventDefault()
    target.value = target.value === 'xiaowen' ? 'abo' : 'xiaowen'
  }
}
const toggle = (d: Drawer) => (drawer.value = drawer.value === d ? null : d)

/** 气泡跟着角色头顶走，但不能伸出舞台：按气泡自己的宽度把中心点夹在舞台里。 */
function clampX(x: number, el: HTMLElement | null) {
  const W = canvas.value?.clientWidth ?? 0
  const half = (el?.offsetWidth ?? 0) / 2 + 10
  return Math.min(Math.max(x, half), Math.max(half, W - half))
}
function track() {
  if (desk.value) {
    const a = desk.value.anchor('xiaowen'), b = desk.value.anchor('abo')
    pos.value = { xiaowen: { ...a, x: clampX(a.x, xwEl.value) }, abo: { ...b, x: clampX(b.x, aboEl.value) } }
  }
  raf = requestAnimationFrame(track)
}

onMounted(async () => {
  try {
    await load()
  } catch (e) {
    error.value = (e as Error).message
    return
  }
  await nextTick()
  if (canvas.value) {
    try {
      desk.value = createDesk(canvas.value, { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches })
      desk.value.setBoard(view.value!.title, `${SUBJECT_LABEL[view.value!.subject]} · ${GRADE_LABEL(view.value!.grade)}`)
      const lastX = [...turns.value].reverse().find((t) => t.who === 'xiaowen')
      setMood('xiaowen', lastX?.mood ?? 'idle')
      track()
    } catch {
      no3d.value = true
    }
  }
  // 新课：小问打招呼；隔了一段时间回来：小问按自己的记忆状态，主动问快忘了的那条
  run(() => buddy.open(id, onEvent))
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearTimeout(toastTimer)
  desk.value?.dispose()
})
</script>

<template>
  <div class="bd study">
    <header class="top">
      <RouterLink to="/" class="back" aria-label="回到书架"><Icon name="book" :stroke="2.4" /><span>书架</span></RouterLink>
      <div v-if="view" class="ttl">
        <span class="bd-sticker subj">{{ SUBJECT_LABEL[view.subject] }} · {{ GRADE_LABEL(view.grade) }}</span>
        <h1 class="bd-display">{{ view.title }}</h1>
        <span v-if="view.demo" class="demo">演示模式</span>
      </div>
      <div v-if="view" class="prog" role="img" :aria-label="`小问学会了 ${pct}%`">
        <BuddyFace who="xiaowen" :size="40" :mood="pct >= 100 ? 'happy' : moods.xiaowen" />
        <div>
          <span class="lbl">小问学会了</span>
          <span class="bd-meter big"><i :style="{ width: `${pct}%` }" /></span>
        </div>
        <b class="num bd-display">{{ pct }}<small>%</small></b>
      </div>
    </header>

    <section class="stage">
      <canvas v-show="!no3d" ref="canvas" class="desk" aria-hidden="true" />
      <div v-if="no3d" class="flat">
        <BuddyFace who="xiaowen" :size="140" :mood="moods.xiaowen" /><BuddyFace who="abo" :size="120" :mood="moods.abo" />
      </div>

      <div v-if="xwSay" ref="xwEl" class="bubble xw" :class="{ lead: speaker === 'xiaowen', pinned: no3d }"
        :style="no3d ? undefined : { left: `${pos.xiaowen.x}px`, top: `${pos.xiaowen.y}px` }" aria-live="polite">
        <span class="who">小问</span>
        <p>{{ xwSay.text }}<i v-if="xwSay.live" class="caret" /></p>
      </div>
      <div v-if="aboSay && !drawer" ref="aboEl" class="bubble abo" :class="{ lead: speaker === 'abo', pinned: no3d }"
        :style="no3d ? undefined : { left: `${pos.abo.x}px`, top: `${pos.abo.y}px` }" aria-live="polite">
        <span class="who">阿博<em v-if="aboSay.hintLevel" class="lv">提示 {{ aboSay.hintLevel }} 级 · {{ HINT_LEVEL_LABEL[aboSay.hintLevel] }}</em></span>
        <p>{{ aboSay.text }}<i v-if="aboSay.live" class="caret" /></p>
      </div>
      <div v-if="busy && !live && !no3d" class="thinking" aria-label="正在想"
        :style="{ left: `${(target === 'abo' ? pos.abo : pos.xiaowen).x}px`, top: `${(target === 'abo' ? pos.abo : pos.xiaowen).y - 18}px` }">
        <i /><i /><i />
      </div>

      <Transition name="pop">
        <div v-if="toast" :key="toast.text" :class="['toast', toast.kind]" role="status">
          <Icon :name="toast.kind === 'aha' ? 'bulb' : 'sparkle'" :size="22" :stroke="2.4" />{{ toast.text }}
        </div>
      </Transition>

      <ChessPanel v-if="chessOn" :lesson-id="id" :desk="desk" @close="chessClose" @say="chessSay" />

      <nav v-if="!chessOn" class="rail" aria-label="学习工具">
        <button :class="{ on: drawer === 'brain' }" :aria-pressed="drawer === 'brain'" @click="toggle('brain')"><Icon name="cpu" :stroke="2.2" /><span>小问的大脑</span><b v-if="wrongCount" class="dot">{{ wrongCount }}</b></button>
        <button :class="{ on: drawer === 'weak' }" :aria-pressed="drawer === 'weak'" @click="toggle('weak')"><Icon name="target" :stroke="2.2" /><span>我的薄弱点</span><b v-if="view?.weak.length" class="dot">{{ view.weak.length }}</b></button>
        <button :class="{ on: drawer === 'quiz' }" :aria-pressed="drawer === 'quiz'" @click="toggle('quiz')"><Icon name="check" :stroke="2.2" /><span>小测成绩</span></button>
        <button :class="{ on: drawer === 'log' }" :aria-pressed="drawer === 'log'" @click="toggle('log')"><Icon name="chat" :stroke="2.2" /><span>全部对话</span></button>
        <button class="abo-t" :class="{ on: drawer === 'abo' }" :aria-pressed="drawer === 'abo'" @click="toggle('abo')"><Icon name="sliders" :stroke="2.2" /><span>阿博的工具</span></button>
      </nav>

      <Transition name="drawer">
        <aside v-if="drawer && view && !chessOn" class="drawer bd-card" :class="{ wide: drawer === 'abo' }" :aria-label="DRAWER_TITLE[drawer]">
          <header>
            <h2 class="bd-display">{{ DRAWER_TITLE[drawer] }}</h2>
            <button class="bd-btn icon" aria-label="关上" @click="drawer = null"><Icon name="x" :stroke="2.6" /></button>
          </header>
          <div class="dbody">
            <template v-if="drawer === 'brain'">
              <p class="hint">小问只知道这些。实线是懂了的，红色虚线是想错了的，变淡的是快忘了的。每一条都记着是你哪句话教的，不复习会按遗忘曲线慢慢变淡。<RouterLink to="/memory">看全部记忆 →</RouterLink></p>
              <BrainMap :view="view" :flash="flash" />
              <ul class="beliefs">
                <li v-for="b in view.brain" :key="b.edge" :class="[b.state, { fading: b.fading }]">
                  <span class="st">{{ b.fading ? '快忘了' : b.state === 'right' ? '懂了' : b.state === 'wrong' ? '想错了' : '模糊' }}</span><span>{{ b.label }}</span>
                </li>
                <li v-if="!view.brain.length" class="none">小问还什么都不知道，从头讲吧。</li>
              </ul>
            </template>
            <template v-else-if="drawer === 'weak'">
              <p class="hint">阿博记下的：你讲错过、问过他、或者小问因此答错的地方。</p>
              <ul class="weak">
                <li v-for="w in view.weak" :key="w.edge">
                  <span class="bd-meter"><i :style="{ width: `${Math.round(w.level * 100)}%` }" /></span>
                  <p>{{ w.text }}</p>
                  <small><template v-if="w.wrong">讲错 {{ w.wrong }} 次 </template><template v-if="w.asked">问过阿博 {{ w.asked }} 次</template><template v-if="w.lastStuck"> · 卡在"{{ w.lastStuck }}"</template></small>
                </li>
                <li v-if="!view.weak.length" class="none">暂时没有。</li>
              </ul>
            </template>
            <template v-else-if="drawer === 'quiz'">
              <p class="hint">小问只凭你教给他的东西做题。他答错的地方，就是你还没讲清楚的地方。</p>
              <template v-if="lastQuiz">
                <div class="score"><b class="bd-display">{{ lastQuiz.score }}</b><span>分</span></div>
                <ol class="qs">
                  <li v-for="r in lastQuiz.results" :key="r.item" :class="r.correct ? 'ok' : 'no'">
                    <span class="mark" :aria-label="r.correct ? '答对' : '答错'">{{ r.correct ? '对' : '错' }}</span>
                    <p class="q">{{ r.q }}</p>
                    <p>小问答：<b>{{ r.answer || '不会' }}</b><template v-if="!r.correct"> · 正确答案：<b>{{ r.rightAnswer }}</b></template></p>
                    <p class="because">{{ r.because }}</p>
                    <p v-for="q in r.quotes.slice(0, 2)" :key="q.turn" class="quote">你在第 {{ q.turn }} 句说：「{{ q.text.slice(0, 40) }}」</p>
                  </li>
                </ol>
              </template>
              <p v-else class="none">还没考过。讲得差不多了，就点下面的"考考小问"。</p>
            </template>
            <AboTools v-else-if="drawer === 'abo'" :lesson-id="id" :subject="view.subject" :brain="view.brain" @busy="onAboBusy" />
            <template v-else>
              <ol class="log">
                <li v-for="t in turns" :key="t.n" :class="t.who">
                  <span class="nm">{{ name[t.who] }}<template v-if="t.who === 'user' && t.to === 'abo'"> → 阿博</template></span>
                  <p>{{ t.text }}</p>
                </li>
              </ol>
            </template>
          </div>
        </aside>
      </Transition>
    </section>

    <footer v-show="!chessOn" class="dock" :class="target">
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <div class="row">
        <div class="who-pick" role="radiogroup" aria-label="说给谁听">
          <button role="radio" :aria-checked="target === 'xiaowen'" :class="{ on: target === 'xiaowen' }" @click="pick('xiaowen')">
            <BuddyFace who="xiaowen" :size="30" :mood="moods.xiaowen" /><span>教小问</span>
          </button>
          <button role="radio" :aria-checked="target === 'abo'" :class="{ on: target === 'abo' }" @click="pick('abo')">
            <BuddyFace who="abo" :size="30" :mood="moods.abo" /><span>问阿博</span>
          </button>
        </div>
        <div class="compose">
          <p v-if="mine" class="mine"><span>我刚说：</span>{{ mine.text }}</p>
          <textarea ref="input" v-model="text" rows="1"
            :placeholder="target === 'xiaowen' ? '用你自己的话，讲给小问听……' : '哪里不会？问阿博，他会一步步提示你'"
            :aria-label="target === 'xiaowen' ? '讲给小问' : '问阿博'" @keydown="onKey" />
          <button class="mic" :class="{ rec: voice.state.value === 'recording' }" :aria-label="voice.state.value === 'recording' ? '说完了' : '语音输入'" @click="toggleMic">
            <Icon name="mic" :size="22" :stroke="2.4" />
          </button>
          <button class="send bd-btn" :class="target === 'abo' ? 'abo' : 'xw'" :disabled="!text.trim() && target === 'xiaowen'" @click="send">
            {{ busy && text.trim() ? '等他说完' : target === 'abo' ? '问阿博' : '讲给小问' }}
          </button>
        </div>
        <div class="acts">
          <button class="bd-btn ink sq" :disabled="busy || !view" @click="quiz"><Icon name="target" :stroke="2.4" /> 考考小问</button>
          <button class="bd-btn abo sq" :disabled="busy || !view" title="你、小问、阿博三人下飞行棋，停在问号格要答这一课的题" @click="openChess"><Icon name="flag" :stroke="2.4" /> 飞行棋</button>
          <button class="bd-btn sq" :disabled="busy || !view" title="今天学的会被巩固，没复习的会慢慢忘" @click="sleep"><Icon name="clock" :stroke="2.4" /> 睡一觉</button>
          <button class="bd-btn sq" :disabled="!view" title="阿博把题目做成可以调参数的解题模型，也能整理知识大纲" @click="drawer = 'abo'"><Icon name="sliders" :stroke="2.4" /> 阿博建模</button>
        </div>
      </div>
    </footer>

    <Confetti v-if="party && partyOn" :key="party" />
  </div>
</template>

<style scoped>
.study { height: 100vh; height: 100dvh; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; overflow: hidden; }

/* ---------- 顶栏 ---------- */
.top { display: flex; align-items: center; gap: 1.2rem; padding: 0.7rem clamp(0.8rem, 2.5vw, 2rem); }
.back {
  display: inline-flex; align-items: center; gap: 0.35em; font-weight: 800; color: var(--bd-ink); text-decoration: none; flex: none;
  border: var(--bd-line); border-radius: 999px; padding: 0.4em 0.9em; background: var(--bd-paper); box-shadow: var(--bd-shadow-sm);
  transition: transform 0.12s var(--bd-ease), box-shadow 0.12s var(--bd-ease);
}
.back:hover { transform: translate(-1px, -1px); box-shadow: 4px 4px 0 var(--bd-ink); }
.ttl { display: flex; align-items: center; gap: 0.7rem; min-width: 0; }
.ttl h1 { margin: 0; font-size: clamp(1.4rem, 2.6vw, 2.1rem); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.subj { background: var(--bd-ink); color: var(--bd-sun); flex: none; }
.demo { font-size: 0.75rem; font-weight: 700; padding: 0.15em 0.6em; border: 2px dashed var(--bd-ink); border-radius: 999px; flex: none; }
.prog {
  margin-left: auto; display: flex; align-items: center; gap: 0.6rem; flex: none; background: var(--bd-paper); border: var(--bd-line);
  border-radius: 999px; padding: 0.25rem 1rem 0.25rem 0.35rem; box-shadow: var(--bd-shadow-sm);
}
.prog .lbl { display: block; font-size: 0.72rem; font-weight: 700; color: var(--bd-ink-2); line-height: 1.2; }
.bd-meter.big { width: clamp(90px, 12vw, 170px); height: 14px; }
.prog b { font-size: 1.9rem; line-height: 1; min-width: 2.6ch; text-align: right; }
.prog small { font-size: 0.55em; }

/* ---------- 舞台 ---------- */
.stage { position: relative; margin: 0 clamp(0.5rem, 1.6vw, 1.4rem); border: var(--bd-line); border-radius: 26px; overflow: hidden; background: #ffe08a; box-shadow: var(--bd-shadow); }
.desk { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.flat { position: absolute; inset: 0; display: flex; align-items: flex-end; justify-content: center; gap: 18%; padding-bottom: 12%; }

.bubble {
  position: absolute; z-index: 3; width: max-content; max-width: min(380px, 38%); transform: translate(-50%, calc(-100% - 14px));
  background: #fff; border: var(--bd-line); border-radius: 22px; padding: 0.55rem 1rem 0.7rem; box-shadow: var(--bd-shadow-sm);
  transition: opacity 0.2s, box-shadow 0.2s, background 0.2s;
}
.bubble::after {
  content: ""; position: absolute; left: 50%; bottom: -13px; width: 22px; height: 22px; background: inherit;
  border-right: var(--bd-line); border-bottom: var(--bd-line); transform: translateX(-50%) rotate(45deg); border-bottom-right-radius: 5px;
}
.bubble:not(.lead) { opacity: 0.78; }
.bubble.lead { box-shadow: var(--bd-shadow); z-index: 4; }
.bubble.xw.lead { background: var(--bd-xw-soft); }
.bubble.abo.lead { background: var(--bd-abo-soft); }
.bubble.pinned { top: 1rem; transform: none; }
.bubble.pinned.xw { left: 1rem; }
.bubble.pinned.abo { right: 4.6rem; }
.bubble.pinned::after { display: none; }
.bubble .who { display: flex; align-items: center; gap: 0.5em; font: 800 0.78rem var(--font); letter-spacing: 0.05em; margin-bottom: 0.15rem; }
.bubble.xw .who { color: #b8480c; }
.bubble.abo .who { color: #1f45c2; }
.lv { font-style: normal; font-weight: 700; color: #fff; background: var(--bd-abo); border-radius: 999px; padding: 0.05em 0.55em; letter-spacing: 0; }
.bubble p { margin: 0; font-size: clamp(1rem, 1.35vw, 1.18rem); font-weight: 600; line-height: 1.5; max-height: 9em; overflow-y: auto; }
.caret { display: inline-block; width: 3px; height: 1.05em; background: currentColor; vertical-align: -0.15em; margin-left: 3px; animation: blink-caret 0.9s steps(1) infinite; }
.thinking { position: absolute; z-index: 5; transform: translate(-50%, -100%); display: flex; gap: 6px; background: #fff; border: var(--bd-line); border-radius: 999px; padding: 0.55rem 0.8rem; box-shadow: var(--bd-shadow-sm); }
.thinking i { width: 9px; height: 9px; border-radius: 50%; background: var(--bd-ink); animation: dot 1s var(--bd-ease) infinite; }
.thinking i:nth-child(2) { animation-delay: 0.15s; }
.thinking i:nth-child(3) { animation-delay: 0.3s; }
@keyframes dot { 0%, 100% { transform: translateY(0); opacity: 0.4; } 40% { transform: translateY(-5px); opacity: 1; } }

.toast {
  position: absolute; z-index: 6; left: 50%; bottom: 1.1rem; translate: -50% 0; display: flex; align-items: center; gap: 0.5rem; white-space: nowrap;
  font: 800 clamp(1rem, 1.6vw, 1.25rem) var(--font); padding: 0.6rem 1.2rem; border: var(--bd-line); border-radius: 999px; background: var(--bd-paper); box-shadow: var(--bd-shadow);
}
.toast.aha { background: var(--bd-mint); color: #fff; }
.pop-enter-active { animation: bd-pop 0.42s var(--bd-spring); }
.pop-leave-active { transition: opacity 0.2s; }
.pop-leave-to { opacity: 0; }

.rail { position: absolute; z-index: 7; right: 0.8rem; top: 50%; translate: 0 -50%; display: grid; gap: 0.55rem; justify-items: end; }
.rail button {
  position: relative; display: flex; align-items: center; gap: 0.5rem; width: 50px; height: 50px; padding: 0 13px; overflow: hidden; cursor: pointer;
  border: var(--bd-line); border-radius: 999px; background: var(--bd-paper); color: var(--bd-ink); box-shadow: var(--bd-shadow-sm); font: 800 0.9rem var(--font);
  transition: width 0.22s var(--bd-ease), background 0.15s; white-space: nowrap;
}
.rail button span { opacity: 0; transition: opacity 0.15s; }
.rail button:hover, .rail button:focus-visible { width: 150px; }
.rail button:hover span, .rail button:focus-visible span { opacity: 1; }
.rail button.on { background: var(--bd-ink); color: var(--bd-sun); }
.rail button.abo-t { background: var(--bd-abo-soft); }
.rail button.abo-t.on { background: var(--bd-abo); color: #fff; }
.rail .dot { position: absolute; left: 30px; top: 3px; min-width: 19px; height: 19px; border-radius: 999px; background: var(--bd-red); color: #fff; font-size: 0.68rem; display: grid; place-items: center; border: 2px solid var(--bd-ink); padding: 0 3px; }

.drawer { position: absolute; z-index: 8; top: 0.8rem; bottom: 0.8rem; right: 4.6rem; width: min(400px, calc(100% - 6rem)); display: flex; flex-direction: column; overflow: hidden; }
/* 解题模型有滑块、步骤和曲线，抽屉开宽一点 */
.drawer.wide { width: min(560px, calc(100% - 6rem)); }
.drawer header { display: flex; align-items: center; justify-content: space-between; padding: 0.7rem 0.8rem 0.6rem 1.1rem; border-bottom: var(--bd-line); background: var(--bd-sun-2); }
.drawer h2 { margin: 0; font-size: 1.5rem; }
.dbody { flex: 1; overflow-y: auto; padding: 0.9rem 1.1rem 1.2rem; }
.drawer-enter-active, .drawer-leave-active { transition: transform 0.26s var(--bd-ease), opacity 0.2s; }
.drawer-enter-from, .drawer-leave-to { transform: translateX(30px); opacity: 0; }
.hint { margin: 0 0 0.6rem; font-size: 0.85rem; color: var(--bd-ink-2); font-weight: 500; }
.none { color: var(--bd-ink-2); }
.beliefs, .weak, .qs, .log { list-style: none; margin: 0.6rem 0 0; padding: 0; display: grid; gap: 0.55rem; }
.beliefs li { display: flex; gap: 0.5rem; align-items: baseline; font-weight: 600; font-size: 0.92rem; }
.beliefs .st { flex: none; font-size: 0.72rem; font-weight: 800; padding: 0.1em 0.55em; border: 2px solid var(--bd-ink); border-radius: 999px; }
.beliefs .right .st { background: var(--bd-mint); color: #fff; }
.beliefs .wrong .st { background: var(--bd-red); color: #fff; }
.beliefs .wrong > span:last-child { color: #c42a1f; text-decoration: underline wavy var(--bd-red) 1.5px; text-underline-offset: 4px; }
.beliefs .vague .st { background: #fff; border-style: dashed; }
.beliefs .fading { opacity: 0.45; }
.weak li { border: var(--bd-line-thin); border-radius: var(--bd-r-sm); padding: 0.6rem 0.75rem; background: #fff; }
.weak .bd-meter { width: 100%; height: 10px; }
.weak .bd-meter > i { background: var(--bd-red); }
.weak p { margin: 0.4rem 0 0.15rem; font-weight: 700; }
.weak small { color: var(--bd-ink-2); font-weight: 600; }
.score { display: flex; align-items: baseline; gap: 0.3rem; margin: 0.2rem 0 0.4rem; }
.score b { font-size: 4.2rem; line-height: 1; }
.score span { font-weight: 800; font-size: 1.2rem; }
.qs li { position: relative; border: var(--bd-line-thin); border-radius: var(--bd-r-sm); padding: 0.65rem 0.8rem 0.65rem 3rem; background: #fff; }
.qs .mark { position: absolute; left: 0.6rem; top: 0.65rem; width: 1.9rem; height: 1.9rem; display: grid; place-items: center; border-radius: 50%; border: var(--bd-line-thin); font-weight: 900; color: #fff; }
.qs .ok .mark { background: var(--bd-mint); }
.qs .no .mark { background: var(--bd-red); }
.qs p { margin: 0.12rem 0; font-size: 0.9rem; }
.qs .q { font-weight: 800; }
.because { color: var(--bd-ink-2); }
.quote { color: #1f45c2; font-weight: 600; }
.log li { display: grid; gap: 0.15rem; }
.log .nm { font-size: 0.72rem; font-weight: 800; color: var(--bd-ink-2); }
.log p { margin: 0; padding: 0.5em 0.8em; border: var(--bd-line-thin); border-radius: 14px; background: #fff; font-size: 0.92rem; }
.log .xiaowen p { background: var(--bd-xw-soft); }
.log .abo p { background: var(--bd-abo-soft); }
.log .user { justify-items: end; }
.log .user p { background: var(--bd-ink); color: #fff; }

/* ---------- 底部输入 ---------- */
.dock { padding: 1.5rem clamp(0.5rem, 1.6vw, 1.4rem) 0.9rem; }
.dock .err { margin: -0.8rem 0 0.6rem; color: #c42a1f; font-weight: 800; }
.row { display: flex; align-items: stretch; gap: 0.8rem; }
.who-pick { display: grid; gap: 0.4rem; flex: none; }
.who-pick button {
  display: flex; align-items: center; gap: 0.45rem; padding: 0.3rem 1rem 0.3rem 0.4rem; border: var(--bd-line); border-radius: 999px; cursor: pointer;
  background: var(--bd-paper); color: var(--bd-ink); font: 800 0.95rem var(--font); transition: background 0.15s, box-shadow 0.12s, transform 0.12s;
}
.who-pick button:hover { transform: translate(-1px, -1px); box-shadow: 3px 3px 0 var(--bd-ink); }
.who-pick button.on { box-shadow: var(--bd-shadow-sm); }
.who-pick button.on:first-child { background: var(--bd-xw); color: #fff; }
.who-pick button.on:last-child { background: var(--bd-abo); color: #fff; }
.compose {
  flex: 1; min-width: 0; position: relative; display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.45rem 0.45rem 1.1rem;
  border: var(--bd-line); border-radius: 22px; background: #fff; transition: box-shadow 0.2s;
}
.dock.xiaowen .compose { box-shadow: 6px 6px 0 var(--bd-xw); }
.dock.abo .compose { box-shadow: 6px 6px 0 var(--bd-abo); }
.mine { position: absolute; left: 1rem; right: 1rem; top: -1.55rem; margin: 0; font-size: 0.8rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--bd-ink-2); }
.mine span { font-weight: 800; color: var(--bd-ink); }
.compose textarea {
  flex: 1; min-width: 0; resize: none; border: 0; outline: none; background: transparent; font: 600 clamp(1rem, 1.3vw, 1.15rem)/1.5 var(--font); color: var(--bd-ink);
  max-height: 6.5em; field-sizing: content; padding: 0.35rem 0;
}
.compose textarea::placeholder { color: var(--bd-ink-3); }
.mic { flex: none; width: 46px; height: 46px; border-radius: 50%; border: var(--bd-line-thin); background: var(--bd-paper); display: grid; place-items: center; cursor: pointer; color: var(--bd-ink); }
.mic.rec { background: var(--bd-red); color: #fff; animation: bd-wobble 0.6s infinite; }
.send { flex: none; height: 50px; font-size: 1.05rem; }
.acts { display: grid; grid-template-columns: repeat(3, auto); gap: 0.4rem; flex: none; }
.acts .bd-btn:first-child { grid-column: 1 / -1; }
.acts .bd-btn { justify-content: flex-start; padding: 0.5em 0.85em; font-size: 0.92rem; }

@media (max-width: 600px) {
  .top { display: grid; grid-template-columns: auto 1fr auto; gap: 0.5rem; padding: 0.5rem 0.6rem; }
  .ttl { grid-column: 2; }
  .ttl h1 { font-size: 1.2rem; }
  .ttl .subj, .ttl .demo { display: none; }
  .prog { grid-column: 3; padding: 0.15rem 0.55rem 0.15rem 0.2rem; gap: 0.35rem; }
  .prog :deep(svg) { width: 28px; height: 28px; }
  .bd-meter.big { width: 56px; height: 11px; }
  .prog b { font-size: 1.3rem; }
  .bubble { max-width: 58%; }
  .bubble p { font-size: 0.88rem; max-height: 5.4em; }
  .bubble .who { font-size: 0.7rem; }
  .lv { font-size: 0.62rem; }
}
@media (max-width: 900px) {
  .top { gap: 0.6rem; flex-wrap: wrap; }
  .prog { padding-right: 0.7rem; }
  .prog .lbl, .back span { display: none; }
  .bubble { max-width: min(260px, 46%); padding: 0.45rem 0.75rem 0.55rem; }
  .bubble p { font-size: 0.95rem; max-height: 6em; }
  .row { flex-wrap: wrap; }
  .who-pick { grid-auto-flow: column; width: 100%; }
  .who-pick button { justify-content: center; }
  .compose { order: 3; flex-basis: 100%; }
  .acts { grid-template-columns: repeat(4, 1fr); width: 100%; order: 2; }
  .acts .bd-btn:first-child { grid-column: auto; }
  .acts .bd-btn:first-child { grid-column: auto; }
  .acts .bd-btn { justify-content: center; }
  .mine { display: none; }
  .dock { padding-top: 0.8rem; }
  .rail { top: auto; bottom: 0.7rem; right: 0.7rem; translate: none; grid-auto-flow: column; }
  .rail button:hover, .rail button:focus-visible { width: 50px; }
  .rail button span { display: none; }
  .toast { bottom: 4.6rem; }
  .drawer { right: 0.6rem; left: 0.6rem; width: auto; bottom: 4.4rem; }
}
@media (prefers-reduced-motion: reduce) {
  .pop-enter-active, .mic.rec, .thinking i { animation: none; }
}
</style>
