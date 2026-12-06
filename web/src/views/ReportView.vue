<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PERSONAS, type CreateSessionBody, type PublicSession, type Report } from '@shared/types'
import { api } from '../api'
import ChatBubble from '../components/ChatBubble.vue'
import Confetti from '../components/Confetti.vue'
import FlipCard from '../components/FlipCard.vue'
import Icon from '../components/Icon.vue'
import type { IconName } from '../components/icons'
import ReportHero from '../components/ReportHero.vue'
import ReportItem from '../components/ReportItem.vue'
import type { Kind } from '../components/reportKinds'
import SelfRating from '../components/SelfRating.vue'
import StarMap from '../components/StarMap.vue'
import { sfx } from '../composables/sfx'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const s = ref<PublicSession | null>(null)
const error = ref('')
const party = ref(false)
const showTranscript = ref(false)
const rating = ref(false)
const flash = ref(0)
const active = ref<Kind | ''>('')
const r = computed(() => s.value?.report ?? null)
const GROUPS: { kind: Kind; key: keyof Report; title: string; icon: IconName; color: string; hint: string }[] = [
  { kind: 'error', key: 'errors', title: '讲错的地方', icon: 'cross', color: 'var(--red)', hint: '顺着这些说法往下推，会得出错误的结论。' },
  { kind: 'skipped', key: 'skipped', title: '跳过的步骤', icon: 'bridge', color: 'var(--amber)', hint: '你知道中间怎么回事，但没讲出来，小白会卡住。' },
  { kind: 'unclear', key: 'unclear', title: '没讲清的地方', icon: 'fog', color: 'var(--blue)', hint: '术语没解释、说得含糊、缺例子。' },
  { kind: 'missing', key: 'missing', title: '漏讲的要点', icon: 'puzzle', color: 'var(--ink-2)', hint: '超出这次学习范围的，可以点"不在本次范围"。' },
  { kind: 'fixed', key: 'selfCorrected', title: '被追问后改正了', icon: 'wrench', color: 'var(--green)', hint: '能自己发现并改正，这很难得。' },
  { kind: 'gap', key: 'gaps', title: '待查缺口', icon: 'search', color: 'var(--violet)', hint: '你坦白不确定的地方，不扣分。' },
  { kind: 'strength', key: 'strengths', title: '讲得好的地方', icon: 'star', color: 'var(--green)', hint: '' },
]
const groups = computed(() => GROUPS.map((g) => ({ ...g, items: (r.value?.[g.key] ?? []) as { id: string }[] })).filter((g) => g.items.length))
const live = (x: { dispute?: { status: string } }) => x.dispute?.status !== 'retracted'
const weak = computed(() => {
  const x = r.value
  return x ? x.errors.filter(live).length + x.skipped.filter((k) => live(k) && !k.filled).length + x.unclear.filter(live).length + x.gaps.length : 0
})

