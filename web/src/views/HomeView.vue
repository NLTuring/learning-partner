<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { VERDICT_LABEL, type ConceptSummary, type Mood } from '@shared/types'
import { api } from '../api'
import Icon from '../components/Icon.vue'
import LessonDemo from '../components/LessonDemo.vue'
import { VERDICT_COLOR } from '../components/verdict'
import Xiaowen from '../components/Xiaowen.vue'
import { duePlans, nextPlan, relDay } from '../composables/schedule'
import { sfx } from '../composables/sfx'

const router = useRouter()
const concept = ref('')
const focused = ref(false)
const shake = ref(false)
const list = ref<ConceptSummary[]>([])
const input = ref<HTMLInputElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const look = ref<{ x: number; y: number } | null>(null)

const INDEX = [
  { sub: '生物', items: ['光合作用', '细胞呼吸'] },
  { sub: '机器学习', items: ['梯度下降', '过拟合'] },
  { sub: '经济学', items: ['供求关系', '边际效用递减'] },
  { sub: '计算机网络', items: ['TCP 三次握手', 'DNS 解析'] },
]
const WHY = [
  { n: 1, t: '解释深度错觉', d: '人们普遍高估自己对机制的理解，直到被要求一步步讲出来，才发现中间是空的。', src: 'Rozenblit & Keil, 2002' },
  { n: 2, t: '自我解释效应', d: '主动给自己讲一遍，比反复阅读学得更牢。所以小问只问，不替你讲。', src: 'Chi 等, 1994' },
  { n: 3, t: '提取与间隔', d: '隔几天再凭记忆讲一遍，记得最久。讲完的概念会按结果排进复讲。', src: 'Roediger & Karpicke, 2006' },
]

const typed = computed(() => concept.value.trim())
const mood = computed<Mood>(() => (typed.value ? 'curious' : focused.value ? 'listening' : 'idle'))
const bubble = computed(() => {
  const c = typed.value
  if (c.length > 14) return { k: 'long', t: '这个名字好长……能挑其中一小块讲吗？' }
  if (c) return { k: 'typed', t: `「${c}」？我完全不懂，你讲给我听！` }
  if (focused.value) return { k: 'focus', t: '嗯嗯，我听着。' }
  return { k: 'idle', t: '今天想教我什么？' }
})
const due = computed(() => duePlans(list.value).slice(0, 4))
const upcoming = computed(() => (due.value.length ? null : nextPlan(list.value)))
const recent = computed(() => list.value.slice(0, 6))
const latest = (c: ConceptSummary) => c.sessions[c.sessions.length - 1]
const linkOf = (c: ConceptSummary) => (latest(c).verdict ? `/report/${latest(c).id}` : `/session/${latest(c).id}`)

function go(c = typed.value) {
  if (!c) {
    shake.value = true
    input.value?.focus()
    setTimeout(() => (shake.value = false), 450)
    return
  }
  sfx.pop()
  router.push({ path: '/setup', query: { concept: c } })
}
function tryIt() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
  setTimeout(() => input.value?.focus({ preventScroll: true }), 350)
}
const retake = (id: string) => router.push({ path: `/report/${id}`, query: { retake: '1' } })

