<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { PERSONAS, VERDICT_LABEL, type ConceptSummary } from '@shared/types'
import { api } from '../api'
import Icon from '../components/Icon.vue'
import { VERDICT_COLOR, VERDICT_SOFT } from '../components/verdict'
import Xiaowen from '../components/Xiaowen.vue'
import { planOf, relDay, startOfDay } from '../composables/schedule'

const DAY = 86_400_000
const WEEKS = 12
const list = ref<ConceptSummary[] | null>(null)
const sel = ref<ConceptSummary | null>(null)
const last = (c: ConceptSummary) => c.sessions[c.sessions.length - 1]
const day = (t: number) => new Date(t).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
const plan = computed(() => (sel.value ? planOf(sel.value) : null))
const scored = computed(() => sel.value?.sessions.filter((x) => x.measured != null) ?? [])
const all = computed(() => (list.value ?? []).flatMap((c) => c.sessions))

const cal = computed(() => {
  const today = startOfDay(Date.now())
  const dow = (new Date(today).getDay() + 6) % 7
  const start = today - dow * DAY - (WEEKS - 1) * 7 * DAY
  const count = new Map<number, number>()
  for (const s of all.value) {
    const d = startOfDay(s.createdAt)
    if (d >= start) count.set(d, (count.get(d) ?? 0) + 1)
  }
  const weeks = Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const t = start + (w * 7 + d) * DAY
    return { t, n: count.get(t) ?? 0, future: t > today }
  }))
  const months = weeks.map((wk) => {
    const first = wk.find((c) => new Date(c.t).getDate() === 1)
    return first ? `${new Date(first.t).getMonth() + 1}月` : ''
  })
  return { weeks, months, days: count.size }
})
const stats = computed(() => {
  const s = all.value.filter((x) => x.measured != null)
  const gap = s.length ? s.reduce((a, x) => a + (x.selfRating - x.measured!), 0) / s.length : null
  return { concepts: list.value?.length ?? 0, sessions: all.value.length, gap }
})
const trend = computed(() => {
  const xs = scored.value
  if (xs.length < 2) return null
  const X = (i: number) => 16 + (i / (xs.length - 1)) * 288
  const Y = (v: number) => 104 - ((v - 1) / 4) * 88
  const pts = (f: (x: (typeof xs)[number]) => number) => xs.map((x, i) => [X(i), Y(f(x))] as const)
  return { real: pts((x) => x.measured!), self: pts((x) => x.selfRating), xs, Y }
})
const line = (p: readonly (readonly [number, number])[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

onMounted(async () => {
  list.value = await api.concepts().catch(() => [])
  sel.value = list.value[0] ?? null
})
</script>

<template>
  <main class="page shelf">
    <p class="kicker">书架</p>
    <h1>讲过的每个概念，都在这里</h1>

    <div v-if="list && !list.length" class="card empty">
      <Xiaowen mood="curious" :size="110" />
      <div>
        <h2>书架还是空的</h2>
        <p class="muted">讲完第一个概念，它就会作为一本书立在这里。书脊的颜色是最近一次的结果。</p>
        <RouterLink to="/" class="btn btn-primary">去讲一个 <Icon name="arrow-r" /></RouterLink>
      </div>
    </div>

    <template v-else-if="list">
      <section v-reveal class="overview">
        <dl class="stats">
          <div><dt>讲过的概念</dt><dd class="tnum">{{ stats.concepts }}</dd></div>
          <div><dt>一共讲了</dt><dd class="tnum">{{ stats.sessions }}<small>次</small></dd></div>
          <div><dt>近 12 周练习</dt><dd class="tnum">{{ cal.days }}<small>天</small></dd></div>
          <div v-if="stats.gap != null" :title="'讲前自评减去实测，平均值。正数说明容易高估自己'">
            <dt>自评偏差</dt><dd class="tnum" :class="{ hi: stats.gap >= 0.5 }">{{ stats.gap > 0 ? '+' : '' }}{{ stats.gap.toFixed(1) }}</dd>
          </div>
        </dl>
        <div class="heat" role="img" :aria-label="`近 12 周有 ${cal.days} 天在练习`">
          <div class="months"><span v-for="(m, i) in cal.months" :key="i">{{ m }}</span></div>
          <div class="grid">
            <div v-for="(wk, i) in cal.weeks" :key="i" class="wk">
              <i v-for="c in wk" :key="c.t" :class="[`n${Math.min(c.n, 3)}`, { future: c.future }]" :title="`${day(c.t)}：${c.n ? `讲了 ${c.n} 次` : '没讲'}`" />
            </div>
          </div>
        </div>
      </section>

      <section class="case">
        <div class="books">
          <button v-for="(c, i) in list" :key="c.key" class="book" :class="{ on: sel?.key === c.key, lean: i % 5 === 3 }"
            :style="{ '--c': VERDICT_COLOR[last(c).verdict ?? 'none'], '--s': VERDICT_SOFT[last(c).verdict ?? 'none'], height: `${160 + Math.min(c.sessions.length, 5) * 14}px` }"
            :aria-pressed="sel?.key === c.key" @click="sel = c">
            <span class="spine serif">{{ c.concept }}</span>
            <span class="badge tnum">{{ last(c).total ?? '…' }}</span>
          </button>
        </div>
        <div class="plank" />
        <p class="legend muted">
          <span v-for="v in (['clear', 'mostly', 'partial', 'unclear'] as const)" :key="v"><i :style="{ background: VERDICT_COLOR[v] }" />{{ VERDICT_LABEL[v] }}</span>
        </p>
      </section>

      <Transition name="swap" mode="out-in">
        <section v-if="sel" :key="sel.key" class="card detail">
          <header class="dh">
            <h2>「{{ sel.concept }}」<small class="muted">讲过 {{ sel.sessions.length }} 次</small></h2>
            <p v-if="plan" class="next" :class="{ due: plan.overdue >= 0 }">
              <Icon name="calendar" :size="16" />
              {{ plan.overdue >= 0 ? (plan.overdue ? `该复讲了，晚了 ${plan.overdue} 天` : '今天该复讲了') : `下次复讲：${relDay(plan.due)}` }}
            </p>
          </header>

          <figure v-if="trend" class="trend">
            <svg viewBox="0 0 320 120" aria-label="自评和实测的变化">
              <line v-for="v in 5" :key="v" x1="16" x2="304" :y1="trend.Y(v)" :y2="trend.Y(v)" class="gl" />
              <polyline :points="line(trend.self)" class="self" />
              <polyline :points="line(trend.real)" class="real" />
              <g v-for="(p, i) in trend.real" :key="i">
                <circle :cx="p[0]" :cy="trend.self[i][1]" r="3.5" class="sd" />
                <circle :cx="p[0]" :cy="p[1]" r="4.5" class="rd"><title>{{ day(trend.xs[i].createdAt) }}：自评 {{ trend.xs[i].selfRating }}，实测 {{ trend.xs[i].measured }}</title></circle>
              </g>
            </svg>
            <figcaption><span class="k real" />实测 <span class="k self" />讲前自评 <small class="muted">两条线越近，说明你对自己的判断越准</small></figcaption>
          </figure>

          <ul class="hist">
            <li v-for="x in [...sel.sessions].reverse()" :key="x.id">
              <span class="d tnum">{{ day(x.createdAt) }}</span>
              <span>讲给{{ PERSONAS[x.persona].name }}</span>
              <span class="v" :style="{ color: VERDICT_COLOR[x.verdict ?? 'none'] }">{{ x.verdict ? VERDICT_LABEL[x.verdict] : '没讲完' }}</span>
              <span v-if="x.total != null" class="tnum sc">{{ x.total }} 分</span>
              <span v-if="x.measured != null" class="muted tnum">自评 {{ x.selfRating }} → 实测 {{ x.measured }}</span>
              <RouterLink :to="x.verdict ? `/report/${x.id}` : `/session/${x.id}`" class="go">{{ x.verdict ? '看报告' : '继续讲' }} <Icon name="arrow-r" :size="14" /></RouterLink>
            </li>
          </ul>
          <div class="row">
            <RouterLink v-if="last(sel).verdict" :to="{ path: `/report/${last(sel).id}`, query: { retake: '1' } }" class="btn btn-primary">
              <Icon name="target" /> 只讲薄弱点
            </RouterLink>
            <RouterLink :to="{ path: '/setup', query: { concept: sel.concept } }" class="btn">从头再讲一次</RouterLink>
          </div>
        </section>
      </Transition>
    </template>
  </main>
</template>

<style scoped>
h1 { font-size: clamp(1.6rem, 3.4vw, 2.2rem); margin: 0.2rem 0 1.4rem; }
.empty { display: flex; align-items: center; gap: 1.6rem; }
.empty h2 { margin-bottom: 0.2rem; }
.overview { display: flex; justify-content: space-between; align-items: flex-end; gap: 2rem; flex-wrap: wrap; padding-bottom: 1.4rem; border-bottom: 1px dashed var(--rule); }
.stats { display: flex; gap: 2rem; margin: 0; flex-wrap: wrap; }
.stats dt { font-size: 0.78rem; color: var(--ink-3); }
.stats dd { margin: 0; font-family: var(--serif); font-size: 2rem; line-height: 1.2; }
.stats dd small { font-family: var(--font); font-size: 0.85rem; margin-left: 0.15rem; color: var(--ink-2); }
.stats dd.hi { color: var(--red); }
.heat { display: grid; gap: 0.25rem; }
.months { display: grid; grid-template-columns: repeat(12, 14px); gap: 3px; font-size: 0.66rem; color: var(--ink-3); height: 1em; }
.months span { white-space: nowrap; }
.grid { display: flex; gap: 3px; }
.wk { display: grid; gap: 3px; }
.wk i { width: 14px; height: 14px; border-radius: 3px; background: var(--paper-2); transition: transform 0.15s; }
.wk i:hover { transform: scale(1.3); }
.wk i.n1 { background: rgba(35, 38, 58, 0.3); }
.wk i.n2 { background: rgba(35, 38, 58, 0.6); }
.wk i.n3 { background: var(--ink); }
.wk i.future { background: transparent; border: 2px dashed var(--ink-3); }
.case { margin: 1.8rem 0 1.4rem; }
.books { display: flex; align-items: flex-end; gap: 6px; padding: 1rem 1.2rem 0; overflow-x: auto; min-height: 250px; }
.book {
  position: relative; flex: 0 0 50px; border: 1.5px solid var(--ink); border-radius: 4px 4px 2px 2px; cursor: pointer; transform-origin: bottom left;
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.04), transparent 25%, transparent 80%, rgba(0, 0, 0, 0.07)), var(--s);
  transition: transform 0.3s var(--spring), box-shadow 0.2s;
}
.book::before { content: ""; position: absolute; left: 0; right: 0; top: 12px; height: 7px; background: var(--c); }
.book::after { content: ""; position: absolute; left: 0; right: 0; bottom: 40px; height: 1.5px; background: var(--c); opacity: 0.6; }
.book.lean { rotate: 4deg; margin-left: 6px; }
.book:hover { transform: translateY(-10px); }
.book.on { transform: translateY(-18px); box-shadow: 0 10px 18px -8px rgba(35, 38, 58, 0.45); }
.spine {
  position: absolute; inset: 28px 0 46px; writing-mode: vertical-rl; font-size: 0.98rem; display: flex; align-items: center; justify-content: center;
  overflow: hidden; letter-spacing: 0.08em;
}
.badge { position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); font-size: 0.78rem; font-weight: 700; color: var(--c); }
.plank {
  height: 16px; border-radius: 3px; background: linear-gradient(#c99a68, #a8784a); box-shadow: 0 6px 12px -6px rgba(80, 50, 20, 0.6);
  border: 1.5px solid #7d5733;
}
.legend { display: flex; gap: 1.1rem; justify-content: flex-end; font-size: 0.76rem; margin: 0.6rem 0 0; flex-wrap: wrap; }
.legend span { display: inline-flex; align-items: center; gap: 0.35rem; }
.legend i { width: 10px; height: 10px; border-radius: 2px; }
.detail { padding: 1.3rem 1.5rem; }
.dh { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 0.5rem; }
.dh h2 { margin: 0; }
.dh h2 small { font-family: var(--font); font-size: 0.85rem; font-weight: 500; margin-left: 0.4rem; }
.next { margin: 0; display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.88rem; color: var(--ink-2); font-weight: 600; }
.next.due { color: var(--red); }
.trend { margin: 1rem 0 0.6rem; max-width: 460px; }
.trend svg { width: 100%; overflow: visible; display: block; }
.gl { stroke: var(--rule); stroke-width: 1; }
.trend polyline { fill: none; stroke-width: 2.2; stroke-linejoin: round; stroke-linecap: round; }
.trend .real { stroke: var(--ink); }
.trend .self { stroke: var(--red); stroke-dasharray: 5 4; }
.rd { fill: var(--hl); stroke: var(--ink); stroke-width: 2; cursor: help; }
.sd { fill: var(--card); stroke: var(--red); stroke-width: 1.6; }
figcaption { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; font-size: 0.8rem; margin-top: 0.3rem; }
.k { width: 18px; height: 0; border-top: 2.2px solid var(--ink); display: inline-block; }
.k.self { border-top: 2.2px dashed var(--red); margin-left: 0.6rem; }
figcaption small { margin-left: 0.6rem; }
.hist { list-style: none; padding: 0; margin: 0.8rem 0 1.1rem; display: grid; }
.hist li { display: flex; flex-wrap: wrap; gap: 0.4rem 0.9rem; align-items: center; padding: 0.55rem 0; border-bottom: 2px dashed var(--ink-3); font-size: 0.92rem; }
.d { font-weight: 700; width: 3.4em; }
.v { font-weight: 700; }
.sc { font-family: var(--serif); }
.go { margin-left: auto; font-weight: 600; text-decoration: none; display: inline-flex; align-items: center; gap: 0.2em; color: var(--ink-2); }
.go:hover { color: var(--ink); }
.swap-enter-active { transition: opacity 0.25s, transform 0.3s var(--ease); }
.swap-leave-active { transition: opacity 0.12s; }
.swap-enter-from { opacity: 0; transform: translateY(8px); }
.swap-leave-to { opacity: 0; }
@media (max-width: 640px) {
  .overview { flex-direction: column; align-items: flex-start; }
  .stats { gap: 1.2rem; }
  .stats dd { font-size: 1.6rem; }
  .empty { flex-direction: column; text-align: center; }
}
</style>