let raf = 0
/** 目录高亮：最后一个顶边已经越过目录下沿的分组。 */
function syncActive() {
  raf = 0
  const els = [...document.querySelectorAll<HTMLElement>('.group[data-kind]')]
  const first = els[0]
  if (!first || first.getBoundingClientRect().top > window.innerHeight * 0.6) return void (active.value = '')
  let cur = first
  for (const el of els) if (el.getBoundingClientRect().top <= 170) cur = el
  active.value = cur.dataset.kind as Kind
}
const onScroll = () => { raf ||= requestAnimationFrame(syncActive) }
function goGroup(k: Kind) {
  document.getElementById(`g-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onMounted(async () => {
  try {
    s.value = await api.get(id)
  } catch (e) {
    error.value = (e as Error).message
    return
  }
  if (!s.value.report) return router.replace(`/session/${id}`)
  setTimeout(sfx.stamp, 450)
  if (s.value.report.verdict === 'clear') party.value = true
  if (route.query.retake) {
    rating.value = true
    router.replace({ query: {} })
  }
  await nextTick()
  window.addEventListener('scroll', onScroll, { passive: true })
  syncActive()
})
onUnmounted(() => {
  window.removeEventListener('scroll', onScroll)
  cancelAnimationFrame(raf)
})

async function jump(n: number) {
  showTranscript.value = true
  await nextTick()
  document.getElementById(`turn-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  flash.value = n
  setTimeout(() => (flash.value = 0), 1800)
}
async function retake(selfRating: number) {
  rating.value = false
  const cur = s.value!
  const body: CreateSessionBody = {
    concept: cur.concept, depth: cur.depth, persona: cur.persona, mode: cur.mode, duration: 5, selfRating, retakeOf: cur.id,
  }
  try {
    const { id: nid } = await api.create(body)
    sessionStorage.setItem(`feynman.setup.${nid}`, JSON.stringify(body))
    router.push(`/session/${nid}`)
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>

<template>
  <main class="page report">
    <p v-if="error" class="card err"><Icon name="alert" /> {{ error }} <RouterLink to="/">回首页</RouterLink></p>
    <template v-if="s && r">
      <article class="sheet">
        <ReportHero :s="s" :r="r" />
        <p v-for="n in r.notes" :key="n" class="note-line"><Icon name="pin" :size="15" /> {{ n }}</p>

        <nav v-if="groups.length" class="toc" aria-label="批注目录">
          <span class="lbl">批注</span>
          <button v-for="g in groups" :key="g.kind" :class="{ on: active === g.kind }" :style="{ '--g': g.color }" @click="goGroup(g.kind)">
            <Icon :name="g.icon" :size="15" :stroke="2.2" /> {{ g.title }} <b class="tnum">{{ g.items.length }}</b>
          </button>
        </nav>

        <section v-for="g in groups" :id="`g-${g.kind}`" :key="g.key" v-reveal class="group" :data-kind="g.kind" :style="{ '--g': g.color }">
          <h2><span class="gi"><Icon :name="g.icon" :size="18" :stroke="2.3" /></span>{{ g.title }} <span class="count tnum">{{ g.items.length }}</span></h2>
          <p v-if="g.hint" class="muted hint">{{ g.hint }}</p>
          <div class="items">
            <ReportItem v-for="it in g.items" :key="it.id" :kind="g.kind" :item="it" :session-id="id" @jump="jump" @updated="(x) => (s = x)" />
          </div>
        </section>
        <p v-if="!groups.length" class="empty">这次没发现问题，也没找到可以引用的原话。可以换个更较真的学生再讲一次。</p>

        <section v-reveal class="next">
          <h2>下一步</h2>
          <ol>
            <li v-for="n in r.nextSteps" :key="n">{{ n }}</li>
          </ol>
          <div class="row">
            <button class="btn btn-primary btn-lg" @click="rating = true">
              <Icon :name="weak ? 'target' : 'refresh'" />
              {{ weak ? `只讲薄弱点 · 5 分钟 · ${weak} 处` : '再讲一次 · 5 分钟' }}
            </button>
            <RouterLink :to="{ path: '/setup', query: { concept: s.concept } }" class="btn">换个学生讲</RouterLink>
          </div>
        </section>

        <section v-if="r.reviewCard" v-reveal class="card-wrap">
          <h2><Icon name="cards" :size="20" /> 复习卡</h2>
          <FlipCard :front="r.reviewCard.front" :back="r.reviewCard.back" />
        </section>

        <section v-reveal class="reveal">
          <h2><Icon name="sparkle" :size="20" /> 星图揭晓 <small class="muted">评审判断对错时参照的要点</small></h2>
          <p v-if="r.reveal.definition" class="def hand">{{ r.reveal.definition }}</p>
          <StarMap :points="r.reveal.points" reveal />
          <details v-if="r.reveal.steps.length" class="steps">
            <summary>参考步骤链（判断"跳步"用）<Icon name="chev-d" :size="16" /></summary>
            <ol><li v-for="st in r.reveal.steps" :key="st.id">{{ st.text }}</li></ol>
          </details>
        </section>

        <details class="transcript" :open="showTranscript" @toggle="showTranscript = ($event.target as HTMLDetailsElement).open">
          <summary><Icon name="chat" :size="18" /> 对话回放 <small class="muted tnum">{{ s.turns.length }} 句</small><Icon name="chev-d" :size="16" /></summary>
          <div class="turns">
            <ChatBubble v-for="t in s.turns" :key="t.n" :class="{ flash: flash === t.n }" :who="t.who" :text="t.text" :n="t.n"
              :persona="s.persona" :mood="t.mood" :action="t.action" :kind="t.kind" />
          </div>
        </details>
        <p class="foot muted">{{ PERSONAS[s.persona].name }}是 AI 扮演的学生；报告由 AI 评审生成，每条批评都引用了你的原话，可以申诉。提示词版本 {{ r.promptVersion }}</p>
      </article>
      <Confetti v-if="party" />
      <SelfRating v-if="rating" :concept="s.concept" @pick="retake" @close="rating = false" />
    </template>
  </main>
</template>

<style scoped>
.report { max-width: 900px; }
.sheet {
  position: relative; background: #fffdf7; border: var(--hair); border-radius: 3px; box-shadow: var(--shadow), 0 0 0 6px rgba(255, 253, 247, 0.5);
  padding: 1.8rem 2rem 2rem 4rem;
  background-image: linear-gradient(90deg, transparent 2.7rem, rgba(200, 67, 47, 0.35) 2.7rem, rgba(200, 67, 47, 0.35) calc(2.7rem + 1.5px), transparent calc(2.7rem + 1.5px));
}
.sheet::before {
  content: ""; position: absolute; left: 0.9rem; top: 0; bottom: 0; width: 14px;
  background: radial-gradient(circle at 7px 7px, var(--paper) 5.5px, rgba(35, 38, 58, 0.18) 6px, transparent 6.8px) 0 90px / 14px 240px repeat-y;
}
.note-line { display: flex; gap: 0.4rem; align-items: flex-start; margin: 0.7rem 0 0; font-size: 0.88rem; background: var(--paper-2); border-radius: 6px; padding: 0.45em 0.8em; color: var(--ink-2); }
.toc {
  position: sticky; top: 51px; z-index: 5; display: flex; align-items: center; gap: 0.2rem; margin: 1.6rem -0.6rem 0;
  padding: 0.4rem 0.6rem; background: rgba(255, 253, 247, 0.95); backdrop-filter: blur(6px); border-bottom: 1px dashed var(--rule);
  overflow-x: auto; scrollbar-width: none; white-space: nowrap;
}
.toc::-webkit-scrollbar { display: none; }
.toc button { flex: none; }
.lbl { font-size: 0.72rem; letter-spacing: 0.16em; color: var(--ink-3); margin-right: 0.3rem; }
.toc button {
  display: inline-flex; align-items: center; gap: 0.3em; border: 1px solid transparent; background: none; cursor: pointer; padding: 0.2em 0.55em;
  border-radius: 6px; font-size: 0.82rem; font-weight: 600; color: var(--ink-2); transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.toc button .ico { color: var(--g); }
.toc button b { color: var(--g); }
.toc button:hover { background: var(--paper-2); color: var(--ink); }
.toc button.on { border-color: var(--g); color: var(--ink); background: var(--card); }
.group { margin-top: 2rem; scroll-margin-top: 120px; }
.group h2 { display: flex; align-items: center; gap: 0.55rem; font-size: 1.3rem; margin-bottom: 0.15rem; }
.gi { width: 1.8rem; height: 1.8rem; border-radius: 50%; display: grid; place-items: center; color: var(--g); border: 1.5px solid var(--g); background: var(--card); }
.count { font-family: var(--font); font-size: 0.85rem; color: var(--g); font-weight: 700; }
.hint { margin: 0 0 0.7rem 2.35rem; font-size: 0.88rem; }
.items { display: grid; gap: 0.75rem; }
.empty { margin-top: 1.6rem; padding: 1rem; border: 2px dashed var(--ink-3); border-radius: 10px; color: var(--ink-2); }
.next { margin-top: 2.4rem; padding: 1.2rem 1.4rem; border: 2px solid var(--ink); border-radius: 4px; background: var(--card); position: relative; }
.next h2 { font-size: 1.25rem; }
.next ol { margin: 0 0 1rem; padding: 0; list-style: none; counter-reset: n; display: grid; gap: 0.35rem; }
.next li { counter-increment: n; display: grid; grid-template-columns: 1.8rem 1fr; }
.next li::before { content: counter(n); font-family: var(--serif); color: var(--red); font-size: 1.1rem; line-height: 1.5; }
.card-wrap, .reveal { margin-top: 2.2rem; }
.card-wrap h2, .reveal h2 { display: flex; align-items: center; gap: 0.45rem; font-size: 1.25rem; }
.reveal h2 small { font-family: var(--font); font-size: 0.82rem; font-weight: 500; }
.def { font-size: 1.2rem; margin: 0 0 0.7rem; line-height: 1.6; padding-left: 0.9rem; border-left: 3px solid var(--hl); }
.steps { margin-top: 0.8rem; }
summary { cursor: pointer; font-weight: 700; display: flex; align-items: center; gap: 0.4rem; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary > .ico:last-child { margin-left: auto; transition: transform 0.25s var(--ease); color: var(--ink-3); }
details[open] > summary > .ico:last-child { transform: rotate(180deg); }
.steps ol { margin: 0.5rem 0 0; padding-left: 1.4rem; color: var(--ink-2); }
.transcript { margin-top: 2.2rem; border-top: 2px dashed var(--ink-3); padding-top: 1rem; }
.turns { padding-top: 0.4rem; }
.turns :deep(.flash .bubble) { animation: flash 1.6s ease-in-out; }
.foot { margin-top: 1.8rem; font-size: 0.76rem; text-align: center; }
.err { color: var(--red); display: flex; gap: 0.4rem; align-items: center; }
@keyframes flash { 0%, 100% { box-shadow: var(--shadow-sm); } 25%, 75% { box-shadow: 0 0 0 5px var(--hl); } }
@media (max-width: 640px) {
  .sheet { padding: 1.1rem 1rem 1.4rem; background-image: none; }
  .sheet::before { display: none; }
  .toc { top: 46px; margin: 1.2rem -0.4rem 0; }
  .lbl { display: none; }
  .hint { margin-left: 0; }
}
</style>
