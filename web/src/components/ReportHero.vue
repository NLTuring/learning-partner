<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { DEPTH_LABEL, DIMENSIONS, PERSONAS, VERDICT_LABEL, type PublicSession, type Report } from '@shared/types'
import IllusionMeter from './IllusionMeter.vue'
import RadarChart from './RadarChart.vue'
import Xiaowen from './Xiaowen.vue'

const props = defineProps<{ s: PublicSession; r: Report }>()
const day = (t: number) => new Date(t).toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const MOOD = { clear: 'happy', mostly: 'happy', partial: 'curious', unclear: 'confused' } as const
const shown = ref(0)
onMounted(() => {
  const to = props.r.total
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return void (shown.value = to)
  const t0 = performance.now() + 250
  const step = (t: number) => {
    const p = Math.min(Math.max((t - t0) / 900, 0), 1)
    shown.value = Math.round(to * (1 - (1 - p) ** 3))
    if (p < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
})
</script>

<template>
  <section class="hero">
    <header class="head">
      <div class="title">
        <p class="kicker">讲解诊断{{ s.retakeOf ? ' · 薄弱点复讲' : '' }}</p>
        <h1>「{{ s.concept }}」</h1>
        <dl class="fields">
          <div><dt>听讲</dt><dd>{{ PERSONAS[s.persona].title }}{{ PERSONAS[s.persona].name }}</dd></div>
          <div><dt>深度</dt><dd>{{ DEPTH_LABEL[s.depth] }}</dd></div>
          <div><dt>时长</dt><dd>{{ s.duration }} 分钟</dd></div>
          <div><dt>日期</dt><dd class="tnum">{{ day(r.createdAt) }}</dd></div>
        </dl>
      </div>
      <Xiaowen :persona="s.persona" :mood="MOOD[r.verdict]" :size="92" />
    </header>

    <div class="verdict-row">
      <div class="score" :aria-label="`总分 ${r.total} 分`">
        <svg class="ring" viewBox="0 0 160 110" aria-hidden="true">
          <path d="M28 62C22 30 62 10 96 14c36 4 58 28 50 56-7 26-46 38-80 32C36 96 16 76 24 50c4-12 14-22 28-28" />
        </svg>
        <b class="tnum">{{ shown }}</b><small>/100</small>
      </div>
      <div class="stamp" :class="r.verdict">{{ VERDICT_LABEL[r.verdict] }}</div>
      <p class="said"><span class="lbl">评语</span><span class="hand">{{ r.verdictText }}</span></p>
    </div>
    <p v-if="r.vetoed" class="veto">有讲错的地方没改正，按规则总评最高"部分讲明白"。不让其他维度的高分盖住严重错误。</p>

    <IllusionMeter :self="s.selfRating" :measured="r.measured" />

    <div class="dims">
      <RadarChart :dims="r.dims" />
      <ul>
        <li v-for="(d, i) in DIMENSIONS" :key="d.key" :style="{ '--i': i }">
          <b>{{ d.label }}</b>
          <span class="lv" :aria-label="r.dims[d.key].level ? `${r.dims[d.key].level} 级` : '未评'">
            <i v-for="n in 4" :key="n" :class="{ on: (r.dims[d.key].level ?? 0) >= n }" />
          </span>
          <small class="muted">{{ r.dims[d.key].level == null ? '这次没有追问，不评' : r.dims[d.key].reason }}</small>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.hero { display: grid; gap: 1.3rem; }
.head { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; border-bottom: 3px double var(--ink); padding-bottom: 0.7rem; }
.head h1 { font-size: clamp(1.8rem, 4vw, 2.5rem); margin: 0.1rem 0 0.5rem; }
.fields { display: flex; flex-wrap: wrap; gap: 0.3rem 1.4rem; margin: 0; font-size: 0.86rem; }
.fields div { display: flex; gap: 0.4rem; align-items: baseline; }
.fields dt { color: var(--ink-3); }
.fields dd { margin: 0; font-family: var(--hand); font-size: 1.02rem; border-bottom: 1px solid var(--ink-3); padding: 0 0.3rem; min-width: 3em; }
.verdict-row { display: grid; grid-template-columns: auto auto 1fr; align-items: center; gap: 1.6rem; }
.score { position: relative; display: flex; align-items: baseline; padding: 0.3rem 1.4rem 0.2rem 1.6rem; }
.score b { font-family: var(--serif); font-size: 3.4rem; line-height: 1; color: var(--red); min-width: 1.2em; text-align: right; }
.score small { color: var(--red); font-weight: 600; margin-left: 0.15rem; opacity: 0.8; }
.ring { position: absolute; inset: -14px -16px -18px -12px; width: calc(100% + 28px); height: calc(100% + 32px); overflow: visible; }
.ring path { fill: none; stroke: var(--red); stroke-width: 3; stroke-linecap: round; stroke-dasharray: 420; stroke-dashoffset: 420; animation: ring 0.9s 0.35s var(--ease) forwards; }
.stamp {
  --c: var(--amber); color: var(--c); border: 3px solid var(--c); outline: 1.5px solid var(--c); outline-offset: 3px; border-radius: 6px;
  padding: 0.15em 0.7em; font-family: var(--serif); font-size: 1.5rem; letter-spacing: 0.14em; rotate: -7deg; white-space: nowrap;
  animation: stamp 0.5s var(--spring) both 1.1s;
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='60'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='0.9' numOctaves='2'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.2 1.7'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
.stamp.clear { --c: var(--green); }
.stamp.mostly { --c: var(--blue); }
.stamp.unclear { --c: var(--red); }
.said { margin: 0; display: grid; gap: 0.1rem; }
.lbl { font-size: 0.72rem; letter-spacing: 0.16em; color: var(--ink-3); }
.said .hand { font-size: 1.22rem; line-height: 1.55; color: var(--red); }
.veto { margin: 0; background: var(--red-soft); border-left: 3px solid var(--red); border-radius: 4px; padding: 0.5em 0.9em; font-size: 0.9rem; }
.dims { display: grid; grid-template-columns: 250px 1fr; gap: 1.4rem; align-items: center; }
.dims ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.55rem; }
.dims li { display: grid; grid-template-columns: 5.5em auto 1fr; gap: 0.7rem; align-items: baseline; animation: rise 0.45s var(--ease) backwards; animation-delay: calc(0.6s + var(--i) * 70ms); }
.dims b { font-size: 0.92rem; }
.lv { display: inline-flex; gap: 3px; align-self: center; }
.lv i { width: 14px; height: 6px; border-radius: 3px; background: var(--paper-3); }
.lv i.on { background: var(--ink); }
.dims small { line-height: 1.5; }
@keyframes stamp { 0% { transform: scale(2.6); opacity: 0; } 60% { transform: scale(0.94); opacity: 1; } 100% { transform: scale(1); } }
@keyframes ring { to { stroke-dashoffset: 0; } }
@media (max-width: 720px) {
  .verdict-row { grid-template-columns: auto auto; }
  .said { grid-column: 1 / -1; }
  .dims { grid-template-columns: 1fr; justify-items: center; }
  .dims ul { width: 100%; }
  .dims li { grid-template-columns: 5em auto; }
  .dims li small { grid-column: 1 / -1; }
  .head :deep(svg) { display: none; }
}
</style>
