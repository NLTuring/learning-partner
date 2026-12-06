<script setup lang="ts">
import { computed } from 'vue'
import type { CurveSeries } from '@shared/memory'

/**
 * 遗忘曲线：横轴是未来 7 天，纵轴是小问还记得多少。
 * 低于 50% 的那条虚线就是"想不起来了"。稳定性高的认识（复习过、睡觉巩固过）掉得慢。
 */
const props = defineProps<{ series: CurveSeries[] }>()
const W = 560, H = 220, PL = 40, PR = 14, PT = 14, PB = 30
const COLORS = ['#3d6bff', '#ff7a30', '#1fb878', '#8e5cff']
const x = (i: number) => PL + (i / 14) * (W - PL - PR)
const y = (v: number) => PT + (1 - v) * (H - PT - PB)
const paths = computed(() => props.series.map((s, k) => ({
  ...s, color: s.state === 'wrong' ? '#f2463a' : COLORS[k % COLORS.length],
  d: s.points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '),
  // 跌破 50% 的位置
  cross: s.points.findIndex((v) => v < 0.5),
  // R = R0·e^(-t/S) 降到 0.5 要多少天
  days: s.points[0] > 0.5 ? s.stability * Math.log(s.points[0] / 0.5) : 0,
})))
</script>

<template>
  <figure class="curve">
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" aria-label="遗忘曲线：未来 7 天小问还记得多少">
      <g class="grid">
        <line v-for="v in [0, 0.25, 0.5, 0.75, 1]" :key="v" :x1="PL" :x2="W - PR" :y1="y(v)" :y2="y(v)" />
        <text v-for="v in [0, 0.5, 1]" :key="`t${v}`" :x="PL - 8" :y="y(v) + 4" text-anchor="end">{{ v * 100 }}%</text>
        <text v-for="d in [0, 1, 2, 3, 4, 5, 6, 7]" :key="`d${d}`" :x="x(d * 2)" :y="H - 8" text-anchor="middle">{{ d === 0 ? '现在' : `${d}天` }}</text>
      </g>
      <line class="half" :x1="PL" :x2="W - PR" :y1="y(0.5)" :y2="y(0.5)" />
      <text class="half-t" :x="W - PR" :y="y(0.5) - 6" text-anchor="end">低于这条线就想不起来了</text>
      <g v-for="p in paths" :key="p.lessonId + p.edge">
        <path :d="p.d" :stroke="p.color" class="ln" :class="{ wrong: p.state === 'wrong' }" />
        <circle v-if="p.cross > 0" :cx="x(p.cross)" :cy="y(p.points[p.cross])" r="5" :fill="p.color" stroke="#1d1a2b" stroke-width="2" />
      </g>
    </svg>
    <figcaption>
      <span v-for="p in paths" :key="p.lessonId + p.edge" class="lg">
        <i :style="{ background: p.color }" /><b>{{ p.label }}</b>
        <small>记忆强度 {{ p.stability }} 天{{ p.cross > 0 ? ` · 约 ${p.days.toFixed(1)} 天后忘` : p.cross === 0 ? ' · 已经忘了' : '' }}</small>
      </span>
    </figcaption>
  </figure>
</template>

<style scoped>
.curve { margin: 0; }
svg { width: 100%; height: auto; display: block; }
.grid line { stroke: rgba(29, 26, 43, 0.1); stroke-width: 1; }
.grid text { font: 600 11px var(--font); fill: var(--bd-ink-2); }
.half { stroke: var(--bd-red); stroke-width: 2; stroke-dasharray: 6 5; }
.half-t { font: 700 11px var(--font); fill: #c42a1f; }
.ln { fill: none; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
.ln.wrong { stroke-dasharray: 7 5; }
figcaption { display: grid; gap: 0.35rem; margin-top: 0.5rem; }
.lg { display: flex; align-items: baseline; gap: 0.45rem; font-size: 0.85rem; min-width: 0; }
.lg i { flex: none; width: 14px; height: 6px; border-radius: 3px; border: 1.5px solid var(--bd-ink); align-self: center; }
.lg b { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lg small { flex: none; color: var(--bd-ink-2); font-weight: 600; }
</style>