let raf = 0
function onPointer(e: PointerEvent) {
  if (raf || focused.value) return
  raf = requestAnimationFrame(() => {
    raf = 0
    const r = stage.value?.getBoundingClientRect()
    if (!r) return
    look.value = { x: (e.clientX - (r.left + r.width / 2)) / 360, y: (e.clientY - (r.top + r.height * 0.55)) / 300 }
  })
}
async function onFocus() {
  focused.value = true
  await nextTick()
  const a = stage.value?.getBoundingClientRect()
  const b = input.value?.getBoundingClientRect()
  if (a && b) look.value = { x: (b.left + 40 - (a.left + a.width / 2)) / 200, y: (b.top - (a.top + a.height * 0.55)) / 160 }
}
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
onMounted(async () => {
  if (!reduce) window.addEventListener('pointermove', onPointer, { passive: true })
  list.value = await api.concepts().catch(() => [])
})
onUnmounted(() => {
  window.removeEventListener('pointermove', onPointer)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <main class="home">
    <section class="hero wrap">
      <div ref="stage" class="stage">
        <Transition name="bub" mode="out-in">
          <p :key="bubble.k" class="bubble hand" aria-live="polite">{{ bubble.t }}</p>
        </Transition>
        <Xiaowen :mood="mood" :size="240" :look="look" />
      </div>
      <div class="pitch">
        <p class="kicker">费曼学习法 · 讲给一个不懂的人听</p>
        <h1>以为懂了？<br /><span class="stamp">讲一遍</span>就知道。</h1>
        <p class="lead">小问是个什么都不懂的学生。你讲，它听；哪一步没讲清，它就顺着你的原话追问。讲完你会拿到一份红笔批改过的讲稿。</p>
        <form class="fill" :class="{ shake }" @submit.prevent="go()">
          <label for="concept">我刚学了</label>
          <input id="concept" ref="input" v-model="concept" class="blank hand" maxlength="40" placeholder="一个概念" autocomplete="off"
            @focus="onFocus" @blur="focused = false; look = null" />
          <span>，想讲给你听</span>
          <button class="btn btn-primary btn-lg go">开讲 <Icon name="arrow-r" /></button>
        </form>
        <div class="index">
          <div v-for="g in INDEX" :key="g.sub" class="sub">
            <small>{{ g.sub }}</small>
            <button v-for="s in g.items" :key="s" type="button" class="pick" @click="go(s)">{{ s }}</button>
          </div>
          <div class="sub big">
            <small>太大了会怎样？</small>
            <button type="button" class="pick" @click="go('机器学习')">机器学习</button>
          </div>
        </div>
      </div>
    </section>

    <section v-if="due.length || upcoming" v-reveal class="due wrap">
      <header class="sec">
        <h2><Icon name="calendar" :size="22" /> 今天该复讲的</h2>
        <p class="muted">隔几天凭记忆再讲一遍，比讲完马上重讲记得牢。按上次的结果排：讲得越好，隔得越久。</p>
      </header>
      <ol v-if="due.length" class="duelist">
        <li v-for="(p, i) in due" :key="p.concept.key" v-reveal="i" :style="{ '--c': VERDICT_COLOR[p.last.verdict ?? 'none'] }">
          <div class="dl">
            <b class="serif">{{ p.concept.concept }}</b>
            <small>上次 {{ relDay(p.last.createdAt) }} · {{ p.last.verdict ? VERDICT_LABEL[p.last.verdict] : '' }}<template v-if="p.last.total != null"> · {{ p.last.total }} 分</template></small>
          </div>
          <span v-if="p.overdue > 0" class="late">晚了 {{ p.overdue }} 天</span>
          <button class="btn btn-sm" @click="retake(p.last.id)">只讲薄弱点 <Icon name="arrow-r" :size="15" /></button>
        </li>
      </ol>
      <p v-else-if="upcoming" class="calm">今天没有要复讲的。下一个是「{{ upcoming.concept.concept }}」，{{ relDay(upcoming.due) }}。</p>
    </section>

    <section v-reveal class="wrap demo-sec">
      <LessonDemo @try="tryIt" />
    </section>

    <section class="why wrap">
      <blockquote v-reveal class="quote serif">“看懂了”和“讲得出来”之间，隔着好几步。</blockquote>
      <ol class="refs">
        <li v-for="(w, i) in WHY" :key="w.n" v-reveal="i + 1">
          <span class="n tnum">{{ w.n }}</span>
          <div><b>{{ w.t }}</b><p>{{ w.d }}</p><cite>{{ w.src }}</cite></div>
        </li>
      </ol>
    </section>

    <section v-if="recent.length" v-reveal class="recent wrap">
      <header class="sec row">
        <h2><Icon name="book" :size="22" /> 最近讲过</h2>
        <RouterLink to="/shelf" class="more">全部在书架上 <Icon name="arrow-r" :size="15" /></RouterLink>
      </header>
      <div class="cards">
        <RouterLink v-for="(c, i) in recent" :key="c.key" v-reveal="i" :to="linkOf(c)" class="idx"
          :style="{ '--c': VERDICT_COLOR[latest(c).verdict ?? 'none'] }">
          <b class="serif">{{ c.concept }}</b>
          <span class="v">{{ latest(c).verdict ? VERDICT_LABEL[latest(c).verdict!] : '还没讲完' }}</span>
          <span v-if="latest(c).total != null" class="score tnum">{{ latest(c).total }}</span>
          <small>{{ relDay(latest(c).createdAt) }} · 讲过 {{ c.sessions.length }} 次</small>
        </RouterLink>
      </div>
    </section>

    <footer class="foot wrap muted">小问和评审老师都是 AI。报告里的每条批评都引用你的原话，觉得判错了可以申诉。记录只存在运行本服务的电脑上。</footer>
  </main>
</template>
<style scoped>
.home { padding-bottom: 3rem; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 0 1.4rem; }
.hero { display: grid; grid-template-columns: 300px 1fr; gap: 3rem; align-items: center; padding-top: 3rem; padding-bottom: 3.5rem; }
.stage {
  display: flex; flex-direction: column; align-items: center; padding: 1.2rem 1rem 0.6rem;
  background: var(--card); border: var(--border); border-radius: 28px; box-shadow: var(--shadow); transform: rotate(-1.5deg);
}
.bubble {
  position: relative; margin: 0 0 0.8rem; padding: 0.55em 1.05em; min-height: 2.7em; max-width: 17em; text-align: center;
  background: var(--card); border: 2px solid var(--ink); border-radius: 16px; font-size: 1.12rem; line-height: 1.5;
}
.bubble::after {
  content: ""; position: absolute; left: 50%; bottom: -9px; width: 14px; height: 14px; background: var(--card);
  border-right: 2px solid var(--ink); border-bottom: 2px solid var(--ink); transform: translateX(-50%) rotate(45deg);
}
.bub-enter-active { transition: opacity 0.22s var(--ease), transform 0.35s var(--spring); }
.bub-leave-active { transition: opacity 0.1s; }
.bub-enter-from { opacity: 0; transform: translateY(6px) scale(0.96); }
.bub-leave-to { opacity: 0; }
.pitch h1 { font-size: clamp(2.6rem, 6vw, 4.2rem); line-height: 1.2; margin: 0.6rem 0 0.9rem; letter-spacing: 0.02em; }
.lead { font-size: 1.08rem; max-width: 33em; color: var(--ink-2); margin: 0; }
.fill { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.35rem; font-size: 1.35rem; font-weight: 700; margin: 1.7rem 0 1.3rem; }
.fill.shake .blank { animation: shake 0.42s; }
.blank {
  font-size: 1.55rem; border: none; border-bottom: 2.5px solid var(--ink); background: transparent; outline: none; border-radius: 0;
  padding: 0 0.25em; min-width: 6em; width: 7em; field-sizing: content; max-width: 12em; text-align: center; transition: background 0.2s;
}
.blank::placeholder { color: var(--ink-3); }
.blank:focus { background: linear-gradient(transparent 55%, var(--hl-soft) 55%); }
.go { margin-left: 0.7rem; align-self: center; }
.index { display: flex; flex-wrap: wrap; gap: 0.5rem 1.6rem; }
.sub { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.15rem 0.7rem; }
.sub small { width: 100%; font-size: 0.72rem; letter-spacing: 0.12em; color: var(--ink-3); }
.pick {
  border: none; background: none; padding: 0; cursor: pointer; font-weight: 600; color: var(--ink);
  background-image: linear-gradient(var(--hl-soft), var(--hl-soft)); background-repeat: no-repeat; background-position: 0 88%; background-size: 0% 40%;
  transition: background-size 0.3s var(--ease); border-bottom: 1px dashed var(--ink-3);
}
.pick:hover, .pick:focus-visible { background-size: 100% 40%; border-bottom-color: transparent; }
.big .pick { color: var(--ink-2); }

.sec { margin-bottom: 1rem; }
.sec h2 { display: flex; align-items: center; gap: 0.45rem; font-size: 1.45rem; margin: 0; }
.sec p { margin: 0.25rem 0 0; max-width: 40em; }
.sec.row { justify-content: space-between; }
.more { display: inline-flex; align-items: center; gap: 0.3em; font-weight: 600; text-decoration: none; color: var(--ink-2); }
.more:hover { color: var(--ink); }

.due { margin-bottom: 4rem; }
.duelist { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 0.8rem; }
.duelist li {
  display: flex; align-items: center; gap: 0.8rem; flex-wrap: wrap; padding: 0.8rem 1rem; background: var(--card); border: var(--hair);
  border-left: 4px solid var(--c); border-radius: 4px 10px 10px 4px; box-shadow: var(--shadow-sm);
}
.dl { display: grid; flex: 1; min-width: 9em; }
.dl b { font-size: 1.12rem; }
.dl small { color: var(--ink-2); }
.late { font-size: 0.75rem; color: var(--red); font-weight: 700; }
.calm { margin: 0; padding: 0.8rem 1rem; border: 2px dashed var(--ink-3); border-radius: 10px; color: var(--ink-2); }

.demo-sec { margin-bottom: 4.5rem; }

.why { display: grid; grid-template-columns: 1fr 1.15fr; gap: 3rem; align-items: start; margin-bottom: 4.5rem; }
.quote { margin: 0; font-size: clamp(1.6rem, 3.2vw, 2.3rem); line-height: 1.45; position: relative; padding-top: 1.4rem; }
.quote::before { content: ""; position: absolute; top: 0; left: 0; width: 3rem; height: 4px; background: var(--red); }
.refs { list-style: none; margin: 0; padding: 0; display: grid; gap: 1.1rem; }
.refs li { display: grid; grid-template-columns: 2rem 1fr; gap: 0.6rem; padding-bottom: 1.1rem; border-bottom: 1px dashed var(--rule); }
.refs li:last-child { border-bottom: none; padding-bottom: 0; }
.n { font-family: var(--serif); font-size: 1.5rem; line-height: 1.1; color: var(--red); }
.refs b { font-size: 1.02rem; }
.refs p { margin: 0.15rem 0 0.2rem; color: var(--ink-2); }
.refs cite { font-size: 0.78rem; color: var(--ink-3); font-style: normal; letter-spacing: 0.02em; }

.recent { margin-bottom: 3rem; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.9rem; }
.idx {
  position: relative; display: grid; gap: 0.1rem; padding: 0.85rem 1rem 0.8rem; text-decoration: none; background: var(--card);
  border: var(--hair); border-radius: 4px; box-shadow: var(--shadow-sm); transition: transform 0.2s var(--ease), box-shadow 0.2s var(--ease);
  background-image: linear-gradient(transparent 2.5rem, rgba(200, 67, 47, 0.35) 2.5rem, rgba(200, 67, 47, 0.35) calc(2.5rem + 1px), transparent calc(2.5rem + 1px));
}
.idx:hover { transform: translateY(-3px); box-shadow: var(--shadow); }
.idx b { font-size: 1.1rem; padding-right: 2.6rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 0.35rem; }
.v { color: var(--c); font-weight: 700; font-size: 0.88rem; }
.score { position: absolute; top: 0.55rem; right: 0.9rem; font-family: var(--serif); font-size: 1.5rem; color: var(--c); }
.idx small { color: var(--ink-3); }
.foot { font-size: 0.8rem; border-top: 1px dashed var(--rule); padding-top: 1.2rem; text-align: center; }

@keyframes shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-6px); } 40% { transform: translateX(5px); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }
@media (max-width: 860px) {
  .why { grid-template-columns: 1fr; gap: 1.5rem; }
}
@media (max-width: 760px) {
  .hero { grid-template-columns: 1fr; gap: 0.6rem; padding-top: 1.4rem; text-align: center; }
  .stage :deep(svg) { width: 160px; height: 160px; }
  .lead { margin: 0 auto; }
  .fill { justify-content: center; font-size: 1.1rem; }
  .blank { font-size: 1.25rem; width: 5.5em; min-width: 5em; }
  .go { flex-basis: 100%; margin: 0.8rem 0 0; }
  .index { display: grid; grid-template-columns: 1fr 1fr; gap: 0.7rem 1rem; text-align: left; max-width: 22rem; margin: 0 auto; }
  .sub { gap: 0.1rem 0.6rem; }
}
</style>
